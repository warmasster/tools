/* TurboBLOCK · un aviso pequeño dentro de la página, abajo a la derecha, que se quita solo.
 * Se inyecta cuando hace falta (al ocultar algo, con los atajos, al copiar un enlace…).
 *
 *   __turboblockNotice({ text, detail, copy, seconds, buttons: [{ id, text, main, run }] })
 *
 * copy: además copia ese texto; si la página no deja, sale un botón «Copiar».
 */
(() => {
  if (globalThis.__turboblockNotice) return;

  let box = null, timer = 0;
  const hide = () => { clearTimeout(timer); box?.remove(); box = null; };

  /** Copia sin pedir permisos a Chrome. Devuelve si ha podido. */
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* http, o la página no tiene el foco */ }
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;left:-9999px;top:0';
    (document.body || document.documentElement).append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* no se puede */ }
    t.remove();
    return ok;
  }

  async function show({ text, detail = '', copy = '', seconds = 7, buttons = [] }) {
    if (copy && !(await copyText(copy))) {
      text = 'Aquí está el enlace limpio';
      detail = copy;
      seconds = 20;
      buttons = [{ id: 'copy', text: 'Copiar', main: true, run: async () => show({ text: (await copyText(copy)) ? 'Enlace copiado' : 'Esta página no deja copiar', detail: copy }) }];
    }
    hide();
    box = document.createElement('turboblock-aviso');
    const root = box.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      :host{all:initial;position:fixed;z-index:2147483647;right:18px;bottom:18px}
      .t{--panel:#171a20;--panel2:#1e222a;--alto:#262b34;--bg:#101216;--brd:#2c313b;--brd2:#414856;--txt:#eef0f3;--muted:#b3b8c2;--acento:#eef0f3;--sobre:#101216;--curva:1;
        font:13.5px/1.4 system-ui,"Segoe UI",sans-serif;color:var(--txt);box-sizing:border-box;width:max-content;max-width:min(400px,calc(100vw - 36px));
        background:var(--panel);border:1px solid var(--brd2);border-radius:calc(5px * var(--curva));padding:11px 10px 11px 14px;display:flex;align-items:center;gap:10px;animation:in .2s ease-out}
      @keyframes in{from{transform:translateY(10px);opacity:0}}
      @media (prefers-reduced-motion:reduce){.t{animation:none}}
      .tx{display:grid;gap:1px;min-width:0;flex:1}
      .m{font-weight:600}
      .u{color:var(--muted);font-size:12.5px;overflow-wrap:anywhere;max-height:5.6em;overflow:hidden}
      .u:empty{display:none}
      button{font:inherit;font-size:13px;color:var(--txt);background:var(--panel2);border:1px solid var(--brd2);border-radius:calc(4px * var(--curva));padding:5px 12px;cursor:pointer;flex:none}
      button:hover{background:var(--alto)}
      button:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
      button.main{background:var(--acento);border-color:var(--acento);color:var(--sobre);font-weight:600}
      button.x{background:none;border:none;color:var(--muted);padding:4px 7px}
    </style><div class="t" role="status"><div class="tx"><span class="m"></span><span class="u"></span></div></div>`;
    root.querySelector('.m').textContent = text;
    root.querySelector('.u').textContent = detail;
    const row = root.querySelector('.t');
    for (const b of [...buttons, { id: 'x', text: '✕', label: 'Cerrar' }]) {
      const e = Object.assign(document.createElement('button'), { textContent: b.text, className: b.id + (b.main ? ' main' : '') });
      if (b.label) { e.title = b.label; e.setAttribute('aria-label', b.label); }
      e.onclick = () => { hide(); b.run?.(); };
      row.append(e);
    }
    // Los colores elegidos en TurboSETUP. Van en la pieza y no en :host para que la web no los pueda cambiar.
    try { chrome.storage.local.get('aspecto').then(({ aspecto }) => { if (aspecto) root.querySelector('style').textContent += aspecto.replace(':root', '.t'); }, () => {}); } catch { /* recargada */ }
    // A pantalla completa solo se ve lo que está dentro de lo que la ocupa.
    const full = document.fullscreenElement;
    (full && full.localName !== 'video' && full.localName !== 'iframe' ? full : document.body || document.documentElement).append(box);
    const wait = () => { clearTimeout(timer); timer = setTimeout(hide, seconds * 1000); };
    row.onmouseenter = () => clearTimeout(timer);
    row.onmouseleave = wait;
    wait();
  }

  globalThis.__turboblockNotice = show;
})();
