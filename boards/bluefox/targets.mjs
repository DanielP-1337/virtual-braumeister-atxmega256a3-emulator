import { HEIGHT, WIDTH } from './sensor.mjs';

// Fixed illumination and texture make a reset or a replay reproducible.
// The same scene can feed the mono and Bayer sensor paths.
let fixture, bars;
function machinedDisc() {
  const rgba = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  let seed = 127;
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) - .5;
  for (let row = 0; row < HEIGHT; row++) {
    const grain = 4 * noise();
    for (let col = 0; col < WIDTH; col++) {
      const x = col + .5 - WIDTH / 2, y = row + .5 - HEIGHT / 2;
      const ax = Math.abs(x), ay = Math.abs(y), radius = Math.hypot(x, y);
      const bevel = (.45 * x + .89 * y) / radius;
      const angle = Math.atan2(y, x);
      const pin = Math.hypot(ax - 258, ay - 164);
      let level, metal = true;
      if (radius < 179) {
        level = 188 + 32 * Math.cos(2 * angle + .94) + 16 * Math.cos(4 * angle - 1.6)
          + 6 * Math.sin(radius * 2.7) + 3 * Math.sin(radius * 6.7) + noise() * 14 + grain;
        if (radius > 163) level = 162 + noise() * 9 - 89 * bevel + 5 * Math.cos(3 * radius);
        if (radius > 170) level = 90 + noise() * 8 - 55 * bevel;
        if (radius > 176) level = 54 + noise() * 7 - 24 * bevel;
        if (radius >= 162 && radius <= 163) level = 241 + noise() * 8;
      } else if (pin < 22) {
        const u = ax - 258, v = ay - 164;
        const slot = Math.max(Math.abs(u), .5 * Math.abs(u) + .866 * Math.abs(v));
        level = pin > 19 ? 23 : slot <= 7 ? 18 : 132 - (u * Math.sign(x) + v * Math.sign(y)) * 3;
        if (pin > 16 && pin < 19) level = 220 - level;
        level += noise() * 9;
      } else {
        metal = false;
        level = 56 + grain + 2 * Math.cos(2.5 * y) + noise() * 16;
        if (ay > 203) level = 35 + 8 * Math.cos(y * .7) + noise() * 12;
        if (ay > 200 && ay <= 203) level += 28;
        if (ay < 2 && ax > 204 && ax < 246 || ax < 2 && ay > 188 && ay < 199) level = 160;
        level *= 1 - .66 * Math.exp(-Math.max(0, Math.hypot(x - 7, y - 11) - 179) / 8);
      }
      level *= 1 - .13 * ((x / 320) ** 2 + (y / 240) ** 2);
      const p = 4 * (row * WIDTH + col);
      rgba[p] = level * (metal ? 1 : .53);
      rgba[p + 1] = level * (metal ? 1 : 1.1);
      rgba[p + 2] = level * (metal ? 1.02 : 1.35);
      rgba[p + 3] = 255;
    }
  }
  return rgba;
}

export function workpiece(offset) {
  fixture ??= machinedDisc();
  const rgba = fixture.slice();
  for (let y = -58; y < 58; y++) for (let x = -58; x < 58; x++) {
    const r = Math.hypot(x + .5, y + .5);
    if (r >= 58) continue;
    const slope = (.45 * x + .89 * y) / r;
    let level = 25 + 3 * Math.sin(1.7 * y) + 4 * Math.cos(2.35 * x + y);
    if (Math.hypot(x - 4, y + 7) > 50) level = 55 + 37 * slope + 4 * Math.cos(2.2 * r);
    if (r >= 52) level = 160 + 86 * slope + 6 * Math.sin(3 * r);
    if (r >= 57) level = 228;
    const i = ((y + HEIGHT / 2) * WIDTH + x + WIDTH / 2 + offset) * 4;
    rgba[i] = rgba[i + 1] = rgba[i + 2] = level;
  }
  return rgba;
}

// Eight RGB bars above a grey ramp. Every level is defined in sensor space.
export function colorBars() {
  if (bars) return bars;
  bars = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const p = 4 * (y * WIDTH + x);
    const code = 7 - Math.floor(8 * x / WIDTH);
    for (let c = 0; c < 3; c++) {
      bars[p + c] = y < HEIGHT * .75 ? (code >> c & 1) * 255 : Math.round(255 * x / (WIDTH - 1));
    }
    bars[p + 3] = 255;
  }
  return bars;
}
