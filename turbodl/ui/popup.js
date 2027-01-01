// La ventanita del icono: lo que está bajando ahora, y poco más. Lo demás, en el gestor.

import * as db from '../lib/db.js';
import { formatBytes, formatSpeed, formatEta, formatDuration, activeMsOf } from '../lib/util.js';
import { bindEnabledToggle, shortcutText } from './settings-form.js';
import {
  ACTIVE, BIG_LOSS, LIVE_TTL, orderOf, waitsNet, isOffline, canPause, canResume, inQueue, noResume, waitText,
  fileType, copyButton, metricsText, send, svg,
} from './common.js';
import { openMenu } from './menu.js';
import { mountLimit } from './limit.js';

const $ = (id) => document.getElementById(id);
const SHOWN = 3; // descargas a la vista
const live = new Map(); // id → último progreso (+ t)
let all = []; // todas las que están en curso
let items = []; // lo que se está mostrando: { rec, done, segs, missing, el }
let pulsado = null; // el botón que se acaba de pulsar: { id, n }
let enabled = true;

let avisoT;
function avisar(e) {
  $('aviso').textContent = String(e?.message || e || 'No se ha podido. Prueba otra vez.');
  $('aviso').hidden = false;
  clearTimeout(avisoT);
  avisoT = setTimeout(() => { $('aviso').hidden = true; }, 8000);
}

const openManager = async (where = '') => {
  try { await send('openManager', { where }); window.close(); } catch (e) { avisar(e); }
};
$('open-manager').addEventListener('click', () => openManager());
$('open-settings').addEventListener('click', () => openManager('ajustes'));
// Por si se acaba de instalar TurboDL.exe: que se vuelva a buscar.
chrome.runtime.sendMessage({ target: 'background', cmd: 'detectNative' }).catch(() => {});

// ================================================================= arriba: cómo va todo

const speedNow = () => {
  let total = 0;
  for (const [id, p] of live) if (Date.now() - p.t > LIVE_TTL) live.delete(id); else total += p.speed;
  return total;
};

function showState() {
  const on = all.filter((r) => ACTIVE.includes(r.status) && !inQueue(r)).length;
  const state = !enabled ? 'Apagado: ahora descarga Chrome' : on ? `Bajando ${on}${all.length > on ? ` de ${all.length}` : ''}` : all.length ? `${all.length} sin terminar` : 'Encendido';
  if ($('state-text').textContent !== state) $('state-text').textContent = state;
  document.body.classList.toggle('off', !enabled);
  $('now').hidden = !all.length;
  const speed = speedNow();
  $('speed').textContent = formatSpeed(speed);
  $('speed-cap').textContent = limit.label() || (speed ? '' : 'velocidad');
  const pause = all.some(canPause);
  $('all-btn').hidden = all.length < 2 || !(pause || all.some(canResumeNow));
  $('all-btn').textContent = pause ? 'Pausar todo' : 'Reanudar todo';
}
function canResumeNow(r) { return canResume(r) && r.errorKind !== 'expired'; } // las caducadas necesitan un enlace nuevo

const limit = mountLimit($('speed-btn'), $('limit'), { speed: speedNow, onChange: () => showState() });

$('all-btn').addEventListener('click', async () => {
  const b = $('all-btn');
  const pause = all.some(canPause);
  const safe = all.filter(canPause).filter((r) => !losesIt(r));
  b.disabled = true;
  try {
    if (!pause) await send('resumeMany', { ids: all.filter(canResumeNow).map((r) => r.id) });
    else {
      if (safe.length) await send('pauseMany', { ids: safe.map((r) => r.id) });
      if (safe.length < all.filter(canPause).length) avisar('Queda alguna que no se puede seguir a medias: si la pausas, empieza de cero.');
    }
  } catch (e) { avisar(e); }
  b.disabled = false;
});

// ================================================================= las descargas

const doneOf = (rec, segs) => {
  const p = live.get(rec.id);
  return Math.max((p && Date.now() - p.t < LIVE_TTL && p.bytesDone) || 0, segs?.bytesDone || 0);
};
const losesIt = (rec, segs = items.find((i) => i.rec.id === rec.id)?.segs) => noResume(rec) && rec.status === 'downloading' && doneOf(rec, segs) >= BIG_LOSS;

