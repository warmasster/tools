// La lista que sale al pegar o soltar varios enlaces: nombre y tamaño de cada uno, se quitan
// los que no se quieran y se descargan los demás.

import { formatBytes, filenameFromUrl, hostOf } from '../lib/util.js';
import { send, fileType } from './common.js';
import { toast } from './menu.js';

const AT_ONCE = 3; // enlaces que se miran a la vez: de pocos en pocos, para no molestar al servidor

const root = document.getElementById('links');
let rows = []; // { url, el, on, touched, state, size, web, again }
let checking = 0;
let adding = false;

root.innerHTML = `
  <div class="links-head">
    <label><input type="checkbox" id="links-all" checked><span id="links-title"></span></label>
  </div>
  <div id="links-list" class="links-list"></div>
  <div class="links-foot">
    <button class="btn primary" id="links-go" type="button"></button>
    <button class="btn" id="links-no" type="button">Dejarlo</button>
  </div>`;
const $ = (id) => document.getElementById(id);

/** Enseña estos enlaces (o los añade a los que ya hay). */
export function showLinks(urls) {
  const have = new Set(rows.map((r) => r.url));
  for (const url of urls) {
    if (have.has(url)) continue;
    const row = { url, on: true, touched: false, state: 'wait', size: null };
    row.el = rowEl(row);
    rows.push(row);
    $('links-list').append(row.el);
  }
  root.hidden = false;
  root.scrollIntoView({ block: 'nearest' });
  update();
  if (!root.contains(document.activeElement)) $('links-go').focus({ preventScroll: true });
  while (checking < AT_ONCE && next()) checkNext();
}

function rowEl(row) {
  const el = document.createElement('label');
  el.className = 'link';
  el.innerHTML = '<input type="checkbox" checked><span class="ft"></span><span class="link-name"></span><span class="link-info"></span>';
  el.title = row.url;
  const box = el.querySelector('input');
  box.addEventListener('change', () => { row.on = box.checked; row.touched = true; update(); });
  paint(row, el);
  return el;
}

function paint(row, el = row.el) {
  const name = row.name || filenameFromUrl(row.url) || hostOf(row.url);
  el.querySelector('.ft').textContent = fileType(name);
  el.querySelector('.link-name').textContent = name;
  const info = el.querySelector('.link-info');
  info.textContent = row.info || (row.state === 'wait' ? 'mirando…' : row.size > 0 ? formatBytes(row.size) : 'no dice cuánto pesa');
  info.classList.toggle('bad', !!row.bad);
  const box = el.querySelector('input');
  box.checked = row.on;
  box.disabled = adding || row.state === 'going';
}

const next = () => rows.find((r) => r.state === 'wait' && !r.busy);

async function checkNext() {
  const row = next();
  if (!row) return;
  row.busy = true;
  checking++;
  try {
    const r = await send('check', { url: row.url });
    Object.assign(row, { name: r.filename, size: r.size, web: r.web, again: !!r.have });
    if (r.ok && !r.have) row.state = 'ok';
    else {
      row.state = r.going ? 'going' : 'off';
      row.bad = !r.going && !r.have;
      row.info = r.going ? 'ya se está bajando' : r.have ? `ya la tienes, ${r.have.when} · ${formatBytes(r.size)}` : r.web ? 'es una página, no un archivo' : r.error;
      if (!row.touched || r.going) row.on = false; // se puede volver a marcar
    }
  } catch (e) {
    Object.assign(row, { state: 'off', bad: true, info: e.message });
  }
  row.busy = false;
  checking--;
  paint(row);
  update();
  checkNext();
}

function update() {
  const picked = rows.filter((r) => r.on);
  const size = picked.reduce((n, r) => n + (r.size > 0 ? r.size : 0), 0);
  $('links-title').textContent = `${rows.length} ${rows.length === 1 ? 'enlace' : 'enlaces'}`;
  const all = $('links-all');
  const can = rows.filter((r) => r.state !== 'going');
  all.checked = can.length > 0 && can.every((r) => r.on);
  all.indeterminate = !all.checked && picked.length > 0;
  all.disabled = adding;
  if (adding) return;
  $('links-go').textContent = `Descargar ${picked.length}${size ? ` · ${formatBytes(size)}` : ''}`;
  $('links-go').disabled = !picked.length;
}

$('links-all').addEventListener('change', (e) => {
  for (const r of rows) if (r.state !== 'going') { r.on = e.target.checked; r.touched = true; paint(r); }
  update();
});

function close() {
  rows = [];
  adding = false;
  $('links-list').replaceChildren();
  root.hidden = true;
}

$('links-no').addEventListener('click', () => { close(); document.getElementById('add-url').focus(); });
root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); $('links-no').click(); } });

$('links-go').addEventListener('click', async () => {
  const todo = rows.filter((r) => r.on);
  const mine = rows;
  let done = 0;
  adding = true;
  for (const r of rows) paint(r);
  update();
  $('links-go').disabled = true;
  for (const [i, r] of todo.entries()) {
    $('links-go').textContent = `Añadiendo ${i + 1} de ${todo.length}…`;
    try {
      await send('add', { url: r.url, web: !!r.web, again: !!r.again });
      done++;
      if (rows !== mine) return; // se ha cerrado la lista a medias
      r.el.remove();
      rows.splice(rows.indexOf(r), 1);
    } catch (e) {
      if (rows !== mine) return;
      Object.assign(r, { state: 'off', bad: true, on: false, info: e.message });
      paint(r);
    }
  }
  adding = false;
  const failed = todo.length - done;
  if (failed) {
    for (const r of rows) paint(r);
    update();
    toast(`${failed === 1 ? 'Una no se ha podido' : `${failed} no se han podido`} añadir. Al lado de cada una dice por qué.`, { error: true });
  } else {
    close();
  }
});
