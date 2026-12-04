import { EEPROM_SIZE } from '../../src/eeprom-storage.mjs';

// Virtual sensor and matching calibration for BrewControl's 17-point table.
// The firmware interpolates and filters the PA1 conversion itself.
export const sensorCode = celsius => Math.round(728 + 20 * celsius);

export function createBrewEeprom() {
  const bytes = new Uint8Array(EEPROM_SIZE).fill(0xff);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0, true); // German
  view.setUint16(2, 1, true); // One editable recipe
  bytes[0x0c] = 0xaa; // 38-byte recipe layout
  for (let i = 0; i < 17; i++) {
    const at = 0x100 + i * 8, degrees = -30 + i * 10;
    view.setInt16(at, degrees, true);
    view.setUint16(at + 2, sensorCode(degrees), true);
    view.setFloat32(at + 4, 20, true);
  }
  bytes.fill(0, 0x60, 0x70);
  bytes.set(new TextEncoder().encode('Beispielsud'), 0x60);
  // Mash-in, five (minutes, °C) pairs, boil minutes/°C, remaining fields.
  const recipe = [63, 30, 63, 20, 72, 5, 78, 0, 0, 0, 0, 60, 100, 0, 0, 0, 0, 0, 0];
  recipe.forEach((value, i) => view.setUint16(0x200 + 2 * i, value, true));
  return { bytes, provenance: { kind: 'synthetic', label: 'Virtual brewing probe calibration and example recipe' } };
}
