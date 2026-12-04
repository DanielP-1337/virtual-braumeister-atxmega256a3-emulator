// Lumped water and vessel heat capacity; the same 20 L kettle takes both pipes.
const waterHeatCapacity = 4180; // J/(kg K), approximating 1 kg per litre.
const vesselHeatCapacity = 2000; // J/K of metal in thermal contact with the water.
const heatLoss = 7; // W/K, effective heat exchange with room air.
const roomTemperature = 20;
export const heaterWatts = 2000;

export class Kettle {
  constructor(litres = 20) {
    this.temperature = 12;
    this.seconds = 0;
    this.heating = false;
    this.setVolume(litres);
  }

  setVolume(litres) {
    if (litres !== 10 && litres !== 20) throw new RangeError('Expected a 10 or 20 litre fill');
    this.litres = litres;
  }

  // Integrate each constant-power interval analytically. Pausing, changing
  // playback speed or splitting an interval into smaller slices costs no energy.
  temperatureAt(seconds) {
    const dt = seconds - this.seconds;
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Kettle time must be monotonic');
    if (!dt) return this.temperature;
    const capacity = this.litres * waterHeatCapacity + vesselHeatCapacity;
    const equilibrium = roomTemperature + (this.heating ? heaterWatts / heatLoss : 0);
    return Math.min(100, this.temperature +
      (equilibrium - this.temperature) * -Math.expm1(-dt * heatLoss / capacity));
  }

  advanceTo(seconds) {
    this.temperature = this.temperatureAt(seconds);
    this.seconds = seconds;
  }

  setHeater(on, seconds) {
    if (on === this.heating) return;
    this.advanceTo(seconds);
    this.heating = on;
  }
}
