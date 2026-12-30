import { readFirmware } from '../boards/knx/developer.mjs';

const el = id => document.getElementById(id);
const hex = (n,width=2) => n.toString(16).toUpperCase().padStart(width,'0');
const fmt = new Intl.NumberFormat('de-DE');
function text(id,value) {
  if (el(id).textContent !== value) el(id).textContent = value;
}

function registerCells(id,names) {
  const values = names.map(name => {
    const cell = document.createElement('span');
    const value = document.createElement('b');
    cell.append(name,value);
    el(id).append(cell);
    return value;
  });
  return (data,highlight=false) => values.forEach((value,i) => {
    const changed = value.textContent !== data[i];
    value.parentElement.classList.toggle('changed',highlight && changed);
    if (changed) value.textContent = data[i];
  });
}

function renderPorts(gpio) {
  const cells = ['Port','DIR','OUT','IN'];
  const bits = n => n.toString(2).padStart(8,'0');
  for (const [name,p] of Object.entries(gpio.snapshotAll())) {
    const sample = [...bits(p.inputSample)].map((bit,i) => p.inputKnownMask & (128 >> i) ? bit : '–');
    cells.push(name,bits(p.dir),bits(p.out),sample.join(''));
  }
  cells.forEach((value,i) => {
    if (!el('gpio').children[i]) el('gpio').append(document.createElement(i < 4 || !(i%4) ? 'b' : 'span'));
    const cell = el('gpio').children[i];
    if (cell.textContent !== value) cell.textContent = value;
  });
}

