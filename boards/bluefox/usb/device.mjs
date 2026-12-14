import { lab, osDescriptor } from './descriptors.mjs';
import { LabCamera } from './lab.mjs';

const empty = Buffer.alloc(0);
export const STALL = -32; // Linux -EPIPE
export const RESET = -108; // -ESHUTDOWN, pending URBs lost their endpoint

// A USB/IP host controller assigns the address locally on many platforms.
// Consequently a forwarded SET_ADDRESS is optional. No shared session state.
export class UsbDevice {
  constructor(profile = lab, wake = () => {}) {
    this.profile = profile;
    this.wake = wake;
    this.address = this.configuration = 0;
    this.alts = new Map();
    this.halted = new Set();
    this.camera = null;
  }

  close() {
    this.camera?.close();
    this.camera = null;
    this.configuration = 0;
    this.alts.clear();
    this.halted.clear();
    this.remoteWake = false;
  }

  endpoints(number) {
    return this.profile.interfaces.get(number).get(this.alts.get(number)).endpoints;
  }

  active(address) {
    for (const number of this.alts.keys()) {
      if (this.endpoints(number).has(address)) return true;
    }
    return false;
  }

  // null indicates a control STALL. A new SETUP automatically recovers EP0.
  control(setup, data = empty) {
    if (setup.length !== 8) return null;
    const type = setup[0], code = setup[1], value = setup.readUInt16LE(2);
    const index = setup.readUInt16LE(4), length = setup.readUInt16LE(6);
    if (data.length !== (type & 128 ? 0 : length)) return null;
    const { profile } = this;
    let response;
    if ((type & 0x60) === 0) {
      response = this.standard(type, code, value, index, length);
    } else if (profile.lab) {
      response = osDescriptor(type, code, value, index);
      if (!response && this.camera && !index && !value) response = this.camera.control(type, code, length, data);
    }
    return response?.subarray(0, length) ?? null;
  }

  standard(type, code, value, index, length) {
    const p = this.profile;
    switch ((type << 8) | code) {
      case 0x8006: { // GET_DESCRIPTOR
        const number = value & 255;
        if (value >> 8 === 3) {
          if (index && index !== 0x0409) return null;
          return p.strings.get(number);
        }
        if (index || number) return null;
        return ({ 1: p.device, 2: p.configuration, 6: p.qualifier, 7: p.otherSpeed })[value >> 8];
      }
      case 0x0005: // SET_ADDRESS
        if (index || length || value > 127 || this.configuration) return null;
        this.address = value;
        return empty;
      case 0x8008: // GET_CONFIGURATION
        return !index && !value && length === 1 ? Buffer.of(this.configuration) : null;
      case 0x0009: // SET_CONFIGURATION
        if (index || length || (value && value !== p.configuration[5])) return null;
        this.close();
        this.wake(RESET);
        this.configuration = value;
        if (value) {
          for (const number of p.interfaces.keys()) this.alts.set(number, 0);
          if (p.lab) this.camera = new LabCamera(this.wake);
        }
        return empty;
      case 0x810a: // GET_INTERFACE
        return !value && length === 1 && this.alts.has(index) ? Buffer.of(this.alts.get(index)) : null;
      case 0x010b: // SET_INTERFACE
        if (!this.alts.has(index) || length || !p.interfaces.get(index).has(value)) return null;
        for (const ep of this.endpoints(index)) {
          this.halted.delete(ep);
          this.wake(RESET, ep);
        }
        this.alts.set(index, value);
        return empty;
      case 0x8000: // GET_STATUS, device
        if (index || value || length !== 2) return null;
        return Buffer.of(((p.configuration[7] >> 6) & 1) | (this.remoteWake ? 2 : 0), 0);
      case 0x8100: // interface
        return !value && length === 2 && this.alts.has(index) ? Buffer.alloc(2) : null;
      case 0x8200: // endpoint
        if (value || length !== 2 || (![0, 0x80].includes(index) && !this.active(index))) return null;
        return Buffer.of(this.halted.has(index) ? 1 : 0, 0);
      case 0x0001: case 0x0003: // DEVICE_REMOTE_WAKEUP
        if (index || length || value !== 1 || !this.configuration || !(p.configuration[7] & 32)) return null;
        this.remoteWake = code === 3;
        return empty;
      case 0x0201: case 0x0203: // CLEAR_FEATURE / SET_FEATURE, ENDPOINT_HALT
        if (value || length || !this.active(index)) return null;
        if (code === 3) {
          this.halted.add(index);
          this.wake(STALL, index);
        } else this.halted.delete(index);
        return empty;
      default: return null;
    }
  }

  // undefined means NAK (keep the URB queued). A descriptor-only profile
  // never acknowledges data transfers or an unknown initialization command.
  transfer(address, length) {
    if (!this.active(address) || this.halted.has(address)) return null;
    if (address === 0x81 && this.camera) return this.camera.read(length);
    return null;
  }
}
