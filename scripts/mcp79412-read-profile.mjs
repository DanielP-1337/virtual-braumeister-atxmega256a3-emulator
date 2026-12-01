import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Each reply is indexed by the events that the master has already put on the
// wire. A failed look-ahead or a repeated query cannot consume another byte.
export function mcp79412ReadProfile(profile) {
  const { transactions, captureSha256, sampleRate } = profile;
  if (!Array.isArray(transactions) || !transactions.length || !/^[0-9a-f]{64}$/.test(captureSha256) ||
      !Number.isSafeInteger(sampleRate) || sampleRate <= 0) throw new Error('Invalid MCP79412 capture profile');
  const events = [], replies = new Map(), summary = [];
  function offer(request, answer) {
    const n = events.length;
    if (!replies.has(n)) replies.set(n, []);
    replies.get(n).push({ request, answer });
  }
  let end = -1;
  for (const { address, register, start, stop, data } of transactions) {
    if (![0x57, 0x6f].includes(address) || !Number.isInteger(register) || register < 0 || register > 255 ||
        !Array.isArray(data) || !data.length || data.length > 256 || !data.every(v => Number.isInteger(v) && v >= 0 && v <= 255) ||
        !Number.isSafeInteger(start) || !Number.isSafeInteger(stop) || start <= end || stop <= start) {
      throw new Error('Invalid captured random-read transaction');
    }
    end = stop;
    summary.push({ address, register, startSample: start, stopSample: stop, bytes: data.length });
    offer({ action: 'address', address, read: false, repeated: false }, true);
    events.push({ action: 'start' }, { action: 'address', address, addressByte: address << 1, read: false, ack: true });
    const pointer = { action: 'write', address, index: 0, value: register };
    offer(pointer, true);
    events.push({ ...pointer, ack: true });
    offer({ action: 'address', address, read: true, repeated: true }, true);
    offer({ action: 'read', address, index: 0 }, data[0]);
    events.push({ action: 'repeated-start' }, { action: 'address', address, addressByte: address << 1 | 1, read: true, ack: true });
    for (const [index, value] of data.entries()) {
      const read = { action: 'read', address, index };
      events.push({ ...read, value });
      if (index + 1 < data.length) offer({ ...read, index: index + 1 }, data[index + 1]);
      events.push({ action: 'master-ack', address, ack: index + 1 < data.length });
    }
    events.push({ action: 'stop' });
  }
  const matches = (actual, expected) => actual && Object.entries(expected).every(([key, value]) => actual[key] === value);
  return {
    report: { provenance: 'capture-profile', peripheral: 'TWIE', captureSha256, sampleRate, transactions: summary },
    respond(request, history) {
      if (!Array.isArray(history)) return undefined;
      const choices = replies.get(history.length);
      if (!choices || !history.every((event, index) => matches(event, events[index]))) return undefined;
      return choices.find(({ request: expected }) => matches(request, expected))?.answer;
    },
  };
}

export function loadMcp79412ReadProfile(path) {
  const raw = readFileSync(path);
  const peer = mcp79412ReadProfile(JSON.parse(raw.toString('utf8').replace(/^\uFEFF/, '')));
  peer.report.profileSha256 = createHash('sha256').update(raw).digest('hex');
  return peer;
}
