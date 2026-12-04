// Five-second samples, bounded to the last hour of simulated time.
export class ThermalPlot {
  constructor(canvas, from, to) {
    this.canvas = canvas;
    this.from = from;
    this.to = to;
    this.clear();
  }

  clear() {
    this.points = [];
    this.latest = { seconds: 0, temperature: 12 };
    this.draw();
  }

  record(seconds, temperature) {
    if (seconds < this.latest.seconds) this.clear();
    this.latest = { seconds, temperature };
    if (!this.points.length || seconds - this.points.at(-1).seconds >= 5) {
      this.points.push(this.latest);
      while (this.points.length > 1 && this.points[1].seconds < seconds - 3660) this.points.shift();
    }
    this.draw();
  }

  draw() {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) {
      c.width = Math.round(w * ratio);
      c.height = Math.round(h * ratio);
    }
    const ctx = c.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const end = Math.max(60, 60 * Math.ceil(this.latest.seconds / 60)), start = Math.max(0, end - 3600);
    const x = t => 32 + (w - 36) * (t - start) / (end - start);
    const y = degrees => h - 10 - (h - 20) * degrees / 100;
    ctx.font = '12px system-ui'; ctx.lineWidth = 1; ctx.fillStyle = '#486054'; ctx.strokeStyle = '#d6e0d5';
    for (const degrees of [0, 50, 100]) {
      ctx.fillText(degrees + '°', 0, y(degrees) + 4);
      ctx.beginPath(); ctx.moveTo(32, y(degrees)); ctx.lineTo(w - 3, y(degrees)); ctx.stroke();
    }
    ctx.save(); ctx.beginPath(); ctx.rect(31, 0, w - 31, h); ctx.clip();
    ctx.beginPath();
    for (const p of this.points) ctx.lineTo(x(p.seconds), y(p.temperature));
    ctx.lineTo(x(this.latest.seconds), y(this.latest.temperature));
    ctx.strokeStyle = '#09705a'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.beginPath(); ctx.arc(x(this.latest.seconds), y(this.latest.temperature), 3, 0, 2 * Math.PI);
    ctx.fillStyle = '#09705a'; ctx.fill(); ctx.restore();
    this.from.textContent = start / 60 + ' min'; this.to.textContent = end / 60 + ' min';
  }
}
