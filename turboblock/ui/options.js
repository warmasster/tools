import { CATEGORIES, getSettings, saveSettings, withoutAllow } from '../lib/settings.js';
import { fmtNum, timeLeft, cuantos, normalizeHost, showHost } from '../lib/util.js';
import { compileUserFilters, filterLines } from '../lib/userfilters.js';
import { backup, readBackup, contents, restore, undo } from '../lib/backup.js';
import { CAT_INFO, esc, svg, countUp, lastDays, sumCounts, fmtBytes, listsState, stayConnected } from './common.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
stayConnected();

const ICONS = {
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
  pen: CAT_INFO.user.icon,
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  save: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  popups: CAT_INFO.popups.icon,
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  belloff: CAT_INFO.annoyances.icon,
  skip: '<path d="M5 5v14l9-7z"/><path d="M18 5v14"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
};
for (const el of document.querySelectorAll('[data-ico]')) el.insertAdjacentHTML('afterbegin', svg(ICONS[el.dataset.ico] || ''));

let s = await getSettings();
const version = chrome.runtime.getManifest().version;
$('ver').textContent = 'versión ' + version;
$('ver2').textContent = version;

function toast(msg, kind = 'ok', action = null) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast ' + kind;
  t.hidden = false;
  clearTimeout(toast.timer);
  if (action) {
    const b = Object.assign(document.createElement('button'), { className: 'copy-undo', textContent: action.text });
    b.onclick = () => { t.hidden = true; action.run(); };
    t.append(' ', b);
  }
  toast.timer = setTimeout(() => { t.hidden = true; }, action ? 7000 : kind === 'err' ? 5000 : 2600);
}

// Si algo falla y nadie lo ha contado, se cuenta: ningún botón se queda callado.
addEventListener('unhandledrejection', (e) => toast('No se ha podido: ' + (e.reason?.message || e.reason), 'err'));

// ---------- navegación ----------
function route() {
  const id = (location.hash || '#panel').slice(1);
  const page = $('p-' + id) ? id : 'panel';
  for (const p of document.querySelectorAll('.page')) p.classList.toggle('on', p.id === 'p-' + page);
  for (const a of document.querySelectorAll('nav a')) a.classList.toggle('on', a.getAttribute('href') === '#' + page);
  if (page === 'panel') renderPanel();
  if (page === 'copia') renderCopies();
}
addEventListener('hashchange', route);
let resizeT = 0;
addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (location.hash === '#panel' || !location.hash) renderPanel(); }, 150); });

function renderSide() {
  $('side-state').classList.toggle('off', !s.enabled);
  $('side-state').querySelector('span').textContent = s.enabled ? 'Protección activada' : 'Desactivado';
  $('enabled').checked = s.enabled;
}
$('enabled').onchange = async () => { s = await saveSettings({ enabled: $('enabled').checked }); renderSide(); };

