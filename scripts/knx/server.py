"""One ephemeral virtual KNX bus for trusted local lab clients."""
import argparse
import asyncio
import ipaddress
import json
import re
import secrets
import subprocess
from collections import deque
from functools import reduce
from operator import xor
from pathlib import Path

from aiohttp import web, WSMsgType

ROOT = Path(__file__).resolve().parents[2]


def address(value, group=False):
    if not isinstance(value, str):
        raise ValueError("Adresse fehlt.")
    parts = value.split("/" if group else ".")
    limits = (31, 7, 255) if group else (15, 15, 255)
    if len(parts) != 3 or any(not re.fullmatch(r"0|[1-9][0-9]{0,2}", part)
                              or int(part) > limit for part, limit in zip(parts, limits)):
        raise ValueError("Ungültige Adresse.")
    a, b, c = map(int, parts)
    if not (a or b or c) or (not group and not c):
        raise ValueError("Reservierte Adresse.")
    return [(a << (3 if group else 4)) | b, c]


def check_frame(device, data):
    sensor = device["type"] == "sensor"
    if device["type"] == "actuator" or not isinstance(data, list) or len(data) != (11 if sensor else 9):
        raise ValueError("Ungültiger Sender oder Rahmen.")
    header = [188, *address(device["address"]), *address(device["group"], True), 227 if sensor else 225, 0]
    if (any(type(b) is not int or not 0 <= b <= 255 for b in data)
            or data[:7] != header or reduce(xor, data) != 255
            or data[7] not in ((128,) if sensor else (128, 129))):
        raise ValueError("Telegramm abgelehnt.")
    if sensor:
        word = data[8] * 256 + data[9]
        m = (word & 2047) - (2048 if word & 32768 else 0)
        if m * (1 << ((word >> 11) & 15)) < -27300:
            raise ValueError("Temperatur außerhalb des Messbereichs.")


class AddressBusy(ValueError):
    pass


class Room:
    def __init__(self):
        self.clients = {}
        self.latest = {}
        self.turns = {}
        self.sequence = 0

    def join(self, ws, msg):
        device = {k: msg.get(k) for k in ("address", "group", "type")}
        address(device["address"])
        address(device["group"], True)
        if device["type"] not in ("button", "actuator", "sensor"):
            raise ValueError("Unbekannter Gerätetyp.")
        for peer in self.clients.values():
            if device["address"] == peer["address"]:
                raise AddressBusy("Physikalische Adresse bereits belegt.")
            if device["group"] == peer["group"] and (device["type"] == "sensor") != (peer["type"] == "sensor"):
                raise ValueError("Datentypen der Gruppe stimmen nicht überein.")
        if len(self.clients) >= 32:
            raise ValueError("Bus belegt (32 Teilnehmer).")
        self.clients[ws] = device
        self.turns.setdefault(device["group"], asyncio.Lock())

    def leave(self, ws):
        device = self.clients.pop(ws, None)
        if device and not any(p["group"] == device["group"] for p in self.clients.values()):
            self.latest.pop(device["group"], None)
            self.turns.pop(device["group"])

    def report(self, ws, msg):
        device = self.clients[ws]
        seq, pin = msg.get("seq"), msg.get("pin")
        if (device["type"] != "actuator" or type(seq) is not int or seq < 0
                or "pin" not in msg or (pin is not None and (type(pin) is not int or pin not in (0, 1)))):
            raise ValueError("Ungültige PC0-Rückmeldung.")
        frame = self.latest.get(device["group"])
        current = frame["seq"] if frame else 0
        if seq < current:  # Another button has already switched the group.
            return None
        # A reset or halted developer CPU can withdraw its own old confirmation.
        if seq != current or (pin is not None and pin != (frame["bytes"][7] & 1 if frame else 0)):
            raise ValueError("PC0 passt nicht zum Gruppenwert.")
        output = {"seq": seq, "pin": pin}
        if device.get("output") == output:
            return None
        device["output"] = output
        return {"kind": "pc0", "address": device["address"], **output}

    def publish(self, ws, msg):
        device = self.clients[ws]
        group = device["group"]
        data = msg.get("bytes")
        check_frame(device, data)
        last = self.latest.get(group)
        if device["type"] == "button":
            # Compare before publishing. A concurrent sender must toggle the new value.
            if msg.get("after") != (last["seq"] if last else 0):
                # Arbitrary firmware must never be driven through a second pulse.
                return {"kind": "conflict" if msg.get("retry") is False else "retry", "frame": last}
            if data[7] == (last["bytes"][7] if last else 128):
                raise ValueError("Unerwarteter Schaltwert.")
        self.sequence += 1
        count = sum(p["type"] == "actuator" and p["group"] == group for p in self.clients.values())
        frame = {"kind": "frame", "seq": self.sequence, "bytes": data, "recipients": count}
        self.latest[group] = frame
        return frame


