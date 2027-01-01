// Ajustes del usuario (chrome.storage.local, clave "settings").

import { cleanHost, hostIn } from './util.js';

export const CATEGORIES = [
  { id: 'ads', name: 'Anuncios', hint: 'También los de vídeo (YouTube, Twitch…). EasyList, EasyList Spanish, uBlock y Peter Lowe' },
  { id: 'privacy', name: 'Rastreadores', hint: 'EasyPrivacy y uBlock Privacy' },
  { id: 'malware', name: 'Malware y estafas', hint: 'uBlock Badware y URLhaus' },
  { id: 'cookies', name: 'Avisos de cookies', hint: 'Los rechaza cuando puede y, si no, los esconde' },
  { id: 'annoyances', name: 'Molestias', hint: 'Botones sociales, carteles de suscripción, avisos de notificaciones…' },
];

export const DEFAULTS = {
  enabled: true,
  cats: { ads: true, privacy: true, malware: true, cookies: false, annoyances: false },
  popups: true, // bloquear ventanas emergentes
  strictPopups: true, // también las que no están en las listas
  allow: [], // webs donde TurboBLOCK no actúa
  popupAllow: [], // webs que pueden abrir ventanas
  userFilters: '',
  autoUpdate: true,
  noNotifications: false, // contestar «no» a «¿Permitir notificaciones?»
  toasts: true, // aviso en la página al cerrar una ventana emergente
  allowUntil: {}, // webs de «allow» que vuelven solas: { web: hora }
  siteOff: {}, // partes apagadas en una web que se veía mal: { web: ['ocultar', 'rastreadores'] }
  enterAnyway: [], // webs de la lista de peligrosas en las que se ha dicho «Permitir siempre»
  autoCopy: true, // copia automática de webs y filtros con TurboBLOCK.exe
  sponsor: false, // saltar los patrocinios de YouTube (pregunta a SponsorBlock)
};

/** Las partes que se pueden apagar en una sola web. Las ventanas van en popupAllow. */
export const PARTS = ['ocultar', 'rastreadores'];

/** Las partes apagadas en una web: por ella misma o por su dominio (tienda.com vale para m.tienda.com). */
export const partsOff = (s, host) => PARTS.filter((p) => hostIn(host, Object.keys(s.siteOff).filter((h) => s.siteOff[h].includes(p))));

const kind = (v) => (Array.isArray(v) ? 'lista' : v === null ? 'nada' : typeof v);

/**
 * Los ajustes completos a partir de los guardados. Lo que no sea del tipo que toca (un
 * archivo estropeado, una versión rara) se cambia por lo de serie: nada de lo que viene
 * detrás tiene que desconfiar. Lo que no se conoce se conserva.
 */
export function complete(raw) {
  const s = { ...DEFAULTS, ...(kind(raw) === 'object' ? raw : {}) };
  for (const [k, def] of Object.entries(DEFAULTS)) if (kind(s[k]) !== kind(def)) s[k] = def;
  for (const k of ['allow', 'popupAllow', 'enterAnyway']) s[k] = s[k].filter((x) => typeof x === 'string' && x);
  s.cats = { ...DEFAULTS.cats, ...Object.fromEntries(Object.entries(s.cats).filter(([, v]) => typeof v === 'boolean')) };
  s.allowUntil = Object.fromEntries(Object.entries(s.allowUntil).filter(([, v]) => Number.isFinite(v)));
  s.siteOff = Object.fromEntries(Object.entries(s.siteOff).map(([h, l]) => [h, Array.isArray(l) ? l.filter((x) => PARTS.includes(x)) : []]).filter(([, l]) => l.length));
  return s;
}

/** Qué ajustes de un archivo no son lo que deberían ser. Con uno solo, no se recupera nada. */
export function brokenKeys(raw) {
  if (kind(raw) !== 'object') return ['settings'];
  return Object.entries(DEFAULTS).filter(([k, def]) => k in raw && kind(raw[k]) !== kind(def)).map(([k]) => k);
}

export async function getSettings() {
  return complete((await chrome.storage.local.get('settings')).settings);
}

/**
 * Los ajustes tal y como se aplican ahora: con las webs mal escritas fuera y con lo que se
 * está probando en «Esta web se ve mal», que no se guarda hasta decir «Ya va».
 */
export async function getActive() {
  const s = await getSettings();
  const now = Date.now();
  const real = (l) => l.filter((h) => cleanHost('http://' + h) === h);
  s.allow = real(s.allow).filter((h) => !(s.allowUntil[h] <= now));
  s.popupAllow = real(s.popupAllow);
  s.enterAnyway = real(s.enterAnyway);
  const { arreglo } = await chrome.storage.session.get('arreglo');
  if (arreglo?.host) {
    const { host, part } = arreglo;
    if (part === 'todo') s.allow.push(host);
    else if (part === 'ventanas') s.popupAllow.push(host);
    else if (PARTS.includes(part)) s.siteOff[host] = [...new Set([...(s.siteOff[host] || []), part])];
  }
  return s;
}

/** Las webs apuntadas que no pueden ser ninguna (de versiones de antes o de una copia). */
export const wrongHosts = (s) => [...s.allow, ...s.popupAllow].filter((h) => cleanHost('http://' + h) !== h);

/**
 * Cambia ajustes. patch puede ser una función que recibe los de ahora mismo. Va por turnos:
 * la ventanita, las opciones y el programa de fondo escriben en el mismo sitio, y sin turno
 * el último borra lo que acaba de guardar el otro.
 */
export function saveSettings(patch) {
  return navigator.locks.request('turboblock-ajustes', async () => {
    const s = await getSettings();
    const p = typeof patch === 'function' ? patch(s) : patch;
    const next = { ...s, ...p };
    if (p.cats) next.cats = { ...s.cats, ...p.cats };
    await chrome.storage.local.set({ settings: next });
    return next;
  });
}

/** Las webs en pausa cuya hora ya ha pasado. */
export const expired = (s, now = Date.now()) => s.allow.filter((h) => s.allowUntil[h] && s.allowUntil[h] <= now);

/** Quita webs de la pausa (y su hora). */
export function withoutAllow(s, hosts) {
  const gone = new Set(hosts);
  return { allow: s.allow.filter((h) => !gone.has(h)), allowUntil: Object.fromEntries(Object.entries(s.allowUntil).filter(([h]) => !gone.has(h))) };
}