// ---------- panel ----------
let overview = null;
async function renderPanel() {
  overview = await send({ type: 'overview' });
  if (!overview?.meta) return;
  const st = overview.stats;
  const total = sumCounts(st.total);
  const days = lastDays(st.days, 30);
  const today = sumCounts(days[days.length - 1].counts);
  const yesterday = sumCounts(days[days.length - 2].counts);
  countUp($('k-total'), total, fmtNum);
  countUp($('k-today'), today, fmtNum);
  countUp($('k-popups'), st.total.popups || 0, fmtNum);
  $('k-saved').textContent = fmtBytes(total * st.kbPerBlock);
  $('k-since').textContent = st.total.since ? `desde el ${new Date(st.total.since).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'empieza a contar ahora';
  $('k-today-s').textContent = yesterday ? `ayer ${fmtNum(yesterday)}` : 'en las últimas horas';
  chart(days);

  const cats = Object.entries(st.total).filter(([k, v]) => k !== 'since' && v > 0).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...cats.map(([, v]) => v));
  $('by-cat').innerHTML = cats.length ? cats.map(([c, v]) => barRow(c, v, max)).join('') : '<p class="muted">Aún no hay datos: navega un poco.</p>';

  const rc = Object.entries(overview.meta.categories).filter(([c]) => overview.cats.includes(c)).map(([c, m]) => [c, m.network]).sort((a, b) => b[1] - a[1]);
  const rmax = Math.max(1, ...rc.map(([, v]) => v));
  $('rules-cat').innerHTML = rc.map(([c, v]) => barRow(c, v, rmax)).join('');
  const filters = Object.entries(overview.meta.categories).filter(([c]) => overview.cats.includes(c)).reduce((t, [, m]) => t + m.filters, 0);
  $('rules-note').textContent = `Salen de ${fmtNum(filters)} filtros de las listas, juntando los que se parecen.`;
  requestAnimationFrame(() => { for (const i of document.querySelectorAll('.track i')) i.style.width = i.dataset.w; });
}

function barRow(c, v, max) {
  const info = CAT_INFO[c] || { name: c, color: 'var(--dim)', icon: '' };
  return `<div class="bar-row" style="--c:${info.color}"><span class="cic">${svg(info.icon)}</span><span>${esc(info.name)}</span><b>${fmtNum(v)}</b>
    <div class="track"><i data-w="${Math.max(2, (v / max) * 100)}%"></i></div></div>`;
}

const ORDER = ['ads', 'privacy', 'malware', 'cookies', 'annoyances', 'popups', 'user'];
function chart(days) {
  const W = Math.max(320, $('chart').clientWidth || 900), H = 210, padL = 40, padB = 22, top = 8;
  const cw = (W - padL) / days.length;
  const totals = days.map((d) => sumCounts(d.counts));
  const max = niceMax(Math.max(4, ...totals));
  const y = (v) => top + (H - padB - top) * (1 - v / max);
  let out = '<g class="grid">';
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    out += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${padL - 8}" y="${y(v) + 3.5}" text-anchor="end">${short(v)}</text>`;
  }
  out += '</g>';
  days.forEach((d, i) => {
    const x = padL + i * cw + cw * 0.18, w = cw * 0.64;
    let acc = 0;
    out += `<g class="col" data-i="${i}"><rect x="${padL + i * cw}" y="0" width="${cw}" height="${H}" fill="transparent"/>`;
    for (const c of ORDER) {
      const v = d.counts[c] || 0;
      if (!v) continue;
      const y1 = y(acc + v), y0 = y(acc);
      out += `<rect class="bar" x="${x}" y="${y1}" width="${w}" height="${Math.max(0.5, y0 - y1)}" rx="1" fill="${CAT_INFO[c].color}"/>`;
      acc += v;
    }
    if (!acc) out += `<rect x="${x}" y="${y(0) - 1.5}" width="${w}" height="1.5" rx="1" fill="color-mix(in srgb, var(--velo) 8%, transparent)"/>`;
    if (i % 5 === 4 || i === days.length - 1) out += `<text class="xl" x="${x + w / 2}" y="${H - 5}" text-anchor="middle">${d.date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</text>`;
    out += '</g>';
  });
  $('chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${out}</svg>`;
  $('chart-legend').innerHTML = ORDER.filter((c) => days.some((d) => d.counts[c])).map((c) => `<span style="--c:${CAT_INFO[c].color}"><i></i>${CAT_INFO[c].name}</span>`).join('');

  let tip = null;
  $('chart').onmousemove = (e) => {
    const g = e.target.closest('.col');
    if (!g) { tip?.remove(); tip = null; return; }
    const d = days[+g.dataset.i];
    tip ||= Object.assign(document.createElement('div'), { className: 'tip' });
    if (!tip.isConnected) $('chart').appendChild(tip);
    const rows = ORDER.filter((c) => d.counts[c]).map((c) => `<div style="--c:${CAT_INFO[c].color}"><i></i>${CAT_INFO[c].name}<em>${fmtNum(d.counts[c])}</em></div>`).join('');
    tip.innerHTML = `<b>${d.date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}</b>${rows || '<div>Nada bloqueado</div>'}`;
    const r = $('chart').getBoundingClientRect();
    tip.style.left = Math.min(Math.max(e.clientX - r.left, 80), r.width - 80) + 'px';
    tip.style.top = (e.clientY - r.top - 12) + 'px';
  };
  $('chart').onmouseleave = () => { tip?.remove(); tip = null; };
}
function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
const short = (v) => (v >= 1e6 ? (v / 1e6).toFixed(1).replace('.0', '') + ' M' : v >= 1000 ? (v / 1000).toFixed(v >= 1e4 ? 0 : 1).replace('.0', '') + ' k' : String(Math.round(v)));

