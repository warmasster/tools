/* TurboVAULT: interfaz. Todo lo secreto lo guarda el agente; aquí solo se
   enseña lo que se pide y se borra en cuanto la bóveda se cierra. */
(() => {
  'use strict';

  const hasGo = !!(window.go && window.go.main && window.go.main.App);
  const api = hasGo ? window.go.main.App : window.__tvMock();
  const rt = hasGo ? window.runtime : api.__rt;

  // ---------- utilidades ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /** Sin mayúsculas, tildes ni eñes, para buscar. */
  const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const kbd = (t) => t.split('+').map((x) => `<kbd>${esc(x)}</kbd>`).join('');
  const plural = (n, una, varias) => `${n} ${n === 1 ? una : varias}`;
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  const I = {
    all: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 8.8-8.8"/><path d="m16 7 3 3"/><path d="m18.5 4.5 2 2"/>',
    note: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>',
    otp: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4l2.5 1.5"/>',
    dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/><path d="M3.5 12h4l2-3 3 6 2-3h6"/>',
    act: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    drive: '<path d="M22 12H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/><path d="M6 16h.01M10 16h.01"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    gear: '<path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M9.9 4.2A10 10 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-2.2 3.2"/><path d="M6.6 6.6A17 17 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="m2 2 20 20"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    ok: '<path d="M20 6 9 17l-5-5"/>',
    err: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16.5v.01"/>',
    warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    unlock: '<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 7.7-1.5"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    link: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
    folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
    usb: '<path d="M10 7V4h4v3"/><rect x="7" y="7" width="10" height="9" rx="2"/><path d="M12 16v5"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    shieldOk: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    browser: '<rect x="2" y="4" width="20" height="16" rx="2.5"/><path d="M2 9h20"/><path d="M6 6.5h.01M9 6.5h.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 1v4M15 1v4M9 19v4M15 19v4M1 9h4M1 15h4M19 9h4M19 15h4"/>',
    wand: '<path d="m15 4-1 1"/><path d="M19.5 8.5 21 7"/><path d="m3 21 12-12"/><path d="M16 3v2M20 7h2M19 3l-1 1M14.5 9.5 17 12"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M2 10h20"/><path d="M6 15h4"/>',
    tag: '<path d="M3 11V4a1 1 0 0 1 1-1h7l9.3 9.3a2 2 0 0 1 0 2.8l-5.2 5.2a2 2 0 0 1-2.8 0z"/><path d="M7.5 7.5h.01"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v.01M14 21h.01M17 21h4v-3"/>',
    print: '<path d="M6 9V3h12v6"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/>',
    swap: '<path d="M7 4 3 8l4 4"/><path d="M3 8h14"/><path d="m17 20 4-4-4-4"/><path d="M21 16H7"/>',
    mute: '<path d="M9.9 4.2A10 10 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-2.2 3.2"/><path d="M6.6 6.6A17 17 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6"/><path d="m2 2 20 20"/>',
  };
  const ic = (n) => `<svg viewBox="0 0 24 24">${I[n] || ''}</svg>`;

  async function call(cmd, args) {
    const r = await api.Call(cmd, args === undefined ? null : args);
    if (!r || !r.ok) {
      const e = new Error((r && r.error) || 'Error');
      e.code = r && r.code;
      throw e;
    }
    return r.data === undefined ? null : r.data;
  }

  // Que el navegador interno no recuerde lo que se escribe en ningún campo.
  const noAuto = (root) => root.querySelectorAll && root.querySelectorAll('input, textarea').forEach((x) => { if (!x.hasAttribute('autocomplete')) x.setAttribute('autocomplete', 'off'); });
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && (noAuto(n), n.matches && n.matches('input, textarea') && !n.hasAttribute('autocomplete') && n.setAttribute('autocomplete', 'off'))))).observe(document.documentElement, { childList: true, subtree: true });
  noAuto(document);

  // ---------- avisos ----------
  function toast(msg, kind = 'ok', opts = {}) {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    const iconName = kind === 'error' ? 'err' : kind === 'secret' ? 'shieldOk' : kind === 'warn' ? 'warn' : 'ok';
    el.innerHTML = `${ic(iconName)}<span>${esc(sinJerga(msg))}</span>`;
    if (opts.action) {
      const b = document.createElement('button');
      b.className = 'btn xs ghost';
      b.textContent = opts.action;
      b.onclick = () => { opts.onAction(); close(); };
      el.appendChild(b);
    }
    let bar;
    if (opts.bar) {
      bar = document.createElement('i');
      bar.className = 'bar';
      el.appendChild(bar);
      bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: opts.bar * 1000, easing: 'linear', fill: 'forwards' });
    }
    $('#toasts').appendChild(el);
    const ttl = opts.ttl || (opts.bar ? opts.bar * 1000 : kind === 'error' ? 6000 : 3200);
    const t = setTimeout(close, ttl);
    function close() { clearTimeout(t); el.classList.add('out'); setTimeout(() => el.remove(), 260); }
    return close;
  }
  window.avisar = (t) => toast(t, 'error');
  const fail = (e) => toast(e.message || String(e), 'error');

  // ---------- modales ----------
  const abiertos = []; // Escape cierra solo el de encima
  /** sucio: función que dice si hay algo escrito que se perdería al cerrar (entonces se pregunta). */
  function modal({ title, body, foot, narrow = true, onClose, cls = '', sucio }) {
    const m = document.createElement('div');
    m.className = 'modal';
    m.innerHTML = `<div class="modal-card ${narrow ? 'narrow' : ''} ${cls}">
      <div class="modal-head"><h2>${esc(title)}</h2><button class="ibtn" data-close title="Cerrar">${ic('x')}</button></div>
      <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
    $('#app').appendChild(m);
    const quitar = () => { m.remove(); document.removeEventListener('keydown', onKey, true); const i = abiertos.indexOf(yo); if (i >= 0) abiertos.splice(i, 1); };
    const close = () => { if (!abiertos.includes(yo)) return; quitar(); onClose && onClose(); };
    let preguntando = false;
    const salir = async () => {
      if (preguntando) return;
      if (sucio && sucio()) {
        preguntando = true;
        const si = await confirmBox('¿Descartar los cambios?', 'Lo que has escrito aquí aún no está guardado.', 'Descartar', true);
        preguntando = false;
        if (!si) return;
      }
      close();
    };
    const onKey = (e) => { if (e.key === 'Escape' && abiertos[abiertos.length - 1] === yo) { e.stopImmediatePropagation(); salir(); } };
    const yo = { el: m, quitar, sucio };
    abiertos.push(yo);
    document.addEventListener('keydown', onKey, true);
    m.addEventListener('mousedown', (e) => { if (e.target === m) salir(); });
    $$('[data-close]', m).forEach((b) => (b.onclick = b.matches('.btn') ? close : salir)); // «Cancelar» ya dice que no se guarda
    const first = $('input:not([type=checkbox]), textarea', m);
    if (first) setTimeout(() => first.focus(), 30);
    return { el: m, close, shake: () => { const c = $('.modal-card', m); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); } };
  }

  function confirmBox(title, text, okText = 'Aceptar', danger = false) {
    return new Promise((resolve) => {
      let done = false;
      const m = modal({
        title, body: `<p class="mtext">${text}</p>`,
        foot: `<button class="btn ghost sm" data-close>Cancelar</button><button class="btn ${danger ? 'danger-solid' : 'primary'} sm" id="cf-ok">${esc(okText)}</button>`,
        onClose: () => { if (!done) resolve(false); },
      });
      $('#cf-ok', m.el).onclick = () => { done = true; m.close(); resolve(true); };
      setTimeout(() => $('#cf-ok', m.el).focus(), 30);
    });
  }

  // Pide la contraseña maestra (para exportar, restaurar…).
  function askMaster(title, text, okText, check) {
    return new Promise((resolve) => {
      let done = false;
      const m = modal({
        title,
        body: `<p class="mtext">${text}</p>
          <label class="field"><span>Contraseña maestra</span><div class="pw"><input type="password" id="am-pw" autocomplete="off" spellcheck="false"></div></label>
          <div class="hint bad" id="am-err"></div>`,
        foot: `<button class="btn ghost sm" data-close>Cancelar</button><button class="btn primary sm" id="am-ok">${esc(okText)}</button>`,
        onClose: () => { if (!done) resolve(null); },
      });
      const go = async () => {
        const pw = $('#am-pw', m.el).value;
        if (!pw) { $('#am-err', m.el).textContent = 'Escribe la contraseña maestra.'; $('#am-pw', m.el).focus(); return; }
        const b = $('#am-ok', m.el);
        b.classList.add('busy');
        try {
          const res = await check(pw);
          done = true;
          m.close();
          resolve(res === undefined ? pw : res);
        } catch (e) {
          $('#am-err', m.el).textContent = e.message;
          m.shake();
          $('#am-pw', m.el).select();
        } finally { b.classList.remove('busy'); }
      };
      $('#am-ok', m.el).onclick = go;
      $('#am-pw', m.el).addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
  }

  // ---------- qué significa cada cosa ----------
  const GLOS = {
    maestra: ['Contraseña maestra', 'La única que tienes que recordar: abre la bóveda, donde están todas las demás. No se guarda en ningún sitio, así que si la olvidas nadie puede recuperarla.'],
    boveda: ['Bóveda', 'El archivo de este PC donde están tus contraseñas, escrito en clave. Sin la contraseña maestra solo se ven letras sin sentido.'],
    '2fa': ['Código 2FA o verificación en dos pasos', 'Algunas webs, además de la contraseña, piden un número que cambia cada 30 segundos. Así, aunque alguien sepa tu contraseña, no puede entrar. TurboVAULT puede darte ese número.'],
    qr: ['Leer QR', 'Cuando activas la verificación en dos pasos, la web enseña un cuadradito de puntos (el código QR). TurboVAULT lo lee de la pantalla y, desde entonces, te da los números de esa cuenta.'],
    recuperacion: ['Códigos de recuperación', 'Una lista que te da la web por si un día no puedes sacar el número: pierdes el móvil, por ejemplo. Cada código vale para entrar una sola vez.'],
    filtrada: ['Contraseña filtrada', 'Una que robaron de alguna web y anda por internet. Quien intenta entrar en cuentas ajenas prueba esas las primeras, así que hay que cambiarla.'],
    llave: ['Llave de acceso', 'Otra forma de entrar en una web, sin contraseña: con la huella, la cara o el PIN del PC. TurboVAULT no las guarda; siguen en Windows o en el móvil.'],
  };
  /** Una interrogación pequeña al lado de una palabra rara. */
  const que = (k) => `<button type="button" class="q" data-q="${k}" title="¿Qué es esto?">?</button>`;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const r = b.getBoundingClientRect(), [t, x] = GLOS[b.dataset.q];
    ctxMenu(r.left - 20, r.bottom + 6, [], `<b>${esc(t)}</b><p>${esc(x)}</p>`);
  }, true);

  // ---------- menú contextual ----------
  let ctxEl = null;
  function closeCtx() { if (ctxEl) { ctxEl.remove(); ctxEl = null; } }
  function ctxMenu(x, y, items, globo) {
    closeCtx();
    const m = document.createElement('div');
    m.className = 'ctx' + (globo ? ' globo' : '');
    if (globo) m.innerHTML = globo;
    for (const it of items) {
      if (it === '-') { m.appendChild(document.createElement('hr')); continue; }
      const b = document.createElement('button');
      if (it.danger) b.className = 'danger';
      b.innerHTML = `${ic(it.icon)}<span>${esc(it.label)}</span>`;
      b.onclick = () => { closeCtx(); it.run(); };
      m.appendChild(b);
    }
    $('#app').appendChild(m);
    // Con offset…: getBoundingClientRect saldría más pequeño mientras dura la animación.
    m.style.left = Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - m.offsetHeight - 8)) + 'px';
    ctxEl = m;
  }
  document.addEventListener('mousedown', (e) => { if (ctxEl && !ctxEl.contains(e.target)) closeCtx(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ctxEl) { e.stopImmediatePropagation(); closeCtx(); } }, true);
  window.addEventListener('resize', closeCtx); // si no, al encoger la ventana se quedaba fuera
  document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });

  // ---------- estado ----------
  const S = {
    state: null, skew: 0, mode: '', agentOk: true,
    items: [], trash: [], view: 'items', filter: 'all', q: '', sort: 'name',
    marks: new Set(), ancla: null, found: new Map(), verIgnoradas: false,
    sel: null, detail: null, reveal: false, revealTimer: 0, notesTimer: 0,
    health: null, healthTab: 'weak', settings: null, gen: null, genOpts: null,
    lockStep: 'welcome', pairModal: null, pairCode: '', pairNo: '', cardModal: null, cardNonce: '', avisado: 0,
  };

  const AV_COLORS = ['#2a303a', '#343b47', '#3f4754', '#4a5362', '#565f70'];
  function hostOf(u) {
    try { return new URL(u.includes('://') ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch { return ''; }
  }
  // Tarjetas: marca, color y caducidad.
  const BRANDS = {
    visa: ['Visa', '#1e222a'],
    mastercard: ['Mastercard', '#262b34'],
    amex: ['American Express', '#2f3641'],
    diners: ['Diners Club', '#383f4c'],
    jcb: ['JCB', '#232831'],
    discover: ['Discover', '#2b313b'],
    unionpay: ['UnionPay', '#343b47'],
    maestro: ['Maestro', '#1a1e25'],
  };
  const brandName = (b) => (BRANDS[b] ? BRANDS[b][0] : 'Tarjeta');
  const brandBg = (b) => (BRANDS[b] ? BRANDS[b][1] : '#1e222a');
  const cardLine = (it) => `${brandName(it.brand)}${it.last4 ? ' •••• ' + it.last4 : ''}`;
  const expParts = (exp) => /^(\d{4})-(\d{2})$/.exec(exp || '');
  const expShort = (exp) => { const m = expParts(exp); return m ? `${m[2]}/${m[1].slice(2)}` : ''; };
  /** Meses que le quedan: 0 es este, negativo ya ha caducado. */
  const mesesQuedan = (exp) => { const m = expParts(exp), d = new Date(); return m ? (+m[1] - d.getFullYear()) * 12 + +m[2] - d.getMonth() - 1 : 99; };
  const isExpired = (exp) => { const m = expParts(exp); if (!m) return false; const d = new Date(); return d.getFullYear() > +m[1] || (d.getFullYear() === +m[1] && d.getMonth() + 1 > +m[2]); };
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const groupNum = (n) => (n.length === 15 ? n.replace(/^(\d{4})(\d{6})(\d{5})$/, '$1 $2 $3') : n.replace(/(\d{4})(?=\d)/g, '$1 '));
  // Las mismas reglas que TurboVAULT (internal/card), para avisar mientras escribes.
  function detectBrand(n) {
    const p = (k) => (n.length >= k ? +n.slice(0, k) : -1);
    const b = (v, lo, hi) => v >= lo && v <= hi;
    if (p(2) === 34 || p(2) === 37) return 'amex';
    if (p(1) === 4) return 'visa';
    if (b(p(2), 51, 55) || b(p(4), 2221, 2720)) return 'mastercard';
    if (b(p(3), 300, 305) || [36, 38, 39].includes(p(2))) return 'diners';
    if (b(p(4), 3528, 3589)) return 'jcb';
    if (p(4) === 6011 || p(2) === 65 || b(p(3), 644, 649) || b(p(6), 622126, 622925)) return 'discover';
    if (p(2) === 62) return 'unionpay';
    if (p(2) === 50 || b(p(2), 56, 69)) return 'maestro';
    return '';
  }
  function luhn(n) {
    if (n.length < 12) return false;
    let sum = 0;
    for (let i = n.length - 1, dbl = false; i >= 0; i--, dbl = !dbl) { let d = +n[i]; if (dbl) { d *= 2; if (d > 9) d -= 9; } sum += d; }
    return sum % 10 === 0;
  }

  function avatar(it, cls = '') {
    if (it.type === 'card') return `<div class="av ${cls}" style="--avc:${brandBg(it.brand)}">${ic('card')}</div>`;
    const host = (it.urls && it.urls[0] && hostOf(it.urls[0])) || '';
    const base = host || it.title || '?';
    let h = 0;
    for (const c of base) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const color = AV_COLORS[h % AV_COLORS.length];
    const inner = it.type === 'note' ? ic('note') : esc((it.title || host || '?').trim().charAt(0) || '?');
    return `<div class="av ${cls}" style="--avc:${color}">${inner}</div>`;
  }
  const SCORE_LABEL = ['Muy débil', 'Débil', 'Aceptable', 'Fuerte', 'Muy fuerte'];
  const SCORE_COLOR = ['var(--bad)', 'var(--bad)', 'var(--warn)', 'var(--ok)', 'var(--ok)'];

  const fmtMin = (m) => (m >= 60 ? `${m / 60} h` : `${m} min`);

  function fmtDate(sec) {
    if (!sec) return '—';
    const d = new Date(sec * 1000);
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function ago(ms) {
    const s = Math.round((Date.now() - ms) / 1000);
    if (s < 60) return 'ahora mismo';
    if (s < 3600) return `hace ${Math.round(s / 60)} min`;
    if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
    const d = Math.round(s / 86400);
    return d === 1 ? 'ayer' : `hace ${d} días`;
  }

  // ---------- conexión con el agente ----------
  rt.EventsOn('state', (st) => onState(typeof st === 'string' ? JSON.parse(st) : st));
  rt.EventsOn('agent', (a) => onAgent(a));
  rt.EventsOn('prompt', (m) => onPrompt(m));

  function onAgent(a) {
    S.agentOk = a.ok;
    const el = $('#agent-down');
    if (a.ok) { el.hidden = true; refreshState(); return; }
    el.hidden = false;
    el.innerHTML = `<div class="lock-card"><div class="spinner" style="margin-bottom:16px"></div>
      <h1>Conectando con <b>TurboVAULT</b>…</h1><p class="sub">${esc(a.error || '')}</p>
      ${a.other ? `<button class="btn ghost sm" id="kill-other">${ic('x')}Cerrar el otro TurboVAULT</button>` : ''}</div>`;
    const k = $('#kill-other');
    if (k) k.onclick = async () => { try { await api.KillOtherAgent(); toast('Cerrado. Reconectando…'); } catch (e) { fail(e); } };
  }

  async function refreshState() {
    try { onState(await call('state')); } catch { /* llegará por evento */ }
  }

  function onState(st) {
    if (!st) return;
    const prev = S.state;
    S.state = st;
    S.skew = Date.now() - st.now;
    const wasOpen = prev && prev.unlocked;
    document.body.classList.toggle('locked', !st.unlocked);
    if (!st.unlocked) {
      // La ventanita de la tarjeta no tiene nada que hacer con la bóveda cerrada.
      if (S.mode === 'card') { rt.Quit(); return; }
      if (wasOpen || !prev) wipe();
      renderLock(wasOpen || !prev);
    } else {
      // «Tu bóveda está lista» se queda hasta que se pulse algo, aunque lleguen avisos mientras tanto.
      if (S.mode === '' && S.lockStep !== 'done') $('#lock').hidden = true;
      if (!wasOpen) onUnlocked();
      else if (S.mode === 'quick') { if (prev.rev !== st.rev) Rapido.relee(); }
      else if (prev.count !== st.count || prev.rev !== st.rev) { loadItems(); refrescaFicha(); } // también lo que cambia el navegador
      else if (prev.breached !== st.breached) pideSalud();
      else if (prev.extBad !== st.extBad && S.view === 'items') renderBanners();
      if (wasOpen) miraAjustes(); // puede haberse hecho (o fallado) una copia
    }
    $('#session').hidden = !st.unlocked || S.mode !== '';
    $('#wb-lock').hidden = !st.unlocked;
    tickSession();
    if (S.mode === 'quick') return; // vincular y las tarjetas son cosa de la ventana grande
    if (st.unlocked && st.pair) showPair(st.pair);
    if (!st.pair) { S.pairNo = ''; cierraPair(); }
    if (st.unlocked) syncCardReq();
  }
  const miraAjustes = debounce(async () => {
    const copias = JSON.stringify((S.settings || {}).backups);
    try { S.settings = await call('settings'); } catch { return; }
    if (S.view === 'items' && JSON.stringify(S.settings.backups) !== copias) renderBanners();
  }, 300);

  function onPrompt(m) {
    if (S.mode === 'quick') { if (m === 'quick-hide') Rapido.esconde(); else if (m === 'quick') Rapido.sale(); return; }
    if (m === 'quick' || m === 'quick-hide') return; // eso es de la otra ventana
    if (m === 'card') {
      if (S.mode === '') { syncCardReq(); return; } // la ventana grande ya está abierta: un aviso encima
      setMode('card');
      return;
    }
    if (m === 'unlock' || m === 'pair') {
      if (S.mode === '' && S.state && S.state.unlocked) {
        if (m === 'pair' && S.state.pair) showPair(S.state.pair);
        return;
      }
      if (S.mode === '' && S.state && !S.state.unlocked) { renderLock(); return; }
      setMode(m);
    } else if (S.mode !== '') {
      setMode('');
    }
  }

  async function setMode(m) {
    S.mode = m;
    document.body.classList.toggle('compact', m !== '');
    try { await api.SetMode(m); } catch { /* sin ventana */ }
    if (S.state) onState(S.state);
    if (m === '' && S.state && S.state.unlocked) { $('#lock').hidden = true; loadItems(); renderView(); }
  }

  // Borra todo lo que se haya enseñado al cerrarse la bóveda.
  function wipe() {
    S.items = []; S.trash = []; S.sel = null; S.detail = null; S.reveal = false; S.health = null;
    S.marks.clear(); S.ancla = null; S.found.clear(); S.verIgnoradas = false;
    if (S.filter.startsWith('tag:')) S.filter = 'all';
    codigos.clear(); clearInterval(codTimer); codTimer = 0; Rapido.limpia(); $('#rapido').hidden = true;
    $('#sel-bar').hidden = true; $('#hoja').innerHTML = '';
    clearTimeout(S.revealTimer); clearTimeout(S.notesTimer);
    $('#list').innerHTML = '';
    $('#detail').innerHTML = '';
    ['#gen', '#health', '#activity', '#backup', '#io', '#settings'].forEach((s) => ($(s).innerHTML = ''));
    while (abiertos.length) abiertos[abiertos.length - 1].quitar();
    S.pairModal = null; S.cardModal = null; S.cardNonce = ''; S.sueltaImagen = null; S.lockStep = 'welcome';
    if (S.quitaAviso) { S.quitaAviso(); S.quitaAviso = null; } // «Seguir abierta» ya no viene a cuento
    $('#side').innerHTML = '';
    $('#count').textContent = '';
    $('#banners').innerHTML = '';
    qIn.value = ''; S.q = ''; $('#q-wrap').classList.remove('has');
    closeCtx();
    stopOtp();
  }

  async function onUnlocked() {
    if (S.mode === 'unlock') {
      showUnlockedDone();
      return;
    }
    if (S.mode === 'pair') {
      if (S.state.pair) showPair(S.state.pair);
      return;
    }
    if (S.mode === 'card') { syncCardReq(); return; }
    if (S.mode === 'quick') { Rapido.abierta(); return; }
    if (S.lockStep !== 'done') $('#lock').hidden = true;
    await loadItems();
    renderView();
    autoBreach();
  }

  async function autoBreach() {
    try { S.settings = await call('settings'); } catch { return; }
    if (S.view === 'items') renderBanners(); // si arrancaba a la vez que TurboVAULT, los ajustes llegan ahora
    if (!S.settings.autoBreach) return;
    try {
      const h = await call('breach');
      saludN++; S.health = h; renderSide();
      if (S.view === 'health') renderHealth();
      if (h.breached && h.breached.length) toast(`${h.breached.length} ${h.breached.length === 1 ? 'contraseña sale' : 'contraseñas salen'} en filtraciones`, 'warn', { ttl: 9000, action: 'Ver', onAction: () => { S.healthTab = 'breached'; go('health'); } });
    } catch { /* sin internet: se intenta la próxima vez */ }
  }

  // ---------- temporizador de la sesión ----------
  // Justo al cambiar de segundo: con un intervalo fijo, el número se quedaba parado o saltaba dos.
  (function cadaSegundo() {
    const queda = S.state && S.state.unlocked && S.state.expires ? S.state.expires - (Date.now() - S.skew) : 0;
    setTimeout(cadaSegundo, queda > 0 ? queda % 1000 + 5 : 1000);
    tickSession();
  })();
  function tickSession() {
    const st = S.state;
    if (st && st.waitUntil) renderWait();
    if (!st || !st.unlocked || !st.expires) return;
    const left = Math.max(0, st.expires - (Date.now() - S.skew));
    const total = (st.sessionMin || 10) * 60000;
    const h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000), s = Math.floor((left % 60000) / 1000);
    $('#session-left').textContent = h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
    $('#session-ring').style.strokeDashoffset = String(47.12 * (1 - left / total));
    const poco = Math.min(60000, total / 3); // en una sesión de 1 minuto, los últimos 20 segundos
    $('#session').classList.toggle('soon', left < poco);
    // El último minuto se ofrece seguir. Con el corte fijo solo se avisa si se fuera a perder algo.
    if (S.mode === '' && left < poco && left > 1000 && S.avisado !== st.expires) {
      const fijo = S.settings && S.settings.sessionFixed, aMedias = abiertos.some((x) => x.sucio && x.sucio());
      if (fijo && !aMedias) return;
      S.avisado = st.expires;
      const quita = toast(`La bóveda se va a cerrar en ${Math.round(left / 1000)} s${aMedias ? ' y tienes algo sin guardar' : ''}`, 'warn', { ttl: left, ...(fijo ? {} : { action: 'Seguir abierta', onAction: async () => {
        try { await call('extend'); await refreshState(); toast(`Sigue abierta ${fmtMin(st.sessionMin || 10)} más`); } catch (e) { fail(e); }
      } }) });
      S.quitaAviso = quita;
    } else if (S.quitaAviso && left >= poco) { S.quitaAviso(); S.quitaAviso = null; } // ya se ha alargado por otro lado
  }
  // Clic en el contador: a Ajustes, al selector del tiempo.
  $('#session').onclick = async () => {
    if (S.mode !== '' || !S.state || !S.state.unlocked || abiertos.length) return;
    go('settings');
    for (let i = 0; i < 20 && !$('#st-session'); i++) await sleep(50);
    const row = $('#st-session-row');
    if (row) { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1400); $('#st-session').focus(); }
  };

  // ---------- ventana ----------
  $('#wb-min').onclick = () => { if (S.mode === 'quick') { Rapido.esconde(); return; } lockIfMin(); rt.WindowMinimise(); };
  $('#wb-max').onclick = () => rt.WindowToggleMaximise();
  $('#wb-close').onclick = async () => {
    if (S.mode === 'quick') { Rapido.esconde(); return; } // escondida, la próxima vez sale al momento
    if (S.cardNonce) { try { await call('rejectCard', { nonce: S.cardNonce }); } catch { /* nada */ } } // cerrar = no rellenar
    if (S.mode === '' && S.state && S.state.unlocked && S.settings && S.settings.lockOnClose) { try { await call('lock'); } catch { /* nada */ } }
    rt.Quit();
  };
  // «Cerrar al minimizar»: con el botón, con la barra de tareas o con Win+D.
  function lockIfMin() {
    if (S.mode === '' && S.state && S.state.unlocked && S.settings && S.settings.lockOnMin && !S.mirando) lockNow(); // al leer un QR se esconde sola un segundo
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') lockIfMin(); });
  setInterval(async () => {
    if (!(S.settings && S.settings.lockOnMin && S.state && S.state.unlocked) || !rt.WindowIsMinimised) return;
    try { if (await rt.WindowIsMinimised()) lockIfMin(); } catch { /* nada */ }
  }, 1000);
  $('#wb-lock').onclick = () => lockNow();
  async function lockNow() {
    try { await call('lock'); } catch (e) { fail(e); }
  }

  // =====================================================================
  // pantalla de bloqueo / creación
  // =====================================================================
  let lockHecho = ''; // qué pantalla de abrir está puesta
  function renderLock(nueva) {
    const st = S.state;
    const el = $('#lock');
    el.hidden = false;
    if (S.mode === '' && st && st.unlocked) { el.hidden = true; return; }
    if (st && st.damaged) return renderDamaged(el);
    if (st && !st.exists) return renderCreate(el);
    // Un aviso de estado (llega uno cada poco) no puede borrar lo que se está escribiendo.
    const clave = S.mode + (st && st.pair ? '+' : '');
    if (!nueva && lockHecho === clave && $('#lk-form', el)) { renderWait(); if (document.activeElement === document.body) $('#lk-pw').focus(); return; }
    lockHecho = clave;
    renderUnlock(el);
  }

  function renderDamaged(el) {
    el.innerHTML = `<div class="lock-card">
      <div class="ok-big" style="background:color-mix(in srgb, var(--bad) 12%, transparent);color:var(--bad)">${ic('warn')}</div>
      <h1>No se puede leer la bóveda</h1>
      <p class="sub">${esc(S.state.damaged)}. ${S.state.rescue ? 'TurboVAULT guardó una copia justo antes del último cambio: puedes recuperarla.' : 'Puedes restaurar una copia de seguridad.'} El archivo dañado no se borra.</p>
      ${S.state.rescue ? `<button class="btn primary" id="lk-rescue">${ic('upload')}Recuperar la copia automática</button>` : ''}
      <button class="btn ${S.state.rescue ? 'ghost' : 'primary'}" id="lk-restore">${ic('upload')}Restaurar una copia</button>
      <div class="lock-links"><button class="link" id="lk-retry">Volver a intentar</button><button class="link" id="lk-folder">Abrir la carpeta de datos</button></div></div>`;
    $('#lk-restore').onclick = () => restoreFlow();
    if (S.state.rescue) $('#lk-rescue').onclick = () => restoreFlow('auto');
    $('#lk-retry').onclick = async () => {
      try {
        S.state = await call('state');
        if (S.state.damaged) toast('Sigue sin poderse leer', 'warn');
        else renderLock();
      } catch (e) { fail(e); }
    };
    $('#lk-folder').onclick = async () => api.ShowInFolder(await api.DataFolder());
  }

  function renderUnlock(el) {
    const st = S.state || {};
    let sub = 'Escribe tu contraseña maestra para abrir la bóveda.';
    if (S.mode === 'unlock') sub = 'El navegador necesita tu bóveda. Escribe la contraseña maestra aquí: nunca pasa por el navegador.';
    if (S.mode === 'pair' || st.pair) sub = 'Abre la bóveda para vincular el navegador.';
    if (S.mode === 'quick') sub = 'Escribe tu contraseña maestra para buscar.';
    el.innerHTML = `<div class="lock-card" id="lk-card">
      <img class="logo" src="logo.svg" alt="">
      <h1>Turbo<b>VAULT</b></h1>
      <p class="sub">${esc(sub)}</p>
      <form id="lk-form" autocomplete="off">
        <label class="field big"><div class="pw"><input type="password" id="lk-pw" placeholder="Contraseña maestra" spellcheck="false" autocomplete="off">
          <button type="button" class="ibtn in-btn" id="lk-eye" title="Ver">${ic('eye')}</button></div></label>
        <div class="hint warn" id="lk-caps" hidden>Bloq Mayús está activado.</div>
        <button class="btn primary wide" id="lk-go" type="submit">${ic('unlock')}Abrir</button>
        <div class="lock-err" id="lk-err"></div>
      </form>
      <div class="lock-links">
        ${S.mode !== '' ? '<button class="link" id="lk-full">Abrir TurboVAULT completo</button>' : '<button class="link" id="lk-restore">Restaurar una copia</button>'}
      </div></div>`;
    const pw = $('#lk-pw');
    setTimeout(() => pw.focus(), 50);
    $('#lk-eye').onclick = () => { pw.type = pw.type === 'password' ? 'text' : 'password'; pw.focus(); };
    pw.addEventListener('keyup', (e) => { $('#lk-caps').hidden = !(e.getModifierState && e.getModifierState('CapsLock')); });
    $('#lk-form').onsubmit = async (e) => {
      e.preventDefault();
      if (!pw.value) { $('#lk-err').textContent = 'Escribe tu contraseña maestra.'; pw.focus(); return; }
      const b = $('#lk-go');
      b.classList.add('busy');
      $('#lk-err').textContent = '';
      try {
        await call('unlock', { master: pw.value });
        pw.value = '';
      } catch (err) {
        $('#lk-err').textContent = err.code === 'wrong' ? 'Contraseña maestra incorrecta.' : err.message;
        renderWait(); // si toca esperar, se dice cuánto
        const c = $('#lk-card');
        c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
        pw.select();
      } finally { b.classList.remove('busy'); }
    };
    const r = $('#lk-restore');
    if (r) r.onclick = () => restoreFlow();
    const f = $('#lk-full');
    if (f) f.onclick = () => (S.mode === 'quick' ? Rapido.completa() : setMode(''));
    renderWait();
  }

  function renderWait() {
    const st = S.state;
    const b = $('#lk-go');
    if (!b || !st) return;
    const left = st.waitUntil ? Math.ceil((st.waitUntil - (Date.now() - S.skew)) / 1000) : 0;
    if (left > 0) {
      b.disabled = true;
      $('#lk-err').textContent = `Demasiados intentos fallidos. Espera ${left} s.`;
    } else if (b.disabled) {
      b.disabled = false;
      $('#lk-err').textContent = '';
    }
  }

  function showUnlockedDone() {
    const el = $('#lock');
    el.hidden = false;
    el.innerHTML = `<div class="lock-card"><div class="ok-big">${ic('ok')}</div>
      <h1>Bóveda abierta</h1><p class="sub">Vuelve al navegador. Se cerrará sola en ${fmtMin(S.state.sessionMin)}.</p></div>`;
    setTimeout(() => { if (S.mode === 'unlock') rt.Quit(); }, 1100);
  }

  // ---------- crear la bóveda ----------
  function renderCreate(el) {
    if (S.lockStep === 'welcome') {
      el.innerHTML = `<div class="lock-card wide">
        <img class="logo" src="logo.svg" alt="">
        <h1>Bienvenido a Turbo<b>VAULT</b></h1>
        <p class="sub">Tus contraseñas, cifradas y guardadas solo en este PC. Nada se sube a ninguna nube.</p>
        <div class="feat">
          <div>${ic('key')}<b>Una sola clave</b>Recuerdas la maestra y ya está</div>
          <div>${ic('lock')}<b>Bajo llave</b>Sin ella no se lee nada</div>
          <div>${ic('usb')}<b>Con copias</b>En tu disco o en un USB</div>
        </div>
        <button class="btn primary wide" id="cr-start">${ic('key')}Crear mi bóveda</button>
        <div class="lock-links"><button class="link" id="lk-restore">Ya tengo una copia de TurboVAULT</button></div></div>`;
      $('#cr-start').onclick = () => { S.lockStep = 'master'; renderLock(); };
      $('#lk-restore').onclick = () => restoreFlow();
      return;
    }
    el.innerHTML = `<div class="lock-card wide" id="cr-card">
      <div class="steps"><i class="on"></i><i class="on"></i><i></i></div>
      <h1>Elige tu contraseña maestra</h1>
      <p class="sub">Es la única que tendrás que recordar. No se guarda en ningún sitio: si la olvidas, nadie (tampoco TurboVAULT) puede recuperar tus datos.</p>
      <form id="cr-form" autocomplete="off">
        <label class="field"><span>Contraseña maestra <em>· mínimo 12 caracteres</em></span>
          <div class="pw"><input type="password" id="cr-pw" spellcheck="false" autocomplete="off">
          <button type="button" class="ibtn in-btn" id="cr-eye" title="Ver">${ic('eye')}</button></div>
          <div class="strength"><i id="cr-bar"></i></div>
          <div class="sinfo"><b id="cr-label">&nbsp;</b><span id="cr-crack"></span></div>
          <div class="hint" id="cr-warn"></div>
        </label>
        <button type="button" class="btn ghost sm" id="cr-suggest">${ic('dice')}Sugerir una frase segura</button>
        <label class="field" style="margin-top:14px"><span>Repítela</span>
          <div class="pw"><input type="password" id="cr-pw2" spellcheck="false" autocomplete="off"></div></label>
        <label class="chk"><input type="checkbox" id="cr-ok"><span>Entiendo que si olvido la contraseña maestra <b>no hay forma de recuperar</b> mis contraseñas. La apuntaré en papel y la guardaré en un sitio seguro.</span></label>
        <button class="btn primary wide" id="cr-go" type="submit" style="margin-top:16px" disabled>${ic('lock')}Crear bóveda</button>
        <div class="lock-err" id="cr-err"></div>
      </form>
      <div class="lock-links" style="margin-top:4px"><button class="link" id="cr-back">Atrás</button></div></div>`;
    $('#cr-back').onclick = () => { S.lockStep = 'welcome'; renderLock(); };
    const pw = $('#cr-pw'), pw2 = $('#cr-pw2'), ok = $('#cr-ok'), go = $('#cr-go');
    let score = 0;
    setTimeout(() => pw.focus(), 50);
    $('#cr-eye').onclick = () => { const t = pw.type === 'password' ? 'text' : 'password'; pw.type = t; pw2.type = t; };
    const check = debounce(async () => {
      if (!pw.value) { meter('#cr', null); score = 0; upd(); return; }
      try {
        const s = await call('strength', { password: pw.value, master: true });
        score = pw.value.length >= 12 ? s.score : Math.min(s.score, 1);
        meter('#cr', s, pw.value.length < 12 ? 'Faltan caracteres: mínimo 12.' : '');
      } catch { /* nada */ }
      upd();
    }, 120);
    const upd = () => {
      go.disabled = !(score >= 3 && pw.value === pw2.value && ok.checked);
      $('#cr-err').textContent = pw2.value && pw.value !== pw2.value ? 'No coinciden.' : '';
    };
    pw.addEventListener('input', check);
    pw2.addEventListener('input', upd);
    ok.addEventListener('change', upd);
    $('#cr-suggest').onclick = async () => {
      try {
        const g = await call('suggest');
        pw.value = g.password; pw2.value = ''; pw.type = 'text'; pw2.type = 'text';
        check();
        toast('Apúntala en papel antes de seguir. Después repítela abajo.', 'ok', { ttl: 5000 });
        pw2.focus();
      } catch (e) { fail(e); }
    };
    $('#cr-form').onsubmit = async (e) => {
      e.preventDefault();
      if (go.disabled) return;
      go.classList.add('busy');
      S.lockStep = 'done'; // el aviso de que ya está abierta puede llegar antes que la respuesta
      try {
        await call('create', { master: pw.value });
        pw.value = ''; pw2.value = '';
        showCreated();
      } catch (err) { S.lockStep = 'master'; $('#cr-err').textContent = err.message; } finally { go.classList.remove('busy'); }
    };
  }

  function showCreated() {
    const el = $('#lock');
    el.hidden = false;
    el.innerHTML = `<div class="lock-card wide">
      <div class="steps"><i class="on"></i><i class="on"></i><i class="on"></i></div>
      <div class="ok-big">${ic('ok')}</div>
      <h1>Tu bóveda está lista</h1>
      <p class="sub">Tres cosas recomendadas para empezar:</p>
      <div class="tlist" style="width:100%;text-align:left">
        <div class="titem"><div class="tile">${ic('download')}</div><div class="txt"><b>Traer tus contraseñas de Chrome</b><span>Y borrarlas de Chrome después.</span></div><button class="btn ghost sm" data-go="import">Importar</button></div>
        <div class="titem"><div class="tile">${ic('usb')}</div><div class="txt"><b>Copia automática en un disco externo</b><span>Por si pierdes o se rompe el PC.</span></div><button class="btn ghost sm" data-go="backup">Configurar</button></div>
        <div class="titem"><div class="tile">${ic('browser')}</div><div class="txt"><b>Extensión de Chrome</b><span>Para rellenar contraseñas al iniciar sesión.</span></div><button class="btn ghost sm" data-go="ext">Preparar</button></div>
      </div>
      <button class="btn primary wide" id="cr-enter" style="margin-top:16px">Entrar en mi bóveda</button>
      <div class="lock-links"><button class="link" id="cr-sheet" title="Una hoja para guardar en casa: dónde está todo y cómo se recupera">Imprimir la hoja de emergencia</button></div></div>`;
    $('#cr-sheet').onclick = hojaEmergencia;
    const enter = async (view) => {
      S.lockStep = 'welcome';
      $('#lock').hidden = true;
      await loadItems();
      go(view || 'items');
    };
    $('#cr-enter').onclick = () => enter();
    $$('[data-go]', el).forEach((b) => (b.onclick = () => {
      const g = b.dataset.go;
      if (g === 'import') { enter('io').then(() => importFlow()); return; }
      if (g === 'backup') { enter('backup'); return; }
      enter('settings').then(setupExtension);
    }));
  }

  // medidor de fuerza compartido (prefijo de ids)
  function meter(prefix, s, extra = '') {
    const bar = $(prefix + '-bar'), label = $(prefix + '-label'), crack = $(prefix + '-crack'), warn = $(prefix + '-warn');
    if (!s) {
      if (bar) bar.style.width = '0';
      if (label) label.innerHTML = '&nbsp;';
      if (crack) crack.textContent = '';
      if (warn) warn.textContent = '';
      return;
    }
    if (bar) { bar.style.width = `${(s.score + 1) * 20}%`; bar.style.background = SCORE_COLOR[s.score]; }
    if (label) { label.textContent = s.label; label.style.color = SCORE_COLOR[s.score]; }
    if (crack) crack.textContent = s.crack === 'al instante' ? 'Se adivina al instante' : `Tardarían ${s.crack} en adivinarla`;
    if (warn) {
      warn.textContent = extra || s.warning || (s.tips && s.tips[0]) || '';
      warn.className = 'hint' + (s.score < 3 ? ' warn' : '');
    }
  }

  // ---------- vincular navegador ----------
  function cierraPair() { if (S.pairModal) { const m = S.pairModal; S.pairModal = null; S.pairCode = ''; m.contestado = true; m.close(); } }
  function showPair(p) {
    if (S.pairNo === p.code) return; // rechazada: que no vuelva a salir hasta que lo pida otra vez
    if (S.pairModal && S.pairCode === p.code) return;
    cierraPair(); // lo ha pedido otro navegador: vale el código nuevo
    const finish = () => { if (S.mode === 'pair') setTimeout(() => rt.Quit(), 500); };
    const m = modal({
      title: 'Vincular navegador',
      body: `<div style="text-align:center;padding:6px 0 4px">
        <div class="tile" style="margin:0 auto 12px">${ic('browser')}</div>
        <p class="mtext"><b>${esc(p.browser || 'Un navegador')}</b> quiere usar TurboVAULT para rellenar contraseñas.</p>
        <div class="pair-code">${esc(p.code)}</div>
        <p class="mtext">Comprueba que la extensión enseña <b>el mismo código</b>. Si no has sido tú, pulsa «Rechazar».</p></div>`,
      foot: `<button class="btn ghost sm" id="pr-no">Rechazar</button><button class="btn primary sm" id="pr-yes">${ic('ok')}Vincular</button>`,
      onClose: async () => { // la X, Escape y pulsar fuera cuentan como «Rechazar»
        if (m.contestado) return;
        S.pairModal = null; S.pairCode = ''; S.pairNo = p.code;
        try { await call('rejectPair', {}); } catch { /* ya no estaba */ }
        finish();
      },
    });
    S.pairModal = m; S.pairCode = p.code;
    $('#pr-yes', m.el).onclick = async () => {
      try { await call('approvePair', { code: p.code }); if (S.pairModal === m) cierraPair(); toast('Navegador vinculado'); finish(); } catch (e) { fail(e); }
    };
    $('#pr-no', m.el).onclick = () => m.close();
  }

  // ---------- confirmar una tarjeta con la contraseña maestra ----------
  // El navegador quiere rellenar una tarjeta: se confirma aquí, nunca en la página.
  function syncCardReq() {
    const req = S.state && S.state.unlocked ? S.state.cardReq : null;
    if (req && req.nonce === S.cardNonce) return;
    if (S.cardModal) { const m = S.cardModal; S.cardModal = null; m.close(); }
    if (!req) {
      const had = S.cardNonce;
      S.cardNonce = '';
      if (S.mode === 'card') cardDone(had ? 'Ya no hay ninguna tarjeta esperando' : 'Nada que confirmar', 'Se canceló o pasó el tiempo. Vuelve a elegirla en el navegador.', false);
      return;
    }
    S.cardNonce = req.nonce;
    const body = `<div class="ccard mini" style="--cc:${brandBg(req.brand)}"><div class="top"><i class="chipi"></i><span class="brand">${esc(brandName(req.brand))}</span></div>
        <div class="num">${esc(req.card.replace(/^.*?(•)/, '$1'))}</div><div class="bot"><div><b>${esc(req.title)}</b></div></div></div>
      <p class="mtext" style="text-align:center"><b>${esc(req.browser || 'El navegador')}</b> quiere rellenar <b>${esc(req.card)}</b> en <b>${esc(req.host)}</b>. Escribe tu contraseña maestra para darle los datos.</p>
      <form id="cq-form" autocomplete="off"><label class="field big"><div class="pw"><input type="password" id="cq-pw" placeholder="Contraseña maestra" spellcheck="false" autocomplete="off"></div></label>
        <div class="lock-err" id="cq-err"></div>
        <div class="row-btns"><button type="button" class="btn ghost sm" id="cq-no">No rellenar</button><button type="submit" class="btn primary sm" id="cq-go">${ic('card')}Rellenar</button></div></form>`;
    let root;
    if (S.mode === 'card') {
      const el = $('#lock');
      el.hidden = false;
      el.innerHTML = `<div class="lock-card" id="cq-card"><h1>Rellenar una <b>tarjeta</b></h1><p class="sub">Si no has sido tú, pulsa «No rellenar».</p>${body}</div>`;
      root = el;
    } else {
      const m = modal({ title: 'Rellenar una tarjeta', body, onClose: () => { if (S.cardModal === m) { S.cardModal = null; answerCard(req.nonce, false); } } });
      S.cardModal = m;
      root = m.el;
    }
    const pw = $('#cq-pw', root);
    setTimeout(() => pw.focus(), 50);
    const shake = () => { const c = $('#cq-card', root) || $('.modal-card', root); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); };
    $('#cq-no', root).onclick = () => answerCard(req.nonce, false);
    $('#cq-form', root).onsubmit = async (e) => {
      e.preventDefault();
      if (!pw.value) { $('#cq-err', root).textContent = 'Escribe tu contraseña maestra.'; pw.focus(); return; }
      const b = $('#cq-go', root);
      b.classList.add('busy');
      $('#cq-err', root).textContent = '';
      try {
        await call('approveCard', { nonce: req.nonce, master: pw.value });
        pw.value = '';
        S.cardNonce = '';
        if (S.cardModal) { const m = S.cardModal; S.cardModal = null; m.close(); }
        if (S.mode !== 'card') toast('Tarjeta confirmada: el navegador ya la rellena'); // el cuadro puede haberse cerrado ya con el aviso de estado
        else cardDone('Tarjeta confirmada', 'Vuelve al navegador: ya la está rellenando.', true);
      } catch (err) {
        $('#cq-err', root).textContent = err.code === 'wrong' ? 'Contraseña maestra incorrecta.' : err.message;
        shake();
        pw.select();
      } finally { b.classList.remove('busy'); }
    };
  }

  async function answerCard(nonce, ok) {
    if (ok) return;
    S.cardNonce = '';
    try { await call('rejectCard', { nonce }); } catch { /* ya no estaba */ }
    if (S.cardModal) { const m = S.cardModal; S.cardModal = null; m.close(); }
    if (S.mode === 'card') rt.Quit();
  }

  function cardDone(title, sub, ok) {
    const el = $('#lock');
    el.hidden = false;
    el.innerHTML = `<div class="lock-card"><div class="ok-big" ${ok ? '' : 'style="background:color-mix(in srgb, var(--warn) 12%, transparent);color:var(--warn)"'}>${ic(ok ? 'ok' : 'clock')}</div>
      <h1>${esc(title)}</h1><p class="sub">${esc(sub)}</p></div>`;
    setTimeout(() => { if (S.mode === 'card' && !S.cardNonce) rt.Quit(); }, ok ? 1100 : 2600); // salvo que entretanto llegue otra
  }

  // =====================================================================
  // navegación
  // =====================================================================
  const NAV = [
    { sec: 'Bóveda' },
    { id: 'all', label: 'Todo', icon: 'all' },
    { id: 'fav', label: 'Favoritas', icon: 'star' },
    { id: 'login', label: 'Inicios de sesión', icon: 'key' },
    { id: 'note', label: 'Notas seguras', icon: 'note' },
    { id: 'card', label: 'Tarjetas', icon: 'card' },
    { id: 'otp', label: 'Códigos 2FA', icon: 'otp' },
    { id: 'trash', label: 'Papelera', icon: 'trash' },
    { tags: true },
    { sec: 'Herramientas' },
    { id: 'gen', label: 'Generador', icon: 'dice', view: 'gen' },
    { id: 'health', label: 'Salud', icon: 'heart', view: 'health' },
    { id: 'activity', label: 'Actividad', icon: 'act', view: 'activity' },
    { sec: 'Ajustes' },
    { id: 'backup', label: 'Copias', icon: 'drive', view: 'backup' },
    { id: 'io', label: 'Importar y exportar', icon: 'swap', view: 'io' },
    { id: 'settings', label: 'Ajustes', icon: 'gear', view: 'settings' },
  ];

  /** Las etiquetas usadas y en cuántas entradas está cada una. */
  function etiquetas() {
    const m = new Map();
    for (const i of S.items) for (const t of i.tags || []) m.set(t, (m.get(t) || 0) + 1);
    return [...m].sort((a, b) => a[0].localeCompare(b[0], 'es', { sensitivity: 'base' }));
  }
  let tagsPlegadas = false;
  try { tagsPlegadas = localStorage.getItem('tvTags') === '0'; } catch { /* da igual */ }

  const isLogin = (i) => i.type !== 'note' && i.type !== 'card';
  function renderSide() {
    const counts = {
      all: S.items.length,
      fav: S.items.filter((i) => i.fav).length,
      login: S.items.filter((i) => isLogin(i)).length,
      note: S.items.filter((i) => i.type === 'note').length,
      card: S.items.filter((i) => i.type === 'card').length,
      otp: S.items.filter((i) => i.hasTotp).length,
      trash: S.trash.length,
    };
    const cur = S.view === 'items' ? S.filter : S.view;
    let h = '';
    for (const n of NAV) {
      if (n.sec) { h += `<div class="sec">${esc(n.sec)}</div>`; continue; }
      if (n.tags) {
        const l = etiquetas();
        if (!l.length) continue;
        h += `<button class="sec plega ${tagsPlegadas ? '' : 'on'}" id="tags-fold" title="${tagsPlegadas ? 'Enseñar las etiquetas' : 'Plegar las etiquetas'}">Etiquetas</button>`;
        if (!tagsPlegadas) h += l.map(([t, c]) => `<button class="nav-i nav-t ${cur === 'tag:' + t ? 'on' : ''}" data-tag="${esc(t)}" title="${esc(t)} (arrastra una entrada hasta aquí para ponérsela)">${ic('tag')}<span>${esc(t)}</span><small>${c}</small></button>`).join('');
        continue;
      }
      let right = counts[n.id] !== undefined && counts[n.id] > 0 ? `<small>${counts[n.id]}</small>` : '';
      if (n.id === 'health' && S.health) {
        const sc = S.health.score;
        right = `<span class="badge ${sc >= 80 ? 'good' : sc >= 50 ? 'mid' : 'bad'}">${sc}</span>`;
      }
      h += `<button class="nav-i ${cur === n.id ? 'on' : ''}" data-nav="${n.id}" title="${esc(n.label)}">${ic(n.icon)}<span>${esc(n.label)}</span>${right}</button>`;
    }
    h += `<div class="side-foot">${ic('shieldOk')}Cifrada en este PC</div>`;
    $('#side').innerHTML = h;
    $$('[data-nav]').forEach((b) => (b.onclick = () => {
      const n = NAV.find((x) => x.id === b.dataset.nav);
      go(n.view || 'items', n.view ? null : n.id);
    }));
    const pl = $('#tags-fold');
    if (pl) pl.onclick = () => { tagsPlegadas = !tagsPlegadas; try { localStorage.setItem('tvTags', tagsPlegadas ? '0' : '1'); } catch { /* da igual */ } renderSide(); };
    $$('[data-tag]').forEach((b) => {
      const t = b.dataset.tag;
      b.onclick = () => go('items', 'tag:' + t);
      b.oncontextmenu = (e) => ctxMenu(e.clientX, e.clientY, [
        { icon: 'edit', label: 'Cambiar el nombre', run: () => renombraEtiqueta(t) },
        { icon: 'x', label: 'Quitarla de todas', danger: true, run: () => quitaEtiqueta(t) },
      ]);
      b.ondragover = (e) => { if (!arrastrando.length) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; b.classList.add('encima'); };
      b.ondragleave = () => b.classList.remove('encima');
      b.ondrop = (e) => { if (!arrastrando.length) return; e.preventDefault(); e.stopPropagation(); b.classList.remove('encima'); ponEtiqueta(arrastrando, t); };
    });
  }

  // ---------- etiquetas ----------
  let arrastrando = []; // las entradas que se están llevando con el ratón
  async function ponEtiqueta(ids, tag) {
    const ya = new Set(conEtiqueta(tag)), nuevas = ids.filter((id) => !ya.has(id)); // «Deshacer» no se la quita a las que ya la tenían
    try {
      const n = await call('bulk', { do: 'tag', ids, tag });
      await loadItems(); refrescaFicha();
      toast(n ? `${n === 1 ? 'Ya tiene' : `${n} ya tienen`} la etiqueta «${tag}»` : `Ya ${ids.length === 1 ? 'la tenía' : 'la tenían'}`, 'ok', n ? { action: 'Deshacer', onAction: async () => { try { await call('bulk', { do: 'untag', ids: nuevas, tag }); await loadItems(); refrescaFicha(); } catch (e) { fail(e); } } } : {});
    } catch (e) { fail(e); }
  }
  const conEtiqueta = (t) => [...S.items, ...S.trash].filter((i) => (i.tags || []).includes(t)).map((i) => i.id);
  async function quitaEtiqueta(t) {
    const ids = conEtiqueta(t);
    if (!(await confirmBox('Quitar la etiqueta', `«${esc(t)}» se quita de ${plural(ids.length, 'entrada', 'entradas')}. Las entradas no se borran.`, 'Quitarla'))) return;
    try { await call('bulk', { do: 'untag', ids, tag: t }); if (S.filter === 'tag:' + t) S.filter = 'all'; await loadItems(); refrescaFicha(); toast('Etiqueta quitada'); } catch (e) { fail(e); }
  }
  function renombraEtiqueta(t) {
    const m = modal({
      title: 'Cambiar el nombre de la etiqueta',
      body: `<label class="field"><span>Nombre</span><input id="tg-name" value="${esc(t)}" maxlength="40" spellcheck="false" autocomplete="off"></label>`,
      foot: '<button class="btn ghost sm" data-close>Cancelar</button><button class="btn primary sm" id="tg-ok">Cambiar</button>',
    });
    const inp = $('#tg-name', m.el);
    setTimeout(() => inp.select(), 40);
    const guarda = async () => {
      const v = inp.value.trim().replace(/,/g, ' ');
      if (!v || v === t) { m.close(); return; }
      const ids = conEtiqueta(t);
      try {
        // Primero la nueva: si algo falla, no se quedan sin ninguna. Si solo cambian las mayúsculas es la misma.
        for (const x of v.toLowerCase() === t.toLowerCase() ? ['untag', 'tag'] : ['tag', 'untag']) await call('bulk', { do: x, ids, tag: x === 'tag' ? v : t });
        m.close();
        if (S.filter === 'tag:' + t) S.filter = 'tag:' + v;
        await loadItems(); refrescaFicha();
      } catch (e) { fail(e); }
    };
    $('#tg-ok', m.el).onclick = guarda;
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') guarda(); });
  }

  function go(view, filter) {
    S.view = view;
    limpiaMarcas(false);
    if (filter) { S.filter = filter; S.sel = null; S.detail = null; stopOtp(); }
    $$('.view').forEach((v) => v.classList.remove('on'));
    $('#v-' + view).classList.add('on');
    renderSide();
    renderView();
  }

  function renderView() {
    if (!S.state || !S.state.unlocked) return;
    switch (S.view) {
      case 'items': renderList(); renderDetail(); break;
      case 'gen': renderGen(); break;
      case 'health': renderHealth(); break;
      case 'activity': renderActivity(); break;
      case 'backup': renderBackup(); break;
      case 'io': renderIO(); break;
      case 'settings': renderSettings(); break;
    }
  }

  async function loadItems() {
    try {
      const [items, trash] = await Promise.all([call('items', { trash: false }), call('items', { trash: true })]);
      S.items = items || [];
      S.trash = trash || [];
    } catch (e) { if (e.code !== 'locked') fail(e); return; }
    if (S.filter.startsWith('tag:') && !etiquetas().some(([t]) => 'tag:' + t === S.filter)) S.filter = 'all'; // era la última con esa etiqueta
    for (const id of S.marks) if (!findItem(id)) S.marks.delete(id);
    renderSide();
    if (S.view === 'items') { renderList(); if (S.sel && !findItem(S.sel)) { S.sel = null; S.detail = null; renderDetail(); } }
    pideSalud();
  }
  // Salud se vuelve a calcular con cada cambio; mientras, se ve la nota de antes.
  let saludN = 0;
  async function pideSalud() {
    const n = ++saludN;
    let h;
    try { h = await call('health'); } catch { return; }
    if (n !== saludN || !S.state || !S.state.unlocked) return;
    const otra = JSON.stringify(h) !== JSON.stringify(S.health);
    S.health = h;
    if (otra) { renderSide(); if (S.view === 'health') renderHealth(); }
  }
  // La ficha abierta puede haber cambiado sin que la toque esta ventana.
  async function refrescaFicha() {
    const id = S.sel, antes = S.detail;
    if (!id || !antes) return;
    let d;
    try { d = await call('get', { id }); } catch { return; }
    if (S.sel !== id || S.detail !== antes) return;
    if (JSON.stringify([d.item, d.secret]) === JSON.stringify([antes.item, antes.secret])) return;
    S.detail = d;
    renderDetail();
  }
  const findItem = (id) => S.items.find((i) => i.id === id) || S.trash.find((i) => i.id === id);

  // =====================================================================
  // lista
  // =====================================================================
  const qIn = $('#q');
  qIn.addEventListener('input', () => { S.q = qIn.value; $('#q-wrap').classList.toggle('has', !!S.q); renderList(); buscaDentro(); });
  $('#q-clear').onclick = () => { qIn.value = ''; S.q = ''; $('#q-wrap').classList.remove('has'); renderList(); qIn.focus(); };
  // Lo que está en las notas o en el nombre de un campo lo busca TurboVAULT, que solo dice dónde.
  const buscaDentro = debounce(async () => {
    const q = S.q.trim();
    if (q.length < 2) return;
    let l;
    try { l = await call('find', { q }); } catch { return; }
    if (S.q.trim() !== q) return;
    S.found = new Map(l.map((x) => [x.id, x.where]));
    S.foundQ = q;
    renderList();
  }, 150);
  /** Dónde se ha encontrado, si no es en lo que se ve. Mientras llega lo nuevo vale lo de antes. */
  const dentro = (id) => { const q = S.q.trim(); return q && S.foundQ && q.startsWith(S.foundQ) ? S.found.get(id) || '' : ''; };
  $('#sort').onchange = (e) => { S.sort = e.target.value; renderList(); call('setSettings', { sortBy: S.sort }).then((s) => (S.settings = s)).catch(() => {}); };
  /** El orden que se dejó puesto la última vez. */
  function poneOrden() {
    const o = S.settings && S.settings.sortBy;
    if (o && o !== S.sort) { S.sort = o; $('#sort').value = o; if (S.state && S.state.unlocked) renderList(); }
  }
  $('#add').onclick = () => openEditor(null);

  const coincide = (i, q) => {
    const hay = fold(`${i.title} ${i.username || ''} ${(i.urls || []).join(' ')} ${(i.tags || []).join(' ')} ${i.type === 'card' ? `${brandName(i.brand)} ${i.last4 || ''}` : ''}`);
    return fold(q).trim().split(/\s+/).every((w) => hay.includes(w));
  };

  function visibleItems() {
    let list = S.filter === 'trash' ? S.trash.slice() : S.items.slice();
    switch (S.filter) {
      case 'fav': list = list.filter((i) => i.fav); break;
      case 'login': list = list.filter(isLogin); break;
      case 'note': list = list.filter((i) => i.type === 'note'); break;
      case 'card': list = list.filter((i) => i.type === 'card'); break;
      case 'otp': list = list.filter((i) => i.hasTotp); break;
      default: if (S.filter.startsWith('tag:')) { const t = S.filter.slice(4); list = list.filter((i) => (i.tags || []).includes(t)); }
    }
    if (S.q.trim()) list = list.filter((i) => coincide(i, S.q) || dentro(i.id));
    const byName = (a, b) => a.title.localeCompare(b.title, 'es', { sensitivity: 'base' });
    switch (S.sort) {
      case 'used': list.sort((a, b) => (b.used || 0) - (a.used || 0) || byName(a, b)); break;
      case 'updated': list.sort((a, b) => (b.updated || 0) - (a.updated || 0) || byName(a, b)); break;
      case 'weak': list.sort((a, b) => (a.hasPassword ? a.score : 9) - (b.hasPassword ? b.score : 9) || byName(a, b)); break;
      default: list.sort(byName);
    }
    return list;
  }

  function renderList() {
    if (S.view !== 'items') return;
    const list = visibleItems();
    const trash = S.filter === 'trash';
    $('#count').textContent = list.length ? `${list.length} ${list.length === 1 ? 'entrada' : 'entradas'}` : '';
    $('#add').hidden = trash;
    renderBanners();
    if (!list.length) {
      const empty = trash ? ['trash', 'La papelera está vacía', 'Lo que borres se queda aquí 30 días por si te arrepientes.']
        : S.q ? ['all', 'Nada coincide', 'Prueba con otra palabra.']
        : S.filter === 'otp' ? ['otp', 'Aún no hay ninguno', 'Algunas webs, además de la contraseña, piden un número que cambia cada 30 segundos. Para tenerlo aquí, edita la entrada de esa web y pulsa «Leer QR» cuando te enseñe el cuadradito de puntos.']
        : S.filter === 'card' ? ['card', 'Sin tarjetas', 'Guárdalas aquí y la extensión las rellenará al pagar en una web (pidiéndote antes la contraseña maestra).']
        : S.items.length ? ['all', 'Nada por aquí', 'Esta lista está vacía.']
        : ['key', 'Tu bóveda está vacía', 'Añade tu primera contraseña, impórtalas de Chrome o deja que la extensión las guarde al iniciar sesión.'];
      $('#list').innerHTML = `<div class="empty">${ic(empty[0])}<b>${esc(empty[1])}</b><p>${esc(empty[2])}</p>
        ${!S.items.length && !trash && !S.q ? `<div class="row-btns"><button class="btn primary sm" id="em-add">${ic('plus')}Nueva entrada</button><button class="btn ghost sm" id="em-imp">${ic('download')}Importar de Chrome</button></div>` : ''}</div>`;
      if (S.filter === 'card' && !S.q) {
        $('#list .empty').insertAdjacentHTML('beforeend', `<div class="row-btns"><button class="btn primary sm" id="em-card">${ic('plus')}Nueva tarjeta</button></div>`);
        $('#em-card').onclick = () => openEditor(null, { type: 'card' });
      }
      const a = $('#em-add'), b = $('#em-imp');
      if (a) a.onclick = () => openEditor(null);
      if (b) b.onclick = () => { go('io'); importFlow(); };
      pintaMarcas();
      return;
    }
    let h = '';
    if (trash) h += `<div style="display:flex;justify-content:flex-end;padding:0 0 8px"><button class="btn ghost xs danger-txt" id="empty-trash">${ic('trash')}Vaciar papelera</button></div>`;
    const codigosA = S.filter === 'otp', llevar = !trash && !codigosA && S.items.some((i) => (i.tags || []).length); // solo se arrastra si hay dónde soltarla
    if (codigosA) h += '<p class="nota-l">Algunas webs, además de la contraseña, piden un número que cambia cada 30 segundos. Estos son los tuyos: pulsa uno para copiarlo. <button class="link" id="cod-ver" hidden>Volver a enseñarlos</button></p>';
    for (const it of list) {
      if (codigosA) {
        h += `<div class="row-i cod-i ${S.sel === it.id ? 'sel' : ''}" data-id="${esc(it.id)}" tabindex="0">${avatar(it)}
          <div class="t"><b><span>${esc(it.title)}</span></b><small>${esc(it.username || (it.urls && it.urls[0] ? hostOf(it.urls[0]) : '') || '—')}</small></div>
          <button class="cod" data-act="cod" title="Copiar este código"><span class="code">••• •••</span><small></small><i><b></b></i></button></div>`;
        continue;
      }
      const exp = it.type === 'card' ? expShort(it.exp) : '';
      const aqui = !coincide(it, S.q) && dentro(it.id);
      const sub = aqui ? aqui[0].toUpperCase() + aqui.slice(1)
        : it.type === 'note' ? 'Nota segura'
        : it.type === 'card' ? `${cardLine(it)}${exp ? ` · ${isExpired(it.exp) ? 'caducada' : 'caduca'} ${exp}` : ''}`
        : (it.username || (it.urls && it.urls[0] ? hostOf(it.urls[0]) : '') || '—');
      const dots = [];
      if (it.type === 'card' && isExpired(it.exp)) dots.push('<i class="weak" title="Caducada"></i>');
      else if (it.type === 'card' && mesesQuedan(it.exp) <= 2) dots.push('<i class="soon" title="Caduca pronto"></i>');
      if (it.hasPassword && it.score <= 1) dots.push('<i class="weak" title="Contraseña débil"></i>');
      if (it.hasTotp) dots.push('<i class="otp" title="Con 2FA"></i>');
      const acts = trash
        ? `<button class="ibtn" data-act="untrash" title="Restaurar">${ic('undo')}</button>`
        : it.type === 'note' ? '' : it.type === 'card' ? `<button class="ibtn" data-act="cnum" title="Copiar el número">${ic('card')}</button>` : `${it.username ? `<button class="ibtn" data-act="cuser" title="Copiar usuario">${ic('user')}</button>` : ''}${it.hasPassword ? `<button class="ibtn" data-act="cpass" title="Copiar contraseña">${ic('key')}</button>` : ''}`;
      const doble = trash ? '' : it.hasPassword ? 'Doble clic: copiar la contraseña' : it.type === 'card' ? 'Doble clic: copiar el número' : '';
      h += `<div class="row-i ${S.sel === it.id ? 'sel' : ''}" data-id="${esc(it.id)}" tabindex="0"${llevar ? ' draggable="true"' : ''}>
        ${avatar(it)}
        <div class="t" ${doble ? `title="${doble}"` : ''}><b><span>${esc(it.title)}</span>${it.fav ? ic('star') : ''}</b><small>${esc(sub)}</small></div>
        <div class="meta"><div class="dots">${dots.join('')}</div>${acts}</div></div>`;
    }
    $('#list').classList.toggle('larga', list.length > 150);
    $('#list').innerHTML = h;
    const et = $('#empty-trash');
    if (et) et.onclick = emptyTrash;
    pintaMarcas();
    if (codigosA) {
      $('#cod-ver').onclick = () => { codHasta = Date.now() + verSeg() * 1000; tickCodigos(); };
      if (!codTimer) { codHasta = Date.now() + verSeg() * 1000; codTimer = setInterval(tickCodigos, 1000); }
      if (list.some((i) => !codigos.has(i.id))) traeCodigos();
      tickCodigos();
    }
  }

  // ---------- códigos 2FA ----------
  // Se ven el mismo tiempo que una contraseña destapada; luego se tapan (y se pueden seguir copiando).
  const codigos = new Map();
  let codTimer = 0, codHasta = 0, codPide = false;
  async function traeCodigos() {
    if (codPide) return;
    codPide = true;
    try {
      const l = await call('codes'), t = Date.now();
      codigos.clear();
      for (const c of l) codigos.set(c.id, { ...c, fin: t + c.left * 1000 });
    } catch { /* cerrada */ } finally { codPide = false; }
    pintaCodigos();
  }
  function pintaCodigos() {
    const t = Date.now(), tapado = t > codHasta;
    let caduco = false;
    $$('.cod', $('#list')).forEach((b) => {
      const c = codigos.get(b.closest('.row-i').dataset.id);
      if (!c) return;
      const quedan = Math.max(0, Math.ceil((c.fin - t) / 1000)), sig = quedan < 5; // para lo que queda, ya sirve más el siguiente
      if (!quedan) caduco = true;
      b.classList.toggle('sig', sig);
      $('.code', b).textContent = tapado ? '••• •••' : fmtOtp(sig ? c.next : c.code);
      $('small', b).textContent = sig ? `el siguiente, en ${quedan} s` : `${quedan} s`;
      $('i b', b).style.width = `${(100 * quedan) / (c.period || 30)}%`;
    });
    const v = $('#cod-ver');
    if (v) v.hidden = !tapado;
    return caduco;
  }
  function tickCodigos() {
    if (S.view !== 'items' || S.filter !== 'otp' || !S.state || !S.state.unlocked) { clearInterval(codTimer); codTimer = 0; codigos.clear(); return; }
    if (pintaCodigos()) traeCodigos();
  }

  // ---------- marcar varias ----------
  function pintaMarcas() {
    const bar = $('#sel-bar'), n = S.marks.size, trash = S.filter === 'trash';
    $$('.row-i', $('#list')).forEach((x) => x.classList.toggle('mark', S.marks.has(x.dataset.id)));
    bar.hidden = !n;
    if (!n) { bar.innerHTML = ''; return; }
    const fav = [...S.marks].every((id) => (findItem(id) || {}).fav);
    bar.innerHTML = `<b>${plural(n, 'marcada', 'marcadas')}</b><span class="grow"></span>${trash
      ? `<button class="btn ghost xs" id="sb-un">${ic('undo')}Restaurar</button><button class="btn ghost xs danger-txt" id="sb-purge">${ic('trash')}Borrar para siempre</button>`
      : `<button class="btn ghost xs" id="sb-fav">${ic('star')}${fav ? 'Quitar de favoritas' : 'Favoritas'}</button><button class="btn ghost xs danger-txt" id="sb-del">${ic('trash')}Borrar</button>`}
      <button class="ibtn sm" id="sb-x" title="Quitar las marcas (Esc)">${ic('x')}</button>`;
    const on = (sel, fn) => { const b = $(sel); if (b) b.onclick = fn; };
    on('#sb-un', () => varias('untrash')); on('#sb-purge', () => varias('purge'));
    on('#sb-fav', () => varias(fav ? 'unfav' : 'fav')); on('#sb-del', () => varias('delete'));
    on('#sb-x', () => limpiaMarcas());
  }
  function limpiaMarcas(pinta = true) {
    const habia = S.marks.size;
    S.marks.clear(); S.ancla = null;
    if (habia && (pinta || S.view === 'items')) pintaMarcas();
  }
  /** Marca desde la última que se tocó hasta esta. */
  function marcaHasta(id) {
    const l = visibleItems().map((i) => i.id), b = l.indexOf(id);
    let a = l.indexOf(S.ancla || S.sel);
    if (a < 0) a = b;
    S.ancla = l[a];
    S.marks = new Set(l.slice(Math.min(a, b), Math.max(a, b) + 1));
    pintaMarcas();
  }
  async function varias(que) {
    const ids = [...S.marks], n = ids.length;
    if (!n) return;
    if (que === 'purge' && !(await confirmBox('Borrar para siempre', `${n === 1 ? 'Esta entrada desaparecerá' : `Estas ${n} entradas desaparecerán`} de la bóveda. No se puede deshacer.`, 'Borrar', true))) return;
    const hace = async (x) => {
      await call('bulk', { do: x, ids });
      if (/delete|purge|untrash/.test(x) && ids.includes(S.sel)) { S.sel = null; S.detail = null; }
      await loadItems(); await refrescaFicha(); renderDetail();
    };
    try {
      await hace(que);
      limpiaMarcas();
      const dice = { delete: ['Movida a la papelera', 'movidas a la papelera'], purge: ['Borrada', 'borradas'], untrash: ['Restaurada', 'restauradas'], fav: ['Ya es favorita', 'ya son favoritas'], unfav: ['Ya no es favorita', 'ya no son favoritas'] }[que];
      toast(n === 1 ? dice[0] : `${n} ${dice[1]}`, 'ok', que === 'delete' ? { ttl: 6000, action: 'Deshacer', onAction: () => hace('untrash').catch(fail) } : {});
    } catch (e) { fail(e); }
  }

  function renderBanners() {
    const b = $('#banners');
    let h = '';
    const st = S.settings;
    if (S.state && S.state.extBad) {
      h += `<div class="banner" style="background:color-mix(in srgb, var(--bad) 9%, transparent);border-color:color-mix(in srgb, var(--bad) 35%, transparent);color:var(--bad)">${ic('warn')}<div class="grow"><b>La extensión del navegador ha sido modificada</b> (${esc(S.state.extBad)}). No recibe contraseñas hasta que la reinstales.</div>
        <button class="btn xs ghost" id="bn-ext">Reinstalar</button></div>`;
    }
    if (S.filter === 'all' && S.items.length >= 3 && st && !((st.backupQuiet || 0) > Date.now())) {
      const l = st.backups || [], pone = (texto, boton) => {
        h += `<div class="banner">${ic('usb')}<div class="grow">${texto}</div>
          <button class="btn xs ghost" id="bn-go">${boton}</button><button class="ibtn" id="bn-x" title="Ahora no (no lo vuelve a decir en una semana)">${ic('x')}</button></div>`;
      };
      if (!l.length) pone('<b>Aún no tienes copia automática.</b> Si pierdes o se rompe el PC, perderías tus contraseñas.', 'Configurar');
      else if (l.every((t) => t.lastError)) { // si alguna carpeta está al día, no hay nada que avisar
        const ult = Math.max(...l.map((t) => t.lastCopy || 0)), dias = Math.floor((Date.now() - ult) / 864e5);
        if (!ult || dias >= 14) {
          const fuera = l.find((t) => /conectad/i.test(t.lastError)); // si no es eso (el disco lleno…), se dice lo que pasa
          pone(`<b>${ult ? `Hace ${dias} días que no se hace copia.` : 'Todavía no se ha hecho ninguna copia.'}</b> ${fuera ? `Conecta ${fuera.label ? `«${esc(fuera.label)}»` : 'el disco donde se guarda'} y se hará sola.` : esc(l[0].lastError)}`, 'Ver');
        }
      }
    }
    b.innerHTML = h;
    const g = $('#bn-go'), x = $('#bn-x'), be = $('#bn-ext');
    if (be) be.onclick = setupExtension;
    if (g) g.onclick = () => go('backup');
    if (x) x.onclick = async () => { try { S.settings = await call('setSettings', { backupQuiet: Date.now() + 7 * 864e5 }); renderBanners(); } catch (e) { fail(e); } };
  }

  $('#list').addEventListener('click', (e) => {
    const row = e.target.closest('.row-i');
    if (!row) return;
    const act = e.target.closest('[data-act]');
    if (act) {
      e.stopPropagation();
      const id = row.dataset.id;
      if (act.dataset.act === 'cuser') copyField(id, 'username');
      if (act.dataset.act === 'cpass') copyField(id, 'password');
      if (act.dataset.act === 'cnum') copyField(id, 'card:number');
      if (act.dataset.act === 'cod') copyField(id, act.classList.contains('sig') ? 'totp:next' : 'totp', act);
      if (act.dataset.act === 'untrash') untrash(id);
      return;
    }
    const id = row.dataset.id;
    if (e.shiftKey) { marcaHasta(id); return; }
    if (e.ctrlKey) {
      if (!S.marks.size && S.sel && S.sel !== id && $(`.row-i[data-id="${CSS.escape(S.sel)}"]`)) S.marks.add(S.sel); // la que ya estaba elegida también cuenta
      if (!S.marks.delete(id)) S.marks.add(id);
      S.ancla = id;
      pintaMarcas();
      return;
    }
    limpiaMarcas();
    select(id);
  });
  $('#list').addEventListener('dragstart', (e) => {
    const row = e.target.closest && e.target.closest('.row-i[draggable]');
    if (!row) return;
    const id = row.dataset.id;
    arrastrando = S.marks.has(id) ? [...S.marks] : [id];
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('application/x-turbovault', '1'); // sin nada dentro: fuera de aquí no sirve
    document.body.classList.add('llevando');
  });
  document.addEventListener('dragend', () => { arrastrando = []; document.body.classList.remove('llevando'); });
  $('#list').addEventListener('dblclick', (e) => {
    const row = e.target.closest('.row-i');
    if (row && S.filter !== 'trash' && !e.ctrlKey && !e.shiftKey && !e.target.closest('[data-act]')) { const it = findItem(row.dataset.id); if (it && it.hasPassword) copyField(it.id, 'password'); else if (it && it.type === 'card') copyField(it.id, 'card:number'); }
  });
  $('#list').addEventListener('contextmenu', (e) => {
    const row = e.target.closest('.row-i');
    if (!row) return;
    const it = findItem(row.dataset.id);
    if (!it) return;
    if (S.marks.size > 1 && S.marks.has(it.id)) { // el menú es para todas las marcadas
      const n = S.marks.size;
      ctxMenu(e.clientX, e.clientY, S.filter === 'trash' ? [
        { icon: 'undo', label: `Restaurar las ${n}`, run: () => varias('untrash') },
        { icon: 'trash', label: `Borrar las ${n} para siempre`, danger: true, run: () => varias('purge') },
      ] : [
        { icon: 'star', label: `Marcar las ${n} como favoritas`, run: () => varias('fav') },
        { icon: 'trash', label: `Mover las ${n} a la papelera`, danger: true, run: () => varias('delete') },
      ]);
      return;
    }
    limpiaMarcas();
    select(it.id);
    if (S.filter === 'trash') {
      ctxMenu(e.clientX, e.clientY, [
        { icon: 'undo', label: 'Restaurar', run: () => untrash(it.id) },
        { icon: 'trash', label: 'Borrar para siempre', danger: true, run: () => purge(it.id) },
      ]);
      return;
    }
    const items = [];
    if (it.username) items.push({ icon: 'user', label: 'Copiar usuario (Ctrl+B)', run: () => copyField(it.id, 'username') });
    if (it.hasPassword) items.push({ icon: 'key', label: 'Copiar contraseña (Ctrl+C)', run: () => copyField(it.id, 'password') });
    if (it.hasTotp) items.push({ icon: 'otp', label: 'Copiar código 2FA (Ctrl+Mayús+C)', run: () => copyField(it.id, 'totp') });
    if (it.type === 'card') {
      items.push({ icon: 'card', label: 'Copiar el número (Ctrl+C)', run: () => copyField(it.id, 'card:number') });
      items.push({ icon: 'shield', label: 'Copiar el CVC', run: () => copyField(it.id, 'card:cvc') });
    }
    if (items.length) items.push('-');
    items.push({ icon: 'edit', label: 'Editar', run: () => editSelected() });
    items.push({ icon: 'star', label: it.fav ? 'Quitar de favoritas' : 'Marcar como favorita', run: () => toggleFav(it) });
    items.push('-');
    items.push({ icon: 'trash', label: 'Mover a la papelera', danger: true, run: () => del(it.id) });
    ctxMenu(e.clientX, e.clientY, items);
  });

  async function select(id) {
    if (S.sel === id && S.detail) return;
    S.sel = id;
    S.reveal = false;
    S.detail = null;
    clearTimeout(S.notesTimer);
    $$('.row-i').forEach((r) => r.classList.toggle('sel', r.dataset.id === id));
    renderDetail();
    try {
      const d = await call('get', { id });
      if (S.sel !== id) return;
      S.detail = d;
      renderDetail();
    } catch (e) { fail(e); }
  }

  // =====================================================================
  // detalle
  // =====================================================================
  let otpTimer = 0;
  function stopOtp() { clearInterval(otpTimer); otpTimer = 0; }

  function renderDetail() {
    const el = $('#detail');
    stopOtp();
    if (!S.sel) {
      el.innerHTML = `<div class="empty-d">${ic('shieldOk')}<b>Elige una entrada</b>${S.filter === 'trash' ? '' : '<span>O pulsa «Nueva» para guardar una contraseña.</span>'}<button class="link" id="d-keys">Atajos de teclado (?)</button></div>`;
      $('#d-keys').onclick = atajos;
      return;
    }
    const base = findItem(S.sel);
    if (!base) { el.innerHTML = ''; return; }
    const d = S.detail;
    const it = d ? d.item : base;
    const sec = d ? d.secret : null;
    const trash = !!it.deleted;
    const host = it.urls && it.urls[0] ? hostOf(it.urls[0]) : '';
    let h = `<div class="d-hero"><div class="d-id">${avatar(it, 'lg')}
      <div class="txt"><h2>${esc(it.title)}</h2><div class="sub">${esc(it.type === 'note' ? 'Nota segura' : it.type === 'card' ? cardLine(it) : host || 'Sin web')}</div></div>
      ${trash ? '' : `<button class="ibtn star ${it.fav ? 'on' : ''}" id="d-fav" title="Favorita">${ic('star')}</button>`}
      ${trash ? '' : `<button class="ibtn" id="d-more" title="Más">${ic('more')}</button>`}</div>`;
    const chips = [];
    if (it.hasPassword) chips.push(`<span class="chip s${it.score}">${ic('shield')}${SCORE_LABEL[it.score] || ''}</span>`);
    if (it.hasTotp) chips.push(`<span class="chip cy">${ic('otp')}2FA</span>`);
    if (it.type === 'card' && it.exp) chips.push(isExpired(it.exp) ? `<span class="chip s1">${ic('clock')}Caducada (${esc(expShort(it.exp))})</span>` : `<span class="chip ${mesesQuedan(it.exp) <= 2 ? 's2' : ''}">${ic('clock')}Caduca ${esc(expShort(it.exp))}</span>`);
    if (it.uses) chips.push(`<span class="chip">${ic('zap')}Usada ${it.uses} ${it.uses === 1 ? 'vez' : 'veces'}</span>`);
    if (trash) chips.push(`<span class="chip s1">${ic('trash')}En la papelera</span>`);
    for (const t of it.tags || []) chips.push(`<button class="chip tag" data-tagf="${esc(t)}" title="Ver las que tienen esta etiqueta">${ic('tag')}${esc(t)}</button>`);
    if (chips.length) h += `<div class="d-chips">${chips.join('')}</div>`;
    h += trash
      ? `<div class="d-actions"><button class="btn primary sm" id="d-untrash">${ic('undo')}Restaurar</button><button class="btn ghost sm danger-txt" id="d-purge">${ic('trash')}Borrar para siempre</button></div>`
      : `<div class="d-actions"><button class="btn primary sm" id="d-edit">${ic('edit')}Editar</button>${host ? `<button class="btn ghost sm" id="d-open" title="Abrir la web">${ic('link')}Abrir web</button>` : ''}</div>`;
    h += '</div>';

    if (!d) {
      el.innerHTML = h + '<div class="d-sec"><div class="spinner"></div></div>';
      bindDetail(it);
      return;
    }
    // campos
    if (it.type === 'card') {
      h += cardSection(it, sec.card || {});
    } else if (it.type !== 'note') {
      h += '<div class="d-sec">';
      h += `<div class="frow"><div><div class="k">Usuario</div><div class="v ${it.username ? '' : 'none'}">${esc(it.username || 'Sin usuario')}</div></div>
        <div class="acts">${it.username ? `<button class="ibtn" data-copy="username" title="Copiar">${ic('copy')}</button>` : ''}</div></div>`;
      if (sec.password) {
        h += `<div class="frow"><div style="min-width:0"><div class="k">Contraseña</div><div class="v mono ${S.reveal ? 'reveal' : 'secret'}" id="d-pw">${S.reveal ? colorPw(sec.password) : '•'.repeat(Math.min(16, sec.password.length))}</div></div>
          <div class="acts"><button class="ibtn" id="d-eye" title="${S.reveal ? 'Ocultar' : 'Ver'}">${ic(S.reveal ? 'eyeOff' : 'eye')}</button><button class="ibtn" data-copy="password" title="Copiar">${ic('copy')}</button></div></div>`;
      }
      if (d.totp) {
        h += `<div class="frow"><div><div class="k">Código 2FA ${que('2fa')}</div><div class="otp" id="d-otp"><span class="code">${esc(fmtOtp(d.totp.code))}</span>
          <svg class="ring" viewBox="0 0 20 20"><circle class="bgc" cx="10" cy="10" r="7.5" stroke-width="3" stroke="color-mix(in srgb, var(--velo) 12%, transparent)"/><circle class="fg" id="otp-ring" cx="10" cy="10" r="7.5" stroke-width="3" stroke-dasharray="47.12"/></svg></div></div>
          <div class="acts"><button class="ibtn" data-copy="totp" title="Copiar">${ic('copy')}</button></div></div>`;
      }
      h += '</div>';
      if (it.urls && it.urls.length) {
        h += `<div class="d-sec"><div class="sec-h"><span class="label">Webs</span></div><div class="urls">`;
        for (const u of it.urls) {
          const insecure = /^http:\/\//i.test(u);
          h += `<div class="url">${insecure ? `<span class="warn" title="Sin https: la contraseña viaja sin cifrar">${ic('warn')}</span>` : ''}<span class="grow" title="Clic para copiar" data-curl="${esc(u)}">${esc(u)}</span><button class="ibtn sm" data-ourl="${esc(u)}" title="Abrir">${ic('link')}</button></div>`;
        }
        h += '</div></div>';
      }
    }
    if (sec.notes) {
      h += `<div class="d-sec"><div class="sec-h"><span class="label">Notas</span><button class="ibtn" data-copy="notes" title="Copiar">${ic('copy')}</button></div>
        <div class="notes-box ${it.type === 'note' || S.reveal ? '' : 'blur'}" id="d-notes" title="Clic para ver">${esc(sec.notes)}</div></div>`;
    }
    if (sec.recovery && sec.recovery.length) {
      const quedan = sec.recovery.filter((c) => !c.used).length;
      h += `<div class="d-sec"><div class="sec-h"><span class="label">Códigos de recuperación ${que('recuperacion')}</span><span class="mini">${quedan === 1 ? 'queda' : 'quedan'} ${quedan} de ${sec.recovery.length}</span>
          <button class="ibtn" id="d-eyer" title="${S.reveal ? 'Ocultar' : 'Ver'}">${ic(S.reveal ? 'eyeOff' : 'eye')}</button></div>
        ${quedan <= 2 && !trash ? `<div class="warn-box">${quedan ? `Solo ${quedan === 1 ? 'te queda uno' : 'te quedan dos'}.` : 'Ya los has usado todos.'} Entra en la web, pide códigos nuevos y cámbialos aquí con «Editar».</div>` : ''}
        <div class="recs">${sec.recovery.map((c, i) => `<button class="rec ${c.used ? 'used' : ''}" data-rec="${i}" title="${c.used ? 'Ya usado. Clic si en realidad no lo has gastado' : 'Copiarlo y tacharlo: cada uno vale una sola vez'}">${S.reveal ? esc(c.code) : '••••••••'}</button>`).join('')}</div></div>`;
    }
    if (sec.fields && sec.fields.length) {
      h += `<div class="d-sec"><div class="sec-h"><span class="label">Campos</span></div>`;
      sec.fields.forEach((f, i) => {
        const hidden = f.hidden && !S.reveal;
        h += `<div class="frow"><div style="min-width:0"><div class="k">${esc(f.name || 'Campo')}</div><div class="v ${f.hidden ? 'mono' : ''} ${hidden ? 'secret' : ''}">${hidden ? '••••••••' : esc(f.value)}</div></div>
          <div class="acts"><button class="ibtn" data-copy="field:${i}" title="Copiar">${ic('copy')}</button></div></div>`;
      });
      h += '</div>';
    }
    if (sec.history && sec.history.length) {
      h += `<div class="d-sec"><div class="sec-h"><span class="label">Contraseñas anteriores</span><span class="mini">${sec.history.length}</span></div><div class="hist">`;
      sec.history.forEach((o, i) => {
        h += `<div class="frow"><div style="min-width:0"><div class="k">Hasta el ${esc(fmtDate(o.until))}</div><div class="v mono ${S.reveal ? 'reveal' : 'secret'}">${S.reveal ? esc(o.password) : '••••••••'}</div></div>
          <div class="acts">${trash ? '' : `<button class="btn ghost xs" data-back="${i}" title="Vuelve a ser la contraseña de esta entrada. La de ahora pasa a esta lista">Volver a esta</button>`}<button class="ibtn" data-copy="history:${i}" title="Copiar">${ic('copy')}</button></div></div>`;
      });
      h += '</div></div>';
    }
    h += `<div class="d-sec"><div class="facts">
      <div class="fact"><b>${esc(fmtDate(it.created))}</b><span>Creada</span></div>
      <div class="fact"><b>${esc(fmtDate(it.updated))}</b><span>Modificada</span></div>
      ${it.pwChanged && it.type !== 'card' ? `<div class="fact"><b>${esc(fmtDate(it.pwChanged))}</b><span>Contraseña cambiada</span></div>` : ''}
      <div class="fact"><b>${esc(it.used ? fmtDate(it.used) : 'Nunca')}</b><span>Último uso</span></div></div></div>`;
    el.innerHTML = h;
    bindDetail(it);
    if (d.totp) startOtp(it.id, d.totp);
  }

  // La tarjeta dibujada y sus datos (el número y el CVC tapados hasta pulsar el ojo).
  function cardSection(it, c) {
    const num = digits(c.number);
    const shown = S.reveal ? groupNum(num) : `•••• •••• •••• ${num.slice(-4)}`;
    const exp = c.expMonth ? `${c.expMonth}/${(c.expYear || '').slice(-2)}` : '';
    let h = `<div class="d-sec"><div class="ccard" style="--cc:${brandBg(it.brand)}">
      <div class="top"><i class="chipi"></i><span class="brand">${esc(brandName(it.brand))}</span></div>
      <div class="num">${esc(shown)}</div>
      <div class="bot"><div><span>Titular</span><b>${esc(c.holder || '—')}</b></div><div><span>Caduca</span><b>${esc(exp || '—')}</b></div></div></div>`;
    const row = (k, v, copy, opts = {}) => `<div class="frow"><div style="min-width:0"><div class="k">${k}</div><div class="v ${opts.cls || ''}">${v}</div></div>
      <div class="acts">${opts.eye ? `<button class="ibtn" id="d-eye" title="${S.reveal ? 'Ocultar' : 'Ver'}">${ic(S.reveal ? 'eyeOff' : 'eye')}</button>` : ''}${copy ? `<button class="ibtn" data-copy="${copy}" title="Copiar">${ic('copy')}</button>` : ''}</div></div>`;
    h += row('Número', esc(shown), num ? 'card:number' : '', { cls: 'mono ' + (S.reveal ? 'reveal' : 'secret'), eye: !!num });
    h += row('Titular', c.holder ? esc(c.holder) : 'Sin titular', c.holder ? 'card:holder' : '', { cls: c.holder ? '' : 'none' });
    h += row('Caducidad', exp ? esc(exp) : 'Sin caducidad', exp ? 'card:exp' : '', { cls: exp ? 'mono' : 'none' });
    if (c.cvc) h += row('Código de seguridad (CVC)', S.reveal ? esc(c.cvc) : '•••', 'card:cvc', { cls: 'mono ' + (S.reveal ? 'reveal' : 'secret') });
    if (c.pin) h += row('PIN · nunca se rellena en una web', S.reveal ? esc(c.pin) : '••••', 'card:pin', { cls: 'mono ' + (S.reveal ? 'reveal' : 'secret') });
    return h + '</div>';
  }

  const fmtOtp = (c) => (c.length === 6 ? c.slice(0, 3) + ' ' + c.slice(3) : c);
  function colorPw(p) {
    return [...p].map((ch) => (/\d/.test(ch) ? `<span class="d">${esc(ch)}</span>` : /[^\p{L}\d]/u.test(ch) ? `<span class="s">${esc(ch)}</span>` : esc(ch))).join('');
  }

  function startOtp(id, t) {
    let code = t.code, left = t.left, period = t.period || 30;
    const tick = async () => {
      const ring = $('#otp-ring'), box = $('#d-otp');
      if (!ring || S.sel !== id) { stopOtp(); return; }
      ring.style.strokeDashoffset = String(47.12 * (1 - left / period));
      box.classList.toggle('soon', left <= 5);
      $('.code', box).textContent = fmtOtp(code);
      left--;
      if (left < 0) {
        try { const n = await call('totp', { id }); code = n.code; left = n.left; period = n.period; } catch { stopOtp(); }
      }
    };
    tick();
    otpTimer = setInterval(tick, 1000);
  }

  function bindDetail(it) {
    const on = (sel, fn) => { const b = $(sel); if (b) b.onclick = fn; };
    on('#d-fav', () => toggleFav(it));
    on('#d-edit', () => editSelected());
    on('#d-untrash', () => untrash(it.id));
    on('#d-purge', () => purge(it.id));
    on('#d-open', () => abreWeb(it.urls[0]));
    on('#d-eye', () => toggleReveal());
    on('#d-eyer', () => toggleReveal());
    on('#d-notes', () => {
      if (it.type === 'note' || S.reveal || String(getSelection())) return;
      const caja = $('#d-notes');
      clearTimeout(S.notesTimer);
      caja.classList.toggle('blur');
      if (!caja.classList.contains('blur')) S.notesTimer = setTimeout(() => caja.classList.add('blur'), verSeg() * 1000);
    });
    on('#d-more', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      const items = [
        { icon: 'copy', label: 'Duplicar', run: () => duplicate() },
        { icon: 'trash', label: 'Mover a la papelera', danger: true, run: () => del(it.id) },
      ];
      ctxMenu(r.left - 180, r.bottom + 6, items);
    });
    $$('[data-copy]', $('#detail')).forEach((b) => (b.onclick = () => copyField(it.id, b.dataset.copy, b)));
    $$('[data-tagf]', $('#detail')).forEach((b) => (b.onclick = () => go('items', 'tag:' + b.dataset.tagf)));
    $$('[data-back]', $('#detail')).forEach((b) => (b.onclick = () => vuelveA(it.id, +b.dataset.back)));
    $$('[data-rec]', $('#detail')).forEach((b) => (b.onclick = () => usaCodigo(it.id, +b.dataset.rec)));
    $$('[data-curl]', $('#detail')).forEach((b) => (b.onclick = async () => { try { await call('copyText', { text: b.dataset.curl, secret: false }); toast('Web copiada'); } catch (e) { fail(e); } }));
    $$('[data-ourl]', $('#detail')).forEach((b) => (b.onclick = () => abreWeb(b.dataset.ourl)));
  }

  /** Vuelve a leer la ficha abierta, haya cambiado o no. */
  async function relee(id) {
    const d = await call('get', { id });
    if (S.sel === id) { S.detail = d; renderDetail(); }
    return d;
  }
  // Una contraseña de antes vuelve a ser la buena; la de ahora pasa a «Contraseñas anteriores».
  async function vuelveA(id, index) {
    const cambia = async (i, o) => { await call('revert', { id, index: i, until: o.until }); await loadItems(); return relee(id); };
    try {
      const d = await cambia(index, S.detail.secret.history[index]), otra = (d.secret.history || [])[0];
      toast('Esa vuelve a ser la contraseña. La otra queda en «Contraseñas anteriores»', 'ok', { ttl: 7000, ...(otra ? { action: 'Deshacer', onAction: () => cambia(0, otra).catch(fail) } : {}) });
    } catch (e) { fail(e); if (e.code === 'stale') relee(id).catch(() => {}); }
  }
  async function usaCodigo(id, i) {
    const c = S.detail.secret.recovery[i];
    if (!c) return;
    const pon = async (used) => { const r = await call('recovery', { id, code: c.code, used }); await relee(id); return r; };
    try {
      if (c.used) { await pon(false); toast('Ese código vuelve a estar disponible'); return; }
      const r = await pon(true);
      toast(`Código copiado y tachado${r.clearIn ? ` · se borra del portapapeles en ${r.clearIn} s` : ''}`, 'secret', { bar: r.clearIn, ttl: Math.max(8, r.clearIn || 0) * 1000, action: 'No lo he usado', onAction: () => pon(false).catch(fail) });
    } catch (e) { fail(e); }
  }

  const verSeg = () => (S.settings && S.settings.revealSec) || 30;
  // El router, el NAS…: van sin https y es normal.
  const deCasa = (h) => /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/.test(h) || !h.includes('.') || /\.(local|lan|home|internal|localhost|box)$/.test(h);
  async function abreWeb(u) {
    u = u.trim().replace(/^([a-z]+:\/\/)?\*\./i, '$1');
    if (!u.includes('://')) u = 'https://' + u;
    if (/^http:/i.test(u) && !deCasa(hostOf(u)) && !(await confirmBox('Esta web no va cifrada', `<b>${esc(hostOf(u))}</b> no usa https: lo que escribas allí, también la contraseña, se puede ver desde la misma red.`, 'Abrirla igualmente'))) return;
    try { await api.OpenURL(u); } catch (e) { fail(e); }
  }

  function toggleReveal() {
    S.reveal = !S.reveal;
    clearTimeout(S.revealTimer);
    if (S.reveal) S.revealTimer = setTimeout(() => { S.reveal = false; renderDetail(); }, verSeg() * 1000);
    renderDetail();
  }

  async function copyField(id, field, btn) {
    try {
      const r = await call('copy', { id, field });
      if (btn) { btn.classList.add('done'); setTimeout(() => btn.classList.remove('done'), 1200); }
      const what = { username: 'Usuario copiado', password: 'Contraseña copiada', totp: 'Código 2FA copiado', 'totp:next': 'Código 2FA copiado', notes: 'Notas copiadas',
        'card:number': 'Número copiado', 'card:cvc': 'CVC copiado', 'card:holder': 'Titular copiado', 'card:exp': 'Caducidad copiada', 'card:pin': 'PIN copiado' }[field] || 'Copiado';
      if (r && r.clearIn) toast(`${what} · se borra del portapapeles en ${r.clearIn} s`, 'secret', { bar: r.clearIn });
      else toast(what);
    } catch (e) { fail(e); }
  }

  async function toggleFav(it) {
    try { await call('fav', { id: it.id, on: !it.fav }); await loadItems(); if (S.detail && S.detail.item.id === it.id) S.detail.item.fav = !it.fav; renderDetail(); } catch (e) { fail(e); }
  }
  async function del(id) {
    try {
      await call('delete', { id });
      if (S.sel === id) { S.sel = null; S.detail = null; }
      await loadItems(); renderDetail();
      toast('Movida a la papelera', 'ok', { action: 'Deshacer', onAction: () => untrash(id) });
    } catch (e) { fail(e); }
  }
  async function untrash(id) {
    try { await call('untrash', { id }); await loadItems(); if (S.sel === id) { S.detail = null; select(id); } toast('Restaurada'); } catch (e) { fail(e); }
  }
  async function purge(id) {
    if (!(await confirmBox('Borrar para siempre', 'Esta entrada desaparecerá de la bóveda. No se puede deshacer.', 'Borrar', true))) return;
    try { await call('purge', { id }); S.sel = null; S.detail = null; await loadItems(); renderDetail(); toast('Borrada'); } catch (e) { fail(e); }
  }
  async function emptyTrash() {
    if (!(await confirmBox('Vaciar papelera', S.trash.length === 1 ? 'Se borrará 1 entrada para siempre.' : `Se borrarán ${S.trash.length} entradas para siempre.`, 'Vaciar', true))) return;
    try { await call('emptyTrash'); S.sel = null; S.detail = null; await loadItems(); renderDetail(); toast('Papelera vacía'); } catch (e) { fail(e); }
  }
  async function editSelected() {
    if (!S.sel) return;
    if (!S.detail) await select(S.sel);
    if (S.detail && !S.detail.item.deleted) openEditor(S.detail); // lo de la papelera, primero se restaura
  }
  function duplicate() {
    if (!S.detail) return;
    const d = JSON.parse(JSON.stringify(S.detail));
    d.item.id = ''; d.item.title += ' (copia)';
    for (const k of ['created', 'updated', 'pwChanged', 'used', 'uses']) delete d.item[k]; // empieza de cero
    d.secret.history = [];
    d.secret.recovery = []; // cada código vale una sola vez: no pueden estar en dos sitios
    openEditor(d);
  }

  // =====================================================================
  // editor
  // =====================================================================
  /** Separa la lista de códigos de recuperación tal como la dan las webs: uno por línea, en
   *  columnas, con números delante… Lo que no parece un código (una frase) se deja fuera. */
  function separaCodigos(texto, yaEstaban = new Set()) {
    const limpia = (s) => s.replace(/^\s*(?:[-*•·‣▪☐☑✓✔]|\[[ xX]?\]|\(?\d{1,3}[.)](?=\s|\D)|#?\d{1,2}\s*[:\-–](?=\s))\s*/, '').trim();
    const out = [];
    out.fuera = 0; // líneas en las que no hay ninguno
    for (const linea of String(texto).split(/[\r\n]+/)) {
      if (!linea.trim()) continue;
      if (yaEstaban.has(linea.trim())) { if (!out.includes(linea.trim())) out.push(linea.trim()); continue; }
      const antes = out.length;
      let repe = false;
      for (let p of limpia(linea).split(/\t|\s{2,}|[,;|]/)) {
        p = limpia(p);
        if (!p) continue;
        const g = p.split(' ');
        const varios = g.length > 1 && g.every((x) => /^[\w-]{8,}$/.test(x) && /\d/.test(x)) ? g : [p]; // «abcd-1234 efgh-5678»
        for (const c of varios) {
          if (c.length < 4 || c.length > 80 || !/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(c)) continue;
          const pal = c.split(' ');
          if (!/\d/.test(c) && (pal.length > 1 || !/-|^[A-Z]{6,}$|^[a-z]{8,}$/.test(c))) continue; // sin cifras: solo si es una palabra suelta con pinta de código
          if (pal.length > 1 && pal.filter((x) => !/\d/.test(x)).length > 1) continue; // «Guarda estos 10 codigos»
          if (out.includes(c)) repe = true; else out.push(c);
        }
      }
      if (out.length === antes && !repe) out.fuera++;
    }
    return out;
  }

  /** Lee el código QR de una imagen soltada, pegada o elegida. Devuelve el texto que lleva dentro. */
  async function leeImagenQR(archivo) {
    let img;
    try { img = await createImageBitmap(archivo); } catch { throw new Error('Ese archivo no es una imagen que se pueda leer.'); }
    const k = Math.min(1, 4096 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const c = cv.getContext('2d', { willReadFrequently: true });
    c.fillStyle = 'white'; c.fillRect(0, 0, w, h); // las que tienen el fondo transparente
    c.drawImage(img, 0, 0, w, h);
    img.close();
    const px = c.getImageData(0, 0, w, h).data, gris = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < gris.length; i++, j += 4) gris[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
    let s = '';
    for (let i = 0; i < gris.length; i += 32768) s += String.fromCharCode.apply(null, gris.subarray(i, i + 32768));
    return api.ReadImageQR(btoa(s), w, h);
  }

  function openEditor(d, preset = {}) {
    const isNew = !d || !d.item.id;
    const it = d ? d.item : { type: preset.type || (S.filter === 'note' ? 'note' : S.filter === 'card' ? 'card' : 'login'), title: preset.title || '', urls: [], username: '', fav: false, tags: S.view === 'items' && S.filter.startsWith('tag:') ? [S.filter.slice(4)] : [] };
    const sec = d ? d.secret : { password: preset.password || '', notes: '', totp: '', fields: [] };
    const cd = sec.card || preset.card || {};
    const teniaRec = new Set((sec.recovery || []).map((c) => c.code));
    const gastados = new Set((sec.recovery || []).filter((c) => c.used).map((c) => c.code));
    const urls = it.urls && it.urls.length ? it.urls.slice() : [''];
    const fields = (sec.fields || []).map((f) => ({ ...f }));
    const m = modal({
      title: isNew ? 'Nueva entrada' : 'Editar entrada',
      narrow: false,
      body: `<div class="seg" id="ed-type" style="margin-bottom:14px"><button data-t="login">${ic('key')} Inicio de sesión</button><button data-t="note">${ic('note')} Nota segura</button><button data-t="card">${ic('card')} Tarjeta</button></div>
        <label class="field"><span>Nombre</span><input id="ed-title" value="${esc(it.title)}" placeholder="Ej.: Gmail, Banco, Steam…" spellcheck="false"></label>
        <div class="ed-card">
          <label class="field"><span>Número de la tarjeta</span><input id="ed-cnum" class="mono" inputmode="numeric" value="${esc(groupNum(digits(cd.number)))}" placeholder="1234 5678 9012 3456" spellcheck="false" autocomplete="off">
            <div class="hint" id="ed-cnum-h"></div></label>
          <label class="field"><span>Titular <em>· como va impreso en la tarjeta</em></span><input id="ed-chold" value="${esc(cd.holder || '')}" placeholder="NOMBRE APELLIDO" spellcheck="false" autocomplete="off"></label>
          <div class="grid3">
            <label class="field"><span>Caduca: mes</span><input id="ed-cmon" class="mono" inputmode="numeric" maxlength="2" value="${esc(cd.expMonth || '')}" placeholder="MM" autocomplete="off"></label>
            <label class="field"><span>Año</span><input id="ed-cyear" class="mono" inputmode="numeric" maxlength="4" value="${esc((cd.expYear || '').slice(-2))}" placeholder="AA" autocomplete="off"></label>
            <label class="field"><span>CVC</span><div class="pw"><input id="ed-ccvc" type="password" class="mono" inputmode="numeric" maxlength="4" value="${esc(cd.cvc || '')}" placeholder="123" autocomplete="off">
              <button type="button" class="ibtn in-btn" id="ed-ceye" title="Ver">${ic('eye')}</button></div></label>
          </div>
          <label class="field"><span>PIN <em>· opcional; nunca se rellena en ninguna web</em></span><input id="ed-cpin" type="password" class="mono" inputmode="numeric" value="${esc(cd.pin || '')}" autocomplete="off"></label>
        </div>
        <div class="ed-login">
          <div class="field"><span>Webs <em>· solo la web exacta; escribe *.dominio.com para incluir sus subdominios</em></span><div class="multi" id="ed-urls"></div>
            <button class="btn ghost xs" id="ed-addurl" style="margin-top:6px">${ic('plus')}Otra web</button></div>
          <label class="field"><span>Usuario o correo</span><input id="ed-user" value="${esc(it.username || '')}" spellcheck="false" autocomplete="off"></label>
          <label class="field"><span>Contraseña</span>
            <div class="pw"><input type="password" id="ed-pw" class="mono" value="${esc(sec.password || '')}" spellcheck="false" autocomplete="off">
              <button type="button" class="ibtn in-btn" id="ed-eye" title="Ver">${ic('eye')}</button>
              <button type="button" class="ibtn side-btn" id="ed-gen" title="Generar una contraseña segura">${ic('dice')}</button></div>
            <div class="strength"><i id="ed-bar"></i></div>
            <div class="sinfo"><b id="ed-label">&nbsp;</b><span id="ed-crack"></span></div>
            <div class="hint" id="ed-warn"></div></label>
          <label class="field"><span>Clave 2FA ${que('2fa')} <em>· opcional</em></span>
            <div class="pw con-b"><input id="ed-totp" class="mono" value="${esc(sec.totp || '')}" spellcheck="false" autocomplete="off" placeholder="JBSW Y3DP EHPK 3PXP">
              <button type="button" class="btn ghost sm" id="ed-qr" title="Busca en la pantalla el código QR que te enseña la web">${ic('qr')}Leer QR</button></div>
            <div class="hint" id="ed-qr-h"></div></label>
          <input type="file" id="ed-qrfile" accept="image/*" hidden>
          <div class="field" id="ed-rec-f" hidden><span>Códigos de recuperación ${que('recuperacion')}</span><textarea id="ed-rec" class="inp mono" spellcheck="false" placeholder="Pega aquí la lista entera que te da la web: se separa sola">${esc((sec.recovery || []).map((c) => c.code).join('\n'))}</textarea>
            <div class="hint" id="ed-rec-h"></div></div>
          <button type="button" class="link" id="ed-addrec" style="margin:-10px 0 8px;padding:4px 0">Añadir códigos de recuperación</button>
        </div>
        <label class="field"><span>Notas</span><textarea id="ed-notes" spellcheck="false">${esc(sec.notes || '')}</textarea></label>
        <details class="mas" id="ed-mas" ${(it.tags || []).length || fields.length || it.fav ? 'open' : ''}><summary>Etiquetas, campos extra y favorita</summary>
        <label class="field"><span>Etiquetas <em>· para agrupar: trabajo, casa, juegos… Separadas por comas</em></span><input id="ed-tags" value="${esc((it.tags || []).join(', '))}" spellcheck="false" autocomplete="off">
          <div class="sug" id="ed-tagsug"></div></label>
        <div class="field"><span>Campos extra <em>· PIN, preguntas de seguridad…</em></span><div class="multi" id="ed-fields"></div>
          <button class="btn ghost xs" id="ed-addfield" style="margin-top:6px">${ic('plus')}Añadir campo</button></div>
        <label class="chk"><input type="checkbox" id="ed-fav" ${it.fav ? 'checked' : ''}><span>Favorita</span></label></details>`,
      sucio: () => foto() !== alAbrir,
      foot: `<div class="hint bad left" id="ed-err"></div><button class="btn ghost sm" data-close>Cancelar</button><button class="btn primary sm" id="ed-save" title="También con Intro en cualquier campo de una línea">${ic('ok')}Guardar <kbd>Ctrl+Intro</kbd></button>`,
      onClose: () => { S.sueltaImagen = null; },
    });
    const el = m.el;
    let type = it.type || 'login', alAbrir = '';
    // Lo que hay escrito, para saber si se perdería algo al cerrar (elegir el tipo de una nueva o añadir un hueco vacío no es escribir).
    const foto = () => JSON.stringify([it.id ? type : '', urls.map((u) => u.trim()).filter(Boolean), fields.filter((f) => f.name || f.value), ...$$('input[id], textarea[id]', el).map((x) => (x.type === 'checkbox' ? x.checked : x.value))]);
    const setType = (t) => {
      type = t;
      $$('#ed-type button', el).forEach((b) => b.classList.toggle('on', b.dataset.t === t));
      $('.ed-login', el).hidden = t !== 'login';
      $('.ed-card', el).hidden = t !== 'card';
      $('#ed-title', el).placeholder = t === 'card' ? 'Ej.: Visa del banco (vacío: «Visa •••• 4242»)' : t === 'note' ? 'Ej.: Wifi de casa, licencias…' : 'Ej.: Gmail, Banco, Steam…';
    };
    $$('#ed-type button', el).forEach((b) => (b.onclick = () => setType(b.dataset.t)));
    setType(type);

    const drawUrls = () => {
      $('#ed-urls', el).innerHTML = urls.map((u, i) => `<div class="r"><input class="inp mono" data-u="${i}" value="${esc(u)}" placeholder="https://ejemplo.com" spellcheck="false">
        ${urls.length > 1 ? `<button class="ibtn danger" data-ux="${i}" title="Quitar">${ic('x')}</button>` : ''}</div>`).join('');
      $$('[data-u]', el).forEach((inp) => inp.addEventListener('input', () => { urls[+inp.dataset.u] = inp.value; strength(); }));
      $$('[data-ux]', el).forEach((b) => (b.onclick = () => { urls.splice(+b.dataset.ux, 1); drawUrls(); }));
    };
    drawUrls();
    $('#ed-addurl', el).onclick = () => { urls.push(''); drawUrls(); $$('[data-u]', el).pop().focus(); };

    const drawFields = () => {
      $('#ed-fields', el).innerHTML = fields.map((f, i) => `<div class="cf"><input class="inp" data-fn="${i}" value="${esc(f.name)}" placeholder="Nombre">
        <input class="inp ${f.hidden ? 'mono' : ''}" data-fv="${i}" type="${f.hidden ? 'password' : 'text'}" value="${esc(f.value)}" placeholder="Valor" autocomplete="off">
        <button class="ibtn" data-fh="${i}" title="${f.hidden ? 'Es secreto' : 'Es visible'}">${ic(f.hidden ? 'eyeOff' : 'eye')}</button>
        <button class="ibtn danger" data-fx="${i}" title="Quitar">${ic('x')}</button></div>`).join('');
      $$('[data-fn]', el).forEach((inp) => inp.addEventListener('input', () => (fields[+inp.dataset.fn].name = inp.value)));
      $$('[data-fv]', el).forEach((inp) => inp.addEventListener('input', () => (fields[+inp.dataset.fv].value = inp.value)));
      $$('[data-fh]', el).forEach((b) => (b.onclick = () => { const f = fields[+b.dataset.fh]; f.hidden = !f.hidden; drawFields(); }));
      $$('[data-fx]', el).forEach((b) => (b.onclick = () => { fields.splice(+b.dataset.fx, 1); drawFields(); }));
    };
    drawFields();
    $('#ed-addfield', el).onclick = () => { fields.push({ name: '', value: '', hidden: true }); drawFields(); };

    // ---- clave 2FA: a mano o leyendo el cuadradito ----
    const totp = $('#ed-totp', el), qrH = $('#ed-qr-h', el);
    let otraVez2 = 0;
    const diceQR = (html, cls = '') => { qrH.innerHTML = html; qrH.className = 'hint ' + cls; };
    const miraTotp = debounce(async () => {
      clearTimeout(otraVez2);
      if (!el.isConnected) return;
      const v = totp.value.trim();
      if (!v) { diceQR('Algunas webs, además de la contraseña, piden un número que cambia cada 30 segundos. TurboVAULT puede darte ese número: cuando la web te enseñe el cuadradito con el código QR, pulsa «Leer QR».'); return; }
      try {
        const r = await call('testTotp', { secret: v });
        if (totp.value.trim() !== v || !el.isConnected) return;
        const de = [r.issuer, r.account].filter(Boolean).join(', ');
        diceQR(`${ic('ok')}<span>Funciona${de ? ` (${esc(de)})` : ''}. El número de ahora es <b class="mono">${esc(fmtOtp(r.code))}</b>: si la web te lo pide para terminar, escríbelo allí.${sec.totp && sec.totp !== v ? ' Al guardar, sustituye a la clave que había.' : ''}</span>`, 'bien');
        otraVez2 = setTimeout(miraTotp, r.left * 1000 + 300);
      } catch (e) { if (totp.value.trim() === v) diceQR(esc(e.message), 'warn'); }
    }, 200);
    totp.addEventListener('input', miraTotp);
    miraTotp();
    const leeQR = async (de) => {
      const b = $('#ed-qr', el);
      b.classList.add('busy');
      try {
        totp.value = await de();
        miraTotp();
      } catch (e) {
        diceQR(`${esc(e.message || String(e))}<br>También puedes <button type="button" class="link" id="ed-qrpick">elegir una imagen</button>, pegar aquí una captura (Ctrl+V) o soltarla encima.`, 'warn');
        $('#ed-qrpick', el).onclick = (ev) => { ev.preventDefault(); $('#ed-qrfile', el).click(); };
      } finally { b.classList.remove('busy'); }
    };
    $('#ed-qr', el).onclick = (e) => { e.preventDefault(); leeQR(async () => { S.mirando = true; try { return await api.ReadScreenQR(); } finally { setTimeout(() => (S.mirando = false), 1500); } }); };
    $('#ed-qrfile', el).onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) leeQR(() => leeImagenQR(f)); };
    S.sueltaImagen = (f) => { if (type === 'login') leeQR(() => leeImagenQR(f)); };
    el.addEventListener('paste', (e) => {
      const f = [...((e.clipboardData && e.clipboardData.files) || [])].find((x) => x.type.startsWith('image/'));
      if (f && type === 'login') { e.preventDefault(); leeQR(() => leeImagenQR(f)); }
    });

    // ---- códigos de recuperación ----
    const rec = $('#ed-rec', el);
    const cuentaRec = () => {
      const l = separaCodigos(rec.value, teniaRec), us = l.filter((c) => gastados.has(c)).length;
      $('#ed-rec-h', el).textContent = !rec.value.trim() ? 'Te sirven para entrar si un día no puedes sacar el número. Cada uno vale una sola vez.'
        : l.length ? `${plural(l.length, 'código', 'códigos')}${us ? `, ${plural(us, 'ya usado', 'ya usados')}` : ''}${l.fuera ? ` · ${plural(l.fuera, 'línea no parece un código y no se guarda', 'líneas no parecen códigos y no se guardan')}` : ''}` : 'Ahí no parece haber ningún código.';
      $('#ed-rec-h', el).className = 'hint' + (rec.value.trim() && !l.length ? ' warn' : '');
    };
    const verRec = () => { $('#ed-rec-f', el).hidden = false; $('#ed-addrec', el).hidden = true; cuentaRec(); };
    if (rec.value) verRec();
    $('#ed-addrec', el).onclick = () => { verRec(); rec.focus(); };
    rec.addEventListener('input', cuentaRec);

    // ---- etiquetas: se ofrecen las que ya hay ----
    const tags = $('#ed-tags', el);
    const lasDe = () => tags.value.split(',').map((t) => t.trim()).filter(Boolean);
    const sugiere = () => {
      const puestas = lasDe().map(fold), aMedias = /,\s*$/.test(tags.value) || !tags.value ? '' : fold(lasDe().at(-1) || '');
      const l = etiquetas().map(([t]) => t).filter((t) => !puestas.includes(fold(t)) && (document.activeElement !== tags || fold(t).startsWith(aMedias) || !aMedias));
      $('#ed-tagsug', el).innerHTML = l.slice(0, 8).map((t) => `<button type="button" class="chip tag" data-sug="${esc(t)}">${ic('plus')}${esc(t)}</button>`).join('');
      $$('[data-sug]', el).forEach((b) => {
        b.onmousedown = (e) => e.preventDefault(); // que el campo no pierda el foco
        b.onclick = (e) => {
          e.preventDefault();
          const ya = lasDe();
          if (aMedias && ya.length && fold(b.dataset.sug).startsWith(aMedias)) ya.pop(); // termina la que se estaba escribiendo
          tags.value = [...ya, b.dataset.sug].join(', ');
          sugiere();
        };
      });
    };
    tags.addEventListener('input', sugiere);
    tags.addEventListener('focus', sugiere);
    sugiere();

    const pw = $('#ed-pw', el);
    const strength = debounce(async () => {
      if (!pw.value) { meter('#ed', null); return; }
      try {
        const inputs = [$('#ed-user', el).value, ...urls.map(hostOf)];
        meter('#ed', await call('strength', { password: pw.value, inputs }));
      } catch { /* nada */ }
    }, 120);
    pw.addEventListener('input', strength);
    $('#ed-user', el).addEventListener('input', strength);
    strength();
    $('#ed-eye', el).onclick = () => { pw.type = pw.type === 'password' ? 'text' : 'password'; };
    $('#ed-gen', el).onclick = async () => {
      try { const g = await call('generate'); pw.value = g.password; pw.type = 'text'; strength(); } catch (e) { fail(e); }
    };
    if (preset.password) { pw.type = 'text'; }
    // tarjeta: la marca y la cifra de control mientras escribes
    const cnum = $('#ed-cnum', el);
    const cardHint = () => {
      const n = digits(cnum.value);
      const h = $('#ed-cnum-h', el);
      if (!n) { h.textContent = ''; h.className = 'hint'; return; }
      const b = brandName(detectBrand(n));
      const ok = n.length >= 12 && n.length <= 19 && luhn(n);
      h.textContent = ok ? `${b} · número correcto` : n.length < 12 ? `${b} · faltan cifras` : `${b} · revisa el número: la cifra de control no cuadra`;
      h.className = 'hint' + (ok ? '' : ' warn');
    };
    cnum.addEventListener('input', cardHint);
    cnum.addEventListener('blur', () => { cnum.value = groupNum(digits(cnum.value)); });
    cardHint();
    $('#ed-ceye', el).onclick = () => { const c = $('#ed-ccvc', el), p2 = $('#ed-cpin', el); const t = c.type === 'password' ? 'text' : 'password'; c.type = t; p2.type = t; };
    if (isNew && (!it.title || preset.card)) setTimeout(() => $(preset.card ? '#ed-cnum' : '#ed-title', el).focus(), 40);
    if (!preset.password) alAbrir = foto(); // con una contraseña ya generada, cerrar también la pierde

    const falta = (texto, donde) => { $('#ed-err', el).textContent = texto; m.shake(); if (donde) donde.focus(); };
    // Al cambiar de tipo, lo que era del otro no se guarda: antes de borrarlo se dice.
    const sePierde = () => {
      const l = [];
      if (type !== 'login') {
        const n = urls.filter((u) => u.trim()).length;
        if (n) l.push(n === 1 ? 'la web' : `las ${n} webs`);
        if ($('#ed-user', el).value.trim()) l.push('el usuario');
        if (pw.value) l.push('la contraseña');
        if ($('#ed-totp', el).value.trim()) l.push('la clave 2FA (sin ella quizá no puedas entrar en esa cuenta)');
        if (separaCodigos(rec.value, teniaRec).length) l.push('los códigos de recuperación');
      }
      if (type !== 'card' && digits(cnum.value)) l.push('los datos de la tarjeta');
      return l;
    };
    let guardando = false;
    const save = async () => {
      if (guardando) return;
      guardando = true;
      try { await guarda(); } finally { guardando = false; }
    };
    const guarda = async (force) => {
      const login = type === 'login';
      const item = { ...it, type, title: $('#ed-title', el).value.trim(), fav: $('#ed-fav', el).checked, tags: lasDe() };
      item.urls = login ? urls.map((u) => u.trim()).filter(Boolean) : [];
      item.username = login ? $('#ed-user', el).value.trim() : '';
      const secret = {
        password: login ? pw.value : '',
        totp: login ? $('#ed-totp', el).value.trim() : '',
        notes: $('#ed-notes', el).value,
        fields: fields.filter((f) => f.name.trim() || f.value),
        recovery: login ? separaCodigos(rec.value, teniaRec).map((c) => ({ code: c, used: gastados.has(c) })) : [],
      };
      if (login && rec.value.trim() && !secret.recovery.length) { falta('En «Códigos de recuperación» no se reconoce ninguno. Pégalos otra vez o deja el hueco vacío.', rec); return; }
      if (type === 'card') {
        secret.card = {
          number: digits(cnum.value), holder: $('#ed-chold', el).value.trim(),
          expMonth: $('#ed-cmon', el).value.trim(), expYear: $('#ed-cyear', el).value.trim(),
          cvc: $('#ed-ccvc', el).value.trim(), pin: $('#ed-cpin', el).value.trim(),
        };
        if (!secret.card.number) { falta('Falta el número de la tarjeta.', cnum); return; }
      } else if (!item.title && !item.urls.length) { falta('Ponle un nombre.', $('#ed-title', el)); return; }
      const fuera = sePierde();
      if (fuera.length && !force && !(await confirmBox('Se van a borrar datos', `Al guardarla como ${type === 'note' ? 'nota' : type === 'card' ? 'tarjeta' : 'inicio de sesión'} se borra lo que solo tiene el otro tipo: <b>${esc(fuera.join(', '))}</b>.`, 'Guardar y borrarlo', true))) return;
      const b = $('#ed-save', el);
      b.classList.add('busy');
      $('#ed-err', el).textContent = '';
      let otraVez = false;
      try {
        const saved = await call('save', { item, secret, ...(force ? { force: true } : {}) });
        m.close();
        toast(isNew ? 'Guardada' : 'Cambios guardados');
        if (S.view !== 'items') go('items', 'all');
        await loadItems();
        S.sel = null;
        select(saved.id);
        if (preset.alGuardar) preset.alGuardar(saved);
      } catch (e) {
        if (e.code === 'stale') otraVez = true;
        else falta(e.message, e.code === 'badurl' ? $$('[data-u]', el).find((x) => x.value && e.message.includes(x.value.trim())) : null);
      } finally { b.classList.remove('busy'); }
      if (otraVez && await confirmBox('Ha cambiado mientras la editabas', 'Esta entrada se ha actualizado desde el navegador u otra ventana. Si guardas, lo que tienes aquí sustituye a lo nuevo (la contraseña que hubiera queda en «Contraseñas anteriores»).', 'Guardar lo mío', true)) await guarda(true);
    };
    $('#ed-save', el).onclick = save;
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      if (e.ctrlKey || e.target.matches('input:not([type=checkbox]):not([type=file])')) { e.preventDefault(); save(); }
    });
  }

  // Una tarjeta que caduca: la nueva empieza con lo que no cambia, y al guardarla se ofrece quitar la vieja.
  async function renuevaTarjeta(id) {
    let d;
    try { d = await call('get', { id }); } catch (e) { fail(e); return; }
    const vieja = d.item, c = d.secret.card || {};
    openEditor(null, {
      type: 'card', title: vieja.title, card: { holder: c.holder || '' },
      alGuardar: async (nueva) => {
        if (nueva.id === id || !findItem(id) || !(await confirmBox('¿Quitar la que caduca?', `Ya está la nueva. La anterior, <b>${esc(cardLine(vieja))}</b>, puede irse a la papelera: allí se queda 30 días.`, 'Mandarla a la papelera'))) return;
        try { await call('delete', { id }); await loadItems(); toast('La anterior está en la papelera'); } catch (e) { fail(e); }
      },
    });
  }

  // =====================================================================
  // generador
  // =====================================================================
  async function renderGen() {
    const el = $('#gen');
    if (!S.settings) { try { S.settings = await call('settings'); } catch (e) { fail(e); return; } }
    const o = S.genOpts || { ...S.settings.gen };
    S.genOpts = o;
    el.innerHTML = `<h1>Generador</h1><p class="lead">Contraseñas aleatorias de verdad (el generador criptográfico de Windows). Una contraseña larga y al azar no hace falta recordarla: la guarda TurboVAULT.</p>
      <div class="gen-out"><div class="pwtext" id="g-out"></div>
        <button class="ibtn" id="g-new" title="Otra (Espacio)">${ic('refresh')}</button>
        <button class="ibtn" id="g-copy" title="Copiar">${ic('copy')}</button></div>
      <div class="strength"><i id="g-bar"></i></div>
      <div class="sinfo"><b id="g-label">&nbsp;</b><span id="g-crack"></span></div>
      <div class="card" style="margin-top:18px">
        <div class="seg" id="g-mode"><button data-m="random">Aleatoria</button><button data-m="words">Frase de palabras</button><button data-m="pin">PIN</button></div>
        <div class="gen-grid" id="g-opts"></div>
      </div>
      <div class="row-btns" style="justify-content:flex-start"><button class="btn primary sm" id="g-save">${ic('plus')}Guardar en una entrada nueva</button></div>`;
    const drawOpts = () => {
      $$('#g-mode button').forEach((b) => b.classList.toggle('on', b.dataset.m === o.mode));
      let h = '';
      if (o.mode === 'random') {
        h += `<div class="full"><div class="opt"><b>Longitud</b></div><div class="slider-row"><input type="range" id="g-len" min="8" max="64" value="${o.length}"><output id="g-lenv">${o.length}</output></div></div>`;
        for (const [k, l] of [['lower', 'Minúsculas (a-z)'], ['upper', 'Mayúsculas (A-Z)'], ['digits', 'Números (0-9)'], ['symbols', 'Símbolos (!#$%…)'], ['noAmbiguous', 'Evitar parecidos (l, 1, O, 0)']]) {
          h += `<label class="opt"><b>${l}</b><span class="toggle"><input type="checkbox" data-o="${k}" ${o[k] ? 'checked' : ''}><i></i></span></label>`;
        }
      } else if (o.mode === 'words') {
        h += `<div class="full"><div class="opt"><b>Palabras</b></div><div class="slider-row"><input type="range" id="g-words" min="3" max="10" value="${o.words}"><output id="g-wordsv">${o.words}</output></div></div>`;
        h += `<label class="opt"><b>Mayúscula inicial</b><span class="toggle"><input type="checkbox" data-o="capitalize" ${o.capitalize ? 'checked' : ''}><i></i></span></label>`;
        h += `<label class="opt"><b>Añadir un número</b><span class="toggle"><input type="checkbox" data-o="number" ${o.number ? 'checked' : ''}><i></i></span></label>`;
        h += `<div class="opt"><b>Separador</b><div class="seg" id="g-sep">${['-', '.', '_', ' ', ''].map((s) => `<button data-s="${esc(s)}" class="${o.sep === s ? 'on' : ''}">${s === ' ' ? 'espacio' : s === '' ? 'nada' : esc(s)}</button>`).join('')}</div></div>`;
      } else {
        h += `<div class="full"><div class="opt"><b>Cifras</b></div><div class="slider-row"><input type="range" id="g-len" min="4" max="12" value="${Math.min(12, Math.max(4, o.length))}"><output id="g-lenv">${Math.min(12, Math.max(4, o.length))}</output></div></div>`;
      }
      $('#g-opts').innerHTML = h;
      const len = $('#g-len');
      if (len) len.oninput = () => { o.length = +len.value; $('#g-lenv').textContent = len.value; regen(); };
      const w = $('#g-words');
      if (w) w.oninput = () => { o.words = +w.value; $('#g-wordsv').textContent = w.value; regen(); };
      $$('[data-o]').forEach((c) => (c.onchange = () => { o[c.dataset.o] = c.checked; regen(); }));
      $$('#g-sep button').forEach((b) => (b.onclick = () => { o.sep = b.dataset.s; drawOpts(); regen(); }));
      reserva();
    };
    // El hueco de la más larga desde el principio: si no, al alargarse empuja la barra que se está arrastrando.
    const reserva = () => {
      const out = $('#g-out');
      if (!out) return;
      const antes = out.innerHTML;
      out.style.minHeight = '';
      out.textContent = 'W'.repeat(o.mode === 'random' ? 64 : o.mode === 'pin' ? 12 : 84);
      const alto = Math.ceil(out.getBoundingClientRect().height);
      out.innerHTML = antes;
      out.style.minHeight = alto + 'px';
    };
    window.onresize = () => { if (S.view === 'gen') reserva(); };
    // Cada modo recuerda su longitud: hacer un PIN no cambia la de las contraseñas.
    const largos = (S.genLargos = S.genLargos || { random: 20, pin: 6 });
    if (largos[o.mode]) largos[o.mode] = o.length;
    $$('#g-mode button').forEach((b) => (b.onclick = () => {
      if (largos[o.mode]) largos[o.mode] = o.length;
      o.mode = b.dataset.m;
      if (largos[o.mode]) o.length = largos[o.mode];
      drawOpts(); regen();
    }));
    let cur = '';
    const regen = debounce(async (pedida) => {
      try {
        const g = await call('generate', o);
        cur = g.password;
        if (!$('#g-out')) return;
        $('#g-out').innerHTML = colorPw(cur);
        meter('#g', g.strength);
      } catch (e) { cur = ''; if (!$('#g-out')) return; $('#g-out').textContent = e.message; meter('#g', null); if (pedida === true) fail(e); }
      $('#g-copy').disabled = $('#g-save').disabled = !cur; // sin contraseña a la vista no hay nada que copiar
    }, 60);
    $('#g-new').onclick = () => regen(true);
    $('#g-copy').onclick = async () => {
      try { const r = await call('copyText', { text: cur, secret: true }); toast(`Copiada · se borra del portapapeles en ${r.clearIn} s`, 'secret', { bar: r.clearIn }); } catch (e) { fail(e); }
    };
    $('#g-save').onclick = () => openEditor(null, { password: cur, type: 'login' });
    drawOpts();
    regen();
  }

  // =====================================================================
  // salud
  // =====================================================================
  async function renderHealth(force) {
    const el = $('#health');
    if (!S.health || force) {
      el.innerHTML = '<div class="spinner"></div>';
      try { S.health = await call('health'); } catch (e) { fail(e); return; }
      renderSide();
    }
    const H = S.health;
    const reusedN = H.reused.reduce((n, g) => n + g.length, 0);
    const sc = H.score;
    const color = sc >= 80 ? 'var(--ok)' : sc >= 50 ? 'var(--warn)' : 'var(--bad)';
    const C = 2 * Math.PI * 70;
    const tabs = [
      ['weak', 'Débiles', H.weak.length], ['reused', 'Repetidas', reusedN], ['breached', 'En filtraciones', H.breached.length],
      ['old', 'Más de un año', H.old.length], ['insecure', 'Webs sin https', H.insecure.length],
    ];
    const cards = H.cards || [], fix = H.fix || [], ign = H.ignored || [];
    if (cards.length || S.items.some((i) => i.type === 'card')) tabs.push(['cards', 'Tarjetas que caducan', cards.length]);
    if (S.healthTab === 'cards' && tabs.length < 6) S.healthTab = 'weak';
    el.innerHTML = `<h1>Salud de tus contraseñas</h1><p class="lead">Lo que conviene cambiar primero. Todo se calcula en tu PC.</p>
      <div class="health-top">
        <div class="gauge"><svg viewBox="0 0 170 170"><circle class="bgc" cx="85" cy="85" r="70"/><circle class="fg" cx="85" cy="85" r="70" stroke="${color}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - sc / 100)}" stroke-linecap="round"/></svg>
          <div class="num"><div><b style="color:${color}">${sc}</b><span>de 100</span></div></div></div>
        <div><div class="arregla">${fix.length ? `<div class="grow"><b>${fix.length === 1 ? 'Hay una contraseña' : `Hay ${fix.length} contraseñas`} por arreglar</b><span>Te las vamos poniendo de una en una, la peor primero.</span></div><button class="btn primary sm" id="h-go">${ic('wand')}Empezar a arreglar</button>` : `<div class="grow"><b>No hay nada urgente que arreglar</b><span>${H.breachAt ? 'Ni filtradas, ni repetidas' : 'Ni repetidas'} ni fáciles de adivinar.${H.breachAt ? '' : ' Si alguna se ha filtrado, se mira aquí abajo.'}</span></div>`}</div>
          <div class="hstats">${tabs.map(([k, l, n]) => `<button class="hstat ${n ? 'bad' : k === 'breached' && !H.breachAt ? '' : 'good'} ${S.healthTab === k ? 'on' : ''}" data-tab="${k}"><b>${k === 'breached' && !H.breachAt ? '?' : n}</b><span>${l}</span></button>`).join('')}</div>
          <p class="hint" style="margin-top:10px">${H.total} contraseñas analizadas · ${H.noTotp} sin verificación en dos pasos guardada.</p></div>
      </div>
      <div class="card" id="breach-card"><h3>${ic('shield')}Filtraciones conocidas ${que('filtrada')}</h3>
        <p>Mira si alguna de tus contraseñas está entre las que han robado de webs y andan por internet. Las contraseñas no salen de tu PC: a la web que lleva la lista (<b>Have I Been Pwned</b>) solo se le manda un trocito de una huella, que no sirve para saber cuál es.</p>
        <div style="display:flex;align-items:center;gap:12px"><button class="btn ghost sm" id="h-breach">${ic('refresh')}Comprobar ahora</button>
        <span class="hint">${H.breachAt ? 'Última comprobación: ' + esc(ago(H.breachAt)) : 'No se ha comprobado en esta sesión.'}</span></div></div>
      <div id="h-list"></div>`;
    $$('[data-tab]').forEach((b) => (b.onclick = () => { S.healthTab = b.dataset.tab; renderHealth(); }));
    const hg = $('#h-go');
    if (hg) hg.onclick = () => arregla();
    $('#h-breach').onclick = async (e) => {
      const b = e.currentTarget;
      b.classList.add('busy');
      try { const h = await call('breach'); saludN++; S.health = h; S.healthTab = 'breached'; renderSide(); renderHealth(); toast(S.health.breached.length ? 'Hay contraseñas filtradas: cámbialas cuanto antes' : 'Ninguna contraseña aparece en filtraciones', S.health.breached.length ? 'warn' : 'ok'); }
      catch (err) { fail(err); } finally { b.classList.remove('busy'); }
    };
    const tarj = S.healthTab === 'cards';
    const row = (x) => `<div class="row-i" data-hid="${esc(x.id)}">${avatar(tarj ? findItem(x.id) || { type: 'card' } : { title: x.title, urls: x.host ? [x.host] : [] })}
      <div class="t"><b><span>${esc(x.title)}</span></b><small>${esc(x.note || x.username || x.host || '')}</small></div>
      <div class="meta">${tarj ? '' : `<span class="chip s${x.score}">${esc(SCORE_LABEL[x.score] || '')}</span>`}<button class="btn xs ghost" data-ign="${esc(x.id)}" title="No avisar más de esta">Ignorar</button><button class="btn xs ghost" ${tarj ? 'data-nueva' : 'data-fix'}="${esc(x.id)}">${tarj ? 'Poner la nueva' : 'Cambiar'}</button></div></div>`;
    let lh = '';
    const tab = S.healthTab;
    const desc = {
      weak: 'Se pueden adivinar con facilidad. Cámbialas por una generada.',
      reused: 'La misma contraseña en varias webs: si una se filtra, caen todas.',
      breached: 'Han aparecido en filtraciones: los atacantes las prueban las primeras.',
      old: 'No se cambian desde hace más de un año.',
      insecure: 'Webs guardadas con http://: lo que escribes allí se puede leer por el camino. Las de casa (el router, por ejemplo) no cuentan.',
      cards: 'Caducadas o a dos meses de caducar. Cuando te llegue la nueva, ponla aquí.',
    }[tab];
    lh += `<p class="hint" style="margin:6px 0 10px">${esc(desc)}</p>`;
    if (tab === 'reused') {
      lh += H.reused.length ? H.reused.map((g) => `<div class="hgroup"><div class="group-h">${g.length} webs con la misma contraseña</div>${g.map(row).join('')}</div>`).join('')
        : `<div class="empty">${ic('shieldOk')}<b>Ninguna repetida</b></div>`;
    } else {
      const list = H[tab] || [];
      lh += list.length ? `<div class="hlist">${list.map(row).join('')}</div>` : `<div class="empty">${ic('shieldOk')}<b>Todo bien por aquí</b></div>`;
    }
    const ocultas = ign.map(findItem).filter(Boolean);
    if (ocultas.length) {
      lh += `<div class="pie-l"><button class="link" id="h-ign">${S.verIgnoradas ? 'Esconder las ignoradas' : `Ver ${ocultas.length === 1 ? 'la que ignoras' : `las ${ocultas.length} que ignoras`}`}</button></div>`;
      if (S.verIgnoradas) lh += `<div class="hlist">${ocultas.map((i) => `<div class="row-i" data-hid="${esc(i.id)}">${avatar(i)}<div class="t"><b><span>${esc(i.title)}</span></b><small>${esc(i.username || '')}</small></div><div class="meta"><button class="btn xs ghost" data-noign="${esc(i.id)}">Volver a avisar</button></div></div>`).join('')}</div>`;
    }
    $('#h-list').innerHTML = lh;
    const vi = $('#h-ign');
    if (vi) vi.onclick = () => { S.verIgnoradas = !S.verIgnoradas; renderHealth(); };
    const TIPO = { weak: 'weak', reused: 'reused', breached: 'breached', old: 'old', insecure: 'insecure', cards: 'card' };
    const ignora = async (id, kinds, on) => { await call('ignore', { ids: [id], kinds, on }); await pideSalud(); };
    $$('[data-ign]').forEach((b) => (b.onclick = async (e) => {
      e.stopPropagation();
      const id = b.dataset.ign, k = [TIPO[tab]];
      try { await ignora(id, k, true); toast('Ya no se avisa de esta', 'ok', { ttl: 6000, action: 'Deshacer', onAction: () => ignora(id, k, false).catch(fail) }); } catch (err) { fail(err); }
    }));
    $$('[data-noign]').forEach((b) => (b.onclick = async (e) => {
      e.stopPropagation();
      try { await ignora(b.dataset.noign, Object.values(TIPO), false); toast('Se vuelve a avisar de ella'); } catch (err) { fail(err); }
    }));
    $$('[data-nueva]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); renuevaTarjeta(b.dataset.nueva); }));
    $$('[data-fix]').forEach((b) => (b.onclick = async (e) => {
      e.stopPropagation();
      go('items', 'all');
      await select(b.dataset.fix);
      editSelected();
    }));
    $$('[data-hid]').forEach((r) => (r.onclick = () => { go('items', 'all'); select(r.dataset.hid); }));
  }

  // ---------- arreglar una a una ----------
  // La nueva no se guarda como contraseña hasta que se dice que la web ya la tiene. En cuanto se copia
  // queda apuntada en la entrada, por si se cierra todo a medias.
  const PENDIENTE = 'Contraseña nueva (sin confirmar)';
  async function arregla() {
    const lista = (S.health.fix || []).slice(), hechas = { bien: 0, salta: 0, ignora: 0 };
    let i = -1, copiada = false, d = null, nueva = '', ve = false;
    const m = modal({ title: 'Arreglar contraseñas', cls: 'arr', body: '<div id="ar"></div>', foot: '<div id="ar-pie" class="ar-pie"></div>', onClose: () => {
      if (copiada) toast('La nueva queda apuntada en la entrada, por si la llegaste a poner', 'ok', { ttl: 6000 });
    } });
    const box = $('#ar', m.el), pie = $('#ar-pie', m.el);
    const sigue = async () => {
      copiada = false; ve = false; nueva = '';
      if (++i >= lista.length) { fin(); return; }
      const x = lista[i], vivo = (S.health.fix || []).find((y) => y.id === x.id);
      if (i && !vivo) { sigue(); return; } // al cambiar la otra ya no está repetida
      box.innerHTML = '<div class="spinner"></div>'; pie.innerHTML = '';
      try {
        d = await call('get', { id: x.id });
        const deAntes = (d.secret.fields || []).find((f) => f.name === PENDIENTE);
        if (deAntes) { nueva = deAntes.value; copiada = true; }
        else nueva = (await call('generate')).password;
        pinta(vivo || x, !!deAntes);
      } catch (e) { if (e.code === 'locked') m.close(); else { fail(e); if (box.isConnected) sigue(); } }
    };
    const pinta = (x, deAntes) => {
      const it = d.item, web = it.urls && it.urls[0], con2 = x.with || [];
      const por = [];
      if (x.times) por.push(`Está entre las contraseñas robadas que andan por internet (${x.times.toLocaleString('es-ES')} ${x.times === 1 ? 'vez' : 'veces'}).`);
      if (con2.length) por.push(`Es la misma que en ${esc(con2.slice(0, 3).join(', '))}${con2.length > 3 ? ` y ${con2.length - 3} más` : ''}: si una se filtra, caen todas.`);
      if (x.weak) por.push('Se adivina con facilidad.');
      const fila = (k, v, botones, cls = '') => `<div class="frow"><div style="min-width:0"><div class="k">${k}</div><div class="v ${cls}">${v}</div></div><div class="acts">${botones}</div></div>`;
      box.innerHTML = `<div class="ar-n">${i + 1} de ${lista.length}</div>
        <div class="d-id">${avatar(it)}<div class="txt"><h2>${esc(it.title)}</h2><div class="sub">${esc(it.username || 'Sin usuario')}</div></div>
          ${it.username ? `<button class="ibtn" id="ar-user" title="Copiar el usuario">${ic('user')}</button>` : ''}</div>
        <p class="mtext" style="margin-top:12px">${por.join(' ')}</p>
        ${deAntes ? '<div class="info-box">La última vez copiaste esta contraseña nueva y no dijiste si la llegaste a poner. <b>¿La cambiaste en la web?</b> Si no lo sabes, prueba a entrar con ella.</div>' : ''}
        <ol class="ar-pasos">
          <li>${web ? `<button class="btn ghost sm" id="ar-web">${ic('link')}Abrir la web</button> Entra y busca «cambiar contraseña».` : 'Entra en esa cuenta y busca «cambiar contraseña».'}
            ${fila('La de ahora', ve ? esc(d.secret.password) : '••••••••', `<button class="ibtn" id="ar-eye" title="${ve ? 'Ocultar' : 'Ver'}">${ic(ve ? 'eyeOff' : 'eye')}</button><button class="ibtn" id="ar-old" title="Copiar">${ic('copy')}</button>`, 'mono ' + (ve ? 'reveal' : ''))}</li>
          <li>Pega allí esta, ya hecha:
            ${fila('La nueva', `<span id="ar-new">${colorPw(nueva)}</span>`, `${copiada ? '' : `<button class="ibtn" id="ar-otra" title="Hacer otra">${ic('refresh')}</button>`}<button class="ibtn" id="ar-copy" title="Copiar">${ic('copy')}</button>`, 'mono reveal')}</li>
        </ol>`;
      pie.innerHTML = `<button class="link" id="ar-ign">Ignorar esta</button><span class="grow"></span><button class="btn ghost sm" id="ar-skip">Saltar</button><button class="btn primary sm" id="ar-ok">${ic('ok')}Ya la he cambiado</button>`;
      const on = (sel, fn) => { const b = $(sel, m.el); if (b) b.onclick = fn; };
      on('#ar-user', () => copyField(it.id, 'username'));
      on('#ar-web', () => abreWeb(web));
      on('#ar-eye', () => { ve = !ve; pinta(x, deAntes); });
      on('#ar-old', (e) => copyField(it.id, 'password', e.currentTarget));
      on('#ar-otra', async () => { try { nueva = (await call('generate')).password; pinta(x, deAntes); } catch (e) { fail(e); } });
      on('#ar-copy', async () => {
        try {
          await call('pending', { id: it.id, password: nueva }); // primero se apunta: si algo falla después, no se pierde
          const c = await call('copyText', { text: nueva, secret: true });
          copiada = true;
          pinta(x, deAntes);
          toast(`Contraseña nueva copiada · se borra del portapapeles en ${c.clearIn} s`, 'secret', { bar: c.clearIn });
        } catch (e) { fail(e); }
      });
      on('#ar-ok', async (e) => {
        const b = e.currentTarget;
        if (!copiada && !(await confirmBox('Aún no has copiado la nueva', 'Se va a guardar como tu contraseña de esa web. Si allí sigue la de antes, no te servirá para entrar. ¿Seguro que ya la has puesto?', 'Sí, ya la tiene'))) return;
        b.classList.add('busy');
        try {
          const y = await call('get', { id: it.id });
          await call('save', { item: y.item, secret: { ...y.secret, password: nueva } });
          copiada = false; hechas.bien++;
          await alDia();
          sigue();
        } catch (err) { fail(err); } finally { b.classList.remove('busy'); }
      });
      on('#ar-skip', async () => {
        if (copiada && !(await confirmBox('¿La cambiaste en la web?', 'Has copiado la nueva. Si la llegaste a poner en la web, vuelve y pulsa «Ya la he cambiado». Si no, todo sigue como estaba.', 'No la cambié, saltar'))) return;
        try { if (copiada) await call('pending', { id: it.id, password: '' }); hechas.salta++; sigue(); } catch (e) { fail(e); }
      });
      on('#ar-ign', async () => {
        if (copiada && !(await confirmBox('¿La cambiaste en la web?', 'Has copiado la nueva. Si la llegaste a poner en la web, vuelve y pulsa «Ya la he cambiado».', 'No la cambié, ignorar'))) return;
        try {
          if (copiada) await call('pending', { id: it.id, password: '' });
          copiada = false;
          await call('ignore', { ids: [it.id], kinds: ['weak', 'reused', 'breached'], on: true });
          hechas.ignora++;
          await alDia();
          sigue();
        } catch (e) { fail(e); }
      });
      setTimeout(() => { const b = $('#ar-web', m.el) || $('#ar-copy', m.el); if (b && !abiertos.at(-1).el.querySelector('#cf-ok')) b.focus(); }, 30);
    };
    const alDia = async () => { await loadItems(); S.health = await call('health'); saludN++; renderSide(); };
    const fin = () => {
      const l = [hechas.bien && plural(hechas.bien, 'cambiada', 'cambiadas'), hechas.salta && plural(hechas.salta, 'saltada', 'saltadas'), hechas.ignora && plural(hechas.ignora, 'ignorada', 'ignoradas')].filter(Boolean);
      box.innerHTML = `<div style="text-align:center;padding:10px 0"><div class="ok-big" style="margin:0 auto 12px">${ic('ok')}</div><h2 style="margin:0 0 6px">${hechas.salta || hechas.ignora ? 'Has llegado al final' : 'Todas arregladas'}</h2><p class="mtext">${esc(l.join(' · '))}</p></div>`;
      pie.innerHTML = '<span class="grow"></span><button class="btn primary sm" id="ar-fin">Hecho</button>';
      $('#ar-fin', pie).onclick = m.close;
      $('#ar-fin', pie).focus();
      if (S.view === 'health') renderHealth();
    };
    sigue();
  }

  // =====================================================================
  // actividad
  // =====================================================================
  const EV = {
    unlock: ['unlock', 'unlock', 'Bóveda abierta'],
    lock: ['lock', 'lock', 'Bóveda cerrada'],
    fails: ['warn', 'bad', 'Intentos fallidos'],
    fill: ['browser', 'fill', 'Rellenada en el navegador'],
    fillCard: ['card', 'fill', 'Tarjeta rellenada en el navegador'],
    totp: ['otp', 'fill', 'Código 2FA usado'],
    copy: ['copy', '', 'Copiada'],
    add: ['plus', '', 'Añadida'],
    edit: ['edit', '', 'Modificada'],
    create: ['key', 'unlock', 'Bóveda creada'],
    import: ['download', '', 'Importadas'],
    export: ['upload', 'bad', 'Exportada sin cifrar (CSV)'],
    merge: ['swap', '', 'Traídas de una copia'],
    typed: ['zap', 'fill', 'Escrita con el buscador rápido'],
    recovery: ['key', 'fill', 'Código de recuperación usado'],
    master: ['key', 'lock', 'Contraseña maestra cambiada'],
    pair: ['browser', 'unlock', 'Navegador vinculado'],
    unpair: ['browser', 'lock', 'Navegador desvinculado'],
    backup: ['usb', '', 'Copia de seguridad'],
    restore: ['upload', 'lock', 'Copia restaurada'],
    abuse: ['warn', 'bad', 'Bloqueo por seguridad'],
    breach: ['shield', '', 'Comprobación de filtraciones'],
    rollback: ['warn', 'bad', 'La bóveda es más antigua de lo esperado'],
    tampered: ['warn', 'bad', 'Extensión modificada'],
  };
  async function renderActivity() {
    const el = $('#activity');
    let evs;
    try { evs = await call('events'); } catch (e) { fail(e); return; }
    let h = `<div style="display:flex;align-items:flex-start;gap:12px"><div class="grow"><h1>Actividad</h1>
      <p class="lead">Qué se ha hecho con tu bóveda y desde dónde. Si ves algo que no has hecho tú, cambia la contraseña maestra.</p></div>
      ${evs.length ? `<button class="btn ghost sm" id="ev-clear">${ic('trash')}Borrar registro</button>` : ''}</div>`;
    if (!evs.length) h += `<div class="empty">${ic('act')}<b>Sin actividad todavía</b></div>`;
    let day = '';
    for (const e of evs) {
      const d = new Date(e.t * 1000);
      const dk = d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
      if (dk !== day) { day = dk; h += `<div class="day-h">${esc(dk)}</div>`; }
      const [icon, cls, label] = EV[e.kind] || ['act', '', e.kind];
      let title = label, sub = '';
      if (['fill', 'fillCard', 'totp', 'copy', 'add', 'edit', 'typed', 'recovery'].includes(e.kind)) { title = `${label}: ${e.title || ''}`; }
      if (['lock', 'fails', 'import', 'merge', 'abuse', 'pair', 'breach', 'backup', 'restore', 'export', 'rollback', 'tampered'].includes(e.kind) && e.title) sub = e.title;
      const from = e.src === 'app' ? 'Esta ventana' : e.src === 'agente' ? 'TurboVAULT' : e.src || '';
      if (e.kind === 'typed') sub = `En ${e.origin || 'otro programa'}`;
      else if (e.origin) sub = [hostOf(e.origin), from].filter(Boolean).join(' · ');
      else if (!sub) sub = from;
      h += `<div class="ev"><div class="ic ${cls}">${ic(icon)}</div><div class="t"><b>${esc(title)}</b><span>${esc(sub)}</span></div>
        <time>${esc(d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }))}</time></div>`;
    }
    el.innerHTML = h;
    const c = $('#ev-clear');
    if (c) c.onclick = async () => {
      if (!(await confirmBox('Borrar registro', 'Se borrará toda la actividad guardada.', 'Borrar', true))) return;
      try { await call('clearEvents'); renderActivity(); } catch (e) { fail(e); }
    };
  }

  // =====================================================================
  // copias
  // =====================================================================
  const KIND = { usb: ['usb', 'USB'], disco: ['drive', 'Otro disco'], sistema: ['cpu', 'Disco del sistema'], red: ['globe', 'Red'], otro: ['folder', 'Carpeta'] };
  async function renderBackup() {
    const el = $('#backup');
    let targets = [];
    try { targets = (await call('backupTargets')) || []; S.settings = await call('settings'); } catch (e) { fail(e); return; }
    let tl = targets.map((t) => {
      const [kic, kname] = KIND[t.kind] || KIND.otro;
      const status = !t.connected ? '<span class="dot"></span> No conectado'
        : t.lastError ? `<span class="dot bad"></span> ${esc(t.lastError)}`
        : t.lastCopy ? `<span class="dot ok"></span> Última copia ${esc(ago(t.lastCopy))} · ${plural(t.copies, 'guardada', 'guardadas')}` : '<span class="dot warn"></span> Pendiente';
      return `<div class="titem"><div class="tile">${ic(kic)}</div>
        <div class="txt"><b>${esc(t.label ? `${t.label} · ` : '')}${esc(t.current || t.path)}</b><span>${kname} · ${status}</span></div>
        <select class="fsel" data-keep="${esc(t.id)}" title="Cuántas copias se guardan aquí, además de una por semana y una por mes">${[...new Set([10, 30, 100, t.keep])].sort((a, b) => a - b).map((n) => `<option value="${n}" ${n === t.keep ? 'selected' : ''}>Las ${n} últimas</option>`).join('')}</select>
        ${t.connected ? `<button class="ibtn" data-open="${esc(t.current)}" title="Abrir carpeta">${ic('folder')}</button>` : ''}
        <button class="ibtn danger" data-rm="${esc(t.id)}" title="Quitar">${ic('x')}</button></div>`;
    }).join('');
    if (!targets.length) tl = `<div class="warn-box">Todavía no hay ninguna. Elige una carpeta en un <b>disco externo o USB</b>: si pierdes o se rompe el PC, ahí tendrás tus contraseñas.</div>`;
    el.innerHTML = `<h1>Copias</h1><p class="lead">Por si se rompe o pierdes el PC. Las copias van cerradas con llave: sin tu contraseña maestra no sirven de nada, así que puedes tenerlas donde quieras.</p>
      <div class="card"><h3>${ic('usb')}Copias automáticas</h3>
        <p>Cada vez que cambias algo se guarda una copia nueva en estas carpetas. Si el disco no está puesto, se hace sola en cuanto lo conectes. Además de las últimas, se guarda una por semana y una por mes.</p>
        <div class="tlist">${tl}</div>
        <div class="row-btns" style="justify-content:flex-start"><button class="btn primary sm" id="bk-add">${ic('plus')}Añadir carpeta</button>
        ${targets.length ? `<button class="btn ghost sm" id="bk-now">${ic('refresh')}Copiar ahora</button>` : ''}<button class="btn ghost sm" id="bk-once" title="Una copia suelta, por ejemplo para llevarla a otro PC. No se borra nunca sola">${ic('folder')}Guardar una copia en…</button></div></div>
      <div class="card"><h3>${ic('upload')}Recuperar una copia</h3><p>Con ella puedes traer solo lo que te falte o ponerla en lugar de tu bóveda. Antes de tocar nada se guarda lo que tienes ahora.</p>
        <button class="btn ghost sm" id="bk-restore">${ic('upload')}Elegir una copia…</button></div>
      <div class="card"><h3>${ic('print')}Hoja de emergencia</h3><p>Una hoja para guardar en casa: dónde están las copias, cómo se recuperan y un hueco para que escribas <b>a mano</b> la contraseña maestra. TurboVAULT nunca la imprime.</p>
        <button class="btn ghost sm" id="bk-sheet">${ic('print')}Ver e imprimir…</button></div>`;
    $('#bk-add').onclick = addTarget;
    const now = $('#bk-now');
    if (now) now.onclick = async () => { now.classList.add('busy'); try { cuentaCopias(await call('backupNow', {}), 'Copia hecha'); renderBackup(); } catch (e) { fail(e); } finally { now.classList.remove('busy'); } };
    $('#bk-once').onclick = async () => {
      const dir = await api.PickFolder('Carpeta para la copia');
      if (!dir) return;
      try { const f = await call('backupNow', { path: dir }); toast('Copia guardada', 'ok', { action: 'Ver', onAction: () => api.ShowInFolder(f) }); } catch (e) { fail(e); }
    };
    $('#bk-restore').onclick = () => restoreFlow();
    $('#bk-sheet').onclick = hojaEmergencia;
    $$('[data-keep]').forEach((c) => (c.onchange = async () => { try { await call('setBackupKeep', { id: c.dataset.keep, keep: +c.value }); toast(`Se guardan las ${c.value} últimas`); } catch (e) { fail(e); renderBackup(); } }));
    $$('[data-rm]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox('Quitar destino', 'Dejarán de hacerse copias ahí. Las que ya hay no se borran.', 'Quitar'))) return;
      try { await call('removeBackupTarget', { id: b.dataset.rm }); renderBackup(); } catch (e) { fail(e); }
    }));
    $$('[data-open]').forEach((b) => (b.onclick = () => api.ShowInFolder(b.dataset.open)));
  }

  // Dice lo que ha pasado de verdad en cada carpeta.
  function cuentaCopias(l, bien) {
    l = l || [];
    const mal = l.filter((t) => !t.connected || t.lastError), ok = l.length - mal.length;
    if (!mal.length) { toast(bien); return; }
    const porque = (t) => (!t.connected ? `conecta ${t.kind === 'usb' ? 'el USB' : 'el disco'}${t.label ? ` «${t.label}»` : ''}` : t.lastError);
    toast(`${ok ? `${ok === 1 ? 'Una copia hecha' : `${ok} copias hechas`}, pero no` : 'No se ha copiado'}${ok ? ` en ${mal.map((t) => t.label || t.path).join(', ')}` : ''}: ${mal.map(porque).join('; ')}`, 'error', { ttl: 9000 });
  }

  async function addTarget() {
    const dir = await api.PickFolder('Carpeta para las copias automáticas (mejor en un disco externo o USB)');
    if (!dir) return;
    if (/^c:/i.test(dir) && !(await confirmBox('¿En el mismo disco?', 'Esa carpeta está en el disco del sistema: si se rompe o pierdes el PC, perderías también la copia. Mejor un disco externo o USB.', 'Usarla igualmente'))) return;
    try { cuentaCopias((await call('addBackupTarget', { path: dir, keep: 10 }) || []).slice(-1), 'Copia automática configurada'); renderBackup(); } catch (e) { fail(e); }
  }

  // Lo que se pone en un papel: nada secreto. La maestra, solo a mano.
  async function hojaEmergencia() {
    let destinos = [], carpeta = '';
    try { destinos = (await call('backupTargets')) || []; } catch { /* se dejan los huecos */ }
    try { carpeta = await api.DataFolder(); } catch { /* lo mismo */ }
    const linea = '<div class="hj-l"></div>';
    const hoja = `<h1>Hoja de emergencia de TurboVAULT</h1>
      <p>Mis contraseñas están guardadas en un archivo cerrado con llave. Para abrirlo hacen falta dos cosas: <b>una copia de ese archivo</b> y <b>mi contraseña maestra</b>.</p>
      <h2>1. Dónde están las copias</h2>
      ${destinos.length ? `<ul>${destinos.map((t) => `<li><b>${esc(t.label || (KIND[t.kind] || KIND.otro)[1])}</b> · carpeta ${esc((t.path || '').replace(/^[a-z]:/i, ''))}</li>`).join('')}</ul>` : `<p>Escribe aquí en qué disco o USB:</p>${linea}`}
      <p>La del PC está en ${esc(carpeta)}. Los archivos acaban en <b>.tvault</b>; el bueno es el de fecha más nueva.</p>
      <h2>2. La contraseña maestra (escríbela a mano)</h2>${linea}${linea}
      <p>TurboVAULT no la sabe ni la puede imprimir. Si se pierde, nadie puede abrir el archivo.</p>
      <h2>3. Cómo se recupera en otro PC con Windows</h2>
      <ol><li>Descarga TurboSETUP de <b>github.com/warmasster/tools</b> e instala TurboVAULT.</li><li>Ábrelo y pulsa «Ya tengo una copia de TurboVAULT».</li><li>Elige el archivo .tvault más nuevo.</li><li>Escribe la contraseña maestra.</li></ol>
      <p class="hj-pie">Hecha el ${esc(new Date().toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }))}. Guárdala en un sitio seguro: con esta hoja y una copia se abre todo.</p>`;
    const m = modal({
      title: 'Hoja de emergencia', narrow: false,
      body: `<p class="mtext">Así sale en el papel. No lleva ninguna contraseña: la maestra la escribes tú a mano cuando esté impresa.</p><div class="hoja-v">${hoja}</div>`,
      foot: `<button class="btn ghost sm" data-close>Cerrar</button><button class="btn primary sm" id="hj-print">${ic('print')}Imprimir…</button>`,
      onClose: () => { $('#hoja').innerHTML = ''; },
    });
    $('#hj-print', m.el).onclick = () => { $('#hoja').innerHTML = hoja; window.print(); };
  }

  async function restoreFlow(auto) {
    let file = auto || '';
    try {
      file = file || await api.PickFile('Elige una copia de TurboVAULT', 'Copias de TurboVAULT', '*.tvault');
    } catch (e) { fail(e); return; }
    if (!file) return;
    try { await call('checkBackup', { path: file }); } catch (e) { fail(e); return; }
    let info = null;
    const master = await askMaster('Restaurar copia', `Escribe la contraseña maestra <b>de esa copia</b> (la que tenías cuando se hizo).`, 'Comprobar', async (pw) => {
      info = await call('checkBackup', { path: file, master: pw });
      return pw;
    });
    if (!master) return;
    const exists = S.state && S.state.exists, faltan = info.missing || [];
    const que = await new Promise((resolve) => {
      let r = '';
      const m = modal({
        title: 'Restaurar copia',
        body: `<p class="mtext">La copia tiene <b>${info.items}</b> entradas (creada el ${esc(fmtDate(info.created))}).</p>
          ${faltan.length ? `<div class="warn-box"><b>Tu bóveda tiene ${plural(faltan.length, 'entrada que no está', 'entradas que no están')} en esta copia.</b> Si la sustituyes entera, dejarás de verlas.
            <details><summary>Ver cuáles</summary><div class="faltan">${faltan.map((i) => esc(i.title) + (i.username ? ` <span>${esc(i.username)}</span>` : '')).join('<br>')}</div></details></div>` : ''}
          ${info.newer ? `<div class="warn-box">${info.newer === 1 ? 'Hay una entrada que' : `Hay ${info.newer} entradas que`} has cambiado después de hacer esta copia.</div>` : ''}
          ${info.compared && (info.rows || []).length ? '<p class="mtext"><b>Elegir qué traer</b> añade solo lo que marques y deja lo demás como está.</p>' : ''}
          <p class="mtext"><b>Sustituir todo</b> pone la copia en lugar de tu bóveda.${exists ? ' La bóveda actual se guardará al lado por si acaso.' : ''} Desde ese momento, tu contraseña maestra será la de esa copia.</p>
          ${exists && !info.compared && !(S.state || {}).damaged ? '<p class="hint">Si prefieres traer solo algunas entradas, abre antes la bóveda y entra en Copias.</p>' : ''}`,
        foot: `<button class="btn ghost sm" data-close>Cancelar</button><button class="btn ghost sm" id="cf-ok">Sustituir todo</button>${info.compared && (info.rows || []).length ? '<button class="btn primary sm" id="cf-pick">Elegir qué traer…</button>' : ''}`,
        onClose: () => resolve(r),
      });
      $('#cf-ok', m.el).onclick = () => { r = 'todo'; m.close(); };
      const p = $('#cf-pick', m.el);
      if (p) p.onclick = () => { r = 'elige'; m.close(); };
      else $('#cf-ok', m.el).classList.replace('ghost', 'primary');
      setTimeout(() => (p || $('#cf-ok', m.el)).focus(), 40);
    });
    if (!que) return;
    if (que === 'elige') { eligeDeCopia(file, master, info); return; }
    try {
      const r = await call('restore', { path: file, master });
      toast('Copia restaurada');
      if (r && r.saved) toast('La bóveda anterior está guardada en la carpeta de datos', 'ok', { ttl: 6000 });
      S.lockStep = 'welcome';
    } catch (e) { fail(e); }
  }

  /** Casillas de una lista: la de cada fila, la de cada grupo y la cuenta de cuántas van. */
  function casillas(el, alCambiar) {
    const filas = $$('[data-ck]', el), grupos = $$('[data-ckg]', el);
    const mira = () => {
      for (const g of grupos) {
        const l = filas.filter((c) => c.dataset.g === g.dataset.ckg), n = l.filter((c) => c.checked).length;
        g.checked = n === l.length && n > 0; g.indeterminate = n > 0 && n < l.length;
      }
      alCambiar(filas.filter((c) => c.checked).map((c) => c.dataset.ck));
    };
    filas.forEach((c) => (c.onchange = mira));
    grupos.forEach((g) => (g.onchange = () => { filas.filter((c) => c.dataset.g === g.dataset.ckg).forEach((c) => (c.checked = g.checked)); mira(); }));
    mira();
  }

  // Traer de una copia solo lo que se marque.
  function eligeDeCopia(file, master, info) {
    const GR = {
      new: ['No las tienes', 'Se añaden.', true],
      update: ['Más nuevas en la copia', 'Se ponen los datos de la copia. La contraseña que tenías pasa a «Contraseñas anteriores».', true],
      history: ['La tuya es más nueva', 'La tuya no cambia: la de la copia se guarda en «Contraseñas anteriores».', true],
      gone: ['Las habías borrado', 'Vuelven a tu lista.', false],
      trash: ['Borradas en la copia', 'Se van a tu papelera, donde se quedan 30 días.', false],
    };
    const grupos = Object.keys(GR).map((k) => [k, info.rows.filter((x) => x.kind === k)]).filter(([, l]) => l.length);
    const cuando = (x) => (x.kind === 'update' || x.kind === 'history' ? `La tuya es del ${fmtDate(x.mine)}, la de la copia del ${fmtDate(x.theirs)}${(x.changes || []).length && x.kind === 'update' ? ` · cambia: ${x.changes.join(', ')}` : ''}` : '');
    const m = modal({
      title: 'Elegir qué traer', narrow: false, cls: 'alto',
      body: `<p class="mtext">Marca lo que quieras traer de la copia. Lo que no esté aquí ya es igual en los dos sitios.</p>
        ${grupos.map(([k, l]) => `<div class="ck-g"><label class="ck-h"><input type="checkbox" data-ckg="${k}"><span><b>${GR[k][0]}</b> <em>${l.length}</em><small>${GR[k][1]}</small></span></label>
          ${l.map((x) => `<label class="ck"><input type="checkbox" data-ck="${esc(x.key)}" data-g="${k}" ${GR[k][2] ? 'checked' : ''}>${avatar(x.item, 'sm')}<span><b>${esc(x.item.title)}</b><small>${esc([x.item.type === 'card' ? cardLine(x.item) : x.item.username, cuando(x)].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div>`).join('')}`,
      foot: `<div class="hint left">Antes se guarda una copia de cómo está ahora.</div><button class="btn ghost sm" data-close>Cancelar</button><button class="btn primary sm" id="mg-go">Traer</button>`,
    });
    let keys = [];
    const b = $('#mg-go', m.el);
    casillas(m.el, (l) => { keys = l; b.disabled = !l.length; b.textContent = l.length ? `Traer ${l.length}` : 'Traer'; });
    b.onclick = async () => {
      b.classList.add('busy');
      try {
        const x = await call('merge', { path: file, master, keys });
        m.close();
        await loadItems(); refrescaFicha();
        toast([x.added && plural(x.added, 'añadida', 'añadidas'), x.updated && plural(x.updated, 'puesta al día', 'puestas al día'), x.trashed && `${x.trashed} a la papelera`].filter(Boolean).join(' · ') || 'No había nada que cambiar', 'ok', { ttl: 6000 });
      } catch (e) { fail(e); } finally { b.classList.remove('busy'); }
    };
  }

  // =====================================================================
  // importar y exportar
  // =====================================================================
  function renderIO() {
    const el = $('#io');
    el.innerHTML = `<h1>Importar y exportar</h1><p class="lead">Para traer tus contraseñas de otro sitio o llevártelas.</p>
      <div class="card"><h3>${ic('download')}Traer contraseñas</h3>
        <p>Desde Chrome: abre <span class="mono">chrome://password-manager/settings</span>, pulsa <b>Exportar contraseñas</b> y trae aquí ese archivo. También valen los de Edge, Firefox, Bitwarden, KeePass, 1Password, LastPass y Proton Pass. Antes de guardar nada verás qué va a entrar.</p>
        <button class="btn primary sm" id="bk-import">${ic('download')}Elegir el archivo…</button><span class="hint" style="margin-left:12px">o suéltalo en esta ventana</span></div>
      <div class="card"><h3>${ic('warn')}Sacarlas sin proteger</h3><p>Hace un archivo CSV con todas tus contraseñas <b>a la vista de cualquiera que lo abra</b>. Solo para pasarte a otro programa; bórralo justo después. Para guardarlas por si acaso, usa <button class="link" id="io-bk">Copias</button>.</p>
        <button class="btn ghost sm danger-txt" id="bk-export">${ic('upload')}Exportar CSV…</button></div>`;
    $('#bk-import').onclick = () => importFlow();
    $('#bk-export').onclick = exportFlow;
    $('#io-bk').onclick = () => go('backup');
  }

  async function importFlow(suelto) {
    let file, plan;
    try {
      file = suelto || await api.PickFile('Elige el archivo con las contraseñas', 'Contraseñas exportadas', '*.csv;*.json');
      if (!file) return;
      plan = await call('importPlan', { path: file });
    } catch (e) { fail(e); return; }
    const filas = plan.rows || [], fueraP = plan.left || [], otras = filas.filter((x) => x.other).length;
    const m = modal({
      title: 'Importar contraseñas', narrow: false, cls: 'alto',
      body: `<p class="mtext"><b>${esc(file.split(/[\\/]/).pop())}</b> · ${esc(plan.source)}. ${filas.length ? `${filas.length === 1 ? 'Entra' : 'Entran'} <b id="im-n">${filas.length}</b>` : 'No hay nada nuevo que traer'}${plan.dupes ? `, ${plan.dupes} ya ${plan.dupes === 1 ? 'estaba' : 'estaban'}` : ''}${fueraP.length ? `, ${fueraP.length} con algo que no entra` : ''}.</p>
        ${otras ? `<p class="hint warn" style="margin:0 0 8px">De ${otras === 1 ? 'una ya tienes esa cuenta' : `${otras} ya tienes esa cuenta`} con otra contraseña: ${otras === 1 ? 'entra' : 'entran'} aparte y la tuya no se toca.</p>` : ''}
        ${fueraP.length ? `<p class="hint" style="margin:0 0 8px">Sin nada que guardar, o con algo que no se puede traer: ${esc(fueraP.slice(0, 12).join(', '))}${fueraP.length > 12 ? '…' : ''}.</p>` : ''}
        ${filas.length ? `<div class="ck-g"><label class="ck-h"><input type="checkbox" data-ckg="t"><span><b>Todas</b></span></label><div class="ck-l">
          ${filas.map((x) => `<label class="ck"><input type="checkbox" data-ck="${x.i}" data-g="t" checked>${avatar({ type: x.type, title: x.title, urls: x.host ? [x.host] : [] }, 'sm')}<span><b>${esc(x.title || x.host || 'Sin nombre')}</b><small>${esc([x.username, x.host].filter(Boolean).join(' · ') || (x.type === 'note' ? 'Nota' : '—'))}</small></span><i class="${x.other || x.more ? 'ojo' : ''}">${x.other ? 'ya la tienes con otra contraseña' : x.more ? 'ya la tienes: esta trae algo más' : x.password ? '••••••••' : x.type === 'login' ? 'sin contraseña' : ''}</i></label>`).join('')}</div></div>` : ''}
        <label class="chk"><input type="checkbox" id="im-wipe" checked><span><b>Borrar ese archivo al terminar</b> (recomendado: lleva tus contraseñas a la vista de cualquiera).<span id="im-solo"></span></span></label>`,
      foot: `<div class="hint left">${filas.length ? 'Antes se guarda una copia de cómo está ahora.' : ''}</div><button class="btn ghost sm" data-close>Cancelar</button><button class="btn primary sm" id="im-go">${ic(filas.length ? 'download' : 'trash')}<span>Importar</span></button>`,
    });
    let pick = [];
    casillas(m.el, (l) => {
      pick = l.map(Number);
      const b = $('#im-go', m.el), n = $('#im-n', m.el);
      b.disabled = !l.length;
      $('span', b).textContent = l.length ? `Importar ${l.length}` : filas.length ? 'Importar' : 'Borrar el archivo';
      if (n) n.textContent = l.length;
      const sin = filas.length - l.length;
      $('#im-solo', m.el).textContent = sin && l.length ? ` ${sin === 1 ? 'La que no has marcado se perderá' : `Las ${sin} que no has marcado se perderán`} con él.` : '';
    });
    if (!filas.length) $('#im-go', m.el).disabled = fueraP.length > 0; // nada que traer: queda borrar el archivo
    $('#im-go', m.el).onclick = async (e) => {
      const b = e.currentTarget, quiere = $('#im-wipe', m.el).checked;
      if (!filas.length && !quiere) { m.close(); return; }
      b.classList.add('busy');
      try {
        const r = await call('import', { path: file, mark: plan.mark, pick, wipe: quiere });
        m.close();
        await loadItems();
        const fuera = r.left || [], sigue = quiere && !r.wiped, porque = !quiere ? 'Lo has pedido así. Cuando ya no te haga falta, bórralo.' : fuera.length ? 'No se borra solo porque lleva algo que no se ha traído. Míralo y bórralo tú.' : 'No se ha podido borrar: puede que lo tengas abierto en otro programa. Bórralo tú.';
        const done = modal({
          title: 'Importación hecha',
          body: `<div style="text-align:center"><div class="ok-big" style="margin:0 auto 12px">${ic('ok')}</div>
            <p class="mtext"><b>${r.added}</b> ${r.added === 1 ? 'añadida' : 'añadidas'} desde ${esc(r.source)}${r.dupes ? ` · ${r.dupes} ya ${r.dupes === 1 ? 'estaba' : 'estaban'}` : ''}${r.skipped ? ` · ${r.skipped} ${r.skipped === 1 ? 'vacía' : 'vacías'}` : ''}.${r.wiped ? ' El archivo se ha borrado.' : ''}</p></div>
            ${fuera.length ? `<div class="warn-box"><b>Sin nada que guardar, o con algo que no se puede traer:</b> ${esc(fuera.slice(0, 12).join(', '))}${fuera.length > 12 ? '…' : ''}.</div>` : ''}
            ${r.wiped ? '' : `<div class="warn-box ${sigue ? 'red' : ''}"><b>El archivo sigue ahí, con tus contraseñas a la vista de cualquiera.</b> ${porque} <button class="btn ghost xs" id="im-ver" style="margin-top:8px">${ic('folder')}Abrir su carpeta</button></div>`}
            ${r.source === 'Chrome' ? `<div class="info-box"><b>Ahora quítalas de Chrome</b>, para que un virus no pueda robarlas de ahí:<br>
            1. Abre <span class="mono">chrome://password-manager/settings</span> y desactiva «Ofrecer guardar contraseñas».<br>
            2. En <span class="mono">chrome://settings/clearBrowserData</span> → Avanzado, marca solo «Contraseñas y otros datos de inicio de sesión» → «Desde siempre» → Borrar.</div>` : ''}`,
          foot: '<button class="btn primary sm" data-close>Hecho</button>',
        });
        const ver = $('#im-ver', done.el);
        if (ver) ver.onclick = () => api.ShowInFolder(file);
        if (S.view === 'items') renderList();
      } catch (err) { fail(err); } finally { b.classList.remove('busy'); }
    };
  }

  async function exportFlow() {
    let fuera = 'las tarjetas, las contraseñas anteriores y la papelera';
    try {
      const x = await call('exportInfo');
      fuera = [[x.cards, 'tarjeta', 'tarjetas'], [x.history, 'contraseña anterior', 'contraseñas anteriores'], [x.trash, 'entrada de la papelera', 'entradas de la papelera']].filter(([n]) => n).map(([n, una, varias]) => `<b>${n}</b> ${n === 1 ? una : varias}`).join(', ').replace(/, ([^,]*)$/, ' y $1');
    } catch { /* se dice en general */ }
    const master = await askMaster('Exportar sin cifrar', `El archivo llevará <b>todas tus contraseñas en texto normal</b>. Las webs de más y los campos extra van dentro de la nota de cada una. ${fuera ? `No se exporta: ${fuera}.` : ''}</p><p class="mtext">Escribe tu contraseña maestra para confirmar.`, 'Continuar', async (pw) => { await call('verifyMaster', { master: pw }); return pw; });
    if (!master) return;
    const path = await api.PickSaveFile('Guardar exportación', 'turbovault-exportacion.csv', 'CSV', '*.csv');
    if (!path) return;
    try {
      const n = await call('export', { path, master });
      toast(`${n} entradas exportadas. Borra el archivo cuando acabes.`, 'warn', { ttl: 7000, action: 'Ver', onAction: () => api.ShowInFolder(path) });
    } catch (e) { fail(e); }
  }

  // =====================================================================
  // ajustes
  // =====================================================================
  async function renderSettings() {
    const el = $('#settings');
    let st, pairs, never, ext;
    try {
      [st, pairs, never] = await Promise.all([call('settings'), call('pairs').catch(() => []), call('never').catch(() => [])]);
      ext = await api.ExtensionInfo().catch(() => ({}));
    } catch (e) { fail(e); el.innerHTML = `<h1>Ajustes</h1><p class="lead">No se han podido leer: ${esc(e.message)}</p>`; return; }
    pairs = pairs || []; never = never || []; ext = ext || {};
    S.settings = st;
    const seg = (id, vals, cur, fmt) => `<div class="seg" id="${id}">${vals.map((v) => `<button data-v="${v}" class="${v === cur ? 'on' : ''}">${fmt(v)}</button>`).join('')}</div>`;
    const tog = (id, on) => `<label class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></label>`;
    const extLoaded = ext.loaded && ext.loaded.length > 0;
    el.innerHTML = `<h1>Ajustes</h1><p class="lead">Versión ${esc(await api.Version())}</p>
      <div class="card"><h3>${ic('clock')}Sesión</h3>
        <div class="srow" id="st-session-row"><div><b>Tiempo que se queda abierta</b><span>Cuenta desde que la abres y no se alarga al usarla. Al cambiarlo, la sesión de ahora vuelve a contar desde cero con el tiempo nuevo. Se cierra antes si bloqueas Windows, suspendes el PC o cierras sesión.</span></div>
          <select class="fsel" id="st-session">${[1, 2, 5, 10, 15, 30, 60, 120, 240, 480].map((v) => `<option value="${v}" ${v === st.sessionMin ? 'selected' : ''}>${fmtMin(v)}</option>`).join('')}</select></div>
        <div class="srow"><div><b>Preguntar antes de cerrarse</b><span>El último minuto sale un aviso con «Seguir abierta». Apágalo si prefieres que se cierre siempre a su hora.</span></div>${tog('st-ask', !st.sessionFixed)}</div>
        <div class="srow"><div><b>Borrar el portapapeles a los</b><span>Las contraseñas copiadas no van al historial de Windows (Win+V) ni a la nube.</span></div>
          ${seg('st-clip', [10, 20, 30, 60], st.clipSeconds, (v) => v + ' s')}</div>
        <div class="srow"><div><b>Volver a ocultar lo que muestras a los</b><span>Contraseñas, campos secretos y notas que destapas con el ojo.</span></div>
          ${seg('st-reveal', [10, 30, 60], st.revealSec || 30, (v) => v + ' s')}</div>
        <div class="srow"><div><b>Cerrar la bóveda al cerrar la ventana</b><span>Si está apagado, sigue abierta en la bandeja hasta que acabe la sesión (para que la extensión pueda rellenar).</span></div>${tog('st-lockclose', st.lockOnClose)}</div>
        <div class="srow"><div><b>Cerrar la bóveda al minimizar</b><span>Para que nadie la vea si dejas el PC un momento.</span></div>${tog('st-lockmin', st.lockOnMin)}</div></div>
      <div class="card"><h3>${ic('zap')}Buscador rápido</h3>
        <div class="srow"><div><b>Abrirlo con el teclado desde cualquier programa</b><span>Pulsa estas teclas, escribe el nombre y dale a Intro: la contraseña queda copiada.</span>
          <span class="hint warn" id="st-qbusy" hidden>Otro programa ya usa esas teclas, así que ahora no funciona. Púlsalas aquí al lado para elegir otras.</span></div>
          <div class="junto"><button class="btn ghost sm" id="st-qkey" title="Cambiar las teclas"></button>${tog('st-quick', !!st.quickKey)}</div></div></div>
      <div class="card"><h3>${ic('shield')}Privacidad</h3>
        <div class="srow"><div><b>Ocultar la ventana en capturas</b><span>Sale en negro en capturas de pantalla, grabaciones y al compartir pantalla.</span></div>${tog('st-capture', st.hideCapture)}</div>
        <div class="srow"><div><b>Avisar al rellenar</b><span>Un aviso junto al reloj cada vez que el navegador usa una contraseña.</span></div>${tog('st-notify', st.notifyFill)}</div>
        <div class="srow"><div><b>Buscar filtraciones al abrir la bóveda ${que('filtrada')}</b><span>Mira sola si alguna de tus contraseñas está entre las robadas que andan por internet (Have I Been Pwned). La contraseña no sale de tu PC.</span></div>${tog('st-breach', st.autoBreach)}</div>
        <div class="srow"><div><b>Arrancar con Windows</b><span>Deja TurboVAULT en la bandeja (junto a la flechita) para que la extensión funcione siempre.</span></div>${tog('st-auto', st.autostart)}</div></div>
      <div class="card"><h3>${ic('card')}Tarjetas</h3>
        <div class="srow"><div><b>Rellenar tarjetas en el navegador</b><span>El icono de TurboVAULT sale también en los campos de pago (número, titular, caducidad, CVC) y rellena la tarjeta que elijas, también en los recuadros de pago de Stripe, Adyen, Redsys, PayPal… El PIN nunca se rellena.</span></div>${tog('st-cards', st.cards)}</div>
        <div class="srow"><div><b>Pedir la contraseña maestra al rellenar</b><span>Antes de dar una tarjeta al navegador, TurboVAULT abre su ventana para que escribas la contraseña maestra (nunca en la página). Si la acabas de escribir, durante un minuto no la vuelve a pedir.</span></div>${tog('st-cardask', st.cardAsk)}</div>
        <div class="srow"><div><b>Tapar los datos en la página</b><span>Lo que rellena se ve como puntos (••••): no sale si compartes pantalla, grabas o alguien mira. La web lo recibe igual. Si escribes en el campo, se vuelve a ver.</span></div>${tog('st-cardmask', st.cardMask)}</div></div>
      <div class="card"><h3>${ic('key')}Contraseña maestra ${que('maestra')}</h3>
        <div class="srow"><div><b>Cambiar la contraseña maestra</b><span>Las copias que ya tienes hechas siguen abriéndose con la de antes.</span></div>
          <button class="btn ghost sm" id="st-master">Cambiar…</button></div></div>
      <div class="card"><h3>${ic('browser')}Navegador</h3>
        <div class="srow"><div><b>Extensión</b><span>${extLoaded ? 'Cargada en el navegador.' : 'Aún no está cargada en el navegador.'} ${ext.host ? '' : 'El puente con el navegador no está registrado.'}</span>
          <span class="mono">${esc(ext.dir || '')}</span></div>
          <button class="btn ${extLoaded ? 'ghost' : 'primary'} sm" id="st-ext">${extLoaded ? 'Reinstalar' : 'Preparar'}</button></div>
        ${pairs.length ? pairs.map((p) => `<div class="srow"><div><b>${esc(p.name || 'Navegador')}</b><span>Vinculado ${esc(fmtDate(p.created))}</span></div><button class="btn ghost xs danger-txt" data-unpair="${esc(p.hash)}">Desvincular</button></div>`).join('')
          : '<div class="srow"><div><b>Ningún navegador vinculado</b><span>Al usar la extensión por primera vez te pedirá vincularla con un código.</span></div></div>'}</div>
      <div class="card"><h3>${ic('globe')}Webs donde no ofrecer guardar</h3>
        ${never.length ? never.map((h) => `<div class="srow"><div><b>${esc(h)}</b></div><button class="btn ghost xs" data-never="${esc(h)}">Quitar</button></div>`).join('') : '<p style="margin:0">Ninguna.</p>'}</div>
      <div class="card"><h3>${ic('folder')}Datos</h3>
        <div class="srow"><div><b>Carpeta de la bóveda ${que('boveda')}</b><span class="mono">${esc(await api.DataFolder())}</span><span>Solo tu usuario de Windows puede abrirla.</span></div>
          <button class="btn ghost sm" id="st-folder">Abrir</button></div></div>`;
    // Si no se ha podido guardar, el control vuelve a como estaba.
    const set = async (patch) => { try { S.settings = await call('setSettings', patch); toast('Guardado'); return true; } catch (e) { fail(e); repinta(); return false; } };
    const repinta = () => {
      const s = S.settings || st;
      for (const [id, k] of [['lockclose', 'lockOnClose'], ['lockmin', 'lockOnMin'], ['capture', 'hideCapture'], ['notify', 'notifyFill'], ['breach', 'autoBreach'], ['auto', 'autostart'], ['cards', 'cards'], ['cardask', 'cardAsk'], ['cardmask', 'cardMask']]) { const c = $('#st-' + id); if (c) c.checked = !!s[k]; }
      for (const [id, v] of [['clip', s.clipSeconds], ['reveal', s.revealSec || 30]]) $$(`#st-${id} button`).forEach((x) => x.classList.toggle('on', +x.dataset.v === v));
      if ($('#st-session')) $('#st-session').value = s.sessionMin;
      if ($('#st-ask')) $('#st-ask').checked = !s.sessionFixed;
      const qk = $('#st-qkey');
      if (qk) { $('#st-quick').checked = !!s.quickKey; qk.hidden = !s.quickKey; qk.textContent = nombreTeclas(s.quickKey); $('#st-qbusy').hidden = !(s.quickKey && s.quickBusy); }
    };
    repinta();
    $('#st-ask').onchange = (e) => set({ sessionFixed: !e.target.checked });
    $('#st-quick').onchange = async (e) => { await set({ quickKey: e.target.checked ? S.quickAntes || 'ctrl+shift+space' : '' }); repinta(); };
    $('#st-qkey').onclick = () => cambiaTeclas(repinta);
    S.quickAntes = st.quickKey || S.quickAntes;
    $('#st-session').onchange = async (e) => {
      const v = +e.target.value;
      try {
        S.settings = await call('setSettings', { sessionMin: v });
        await refreshState();
        toast(`Se cerrará dentro de ${fmtMin(v)}${v >= 120 ? '. Recuerda bloquear Windows (Win+L) si te alejas del PC' : ''}`, v >= 120 ? 'warn' : 'ok', { ttl: 5000 });
      } catch (err) { fail(err); repinta(); }
    };
    $$('#st-clip button').forEach((b) => (b.onclick = () => { set({ clipSeconds: +b.dataset.v }); $$('#st-clip button').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#st-capture').onchange = async (e) => { const v = e.target.checked; if (await set({ hideCapture: v })) api.Protect(v); };
    $('#st-notify').onchange = (e) => set({ notifyFill: e.target.checked });
    $('#st-auto').onchange = (e) => set({ autostart: e.target.checked });
    $$('#st-reveal button').forEach((b) => (b.onclick = () => { set({ revealSec: +b.dataset.v }); $$('#st-reveal button').forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#st-lockclose').onchange = (e) => set({ lockOnClose: e.target.checked });
    $('#st-lockmin').onchange = (e) => set({ lockOnMin: e.target.checked });
    $('#st-breach').onchange = (e) => set({ autoBreach: e.target.checked });
    $('#st-cards').onchange = (e) => set({ cards: e.target.checked });
    $('#st-cardmask').onchange = (e) => set({ cardMask: e.target.checked });
    $('#st-cardask').onchange = async (e) => {
      if (e.target.checked) { set({ cardAsk: true }); return; }
      // Quitar esta protección pide la propia contraseña maestra.
      const ok = await askMaster('Dejar de pedir la contraseña maestra', 'El navegador podrá rellenar tus tarjetas con la bóveda abierta sin que la escribas. Escribe tu contraseña maestra para confirmarlo.', 'Dejar de pedirla', async (pw) => { await call('verifyMaster', { master: pw }); return true; });
      if (ok) set({ cardAsk: false }); else e.target.checked = true;
    };
    $('#st-master').onclick = changeMaster;
    $('#st-ext').onclick = setupExtension;
    $('#st-folder').onclick = async () => api.ShowInFolder(await api.DataFolder());
    $$('[data-unpair]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox('Desvincular', 'Ese navegador dejará de poder pedir contraseñas hasta que lo vuelvas a vincular.', 'Desvincular', true))) return;
      try { await call('unpair', { hash: b.dataset.unpair }); renderSettings(); } catch (e) { fail(e); }
    }));
    $$('[data-never]').forEach((b) => (b.onclick = async () => { try { await call('setNever', { host: b.dataset.never, on: false }); renderSettings(); } catch (e) { fail(e); } }));
  }

  // «ctrl+shift+space» → «Ctrl + Mayús + Espacio»
  const nombreTeclas = (k) => (k || '').split('+').filter(Boolean).map((p) => ({ ctrl: 'Ctrl', shift: 'Mayús', alt: 'Alt', win: 'Windows', space: 'Espacio' }[p] || p.toUpperCase())).join(' + ');
  function cambiaTeclas(luego) {
    const m = modal({
      title: 'Teclas del buscador rápido',
      body: `<p class="mtext">Pulsa ahora la combinación que quieras: dos teclas de <b>Ctrl</b>, <b>Alt</b> o <b>Mayús</b> y una letra, un número, Espacio o F1–F12.</p>
        <div class="teclas" id="tk" tabindex="0">${esc(nombreTeclas(S.settings.quickKey))}</div><div class="hint bad" id="tk-err"></div>`,
      foot: '<button class="btn ghost sm" data-close>Cancelar</button><button class="btn primary sm" id="tk-ok" disabled>Usar estas</button>',
    });
    let k = '';
    const caja = $('#tk', m.el), ok = $('#tk-ok', m.el), err = $('#tk-err', m.el);
    setTimeout(() => caja.focus(), 40);
    caja.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Tab') return;
      e.preventDefault(); e.stopPropagation();
      const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', e.metaKey && 'win'].filter(Boolean);
      const t = e.code === 'Space' ? 'space' : /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : /^Digit\d$/.test(e.code) ? e.code[5] : /^F([1-9]|1[0-2])$/.test(e.code) ? e.code.toLowerCase() : '';
      if (!t && k && e.key === 'Enter') { ok.click(); return; }
      caja.textContent = nombreTeclas([...mods, t].filter(Boolean).join('+')) || '…';
      err.textContent = '';
      k = t ? [...mods, t].join('+') : '';
      ok.disabled = !k;
    });
    ok.onclick = async () => {
      try { S.settings = await call('setSettings', { quickKey: k }); m.close(); toast(`Ahora se abre con ${nombreTeclas(k)}`); S.quickAntes = k; luego(); } catch (e) { err.textContent = e.message; m.shake(); caja.focus(); }
    };
  }

  async function setupExtension() {
    try {
      const info = (await api.SetupExtension()) || {};
      const b = info.browser || { name: 'Chrome', page: 'chrome://extensions/', load: 'Cargar descomprimida', toggle: 'arriba a la derecha' };
      const where = info.opened
        ? `Se ha abierto <span class="mono">${esc(b.page)}</span> en ${esc(b.name)} y la ruta de la extensión ya está copiada.`
        : 'La ruta de la extensión ya está copiada. Abre tu navegador y escribe <span class="mono">chrome://extensions</span> (<span class="mono">edge://extensions</span> en Edge) en la barra de direcciones.';
      modal({
        title: `Cargar la extensión en ${esc(info.opened ? b.name : 'el navegador')}`,
        body: `<p class="mtext">${where}</p>
          <ol class="mtext" style="padding-left:18px;margin:0 0 10px"><li>Activa <b>Modo de desarrollador</b> (${esc(b.toggle)}).</li>
          <li>Pulsa <b>${esc(b.load)}</b>.</li><li>Pega la ruta (Ctrl+V) en la barra de la ventana y pulsa <b>Seleccionar carpeta</b>.</li></ol>
          <p class="mtext">El navegador no deja que un programa instale extensiones por su cuenta; este paso se hace una sola vez. Después, fija la extensión en la barra (icono del puzle).</p>`,
        foot: '<button class="btn primary sm" data-close>Entendido</button>',
      });
      if (S.view === 'settings') renderSettings();
    } catch (e) { fail(e); }
  }

  function changeMaster() {
    const m = modal({
      title: 'Cambiar contraseña maestra',
      body: `<label class="field"><span>Contraseña maestra actual</span><input type="password" id="cm-old" autocomplete="off" spellcheck="false"></label>
        <label class="field"><span>Nueva <em>· mínimo 12 caracteres</em></span><div class="pw"><input type="password" id="cm-new" autocomplete="off" spellcheck="false"><button type="button" class="ibtn in-btn" id="cm-eye" title="Ver">${ic('eye')}</button></div>
          <div class="strength"><i id="cm-bar"></i></div><div class="sinfo"><b id="cm-label">&nbsp;</b><span id="cm-crack"></span></div><div class="hint" id="cm-warn"></div></label>
        <button type="button" class="btn ghost sm" id="cm-sug" style="margin:0 0 14px">${ic('dice')}Sugerir una frase segura</button>
        <label class="field"><span>Repite la nueva</span><input type="password" id="cm-new2" autocomplete="off" spellcheck="false"></label>
        <div class="hint bad" id="cm-err"></div>`,
      foot: `<div class="hint left" id="cm-why"></div><button class="btn ghost sm" data-close>Cancelar</button><button class="btn primary sm" id="cm-go" disabled>Cambiar</button>`,
    });
    const el = m.el, old = $('#cm-old', el), nw = $('#cm-new', el), nw2 = $('#cm-new2', el), go2 = $('#cm-go', el);
    let score = 0;
    // Con el botón apagado siempre se dice qué falta.
    const upd = () => {
      const mal = nw2.value && nw.value !== nw2.value;
      $('#cm-err', el).textContent = mal ? 'No coinciden.' : '';
      $('#cm-why', el).textContent = !old.value ? 'Falta la actual.' : !nw.value ? 'Falta la nueva.' : score < 3 ? 'La nueva se adivina con facilidad.' : !nw2.value ? 'Repite la nueva.' : '';
      go2.disabled = !(old.value && score >= 3 && nw.value === nw2.value);
    };
    const mide = async () => {
      if (!nw.value) { meter('#cm', null); score = 0; upd(); return; }
      try {
        const v = nw.value, s = await call('strength', { password: v, master: true });
        if (v !== nw.value) return;
        score = v.length >= 12 ? s.score : Math.min(s.score, 1);
        meter('#cm', s, v.length < 12 ? 'Faltan caracteres: mínimo 12.' : '');
      } catch { /* nada */ }
      upd();
    };
    const chk = debounce(mide, 120);
    nw.addEventListener('input', () => { score = 0; chk(); upd(); });
    nw2.addEventListener('input', upd);
    old.addEventListener('input', upd);
    upd();
    $('#cm-eye', el).onclick = () => { const t = nw.type === 'password' ? 'text' : 'password'; nw.type = t; nw2.type = t; };
    $('#cm-sug', el).onclick = async () => {
      try {
        const g = await call('suggest');
        nw.value = g.password; nw2.value = ''; nw.type = 'text'; nw2.type = 'text';
        chk();
        toast('Apúntala en papel antes de seguir. Después repítela abajo.', 'ok', { ttl: 5000 });
        nw2.focus();
      } catch (e) { fail(e); }
    };
    let cambiando = false;
    go2.onclick = async () => {
      if (cambiando) return;
      cambiando = true;
      go2.classList.add('busy');
      try {
        await call('changeMaster', { old: old.value, new: nw.value });
        m.close();
        toast('Contraseña maestra cambiada');
      } catch (e) {
        $('#cm-err', el).textContent = e.code === 'wrong' ? 'La contraseña actual no es correcta.' : e.message;
        m.shake();
        if (e.code === 'wrong') old.select();
      } finally { cambiando = false; go2.classList.remove('busy'); }
    };
    el.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter' || !e.target.matches('input')) return;
      e.preventDefault();
      if (go2.disabled) await mide(); // recién escrita, aún no se había medido
      if (!go2.disabled) go2.click();
    });
  }

  function atajos() {
    const qk = S.settings && S.settings.quickKey;
    const l = [['Ctrl+F', 'Buscar'], ['Ctrl+C', 'Copiar la contraseña (o doble clic en la fila)'], ['Ctrl+B', 'Copiar el usuario'], ['Ctrl+Mayús+C', 'Copiar el código 2FA'],
      ['↑+↓', 'Pasar de una a otra'], ['Intro', 'Editar'], ['Ctrl+N', 'Nueva entrada'], ['Supr', 'Mover a la papelera'],
      ['Ctrl+clic', 'Marcar varias, de una en una'], ['Mayús+clic', 'Marcar todas hasta esa'], ['Ctrl+A', 'Marcarlas todas'],
      ['Ctrl+L', 'Cerrar la bóveda'], ...(qk ? [[nombreTeclas(qk).replace(/ /g, ''), 'Buscador rápido, desde cualquier programa']] : []), ['?', 'Ver esta lista']];
    modal({ title: 'Atajos de teclado', body: `<div class="atajos">${l.map(([k, t]) => `<div>${kbd(k)}</div><span>${esc(t)}</span>`).join('')}</div>`, foot: '<button class="btn primary sm" data-close>Entendido</button>' });
  }

  // =====================================================================
  // teclado
  // =====================================================================
  document.addEventListener('keydown', (e) => {
    if (!S.state || !S.state.unlocked || S.mode !== '') return;
    if (e.ctrlKey && e.key.toLowerCase() === 'l') { e.preventDefault(); lockNow(); return; } // cerrar rápido, haya lo que haya delante
    if (abiertos.length) return;
    const inField = e.target.closest('input, textarea, select');
    if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); if (S.view !== 'items') go('items'); qIn.focus(); qIn.select(); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'n') { e.preventDefault(); openEditor(null); return; }
    if (e.key === '?' && !inField) { e.preventDefault(); atajos(); return; }
    if (inField) {
      if (e.key === 'Escape') { if (e.target === qIn && qIn.value) $('#q-clear').click(); else e.target.blur(); }
      return;
    }
    const enBoton = e.target.closest('button, a');
    if (S.view === 'gen' && e.key === ' ' && !enBoton) { e.preventDefault(); $('#g-new').click(); return; }
    if (S.view !== 'items') return;
    if (e.key === 'Escape' && S.marks.size) { limpiaMarcas(); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); S.marks = new Set(visibleItems().map((i) => i.id)); pintaMarcas(); return; }
    if (e.key === ' ' && !enBoton && e.target.closest('.row-i[data-id]')) { // con el foco en una fila, la barra la marca
      e.preventDefault();
      const id = e.target.closest('.row-i').dataset.id;
      if (!S.marks.delete(id)) S.marks.add(id);
      S.ancla = id;
      pintaMarcas();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const list = visibleItems();
      if (!list.length) return;
      let i = list.findIndex((x) => x.id === S.sel);
      i = e.key === 'ArrowDown' ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
      if (e.shiftKey) { if (!S.marks.size) S.ancla = S.sel; marcaHasta(list[i].id); } else limpiaMarcas();
      select(list[i].id);
      const row = $(`.row-i[data-id="${CSS.escape(list[i].id)}"]`);
      if (row) row.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (S.sel && e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'c') { const it = findItem(S.sel); if (it && it.hasTotp) copyField(it.id, 'totp'); return; }
    if (e.ctrlKey && e.key.toLowerCase() === 'c' && String(getSelection())) return; // con un texto seleccionado, se copia ese texto
    if (S.sel && e.ctrlKey && e.key.toLowerCase() === 'c') { const it = findItem(S.sel); if (it && it.hasPassword) copyField(it.id, 'password'); else if (it && it.type === 'card') copyField(it.id, 'card:number'); return; }
    if (S.sel && e.ctrlKey && e.key.toLowerCase() === 'b') { const it = findItem(S.sel); if (it && it.username) copyField(it.id, 'username'); return; }
    if (e.key === 'Enter') {
      if (enBoton) return; // el botón ya hace lo suyo
      const fila = e.target.closest('.row-i[data-id]');
      if (fila && fila.dataset.id !== S.sel) select(fila.dataset.id);
      else if (S.sel) editSelected();
      return;
    }
    if (e.key === 'Delete' && S.marks.size) { varias(S.filter === 'trash' ? 'purge' : 'delete'); return; }
    if (S.sel && e.key === 'Delete') { const it = findItem(S.sel); if (it) (it.deleted ? purge : del)(it.id); }
  });

  // =====================================================================
  // buscador rápido: la ventanita que sale con el atajo
  // =====================================================================
  const Rapido = (() => {
    const box = $('#rapido'), q = $('#rp-q'), lista = $('#rp-l'), pie = $('#rp-pie');
    let l = [], i = 0, info = null, fuera = false, dice = null, hallado = new Map(), ocupado = false, leida = false;
    // Escondida no se queda con nada: ni lo escrito ni la lista.
    const limpia = () => { q.value = ''; lista.innerHTML = ''; pie.innerHTML = ''; l = []; i = 0; info = null; dice = null; hallado = new Map(); leida = false; if (S.mode === 'quick') S.items = []; };
    const relee = async () => { if (fuera || !leida) return; try { const x = await call('items', { trash: false }); if (!fuera && leida) { S.items = x || []; pinta(); } } catch { /* cerrada */ } };
    const esconde = async () => { if (fuera) return; fuera = true; limpia(); const p = $('#lk-pw'); if (p) p.value = ''; try { await api.QuickHide(); } catch { /* sin ventana */ } };
    async function sale() {
      fuera = false; ocupado = false;
      if (!S.state) return;
      if (!S.state.unlocked) { box.hidden = true; renderLock(true); return; }
      $('#lock').hidden = true;
      limpia();
      box.hidden = false;
      q.focus();
      try {
        const [items, donde] = await Promise.all([call('items', { trash: false }), call('quickInfo').catch(() => null), S.settings ? 0 : call('settings').then((s) => (S.settings = s)).catch(() => {})]);
        if (fuera) return;
        S.items = items || []; info = donde; leida = true;
      } catch (e) { if (e.code !== 'locked') { dice = [e.message, true]; } }
      pinta();
    }
    // Sin escribir nada, las que más a mano suelen hacer falta: las últimas usadas.
    const busca = () => {
      const t = q.value.trim(), f = fold(t), uso = (a, b) => (b.used || 0) - (a.used || 0) || a.title.localeCompare(b.title, 'es', { sensitivity: 'base' });
      const x = t ? S.items.filter((it) => coincide(it, t) || hallado.has(it.id)) : S.items.slice();
      const nota = (it) => (!t ? 0 : fold(it.title).startsWith(f) ? 0 : coincide(it, t) ? 1 : 2);
      return x.sort((a, b) => nota(a) - nota(b) || uso(a, b)).slice(0, 40);
    };
    /** Qué copia Intro en cada clase de entrada. */
    const principal = (it) => (it.type === 'card' ? ['card:number', 'el número', 'Número copiado'] : it.type === 'note' ? (!it.hasNotes ? null : ['notes', 'la nota', 'Nota copiada'])
      : it.hasPassword ? ['password', 'la contraseña', 'Contraseña copiada'] : it.username ? ['username', 'el usuario', 'Usuario copiado'] : null);
    const escribible = (it) => it && it.type !== 'card' && it.type !== 'note' && it.hasPassword;
    function pinta() {
      l = busca();
      i = Math.max(0, Math.min(i, l.length - 1));
      lista.innerHTML = l.length ? l.map((it, n) => `<div class="row-i ${n === i ? 'sel' : ''}" data-n="${n}">${avatar(it, 'sm')}<div class="t"><b><span>${esc(it.title)}</span></b><small>${esc((q.value.trim() && !coincide(it, q.value) && hallado.get(it.id)) || (it.type === 'card' ? cardLine(it) : it.type === 'note' ? 'Nota segura' : it.username || (it.urls && it.urls[0] ? hostOf(it.urls[0]) : '') || '—'))}</small></div></div>`).join('')
        : leida ? `<div class="empty"><b>${S.items.length ? 'Nada coincide' : 'Tu bóveda está vacía'}</b></div>` : '';
      const s = $('.sel', lista);
      if (s) s.scrollIntoView({ block: 'nearest' });
      pintaPie();
    }
    function pintaPie() {
      const it = l[i], p = it && principal(it);
      const hace = (que, k, texto) => `<button data-r="${que}">${kbd(k)}<span>${texto}</span></button>`;
      let h = '';
      if (dice) h = `<p class="${dice[1] ? 'mal' : ''}">${esc(dice[0])}</p>`;
      if (it && (!dice || dice[1])) {
        if (p) h += hace('copia', 'Intro', `Copiar ${p[1]}`);
        if (it.hasTotp) h += hace('codigo', 'Ctrl+T', 'Copiar el código 2FA');
        if (escribible(it) && info && info.target && !info.admin) h += hace('escribe', 'Ctrl+Intro', `Escribir ${it.username ? 'usuario y contraseña' : 'la contraseña'} en <b>${esc(info.title || info.app)}</b>`);
        else if (escribible(it) && info && info.admin) h += `<p>En «${esc(info.title || info.app)}» no se puede escribir: está abierto como administrador. Copia y pega.</p>`;
      }
      pie.innerHTML = h + `<button class="link" data-r="completa">Abrir TurboVAULT completo</button>`;
    }
    async function copia(field, texto) {
      const it = l[i];
      if (!it || ocupado) return;
      ocupado = true;
      try {
        const r = await call('copy', { id: it.id, field });
        dice = [`${texto}${r && r.clearIn ? ` · se borra del portapapeles en ${r.clearIn} s` : ''}`, false];
        pintaPie();
        await sleep(700);
        await esconde();
      } catch (e) { dice = [e.message, true]; pintaPie(); } finally { ocupado = false; }
    }
    // Se quita de en medio, y TurboVAULT escribe solo si la ventana de delante es la que se ha enseñado.
    async function escribe() {
      const it = l[i];
      if (!escribible(it) || !info || !info.target || info.admin || ocupado) return;
      ocupado = true; fuera = true;
      try {
        await api.QuickHide();
        await call('quickWrite', { id: it.id, target: info.target });
        limpia();
      } catch (e) {
        fuera = false;
        try { await api.QuickBack(); info = await call('quickInfo'); } catch { info = null; }
        dice = [e.message, true];
        pintaPie();
        q.focus();
      } finally { ocupado = false; }
    }
    const completa = async () => { try { await api.OpenMain(); } catch (e) { dice = [e.message || String(e), true]; pintaPie(); return; } esconde(); };
    const haz = (que) => { const it = l[i], p = it && principal(it); if (que === 'copia' && p) copia(p[0], p[2]); if (que === 'codigo' && it && it.hasTotp) copia('totp', 'Código 2FA copiado'); if (que === 'escribe') escribe(); if (que === 'completa') completa(); };
    const dentroDe = debounce(async () => {
      const t = q.value.trim();
      if (t.length < 2) return;
      try { const x = await call('find', { q: t }); if (q.value.trim() === t) { hallado = new Map(x.map((y) => [y.id, y.where])); pinta(); } } catch { /* cerrada */ }
    }, 150);
    q.addEventListener('input', () => { i = 0; dice = null; hallado = new Map(); pinta(); dentroDe(); });
    lista.addEventListener('click', (e) => { const f = e.target.closest('[data-n]'); if (f) { i = +f.dataset.n; dice = null; pinta(); q.focus(); haz('copia'); } });
    pie.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) haz(b.dataset.r); });
    document.addEventListener('keydown', (e) => {
      if (S.mode !== 'quick') return;
      if (e.key === 'Escape') { e.preventDefault(); esconde(); return; }
      if (box.hidden) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i += e.key === 'ArrowDown' ? 1 : -1; dice = null; pinta(); return; }
      if (e.ctrlKey && e.key.toLowerCase() === 't') { e.preventDefault(); haz('codigo'); return; }
      if (e.key === 'Enter' && !e.target.closest('button')) { e.preventDefault(); haz(e.ctrlKey ? 'escribe' : 'copia'); }
    });
    // Al irse a otro programa se esconde, como cualquier buscador.
    window.addEventListener('blur', () => { if (S.mode === 'quick') setTimeout(() => { if (!document.hasFocus()) esconde(); }, 150); });
    return { sale, esconde, limpia, completa, relee, abierta: () => { if (!fuera) sale(); } };
  })();

  // =====================================================================
  // soltar archivos en la ventana
  // =====================================================================
  // Lo que no se recoge se para siempre: si no, un archivo o un enlace soltado se llevaría la ventana a otra página.
  const conArchivos = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  document.addEventListener('dragover', (e) => {
    if (e.defaultPrevented) return;
    const f = conArchivos(e);
    if (!f && !arrastrando.length && e.target.closest && e.target.closest('input, textarea')) return; // mover un texto dentro de un campo
    e.preventDefault();
    e.dataTransfer.dropEffect = f && S.mode === '' && S.state && S.state.unlocked ? 'copy' : 'none';
    document.body.classList.toggle('soltando', f && S.mode === '' && !!S.state && S.state.unlocked);
  });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('soltando'); });
  document.addEventListener('drop', (e) => {
    document.body.classList.remove('soltando');
    if (e.defaultPrevented) return;
    const f = conArchivos(e);
    if (!f && !arrastrando.length && e.target.closest && e.target.closest('input, textarea')) return;
    e.preventDefault();
    const img = f && [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
    if (!img) return;
    if (S.sueltaImagen) S.sueltaImagen(img);
    else if (S.mode === '' && S.state && S.state.unlocked) toast('Para leer un código QR, abre antes la entrada de esa web con «Editar» y suéltalo allí', 'ok', { ttl: 6000 });
  });
  // Las rutas de lo soltado las da el programa.
  if (rt.OnFileDrop) rt.OnFileDrop((x, y, rutas) => {
    if (S.mode !== '' || !S.state || !S.state.unlocked || abiertos.length || !rutas || !rutas.length) return;
    const f = rutas[0];
    if (/\.(csv|json)$/i.test(f)) { go('io'); importFlow(f); } else if (/\.tvault$/i.test(f)) { go('backup'); restoreFlow(f); } else if (!/\.(png|jpe?g|webp|gif|bmp)$/i.test(f)) toast('Aquí puedes soltar un CSV o JSON con contraseñas, o una copia de TurboVAULT', 'warn', { ttl: 5000 });
  }, false);

  // ---------- arranque ----------
  (async () => {
    try { S.mode = (await api.Mode()) || ''; } catch { S.mode = ''; }
    document.body.classList.toggle('compact', S.mode !== '');
    document.body.classList.toggle('rapida', S.mode === 'quick');
    renderSide();
    await refreshState();
    try { S.settings = await call('settings'); poneOrden(); } catch { /* cerrada */ }
  })();
})();
