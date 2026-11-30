"""Decode the logical draw windows recorded while running BrewControl's menu branch."""

import argparse
import gzip
import hashlib
import json
import struct
import zlib
from pathlib import Path


def png_chunk(kind, data):
    checksum = zlib.crc32(kind + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", checksum)


def decode(capture, operations):
    assert hashlib.sha256(capture).hexdigest() == operations["wireSha256"]
    assert len(capture) == 2 * operations["frames"]
    flag, mosi = capture[::2], capture[1::2]
    registers = {}
    windows = []
    draws = [o for o in operations["operations"] if o["pc"] in (0x8088, 0x8063)]
    assert draws and draws[0]["frame"] == 0
    for index, op in enumerate(draws):
        start = op["frame"]
        end = draws[index + 1]["frame"] if index + 1 < len(draws) else len(mosi)
        number = op["r24"] & 0xFF
        assert mosi[start:start + 2] == bytes((0, number)) and flag[start:start + 2] == bytes(2)
        assert flag[start + 2:end] == bytes([8]) * (end - start - 2)
        if op["pc"] == 0x8088:
            assert number in (0x44, 0x45, 0x46, 0x4E, 0x4F) and end == start + 4
            value = int.from_bytes(mosi[start + 2:end], "big")
            assert value == op["r22"]
            registers[number] = value
            continue
        assert number == 0x22
        left, right = registers[0x45], registers[0x46]
        top, bottom = registers[0x44] & 255, registers[0x44] >> 8
        assert (left, top) == (registers[0x4E], registers[0x4F])
        assert 0 <= left <= right < 1024 and 0 <= top <= bottom <= 255
        data = mosi[start + 2:end]
        width = right - left + 1
        assert data and len(data) % (3 * width) == 0
        height = len(data) // (3 * width)
        assert height <= bottom - top + 1
        windows.append((left, top, right, bottom, height, data))

    rectangle_entries = [o for o in operations["operations"] if o["pc"] == 0x8160]
    assert len(rectangle_entries) == 2
    for op, window in zip(rectangle_entries, windows[:2]):
        assert (op["r24"], op["r22"], op["r20"], op["r18"]) == window[:4]
        assert window[4] == window[3] - window[1] + 1
    width = max(w[2] for w in windows) + 1
    height = max(w[3] for w in windows) + 1
    pixels = bytearray(width * height * 4)
    colors = set()
    emitted = 0
    for left, top, right, _, lines, data in windows:
        for i in range(len(data) // 3):
            row, col = divmod(i, right - left + 1)
            assert row < lines
            color = data[3 * i:3 * i + 3]
            assert color[0] == color[1] == color[2]
            colors.add(color.hex())
            dest = ((top + row) * width + left + col) * 4
            pixels[dest:dest + 4] = color + b"\xff"
            emitted += 1
    stride = 4 * width
    scanlines = b"".join(b"\0" + pixels[i:i + stride] for i in range(0, len(pixels), stride))
    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", header) + png_chunk(b"IDAT", zlib.compress(scanlines, 9)) + png_chunk(b"IEND", b"")
    return png, {"width": width, "height": height, "windows": len(windows), "transmittedPixels": emitted,
                 "distinctDrawnPixels": sum(pixels[3::4]) // 255, "wireColors": sorted(colors),
                 "rgbaSha256": hashlib.sha256(pixels).hexdigest()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wire", type=Path, help="Gzip capture of PORTC control bits and MOSI bytes")
    parser.add_argument("operations", type=Path, help="Matching firmware drawing-call trace")
    parser.add_argument("png", type=Path, help="Destination for the logical drawing, with unwritten pixels transparent")
    args = parser.parse_args()
    png, info = decode(gzip.decompress(args.wire.read_bytes()), json.loads(args.operations.read_bytes()))
    args.png.write_bytes(png)
    print(json.dumps(info))
