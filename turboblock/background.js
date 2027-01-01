// TurboBLOCK · service worker.
//
// No filtra nada por sí mismo: prepara a Chrome (rulesets, reglas, scripts
// registrados) y despierta solo para cambios de ajustes, ventanas emergentes,
// mensajes de la interfaz y la actualización de listas.

import { getSettings, getActive, saveSettings, withoutAllow, partsOff, PARTS } from './lib/settings.js';
import { apply, learnEntityHost, getMeta, enabledCats, markTab, ALL_TYPES } from './lib/engine.js';
import * as popups from './lib/popups.js';
import * as updater from './lib/updater.js';
import * as reload from './lib/reload.js';
import * as copies from './lib/copies.js';
import * as sponsor from './lib/patrocinios.js';
import * as stats from './lib/stats.js';
import { cleanLink } from './lib/enlaces.js';
import { hiddenIn } from './lib/userfilters.js';
import { hostOf, normalizeHost, hostIn, timeLeft } from './lib/util.js';

popups.init();
updater.init();
stats.init();
copies.init();

const MENUS = [
  { id: 'pick', title: 'Ocultar un elemento de esta página', contexts: ['page', 'image', 'link', 'frame', 'video'] },
  { id: 'clean-link', title: 'Copiar enlace limpio', contexts: ['link'] },
  { id: 'clean-page', title: 'Copiar enlace limpio de esta página', contexts: ['page'] },
  { id: 'toggle-site', title: 'Activar o desactivar en esta web', contexts: ['action'] },
];
chrome.runtime.onInstalled.addListener((d) => {
  apply('instalado: ' + d.reason);
  chrome.contextMenus.removeAll(() => { for (const m of MENUS) chrome.contextMenus.create(m); });
});
chrome.runtime.onStartup.addListener(() => apply('inicio'));

// ---------- al cargarse la extensión ----------
// Las pestañas que ya estaban abiertas se quedan con los guiones de antes, que ya no pueden
// hablar con nadie: se les ponen los nuevos para no cerrarles un enlace o un pago.
reload.firstRun().then(async (first) => {
  if (!first) return;
  await apply('arranque');
  await rejoinTabs();
  // Chrome puede perder los avisos pendientes al recargar: la vuelta de las pausas y la copia.
  await planResume(await getSettings());
  await copies.changed().catch(() => {});
  await copies.offer().catch(() => {});
  const { reopen } = await chrome.storage.local.get('reopen');
  if (reopen) {
    await chrome.storage.local.remove('reopen');
    chrome.tabs.create({ url: 'options.html' + reopen });
  }
}).catch((e) => console.warn('TurboBLOCK: arranque', e));

async function rejoinTabs() {
  const s = await getActive();
  if (!s.enabled) return;
  for (const tab of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) {
    const h = hostOf(tab.url);
    if (tab.discarded || hostIn(h, s.allow)) continue;
    const files = [];
    if (!partsOff(s, h).includes('ocultar')) files.push('content/cosmetic.js');
    if (s.popups && !hostIn(h, s.popupAllow)) files.push('content/popups.js');
    if (files.length) chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files, injectImmediately: true }).catch(() => {});
  }
  if (s.sponsor) await sponsor.refreshTabs(s).catch(() => {});
}

// Recargarse cuando no haya ninguna página de TurboBLOCK abierta.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'page') port.onDisconnect.addListener(() => setTimeout(() => reload.tryReload().catch(() => {}), 500));
});
chrome.tabs.onRemoved.addListener(() => setTimeout(() => reload.tryReload().catch(() => {}), 500));

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === stats.ALARM) reload.checkVersion().then(() => reload.tryReload()).catch(() => {});
  if (a.name === 'resume') apply('vuelve'); // se acabó la pausa de alguna web
});

/** La alarma de la próxima web en pausa a la que le toca volver. */
async function planResume(s) {
  const next = Math.min(...s.allow.map((h) => s.allowUntil[h] || Infinity));
  if (next < Infinity) await chrome.alarms.create('resume', { when: Math.max(next, Date.now() + 1000) });
  else await chrome.alarms.clear('resume');
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.arreglo) apply('prueba');
  if (area !== 'local') return;
  if (changes.settings) {
    apply('ajustes');
    getSettings().then(planResume).catch(() => {});
    copies.changed().catch(() => {});
  }
  if (changes.pop) popups.invalidatePopupHosts();
});

