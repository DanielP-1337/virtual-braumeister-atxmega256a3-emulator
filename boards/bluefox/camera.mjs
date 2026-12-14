import { RESET_CLOCK_HZ } from '../../src/timer-board.mjs';
import { expose, FIELD, HEIGHT, MAX_IMAGES, meter, REFERENCE_MS, WIDTH } from './sensor.mjs';
import { colorBars, workpiece } from './targets.mjs';

// A sequential, full-height CCD220 timing example at 24 MHz. The PC bridge
// delivers the result at the next trigger opportunity. No USB timing implied.
// https://assets.balluff.com/MV_Manuals/online/mvBlueFOX/CCD640_section_1_1.html
const readoutUs = HEIGHT * 32 + (510 - HEIGHT) * 1.6;
const overheadUs = 10 + 32 + readoutUs + 32;
export const defaults = Object.freeze({
  connected: true, source: 'part', offset: 0, exposureMs: REFERENCE_MS, color: false,
  binning: 2, threshold: 100, x: WIDTH / 2, y: HEIGHT / 2,
});

function validate(s, imageCount) {
  const inRange = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const center = (v, size) => inRange(v, FIELD / 2, size - FIELD / 2) && v % 2 === 0;
  if (!s || Object.keys(s).some(name => !Object.hasOwn(defaults, name)) ||
      typeof s.connected !== 'boolean' || typeof s.color !== 'boolean' ||
      !['part', 'bars', 'sequence'].includes(s.source) || (s.source === 'sequence' && !imageCount) ||
      !inRange(s.offset, 0, 96) || !inRange(s.exposureMs, 1, 40) ||
      ![1, 2].includes(s.binning) || !inRange(s.threshold, 0, 255) ||
      !center(s.x, WIDTH) || !center(s.y, HEIGHT)) {
    throw new RangeError('Ungültige Kameraeinstellung oder leere Bildfolge.');
  }
  return Object.freeze(s);
}

export class BlueFoxCamera {
  constructor(options = {}) {
    this.images = [];
    this.playlist = 0;
    this.settings = validate({ ...defaults, ...options }, 0);
    this.reset();
  }

  reset() {
    this.cycle = this.triggers = this.frames = this.overruns = this.nextIndex = 0;
    this.pending = this.last = this.cache = this.newPixels = null;
    this.ready = false;
    this.threshold = this.settings.threshold;
    this.triggeredAt = null;
  }

  configure(changes) {
    const next = validate({ ...this.settings, ...changes }, this.images.length);
    if (next.source !== this.settings.source) this.nextIndex = 0;
    if (!next.connected) {
      this.pending = this.last = this.cache = this.newPixels = null;
      this.ready = false;
    }
    this.settings = next;
  }

  // Decode local files outside this model. Own a bounded copy, so neither
  // a caller mutation nor a replacement playlist can alter an exposure.
  loadImages(images) {
    if (!Array.isArray(images) || !images.length || images.length > MAX_IMAGES) {
      throw new RangeError('Bitte 1 bis ' + MAX_IMAGES + ' Bilder auswählen.');
    }
    const next = [];
    for (const image of images) {
      if (!(image instanceof Uint8ClampedArray) || image.length !== WIDTH * HEIGHT * 4) {
        throw new RangeError('Bildformat muss RGBA mit 640 × 480 Pixeln sein.');
      }
      next.push(image.slice());
    }
    this.images = next;
    this.playlist++;
    this.nextIndex = 0;
    this.configure({ source: 'sequence' });
  }

  trigger(cycle) {
    this.advance(cycle);
    if (this.pending) {
      this.overruns++;
      return false;
    }
    this.ready = false;
    this.triggeredAt = cycle;
    this.triggers++;
    const settings = this.settings;
    this.threshold = settings.threshold;
    if (!settings.connected) return false;
    const index = settings.source === 'sequence' ? this.nextIndex : null;
    const image = index === null ? null : this.images[index];
    if (image) this.nextIndex = (index + 1) % this.images.length;
    const delayUs = overheadUs + settings.exposureMs * 1000;
    const readyAt = cycle + delayUs * (RESET_CLOCK_HZ / 1e6);
    this.pending = { settings, index, image, playlist: this.playlist, count: this.images.length, readyAt, delayUs };
    return true;
  }

  advance(cycle) {
    if (!Number.isSafeInteger(cycle) || cycle < this.cycle) throw new RangeError('Camera clock moved backwards');
    this.cycle = cycle;
    if (!this.pending || cycle < this.pending.readyAt) return;
    const { settings, image, index, playlist, count, readyAt, delayUs } = this.pending;
    const previous = this.cache?.settings;
    // Repeating a still target needs a new exposure and handshake, but no
    // second render. Changing only the threshold or field reuses the pixels.
    if (previous?.source !== settings.source || previous.color !== settings.color ||
        previous.binning !== settings.binning || previous.exposureMs !== settings.exposureMs ||
        previous.offset !== settings.offset || this.cache.image !== image) {
      const scene = image ?? (settings.source === 'bars' ? colorBars() : workpiece(settings.offset));
      this.cache = { settings, image, ...expose(scene, settings) };
      this.newPixels = this.cache.pixels;
    }
    const { width, height } = this.cache;
    this.last = { id: ++this.frames, trigger: this.triggers, settings, index, playlist, count, readyAt, delayUs,
      width, height, mean: meter(this.cache, settings) };
    this.pending = null;
    this.ready = true;
  }

  takeFrame() {
    if (!this.newPixels) return null;
    const copy = this.newPixels.slice();
    this.newPixels = null;
    return copy;
  }

  snapshot() {
    return { settings: this.settings, images: this.images.length, playlist: this.playlist, frames: this.frames, triggers: this.triggers,
      overruns: this.overruns, ready: this.ready, busy: Boolean(this.pending), last: this.last };
  }
}
