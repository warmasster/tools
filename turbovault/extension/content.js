// TurboVAULT en las páginas: un botón dentro de cada campo de inicio de sesión
// y de pago (de color con la bóveda abierta y gris si está cerrada), un menú
// con lo guardado para esta web (o tus tarjetas) y la oferta de guardar al
// enviar. Nada se rellena sin que lo pidas, y todo lo que se dibuja va en un
// shadow DOM cerrado, fuera del alcance de los scripts de la página.
(() => {
  // Si ya había una copia en esta página (de antes de recargar la extensión),
  // se retira y se queda esta.
  if (typeof window.__turbovault === 'function') { try { window.__turbovault(); } catch { /* nada */ } }

  const isTop = window === window.top;
  let sameOriginFrame = isTop;
  if (!isTop) {
    try { sameOriginFrame = window.top.location.origin === location.origin; } catch { sameOriginFrame = false; }
  }
  // Los recuadros de pago de las pasarelas (Stripe, Adyen, Redsys…) van en un marco
  // de otra web dentro de la tienda: ahí solo se rellenan tarjetas (payhosts.js).
  const payFrame = !sameOriginFrame && location.protocol === 'https:' && !!(self.TV_PAY && self.TV_PAY.isPayHost(location.hostname));
  if (!sameOriginFrame && !payFrame) return; // marcos de otras webs: ni se tocan
  // Web de la página principal (para no rellenar en otra si cambia mientras confirmas).
  const topOrigin = isTop ? location.origin : (location.ancestorOrigins && location.ancestorOrigins.length ? location.ancestorOrigins[location.ancestorOrigins.length - 1] : '');
  window.__turbovault = teardown;

  // Al recargar o quitar la extensión, esta copia se queda sin conexión: se
  // retira sola (iconos fuera, la página como estaba).
  let dead = false;
  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch { return false; } };
  const on = (target, type, fn, opts) => target.addEventListener(type, (e) => { if (!dead) fn(e); }, opts);

  const bg = (msg) => new Promise((resolve, reject) => {
    if (!alive()) { teardown(); reject(new Error('La extensión se ha recargado')); return; }
    try {
      chrome.runtime.sendMessage(msg, (r) => {
        if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
        if (!r) { resolve(null); return; }
        if (r.ok) resolve(r.data); else reject(Object.assign(new Error(r.error), { code: r.code }));
      });
    } catch (e) { if (!alive()) teardown(); reject(e); }
  });

  // ---------- clics de verdad ----------
  // La página no puede pulsar por ti: solo cuentan eventos reales (isTrusted)
  // sobre botones que llevan un momento totalmente visibles. Con la
  // IntersectionObserver v2 Chrome dice si algo los tapa, los vuelve
  // transparentes o los deforma (lo que haría una web para engañarte). Por eso
  // nada de lo que se pulsa lleva transparencias, filtros ni animaciones.
  let lastGesture = 0;
  for (const t of ['pointerdown', 'keydown']) on(window, t, (e) => { if (e.isTrusted) lastGesture = Date.now(); }, true);
  const VISIBLE_MS = 300;
  const visibleSince = new WeakMap();
  const ioV2 = typeof IntersectionObserverEntry !== 'undefined' && 'isVisible' in IntersectionObserverEntry.prototype;
  let io = null;
  function watch(el) {
    if (!ioV2) return;
    if (!io) {
      io = new IntersectionObserver((entries) => {
        for (const en of entries) {
          if (en.isVisible && en.intersectionRatio >= 0.6) { if (!visibleSince.has(en.target)) visibleSince.set(en.target, en.time); }
          else visibleSince.delete(en.target);
        }
      }, { trackVisibility: true, delay: 100, threshold: [0, 0.6, 1] });
    }
    io.observe(el);
  }
  function realClick(e, el) {
    if (!e.isTrusted) return false;
    if (!ioV2) return true;
    const t = visibleSince.get(el);
    return t !== undefined && performance.now() - t >= VISIBLE_MS;
  }
  function onRealClick(el, fn) {
    watch(el);
    el.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (realClick(e, el)) fn();
    });
  }

  // ---------- campos ----------
  const USER_RE = /user|e-?mail|correo|usuario|login|account|cuenta|identifier|ident|dni|nif|phone|m[oó]vil|tel[eé]fono/i;
  const OTP_RE = /otp|totp|2fa|mfa|one.?time|verif|c[oó]digo|security.?code|auth.?code|token/i;
  const SIGNUP_RE = /registr|crear (una )?cuenta|create (an )?account|sign ?up|join|reg[ií]strate|alta/i;
  const SUBMIT_RE = /iniciar|entrar|acceder|log ?in|sign ?in|continuar|continue|siguiente|next|enviar|submit|registr|crear|create|sign ?up|guardar|save|cambiar|change|verif|confirm/i;

  const textTypes = new Set(['text', 'email', 'tel', '']);

  // Mientras tiene el foco, el campo lleva autocomplete="off" para que Chrome
  // no saque sus sugerencias encima del menú; aquí se guarda el valor de la
  // página para devolverlo al salir (y para entender el campo).
  const acSaved = new WeakMap();
  const acOf = (el) => ((acSaved.has(el) ? acSaved.get(el) : el.getAttribute('autocomplete')) || '').toLowerCase();

  function visible(el) {
    if (!el || !el.isConnected || el.disabled) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 12) return false;
    // Fuera de la página por arriba o por la izquierda (left: -9999px y parecidos): una
    // web puede esconder ahí campos para que se rellenen sin que lo veas. (Por la
    // derecha o por abajo no se mira: las webs que se desplazan dentro de un recuadro
    // tienen campos legítimos ahí; en las de derecha a izquierda, tampoco a la izquierda.)
    const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
    if (r.bottom + scrollY <= 0 || (!rtl && r.right + scrollX <= 0)) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity || '1') <= 0.05) return false;
    // Transparente por estar dentro de algo transparente.
    for (let p = el.parentElement, i = 0; p && i < 12; p = p.parentElement, i++) {
      if (parseFloat(getComputedStyle(p).opacity || '1') <= 0.05) return false;
    }
    return true;
  }
  const attrs = (el) => [el.name, el.id, el.getAttribute('placeholder'), el.getAttribute('aria-label'), acOf(el)].join(' ');
  const scopeOf = (el) => el.form || el.closest('form') || document;
  const pwFields = (scope, onlyVisible = true) => [...scope.querySelectorAll('input[type=password]')].filter((x) => (onlyVisible ? visible(x) : x.isConnected));

  function isSignup(el) {
    const scope = scopeOf(el);
    if (scope.querySelector('input[autocomplete~="new-password"]')) return true;
    if (pwFields(scope).length >= 2) return true;
    const text = scope === document ? document.title : (scope.innerText || '').slice(0, 2000);
    return SIGNUP_RE.test(text) && !/iniciar sesi[oó]n|log ?in|sign ?in/i.test(text.slice(0, 200));
  }

  // ---------- campos de tarjeta ----------
  // Primero lo que dice la web (autocomplete="cc-…"); si no, por su nombre o su
  // etiqueta, y solo cerca de un número de tarjeta (o en un recuadro de pago).
  const CC_AC = { 'cc-number': 'cc-number', 'cc-name': 'cc-name', 'cc-given-name': 'cc-given', 'cc-family-name': 'cc-family', 'cc-exp': 'cc-exp', 'cc-exp-month': 'cc-month', 'cc-exp-year': 'cc-year', 'cc-csc': 'cc-csc' };
  const CC_NUM_RE = /card.?num|cc.?num|cardno|card.?no([^a-z]|$)|credit.?card|debit.?card|n[uú]m(ero)?.{0,6}tarjeta|tarjeta.{0,4}n[uú]m|(^|[^a-z])pan([^a-z]|$)/i;
  const CC_NUM_PH = /^\s*(\d{4}|[x•*0]{4})([\s-]?(\d{4}|[x•*0]{4})){2,3}\s*$/i;
  const CC_CSC_RE = /cvc|cvv|csc|cvn|cvd|(^|[^a-z])cid([^a-z]|$)|security.?code|c[oó]d(igo)?.{0,6}seguridad|card.?code|card.?verif|verification.?(code|value|number)/i;
  const CC_EXP_RE = /expir|exp.?(date|month|year|mm|yy|aa)|cc.?exp|card.?exp|caduc|vencim|vence|valid.?(thru|until|hasta)|fecha.{0,8}(cad|venc|exp)|(^|[^a-z])mm\s*\/\s*(aa|yy)/i;
  const CC_MONTH_RE = /month|(^|[^a-z])mes([^a-z]|$)|(^|[^a-z])mm([^a-z]|$)/i;
  const CC_YEAR_RE = /year|a[nñ]o([^a-z]|$)|(^|[^a-z])(yy|aa)(yy|aa)?([^a-z]|$)/i;
  const CC_NAME_RE = /card.?holder|holder.?name|name.?on.?(the.?)?card|nameoncard|titular|nombre.{0,15}tarjeta|cc.?name|card.?name/i;
  const isCard = (k) => !!k && k.startsWith('cc-');
  const cardsOn = () => !!(pageState && pageState.cards);
  let cardSeen = false; // hay campos de tarjeta pero aún no se sabe si están activadas

  const labelText = (el) => { try { return [...(el.labels || [])].map((l) => l.textContent).join(' ').slice(0, 120); } catch { return ''; } };
  const cardAttrs = (el) => `${attrs(el)} ${labelText(el)}`;
  const numberish = (x) => {
    if (/(^|\s)cc-number(\s|$)/.test(acOf(x))) return true;
    const a = cardAttrs(x);
    return (CC_NUM_RE.test(a) || CC_NUM_PH.test(x.getAttribute('placeholder') || '')) && !CC_CSC_RE.test(a) && !CC_EXP_RE.test(a) && !CC_NAME_RE.test(a);
  };
  function payIframeOnPage() {
    if (!self.TV_PAY) return false;
    for (const f of document.querySelectorAll('iframe[src]')) {
      try { if (self.TV_PAY.isPayHost(new URL(f.src, location.href).hostname)) return true; } catch { /* nada */ }
    }
    return false;
  }
  function nearCardNumber(el) {
    if (payFrame) return true;
    for (const x of scopeOf(el).querySelectorAll('input')) if (x !== el && numberish(x)) return true;
    return payIframeOnPage(); // el número va en el recuadro de la pasarela
  }
  // Un desplegable sin nombre claro: por sus opciones.
  function selectKind(sel) {
    const y = new Date().getFullYear();
    if ([...sel.options].some((o) => `${o.value} ${o.text}`.includes(String(y + 1)))) return 'cc-year';
    return sel.options.length >= 12 && sel.options.length <= 14 ? 'cc-month' : null;
  }
  function cardKind(el, type, ac) {
    for (const tok of ac.split(/\s+/)) if (CC_AC[tok]) return type === 'password' && tok !== 'cc-csc' ? null : CC_AC[tok];
    const sel = el.tagName === 'SELECT';
    if (!sel && !textTypes.has(type) && type !== 'number' && type !== 'password') return null;
    const a = cardAttrs(el);
    let k = null;
    if (CC_CSC_RE.test(a)) k = 'cc-csc';
    else if (CC_EXP_RE.test(a) || (sel && (CC_MONTH_RE.test(a) || CC_YEAR_RE.test(a)))) {
      const m = CC_MONTH_RE.test(a), y = CC_YEAR_RE.test(a);
      k = m && !y ? 'cc-month' : y && !m ? 'cc-year' : sel ? selectKind(el) : 'cc-exp';
    } else if (CC_NAME_RE.test(a)) k = 'cc-name';
    else if (!sel && type !== 'password' && (CC_NUM_RE.test(a) || CC_NUM_PH.test(el.getAttribute('placeholder') || ''))) return 'cc-number';
    if (!k || (type === 'password' && k !== 'cc-csc')) return null;
    return nearCardNumber(el) ? k : null;
  }

  function kindOf(el) {
    if (!el || el.tagName !== 'INPUT' || el.readOnly) return null;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    const ac = acOf(el);
    const cc = cardKind(el, type, ac);
    if (cc) {
      if (cardsOn()) return cc;
      cardSeen = true; // se mirará otra vez cuando se sepa si las tarjetas están activadas
      return null;
    }
    if (payFrame) return null; // en un recuadro de pago, solo tarjetas
    if (type === 'password') {
      if (ac.includes('new-password') || isSignup(el)) return 'newpassword';
      return 'password';
    }
    if (!textTypes.has(type)) return null;
    if (ac.includes('one-time-code')) return 'otp';
    const a = attrs(el);
    const ml = el.maxLength;
    if (OTP_RE.test(a) && ml >= 4 && ml <= 10) return 'otp';
    if (ac.includes('username') || ac === 'email' || type === 'email') return 'username';
    if (USER_RE.test(a)) {
      const scope = scopeOf(el);
      if (pwFields(scope).length || /login|signin|sign-in|identifier|username|user/i.test(a)) return 'username';
    }
    return null;
  }

  // El campo de usuario de un formulario: el último de texto antes de la contraseña.
  function usernameFor(pw) {
    const scope = scopeOf(pw);
    const inputs = [...scope.querySelectorAll('input')].filter((x) => visible(x) && textTypes.has((x.getAttribute('type') || 'text').toLowerCase()) && !x.readOnly);
    const ac = inputs.find((x) => /username|email/.test(acOf(x)));
    if (ac) return ac;
    let best = null;
    for (const x of inputs) {
      if (pw.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_PRECEDING) {
        if (!OTP_RE.test(attrs(x)) && !/search|buscar|captcha/i.test(attrs(x))) best = x;
      }
    }
    return best || inputs.find((x) => kindOf(x) === 'username') || null;
  }

  let filling = false; // rellenando: los cambios de foco no abren el menú
  function setValue(el, value, focus = true) {
    if (!el) return;
    if (el.tagName === 'SELECT') {
      el.value = value;
    } else {
      if (focus) el.focus({ preventScroll: true });
      const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
      proto.set.call(el, value);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (el.tagName !== 'SELECT') el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'Unidentified' }));
  }

  function quietAutocomplete(el) {
    if (!el || el.type === 'password' || acSaved.has(el)) return;
    acSaved.set(el, el.getAttribute('autocomplete'));
    el.setAttribute('autocomplete', 'off');
  }
  function restoreAutocomplete(el) {
    if (!acSaved.has(el)) return;
    const v = acSaved.get(el);
    acSaved.delete(el);
    if (el.getAttribute('autocomplete') !== 'off') return; // la página lo cambió entretanto
    if (v === null) el.removeAttribute('autocomplete'); else el.setAttribute('autocomplete', v);
  }

  // ---------- interfaz (shadow DOM cerrado) ----------
  const logo = (off) => {
    const k = off ? '#7c7c88' : '#101216';
    return `<svg viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="9" fill="${k}"/><path d="M22.5 29v-6.5a9.5 9.5 0 0 1 19 0V29" fill="none" stroke="#fff" stroke-width="5.2" stroke-linecap="round"/><rect x="15" y="27" width="34" height="25" rx="3.5" fill="#fff"/><circle cx="32" cy="37.5" r="3.9" fill="${k}"/><rect x="30.2" y="38.5" width="3.6" height="8" rx="1.8" fill="${k}"/></svg>`;
  };
  const LOGO = logo(false);
  const LOGO_OFF = logo(true);
  const CSS = `
    :host { all: initial; }
    .menu, .bar { --panel: #171a20; --panel2: #1e222a; --alto: #262b34; --bg: #101216; --brd: #2c313b; --brd2: #414856; --txt: #eef0f3; --muted: #b3b8c2; --acento: #eef0f3; --sobre: #101216; --vivo: #fff; --ok: #62d49c; --warn: #f0b849; --bad: #ff8f85; --curva: 1; --sombra: 0 0 0 transparent; box-shadow: var(--sombra); }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
    .ic { position: fixed; top: 0; left: 0; width: 22px; height: 22px; padding: 0; margin: 0; border: 0; border-radius: 4px; background: transparent; cursor: pointer; display: none; z-index: 2147483646; }
    .ic:hover { box-shadow: 0 0 0 3px rgba(120,125,135,.35); }
    .ic.off:hover { box-shadow: 0 0 0 3px rgba(140,140,150,.3); }
    .ic svg { width: 100%; height: 100%; display: block; }
    .menu { position: fixed; top: 0; left: 0; z-index: 2147483647; width: 320px; max-height: 360px; overflow: auto; display: none; padding: 6px; border-radius: calc(5px * var(--curva)); background: var(--panel); color: var(--txt); border: 1px solid var(--brd2); font-size: 13px; line-height: 1.4; }
    .hd { display: flex; align-items: center; gap: 8px; padding: 6px 8px 8px; font-size: 11.5px; color: var(--muted); }
    .hd svg { width: 16px; height: 16px; flex: none; }
    .hd b { color: var(--txt); font-weight: 700; }
    .it { width: 100%; display: flex; align-items: center; gap: 10px; padding: 8px; border: 0; border-radius: calc(4px * var(--curva)); background: transparent; color: inherit; cursor: pointer; text-align: left; font-size: 13px; }
    .it:hover, .it:focus-visible { background: var(--alto); outline: none; }
    .av { width: 30px; height: 30px; border-radius: calc(4px * var(--curva)); flex: none; display: grid; place-items: center; font-weight: 700; font-size: 13px; color: #eef0f3; background: var(--c, #343b47); text-transform: uppercase; }
    .tx { min-width: 0; flex: 1; }
    .tx b { display: block; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tx span { display: block; font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .msg { padding: 8px 10px 10px; color: var(--muted); font-size: 12.5px; }
    .msg b { color: var(--txt); display: block; font-size: 13.5px; margin-bottom: 2px; }
    .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 0; border-radius: calc(5px * var(--curva)); padding: 8px 14px; font-weight: 600; font-size: 13px; cursor: pointer; color: var(--sobre); background: var(--acento); }
    .btn.ghost { background: var(--panel2); color: var(--txt); border: 1px solid var(--brd); }
    .row { display: flex; gap: 6px; padding: 2px 8px 8px; flex-wrap: wrap; }
    hr { border: 0; border-top: 1px solid var(--brd); margin: 4px 4px; }
    .ft { width: 100%; display: flex; align-items: center; gap: 8px; padding: 7px 8px; border: 0; border-radius: calc(4px * var(--curva)); background: transparent; color: var(--muted); cursor: pointer; font-size: 12.5px; }
    .ft:hover { background: var(--panel2); color: var(--txt); }
    .gen .av { background: var(--acento); color: var(--sobre); }
    .code { font-family: "Cascadia Mono", Consolas, monospace; font-size: 26px; font-weight: 700; letter-spacing: 4px; color: var(--txt); padding: 4px 10px 6px; }
    .bar { position: fixed; top: 16px; right: 16px; z-index: 2147483647; width: 340px; display: none; padding: 14px; border-radius: calc(5px * var(--curva)); background: var(--panel); color: var(--txt); border: 1px solid var(--brd2); font-size: 13px; }
    .bar .top { display: flex; align-items: flex-start; gap: 10px; }
    .bar .top svg { width: 30px; height: 30px; flex: none; }
    .bar .tt { flex: 1; min-width: 0; }
    .bar .tt b { display: block; font-size: 14px; font-weight: 700; }
    .bar .tt span { display: block; color: var(--muted); font-size: 12.5px; margin-top: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bar .x { border: 0; background: transparent; color: var(--muted); cursor: pointer; font-size: 18px; line-height: 1; padding: 2px 4px; border-radius: calc(4px * var(--curva)); }
    .bar .x:hover { color: var(--vivo); background: var(--alto); }
    .bar .acts { display: flex; gap: 6px; margin-top: 12px; justify-content: flex-end; }
    .ok { color: var(--ok); }
    .hd .x { margin-left: auto; border: 0; background: transparent; color: var(--muted); cursor: pointer; font-size: 17px; line-height: 1; padding: 2px 5px; border-radius: calc(4px * var(--curva)); }
    .hd .x:hover { color: var(--vivo); background: var(--alto); }
    .av svg.cc { width: 18px; height: 18px; }
    .tx span.old { color: var(--bad); }
  `;
  const COLORS = ['#2a303a', '#343b47', '#3f4754', '#4a5362', '#565f70'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const colorOf = (s) => { let h = 0; for (const c of s || '?') h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  const pageHost = () => location.hostname.replace(/^www\./, '');
  const CARD_SVG = '<svg class="cc" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M2 10h20M6 15h4"/></svg>';
  const BRANDS = { visa: ['Visa', '#1e222a'], mastercard: ['Mastercard', '#262b34'], amex: ['American Express', '#2f3641'], diners: ['Diners Club', '#383f4c'], jcb: ['JCB', '#232831'], discover: ['Discover', '#2b313b'], unionpay: ['UnionPay', '#343b47'], maestro: ['Maestro', '#1a1e25'] };
  const brandName = (b) => (BRANDS[b] ? BRANDS[b][0] : 'Tarjeta');

  let root = null, hostEl = null, menuEl, barEl;
  // Los colores elegidos en TurboSETUP (los guarda background.js). Van en las piezas y no en :host para que la web no los pueda cambiar.
  function ponAspecto() {
    chrome.storage.local.get('aspecto').then(({ aspecto }) => { root.getElementById('asp').textContent = (aspecto || '').replace(':root', '.menu, .bar'); }, () => {});
  }
  function ui() {
    if (root) return;
    hostEl = document.createElement('turbovault-ui');
    hostEl.style.cssText = 'all: initial !important; display: block !important; position: fixed !important; top: 0 !important; left: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important; z-index: 2147483647 !important;';
    document.documentElement.appendChild(hostEl);
    root = hostEl.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>${CSS}</style><style id="asp"></style><div class="menu" role="menu"></div><div class="bar" role="dialog"></div>`;
    ponAspecto();
    menuEl = root.querySelector('.menu');
    barEl = root.querySelector('.bar');
    menuEl.addEventListener('mousedown', (e) => e.preventDefault()); // que el campo no pierda el foco
  }

  // El menú tiene que verse por encima de todo: si el formulario está en un
  // diálogo modal de la página (que va por encima de cualquier z-index y deja
  // inerte lo de fuera), la interfaz se mete dentro de ese diálogo.
  function modalOf(el) {
    const d = el && el.closest ? el.closest('dialog') : null;
    try { return d && d.matches(':modal') ? d : null; } catch { return null; }
  }
  function placeHost() {
    let want = current && current.isConnected ? modalOf(current) : null;
    if (!want) {
      for (const d of document.querySelectorAll('dialog[open]')) { try { if (d.matches(':modal')) want = d; } catch { /* nada */ } }
    }
    want = want || document.documentElement;
    if (hostEl.parentNode !== want) want.appendChild(hostEl);
  }

  // ---------- los iconos de los campos ----------
  const MAX_FIELDS = 30;
  const fields = new Map(); // campo → { icon, shown }
  let pageState = null; // estado de TurboVAULT (agente, abierta, vinculado)
  let matches = null; // lo guardado para esta web (solo con la bóveda abierta y vinculada)
  const isOpen = (st) => !!(st && st.agent && st.unlocked && st.paired);
  const iconOn = () => !!(pageState && pageState.agent && pageState.unlocked);

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => layoutSoon()) : null;

  function track(el) {
    ui();
    const icon = document.createElement('button');
    icon.type = 'button';
    icon.tabIndex = -1;
    icon.setAttribute('aria-hidden', 'true');
    paintIcon(icon);
    icon.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    onRealClick(icon, () => iconClicked(el));
    root.appendChild(icon);
    fields.set(el, { icon, shown: false, card: isCard(kindOf(el)) });
    if (ro) ro.observe(el);
  }
  function untrack(el) {
    const f = fields.get(el);
    if (!f) return;
    f.icon.remove();
    if (io) io.unobserve(f.icon);
    if (ro) ro.unobserve(el);
    fields.delete(el);
    restoreAutocomplete(el);
  }
  function paintIcon(icon) {
    const on = iconOn();
    icon.className = on ? 'ic' : 'ic off';
    icon.innerHTML = on ? LOGO : LOGO_OFF;
    icon.title = !pageState || !pageState.agent ? 'TurboVAULT no responde' : on ? 'TurboVAULT' : 'TurboVAULT: la bóveda está cerrada';
  }
  let paintedOn = null;
  function paintIcons() {
    const key = `${iconOn()}|${pageState && pageState.agent}`;
    if (key === paintedOn) return;
    paintedOn = key;
    for (const f of fields.values()) paintIcon(f.icon);
  }

  // Buscar campos: al cargar, cuando la página cambia y, por si acaso, cada poco.
  let scanTimer = 0;
  function scanSoon() { if (!scanTimer && !dead) scanTimer = setTimeout(scan, 300); }
  function scan() {
    clearTimeout(scanTimer);
    scanTimer = 0;
    if (dead) return;
    if (!alive()) { teardown(); return; }
    const list = document.getElementsByTagName('input');
    const n = Math.min(list.length, 800);
    for (let i = 0; i < n && fields.size < MAX_FIELDS; i++) {
      const el = list[i];
      if (!fields.has(el) && kindOf(el)) track(el);
    }
    for (const el of [...fields.keys()]) if (!el.isConnected) untrack(el);
    if (fields.size || cardSeen) ensureState();
    if (fields.size) { startTick(); layoutSoon(); }
  }
  // Se han activado o desactivado las tarjetas en TurboVAULT.
  function refreshCards() {
    if (!cardsOn()) {
      for (const [el, f] of [...fields]) if (f.card) untrack(el);
      if (menuOpen() && (panel || isCard(currentKind))) closeMenu();
    }
    scanSoon();
  }

  let tickTimer = 0, ticks = 0;
  function startTick() {
    if (tickTimer) return;
    tickTimer = setInterval(() => {
      if (!alive()) { teardown(); return; }
      if (document.hidden) return;
      if (++ticks % 4 === 0) scan();
      if (!fields.size && !menuOpen()) { clearInterval(tickTimer); tickTimer = 0; return; }
      layout();
    }, 400);
  }

  let rafPending = false;
  function layoutSoon() {
    if (rafPending || !root) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; layout(); });
  }

  // Qué hay encima de un punto, sin contar la interfaz de TurboVAULT.
  function topAt(x, y) {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
    for (const e of document.elementsFromPoint(x, y)) if (e !== hostEl) return e;
    return null;
  }
  // ¿Lo que se ve en ese punto es el propio campo? (Si está dentro de un shadow
  // DOM, el navegador dice el elemento que lo contiene.)
  function isField(hit, el) {
    for (let n = el; n; n = n.getRootNode().host) if (n === hit) return true;
    return false;
  }

  // Dónde va el icono de un campo (null si no se debe ver).
  function iconPos(el) {
    if (el.disabled || el.readOnly) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 60 || r.height < 16 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })) return null;
    const s = Math.round(Math.max(16, Math.min(22, r.height - 10)));
    const pad = Math.max(4, Math.min(8, (r.height - s) / 2));
    let x = r.right - s - pad;
    const y = r.top + (r.height - s) / 2;
    for (let i = 0; i < 3; i++) {
      const hit = topAt(x + s / 2, y + s / 2);
      if (!hit || isField(hit, el)) return { x, y, s }; // sin hit: el punto cae fuera de la ventana
      // Un botón pequeño dentro del campo (ver contraseña, borrar…): el icono va a su izquierda.
      const hr = hit.getBoundingClientRect();
      if (hr.width <= 64 && hr.height <= r.height + 8 && hr.left > r.left + r.width / 2 && hr.left - s - 4 > r.left + r.width / 2) {
        x = hr.left - s - 4;
        continue;
      }
      return null; // lo tapa otra cosa (un aviso, un menú de la página…)
    }
    return null;
  }

  function layout() {
    if (!root) return;
    if (!hostEl.isConnected || hostEl.parentNode !== document.documentElement || document.querySelector('dialog[open]')) placeHost();
    const o = hostEl.getBoundingClientRect(); // origen de las posiciones (por si va dentro de un diálogo)
    for (const [el, f] of fields) {
      if (!el.isConnected) { untrack(el); continue; }
      const p = iconPos(el);
      if (!p) {
        if (f.shown) { f.icon.style.display = 'none'; f.shown = false; }
        continue;
      }
      const css = `display:block;left:${Math.round(p.x - o.left)}px;top:${Math.round(p.y - o.top)}px;width:${p.s}px;height:${p.s}px`;
      if (css !== f.css || !f.shown) { f.icon.style.cssText = css; f.css = css; }
      f.shown = true;
    }
    placeMenu(o);
  }
  on(window, 'scroll', layoutSoon, { capture: true, passive: true });
  on(window, 'resize', layoutSoon, { passive: true });

  // ---------- foco ----------
  let current = null; // campo del menú
  let currentKind = null;
  let iconFocusing = false; // el foco lo pone TurboVAULT al pulsar el icono
  let hideTimer = 0;
  const menuOpen = () => !!menuEl && menuEl.style.display === 'block';

  on(document, 'focusin', (e) => {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (!el || el.tagName !== 'INPUT') return;
    let k = fields.has(el) ? null : kindOf(el);
    if (!fields.has(el)) {
      if (!k) return;
      if (fields.size < MAX_FIELDS) { track(el); ensureState(); startTick(); }
    }
    k = k || kindOf(el);
    if (!k) return;
    clearTimeout(hideTimer);
    if (current !== el) closeMenu();
    current = el;
    currentKind = k;
    quietAutocomplete(el);
    layoutSoon();
    // El menú no se abre al enfocar: solo con el icono (o el atajo de la extensión).
  }, true);
  on(document, 'focusout', (e) => {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (el && el.tagName === 'INPUT') restoreAutocomplete(el);
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      const a = document.activeElement;
      if (panel || a === current || (hostEl && a === hostEl)) return;
      closeMenu();
    }, 180);
  }, true);
  on(document, 'keydown', (e) => {
    if (e.key === 'Escape' && menuOpen()) closeMenu();
    if (e.isTrusted && e.key === 'ArrowDown' && menuOpen() && e.target === current) {
      const first = menuEl.querySelector('.it');
      if (first) { e.preventDefault(); first.focus(); }
    }
  }, true);
  on(document, 'mousedown', (e) => {
    if (!menuOpen()) return;
    const path = e.composedPath ? e.composedPath() : [];
    if (!path.includes(hostEl) && e.target !== current) closeMenu();
  }, true);

  // Un clic en el icono abre el menú (y otro lo cierra). En un recuadro de pago
  // no cabe: lo abre la página principal.
  const askPanel = () => bg({ type: 'cardPanel' }).catch(() => {});
  function iconClicked(el) {
    if (payFrame) { askPanel(); return; }
    if (menuOpen() && current === el && !panel && performance.now() - menuShownAt > 300) { closeMenu(); return; }
    panel = false;
    current = el;
    currentKind = kindOf(el);
    if (document.activeElement !== el) {
      iconFocusing = true;
      try { el.focus({ preventScroll: true }); } finally { iconFocusing = false; }
    }
    openMenu();
  }

  // ---------- estado ----------
  let stateAsked = 0;
  function ensureState() {
    if (pageState || (stateAsked && performance.now() - stateAsked < 5000)) return;
    stateAsked = performance.now();
    bg({ type: 'query' }).then(applyQuery).catch(() => {});
  }
  function applyQuery(res) {
    if (!res || res.blocked) return;
    const wasCards = cardsOn();
    if (res.state) pageState = res.state;
    if (res.cards) cardsCache = isOpen(pageState) ? res.cards : null;
    else matches = isOpen(pageState) ? (res.matches || []) : null;
    if (!isOpen(pageState)) { matches = null; cardsCache = null; }
    paintIcons();
    if (cardsOn() !== wasCards) refreshCards();
  }

  // ---------- menú ----------
  let menuSeq = 0, menuShownAt = 0, menuHTML = '';
  let panel = false; // menú de tarjetas que pidió un recuadro de pago (sin campo debajo)
  let cardsCache = null; // las tarjetas (marca y cuatro cifras) de la última vez
  function showMenu() {
    if (!menuOpen()) { menuEl.style.display = 'block'; menuShownAt = performance.now(); }
    placeHost();
    placeMenu(hostEl.getBoundingClientRect());
  }
  function closeMenu() {
    menuSeq++;
    panel = false;
    if (menuEl) menuEl.style.display = 'none';
  }
  function placeMenu(o) {
    if (!menuOpen()) return;
    if (panel) { // arriba a la derecha, como la barra de guardar
      menuEl.style.top = `${Math.round(16 - o.top)}px`;
      menuEl.style.left = `${Math.round(Math.max(8, innerWidth - 336) - o.left)}px`;
      return;
    }
    if (!current) return;
    if (!current.isConnected) { closeMenu(); return; }
    const r = current.getBoundingClientRect();
    const mh = menuEl.offsetHeight || 200;
    const below = r.bottom + 6;
    const top = below + mh > innerHeight && r.top - mh - 6 > 0 ? r.top - mh - 6 : below;
    menuEl.style.top = `${Math.round(top - o.top)}px`;
    menuEl.style.left = `${Math.round(Math.max(8, Math.min(r.left, innerWidth - 330)) - o.left)}px`;
  }

  async function openMenu() {
    ui();
    const el = current, kind = currentKind, wasPanel = panel;
    if (!el && !wasPanel) return;
    const seq = ++menuSeq;
    const cards = isCard(kind);
    // Al instante con lo que ya se sabe; luego se confirma con TurboVAULT.
    if (pageState && (!isOpen(pageState) || (cards ? cardsCache : matches))) {
      const cached = { state: pageState, matches: matches || [], cards: cardsCache || [], host: pageHost() };
      renderMenu(cached); showMenu();
    }
    let res;
    try { res = await bg({ type: 'query', user: true, cards }); } catch { return; }
    if (!res || res.blocked || el !== current || kind !== currentKind || panel !== wasPanel || seq !== menuSeq) return;
    applyQuery(res);
    renderMenu(res);
    showMenu();
  }

  function renderMenu(res) {
    const st = res.state || {};
    const list = (res.matches || []).filter((m) => currentKind !== 'otp' || m.hasTotp);
    const host = res.host || pageHost();
    const cards = isCard(currentKind);
    let h = `<div class="hd">${LOGO}<span><b>TurboVAULT</b>${cards ? ' · Tarjetas' : ''} · ${esc(host)}${insecure ? ' · <b style="color:var(--warn)">sin https</b>' : ''}</span>${panel ? '<button class="x" data-a="close" title="Cerrar">×</button>' : ''}</div>`;
    if (!st.agent) {
      h += `<div class="msg"><b>TurboVAULT no responde</b>${esc(st.error || 'Comprueba que está instalado.')}</div>`;
    } else if (!st.exists) {
      h += '<div class="msg"><b>Aún no tienes bóveda</b>Abre TurboVAULT para crearla.</div><div class="row"><button class="btn" data-a="open">Abrir TurboVAULT</button></div>';
    } else if (!st.unlocked) {
      h += '<div class="msg"><b>La bóveda está cerrada</b>Se abrirá TurboVAULT para que escribas tu contraseña maestra (nunca en esta página).</div><div class="row"><button class="btn" data-a="unlock">Abrir la bóveda</button></div>';
    } else if (!st.paired) {
      h += '<div class="msg"><b>Vincula este navegador</b>TurboVAULT te pedirá confirmarlo con un código.</div><div class="row"><button class="btn" data-a="pair">Vincular</button></div>';
    } else if (cards) {
      for (const c of res.cards || []) {
        const sub = `${brandName(c.brand)} •••• ${c.last4}${c.exp ? ` · ${c.expired ? 'caducada' : 'caduca'} ${c.exp}` : ''}`;
        h += `<button class="it" data-card="${esc(c.id)}"><div class="av" style="--c:${BRANDS[c.brand] ? BRANDS[c.brand][1] : '#1e222a'}">${CARD_SVG}</div>
          <div class="tx"><b>${esc(c.title)}</b><span class="${c.expired ? 'old' : ''}">${esc(sub)}</span></div></button>`;
      }
      if (!(res.cards || []).length) h += '<div class="msg"><b>No tienes tarjetas guardadas</b>Añádelas en TurboVAULT (Tarjetas → Nueva) y saldrán aquí.</div>';
    } else {
      if (currentKind === 'newpassword') {
        h += '<button class="it gen" data-a="gen"><div class="av">★</div><div class="tx"><b>Usar una contraseña segura</b><span>Generada al azar; al enviar te ofrece guardarla</span></div></button>';
        if (list.length) h += '<hr>';
      }
      for (const m of list) {
        const label = currentKind === 'otp' ? `Código 2FA de ${m.title}` : m.title;
        h += `<button class="it" data-id="${esc(m.id)}"><div class="av" style="--c:${colorOf(m.host || m.title)}">${esc((m.title || '?').charAt(0))}</div>
          <div class="tx"><b>${esc(label)}</b><span>${esc(m.username || m.host || '')}</span></div></button>`;
      }
      if (!list.length && currentKind !== 'newpassword') {
        h += '<div class="msg"><b>Nada guardado para esta web</b>Cuando inicies sesión, TurboVAULT te ofrecerá guardarla.</div>';
      }
    }
    if (st.agent) h += '<hr><button class="ft" data-a="app">Abrir TurboVAULT</button>';
    // Si no cambia nada no se vuelve a dibujar: los botones siguen «a la vista» y se pueden pulsar ya.
    if (h === menuHTML && menuEl.childElementCount) return;
    menuHTML = h;
    menuEl.innerHTML = h;
    menuEl.querySelectorAll('[data-id]').forEach((b) => onRealClick(b, () => fill(b.dataset.id)));
    menuEl.querySelectorAll('[data-card]').forEach((b) => onRealClick(b, () => fillCard(b.dataset.card)));
    menuEl.querySelectorAll('[data-a]').forEach((b) => (b.dataset.a === 'close' ? b.addEventListener('click', (e) => { if (e.isTrusted) closeMenu(); }) : onRealClick(b, () => action(b.dataset.a))));
  }

  async function action(a) {
    try {
      if (a === 'unlock') { await bg({ type: 'unlock' }); menuMsg('Escribe tu contraseña maestra en la ventana de TurboVAULT…'); }
      if (a === 'open' || a === 'app') { await bg({ type: 'openApp' }); closeMenu(); }
      if (a === 'pair') {
        const r = await bg({ type: 'pair' });
        setMenu(`<div class="hd">${LOGO}<span><b>TurboVAULT</b></span></div><div class="msg"><b>Confirma en TurboVAULT</b>Comprueba que la ventana enseña este mismo código:</div><div class="code">${esc(r.code)}</div>`);
      }
      if (a === 'gen') await generateInto(current);
    } catch (e) { menuMsg(e.message); }
  }
  function setMenu(h) {
    if (!menuEl) return;
    menuHTML = h;
    menuEl.innerHTML = h;
    showMenu();
  }
  function menuMsg(t) { setMenu(`<div class="hd">${LOGO}<span><b>TurboVAULT</b></span></div><div class="msg">${esc(t)}</div>`); }

  // ---------- rellenar ----------
  // Web sin https (salvo las de este PC): lo que se rellena viaja sin cifrar.
  const insecure = location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$|\.localhost$/.test(location.hostname);

  async function fill(id, sure = false) {
    if (insecure && !sure && currentKind !== 'otp') {
      setMenu(`<div class="hd">${LOGO}<span><b>TurboVAULT</b></span></div><div class="msg"><b>Esta web no usa https</b>Lo que rellenes viaja sin cifrar: cualquiera en tu misma red (un wifi público, por ejemplo) podría verlo.</div><div class="row"><button class="btn" data-sure="1">Rellenar igualmente</button></div>`);
      const b = menuEl.querySelector('[data-sure]');
      if (b) onRealClick(b, () => fill(id, true));
      return;
    }
    let data;
    try { data = await bg({ type: currentKind === 'otp' ? 'totp' : 'fill', id }); } catch (e) { menuMsg(e.message); return; }
    closeMenu();
    filling = true;
    try { applyFill(data, current, currentKind); } finally { filling = false; }
    data = null;
  }

  function applyFill(data, target, kind) {
    if (!data) return;
    if (kind === 'otp') { if (data.totp) setValue(target, data.totp); return; }
    const scope = target ? scopeOf(target) : document;
    const pws = pwFields(scope);
    let pw = pws.find((x) => acOf(x).includes('current-password')) || pws[0];
    if (target && target.type === 'password' && kind !== 'newpassword') pw = target;
    const user = pw ? usernameFor(pw) : (kind === 'username' ? target : null);
    if (user && data.username) setValue(user, data.username);
    if (pw && data.password) setValue(pw, data.password);
    if (!pw && kind === 'username' && target && data.username) setValue(target, data.username);
    const otp = [...scope.querySelectorAll('input')].find((x) => visible(x) && kindOf(x) === 'otp');
    if (otp && data.totp && !otp.value) setValue(otp, data.totp);
    (pw || user || target)?.focus({ preventScroll: true });
  }

  // ---------- rellenar tarjetas ----------
  let lastRid = '';
  async function fillCard(id, sure = false) {
    if (insecure && !sure) {
      setMenu(`<div class="hd">${LOGO}<span><b>TurboVAULT</b></span></div><div class="msg"><b>Esta web no usa https</b>Los datos de la tarjeta viajarían sin cifrar: cualquiera en tu misma red (un wifi público, por ejemplo) podría verlos.</div><div class="row"><button class="btn" data-sure="1">Rellenar igualmente</button></div>`);
      const b = menuEl.querySelector('[data-sure]');
      if (b) onRealClick(b, () => fillCard(id, true));
      return;
    }
    const rid = Math.random().toString(36).slice(2);
    lastRid = rid;
    const target = panel ? null : current;
    // Si TurboVAULT pide la contraseña maestra, se escribe en su ventana, nunca aquí.
    const waitT = pageState && pageState.cardAsk ? setTimeout(() => setMenu(`<div class="hd">${LOGO}<span><b>TurboVAULT</b></span></div><div class="msg"><b>Confirma en TurboVAULT</b>Escribe tu contraseña maestra en su ventana (nunca en esta página) para rellenar la tarjeta.</div>`), 400) : 0;
    let data;
    try { data = await bg({ type: 'fillCard', id, rid }); } catch (e) { clearTimeout(waitT); menuMsg(e.message); return; }
    clearTimeout(waitT);
    closeMenu();
    filling = true;
    try { applyCard(data, target, true); } finally { filling = false; }
    if (isTop) cardToast(data);
    data = null;
  }

  function cardToast(d) {
    if (!d) return;
    toast(`${brandName(d.brand)} •••• ${d.last4} rellenada.${pageState && pageState.cardMask ? ' Se ve tapada (••••) para que no salga en pantalla; la web la recibe igual.' : ''}`);
  }

  // Los campos de tarjeta visibles de un formulario (o de la página).
  function cardFields(scope) {
    const out = [];
    for (const el of scope.querySelectorAll('input, select')) {
      if (el.readOnly || el.disabled || !visible(el)) continue; // nunca campos escondidos
      const k = cardKind(el, (el.getAttribute('type') || 'text').toLowerCase(), acOf(el));
      if (k) out.push({ el, k });
    }
    return out;
  }

  const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MONTHS_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const hintOf = (el) => `${el.getAttribute('placeholder') || ''} ${el.getAttribute('aria-label') || ''} ${labelText(el)}`.toLowerCase();
  function pickOption(sel, test) {
    const o = [...sel.options].find((x) => !x.disabled && x.value !== '' && test(x.value.trim(), x.text.trim().toLowerCase()));
    if (!o) return false;
    setValue(sel, o.value, false);
    return true;
  }
  // La caducidad en un solo campo, como lo espera: MM/AA, MM / AA, MM/AAAA o MMAA.
  function expFor(el, d) {
    const hint = hintOf(el);
    const ml = el.maxLength > 0 ? el.maxLength : 0;
    const yy = /yyyy|aaaa/.test(hint) ? d.expYear : d.expYear.slice(-2);
    const opts = [d.expMonth + (/\s\/\s/.test(hint) ? ' / ' : '/') + yy, `${d.expMonth}/${yy}`, d.expMonth + yy];
    return opts.find((v) => !ml || v.length <= ml) || opts[opts.length - 1];
  }

  // Pone la tarjeta en los campos de pago de scope. Devuelve cuántos ha rellenado.
  function applyCard(d, target, focus) {
    if (!d) return 0;
    let list = cardFields(target ? scopeOf(target) : document);
    if (!list.length && target) list = cardFields(document);
    const filled = [];
    const put = (el, v) => { if (!v) return; setValue(el, v, focus); filled.push(el); };
    const nums = list.filter((f) => f.k === 'cc-number');
    if (nums.length === 1) put(nums[0].el, d.number);
    else if (nums.length > 1) { // el número en varios recuadros de 4 cifras
      let pos = 0;
      for (const f of nums) { const ml = f.el.maxLength > 0 ? f.el.maxLength : 4; put(f.el, d.number.slice(pos, pos + ml)); pos += ml; }
    }
    const [given, ...family] = (d.holder || '').split(' ');
    const m = +d.expMonth, yyyy = d.expYear || '', yy = yyyy.slice(-2);
    for (const { el, k } of list) {
      const sel = el.tagName === 'SELECT';
      if (k === 'cc-name') put(el, d.holder);
      else if (k === 'cc-given') put(el, given);
      else if (k === 'cc-family') put(el, family.join(' '));
      else if (k === 'cc-csc') put(el, d.cvc);
      else if (!m) continue;
      else if (k === 'cc-exp') put(el, expFor(el, d));
      else if (k === 'cc-month') {
        if (!sel) put(el, d.expMonth);
        else if (pickOption(el, (v, t) => +v === m || parseInt(t, 10) === m || t.startsWith(MONTHS[m - 1]) || t.startsWith(MONTHS_EN[m - 1]))) filled.push(el);
      } else if (k === 'cc-year') {
        if (!sel) put(el, el.maxLength === 2 || /(^|[^a-z])(yy|aa)([^a-z]|$)/.test(hintOf(el)) ? yy : yyyy);
        else if (pickOption(el, (v, t) => v === yyyy || v === yy || t === yyyy || t === yy)) filled.push(el);
      }
    }
    if (pageState && pageState.cardMask) for (const el of filled) mask(el);
    if (focus && target && target.isConnected) target.focus({ preventScroll: true });
    return filled.length;
  }

  // «Tapar los datos»: lo rellenado se ve como puntos (no sale al compartir
  // pantalla ni en grabaciones), pero la web recibe el valor de verdad. Si
  // escribes en el campo, se vuelve a ver.
  const masked = new WeakSet();
  function mask(el) {
    if (el.tagName !== 'INPUT') return;
    el.style.setProperty('-webkit-text-security', 'disc', 'important');
    masked.add(el);
  }
  on(document, 'input', (e) => {
    if (!e.isTrusted) return;
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (el && masked.has(el)) { masked.delete(el); el.style.removeProperty('-webkit-text-security'); }
  }, true);

  async function generateInto(target) {
    if (!target) return;
    const g = await bg({ type: 'generate' });
    closeMenu();
    const scope = scopeOf(target);
    const pws = pwFields(scope);
    let list;
    if (pws.length >= 3) list = pws.slice(1); // actual, nueva, repetir
    else if (pws.length === 2) list = pws; // nueva y repetir
    else list = [target];
    filling = true;
    try { for (const f of list) setValue(f, g.password); } finally { filling = false; }
    toast('Contraseña segura puesta. Al enviar, TurboVAULT te ofrecerá guardarla.');
  }

  // ---------- guardar al enviar ----------
  let lastCapture = { key: '', t: 0 };
  function captureFrom(el) {
    if (payFrame) return; // en los recuadros de pago no hay contraseñas
    const scope = el ? scopeOf(el) : document;
    const pws = pwFields(scope, false).filter((x) => x.value);
    if (!pws.length) {
      // Paso del correo en inicios de sesión de dos pantallas.
      const u = [...scope.querySelectorAll('input')].find((x) => x.value && kindOf(x) === 'username');
      if (u) bg({ type: 'username', username: u.value }).catch(() => {});
      return;
    }
    let pw;
    const newPw = pws.find((x) => acOf(x).includes('new-password'));
    if (newPw) pw = newPw;
    else if (pws.length >= 3) pw = pws[1];
    else if (pws.length === 2) pw = pws[0].value === pws[1].value ? pws[0] : pws[1];
    else pw = pws[0];
    const user = usernameFor(pws[0]);
    const username = user ? user.value.trim() : '';
    const key = username + '\u0000' + pw.value;
    if (lastCapture.key === key && Date.now() - lastCapture.t < 4000) return;
    lastCapture = { key, t: Date.now() };
    bg({ type: 'captured', username, password: pw.value }).then((r) => { if (r) showBar(r); }).catch(() => {});
  }
  on(document, 'submit', (e) => { if (e.isTrusted || Date.now() - lastGesture < 1500) captureFrom(e.target); }, true);
  on(document, 'click', (e) => {
    if (!e.isTrusted) return;
    const b = e.target && e.target.closest ? e.target.closest('button, input[type=submit], input[type=button], [role=button]') : null;
    if (!b) return;
    const label = (b.innerText || b.value || b.getAttribute('aria-label') || '').trim();
    if (b.type === 'submit' || SUBMIT_RE.test(label)) captureFrom(b);
  }, true);
  on(document, 'keydown', (e) => {
    if (e.isTrusted && e.key === 'Enter' && e.target && e.target.tagName === 'INPUT' && (e.target.type === 'password' || kindOf(e.target) === 'username')) captureFrom(e.target);
  }, true);

  // ---------- barra de guardar ----------
  let barTimer = 0;
  function showBar(r) {
    if (!isTop) return; // la barra va siempre en la página principal
    ui();
    placeHost();
    clearTimeout(barTimer);
    const who = r.username ? `<span>${esc(r.username)} · ${esc(r.host || '')}</span>` : `<span>${esc(r.host || '')}</span>`;
    let title, acts;
    switch (r.status) {
      case 'update':
        title = `¿Actualizar la contraseña de ${esc(r.title || r.host)}?`;
        acts = '<button class="btn ghost" data-b="dismiss">Ahora no</button><button class="btn" data-b="save">Actualizar</button>';
        break;
      case 'locked':
        title = '¿Guardar en TurboVAULT?';
        acts = '<button class="btn ghost" data-b="dismiss">Ahora no</button><button class="btn" data-b="save">Abrir y guardar</button>';
        break;
      case 'unpaired':
        title = '¿Guardar en TurboVAULT?';
        acts = '<button class="btn ghost" data-b="dismiss">Ahora no</button><button class="btn" data-b="save">Vincular y guardar</button>';
        break;
      case 'saved':
        title = '<span class="ok">✓</span> Guardada en TurboVAULT';
        acts = '';
        barTimer = setTimeout(hideBar, 2600);
        break;
      default:
        title = `¿Guardar la contraseña de ${esc(r.host || 'esta web')}?`;
        acts = '<button class="btn ghost" data-b="never">Nunca aquí</button><button class="btn ghost" data-b="dismiss">Ahora no</button><button class="btn" data-b="save">Guardar</button>';
    }
    barEl.innerHTML = `<div class="top">${LOGO}<div class="tt"><b>${title}</b>${r.status === 'saved' ? '' : who}</div><button class="x" data-b="dismiss" title="Cerrar">×</button></div>${acts ? `<div class="acts">${acts}</div>` : ''}`;
    barEl.style.display = 'block';
    barEl.querySelectorAll('[data-b]').forEach((b) => {
      if (b.dataset.b === 'dismiss') b.addEventListener('click', (e) => { if (e.isTrusted) barAction('dismiss'); });
      else onRealClick(b, () => barAction(b.dataset.b));
    });
    if (r.status !== 'saved') barTimer = setTimeout(hideBar, 90000);
  }
  function hideBar() { if (barEl) barEl.style.display = 'none'; }
  async function barAction(a) {
    if (a === 'dismiss') { hideBar(); bg({ type: 'saveAction', action: 'dismiss' }).catch(() => {}); return; }
    try {
      const r = await bg({ type: 'saveAction', action: a });
      if (a === 'never') { hideBar(); return; }
      if (r && r.done === 'saved') showBar({ status: 'saved' });
      else if (r && r.needPair) barMsg(`Confirma en TurboVAULT que ves este código: <b style="font-family:Consolas,monospace;letter-spacing:2px">${esc(r.code)}</b>`);
      else if (r && r.waiting) barMsg('Escribe tu contraseña maestra en la ventana de TurboVAULT. Se guardará sola.');
    } catch (e) { barMsg(esc(e.message)); }
  }
  function barMsg(html) {
    const tt = barEl.querySelector('.tt span') || barEl.querySelector('.tt');
    if (tt) tt.innerHTML = html;
    const acts = barEl.querySelector('.acts');
    if (acts) acts.remove();
  }

  let toastEl = null;
  function toast(t) {
    ui();
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'bar'; root.appendChild(toastEl); }
    toastEl.innerHTML = `<div class="top">${LOGO}<div class="tt"><b>TurboVAULT</b><span style="white-space:normal">${esc(t)}</span></div></div>`;
    toastEl.style.display = 'block';
    setTimeout(() => { toastEl.style.display = 'none'; }, 4000);
  }

  // ---------- mensajes del fondo ----------
  // Dónde rellenar cuando se pide desde la ventanita. Solo si esta parte y todas las que la
  // contienen son de la misma web.
  function fillTarget(msg) {
    if (msg.origin !== location.origin || [...(location.ancestorOrigins || [])].some((o) => o !== location.origin)) return null;
    const a = document.activeElement;
    if (a && ['password', 'username', 'newpassword', 'otp'].includes(kindOf(a))) return a;
    return pwFields(document)[0] || [...document.querySelectorAll('input')].find((x) => visible(x) && kindOf(x) === 'username') || null;
  }

  const onBgMessage = (msg, sender, reply) => {
    if (dead) return;
    if (msg.type === 'state') {
      if (!msg.state) return;
      const was = isOpen(pageState);
      const wasCards = cardsOn();
      pageState = msg.state;
      if (!isOpen(pageState)) { matches = null; cardsCache = null; }
      if (cardsOn() !== wasCards) refreshCards();
      if (!fields.size && !menuOpen()) return;
      paintIcons();
      if (isOpen(pageState) && !was) {
        // Se acaba de abrir (o vincular): se pide lo guardado para esta web.
        const cardMenu = menuOpen() && isCard(currentKind);
        bg({ type: 'query', cards: cardMenu }).then((r) => {
          applyQuery(r);
          if (menuOpen() && (current || panel) && r && !r.blocked && cardMenu === isCard(currentKind)) renderMenu(r);
        }).catch(() => {});
      } else if (menuOpen() && (current || panel)) {
        renderMenu({ state: pageState, matches: matches || [], cards: cardsCache || [], host: pageHost() });
      }
    } else if (msg.type === 'canFill') {
      reply(!!fillTarget(msg));
    } else if (msg.type === 'fillNow') {
      const target = fillTarget(msg);
      if (target) {
        filling = true;
        try { applyFill(msg.data, target, kindOf(target)); } finally { filling = false; }
      }
      reply(!!target);
    } else if (msg.type === 'openMenu') {
      if (!document.hasFocus()) return;
      let el = document.activeElement && kindOf(document.activeElement) ? document.activeElement : null;
      if (!el) el = pwFields(document)[0] || [...document.querySelectorAll('input')].find((x) => visible(x) && kindOf(x));
      if (!el || !kindOf(el)) return;
      if (payFrame) { askPanel(); return; }
      panel = false;
      iconFocusing = true;
      try { el.focus(); } finally { iconFocusing = false; }
      current = el;
      currentKind = kindOf(el);
      if (!fields.has(el) && fields.size < MAX_FIELDS) { track(el); startTick(); }
      layoutSoon();
      openMenu();
    } else if (msg.type === 'generateHere') {
      if (payFrame || !document.hasFocus()) return;
      const el = document.activeElement;
      if (el && el.tagName === 'INPUT') { current = el; currentKind = 'newpassword'; generateInto(el).catch((e) => toast(e.message)); }
    } else if (msg.type === 'saveUpdate') {
      if (isTop) showBar(msg);
    } else if (msg.type === 'cardPanel') {
      // Un recuadro de pago de esta página pide el menú de tarjetas.
      if (!isTop) return;
      current = null;
      currentKind = 'cc-number';
      panel = true;
      openMenu();
    } else if (msg.type === 'cardFill') {
      // Una tarjeta elegida en esta pestaña: cada marco rellena sus campos de pago.
      if (msg.rid && msg.rid === lastRid) return; // la pidió esta misma parte y ya la ha puesto
      if (!msg.top || msg.top !== topOrigin) return; // la pestaña ya está en otra web
      filling = true;
      try { applyCard(msg.data, null, false); } finally { filling = false; }
      if (isTop && !msg.fromTop) cardToast(msg.data);
    }
  };
  chrome.runtime.onMessage.addListener(onBgMessage);

  function teardown() {
    if (dead) return;
    dead = true;
    try { mo.disconnect(); } catch { /* nada */ }
    try { chrome.runtime.onMessage.removeListener(onBgMessage); } catch { /* sin extensión */ }
    clearInterval(tickTimer);
    clearTimeout(scanTimer);
    clearTimeout(hideTimer);
    clearTimeout(barTimer);
    for (const el of [...fields.keys()]) restoreAutocomplete(el);
    if (current) restoreAutocomplete(current);
    fields.clear();
    if (io) io.disconnect();
    if (ro) ro.disconnect();
    if (hostEl) hostEl.remove();
    if (window.__turbovault === teardown) window.__turbovault = undefined;
  }

  // ---------- arranque ----------
  const mo = new MutationObserver(scanSoon);
  mo.observe(document.documentElement, { childList: true, subtree: true });
  scan();
  on(window, 'load', scanSoon);

  // Al cargar: ¿quedó algo por guardar de la página anterior (tras enviar el formulario)?
  if (isTop) {
    setTimeout(() => { bg({ type: 'pendingSave' }).then((r) => { if (r) showBar(r); }).catch(() => {}); }, 400);
  }
})();
