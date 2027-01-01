// El archivo de la copia de seguridad: el mismo para «Guardar copia» y para las copias
// automáticas que guarda TurboBLOCK.exe en el PC.

import { getSettings, saveSettings, complete, brokenKeys } from './settings.js';
import { filterLines } from './userfilters.js';

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Lo que se guarda. Los ajustes van siempre enteros, aunque no se haya tocado ninguno. */
export async function backup() {
  const { statsDays, statsTotal } = await chrome.storage.local.get(['statsDays', 'statsTotal']);
  return {
    app: 'TurboBLOCK', version: chrome.runtime.getManifest().version, saved: new Date().toISOString(),
    settings: await getSettings(), ...(statsDays && { statsDays }), ...(statsTotal && { statsTotal }),
  };
}

/** Lee el texto de una copia. Si algo no es lo que tiene que ser, no vale entera. */
export function readBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error('el archivo no es una copia o está cortado'); }
  if (!isObject(d) || d.app !== 'TurboBLOCK') throw new Error('no es una copia de TurboBLOCK');
  const hasStats = isObject(d.statsTotal) || isObject(d.statsDays);
  // Las primeras versiones no guardaban los ajustes si no se había tocado ninguno.
  if (d.settings === undefined && !hasStats) throw new Error('la copia está vacía');
  if (d.settings !== undefined && brokenKeys(d.settings).length) throw new Error('la copia está estropeada y no se ha cambiado nada');
  return {
    saved: d.saved, version: d.version,
    settings: d.settings === undefined ? null : complete(d.settings),
    statsDays: isObject(d.statsDays) ? d.statsDays : null,
    statsTotal: isObject(d.statsTotal) ? d.statsTotal : null,
  };
}

/** Cuántas webs y cuántos filtros hay en unos ajustes. */
export const contents = (s) => ({ webs: s.allow.length + s.popupAllow.length, filters: filterLines(s.userFilters).length });

/** Pone una copia (ya leída con readBackup) en lugar de lo de ahora. Devuelve lo que había. */
export async function restore(b) {
  const before = await chrome.storage.local.get(['settings', 'statsDays', 'statsTotal']);
  if (b.settings) await saveSettings(() => b.settings);
  const stats = {};
  if (b.statsDays) stats.statsDays = b.statsDays;
  if (b.statsTotal) stats.statsTotal = b.statsTotal;
  if (Object.keys(stats).length) await chrome.storage.local.set(stats);
  return before;
}

/** Deshace lo anterior: lo que no estaba, se quita. */
export async function undo(before) {
  const gone = ['settings', 'statsDays', 'statsTotal'].filter((k) => !(k in before));
  if (gone.length) await chrome.storage.local.remove(gone);
  await chrome.storage.local.set(before);
}
