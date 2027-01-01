import { CATEGORIES, getSettings, saveSettings } from '../lib/settings.js';
import { fmtNum, cuantos, timeLeft, hostOf, showHost } from '../lib/util.js';
import { isBlock } from '../lib/stats.js';
import { readBackup, restore } from '../lib/backup.js';
import { CAT_INFO, KIND, esc, svg, donut, countUp, lastDays, sumCounts, fmtBytes, listsState, stayConnected } from './common.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);

/** Algo que ha fallado se dice abajo, donde siempre están las listas. */
function say(error) {
  $('lists').textContent = error;
  $('lists').title = error;
  $('lists').classList.add('err');
}
/** Una orden que puede fallar. Devuelve la respuesta, o null si no ha salido (y ya lo ha dicho). */
async function orden(msg) {
  let r;
  try { r = await send(msg); } catch (e) { r = { error: e.message }; }
  if (r?.error) { say(r.error); return null; }
  return r ?? {};
}

stayConnected();
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
let s = await getSettings();
let info = null;

// ---------- qué se bloquea ----------
async function renderCats() {
  const { status } = await chrome.storage.local.get('status');
  const left = new Set((status?.left || []).filter((c) => s.cats[c]));
  // Se repinta al aplicarse un cambio: quien va con el teclado sigue en el mismo interruptor.
  const at = [...$('cats').querySelectorAll('input')].indexOf(document.activeElement);
  $('cats').innerHTML = '';
  for (const c of CATEGORIES) {
    const i = CAT_INFO[c.id];
    const row = document.createElement('div');
    row.className = 'row';
    row.title = c.hint;
    row.innerHTML = `<span class="cic" style="--c:${i.color}">${svg(i.icon)}</span>
      <div class="row-txt"><span></span><small></small></div>
      <label class="switch"><input type="checkbox"><span></span></label>`;
    row.querySelector('.row-txt span').textContent = c.name;
    if (left.has(c.id)) {
      // Activada, pero Chrome no la ha dejado entrar: no caben más reglas.
      row.classList.add('nofit');
      row.title = 'No cabe: Chrome no deja más reglas. Desactiva otra categoría (Molestias o Avisos de cookies) para que entre.';
      row.querySelector('small').textContent = 'No cabe: desactiva otra para que entre';
    }
    const input = row.querySelector('input');
    input.checked = !!s.cats[c.id];
    row.classList.toggle('dis', !input.checked);
    input.setAttribute('aria-label', c.name);
    input.onchange = async () => {
      row.classList.toggle('dis', !input.checked);
      s = await saveSettings({ cats: { [c.id]: input.checked } });
      renderGroup(left.size);
      needsReload();
    };
    $('cats').appendChild(row);
  }
  if (at >= 0) $('cats').querySelectorAll('input')[at].focus({ preventScroll: true });
  $('popups-ic').innerHTML = svg(CAT_INFO.popups.icon);
  renderGroup(left.size);
}
function renderGroup(noFit) {
  const on = CATEGORIES.filter((c) => s.cats[c.id]).length + (s.popups ? 1 : 0), all = CATEGORIES.length + 1;
  $('group-txt').textContent = noFit ? 'algo no cabe' : on === all ? 'todo' : `${on} de ${all}`;
  $('group').classList.toggle('warn', !!noFit);
}

function renderState() {
  document.body.classList.toggle('off', !s.enabled);
  $('enabled').checked = s.enabled;
  $('state').querySelector('span').textContent = s.enabled ? 'Protección activada' : 'Desactivado en todas las webs';
  $('popups').checked = s.popups;
  $('popups-row').classList.toggle('dis', !s.popups);
}

/** Lo que se cambia aquí no se nota en la página que ya está abierta. */
function needsReload() { if (info?.web) $('stale').hidden = false; }

