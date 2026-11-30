function hexByte(spec, format) {
  if (spec === undefined) return undefined;
  if (typeof spec !== 'string' || !/^0x[\da-f]{2}$/i.test(spec)) throw new Error('Expected ' + format);
  return Number(spec);
}

function ackValue(spec, option) {
  if (spec === undefined) return undefined;
  if (typeof spec !== 'string' || !/^(ack|nack)$/i.test(spec)) throw new Error('Expected ' + option + ' as ACK or NACK');
  return spec.toLowerCase() === 'ack';
}

function euiReadPlan(spec, nextSpec) {
  if (spec === undefined) {
    if (nextSpec !== undefined) throw new Error('--synthetic-twie-eui-next-bytes requires the first EUI byte');
    return null;
  }
  const fields = typeof spec === 'string' ? spec.split(',') : [];
  const replies = fields.slice(0, 3).map(field => field.toLowerCase());
  if (!fields.length || fields.length > 4 || replies.some(reply => !['ack', 'nack'].includes(reply)) ||
      replies.some((reply, index) => reply === 'nack' && index + 1 < fields.length)) {
    throw new Error('Expected --synthetic-twie-eui-read as write ACK/NACK, optional offset ACK/NACK, read ACK/NACK, and first hex byte, ending at any phase');
  }
  const [writeAddressAck, offsetAck, readAddressAck] = replies.map(reply => reply === 'ack');
  const firstByte = hexByte(fields[3], 'the first EUI read byte as 0x00 through 0xFF');
  const additionalBytes = byteList(nextSpec, '--synthetic-twie-eui-next-bytes');
  if (additionalBytes.length && (firstByte === undefined || additionalBytes.length > 7)) {
    throw new Error('--synthetic-twie-eui-next-bytes requires the first EUI byte and accepts up to seven more bytes');
  }
  return { address: 0x57, offset: 0xf0, writeAddressAck, ...(offsetAck !== undefined && { offsetAck }),
    ...(readAddressAck !== undefined && { readAddressAck }), ...(firstByte !== undefined && { firstByte }),
    ...(additionalBytes.length > 0 && { additionalBytes }) };
}

function byteList(spec, option) {
  if (spec === undefined) return [];
  const format = option + ' as comma-separated hex bytes';
  if (typeof spec !== 'string') throw new Error('Expected ' + format);
  return spec.split(',').map(byte => hexByte(byte, format));
}

function nextRtcPlan(spec, previousBytes) {
  if (spec === undefined) return undefined;
  const option = '--synthetic-twie-next-rtc';
  const fields = typeof spec === 'string' ? spec.split(',') : [];
  if (!fields.length || fields.length > 11 || previousBytes.length < 8) {
    throw new Error(option + ' requires the eight preceding RTC bytes and accepts three ACK/NACK phases followed by up to eight bytes');
  }
  const acks = fields.slice(0, 3).map(field => ackValue(field, option));
  const nackAt = acks.indexOf(false);
  if (nackAt !== -1 && nackAt !== fields.length - 1) throw new Error(option + ' ends at its first NACK');
  const readBytes = fields.slice(3).map(field => hexByte(field, option + ' data bytes in 0xNN format'));
  return { addressByte: 0xde, ack: acks[0], ...(acks.length > 1 && { offset: 0, offsetAck: acks[1] }),
    ...(acks.length > 2 && { readAddressByte: 0xdf, readAddressAck: acks[2] }), ...(readBytes.length > 0 && { readBytes }) };
}

// Up to this point the last received byte has no committed master ACK.
function matchesReadPrefix(transfer, readAddress, bytes, count) {
  if (transfer.length !== 4 + 2 * count) return false;
  const address = readAddress >>> 1;
  const restart = transfer[3], readAck = transfer[4];
  if (restart.action !== 'repeated-start' || readAck.action !== 'address' || readAck.address !== address ||
      readAck.addressByte !== readAddress || readAck.read !== true || readAck.ack !== true) return false;
  for (let i = 0; i < count; i++) {
    const received = transfer[5 + 2 * i];
    if (received.action !== 'read' || received.address !== address || received.index !== i || received.value !== bytes[i]) return false;
    if (i + 1 < count) {
      const ack = transfer[6 + 2 * i];
      if (ack.action !== 'master-ack' || ack.address !== address || ack.ack !== true) return false;
    }
  }
  return true;
}

function nextReadByte(request, transfer, readAddress, bytes) {
  const index = request.index;
  if (request.action !== 'read' || request.address !== (readAddress >>> 1) || !Number.isInteger(index) ||
      index < 1 || index >= bytes.length) return undefined;
  return matchesReadPrefix(transfer, readAddress, bytes, index) ? bytes[index] : undefined;
}

function acknowledgedWriteAddress(event, address) {
  return event?.action === 'address' && event.address === address && event.addressByte === (address << 1) &&
    event.read === false && event.ack === true;
}

