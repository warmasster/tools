// Bloqueador de ventanas emergentes.
//
// Chrome ya para las ventanas que una web abre sin que hagas clic. Las que se
// cuelan son las "popunder": la web abre la ventana aprovechando tu clic en
// cualquier parte (un vídeo, un botón de reproducir…). Aquí se cierran:
//
//   - siempre, si el destino está en las listas ($popup);
//   - en modo estricto, si la ventana va a otro sitio y tu clic no fue en un
//     enlace a ese sitio ni en un botón de verdad.
//
// Ante la duda no se cierra: estropear un pago es peor que dejar pasar un anuncio. Si
// content/popups.js no contesta en esa página, no se sabe qué has pulsado, y entonces
// solo se cierran las de las listas.
//
// La web de origen enseña un aviso con «Abrir» y «Permitir en esta web».

import { getActive } from './settings.js';
import { hostOf, siteOf, hostIn } from './util.js';
import { addCounts } from './stats.js';

// Destinos legítimos de ventanas abiertas por botones (inicios de sesión, pagos…).
const SAFE = [
  'accounts.google.com', 'login.microsoftonline.com', 'login.live.com', 'login.microsoft.com', 'account.microsoft.com',
  'appleid.apple.com', 'idmsa.apple.com',
  'www.facebook.com', 'facebook.com', 'm.facebook.com', 'github.com', 'api.twitter.com', 'twitter.com', 'x.com',
  'www.paypal.com', 'paypal.com', 'stripe.com', 'discord.com', 'id.twitch.tv',
  'www.linkedin.com', 'auth0.com', 'okta.com', 'login.yahoo.com', 'steamcommunity.com', 'store.steampowered.com',
  // Pagos y comprobaciones del banco (3-D Secure), que a veces tardan en abrirse.
  'pay.google.com', 'payments.google.com', 'adyen.com', 'klarna.com', 'mercadopago.com', 'redsys.es', 'ceca.es',
  'checkout.shopify.com', 'shop.app', 'pay.amazon.com', 'payments.amazon.com',
  'id.atlassian.com', 'auth.atlassian.com', 'slack.com', 'zoom.us', 'accounts.spotify.com', 'signin.aws.amazon.com',
];

const clicks = new Map(); // tabId -> { href, control, t }
const pendingBlank = new Map(); // tabId -> datos de la ventana abierta en about:blank
let popHosts = null;

export function invalidatePopupHosts() { popHosts = null; }

async function listHosts() {
  if (!popHosts) {
    const { pop = [] } = await chrome.storage.local.get('pop');
    popHosts = new Set(pop);
  }
  return popHosts;
}

function inSet(host, set) {
  for (let h = host; h; ) {
    if (set.has(h)) return true;
    const i = h.indexOf('.');
    if (i < 0) break;
    h = h.slice(i + 1);
  }
  return false;
}

/** Mensaje de content/popups.js: el usuario ha hecho clic (de verdad) en algo. */
export function recordClick(tabId, msg) {
  clicks.set(tabId, { href: msg.href || '', control: !!msg.control, newTab: !!msg.newTab, menu: !!msg.menu, t: Date.now(), used: false });
}

// Cuánto vale un clic para abrir una ventana: un botón puede esperar a que conteste
// el servidor (pagos, inicios de sesión), como deja Chrome (unos 5 s); el menú del
// clic derecho, lo que tardes en elegir «Abrir en una pestaña nueva».
function clickWindow(c) {
  if (c.menu) return 60_000;
  if (c.control || c.newTab) return 6000;
  return 2500;
}

export function init() {
  chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => { onCreated(d).catch(() => {}); });
  chrome.webNavigation.onBeforeNavigate.addListener((d) => {
    if (d.frameId !== 0) return;
    const p = pendingBlank.get(d.tabId);
    if (!p) return;
    pendingBlank.delete(d.tabId);
    if (Date.now() - p.t < 5000) decide({ ...p.d, url: d.url }, p.ctx).catch(() => {});
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    clicks.delete(tabId);
    pendingBlank.delete(tabId);
    // El contador de ventanas bloqueadas de esa pestaña ya no sirve.
    inTurn(async () => {
      const { tabPopups = {}, tabPopupLast = {} } = await chrome.storage.session.get(['tabPopups', 'tabPopupLast']);
      if (!(tabId in tabPopups) && !(tabId in tabPopupLast)) return;
      delete tabPopups[tabId];
      delete tabPopupLast[tabId];
      await chrome.storage.session.set({ tabPopups, tabPopupLast });
    });
  });
}

// Las cuentas se leen, se cambian y se guardan: de una en una, para que dos ventanas
// cerradas a la vez no se cuenten como una.
let turn = Promise.resolve();
const inTurn = (f) => (turn = turn.then(f).catch(() => {}));

/** Ventanas cerradas en una pestaña mientras se está en esa web: { n, url, host }. */
export async function closedIn(tabId, webHost) {
  await turn;
  const { tabPopups = {}, tabPopupLast = {} } = await chrome.storage.session.get(['tabPopups', 'tabPopupLast']);
  const last = tabPopupLast[tabId];
  if (last && siteOf(last.web) !== siteOf(webHost)) return { n: 0 };
  return { n: tabPopups[tabId] || 0, url: last?.url, host: last?.host };
}

