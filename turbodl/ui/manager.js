// Gestor de descargas. Lee el estado de IndexedDB y recibe el progreso en vivo del
// motor por BroadcastChannel; las órdenes van al service worker.

import * as db from '../lib/db.js';
import { formatBytes, formatSpeed, formatEta, formatDuration, activeMsOf, hostOf } from '../lib/util.js';
import { getSettings, setSettings } from '../lib/settings.js';
import { KINDS, kindOf } from '../lib/kinds.js';
import { asLink, linksFrom } from '../lib/links.js';
import { mountSettingsForm } from './settings-form.js';
import {
  svg, fileType, copyButton, metricsText, send, LIVE_TTL, orderOf, waitsNet, isOffline, canPause, canResume, inQueue, noResume,
  BIG_LOSS, waitText,
} from './common.js';
import { openMenu, toast, ask } from './menu.js';
import { mountLimit } from './limit.js';
import { showLinks } from './links-panel.js';

const $ = (id) => document.getElementById(id);
const PAGE = 50; // terminadas que se dibujan de cada vez; las demás, al bajar
const FINDER_FROM = 6; // con menos, la casilla de buscar solo estorba

const STATUS = {
  queued: ['En cola', 'st-queued'],
  downloading: ['Descargando', 'st-downloading'],
  paused: ['En pausa', 'st-paused'],
  error: ['Error', 'st-error'],
  ready: ['Guardando…', 'st-saving'],
  delivering: ['Guardando…', 'st-saving'],
};

let downloads = []; // en su orden
let history = []; // la última en acabar, primero
let found = []; // las terminadas que pasan la búsqueda y los filtros
let shown = PAGE;
let segs = new Map(); // id → registro de `segments`
const live = new Map(); // id → último mensaje de progreso (+ t)
const cards = new Map(); // clave («d12» en curso, «h12» terminada) → elemento
const there = new Map(); // id de una terminada → si su archivo sigue en la carpeta
const dateFmt = new Intl.DateTimeFormat('es', { dateStyle: 'short', timeStyle: 'short' });

// ================================================================= botones y preguntas

/** Lo que no ha podido ser, dicho en su tarjeta; si no hay tarjeta, abajo. */
function sayError(card, e) {
  const text = e?.message || String(e);
  if (!card?.isConnected) { toast(text, { error: true }); return; }
  card.querySelector('.act-err')?.remove();
  const p = Object.assign(document.createElement('p'), { className: 'err-msg act-err', textContent: text });
  p.setAttribute('role', 'alert');
  card.querySelector('.body').append(p);
  setTimeout(() => p.remove(), 12_000);
}

function button(label, icon, onClick, { cls = '', iconOnly = false } = {}) {
  const b = document.createElement('button');
  b.className = `btn ${cls} ${iconOnly ? 'icon' : ''}`;
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = `${svg(icon)}${iconOnly ? '' : `<span>${label}</span>`}`;
  b.addEventListener('click', async () => {
    const card = b.closest('.card');
    card.foco = document.activeElement === b; // al desactivarlo se pierde el foco
    card.querySelector('.act-err')?.remove();
    b.disabled = true;
    try { await onClick(b, card); } catch (e) { sayError(card, e); } finally {
      b.disabled = false;
      if (card.foco && b.isConnected && document.activeElement === document.body) b.focus();
    }
  });
  return b;
}

/** Pregunta dentro de la tarjeta. true si dice que sí. */
function askIn(card, text, ok, { no = 'No', danger = true } = {}) {
  card.answer?.(false);
  return new Promise((resolve) => {
    const box = document.createElement('div');
    box.className = 'ask-in';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-label', text);
    box.innerHTML = '<p></p><div class="ask-btns"><button type="button" class="btn"></button><button type="button" class="btn"></button></div>';
    box.querySelector('p').textContent = text;
    const [yesBtn, noBtn] = box.querySelectorAll('button');
    yesBtn.textContent = ok;
    yesBtn.classList.add(danger ? 'erase' : 'primary');
    noBtn.textContent = no;
    card.answer = (said) => {
      card.answer = null;
      const had = box.contains(document.activeElement);
      box.remove();
      if (had) card.focus({ preventScroll: true });
      resolve(said);
    };
    yesBtn.addEventListener('click', () => card.answer?.(true));
    noBtn.addEventListener('click', () => card.answer?.(false));
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); card.answer?.(false); } });
    card.querySelector('.body').append(box);
    noBtn.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest' });
  });
}

const doneOf = (rec) => {
  const p = live.get(rec.id);
  return Math.max((p && Date.now() - p.t < LIVE_TTL && p.bytesDone) || 0, segs.get(rec.id)?.bytesDone || 0);
};
const cardOf = (rec) => cards.get(`d${rec.id}`);
const plural = (n, one, many) => (n === 1 ? one : many.replace('#', n));

// ================================================================= lo que se hace con las que están en curso

async function pauseOne(rec) {
  const done = doneOf(rec);
  if (noResume(rec) && rec.status === 'downloading' && done >= BIG_LOSS
    && !(await askIn(cardOf(rec), `Lleva ${formatBytes(done)} y este servidor no deja seguir a medias: si la pausas, empieza de cero.`, 'Pausar igual', { no: 'Seguir bajando' }))) return;
  await send('pause', { id: rec.id });
}

async function toChrome(rec) {
  const done = doneOf(rec);
  if (done > 0 && !(await askIn(cardOf(rec), `Se empezará de cero en Chrome y se perderán ${formatBytes(done)}. ¿Seguir?`, 'Bajar con Chrome'))) return;
  await send('fallback', { id: rec.id });
}

/** Cancelar borra lo bajado: el mismo botón se pone rojo, dice cuánto se pierde y pide otro clic. */
function armCancel(rec, b = cardOf(rec)?.querySelector('.cancel')) {
  if (!b) return null;
  if (b.classList.contains('confirm')) return Date.now() - b.armed > 350 ? send('cancel', { id: rec.id }) : null; // no el segundo clic de un doble clic
  const done = doneOf(rec);
  b.armed = Date.now();
  b.classList.add('confirm');
  b.classList.remove('icon');
  b.title = 'Pulsa otra vez para cancelar y borrar lo bajado';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = '<span></span>';
  b.firstChild.textContent = done > 0 ? `Cancelar y borrar ${formatBytes(done)}` : 'Sí, cancelar';
  b.disabled = false;
  b.focus({ preventScroll: true });
  const off = () => {
    b.classList.remove('confirm');
    b.classList.add('icon');
    b.title = 'Cancelar';
    b.setAttribute('aria-label', 'Cancelar');
    b.innerHTML = svg('x');
  };
  clearTimeout(b.t);
  b.t = setTimeout(off, 5000);
  return null;
}

