// Patrocinios de YouTube: dónde empiezan y acaban los trozos de publicidad que el autor
// mete dentro del vídeo. Lo sabe SponsorBlock (https://sponsor.ajay.app), un servicio
// gratuito que mantienen sus usuarios (datos con licencia CC BY-NC-SA 4.0).
//
// Solo se pregunta si se ha encendido en las opciones. No se le dice qué vídeo es: se manda
// el principio de su huella (4 letras de 64), contesta con todos los que empiezan igual y
// aquí se busca el tuyo.

import { getActive } from './settings.js';
import { hostIn, hostOf } from './util.js';

export const service = { url: 'https://sponsor.ajay.app' }; // las pruebas ponen uno suyo
const known = new Map(); // vídeo -> trozos

export const FILES = ['content/aviso.js', 'content/patrocinios.js'];
export const PAGES = '*://*.youtube.com/*';

/**
 * Lo pone o lo quita en las pestañas ya abiertas: YouTube es una sola página que dura horas, y
 * si no, no se notaría hasta recargarla. Donde ya esté puesto no hace nada.
 */
export async function refreshTabs(s) {
  for (const tab of await chrome.tabs.query({ url: PAGES })) {
    if (tab.discarded) continue; // al despertar se carga entera
    const on = s.enabled && s.sponsor && !hostIn(hostOf(tab.url), s.allow);
    chrome.scripting.executeScript({
      target: { tabId: tab.id }, injectImmediately: true,
      ...(on ? { files: FILES } : { func: () => globalThis.__turboblockSponsor?.stop() }),
    }).catch(() => {}); // una página de error, o se acaba de cerrar
  }
}

export async function segments(video) {
  if (!/^[\w-]{11}$/.test(video || '')) return [];
  const s = await getActive();
  if (!s.enabled || !s.sponsor) return [];
  if (known.has(video)) return known.get(video);
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(video));
  const start = [...new Uint8Array(sum, 0, 2)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const r = await fetch(`${service.url}/api/skipSegments/${start}?categories=${encodeURIComponent('["sponsor"]')}`, {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok && r.status !== 404) throw new Error('SponsorBlock no contesta'); // 404: no hay ninguno
  const all = r.ok ? await r.json() : [];
  const out = (Array.isArray(all) ? all : []).filter((v) => v.videoID === video).flatMap((v) => v.segments || [])
    .filter((x) => x.category === 'sponsor' && (x.actionType || 'skip') === 'skip')
    .map((x) => x.segment).filter((x) => Array.isArray(x) && x[0] >= 0 && x[1] - x[0] > 1);
  if (known.size > 50) known.clear();
  known.set(video, out);
  return out;
}
