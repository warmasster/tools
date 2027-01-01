// Recargar la extensión, que es la única forma de que Chrome lea las reglas nuevas (o una
// versión nueva que ha puesto TurboSETUP). Al recargar se cierran sus páginas, así que se
// espera a que no haya ninguna abierta: puede haber filtros a medio escribir.

import { getMeta } from './engine.js';

const { version } = chrome.runtime.getManifest();

/** La huella de las reglas que Chrome tiene cargadas (la del disco puede ser ya otra). */
export async function loadedBuild() {
  return (await chrome.storage.session.get('loadedBuild')).loadedBuild || '';
}

/**
 * Se llama cada vez que arranca el programa de fondo. Devuelve true solo la primera vez
 * desde que Chrome cargó la extensión: lo de «session» se borra al recargarla.
 */
export async function firstRun() {
  if (await loadedBuild()) return false;
  await chrome.storage.session.set({ loadedBuild: (await getMeta()).build });
  const { version: last, updateState } = await chrome.storage.local.get(['version', 'updateState']);
  const patch = {};
  if (last !== version) {
    patch.version = version;
    if (last) patch.news = version; // «Actualizado a la 1.2.0», una vez, en la ventanita
  }
  // Lo que se quedó a medias al cerrarse Chrome o al recargar ya no está pasando.
  if (updateState?.running || updateState?.pending || updateState?.reloading) {
    const { running, pending, reloading, ...rest } = updateState;
    // Una búsqueda cortada no llegó a mirar nada; una recarga sí, y acaba de terminar.
    patch.updateState = running ? { ...rest, lastCheck: 0 } : rest;
  }
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
  return true;
}

/** Recarga en cuanto no haya ninguna página de TurboBLOCK abierta. what: huella o versión nueva. */
export async function reloadSoon(what) {
  await chrome.storage.session.set({ reloadPending: what });
  return tryReload();
}

/** ¿Ya se recargó por esto y no ha servido? (Otra copia de la extensión en otra carpeta.) No se insiste. */
export const uselessReload = async (what) => (await chrome.storage.local.get('reloadedFor')).reloadedFor === what && !(await reloadPending());

async function reload(extra = {}) {
  const { reloadPending: what = '' } = await chrome.storage.session.get('reloadPending');
  await chrome.storage.local.set({ ...extra, reloadedFor: what });
  chrome.runtime.reload();
}

export async function reloadPending() {
  return !!(await chrome.storage.session.get('reloadPending')).reloadPending;
}

export async function tryReload() {
  if (!(await reloadPending())) return false;
  const open = await chrome.runtime.getContexts({ contextTypes: ['TAB', 'POPUP'] });
  if (open.length) return false;
  await reload();
  return true;
}

/** Recargar ya, porque lo ha pedido el usuario desde las opciones: se vuelven a abrir donde estaban. */
export const reloadNow = (hash) => reload({ reopen: /^#[a-z]+$/.test(hash || '') ? hash : '#panel' });

/**
 * ¿Hay otra versión en la carpeta? TurboBLOCK.exe cambia la carpeta entera, pero Chrome
 * sigue con la de antes hasta que se recarga. Se mira dos veces seguidas antes de creérselo.
 */
export async function checkVersion() {
  let disk = '';
  try { disk = (await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).json()).version; } catch { return; }
  const { diskVersion } = await chrome.storage.session.get('diskVersion');
  if (disk === version || !disk) { if (diskVersion) await chrome.storage.session.remove('diskVersion'); return; }
  if (diskVersion !== disk) { await chrome.storage.session.set({ diskVersion: disk }); return; }
  if (!(await uselessReload(disk))) await reloadSoon(disk);
}