// ---------- protección ----------
function renderProtection() {
  $('cats').innerHTML = '';
  for (const c of CATEGORIES) {
    const info = CAT_INFO[c.id];
    const l = document.createElement('label');
    l.className = 'opt';
    l.innerHTML = `<span class="cic" style="--c:${info.color}">${svg(info.icon)}</span><div><b>${esc(c.name)}</b><small>${esc(c.hint)}</small></div>
      <span class="meta"></span><span class="switch"><input type="checkbox"><span></span></span>`;
    const input = l.querySelector('input');
    input.dataset.cat = c.id;
    const m = overview?.meta?.categories?.[c.id];
    if (m) l.querySelector('.meta').textContent = `${fmtNum(m.network)} reglas`;
    input.onchange = async () => {
      s = await saveSettings({ cats: { [c.id]: input.checked } });
      syncProtection();
      toast(input.checked ? `${c.name}: activado` : `${c.name}: desactivado`);
    };
    $('cats').appendChild(l);
  }
  const bind = (id, key, msgOn, msgOff) => {
    $(id).dataset.key = key;
    $(id).onchange = async () => { s = await saveSettings({ [key]: $(id).checked }); toast($(id).checked ? msgOn : msgOff); syncProtection(); };
  };
  bind('popups', 'popups', 'Ventanas emergentes: se bloquean', 'Ventanas emergentes: permitidas');
  bind('strict', 'strictPopups', 'Modo estricto activado', 'Solo las ventanas de las listas');
  bind('toasts', 'toasts', 'Se avisará en la página', 'Sin avisos en la página');
  bind('nonotif', 'noNotifications', 'Las webs ya no pueden pedir notificaciones', 'Las webs pueden volver a pedir notificaciones');
  bind('sponsor', 'sponsor', 'Se saltarán los patrocinios de YouTube', 'Los patrocinios se verán enteros');
  bind('auto', 'autoUpdate', 'Las listas se actualizarán solas', 'Actualización automática desactivada');
  bind('autocopy', 'autoCopy', 'Se guardarán copias solas en este PC', 'Ya no se guardan copias solas');
  syncProtection();
}
/** Pone los interruptores como están los ajustes, también si han cambiado desde la ventanita. */
function syncProtection() {
  for (const i of document.querySelectorAll('#cats input')) {
    i.checked = !!s.cats[i.dataset.cat];
    i.closest('.opt').classList.toggle('dis', !i.checked);
  }
  for (const i of document.querySelectorAll('input[data-key]')) i.checked = !!s[i.dataset.key];
  for (const id of ['strict', 'toasts']) {
    $(id).disabled = !s.popups;
    const o = $(id).closest('.opt');
    o.classList.toggle('dis', !s.popups);
    o.title = s.popups ? '' : 'Activa antes «Bloquear ventanas emergentes»';
  }
}

