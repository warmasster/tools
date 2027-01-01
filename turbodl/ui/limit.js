// El límite de velocidad: lo que sale al pulsar la velocidad, en el gestor y en la ventanita.

import * as db from '../lib/db.js';
import { getSettings, setSettings, limitOf } from '../lib/settings.js';
import { formatSpeed, MiB } from '../lib/util.js';

/**
 * «Suave» es la mitad de lo que da la línea, para dejar sitio a los demás: se mira lo que
 * baja ahora (si no hay ya un límite) y la mejor media de las últimas descargas.
 */
async function softSpeed(now) {
  const last = (await db.getAll('history')).filter((h) => h.activeMs > 2000 && h.size > 0)
    .sort((a, b) => b.completedAt - a.completedAt).slice(0, 30)
    .map((h) => (h.size * 1000) / h.activeMs);
  const best = Math.max(0, now, ...last);
  return Math.round(Math.max(256 * 1024, (best || 4 * MiB) / 2));
}

/** ¿Puede limitar el motor que se está usando? Devuelve '' o por qué no. */
async function whyNot(s) {
  const { engine } = await chrome.storage.local.get('engine');
  if (!engine?.native || s.engine === 'browser' || engine.features?.includes('limit')) return '';
  return 'Tu TurboDL.exe es de antes y no sabe limitar la velocidad. Actualízalo con TurboSETUP.';
}

/**
 * Conecta un botón (la velocidad) con su panel. speed(): lo que se baja ahora, en bytes/s.
 * Devuelve { close, label }: label() es el texto del límite puesto ('' si no hay).
 */
export function mountLimit(btn, panel, { speed = () => 0, onChange = () => {} } = {}) {
  let text = '';

  async function draw() {
    const s = await getSettings();
    const no = await whyNot(s);
    const soft = s.limit === 'soft' ? s.limitSoft : await softSpeed(s.limit === 'off' ? speed() : 0);
    panel.innerHTML = `
      <p class="limit-title">Límite de velocidad</p>
      <label><input type="radio" name="limit" value="off"><span>Sin límite</span></label>
      <label><input type="radio" name="limit" value="soft"><span>Suave<small></small></span></label>
      <label><input type="radio" name="limit" value="custom"><span>Hasta <input id="limit-mb" type="number" min="0.1" max="10000" step="any" aria-label="Megas por segundo"> MB/s</span></label>
      <p class="hint" hidden></p>`;
    panel.querySelector('small').textContent = `la mitad, para dejar sitio a lo demás: ${formatSpeed(soft)}`;
    const mb = panel.querySelector('#limit-mb');
    mb.value = s.limitMB;
    const radios = [...panel.querySelectorAll('[type=radio]')];
    const mark = (value) => { for (const r of radios) { r.checked = r.value === value; r.closest('label').classList.toggle('on', r.checked); } };
    mark(s.limit);
    if (no) {
      panel.querySelector('.hint').textContent = no;
      panel.querySelector('.hint').hidden = false;
      for (const i of panel.querySelectorAll('input')) i.disabled = true;
      return;
    }
    const pick = (limit) => setSettings({ limit, limitSoft: soft, limitMB: mb.value });
    for (const r of radios) r.addEventListener('change', () => { mark(r.value); pick(r.value); });
    const custom = () => mark('custom');
    mb.addEventListener('focus', () => mb.select());
    let t;
    mb.addEventListener('input', () => {
      custom();
      clearTimeout(t);
      if (mb.value && mb.checkValidity()) t = setTimeout(pick, 500, 'custom'); // al dejar de escribir
    });
    mb.addEventListener('change', async () => { clearTimeout(t); custom(); mb.value = (await pick('custom')).limitMB; });
  }

  const close = (focus = false) => {
    if (panel.hidden) return;
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (focus) btn.focus();
  };
  btn.addEventListener('click', async () => {
    if (!panel.hidden) return close();
    await draw();
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    (panel.querySelector('input:checked:not(:disabled)') || btn).focus();
  });
  addEventListener('pointerdown', (e) => { if (!panel.contains(e.target) && !btn.contains(e.target)) close(); }, true);
  addEventListener('keydown', (e) => {
    if (panel.hidden || !(e.key === 'Escape' || (e.key === 'Enter' && panel.contains(e.target)))) return;
    e.preventDefault();
    e.stopPropagation();
    e.target.blur?.(); // lo que estuviera a medio escribir se guarda
    close(true);
  }, true);

  async function sync() {
    const n = limitOf(await getSettings());
    text = n ? `límite ${formatSpeed(n)}` : '';
    onChange(text);
  }
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.settings) sync(); });
  sync();
  return { close, label: () => text };
}