// Only static markup is shared. Firmware names, errors and values use textContent.
export function developerPanel(session, {local = false} = {}) {
  document.querySelector('.workbench').innerHTML = `
      <div class="row cpu-head">
        <div>
          <strong>ATxmega256A3</strong>
          <div class="image-name" id="image-name"></div>
        </div>
        <button id="develop" aria-expanded="false" aria-controls="debugger">Entwicklermodus</button>
      </div>
      <div id="debugger" hidden>
        <div class="cpu-bar">
          <div><span id="cpu-state" class="chip">Pausiert</span></div>
          <div>CPU-Takt<b>2 MHz</b></div>
          <div>PC · Wort<b id="pc"></b></div>
          <div>Taktzyklen<b id="cycles"></b></div>
          <div>Befehle<b id="steps"></b></div>
        </div>
        <div class="tools">
          <button class="primary" id="run">Start</button>
          <button id="pause">Pause</button>
          <button id="step">Einzelschritt</button>
          <button id="reset">Reset</button>
          <button id="load">HEX-Datei öffnen</button>
          <input type="file" id="hex-file" accept=".hex,.ihex,.ihx" hidden>
        </div>
        <p id="cpu-note"></p>
        <p id="cpu-error" role="alert"></p>
        <div class="inspect" role="group" aria-label="Inspektor">
          <button aria-pressed="true" data-panel="registers">Register</button>
          <button aria-pressed="false" data-panel="memory">SRAM</button>
          <button aria-pressed="false" data-panel="ports">GPIO</button>
          <button aria-pressed="false" data-panel="serial">USARTD0</button>
        </div>
        <section id="registers" aria-label="CPU-Register">
          <div id="special" class="reg-grid"></div>
          <div id="general" class="reg-grid"></div>
        </section>
        <section id="memory" hidden aria-label="SRAM">
          <div class="row">
            <label>Adresse 0x<input id="address-hex" size="4" maxlength="6" value="2000" spellcheck="false"></label>
            <button id="jump">Anzeigen</button>
            <button id="prev" aria-label="64 Bytes zurück">←</button>
            <button id="next" aria-label="64 Bytes weiter">→</button>
          </div>
          <p>0x2000 bis 0x5FFF · 64 Bytes pro Seite</p>
          <pre id="dump"></pre>
        </section>
        <section id="ports" hidden aria-label="GPIO">
          <div id="gpio"></div>
          <p>Bits 7 bis 0 · DIR 1 = Ausgang · OUT = Ausgangsregister · IN = externe Pegel · – = unbekannt</p>
        </section>
        <section id="serial" hidden aria-label="USARTD0">
          <div class="row"><strong>USARTD0 · letzte 128 Bytes</strong><button id="clear-serial">Leeren</button></div>
          <p>Neueste zuerst · TX nach dem Stoppbit · RX beim Lesen von DATA</p>
          <pre id="uart"></pre>
        </section>
        <p class="dev-hint">HEX-Dateien bleiben in diesem Tab. Laden und Reset halten die CPU am Resetvektor an. „Zur Demo“ verwirft die lokale Firmware.</p>
      </div>`;
  if (local) {
    document.querySelector('.dev-hint').textContent =
      'Die HEX-Datei bleibt in diesem Tab. Reset startet das geladene Programm am Resetvektor im Pausenzustand. „Demo laden“ stellt die Beispielfirmware wieder her.';
  }
  const buttons = document.querySelectorAll('[data-panel]');
  const registers = registerCells('general',Array.from({length:32},(_,i) => 'R'+i));
  const special = registerCells('special',['SP','SREG','RAMPZ','EIND']);
  let selected = 'registers', address = 0x2000, timer, lastRefresh = 0, loading = false;
  function inspect(node,highlight) {
    const {cpu,trace} = node;
    if (selected === 'registers') {
      special([hex(cpu.sp,4),hex(cpu.sreg),hex(cpu.rampz),hex(cpu.eind)]);
      registers(Array.from(cpu.r,n => hex(n)),highlight);
    } else if (selected === 'ports') {
      renderPorts(node.node.board.gpio);
    } else if (selected === 'memory') {
      const lines = [];
      for (let a=address; a<address+64; a+=8) {
        const bytes = cpu.sram.subarray(a-0x2000,a-0x2000+8);
        lines.push(hex(a,4)+'  '+Array.from(bytes,b => hex(b)).join(' '));
      }
      text('dump',lines.join('\n'));
      el('prev').disabled = address <= 0x2000;
      el('next').disabled = address >= 0x5fc0;
    } else {
      text('uart',trace.length ? [...trace].reverse().map(({cycle,direction,byte}) =>
        String(cycle).padStart(10)+'  '+direction+'  0x'+hex(byte)).join('\n') : 'Noch keine Bytes.');
    }
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  function refresh(highlight=false) {
    const node = session.node;
    if (!node || !session.established || session.attempt) return stop();
    const {board,config,port} = node.node;
    const dev = Boolean(node.firmware);
    const busy = session.busy || loading;
    el('develop').disabled = busy;
    if (local) el('profile').disabled = loading;
    el('send').disabled = busy || !!node.fault || !!node.inputBusy ||
      (local && config.type === 'actuator' && port.queue.length > 0);
    if (config.type === 'actuator') {
      text('pin','PC0 · '+(board.pin == null ? 'Hochohmig' : board.pin ? 'EIN' : 'AUS'));
      el('pin').classList.toggle('on',board.pin === 1);
    }
    if (!dev) return stop();
    if (!node.running) stop();
    const {cpu,running,fault} = node;
    const state = fault ? 'Fehler' : running ? 'Läuft' : 'Pausiert';
    text('cpu-state',state);
    el('cpu-state').classList.toggle('running',running);
    el('cpu-state').classList.toggle('failed',!!fault);
    text('pc','0x'+hex(cpu.pc,5));
    text('cycles',fmt.format(cpu.cycles));
    text('steps',fmt.format(cpu.steps));
    el('run').disabled = busy || running || !!fault;
    el('step').disabled = el('run').disabled;
    el('pause').disabled = !running;
    el('reset').disabled = el('load').disabled = busy;
    if (fault) text('cpu-error',fault+' · Reset oder andere HEX-Datei wählen.');
    const notes = [];
    if (node.pending) notes.push('Bestätigung ausstehend');
    if (node.releasedAt) notes.push('PC0-Impuls aktiv');
    else if (node.inputBusy) notes.push('Tasterzyklus läuft');
    if (port.queue.length) notes.push('RX-Puffer: '+port.queue.length+' Bytes');
    if (!running && node.lastStep) notes.push(node.lastStep);
    text('cpu-note',notes.join(' · ') || (running ? 'Kontinuierliche Ausführung' :
      'Start führt die Firmware aus. Einzelschritt führt einen AVR-Befehl aus.'));
    inspect(node,highlight);
    lastRefresh = performance.now();
  }

  function tick() {
    if (!session.node?.running) return stop();
    session.execute();
    if (!session.node?.running || performance.now()-lastRefresh >= 125) refresh(true);
  }

  function processor(node) {
    stop();
    const dev = Boolean(node.firmware);
    el('debugger').hidden = !dev;
    if (local) el('develop').removeAttribute('aria-expanded');
    else el('develop').setAttribute('aria-expanded',String(dev));
    text('develop',local ? 'Demo laden' : dev ? 'Zur Demo' : 'Entwicklermodus');
    const name = node.firmware?.name ?? node.node.config.type+'.hex';
    const image = node.firmware?.image ?? node.lab.images[node.node.config.type];
    text('image-name',name+' · '+fmt.format(image.count)+' Bytes');
    text('cpu-error','');
    refresh();
  }

  el('develop').onclick = () => {
    if (session.busy || loading) return;
    if (!local && session.firmware) session.useFirmware(null);
    else session.useFirmware({name:session.config.type+'.hex'});
  };
  el('run').onclick = () => {
    if (session.busy || session.node.fault || timer) return;
    session.node.running = true;
    session.node.lastStep = '';
    timer = setInterval(tick,12);
    refresh();
  };
  function pause() { session.node.running = false; refresh(); }
  el('pause').onclick = pause;
  el('step').onclick = () => { session.execute(true); refresh(true); };
  el('reset').onclick = () => { if (!session.busy) session.useFirmware(session.firmware); };
  el('load').onclick = () => el('hex-file').click();
  el('hex-file').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || loading || session.busy) return;
    const current = session.node;
    current.running = false;
    loading = true;
    refresh();
    try {
      const firmware = await readFirmware(file);
      if (current === session.node) session.useFirmware(firmware);
    } catch (error) {
      if (current === session.node) text('cpu-error','Laden fehlgeschlagen · '+error.message);
    } finally {
      loading = false;
      refresh();
    }
  };

  for (const button of buttons) button.onclick = () => {
    selected = button.dataset.panel;
    for (const tab of buttons) {
      el(tab.dataset.panel).hidden = button !== tab;
      tab.setAttribute('aria-pressed',String(tab === button));
    }
    refresh();
  };
  function jump(value) {
    address = Math.max(0x2000,Math.min(0x5fc0,value));
    el('address-hex').value = hex(address,4);
    el('address-hex').setCustomValidity('');
    refresh();
  }
  el('jump').onclick = () => {
    const field = el('address-hex');
    const raw = field.value.trim();
    if (!/^(?:0x)?[2-5][0-9a-f]{3}$/i.test(raw)) {
      field.setCustomValidity('Hex-Adresse von 2000 bis 5FFF eingeben.');
      return field.reportValidity();
    }
    jump(parseInt(raw,16));
  };
  el('address-hex').oninput = event => event.target.setCustomValidity('');
  el('address-hex').onkeydown = event => { if (event.key === 'Enter') el('jump').click(); };
  el('prev').onclick = () => jump(address-64);
  el('next').onclick = () => jump(address+64);
  el('clear-serial').onclick = () => { session.node.trace.length = 0; refresh(); };
  return {processor,stop,refresh,pause};
}