/** «Poner enlace nuevo»: la casilla sale en la misma tarjeta. */
function relinkIn(rec) {
  const card = cardOf(rec);
  card.querySelector('.relink')?.remove();
  const f = document.createElement('form');
  f.className = 'relink';
  f.noValidate = true;
  f.innerHTML = `<input type="text" inputmode="url" spellcheck="false" placeholder="Pega aquí el enlace nuevo" aria-label="Enlace nuevo">
    <button class="btn primary" type="submit">Seguir</button><button class="btn" type="button">No</button><p class="relink-msg" role="status"></p>`;
  const input = f.querySelector('input');
  const msg = f.querySelector('p');
  const go = f.querySelector('[type=submit]');
  const close = () => { f.remove(); card.focus({ preventScroll: true }); };
  f.querySelector('[type=button]').addEventListener('click', close);
  f.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.className = 'relink-msg';
    msg.textContent = 'Mirando el enlace…';
    go.disabled = true;
    try {
      const { url } = asLink(input.value);
      try {
        await send('relink', { id: rec.id, url });
      } catch (err) {
        if (err.code !== 'other') throw err;
        msg.textContent = '';
        if (!(await askIn(card, err.message, 'Empezar de cero', { no: 'Dejarlo como estaba' }))) return;
        await send('relink', { id: rec.id, url, force: true });
      }
      f.remove();
    } catch (err) {
      msg.className = 'relink-msg err';
      msg.textContent = err.message;
      input.focus();
    } finally {
      go.disabled = false;
    }
  });
  card.querySelector('.body').append(f);
  input.focus();
}

/** Mueve una un sitio arriba (-1) o abajo (1). */
async function shift(rec, by) {
  const ids = downloads.map((r) => r.id);
  const i = ids.indexOf(rec.id), j = i + by;
  if (j < 0 || j >= ids.length) return;
  ids.splice(j, 0, ...ids.splice(i, 1));
  await saveOrder(ids);
  const el = cardOf(rec);
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: 'nearest' });
}

async function saveOrder(ids) {
  for (const r of downloads) r.order = ids.indexOf(r.id);
  downloads.sort((a, b) => orderOf(a) - orderOf(b));
  render();
  await send('reorder', { ids });
}

const lossOf = (list) => list.reduce((n, r) => n + doneOf(r), 0);

async function pauseMany(list) {
  const risky = list.filter((r) => r.status === 'downloading' && noResume(r) && doneOf(r) >= BIG_LOSS);
  let ids = list.filter(canPause).map((r) => r.id);
  if (risky.length && !(await ask(
    plural(risky.length, `«${risky[0].filename}» no se puede seguir a medias`, '# no se pueden seguir a medias'),
    `Si se ${plural(risky.length, 'pausa, empieza', 'pausan, empiezan')} de cero: ya ${plural(risky.length, 'lleva', 'llevan')} ${formatBytes(lossOf(risky))}.`,
    'Pausar todas', { no: 'Pausar solo las demás' },
  ))) ids = ids.filter((id) => !risky.some((r) => r.id === id));
  if (ids.length) await send('pauseMany', { ids });
}

async function cancelMany(list) {
  const loss = lossOf(list);
  if (!(await ask(`¿Cancelar ${list.length} descargas?`, loss ? `Se borran los ${formatBytes(loss)} que ya llevaban.` : '', `Cancelar las ${list.length}`))) return;
  await send('cancelMany', { ids: list.map((r) => r.id) });
}

async function copyLinks(urls) {
  await navigator.clipboard.writeText(urls.join('\n'));
  toast(plural(urls.length, 'Enlace copiado', '# enlaces copiados'));
}

function actionsFor(rec) {
  const id = rec.id;
  const pause = () => button('Pausar', 'pause', () => pauseOne(rec));
  const cancel = () => button('Cancelar', 'x', (b) => armCancel(rec, b), { cls: 'danger cancel', iconOnly: true });
  const copy = copyButton(rec.originalUrl || rec.url, { cls: 'btn icon second' });
  const tail = [moreButton(`d${id}`), cancel()];
  switch (rec.status) {
    case 'queued':
      return [copy, ...(inQueue(rec) ? [button('Empezar ya', 'now', () => send('startNow', { id }))] : []), pause(), ...tail];
    case 'downloading': return [copy, pause(), ...tail];
    case 'paused':
      return [copy, rec.auto ? pause() : button('Reanudar', 'play', () => send('resume', { id }), { cls: 'primary' }), ...tail];
    case 'error': return [
      // Caducado, el enlace de antes no sirve para nada: no se ofrece copiarlo al lado de «Poner enlace nuevo».
      ...(rec.errorKind === 'expired' ? [button('Poner enlace nuevo', 'link', () => relinkIn(rec), { cls: 'primary' })] : [copy]),
      button('Reintentar', 'retry', () => send('retry', { id }), { cls: rec.errorKind === 'expired' ? '' : 'primary' }),
      ...(rec.errorKind === 'expired' ? [] : [button('Descargar con Chrome', 'chrome', () => toChrome(rec))]),
      ...tail,
    ];
    default: return [copy, tail[0]]; // guardándose: ya no se puede parar
  }
}

function moreButton(key) {
  const b = button('Más opciones', 'more', () => openMenu(menuFor([key]), { from: b }), { iconOnly: true });
  b.setAttribute('aria-haspopup', 'menu');
  b.setAttribute('aria-expanded', 'false');
  return b;
}

