import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseHex } from '../../src/hex.mjs';
import { ExecutionFault, XmegaCPU } from '../../src/xmega.mjs';
import { NVMController } from '../../src/peripherals/nvm.mjs';

// The word PCs and byte addresses below describe the released BrewControl 1.1.27 image.
const [file, experiment] = process.argv.slice(2);
assert.ok(file && ['dispatch', 'title', 'serial-reply', 'startup-delay', 'startup-poll', 'receive-timeout', 'rtc-record-selector'].includes(experiment),
  'Usage: node verification/menu/verify-main-menu.mjs FIRMWARE.hex dispatch|title|serial-reply|startup-delay|startup-poll|receive-timeout|rtc-record-selector');
const bytes = readFileSync(file);
const firmwareSha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(firmwareSha256, 'c5cea66ff95f62b9e487559d9b2177b84956033854a54ea670a7927731c71847');
const image = parseHex(bytes.toString('utf8'));
const base = 0x2000;
const titleDestination = 0x460f;
const titleCopied = 0x10eb4;

function verifyTitles() {
  const titles = ['Hauptmenü', 'Main menu', 'Sommaire', 'Menú principal'];
  const rows = titles.map((title, language) => {
    const cpu = new XmegaCPU(image);
    cpu.pc = 0x10ea6;
    cpu.sram[0x20e7 - base] = language;
    cpu.sram[0x20e8 - base] = 0;
    const expected = Buffer.from(title + '\0', 'latin1');
    const pointer = image.flash[0xd3e2 + 2 * language] | (image.flash[0xd3e3 + 2 * language] << 8);
    const copied = [];
    while (cpu.pc !== titleCopied) {
      assert.ok(cpu.steps < 180, 'Title copy did not return');
      const event = cpu.step();
      if (event.before.pcWord === 0x14d42) {
        const stores = event.accesses.filter(a => a.space === 'sram' && a.kind === 'write');
        assert.equal(stores.length, 1);
        assert.equal(stores[0].addressByte, titleDestination + copied.length);
        copied.push(stores[0].value);
      }
    }
    assert.equal(cpu.sp, 0x5fff);
    assert.deepEqual(Buffer.from(copied), expected);
    assert.deepEqual(Buffer.from(image.flash.slice(pointer, pointer + copied.length)), expected);
    const offset = titleDestination - base;
    assert.deepEqual(Buffer.from(cpu.sram.slice(offset, offset + copied.length)), expected);
    assert.deepEqual([cpu.sram[offset - 1], cpu.sram[offset + copied.length]], [0xa5, 0xa5]);
    return {language, title, flashByte: pointer, bytesWritten: copied.length, instructions: cpu.steps, clocks: cpu.cycles};
  });
  return {headline: 'The firmware copied all four localized menu titles, including the terminator, to SRAM 0x460F and returned to word PC 0x010EB4.',
    entryWordPc: 0x10ea6, returnWordPc: titleCopied, destination: titleDestination, rows};
}

function verifyDispatcher() {
  const cpu = new XmegaCPU(image);
  const stateAddress = 0x3221, modeAddress = 0x4577, menuBranch = 0xd87c;
  const inputs = new Set([stateAddress, stateAddress + 1, modeAddress, modeAddress + 1]);
  const direct = pc => (pc >= 0xd5b3 && pc <= 0xd5e1) || (pc >= 0xd78a && pc <= 0xd78f);
  function split(word, address) {
    cpu.sram[address - base] = word & 255;
    cpu.sram[address + 1 - base] = word >>> 8;
  }
  function route(state, mode) {
    cpu.r.fill(0); cpu.pc = 0xd5b3; cpu.sp = 0x5fff; cpu.sreg = 0; cpu.steps = 0; cpu.cycles = 0;
    split(state, stateAddress); split(mode, modeAddress);
    while (direct(cpu.pc)) {
      assert.ok(cpu.steps < 40, 'Unexpected loop in direct decision path');
      for (const a of cpu.step().accesses) {
        if (a.kind === 'read') assert.ok(a.space === 'sram' && inputs.has(a.addressByte));
        if (a.kind === 'write') assert.ok(a.space === 'sram' &&
          [0x5fff, 0x5ffe, modeAddress, modeAddress + 1].includes(a.addressByte));
      }
    }
    return cpu.pc;
  }
  const rows = [];
  for (const sweep of ['state with mode zero', 'mode with state zero', 'mode with state one']) {
    const stops = new Map(), digest = createHash('sha256'), record = Buffer.alloc(6);
    let menuHits = 0;
    for (let word = 0; word <= 0xffff; word++) {
      const state = sweep === 'state with mode zero' ? word : Number(sweep === 'mode with state one');
      const mode = sweep === 'state with mode zero' ? 0 : word;
      const pc = route(state, mode);
      assert.equal(pc === menuBranch, state <= 1 && ![2, 3, 4].includes(mode));
      stops.set(pc, (stops.get(pc) ?? 0) + 1);
      if (pc === menuBranch) menuHits++;
      record.writeUInt16LE(word); record.writeUInt32LE(pc, 2); digest.update(record);
    }
    rows.push({sweep, executions: 65536, menuHits, firstExitWordPcCounts: Object.fromEntries(stops),
      routeSha256: digest.digest('hex')});
  }
  return {headline: 'The direct menu branch at word PC 0x00D87C was reached for states 0 and 1 with mode zero. For each of these states, modes 2, 3, and 4 took other routes in a sweep of all 65,536 mode words.',
    entryWordPc: 0xd5b3, menuBranch, stateAddress, modeAddress, executions: 196608, distinctInputPairs: 196606, rows};
}