// ---------- web actual ----------
async function renderSite() {
  if (!tab?.id) return;
  const r = await send({ type: 'tabInfo', tabId: tab.id }).catch((e) => ({ error: e.message }));
  if (!r || r.error) return;
  info = r;
  if (!info.web) {
    $('host').textContent = 'Página del navegador';
    $('fav').hidden = true;
    for (const id of ['site-on', 'pick', 'who']) $(id).disabled = true;
    $('links').hidden = true;
    $('count').textContent = '—';
    $('count-cap').textContent = 'aquí no hay nada que bloquear';
    $('ring').innerHTML = donut([]);
    return;
  }
  const on = !info.allowed && s.enabled;
  $('host').textContent = showHost(info.host.replace(/^www\./, ''));
  $('host').title = info.host;
  $('fav').src = `/_favicon/?pageUrl=${encodeURIComponent(info.url)}&size=32`;
  $('site-state').hidden = false;
  $('site-state').textContent = on ? 'Protegida' : info.allowed ? 'En pausa' : 'Apagado';
  $('site-state').classList.toggle('on', on);
  $('site-on-txt').textContent = info.allowed ? 'Volver a activar aquí' : 'Apagar en esta web';
  $('site-on').classList.toggle('back', info.allowed);
  $('site-on').disabled = !s.enabled;
  $('site').classList.toggle('paused', !on);

  // La pausa: cuánto dura.
  $('pause').hidden = !info.allowed || !s.enabled;
  const how = !info.until ? 'always' : info.until - Date.now() > 3600e3 + 30e3 ? 'today' : 'hour';
  for (const b of $('pause-for').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.how === how));
  $('pause-left').textContent = info.until ? `Vuelve sola dentro de ${timeLeft(info.until)}.` : 'Hasta que la vuelvas a activar.';

  // Cuánto se ha bloqueado.
  const parts = Object.entries(info.byCat).filter(([, n]) => n > 0);
  if (info.popups) parts.push(['popups', info.popups]);
  parts.sort((a, b) => b[1] - a[1]);
  const total = info.total + info.popups;
  if (info.unknown) {
    $('count').textContent = '—';
    $('count-cap').textContent = 'Chrome no da la cuenta ahora: prueba en unos minutos';
  } else {
    countUp($('count'), total, fmtNum);
    $('count-cap').textContent = info.allowed ? 'TurboBLOCK está en pausa aquí' : total === 1 ? 'bloqueado en esta página' : 'bloqueados en esta página';
  }
  $('ring').innerHTML = donut(parts, 72, 7);
  $('legend').innerHTML = parts.map(([c, n]) => `<span class="chip" style="--c:${CAT_INFO[c]?.color || 'var(--dim)'}"><i></i>${esc(CAT_INFO[c]?.name || c)} <b>${fmtNum(n)}</b></span>`).join('');
  // Chrome solo cuenta quién ha sido a las extensiones cargadas desde una carpeta.
  const canWatch = on && !!chrome.declarativeNetRequest.onRuleMatchedDebug;
  $('who').disabled = !canWatch;
  $('who-go').toggleAttribute('hidden', !canWatch); // un svg no tiene .hidden

  // Ventanas cerradas: por si se ha pasado el aviso.
  $('closed').hidden = !info.lastPopup || !on;
  $('closed-txt').textContent = `Ventanas cerradas: ${info.popups}`;
  $('closed-open').title = info.lastPopup?.url || '';

  $('pick').disabled = !on;
  $('pick').title = on ? 'Elegir algo de la página y que no vuelva a salir' : 'Con TurboBLOCK apagado aquí, lo que ocultes volvería a salir';
  $('links').hidden = !on && !info.trying;
  const off = info.off.length + (info.popupsAllowed ? 1 : 0);
  $('fix').textContent = off && !info.trying ? `Partes apagadas aquí: ${off}` : 'Esta web se ve mal';
  if (on) renderHiddenLink();
}

