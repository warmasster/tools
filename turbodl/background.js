// Service worker de TurboDL.
//
// Intercepta descargas, decide si se encarga TurboDL, orquesta el motor que hace el
// trabajo pesado (el del navegador en el documento offscreen, o el nativo en Go si
// está instalado), entrega el archivo final y mantiene el badge. No descarga nada él
// mismo: MV3 lo duerme a los 30 s.

import * as db from './lib/db.js';
import { getSettings, setSettings } from './lib/settings.js';
import { createBackends, NativeBackend, ensureOffscreen } from './lib/backend.js';
import { probe } from './lib/probe.js';
import { installHeaderRule, removeHeaderRule, cookieHeaderFor } from './lib/net-rules.js';
import {
  MiB, hostOf, domainMatches, sanitizeFilename, basename, filenameFromUrl, formatBytes,
  formatDuration, formatSpeed, activeMsOf, sameSite, fromDay, ifRangeValidator,
} from './lib/util.js';

const ui = new BroadcastChannel('turbodl');
const ACTIVE = ['queued', 'downloading', 'ready', 'delivering'];

// Estado en memoria (si el SW se reinicia, todo se puede reconstruir desde IndexedDB).
const deliveryNames = new Map(); // blob URL → nombre, para el onDeterminingFilename de la entrega
const deliveries = new Map(); // id de chrome.downloads → id de TurboDL
const delivering = new Set(); // ids con una entrega en marcha (evita entregar dos veces)

// ================================================================= motores

// El del navegador existe siempre; el nativo (turbodl-native.exe) solo si está instalado.
const backendsReady = createBackends().then((b) => { onNativeDetected(b.native); return b; });
let nativeCheck = null; // { at, backend }

function onNativeDetected(n) {
  nativeCheck = { at: Date.now(), backend: n };
  if (n) wireNative(n);
  chrome.storage.local.set({ engine: n ? { native: true, ...n.info } : { native: false } });
}

/** El motor nativo, volviendo a buscarlo si no estaba (por si se instaló después). */
async function getNative() {
  await backendsReady;
  if (!nativeCheck.backend && Date.now() - nativeCheck.at > 15_000) {
    nativeCheck.at = Date.now();
    onNativeDetected(await NativeBackend.detect());
  }
  return nativeCheck.backend;
}

async function getBrowser() { return (await backendsReady).browser; }

/** Motor para las descargas nuevas. */
async function preferredBackend(s) {
  return (s.engine !== 'browser' && (await getNative())) || getBrowser();
}

/** Motor de una descarga existente (sigue con el que empezó). */
async function backendFor(rec) {
  if (rec.backend !== 'native') return getBrowser();
  const n = await getNative();
  if (!n) throw new Error('TurboDL.exe no contesta. Ábrelo una vez para instalarlo, o usa «Descargar con Chrome».');
  return n;
}

// ================================================================= arranque

chrome.runtime.onInstalled.addListener(async () => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'turbodl-link', title: 'Descargar con TurboDL', contexts: ['link'] });
  });
  // Valores por defecto solo si no había ajustes (si no, una actualización los pisaría).
  if (!(await chrome.storage.local.get('settings')).settings) await setSettings({});
  await boot();
});

chrome.runtime.onStartup.addListener(boot);

/**
 * Recrea el offscreen, limpia restos y reanuda lo que estaba en marcha. Se llama al
 * abrir Chrome y al instalar/actualizar la extensión.
 */
async function boot() {
  const backend = await getBrowser();
  await ensureOffscreen();
  const all = await db.getAll('downloads');
  const ids = new Set(all.map((r) => r.id));
  await backend.cleanup([...ids]).catch((e) => console.warn('Limpieza OPFS:', e));
  const segs = await db.getAll('segments');
  for (const s of segs) if (!ids.has(s.id)) await db.del('segments', s.id);
  // Lo que se cerró descargando sigue marcado así: el tiempo activo real llega hasta
  // el último guardado de progreso, no hasta ahora (Chrome ha estado cerrado).
  for (const rec of all) {
    if (rec.status !== 'downloading' || !rec.runningSince) continue;
    const last = segs.find((s) => s.id === rec.id)?.updatedAt || rec.runningSince;
    await db.patch('downloads', rec.id, (cur) => ({
      activeMs: (cur.activeMs || 0) + Math.max(0, Math.min(last, Date.now()) - cur.runningSince),
      runningSince: null,
    }));
    rec.runningSince = null;
  }

  // Recién encendido el PC, el motor puede tardar en contestar: una segunda oportunidad con
  // más calma antes de dar por parado lo que estaba bajando.
  if (all.some((r) => r.backend === 'native' && (r.status === 'queued' || r.status === 'downloading')) && !(await getNative())) {
    const n = await NativeBackend.detect(12_000);
    if (n) onNativeDetected(n);
  }

  // Las que esperaban a que volviera Internet, y las que se cerraron bajando, siguen solas.
  all.sort((a, b) => orderOf(a) - orderOf(b));
  for (const rec of all) {
    try {
      if (rec.status === 'queued' || rec.status === 'downloading' || (rec.status === 'paused' && rec.auto)) {
        await resume(rec.id, null, { auto: rec.auto });
      } else if (rec.status === 'ready') {
        await deliver(rec.id);
      } else if (rec.status === 'delivering') {
        const [item] = rec.deliveryId ? await chrome.downloads.search({ id: rec.deliveryId }) : [];
        if (item?.state === 'complete') await complete(rec.id, rec.deliveryId);
        else if (item?.state !== 'in_progress') await deliver(rec.id); // el blob URL murió con Chrome
      }
    } catch (e) {
      console.warn('No se pudo reanudar', rec.id, e);
    }
  }
  updateBadge();
  await finishMoves();
}

// ================================================================= interceptación

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  if (item.byExtensionId) {
    // Descargas creadas por una extensión: la entrega final de TurboDL, el plan B
    // "Descargar con Chrome normal" o las de otras extensiones. Nunca se interceptan;
    // si lo hiciéramos con las nuestras habría un bucle infinito.
    const name = item.byExtensionId === chrome.runtime.id && deliveryNames.get(item.url);
    if (name) suggest({ filename: name, conflictAction: 'uniquify' });
    else suggest();
    return;
  }

  // suggest() hay que llamarlo siempre y una sola vez: mientras no se llama, Chrome
  // retiene esta descarga y las que vengan detrás.
  let called = false;
  const once = () => { if (!called) { called = true; try { suggest(); } catch { /* ya resuelta */ } } };
  intercept(item, once)
    .catch((e) => console.warn('Interceptación:', e))
    .finally(once);
  return true; // respuesta asíncrona
});