// ---------- menús y atajos ----------

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === 'pick') startPicker(tab);
  if (info.menuItemId === 'toggle-site') toggleSite(tab).catch(() => {});
  if (info.menuItemId === 'clean-link') copyClean(tab, info.linkUrl);
  if (info.menuItemId === 'clean-page') copyClean(tab, tab.url);
});

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  tab ||= (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!tab?.id) return;
  if (cmd === 'toggle-site') toggleSite(tab).catch(() => {});
  if (cmd === 'pick-element') startPicker(tab);
});

/** Un aviso dentro de la página (content/aviso.js), para lo que se pide sin abrir la ventanita. */
async function notice(tabId, options) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content/aviso.js'] });
  await chrome.scripting.executeScript({ target: { tabId }, func: (o) => { globalThis.__turboblockNotice?.(o); }, args: [options] });
}
const quietly = (p) => p.catch(() => {}); // donde Chrome no deja entrar no se puede decir nada

const OFF = { text: 'TurboBLOCK está apagado', detail: 'Enciéndelo desde su icono, arriba a la derecha.' };

async function toggleSite(tab) {
  const host = normalizeHost(tab.url);
  if (!host || !/^https?:/.test(tab.url)) throw new Error('Esta dirección no se puede apuntar');
  if (!(await getSettings()).enabled) {
    // Apuntarla sin que se note dejaría la web sin protección al volver a encender.
    await quietly(notice(tab.id, OFF));
    return;
  }
  await saveSettings((s) => (hostIn(host, s.allow)
    ? withoutAllow(s, s.allow.filter((h) => host === h || host.endsWith('.' + h)))
    : { allow: [...s.allow, host] }));
  await apply('web');
  chrome.tabs.reload(tab.id);
}

const PICKER = ['content/aviso.js', 'content/picker.js'];
/** Por qué no se puede ocultar nada en esa web, o ''. */
async function whyNoPicker(url) {
  const s = await getActive();
  if (!s.enabled) return OFF;
  const h = hostOf(url);
  if (hostIn(h, s.allow)) return { text: 'TurboBLOCK está en pausa en esta web', detail: 'Lo que ocultes volvería a salir. Vuelve a activarlo y prueba otra vez.' };
  if (partsOff(s, h).includes('ocultar')) return { text: 'En esta web no se oculta nada', detail: 'Lo apagaste con «Esta web se ve mal».' };
  return '';
}

async function startPicker(tab) {
  const why = await whyNoPicker(tab.url);
  await quietly(why ? notice(tab.id, why) : chrome.scripting.executeScript({ target: { tabId: tab.id }, files: PICKER }));
}

async function copyClean(tab, url) {
  if (!/^https?:/.test(url || '')) return;
  const clean = await cleanLink(url);
  await quietly(notice(tab.id, { copy: clean, text: clean === url ? 'Enlace copiado' : 'Enlace limpio copiado', detail: clean === url ? 'No llevaba nada para seguirte.' : clean }));
}

// ---------- la marca de pausa del icono, y las páginas peligrosas ----------

chrome.webNavigation.onCommitted.addListener(async (d) => {
  if (d.frameId !== 0) return;
  markTab(d.tabId, d.url, await getActive());
  // «Esta web se ve mal»: la prueba acaba al irse a otra web.
  const { arreglo } = await chrome.storage.session.get('arreglo');
  if (arreglo?.tabId === d.tabId && normalizeHost(d.url) !== arreglo.host) await chrome.storage.session.remove('arreglo');
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { arreglo } = await chrome.storage.session.get('arreglo');
  if (arreglo?.tabId === tabId) await chrome.storage.session.remove('arreglo');
});

/** La regla nuestra que para una página entera: { rulesetId, ruleId } o null. */
async function blockingRule(url, tabId) {
  const dnr = chrome.declarativeNetRequest;
  if (dnr.testMatchOutcome) {
    const { matchedRules } = await dnr.testMatchOutcome({ url, type: 'main_frame', method: 'get', tabId });
    for (const r of matchedRules) if (await stats.isBlock(r)) return r;
    return null;
  }
  const { rulesMatchedInfo } = await dnr.getMatchedRules({ tabId, minTimeStamp: Date.now() - 5000 });
  for (const r of rulesMatchedInfo) if (await stats.isBlock(r.rule)) return r.rule;
  return null;
}

