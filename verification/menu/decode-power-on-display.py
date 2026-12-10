"""Reconstruct the observed 320 by 240 display writes from SPIC and PORTC alone."""
import argparse
import collections
import gzip
import hashlib
import json
import struct
import zlib
from pathlib import Path


def command_groups(raw):
    flags = raw[0::2]
    data = raw[1::2]
    offset = 0
    while offset < len(flags):
        begin = offset
        flag = flags[begin]
        while offset < len(flags) and flags[offset] == flag:
            offset += 1
        yield begin, flag, data[begin:offset]


def chunk(name, data):
    return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data) & 0xFFFFFFFF)


def render(raw, destination, *, survey=False, power_on=None):
    if len(raw) % 2:
        raise ValueError("Missing SPIC payload at the final byte")
    w, h = 320, 240
    buf = bytearray(w * h * 4)
    regs, unknown = {}, collections.Counter()
    writes, windows, invalid, deselected = 0, 0, [], 0
    excess, initialization, require_cursor = [], collections.Counter(), set()
    controls = {0, 1, 2, 3, 7, 0x0b, 0x0c, 0x0d, 0x0e, 0x10, 0x11, 0x1e, 0x25, 0x26, 0x27, 0x28, *range(0x30,0x38)}
    selected = None
    for frame, flag, payload in command_groups(raw):
        if flag & ~0x18:
            raise ValueError(f"Unknown control bits at frame {frame}")
        if flag & 0x10:
            deselected += len(payload)
            selected = None
            continue
        if not flag & 8:
            if len(payload) != 2 or payload[0] != 0:
                if not survey:
                    raise ValueError(f"Invalid command framing at {frame}")
                invalid.append((frame, "framing", len(payload)))
                selected = None
            else:
                selected = payload[1]
            continue
        if len(payload) == 2 and (selected in (0x01, 0x44, 0x45, 0x46, 0x4E, 0x4F) or (power_on and selected in controls)):
            regs[selected] = int.from_bytes(payload, "big")
            require_cursor.discard(selected)
            if power_on and selected in controls:
                initialization[hex(selected)] += 1
        elif selected == 0x22:
            if not all(r in regs for r in (0x44, 0x45, 0x46, 0x4E, 0x4F)):
                invalid.append((frame, "incomplete window", len(payload)))
                if not survey:
                    raise ValueError("Pixel window started before register setup")
                continue
            x0, x1 = regs[0x45], regs[0x46]
            y0, y1 = regs[0x44] & 255, regs[0x44] >> 8
            x, y = regs[0x4E], regs[0x4F]
            if not (0 <= x0 <= x <= x1 < w and 0 <= y0 <= y <= y1 < h) or len(payload) % 3:
                invalid.append((frame, "bounds or triplets", len(payload)))
                if not survey:
                    raise ValueError(f"Invalid pixel rectangle at {frame}")
                continue
            if require_cursor:
                raise ValueError(f"Unknown cursor after full-screen overflow at frame {frame}")
            capacity = (y1 - y) * (x1 - x0 + 1) + x1 - x + 1
            overflow = len(payload)//3 - capacity
            if overflow > 0 and power_on:
                if (x0, x1, y0, y1, x, y) != (0, w-1, 0, h-1, 0, 0) or payload != payload[:3]*(len(payload)//3):
                    raise ValueError(f"Unresolved pixel values beyond the window at frame {frame}")
                excess.append(dict(frame=frame, legalPixels=capacity, extraTriplets=overflow, color=payload[:3].hex()))
                require_cursor = {0x4e, 0x4f}
                if power_on == 'clip':
                    payload = payload[:3*capacity]
            elif overflow > 0:
                invalid.append((frame, "window overrun", len(payload)))
                if not survey:
                    raise ValueError(f"Write exceeds pixel window at {frame}")
                continue
            windows += 1
            bgr = regs.get(0x01, 0) & 0x0800
            for i in range(0, len(payload), 3):
                k = 4 * (y*w+x)
                color = payload[i:i+3]
                buf[k:k+3] = color[::-1] if bgr else color
                buf[k+3] = 255
                writes += 1
                x += 1
                if x > x1:
                    y += 1
                    x = x0
                    if power_on == 'wrap' and overflow > 0 and y > y1:
                        y = y0
            regs[0x4E], regs[0x4F] = x, y
        else:
            key = "orphan" if selected is None else hex(selected)
            unknown[key] += len(payload)
            if not survey:
                raise ValueError(f"Unexpected data for {key} at {frame}")
        selected = None
    stride = 4*w
    payload = b"".join(b"\0" + buf[i:i+stride] for i in range(0,len(buf),stride))
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,6,0,0,0)) + chunk(b"IDAT",zlib.compress(payload,9)) + chunk(b"IEND",b"")
    if destination:
        destination.write_bytes(png)
    return {"frames": len(raw)//2, "pixelWrites": writes, "windows": windows, "painted": sum(buf[3::4])//255,
            "rgbaSha256":hashlib.sha256(buf).hexdigest(), "deselected":deselected,
            "unmodeledRegisterBytes":dict(unknown), "rejectedGroups":len(invalid), "firstRejected":invalid[:8],
            **({"initializationWrites":dict(initialization),"uniformWindowOverflow":excess,"excessHandling":power_on} if power_on else {})}, buf


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wire", type=Path)
    parser.add_argument("png", type=Path)
    parser.add_argument("--survey", action="store_true", help="Count initialization traffic outside the observed drawing-register subset")
    parser.add_argument("--power-on", choices=("clip","wrap"), help="Decode reset traffic and handle identical excess full-screen pixels with the selected boundary policy")
    parser.add_argument("--frames", type=int, help="Stop at this number of complete SPI frames, such as a dispatcher return in result.json")
    args = parser.parse_args()
    raw = gzip.decompress(args.wire.read_bytes())
    if args.frames is not None:
        if not 0 < args.frames <= len(raw)//2:
            parser.error("--frames is outside the supplied capture")
        raw = raw[:2*args.frames]
    result, _ = render(raw,args.png,survey=args.survey,power_on=args.power_on)
    print(json.dumps(result))
