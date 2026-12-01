export function menuKeys(argument) {
  if (argument === undefined) return [];
  const keys = argument.split(',');
  if (!keys.every(key => /^PF[4-7]$/.test(key))) throw new Error('Expected comma-separated PF4, PF5, PF6 or PF7 keys');
  return keys;
}

// Each synthetic input is sampled by the original timer interrupt. Wait for a
// foreground return and a low interval before arming another key, including repeats.
export class MenuKeySequence {
  constructor(keys) {
    this.keys = [...keys];
    this.actions = [];
    this.current = null;
    this.earliestSample = 0;
  }
  arm(clock, samples) {
    if (this.current || this.actions.length === this.keys.length || samples < this.earliestSample) return;
    const key = this.keys[this.actions.length];
    this.current = {key, id:Number(key.slice(2))-3, start:clock, sample:samples, events:[], dispatch:null};
  }
  highPin(samples) {
    const current = this.current ?? this.actions.at(-1);
    if (!current) return null;
    const offset = samples - current.sample;
    return offset >= 8 && offset < 52 ? current.id + 3 : null;
  }
  observe(kind, id, clock, samples) {
    const current = this.current;
    if (current?.id !== id || current.events.some(e => e.kind === kind)) return;
    current.events.push({kind,clock,samples:samples-current.sample});
  }
  beginDispatch(state, mode, clock) {
    const current = this.current;
    if (current && !current.dispatch && current.events.some(e => e.kind === 'consume')) {
      current.dispatch = {state,mode,clock};
    }
  }
  finish(ret, samples) {
    const current = this.current;
    if (!current?.dispatch) return false;
    current.dispatch.return = ret;
    this.actions.push(current);
    this.current = null;
    this.earliestSample = Math.max(current.sample + 144,samples + 16);
    return this.actions.length === this.keys.length;
  }
}