/** Las opciones de una tarjeta, o las comunes si hay varias elegidas. */
function menuFor(keys) {
  const many = keys.length > 1;
  const act = (card, fn) => async () => { try { await fn(); } catch (e) { sayError(card, e); } };
  if (keys[0][0] === 'd') {
    const list = keys.map((k) => downloads.find((r) => `d${r.id}` === k)).filter(Boolean);
    if (many) {
      return [
        { label: 'Pausar', icon: 'pause', run: act(null, () => pauseMany(list)), disabled: !list.some(canPause) },
        { label: 'Reanudar', icon: 'play', run: act(null, () => send('resumeMany', { ids: list.filter((r) => canResume(r) || waitsNet(r)).map((r) => r.id) })), disabled: !list.some((r) => canResume(r) || waitsNet(r)) },
        { label: 'Copiar los enlaces', icon: 'copy', run: act(null, () => copyLinks(list.map((r) => r.originalUrl || r.url))) },
        null,
        { label: `Cancelar las ${list.length}`, icon: 'x', danger: true, hint: 'Supr', run: act(null, () => cancelMany(list)) },
      ];
    }
    const [rec] = list;
    if (!rec) return [];
    const el = cardOf(rec), id = rec.id, i = downloads.indexOf(rec);
    const saving = rec.status === 'ready' || rec.status === 'delivering';
    return [
      ...(inQueue(rec) ? [{ label: 'Empezar ya', icon: 'now', run: act(el, () => send('startNow', { id })) }] : []),
      ...(waitsNet(rec) ? [{ label: 'Probar ahora', icon: 'retry', run: act(el, () => send('resume', { id })) }] : []),
      ...(canPause(rec) ? [{ label: 'Pausar', icon: 'pause', run: act(el, () => pauseOne(rec)) }] : []),
      ...(canResume(rec) ? [{ label: rec.status === 'error' ? 'Reintentar' : 'Reanudar', icon: rec.status === 'error' ? 'retry' : 'play', run: act(el, () => send('resume', { id })) }] : []),
      null,
      ...(downloads.length > 1 ? [
        { label: 'Subir', icon: 'up', hint: 'Alt+↑', disabled: i === 0, run: act(el, () => shift(rec, -1)) },
        { label: 'Bajar', icon: 'down', hint: 'Alt+↓', disabled: i === downloads.length - 1, run: act(el, () => shift(rec, 1)) },
      ] : []),
      null,
      { label: 'Copiar enlace', icon: 'copy', run: act(el, () => copyLinks([rec.originalUrl || rec.url])) },
      ...(canResume(rec) ? [{ label: 'Poner enlace nuevo', icon: 'link', run: () => relinkIn(rec) }] : []),
      ...(saving ? [] : [{ label: 'Descargar con Chrome', icon: 'chrome', run: act(el, () => toChrome(rec)) }]),
      null,
      ...(saving ? [] : [{ label: 'Cancelar', icon: 'x', danger: true, hint: 'Supr', run: act(el, () => armCancel(rec)) }]),
    ];
  }
  const list = keys.map((k) => history.find((h) => `h${h.id}` === k)).filter(Boolean);
  const el = many ? null : cards.get(keys[0]);
  const present = list.filter((h) => there.get(h.id) !== false);
  const [h] = list;
  if (!h) return [];
  return [
    ...(!many && present.length ? [
      { label: 'Abrir', icon: 'open', run: act(el, () => openFile(h)) },
      { label: 'Mostrar en carpeta', icon: 'folder', run: act(el, () => showFile(h)) },
    ] : []),
    ...(present.length ? [{ label: 'Mover a…', icon: 'move', run: act(el, () => moveTo(present)) }] : []),
    null,
    { label: 'Volver a bajar', icon: 'retry', run: act(el, () => again(list)) },
    { label: many ? 'Copiar los enlaces' : 'Copiar enlace', icon: 'copy', run: act(el, () => copyLinks(list.map((x) => x.url))) },
    null,
    { label: 'Quitar de la lista', icon: 'x', hint: 'Supr', run: act(el, () => forget(list)) },
    ...(present.length ? [{ label: present.length > 1 ? `Borrar los ${present.length} archivos` : 'Borrar el archivo', icon: 'trash', danger: true, run: act(el, () => trash(present)) }] : []),
  ];
}

// ================================================================= lo que se hace con las terminadas

// Lo guardado por el motor nativo no está en chrome.downloads: lo abre el propio motor.
const openFile = (h) => (h.native ? send('openPath', { path: h.path }) : chrome.downloads.open(h.deliveryId));
const showFile = (h) => (h.native ? send('showPath', { path: h.path }) : chrome.downloads.show(h.deliveryId));

/** Quita de la lista (el archivo no se toca) y deja deshacerlo unos segundos. */
async function forget(list) {
  const gone = await send('removeHistory', { ids: list.map((h) => h.id) });
  toast(plural(gone.length, `«${gone[0]?.filename}» quitada de la lista`, '# quitadas de la lista'), { action: 'Deshacer', run: () => send('restoreHistory', { items: gone }) });
}

async function again(list) {
  let failed = null;
  for (const h of list) { try { await send('again', { id: h.id }); } catch (e) { failed = e; } }
  if (failed) throw failed;
  scrollTo({ top: 0, behavior: 'smooth' });
}

const folderName = (dir) => dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || dir;

async function moveTo(list) {
  const dir = await send('pickFolder', { title: list.length > 1 ? `Elige a dónde mover los ${list.length} archivos` : `Elige a dónde mover «${list[0].filename}»`, path: list[0].path.replace(/[\\/][^\\/]*$/, '') });
  if (!dir) return;
  const { moved, error } = await send('moveFiles', { ids: list.map((h) => h.id), dir });
  const real = moved.filter((m) => m.from.toLowerCase() !== dir.toLowerCase());
  await refresh(); // que «Abrir» la busque ya en su sitio nuevo
  if (error && list.length === 1) throw new Error(error);
  if (error) { toast(`${moved.length} de ${list.length} movidas. ${error}`, { error: true }); return; }
  if (!real.length) { toast('Ya estaba en esa carpeta.'); return; }
  toast(plural(real.length, `Movida a «${folderName(dir)}»`, `# movidas a «${folderName(dir)}»`), {
    action: 'Deshacer',
    run: async () => { for (const m of real) await send('moveFiles', { ids: [m.id], dir: m.from }); },
  });
}