async function intercept(item, release) {
  const s = await getSettings();
  const url = item.finalUrl || item.url;
  if (!s.enabled) return;
  // Descargas de una ventana de incógnito: se quedan en Chrome (si no, irían al
  // historial de TurboDL y con las cookies del perfil normal).
  if (item.incognito) return;
  if (!/^https?:/i.test(url)) return; // blob:, data:, file:...
  const host = hostOf(url);
  const startHost = hostOf(item.url);
  if (s.excludedDomains.some((d) => domainMatches(host, d) || domainMatches(startHost, d))) return;
  if (item.totalBytes > 0 && item.totalBytes < s.minSizeMB * MiB) return;
  if (/^text\/html/i.test(item.mime || '')) return; // casi seguro una página de login o un POST

  // Sin referrer, la pestaña activa solo vale si es del mismo sitio que la descarga:
  // si no, se mandaría a un servidor cualquiera la página que estabas viendo.
  let referer = item.referrer || '';
  if (!referer) {
    const tab = await activeTabUrl();
    if (tab && (sameSite(hostOf(tab), hostOf(url)) || sameSite(hostOf(tab), startHost))) referer = tab;
  }
  const backend = await preferredBackend(s);
  const plan = await evaluate(url, {
    referer,
    expectedSize: item.totalBytes > 0 ? item.totalBytes : null,
    minBytes: s.minSizeMB * MiB,
    native: backend.kind === 'native',
  });
  if (!plan.ok) {
    if (plan.reason) console.info(`TurboDL deja la descarga a Chrome: ${plan.reason}`, url);
    if (plan.notify) notify(`turbodl-skip-${item.id}`, 'La descarga sigue con Chrome', plan.notify);
    return;
  }

  const name = basename(item.filename);
  // Un doble clic en el botón de descargar llega dos veces casi a la vez.
  const key = `${plan.url} ${plan.size}`;
  const twice = arriving.has(key);
  if (!twice) arriving.add(key);
  try {
    const going = twice || (await db.getAll('downloads')).some((r) => ACTIVE.includes(r.status) && isSame(r, plan, name, item.url));
    // ¿Es una descarga que se quedó con el enlace caducado? Se sigue con el nuevo.
    const stuck = !going && await findRenewable(plan, name);
    if (going) {
      await removeHeaderRule(plan.id);
      notify(`turbodl-add-${item.id}`, 'Ya se está bajando', name, { always: true }); // si no, parecería que el clic no ha hecho nada
    } else if (stuck) {
      await renew(stuck, plan, item.url);
    } else {
      const have = await alreadyHave(item.url, plan, name);
      // Primero la nuestra; la de Chrome se cancela solo si la nuestra ha arrancado (si
      // falla, Chrome sigue con la suya como si nada: aún la tiene retenida).
      const id = await createDownload(plan, { filename: name, originalUrl: item.url, mime: item.mime, backend });
      // Has pulsado descargar, así que se baja; pero se dice, por si no te acordabas.
      if (have) notify(`turbodl-twice-${have.id}-${id}`, 'Esta ya la tenías', `${have.filename}\n${formatBytes(have.size)}, ${have.when}. Se está bajando otra vez.`, { buttons: ['Abrir la que tengo', 'No bajarla otra vez'] });
    }
  } catch (e) {
    console.warn('TurboDL no ha podido empezar; sigue Chrome:', e);
    await removeHeaderRule(plan.id);
    return;
  } finally {
    if (!twice) arriving.delete(key);
  }
  await chrome.downloads.cancel(item.id).catch(() => {});
  release();
  await chrome.downloads.erase({ id: item.id }).catch(() => {});
}

const arriving = new Set(); // lo interceptado que aún no está en la lista

/** ¿Se llama así? Si ya había uno igual en la carpeta, se guardó como «juego (1).zip». */
const named = (saved, name) => saved === name || saved.replace(/ \(\d+\)(?=(\.[^. ]*){0,2}$)/, '') === name;

/**
 * ¿Es r el mismo archivo que se acaba de pedir? Del mismo sitio, con el mismo nombre y tamaño,
 * y el mismo ETag o la misma fecha del servidor (sin eso, seguir con otro contenido estropearía
 * lo ya descargado). Con url, también vale que el enlace sea el mismo.
 */
function isSame(r, plan, name, url = null) {
  if (!(plan.size > 0) || r.size !== plan.size) return false;
  if (url && (r.originalUrl === url || r.url === plan.url)) return !(r.etag && plan.etag && r.etag !== plan.etag);
  const want = sanitizeFilename(name || plan.filename || filenameFromUrl(plan.url) || '');
  return ((r.etag && r.etag === plan.etag) || (r.lastModified && r.lastModified === plan.lastModified))
    && (sameSite(hostOf(r.url), hostOf(plan.url)) || sameSite(hostOf(r.originalUrl || ''), hostOf(plan.url)))
    && (named(r.filename, want) || named(basename(r.nativeFinalPath || ''), want));
}

/** Una parada o con error (casi siempre, un enlace firmado que caducó) que es ese mismo archivo. */
async function findRenewable(plan, name) {
  if (plan.mode !== 'multi') return null;
  return (await db.getAll('downloads')).find((r) => (r.status === 'error' || r.status === 'paused') && r.resumable && isSame(r, plan, name) && !startsOver(r, plan)) || null;
}

/**
 * Lo que identifica a lo ya bajado no es lo que da el enlace nuevo (otro, o ninguno): al
 * seguir con él, el servidor mandaría el archivo entero y se perdería lo que hay.
 */
function startsOver(rec, plan) {
  const v = ifRangeValidator(rec);
  return !!v && v !== (v === rec.etag ? plan.etag : plan.lastModified);
}

async function renew(rec, plan, originalUrl) {
  await removeHeaderRule(plan.id);
  await db.patch('downloads', rec.id, {
    url: plan.url, originalUrl, referer: plan.referer || rec.referer, useCookies: plan.useCookies,
    error: null, errorKind: null,
  });
  await resume(rec.id, 'Sigue donde iba con el enlace nuevo.');
}

/**
 * Sondea la URL y decide si TurboDL puede encargarse.
 * forced = true viene del menú contextual o del gestor: se ignora el tamaño mínimo
 * y, si el servidor no admite Range, se descarga con una sola conexión.
 * web = true: se guarda aunque sea una página web.
 */
async function evaluate(url, { referer, expectedSize = null, minBytes = 0, forced = false, web = false, native = false }) {
  const id = await nextId();
  // La regla del Referer tiene que estar puesta antes del sondeo para que cuente.
  await installHeaderRule(id, { url, referer });
  let info;
  let useCookies = false;
  const releaseSlot = await (await getBrowser()).reserveSlot(new URL(url).origin);
  try {
    // Con lo interceptado, Chrome está esperando: 3 s. Lo que pides tú puede tardar más.
    const timeout = forced ? 20_000 : 3000;
    info = await probe(url, { timeout });
    // Con credentials:'include' las cookies normalmente llegan solas. Si la respuesta
    // parece un "no autorizado" y el navegador tiene cookies para esa URL, es que no
    // han llegado (cookies de terceros bloqueadas, SameSite...): las ponemos a mano.
    if (looksDenied(info) && (await cookieHeaderFor(url))) {
      await installHeaderRule(id, { url, referer, useCookies: true });
      const again = await probe(url, { timeout });
      if (!looksDenied(again)) { info = again; useCookies = true; }
    }
  } catch (e) {
    await removeHeaderRule(id);
    return { ok: false, reason: `sondeo fallido (${e.message})`, offline: e.message !== 'timeout', notify: !forced ? null : e.message === 'timeout' ? 'El servidor tarda demasiado en contestar. Prueba dentro de un rato.' : navigator.onLine ? 'No se ha podido conectar con esa web. Mira que el enlace esté bien escrito.' : 'No hay Internet. Prueba cuando vuelva.' };
  } finally {
    releaseSlot();
  }

  const fail = async (reason, notifyMsg) => {
    await removeHeaderRule(id);
    return { ok: false, reason, notify: notifyMsg };
  };
  const html = /^(text\/html|application\/xhtml)/.test(info.contentType);
  let mode = 'multi';

  if (!forced) {
    if (info.status !== 206 || !info.rangeOk) return fail(`sin soporte de Range (HTTP ${info.status})`);
    if (expectedSize != null && info.size !== expectedSize) return fail('el tamaño no coincide con el de Chrome');
    if (html) return fail('el servidor devuelve HTML');
    if (info.size < minBytes) return fail('por debajo del tamaño mínimo');
  } else if (html && info.status >= 200 && info.status < 300 && !web && !info.filename && !/\.x?html?$/i.test(new URL(url).pathname)) {
    // La página de «entra con tu cuenta», o la de la descarga en vez del archivo.
    return { ...(await fail('es una página web', 'Eso es una página web, no un archivo. Puede que haga falta iniciar sesión: ábrela en Chrome y pulsa allí Descargar.')), web: true };
  } else if (native && (info.status === 429 || info.status === 503)) {
    // Ocupado: el motor nativo sabe esperar lo que pida.
    Object.assign(info, { size: null, contentType: '', filename: '' });
  } else if (!(info.status === 206 && info.rangeOk)) {
    if (info.status < 200 || info.status >= 300 || info.encoded && info.status === 206) {
      return fail(`HTTP ${info.status}`, deniedText(info.status));
    }
    mode = 'single';
  }

  // Hace falta ~2x el tamaño: el archivo en OPFS y su copia en Descargas. (El motor
  // nativo escribe directamente en la carpeta final y comprueba el espacio él mismo.)
  if (info.size > 0 && !native) {
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    if (quota - usage < info.size * 2) {
      return fail('sin espacio', `A TurboDL no le llega el sitio: le hacen falta ${formatBytes(info.size * 2)} libres. Sigue bajando con Chrome.`);
    }
  }

  return {
    ok: true, id, mode, useCookies, referer,
    url: info.finalUrl, size: info.size, etag: info.etag, lastModified: info.lastModified,
    filename: info.filename, contentType: info.contentType, web: web && html,
  };
}