function verifySerialReply() {
  const cpu = new XmegaCPU(image);
  const slot = 0x4001, retryDelay = 0xe1cd, echo = 0xe1e3;
  function classify(status, byte) {
    cpu.pc = 0xe1c7; cpu.steps = 0; cpu.cycles = 0; cpu.sreg = 0;
    cpu.setPair(24, status); cpu.setPair(28, slot - 1);
    cpu.sram[slot - base] = byte;
    let reads = 0;
    while (cpu.pc !== retryDelay && cpu.pc !== echo) {
      assert.ok(cpu.steps < 8);
      for (const access of cpu.step().accesses) {
        if (access.kind === 'read') {
          assert.deepEqual([access.space, access.addressByte, access.value], ['sram', slot, byte]);
          reads++;
        }
      }
    }
    assert.equal(reads, Number(status === 1));
    return cpu.pc;
  }
  for (let status = 0; status <= 0xffff; status++) {
    assert.equal(classify(status, 0x55), status === 1 ? echo : retryDelay);
  }
  for (let payload = 0; payload <= 255; payload++) {
    assert.equal(classify(1, payload), payload === 0x55 ? echo : retryDelay);
  }
  cpu.pc = echo;
  while (cpu.pc !== 0xe1e6) cpu.step();
  assert.deepEqual([cpu.r[22], cpu.pair(24)], [0x55, 0x357e]);
  cpu.step();
  assert.equal(cpu.pc, 0x13390);
  for (let attempt = 1; attempt <= 10; attempt++) {
    cpu.pc = 0xe1d6; cpu.r[17] = attempt;
    for (let i = 0; i < 3; i++) cpu.step();
    assert.equal(cpu.pc, attempt === 10 ? 0xe1d9 : 0xe1bd);
  }
  return {headline: 'After sending 0x1C, receive status 1 and payload 0x55 select the firmware echo. The other 255 payloads enter the retry delay. The normal timeout counter exits after ten attempts.',
    entryWordPc: 0xe1c7, statusWordsTested: 65536, receivedBytesTestedWithStatusOne: 256, distinctPairs: 65791,
    echoWordPc: echo, transmitWordPc: 0x13390, retryDelayWordPc: retryDelay, checkedRetryCounters: 10};
}

function verifyStartupDelay() {
  const cpu = new XmegaCPU(image);
  cpu.pc = 0x7e92;
  let iterations = 0, firstRemaining, lastRemaining;
  while (cpu.pc !== 0x7e9b) {
    assert.ok(cpu.steps < 13000000);
    const event = cpu.step();
    if (event.before.pcWord === 0x7e98) {
      const r = event.before.registers;
      const remaining = r[25] | (r[26] << 8) | (r[27] << 16);
      if (iterations === 0) firstRemaining = remaining;
      else assert.equal(remaining, lastRemaining - 1);
      assert.equal(cpu.pc, remaining ? 0x7e95 : 0x7e99);
      iterations++; lastRemaining = remaining;
    }
  }
  assert.deepEqual([firstRemaining, lastRemaining, iterations, cpu.cycles], [3199998, 0, 3199999, 16000000]);
  return {headline: 'The foreground delay at word PC 0x007E92 ran 3,199,999 iterations and retired in exactly 16,000,000 core clocks with interrupts unscheduled.',
    entryWordPc: 0x7e92, nextWordPc: cpu.pc, iterations, firstRemaining, lastRemaining, instructions: cpu.steps, clocks: cpu.cycles};
}