async function trash(list) {
  if (list.length > 1 && !(await ask(`¿Mandar ${list.length} archivos a la Papelera?`, 'Siguen en la lista, por si los quieres volver a bajar.', 'A la Papelera'))) return;
  const { done, error } = await send('trashFiles', { ids: list.map((h) => h.id) });
  if (error && list.length === 1) throw new Error(error);
  if (error) toast(`${done} de ${list.length} a la Papelera. ${error}`, { error: true });
  else toast(plural(done, `«${list[0].filename}» está en la Papelera`, '# archivos en la Papelera'));
}

// ================================================================= tarjetas

function newCard(key) {
  const el = $('card-tpl').content.firstElementChild.cloneNode(true);
  el.dataset.key = key;
  cards.set(key, el);
  return el;
}

function setText(el, sel, text) {
  const n = el.querySelector(sel);
  if (n.textContent !== text) n.textContent = text;
  return n;
}

const mainButton = (el) => el.querySelector('.actions button:not(.copy, :disabled)');

function setNote(el, sel, text) { setText(el, sel, text || '').hidden = !text; }

/** Rehace los botones solo si cambia lo que se puede hacer (no en cada tic de progreso). */
function setActions(el, sig, make) {
  if (el.dataset.sig === sig) return;
  const box = el.querySelector('.actions'), otros = !!el.dataset.sig;
  const foco = box.contains(document.activeElement) || (el.foco && document.activeElement === document.body);
  el.dataset.sig = sig;
  box.replaceChildren(...make());
  // Los nuevos salen donde estaban los de antes: sin esto, el segundo clic de un doble clic
  // en Reanudar caería en Pausar.
  if (otros) {
    box.dataset.nuevo = '1';
    clearTimeout(box.t);
    box.t = setTimeout(() => { delete box.dataset.nuevo; }, 400);
  }
  if (foco) mainButton(box)?.focus();
  el.foco = false;
}

function fillActive(el, rec) {
  const waits = waitsNet(rec);
  const offline = isOffline(rec, live.get(rec.id));
  const [label, cls] = waits || offline ? ['Esperando', 'st-paused'] : STATUS[rec.status] || [rec.status, ''];
  el.classList.toggle('is-error', rec.status === 'error');
  el.classList.toggle('idle', rec.status === 'queued' && !doneOf(rec));
  setText(el, '.file-icon', fileType(rec.filename)).title = downloads.length > 1 ? 'Arrastra la tarjeta para cambiar el orden' : '';
  setText(el, '.name', rec.filename).title = rec.filename;
  const pill = setText(el, '.pill', label);
  pill.className = `pill ${cls}`;
  setText(el, '.meta', `${hostOf(rec.url)} · ${rec.size ? formatBytes(rec.size) : 'no dice cuánto pesa'}`).title = rec.originalUrl || rec.url;

  // Que está en cola ya lo dice la etiqueta; que va con una sola conexión, la nota de abajo.
  const skip = inQueue(rec) && /^(En cola|Empieza en cuanto)/.test(rec.notice || '') || /descargar por partes: una sola conexión/.test(rec.notice || '');
  const lost = rec.lostDir ? `No se puede guardar en «${rec.lostDir}»: se guarda en Descargas.` : '';
  setNote(el, '.notice', waits || offline ? waitText(rec) : (!skip && rec.notice) || lost);
  setNote(el, '.soft-note', noResume(rec) && rec.status !== 'error' ? (rec.status === 'paused' && !waits ? 'Este servidor no deja seguir a medias: al reanudar empieza de cero.' : 'Este servidor no deja seguir a medias: si la pausas, empieza de cero.') : '');
  setNote(el, '.err-msg', rec.status === 'error' ? rec.error || 'Ha fallado y no se sabe por qué. Pulsa Reintentar.' : '');

  if (el.dataset.status !== rec.status) {
    el.dataset.status = rec.status;
    el.answer?.(false); // una pregunta sobre algo que ya no es así se quita sola
  }
  setActions(el, [rec.status, waits, inQueue(rec), rec.errorKind].join(), () => actionsFor(rec));
  fillProgress(el, rec);
}

function fillProgress(el, rec) {
  const p = live.get(rec.id);
  const fresh = p && Date.now() - p.t < LIVE_TTL && rec.status === 'downloading';
  const saved = segs.get(rec.id);
  const size = (fresh ? p.size : rec.size) || null;
  const done = fresh ? p.bytesDone : saved?.bytesDone ?? 0;
  const segments = fresh ? p.segments : (saved?.segments || []).map((s) => [s.start, s.end, s.pos, 0]);
  const finished = rec.status === 'ready' || rec.status === 'delivering';

  setText(el, '.pct', size ? `${Math.floor(((finished ? size : done) / size) * 100)} %` : '');
  setText(el, '.bytes', size ? `${formatBytes(finished ? size : done)} de ${formatBytes(size)}` : formatBytes(done));
  setText(el, '.rate', fresh ? (p.waiting ? 'esperando al servidor…' : formatSpeed(p.speed)) : '');
  setText(el, '.eta', fresh && p.eta != null ? `quedan ${formatEta(p.eta)}` : '');
  // Tiempo que lleva descargando (sin contar pausas ni cola).
  const ms = activeMsOf(rec);
  setText(el, '.elapsed', ms >= 1000 ? `lleva ${formatDuration(ms)}` : '');
  el.querySelector('.figures').title = fresh ? `${p.connections} ${p.connections === 1 ? 'conexión' : 'conexiones'} a la vez` : '';
  drawSegments(el.querySelector('.segbar'), segments, size, done, finished, rec.status);
}