// Algunas listas solo paran una parte de una web (web.com/estafa/): ahí Chrome no deja
// redirigir a nuestra página y saldría su error, sin decir quién ha sido ni dejar entrar.
chrome.webNavigation.onErrorOccurred.addListener(async (d) => {
  if (d.frameId !== 0 || d.error !== 'net::ERR_BLOCKED_BY_CLIENT' || !/^https?:/.test(d.url)) return;
  const rule = await blockingRule(d.url, d.tabId).catch(() => null);
  if (!rule) return; // la habrá parado otra extensión
  await chrome.tabs.update(d.tabId, { url: chrome.runtime.getURL('blocked.html?parte') + '#' + d.url }).catch(() => {});
});

// ---------- mensajes ----------

const handlers = {
  // content/popups.js
  click(msg, sender) { if (sender.tab) popups.recordClick(sender.tab.id, msg); },
  async openPopup(msg, sender) {
    if (!/^https?:\/\//.test(msg.url)) return;
    const from = sender.tab || (msg.tabId && await chrome.tabs.get(msg.tabId));
    await chrome.tabs.create({ url: msg.url, openerTabId: from?.id, index: from ? from.index + 1 : undefined });
  },
  async allowPopups(msg, sender) {
    // Una web solo puede pedirlo para ella.
    const h = normalizeHost(fromPage(sender) ? sender.tab.url : msg.host);
    if (h) await saveSettings((s) => (s.popupAllow.includes(h) ? {} : { popupAllow: [...s.popupAllow, h] }));
  },
  // content/cosmetic.js: una web con comodín que tiene scriptlets.
  async sla(msg, sender) {
    if (sender.tab && msg.host) await learnEntityHost(msg.host, msg.list, sender.tab.id, sender.frameId || 0);
  },
  // content/picker.js y content/aviso.js: ocultar algo en su propia web y arrepentirse.
  async addFilter(msg, sender) {
    const f = ownFilter(msg, sender);
    await saveSettings((s) => (s.userFilters.split(/\r?\n/).includes(f) ? {} : { userFilters: (s.userFilters.trim() ? s.userFilters.trimEnd() + '\n' : '') + f }));
    await apply('filtro');
  },
  async delFilter(msg, sender) {
    const f = ownFilter(msg, sender);
    await saveSettings((s) => ({ userFilters: s.userFilters.split(/\r?\n/).filter((l) => l.trim() !== f).join('\n') }));
    await apply('filtro');
  },
  // blocked.html
  async allowOnce(msg, sender) {
    const h = normalizeHost(msg.url) || normalizeHost(msg.host);
    if (!h) throw new Error('la dirección no es de una web');
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    const id = 1 + rules.reduce((m, r) => Math.max(m, r.id), 0);
    // Solo en la pestaña donde se pulsó, y solo lo de esa web: los anuncios, los
    // rastreadores y las demás webs peligrosas se siguen parando ahí dentro.
    const condition = { requestDomains: [h], resourceTypes: ALL_TYPES };
    if (sender.tab?.id >= 0) condition.tabIds = [sender.tab.id];
    await chrome.declarativeNetRequest.updateSessionRules({ addRules: [{ id, priority: 200, action: { type: 'allow' }, condition }] });
  },
  async allowAlways(msg) {
    const h = normalizeHost(msg.url);
    if (!h) throw new Error('la dirección no es de una web');
    await saveSettings((s) => (s.enterAnyway.includes(h) ? {} : { enterAnyway: [...s.enterAnyway, h] }));
    await apply('entrar siempre');
  },
  async whyBlocked(msg, sender) {
    const r = await blockingRule(msg.url, sender.tab?.id).catch(() => null);
    return { cat: r ? (r.rulesetId === '_dynamic' ? 'user' : r.rulesetId) : '' };
  },
  // ventanita
  async tabInfo(msg) {
    const tab = await chrome.tabs.get(msg.tabId);
    const s = await getSettings();
    const host = hostOf(tab.url);
    const web = /^https?:/.test(tab.url || '');
    const site = normalizeHost(tab.url);
    const paused = s.allow.find((h) => host === h || host.endsWith('.' + h));
    const out = {
      host, site, url: tab.url, web, allowed: web && !!paused, until: s.allowUntil[paused] || 0,
      popupsAllowed: hostIn(host, s.popupAllow), off: partsOff(s, host), byCat: {}, total: 0, unknown: false,
    };
    try {
      const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId: msg.tabId });
      for (const r of rulesMatchedInfo) {
        if (!(await stats.isBlock(r.rule))) continue;
        const c = r.rule.rulesetId === '_dynamic' ? 'user' : r.rule.rulesetId;
        out.byCat[c] = (out.byCat[c] || 0) + 1;
        out.total++;
      }
    } catch {
      // Chrome solo deja preguntar 20 veces cada 10 minutos. El número del icono sí lo da siempre.
      const n = await chrome.action.getBadgeText({ tabId: msg.tabId }).catch(() => '');
      if (/^\d+$/.test(n)) out.total = Number(n); else out.unknown = true;
    }
    const p = await popups.closedIn(msg.tabId, host);
    out.popups = p.n;
    out.lastPopup = p.url ? { url: p.url, host: p.host } : null;
    const { arreglo } = await chrome.storage.session.get('arreglo');
    out.trying = arreglo && arreglo.host === site ? arreglo.part : '';
    return out;
  },
  async toggleSite(msg) {
    const tab = await chrome.tabs.get(msg.tabId);
    await toggleSite(tab);
  },
  // Lo ocultado a mano en la web de esa pestaña: qué es cada cosa, señalarlo y recuperarlo.
  async hidden(msg) {
    const tab = await chrome.tabs.get(msg.tabId);
    const list = hiddenIn((await getSettings()).userFilters, hostOf(tab.url));
    if (!list.length) return [];
    const seen = await onHidden(msg.tabId, 'describe', list.map((x) => x.sel)).catch(() => null);
    return list.map((x, i) => ({ ...x, n: seen?.[i]?.n ?? -1, what: seen?.[i]?.what || '' }));
  },
  async pointHidden(msg) {
    if (!(await onHidden(msg.tabId, 'point', msg.sel))) throw new Error('No está en esta página: puede salir en otra de la misma web');
  },
  async showHidden(msg) {
    await saveSettings((s) => ({ userFilters: s.userFilters.split(/\r?\n/).filter((l) => l.trim() !== msg.line).join('\n') }));
    await apply('filtro');
    await onHidden(msg.tabId, 'show', msg.sel).catch(() => {});
  },
  /** Hasta cuándo dura la pausa de una web: 'hour', 'today' o 'always'. */
  async pauseFor(msg) {
    const until = { hour: () => Date.now() + 3600e3, today: endOfToday, always: () => 0 }[msg.how]?.();
    if (until === undefined) throw new Error('no sé cuánto rato es eso');
    const s = await saveSettings((x) => {
      const allowUntil = { ...x.allowUntil };
      for (const h of x.allow) if (msg.host === h || msg.host.endsWith('.' + h)) { if (until) allowUntil[h] = until; else delete allowUntil[h]; }
      return { allowUntil };
    });
    await planResume(s);
    return { until, left: until ? timeLeft(until) : '' };
  },
  async pick(msg) {
    const tab = await chrome.tabs.get(msg.tabId);
    const why = await whyNoPicker(tab.url);
    if (why) throw new Error(why.text);
    // Aquí sí se dice si falla: en la tienda de Chrome y en sus páginas no deja entrar.
    await chrome.scripting.executeScript({ target: { tabId: msg.tabId }, files: PICKER })
      .catch(() => { throw new Error('Chrome no deja ocultar nada en esta página'); });
  },
  /**
   * «Esta web se ve mal»: prueba a apagar una parte en esa web, sin guardarlo todavía.
   * Con part vacío se deja como estaba.
   */
  async tryFix(msg) {
    if (!msg.part) { await chrome.storage.session.remove('arreglo'); await apply('prueba'); } else {
      if (![...PARTS, 'ventanas', 'todo'].includes(msg.part)) throw new Error('no sé qué parte es esa');
      const tab = await chrome.tabs.get(msg.tabId);
      const host = normalizeHost(tab.url);
      if (!host) throw new Error('Esta dirección no se puede apuntar');
      await chrome.storage.session.set({ arreglo: { host, part: msg.part, tabId: msg.tabId } });
      await apply('prueba');
    }
    if (msg.reload !== false) chrome.tabs.reload(msg.tabId);
  },
  /** «Ya va»: lo que se estaba probando se queda para esa web. */
  async keepFix() {
    const { arreglo } = await chrome.storage.session.get('arreglo');
    if (!arreglo) throw new Error('no se estaba probando nada');
    await setPart(arreglo.host, arreglo.part, true);
    await chrome.storage.session.remove('arreglo');
    await apply('arreglo');
  },
  /** Apagar o encender una parte en una web, a mano. */
  async sitePart(msg) {
    await setPart(normalizeHost(msg.host), msg.part, !!msg.off);
    await apply('arreglo');
  },
  async update(msg) { return updater.runUpdate(!!msg.force); },
  aspecto() { return updater.aspecto(); },
  async overview() {
    const meta = await getMeta();
    const s = await getSettings();
    const { status, updateState, news } = await chrome.storage.local.get(['status', 'updateState', 'news']);
    const st = await stats.getStats();
    const cats = enabledCats(s);
    let rules = 0;
    for (const c of cats) rules += meta.categories[c]?.network || 0;
    // Buscando o por recargar, según lo que pasa ahora y no lo que se quedó apuntado.
    const update = updateState && { ...updateState, running: updater.isRunning(), pending: await reload.reloadPending() };
    return { meta: { build: meta.build, built: meta.built, lists: meta.lists, categories: meta.categories }, status, updateState: update, news, stats: st, rules, cats, version: chrome.runtime.getManifest().version };
  },
  async reapply() { await apply('manual'); },
  async reloadNow(msg) { await reload.reloadNow(msg.hash); },
  copies() { return copies.list(); },
  copyRead(msg) { return copies.read(msg.name); },
  // content/patrocinios.js
  sponsor(msg) { return sponsor.segments(msg.video); },
};

