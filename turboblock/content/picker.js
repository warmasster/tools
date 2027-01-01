/* TurboBLOCK · ocultar un elemento a mano. Se inyecta al pulsar «Ocultar elemento».
 *
 * Una capa transparente tapa la página entera: los clics no le llegan ni a ella ni a los
 * anuncios que van en un marco, y así también se pueden elegir. «Ocultar» guarda el filtro
 * "dominio##selector" en Mis filtros; «Solo ahora» lo quita hasta que se recarga.
 */
(() => {
  if (globalThis.__turboblockPicker) { globalThis.__turboblockPicker.stop(); return; }

  // Un archivo del disco no tiene dominio: un filtro suyo valdría para todas las webs.
  const host = location.hostname.replace(/^www\.(?=.+\.)/, '');
  const wrap = document.createElement('turboblock-picker');
  const root = wrap.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host{all:initial}
    .cap,.hl,.panel{--panel:#171a20;--panel2:#1e222a;--alto:#262b34;--bg:#101216;--brd:#2c313b;--brd2:#414856;--txt:#eef0f3;--muted:#b3b8c2;--dim:#9aa1ae;--acento:#eef0f3;--sobre:#101216;--vivo:#fff;--ok:#62d49c;--warn:#f0b849;--bad:#ff8f85;--curva:1;--sombra:0 0 0 transparent}
    [hidden]{display:none!important}
    .cap{position:fixed;inset:0;z-index:2147483645;cursor:crosshair}
    .hl{position:fixed;pointer-events:none;z-index:2147483646;box-sizing:border-box;border:2px solid var(--acento);background:color-mix(in srgb,var(--bg) 24%,transparent);outline:2px solid var(--bg);border-radius:calc(3px * var(--curva))}
    .panel{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483647;box-sizing:border-box;font:13.5px/1.45 "Segoe UI",system-ui,sans-serif;
      color:var(--txt);background:var(--panel);border:1px solid var(--brd2);border-radius:calc(5px * var(--curva));
      padding:14px 16px;display:grid;gap:12px;width:min(520px,calc(100vw - 24px))}
    .head{cursor:grab;display:grid;gap:3px;touch-action:none;user-select:none}
    .what{font-size:15px;font-weight:600}
    .n{font-variant-numeric:tabular-nums}
    .tip{color:var(--muted);font-size:12.5px}
    .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
    .sp{flex:1}
    button{font:inherit;font-size:13px;color:var(--txt);background:var(--panel2);border:1px solid var(--brd2);border-radius:calc(4px * var(--curva));padding:6px 13px;cursor:pointer}
    button:hover{background:var(--alto)}
    button:focus-visible,input:focus-visible{outline:2px solid var(--acento);outline-offset:2px}
    button:disabled{opacity:.45;cursor:default}
    button.p{background:var(--acento);color:var(--sobre);border-color:var(--acento);font-weight:600}
    button.sq{padding:6px 11px;min-width:34px}
    button.link{background:none;border-color:transparent;color:var(--muted);padding:6px 4px}
    .pick{display:inline-flex;border:1px solid var(--brd2);border-radius:calc(4px * var(--curva));overflow:hidden}
    .pick button{border:none;border-radius:0;background:none;color:var(--muted)}
    .pick button[aria-pressed=true]{background:var(--acento);color:var(--sobre);font-weight:600}
    input{width:100%;box-sizing:border-box;font:12.5px "Cascadia Mono",Consolas,monospace;color:var(--txt);background:var(--bg);border:1px solid var(--brd2);border-radius:calc(4px * var(--curva));padding:7px 9px}
  </style>
  <div class="cap"></div>
  <div class="hl" hidden></div>
  <div class="panel" role="dialog" aria-label="Ocultar un elemento">
    <div class="head"><span class="what">Haz clic en lo que quieras quitar</span>
      <span class="tip"><span class="n"></span><span class="keys"></span></span></div>
    <div class="row both" hidden><div class="pick" role="group" aria-label="Cuántos"><button class="one" aria-pressed="true">Solo este</button><button class="all" aria-pressed="false"></button></div></div>
    <div class="row code" hidden><input class="sel" spellcheck="false" autocomplete="off" aria-label="Selector" placeholder="div.banner"></div>
    <div class="row"><button class="down sq" title="Más pequeño (↓)" aria-label="Más pequeño">−</button><button class="up sq" title="Más grande (↑)" aria-label="Más grande">+</button><button class="adv link" aria-expanded="false">Avanzado</button><span class="sp"></span>
      <button class="cancel">Cancelar</button><button class="now" title="Lo quita hasta que recargues la página (Supr)">Solo ahora</button><button class="p ok" title="No vuelve a salir en esta web (Intro)">Ocultar</button></div>
  </div>`;
  const $ = (c) => root.querySelector('.' + c);
  // Los colores elegidos en TurboSETUP. Van en las piezas y no en :host para que la web no los pueda cambiar.
  chrome.storage.local.get('aspecto').then(({ aspecto }) => { if (aspecto) root.querySelector('style').textContent += aspecto.replace(':root', '.cap,.hl,.panel'); }, () => {});
  const cap = $('cap'), panel = $('panel'), input = $('sel'), hls = [$('hl')];
  document.documentElement.appendChild(wrap);

  let picked = null, chain = [], depth = 0, locked = false;
  let all = false; // «Todos los parecidos»
  let own = false; // el selector lo ha escrito la persona
  let like = ''; // selector de los parecidos, si hay más de uno
  const undone = []; // lo quitado con «Solo ahora»

  // ---------- selectores ----------
  const good = (c) => /^[a-zA-Z_-][\w-]{1,40}$/.test(c) && !/\d{4,}|[a-f0-9]{8,}/i.test(c);
  const many = (sel) => { try { return document.querySelectorAll(sel).length; } catch { return -1; } };
  const classes = (el) => [...el.classList].filter(good).slice(0, 3).map((c) => '.' + CSS.escape(c)).join('');
  const isRoot = (e) => !e || e === document.documentElement || e === document.body;

  function part(el, exact) {
    if (el.id && good(el.id) && many('#' + CSS.escape(el.id)) === 1) return '#' + CSS.escape(el.id);
    const cls = classes(el);
    let s = el.localName + cls;
    if ((exact || !cls) && el.parentElement) {
      const same = [...el.parentElement.children].filter((x) => x.localName === el.localName);
      if (same.length > 1) s += `:nth-of-type(${same.indexOf(el) + 1})`;
    }
    return s;
  }
  /** Un selector que solo da con este elemento. */
  function only(el) {
    for (const exact of [false, true]) {
      const parts = [];
      for (let e = el, i = 0; !isRoot(e) && (exact || i < 4); e = e.parentElement, i++) {
        parts.unshift(part(e, exact));
        if (many(parts.join(' > ')) === 1) return parts.join(' > ');
        if (parts[0].startsWith('#')) break; // más arriba ya no se afina nada
      }
      if (exact) return (parts[0].startsWith('#') ? '' : 'body > ') + parts.join(' > ');
    }
  }
  /** El de los que se parecen: mismas clases, o el mismo sitio dentro de la misma caja. */
  function similar(el) {
    const cls = classes(el), p = el.parentElement;
    const tries = cls ? [el.localName + cls, `${el.localName}.${cls.split('.')[1]}`] : [];
    if (!isRoot(p) && classes(p)) tries.push(`${p.localName}${classes(p)} > ${el.localName}${cls}`);
    return tries.find((s) => many(s) > 1) || '';
  }

  // ---------- lo que se ve ----------
  const targets = () => { try { return input.value.trim() ? [...document.querySelectorAll(input.value)].filter((e) => e !== wrap) : []; } catch { return null; } };

  function draw() {
    const l = (targets() || []).slice(0, 80);
    // El que tienes debajo, el primero.
    if (picked && l.includes(picked)) { l.splice(l.indexOf(picked), 1); l.unshift(picked); }
    while (hls.length < l.length) hls.push(root.insertBefore(Object.assign(document.createElement('div'), { className: 'hl' }), panel));
    hls.forEach((h, i) => {
      const r = l[i]?.getBoundingClientRect();
      h.hidden = !r;
      if (r) Object.assign(h.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    });
  }
  function paint() {
    const l = targets(), n = l?.length || 0;
    $('n').textContent = l === null ? 'no válido' : !input.value ? '' : n === 1 ? '1 elemento' : `${n} elementos`;
    $('what').textContent = !locked ? 'Haz clic en lo que quieras quitar' : l === null ? 'Ese selector no está bien escrito' : n === 1 ? '¿Quitamos esto?' : n ? `¿Quitamos los ${n}?` : 'No coincide con nada';
    $('n').hidden = !own; // si no, cuántos son ya lo dice el título
    $('keys').textContent = !locked ? 'Esc para salir' : (own ? ' · ' : '') + (host ? 'Intro lo oculta · ' : '') + 'Supr lo quita solo ahora · Esc sale';
    $('both').hidden = !locked || !like || own;
    $('one').setAttribute('aria-pressed', String(!all));
    $('all').setAttribute('aria-pressed', String(all));
    $('all').textContent = like ? `Todos los parecidos (${many(like)})` : '';
    $('up').disabled = $('down').disabled = !picked || own;
    $('ok').disabled = $('now').disabled = !n;
    $('ok').hidden = !host;
    draw();
  }
  function choose(el) {
    picked = el;
    own = false;
    like = similar(el);
    if (!like) all = false;
    input.value = all ? like : only(el);
    paint();
  }

  // ---------- elegir ----------
  const under = (x, y) => {
    wrap.style.display = 'none';
    const el = document.elementFromPoint(x, y);
    wrap.style.display = '';
    return isRoot(el) ? null : el;
  };
  // Dentro de una pieza cerrada los sucesos no dicen en qué han caído: se mira por su sitio.
  const inPanel = (ev) => {
    if (!ev.composedPath().includes(wrap)) return false;
    if (ev.type === 'click' && ev.detail === 0) return panel.contains(root.activeElement); // con el teclado
    return panel.contains(root.elementFromPoint(ev.clientX, ev.clientY));
  };
  function fix(el) { locked = true; chain = [el]; depth = 0; choose(el); }
  function move(dir) {
    if (!picked || own) return;
    if (chain[depth] !== picked) { chain = [picked]; depth = 0; }
    if (dir > 0) {
      const p = chain[depth].parentElement;
      if (!isRoot(p)) { if (depth === chain.length - 1) chain.push(p); depth++; }
    } else if (depth > 0) depth--;
    locked = true;
    all = false;
    choose(chain[depth]);
  }
  function again() { locked = false; picked = null; chain = []; all = own = false; like = ''; input.value = ''; paint(); }

  // ---------- quitar ----------
  function now(l) {
    for (const e of l) {
      undone.push([e, e.style.getPropertyValue('display'), e.style.getPropertyPriority('display')]);
      e.style.setProperty('display', 'none', 'important');
    }
  }
  const back = (list) => { for (const [e, v, p] of list) { if (v) e.style.setProperty('display', v, p); else e.style.removeProperty('display'); } };
  const say = (o) => globalThis.__turboblockNotice?.(o);
  const tell = async (msg) => {
    let r;
    try { r = await chrome.runtime.sendMessage(msg); } catch (e) { r = { error: /context invalidated/i.test(e.message) ? 'TurboBLOCK se acaba de actualizar: recarga la página' : e.message }; }
    if (r?.error) say({ text: 'No se ha podido guardar', detail: r.error });
    return !r?.error;
  };

  function justNow(stay) {
    const l = targets();
    if (!l?.length) return;
    const from = undone.length;
    now(l);
    if (stay) { again(); return; }
    stop();
    const mine = undone.slice(from);
    say({ text: 'Quitado hasta que recargues', buttons: [{ id: 'undo', text: 'Deshacer', run: () => back(mine) }] });
  }
  async function hideIt() {
    const sel = input.value.trim(), l = targets();
    if (!host || !l?.length) return;
    const filter = `${host}##${sel}`, css = globalThis.__turboblockCosmetic;
    stop();
    if (css?.hide) css.hide(sel); else now(l);
    if (!(await tell({ type: 'addFilter', filter }))) { if (css?.show) css.show(sel); else back(undone); return; }
    say({
      text: l.length === 1 ? 'Ocultado' : `Ocultados ${l.length}`, detail: 'No volverá a salir en esta web.',
      buttons: [{ id: 'undo', text: 'Deshacer', async run() { if (await tell({ type: 'delFilter', filter })) { css?.show?.(sel); back(undone); } } }],
    });
  }

  // ---------- ratón y teclado ----------
  function onMove(ev) {
    if (locked || inPanel(ev)) return;
    const el = under(ev.clientX, ev.clientY);
    if (el && el !== picked) choose(el);
  }
  function onPointer(ev) {
    if (inPanel(ev)) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (ev.type !== 'click') return;
    const el = under(ev.clientX, ev.clientY);
    if (el) { all = false; fix(el); }
  }
  function onKey(ev) {
    const at = root.activeElement;
    const act = { Escape: () => stop(), Enter: at?.localName === 'button' ? null : () => { if (host) hideIt(); else justNow(); } };
    if (at !== input) Object.assign(act, { ArrowUp: () => move(1), ArrowDown: () => move(-1), Delete: () => justNow(true) });
    // Lo que se teclea aquí no es para la página, que puede tener sus propios atajos.
    if (act[ev.key]) ev.preventDefault();
    if (act[ev.key] || at) ev.stopImmediatePropagation();
    if (ev.type === 'keydown') act[ev.key]?.();
  }
  // La capa se come la rueda dentro de las cajas que tienen su propia barra.
  function onWheel(ev) {
    if (inPanel(ev)) return;
    for (let e = under(ev.clientX, ev.clientY); !isRoot(e); e = e.parentElement) {
      if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) { e.scrollBy(0, ev.deltaY); return; }
    }
  }

  input.addEventListener('input', () => { own = true; locked = true; paint(); });
  // Los botones no se quedan con el foco al pulsarlos con el ratón: si no, Intro los repetiría.
  panel.addEventListener('mousedown', (ev) => { if (ev.target !== input) ev.preventDefault(); });
  $('up').onclick = () => move(1);
  $('down').onclick = () => move(-1);
  $('one').onclick = () => { all = false; choose(picked); };
  $('all').onclick = () => { all = true; choose(picked); };
  $('cancel').onclick = () => stop();
  $('now').onclick = () => justNow();
  $('ok').onclick = () => hideIt();
  $('adv').onclick = () => {
    const c = $('code');
    c.hidden = !c.hidden;
    $('adv').setAttribute('aria-expanded', String(!c.hidden));
    if (!c.hidden) input.focus();
  };
  // Si el panel tapa lo que buscas, se arrastra por el título.
  $('head').addEventListener('pointerdown', (ev) => {
    const r = panel.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    const drag = (e) => Object.assign(panel.style, {
      transform: 'none', bottom: 'auto', left: Math.min(Math.max(0, e.clientX - dx), innerWidth - r.width) + 'px', top: Math.min(Math.max(0, e.clientY - dy), innerHeight - r.height) + 'px',
    });
    $('head').setPointerCapture(ev.pointerId);
    $('head').addEventListener('pointermove', drag);
    $('head').addEventListener('lostpointercapture', () => $('head').removeEventListener('pointermove', drag), { once: true });
  });

  const off = new AbortController();
  const listen = (types, f, o = {}) => { for (const t of types) addEventListener(t, f, { capture: true, signal: off.signal, ...o }); };
  listen(['mousemove'], onMove);
  listen(['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick', 'contextmenu', 'touchstart', 'touchend'], onPointer, { passive: false });
  listen(['keydown', 'keyup', 'keypress'], onKey);
  listen(['wheel'], onWheel, { passive: true });
  listen(['scroll', 'resize'], () => draw(), { passive: true });

  function stop() {
    off.abort();
    wrap.remove();
    delete globalThis.__turboblockPicker;
  }
  globalThis.__turboblockPicker = { stop };
  paint();
  if (!host) $('keys').textContent = 'En un archivo de tu PC solo se puede quitar por ahora · Esc para salir';
})();