function matchesCompletedRead(transfer, address, offset, bytes) {
  if (transfer.length !== 6 + 2 * bytes.length) return false;
  const [start, writeAddress, pointer] = transfer, nack = transfer.at(-2);
  return start.action === 'start' && acknowledgedWriteAddress(writeAddress, address) &&
    pointer.action === 'write' && pointer.address === address && pointer.index === 0 && pointer.value === offset && pointer.ack === true &&
    matchesReadPrefix(transfer.slice(0, -2), (address << 1) | 1, bytes, bytes.length) &&
    nack.action === 'master-ack' && nack.address === address && nack.ack === false && transfer.at(-1).action === 'stop';
}

function rtcAfterIdentifierResponse(plan, nextRtc, request, history, openingBytes, identifier) {
  const rtc = 0x6f;
  const endRtc = history.findIndex(event => event.action === 'stop');
  const endIdentifier = history.findIndex((event, index) => index > endRtc && event.action === 'stop');
  if (endRtc < 0 || endIdentifier < 0 ||
      !matchesCompletedRead(history.slice(0, endRtc + 1), rtc, 0, openingBytes) ||
      !matchesCompletedRead(history.slice(endRtc + 1, endIdentifier + 1), 0x57, 0xf0, identifier)) return undefined;
  let transfer = history.slice(endIdentifier + 1);
  if (nextRtc) {
    const end = transfer.findIndex(event => event.action === 'stop');
    if (end >= 0) {
      if (!matchesCompletedRead(transfer.slice(0, end + 1), rtc, 0, plan.readBytes.slice(0, 8))) return undefined;
      transfer = transfer.slice(end + 1);
      plan = nextRtc;
    }
  }
  if (!transfer.length && request.action === 'address' && request.read === false && request.repeated === false) return plan.ack;
  if (!plan.ack || transfer[0]?.action !== 'start' || !acknowledgedWriteAddress(transfer[1], rtc)) return undefined;
  if (transfer.length === 2 && request.action === 'write' && request.index === 0 && request.value === 0) return plan.offsetAck;
  const pointer = transfer[2];
  if (!plan.offsetAck || pointer?.action !== 'write' || pointer.address !== rtc ||
      pointer.index !== 0 || pointer.value !== 0 || pointer.ack !== true) return undefined;
  if (transfer.length === 3) {
    if (request.action === 'address' && request.read === true && request.repeated === true) return plan.readAddressAck;
    if (request.action === 'read' && request.index === 0 && plan.readAddressAck) return plan.readBytes?.[0];
  }
  if (plan.readBytes) return nextReadByte(request, transfer, 0xdf, plan.readBytes);
  return undefined;
}

function euiResponse(plan, request, history) {
  // The eight-byte opening RTC read ends with data index 7, a master NACK, and STOP.
  // Scope this input to the single transaction immediately following that STOP.
  const stop = history.findIndex(event => event.action === 'stop');
  if (stop < 3 || request.address !== plan.address) return undefined;
  const last = history[stop - 2], end = history[stop - 1];
  if (history[0].action !== 'start' || history[1].addressByte !== 0xde ||
      last.action !== 'read' || last.address !== 0x6f || last.index !== 7 ||
      end.action !== 'master-ack' || end.address !== 0x6f || end.ack !== false) return undefined;
  const transfer = history.slice(stop + 1);
  if (!transfer.length && request.action === 'address' && !request.read && !request.repeated) return plan.writeAddressAck;
  const [start, address, offset] = transfer;
  if (start?.action !== 'start' || address?.action !== 'address' || address.addressByte !== 0xae || address.ack !== true) return undefined;
  if (transfer.length === 2 && request.action === 'write' && request.index === 0 && request.value === plan.offset) return plan.offsetAck;
  if (transfer.length < 3 || offset.action !== 'write' || offset.address !== plan.address ||
      offset.index !== 0 || offset.value !== plan.offset || offset.ack !== true) return undefined;
  if (transfer.length === 3) {
    if (request.action === 'address' && request.repeated && request.read) return plan.readAddressAck;
    if (request.action === 'read' && request.index === 0 && plan.readAddressAck === true) return plan.firstByte;
  }
  if (plan.additionalBytes) return nextReadByte(request, transfer, 0xaf, [plan.firstByte, ...plan.additionalBytes]);
  return undefined;
}