/** Los atajos que tiene puestos Chrome de verdad: puede no haber dado la tecla, o haberla cambiado tú. */
async function renderKeys() {
  const what = { 'toggle-site': 'apagar o encender en la web que estás viendo', 'pick-element': 'ocultar algo de la página' };
  const all = await chrome.commands.getAll();
  $('keys').innerHTML = Object.entries(what).map(([id, text]) => {
    const k = all.find((c) => c.name === id)?.shortcut || '';
    const keys = k.split('+').filter(Boolean).map((x) => `<kbd>${esc({ Shift: 'Mayús', Up: '↑', Down: '↓' }[x] || x)}</kbd>`).join(' + ');
    return `<dt>${keys || 'Sin tecla'}</dt><dd>${text}</dd>`;
  }).join('');
}
addEventListener('focus', () => { renderKeys().catch(() => {}); });
$('sponsor-web').onclick = (e) => { e.preventDefault(); chrome.tabs.create({ url: e.target.href }); };
$('shortcuts').onclick = (e) => { e.preventDefault(); chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }); };

// ---------- webs ----------
const PART_NAME = { ocultar: 'no se esconde nada', rastreadores: 'pasan los rastreadores' };
/** Una lista de webs con su ✕. items: [{ host, note }]. */
function hostRows(ul, items, remove) {
  ul.innerHTML = items.length ? '' : '<li class="empty">Ninguna</li>';
  for (const { host: h, note } of items) {
    const li = document.createElement('li');
    li.innerHTML = `<img alt="" src="/_favicon/?pageUrl=${encodeURIComponent('https://' + h)}&size=32"><span title="${esc(h)}">${esc(showHost(h))}</span><small>${esc(note || '')}</small><button title="Quitar" aria-label="Quitar ${esc(showHost(h))}">✕</button>`;
    li.querySelector('button').onclick = async () => {
      s = await saveSettings((now) => remove(now, h));
      renderWebs();
      toast(`${showHost(h)} quitada`);
    };
    ul.appendChild(li);
  }
}
function renderWebs() {
  const plain = (key) => [s[key].map((host) => ({ host })), (now, h) => ({ [key]: now[key].filter((x) => x !== h) })];
  hostRows($('allow-list'), s.allow.map((host) => ({ host, note: s.allowUntil[host] ? `vuelve en ${timeLeft(s.allowUntil[host])}` : '' })), (now, h) => withoutAllow(now, [h]));
  hostRows($('pop-list'), ...plain('popupAllow'));
  hostRows($('off-list'), Object.entries(s.siteOff).filter(([, l]) => l.length).map(([host, l]) => ({ host, note: l.map((p) => PART_NAME[p]).join(' · ') })),
    (now, h) => ({ siteOff: Object.fromEntries(Object.entries(now.siteOff).filter(([x]) => x !== h)) }));
  hostRows($('enter-list'), ...plain('enterAnyway'));
  $('off-card').hidden = !Object.values(s.siteOff).some((l) => l.length);
  $('enter-card').hidden = !s.enterAnyway.length;
}
function bindAdd(inputId, btnId, key) {
  const add = async () => {
    const words = $(inputId).value.split(/[\s,;]+/).filter(Boolean);
    const hosts = [...new Set(words.map(normalizeHost).filter(Boolean))];
    const bad = words.filter((w) => !normalizeHost(w));
    if (!hosts.length) { toast('Escribe un dominio, por ejemplo ejemplo.com', 'err'); return; }
    s = await saveSettings((now) => ({ [key]: [...new Set([...now[key], ...hosts])].sort() }));
    $(inputId).value = bad.join(' '); // las que no valen se quedan, para corregirlas
    renderWebs();
    const ok = hosts.length === 1 ? `${showHost(hosts[0])} añadida` : `${hosts.length} webs añadidas`;
    toast(bad.length ? `${ok}. No ${bad.length === 1 ? 'vale' : 'valen'}: ${bad.join(', ')}` : ok, bad.length ? 'err' : 'ok');
  };
  $(btnId).onclick = add;
  $(inputId).onkeydown = (e) => { if (e.key === 'Enter') add(); };
}
bindAdd('allow-in', 'allow-add', 'allow');
bindAdd('pop-in', 'pop-add', 'popupAllow');

