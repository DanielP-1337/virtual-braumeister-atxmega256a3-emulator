"""Export acknowledged MCP79412 register reads from PulseView D0=SDA, D1=SCL."""
import argparse
import configparser
import hashlib
import json
from pathlib import Path
import re
import zipfile


def decode(path):
    states = bytes(i & 3 for i in range(256))
    changed = [re.compile(b'[^' + bytes([i]) + b']') for i in range(4)]
    previous = None
    packet = None
    pointer = None
    transactions = []
    offset = 0
    with zipfile.ZipFile(path) as archive:
        meta = configparser.ConfigParser(interpolation=None)
        meta.read_string(archive.read('metadata').decode())
        device = meta['device 1']
        rate = re.fullmatch(r'([0-9]+(?:\.[0-9]+)?)\s*(Hz|kHz|MHz)', device['samplerate'], re.I)
        if not rate or int(device['unitsize']) != 1:
            raise ValueError('Expected one-byte logic samples and a declared samplerate')
        hz = float(rate[1]) * {'hz': 1, 'khz': 1000, 'mhz': 1000000}[rate[2].lower()]
        if not hz.is_integer() or hz <= 0:
            raise ValueError('Invalid sample rate')
        base = re.escape(device['capturefile'])
        entries = [(int(m[1]), name) for name in archive.namelist()
                   if (m := re.fullmatch(base + r'-(\d+)', name))]
        entries.sort()
        if not entries or [n for n, _ in entries] != list(range(1, len(entries) + 1)):
            raise ValueError('Missing or duplicated logic sample chunks')
        for _, name in entries:
            data = archive.read(name).translate(states)
            pos = 0
            if previous is None and data:
                previous = data[0]
                pos = 1
            while pos < len(data):
                hit = changed[previous].search(data, pos)
                if hit is None:
                    break
                pos = hit.start()
                state = data[pos]
                tick = offset + pos
                edges = state ^ previous
                if edges == 1 and state & 2:
                    start = (state & 1) == 0
                    if packet:
                        contents = packet['bytes']
                        if len(packet['bits']) > 1:
                            raise ValueError(f'Incomplete byte before bus boundary at sample {tick}')
                        if start:
                            if pointer or len(contents) != 2 or contents[0][0] not in (0xae, 0xde) or any(ack for _, ack in contents):
                                raise ValueError(f'Expected an acknowledged MCP79412 register offset at sample {tick}')
                            pointer = (contents[0][0] >> 1, contents[1][0], packet['start'])
                        else:
                            if not pointer or len(contents) < 2:
                                raise ValueError(f'Expected a repeated START and read at sample {tick}')
                            address, register, first = pointer
                            if contents[0] != ((address << 1) | 1, 0) or any(ack for _, ack in contents[1:-1]) or contents[-1][1] != 1:
                                raise ValueError(f'Invalid random-read address or acknowledgment at sample {tick}')
                            transactions.append(dict(address=address, register=register, start=first,
                                stop=tick, data=[value for value, _ in contents[1:]]))
                    if not packet or not start:
                        pointer = None
                    packet = {'start': tick, 'bytes': [], 'bits': []} if start else None
                elif edges & 2 and state & 2 and packet:
                    bits = packet['bits']
                    bits.append(state & 1)
                    if len(bits) == 9:
                        value = sum(bit << (7 - i) for i, bit in enumerate(bits[:8]))
                        packet['bytes'].append((value, bits[8]))
                        bits.clear()
                previous = state
                pos += 1
            offset += len(data)
    if packet or pointer:
        raise ValueError('Capture ends during a bus transaction')
    if not transactions:
        raise ValueError('No complete acknowledged MCP79412 register read')
    with path.open('rb') as stream:
        digest = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return dict(captureSha256=digest.hexdigest(), sampleRate=int(hz), samples=offset, transactions=transactions)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('capture', type=Path)
    parser.add_argument('profile', type=Path, help='Local JSON output containing the measured bytes')
    args = parser.parse_args()
    profile = decode(args.capture)
    with args.profile.open('x', encoding='utf-8') as stream:
        json.dump(profile, stream, indent=2)
        stream.write('\n')
    print(f"Decoded {len(profile['transactions'])} register reads.")