function deniedText(status) {
  if (status === 401 || status === 403) return `Esa web no deja bajarlo desde fuera (${status}). Ábrela en Chrome y pulsa allí Descargar.`;
  if (status === 404 || status === 410) return `Ese archivo ya no está en la web (${status}).`;
  return `Esa web ha contestado con un error (${status}). Prueba dentro de un rato.`;
}

function looksDenied(info) {
  return info.status === 401 || info.status === 403 || /^text\/html/.test(info.contentType);
}

async function createDownload(plan, { filename, originalUrl, mime, backend }) {
  const s = await getSettings();
  backend ??= await preferredBackend(s);
  const native = backend.kind === 'native';
  let name = sanitizeFilename(filename || plan.filename || filenameFromUrl(plan.url) || 'descarga');
  if (plan.web && !/\.x?html?$/i.test(name)) name += '.html'; // una página guardada a propósito: que se abra como lo que es
  const rec = {
    id: plan.id,
    url: plan.url,
    originalUrl: originalUrl || plan.url,
    filename: name,
    size: plan.size,
    mime: mime || plan.contentType || '',
    referer: plan.referer || '',
    etag: plan.etag,
    lastModified: plan.lastModified,
    mode: plan.mode,
    resumable: plan.mode === 'multi',
    useCookies: plan.useCookies,
    backend: backend.kind,
    connections: native ? s.nativeConnections : s.connections,
    opfsName: `dl-${plan.id}.part`,
    status: 'queued',
    error: null,
    errorKind: null,
    notice: null,
    held: native, // el nativo arranca desde la cola (ver pumpNative)
    order: Date.now(), // su sitio en la lista y en la cola: las nuevas, al final
    heldAt: Date.now(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await db.put('downloads', rec);
  ui.postMessage({ type: 'changed', id: rec.id });
  try {
    if (native) {
      // El motor nativo no pasa por la red de Chrome: Cookie y Referer van en la orden.
      await removeHeaderRule(rec.id);
      await pumpNative();
    } else {
      // Tras redirecciones el dominio final puede ser otro: rehacer la regla con la URL final.
      await installHeaderRule(rec.id, rec);
      await backend.start(rec.id, s);
    }
  } catch (e) {
    await removeHeaderRule(rec.id);
    await db.del('downloads', rec.id);
    ui.postMessage({ type: 'changed', id: rec.id });
    throw e;
  }
  updateBadge();
  return rec.id;
}

// Lo que se acaba de comprobar (al pegar varios enlaces) no se vuelve a preguntar al servidor.
const checked = new Map(); // enlace → { plan, at }

/**
 * ¿Ya está bajado? El mismo enlace o el mismo nombre, pero siempre con el mismo tamaño (hay
 * enlaces iguales cuyo archivo cambia), y solo si el archivo sigue en su carpeta.
 */
async function alreadyHave(url, plan, name = '') {
  name = sanitizeFilename(name || plan.filename || filenameFromUrl(plan.url));
  const all = (await db.getAll('history')).sort((a, b) => b.completedAt - a.completedAt);
  for (const h of all) {
    const sameUrl = h.url === url || h.url === plan.url;
    if (plan.size > 0 ? h.size !== plan.size || !(sameUrl || named(h.filename, name)) : !sameUrl) continue;
    if (await fileThere(h)) return { id: h.id, filename: h.filename, size: h.size, when: fromDay(h.completedAt) };
  }
  return null;
}

/** ¿Sigue el archivo en su carpeta? Si no hay forma de saberlo, se da por bueno. */
async function fileThere(h) {
  try {
    if (!h.native) {
      const [item] = await chrome.downloads.search({ id: h.deliveryId });
      return !!item && item.state === 'complete' && item.exists !== false;
    }
    const n = await getNative();
    return n ? (await n.stat(h.path))?.exists !== false : true;
  } catch { return true; }
}

/** Mira un enlace sin bajarlo: nombre, tamaño y si ya se tiene. Para la lista de varios enlaces. */
async function check(url) {
  const going = (await db.getAll('downloads')).find((r) => r.originalUrl === url || r.url === url);
  if (going) return { ok: false, going: true, filename: going.filename, size: going.size };
  const s = await getSettings();
  const plan = await evaluate(url, { forced: true, native: (await preferredBackend(s)).kind === 'native' });
  if (!plan.ok) return { ok: false, web: !!plan.web, error: plan.notify || 'No se puede descargar.' };
  await removeHeaderRule(plan.id); // al descargarla se vuelve a poner
  checked.set(url, { plan, at: Date.now() });
  return { ok: true, filename: sanitizeFilename(plan.filename || filenameFromUrl(plan.url)), size: plan.size, have: await alreadyHave(url, plan) };
}

/**
 * Menú contextual, gestor y pruebas: descargar una URL a la fuerza.
 * Devuelve el id de la descarga o lanza un error con un mensaje para el usuario.
 */
async function addUrl(url, referer = '', { web = false, again = false, guessed = false } = {}) {
  if (!/^https?:\/\//i.test(url || '')) throw new Error('TurboDL solo baja enlaces de webs, los que empiezan por http:// o https://.');
  // El mismo enlace otra vez: si se está bajando, se dice; si se quedó a medias, se sigue.
  const same = (await db.getAll('downloads')).filter((r) => r.originalUrl === url || r.url === url);
  const going = same.find((r) => ACTIVE.includes(r.status));
  if (going) throw Object.assign(new Error(`Ya se está bajando: «${going.filename}».`), { code: 'going', data: { filename: going.filename } });
  if (same.length) {
    await resume(same[0].id, NOTICE_AGAIN);
    return same[0].id;
  }
  const s = await getSettings();
  const backend = await preferredBackend(s);
  const known = checked.get(url);
  checked.delete(url);
  const plan = known && !web && Date.now() - known.at < 5 * 60_000 ? { ...known.plan, id: await nextId() }
    : await evaluate(url, { referer, forced: true, web, native: backend.kind === 'native' });
  if (!plan.ok) {
    // «web.com/a.zip» sin el https delante: hay webs que solo van con http.
    if (guessed && plan.offline && url.startsWith('https:')) return addUrl(url.replace(/^https:/, 'http:'), referer, { web, again });
    // Si no hay espacio, que lo intente Chrome directamente.
    if (plan.reason === 'sin espacio') chrome.downloads.download({ url });
    throw Object.assign(new Error(plan.notify || 'No se ha podido descargar ese enlace.'), { code: plan.web ? 'web' : '' });
  }
  if (!again) {
    const have = await alreadyHave(url, plan);
    if (have) {
      await removeHeaderRule(plan.id);
      throw Object.assign(new Error(`Ya la tienes: «${have.filename}» (${formatBytes(have.size)}, ${have.when}).`), { code: 'have', data: have });
    }
    // El enlace nuevo de una que se quedó a medias: sigue donde iba.
    const stuck = await findRenewable(plan, '');
    if (stuck) { await renew(stuck, plan, url); return stuck.id; }
  }
  return createDownload(plan, { originalUrl: url, backend });
}

/** Otra vez una terminada. Si su archivo ya no está, la nueva ocupa su sitio. */
async function downloadAgain(id) {
  const h = await db.get('history', id);
  if (!h) throw new Error('Esa descarga ya no está en la lista.');
  const there = await fileThere(h);
  const newId = await addUrl(h.url, h.referer || '', { again: true });
  if (!there) { await db.del('history', id); ui.postMessage({ type: 'changed' }); }
  return newId;
}

/**
 * Otro enlace para una que se quedó parada (casi siempre, porque el suyo caducó). Sigue donde
 * iba si es el mismo archivo; si es otro, primero avisa (code «other») de lo que se pierde.
 */
async function relink(id, url, { force = false } = {}) {
  const rec = await db.get('downloads', id);
  if (!rec) throw new Error('Esa descarga ya no está en la lista.');
  const other = (await db.getAll('downloads')).find((r) => r.id !== id && (r.originalUrl === url || r.url === url));
  if (other) throw new Error(`Ese enlace es el de otra que ya tienes en la lista: «${other.filename}».`);
  const backend = await backendFor(rec);
  const plan = await evaluate(url, { referer: rec.referer, forced: true, native: backend.kind === 'native' });
  if (!plan.ok) throw new Error(plan.web ? 'Ese enlace lleva a una página, no al archivo. Copia el del botón de descargar.' : plan.notify || 'Ese enlace tampoco funciona.');
  const done = (await db.get('segments', id))?.bytesDone || 0;
  const size = rec.size > 0 && plan.size > 0 && rec.size !== plan.size;
  if (done > 0 && (size || plan.mode !== 'multi' || startsOver(rec, plan) || (rec.etag && plan.etag && rec.etag !== plan.etag))) {
    if (!force) {
      await removeHeaderRule(plan.id);
      const why = size ? `Ese enlace es de otro archivo: pesa ${formatBytes(plan.size)} y este, ${formatBytes(rec.size)}.`
        : plan.mode !== 'multi' ? 'Ese enlace no deja seguir a medias.' : 'Ese enlace parece de otra versión del archivo.';
      throw Object.assign(new Error(`${why} Habría que empezar de cero y se perderían ${formatBytes(done)}.`), { code: 'other' });
    }
    await cancel(id);
    const newId = await createDownload(plan, { originalUrl: url, backend });
    await db.patch('downloads', newId, { order: orderOf(rec) }); // en el sitio de la otra
    ui.postMessage({ type: 'changed', id: newId });
    return;
  }
  await renew(rec, plan, url);
}

// ================================================================= control

const userPaused = new Set(); // pausadas a mano: aunque se corte justo entonces, no siguen solas
const yielding = new Set(); // las que dejan sitio a otra («Empezar ya»)

async function pause(id) {
  const rec = await db.get('downloads', id);
  if (!rec) return;
  userPaused.add(id);
  if (rec.auto) { // esperaba a que volviera Internet: ya no
    await db.patch('downloads', id, { auto: null });
    ui.postMessage({ type: 'changed', id });
    if (rec.status === 'paused') return;
  }
  if (rec.backend === 'native') {
    // En cola el motor aún no la tiene, y sin motor no puede estar bajando.
    if (!rec.held) await (await getNative())?.pause(id);
    // Si el motor no la tenía en marcha (p. ej. tras reiniciar) no avisará: marcarla aquí.
    await db.patch('downloads', id, (cur) => (cur.status === 'error' ? {} : { status: 'paused', held: false, now: false, auto: null, notice: QUEUE_NOTICES.includes(cur.notice) ? null : cur.notice }));
    ui.postMessage({ type: 'changed', id });
    pumpNative();
  } else {
    await (await getBrowser()).pause(id);
  }
  await removeHeaderRule(id);
  updateBadge();
}

/** auto: la está reanudando TurboDL tras un corte (ver «seguir sola»), no el usuario. */
async function resume(id, notice = null, { auto = null } = {}) {
  const rec = await db.get('downloads', id);
  if (!rec) return;
  userPaused.delete(id);
  if (rec.backend !== 'native' && (rec.errorKind === 'delivery' || rec.status === 'ready')) return deliver(id);
  let backend;
  try {
    backend = await backendFor(rec);
  } catch (e) { // sin motor: que se vea parada, con el botón para bajarla con Chrome
    await db.patch('downloads', id, { status: 'error', held: false, auto: null, error: e.message, errorKind: null, notice: null });
    ui.postMessage({ type: 'changed', id });
    updateBadge();
    throw e;
  }
  if (rec.backend === 'native') {
    // A la cola: arranca en cuanto haya sitio.
    await db.patch('downloads', id, { status: 'queued', held: true, heldAt: Date.now(), auto, error: null, errorKind: null, notice });
    ui.postMessage({ type: 'changed', id });
    await pumpNative();
    updateBadge();
    return;
  }
  await db.patch('downloads', id, { status: 'queued', auto, error: null, errorKind: null, notice });
  ui.postMessage({ type: 'changed', id });
  const s = await getSettings();
  await installHeaderRule(id, rec);
  await backend.resume(id, s);
  await sendOrder();
  updateBadge();
}

async function cancel(id) {
  const rec = await db.get('downloads', id);
  // Una en cola que ya había empezado (pausada y reanudada) tiene su archivo a medias:
  // el motor lo borra aunque no la tenga en marcha.
  if (rec && (!rec.held || rec.nativePartPath)) {
    try { await (await backendFor(rec)).cancel(id, rec); } catch (e) { console.warn(e); } // sin motor nativo: se borra igual
  }
  await removeHeaderRule(id);
  await db.del('segments', id);
  await db.del('downloads', id);
  ui.postMessage({ type: 'changed', id });
  updateBadge();
  userPaused.delete(id);
  if (rec?.backend === 'native') pumpNative();
}

/** Lo mismo con varias, sin que la cola vaya metiendo otras entre una y la siguiente. */
async function many(ids, fn) {
  const all = new Map((await db.getAll('downloads')).map((r) => [r.id, r]));
  // Primero las que esperan; las que bajan, después.
  const list = ids.map((id) => all.get(id)).filter(Boolean).sort((a, b) => (a.status === 'downloading') - (b.status === 'downloading') || orderOf(a) - orderOf(b));
  const errors = [];
  batching++;
  try {
    for (const r of list) { try { await fn(r.id, r); } catch (e) { errors.push(e); } }
  } finally {
    batching--;
    await pumpNative();
  }
  if (errors.length) throw new Error(errors.length === 1 ? errors[0].message : `${errors.length} no se han podido. ${errors[0].message}`);
}

const CAN_PAUSE = (r) => r.status === 'queued' || r.status === 'downloading' || !!r.auto;
const CAN_RESUME = (r) => (r.status === 'paused' && !r.auto) || r.status === 'error';

// ================================================================= orden de la lista
//
// Cada descarga guarda su sitio (order). La lista se enseña así y la cola va de arriba abajo.

const orderOf = (r) => r.order ?? r.createdAt;

/** ids: todas las descargas en curso, en su orden nuevo. */
async function reorder(ids) {
  for (const [i, id] of ids.entries()) await db.patch('downloads', id, { order: i }); // las nuevas llevan la hora: van detrás
  ui.postMessage({ type: 'changed' });
  await sendOrder();
}

/** Al motor del navegador se le dice el orden; el nativo sigue el de la cola (pumpNative). */
async function sendOrder() {
  const mine = (await db.getAll('downloads')).filter((r) => r.backend !== 'native').sort((a, b) => orderOf(a) - orderOf(b));
  if (mine.length > 1) await (await getBrowser()).order(mine.map((r) => r.id));
}

/**
 * «Empezar ya»: si no hay sitio, la última que entró vuelve a la cola y sigue en cuanto haya
 * un hueco. Una que no se puede parar sin perder lo bajado no se toca.
 */
async function startNow(id) {
  const all = await db.getAll('downloads');
  const rec = all.find((r) => r.id === id);
  if (!rec) return;
  if (rec.backend !== 'native') {
    const rest = all.filter((r) => r.id !== id).sort((a, b) => orderOf(a) - orderOf(b)).map((r) => r.id);
    await reorder([id, ...rest]);
    if (CAN_RESUME(rec) || rec.auto) await resume(id);
    return;
  }
  const s = await getSettings();
  const running = all.filter((r) => r.backend === 'native' && r.id !== id && isRunning(r));
  userPaused.delete(id);
  await db.patch('downloads', id, { status: 'queued', held: true, now: true, heldAt: Date.now(), auto: null, error: null, errorKind: null, notice: null });
  ui.postMessage({ type: 'changed', id });
  const last = running.length >= s.nativeMaxActive
    && running.filter((r) => r.resumable).sort((a, b) => (b.startedAt || b.createdAt) - (a.startedAt || a.createdAt))[0];
  if (last) {
    yielding.add(last.id);
    try {
      await (await getNative())?.pause(last.id);
      await db.patch('downloads', last.id, (cur) => (cur.status === 'downloading' || cur.status === 'paused' ? YIELDED : {}));
      ui.postMessage({ type: 'changed', id: last.id });
    } finally {
      yielding.delete(last.id);
    }
  }
  await pumpNative();
  updateBadge();
}

// ================================================================= seguir sola
//
// Si falla la red, la descarga no se queda en error: espera en pausa con «auto» puesto y se
// reanuda sola, cada vez con más calma, o en cuanto vuelve Internet. «Pausar» quita el auto.

const RETRY_S = [5, 15, 30, 60, 120, 300];
const RETRY_FOR = 24 * 3600_000;
// Los motores anteriores a «net» solo mandan el texto.
const NET_TEXT = /^(No se encuentra el servidor|No hay conexión con el servidor|El servidor ha dejado de mandar datos|El servidor ha cortado la conexión|El servidor no responde)/;

/** La deja esperando. false si no toca: la ha pausado el usuario, o ya se ha intentado de sobra. */
async function waitForNet(id) {
  const rec = await db.get('downloads', id);
  if (!rec) return true;
  if (userPaused.has(id)) {
    await db.patch('downloads', id, { status: 'paused', held: false, auto: null, error: null, errorKind: null });
    return true;
  }
  const bytes = (await db.get('segments', id))?.bytesDone || 0;
  const now = Date.now();
  // Si entre corte y corte ha bajado algo, se empieza a contar otra vez.
  const old = rec.auto && !(rec.resumable && bytes > rec.auto.bytes) ? rec.auto : { n: 0, since: now };
  if (now - old.since > RETRY_FOR || (!rec.resumable && old.n >= 3)) return false;
  const at = now + RETRY_S[Math.min(old.n, RETRY_S.length - 1)] * 1000;
  await db.patch('downloads', id, {
    status: 'paused', held: false, error: null, errorKind: null, notice: null,
    auto: { n: old.n + 1, since: old.since, bytes, at },
  });
  await armWake();
  return true;
}

/** Pone el despertador para la primera que toque. */
async function armWake() {
  const ats = (await db.getAll('downloads')).filter((r) => r.status === 'paused' && r.auto).map((r) => r.auto.at);
  await (await getBrowser()).wakeAt(ats.length ? Math.min(...ats) : 0);
}

let waking = Promise.resolve();
function wake(online) {
  waking = waking.then(async () => {
    const all = (await db.getAll('downloads')).filter((r) => r.status === 'paused' && r.auto).sort((a, b) => orderOf(a) - orderOf(b));
    for (const r of all) {
      if (!navigator.onLine) { // sin red no se gasta un intento: se espera a que vuelva
        await db.patch('downloads', r.id, (cur) => (cur.auto ? { auto: { ...cur.auto, at: Date.now() + 60_000 } } : {}));
      } else if (online || r.auto.at <= Date.now() + 500) {
        await resume(r.id, null, { auto: r.auto }).catch((e) => console.warn(e));
      }
    }
    await armWake();
  }).catch((e) => console.warn('Seguir sola:', e));
  return waking;
}

// ================================================================= cola del motor nativo
//
// El motor nativo no tiene límite propio: 30 descargas a 16 conexiones serían 480
// conexiones a la vez. Cada descarga nativa entra «retenida» (held) y arranca desde
// aquí cuando hay sitio; al terminar, pausar o fallar una, entra la siguiente.

let batching = 0; // se están pausando o quitando varias: la cola espera
const isRunning = (r) => r.status === 'downloading' || (r.status === 'queued' && !r.held);
let pumpChain = Promise.resolve();
function pumpNative() {
  pumpChain = pumpChain.then(pumpOnce).catch((e) => console.warn('Cola del motor nativo:', e));
  return pumpChain;
}

async function pumpOnce() {
  if (batching) return;
  const s = await getSettings();
  const native = (await db.getAll('downloads')).filter((r) => r.backend === 'native');
  let running = native.filter(isRunning).length;
  const waiting = native.filter((r) => r.status === 'queued' && r.held)
    .sort((a, b) => !!b.now - !!a.now || orderOf(a) - orderOf(b));
  for (const rec of waiting) {
    if (running >= s.nativeMaxActive && !rec.now) {
      if (!rec.notice) {
        await db.patch('downloads', rec.id, { notice: NOTICE_QUEUE });
        ui.postMessage({ type: 'changed', id: rec.id });
      }
      continue;
    }
    running++;
    await db.patch('downloads', rec.id, (cur) => (cur.status !== 'queued' ? {} : { held: false, now: false, startedAt: Date.now(), notice: QUEUE_NOTICES.includes(cur.notice) ? null : cur.notice }));
    ui.postMessage({ type: 'changed', id: rec.id });
    try {
      const n = await backendFor(rec);
      const cur = await db.get('downloads', rec.id);
      if (cur?.status !== 'queued') { running--; continue; } // la han pausado o quitado entretanto
      await n.start(rec.id, s, cur, await nativeHeaders(cur));
    } catch (e) {
      running--;
      const seg = await db.get('segments', rec.id);
      if (!(seg?.bytesDone > 0)) {
        // El motor no arranca y aún no se había bajado nada: que siga Chrome.
        try {
          await fallback(rec.id);
          notify(`turbodl-err-${rec.id}`, 'TurboDL pasa la descarga a Chrome', `${rec.filename}\n${e?.message || e}`);
          continue;
        } catch (e2) {
          console.warn('No se pudo pasar a Chrome:', e2);
        }
      }
      await db.patch('downloads', rec.id, { status: 'error', held: false, error: String(e?.message || e), errorKind: null });
      ui.postMessage({ type: 'changed', id: rec.id });
    }
  }
}
const NOTICE_QUEUE = 'Empieza en cuanto termine otra.';
const NOTICE_YIELD = 'Ha dejado sitio a otra: sigue en cuanto haya un hueco.';
const NOTICE_AGAIN = 'Ya la tenías a medias: sigue donde iba.';
const QUEUE_NOTICES = [NOTICE_QUEUE, NOTICE_YIELD, 'En cola: empieza en cuanto termine otra descarga (Ajustes → Descargas a la vez).']; // el último, de la 1.1.4
const YIELDED = { status: 'queued', held: true, notice: NOTICE_YIELD };

/** Plan B: que Chrome lo descargue de la forma normal. */
async function fallback(id) {
  const rec = await db.get('downloads', id);
  if (!rec) return;
  // Primero la de Chrome: si no la acepta, la nuestra sigue en la lista con lo que llevaba.
  // (Al venir de nuestra extensión, onDeterminingFilename no la intercepta.)
  await chrome.downloads.download({ url: rec.originalUrl || rec.url, filename: rec.filename, conflictAction: 'uniquify' });
  await cancel(id);
}

// ================================================================= entrega final

async function deliver(id) {
  if (delivering.has(id)) return;
  delivering.add(id);
  try {
    const rec = await db.get('downloads', id);
    if (!rec) return;
    const url = await (await getBrowser()).fileUrl(id);
    deliveryNames.set(url, rec.filename);
    const deliveryId = await chrome.downloads.download({
      url, filename: rec.filename, conflictAction: 'uniquify', saveAs: false,
    });
    deliveries.set(deliveryId, id);
    await db.patch('downloads', id, { status: 'delivering', deliveryId, error: null, errorKind: null });
    ui.postMessage({ type: 'changed', id });
  } catch (e) {
    await deliveryFailed(id, e.message);
  } finally {
    delivering.delete(id);
  }
}

async function deliveryFailed(id, detail) {
  const rec = await db.patch('downloads', id, {
    status: 'error', errorKind: 'delivery',
    error: `El archivo se descargó, pero no se pudo guardar en Descargas${detail ? ` (${detail})` : ''}. Pulsa Reintentar.`,
  });
  ui.postMessage({ type: 'changed', id });
  if (rec) notify(`turbodl-err-${id}`, 'No se ha podido guardar', rec.filename);
  updateBadge();
}

chrome.downloads.onChanged.addListener(async (delta) => {
  if (!delta.state) return;
  const id = deliveries.get(delta.id) ?? (await db.getByIndex('downloads', 'deliveryId', delta.id))?.id;
  if (id == null) return;
  if (delta.state.current === 'complete') await complete(id, delta.id);
  else if (delta.state.current === 'interrupted') await deliveryFailed(id, delta.error?.current);
});

async function complete(id, deliveryId) {
  const rec = await db.get('downloads', id);
  if (!rec) return;
  const [item] = await chrome.downloads.search({ id: deliveryId });
  for (const [url, name] of deliveryNames) if (name === rec.filename) deliveryNames.delete(url);
  deliveries.delete(deliveryId);
  // revokeObjectURL + borrar de OPFS, y fuera de las descargas activas.
  await (await getBrowser()).finalize(id).catch((e) => console.warn(e));
  const entry = {
    id,
    filename: basename(item?.filename) || rec.filename,
    path: item?.filename || '',
    size: item?.fileSize ?? rec.size,
    url: rec.originalUrl || rec.url,
    referer: rec.referer || '',
    deliveryId,
    createdAt: rec.createdAt,
    completedAt: Date.now(),
    ...metricsOf(rec),
  };
  await db.put('history', entry);
  await db.del('segments', id);
  await db.del('downloads', id);
  await removeHeaderRule(id);
  ui.postMessage({ type: 'changed', id });
  notifyDone(entry);
  updateBadge();
}

/** Métricas que se guardan en el historial. */
function metricsOf(rec) {
  return {
    activeMs: activeMsOf(rec), // tiempo descargando (sin pausas ni cola)
    connections: rec.connections,
    backend: rec.backend || 'browser',
  };
}

function doneMessage(h) {
  const avg = h.activeMs > 0 && h.size ? formatSpeed((h.size * 1000) / h.activeMs) : '';
  return `${h.filename}\n${formatBytes(h.size)} en ${formatDuration(h.activeMs)}${avg ? ` · media ${avg}` : ''}`;
}

// Una a una se avisa con sus botones; si acaban varias seguidas, un solo aviso para todas.
const justDone = []; // { id, at }
function notifyDone(h) {
  const now = Date.now();
  while (justDone.length && now - justDone[0].at > 20_000) justDone.shift();
  justDone.push({ id: h.id, at: now });
  if (justDone.length < 3) {
    notify(`turbodl-done-${h.id}`, 'Descarga terminada', doneMessage(h), { buttons: ['Abrir', 'Mostrar en carpeta'] });
    return;
  }
  for (const d of justDone) chrome.notifications.clear(`turbodl-done-${d.id}`);
  notify('turbodl-many', `Han terminado ${justDone.length} descargas`, h.filename);
}

// ================================================================= terminadas

async function openFile(h) {
  return h.native ? (await requireNative()).open(h.path) : chrome.downloads.open(h.deliveryId);
}

async function showFile(h) {
  return h.native ? (await requireNative()).show(h.path) : chrome.downloads.show(h.deliveryId);
}

/** El motor, si sabe hacer eso; si no, un error que dice qué falta. */
async function requireFeature(feature, what) {
  const n = await getNative();
  if (!n) throw new Error(`Para ${what} hace falta TurboDL.exe. Ábrelo una vez para instalarlo.`);
  if (!n.has(feature)) throw new Error(`Tu TurboDL.exe es de antes y no sabe ${what}. Actualízalo con TurboSETUP.`);
  return n;
}

/** Las lleva a otra carpeta. Devuelve de dónde a dónde ha ido cada una, para poder deshacerlo. */
async function moveFiles(ids, dir) {
  const n = await requireFeature('move', 'mover archivos');
  const moved = [];
  let failed = null;
  for (const id of ids) {
    const h = await db.get('history', id);
    if (!h?.path) continue;
    if (h.moving) { failed = new Error('Ya se está moviendo. Espera a que acabe.'); continue; }
    try {
      await db.patch('history', id, { moving: dir });
      ui.postMessage({ type: 'changed' });
      const path = await n.move(h.path, dir);
      moved.push({ id, from: h.path.slice(0, -basename(h.path).length - 1), path });
      await db.patch('history', id, { path, filename: basename(path), native: true, moving: null });
    } catch (e) {
      failed = e;
      await db.patch('history', id, { moving: null });
    }
  }
  ui.postMessage({ type: 'changed' });
  if (failed && !moved.length) throw failed;
  return { moved, error: failed?.message || '' };
}

/** Borra los archivos mandándolos a la Papelera. Siguen en la lista, para poder volver a bajarlos. */
async function trashFiles(ids) {
  const n = await requireFeature('trash', 'mandar archivos a la Papelera');
  let done = 0, failed = null;
  for (const id of ids) {
    const h = await db.get('history', id);
    if (!h?.path) continue;
    try { await n.trash(h.path); done++; } catch (e) { failed = e; }
  }
  ui.postMessage({ type: 'changed', files: true });
  if (failed && !done) throw failed;
  return { done, error: failed?.message || '' };
}

/** Si Chrome se cerró mientras se movía una, se busca en la carpeta a la que iba. */
async function finishMoves() {
  for (const h of await db.getAll('history')) {
    if (!h.moving) continue;
    const there = `${h.moving.replace(/\\+$/, '')}\\${basename(h.path)}`;
    const at = (await fileThere(h)) ? null : await (await getNative())?.stat(there).catch(() => null);
    const moved = !!at?.exists && !(h.size > 0 && at.size >= 0 && at.size !== h.size); // si no, es otro con ese nombre
    await db.patch('history', h.id, { moving: null, ...(moved ? { path: there, native: true } : {}) });
  }
}

// ================================================================= mensajes

// Avisos de estado del motor (offscreen).
async function onEngineStatus({ id, status, error, net }) {
  if (status === 'ready') {
    await removeHeaderRule(id);
    await deliver(id);
  } else if (status === 'error') {
    await removeHeaderRule(id);
    if (net && await waitForNet(id)) {
      ui.postMessage({ type: 'changed', id });
    } else {
      const rec = await db.patch('downloads', id, { auto: null });
      notify(`turbodl-err-${id}`, 'Una descarga ha fallado', `${rec?.filename || ''}\n${error || ''}`);
    }
  }
  updateBadge();
}

const commands = {
  // Los colores elegidos en TurboSETUP (ui/aspecto.js). Sin el programa se quedan los últimos.
  aspecto: async () => (await (await getNative())?.request('aspecto', {}, 3000)) ?? null,
  add: (m) => addUrl(m.url, m.referer, { web: !!m.web, again: !!m.again, guessed: !!m.guessed }),
  check: (m) => check(m.url),
  relink: (m) => relink(m.id, m.url, { force: !!m.force }),
  again: (m) => downloadAgain(m.id),
  pause: (m) => pause(m.id),
  resume: (m) => resume(m.id),
  retry: (m) => resume(m.id),
  cancel: (m) => cancel(m.id),
  fallback: (m) => fallback(m.id),
  startNow: (m) => startNow(m.id),
  reorder: (m) => reorder(m.ids),
  pauseMany: (m) => many(m.ids, (id, r) => CAN_PAUSE(r) && pause(id)),
  resumeMany: (m) => many(m.ids, (id, r) => (CAN_RESUME(r) || (r.auto && r.status === 'paused')) && resume(id)),
  cancelMany: (m) => many(m.ids, (id) => cancel(id)),
  // Quitar de la lista devuelve lo quitado: la página lo guarda unos segundos para «Deshacer».
  removeHistory: async (m) => {
    const ids = new Set(m.ids || [m.id]);
    const gone = (await db.getAll('history')).filter((h) => ids.has(h.id));
    await db.change('history', { del: gone.map((h) => h.id) });
    ui.postMessage({ type: 'changed' });
    return gone;
  },
  clearHistory: async () => {
    const gone = await db.getAll('history');
    await db.change('history', { del: gone.map((h) => h.id) });
    ui.postMessage({ type: 'changed' });
    return gone;
  },
  restoreHistory: async (m) => {
    await db.change('history', { put: m.items });
    ui.postMessage({ type: 'changed' });
  },
  openManager: (m) => openManager(m.where),
  // Archivos guardados por el motor nativo (no están en chrome.downloads).
  openPath: async (m) => (await requireNative()).open(m.path),
  showPath: async (m) => (await requireNative()).show(m.path),
  statPath: async (m) => (await requireNative()).stat(m.path),
  moveFiles: (m) => moveFiles(m.ids, m.dir),
  trashFiles: (m) => trashFiles(m.ids),
  pickFolder: async (m) => (await requireFeature('pickFolder', 'elegir carpeta')).pickFolder(m.title, m.path || ''),
  detectNative: async () => {
    await backendsReady;
    nativeCheck.at = 0;
    const n = await getNative();
    // Si estaba parado, se vuelve a preguntar: lo pueden acabar de actualizar o de quitar.
    if (n && !n.port) await n.request('hello', {}, 3000).catch(() => onNativeDetected(null));
    return nativeCheck.backend?.info ?? null;
  },
};

async function requireNative() {
  const n = await getNative();
  if (!n) throw new Error('Falta TurboDL.exe. Ábrelo una vez para instalarlo.');
  return n;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'background') return;
  if (msg.type === 'status') { onEngineStatus(msg); return; }
  if (msg.type === 'wake') { wake(msg.online); return; }
  const fn = commands[msg.cmd];
  if (!fn) return;
  Promise.resolve(fn(msg)).then(
    (result) => sendResponse({ ok: true, result }),
    (e) => sendResponse({ ok: false, error: String(e?.message || e), code: e?.code, data: e?.data }),
  );
  return true;
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'turbodl-link') return;
  addUrl(info.linkUrl, info.pageUrl || tab?.url || '')
    .catch((e) => (e.code === 'have'
      ? notify(`turbodl-have-${e.data.id}`, 'Ya la tienes', `${e.data.filename}\n${formatBytes(e.data.size)}, ${e.data.when}`, { buttons: ['Abrir', 'Volver a bajar'], always: true })
      : notify(`turbodl-add-${Date.now()}`, ...(e.code === 'going' ? ['Ya se está bajando', e.data.filename] : ['No se ha podido descargar', e.message]), { always: true })));
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-interception') return;
  const s = await getSettings();
  await setSettings({ enabled: !s.enabled });
});

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  updateBadge();
  // Solo si el motor ya existe: no merece la pena crearlo para un cambio de ajustes.
  const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  const s = await getSettings();
  if (ctx.length) (await getBrowser()).updateSettings(s).catch(() => {});
  nativeCheck?.backend?.updateSettings(s).catch(() => {});
  // Las tarjetas dicen las conexiones que hay puestas ahora, y si caben más a la vez, entran.
  for (const r of await db.getAll('downloads')) {
    const n = r.backend === 'native' ? s.nativeConnections : s.connections;
    if (r.connections === n) continue;
    await db.patch('downloads', r.id, { connections: n });
    ui.postMessage({ type: 'changed', id: r.id });
  }
  pumpNative();
});

