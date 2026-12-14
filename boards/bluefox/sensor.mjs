// Functional model of a 640 x 480 sensor. The input is an opaque RGBA scene
// at the reference exposure. The AVR never has to store a full image.
export const WIDTH = 640, HEIGHT = 480;
export const MAX_IMAGES = 16;
export const FIELD = 48; // Square metering field, in unbinned sensor pixels.
export const REFERENCE_MS = 4;

const luma = (r, g, b) => (77 * r + 150 * g + 29 * b + 128) >> 8;

export function sampleSensor(scene, exposureMs, color) {
  if (!(scene instanceof Uint8ClampedArray) || scene.length !== WIDTH * HEIGHT * 4) {
    throw new RangeError('Expected a 640 × 480 RGBA scene');
  }
  const raw = new Uint8Array(WIDTH * HEIGHT);
  for (let y = 0, i = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++, i++) {
      const p = i * 4;
      // GRBG mosaic: green/red on even rows, blue/green on odd rows.
      const sample = color ? scene[p + 1 + (y & 1) - (x & 1)]
        : luma(scene[p], scene[p + 1], scene[p + 2]);
      raw[i] = Math.min(255, Math.round(sample * exposureMs / REFERENCE_MS));
    }
  }
  return raw;
}

// Bilinear interpolation with a smoothed green channel as described in
// Balluff's mvBlueFOX Sensor Overview. Reflect neighbours at all four edges
// to preserve the CFA phase. In particular, never wrap a row onto the next.
function demosaic(raw, rgba) {
  for (let y = 0, i = 0; y < HEIGHT; y++) {
    const up = y ? -WIDTH : WIDTH, down = y < HEIGHT - 1 ? WIDTH : -WIDTH;
    for (let x = 0; x < WIDTH; x++, i++) {
      const left = x ? -1 : 1, right = x < WIDTH - 1 ? 1 : -1;
      const horizontal = raw[i + left] + raw[i + right];
      const vertical = raw[i + up] + raw[i + down];
      const diagonal = raw[i + up + left] + raw[i + up + right] + raw[i + down + left] + raw[i + down + right];
      const p = 4 * i;
      if ((x & 1) === (y & 1)) {
        rgba[p] = ((y & 1 ? vertical : horizontal) + 1) >> 1;
        rgba[p + 1] = (4 * raw[i] + diagonal + 4) >> 3;
        rgba[p + 2] = ((y & 1 ? horizontal : vertical) + 1) >> 1;
      } else {
        rgba[p] = y & 1 ? (diagonal + 2) >> 2 : raw[i];
        rgba[p + 1] = (horizontal + vertical + 2) >> 2;
        rgba[p + 2] = y & 1 ? raw[i] : (diagonal + 2) >> 2;
      }
      rgba[p + 3] = 255;
    }
  }
}

// A digital 2x2 average after colour reconstruction. This does not model
// charge summation on a CCD. The source and destination cover the same field.
function bin2(pixels) {
  const out = new Uint8ClampedArray(WIDTH * HEIGHT);
  const stride = 4 * WIDTH;
  for (let y = 0, dest = 0; y < HEIGHT; y += 2) {
    for (let x = 0; x < WIDTH; x += 2, dest += 4) {
      for (let c = 0; c < 3; c++) {
        const i = y * stride + x * 4 + c;
        out[dest + c] = (pixels[i] + pixels[i + 4] + pixels[i + stride] + pixels[i + stride + 4] + 2) >> 2;
      }
      out[dest + 3] = 255;
    }
  }
  return out;
}

export function expose(scene, { exposureMs, color, binning }) {
  const raw = sampleSensor(scene, exposureMs, color);
  const rgba = new Uint8ClampedArray(raw.length * 4);
  if (color) demosaic(raw, rgba);
  else for (let i = 0; i < raw.length; i++) {
    rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = raw[i];
    rgba[4 * i + 3] = 255;
  }
  return { width: WIDTH / binning, height: HEIGHT / binning,
    pixels: binning === 2 ? bin2(rgba) : rgba };
}

export function meter({ pixels, width }, { x, y, binning }) {
  const left = (x - FIELD / 2) / binning, top = (y - FIELD / 2) / binning;
  const size = FIELD / binning;
  let sum = 0;
  for (let row = top; row < top + size; row++) {
    for (let col = left; col < left + size; col++) {
      const p = 4 * (row * width + col);
      sum += luma(pixels[p], pixels[p + 1], pixels[p + 2]);
    }
  }
  return Math.round(sum / (size * size));
}