def create_app(host, port, token):
    # Reuse the repository's explicit Pages publishing boundary.
    manifest = subprocess.check_output(
        ["node", "--input-type=module", "-e",
         "import {files} from './scripts/build-pages.mjs';console.log(JSON.stringify(files))"],
        cwd=ROOT, text=True)
    allowed = {f for f in json.loads(manifest) if f.startswith(("src/", "boards/knx/", "examples/knx/"))}
    allowed.update(["boards/knx/developer.mjs", "web/knx-developer.mjs",
                    "boards/knx/network.mjs", "boards/knx/session.mjs", "web/knx-network.mjs", "web/knx.css", "knx-network.html"])
    room = Room()
    lock = asyncio.Lock()
    authority = f"{host}:{port}"

    async def static(request):
        path = request.match_info["path"] or "knx-network.html"
        if path not in allowed or request.host != authority:
            raise web.HTTPNotFound()
        kind = {".html": "text/html", ".css": "text/css", ".mjs": "text/javascript"}
        return web.Response(body=(ROOT / path).read_bytes(), content_type=kind.get(Path(path).suffix, "text/plain"),
                            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                                     "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; "
                                     f"connect-src 'self' ws://{authority}; img-src data:; frame-ancestors 'none'; base-uri 'none'"})

    async def broadcast(msg, buttons_in=None):
        async def send(ws):
            try:
                await asyncio.wait_for(ws.send_json(msg), 2)
            except (ConnectionError, TimeoutError, RuntimeError):
                asyncio.create_task(ws.close())
        await asyncio.gather(*(send(ws) for ws, device in room.clients.items()
                               if buttons_in is None or (device["type"] == "button"
                                                         and device["group"] == buttons_in)))

    async def participants():
        await broadcast({"kind": "members", "devices": list(room.clients.values())})

    async def socket(request):
        if request.host != authority or request.headers.get("Origin") != "http://" + authority:
            raise web.HTTPForbidden()
        ws = web.WebSocketResponse(max_msg_size=2048, heartbeat=20, compress=False)
        await ws.prepare(request)
        writes, reports = deque(), deque()
        try:
            hello = await asyncio.wait_for(ws.receive_json(), 8)
            supplied = hello.get("token") if isinstance(hello, dict) else None
            if not isinstance(supplied, str) or not supplied.isascii() or not secrets.compare_digest(supplied, token):
                raise ValueError("Sitzungscode prüfen.")
            async with lock:
                room.join(ws, hello)
                await ws.send_json({"kind": "ready", "frame": room.latest.get(hello["group"])})
                await participants()
            turn = room.turns[hello["group"]]
            async for event in ws:
                if event.type != WSMsgType.TEXT:
                    break
                msg = event.json()
                if not isinstance(msg, dict):
                    raise ValueError("Ungültige Nachricht.")
                # An actuator may reply to all the other senders on the bus.
                times, limit = (reports, 32 * 12) if msg.get("kind") == "pc0" else (writes, 12)
                now = asyncio.get_running_loop().time()
                while times and times[0] < now - 1:
                    times.popleft()
                if len(times) >= limit:
                    raise ValueError("Zu viele Telegramme.")
                times.append(now)
                if msg.get("kind") == "pc0":
                    async with lock:
                        report = room.report(ws, msg)
                        if report:
                            await broadcast(report, buttons_in=hello["group"])
                    continue
                if msg == {"kind": "sync"}:
                    # Unicast only. Reading the snapshot must not publish a bus
                    # telegram, take a turn, or advance the sequence number.
                    # Keep the snapshot in order with live frames and reports.
                    async with lock:
                        snapshot = {"kind": "sync", "frame": room.latest.get(hello["group"])}
                        if hello["type"] == "button":
                            snapshot["devices"] = list(room.clients.values())
                        await asyncio.wait_for(ws.send_json(snapshot), 2)
                    continue
                # Reserve this group's next write while the AVR recomputes a
                # stale toggle. Never wait for its response under the bus lock.
                async with turn:
                    if request.transport is None or request.transport.is_closing():
                        break
                    async with lock:
                        result = room.publish(ws, msg)
                        if result["kind"] == "frame":
                            await broadcast(result)
                            continue
                        if result["kind"] == "conflict":
                            await ws.send_json(result)
                            continue
                    await asyncio.wait_for(ws.send_json(result), 2)
                    try:
                        reply = await asyncio.wait_for(ws.receive_json(), 2)
                    except TimeoutError:
                        raise ValueError("Keine Antwort auf den Zustandsabgleich.") from None
                    if not isinstance(reply, dict):
                        raise ValueError("Ungültige Nachricht.")
                    async with lock:
                        result = room.publish(ws, reply)
                        if result["kind"] != "frame":
                            raise ValueError("Veralteter Gruppenwert.")
                        await broadcast(result)
        except (ValueError, TypeError, RecursionError, TimeoutError, ConnectionError) as err:
            if not ws.closed:
                message = str(err) if type(err) in (ValueError, AddressBusy) else "Verbindung abgelehnt."
                code = "address_busy" if isinstance(err, AddressBusy) else "rejected"
                await ws.send_json({"kind": "error", "code": code, "message": message})
        finally:
            async with lock:
                if ws in room.clients:
                    room.leave(ws)
                    await participants()
            await ws.close()
        return ws

    app = web.Application()
    app.router.add_get("/bus", socket)
    app.router.add_get("/{path:.*}", static)
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=4174)
    args = parser.parse_args()
    ip = ipaddress.IPv4Address(args.host)
    networks = ("127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
    if not any(ip in ipaddress.ip_network(n) for n in networks) or not 1024 <= args.port <= 65535:
        parser.error("Use a specific loopback or private IPv4 address and port 1024–65535.")
    code = secrets.token_hex(6)
    app = create_app(args.host, args.port, code)
    print(f"KNX Virtual Lab  http://{ip}:{args.port}/  ·  Sitzungscode {code}", flush=True)
    web.run_app(app, host=args.host, port=args.port, access_log=None, print=None)
