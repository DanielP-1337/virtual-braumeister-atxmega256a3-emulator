import { parseHex } from '../src/hex.mjs';
import { Lab } from '../boards/knx/lab.mjs';
import { RESET_CLOCK_HZ } from '../src/timer-board.mjs';

const element = id => document.getElementById(id);
const status = element('status');
const controls = ['press','add','reset'].map(element);
const [press, add, reset] = controls;
const rows = document.querySelector('tbody');

function showPin(id, board) {
  const output = element(id);
  output.hidden = !board;
  if (!board) return;
  output.classList.toggle('on', board.pin === 1);
  output.textContent = ['AUS','EIN'][board.pin] ?? 'Hochohmig';
}

async function load(name) {
  const response = await fetch('./examples/knx/' + name + '.hex');
  if (!response.ok) throw Error(name + ' · HTTP ' + response.status);
  return parseHex(await response.text());
}

try {
  const [button, actuator] = await Promise.all(['button','actuator'].map(load));
  let lab, second;
  function render() {
    showPin('first', lab.actuator);
    showPin('second', second);
    add.hidden = Boolean(second);
    status.textContent = lab.boards.length + ' Teilnehmer · ' +
      (lab.bus.log.length ? 'Letzter Wert ' + (lab.bus.log.at(-1).value ? 'EIN' : 'AUS') : 'Noch keine Telegramme');
    rows.replaceChildren();
    for (const frame of lab.bus.log.slice().reverse()) {
      const row = rows.insertRow();
      const raw = frame.bytes.map(b => b.toString(16).padStart(2,'0')).join(' ').toUpperCase();
      for (const value of [(frame.cycle * 1000 / RESET_CLOCK_HZ).toFixed(3), frame.source,
        frame.group, 'GroupValueWrite', frame.value ? 'EIN' : 'AUS', frame.recipients, raw]) {
        row.insertCell().textContent = value;
      }
    }
  }
  function start() {
    lab = new Lab(button, actuator);
    press.disabled = add.disabled = false;
    second = null;
    render();
  }
  start();
  for (const control of controls) control.disabled = false;
  reset.onclick = start;
  add.onclick = () => {
    second = lab.attach(actuator, '1/0/1');
    lab.advance(100);
    render();
  };
  press.onclick = () => {
    press.disabled = true;
    reset.disabled = add.disabled = true;
    requestAnimationFrame(() => {
      try {
        lab.press();
        render();
        press.disabled = false;
        add.disabled = false;
      } catch (error) {
        status.textContent = 'Simulation angehalten · ' + error.message;
      } finally {
        reset.disabled = false;
      }
    });
  };
} catch (error) {
  status.textContent = 'Start fehlgeschlagen · ' + error.message;
}