// ---------- estadísticas y listas ----------
async function renderOverview() {
  const o = await send({ type: 'overview' }).catch(() => null);
  if (!o?.meta) return;
  const st = o.stats;
  const days = lastDays(st.days, 14);
  const todayN = sumCounts(days[days.length - 1].counts);
  const totalN = sumCounts(st.total);
  countUp($('st-today'), todayN, fmtNum);
  countUp($('st-total'), totalN, fmtNum);
  $('st-saved').textContent = fmtBytes(totalN * st.kbPerBlock);
  const vals = days.map((d) => sumCounts(d.counts));
  const max = Math.max(1, ...vals);
  const w = 100 / vals.length;
  $('spark').innerHTML = vals.map((v, i) => {
    const h = Math.max(1.5, (v / max) * 26);
    return `<rect x="${i * w + w * 0.18}" y="${28 - h}" width="${w * 0.64}" height="${h}" rx="1" fill="var(--acento)" opacity="${i === vals.length - 1 ? 1 : 0.55}"><title>${days[i].date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}: ${fmtNum(v)}</title></rect>`;
  }).join('');

  const l = listsState(o);
  $('lists').textContent = l.text;
  $('lists').title = l.more;
  $('lists').classList.toggle('err', !!l.warn);
  // Una versión nueva que se ha puesto sola: se dice una vez.
  if (o.news) {
    $('state').querySelector('span').textContent = `Actualizado a la ${o.news}`;
    chrome.storage.local.remove('news');
  }
}

/** Una copia de antes en este PC, recién instalada la extensión. */
async function renderOffer() {
  const { offer } = await chrome.storage.local.get('offer');
  $('offer').hidden = !offer;
  if (offer) $('offer-txt').textContent = `En este PC hay una copia tuya: ${cuantos(offer.webs, 'web')} y ${cuantos(offer.filters, 'filtro')}`;
}
$('offer-no').onclick = async () => { await chrome.storage.local.remove('offer'); await chrome.storage.local.set({ offerNo: true }); renderOffer(); };
$('offer-yes').onclick = async () => {
  const { offer } = await chrome.storage.local.get('offer');
  const text = offer && await orden({ type: 'copyRead', name: offer.name });
  if (!text) return;
  try { await restore(readBackup(text)); } catch (e) { say('No se ha podido recuperar: ' + e.message); return; }
  await chrome.storage.local.remove('offer');
  s = await getSettings();
  renderOffer(); renderState(); renderCats(); renderSite(); renderOverview(); needsReload();
};

// ---------- pantallas de dentro ----------
let leave = null; // lo que hay que parar al salir
function view(title, text) {
  leave?.();
  leave = null;
  $('v-main').hidden = $('v-cats').hidden = true;
  $('v-sub').hidden = false;
  $('v-title').textContent = title;
  $('v-text').textContent = text;
  $('v-body').replaceChildren();
  $('back').focus({ preventScroll: true });
}
function home() {
  leave?.();
  leave = null;
  $('v-sub').hidden = true;
  $('v-main').hidden = false;
  renderSite();
}
$('back').onclick = home;
const button = (text, run, cls = '') => Object.assign(document.createElement('button'), { className: 'btn ' + cls, textContent: text, onclick: run });
const el = (cls, text = '') => Object.assign(document.createElement('div'), { className: cls, textContent: text });

$('group').onclick = () => { view('Qué se bloquea', 'En todas las webs.'); $('v-cats').hidden = false; };

