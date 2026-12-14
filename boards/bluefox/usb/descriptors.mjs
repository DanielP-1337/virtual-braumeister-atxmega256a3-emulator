// USB 2.0, chapter 9. These bytes describe *our* laboratory device.
// 1209:0001 is shared, not unique, and ONLY permitted for private testing.
// Never ship a device with this identity. https://pid.codes/1209/0001/
const device = Buffer.from([
  18, 1, 0, 2, 0, 0, 0, 64, 0x09, 0x12, 0x01, 0, 0, 1, 1, 2, 3, 1,
]);
const configuration = Buffer.from([
  9, 2, 25, 0, 1, 1, 0, 0x80, 50,        // bus powered, 100 mA
  9, 4, 0, 0, 1, 0xff, 0, 0, 0,         // vendor interface 0
  7, 5, 0x81, 2, 0, 2, 0,               // bulk IN, 512 bytes
]);
const otherSpeed = Buffer.from(configuration);
otherSpeed[1] = 7;
otherSpeed.writeUInt16LE(64, 22);

function stringDescriptor(text) {
  const bytes = Buffer.from(text, 'utf16le');
  if (bytes.length > 252) throw new RangeError('USB string too long');
  return Buffer.concat([Buffer.from([bytes.length + 2, 3]), bytes]);
}

// Microsoft OS 1.0 descriptors for the in-box WinUSB function driver.
// https://learn.microsoft.com/windows-hardware/drivers/usbcon/automatic-installation-of-winusb
export const labGuid = '{a07aeaab-c6c8-4735-9a75-fee3e7dc4a3c}';
const osCode = 0x20;
const osString = Buffer.concat([Buffer.from([18, 3]), Buffer.from('MSFT100', 'utf16le'), Buffer.from([osCode, 0])]);
const compatible = Buffer.alloc(40);
compatible.set([40, 0, 0, 0, 0, 1, 4, 0, 1]);
compatible.set([0, 1], 16); // interface number, reserved
compatible.write('WINUSB', 18, 'ascii');
const name = Buffer.from('DeviceInterfaceGUIDs\0', 'utf16le');
const value = Buffer.from(labGuid + '\0\0', 'utf16le'); // REG_MULTI_SZ
const properties = Buffer.alloc(10 + 14 + name.length + value.length);
properties.writeUInt32LE(properties.length);
properties.set([0, 1, 5, 0, 1, 0], 4);
properties.writeUInt32LE(properties.length - 10, 10);
properties.writeUInt32LE(7, 14);
properties.writeUInt16LE(name.length, 18);
properties.set(name, 20);
properties.writeUInt32LE(value.length, 20 + name.length);
properties.set(value, 24 + name.length);

export function osDescriptor(type, code, value, index) {
  if (code !== osCode || value !== 0) return null;
  if (type === 0xc0 && index === 4) return compatible;
  if (type === 0xc1 && index === 5) return properties;
  return null;
}

function check(ok, field) {
  if (!ok) throw new RangeError('USB 2.0 High-Speed-Profil ungültig oder nicht unterstützt (' + field + ').');
}

// Restrict imported profiles to one vendor-specific USB 2.0 configuration.
// Keep the raw bytes for GET_DESCRIPTOR, also parse the endpoint topology so
// the USB/IP export and standard requests cannot disagree about the device.
function topology(bytes, fullSpeed = false) {
  check(bytes.length >= 9 && bytes[0] === 9 && bytes[1] === (fullSpeed ? 7 : 2) &&
    bytes.readUInt16LE(2) === bytes.length && bytes[4] > 0 && bytes[5] > 0 &&
    (bytes[7] & 0x9f) === 0x80 && bytes[8] <= 250, 'configuration');
  const interfaces = new Map(), owners = new Map();
  let current;
  for (let pos = 9; pos < bytes.length;) {
    const length = bytes[pos], kind = bytes[pos + 1];
    check(length >= 2 && pos + length <= bytes.length, 'bLength');
    const d = bytes.subarray(pos, pos + length);
    if (kind === 4) {
      check(length === 9 && d[2] < bytes[4] && d[5] === 0xff, 'interface');
      if (!interfaces.has(d[2])) interfaces.set(d[2], new Map());
      const settings = interfaces.get(d[2]);
      check(!settings.has(d[3]), 'bAlternateSetting');
      current = { descriptor: d, endpoints: new Set() };
      settings.set(d[3], current);
    } else {
      check(current && kind === 5 && length === 7, 'endpoint descriptor');
      const address = d[2], size = d.readUInt16LE(4);
      check((address & 0x0f) && !(address & 0x70) && !current.endpoints.has(address) &&
        (!owners.has(address) || owners.get(address) === current.descriptor[2]), 'bEndpointAddress');
      check((d[3] === 2 && (fullSpeed ? [8, 16, 32, 64].includes(size) : size === 512)) ||
        (d[3] === 3 && size > 0 && size <= (fullSpeed ? 64 : 1024) &&
          d[6] > 0 && (fullSpeed || d[6] <= 16)), 'bulk/interrupt');
      owners.set(address, current.descriptor[2]);
      current.endpoints.add(address);
    }
    pos += length;
  }
  check(interfaces.size === bytes[4], 'bNumInterfaces');
  for (const settings of interfaces.values()) {
    check(settings.has(0), 'alternate setting 0');
    for (const { descriptor, endpoints } of settings.values()) {
      check(descriptor[4] === endpoints.size, 'bNumEndpoints');
    }
  }
  return interfaces;
}