/** Orden desde un botón: si falla, se dice y el botón se puede volver a pulsar. */
async function orden(b, cmd, data) {
  // Al desactivarlo se pierde el foco: se apunta para ponerlo en el que salga en su sitio.
  pulsado = document.activeElement === b ? { id: data.id, n: [...b.closest('.dl').querySelectorAll('button')].indexOf(b) } : null;
  b.disabled = true;
  $('aviso').hidden = true;
  try { await send(cmd, data); } catch (e) { avisar(e); } finally { if (b.isConnected) { b.disabled = false; if (pulsado) b.focus(); } }
}

function iconButton(icon, title, onClick, cls = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `act ${cls}`;
  b.title = title;
  b.setAttribute('aria-label', title);
  b.innerHTML = svg(icon);
  b.addEventListener('click', (e) => {
    e.stopPropagation(); // la fila entera abre el gestor
    onClick(b);
  });
  return b;
}

/** Un botón que pierde lo bajado: se pone rojo, lo dice, y pide otro clic. */
function confirming(icon, title, warn, run, cls = '') {
  const b = iconButton(icon, title, () => {
    const text = warn();
    if (!text || (b.classList.contains('confirm') && Date.now() - b.armed > 350)) { run(b); return; }
    if (b.classList.contains('confirm')) return; // el segundo clic de un doble clic
    b.armed = Date.now();
    b.classList.add('confirm');
    b.title = text;
    b.setAttribute('aria-label', `${text}. Pulsa otra vez para seguir`);
    const meta = b.closest('.dl').querySelector('.dl-meta');
    meta.dataset.ask = text;
    meta.textContent = text;
    clearTimeout(b.t);
    b.t = setTimeout(() => {
      b.classList.remove('confirm');
      b.title = title;
      b.setAttribute('aria-label', title);
      delete meta.dataset.ask;
      const i = items.find((x) => x.el?.contains(b));
      if (i) fillRow(i);
    }, 4000);
  }, cls);
  return b;
}

/** Lo que se puede hacer con cada una, según cómo está. */
function actionButtons(item) {
  const { rec, done } = item; // el estado de ahora, en item.rec: la fila no se rehace si solo avanza
  const id = rec.id;
  const copy = copyButton(done ? rec.url : rec.originalUrl || rec.url, { cls: 'act second' });
  if (done) {
    if (item.missing) return [copy, iconButton('retry', 'Volver a bajar', (b) => orden(b, 'again', { id }), 'go')];
    const go = (fn) => async () => { try { await fn(); } catch (e) { avisar(e); } };
    return [copy,
      iconButton('open', 'Abrir', go(() => (rec.native ? send('openPath', { path: rec.path }) : chrome.downloads.open(rec.deliveryId)))),
      iconButton('folder', 'Mostrar en carpeta', go(() => (rec.native ? send('showPath', { path: rec.path }) : chrome.downloads.show(rec.deliveryId)))),
    ];
  }
  const out = [copy];
  const lost = () => { const n = doneOf(item.rec, item.segs); return n > 0 ? formatBytes(n) : ''; };
  if (canPause(rec)) out.push(confirming('pause', 'Pausar', () => (losesIt(item.rec, item.segs) ? 'Si la pausas, empieza de cero. ¿Pausar?' : ''), (b) => orden(b, 'pause', { id })));
  else if (rec.status === 'paused') out.push(iconButton('play', 'Reanudar', (b) => orden(b, 'resume', { id }), 'go'));
  else if (rec.status === 'error') {
    if (rec.errorKind === 'expired') out.push(iconButton('link', 'Poner enlace nuevo, en el gestor', () => openManager(), 'go'));
    else {
      out.push(iconButton('retry', 'Reintentar', (b) => orden(b, 'retry', { id }), 'go'));
      out.push(confirming('chrome', 'Descargar con Chrome', () => (lost() ? `Empieza de cero y se pierden ${lost()}. ¿Seguir?` : ''), (b) => orden(b, 'fallback', { id })));
    }
  }
  if (rec.status !== 'ready' && rec.status !== 'delivering') {
    out.push(confirming('x', 'Cancelar', () => (lost() ? `¿Cancelar y borrar ${lost()}?` : '¿Cancelar la descarga?'), (b) => orden(b, 'cancel', { id }), 'danger'));
  }
  return out;
}