async function onCreated(d) {
  const s = await getActive();
  if (!s.enabled || !s.popups) return;
  let top, src;
  try {
    top = await chrome.webNavigation.getFrame({ tabId: d.sourceTabId, frameId: 0 });
    src = d.sourceFrameId ? await chrome.webNavigation.getFrame({ tabId: d.sourceTabId, frameId: d.sourceFrameId }) : top;
  } catch { return; }
  const topHost = hostOf(top?.url);
  if (!topHost || !/^https?:/.test(top.url)) return;
  if (hostIn(topHost, s.allow) || hostIn(topHost, s.popupAllow)) return;
  const ctx = { s, topHost, srcHost: hostOf(src?.url) || topHost };
  if (!d.url || d.url === 'about:blank') {
    // window.open() y luego location = …: se decide cuando navegue. Si la pidió un botón se
    // apunta ya: entre medias puede estar contestando el servidor del pago.
    ctx.asked = askedBlank(d);
    pendingBlank.set(d.tabId, { d, ctx, t: Date.now() });
    return;
  }
  await decide(d, ctx);
}

// ¿El último clic real en la pestaña de origen pidió esta ventana?
// true = sí; false = no; null = no hay clic reciente (puede estar en camino).
function clickAllows(d, site) {
  const c = clicks.get(d.sourceTabId);
  if (!c || Date.now() - c.t > clickWindow(c)) return null;
  // Clic en un enlace: solo vale la ventana que va a donde apunta el enlace (con
  // target=_blank, Ctrl o botón central). Lo demás que se abra a la vez es una
  // popunder pegada al clic, aunque el enlace sea legítimo.
  if (c.href && siteOf(hostOf(c.href)) === site) return true;
  // Algo elegido en el menú del botón derecho: «Buscar en Google», «Abrir la imagen»…
  if (c.menu && !c.used) { c.used = true; return true; }
  if (c.href && !c.control) return false;
  // Botón (o enlace "#"/javascript:) que abre una ventana: la primera que se abra
  // es la tuya, aunque vaya a otro sitio o pase por redirecciones.
  if ((c.newTab || c.control) && !c.used) { c.used = true; return true; }
  // Clic en un enlace normal (se abre en la misma pestaña) o en cualquier otra
  // parte de la página, y además sale una ventana a otro sitio: popunder.
  return false;
}

/** ¿Ha pedido un botón (o el menú del botón derecho) esta ventana, que aún está en blanco? */
async function askedBlank(d) {
  for (let i = 0; i < 5; i++) {
    const c = clicks.get(d.sourceTabId);
    if (c && Date.now() - c.t <= clickWindow(c)) {
      if (c.used || !(c.menu || c.control || (c.newTab && !c.href))) return false;
      c.used = true;
      return true;
    }
    await sleep(60);
  }
  return false;
}

/** ¿Está content/popups.js en marcha en ese marco de la pestaña? */
async function watching(tabId, frameId) {
  try {
    return await Promise.race([
      chrome.tabs.sendMessage(tabId, { type: 'alive' }, { frameId }),
      sleep(700).then(() => false),
    ]) === true;
  } catch { return false; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function decide(d, { s, topHost, srcHost, asked }) {
  const target = hostOf(d.url);
  if (!target || !/^https?:/.test(d.url)) return;
  let reason = '';
  if (inSet(target, await listHosts())) {
    reason = 'list';
  } else if (s.strictPopups) {
    const site = siteOf(target);
    const sameSite = site === siteOf(topHost) || site === siteOf(srcHost);
    if (!sameSite && !hostIn(target, SAFE) && !(await asked)) {
      // El aviso del clic puede llegar un poco después que la ventana nueva.
      let ok = clickAllows(d, site);
      for (let i = 0; ok === null && i < 4; i++) { await sleep(60); ok = clickAllows(d, site); }
      // Sin noticia de ningún clic puede ser una ventana colada… o que en esa página no haya
      // nadie mirando (estaba abierta desde antes, o es de las que no dejan entrar).
      if (ok === null && !(await watching(d.sourceTabId, 0) && (!d.sourceFrameId || await watching(d.sourceTabId, d.sourceFrameId)))) ok = true;
      if (!ok) reason = 'strict';
    }
  }
  if (!reason) return;

  chrome.tabs.remove(d.tabId).catch(() => {});
  await addCounts({ popups: 1 });
  await inTurn(async () => {
    const id = d.sourceTabId;
    const { tabPopups = {}, tabPopupLast = {} } = await chrome.storage.session.get(['tabPopups', 'tabPopupLast']);
    const same = !tabPopupLast[id] || siteOf(tabPopupLast[id].web) === siteOf(topHost);
    tabPopups[id] = (same ? tabPopups[id] || 0 : 0) + 1;
    tabPopupLast[id] = { url: d.url, host: target, web: topHost };
    await chrome.storage.session.set({ tabPopups, tabPopupLast });
  });
  if (s.toasts) chrome.tabs.sendMessage(d.sourceTabId, { type: 'popupBlocked', url: d.url, host: target, reason }, { frameId: 0 }).catch(() => {});
}