function verifyStartupPoll() {
  const cpu = new XmegaCPU(image);
  const firstIndex = 0x4181, secondIndex = 0x4183, polls = 0x418d, flag = 0x2bc1;
  const pollEntry = 0x7ead, parserCall = 0x7eb3, emptyQueue = 0x7eb9, retry = 0x7ea3, exit = 0x7ecc;
  function until(stops) {
    const start = cpu.steps;
    while (!stops.includes(cpu.pc)) {
      assert.ok(cpu.steps - start < 90, 'Unexpected instruction path in the startup poll');
      cpu.step();
    }
    return cpu.pc;
  }
  function setWord(address, value) {
    cpu.sram[address - base] = value & 255;
    cpu.sram[address - base + 1] = value >>> 8;
  }
  function compare(left, right) {
    cpu.pc = pollEntry;
    setWord(firstIndex, left); setWord(secondIndex, right);
    assert.equal(until([parserCall, emptyQueue]), left === right ? emptyQueue : parserCall);
    assert.equal(cpu.sp, 0x5fff);
  }

  // Check both bytes of both queue indices, including the 0xFFFF to 0x0000 wrap.
  for (let word = 0; word <= 0xffff; word++) {
    compare(word, word); compare(word, 0); compare(0, word);
  }
  for (let bit = 0; bit < 16; bit++) compare(0xffff, 0xffff ^ (1 << bit));

  // Run the actual reset of the queue and counter, then reenter after the time and I/O calls in each iteration.
  cpu.r[1] = 0;
  cpu.sram.fill(0x5a, firstIndex - base - 1, firstIndex - base + 9);
  setWord(polls, 0xbeef);
  cpu.pc = 0x7e9b;
  until([retry]);
  assert.deepEqual([...cpu.sram.slice(firstIndex - base - 1, firstIndex - base + 9)], [0x5a, 0, 0, 0, 0, 0, 0, 0, 0, 0x5a]);
  assert.deepEqual([...cpu.sram.slice(polls - base, polls - base + 2)], [0, 0]);
  for (let attempt = 1; attempt <= 30; attempt++) {
    cpu.pc = pollEntry;
    assert.equal(until([retry, exit]), attempt === 30 ? exit : retry);
    assert.deepEqual([...cpu.sram.slice(polls - base, polls - base + 2)], [attempt, 0]);
  }
  // After a call to the parser, its SRAM flag can exit the loop before the counter increments.
  for (let value = 0; value <= 255; value++) {
    cpu.pc = 0x7eb5;
    cpu.sram[flag - base] = value;
    assert.equal(until([emptyQueue, exit]), value === 0 ? emptyQueue : exit);
  }
  return {headline: 'The startup poll clears both queue indices. With no pending input it returns to the polling calls 29 times and exits on poll 30. Any nonzero parser flag exits early.',
    pollEntry, parserCall, emptyQueue, retry, exit, firstIndex, secondIndex, flag, counterAddress: polls,
    comparisonExecutions: 3 * 65536 + 16, parserFlagsTested: 256, emptyPollsToExit: 30};
}

function verifyReceiveTimeout() {
  const firstIndex = 0x4181, secondIndex = 0x4183, buffer = 0x3581, returnPc = 0x7ead;
  const cpu = new XmegaCPU(image);
  function setIndex(address, value) {
    cpu.sram[address - base] = value & 255;
    cpu.sram[address - base + 1] = value >>> 8;
  }
  // The firmware masks the previous write position to 11 bits before testing the last byte.
  for (const index of [0, 1, 0x100, 0x7ff]) {
    setIndex(firstIndex, index);
    const address = buffer + ((index - 1) & 0x7ff);
    for (let byte = 0; byte < 256; byte++) {
      cpu.sram[address - base] = byte;
      cpu.pc = 0x134b9;
      let reads = [];
      while (cpu.pc !== 0x134ae && cpu.pc !== 0x134c4) {
        const event = cpu.step();
        reads.push(...event.accesses.filter(a => a.kind === 'read' && a.space === 'sram').map(a => a.addressByte));
        assert.ok(event.before.pcWord >= 0x134b9 && event.before.pcWord <= 0x134c3);
      }
      assert.deepEqual(reads, [firstIndex, firstIndex + 1, address]);
      assert.equal(cpu.pc, byte === 10 ? 0x134c4 : 0x134ae);
    }
  }
  function timedCall(write, read, lastByte) {
    setIndex(firstIndex, write); setIndex(secondIndex, read);
    cpu.sram[buffer + ((write - 1) & 0x7ff) - base] = lastByte;
    cpu.pc = 0x7ea9; cpu.cycles = 0; cpu.steps = 0;
    let outerWaits = 0;
    while (cpu.pc !== returnPc) {
      assert.ok(cpu.steps < 9000000, 'The serial wait exceeded its instruction bound');
      if (cpu.pc === 0x13497 || cpu.pc === 0x134b1) outerWaits++;
      cpu.step();
    }
    assert.equal(cpu.sp, 0x5fff);
    return {write, read, lastByte, outerWaits, result: cpu.r[24], instructions: cpu.steps, clocks: cpu.cycles};
  }
  const empty = timedCall(0, 0, 0), newline = timedCall(1, 0, 10), other = timedCall(1, 0, 13);
  assert.deepEqual([empty.result, empty.outerWaits, newline.result, newline.outerWaits, other.result, other.outerWaits],
    [255, 500, 1, 1, 255, 500]);
  return {headline: 'The 500-count receive wait returned 0xFF on an empty queue after '+empty.clocks.toLocaleString('en-US')+
    ' core clocks. LF was the sole completing byte at four tested ring positions, including wraparound.',
    entryWordPc: 0x7ea9, returnWordPc: returnPc, byteCases: 4 * 256, empty, newline, other};
}