function rowFor(item) {
  const { rec, done } = item;
  const el = document.createElement('div');
  el.className = 'dl';
  el.tabIndex = 0;
  el.dataset.id = `${done ? 'h' : 'd'}${rec.id}`;
  el.setAttribute('role', 'group');
  el.title = rec.filename;
  el.innerHTML = '<div class="dl-top"><span class="ft"></span><span class="dl-name"></span></div><div class="bar"><i></i></div><div class="dl-meta"></div>';
  el.querySelector('.ft').textContent = fileType(rec.filename);
  el.querySelector('.dl-name').textContent = rec.filename;
  el.querySelector('.dl-top').append(...actionButtons(item));
  el.addEventListener('click', () => openManager());
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === el) openManager(); });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const byKey = e.button !== 2;
    openMenu([...el.querySelectorAll('.dl-top button')].map((b) => ({
      label: b.getAttribute('aria-label').replace(' de descarga', ''), danger: b.classList.contains('danger'),
      icon: { Pausar: 'pause', Reanudar: 'play', Reintentar: 'retry', Abrir: 'open', Cancelar: 'x' }[b.title] || (b.title.startsWith('Copiar') ? 'copy' : b.title.startsWith('Poner') ? 'link' : b.title.startsWith('Mostrar') ? 'folder' : b.title.startsWith('Volver') ? 'retry' : 'chrome'),
      run: () => b.click(),
    })), byKey ? { from: el } : { x: e.clientX, y: e.clientY });
  });
  item.el = el;
  fillRow(item);
  return el;
}

function fillRow(item) {
  const { rec, done, el, segs } = item;
  const bar = el.querySelector('.bar i');
  const meta = el.querySelector('.dl-meta');
  const waits = !done && (waitsNet(rec) || isOffline(rec, live.get(rec.id)));
  el.classList.toggle('done', done);
  el.classList.toggle('missing', !!item.missing);
  el.classList.toggle('paused', !done && rec.status === 'paused');
  el.classList.toggle('error', !done && rec.status === 'error');
  let text;
  if (done) {
    text = item.missing ? 'Ya no está en su carpeta' : `✓ ${metricsText(rec) || formatBytes(rec.size)}`;
  } else {
    const p = live.get(rec.id);
    const fresh = p && Date.now() - p.t < LIVE_TTL && rec.status === 'downloading';
    const size = (fresh ? p.size : rec.size) || 0;
    const finished = rec.status === 'ready' || rec.status === 'delivering';
    const bytes = finished ? size : fresh ? p.bytesDone : segs?.bytesDone ?? 0;
    const pct = size ? Math.min(100, Math.floor((bytes / size) * 100)) : 0;
    bar.style.width = `${pct}%`;
    const parts = [size ? `${pct} %` : formatBytes(bytes)];
    if (rec.status === 'error') parts[0] = rec.error || 'Ha fallado. Pulsa Reintentar.';
    else if (waits) parts[0] = waitText(rec);
    else if (finished) parts[0] = 'Guardando…';
    else if (rec.status === 'paused') parts.push('en pausa');
    else if (inQueue(rec)) parts.push('en cola');
    else if (fresh) {
      parts.push(p.waiting ? 'esperando al servidor…' : formatSpeed(p.speed));
      if (p.eta != null) parts.push(`quedan ${formatEta(p.eta)}`);
    }
    const ms = activeMsOf(rec);
    if (rec.status === 'paused' && !waits && ms >= 1000) parts.push(`lleva ${formatDuration(ms)}`);
    text = parts.join(' · ');
  }
  if (!meta.dataset.ask && meta.textContent !== text) { meta.textContent = text; meta.title = text; }
  el.setAttribute('aria-label', `${rec.filename}: ${text}. Enter abre el gestor`);
}