// ---------- mis filtros ----------
// Este texto y lo que se guarda desde las webs («Ocultar elemento») cambian por su cuenta:
// se junta línea a línea, comparando los dos con el último texto que tenían en común.
let common = ''; // ese último texto
let leaving = false; // se recarga la extensión, con el borrador ya guardado
const dirty = () => $('filters').value !== common;

function merge(base, theirs, mine) {
  if (theirs === base) return mine;
  const lines = (x) => x.split(/\r?\n/);
  const inBase = new Set(lines(base)), inTheirs = new Set(lines(theirs)), out = lines(mine).filter((l) => !l.trim() || !inBase.has(l) || inTheirs.has(l));
  const has = new Set(out), added = lines(theirs).filter((l) => l.trim() && !inBase.has(l) && !has.has(l));
  return added.length ? [out.join('\n').trimEnd(), ...added].filter(Boolean).join('\n') : out.join('\n');
}
/** Cambia el texto sin mover el cursor de quien está escribiendo. */
function setEditor(text) {
  const t = $('filters');
  if (t.value !== text) {
    const { selectionStart: a, selectionEnd: b } = t;
    t.value = text;
    t.setSelectionRange(a, b);
  }
  paintEditor();
}
function paintEditor() {
  $('filters-count').textContent = cuantos(filterLines($('filters').value).length, 'filtro');
  $('dirty').hidden = $('undo-filters').hidden = !dirty();
}
/** Han cambiado los filtros guardados. */
function syncEditor() {
  const mine = dirty() ? merge(common, s.userFilters, $('filters').value) : s.userFilters;
  common = s.userFilters;
  setEditor(mine);
}
/** Lo que se quede sin aplicar se guarda aparte: cerrar la pestaña no lo pierde. */
let draftTimer = 0;
async function saveDraft() {
  clearTimeout(draftTimer);
  if (dirty()) await chrome.storage.local.set({ draft: { text: $('filters').value, base: common } });
  else await chrome.storage.local.remove('draft');
}
async function openEditor() {
  common = s.userFilters;
  const { draft } = await chrome.storage.local.get('draft');
  setEditor(typeof draft?.text === 'string' ? merge(String(draft.base ?? ''), common, draft.text) : common);
}
$('filters').oninput = () => { paintEditor(); clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 300); };
$('undo-filters').onclick = async () => {
  const mine = $('filters').value;
  setEditor(common);
  await saveDraft();
  toast('Cambios descartados', 'ok', { text: 'Deshacer', run: () => { setEditor(mine); saveDraft(); } });
};
addEventListener('beforeunload', (e) => { if (dirty() && !leaving) e.preventDefault(); });
$('filters').onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); if (!e.repeat) saveFilters(); }
};
$('save-filters').onclick = () => saveFilters();

async function saveFilters() {
  const mine = $('filters').value;
  s = await saveSettings((now) => ({ userFilters: merge(common, now.userFilters, mine) }));
  // Lo que se haya tecleado mientras tanto sigue ahí, sin aplicar.
  const later = $('filters').value;
  common = s.userFilters;
  setEditor(later === mine ? common : later);
  await saveDraft();
  const r = await send({ type: 'reapply' });
  const bad = await renderErrors();
  const n = filterLines(s.userFilters).length;
  if (r?.error) toast('No se han podido aplicar: ' + r.error, 'err');
  else if (bad) toast(bad >= n ? 'No se ha aplicado nada: mira debajo qué está mal' : `Aplicados ${n - bad} de ${n}: mira debajo ${bad === 1 ? 'el que no vale' : 'los que no valen'}`, 'err');
  else toast('Filtros aplicados');
}