// Qué se ha bloqueado aquí: solo mira mientras está abierto. Hay que recargar la página, y eso
// borraría un formulario a medias: se pide antes.
function askWho() {
  view('Qué se ha bloqueado aquí', 'Para verlo hay que recargar la página. Si estás rellenando algo, termina antes.');
  $('v-body').append(button('Recargar y mirar', showWho, 'primary wide'));
}
function showWho() {
  view('Qué se ha bloqueado aquí', 'Se va llenando mientras carga la página.');
  const found = new Map(); // web -> { cat, n }
  const site = info.site;
  const list = el('list');
  $('v-body').append(list);
  const empty = el('empty', 'Mirando…');
  list.append(empty);
  const late = setTimeout(() => { empty.textContent = 'De momento, nada: esta página no ha pedido nada que haya que bloquear.'; }, 6000);

  const paint = (host) => {
    const f = found.get(host);
    if (!f.row) {
      empty.remove();
      f.row = el('who-row');
      f.row.innerHTML = '<div class="who-txt"><b></b><small></small></div>';
      f.row.querySelector('b').textContent = f.row.querySelector('b').title = host;
      f.btn = button('Permitir aquí', () => allow(host), 'small');
      f.row.append(f.btn);
      list.append(f.row);
    }
    f.row.querySelector('small').textContent = `${KIND[f.cat] || 'Bloqueado'} · ${fmtNum(f.n)}`;
    f.row.style.setProperty('--c', CAT_INFO[f.cat]?.color || 'var(--dim)');
  };
  const allow = async (host) => {
    const f = found.get(host), line = `@@||${host}^$domain=${site}`;
    s = await saveSettings((x) => {
      const l = x.userFilters.split(/\r?\n/), has = l.some((y) => y.trim() === line);
      if (f.ok) return { userFilters: l.filter((y) => y.trim() !== line).join('\n') };
      return has ? {} : { userFilters: (x.userFilters.trim() ? x.userFilters.trimEnd() + '\n' : '') + line };
    });
    f.ok = !f.ok;
    f.btn.textContent = f.ok ? 'Permitida · Deshacer' : 'Permitir aquí';
    needsReload();
  };
  const seen = async ({ request, rule }) => {
    if (request.tabId !== tab.id || !(await isBlock(rule))) return;
    const host = hostOf(request.url);
    if (!host) return;
    const cat = rule.rulesetId === '_dynamic' ? 'user' : rule.rulesetId;
    const f = found.get(host) || { cat, n: 0 };
    f.n++;
    found.set(host, f);
    paint(host);
  };
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(seen);
  leave = () => { clearTimeout(late); chrome.declarativeNetRequest.onRuleMatchedDebug.removeListener(seen); };
  $('stale').hidden = true;
  chrome.tabs.reload(tab.id);
}

// Lo ocultado a mano en esta web.
async function renderHiddenLink() {
  const l = await send({ type: 'hidden', tabId: tab.id }).catch(() => []);
  const n = Array.isArray(l) ? l.length : 0;
  $('hidden').hidden = !n;
  $('hidden').textContent = n === 1 ? '1 oculto aquí' : `${n} ocultos aquí`;
  return n ? l : [];
}
async function showHidden() {
  view('Lo que has ocultado aquí', '«Señalar» lo enseña unos segundos en la página.');
  const l = await renderHiddenLink();
  if (!l.length) { home(); return; }
  for (const x of l) {
    const row = el('hid-row');
    const what = x.what || (x.n === 0 ? 'Algo que no está en esta página' : 'Algo de esta web');
    row.innerHTML = '<div class="who-txt"><b></b><small></small></div><div class="btns"></div>';
    row.querySelector('b').textContent = what;
    row.querySelector('b').title = x.line;
    row.querySelector('small').textContent = x.n > 1 ? cuantos(x.n, 'elemento') : '';
    const point = button('Señalar', () => orden({ type: 'pointHidden', tabId: tab.id, sel: x.sel }), 'small');
    point.disabled = x.n === 0;
    row.querySelector('.btns').append(point, button('Volver a mostrar', async (e) => {
      e.target.disabled = true;
      if (!(await orden({ type: 'showHidden', tabId: tab.id, line: x.line, sel: x.sel }))) { e.target.disabled = false; return; }
      s = await getSettings();
      row.remove();
      if (!$('v-body').querySelector('.hid-row')) home();
    }, 'small'));
    $('v-body').append(row);
  }
}

