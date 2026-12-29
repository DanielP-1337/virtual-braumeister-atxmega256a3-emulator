import { USARTControl, USARTD0 } from './usart.mjs';
import { USARTInterruptControl } from './usart-interrupts.mjs';
import { USARTFrameControl } from './usart-frame.mjs';
import { USARTBaudControl } from './usart-baud.mjs';
import { USARTBaudHighControl } from './usart-baud-high.mjs';

const DREIF = 0x20, TXCIF = 0x40;

// ATxmega256A3 device pack, USARTD0 vectors 88 (RXC), 89 (DRE), 90 (TXC).
export class UsartD0 {
  constructor({ onAccess = null, dreObservation = null, clockedTx = false, onTransmit = null, receiver = null } = {}) {
    this.receiver = receiver;
    const options = { layout: USARTD0, onAccess };
    this.frame = new USARTFrameControl(options);
    this.clocksPerSample = 1;
    this.baud = new USARTBaudControl({ ...options, onWrite: cycle => {
      // BAUDCTRLA commits both halves of BSEL and the signed BSCALE.
      this.control.advanceTo(cycle);
      const { bsel, bscale } = this.baudHigh.snapshot();
      this.clocksPerSample = bscale < 0 ? 1 + bsel * 2 ** bscale : (1 + bsel) * 2 ** bscale;
    } });
    this.baudHigh = new USARTBaudHighControl({ ...options, low: this.baud });
    const frameCycles = (frame, doubleSpeed) => {
      const bits = 1 + frame.dataBits + Number(frame.parity !== 'none') + frame.stopBits;
      return bits * (doubleSpeed ? 8 : 16) * this.clocksPerSample;
    };
    this.control = new USARTControl({ ...options, frameFormat: () => this.frame.snapshot(),
      dreObservation, frameCycles: clockedTx ? frameCycles : null, onTransmit });
    this.interrupts = new USARTInterruptControl({ ...options,
      dataRegisterEmpty: cycle => this.control.dataRegisterEmptyAt(cycle) });
  }

  register(registry, wiring = {}) {
    if ([0, 1, 3, 4, 5, 6, 7].some(offset => registry.handlers.has(USARTD0.base + offset))) {
      throw new Error('USARTD0 register mapping collision');
    }
    const statusAddress = USARTD0.base + 1;
    const fail = wiring.fault ?? ((message, details) => { throw Object.assign(new Error(message), details); });
    const accessStatus = (kind, value, cycle) => {
      const receiveDisabled = !(this.control.ctrlb & 0x10);
      const empty = this.control.dataRegisterEmptyAt(cycle);
      let classification;
      if (kind === 'read') {
        if ((receiveDisabled || this.receiver) && this.control.unclockedFrame === null && empty !== null) {
          value = (empty ? DREIF : 0) | (this.control.transmitComplete ? TXCIF : 0);
          if (!receiveDisabled && this.receiver.ready(cycle)) value |= 0x80;
        } else classification = 'USART_STATUS_FLAGS_UNMODELED';
      } else if (receiveDisabled && this.control.frameCycles && value === TXCIF) {
        this.control.transmitComplete = false;
      } else if (value !== 0 || !receiveDisabled) {
        classification = 'USART_STATUS_FLAGS_UNMODELED';
      }
      this.control.onAccess?.({ origin: 'peripheral-model', eventType: 'usart-access', ...wiring.context?.(),
        peripheral: USARTD0.name, register: 'STATUS', addressByte: statusAddress, kind, value, cycle,
        completed: !classification, ...(classification ? { classification } : {}) });
      if (classification) return fail('USARTD0 status access needs receive or transmit flag state', {
        classification, addressByte: statusAddress, accessKind: kind, attemptedValue: value });
      return value;
    };
    registry.map(statusAddress, { read: cycle => accessStatus('read', null, cycle),
      write: (value, cycle) => accessStatus('write', value, cycle) });
    this.interrupts.register(registry, wiring);
    this.control.register(registry, { ...wiring, readData: this.receiver ? cycle => {
      if (!(this.control.ctrlb & 0x10) || !this.receiver.ready(cycle)) {
        return fail('USARTD0 DATA read without a received byte', { classification: 'USART_RX_EMPTY' });
      }
      return this.receiver.read(cycle);
    } : undefined, mapTransmitData: true, mapTransmitQueue: true });
    this.frame.register(registry, wiring);
    this.baud.register(registry, wiring);
    this.baudHigh.register(registry, wiring);
  }

  snapshot() {
    return { interrupts: this.interrupts.snapshot(), control: this.control.snapshot(),
      frame: this.frame.snapshot(), baud: this.baud.snapshot(), baudHigh: this.baudHigh.snapshot(),
      transmitBuffer: this.control.transmitBuffer, unclockedFrame: this.control.unclockedFrame,
      queuedFrame: this.control.unresolvedQueuedFrame,
      ...(this.control.frameCycles ? { shiftRegister: this.control.shiftRegister,
        frameEnd: this.control.frameEnd, transmitComplete: this.control.transmitComplete } : {}) };
  }

  reset() {
    this.interrupts.reset();
    this.control.reset();
    this.frame.reset();
    this.baud.reset();
    this.baudHigh.reset();
    this.clocksPerSample = 1;
  }

  acknowledge(request) {
    if (request.peripheral === USARTD0.name && request.source === 'txc') this.control.transmitComplete = false;
  }

  interruptSources() {
    return [
      cycle => this.interrupts.dataRegisterEmptyRequest(cycle),
      () => {
        const level = this.interrupts.ctrla >> 4 & 3;
        if (!level || !(this.control.ctrlb & 0x10)) return null;
        return { peripheral: USARTD0.name, source: 'rxc', vectorWord: 0x00b0, level,
          uncertainty: { classification: 'USART_RX_HISTORY_UNKNOWN', reason: 'USARTD0 receive interrupt needs incoming frame evidence' } };
      },
      cycle => {
        const level = this.interrupts.ctrla >> 2 & 3;
        if (!level) return null;
        this.control.advanceTo(cycle);
        const request = { peripheral: USARTD0.name, source: 'txc', vectorWord: 0x00b4, level };
        if (this.control.transmitComplete) return request;
        if (this.control.unclockedFrame === null) return null;
        return { ...request, uncertainty: { classification: 'USART_TX_COMPLETE_TIMING',
          reason: 'USARTD0 transmit complete interrupt needs the end of the last frame' } };
      },
    ];
  }
}