/** Si un selector está mal escrito solo lo sabe una página: el programa de fondo no puede mirarlo. */
function badSelectors() {
  const probe = document.createDocumentFragment();
  return compileUserFilters(s.userFilters).css.filter(({ sel }) => {
    // «div:has(span:has-text(…» se queda a medias al quitarle lo especial: no se juzga.
    if (!sel.trim() || sel.split('(').length !== sel.split(')').length) return false;
    try { probe.querySelector(sel.replace(/[\s>+~]+$/, '')); return false; } catch { return true; }
  }).map(({ line, text }) => ({ line, text, why: 'Lo de detrás de ## no está bien escrito' }));
}
/** Enseña los errores y devuelve cuántas líneas no valen. */
async function renderErrors() {
  const { status } = await chrome.storage.local.get('status');
  const all = [...(status?.userErrors || []), ...badSelectors()].sort((a, b) => a.line - b.line);
  $('errors').innerHTML = '';
  for (const e of all) {
    const d = document.createElement('div');
    d.textContent = `Línea ${e.line}: ${e.why}${e.text ? ' — ' + e.text : ''}`;
    $('errors').appendChild(d);
  }
  return new Set(all.map((e) => e.line)).size;
}

// ---------- listas ----------
/** Cada lista escribe su versión a su manera («202612302154», «Mon, 28 Dec 2026…»): casi siempre es un día. */
function listDay(version) {
  const d = /20\d\d/.test(version) ? new Date(version.replace(/^(\d{4})(\d\d)(\d\d)\d*$/, '$1-$2-$3T12:00')) : NaN;
  return Number.isNaN(+d) ? version || '—' : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
}
async function renderLists() {
  const o = overview || await send({ type: 'overview' });
  if (!o?.meta) return;
  const l = listsState(o);
  $('update-state').textContent = l.text + (l.text.endsWith('…') ? '' : '.') + (l.more ? ' ' + l.more : '');
  $('update-state').classList.toggle('warn', !!l.warn);
  $('pending').hidden = !o.updateState?.pending;
  $('lists').innerHTML = o.meta.lists.map((l) => {
    const info = CAT_INFO[l.category] || { name: l.category, color: 'var(--dim)' };
    return `<tr><td>${esc(l.title)}</td><td><span class="tag" style="--c:${info.color}"><i></i>${esc(info.name)}</span></td><td title="${esc(l.version || '')}">${esc(listDay(l.version || ''))}</td></tr>`;
  }).join('');
}
$('update').onclick = async () => {
  $('update').disabled = true;
  $('update-state').textContent = 'Buscando listas nuevas…';
  const r = await send({ type: 'update', force: true });
  $('update').disabled = false;
  overview = null;
  await renderLists();
  if (r?.pending) toast('Hay listas nuevas');
  else if (r?.native && r.stale) toast('No se han podido mirar todas: ' + r.why, 'err');
  else if (r?.native && !r.error) toast('Las listas ya estaban al día');
  else toast(r?.error || 'No se pudo actualizar', 'err');
};
$('pending-go').onclick = async () => {
  await saveDraft();
  leaving = true;
  await send({ type: 'reloadNow', hash: '#listas' }).catch(() => {}); // no contesta: se recarga
};

