// Copias automáticas: Chrome borra los ajustes de una extensión al quitarla, así que cada
// vez que cambian se le pasan a TurboBLOCK.exe, que los guarda en un archivo de este PC
// (native/copias.go). Se puede apagar, y no sale nada a Internet.

import { getSettings } from './settings.js';
import { backup, contents } from './backup.js';
import { saveCopy, listCopies, readCopy } from './updater.js';

const ALARM = 'copy';

export function init() {
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) save().catch(() => {}); });
}

/** Han cambiado los ajustes: se espera un minuto por si vienen más cambios seguidos. */
export async function changed() {
  chrome.alarms.create(ALARM, { delayInMinutes: 1 });
  // Con webs o filtros nuevos ya no se ofrece la copia de antes: los taparía. Sigue en las opciones.
  if (worth(await getSettings())) await chrome.storage.local.remove('offer');
}

/** Con todo de serie no hay nada que perder, y no debe taparte una copia buena. */
function worth(s) {
  const c = contents(s);
  return c.webs + c.filters + s.enterAnyway.length + Object.keys(s.siteOff).length > 0;
}

export async function save() {
  const s = await getSettings();
  if (!s.autoCopy || !worth(s)) return false;
  return saveCopy(await backup());
}

/** Las que hay en el PC, para enseñarlas en las opciones. */
export async function list() {
  try { return { ...await listCopies(), error: '' }; } catch (e) { return { copies: [], dir: '', error: e.message }; }
}

export const read = (name) => readCopy(String(name));

/** Recién instalada: si en este PC queda una copia de antes, se ofrece (y si dices que no, no se insiste). */
export async function offer() {
  const { settings, offerNo } = await chrome.storage.local.get(['settings', 'offerNo']);
  if (offerNo || (settings && worth(await getSettings()))) return;
  const last = (await list()).copies[0];
  if (last && last.webs + last.filters > 0) await chrome.storage.local.set({ offer: last });
}