chrome.notifications.onClicked.addListener((nid) => {
  chrome.notifications.clear(nid);
  openManager();
});

chrome.notifications.onButtonClicked.addListener(async (nid, i) => {
  const [, kind, id, again] = /^turbodl-(done|have|twice)-(\d+)(?:-(\d+))?$/.exec(nid) || [];
  if (!kind) return;
  chrome.notifications.clear(nid);
  try {
    if (kind === 'twice' && i === 1) { await cancel(Number(again)); return; } // si ya ha terminado, no hace nada
    const h = await db.get('history', Number(id));
    if (!h) openManager();
    else if (i === 0) await openFile(h);
    else if (kind === 'done') await showFile(h);
    else await downloadAgain(h.id);
  } catch (e) {
    notify(`turbodl-add-${Date.now()}`, 'No se ha podido', e.message, { always: true });
  }
});

// ================================================================= motor nativo

const segSavedAt = new Map();

function wireNative(n) {
  n.on('progress', (p) => {
    ui.postMessage({ type: 'progress', ...p });
    // Copia de los segmentos para que el gestor pinte la barra aunque esté en pausa.
    const now = Date.now();
    if (now - (segSavedAt.get(p.id) || 0) > 2000) {
      segSavedAt.set(p.id, now);
      db.put('segments', {
        id: p.id, bytesDone: p.bytesDone, updatedAt: now,
        segments: p.segments.map(([start, end, pos]) => ({ start, end, pos })),
      }).catch(() => {});
    }
  });
  n.on('info', async (i) => {
    await db.patch('downloads', i.id, {
      nativePartPath: i.partPath,
      nativeFinalPath: i.finalPath,
      filename: basename(i.finalPath),
      mode: i.rangeOK ? 'multi' : 'single',
      resumable: i.rangeOK,
      ...(i.resumed ? {} : { lostDir: i.lostDir || null }),
      ...(i.size >= 0 ? { size: i.size } : {}),
    });
    ui.postMessage({ type: 'changed', id: i.id });
  });
  n.on('notice', async (m) => {
    await db.patch('downloads', m.id, { notice: m.message });
    ui.postMessage({ type: 'changed', id: m.id });
  });
  n.on('status', onNativeStatus);
  n.on('hello', (info) => chrome.storage.local.set({ engine: { native: true, ...info } }));
}

