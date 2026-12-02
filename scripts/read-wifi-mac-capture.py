"""Extract measured Redpine replies from the owner's 4 MHz startup capture."""
import argparse
import configparser
import hashlib
import json
from pathlib import Path
import re
import zipfile


RATE = 4_000_000
BAUD = 115_200
COMMAND = b"at+rsi_mac?\r\n"
STARTUP = ("fwversion?", "reset", "band", "init", "scan", "network", "psk", "authmode", "join")


def logic_samples(capture):
    with zipfile.ZipFile(capture) as archive:
        meta = configparser.ConfigParser(interpolation=None)
        meta.read_string(archive.read("metadata").decode())
        device = meta["device 1"]
        if device["unitsize"] != "1" or device["samplerate"].lower().replace(" ", "") not in (
                "4mhz", "4000khz", "4000000hz"):
            raise ValueError("Expected the 4 MHz capture with one byte per sample")
        base = re.escape(device["capturefile"])
        chunks = sorted((int(m[1]), name) for name in archive.namelist()
                        if (m := re.fullmatch(base + r"-(\d+)", name)))
        if not chunks or [n for n, _ in chunks] != list(range(1, len(chunks) + 1)):
            raise ValueError("Missing or duplicated logic sample chunks")
        return b"".join(archive.read(name) for _, name in chunks)


def frames(line, begin, end):
    """Decode 8N2, LSB first. A framing error breaks any command in progress."""
    centers = [round((bit + 0.5) * RATE / BAUD) for bit in range(11)]
    pos = max(0, begin - 1)
    while (edge := line.find(b"\x01\x00", pos, end)) >= 0:
        start = edge + 1
        if start + centers[-1] >= end:
            break
        if line[start + centers[0]] or not all(line[start + t] for t in centers[-2:]):
            yield start, None
            pos = start
            continue
        value = sum(line[start + centers[i + 1]] << i for i in range(8))
        yield start, value
        pos = start + centers[-1]


def startup_exchanges(first, tx, d0, settings=None):
    exchanges = []
    for name in STARTUP:
        if first is None:
            raise ValueError(f"No controller request for {name}")
        start = first[0]
        command = bytearray()
        while first is not None:
            last, value = first
            if value is None or len(command) >= 512:
                raise ValueError(f"Invalid controller frame in {name}")
            command.append(value)
            first = next(tx, None)
            if command.endswith(b"\r\n"):
                break
        verb = b"at+rsi_" + name.encode("ascii")
        if not (command == verb + b"\r\n" or
                command.startswith(verb + b"=") and command.endswith(b"\r\n")):
            raise ValueError(f"Expected a complete {name} request on D1")
        if settings is not None and name in ("scan", "psk", "authmode", "band", "join"):
            settings[name] = bytes(command[len(verb) + 1:-2])
        end = first[0] if first is not None else len(d0)
        reply = list(frames(d0, start, end))
        if any(value is None or at <= last for at, value in reply):
            raise ValueError(f"Ambiguous module frame in the {name} exchange")
        if name == "fwversion?" and bytes(v for _, v in reply) != b"OK4.8.5\r\n":
            raise ValueError("Unexpected module version response")
        exchanges.append({
            "name": name, "requestBytes": len(command),
            "requestSha256": hashlib.sha256(command).hexdigest(),
            "requestLastStart": last, "observedUntil": end,
            "frames": [{"sample": at, "byte": value} for at, value in reply],
        })
    return exchanges


def configured_eeprom(settings):
    """Reconstruct only the saved Wi-Fi fields used by the firmware from its UART requests."""
    scan = settings["scan"].split(b",", 1)
    if len(scan) != 2 or scan[0] != b"0" or settings["join"].split(b",")[0] != scan[1]:
        raise ValueError("The scan and join must identify the same network")
    image = bytearray([0xff]) * 4096
    # Keep the existing reset profile's migration path. The boot copies these
    # 133 bytes from 0x340 to 0x380 before it opens the Wi-Fi settings.
    for offset, value in ((0x340, scan[1]), (0x360, settings["psk"])):
        if not 0 < len(value) < 32 or b"\x00" in value:
            raise ValueError("Expected a saved network field that fits its firmware slot")
        image[offset:offset + 32] = value.ljust(32, b"\x00")
    if settings["band"] != b"0" or settings["authmode"] != b"3":
        raise ValueError("Unexpected band or authentication mode in startup recording")
    image[0x3c0] = 0
    image[0x3c1] = 1  # DHCP, the fallback selected by the firmware for an erased byte.
    image[0x3c4] = 3
    return image


def mac_response(capture, through_join=False, settings=None):
    samples = logic_samples(capture)
    d1 = samples.translate(bytes((v >> 1) & 1 for v in range(256)))
    tx = frames(d1, 0, len(samples))
    tail = bytearray()
    for sample, value in tx:
        if value is None:
            tail.clear()
            continue
        tail.append(value)
        del tail[:-len(COMMAND)]
        if tail == COMMAND:
            break
    else:
        raise ValueError("No complete MAC query on D1")

    # The next controller start bit bounds the response independently of
    # what the controller asks next. No later command enters the profile.
    first = next(tx, None)
    end = first[0] if first is not None else len(samples)
    d0 = samples.translate(bytes(v & 1 for v in range(256)))
    reply = list(frames(d0, sample, end))
    if len(reply) != 10 or any(value is None for _, value in reply):
        raise ValueError("Expected ten valid module frames before the next transmission on D1")
    values = bytes(value for _, value in reply)
    if not values.startswith(b"OK") or not values.endswith(b"\r\n"):
        raise ValueError("Expected OK, six binary address bytes, and CR LF")
    result = {"sampleRate": RATE, "requestLastStart": sample,
              "frames": [{"sample": at, "byte": value} for at, value in reply]}
    if through_join:
        result["exchanges"] = startup_exchanges(first, tx, d0, settings)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    parser.add_argument("profile", type=Path, help="New local JSON file containing the private MAC response")
    parser.add_argument("--through-join", action="store_true", help="Include local startup exchanges through the join request")
    parser.add_argument("--settings-eeprom", type=Path,
                        help="Write a new private emulated EEPROM containing the recorded network name and key")
    args = parser.parse_args()
    if args.settings_eeprom and (not args.through_join or args.settings_eeprom.resolve() == args.profile.resolve()):
        parser.error("--settings-eeprom requires --through-join and a separate output file")
    if args.profile.exists() or (args.settings_eeprom and args.settings_eeprom.exists()):
        parser.error("Choose new output files to preserve earlier profiles")
    settings = {} if args.settings_eeprom else None
    result = mac_response(args.capture, args.through_join, settings)
    image = configured_eeprom(settings) if settings is not None else None
    if image is not None:
        result["settingsEepromSha256"] = hashlib.sha256(image).hexdigest()
    with args.profile.open("x", encoding="utf-8") as output:
        json.dump(result, output)
        output.write("\n")
    if args.settings_eeprom:
        with args.settings_eeprom.open("xb") as output:
            output.write(image)
    print("Decoded the ten-byte MAC response on D0.")
    if args.through_join:
        print(f"Decoded {len(result['exchanges'])} further controller requests.")