function verifyRtcRecordSelector() {
  const receive = 0x41d6 - base, record = 0x3216 - base, destination = 0x4579 - base;
  const eeprom = Uint8Array.from({ length: 4096 }, (_, index) => (31 * index + 17) & 255);
  const results = [];
  for (const known of [true, false]) {
    const cpu = new XmegaCPU(image, { eeprom: known ? eeprom : null });
    const nvm = new NVMController();
    nvm.register(cpu.bus.mmio, { clock: () => cpu.cycles, fault: (message, details) => cpu.fault(message, details) });
    cpu.bus.attachEEPROM(nvm);
    const counts = { knownEeprom: known, fromEeprom: 0, fromSram: 0, unknownEepromStops: 0 };
    for (let selector = 0; selector < 256; selector++) {
      cpu.sram.fill(0xbb);
      for (let i = 0; i < 96; i++) cpu.sram[i] = (13 * i + 3) & 255;
      for (let i = 0; i < 50; i++) cpu.sram[receive + i] = (selector + i) & 255;
      cpu.r.fill(0);
      cpu.pc = 0x10564;
      cpu.sp = 0x5fff;
      cpu.sreg = 0;
      nvm.registers[12] = 0;
      const offset = 0x60 + 16 * selector, source = 0x1000 + offset;
      const fromEeprom = source < base;
      const expected = fromEeprom ? eeprom.slice(offset, offset + 16) : cpu.sram.slice(source - base, source - base + 16);
      const start = cpu.steps;
      let reads = 0, called = false, fault;
      try {
        while (cpu.pc !== 0x1057b) {
          assert.ok(cpu.steps - start < 600, 'Record selector did not return');
          if (cpu.pc === 0x10579) {
            assert.deepEqual(cpu.sram.subarray(record, record + 49), cpu.sram.subarray(receive, receive + 49));
            assert.equal(cpu.sram[record + 49], 0xbb);
            assert.deepEqual([cpu.pair(22), cpu.pair(24), cpu.pair(20)], [offset, destination + base, 16]);
            called = true;
          }
          for (const a of cpu.step().accesses) {
            if (a.kind === 'read' && a.addressByte >= source && a.addressByte < source + 16 &&
                (a.space === 'sram' || a.space === 'eeprom')) {
              assert.equal(a.addressByte, source + reads++);
              assert.equal(a.space, fromEeprom ? 'eeprom' : 'sram');
            }
          }
        }
      } catch (error) {
        if (!(error instanceof ExecutionFault)) throw error;
        fault = error;
      }
      assert.ok(called);
      if (fromEeprom && !known) {
        assert.deepEqual([fault?.classification, cpu.pc, fault?.addressByte, reads], ['UNKNOWN_EEPROM_DATA', 0x14d5a, source, 0]);
        counts.unknownEepromStops++;
      } else {
        assert.equal(fault, undefined);
        assert.equal(reads, 16);
        assert.equal(cpu.sp, 0x5fff);
        assert.deepEqual(cpu.sram.slice(destination, destination + 16), expected);
        if (fromEeprom) counts.fromEeprom++;
        else counts.fromSram++;
      }
    }
    assert.deepEqual([counts.fromEeprom, counts.fromSram, counts.unknownEepromStops], [known ? 250 : 0, 6, known ? 0 : 250]);
    results.push(counts);
  }
  return { entryWordPc: 0x10564, returnWordPc: 0x1057b, selectorsPerProfile: 256, profiles: results };
}

const experiments = {title: verifyTitles, dispatch: verifyDispatcher, 'serial-reply': verifySerialReply, 'rtc-record-selector': verifyRtcRecordSelector,
  'startup-delay': verifyStartupDelay, 'startup-poll': verifyStartupPoll, 'receive-timeout': verifyReceiveTimeout};
const result = experiments[experiment]();
console.log(JSON.stringify({status: 'pass', scope: 'Isolated firmware subroutine', firmwareSha256, ...result}, null, 2));