export function twieAddressAck(spec, firstDataSpec, { repeatedReadAck, firstReadByte, secondReadByte, thirdReadByte, additionalReadBytes,
  euiRead, euiNextBytes, afterEuiRtcAddress, afterEuiRtcOffset, afterEuiRtcReadAddress, afterEuiRtcReadBytes, nextRtc } = {}) {
  const addressByte = hexByte(spec, '--synthetic-twie-address-ack as one hex address byte including the direction bit');
  const data = hexByte(firstDataSpec, '--synthetic-twie-first-data-ack as one hex data byte');
  const readAddress = hexByte(repeatedReadAck, '--synthetic-twie-read-address-ack as one hex address byte');
  const received = hexByte(firstReadByte, '--synthetic-twie-first-read-byte as one hex data byte');
  const second = hexByte(secondReadByte, '--synthetic-twie-second-read-byte as one hex data byte');
  const third = hexByte(thirdReadByte, '--synthetic-twie-third-read-byte as one hex data byte');
  const additional = byteList(additionalReadBytes, '--synthetic-twie-additional-read-bytes');
  const address = addressByte >>> 1, read = Boolean(addressByte & 1);
  if (data !== undefined && (addressByte === undefined || read)) throw new Error('The first data ACK requires an initial write address ACK');
  if (readAddress !== undefined && (data === undefined || readAddress !== (addressByte | 1))) {
    throw new Error('The repeated read ACK requires the first write data ACK and the read address of the same peer');
  }
  if (received !== undefined && readAddress === undefined) throw new Error('The first read byte requires a repeated read address ACK');
  if (second !== undefined && received === undefined) throw new Error('The second read byte requires the first read byte');
  if (third !== undefined && second === undefined) throw new Error('The third read byte requires the second read byte');
  if (additional.length && third === undefined) throw new Error('Additional read bytes require the third read byte');
  const eui = euiReadPlan(euiRead, euiNextBytes);
  if (eui && (addressByte !== 0xde || data !== 0 || readAddress !== 0xdf || additional.length < 5)) {
    throw new Error('The EUI read follows the opening eight-byte RTC read at 0x6F offset 0x00');
  }
  let rtcAfterEui;
  const rtcAck = ackValue(afterEuiRtcAddress, '--synthetic-twie-after-eui-rtc-address');
  const offsetAck = ackValue(afterEuiRtcOffset, '--synthetic-twie-after-eui-rtc-offset');
  const readAddressAck = ackValue(afterEuiRtcReadAddress, '--synthetic-twie-after-eui-rtc-read-address');
  const rtcBytes = byteList(afterEuiRtcReadBytes, '--synthetic-twie-after-eui-rtc-read-bytes');
  if (offsetAck !== undefined && rtcAck !== true) throw new Error('The RTC offset response requires its own address ACK after the EUI read');
  if (readAddressAck !== undefined && offsetAck !== true) throw new Error('The RTC read address response requires its own offset ACK after the EUI read');
  if (rtcBytes.length && readAddressAck !== true) throw new Error('The RTC data requires its own read address ACK after the EUI read');
  if (rtcAck !== undefined) {
    if (eui?.additionalBytes?.length !== 7) throw new Error('The RTC address after the EUI read requires all eight identifier bytes');
    rtcAfterEui = { addressByte: 0xde, ack: rtcAck, ...(offsetAck !== undefined && { offset: 0, offsetAck }),
      ...(readAddressAck !== undefined && { readAddressByte: 0xdf, readAddressAck }), ...(rtcBytes.length > 0 && { readBytes: rtcBytes }) };
  }
  const subsequentRtc = nextRtcPlan(nextRtc, rtcBytes);
  if (addressByte === undefined) return null;
  const firstWrite = data === undefined ? null : { index: 0, value: data, ack: true };
  const repeatedRead = readAddress === undefined ? null : { addressByte: readAddress, ack: true,
    ...(received !== undefined && { firstByte: received }), ...(second !== undefined && { secondByte: second }),
    ...(third !== undefined && { thirdByte: third }), ...(additional.length > 0 && { additionalBytes: additional }) };
  const readBytes = [received, second, third, ...additional];
  const identifier = rtcAfterEui && [eui.firstByte, ...eui.additionalBytes];
  return {
    report: { provenance: 'synthetic', peripheral: 'TWIE', phase: 'initial-address', addressByte, address, read, ack: true,
      ...(firstWrite && { firstWrite }), ...(repeatedRead && { repeatedRead }), ...(eui && { euiRead: eui }), ...(rtcAfterEui && { rtcAfterEui }),
      ...(subsequentRtc && { nextRtc: subsequentRtc }) },
    respond(request, history) {
      if (eui && request.address === eui.address && Array.isArray(history)) return euiResponse(eui, request, history);
      if (rtcAfterEui && request.address === address && Array.isArray(history)) {
        const response = rtcAfterIdentifierResponse(rtcAfterEui, subsequentRtc, request, history, readBytes.slice(0, 8), identifier);
        if (response !== undefined) return response;
      }
      const committedBusEvents = Array.isArray(history) ? history.length : history;
      // The master asks before committing START. A retry of a rejected command sees the same evidence.
      if (committedBusEvents === 0 && request.action === 'address' && !request.repeated &&
          request.address === address && request.read === read) return true;
      // At this point only START and the initial address have reached the wire.
      if (firstWrite && committedBusEvents === 2 && request.action === 'write' && request.address === address &&
          request.index === firstWrite.index && request.value === firstWrite.value) return true;
      if (!repeatedRead || !Array.isArray(history) || request.address !== address || history.length < 3) return undefined;
      const [start, initial, written] = history;
      if (start.action !== 'start' || initial.action !== 'address' || initial.addressByte !== addressByte || initial.ack !== true ||
          written.action !== 'write' || written.address !== address || written.index !== 0 || written.value !== data || written.ack !== true) return undefined;
      if (history.length === 3) {
        if (request.action === 'address' && request.repeated === true && request.read === true) return true;
        if (request.action === 'read' && request.index === 0) return received;
        return undefined;
      }
      return nextReadByte(request, history, readAddress, readBytes);
    },
  };
}
