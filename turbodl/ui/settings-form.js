// Los ajustes, en el gestor. Los campos llevan name="<ajuste>" y se guardan solos al cambiar.

import { getSettings, setSettings } from '../lib/settings.js';
import { KINDS } from '../lib/kinds.js';
import { send } from './common.js';

const ENGINE_URL = 'https://github.com/warmasster/tools/releases/download/apps/TurboDL.exe';

const FIELDS = `
  <p class="engine-status wide" hidden></p>
  <label class="toggle wide"><span class="switch"><input id="enabled" name="enabled" type="checkbox"><span></span></span>
    <span>Bajar con TurboDL lo que descargue en Chrome<small id="shortcut"></small></span></label>
  <label class="toggle wide"><span class="switch"><input name="notify" type="checkbox"><span></span></span>
    <span>Avisar cuando termine una descarga<small>y si alguna falla</small></span></label>
  <div class="field">
    <label for="f-min">Solo archivos de más de</label>
    <div class="range-row"><input id="f-min" name="minSizeMB" type="number" min="0" step="1"><span class="unit">MB</span></div>
    <span class="hint">Los más pequeños los baja Chrome.</span>
  </div>
  <div class="field" data-engine="native">
    <label for="f-nmax">Descargas a la vez</label>
    <div class="range-row"><input id="f-nmax" name="nativeMaxActive" type="number" min="1" max="20" step="1"></div>
    <span class="hint">Las demás esperan en cola.</span>
  </div>
  <div class="field wide" id="folders">
    <span class="label" id="l-dir">Guardar en</span>
    <div class="folder" data-dir="" role="group" aria-labelledby="l-dir"></div>
    <p class="hint" id="folder-why" hidden></p>
    <details id="by-kind">
      <summary>Carpetas por tipo<small id="by-kind-sum"></small></summary>
      <div class="kinds"></div>
    </details>
    <p class="hint err" id="folder-err" role="alert" hidden></p>
  </div>
  <details class="wide" id="more-settings">
    <summary>Avanzado</summary>
    <div class="fields">
      <div class="field">
        <label for="f-engine">Cómo se baja</label>
        <select id="f-engine" name="engine">
          <option value="auto">Rápido (recomendado)</option>
          <option value="browser">Solo Chrome</option>
        </select>
        <span class="hint" id="engine-hint"></span>
      </div>
      <div class="field" data-engine="native">
        <label for="f-nconns">Conexiones por descarga</label>
        <div class="range-row"><input id="f-nconns" name="nativeConnections" type="number" min="1" max="64" step="1"></div>
        <span class="hint">Con 16 va bien casi siempre. Como mucho, 64.</span>
      </div>
      <div class="field" data-engine="browser">
        <label for="f-conns">Conexiones por descarga</label>
        <div class="range-row"><input id="f-conns" name="connections" type="range" min="1" max="6" step="1"><output for="connections"></output></div>
        <span class="hint">Chrome no deja más de 6.</span>
      </div>
      <div class="field" data-engine="browser">
        <label for="f-total">Conexiones entre todas</label>
        <div class="range-row"><input id="f-total" name="maxTotalConnections" type="number" min="1" max="64" step="1"></div>
      </div>
      <div class="field wide">
        <label for="f-excl">Webs que se quedan en Chrome</label>
        <textarea id="f-excl" name="excludedDomains" rows="2" spellcheck="false" placeholder="ejemplo.com&#10;drive.google.com"></textarea>
        <span class="hint">Una por línea. Ahí TurboDL no se mete.</span>
      </div>
    </div>
  </details>`;

const has = (engine, feature) => !!engine?.features?.includes(feature);