/** Las que de verdad están bajando, luego las que esperan o han fallado, y las últimas terminadas. */
const rank = (r) => (ACTIVE.includes(r.status) && !inQueue(r) ? 0 : r.status === 'error' || waitsNet(r) ? 1 : 2);

async function renderRecent() {
  const [downloads, history, segs] = await Promise.all([db.getAll('downloads'), db.getAll('history'), db.getAll('segments')]);
  const segById = new Map(segs.map((s) => [s.id, s]));
  all = downloads.sort((a, b) => rank(a) - rank(b) || orderOf(a) - orderOf(b));
  const fin = history.sort((a, b) => b.completedAt - a.completedAt).slice(0, SHOWN);
  const next = [...all.map((rec) => ({ rec, done: false, segs: segById.get(rec.id) })), ...fin.map((rec) => ({ rec, done: true }))].slice(0, SHOWN);
  await Promise.all(next.filter((i) => i.done).map(async (i) => {
    const before = items.find((x) => x.done && x.rec.id === i.rec.id);
    i.missing = before ? before.missing : await missing(i.rec);
  }));
  const sig = (i) => `${i.done}${i.rec.id}${i.rec.status}${!!i.rec.auto}${i.rec.errorKind}${inQueue(i.rec)}${i.missing}${i.rec.path}${i.rec.filename}`;
  const antes = new Map(items.map((i) => [i.rec.id, i]));
  const aqui = items.find((i) => i.el?.contains(document.activeElement));
  const foco = aqui ? { id: aqui.rec.id, n: [...aqui.el.querySelectorAll('button')].indexOf(document.activeElement) } : document.activeElement === document.body ? pulsado : null;
  const same = new Set(); // las que siguen igual no se rehacen: se perdería el foco, o un «¿Cancelar?» a medias
  items = next.map((i) => {
    const old = antes.get(i.rec.id);
    if (!old || sig(old) !== sig(i)) { rowFor(i); return i; }
    same.add(old);
    return Object.assign(old, { rec: i.rec, segs: i.segs });
  });
  const els = items.map((i) => i.el);
  els.forEach((el, n) => { if ($('recent-list').children[n] !== el) $('recent-list').insertBefore(el, $('recent-list').children[n] || null); });
  while ($('recent-list').children.length > els.length) $('recent-list').lastChild.remove();
  for (const i of items) {
    fillRow(i);
    if (same.has(i)) continue;
    // Al cambiar de estado, Reanudar y Pausar salen en el mismo sitio: un momento sin hacer
    // caso, para que el segundo clic de un doble clic no la vuelva a parar.
    if (antes.has(i.rec.id)) {
      i.el.dataset.nuevo = '1';
      setTimeout(() => { delete i.el.dataset.nuevo; }, 400);
    }
    if (foco?.id === i.rec.id) { (foco.n < 0 ? i.el : i.el.querySelectorAll('button')[foco.n] || i.el).focus(); pulsado = null; } // con el teclado, seguir donde se estaba
  }
  $('recent-empty').hidden = items.length > 0;
  showState();
}

const missing = (h) => (h.native
  ? send('statPath', { path: h.path }).then((r) => r?.exists === false, () => false)
  : chrome.downloads.search({ id: h.deliveryId }).then(([d]) => !d || d.exists === false, () => false));

const channel = new BroadcastChannel('turbodl');
let renderTimer;
channel.onmessage = ({ data }) => {
  if (data?.type === 'progress') {
    live.set(data.id, { ...data, t: Date.now() });
    const item = items.find((i) => !i.done && i.rec.id === data.id);
    if (item) fillRow(item);
  } else if (data?.type === 'changed') {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderRecent, 80);
  }
};
setInterval(() => {
  showState();
  for (const item of items) if (!item.done) fillRow(item); // cuentas atrás y velocidades caducadas
}, 1000);
bindEnabledToggle($('enabled'), (on) => { enabled = on; showState(); });
shortcutText().then((key) => { $('enabled-label').title = `Bajar con TurboDL lo que descargue en Chrome${key ? ` (${key})` : ''}`; });
renderRecent();