async function onNativeStatus({ id, status, path, size, error, lost, httpStatus, net }) {
  const rec = await db.get('downloads', id);
  if (!rec) return;
  if (status === 'error' && [401, 403, 407].includes(httpStatus)) {
    // Sin permiso nada más empezar (autenticación HTTP, un enlace que solo vale desde el
    // navegador…): que lo descargue Chrome, que sí la tiene.
    const seg = await db.get('segments', id);
    if (!(seg?.bytesDone > 0)) {
      try {
        await fallback(id);
        notify(`turbodl-err-${id}`, 'TurboDL pasa la descarga a Chrome', `${rec.filename}\nEl servidor no le deja descargarla (${httpStatus}).`);
        return;
      } catch (e) {
        console.warn('No se pudo pasar a Chrome:', e); // se queda aquí, con su error
      }
    }
  }
  if (status === 'done') {
    await completeNative(rec, path, size);
  } else if (status === 'downloading') {
    await db.patch('downloads', id, { status: 'downloading', error: null, errorKind: null });
  } else if (status === 'paused') {
    await db.patch('downloads', id, (cur) => (cur.status === 'error' || (cur.status === 'queued' && cur.held) ? {} : yielding.has(id) ? YIELDED : {
      status: 'paused',
      ...(lost ? { notice: 'TurboDL.exe se ha cerrado: pulsa Reanudar para seguir donde iba.' } : {}),
    }));
  } else if (status === 'error' && (net || (!httpStatus && NET_TEXT.test(error))) && await waitForNet(id)) {
    // Espera a que vuelva la conexión.
  } else if (status === 'error') {
    const expired = [401, 403, 410].includes(httpStatus) && rec.resumable && (await db.get('segments', id))?.bytesDone > 0;
    const msg = expired ? 'El enlace ha caducado. Vuelve a pulsar Descargar en la web, o pon aquí el enlace nuevo, y sigue donde iba.' : error;
    await db.patch('downloads', id, { status: 'error', auto: null, error: msg, errorKind: expired ? 'expired' : null });
    notify(`turbodl-err-${id}`, 'Una descarga ha fallado', `${rec.filename}\n${msg || ''}`);
  }
  ui.postMessage({ type: 'changed', id });
  updateBadge();
  // Después de guardar el estado nuevo: si no, la cola aún la contaría como en marcha.
  if (status !== 'downloading') pumpNative();
}