/** Barra estilo IDM: cada segmento pinta su parte descargada; los activos, más claros. */
function drawSegments(canvas, segments, size, done, finished, status) {
  const dpr = devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w) return;
  if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const paused = status === 'paused' || status === 'error';
  const css = getComputedStyle(document.documentElement), color = (n) => css.getPropertyValue(n).trim(); // los de tinta.css, o los elegidos en TurboSETUP
  const base = color(finished ? '--ok' : paused ? '--g5' : '--muted');
  const bright = color('--acento');

  if (finished) { ctx.fillStyle = base; ctx.fillRect(0, 0, w, h); return; }
  if (!size) {
    // Tamaño desconocido: franja animada mientras baja.
    if (status !== 'downloading') return;
    const x = ((performance.now() / 12) % (w + 80)) - 80;
    ctx.fillStyle = base;
    ctx.fillRect(x, 0, 80, h);
    return;
  }
  for (const [start, end, pos, active] of segments) {
    const x0 = (start / size) * w;
    const x1 = (pos / size) * w;
    if (x1 > x0) {
      ctx.fillStyle = active && !paused ? bright : base;
      ctx.fillRect(x0, 0, x1 - x0, h);
    }
    if (active && !paused && end != null && pos < end) {
      ctx.fillStyle = color('--vivo');
      ctx.fillRect(Math.max(0, x1 - 1), 0, 2, h);
    }
    if (start > 0) { // separación entre segmentos
      ctx.fillStyle = color('--bg');
      ctx.fillRect(x0, 0, 1, h);
    }
  }
}

function fillHistory(el, h) {
  const missing = there.get(h.id) === false;
  el.classList.add('history');
  el.classList.toggle('missing', missing);
  setText(el, '.file-icon', fileType(h.filename));
  setText(el, '.name', h.filename).title = h.path || h.filename;
  const pill = setText(el, '.pill', h.moving ? 'Moviendo…' : '');
  pill.className = 'pill st-saving';
  pill.hidden = !h.moving;
  setText(el, '.meta', `${metricsText(h) || formatBytes(h.size)} · ${hostOf(h.url)} · ${dateFmt.format(h.completedAt)}${missing ? ' · ya no está en su carpeta' : ''}`).title = h.url;
  setNote(el, '.soft-note', h.note);
  const now = () => history.find((x) => x.id === h.id) || h; // se ha podido mover después
  setActions(el, String(missing), () => [
    copyButton(h.url, { cls: 'btn icon second' }),
    ...(missing
      ? [button('Volver a bajar', 'retry', () => again([h]), { cls: 'primary' })]
      : [button('Abrir', 'open', () => openFile(now())), button('Mostrar en carpeta', 'folder', () => showFile(now()))]),
    moreButton(`h${h.id}`),
    button('Quitar de la lista', 'x', () => forget([h]), { iconOnly: true }),
  ]);
  if (!there.has(h.id)) checkFile(h);
}

/** ¿Sigue existiendo el archivo? */
async function checkFile(h) {
  if (!there.has(h.id)) there.set(h.id, true);
  const ok = await (h.native
    ? send('statPath', { path: h.path }).then((r) => r?.exists !== false, () => true)
    : chrome.downloads.search({ id: h.deliveryId }).then(([item]) => !!item && item.state === 'complete' && item.exists !== false, () => true));
  if (there.get(h.id) === ok) return;
  there.set(h.id, ok);
  const el = cards.get(`h${h.id}`), now = history.find((x) => x.id === h.id);
  if (el && now) fillHistory(el, now);
}

/** Otra vez las que se ven: los archivos se pueden haber movido o borrado desde Windows. */
function recheckFiles() {
  for (const h of found.slice(0, shown)) checkFile(h);
}

// ================================================================= buscar y filtrar

const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function filterHistory() {
  const words = plain($('search').value).split(/\s+/).filter(Boolean);
  const kind = $('by-type').value, days = Number($('by-date').value), order = $('by-order').value;
  const from = days ? new Date().setHours(0, 0, 0, 0) - (days - 1) * 86_400_000 : 0;
  found = history.filter((h) => h.completedAt >= from && (!kind || kindOf(h.filename) === kind)
    && words.every((w) => (h.plain ??= plain(`${h.filename} ${hostOf(h.url)}`)).includes(w)));
  if (order === 'old') found.reverse();
  else if (order === 'size') found.sort((a, b) => (b.size || 0) - (a.size || 0));
  else if (order === 'name') found.sort((a, b) => a.filename.localeCompare(b.filename, 'es', { numeric: true, sensitivity: 'base' }));
  const n = [kind, days, order].filter(Boolean).length;
  $('filter-btn').textContent = n ? `Filtrar (${n})` : 'Filtrar';
  $('filter-btn').classList.toggle('on', n > 0);
  $('no-filters').disabled = !n;
  const some = words.length > 0 || !!kind || !!days;
  $('clear-history').textContent = some ? `Quitar estas ${found.length}` : 'Vaciar lista';
  $('clear-history').hidden = !found.length;
  $('history-none').hidden = found.length > 0;
  $('history-none').textContent = words.length ? `No hay ninguna con «${$('search').value.trim()}»${n ? ' y esos filtros' : ''}.` : 'No hay ninguna con esos filtros.';
}

/** En «Tipo» solo salen los que hay. */
function fillKinds() {
  const sel = $('by-type'), now = sel.value;
  const has = new Set(history.map((h) => kindOf(h.filename)));
  const want = ['', ...KINDS.map(([k]) => k).filter((k) => has.has(k) || k === now)];
  if (want.join() === [...sel.options].map((o) => o.value).join()) return;
  sel.replaceChildren(...want.map((k) => new Option(k ? KINDS.find(([x]) => x === k)[1] : 'Todos', k)));
  sel.value = now;
}

function search() {
  shown = PAGE;
  filterHistory();
  renderHistory();
}
$('search').addEventListener('input', search);
for (const id of ['by-type', 'by-date', 'by-order']) $(id).addEventListener('change', search);
$('no-filters').addEventListener('click', () => {
  for (const id of ['by-type', 'by-date', 'by-order']) $(id).value = '';
  search();
  showFilters(false);
});
function showFilters(on) {
  if ($('filters').hidden === !on) return;
  $('filters').hidden = !on;
  $('filter-btn').setAttribute('aria-expanded', String(on));
  (on ? $('by-type') : $('filter-btn')).focus();
}
$('filter-btn').addEventListener('click', () => showFilters($('filters').hidden));
addEventListener('pointerdown', (e) => {
  if (!$('filters').hidden && !$('filters').contains(e.target) && e.target !== $('filter-btn')) { $('filters').hidden = true; $('filter-btn').setAttribute('aria-expanded', 'false'); }
}, true);
$('filters').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); showFilters(false); } });
new IntersectionObserver(([e]) => {
  if (e.isIntersecting && shown < found.length) { shown += PAGE; renderHistory(); }
}, { rootMargin: '600px' }).observe($('history-more'));

