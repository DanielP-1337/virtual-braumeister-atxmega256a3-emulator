// Only the notebook relay knows the HA device listener's address. The
// browser forwards the firmware's form and returns the Bridge's reply bytes.
export class BridgeLink {
  constructor(port) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('Ungültiger Relay-Port');
    this.url = 'http://127.0.0.1:' + port + '/emulator/bridge';
    this.pending = null;
    this.error = '';
    this.device = '';
    this.retryAt = 0;
    this.clock = null;
    this.clockConnected = false;
    this.clockRetryAt = 0;
  }

  async exchange(body) {
    const identity = /^(?:bm_stat|rz)=[^;]*;([a-f0-9]{16});/i.exec(new TextDecoder().decode(body.subarray(0, 100)));
    if (identity) this.device = identity[1];
    if (this.pending || performance.now() < this.retryAt) return null;
    const controller = new AbortController();
    this.pending = controller;
    const timeout = setTimeout(() => controller.abort(), 7500);
    try {
      const response = await fetch(this.url, {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Braumeister-Emulator': '1' },
        body, signal: controller.signal,
      });
      if (!response.ok) throw new Error('Relay meldet HTTP ' + response.status);
      const reply = new Uint8Array(await response.arrayBuffer());
      if (!reply.length || reply.length > 8192) throw new Error('Ungültige Geräteantwort');
      this.error = '';
      return reply;
    } catch (error) {
      this.error = error instanceof TypeError ? 'Lokales Relay nicht erreichbar' : error.message;
      this.retryAt = performance.now() + 3000;
      return null;
    } finally {
      clearTimeout(timeout);
      this.pending = null;
    }
  }

  async startClock(wake) {
    if (this.clock || performance.now() < this.clockRetryAt) return;
    const stream = new AbortController();
    this.clock = stream;
    try {
      const response = await fetch(this.url, {
        headers: { Accept: 'text/event-stream', 'X-Braumeister-Emulator': '1' },
        credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: stream.signal,
      });
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'text/event-stream') {
        // Earlier notebook relays only implement the JSON status check.
        if (response.ok && this.clock === stream) this.clockRetryAt = performance.now() + 60000;
        await response.body?.cancel();
        return;
      }
      const reader = response.body.getReader();
      while (!(await reader.read()).done && this.clock === stream) {
        this.clockConnected = true;
        wake();
      }
    } catch {
      // Firmware traffic reports upstream errors. Local pacing can use timers.
    } finally {
      if (this.clock === stream) {
        this.clock = null;
        this.clockConnected = false;
        this.clockRetryAt = Math.max(this.clockRetryAt, performance.now() + 5000);
        wake();
      }
    }
  }

  stopClock() {
    this.clock?.abort();
    this.clock = null;
    this.clockConnected = false;
  }

  close() { this.stopClock(); this.pending?.abort(); }
}
