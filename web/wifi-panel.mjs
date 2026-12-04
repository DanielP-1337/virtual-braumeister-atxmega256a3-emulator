const mode = document.getElementById('wifi-mode');
const port = document.getElementById('relay-port');
const status = document.getElementById('wifi-status');
const device = document.getElementById('wifi-device');
const config = document.getElementById('relay-config');
const storageKey = 'braumeister.virtual-wifi.v1';
const hex = data => Array.from(data, byte => byte.toString(16).padStart(2, '0')).join('');
let profile;
let storageError = '';

function storedDevice() {
  if (profile) return profile;
  try { profile = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  if (!profile || !/^02[0-9a-f]{14}$/.test(profile.id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    bytes[0] = 2;
    profile = { id: hex(bytes) };
    saveProfile();
  }
  return profile;
}

function saveProfile() {
  try { localStorage.setItem(storageKey, JSON.stringify(profile)); }
  catch { storageError = 'Gerätekennung und Rezepte bleiben nur in diesem Tab erhalten.'; }
}

export function saveWifiEeprom(bytes) {
  storedDevice().eeprom = btoa(String.fromCharCode(...bytes));
  saveProfile();
}

export function wifiSettings() {
  const settings = { type: 'wifi', mode: mode.value, port: Number(port.value) };
  if (mode.value !== 'off') {
    const saved = storedDevice();
    settings.eui = Uint8Array.from(saved.id.match(/../g), byte => parseInt(byte, 16));
    if (typeof saved.eeprom === 'string') {
      try {
        const bytes = Uint8Array.from(atob(saved.eeprom), char => char.charCodeAt(0));
        if (bytes.length === 4096) settings.eeprom = bytes;
      } catch {}
    }
  }
  return settings;
}

export function setupWifi(change) {
  const query = new URLSearchParams(location.search);
  if (query.get('wlan') === 'bridge') mode.value = 'bridge';
  const defaultPort = Number(query.get('relayPort') || (location.hostname === '127.0.0.1' && location.port) || 4173);
  if (Number.isInteger(defaultPort) && defaultPort > 0 && defaultPort <= 65535) port.value = defaultPort;
  mode.onchange = port.onchange = () => { if (port.reportValidity()) change(); };
}

export function renderWifi(state) {
  config.hidden = mode.value !== 'bridge';
  const wifi = state?.wifi;
  const pending = state?.cycles > 0 && ((wifi?.mode ?? 'off') !== mode.value ||
    (wifi?.mode === 'bridge' && wifi.port !== Number(port.value)));
  let message = '';
  if (pending) message = 'Die Änderung wird beim nächsten Reset übernommen.';
  else if (wifi?.error) message = wifi.error + '. Prüfe das Relay und die Geräteadresse der Bridge.';
  else if (wifi?.mode === 'bridge' && wifi.responses) message = 'Bridge antwortet · ' + wifi.responses + ' Geräteanfragen beantwortet';
  else if (wifi?.configured) message = wifi.mode === 'bridge' ? 'WLAN verbunden · warte auf die HA-Bridge' : 'Mit dem virtuellen Netz BrewLab verbunden';
  else if (wifi?.present) message = 'Modul bereit · WLAN wird eingerichtet';
  else if (mode.value !== 'off') message = state?.cycles ? 'WLAN-Modul startet …' : 'Beim Start verbindet sich die Firmware mit BrewLab.';
  status.textContent = [message, storageError].filter(Boolean).join(' ');
  status.hidden = !status.textContent;
  device.textContent = wifi?.device ? 'Virtuelle Geräte-ID · ' + wifi.device : '';
  device.hidden = !device.textContent;
}