// ---------- copia de seguridad ----------
$('export').onclick = async () => {
  const blob = new Blob([JSON.stringify(await backup(), null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `turboblock-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Copia guardada');
};

const says = (c) => `${cuantos(c.webs, 'web')} y ${cuantos(c.filters, 'filtro')}`;
function when(date) {
  const d = new Date(date);
  if (Number.isNaN(+d)) return 'de fecha desconocida';
  const day = (x) => new Date(x).setHours(0, 0, 0, 0), ago = Math.round((day(Date.now()) - day(d)) / 864e5);
  const time = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
  return ago === 0 ? `Hoy ${time}` : ago === 1 ? `Ayer ${time}` : d.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', ...(ago > 300 && { year: 'numeric' }) }) + ' ' + time;
}

/** Recupera una copia: se comprueba entera, se pregunta y se puede deshacer. */
async function recover(read) {
  try {
    const b = readBackup(await read());
    const now = contents(await getSettings());
    const theirs = b.settings ? `por lo de la copia (${says(contents(b.settings))})` : 'solo en las estadísticas: esta copia no lleva ajustes';
    if (!confirm(`Se cambiará lo que tienes ahora (${says(now)}) ${theirs}. ¿Seguir?`)) return;
    const before = await restore(b);
    await reset();
    $('copy-msg').textContent = `Recuperada la copia del ${new Date(b.saved).toLocaleString('es-ES')}. `;
    const back = Object.assign(document.createElement('button'), { className: 'copy-undo', textContent: 'Deshacer' });
    back.onclick = async () => {
      await undo(before);
      await reset();
      $('copy-msg').textContent = 'Todo está como antes de recuperar la copia.';
    };
    $('copy-msg').append(back);
    toast('Copia recuperada');
  } catch (err) {
    toast('No se pudo leer: ' + err.message, 'err');
  }
}
/** Han cambiado todos los ajustes a la vez. */
async function reset() {
  s = await getSettings();
  overview = await send({ type: 'overview' });
  await chrome.storage.local.remove('draft');
  await initAll();
}
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) recover(() => f.text());
};
// Soltar un archivo fuera de sitio haría que Chrome lo abriera y se fuera de aquí.
const overDrop = (e) => e.dataTransfer?.types.includes('Files') && $('p-copia').classList.contains('on');
addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = overDrop(e) ? 'copy' : 'none';
  $('drop').classList.toggle('over', overDrop(e));
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  $('drop').classList.remove('over');
  const f = e.dataTransfer.files[0];
  if (f && overDrop(e)) recover(() => f.text());
});

// Las que guarda TurboBLOCK.exe.
const FEW = 4;
async function renderCopies(all = false) {
  const { copies = [], dir, error } = await send({ type: 'copies' }).catch((e) => ({ error: e.message }));
  const ul = $('copies');
  ul.innerHTML = '';
  for (const c of all ? copies : copies.slice(0, FEW)) {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><button class="btn">Recuperar</button>';
    li.querySelector('span').textContent = `${when(c.saved)} · ${cuantos(c.webs, 'web')}, ${cuantos(c.filters, 'filtro')}`;
    li.querySelector('button').onclick = () => recover(async () => {
      const text = await send({ type: 'copyRead', name: c.name });
      if (typeof text !== 'string') throw new Error(text?.error || 'no contesta');
      return text;
    });
    ul.append(li);
  }
  if (!all && copies.length > FEW) {
    const li = document.createElement('li');
    li.innerHTML = `<span></span><button class="btn">Ver las ${copies.length}</button>`;
    li.querySelector('button').onclick = () => renderCopies(true);
    ul.append(li);
  }
  $('copies-dir').textContent = error ? `${error}.` : copies.length ? `Están en ${dir}` : s.autoCopy ? 'Aún no hay ninguna: la primera se guarda un minuto después de cambiar algo.' : '';
}
$('reset-stats').onclick = async () => {
  if (!confirm('¿Poner a cero todas las estadísticas?')) return;
  await chrome.storage.local.remove(['statsDays', 'statsTotal']);
  toast('Estadísticas a cero');
  renderPanel();
};

// ---------- inicio ----------
async function initAll() {
  renderSide();
  renderProtection();
  renderWebs();
  await openEditor();
  renderErrors();
  renderLists();
}
chrome.storage.onChanged.addListener(async (ch, area) => {
  if (area !== 'local') return;
  if (ch.settings) {
    s = await getSettings();
    renderSide();
    syncProtection();
    renderWebs();
    if (s.userFilters !== common) syncEditor();
  }
  if (ch.updateState) { overview = null; renderLists(); }
});
overview = await send({ type: 'overview' });
await initAll();
renderKeys();
route();