/** Llama a content/ocultos.js en una pestaña. */
async function onHidden(tabId, what, arg) {
  const target = { tabId };
  await chrome.scripting.executeScript({ target, files: ['content/ocultos.js'] });
  const [r] = await chrome.scripting.executeScript({ target, func: (w, a) => globalThis.__turboblockHidden[w](a), args: [what, arg] });
  return r?.result;
}

async function setPart(host, part, off) {
  if (!host) throw new Error('Esta dirección no se puede apuntar');
  // Al encender, también lo que se apagó para todo su dominio.
  const put = (l) => (off ? [...new Set([...l, host])] : l.filter((h) => !hostIn(host, [h])));
  await saveSettings((s) => {
    if (part === 'todo') return off ? { allow: put(s.allow) } : withoutAllow(s, s.allow.filter((h) => hostIn(host, [h])));
    if (part === 'ventanas') return { popupAllow: put(s.popupAllow) };
    if (!PARTS.includes(part)) throw new Error('no sé qué parte es esa');
    if (off) return { siteOff: { ...s.siteOff, [host]: [...new Set([...(s.siteOff[host] || []), part])] } };
    return { siteOff: Object.fromEntries(Object.entries(s.siteOff).map(([h, l]) => [h, hostIn(host, [h]) ? l.filter((p) => p !== part) : l]).filter(([, l]) => l.length)) };
  });
}

