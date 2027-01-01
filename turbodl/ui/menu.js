// Menú, aviso con «Deshacer» y pregunta: lo que sale encima de la página cuando hace falta.

import { svg } from './common.js';

let open = null; // { el, from }

export function closeMenu({ focus = true } = {}) {
  if (!open) return;
  const { el, from } = open;
  open = null;
  el.remove();
  from?.setAttribute?.('aria-expanded', 'false');
  if (focus && from?.isConnected) from.focus();
}

/**
 * Abre un menú junto a un botón (from) o donde se ha pulsado (x, y).
 * items: [{ label, icon, run, danger, disabled, hint }] y null para una línea de separación.
 */
export function openMenu(items, { from = null, x = 0, y = 0 } = {}) {
  closeMenu({ focus: false });
  const el = document.createElement('div');
  el.className = 'menu';
  el.setAttribute('role', 'menu');
  for (const it of items) {
    if (!it) { if (el.lastChild && !el.lastChild.matches('hr')) el.append(document.createElement('hr')); continue; }
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.className = it.danger ? 'danger' : '';
    b.disabled = !!it.disabled;
    b.innerHTML = `${svg(it.icon)}<span></span>${it.hint ? '<kbd></kbd>' : ''}`;
    b.querySelector('span').textContent = it.label;
    if (it.hint) b.querySelector('kbd').textContent = it.hint;
    b.addEventListener('click', () => { closeMenu(); it.run(); });
    el.append(b);
  }
  if (el.lastChild?.matches('hr')) el.lastChild.remove();
  document.body.append(el);
  place(el, from, x, y);
  open = { el, from };
  from?.setAttribute?.('aria-expanded', 'true');
  el.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}

/** Lo coloca sin que se salga de la ventana. */
export function place(el, from, x = 0, y = 0) {
  const r = from?.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight, edge = 8;
  let left = r ? r.right - w : x;
  let top = r ? r.bottom + 4 : y;
  if (top + h > innerHeight - edge) top = r ? r.top - h - 4 : y - h;
  el.style.left = `${Math.max(edge, Math.min(left, innerWidth - w - edge))}px`;
  el.style.top = `${Math.max(edge, Math.min(top, innerHeight - h - edge))}px`;
}

addEventListener('pointerdown', (e) => { if (open && !open.el.contains(e.target) && !open.from?.contains?.(e.target)) closeMenu({ focus: false }); }, true);
addEventListener('blur', () => closeMenu({ focus: false }));
addEventListener('resize', () => closeMenu({ focus: false }));
addEventListener('scroll', () => closeMenu({ focus: false }), true);
addEventListener('keydown', (e) => {
  if (!open) return;
  const list = [...open.el.querySelectorAll('button:not(:disabled)')];
  const i = list.indexOf(document.activeElement);
  if (e.key === 'Escape' || e.key === 'Tab') closeMenu();
  else if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus();
  else if (e.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus();
  else if (e.key === 'Home') list[0]?.focus();
  else if (e.key === 'End') list.at(-1)?.focus();
  else if (e.key.length === 1 && e.key !== ' ') { // la primera letra lleva a su opción
    const k = e.key.toLowerCase();
    [...list.slice(i + 1), ...list.slice(0, i + 1)].find((b) => b.textContent.toLowerCase().startsWith(k))?.focus();
  } else return; // Enter y espacio pulsan la opción
  e.preventDefault();
  e.stopPropagation();
}, true);

// ---------------------------------------------------------------- aviso abajo

let toastEl = null, toastT, undo = null;

/** Un aviso unos segundos; con action, un botón (normalmente «Deshacer», que también es Ctrl+Z). */
export function toast(text, { action = '', run = null, error = false } = {}) {
  hideToast();
  const el = document.createElement('div');
  el.className = `toast${error ? ' err' : ''}`;
  el.setAttribute('role', error ? 'alert' : 'status');
  const span = document.createElement('span');
  span.textContent = text;
  el.append(span);
  if (action) {
    undo = async () => { hideToast(); try { await run(); } catch (e) { toast(e.message, { error: true }); } };
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: action });
    b.addEventListener('click', undo);
    el.append(b);
  }
  document.body.append(el);
  toastEl = el;
  const wait = () => { clearTimeout(toastT); toastT = setTimeout(hideToast, action || error ? 9000 : 4000); };
  for (const on of ['pointerenter', 'focusin']) el.addEventListener(on, () => clearTimeout(toastT));
  for (const off of ['pointerleave', 'focusout']) el.addEventListener(off, wait);
  wait();
}

export function hideToast() {
  clearTimeout(toastT);
  toastEl?.remove();
  toastEl = undo = null;
}

addEventListener('keydown', (e) => {
  if (!undo || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.target.closest?.('input, textarea')) return;
  e.preventDefault();
  undo();
});

// ---------------------------------------------------------------- pregunta

/** Pregunta en medio de la página, para lo que afecta a varias. true si dice que sí. */
export function ask(title, text, ok, { danger = true, no = 'No' } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'modal-card ask';
    d.setAttribute('aria-label', title);
    d.innerHTML = '<h2></h2><p></p><div class="ask-btns"><button type="button" class="btn"></button><button type="button" class="btn"></button></div>';
    d.querySelector('h2').textContent = title;
    d.querySelector('p').textContent = text;
    d.querySelector('p').hidden = !text;
    const [noBtn, yesBtn] = d.querySelectorAll('button');
    noBtn.textContent = no;
    yesBtn.textContent = ok;
    yesBtn.classList.add(danger ? 'erase' : 'primary');
    let said = false;
    yesBtn.addEventListener('click', () => { said = true; d.close(); });
    noBtn.addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // fuera de la ficha
    d.addEventListener('close', () => { d.remove(); resolve(said); });
    document.body.append(d);
    d.showModal();
    noBtn.focus();
  });
}