// ================================================================= elegir varias

const picked = new Set(); // claves de tarjetas, siempre de una misma lista
let anchor = null; // desde dónde se alarga con Mayús

const keysOf = (kind) => (kind === 'd' ? downloads : found).map((x) => `${kind}${x.id}`);

function setPicked(keys) {
  const before = new Set(picked);
  picked.clear();
  for (const k of keys) picked.add(k);
  for (const k of new Set([...before, ...picked])) markPicked(cards.get(k));
  const n = picked.size;
  $('picked').hidden = !n;
  document.body.classList.toggle('picking', n > 0);
  if (!n) return;
  const list = [...picked].map((k) => (k[0] === 'd' ? downloads : history).find((x) => `${k[0]}${x.id}` === k)).filter(Boolean);
  const size = list.reduce((s, x) => s + (x.size || 0), 0);
  $('picked-text').textContent = `${plural(n, '1 elegida', '# elegidas')}${size ? ` · ${formatBytes(size)}` : ''}`;
}

function markPicked(el) {
  if (!el) return;
  const on = picked.has(el.dataset.key);
  el.classList.toggle('picked-card', on);
  const name = el.querySelector('.name').textContent;
  el.setAttribute('aria-label', on ? `${name}, elegida` : name);
}

function pick(key, { range = false } = {}) {
  const kind = key[0];
  const same = [...picked].filter((k) => k[0] === kind);
  if (range && anchor?.[0] === kind) {
    const keys = keysOf(kind), a = keys.indexOf(anchor), b = keys.indexOf(key);
    if (a >= 0 && b >= 0) { setPicked(keys.slice(Math.min(a, b), Math.max(a, b) + 1)); return; }
  }
  anchor = key;
  setPicked(same.includes(key) ? same.filter((k) => k !== key) : [...same, key]);
}

/** Supr: lo elegido, o la tarjeta en la que se está. */
function removeKeys(keys, card) {
  const run = async () => {
    if (keys[0][0] === 'h') {
      const list = keys.map((k) => history.find((h) => `h${h.id}` === k)).filter(Boolean);
      if (card) focusNear(card);
      await forget(list);
      return;
    }
    const list = keys.map((k) => downloads.find((r) => `d${r.id}` === k)).filter((r) => r && r.status !== 'ready' && r.status !== 'delivering');
    if (list.length === 1) await armCancel(list[0]);
    else if (list.length) await cancelMany(list);
  };
  run().catch((e) => sayError(card, e));
}

function focusNear(card) {
  const next = card.nextElementSibling || card.previousElementSibling;
  if (card.contains(document.activeElement)) next?.focus({ preventScroll: true });
}

document.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (!card || e.target.closest('button, input, a, .ask-in, .relink')) {
    if (!card && picked.size && !e.target.closest('#picked, .menu, .toast, dialog, .bar')) setPicked([]);
    return;
  }
  if (justDragged) return;
  const key = card.dataset.key;
  if (e.ctrlKey || e.metaKey || e.shiftKey) pick(key, { range: e.shiftKey });
  else { anchor = key; if (picked.size) setPicked([]); }
});
// Mayús+clic alarga la selección de tarjetas, no la de texto.
document.addEventListener('mousedown', (e) => { if ((e.shiftKey || e.ctrlKey) && e.target.closest('.card') && !e.target.closest('button, input')) { e.preventDefault(); e.target.closest('.card').focus({ preventScroll: true }); } });

document.addEventListener('dblclick', (e) => {
  const card = e.target.closest('.card.history');
  if (!card || e.ctrlKey || e.shiftKey || e.target.closest('button, input, a')) return;
  const h = history.find((x) => `h${x.id}` === card.dataset.key);
  if (h && !card.classList.contains('missing')) openFile(h).catch((err) => sayError(card, err));
});

document.addEventListener('contextmenu', (e) => {
  const card = e.target.closest('.card');
  if (!card || e.target.closest('input')) return;
  e.preventDefault();
  const key = card.dataset.key;
  const keys = picked.has(key) ? [...picked] : [key];
  if (!picked.has(key) && picked.size) setPicked([]);
  const byKey = e.button !== 2; // la tecla de menú, o Mayús+F10
  openMenu(menuFor(keys), byKey ? { from: card } : { x: e.clientX, y: e.clientY });
});

$('picked-menu').addEventListener('click', () => openMenu(menuFor([...picked]), { from: $('picked-menu') }));
$('picked-none').addEventListener('click', () => setPicked([]));

document.addEventListener('keydown', (e) => {
  const typing = e.target.closest?.('input, textarea, select, dialog, .menu');
  if (typing) return;
  const card = e.target.closest?.('.card');
  const onCard = card && e.target === card;
  const ctrl = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape' && picked.size) { setPicked([]); } else if (ctrl && e.key.toLowerCase() === 'a') {
    const kind = card?.dataset.key[0] || [...picked][0]?.[0] || (downloads.length ? 'd' : 'h');
    setPicked(keysOf(kind));
  } else if (e.key === 'Delete' && (picked.size || card)) {
    removeKeys(picked.size ? [...picked] : [card.dataset.key], card);
  } else if (!onCard) {
    return;
  } else if (e.key === ' ') {
    pick(card.dataset.key, { range: e.shiftKey });
  } else if (e.key === 'Enter') {
    mainButton(card)?.click();
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const by = e.key === 'ArrowDown' ? 1 : -1;
    const rec = e.altKey && downloads.find((r) => `d${r.id}` === card.dataset.key);
    if (rec) { shift(rec, by).catch((err) => sayError(card, err)); } else {
      const list = [...document.querySelectorAll('.card')];
      const to = list[list.indexOf(card) + by];
      if (!to) return;
      to.focus({ preventScroll: true });
      to.scrollIntoView({ block: 'nearest' });
      if (e.shiftKey) { anchor ??= card.dataset.key; pick(to.dataset.key, { range: true }); }
    }
  } else return;
  e.preventDefault();
});

// ================================================================= ordenar arrastrando

