import { RESET_CLOCK_HZ } from '../../src/timer-board.mjs';
import { encodeTemperature } from './bus.mjs';

export const types = { button: 'Taster', actuator: 'Schaltaktor', sensor: 'Temperatursensor' };
export const initial = [
  { type: 'button', address: '1.1.1', group: '1/0/1' },
  { type: 'actuator', address: '1.1.2', group: '1/0/1' },
  { type: 'sensor', address: '1.1.3', group: '2/0/1', temperature: 21.5 },
];

export function addressBytes(text, group = false) {
  const parts = typeof text === 'string' ? text.split(group ? '/' : '.') : [];
  const limits = group ? [31,7,255] : [15,15,255];
  if (parts.length !== 3 || parts.some((p,i) => !/^(0|[1-9][0-9]{0,2})$/.test(p) || +p > limits[i]) ||
      (group ? text === '0/0/0' : +parts[2] === 0)) {
    throw Error(group ? 'Gruppenadresse prüfen (0–31/0–7/0–255, außer 0/0/0).' :
      'Physikalische Adresse prüfen (0–15.0–15.1–255).');
  }
  return [(+parts[0] << (group ? 3 : 4)) | +parts[1], +parts[2]];
}

export function validate(devices) {
  if (!Array.isArray(devices) || devices.length > 32) throw Error('Maximal 32 Geräte pro Labor.');
  const used = new Set(), groups = new Map();
  return devices.map(item => {
    if (typeof item?.type !== 'string' || !Object.hasOwn(types, item.type)) throw Error('Unbekannter Gerätetyp.');
    const { type, address, group, temperature } = item;
    addressBytes(address);
    addressBytes(group, true);
    if (used.has(address)) throw Error('Adresse bereits belegt: ' + address);
    used.add(address);
    const sensor = type === 'sensor';
    if (groups.has(group) && groups.get(group) !== sensor) {
      throw Error('Schalten und Temperatur benötigen getrennte Gruppen.');
    }
    groups.set(group, sensor);
    if (sensor) encodeTemperature(temperature);
    return sensor ? { type, address, group, temperature } : { type, address, group };
  });
}

export function importProject(text) {
  const data = JSON.parse(text);
  if (data?.version !== '0.2') throw Error('Erwartet wird ein KNX-Projekt der Version 0.2.');
  return validate(data.devices);
}

export function exportProject(devices) {
  return JSON.stringify({ version: '0.2', devices: validate(devices) }, null, 2);
}

export function columns(frame) {
  return [(frame.cycle * 1000 / RESET_CLOCK_HZ).toFixed(3), frame.source, frame.group,
    'GroupValueWrite', frame.dpt, frame.dpt === '9.001' ? frame.value + ' °C' : frame.value ? 'EIN' : 'AUS',
    String(frame.recipients), frame.bytes.map(b => b.toString(16).padStart(2,'0')).join(' ').toUpperCase()];
}

export function filterFrames(log, query, dpt) {
  const term = query.trim().toLowerCase();
  return log.filter(f => (!dpt || dpt === f.dpt) && columns(f).join(' ').toLowerCase().includes(term)).reverse();
}

export const headings = ['Zeit (ms)', 'Quelle', 'Ziel', 'Dienst', 'DPT', 'Wert', 'Empfänger', 'Telegramm (Hex)'];
export function csv(frames) {
  return '\ufeff' + [headings, ...frames.map(columns)].map(row =>
    row.map(cell => '"' + cell.replaceAll('"','""') + '"').join(';')).join('\r\n') + '\r\n';
}