/** Pinta los campos dentro de `root` y los conecta. saved: el «Guardado» que se enciende un momento. */
export async function mountSettingsForm(root, { saved = null } = {}) {
  root.innerHTML = FIELDS;
  const $ = (n) => root.querySelector(`[name="${n}"]`);
  const by = (id) => root.querySelector(`#${id}`);
  const conns = $('connections');
  const connsOut = root.querySelector('output[for="connections"]');
  const status = root.querySelector('.engine-status');
  const names = [...root.querySelectorAll('[name]')].map((f) => f.name);
  let settings = await getSettings();
  let engine = null;
  const gone = new Set(); // carpetas puestas que ya no están

  function fill(s) {
    settings = s;
    for (const n of names) {
      const f = $(n);
      if (f.type === 'checkbox') f.checked = s[n];
      else f.value = Array.isArray(s[n]) ? s[n].join('\n') : s[n];
    }
    connsOut.textContent = s.connections;
    showEngine();
  }

  // ------------------------------------------------------------ carpetas

  function showSaved() {
    if (!saved) return;
    saved.classList.add('show');
    clearTimeout(saved.t);
    saved.t = setTimeout(() => saved.classList.remove('show'), 1500);
  }

  async function setDir(kind, dir) {
    gone.delete(dir);
    const s = await getSettings();
    fill(await setSettings(kind ? { dirs: { ...s.dirs, [kind]: dir } } : { nativeDir: dir }));
    showSaved();
  }

  /** Una carpeta: dónde es, y los botones para cambiarla o volver a la de siempre. */
  function folderRow(box, kind, label) {
    const dir = kind ? settings.dirs[kind] || '' : settings.nativeDir;
    const shown = dir || (kind ? 'Como las demás' : engine?.downloadsDir || 'Descargas');
    if (!box.firstChild) {
      box.innerHTML = '<span class="path"></span><button type="button" class="btn change">Cambiar…</button><button type="button" class="btn ghost back"></button>';
      const [change, back] = box.querySelectorAll('button');
      change.setAttribute('aria-label', `Cambiar la carpeta${label ? ` de ${label}` : ''}`);
      back.textContent = kind ? 'Quitar' : 'Volver a Descargas';
      back.setAttribute('aria-label', kind ? `Quitar la carpeta de ${label}` : 'Volver a la carpeta Descargas');
      back.addEventListener('click', async () => { await setDir(kind, ''); change.focus(); });
      change.addEventListener('click', async () => {
        by('folder-err').hidden = true;
        change.disabled = true;
        try {
          const now = kind ? settings.dirs[kind] : settings.nativeDir;
          const picked = await send('pickFolder', { title: label ? `Elige dónde guardar: ${label.toLowerCase()}` : 'Elige dónde guardar las descargas', path: now || settings.nativeDir || engine?.downloadsDir || '' });
          if (picked) await setDir(kind, picked);
        } catch (e) {
          by('folder-err').textContent = e.message;
          by('folder-err').hidden = false;
        } finally {
          change.disabled = !has(engine, 'pickFolder');
          change.focus();
        }
      });
    }
    const path = box.querySelector('.path');
    const lost = !!dir && gone.has(dir);
    path.textContent = lost ? `${shown} · ya no está: se guarda en Descargas` : shown;
    path.title = shown;
    path.classList.toggle('lost', lost);
    path.classList.toggle('same', !!kind && !dir);
    box.querySelector('.change').disabled = !has(engine, 'pickFolder');
    box.querySelector('.back').hidden = !dir;
  }

  function showFolders() {
    folderRow(root.querySelector('.folder[data-dir=""]'), '', '');
    const kinds = root.querySelector('.kinds');
    if (!kinds.firstChild) {
      for (const [k, label] of KINDS) {
        const row = document.createElement('div');
        row.className = 'kind';
        row.innerHTML = '<span></span><div class="folder" role="group"></div>';
        row.firstChild.textContent = label;
        row.lastChild.dataset.dir = k;
        row.lastChild.setAttribute('aria-label', `Carpeta de ${label.toLowerCase()}`);
        kinds.append(row);
      }
    }
    for (const box of kinds.querySelectorAll('.folder')) folderRow(box, box.dataset.dir, KINDS.find(([k]) => k === box.dataset.dir)[1]);
    const own = KINDS.filter(([k]) => settings.dirs[k]).map(([, label]) => label.toLowerCase());
    by('by-kind-sum').textContent = own.length ? `${own.join(', ')} en la suya` : '';
  }

  /** ¿Siguen ahí las carpetas elegidas? (un disco quitado, una carpeta borrada) */
  async function checkFolders() {
    if (!engine?.native) return;
    const dirs = new Set([settings.nativeDir, ...Object.values(settings.dirs)].filter(Boolean));
    let changed = false;
    for (const d of dirs) {
      const there = await send('statPath', { path: d }).then((r) => r?.exists !== false, () => true);
      if (there === gone.has(d)) { changed = true; if (there) gone.delete(d); else gone.add(d); }
    }
    if (changed) showFolders();
  }

  // ------------------------------------------------------------ TurboDL.exe

  /** Solo se ven los ajustes que valen con lo que hay instalado, y se dice qué falta. */
  function showEngine() {
    const chromeOnly = $('engine').value === 'browser';
    const native = !!engine?.native && !chromeOnly;
    const old = native && !has(engine, 'pickFolder');
    const link = (text) => Object.assign(document.createElement('a'), { href: ENGINE_URL, target: '_blank', rel: 'noreferrer', textContent: text });
    if (!chromeOnly && !engine?.native) status.replaceChildren('Falta TurboDL.exe, el programa que baja más rápido y guarda donde quieras. Mientras, se baja solo con Chrome. ', link('Descargar TurboDL.exe'));
    else if (old) status.replaceChildren('Tu TurboDL.exe es de antes: para elegir carpeta, mover archivos o limitar la velocidad, actualízalo con TurboSETUP. ', link('Descargar TurboDL.exe'));
    status.hidden = native ? !old : chromeOnly;
    by('engine-hint').textContent = chromeOnly ? 'Más lento, y siempre en la carpeta de descargas de Chrome.' : engine?.native ? `Con TurboDL.exe ${engine.version}.` : 'Cuando tengas TurboDL.exe.';
    by('folder-why').hidden = !chromeOnly && !!engine?.native;
    by('folder-why').textContent = chromeOnly ? 'Con «Solo Chrome» se guarda en la carpeta de descargas de Chrome.' : 'Sin TurboDL.exe se guarda en la carpeta de descargas de Chrome.';
    root.querySelector('.folder[data-dir=""]').hidden = by('by-kind').hidden = !native;
    for (const el of root.querySelectorAll('[data-engine]')) el.hidden = el.dataset.engine !== (native ? 'native' : 'browser');
    showFolders();
  }

  async function loadEngine() {
    engine = (await chrome.storage.local.get('engine')).engine || null;
    showEngine();
  }

  // ------------------------------------------------------------ guardar

  let timer;
  async function save() {
    clearTimeout(timer);
    timer = null;
    const next = {};
    for (const n of names) next[n] = $(n).type === 'checkbox' ? $(n).checked : $(n).value;
    settings = await setSettings(next);
    showSaved();
  }

  conns.addEventListener('input', () => { connsOut.textContent = conns.value; });
  root.addEventListener('input', (e) => {
    if (!e.target.name) return;
    clearTimeout(timer);
    timer = null;
    // Un número a medio escribir (la casilla vacía, el 3 de 32) no se guarda: se mandaría al
    // programa con cosas bajando.
    if (e.target.type === 'number' && (!e.target.value || !e.target.checkValidity())) return;
    // Lo que se elige se guarda al momento; lo que se escribe, al dejar de escribir.
    timer = setTimeout(save, /^(range|checkbox)$/.test(e.target.type) || e.target.tagName === 'SELECT' ? 0 : 800);
  });
  // Al salir de un campo se normaliza lo escrito (p. ej. 99 conexiones → 64, o vacío → lo que había).
  root.addEventListener('change', async (e) => { if (e.target.name) { await save(); fill(await getSettings()); } });
  addEventListener('pagehide', () => { if (timer) save(); }); // lo que estuviera pendiente, antes de cerrar

  // Cambios desde otro sitio (el atajo de teclado, la ventanita, otro gestor abierto).
  chrome.storage.onChanged.addListener(async (c, area) => {
    if (area !== 'local') return;
    if (c.engine) { await loadEngine(); checkFolders(); }
    if (!c.settings) return;
    const s = await getSettings();
    const el = document.activeElement;
    if (el?.name && root.contains(el) && el.type !== 'checkbox') { $('enabled').checked = s.enabled; return; } // no pisar lo que se está escribiendo
    fill(s);
  });
  addEventListener('focus', checkFolders);

  const key = await shortcutText();
  by('shortcut').textContent = key ? `se enciende y se apaga con ${key}` : '';
  await loadEngine();
  fill(settings);
  checkFolders();
}

export async function shortcutText() {
  try {
    const cmds = await chrome.commands.getAll();
    return (cmds.find((c) => c.name === 'toggle-interception')?.shortcut || '').replace('Shift', 'Mayús');
  } catch { return ''; }
}

/** Conecta un interruptor suelto con «Bajar con TurboDL lo que descargue en Chrome». */
export async function bindEnabledToggle(input, onChange = () => {}) {
  const sync = async () => {
    const s = await getSettings();
    input.checked = s.enabled;
    onChange(s.enabled);
  };
  input.addEventListener('change', async () => {
    await setSettings({ enabled: input.checked });
    onChange(input.checked);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) sync();
  });
  await sync();
}
