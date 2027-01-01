// Actualización de las listas con TurboBLOCK.exe (host com.turboblock.native).
//
// Cada 6 h se le pide al programa que mire si hay listas nuevas. Él las descarga
// (con caché: casi siempre responde "sin cambios"), las compila y las escribe en
// la carpeta de la extensión. Si la huella no es la de las reglas que Chrome tiene
// cargadas, la extensión se recarga para que las lea (lib/reload.js, cuando no moleste).
// Sin el programa instalado, la extensión funciona igual con las listas que trae.

import { getSettings } from './settings.js';
import { getMeta } from './engine.js';
import { loadedBuild, reloadSoon, uselessReload } from './reload.js';

const HOST = 'com.turboblock.native';
const ALARM = 'update-lists';
const EVERY_MIN = 6 * 60;

export function init() {
  chrome.alarms.get(ALARM).then((a) => {
    if (!a) chrome.alarms.create(ALARM, { delayInMinutes: 2, periodInMinutes: EVERY_MIN });
  });
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === ALARM) runUpdate(false).catch(() => {});
  });
}

let busy = null;

/** Devuelve el estado guardado en "updateState". */
export function runUpdate(force) {
  if (busy) return busy;
  busy = doUpdate(force).finally(() => { busy = null; });
  return busy;
}

/** ¿Se está buscando ahora mismo? Lo guardado no sirve: Chrome se puede cerrar a mitad. */
export const isRunning = () => !!busy;

async function doUpdate(force) {
  const s = await getSettings();
  if (!force && !s.autoUpdate) return (await chrome.storage.local.get('updateState')).updateState;
  const build = await loadedBuild() || (await getMeta()).build;
  const state = { lastCheck: Date.now(), native: false, ok: false, error: '', build };
  await chrome.storage.local.set({ updateState: { ...state, running: true } });
  let res;
  try {
    res = await ask({ cmd: 'update', build, force: !!force });
    state.native = true;
  } catch (e) {
    state.error = e.message;
    await chrome.storage.local.set({ updateState: state });
    return state;
  }
  state.ok = !!res.ok;
  state.error = res.ok ? '' : res.result?.error || res.error || 'Error desconocido';
  // Listas que no se han podido mirar (sin Internet…): se sigue con las guardadas, pero no
  // se puede decir que esté todo al día.
  const { stale, why, staleSince } = res.result || {};
  if (stale?.length) Object.assign(state, { stale: stale.length, why: why || '', staleSince: staleSince || '' });
  const newBuild = res.result?.build;
  if (newBuild && newBuild !== build && !(await uselessReload(newBuild))) {
    state.build = newBuild;
    state.pending = true;
    await chrome.storage.local.set({ updateState: state, lastUpdate: Date.now() });
    // Las reglas nuevas ya están en disco: Chrome las lee al recargar la extensión.
    await reloadSoon(newBuild);
    return state;
  }
  await chrome.storage.local.set({ updateState: state });
  return state;
}

/** Los colores elegidos en TurboSETUP. Se guardan para los avisos que salen dentro de las webs. */
export async function aspecto() {
  const r = await ask({ cmd: 'aspecto' });
  if (!r.ok || typeof r.css !== 'string') return null;
  if (((await chrome.storage.local.get('aspecto')).aspecto || '') !== r.css) await chrome.storage.local.set({ aspecto: r.css });
  return r.css;
}

// Copias de seguridad en el PC (native/copias.go).
export async function saveCopy(data) {
  const r = await ask({ cmd: 'copia', data }, 30_000);
  if (!r.ok) throw new Error(r.error || 'no se ha podido guardar la copia');
  return !!r.saved;
}
export async function listCopies() {
  const r = await ask({ cmd: 'copias' }, 15_000);
  // Un TurboBLOCK.exe de antes no conoce esta orden.
  if (!r.ok || !Array.isArray(r.copias)) throw new Error('Este TurboBLOCK.exe es antiguo: actualízalo para tener copias automáticas');
  return { copies: r.copias, dir: r.dir || '' };
}
export async function readCopy(name) {
  let text = '', from = 0;
  do {
    const r = await ask({ cmd: 'copia-lee', name, from }, 15_000);
    if (!r.ok || typeof r.text !== 'string') throw new Error(r.error || 'no se ha podido leer la copia');
    text += r.text;
    from = r.next || 0;
  } while (from);
  return text;
}

let lastId = 0;
function ask(msg, wait = 5 * 60_000) {
  return new Promise((resolve, reject) => {
    let port;
    try {
      port = chrome.runtime.connectNative(HOST);
    } catch (e) {
      reject(new Error('TurboBLOCK.exe no está instalado'));
      return;
    }
    const id = lastId = Math.max(Date.now(), lastId + 1);
    const timer = setTimeout(() => { port.disconnect(); reject(new Error('TurboBLOCK.exe no contesta')); }, wait);
    port.onMessage.addListener((m) => {
      if (m.id !== id) return;
      clearTimeout(timer);
      port.disconnect();
      resolve(m);
    });
    port.onDisconnect.addListener(() => {
      clearTimeout(timer);
      const err = chrome.runtime.lastError?.message || '';
      reject(new Error(/not found|no se encontr/i.test(err) ? 'TurboBLOCK.exe no está instalado' : err || 'TurboBLOCK.exe se ha cerrado sin contestar'));
    });
    port.postMessage({ ...msg, id });
  });
}
