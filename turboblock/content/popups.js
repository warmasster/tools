/* TurboBLOCK · ventanas emergentes (mundo aislado, document_start).
 * - Cuenta al service worker cada clic real: en qué enlace o botón, y si pedías
 *   abrir en otra pestaña (target, Ctrl, Mayús, botón central). Así se distingue
 *   una ventana que pediste de una "popunder".
 * - Enseña el aviso de «ventana bloqueada» con Abrir / Permitir en esta web.
 */
(() => {
  if (globalThis.__turboblockPopups) return;
  globalThis.__turboblockPopups = true;

  const CONTROL = 'button,input[type=button],input[type=submit],input[type=image],[role=button],[role=link],[role=menuitem],[role=tab],select,summary,label,[onclick]';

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
    for (let e = el, i = 0; e && i < 4; e = e.parentElement, i++) {
      const r = e.getBoundingClientRect();
      if (r.width > 480 || r.height > 160 || r.width * r.height > 60000) return false;
      const cls = typeof e.className === 'string' ? e.className : '';
      if (e.hasAttribute('tabindex') || /(^|[\s_-])(btn|button|boton)([\s_-]|$)/i.test(cls)) return true;
      // El cursor se hereda: solo cuenta donde empieza (una capa con cursor de mano no
      // convierte en botón todo lo que lleva dentro).
      try {
        const parent = e.parentElement;
        if (getComputedStyle(e).cursor === 'pointer' && (!parent || getComputedStyle(parent).cursor !== 'pointer')) return true;
      } catch { /* sin estilos */ }
    }
    return false;
  };

  const report = (ev, menu = false) => {
    if (!ev.isTrusted) return; // los clics simulados por scripts no cuentan
    const t = ev.target instanceof Element ? ev.target : null;
    if (!t) return;
    const a = t.closest('a[href], area[href]');
    const form = t.closest('form');
    const link = a && navigates(a);
    const target = (a || form)?.getAttribute('target') || '';
    const newTab = ev.button === 1 || ev.ctrlKey || ev.metaKey || ev.shiftKey || (target !== '' && target !== '_self' && target !== '_top' && target !== '_parent');
    chrome.runtime.sendMessage({
      type: 'click',
      href: link ? a.href : (form && t.closest('button,input[type=submit]') ? form.action : ''),
      newTab,
      control: !link && (!!a || !!t.closest(CONTROL) || looksLikeButton(t)),
      menu, // clic derecho: puede acabar en «Abrir enlace en una pestaña nueva»
    }).catch(() => {});
  };
  addEventListener('pointerdown', (ev) => report(ev), true);
  addEventListener('auxclick', (ev) => report(ev), true);
  addEventListener('contextmenu', (ev) => report(ev, true), true);
  addEventListener('keydown', (ev) => { if (ev.isTrusted && (ev.key === 'Enter' || ev.key === ' ')) report(ev); }, true);

  if (window !== top) return;

  // ---------- aviso ----------
  let box = null, count = 0, timer = 0;
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'popupBlocked') show(msg);
  });

  const ICON = '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3l7 2.6V11c0 4.4-3 8.3-7 9.6C8 19.3 5 15.4 5 11V5.6z" fill="#eef0f3"/><rect x="8.6" y="10.2" width="6.8" height="2.4" rx=".8" fill="#101216"/></svg>';

  function show(msg) {
    count++;
    if (!box) {
      const hostEl = document.createElement('turboblock-toast');
      const root = hostEl.attachShadow({ mode: 'closed' });
      root.innerHTML = `<style>
        :host{all:initial;position:fixed;z-index:2147483647;right:18px;bottom:18px}
        .t{font:13px/1.4 system-ui,"Segoe UI",sans-serif;color:#eef0f3;width:330px;
          background:#171a20;border:1px solid #414856;border-radius:5px;
          padding:12px 14px 12px;display:grid;gap:9px;animation:in .2s ease-out}
        @keyframes in{from{transform:translateY(10px);opacity:0}}
        .h{display:flex;align-items:center;gap:10px}
        .ic{width:30px;height:30px;border-radius:4px;display:grid;place-items:center;flex:none;
          background:#101216;border:1px solid #2c313b}
        .tx{display:grid;min-width:0;flex:1}
        .m{font-weight:650}
        .u{color:#b3b8c2;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .n{display:none;font:700 11px/18px system-ui;min-width:18px;padding:0 5px;border-radius:4px;background:#eef0f3;color:#101216;text-align:center}
        .n.on{display:inline-block}
        .b{display:flex;gap:6px;justify-content:flex-end}
        button{font:inherit;font-size:12px;color:#eef0f3;background:#1e222a;border:1px solid #2c313b;
          border-radius:4px;padding:5px 11px;cursor:pointer;transition:background .12s}
        button:hover{background:#262b34}
        button.p{background:#eef0f3;border-color:#eef0f3;font-weight:600;color:#101216}
        button.x{background:none;border:none;color:#b3b8c2;padding:2px 6px;font-size:14px;align-self:flex-start}
        .bar{height:2px;border-radius:2px;background:#eef0f3;transform-origin:left;animation:bar 9s linear forwards}
        @keyframes bar{to{transform:scaleX(0)}}
      </style>
      <div class="t"><div class="h"><div class="ic">${ICON}</div><div class="tx"><span class="m"></span><span class="u"></span></div>
      <span class="n"></span><button class="x" title="Cerrar">✕</button></div>
      <div class="b"><button class="allow">Permitir en esta web</button><button class="p open">Abrir</button></div><div class="bar"></div></div>`;
      box = { el: hostEl, root, m: root.querySelector('.m'), u: root.querySelector('.u'), n: root.querySelector('.n'), url: '' };
      root.querySelector('.x').onclick = hide;
      root.querySelector('.open').onclick = () => { chrome.runtime.sendMessage({ type: 'openPopup', url: box.url }); hide(); };
      root.querySelector('.allow').onclick = () => { chrome.runtime.sendMessage({ type: 'allowPopups', host: location.hostname }); hide(); };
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