// Esta web se ve mal: de menos a más, hasta dar con lo que estorba.
const STEPS = [
  { part: 'ocultar', now: 'Ahora no se esconde nada en esta web.', name: 'Esconder anuncios y huecos' },
  { part: 'ventanas', now: 'Ahora la web puede abrir ventanas.', name: 'Cerrar ventanas emergentes' },
  { part: 'rastreadores', now: 'Ahora se dejan pasar los rastreadores.', name: 'Bloquear rastreadores' },
  { part: 'todo', now: 'Ahora TurboBLOCK está apagado del todo en esta web.' },
];
/** Si una parte ya está apagada en esta web, no hay nada que probar con ella. */
const isOff = (part) => (part === 'ventanas' ? info.popupsAllowed || !s.popups : part === 'rastreadores' ? info.off.includes(part) || !s.cats.privacy : info.off.includes(part));

function showFix() {
  const i = STEPS.findIndex((x) => x.part === info.trying);
  if (i >= 0) { showStep(i); return; }
  view('Esta web se ve mal', 'Se va apagando la protección poco a poco, solo aquí, hasta que la web funcione. Se recarga en cada prueba: si estás rellenando algo, termina antes.');
  $('v-body').append(button('Empezar', () => tryStep(0), 'primary wide'));
  const d = document.createElement('details');
  d.className = 'parts';
  d.innerHTML = '<summary>Elegir yo las partes</summary>';
  for (const x of STEPS.slice(0, 3)) {
    const row = document.createElement('label');
    row.className = 'row';
    row.innerHTML = '<div class="row-txt"><span></span></div><span class="switch"><input type="checkbox"><span></span></span>';
    row.querySelector('.row-txt span').textContent = x.name;
    const input = row.querySelector('input');
    input.dataset.part = x.part;
    input.checked = !(x.part === 'ventanas' ? info.popupsAllowed : info.off.includes(x.part));
    input.onchange = async () => {
      if (!(await orden({ type: 'sitePart', host: info.site, part: x.part, off: !input.checked }))) { input.checked = !input.checked; return; }
      s = await getSettings();
      needsReload();
    };
    d.append(row);
  }
  d.open = info.off.length > 0 || info.popupsAllowed;
  $('v-body').append(d);
}
/** Una orden que puede tardar un par de segundos: los botones se apagan para que se note que se ha pulsado. */
async function slow(msg) {
  const all = [...$('v-body').querySelectorAll('button')];
  for (const b of all) b.disabled = true;
  const r = await orden(msg);
  if (!r) for (const b of all) b.disabled = false;
  return r;
}
async function tryStep(i) {
  while (i < STEPS.length - 1 && isOff(STEPS[i].part)) i++;
  if (await slow({ type: 'tryFix', tabId: tab.id, part: STEPS[i].part })) showStep(i);
}
function showStep(i) {
  $('stale').hidden = true;
  view('Esta web se ve mal', `${STEPS[i].now} Mira la página: ¿ya va bien?`);
  const bar = el('steps');
  bar.setAttribute('aria-label', `Prueba ${i + 1} de ${STEPS.length}`);
  STEPS.forEach((_, j) => bar.append(el(j <= i ? 'on' : '')));
  const row = el('btns two');
  row.append(button('Sigue mal', async () => {
    if (i < STEPS.length - 1) { tryStep(i + 1); return; }
    if (!(await slow({ type: 'tryFix', tabId: tab.id, part: '' }))) return;
    view('No es cosa de TurboBLOCK', 'Con todo apagado se ve igual de mal, así que se ha dejado como estaba. Puede ser la propia web u otra extensión.');
    $('v-body').append(button('Vale', home, 'primary wide'));
  }), button('Ya va', async () => {
    if (!(await slow({ type: 'keepFix' }))) return;
    s = await getSettings();
    view('Arreglado', STEPS[i].part === 'todo' ? 'TurboBLOCK se queda apagado en esta web. Se cambia desde aquí cuando quieras.' : `En esta web ya no se va a ${STEPS[i].name.toLowerCase()}. Lo demás sigue igual.`);
    $('v-body').append(button('Vale', home, 'primary wide'));
  }, 'primary'));
  $('v-body').append(bar, row, button('Dejarlo como estaba', async () => { if (await slow({ type: 'tryFix', tabId: tab.id, part: '' })) home(); }, 'ghost wide'));
}