async function completeNative(rec, path, size) {
  const entry = {
    id: rec.id,
    filename: basename(path) || rec.filename,
    path,
    size: size || rec.size,
    url: rec.originalUrl || rec.url,
    referer: rec.referer || '',
    deliveryId: null,
    note: rec.lostDir ? `No se podía guardar en «${rec.lostDir}»: está en Descargas.` : undefined,
    native: true,
    createdAt: rec.createdAt,
    completedAt: Date.now(),
    ...metricsOf(rec),
  };
  await db.put('history', entry);
  await db.del('segments', rec.id);
  await db.del('downloads', rec.id);
  segSavedAt.delete(rec.id);
  ui.postMessage({ type: 'changed', id: rec.id });
  notifyDone(entry);
  updateBadge();
}

/** Cabeceras que el navegador habría mandado y que el motor nativo tiene que poner a mano. */
async function nativeHeaders(rec) {
  const h = { 'User-Agent': navigator.userAgent };
  if (rec.referer) h.Referer = rec.referer;
  const cookie = await cookieHeaderFor(rec.url);
  if (cookie) h.Cookie = cookie;
  return h;
}

// ================================================================= varios

/** where: 'ajustes' lo abre por los ajustes. */
async function openManager(where = '') {
  const page = chrome.runtime.getURL('manager.html');
  const url = where ? `${page}#${where}` : page;
  const ctx = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] })).find((c) => c.documentUrl?.split('#')[0] === page);
  if (ctx) {
    await chrome.tabs.update(ctx.tabId, { active: true, ...(where ? { url } : {}) });
    await chrome.windows.update(ctx.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}

async function updateBadge() {
  const [s, all] = await Promise.all([getSettings(), db.getAll('downloads')]);
  const n = all.filter((r) => ACTIVE.includes(r.status)).length;
  await chrome.action.setBadgeText({ text: n ? String(n) : s.enabled ? '' : 'OFF' });
  await chrome.action.setBadgeBackgroundColor({ color: s.enabled ? '#eef0f3' : '#6b7280' });
  await chrome.action.setTitle({
    title: `TurboDL${n ? ` · ${n} en marcha` : ''}${s.enabled ? '' : ' · apagado: descarga Chrome'}`,
  });
}

/** always: es la única respuesta a algo que acaba de pedir; sale aunque estén callados los avisos. */
async function notify(id, title, message, { buttons = [], always = false } = {}) {
  if (!always && !(await getSettings()).notify) return;
  chrome.notifications.create(id, {
    type: 'basic', iconUrl: 'icons/icon128.png', title, message: message || '', priority: 0,
    ...(buttons.length ? { buttons: buttons.map((b) => ({ title: b })) } : {}),
  }, () => void chrome.runtime.lastError);
}

async function activeTabUrl() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return /^https?:/.test(tab?.url || '') ? tab.url : '';
  } catch { return ''; }
}