export const lab = {
  lab: true, device, configuration, interfaces: topology(configuration),
  qualifier: Buffer.from([10, 6, 0, 2, 0, 0, 0, 64, 1, 0]), otherSpeed,
  strings: new Map([[0, Buffer.from([4, 3, 9, 4])], [1, stringDescriptor('XMEGA Lab')],
    [2, stringDescriptor('Virtual inspection camera')], [3, stringDescriptor('LAB-0001')], [0xee, osString]]),
};

function hex(input, limit) {
  check(typeof input === 'string' && input.length <= 2 * limit && input.length % 2 === 0 &&
    /^[a-f0-9]+$/i.test(input), 'hex');
  return Buffer.from(input, 'hex');
}

export function readProfile(input) {
  check(input?.format === 'bluefox-usb-hs-1', 'format');
  const device = hex(input.device, 18), configuration = hex(input.configuration, 65535);
  check(device.length === 18 && device[0] === 18 && device[1] === 1 &&
    device.readUInt16LE(2) === 0x0200 && [0, 0xff].includes(device[4]) && device[7] === 64 &&
    ![0, 65535].includes(device.readUInt16LE(8)) && device[17] === 1, 'device');
  const interfaces = topology(configuration);
  const qualifier = input.qualifier ? hex(input.qualifier, 10) : null;
  const otherSpeed = input.otherSpeed ? hex(input.otherSpeed, 65535) : null;
  if (qualifier) check(qualifier.length === 10 && qualifier[0] === 10 && qualifier[1] === 6 &&
    qualifier.readUInt16LE(2) === 0x0200 && [0, 0xff].includes(qualifier[4]) &&
    [8, 16, 32, 64].includes(qualifier[7]) && qualifier[8] === 1 && qualifier[9] === 0, 'qualifier');
  if (otherSpeed) topology(otherSpeed, true);
  // Do not request or reproduce hardware serial numbers or other strings.
  const strings = new Map([[0, Buffer.from([4, 3, 9, 4])]]);
  const placeholder = (index, label) => {
    if (index && !strings.has(index)) strings.set(index, stringDescriptor(label));
  };
  placeholder(device[16], 'LAB-PROFILE-01');
  placeholder(device[15], 'USB descriptor test');
  placeholder(device[14], 'Local lab');
  placeholder(configuration[6], 'Configuration');
  for (const settings of interfaces.values()) {
    for (const { descriptor } of settings.values()) placeholder(descriptor[8], 'Interface');
  }
  return { lab: false, device, configuration, interfaces, qualifier, otherSpeed, strings };
}

export function describe(profile) {
  const id = offset => profile.device.readUInt16LE(offset).toString(16).padStart(4, '0');
  const lines = ['VID ' + id(8) + ' · PID ' + id(10) + ' · bcdDevice ' + id(12) + ' · USB 2.0 High-Speed'];
  for (const [number, settings] of profile.interfaces) {
    for (const [alt, { endpoints }] of settings) {
      const names = [...endpoints].map(ep => '0x' + ep.toString(16).padStart(2, '0') + (ep & 128 ? ' IN' : ' OUT'));
      lines.push('Interface ' + number + ' · Alternative ' + alt + ' · ' + (names.join(', ') || 'nur EP0'));
    }
  }
  return lines.join('\n');
}