// ---------- acciones ----------
$('enabled').onchange = async (e) => { s = await saveSettings({ enabled: e.target.checked }); renderState(); needsReload(); setTimeout(renderSite, 350); };
$('popups').onchange = async (e) => { s = await saveSettings({ popups: e.target.checked }); renderState(); renderGroup(0); needsReload(); };
$('site-on').onclick = async () => {
  $('site-on').disabled = true;
  if (await orden({ type: 'toggleSite', tabId: tab.id })) $('stale').hidden = true;
  setTimeout(() => { $('site-on').disabled = false; renderSite(); }, 450);
};
$('pause-for').onclick = async (e) => {
  const how = e.target.dataset?.how;
  if (how && await orden({ type: 'pauseFor', host: info.host, how })) renderSite();
};
$('closed-open').onclick = async () => { if (await orden({ type: 'openPopup', url: info.lastPopup.url, tabId: tab.id })) window.close(); };
$('closed-allow').onclick = async () => {
  if (!(await orden({ type: 'allowPopups', host: info.host }))) return;
  s = await getSettings();
  $('closed-txt').textContent = 'Esta web ya puede abrir ventanas.';
  $('closed-allow').hidden = true;
};
$('pick').onclick = async () => { if (await orden({ type: 'pick', tabId: tab.id })) window.close(); };
$('reload').onclick = $('stale-go').onclick = () => { chrome.tabs.reload(tab.id); window.close(); };
$('who').onclick = askWho;
$('hidden').onclick = showHidden;
$('fix').onclick = showFix;
$('options').onclick = () => openOptions('');
$('stats').onclick = () => openOptions('#panel');
$('update').onclick = async () => {
  const b = $('update');
  b.disabled = true;
  b.classList.add('spin');
  $('lists').textContent = 'Buscando listas nuevas…';
  $('lists').classList.remove('err');
  const r = await send({ type: 'update', force: true }).catch((e) => ({ error: e.message }));
  b.disabled = false;
  b.classList.remove('spin');
  // Lo que haya pasado, también si ha ido mal, lo cuenta listsState; si no, no se ha llegado a mirar.
  if (r?.lastCheck) renderOverview(); else say(r?.error || 'No se ha podido buscar');
};

/** Las opciones, en la pestaña que ya estuviera abierta. */
async function openOptions(hash) {
  const [open] = await chrome.runtime.getContexts({ contextTypes: ['TAB'] }).then((l) => l.filter((c) => c.tabId >= 0 && /\/options\.html/.test(c.documentUrl || '')), () => []);
  if (open) {
    await chrome.tabs.update(open.tabId, { active: true, ...(hash && { url: chrome.runtime.getURL('options.html' + hash) }) });
    chrome.windows?.update(open.windowId, { focused: true }).catch(() => {});
  } else await chrome.tabs.create({ url: 'options.html' + hash });
  window.close();
}

let soon = 0;
chrome.storage.onChanged.addListener((ch) => {
  if (ch.updateState) { clearTimeout(soon); soon = setTimeout(() => { if (!$('update').disabled) renderOverview(); }, 60); }
  if (ch.status) renderCats();
});
renderState();
renderCats();
renderOffer();
renderOverview();
await renderSite();
if (info?.trying) showFix();