function endOfToday() {
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  return Math.max(d.getTime(), Date.now() + 3600e3); // de noche, por lo menos una hora
}

/** Lo que oculta una web tiene que ser de esa web: nunca un filtro para todas. */
function ownFilter(msg, sender) {
  const f = String(msg.filter || '').trim();
  const m = /^([^\s,#/|$~]+)##(.+)$/.exec(f);
  const host = normalizeHost('http://' + (m?.[1] || ''));
  if (!m || !host || /[\r\n]/.test(f)) throw new Error('El filtro no dice de qué web es');
  if (fromPage(sender) && normalizeHost(sender.url) !== host) throw new Error('El filtro es de otra web');
  return f;
}

// Lo que pueden pedir los scripts de contenido (corren dentro de las webs). El resto
// solo desde las páginas de la extensión (ventanita, opciones, página bloqueada).
const FROM_PAGES = new Set(['click', 'openPopup', 'allowPopups', 'sla', 'addFilter', 'delFilter', 'sponsor']);
const EXT_URL = chrome.runtime.getURL('');
const fromPage = (sender) => !!sender.tab && !sender.url?.startsWith(EXT_URL);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const h = handlers[msg?.type];
  if (!h) return false;
  if (!FROM_PAGES.has(msg.type) && !(sender.id === chrome.runtime.id && sender.url?.startsWith(EXT_URL))) return false;
  Promise.resolve().then(() => h(msg, sender)).then((r) => reply(r ?? null), (e) => reply({ error: e.message }));
  return true;
});

// Para depurar desde la consola del service worker (y para dev/run-tests.js).
globalThis.turboblock = { apply, getSettings, saveSettings, getMeta, runUpdate: updater.runUpdate, collectStats: stats.collect, reload, copies, sponsor, cleanLink };
