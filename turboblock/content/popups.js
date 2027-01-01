/* TurboBLOCK · ventanas emergentes (mundo aislado, document_start).
 * - Cuenta al service worker cada clic real: en qué enlace o botón, y si pedías
 *   abrir en otra pestaña (target, Ctrl, Mayús, botón central). Así se distingue
 *   una ventana que pediste de una "popunder".
 * - Enseña el aviso de «ventana bloqueada» con Abrir / Permitir en esta web.
 */
(() => {
  if (globalThis.__turboblockPopups) return;
  globalThis.__turboblockPopups = true;

  // Al recargarse la extensión (listas nuevas, otra versión), este guion se queda huérfano:
  // el nuevo ya está puesto y este tiene que callarse.
  const off = new AbortController();
  const tell = (msg) => {
    try {
      if (chrome.runtime?.id) { chrome.runtime.sendMessage(msg).catch(() => {}); return; }
    } catch { /* huérfano */ }
    off.abort();
  };

  const CONTROL = 'button,input[type=button],input[type=submit],input[type=image],[role=button],[role=link],[role=menuitem],[role=tab],select,summary,label,[onclick]';

  // Hacia arriba, saliendo también de los componentes (shadow DOM) de la web.
  const up = (e) => e.assignedSlot || e.parentElement || (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null);
  const near = (e, sel) => { for (; e; e = up(e)) if (e.matches(sel)) return e; return null; };

  // Lo que se ha pulsado de verdad. Fuera de un componente solo se ve su caja: se entra
  // hasta el enlace o el botón que hay dentro, aunque el componente sea cerrado.
  const pressed = (ev) => {
    let t = ev.composedPath()[0];
    if (!(t instanceof Element)) return null;
    for (let i = 0; i < 10 && t instanceof HTMLElement; i++) {
      let inner = null;
      try {
        const root = chrome.dom?.openOrClosedShadowRoot(t);
        inner = root && (ev.clientX === undefined ? root.activeElement : root.elementFromPoint(ev.clientX, ev.clientY));
        if (inner && inner.getRootNode() !== root) inner = null;
      } catch { /* sin componente dentro */ }
      if (!inner || inner === t) break;
      t = inner;
    }
    return t;
  };

  // Un enlace que no lleva a ningún sitio ("#", "javascript:") es en realidad un botón.
  const navigates = (a) => {
    const raw = (a.getAttribute('href') || '').trim();
    if (!raw || raw.startsWith('#') || /^javascript:/i.test(raw)) return false;
    try {
      const u = new URL(a.href), here = new URL(location.href);
      return !(u.origin === here.origin && u.pathname === here.pathname && u.search === here.search);
    } catch { return false; }
  };

  // Botones hechos con un <div> (sin role ni onclick): se les reconoce por el cursor
  // de mano, tabindex o una clase de botón. Solo si tienen tamaño de botón: una capa
  // que tapa el vídeo entero (lo típico para colar una popunder) no cuenta.
  const looksLikeButton = (el) => {
    for (let e = el, i = 0; e && i < 4; e = up(e), i++) {
      const r = e.getBoundingClientRect();
      if (r.width > 480 || r.height > 160 || r.width * r.height > 60000) return false;
      const cls = typeof e.className === 'string' ? e.className : '';
      if (e.hasAttribute('tabindex') || /(^|[\s_-])(btn|button|boton)([\s_-]|$)/i.test(cls)) return true;
      // El cursor se hereda: solo cuenta donde empieza (una capa con cursor de mano no
      // convierte en botón todo lo que lleva dentro).
      try {
        const parent = up(e);
        if (getComputedStyle(e).cursor === 'pointer' && (!parent || getComputedStyle(parent).cursor !== 'pointer')) return true;
      } catch { /* sin estilos */ }
    }
    return false;
  };

  const report = (ev, menu = false) => {
    if (!ev.isTrusted) return; // los clics simulados por scripts no cuentan
    const t = pressed(ev);
    if (!t) return;
    const a = near(t, 'a[href], area[href]');
    const form = near(t, 'form');
    const link = a && navigates(a);
    const target = (a || form)?.getAttribute('target') || '';
    const newTab = ev.button === 1 || ev.ctrlKey || ev.metaKey || ev.shiftKey || (target !== '' && target !== '_self' && target !== '_top' && target !== '_parent');
    // getAttribute: un formulario puede tener un campo que se llame «action».
    let action = '';
    if (form && near(t, 'button,input[type=submit]')) { try { action = new URL(form.getAttribute('action') || '', location.href).href; } catch { /* rara */ } }
    tell({
      type: 'click',
      href: link ? a.href : action,
      newTab,
      // Intro en un campo de un formulario también es pulsar su botón.
      control: !link && (!!a || !!near(t, CONTROL) || (ev.key === 'Enter' && !!form) || looksLikeButton(t)),
      menu, // clic derecho: puede acabar en «Abrir enlace en una pestaña nueva»
    });
  };
  const listen = (type, f) => addEventListener(type, f, { capture: true, signal: off.signal });
  listen('pointerdown', (ev) => report(ev));
  listen('auxclick', (ev) => report(ev));
  listen('contextmenu', (ev) => report(ev, true));
  listen('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') report(ev); });
  // El programa de fondo pregunta si aquí hay alguien mirando los clics antes de cerrar nada.
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => { if (msg?.type === 'alive') reply(true); });

  if (window !== top) return;

  // ---------- aviso ----------
  let box = null, count = 0, timer = 0;
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'popupBlocked') show(msg);
  });

  const ICON = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3l7 2.6V11c0 4.4-3 8.3-7 9.6C8 19.3 5 15.4 5 11V5.6z" fill="var(--txt)"/><rect x="8.6" y="10.2" width="6.8" height="2.4" rx=".8" fill="var(--bg)"/></svg>';

  function show(msg) {
    count++;
    if (!box) {
      const hostEl = document.createElement('turboblock-toast');
      const root = hostEl.attachShadow({ mode: 'closed' });
      root.innerHTML = `<style>
        :host{all:initial;position:fixed;z-index:2147483647;right:18px;bottom:18px}
        .t{--panel:#171a20;--panel2:#1e222a;--alto:#262b34;--bg:#101216;--brd:#2c313b;--brd2:#414856;--txt:#eef0f3;--muted:#b3b8c2;--acento:#eef0f3;--sobre:#101216;--vivo:#fff;--ok:#62d49c;--warn:#f0b849;--bad:#ff8f85;--curva:1;--sombra:0 0 0 transparent;font:13px/1.4 system-ui,"Segoe UI",sans-serif;color:var(--txt);width:330px;
          background:var(--panel);border:1px solid var(--brd2);border-radius:calc(5px * var(--curva));
          padding:12px 14px 12px;display:grid;gap:9px;animation:in .2s ease-out}
        @keyframes in{from{transform:translateY(10px);opacity:0}}
        .h{display:flex;align-items:center;gap:10px}
        .ic{width:30px;height:30px;border-radius:calc(4px * var(--curva));display:grid;place-items:center;flex:none;
          background:var(--bg);border:1px solid var(--brd)}
        .tx{display:grid;min-width:0;flex:1}
        .m{font-weight:650}
        .u{color:var(--muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .n{display:none;font:700 11px/18px system-ui;min-width:18px;padding:0 5px;border-radius:calc(4px * var(--curva));background:var(--acento);color:var(--sobre);text-align:center}
        .n.on{display:inline-block}
        .b{display:flex;gap:6px;justify-content:flex-end}
        button{font:inherit;font-size:12px;color:var(--txt);background:var(--panel2);border:1px solid var(--brd);
          border-radius:calc(4px * var(--curva));padding:5px 11px;cursor:pointer;transition:background .12s}
        button:hover{background:var(--alto)}
        button.p{background:var(--acento);border-color:var(--acento);font-weight:600;color:var(--sobre)}
        button.x{background:none;border:none;color:var(--muted);padding:2px 6px;font-size:14px;align-self:flex-start}
        .bar{height:2px;border-radius:calc(2px * var(--curva));background:var(--acento);transform-origin:left;animation:bar 9s linear forwards}
        @keyframes bar{to{transform:scaleX(0)}}
      </style>
      <div class="t"><div class="h"><div class="ic">${ICON}</div><div class="tx"><span class="m"></span><span class="u"></span></div>
      <span class="n"></span><button class="x" title="Cerrar">✕</button></div>
      <div class="b"><button class="allow">Permitir en esta web</button><button class="p open">Abrir</button></div><div class="bar"></div></div>`;
      // Los colores elegidos en TurboSETUP. Van en la pieza y no en :host para que la web no los pueda cambiar.
      chrome.storage.local.get('aspecto').then(({ aspecto }) => { if (aspecto) root.querySelector('style').textContent += aspecto.replace(':root', '.t'); }, () => {});
      box = { el: hostEl, root, m: root.querySelector('.m'), u: root.querySelector('.u'), n: root.querySelector('.n'), url: '' };
      root.querySelector('.x').onclick = hide;
      root.querySelector('.open').onclick = () => { tell({ type: 'openPopup', url: box.url }); hide(); };
      root.querySelector('.allow').onclick = () => { tell({ type: 'allowPopups', host: location.hostname }); hide(); };
      (document.body || document.documentElement).appendChild(hostEl);
    }
    box.url = msg.url;
    box.m.textContent = 'Ventana emergente bloqueada';
    box.u.textContent = msg.host;
    box.u.title = msg.url;
    box.n.textContent = count;
    box.n.classList.toggle('on', count > 1);
    const bar = box.root.querySelector('.bar');
    bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
    clearTimeout(timer);
    timer = setTimeout(hide, 9000);
  }
  function hide() {
    clearTimeout(timer);
    box?.el.remove();
    box = null;
    count = 0;
  }
})();