let dragging = false, justDragged = false;

$('active-list').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.card');
  if (!el || e.button !== 0 || e.ctrlKey || e.shiftKey || downloads.length < 2 || e.target.closest('button, input, .err-msg, .ask-in, .relink')) return;
  const list = $('active-list');
  const grab = e.clientY + scrollY - el.offsetTop;
  const startY = e.clientY;
  let y = startY, moved = false, frame = 0;
  const step = () => {
    frame = requestAnimationFrame(step);
    if (y < 70) scrollBy(0, -10); else if (y > innerHeight - 50) scrollBy(0, 10);
    const top = y + scrollY - grab, mid = top + el.offsetHeight / 2;
    for (let n = el.nextElementSibling; n && mid > n.offsetTop + n.offsetHeight / 2; n = el.nextElementSibling) list.insertBefore(n, el);
    for (let p = el.previousElementSibling; p && mid < p.offsetTop + p.offsetHeight / 2; p = el.previousElementSibling) list.insertBefore(p, el.nextSibling);
    el.style.transform = `translateY(${top - el.offsetTop}px)`;
  };
  const move = (ev) => {
    y = ev.clientY;
    if (moved || Math.abs(y - startY) < 6) return;
    moved = dragging = true;
    getSelection().removeAllRanges();
    el.classList.add('dragged');
    document.body.classList.add('ordering');
    step();
  };
  const end = (ev) => {
    for (const [t, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', key]]) removeEventListener(t, f, true);
    if (!moved) return;
    cancelAnimationFrame(frame);
    dragging = false;
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 50);
    el.classList.remove('dragged');
    el.style.transform = '';
    document.body.classList.remove('ordering');
    if (ev.type !== 'pointerup') { render(); return; }
    saveOrder([...list.children].map((c) => Number(c.dataset.key.slice(1)))).catch((err) => toast(err.message, { error: true }));
  };
  const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); end(ev); } };
  for (const [t, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', key]]) addEventListener(t, f, true);
});

// ================================================================= render

function putCards(list, items, kind, fill) {
  items.forEach((x, i) => {
    const key = `${kind}${x.id}`;
    const el = cards.get(key) || newCard(key);
    if (list.children[i] !== el) {
      const foco = el.contains(document.activeElement) && document.activeElement; // moverla de sitio le quita el foco
      list.insertBefore(el, list.children[i] || null);
      if (foco && document.activeElement !== foco) foco.focus({ preventScroll: true });
    }
    fill(el, x); // ya en su sitio: la barra se dibuja según lo ancha que quede
    markPicked(el);
  });
  const keep = new Set(items.map((x) => `${kind}${x.id}`));
  for (const [key, el] of cards) {
    if (key[0] !== kind || keep.has(key)) continue;
    if (el.contains(document.activeElement)) focusNear(el);
    el.answer?.(false);
    el.remove();
    cards.delete(key);
  }
}

function render() {
  if (!dragging) putCards($('active-list'), downloads, 'd', fillActive);
  $('active-empty').hidden = downloads.length > 0;
  const many = downloads.length > 1;
  $('active-list').classList.toggle('sortable', many);
  $('pause-all').hidden = !many || !downloads.some(canPause);
  $('resume-all').hidden = !many || !downloads.some(canResumeNow);
  renderHistory();
  updateHeader();
  const alive = [...picked].filter((k) => (k[0] === 'd' ? downloads : history).some((x) => `${k[0]}${x.id}` === k));
  if (alive.length !== picked.size) setPicked(alive);
}

/** «Reanudar todo» no insiste con las de enlace caducado: necesitan uno nuevo. */
const canResumeNow = (r) => canResume(r) && r.errorKind !== 'expired';

function renderHistory() {
  putCards($('history-list'), found.slice(0, shown), 'h', fillHistory);
  $('history-section').hidden = history.length === 0;
  $('finder').hidden = history.length < FINDER_FROM && found.length === history.length && !$('search').value && !$('by-order').value;
}

let limit = null;
function updateHeader() {
  const now = Date.now();
  let speed = 0;
  for (const p of live.values()) if (now - p.t < LIVE_TTL) speed += p.speed;
  $('total-speed').textContent = formatSpeed(speed);
  $('speed-cap').textContent = limit?.label() || 'velocidad';
  document.title = speed > 0 ? `${formatSpeed(speed)} · TurboDL` : 'TurboDL · Descargas';
}

async function refresh({ all = true } = {}) {
  const [d, s, h] = await Promise.all([db.getAll('downloads'), db.getAll('segments'), all ? db.getAll('history') : null]);
  downloads = d.sort((a, b) => orderOf(a) - orderOf(b));
  segs = new Map(s.map((x) => [x.id, x]));
  if (h) {
    history = h.sort((a, b) => b.completedAt - a.completedAt);
    fillKinds();
    filterHistory();
  }
  render();
}

let refreshTimer;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, 80);
}

// ================================================================= eventos

const channel = new BroadcastChannel('turbodl');
channel.onmessage = ({ data }) => {
  if (data?.type === 'progress') {
    live.set(data.id, { ...data, t: Date.now() });
    const rec = downloads.find((r) => r.id === data.id);
    const el = cards.get(`d${data.id}`);
    if (rec && el) fillProgress(el, rec);
    updateHeader();
  } else if (data?.type === 'changed') {
    if (data.files) recheckFiles();
    scheduleRefresh();
  }
};

// Red de seguridad por si se pierde algún aviso, y para apagar velocidades caducadas.
setInterval(() => {
  if (downloads.length) refresh({ all: false }); else updateHeader();
}, 3000);
setInterval(() => {
  for (const rec of downloads) {
    const el = cards.get(`d${rec.id}`);
    if (el && waitsNet(rec)) setNote(el, '.notice', waitText(rec)); // «en 12 s», «en 11 s»…
  }
}, 1000);
// La franja animada de tamaño desconocido necesita repintarse.
setInterval(() => {
  for (const rec of downloads) if (!rec.size && rec.status === 'downloading') {
    const el = cards.get(`d${rec.id}`);
    if (el) fillProgress(el, rec);
  }
}, 50);
for (const e of ['resize', 'online', 'offline']) addEventListener(e, () => render());
addEventListener('focus', recheckFiles);