// Ids numéricos (sirven también como id de la regla de declarativeNetRequest).
let idChain = Promise.resolve();
function nextId() {
  idChain = idChain.then(async () => {
    const { nextId: n = 1 } = await chrome.storage.local.get('nextId');
    await chrome.storage.local.set({ nextId: n + 1 });
    return n;
  });
  return idChain;
}

// Reglas de red de sesión huérfanas: si el service worker murió a mitad de una
// descarga (o de un sondeo), su regla se quedaba puesta hasta cerrar Chrome. Al
// arrancar no hay ningún sondeo en marcha, así que solo valen las de descargas del
// motor del navegador que siguen activas.
async function sweepRules() {
  try {
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    if (!rules.length) return;
    const all = await db.getAll('downloads');
    const keep = new Set(all.filter((r) => r.backend !== 'native' && (r.status === 'queued' || r.status === 'downloading')).map((r) => r.id));
    const stale = rules.map((r) => r.id).filter((id) => !keep.has(id));
    if (stale.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: stale });
  } catch (e) {
    console.warn('Limpieza de reglas:', e);
  }
}
sweepRules();

// Acceso para depurar desde la consola del service worker y para dev/run-tests.js.
self.turbodl = {
  addUrl, pause, resume, cancel, fallback, boot, getSettings, setSettings,
  list: async () => ({
    downloads: await db.getAll('downloads'), history: await db.getAll('history'), segs: await db.getAll('segments'),
  }),
  jobs: async () => (await getBrowser()).send('jobs'),
  native: async () => { const n = await getNative(); return n ? n.info : null; },
  rules: () => chrome.declarativeNetRequest.getSessionRules(),
  sweepRules, pumpNative, findRenewable, startNow, reorder, wake,
};
