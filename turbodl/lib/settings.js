// Ajustes en chrome.storage.local (solo SW, popup y gestor; el offscreen no tiene
// chrome.storage, así que el SW le pasa una copia con cada orden).

import { MiB } from './util.js';
import { KINDS, kindOf } from './kinds.js';

export const PER_HOST_MAX = 6; // Chrome no abre más de 6 conexiones HTTP/1.1 por servidor.
export const NATIVE_MAX = 64; // el motor nativo (Go) no tiene ese límite

export const DEFAULTS = {
  enabled: true,
  minSizeMB: 10,
  connections: 6, // por descarga (1-6)
  maxTotalConnections: 12, // entre todas las descargas
  excludedDomains: [],
  engine: 'auto', // 'auto' = motor nativo si está instalado; 'browser' = siempre el del navegador
  nativeConnections: 16,
  nativeMaxActive: 4, // descargas a la vez con el motor nativo; las demás esperan en cola
  nativeDir: '', // vacío = carpeta Descargas del usuario
  dirs: {}, // carpeta de cada tipo ({ video: 'D:\\Vídeos' }); los que falten, a nativeDir
  notify: true, // avisar al terminar o si algo falla
  limit: 'off', // tope de velocidad: 'off', 'soft' (limitSoft) o 'custom' (limitMB)
  limitSoft: 0, // bytes/s: la mitad de lo que daba la línea al elegirlo
  limitMB: 5, // MB/s
};

/** El tope de velocidad que hay puesto, en bytes/s (0 = ninguno). */
export function limitOf(s) {
  return s.limit === 'soft' ? s.limitSoft : s.limit === 'custom' ? Math.round(s.limitMB * MiB) : 0;
}

/** La carpeta donde se guarda un archivo con ese nombre ('' = Descargas). */
export function dirFor(s, filename) {
  return s.dirs[kindOf(filename)] || s.nativeDir;
}

export async function getSettings() {
  const s = await chrome.storage.local.get('settings');
  return normalize({ ...DEFAULTS, ...(s.settings || {}) });
}

const NUMBERS = ['minSizeMB', 'connections', 'maxTotalConnections', 'nativeConnections', 'nativeMaxActive', 'limitMB'];

/** Una casilla de número vacía (se está borrando para escribir otro) no cambia nada. */
export async function setSettings(changes) {
  changes = { ...changes };
  for (const k of NUMBERS) if (k in changes && String(changes[k] ?? '').trim() === '') delete changes[k];
  const next = normalize({ ...(await getSettings()), ...changes });
  await chrome.storage.local.set({ settings: next });
  return next;
}

function clampInt(v, min, max, def) {
  v = Math.round(Number(v));
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
}

/** Lo que se pegue («https://www.web.com/descargas/») se queda en su dominio («web.com»). */
export function cleanDomain(d) {
  return String(d).trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#\\].*$/, '').replace(/^.*@/, '')
    .replace(/:\d*$/, '').replace(/\.+$/, '').replace(/^www\.(?=.*\.)/, '');
}

function normalize(s) {
  return {
    enabled: !!s.enabled,
    minSizeMB: Math.max(0, Number(s.minSizeMB) || 0),
    connections: clampInt(s.connections, 1, PER_HOST_MAX, DEFAULTS.connections),
    maxTotalConnections: clampInt(s.maxTotalConnections, 1, 64, DEFAULTS.maxTotalConnections),
    engine: s.engine === 'browser' ? 'browser' : 'auto',
    nativeConnections: clampInt(s.nativeConnections, 1, NATIVE_MAX, DEFAULTS.nativeConnections),
    nativeMaxActive: clampInt(s.nativeMaxActive, 1, 20, DEFAULTS.nativeMaxActive),
    nativeDir: String(s.nativeDir || ''),
    dirs: Object.fromEntries(KINDS.map(([k]) => [k, String(s.dirs?.[k] || '')]).filter(([, d]) => d)),
    notify: s.notify !== false,
    limit: s.limit === 'custom' || (s.limit === 'soft' && s.limitSoft > 0) ? s.limit : 'off',
    limitSoft: Math.max(0, Math.round(Number(s.limitSoft) || 0)),
    limitMB: Math.min(10_000, Math.max(0.1, Math.round((Number(String(s.limitMB).replace(',', '.')) || DEFAULTS.limitMB) * 10) / 10)),
    excludedDomains: [...new Set((Array.isArray(s.excludedDomains) ? s.excludedDomains : String(s.excludedDomains || '').split(/[\s,;]+/))
      .map(cleanDomain).filter(Boolean))],
  };
}