$('pause-all').addEventListener('click', () => pauseMany(downloads).catch((e) => toast(e.message, { error: true })));
$('resume-all').addEventListener('click', () => send('resumeMany', { ids: downloads.filter(canResumeNow).map((r) => r.id) }).catch((e) => toast(e.message, { error: true })));

$('clear-history').addEventListener('click', async () => {
  try {
    const some = found.length < history.length;
    const gone = some ? await send('removeHistory', { ids: found.map((h) => h.id) }) : await send('clearHistory');
    if (!gone.length) return;
    toast(some ? plural(gone.length, '1 quitada de la lista', '# quitadas de la lista') : 'Lista vaciada', { action: 'Deshacer', run: () => send('restoreHistory', { items: gone }) });
  } catch (e) { toast(e.message, { error: true }); }
});

// ================================================================= añadir

const msgBtn = (text, run, cls = '') => {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: `btn ${cls}`, textContent: text });
  b.addEventListener('click', run);
  return b;
};

function say(text = '', cls = '', ...buttons) {
  const msg = $('add-msg');
  msg.className = `add-msg ${cls}`;
  msg.replaceChildren(...(text ? [Object.assign(document.createElement('span'), { textContent: text })] : []), ...buttons);
}

/** Añade un enlace. o: web (guardar la página igual), again (aunque ya se tenga), guessed (le faltaba el https). */
async function add(url, o = {}) {
  const input = $('add-url');
  const btn = $('add-form').querySelector('[type=submit]');
  const written = input.value;
  say('Mirando el enlace…');
  btn.disabled = true;
  try {
    const id = await send('add', { url, ...o });
    if (input.value === written) input.value = '';
    say();
    await refresh();
    flash(cards.get(`d${id}`));
  } catch (err) {
    if (err.code === 'have') {
      const h = (await db.get('history', err.data.id)) || {};
      const done = () => { input.value = ''; say(); input.focus(); };
      say(err.message, '',
        msgBtn('Abrir', () => openFile(h).then(done, (e) => say(e.message, 'err'))),
        msgBtn('Volver a bajar', () => add(url, { ...o, again: true })),
        msgBtn('Dejarlo', done));
    } else if (err.code === 'web') {
      say(err.message, 'err', msgBtn('Guardar la página igual', () => add(url, { ...o, web: true })));
    } else {
      say(err.message, 'err');
    }
  } finally {
    btn.disabled = false;
  }
}

/** La que se acaba de añadir se señala un momento: sale al final de la lista. */
function flash(el) {
  if (!el) return;
  el.scrollIntoView({ block: 'nearest' });
  el.classList.add('fresh');
  setTimeout(() => el.classList.remove('fresh'), 1200);
}

function take(links) {
  if (links.length > 1) { $('add-url').value = ''; say(); showLinks(links); } else if (links.length) { $('add-url').value = links[0]; add(links[0]); }
}

$('add-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('add-url').value.trim();
  if (!text) { say('Pega primero un enlace.'); $('add-url').focus(); return; }
  const several = /\s/.test(text) ? linksFrom(text.replace(/\s+(?=https?:)/gi, '\n')) : [];
  if (several.length > 1) { take(several); return; }
  try {
    const { url, guessed } = asLink(text);
    add(url, { guessed });
  } catch (err) { say(err.message, 'err'); }
});

// Pegar vale en cualquier parte de la página; en la casilla, un enlace solo se escribe.
document.addEventListener('paste', (e) => {
  const field = e.target.closest?.('input, textarea');
  if (field && field.id !== 'add-url') return;
  const links = linksFrom(e.clipboardData.getData('text/plain'), e.clipboardData.getData('text/html'));
  if (!links.length || (field && links.length === 1)) return;
  e.preventDefault();
  take(links);
});

let ownDrag = false; // algo arrastrado desde esta misma página
addEventListener('dragstart', () => { ownDrag = true; });
addEventListener('dragend', () => { ownDrag = false; });
const hasLinks = (e) => !ownDrag && ['text/uri-list', 'text/plain', 'text/html'].some((t) => e.dataTransfer?.types.includes(t));
let dropT;
addEventListener('dragover', (e) => {
  if (!hasLinks(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  $('drop').hidden = false;
  clearTimeout(dropT);
  dropT = setTimeout(() => { $('drop').hidden = true; }, 200); // mientras se está encima llega sin parar
});
addEventListener('drop', (e) => {
  $('drop').hidden = true;
  if (!hasLinks(e)) return;
  const get = (t) => e.dataTransfer.getData(t);
  const links = linksFrom(`${get('text/uri-list').replace(/^#.*$/gm, '')}\n${get('text/plain')}`, get('text/html'));
  if (e.target.id === 'add-url' && links.length === 1) { e.preventDefault(); e.target.value = links[0]; e.target.focus(); return; } // queda escrito
  e.preventDefault();
  if (links.length) take(links); else toast('Ahí no hay ningún enlace.', { error: true });
});

// ================================================================= ajustes

function showSettings(on) {
  $('settings-panel').hidden = !on;
  $('settings-btn').setAttribute('aria-expanded', String(on));
  if (on) $('settings-panel').scrollIntoView({ block: 'nearest' });
}
$('settings-btn').addEventListener('click', () => showSettings($('settings-panel').hidden));
$('turn-on').addEventListener('click', () => setSettings({ enabled: true }));

/** La ventanita abre el gestor por los ajustes con «#ajustes». */
function fromHash() {
  if (location.hash !== '#ajustes') return;
  window.history.replaceState(null, '', location.pathname);
  showSettings(true);
  scrollTo(0, 0);
}
addEventListener('hashchange', fromHash);

async function showOff() { $('off-note').hidden = (await getSettings()).enabled; }
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.settings) { showOff(); scheduleRefresh(); } });

limit = mountLimit($('speed-btn'), $('limit'), {
  speed: () => [...live.values()].reduce((n, p) => n + (Date.now() - p.t < LIVE_TTL ? p.speed : 0), 0),
  onChange: () => updateHeader(),
});
await refresh();
fromHash();
showOff();
await mountSettingsForm($('settings'), { saved: document.querySelector('#settings-panel .saved') });
