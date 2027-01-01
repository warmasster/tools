(() => {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
  const dtf = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem("tg:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("tg:" + k, JSON.stringify(v)); } catch { } },
  };

  function fmtBytes(n) {
    if (!isFinite(n) || n <= 0) return "0 B";
    const u = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    const f = i === 0 ? nf0 : (n >= 100 ? nf0 : (i >= 3 && n < 10 ? nf2 : nf1));
    return f.format(n) + " " + u[i];
  }
  function fmtHours(min) {
    if (!min) return "";
    if (min < 60) return nf0.format(min) + " min";
    const h = min / 60;
    return (h >= 100 ? nf0 : nf1).format(h) + " h";
  }
  function ago(unix) {
    if (!unix) return "";
    const s = Math.max(0, Date.now() / 1000 - unix);
    if (s < 90) return "hace un momento";
    if (s < 3600) return "hace " + Math.round(s / 60) + " min";
    if (s < 86400) return "hace " + Math.round(s / 3600) + " h";
    const d = Math.round(s / 86400);
    if (d === 1) return "ayer";
    if (d < 45) return "hace " + d + " días";
    if (d < 365) return "hace " + Math.round(d / 30.4) + " meses";
    const y = Math.round(d / 365);
    return y === 1 ? "hace un año" : "hace " + y + " años";
  }
  const fmtDate = (u) => u ? dtf.format(new Date(u * 1000)) : "—";
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // ---------- iconos ----------
  const P = {
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5"/><path d="M15 12H3"/>',
    plug: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
    eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="m2 2 20 20"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    shieldplus: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M9 12h6M12 9v6"/>',
    key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    star: '<path d="M11.48 3.5a.56.56 0 0 1 1.04 0l2.13 5.11a.56.56 0 0 0 .48.35l5.52.44a.56.56 0 0 1 .32.99l-4.2 3.6a.56.56 0 0 0-.18.56l1.28 5.39a.56.56 0 0 1-.84.61l-4.73-2.89a.56.56 0 0 0-.59 0l-4.73 2.89a.56.56 0 0 1-.84-.61l1.28-5.39a.56.56 0 0 0-.18-.56l-4.2-3.6a.56.56 0 0 1 .32-.99l5.52-.44a.56.56 0 0 0 .48-.35z"/>',
    hide: '<path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="m2 2 20 20"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z"/>',
    play: '<path d="m6 3 14 9-14 9V3z"/>',
    game: '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59l-.7 6.94A3 3 0 0 0 5 19c1 0 1.5-.5 2-1l1.4-1.4A2 2 0 0 1 9.8 16h4.4a2 2 0 0 1 1.4.6L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3.47l-.7-6.94A4 4 0 0 0 17.32 5z"/>',
    store: '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/>',
    verify: '<path d="M21.8 10A10 10 0 1 1 17 3.34"/><path d="m9 11 3 3L22 4"/>',
    open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    download: '<path d="M12 15V3"/><path d="m7 10 5 5 5-5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    wifioff: '<path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 13a10 10 0 0 1 5.24-2.76"/><path d="m2 2 20 20"/>',
    id: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M15 8h2M15 12h2M7 16h10"/>',
    minus: '<circle cx="12" cy="12" r="10"/><path d="M8 12h8"/>',
    puzzle: '<path d="M19.44 13.11a2 2 0 0 0 0-2.22l-.88-1.32a2 2 0 0 1 .25-2.52l.36-.36a2 2 0 0 0 0-2.83l-.06-.06a2 2 0 0 0-2.83 0l-.36.36a2 2 0 0 1-2.52.25l-1.32-.88a2 2 0 0 0-2.22 0l-1.32.88a2 2 0 0 1-2.52-.25l-.36-.36a2 2 0 0 0-2.83 0"/><path d="M15 9h.01M9 15h.01"/><rect x="3" y="9" width="12" height="12" rx="2"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.59 13.51 6.83 3.98M15.41 6.51l-6.82 3.98"/>',
    paste: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    move: '<path d="M12 3v18M3 12h18"/><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
    disk: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 14h18M7 16.5h.01"/>',
    save: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/>',
  };
  const ic = (n) => `<svg viewBox="0 0 24 24">${P[n] || ""}</svg>`;

  // ---------- puente con Go (o datos de muestra en el navegador) ----------
  const hasGo = !!(window.go && window.go.main && window.go.main.App);
  const rt = window.runtime || { EventsOn() { }, WindowMinimise() { }, WindowToggleMaximise() { }, Quit() { }, BrowserOpenURL(u) { window.open(u); } };
  if (!hasGo) { window.__mockHandlers = {}; rt.EventsOn = (n, f) => { (window.__mockHandlers[n] = window.__mockHandlers[n] || []).push(f); }; }
  const api = hasGo ? window.go.main.App : window.mockApi(); // mock.js

  // ---------- estado ----------
  const S = {
    view: store.get("view", "accounts"),
    steam: { found: true }, settings: {}, vault: {}, version: "",
    accounts: [], accSel: store.get("accSel", ""),
    // se recuerdan el orden y la vista; los filtros empiezan limpios
    accFilter: "all", accTag: "", accSort: store.get("accSort", "recent"), accQ: "", accOpen: false,
    games: null, gamesAt: 0, gameSel: 0,
    gameFilter: "all", gameAcc: "", gameSort: store.get("gameSort", "recent"), gameQ: "", gameTag: "", gameOpen: false,
    onlyAccounts: false, // sin Steam, pero viendo las cuentas guardadas
    secrets: new Map(), reveal: new Set(),
    switching: null,
  };

  const display = (a) => a.alias || a.persona || a.name;
  const AVC = ["#2a303a", "#343b47", "#3f4754", "#4a5362", "#565f70"];
  function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function initials(s) {
    const w = String(s || "?").replace(/[_\-.]+/g, " ").trim().split(/\s+/);
    const t = (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2));
    return t.toUpperCase();
  }
  function avatarHTML(a, cls = "", status = true) {
    const img = a.avatar ? `<img src="${esc(a.avatar)}" alt="" draggable="false" onerror="this.remove()">` : "";
    return `<div class="av ${cls}" style="--avc:${AVC[hash(a.key) % AVC.length]}"><span>${esc(initials(display(a)))}</span>${img}${status && a.active ? '<i class="st"></i>' : ""}</div>`;
  }
  const plural = (n, one, many) => nf0.format(n) + " " + (n === 1 ? one : many);
  const accByKey = (k) => S.accounts.find((a) => a.key === k);
  const activeAcc = () => S.accounts.find((a) => a.active);

  async function call(fn, ...args) {
    try { return await api[fn](...args); }
    catch (e) { toast(errText(e), "error"); throw e; }
  }
  const errText = (e) => String(e && e.message ? e.message : e).replace(/^Error: /, "");

  // ---------- dibujar sin molestar a quien escribe ----------
  // Las fichas se vuelven a dibujar cuando llegan datos nuevos. Si se está escribiendo en
  // una y el campo no se ha tocado, se dibuja y se devuelve el cursor a su sitio; si tiene
  // algo sin guardar (o el ratón está pulsado dentro), se espera a que se salga de él.
  // of dice de quién es la ficha: si es de otra cosa, se dibuja siempre. Devuelve por qué
  // se ha dejado para luego, o "" si se ha dibujado.
  const waiting = new Map(); // caja -> la función que la vuelve a dibujar
  let pressed = null, lastSave = Promise.resolve();
  const fieldIn = (box) => { const f = document.activeElement; return f && f.id && box.contains(f) && f.matches("input:not([type=checkbox]), textarea") ? f : null; };
  function drawCard(box, of, paint, again) {
    const f = box.dataset.of === of ? fieldIn(box) : null;
    const why = f && f.value !== f.defaultValue ? "typing" : box.dataset.of === of && pressed && box.contains(pressed) ? "mouse" : "";
    if (why) { waiting.set(box, again); return why; }
    waiting.delete(box);
    box.dataset.of = of;
    if (f) keepField(box, paint); else paint();
    return "";
  }
  // dibuja una caja y deja el cursor (y lo escrito) donde estaba
  function keepField(box, paint) {
    const f = fieldIn(box), was = f && { id: f.id, v: f.value, a: f.selectionStart, b: f.selectionEnd };
    paint();
    const n = was && document.getElementById(was.id);
    if (!n) return;
    if (n.value !== was.v) n.value = was.v;
    n.focus({ preventScroll: true });
    n.setSelectionRange(was.a, was.b);
  }
  async function drawWaiting() {
    if (!waiting.size) return;
    await lastSave.catch(() => { }); // lo que se acaba de escribir, primero se guarda
    for (const [box, again] of [...waiting]) { waiting.delete(box); again(); }
  }
  document.addEventListener("focusout", () => { if (!pressed) setTimeout(drawWaiting, 0); });
  document.addEventListener("mousedown", (e) => { pressed = e.target; }, true);
  for (const t of ["mouseup", "dragend"]) document.addEventListener(t, () => { pressed = null; setTimeout(drawWaiting, 0); }, true);
  window.addEventListener("blur", () => { pressed = null; });

  // Poner el cursor en un campo sin quitárselo a quien ya se ha ido a otro: guardar y abrir
  // ventanas tardan un poco, y mientras tanto se puede haber pulsado en otro sitio.
  const isField = (el) => !!el && el.matches("input, textarea, select");
  function focusBack(i) {
    const a = document.activeElement;
    if (i && (a === i || !isField(a))) i.focus();
  }
  // al abrir una ventana, un momento después (si no, el Intro que la abre pulsaría su botón)
  function focusSoon(get) {
    const was = document.activeElement;
    setTimeout(() => {
      const a = document.activeElement, i = get();
      if (i && (a === was || !isField(a))) i.focus();
    }, 50);
  }

  // ---------- plegables ----------
  // lo que no se usa a diario va plegado, y se recuerda si lo has abierto o cerrado
  const folds = store.get("folds", {});
  function fold(id, title, html, o = {}) {
    const on = folds[id] === undefined ? !!o.open : folds[id];
    return `<details class="d-fold" data-fold="${id}"${on ? " open" : ""}><summary>${ic("chev")}<span class="label">${title}</span><span class="mini">${o.extra || ""}</span></summary><div class="fold-in">${html}</div></details>`;
  }
  document.addEventListener("click", (e) => {
    const s = e.target.closest && e.target.closest("summary"), d = s && s.parentElement;
    if (!d || !d.dataset.fold) return;
    folds[d.dataset.fold] = !d.open;
    store.set("folds", folds);
  });

  // las listas largas se dibujan por tandas: lo primero, ya; lo demás, en los ratos libres
  const soon = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 150 }) : (f) => setTimeout(f, 16);
  const fills = new WeakMap(); // caja -> la tanda que vale (si se vuelve a dibujar, la anterior se deja)
  // stays(el): si esa tarjeta sigue saliendo. Las que ya están en su sitio no se tocan.
  function fillBox(box, n, make, stays, first = 80, step = 120) {
    const tok = {};
    fills.set(box, tok);
    for (const el of [...box.children]) if (!stays(el)) el.remove();
    let i = 0, cur = box.firstElementChild;
    const put = (to) => {
      for (const el of make(i, to)) if (el === cur) cur = cur.nextElementSibling; else box.insertBefore(el, cur);
      i = to;
    };
    const more = () => {
      if (fills.get(box) !== tok || i >= n) return;
      put(Math.min(i + step, n));
      if (i < n) soon(more);
    };
    put(Math.min(first, n));
    if (i < n) soon(more);
  }
  // un aviso en lugar de la lista: si quedaban tandas por llegar, ya no llegan
  function emptyBox(box, html) { fills.delete(box); box.innerHTML = html; }
  // Lo mismo para listas que se vuelven a dibujar a menudo: cada fila se guarda y solo se
  // cambia si cambia lo que dice, así que buscar, filtrar u ordenar es recolocar.
  // keys: las claves en orden; make(clave) da su HTML; touch(el, clave) le pone lo que cambia sin redibujarla
  const rowsOf = new WeakMap(); // caja -> { set, rows: clave -> { html, el } }
  const tpl = document.createElement("template");
  function syncRows(box, set, keys, make, touch) {
    let st = rowsOf.get(box);
    if (!st || st.set !== set || st.rows.size > 4000) { rowsOf.set(box, st = { set, rows: new Map() }); box.replaceChildren(); }
    const tok = {}, n = keys.length, want = new Set(keys.map(String));
    fills.set(box, tok);
    for (const el of [...box.children]) if (!want.has(el.dataset.k)) el.remove();
    const sc = box.closest(".scroller");
    // si se ha bajado por la lista, se redibuja de una vez todo lo que había, para no moverse del sitio
    const first = Math.min(n, sc && sc.scrollTop > 300 ? Math.max(60, box.childElementCount) : 60);
    let i = 0, cur = box.firstChild;
    const put = (to) => {
      for (; i < to; i++) {
        const k = keys[i], html = make(k);
        let c = st.rows.get(k);
        if (!c || c.html !== html) {
          if (c && c.el.parentNode === box) { if (cur === c.el) cur = cur.nextSibling; c.el.remove(); }
          tpl.innerHTML = html;
          c = { html, el: tpl.content.firstElementChild };
          c.el.dataset.k = k;
          st.rows.set(k, c);
        }
        if (touch) touch(c.el, k);
        if (c.el === cur) cur = cur.nextSibling; else box.insertBefore(c.el, cur);
      }
      if (i >= n) while (cur) { const x = cur.nextSibling; cur.remove(); cur = x; }
    };
    put(first);
    const more = () => {
      if (fills.get(box) !== tok || i >= n) return;
      if (cur && cur.parentNode !== box) cur = box.children[i] || null; // algo lo ha movido mientras tanto
      put(Math.min(n, i + 90));
      if (i < n) soon(more);
    };
    if (i < n) soon(more);
  }

  // ---------- barra de título ----------
  function renderPills() {
    const s = S.steam, el = $("#pills");
    const parts = [];
    if (!s.found) {
      parts.push(`<span class="pill"><i class="dot bad"></i><b>Steam no encontrado</b></span>`);
    } else if (s.switching) {
      parts.push(`<span class="pill"><i class="dot wait"></i><b>Cambiando de cuenta…</b></span>`);
    } else if (!s.running) {
      parts.push(`<span class="pill clickable" id="pill-steam" title="Abrir Steam"><i class="dot"></i>Steam cerrado</span>`);
    } else {
      const a = S.accounts.find((x) => x.steamId === s.activeId);
      if (s.activeId) parts.push(a ? `<span class="pill clickable" id="pill-steam" title="Ver la cuenta"><i class="dot ok"></i>Steam · <b>${esc(display(a))}</b></span>`
        : `<span class="pill clickable" id="pill-steam" title="Steam está abierto con una cuenta que no tienes en la lista"><i class="dot ok"></i>Steam · <b>otra cuenta</b> · Añadirla</span>`);
      else parts.push(`<span class="pill"><i class="dot idle"></i>Steam abierto · <b>sin cuenta</b></span>`);
    }
    if (s.runningApp) {
      const g = gameById(s.runningApp);
      parts.push(`<span class="pill play">${ic("play")}<b>${esc(g ? g.name : (S.runningName || "Jugando"))}</b></span>`);
    }
    if (S.syncing) parts.push(`<span class="pill quiet" title="Lo que ves es lo de la última vez. Se está leyendo lo de ahora."><span class="spinner"></span>Poniéndose al día…</span>`);
    el.innerHTML = parts.join("");
    const p = $("#pill-steam");
    if (p) p.addEventListener("click", () => {
      if (!s.running) { openSteam(); return; }
      const a = S.accounts.find((x) => x.steamId === s.activeId);
      if (a) { setView("accounts"); selectAccount(a.key, true); }
      else openAdd("Steam está abierto con una cuenta que no tienes en la lista. Escribe con qué usuario has entrado y la tendrás aquí.");
    });
  }

  function renderVaultBtn() {
    const v = S.vault, b = $("#wb-vault");
    b.classList.toggle("open", !!v.unlocked);
    b.classList.toggle("none", !v.exists);
    b.innerHTML = ic(v.unlocked ? "unlock" : v.exists ? "lock" : "shieldplus");
    b.title = v.unlocked ? "Bóveda abierta" : v.exists ? "Abrir la bóveda" : "Crear la bóveda de contraseñas";
  }

  function renderCounts() {
    const vis = S.accounts.filter((a) => !a.hidden).length;
    $("#cnt-accounts").textContent = vis || "";
    $("#cnt-games").textContent = S.games ? (S.games.games.length || "") : "";
  }

  // coverSecrets vuelve a tapar las contraseñas que se habían dejado a la vista
  let revealTimer = null;
  function coverSecrets() {
    clearTimeout(revealTimer);
    if (!S.reveal.size) return;
    S.reveal.clear();
    const a = accByKey(S.accSel), box = $("#d-access");
    if (a && box) box.innerHTML = accessHTML(a, S.secrets.get(a.key));
  }

  function setView(v) {
    coverSecrets();
    S.view = v;
    store.set("view", v);
    $$("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === v));
    const found = S.steam.found || (S.onlyAccounts && v === "accounts");
    if (S.steam.found) S.onlyAccounts = false;
    $("#v-nosteam").classList.toggle("on", !found);
    $("#v-accounts").classList.toggle("on", found && v === "accounts");
    $("#v-games").classList.toggle("on", found && v === "games");
    $("#v-mods").classList.toggle("on", found && v === "mods");
    if (found && v === "games") ensureGames();
    if (found && v === "mods") ensureMods();
  }

  // ---------- cuentas ----------
  function accMatches(a, q) {
    if (!q) return true;
    const hay = norm([a.name, a.persona, a.alias, a.notes, (a.tags || []).join(" "), a.steamId].join(" "));
    return q.split(/\s+/).every((w) => hay.includes(w));
  }
  function accCounts() {
    const c = { all: 0, token: 0, ask: 0, hidden: 0 };
    for (const a of S.accounts) {
      if (a.hidden) { c.hidden++; continue; }
      c.all++;
      if (a.hasToken || a.active) c.token++; else c.ask++;
    }
    return c;
  }
  function visibleAccounts() {
    const q = norm(S.accQ.trim());
    let list = S.accounts.filter((a) => {
      if (S.accFilter === "hidden") { if (!a.hidden) return false; }
      else if (a.hidden) return false;
      if (S.accFilter === "token" && !(a.hasToken || a.active)) return false;
      if (S.accFilter === "ask" && (a.hasToken || a.active)) return false;
      if (S.accTag && !(a.tags || []).some((t) => t.toLowerCase() === S.accTag.toLowerCase())) return false;
      return accMatches(a, q);
    });
    const by = {
      recent: (x, y) => (y.lastUsed || 0) - (x.lastUsed || 0),
      name: (x, y) => display(x).localeCompare(display(y), "es", { sensitivity: "base" }),
      hours: (x, y) => (y.minutes || 0) - (x.minutes || 0),
    }[S.accSort] || ((x, y) => 0);
    if (S.accSort === "mine") list.sort((x, y) => (x.order || 0) - (y.order || 0) || (y.lastUsed || 0) - (x.lastUsed || 0));
    else list.sort((x, y) => (y.pinned - x.pinned) || (y.active - x.active) || by(x, y));
    return list;
  }

  // con pocas cuentas, buscar y ordenar está detrás de un botón (o de Ctrl+F)
  const MANY = 8;
  function showAccOpts(on) {
    S.accOpen = on;
    renderAccFilters();
  }
  function clearAccFilters() {
    S.accFilter = "all"; S.accTag = ""; S.accQ = "";
    const q = $("#acc-q");
    q.value = ""; q.parentElement.classList.remove("has");
  }
  function renderAccFilters() {
    const c = accCounts();
    const items = [["all", "Todas", c.all, ""], ["token", "Con sesión", c.token, "Steam entra sin pedir la contraseña"], ["ask", "Sin sesión", c.ask, "Steam pedirá la contraseña"]];
    if (c.hidden) items.push(["hidden", "Ocultas", c.hidden, "Cuentas que has ocultado"]);
    if (S.accFilter === "hidden" && !c.hidden) S.accFilter = "all";
    $("#acc-filter").innerHTML = items.map(([v, l, n, t]) => `<button data-v="${v}" class="${S.accFilter === v ? "on" : ""}"${t ? ` title="${t}"` : ""}>${l}<small>${n}</small></button>`).join("");
    const tags = [...new Set(S.accounts.flatMap((a) => a.tags || []).map((t) => t))].sort((x, y) => x.localeCompare(y, "es"));
    const sel = $("#acc-tag");
    if (S.accTag && !tags.some((t) => t.toLowerCase() === S.accTag.toLowerCase())) S.accTag = "";
    $("#acc-tag-o").hidden = !tags.length;
    sel.innerHTML = `<option value="">Todas</option>` + tags.map((t) => `<option value="${esc(t)}"${t === S.accTag ? " selected" : ""}>#${esc(t)}</option>`).join("");
    sel.classList.toggle("on", !!S.accTag);
    $("#acc-sort").value = S.accSort;
    const many = S.accounts.length > MANY, search = many || S.accOpen || !!S.accQ;
    const n = (S.accFilter !== "all") + !!S.accTag;
    $("#acc-search").hidden = !search;
    $("#acc-title").hidden = search;
    $("#acc-more-t").textContent = many ? "Filtros" : "Buscar y ordenar";
    $("#acc-fcount").textContent = n || "";
    $("#acc-more").classList.toggle("on", n > 0);
    $("#acc-more").setAttribute("aria-expanded", S.accOpen);
    $("#acc-more").hidden = S.accounts.length < 2;
    $("#acc-add").hidden = !S.accounts.length; // sin ninguna, el botón está en el centro
    $("#acc-opts").hidden = !S.accOpen;
    $("#acc-clear").hidden = !n && !S.accQ;
    const off = !S.steam.found && S.onlyAccounts, bar = $("#acc-nosteam");
    $("#acc-title").textContent = off ? "Tus cuentas guardadas" : "¿Con qué cuenta entras?";
    bar.hidden = !off;
    if (off) setHTML(bar, `<span>No encuentro Steam en este PC. Aquí tienes tus cuentas y lo que guardaste en la bóveda; para entrar con ellas hace falta Steam.</span><button class="btn ghost xs" data-act="back-nosteam">${ic("folder")}Elegir la carpeta de Steam</button>`);
  }

  function accChips(a, full = false) {
    const out = [];
    if (a.active) out.push(`<span class="chip live">En uso</span>`);
    else if (a.hasToken) out.push(`<span class="chip token" title="Steam tiene la sesión guardada: entra sin contraseña">${ic("check")}Sesión guardada</span>`);
    else if (a.inSteam) out.push(`<span class="chip ask" title="La sesión caducó o no se guardó: Steam pedirá la contraseña">${ic("key")}Pide contraseña</span>`);
    else out.push(`<span class="chip off" title="Steam no la recuerda en este PC">${ic("user")}Solo aquí</span>`);
    if (a.offline) out.push(`<span class="chip off">${ic("wifioff")}Sin conexión</span>`);
    if (full && a.autoLogin && !a.active) out.push(`<span class="chip off" title="Steam entrará con ella al abrirse">${ic("login")}Inicio automático</span>`);
    return out.join("");
  }

  // Dos líneas y un botón: cuándo la usaste, y lo que hay que saber antes de entrar.
  function accCard(a) {
    const bg = a.recent ? `<div class="bg" style="background-image:url('/img/app/${a.recent.appid}/hero')"></div>` : "";
    const g = a.active && S.steam.runningApp ? gameById(S.steam.runningApp) : null;
    const line1 = a.active ? `<b class="on">${g ? "Jugando a " + esc(g.name) : "Dentro ahora"}</b>` : `<span>${a.lastUsed ? "Usada " + ago(a.lastUsed) : "Sin usar en este PC"}</span>`;
    const asks = !a.active && !a.hasToken;
    const line2 = asks ? `<span class="ask" title="${a.inSteam ? "La sesión caducó o no se guardó" : "Steam no la recuerda en este PC"}">${ic("key")}Pedirá la contraseña</span>`
      : `<span>${a.recent ? esc(a.recent.name) : a.games ? plural(a.games, "juego", "juegos") : "&nbsp;"}</span>`;
    const tags = (a.tags || []).length ? `<span class="acc-tags">${a.tags.map((t) => "#" + esc(t)).join(" ")}</span>` : "";
    return `<div class="acc${a.key === S.accSel ? " sel" : ""}${a.active ? " active" : ""}${a.hidden ? " hidden-acc" : ""}" data-key="${esc(a.key)}" tabindex="-1" draggable="true">${bg}
        <div class="acc-top">${avatarHTML(a)}
          <div class="acc-txt"><div class="acc-name"><span>${esc(display(a))}</span>${a.pinned ? `<svg viewBox="0 0 24 24">${P.star}</svg>` : ""}</div><span class="acc-user">${esc(a.name)}</span>${tags}</div>
          <button class="ibtn more" data-act="menu" title="Más opciones">${ic("more")}</button>
        </div>
        <div class="acc-foot"><div class="meta">${line1}${line2}</div>
          ${a.active || !S.steam.found ? "" : `<button class="btn ghost sm" data-act="switch">${ic("login")}Entrar</button>`}</div>
      </div>`;
  }

  function renderAccounts() {
    renderAccFilters();
    renderCounts();
    const list = visibleAccounts();
    const grid = $("#acc-grid");
    if (!S.accounts.length) {
      setHTML(grid, `<div class="empty">${ic("users")}<b>Todavía no hay cuentas</b><p>Entra en Steam con una cuenta (marcando «Recordarme») y aparecerá aquí sola, o añádela a mano.</p><div class="row-btns"><button class="btn primary sm" data-act="add">${ic("plus")}Añadir cuenta</button></div></div>`);
      renderAccDetail();
      return;
    }
    if (!list.length) {
      setHTML(grid, `<div class="empty">${ic("search")}<b>Ninguna cuenta coincide</b><p>Prueba con otro nombre, etiqueta o filtro.</p><div class="row-btns"><button class="btn ghost sm" data-act="acc-clear">Ver todas</button></div></div>`);
      renderAccDetail();
      return;
    }
    if (!S.accSel || !list.some((a) => a.key === S.accSel)) { coverSecrets(); S.accSel = (list.find((a) => a.active) || list[0]).key; }
    setHTML(grid, list.map(accCard).join(""));
    grid.classList.toggle("mine", S.accSort === "mine");
    renderAccDetail();
  }

  // el orden a mano: se arrastran las tarjetas (o «Mover…» en su menú)
  function setAccOrder(keys) {
    const was = { sort: S.accSort, keys: [...S.accounts].sort((x, y) => (x.order || 0) - (y.order || 0)).map((a) => a.key) };
    const put = (ks, sort) => {
      for (const a of S.accounts) { const i = ks.indexOf(a.key); a.order = (i < 0 ? ks.length : i) + 1; }
      S.accSort = sort;
      store.set("accSort", sort);
      renderAccounts();
      api.SetAccountOrder(ks).catch((e) => toast(errText(e), "error"));
    };
    put(keys, "mine");
    if (was.sort !== "mine") undoToast("Las cuentas quedan en el orden que tú pongas", () => put(was.keys, was.sort));
  }
  function moveAcc(key, to) { // to: posición entre las que se ven
    const keys = visibleAccounts().map((a) => a.key), i = keys.indexOf(key);
    if (i < 0) return;
    keys.splice(i, 1);
    keys.splice(Math.max(0, Math.min(to, keys.length)), 0, key);
    setAccOrder([...keys, ...S.accounts.map((a) => a.key).filter((k) => !keys.includes(k))]);
  }

  function selectAccount(key, scroll) {
    if (S.accSel === key && !scroll) return;
    if (S.accSel !== key) coverSecrets();
    S.accSel = key;
    store.set("accSel", key);
    $$("#acc-grid .acc[data-key]").forEach((el) => el.classList.toggle("sel", el.dataset.key === key));
    renderAccDetail();
    if (scroll) {
      const el = $(`#acc-grid .acc[data-key="${CSS.escape(key)}"]`);
      if (el) el.scrollIntoView({ block: "nearest", behavior: scroll === "ya" ? "auto" : "smooth" });
    }
  }

  // ---------- detalle de la cuenta ----------
  let detailToken = 0;
  function renderAccDetail() {
    const box = $("#acc-detail");
    const a = accByKey(S.accSel);
    if (!a) {
      waiting.delete(box);
      box.dataset.of = "";
      box.innerHTML = S.accounts.length ? `<div class="empty-d">${ic("user")}<b>Elige una cuenta</b><span>Aquí verás sus datos, su contraseña guardada y sus juegos.</span></div>`
        : `<div class="empty-d">${ic("login")}<b>De una cuenta a otra con un clic</b><span>Cada cuenta con la que entres en Steam en este PC sale aquí. Para cambiar, pulsas «Entrar» y Steam se abre ya dentro, sin volver a escribir la contraseña.</span></div>`;
      return;
    }
    if (drawCard(box, a.key, () => paintAccDetail(box, a), renderAccDetail) !== "typing") return;
    // mientras se escribe en la ficha, lo de alrededor sí se pone al día
    $("#d-access").innerHTML = accessHTML(a, S.secrets.get(a.key));
    loadSecret(a, ++detailToken);
    renderAccGames(a);
  }
  function paintAccDetail(box, a) {
    const tok = ++detailToken;
    const heroBg = a.recent ? `<div class="bg" style="background-image:url('/img/app/${a.recent.appid}/hero')"></div>` : "";
    const go = !S.steam.found ? "" : a.active ? `<button class="btn ghost sm wide" data-act="open-steam">${ic("open")}Abrir Steam</button>` : `<button class="btn primary sm" data-act="switch">${ic("login")}Entrar con esta cuenta</button>`;
    const asks = !a.active && !a.hasToken;
    const tags = (a.tags || []).map((t) => "#" + esc(t)).join(" ");
    box.innerHTML = `
      <div class="d-hero">${heroBg}
        <div class="d-id">${avatarHTML(a, "lg")}
          <div class="txt"><h2>${esc(display(a))}</h2>
            <div class="sub"><span>${esc(a.name)}</span><button class="ibtn" data-copy-field="name" title="Copiar el usuario">${ic("copy")}</button></div>
            <div class="d-chips">${accChips(a, true)}</div>
          </div>
        </div>
        ${go ? `<div class="d-actions">${go}<button class="ibtn" data-act="menu" title="Más opciones">${ic("more")}</button></div>` : ""}
      </div>
      <div class="d-sec" id="d-games"></div>
      ${fold("acceso", "Contraseña y acceso", `<div id="d-access">${accessHTML(a)}</div>`, { open: asks || !S.steam.found, extra: a.hasSecret ? ic("lock") + "guardada" : "sin guardar" })}
      ${fold("ficha", "Apodo, etiquetas y notas", `<div id="d-card">
        <div class="alias-row"><input class="inp" id="d-alias" maxlength="40" placeholder="Apodo (opcional, solo para ti)" value="${esc(a.alias)}" spellcheck="false"></div>
        <div class="tags" id="d-tags">${(a.tags || []).map((t) => `<span class="chip tag">#${esc(t)}<button data-untag="${esc(t)}" title="Quitar">${ic("x")}</button></span>`).join("")}<input class="tag-add" id="d-tag" maxlength="24" placeholder="+ etiqueta" spellcheck="false" title="Escribe y pulsa Intro"><span class="tag-err" id="d-tag-err"></span></div>
        <textarea class="inp note-area" id="d-notes" maxlength="2000" placeholder="Notas: para qué la usas, con quién la compartes… (no es secreto: para eso está la bóveda)" spellcheck="false">${esc(a.notes)}</textarea>
        <div class="fold-foot">${a.persona && a.alias ? `<span>En Steam: ${esc(a.persona)}</span>` : ""}${a.steamId ? `<button class="btn ghost xs" data-act="copy-id" title="${esc(a.steamId)}">${ic("id")}Copiar SteamID</button>` : ""}<span class="saved" id="d-saved">${ic("check")} Guardado</span></div></div>`, { extra: tags || (a.notes ? "con notas" : "") })}`;
    loadSecret(a, tok);
    renderAccGames(a);
  }

  function accessHTML(a, entry) {
    const v = S.vault;
    const head = "";
    const user = `<div class="frow"><span class="k">Usuario</span><span class="v mono">${esc(a.name)}</span><span class="acts"><button class="ibtn" data-copy-field="name" title="Copiar">${ic("copy")}</button></span></div>`;
    if (v.damaged) return head + user + `<div class="warn-box red">No se puede leer la bóveda: ${esc(v.damaged)}${v.rescue ? `<div style="margin-top:10px"><button class="btn primary xs" data-act="vault-rescue">Recuperar la copia</button></div>` : ""}</div>`;
    if (!v.exists) {
      return head + user + `<div class="vault-cta"><div class="tile">${ic("shield")}</div><div class="txt"><b>Guarda su contraseña cifrada</b>Crea la bóveda con una contraseña maestra y tendrás todas a un clic.</div><button class="btn primary xs" data-act="vault-create">Crear</button></div>`;
    }
    if (!v.unlocked) {
      const pw = a.hasSecret ? `<span class="v secret">••••••••••</span>` : `<span class="v none">sin guardar</span>`;
      return head + user + `<div class="frow"><span class="k">Contraseña</span>${pw}<span class="acts"><button class="btn ghost xs" data-act="vault-unlock">${ic("lock")}Abrir bóveda</button></span></div>`;
    }
    if (!entry) return head + user + `<div class="frow"><span class="k">Contraseña</span><span class="v none">…</span><span></span></div>`;
    const row = (field, label, value, secret, mono) => {
      if (!value) return "";
      const shown = !secret || S.reveal.has(a.key + ":" + field);
      return `<div class="frow"><span class="k">${label}</span><span class="v${mono ? " mono" : ""}${shown ? "" : " secret"}">${shown ? esc(value) : "••••••••••"}</span><span class="acts">${secret ? `<button class="ibtn" data-reveal="${field}" title="${shown ? "Ocultar" : "Mostrar"}">${ic(shown ? "eyeoff" : "eye")}</button>` : ""}<button class="ibtn" data-copy-field="${field}" title="Copiar">${ic("copy")}</button></span></div>`;
    };
    let rows = entry.password ? row("password", "Contraseña", entry.password, true, true)
      : `<div class="frow"><span class="k">Contraseña</span><span class="v none">sin guardar</span><span class="acts"><button class="btn ghost xs" data-act="secret">${ic("plus")}Añadir</button></span></div>`;
    rows += row("email", "Correo", entry.email, false, false);
    rows += row("emailPassword", "Contr. del correo", entry.emailPassword, true, true);
    rows += row("recovery", "Recuperación", entry.recovery, true, true);
    if (entry.notes) rows += `<div class="frow"><span class="k">Notas privadas</span><span class="v" title="${esc(entry.notes)}">${esc(entry.notes.split("\n")[0])}</span><span></span></div>`;
    const any = entry.password || entry.email || entry.emailPassword || entry.recovery || entry.notes;
    return head + user + rows + (any ? `<div class="sec-foot"><button class="btn ghost xs" data-act="secret">${ic("edit")}Editar datos de acceso</button></div>` : "");
  }

  async function loadSecret(a, tok) {
    if (!S.vault.unlocked) return;
    let e = S.secrets.get(a.key);
    if (!e) {
      try { e = await api.VaultGet(a.name); } catch (err) { await refreshVault(); return; }
      S.secrets.set(a.key, e || {});
    }
    if (tok !== detailToken) return;
    const box = $("#d-access");
    if (box) box.innerHTML = accessHTML(a, e || {});
  }

  function renderAccGames(a) {
    const box = $("#d-games");
    if (!box) return;
    if (!a.steamId || !a.games) {
      box.innerHTML = `<div class="sec-h"><span class="label">Juegos</span></div><div class="note">${a.steamId ? "Esta cuenta aún no ha jugado a nada en este PC." : "Cuando entres con ella, aquí saldrán sus juegos."}</div>`;
      return;
    }
    if (!S.games) {
      const head = `<div class="sec-h"><span class="label">Juegos</span><span class="mini">${a.games}</span></div>`;
      if (S.gamesErr) { // no se vuelve a pedir sola: se pediría sin parar
        box.innerHTML = head + `<div class="note">No se pudo leer la biblioteca: ${esc(S.gamesErr)}</div><div class="sec-foot"><button class="btn ghost xs" data-act="games-retry">${ic("refresh")}Reintentar</button></div>`;
        return;
      }
      box.innerHTML = head + `<div class="note wait"><span class="spinner"></span>Leyendo tu biblioteca…</div>`;
      ensureGames().then(() => { if (S.accSel === a.key) renderAccGames(a); });
      return;
    }
    // los que ha jugado y, detrás, los de su biblioteca que aún no ha jugado aquí
    const mine = S.games.games.filter((g) => hasPlayed(g, a.steamId) || inLib(g, a.steamId)).map((g) => ({ g, p: g.players.find((p) => p.steamId === a.steamId) || ((g.inLibrary || []).includes(a.steamId) ? { minutes: 0, lastPlayed: 0, unplayed: true } : null) })).filter((x) => x.p)
      .sort((x, y) => (y.p.lastPlayed - x.p.lastPlayed) || (y.p.minutes - x.p.minutes) || x.g.name.localeCompare(y.g.name, "es"));
    const top = mine.slice(0, 6);
    box.innerHTML = `<div class="sec-h"><span class="label">Juegos</span><span class="mini">${mine.length}${a.minutes ? " · " + fmtHours(a.minutes) : ""}</span></div>
      <div class="glist">${top.map(({ g, p }) => `<div class="gitem" data-game="${g.appid}">${thumbHTML(g)}<div style="min-width:0"><div class="gn">${esc(g.name)}</div><div class="gs">${[fmtHours(p.minutes), ago(p.lastPlayed)].filter(Boolean).join(" · ") || (p.unplayed ? "Sin jugar" : "—")}</div></div>${S.steam.found ? `<button class="ibtn" data-play="${g.appid}" title="Jugar con esta cuenta">${ic("play")}</button>` : ""}</div>`).join("")}</div>
      ${mine.length > top.length ? `<div class="sec-foot"><button class="btn ghost xs" data-act="all-games">Ver sus ${mine.length} juegos</button></div>` : ""}`;
  }

  function thumbHTML(g) {
    return `<div class="gthumb" style="background-image:url('/img/app/${g.appid}/header')"></div>`;
  }

  // guarda la ficha al salir del campo
  const savedFlash = debounce(() => { const s = $("#d-saved"); if (s) s.classList.remove("on"); }, 1400);
  function patchAccount(a, patch) { return lastSave = saveAccount(a, patch); }
  async function saveAccount(a, patch) {
    try {
      await api.UpdateAccount(a.name, patch);
      Object.assign(a, Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v])));
      const s = $("#d-saved"); if (s) { s.classList.add("on"); savedFlash(); }
      return true;
    } catch (e) { toast(errText(e), "error"); return false; }
  }

  // ---------- acciones de cuenta ----------
  // opts: offline, appid (juego a abrir), forceAsk (preguntar aunque esté
  // desactivado en Ajustes), note (texto extra para la pregunta), alt y onAlt
  // (otro botón en la pregunta)
  async function switchTo(a, opts = {}) {
    if (!a) return;
    if (S.switching) { toast("Ya se está cambiando de cuenta", "error"); return; }
    if (S.deciding) return; // un doble clic no pregunta dos veces
    const st = S.steam;
    if (!st.found) { toast("No encuentro Steam en este PC", "error"); return; }
    if (a.active && !opts.offline && !opts.appid) { toast("Ya estás dentro con " + display(a)); return; }
    if (opts.offline && !a.hasToken) {
      toast("Para entrar sin conexión, la cuenta tiene que tener la sesión guardada en este PC (entrar antes marcando «Recordarme»)", "error");
      return;
    }
    const willClose = st.running && !(a.active && !opts.offline);
    const game = st.runningApp && willClose ? gameById(st.runningApp) : null;
    const target = opts.appid && gameById(opts.appid);
    const noNet = navigator.onLine === false && !opts.offline;
    let down = []; // lo que Steam está bajando ahora: al cerrarlo se para
    if (willClose) {
      S.deciding = true;
      try { down = (await api.Downloading()) || []; } catch { /* sin saberlo, se sigue */ } finally { S.deciding = false; }
      if (S.switching) return;
    }
    const stops = willClose && (!!st.runningApp || down.length > 0), from = activeAcc();
    // desde un acceso directo no se pregunta, salvo que se corte algo (un juego, una descarga) o falte Internet
    const asked = opts.direct ? stops || noNet : noNet || stops || opts.forceAsk || (S.settings.confirmSwitch !== false && (willClose || !a.hasToken));
    if (asked) {
      let html = opts.note ? `<p>${opts.note}</p>` : "";
      html += `<p>${willClose ? "Steam se cerrará un momento y volverá a abrirse" : "Steam se abrirá"} con <b>${esc(display(a))}</b>${opts.offline ? " en modo sin conexión" : ""}.${target ? ` Después se abrirá <b>${esc(target.name)}</b>.` : ""}</p>`;
      if (st.runningApp && willClose) html += `<div class="warn-box red">También se cerrará <b>${esc(game ? game.name : S.runningName || "el juego que tienes abierto")}</b>. Guarda la partida antes.</div>`;
      if (down.length) html += `<div class="warn-box">Steam está bajando ${names(down.map((title) => ({ title })))}. Se parará ahora y seguirá por donde iba ${from ? `cuando vuelvas a entrar con <b>${esc(display(from))}</b>` : "más adelante"}.</div>`;
      if (noNet) html += `<div class="warn-box">Parece que no hay Internet: Steam no podrá entrar${a.hasToken ? ", salvo en modo sin conexión" : ""}.</div>`;
      if (!a.hasToken) html += `<div class="warn-box">Esta cuenta no tiene la sesión guardada: Steam te pedirá la contraseña.${a.hasSecret ? " La tienes en la bóveda y podrás copiarla desde aquí." : " No la tienes guardada en la bóveda."}</div>`;
      const r = await ask({
        title: target ? `¿Jugar con ${display(a)}?` : `¿Cambiar a ${display(a)}?`,
        html,
        ok: target ? "Cambiar y jugar" : opts.offline ? "Entrar sin conexión" : "Cambiar de cuenta",
        alt: opts.alt || (noNet && a.hasToken ? "Entrar sin conexión" : ""),
        check: S.settings.confirmSwitch !== false && !opts.forceAsk && !opts.direct && !noNet ? "No volver a preguntar" : "",
      });
      if (r.checked) {
        S.settings.confirmSwitch = false;
        api.SaveSettings({ ...S.settings }).then(() => toast("Ya no te preguntaré. Puedes volver a activarlo en Ajustes.")).catch(() => { });
      }
      if (r.alt) { if (opts.alt) opts.onAlt(); else switchTo(a, { ...opts, offline: true, direct: true }); return; }
      if (!r.ok) return;
    }
    showSwitch(a, opts);
    try {
      const r = await api.SwitchTo({ name: a.name, offline: !!opts.offline, appid: opts.appid || 0 });
      finishSwitch(a, r, opts);
    } catch (e) { failSwitch(a, errText(e), opts); }
    loadAccounts();
  }

  async function copyField(a, field) {
    try {
      const secs = await api.CopyField(a.name, field);
      const labels = { name: "Usuario copiado", password: "Contraseña copiada", email: "Correo copiado", emailPassword: "Contraseña del correo copiada", recovery: "Código de recuperación copiado" };
      if (secs) toast(`${labels[field]} · se borrará en ${secs} s`, "secret", secs);
      else toast(labels[field] || "Copiado");
      return true;
    } catch (e) {
      const m = errText(e);
      if (/cerrada/i.test(m)) { openVault("unlock", () => copyField(a, field)); return false; }
      toast(m, "error");
      return false;
    }
  }

  function openProfile(a) { if (a.steamId) rt.BrowserOpenURL("https://steamcommunity.com/profiles/" + a.steamId); }

  function accMenu(a, x, y) {
    const items = [{ head: display(a) }];
    const off = !S.steam.found;
    if (off) items.pop();
    else if (!a.active) {
      items.push({ icon: "login", label: "Entrar con esta cuenta", fn: () => switchTo(a) });
      items.push({ icon: "wifioff", label: "Entrar sin conexión", fn: () => switchTo(a, { offline: true }), disabled: !a.hasToken });
    } else items.push({ icon: "open", label: "Abrir Steam", fn: openSteam });
    if (!off) items.push({ icon: "link", label: "Crear acceso directo", fn: () => makeShortcut(() => api.AccountShortcut(a.name)) }, "-");
    items.push({ icon: "copy", label: "Copiar usuario", fn: () => copyField(a, "name") });
    if (a.hasSecret) items.push({ icon: "key", label: "Copiar contraseña", fn: () => copyField(a, "password") });
    items.push({ icon: "edit", label: S.vault.exists ? "Datos de acceso…" : "Guardar su contraseña…", fn: () => editSecret(a) });
    items.push("-");
    items.push({ icon: "star", label: a.pinned ? "Quitar de fijadas" : "Fijar arriba", fn: async () => { await patchAccount(a, { pinned: !a.pinned }); renderAccounts(); } });
    const list = visibleAccounts(), at = list.findIndex((q) => q.key === a.key);
    if (list.length > 1 && at >= 0) {
      items.push({ icon: "move", label: "Mover…", fn: () => showMenu([{ head: "Mover " + display(a) },
        { icon: "move", label: "Mover antes", disabled: at === 0, fn: () => moveAcc(a.key, at - 1) },
        { icon: "move", label: "Mover después", disabled: at === list.length - 1, fn: () => moveAcc(a.key, at + 1) },
        { icon: "move", label: "Poner la primera", disabled: at === 0, fn: () => moveAcc(a.key, 0) }], x, y) });
    }
    if (a.steamId) items.push({ icon: "globe", label: "Abrir su perfil de Steam", fn: () => openProfile(a) });
    items.push({ icon: a.hidden ? "eye" : "hide", label: a.hidden ? "Volver a mostrar" : "Ocultar", fn: () => setHidden(a, !a.hidden) });
    items.push({ icon: "trash", label: "Olvidar…", danger: true, fn: () => openForget(a) });
    showMenu(items, x, y);
  }

  // los accesos directos solo se crean cuando se piden
  async function makeShortcut(fn) {
    try { toast(`«${String(await fn()).replace(/\.lnk$/i, "")}» está en tu escritorio`); }
    catch (e) { toast(errText(e), "error"); }
  }

  async function setHidden(a, hidden) {
    if (await patchAccount(a, { hidden })) {
      if (hidden) undoToast(`${display(a)} oculta. La tienes en el filtro «Ocultas».`, () => setHidden(a, false));
      else toast(`${display(a)} vuelve a la lista`);
      await loadAccounts();
    }
  }

  // ---------- cambio de cuenta (pantalla) ----------
  const STEPS = [["close", "Cerrar Steam"], ["prepare", "Preparar la cuenta"], ["open", "Abrir Steam"], ["login", "Entrar"]];
  function showSwitch(a, opts) {
    S.switching = { a, opts, step: "", done: false };
    const sw = $("#switch");
    sw.classList.remove("done", "warn");
    $("#sw-av").innerHTML = avatarHTML({ ...a, active: false });
    $("#sw-title").textContent = (opts.offline ? "Entrando sin conexión como " : "Entrando como ") + display(a);
    const g = opts.appid && gameById(opts.appid);
    $("#sw-ok").innerHTML = ic("check");
    $("#sw-sub").textContent = g ? "Y después se abrirá " + g.name : (S.steam.running ? "Steam se cerrará un momento" : "");
    $("#sw-steps").innerHTML = STEPS.map(([k, l]) => `<li data-step="${k}"><i>${ic("check")}</i>${l}</li>`).join("");
    $("#sw-help").hidden = true;
    $("#sw-btns").innerHTML = "";
    sw.hidden = false;
    S.steam.switching = true;
    renderPills();
  }
  let slowTimer = null;
  function setStep(step) {
    if (!S.switching) return;
    const order = STEPS.map((s) => s[0]);
    const idx = order.indexOf(step);
    if (idx >= 0) {
      $$("#sw-steps li").forEach((li, i) => {
        li.classList.toggle("ok", i < idx);
        li.classList.toggle("doing", i === idx);
      });
    }
    const g = S.switching.opts.appid && gameById(S.switching.opts.appid);
    clearTimeout(slowTimer);
    const subs = { close: "Cerrando Steam con cuidado…", prepare: "Dejando la cuenta lista para entrar sola", open: "Abriendo Steam…", login: g ? "Esperando a que entre. Después se abrirá " + g.name : "Esperando a que Steam entre…",
      updating: "Steam se está poniendo al día. Puede tardar unos minutos, y entrará solo al terminar." };
    if (subs[step]) $("#sw-sub").textContent = subs[step];
    if (step === "login") {
      $("#sw-btns").innerHTML = `<button class="btn ghost sm" id="sw-stop">Dejar de esperar</button>`;
      $("#sw-stop").onclick = () => api.CancelWait();
      slowTimer = setTimeout(() => { if (S.switching) $("#sw-sub").textContent = "Steam está tardando más de lo normal. Se sigue esperando: si no te hace falta, deja de esperar y él seguirá solo."; }, 15000);
    }
    if (step === "password") showPwHelp();
    if (step === "game") $("#sw-sub").textContent = "Abriendo el juego…";
  }
  function showPwHelp() {
    const a = S.switching && S.switching.a;
    if (!a) return;
    const h = $("#sw-help");
    const canPw = S.vault.exists && a.hasSecret;
    h.innerHTML = `<b>${ic("key")}Steam te pide la contraseña</b>
      <p>${a.hasToken ? "La sesión guardada ha caducado." : "Esta cuenta no tiene la sesión guardada."} Escribe el usuario y la contraseña en Steam y marca «Recordarme».</p>
      <div class="row-btns"><button class="btn ghost xs" data-sw-copy="name">${ic("copy")}Copiar usuario</button>
      ${canPw ? `<button class="btn primary xs" data-sw-copy="password">${ic("key")}Copiar contraseña</button>` : `<span class="note">Si guardas su contraseña en la bóveda, la tendrás aquí a un clic.</span>`}</div>`;
    h.hidden = false;
    $$("[data-sw-copy]", h).forEach((b) => b.onclick = async () => {
      if (await copyField(a, b.dataset.swCopy)) { b.classList.add("done"); b.innerHTML = ic("check") + "Copiado"; }
    });
  }
  function finishSwitch(a, r, opts) {
    const sw = $("#switch");
    $$("#sw-steps li").forEach((li) => { li.classList.remove("doing"); });
    if (r.already) { hideSwitch(); toast(opts.appid ? "Abriendo el juego…" : "Ya estabas dentro con " + display(a)); quitAfterLaunch(2500); return; }
    if (r.canceled) { hideSwitch(); toast("Steam sigue entrando por su cuenta"); quitAfterLaunch(2500); return; }
    if (r.ok) {
      $$("#sw-steps li").forEach((li) => li.classList.add("ok"));
      sw.classList.add("done");
      $("#sw-title").textContent = "Dentro como " + display(a);
      $("#sw-sub").textContent = opts.appid ? "El juego se está abriendo" : "Listo";
      $("#sw-help").hidden = true;
      $("#sw-btns").innerHTML = "";
      setTimeout(() => { hideSwitch(); quitAfterLaunch(); }, 1300);
      return;
    }
    sw.classList.add("done", "warn");
    $("#sw-ok").innerHTML = ic("alert");
    $("#sw-help").hidden = !r.needLogin;
    if (r.other) {
      $("#sw-title").textContent = "Steam ha entrado con " + r.other;
      $("#sw-sub").textContent = "Se eligió otra cuenta en la ventana de Steam.";
    } else {
      $("#sw-title").textContent = "Steam no ha terminado de entrar";
      $("#sw-sub").textContent = r.needLogin ? "Sigue esperando la contraseña en su ventana." : "Mira la ventana de Steam por si te pide algo.";
    }
    swButtons(a, opts);
  }
  // si algo falla, se dice en la misma pantalla y se puede volver a probar
  function failSwitch(a, msg, opts) {
    clearTimeout(slowTimer);
    const sw = $("#switch");
    $$("#sw-steps li").forEach((li) => { li.classList.remove("doing"); });
    sw.classList.add("done", "warn");
    $("#sw-ok").innerHTML = ic("alert");
    $("#sw-title").textContent = "No se ha podido cambiar a " + display(a);
    $("#sw-sub").textContent = msg;
    $("#sw-help").hidden = true;
    swButtons(a, opts);
  }
  function swButtons(a, opts) {
    $("#sw-btns").innerHTML = `<button class="btn ghost sm" id="sw-again">${ic("refresh")}Probar otra vez</button><button class="btn primary sm" id="sw-close">Cerrar</button>`;
    $("#sw-close").onclick = hideSwitch;
    $("#sw-again").onclick = () => { hideSwitch(); switchTo(accByKey(a.key) || a, { ...opts, forceAsk: false, note: "", alt: "", direct: true }); };
    $("#sw-close").focus();
  }
  // si se abrió con un acceso directo solo para esto, el programa se cierra al terminar
  function quitAfterLaunch(ms = 200) {
    if (!S.quitAfter) return;
    S.quitAfter = false;
    setTimeout(() => rt.Quit(), ms);
  }
  async function runLaunch(l, quit) {
    if (!l || (!l.account && !l.appid) || S.switching) return;
    if (!S.steam.found) { toast("No encuentro Steam en este PC", "error"); return; }
    S.quitAfter = !!quit;
    const a = l.account && accByKey(String(l.account).toLowerCase());
    if (l.account && !a) { S.quitAfter = false; toast(`La cuenta «${l.account}» del acceso directo ya no está en la lista`, "error"); return; }
    if (!l.appid) {
      if (a.active) { toast("Ya estás dentro con " + display(a)); openSteam(); quitAfterLaunch(2500); return; }
      await switchTo(a, { direct: true });
    } else {
      await ensureGames();
      const g = gameById(l.appid);
      if (!g) { S.quitAfter = false; toast("El juego del acceso directo ya no está en tu biblioteca", "error"); return; }
      await playGame(g, a || null, { direct: true });
    }
  }
  function hideSwitch() {
    clearTimeout(slowTimer);
    $("#switch").hidden = true;
    S.steam.switching = false;
    $("#sw-ok").innerHTML = ic("check");
    S.switching = null;
    refreshStatus();
  }

  // ---------- juegos ----------
  let gamesLoading = null;
  const gameMap = new Map();
  const gameById = (id) => gameMap.get(id) || null;
  function setGames(d) {
    S.games = { games: (d && d.games) || [], libraries: (d && d.libraries) || [] };
    S.gamesRaw = "";
    gameMap.clear();
    for (const g of S.games.games) gameMap.set(g.appid, g);
    if (!$("#m-space").hidden && !SP.run) drawSpace();
  }
  // ensureGames se encarga de que haya juegos que enseñar. Si ya los hay (los de antes o los
  // de la última vez) no se espera: se ponen al día por detrás y se cambia lo que haya cambiado.
  function ensureGames(force) {
    const fresh = S.games && !force && Date.now() - S.gamesAt < 30000;
    if (S.view === "games") renderGames();
    if (!fresh && !gamesLoading) loadGames();
    return S.games && !force ? Promise.resolve() : gamesLoading || Promise.resolve();
  }
  function loadGames() {
    if (!S.games) $("#game-grid").innerHTML = `<div class="empty"><div class="spinner"></div><b>Leyendo tu biblioteca…</b><p>La primera vez tarda un poco más: hay que mirar los juegos de todas tus cuentas.</p></div>`;
    S.gamesErr = "";
    gamesLoading = api.Games().then((d) => {
      const raw = JSON.stringify(d || {});
      S.gamesAt = Date.now();
      if (S.games && raw === (S.gamesRaw || JSON.stringify(S.games))) { S.gamesRaw = raw; return; } // todo sigue igual
      setGames(d);
      S.gamesRaw = raw;
      renderGames();
      renderPills();
      renderCounts();
      if (S.view === "accounts") renderAccDetail();
    }).catch((e) => {
      if (S.games) { toast("No se pudo leer la biblioteca: " + errText(e), "error", 0, { label: "Reintentar", fn: () => ensureGames(true) }); return; } // se sigue con la que había
      S.gamesErr = errText(e);
      $("#game-grid").innerHTML = gamesErrHTML();
    }).finally(() => { gamesLoading = null; });
    return gamesLoading;
  }
  const gamesErrHTML = () => `<div class="empty">${ic("alert")}<b>No se pudo leer la biblioteca</b><p>${esc(S.gamesErr)}</p><div class="row-btns"><button class="btn primary sm" data-act="games-retry">${ic("refresh")}Reintentar</button></div></div>`;
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-act=games-retry]")) return;
    ensureGames(true).then(() => { renderAccDetail(); if (S.view === "mods") ensureMods(); });
    if (S.view === "mods") renderMods();
  });

  // showGames lleva a Juegos con los de una cuenta, sin la búsqueda ni los filtros que
  // hubiera puestos: esconderían justo lo que se ha pedido
  function showGames(a, appid) {
    S.gameQ = ""; S.gameTag = ""; S.gameFilter = "all"; S.gameAcc = a.key; S.gameOpen = true;
    const q = $("#game-q");
    q.value = ""; q.parentElement.classList.remove("has");
    if (appid) S.gameSel = appid;
    setView("games");
    renderGames();
    const el = appid && $(`#game-grid .game[data-appid="${appid}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  }

  // cuentas que tienen un juego en su biblioteca sin haberlo jugado en este PC
  // (recién comprado, prestado por la familia…)
  const inLib = (g, sid) => !!sid && (g.inLibrary || []).includes(sid);
  const hasPlayed = (g, sid) => !!sid && g.players.some((p) => p.steamId === sid);
  // si una cuenta tiene que ver con el juego: lo ha jugado, lo tiene o lo instaló
  const hasGame = (g, sid) => hasPlayed(g, sid) || inLib(g, sid) || (!!sid && g.owner === sid);

  const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });
  const byName = (x, y) => collator.compare(x.name, y.name);
  const hays = new Map(); // nombre → cómo se busca
  function visibleGames() {
    const q = norm(S.gameQ.trim());
    const acc = S.gameAcc && accByKey(S.gameAcc);
    const mine = new Map(acc ? S.games.games.map((g) => [g, g.players.find((p) => p.steamId === acc.steamId) || {}]) : []);
    const minutesOf = (g) => acc ? (mine.get(g).minutes || 0) : g.minutes;
    const lastOf = (g) => acc ? (mine.get(g).lastPlayed || 0) : g.lastPlayed;
    const m2wOf = (g) => acc ? (mine.get(g).minutes2w || 0) : (g.minutes2w || 0);
    const words = q ? q.split(/\s+/) : [];
    const nameOf = (g) => { let h = hays.get(g.name); if (h === undefined) hays.set(g.name, h = norm(g.name)); return h; };
    const tg = S.gameTag;
    // con #algo se busca en las etiquetas y colecciones
    const tagHay = (g) => norm([...(g.tags || []), ...(g.collections || [])].join(" "));
    let list = S.games.games.filter((g) => {
      if (S.gameFilter === "installed" && !g.installed) return false;
      if (acc && !hasGame(g, acc.steamId)) return false;
      if (tg === "2w" && !(m2wOf(g) > 0)) return false;
      if (tg === "mods" && !g.mods) return false;
      if (tg.startsWith("t:") && !(g.tags || []).some((t) => t.toLowerCase() === tg.slice(2).toLowerCase())) return false;
      if (tg.startsWith("c:") && !(g.collections || []).includes(tg.slice(2))) return false;
      if (q && !words.every((w) => w.startsWith("#") ? tagHay(g).includes(w.slice(1)) : (nameOf(g).includes(w) || String(g.appid) === w || tagHay(g).includes(w)))) return false;
      return true;
    });
    const by = {
      recent: (x, y) => (lastOf(y) - lastOf(x)) || byName(x, y),
      name: byName,
      hours: (x, y) => (minutesOf(y) - minutesOf(x)) || byName(x, y),
      "2w": (x, y) => (m2wOf(y) - m2wOf(x)) || (lastOf(y) - lastOf(x)) || byName(x, y),
      size: (x, y) => (y.size - x.size) || byName(x, y),
    }[S.gameSort] || ((x, y) => 0);
    if (tg === "top") {
      // los más jugados: los 20 con más horas (de la cuenta elegida, si hay)
      list = list.filter((g) => minutesOf(g) > 0).sort((x, y) => (minutesOf(y) - minutesOf(x)) || byName(x, y)).slice(0, 20);
    } else list.sort((x, y) => (y.running - x.running) || by(x, y));
    return { list, minutesOf, lastOf, m2wOf };
  }

  function renderGameAccSelect() {
    const sel = $("#game-acc");
    const withGames = S.accounts.filter((a) => a.steamId && (a.games || S.games && S.games.games.some((g) => hasGame(g, a.steamId))));
    if (S.gameAcc && !withGames.some((a) => a.key === S.gameAcc)) S.gameAcc = "";
    setHTML(sel, `<option value="">Todas</option>` + withGames.map((a) => `<option value="${esc(a.key)}"${a.key === S.gameAcc ? " selected" : ""}>${esc(display(a))}</option>`).join(""));
    sel.classList.toggle("on", !!S.gameAcc);
    $("#game-acc-o").hidden = withGames.length < 2;
  }

  function renderGameTagSelect() {
    const sel = $("#game-tag");
    const gs = S.games.games || [];
    const tags = [...new Set(gs.flatMap((g) => g.tags || []))].sort((a, b) => a.localeCompare(b, "es"));
    const cols = [...new Set(gs.flatMap((g) => g.collections || []))].sort((a, b) => a.localeCompare(b, "es"));
    const anyMods = gs.some((g) => g.mods);
    const ok = new Set(["", "top", "2w", ...(anyMods ? ["mods"] : []), ...tags.map((t) => "t:" + t), ...cols.map((c) => "c:" + c)]);
    if (!ok.has(S.gameTag)) S.gameTag = "";
    const o = (v, l) => `<option value="${esc(v)}"${v === S.gameTag ? " selected" : ""}>${esc(l)}</option>`;
    setHTML(sel, o("", "Todos") + o("top", "Los más jugados") + o("2w", "Jugados estas 2 semanas") + (anyMods ? o("mods", "Con mods") : "") +
      (tags.length ? `<optgroup label="Tus etiquetas">${tags.map((t) => o("t:" + t, "#" + t)).join("")}</optgroup>` : "") +
      (cols.length ? `<optgroup label="Colecciones de Steam">${cols.map((c) => o("c:" + c, c)).join("")}</optgroup>` : ""));
    sel.classList.toggle("on", !!S.gameTag);
  }

  function clearGameFilters() {
    S.gameQ = ""; S.gameTag = ""; S.gameAcc = ""; S.gameFilter = "all";
    const q = $("#game-q");
    q.value = ""; q.parentElement.classList.remove("has");
  }
  // typing: se está escribiendo en el buscador. Los desplegables no cambian y la ficha
  // espera a que se acabe, que si no va saltando de juego en juego a cada letra.
  const gameDetailSoon = debounce(() => renderGameDetail(), 200);
  function renderGames(typing) {
    if (!S.games || S.view !== "games") return; // se dibuja al entrar en Juegos
    const detail = typing === true ? gameDetailSoon : renderGameDetail;
    if (typing !== true) { renderGameAccSelect(); renderGameTagSelect(); }
    $$("#game-filter button").forEach((b) => b.classList.toggle("on", b.dataset.v === S.gameFilter));
    const sort = $("#game-sort"), top = S.gameTag === "top";
    sort.value = top ? "hours" : S.gameSort;
    sort.disabled = top;
    sort.title = top ? "Los más jugados van siempre por horas" : "Orden";
    const { list, minutesOf, lastOf, m2wOf } = visibleGames();
    const total = S.games.games.length, inst = S.games.games.filter((g) => g.installed);
    const size = inst.reduce((s, g) => s + (g.size || 0), 0);
    const n = !!S.gameAcc + !!S.gameTag, some = list.length !== total;
    $("#game-stat").innerHTML = some ? `<b>${nf0.format(list.length)}</b> de ${nf0.format(total)}` : plural(total, "juego", "juegos");
    $("#game-stat").title = `${plural(inst.length, "instalado", "instalados")} · ${fmtBytes(size)}`;
    $("#game-fcount").textContent = n || "";
    $("#game-more").classList.toggle("on", n > 0);
    $("#game-more").setAttribute("aria-expanded", S.gameOpen);
    $("#game-opts").hidden = !S.gameOpen;
    $("#game-clear").hidden = !some;
    $("#game-space").hidden = !inst.length;
    const grid = $("#game-grid");
    if (!S.games.games.length) {
      emptyBox(grid, `<div class="empty">${ic("game")}<b>No hay juegos todavía</b><p>Aquí salen los juegos instalados y los que tiene o ha jugado cada cuenta en este PC.</p></div>`);
      detail();
      return;
    }
    if (!list.length) {
      emptyBox(grid, `<div class="empty">${ic("search")}<b>Ningún juego coincide</b><p>Prueba con otro nombre o quita los filtros.</p><div class="row-btns"><button class="btn ghost sm" data-act="game-clear">Ver todos</button></div></div>`);
      detail();
      return;
    }
    if (!S.gameSel || !list.some((g) => g.appid === S.gameSel)) S.gameSel = list[0].appid;
    // las tarjetas se reutilizan: al buscar o filtrar solo se recolocan, y la
    // portada que ya estaba cargada no vuelve a parpadear
    let fresh = 0;
    const ids = new Set(list.map((g) => String(g.appid)));
    fillBox(grid, list.length, (from, to) => list.slice(from, to).map((g) => {
      let el = gameEls.get(g.appid);
      if (!el) { el = gameCard(g, fresh++); gameEls.set(g.appid, el); }
      const m = minutesOf(g), l = lastOf(g);
      const meta = S.gameSort === "2w" && m2wOf(g) ? fmtHours(m2wOf(g)) + " en 2 semanas" : S.gameSort === "size" && g.installed ? fmtBytes(g.size) : [fmtHours(m), l ? ago(l) : (g.installed || (g.inLibrary || []).length ? "Sin jugar" : "")].filter(Boolean).join(" · ") || (g.installed ? fmtBytes(g.size) : "—");
      el.classList.toggle("sel", g.appid === S.gameSel);
      // lo escrito se compara con lo de antes sin volver a leer la tarjeta
      const now = [g.installed, g.running, g.type, g.state, g.name, meta].join("|");
      if (el.now === now) return el;
      el.now = now;
      el.classList.toggle("notinst", !g.installed);
      setHTML(el.querySelector(".badges"), (g.running ? `<span class="run">En marcha</span>` : "") + (g.type === "demo" ? "<span>Demo</span>" : "") + (STATE[g.state] ? `<span class="st-${g.state}">${STATE[g.state].short}</span>` : ""));
      el.querySelector(".playb").title = (g.installed ? "Jugar a " : "Instalar o jugar a ") + g.name;
      const gn = el.querySelector(".gname");
      if (gn.textContent !== g.name) { gn.textContent = g.name; gn.title = g.name; el.querySelector(".ph span").textContent = g.name; }
      setHTML(el.querySelector(".gmeta"), (g.installed ? "<i></i>" : "") + `<span>${esc(meta)}</span>`);
      return el;
    }), (el) => ids.has(el.dataset.appid), 60, 90);
    detail();
  }

  const gameEls = new Map();
  function gameCard(g, n) {
    const el = document.createElement("div");
    el.className = "game";
    el.dataset.appid = g.appid;
    if (n < 24) el.style.animationDelay = n * 0.012 + "s"; else el.classList.add("seen"); // solo se animan las primeras
    el.innerHTML = `<div class="cover"><div class="ph"><span></span></div>
      <img loading="lazy" decoding="async" alt="" draggable="false">
      <div class="shade"></div><div class="badges"></div>
      <button class="playb" data-play="${g.appid}">${ic("play")}</button></div>
      <div class="gname"></div><div class="gmeta"></div>`;
    // la animación de entrada solo la primera vez; si no, se repetiría al recolocarla
    el.addEventListener("animationend", () => el.classList.add("seen"), { once: true });
    setTimeout(() => el.classList.add("seen"), 1500); // por si la ventana estaba oculta y no llegó a animarse
    const cover = el.firstElementChild, img = cover.querySelector("img");
    img.onload = () => cover.classList.add("loaded");
    img.onerror = () => { img.remove(); cover.classList.add("noimg"); };
    img.src = `/img/app/${g.appid}/cover`;
    return el;
  }
  // setHTML solo toca el DOM si cambia algo (se recuerda lo último: el navegador lo reescribe a su manera)
  function setHTML(el, html) {
    if (el.lastHTML === html && el.lastNode === el.firstChild) return;
    el.innerHTML = html;
    el.lastHTML = html; el.lastNode = el.firstChild;
  }

  // estados de instalación que hay que avisar (los da Go en g.state)
  const STATE = {
    update: { short: "Actualizar", long: "Necesita actualizarse", cls: "ask", tip: "Steam lo actualizará antes de abrirlo" },
    updating: { short: "Actualizando", long: "Actualizándose", cls: "token", tip: "Steam lo está descargando o verificando" },
    incomplete: { short: "Incompleto", long: "Instalación incompleta", cls: "ask", tip: "Le faltan archivos o no terminó de instalarse" },
    away: { short: "Disco quitado", long: "Su disco no está", cls: "ask", tip: "Está instalado en un disco que ahora no está conectado" },
    missing: { short: "Falta la carpeta", long: "Falta la carpeta", cls: "bad", tip: "Steam lo da por instalado pero su carpeta ya no está" },
  };

  function selectGame(appid) {
    S.gameSel = appid;
    $$("#game-grid .game").forEach((el) => el.classList.toggle("sel", +el.dataset.appid === appid));
    renderGameDetail();
  }

  // a qué cuenta jugar por defecto: la que está dentro si lo ha jugado, lo
  // tiene o lo instaló; si no, la que más recientemente lo jugó, una que lo
  // tenga o la que lo instaló
  function bestAccountFor(g) {
    const active = activeAcc();
    const known = (sid) => S.accounts.find((a) => a.steamId === sid && !a.hidden) || S.accounts.find((a) => a.steamId === sid);
    const fav = g.account && accByKey(g.account);
    if (fav && !fav.hidden) return fav; // la de la estrella
    if (active && hasGame(g, active.steamId)) return active;
    for (const p of g.players) { const a = known(p.steamId); if (a) return a; }
    for (const sid of g.inLibrary || []) { const a = known(sid); if (a) return a; }
    if (g.owner) { const a = known(g.owner); if (a) return a; }
    return active || null;
  }

  // playGame abre un juego comprobando antes que se puede: que no esté ya
  // abierto, que esté instalado y bien, y con qué cuenta. Si hay que cambiar
  // de cuenta, siempre pregunta.
  let launched = { appid: 0, at: 0 }; // el último juego que se ha mandado abrir
  async function playGame(g, a, o = {}) { // o.direct: desde un acceso directo, sin preguntar lo que ya se sabe
    if (!S.steam.found) { toast("No encuentro Steam en este PC", "error"); return; }
    if (g.running) { toast(`${g.name} ya está abierto`); return; }
    const chosen = !!a;
    a = a || bestAccountFor(g);
    const active = activeAcc();
    const fail = (e) => toast(errText(e), "error");
    const needSwitch = a && !a.active;

    if (g.state === "away") {
      const r = await ask({ title: "Su disco no está conectado", html: `<p><b>${esc(g.name)}</b> está instalado en</p><div class="warn-box"><span class="mono">${esc(g.library)}</span></div><p style="margin-top:8px">y ese disco ahora no aparece. Conéctalo y vuelve a mirar.</p>`, ok: "Volver a mirar" });
      if (!r.ok) return;
      await ensureGames(true);
      const n = gameById(g.appid);
      if (n && n.state !== "away") playGame(n, chosen ? a : null, o); else toast("El disco sigue sin aparecer", "error");
      return;
    }
    if (!g.installed) {
      if (!needSwitch) {
        const r = await ask({ title: `${g.name} no está instalado`, html: "<p>Steam te ofrecerá instalarlo. Si la cuenta abierta no lo tiene, te llevará a la tienda.</p>", ok: "Instalar" });
        if (r.ok) api.SteamURL("steam://install/" + g.appid).then(() => toast("Steam te pedirá dónde instalarlo")).catch(fail);
        return;
      }
      switchTo(a, { appid: g.appid, forceAsk: true, note: `<b>${esc(g.name)}</b> no está instalado: al entrar con la cuenta que ${hasPlayed(g, a.steamId) ? "lo ha jugado" : "lo tiene"}, Steam te ofrecerá instalarlo.` });
      return;
    }
    if (g.state === "missing") {
      const r = await ask({ title: "Falta la carpeta del juego", html: `<p>Steam cree que <b>${esc(g.name)}</b> está instalado en</p><div class="warn-box"><span class="mono">${esc(g.dir)}</span></div><p style="margin-top:8px">pero esa carpeta ya no existe (quizá la borraste a mano). Al verificar los archivos, Steam lo vuelve a descargar.</p>`, ok: "Verificar archivos" });
      if (r.ok) api.SteamURL("steam://validate/" + g.appid).then(() => toast("Steam está verificando los archivos")).catch(fail);
      return;
    }
    if (g.state === "incomplete") {
      const r = await ask({ title: "La instalación no está completa", html: `<p>A <b>${esc(g.name)}</b> le faltan archivos o no terminó de instalarse. Steam lo terminará antes de abrirlo.</p>`, ok: "Seguir" });
      if (!r.ok) return;
    }
    if (S.steam.runningApp && !needSwitch) {
      const other = gameById(S.steam.runningApp);
      const r = await ask({ title: "Ya hay un juego abierto", html: `<p>Tienes abierto <b>${esc(other ? other.name : S.runningName || "otro juego")}</b>. Steam suele abrir solo uno a la vez.</p>`, ok: "Abrir igualmente" });
      if (!r.ok) return;
    }
    const pre = g.state === "updating" ? "Steam lo está actualizando: se abrirá cuando termine" : g.state === "update" ? "Steam lo actualizará antes de abrirlo" : "";
    const launch = async () => {
      if (launched.appid === g.appid && Date.now() - launched.at < 2000) return; // un doble clic es una sola orden
      launched = { appid: g.appid, at: Date.now() };
      toast(pre || `Abriendo ${g.name}…`);
      try { await api.PlayGame(g.appid, ""); quitAfterLaunch(2500); }
      catch (e) { launched.appid = 0; S.quitAfter = false; toast(errText(e), "error", 0, { label: "Reintentar", fn: launch }); }
    };
    if (!needSwitch) { await launch(); return; }
    if (o.direct) { await switchTo(a, { appid: g.appid, direct: true }); return; }

    // hay que cambiar de cuenta: preguntar siempre y ofrecer jugar con la actual
    let note = "";
    if (!chosen && active && !hasPlayed(g, active.steamId)) {
      note = `<b>${esc(display(active))}</b>, la cuenta abierta ahora, no lo ha jugado en este PC; <b>${esc(display(a))}</b> ${hasPlayed(g, a.steamId) ? "sí" : "lo tiene en su biblioteca"}.`;
    }
    switchTo(a, {
      appid: g.appid, forceAsk: true, note,
      alt: active && S.steam.running ? `Jugar con ${display(active)}` : "",
      onAlt: launch,
    });
  }

  function renderGameDetail() {
    const box = $("#game-detail");
    const g = gameById(S.gameSel);
    if (!g) {
      waiting.delete(box);
      box.dataset.of = "";
      box.innerHTML = !S.games || S.games.games.length ? `<div class="empty-d">${ic("game")}<b>Elige un juego</b><span>Verás quién lo ha jugado, cuánto ocupa y podrás abrirlo con la cuenta que quieras.</span></div>`
        : `<div class="empty-d">${ic("play")}<b>Cada juego, con su cuenta</b><span>Cuando haya juegos, los abrirás desde aquí: si hace falta otra cuenta, Steam cambia a la que lo tiene.</span></div>`;
      return;
    }
    drawCard(box, "juego:" + g.appid, () => paintGameDetail(box, g), renderGameDetail);
  }
  function paintGameDetail(box, g) {
    const best = bestAccountFor(g);
    const playLabel = g.state === "away" ? "Jugar" : best && !best.active ? `Jugar con ${esc(display(best))}` : (g.installed ? "Jugar" : "Instalar");
    const row = (sid, persona, sub, hours) => {
      const a = S.accounts.find((x) => x.steamId === sid);
      const av = a ? avatarHTML(a, "sm", false) : `<div class="av sm" style="--avc:${AVC[1]}"><span>${esc(initials(persona || "?"))}</span></div>`;
      const name = a ? display(a) : (persona || "Cuenta sin guardar");
      const on = a && g.account === a.key;
      return `<div class="pitem">${a ? `<button class="ibtn starb${on ? " on" : ""}" data-star="${esc(a.key)}" aria-pressed="${on}" title="${on ? "Se abre siempre con esta cuenta. Pulsa para quitarlo" : "Abrirlo siempre con esta cuenta"}">${ic("star")}</button>` : "<span></span>"}${av}<div style="min-width:0"><div class="pn">${esc(name)}</div><div class="ps">${a && a.active ? '<b class="on">En uso</b> · ' : ""}${esc([hours, sub].filter(Boolean).join(" · "))}</div></div>${a ? `<button class="ibtn go" data-play-as="${esc(a.key)}" title="${a.active ? "Jugar" : "Cambiar a esta cuenta y jugar"}">${ic("play")}</button>` : "<span></span>"}</div>`;
    };
    const lib = g.inLibrary || [];
    const rows = g.players.map((p) => row(p.steamId, p.persona, ago(p.lastPlayed), fmtHours(p.minutes)))
      .concat(lib.map((sid) => row(sid, "", "Sin jugar", "")));
    const st = STATE[g.state];
    const chips = (g.running ? '<span class="chip live">En marcha</span>' : "") + (st ? `<span class="chip ${st.cls}" title="${esc(st.tip)}">${ic("alert")}${st.long}</span>` : g.installed ? "" : `<span class="chip off">No instalado</span>`) + (g.type === "demo" ? '<span class="chip">Demo</span>' : "");
    const line = [fmtHours(g.minutes), g.lastPlayed ? "última vez " + ago(g.lastPlayed) : "", g.minutes2w ? fmtHours(g.minutes2w) + " estas 2 semanas" : ""].filter(Boolean).join(" · ") || "Todavía no se ha jugado en este PC";
    const tags = (g.tags || []).map((t) => "#" + esc(t)).join(" "), cols = g.collections || [];
    box.innerHTML = `
      <div class="g-hero" style="background-image:url('/img/app/${g.appid}/hero'),url('/img/app/${g.appid}/header')"><div class="logo" style="background-image:url('/img/app/${g.appid}/logo')"></div></div>
      <div class="g-head">
        <h2>${esc(g.name)}</h2>
        <p class="g-line">${esc(line)}</p>
        ${chips ? `<div class="d-chips">${chips}</div>` : ""}
        <div class="g-play"><button class="btn go" data-act="play">${ic("play")}${playLabel}</button><button class="ibtn" data-act="game-menu" title="Más opciones">${ic("more")}</button></div>
        ${g.workshop || g.mods ? `<button class="btn ghost sm wide" data-act="mods">${ic("puzzle")}Mods${g.mods ? " · " + nf0.format(g.mods) : ""}</button>` : ""}
      </div>
      <div class="d-sec">
        <div class="sec-h"><span class="label">${lib.length ? "Cuentas con este juego" : "Quién lo ha jugado"}</span></div>
        ${rows.length ? `<div class="plist">${rows.join("")}</div>${rows.length > 1 && !g.account ? `<div class="note tip">Marca la estrella de una cuenta para abrirlo siempre con ella.</div>` : ""}` : `<div class="note">Ninguna cuenta lo ha jugado todavía en este PC.</div>`}
      </div>
      ${fold("g-tags", "Etiquetas y colecciones", `<div class="tags">${(g.tags || []).map((t) => `<span class="chip tag">#${esc(t)}<button data-guntag="${esc(t)}" title="Quitar">${ic("x")}</button></span>`).join("")}<input class="tag-add" id="g-tag" maxlength="24" placeholder="+ etiqueta" spellcheck="false" title="Escribe y pulsa Intro: coop, pendiente, con-amigos…"><span class="tag-err" id="g-tag-err"></span><span class="saved" id="g-saved">${ic("check")} Guardado</span></div>
        ${cols.length ? `<div class="g-tags">${cols.map((c) => `<button class="chip coll" data-gcoll="${esc(c)}" title="Colección de tu biblioteca de Steam: ver sus juegos">${ic("layers")}${esc(c)}</button>`).join("")}</div>` : ""}`, { extra: tags || (cols.length ? esc(cols[0]) : "") })}
      ${g.installed || g.state === "away" ? fold("g-disk", "En el disco", `<div class="kv">${g.size ? `<span>Ocupa</span><b>${fmtBytes(g.size)}</b>` : ""}${g.updated ? `<span>Actualizado</span><b>${fmtDate(g.updated)}</b>` : ""}</div>
        ${g.dir || g.library ? `<div class="path"><span title="${esc(g.dir || g.library)}">&lrm;${esc(g.dir || g.library)}&lrm;</span>${g.installed ? `<button class="ibtn" data-act="folder" title="Abrir la carpeta">${ic("folder")}</button>` : ""}</div>` : ""}
        ${g.installed ? `<div class="sec-foot"><button class="btn ghost xs" data-act="verify">${ic("verify")}Verificar archivos</button><button class="btn ghost xs" data-act="uninstall">${ic("trash")}Desinstalar…</button></div>` : ""}`, { extra: g.size ? fmtBytes(g.size) : "" }) : ""}`;
  }

  const steamURL = (u, ok) => api.SteamURL("steam://" + u).then(() => { if (ok) toast(ok); }).catch((e) => toast(errText(e), "error"));
  function gameMenu(g, x, y) {
    showMenu([
      { head: g.name },
      S.accounts.filter((a) => a.steamId && !a.hidden).length > 1 ? { icon: "users", label: "Jugar con otra cuenta…", fn: () => playAsMenu(g, x, y) } : null,
      { icon: "link", label: "Crear acceso directo", fn: () => makeShortcut(() => api.GameShortcut(g.appid)) },
      "-",
      { icon: "open", label: "Ver en la biblioteca de Steam", fn: () => steamURL("nav/games/details/" + g.appid) },
      { icon: "store", label: "Página de la tienda", fn: () => rt.BrowserOpenURL("https://store.steampowered.com/app/" + g.appid) },
      "-",
      g.installed ? { icon: "folder", label: "Abrir la carpeta", fn: () => api.OpenFolder(g.dir).catch((e) => toast(errText(e), "error")) } : null,
      g.installed ? { icon: "verify", label: "Verificar archivos", fn: () => steamURL("validate/" + g.appid, "Steam está verificando los archivos") } : { icon: "download", label: "Instalar", fn: () => playGame(g) },
      g.installed ? { icon: "copy", label: "Copiar la ruta", fn: () => api.CopyText(g.dir).then(() => toast("Ruta copiada")).catch(fail) } : null,
      { icon: "id", label: "Copiar el número del juego (" + g.appid + ")", fn: () => api.CopyText(String(g.appid)).then(() => toast("Copiado")).catch(fail) },
      g.installed ? { icon: "trash", label: "Desinstalar…", danger: true, fn: () => steamURL("uninstall/" + g.appid, "Steam te preguntará si quieres desinstalarlo") } : null,
    ].filter(Boolean), x, y);
  }

  async function starAccount(g, key) {
    const was = g.account || "", to = was === key ? "" : key;
    const put = async (k) => {
      await api.SetGameAccount(g.appid, k);
      g.account = k; S.gamesRaw = "";
      renderGameDetail();
    };
    try { await put(to); toast(to ? `${g.name} se abrirá siempre con ${display(accByKey(to))}` : `${g.name} se abrirá con la cuenta que toque`); }
    catch (e) { toast(errText(e), "error"); }
  }

  // ---------- espacio ----------
  // qué ocupa cada disco y qué juegos grandes llevan meses sin abrirse. Aquí no se borra
  // nada: «Desinstalar» abre la pregunta de Steam de cada juego, uno detrás de otro.
  const SP = { sel: new Set(), run: null };
  const HALF_YEAR = 182 * 86400, BIG = 5 * 1024 ** 3;
  function spaceGames() {
    const old = Date.now() / 1000 - HALF_YEAR;
    return S.games.games.filter((g) => g.installed && g.size >= BIG && !g.running && g.lastPlayed < old && (g.lastPlayed || !g.updated || g.updated < old)).sort((x, y) => y.size - x.size);
  }
  function openSpace() {
    SP.sel.clear(); SP.run = null;
    drawSpace();
    $("#m-space").hidden = false;
  }
  function drawSpace() {
    const box = $("#sp-body"), go = $("#sp-go"), sum = $("#sp-sum");
    if (SP.run) {
      const g = gameById(SP.run.ids[SP.run.i]), n = SP.run.ids.length;
      box.innerHTML = `<div class="sp-run"><p class="mtext">Steam te está preguntando si quieres desinstalar <b>${esc(g ? g.name : "")}</b>. Contesta en su ventana y vuelve aquí.</p><div class="hint">${SP.run.i + 1} de ${n}</div></div>`;
      sum.textContent = "";
      go.disabled = go.hidden = false;
      go.textContent = SP.run.i + 1 < n ? "Ya está: el siguiente" : "Terminar";
      return;
    }
    const libs = S.games.libraries.filter((l) => l.total > 0), list = spaceGames();
    go.hidden = !list.length; // sin nada que elegir, el botón sobra
    // dos carpetas del mismo disco son un solo disco
    const disks = new Map();
    for (const l of libs) {
      const k = (l.path.match(/^[a-z]:/i) || [l.path])[0].toUpperCase(), d = disks.get(k) || { k, free: l.free, total: l.total, size: 0, games: 0 };
      d.size += l.size; d.games += l.games;
      disks.set(k, d);
    }
    const top = box.scrollTop;
    box.innerHTML = [...disks.values()].map((d) => {
      const used = Math.max(0, d.total - d.free), st = Math.min(d.size, used), pc = (v) => (100 * v / d.total).toFixed(1) + "%";
      return `<div class="sp-disk"><div class="sp-h"><b>Disco ${esc(d.k)}</b><span><b>${fmtBytes(d.free)}</b> libres de ${fmtBytes(d.total)}</span></div><div class="sp-bar"><i class="st" style="width:${pc(st)}"></i><i class="ot" style="width:${pc(used - st)}"></i></div><div class="hint"><i class="k st"></i>${plural(d.games, "juego", "juegos")} de Steam: ${fmtBytes(d.size)}<i class="k ot"></i>Lo demás: ${fmtBytes(used - st)}</div></div>`;
    }).join("") + `<div class="sec-h" style="margin-top:18px"><span class="label">Grandes y sin jugar desde hace 6 meses</span></div>` +
      (list.length ? `<div class="sp-list">${list.map((g) => `<label class="sp-item"><input type="checkbox" data-sp="${g.appid}"${SP.sel.has(g.appid) ? " checked" : ""}>${thumbHTML(g)}<div style="min-width:0"><div class="gn">${esc(g.name)}</div><div class="gs">${g.lastPlayed ? "Última vez " + ago(g.lastPlayed) : "Sin jugar en este PC"}</div></div><b>${fmtBytes(g.size)}</b></label>`).join("")}</div>`
        : `<div class="note">Ninguno: todo lo que ocupa más de ${fmtBytes(BIG)} lo has abierto hace poco.</div>`);
    box.scrollTop = top;
    const win = [...SP.sel].reduce((s, id) => s + ((gameById(id) || {}).size || 0), 0);
    sum.textContent = SP.sel.size ? `Ganarías ${fmtBytes(win)}` : "";
    go.disabled = !SP.sel.size;
    go.textContent = SP.sel.size ? `Desinstalar ${SP.sel.size}…` : "Desinstalar";
  }
  async function spaceNext() {
    if (SP.run) SP.run.i++; else SP.run = { ids: [...SP.sel], i: 0 };
    if (SP.run.i >= SP.run.ids.length) {
      SP.run = null; SP.sel.clear();
      await ensureGames(true);
      drawSpace();
      return;
    }
    drawSpace();
    api.SteamURL("steam://uninstall/" + SP.run.ids[SP.run.i]).catch((e) => { SP.run = null; drawSpace(); toast(errText(e), "error"); });
  }
  $("#game-space").addEventListener("click", openSpace);
  $("#sp-go").addEventListener("click", spaceNext);
  $("#sp-body").addEventListener("change", (e) => {
    const id = +e.target.dataset.sp;
    if (!id) return;
    if (e.target.checked) SP.sel.add(id); else SP.sel.delete(id);
    drawSpace();
    const i = $(`[data-sp="${id}"]`);
    if (i) i.focus();
  });

  function playAsMenu(g, x, y) {
    const accs = S.accounts.filter((a) => a.steamId && !a.hidden);
    // primero las que lo han jugado, luego las que lo tienen
    const rank = (a) => hasPlayed(g, a.steamId) ? 2 : inLib(g, a.steamId) ? 1 : 0;
    accs.sort((p, q) => (rank(q) - rank(p)) || (q.lastUsed - p.lastUsed));
    showMenu([{ head: "Jugar con…" }, ...accs.map((a) => ({
      html: `${avatarHTML(a, "sm", false)}<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(display(a))}</span>${a.active ? '<span class="chip live">En uso</span>' : hasPlayed(g, a.steamId) ? `<span class="chip">${esc(fmtHours((g.players.find((p) => p.steamId === a.steamId) || {}).minutes) || "jugado")}</span>` : inLib(g, a.steamId) ? '<span class="chip">Lo tiene</span>' : ""}`,
      fn: () => playGame(g, a),
    }))], x, y);
  }

  // ---------- mods del Workshop ----------
  const MS = {
    home: true, // portada con los juegos
    app: store.get("modApp", 0), tab: store.get("modTab", "subs"), q: "",
    list: null, loading: false, loadTok: 0,
    sel: null, selMod: null, trail: [], // sel: { kind: "mod" | "preset", id }; trail: de qué fichas se viene, para volver
    checked: new Set(), pchecked: new Set(),
    presets: null, info: new Map(), pmods: new Map(),
    search: { q: "", sort: store.get("modSort", "trend"), days: store.get("modDays", 7), userSort: false, tags: [], exclude: [], hideMine: false, mods: [], was: [], cursor: "", total: 0, loading: false, done: false, err: "", app: 0 },
    f: { state: "all", wtags: [], mytags: [], size: "", upd: "", rating: "", sort: store.get("modListSort", "name"), hsort: "removed" }, // filtros de la lista (los que tuve antes van con su propio orden)
    h: { filter: "mods", tags: [], sort: store.get("modHomeSort", "recent") }, // filtros de la portada
    p: { kind: "", from: "", tags: [], sort: store.get("modPresetSort", "recent") }, // filtros de los presets
    fopen: false, allTags: new Set(), // panel de filtros abierto, grupos con todas sus etiquetas
    connect: new Set(), busy: false,
    queue: [], pend: new Set(), // cambios de mods que esperan su turno, y los mods que se están cambiando
    searchTok: 0, // la última búsqueda pedida: lo que llegue de otra anterior no cuenta
    link: { appid: 0, on: false }, // conexión con Steam abierta ahora mismo (solo dura lo que tarda cada cosa)
    view: store.get("modView", "list"), // list, details o grid
    picked: new Map(), pickOpen: false, pickQ: "", // lo elegido con las casillas (se guarda aunque cambie la búsqueda)
    shown: [], homeSel: 0, // los mods que salen en la lista, en orden, y el juego marcado en la portada
    gone: new Set(), // mods que otros necesitan y ya no existen
    okNeeds: store.get("modNeedsOk", {}), seen: store.get("modChgSeen", {}), chgOpen: false, // avisos que ya se han quitado
  };

  // juegos de la pestaña: los que tienen Workshop o mods en este PC, y los de
  // presets que te han pasado aunque no tengas el juego
  let mgLast = {};
  function modGames() {
    const gs = S.games && S.games.games, ps = MS.presets || [];
    if (mgLast.list && mgLast.gs === gs && mgLast.ps === ps && mgLast.n === ps.length) return mgLast.list;
    const list = (gs || []).filter((g) => g.workshop || g.mods), have = new Set(list.map((g) => g.appid));
    for (const p of ps) {
      if (have.has(p.appid)) continue;
      have.add(p.appid);
      list.push({ appid: p.appid, name: p.game || ("Juego " + p.appid), mods: 0, workshop: true, players: [], tags: [], collections: [], notOwned: true });
    }
    list.sort((x, y) => ((y.mods || 0) - (x.mods || 0)) || ((y.lastPlayed || 0) - (x.lastPlayed || 0)) || x.name.localeCompare(y.name, "es"));
    mgLast = { gs, ps: MS.presets || ps, n: ps.length, list };
    return list;
  }
  const modGame = () => modGames().find((g) => g.appid === MS.app);
  const wantLive = (app) => !S.settings.workshopManual || MS.connect.has(app);
  let idx = {}; // número -> mod, para no recorrer las listas cada vez
  function modById(id) {
    const l = MS.list, f = MS.search.mods;
    if (idx.l !== l || idx.f !== f) {
      idx = { l, f, map: new Map() };
      for (const m of [...f, ...((l && l.history) || []), ...((l && l.mods) || [])]) idx.map.set(m.id, m);
    }
    return idx.map.get(id) || (MS.selMod && MS.selMod.id === id ? MS.selMod : null) || MS.pmods.get(id) || MS.picked.get(id) || null;
  }
  // elegir o soltar un mod con su casilla (se guarda una copia por si deja de verse)
  function pick(id, on) {
    if (on) { MS.checked.add(id); const m = modById(id); if (m) MS.picked.set(id, m); }
    else { MS.checked.delete(id); MS.picked.delete(id); }
  }
  function clearPicks() { MS.checked.clear(); MS.picked.clear(); MS.pickOpen = false; }
  const subscribedIds = () => MS.list ? MS.list.mods.filter((m) => m.subscribed).map((m) => m.id) : [];
  const presetsOf = (app) => (MS.presets || []).filter((p) => p.appid === app);
  const gamePresets = () => presetsOf(MS.app);
  const presetById = (id) => (MS.presets || []).find((p) => p.id === id);
  const spinnerBox = (t) => `<div class="empty"><div class="spinner"></div><b>${esc(t)}</b></div>`;
  const fail = (e) => toast(errText(e), "error");
  const notOwnedErr = (msg) => /no tiene este juego/i.test(String(msg || ""));
  const gameOpenErr = (msg) => /^Tienes .+ abierto: ciérralo/i.test(String(msg || ""));

  // cuentas tuyas (que no son la abierta) que tienen el juego
  function ownersOf(appid) {
    const g = gameById(appid);
    if (!g) return [];
    const act = activeAcc();
    return S.accounts.filter((a) => a.steamId && !a.hidden && (!act || a.key !== act.key) && hasGame(g, a.steamId))
      .sort((x, y) => (hasPlayed(g, y.steamId) - hasPlayed(g, x.steamId)) || ((y.lastUsed || 0) - (x.lastUsed || 0)));
  }

  async function ensureMods() {
    await ensureGames();
    if (!MS.presets) await loadPresets(true);
    if (MS.home) { renderMods(); return; }
    const games = modGames();
    if (!games.some((g) => g.appid === MS.app)) { MS.home = true; renderMods(); return; }
    if (!MS.list || MS.list.appid !== MS.app) loadMods();
    else renderMods();
  }
  async function loadPresets(quiet) {
    try { MS.presets = (await api.Presets()) || []; MS.presetsErr = ""; } catch (e) { MS.presetsErr = MS.presets && MS.presets.length ? "" : errText(e); MS.presets = MS.presets || []; }
    if (!quiet) renderMods();
  }
  let modsRead = null; // la lectura en marcha, para quien tenga que esperarla
  function loadMods(opts) {
    const p = readMods(opts).finally(() => { if (modsRead === p) modsRead = null; });
    return modsRead = p;
  }
  async function readMods(opts = {}) {
    const app = MS.app;
    if (!app) return;
    const tok = ++MS.loadTok;
    MS.loading = true;
    if (!MS.list || MS.list.appid !== app) { MS.list = null; clearPicks(); }
    renderMods();
    const g = modGame();
    if (g && g.notOwned) {
      MS.list = { appid: app, mods: [], history: [], live: false, liveError: "", account: "", diskSize: 0, notOwned: true, noGame: true };
      MS.loading = false;
      renderMods();
      return;
    }
    const live = opts.live !== undefined ? opts.live : wantLive(app);
    try {
      // lo que hay en el PC sale al momento; preguntar a Steam tarda un poco más
      if (live && (!MS.list || MS.list.appid !== app)) {
        const quick = await api.Mods(app, false).catch(() => null);
        if (tok !== MS.loadTok) return;
        if (quick) { MS.list = { ...quick, liveError: "", connecting: true }; renderMods(); }
      }
      const l = await api.Mods(app, live);
      if (tok !== MS.loadTok) return;
      MS.list = l;
    } catch (e) {
      if (tok === MS.loadTok) MS.list = { appid: app, mods: [], history: [], live: false, liveError: errText(e), account: "", diskSize: 0 };
    } finally {
      if (tok === MS.loadTok) MS.loading = false;
    }
    if (tok === MS.loadTok) renderMods();
  }

  // entra en los mods de un juego (desde la portada o desde Juegos)
  function openModGame(appid, tab) {
    const changed = MS.app !== appid;
    if (changed || MS.home) MS.fopen = false;
    MS.home = false;
    MS.app = appid;
    store.set("modApp", appid);
    if (changed) {
      MS.sel = null; MS.selMod = null; MS.trail = []; clearPicks(); MS.pchecked.clear(); MS.list = null; MS.chgOpen = false; MS.f.hsort = "removed";
      MS.f = { ...MS.f, state: "all", wtags: [], mytags: [], size: "", upd: "", rating: "" };
      MS.p = { ...MS.p, kind: "", from: "", tags: [] };
      MS.searchTok++;
      Object.assign(MS.search, { q: "", tags: [], exclude: [], hideMine: false, mods: [], was: [], cursor: "", total: 0, loading: false, done: false, err: "", app: 0 });
    }
    clearModQ();
    if (tab) { MS.tab = tab; store.set("modTab", tab); }
    showSearchQ();
    if (S.view !== "mods") setView("mods"); else ensureMods();
    if (MS.tab === "search" && MS.search.app !== MS.app) runSearch();
  }
  function goModHome() {
    MS.home = true;
    MS.fopen = false;
    MS.sel = null; MS.trail = [];
    MS.homeSel = MS.app;
    clearModQ();
    renderMods();
  }
  function clearModQ() {
    MS.q = "";
    const inp = $("#mod-q");
    inp.value = ""; inp.parentElement.classList.remove("has");
  }

  // al volver a la búsqueda, la caja dice lo que se buscó: así va a juego con los resultados
  function showSearchQ() {
    if (MS.tab !== "search" || MS.search.app !== MS.app || !MS.search.q) return;
    const inp = $("#mod-q");
    MS.q = inp.value = MS.search.q;
    inp.parentElement.classList.add("has");
  }

  function setModTab(t) {
    MS.tab = t;
    MS.fopen = false;
    store.set("modTab", t);
    clearModQ();
    showSearchQ();
    if (t === "presets" && MS.sel && MS.sel.kind !== "preset") MS.sel = null;
    if (t !== "presets" && MS.sel && MS.sel.kind === "preset") MS.sel = null;
    MS.trail = [];
    renderMods();
    if (t === "search" && MS.search.app !== MS.app) runSearch();
  }

  function renderMods() {
    if (S.view !== "mods") return;
    renderModTop();
    renderModBar();
    renderModList();
    renderModDetail();
  }

  // ---------- barra de arriba ----------
  function renderModTop() {
    const home = MS.home;
    $("#mod-back").hidden = home;
    $("#mod-game").hidden = home;
    $("#mod-tab").hidden = home;
    $("#mod-home-title").hidden = !home;
    const games = modGames();
    if (!home) {
      setHTML($("#mod-game"), games.map((g) => `<option value="${g.appid}"${g.appid === MS.app ? " selected" : ""}>${esc(g.name)}${g.mods ? " · " + g.mods : ""}${g.notOwned ? " (no lo tienes)" : ""}</option>`).join(""));
      $$("#mod-tab button").forEach((b) => b.classList.toggle("on", b.dataset.v === MS.tab));
      $("#mod-n-subs").textContent = MS.list && !MS.list.noGame ? nf0.format(subscribedIds().length) : "";
      $("#mod-n-presets").textContent = gamePresets().filter((p) => !p.auto).length || "";
    }
    $("#mod-q").placeholder = home ? "Buscar entre tus juegos" : MS.tab === "search" ? "Buscar en el Workshop y pulsar Intro" : MS.tab === "presets" ? "Buscar un preset" : "Buscar un mod";
    $("#mod-q").title = home || MS.tab === "search" ? "" : MS.tab === "presets" ? "Por nombre, quién te lo pasó, etiqueta o notas" : "Por nombre, autor o etiqueta (#etiqueta)";
    $("#mod-search").parentElement.hidden = home && games.length <= MANY && !MS.q && document.activeElement !== $("#mod-q");
    // estado de Steam, corto: la cuenta ya sale arriba, en la barra de título
    const lv = $("#mod-live"), l = MS.list;
    let h = "";
    if (!home && MS.app && l && !l.noGame) {
      if (l.connecting) h = `<span class="livep" title="Conectando con Steam…"><span class="spinner xs"></span>Conectando…</span>`;
      else if (MS.link.on && MS.link.appid === MS.app) h = `<span class="livep" title="Hablando con Steam ahora mismo (mientras, tus amigos te ven «jugando» a este juego). Se desconecta solo en cuanto termina."><i class="dot ok pulse"></i>Conectado</span>`;
      else if (!l.live && l.gameOpen) {
        h = S.steam.runningApp === l.gameOpen
          ? `<span class="livep warn" data-mact="connect" title="${esc(l.liveError)}. Pulsa para volver a mirar.">${ic("game")}Juego abierto</span>`
          : `<span class="livep off" data-mact="connect" title="Ya está cerrado: pulsa para leer tus suscripciones de Steam">${ic("refresh")}Leer de Steam</span>`;
      } else if (l.live) {
        const a = S.accounts.find((x) => x.steamId === l.account);
        h = `<span class="livep off" data-mact="connect" title="Suscripciones leídas de Steam${a ? " con " + esc(display(a)) : ""}: los cambios se hacen con esa cuenta. TurboGAMES solo se conecta un momento para leer o cambiar tus mods y se desconecta solo, así puedes abrir el juego cuando quieras. Pulsa para volver a leerlas.">${MS.loading ? '<span class="spinner xs"></span>' : ic("check")}Al día</span>`;
      } else if (l.liveError) {
        const own = notOwnedErr(l.liveError) ? ownersOf(MS.app)[0] : null;
        h = own
          ? `<span class="livep warn" data-mact="switch-owner" title="La cuenta abierta en Steam no tiene este juego; ${esc(display(own))} sí. Pulsa para cambiar.">${ic("login")}Cambiar de cuenta</span>`
          : `<span class="livep warn" data-mact="connect" title="${esc(l.liveError)}. Pulsa para volver a intentarlo.">${ic("alert")}Sin conexión</span>`;
      } else h = `<span class="livep off" data-mact="connect" title="Conectar con Steam para ver todas tus suscripciones (aunque el juego no esté instalado) y poder cambiarlas">${ic("plug")}Conectar</span>`;
    }
    setHTML(lv, h);
    lv.hidden = !h;
  }

  // ---------- portada: los juegos con mods ----------
  function homeGames() {
    const q = norm(MS.q.trim());
    const h = MS.h;
    let list = modGames().filter((g) => {
      if (h.filter === "mods" && !g.mods && !presetsOf(g.appid).length) return false;
      if (h.filter === "presets" && !presetsOf(g.appid).length) return false;
      if (h.filter === "installed" && !g.installed) return false;
      for (const t of h.tags) {
        if (t.startsWith("t:") && !(g.tags || []).some((x) => x.toLowerCase() === t.slice(2).toLowerCase())) return false;
        if (t.startsWith("c:") && !(g.collections || []).includes(t.slice(2))) return false;
      }
      const hay = norm([g.name, ...(g.tags || []), ...(g.collections || []), g.appid].join(" "));
      return !q || q.split(/\s+/).every((w) => hay.includes(w.replace(/^#/, "")));
    });
    const by = {
      recent: (x, y) => ((y.lastPlayed || 0) - (x.lastPlayed || 0)),
      mods: (x, y) => ((y.mods || 0) - (x.mods || 0)),
      size: (x, y) => ((y.modsSize || 0) - (x.modsSize || 0)),
      hours: (x, y) => ((y.minutes || 0) - (x.minutes || 0)),
      name: () => 0,
    }[h.sort] || (() => 0);
    return list.sort((x, y) => by(x, y) || x.name.localeCompare(y.name, "es", { sensitivity: "base" }));
  }

  function renderHomeList(box) {
    if (!S.games) { box.innerHTML = S.gamesErr ? gamesErrHTML() : spinnerBox("Leyendo tu biblioteca…"); return; }
    const list = homeGames();
    if (!modGames().length) {
      box.innerHTML = `<div class="empty">${ic("puzzle")}<b>Ningún juego con Workshop</b><p>Aquí salen los juegos de tu biblioteca que tienen mods en el Workshop de Steam. También puedes pegar una lista de mods que te hayan pasado.</p><div class="row-btns"><button class="btn primary sm" data-mact="paste">${ic("paste")}Pegar una lista</button></div></div>`;
      return;
    }
    // los que tienen Workshop y aún están sin mods se enseñan aparte, cuando se piden
    const rest = MS.h.filter === "mods" && !MS.h.tags.length ? modGames().filter((g) => !g.mods && !presetsOf(g.appid).length && (!MS.q.trim() || norm(g.name).includes(norm(MS.q.trim())))) : [];
    if (!list.length && !rest.length) { box.innerHTML = `<div class="empty">${ic("search")}<b>Ningún juego coincide</b><p>Prueba con otro nombre o quita los filtros.</p><div class="row-btns"><button class="btn ghost sm" data-mact="clear-filters">Ver todos</button></div></div>`; return; }
    const card = (g) => {
      const np = presetsOf(g.appid).filter((p) => !p.auto).length;
      const badges = (g.mods ? `<span>${plural(g.mods, "mod", "mods")}</span>` : "") + (np ? `<span>${plural(np, "preset", "presets")}</span>` : "") + (g.notOwned ? `<span class="st-update">No lo tienes</span>` : "");
      const meta = [g.modsSize ? fmtBytes(g.modsSize) + " en mods" : "", !g.mods && !np ? "Sin mods" : "", g.lastPlayed ? ago(g.lastPlayed) : ""].filter(Boolean).join(" · ");
      return `<div class="game seen${g.installed || g.notOwned ? "" : " notinst"}${g.appid === MS.homeSel ? " sel" : ""}" data-mgame="${g.appid}" title="Ver sus mods">
        <div class="cover"><div class="ph"><span>${esc(g.name)}</span></div><img loading="lazy" decoding="async" alt="" draggable="false" src="/img/app/${g.appid}/cover" onload="this.parentElement.classList.add('loaded')" onerror="this.parentElement.classList.add('noimg');this.remove()"><div class="shade"></div><div class="badges">${badges}</div></div>
        <div class="gname" title="${esc(g.name)}">${esc(g.name)}</div><div class="gmeta">${g.installed ? "<i></i>" : ""}<span>${esc(meta || (g.installed ? "Instalado" : "Sin instalar"))}</span></div></div>`;
    };
    const open = MS.homeAll || !list.length || !!MS.q.trim();
    setHTML(box, (list.length ? `<div class="game-grid">${list.map(card).join("")}</div>` : "") +
      (!rest.length ? "" : open ? (list.length ? `<div class="mgroup"><span class="label">Sin mods todavía</span><span class="mini fstat">${rest.length}</span><span class="line"></span></div>` : "") + `<div class="game-grid">${rest.slice(0, 120).map(card).join("")}</div>${rest.length > 120 ? `<div class="note">Hay ${rest.length - 120} más: búscalos por su nombre.</div>` : ""}`
        : `<div class="more-row"><button class="btn ghost sm" data-mact="home-all">Ver ${rest.length === 1 ? "otro juego" : `otros ${rest.length} juegos`} con Workshop</button></div>`));
  }
  function renderHomeDetail(box) {
    const all = modGames();
    const mods = all.reduce((s, g) => s + (g.mods || 0), 0), size = all.reduce((s, g) => s + (g.modsSize || 0), 0);
    const ps = (MS.presets || []).filter((p) => !p.auto);
    const recent = [...ps].sort((a, b) => b.updated - a.updated).slice(0, 6);
    setHTML(box, `<div class="d-title" style="padding-top:20px"><h2>Tus mods</h2><div class="by">${mods ? `${plural(mods, "mod", "mods")}${size ? " · " + fmtBytes(size) : ""}. ` : ""}Elige un juego para ver los suyos.</div></div>
      ${recent.length ? `<div class="d-sec"><div class="sec-h"><span class="label">Tus últimos presets</span></div>${recent.map((p) => `<div class="ritem" data-home-preset="${esc(p.id)}"><div class="mthumb" style="background-image:url('/img/app/${p.appid}/header');background-size:cover;background-position:center"></div><div style="min-width:0"><div class="rn">${esc(p.name)}</div><div class="rs">${esc(p.game || "")} · ${plural(p.mods.length, "mod", "mods")}${p.from ? " · de " + esc(p.from) : ""}</div></div><span></span></div>`).join("")}</div>` : ""}
      <div class="d-sec"><div class="sec-h"><span class="label">¿Te han pasado una lista de mods?</span></div><div class="g-tags"><button class="btn ghost sm" data-mact="paste">${ic("paste")}Pegarla</button><button class="btn ghost sm" data-mact="import">${ic("file")}Abrir un archivo…</button></div><div class="note" style="margin-top:6px">Se guarda como un preset: una lista que pones de golpe, con un clic. También puedes soltar el archivo encima de la ventana.</div></div>`);
  }

  // ---------- filtros ----------
  const MSTATES = [["all", "Todos"], ["subs", "Suscritos"], ["installed", "En el disco"], ["notdl", "Sin bajar"], ["update", "Por actualizar"], ["downloading", "Bajando o en cola"], ["nosub", "Sin suscripción"], ["missing", "Ya no existen"], ["history", "Los que tuve antes"]];
  const MSIZES = [["", "Cualquiera"], ["s", "Menos de 100 MB"], ["m", "De 100 MB a 1 GB"], ["l", "Más de 1 GB"]];
  const MUPDS = [["", "Cuando sea"], ["1m", "Último mes"], ["6m", "Últimos 6 meses"], ["1y", "Último año"], ["old", "Hace más de un año"]];
  const MRATES = [["", "Cualquiera"], ["90", "90 % o más"], ["75", "75 % o más"], ["50", "50 % o más"], ["nov", "Sin votos"]];
  const SSORTS = [["relevance", "Más parecidos"], ["trend", "Populares"], ["votes", "Mejor valorados"], ["subs", "Más suscriptores"], ["recent", "Más nuevos"], ["updated", "Actualizados"]];
  const SPERIODS = [[1, "de hoy"], [7, "de esta semana"], [30, "de este mes"], [90, "de 3 meses"], [180, "de 6 meses"], [365, "del año"]];
  const LSORTS = [["name", "Nombre"], ["size", "Más grandes"], ["updated", "Actualizados hace poco"], ["votes", "Mejor valorados"], ["subs", "Más suscriptores"], ["since", "Suscritos hace poco"]];
  const XSORTS = [["removed", "Quitados hace poco"], ["name", "Nombre"], ["size", "Más grandes"]]; // los que tuve antes
  const HSORTS = [["recent", "Jugados hace poco"], ["mods", "Más mods"], ["size", "Más espacio en mods"], ["hours", "Más horas"], ["name", "Nombre"]];
  const PSORTS = [["recent", "Más recientes"], ["name", "Nombre"], ["mods", "Más mods"], ["have", "Los que más tengo"]];
  const lbl = (list, v) => (list.find((x) => String(x[0]) === String(v)) || [v, v])[1];

  function stateMatch(m, st) {
    switch (st) {
      case "subs": return m.subscribed;
      case "installed": return m.installed;
      case "notdl": return m.subscribed && !m.installed && !m.downloading && !m.pending;
      case "update": return m.needsUpdate;
      case "downloading": return m.downloading || m.pending;
      case "nosub": return !m.subscribed;
      case "missing": return m.missing;
    }
    return true;
  }
  const mhay = new WeakMap(); // mod -> [todo, etiquetas] ya preparado para buscar (se olvida cuando llegan datos nuevos)
  function modHay(m) {
    let h = mhay.get(m);
    if (!h) { const t = [...(m.tags || []), ...(m.myTags || [])].join(" "); mhay.set(m, h = [norm([m.title, m.author, t, m.id].join(" ")), norm(t)]); }
    return h;
  }
  const modMatch = (m, q) => !q || q.split(/\s+/).every((w) => w.startsWith("#") ? modHay(m)[1].includes(w.slice(1)) : modHay(m)[0].includes(w));
  const modSize = (m) => m.diskSize || m.size || 0;
  const score = (m) => { const t = (m.votesUp || 0) + (m.votesDown || 0); return t ? m.votesUp / t : -1; };
  function sizeOk(m, v) { const s = modSize(m); return !v || (v === "s" ? s < 100e6 : v === "m" ? s >= 100e6 && s < 1e9 : s >= 1e9); }
  function updOk(m, v) {
    if (!v) return true;
    const age = Date.now() / 1000 - (m.updated || 0);
    return v === "old" ? age > 365 * 86400 : age <= ({ "1m": 30, "6m": 182, "1y": 365 }[v]) * 86400;
  }
  function rateOk(m, v) { if (!v) return true; const s = score(m); return v === "nov" ? s < 0 : s >= +v / 100; }

  function sourceMods() {
    if (!MS.list) return [];
    return MS.f.state === "history" ? (MS.list.history || []) : MS.list.mods;
  }
  // los mods que se ven ahora en la lista (con todos los filtros)
  let visKeep = null; // al escribir, la lista y su recuento salen de la misma cuenta
  function visibleMods() {
    if (visKeep) return visKeep;
    if (MS.tab === "search") return MS.search.hideMine ? MS.search.mods.filter((m) => !m.subscribed) : MS.search.mods;
    const q = norm(MS.q.trim()), f = MS.f;
    const list = sourceMods().filter((m) => (f.state === "history" || stateMatch(m, f.state))
      && f.wtags.every((t) => (m.tags || []).includes(t)) && f.mytags.every((t) => (m.myTags || []).includes(t))
      && sizeOk(m, f.size) && updOk(m, f.upd) && rateOk(m, f.rating) && modMatch(m, q));
    const by = {
      size: (x, y) => modSize(y) - modSize(x),
      updated: (x, y) => ((y.updated || 0) - (x.updated || 0)),
      votes: (x, y) => (score(y) - score(x)) || ((y.votesUp || 0) - (x.votesUp || 0)),
      subs: (x, y) => ((y.subscriptions || 0) - (x.subscriptions || 0)),
      // de los que ya estaban la primera vez que se miró solo se sabe cuándo se bajaron
      since: (x, y) => ((y.since || 0) - (x.since || 0)) || ((y.added || 0) - (x.added || 0)),
      removed: (x, y) => ((y.removed || 0) - (x.removed || 0)),
    }[f.state === "history" ? f.hsort : f.sort] || (() => 0);
    return list.sort((x, y) => by(x, y) || byTitle.compare(x.title, y.title));
  }
  const byTitle = new Intl.Collator("es", { sensitivity: "base" });
  function tagCounts(mods, key) {
    const c = new Map();
    for (const m of mods) for (const t of m[key] || []) c.set(t, (c.get(t) || 0) + 1);
    return [...c.entries()].sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0], "es"));
  }

  // filtros puestos ahora, como fichas que se quitan con la X: [etiqueta, clave para quitarla]
  function activeFilters() {
    const out = [];
    if (MS.home) {
      if (MS.h.filter !== "mods") out.push([lbl([["presets", "Con presets"], ["installed", "Instalados"], ["all", "Todos con Workshop"]], MS.h.filter), "h.filter"]);
      for (const t of MS.h.tags) out.push([t.startsWith("t:") ? "#" + t.slice(2) : t.slice(2), "h.tags|" + t]);
      return out;
    }
    if (MS.tab === "subs") {
      const f = MS.f;
      if (f.state !== "all") out.push([lbl(MSTATES, f.state), "f.state"]);
      for (const t of f.wtags) out.push([t, "f.wtags|" + t]);
      for (const t of f.mytags) out.push(["#" + t, "f.mytags|" + t]);
      if (f.size) out.push([lbl(MSIZES, f.size), "f.size"]);
      if (f.upd) out.push(["Actualizado: " + lbl(MUPDS, f.upd).toLowerCase(), "f.upd"]);
      if (f.rating) out.push(["Votos: " + lbl(MRATES, f.rating), "f.rating"]);
    } else if (MS.tab === "presets") {
      const p = MS.p;
      if (p.kind) out.push([lbl([["mine", "Solo los míos"], ["received", "Los que me han pasado"], ["auto", "Copias automáticas"]], p.kind), "p.kind"]);
      if (p.from) out.push(["De " + p.from, "p.from"]);
      for (const t of p.tags) out.push(["#" + t, "p.tags|" + t]);
    } else {
      const s = MS.search;
      for (const t of s.tags) out.push([t, "s.tags|" + t]);
      for (const t of s.exclude) out.push(["Sin " + t, "s.exclude|" + t]);
      if (s.hideMine) out.push(["Sin los que ya tengo", "s.hideMine"]);
    }
    return out;
  }
  function removeFilter(key) {
    const i = key.indexOf("|"), k = i < 0 ? key : key.slice(0, i), v = i < 0 ? "" : key.slice(i + 1); // el valor puede llevar «|»
    const [obj, field] = k.split(".");
    const o = { h: MS.h, f: MS.f, p: MS.p, s: MS.search }[obj];
    if (!o) return;
    if (Array.isArray(o[field])) o[field] = o[field].filter((x) => x !== v);
    else o[field] = field === "filter" ? "mods" : field === "state" ? "all" : field === "hideMine" ? false : "";
    if (obj === "s" && field !== "hideMine") runSearch(); else { renderModBar(); renderModList(); }
  }
  function clearFilters() {
    if (MS.tab !== "search") clearModQ();
    if (MS.home) MS.h = { ...MS.h, filter: "mods", tags: [] };
    else if (MS.tab === "subs") MS.f = { ...MS.f, state: "all", wtags: [], mytags: [], size: "", upd: "", rating: "" };
    else if (MS.tab === "presets") MS.p = { ...MS.p, kind: "", from: "", tags: [] };
    else { const had = MS.search.tags.length || MS.search.exclude.length; Object.assign(MS.search, { tags: [], exclude: [], hideMine: false }); if (had) { runSearch(); return; } }
    renderModBar(); renderModList();
  }

  // un grupo de fichas del panel de filtros. multi: varias a la vez (todas
  // tienen que cumplirse)
  function chipGroup(title, key, opts, cur, multi, note) {
    const on = (v) => multi ? cur.includes(v) : String(cur) === String(v);
    return `<div class="fgroup"><div class="fg-h">${esc(title)}${note ? `<span>${esc(note)}</span>` : ""}</div><div class="fg-c">${opts.map(([v, l, n]) => `<button class="fchip${on(v) ? " on" : ""}" data-fk="${key}" data-fv="${esc(v)}">${esc(l)}${n != null ? `<small>${n}</small>` : ""}</button>`).join("")}</div></div>`;
  }
  function tagGroup(title, key, counts, cur, note, prefix) {
    if (!counts.length) return "";
    const all = MS.allTags.has(key);
    const shown = all ? counts : counts.slice(0, 12);
    const opts = shown.map(([t, n]) => [t, (prefix || "") + t, n]);
    // las elegidas siempre se ven aunque estén más abajo
    for (const t of cur) if (!shown.some(([x]) => x === t)) opts.unshift([t, (prefix || "") + t, null]);
    return chipGroup(title, key, opts, cur, true, note) .replace(/<\/div><\/div>$/, (counts.length > 12 ? `<button class="fchip more" data-mact="all-tags" data-k="${key}">${all ? "Ver menos" : `Ver todas (${counts.length})`}</button>` : "") + "</div></div>");
  }

  function renderFilterPanel(box) {
    let h = "";
    if (MS.home) {
      const all = modGames();
      const n = { mods: all.filter((g) => g.mods || presetsOf(g.appid).length).length, presets: all.filter((g) => presetsOf(g.appid).length).length, installed: all.filter((g) => g.installed).length, all: all.length };
      h += chipGroup("Mostrar", "h.filter", [["mods", "Con mods o presets", n.mods], ["presets", "Con presets", n.presets], ["installed", "Instalados", n.installed], ["all", "Todos con Workshop", n.all]], MS.h.filter, false);
      const tags = tagCounts(all, "tags").map(([t, c]) => ["t:" + t, "#" + t, c]);
      const cols = tagCounts(all, "collections").map(([t, c]) => ["c:" + t, t, c]);
      if (tags.length) h += chipGroup("Tus etiquetas", "h.tags", tags, MS.h.tags, true, "las pones en la ficha de cada juego");
      if (cols.length) h += chipGroup("Colecciones de Steam", "h.tags", cols, MS.h.tags, true);
    } else if (MS.tab === "subs") {
      const l = MS.list, f = MS.f, mods = l ? l.mods : [];
      const cnt = (st) => mods.filter((m) => stateMatch(m, st)).length;
      // los estados en los que no hay ninguno no se enseñan
      h += chipGroup("Estado", "f.state", MSTATES.map(([v, t]) => [v, t, v === "history" ? ((l && l.history) || []).length : cnt(v)]).filter(([v, , n]) => n || v === "all" || v === f.state), f.state, false);
      const src = sourceMods();
      h += tagGroup("Tus etiquetas", "f.mytags", tagCounts([...mods, ...((l && l.history) || [])], "myTags"), f.mytags, "", "#");
      h += tagGroup("Etiquetas del Workshop", "f.wtags", tagCounts(src, "tags"), f.wtags, "las que les puso su autor");
      h += fold("mf-more", "Tamaño, fecha y votos", `<div class="frow3">${chipGroup("Tamaño", "f.size", MSIZES, f.size, false)}${chipGroup("Actualizado", "f.upd", MUPDS, f.upd, false)}${chipGroup("Votos a favor", "f.rating", MRATES, f.rating, false)}</div>`, { extra: [f.size && lbl(MSIZES, f.size), f.upd && lbl(MUPDS, f.upd), f.rating && lbl(MRATES, f.rating)].filter(Boolean).map(esc).join(" · ") });
    } else if (MS.tab === "presets") {
      const ps = gamePresets(), p = MS.p;
      h += chipGroup("Cuáles", "p.kind", [["", "Todos", ps.length], ["mine", "Los míos", ps.filter((x) => !x.from && !x.auto).length], ["received", "Los que me han pasado", ps.filter((x) => x.from).length], ["auto", "Copias automáticas", ps.filter((x) => x.auto).length]], p.kind, false);
      const froms = tagCounts(ps.map((x) => ({ f: x.from ? [x.from] : [] })), "f");
      if (froms.length) h += chipGroup("Quién te lo pasó", "p.from", [["", "Cualquiera", null], ...froms.map(([t, c]) => [t, t, c])], p.from, false);
      const tags = tagCounts(ps, "tags");
      if (tags.length) h += tagGroup("Etiquetas", "p.tags", tags, p.tags, "", "#");
    } else {
      const s = MS.search;
      const known = tagCounts([...(s.loading && !s.mods.length ? s.was : s.mods), ...(MS.list ? MS.list.mods : [])], "tags");
      for (const t of [...s.tags, ...s.exclude]) if (!known.some(([x]) => x === t)) known.unshift([t, 0]);
      h += `<div class="fgroup"><div class="fg-h">Etiquetas del Workshop<span>pulsa una vez para pedirla, otra para quitar los que la tengan y otra para olvidarla</span></div><div class="fg-c">${known.slice(0, MS.allTags.has("s") ? 400 : 40).map(([t, n]) => { const inc = s.tags.includes(t), exc = s.exclude.includes(t); return `<button class="fchip${inc ? " on" : exc ? " ex" : ""}" data-fk="stag" data-fv="${esc(t)}" title="${inc ? "Solo los que la tienen" : exc ? "Sin los que la tienen" : "Pulsa para filtrar"}">${inc ? "+ " : exc ? "− " : ""}${esc(t)}${n ? `<small>${n}</small>` : ""}</button>`; }).join("")}${known.length > 40 ? `<button class="fchip more" data-mact="all-tags" data-k="s">${MS.allTags.has("s") ? "Ver menos" : `Ver todas (${known.length})`}</button>` : ""}<input class="tag-add" id="ms-tagin" maxlength="40" placeholder="+ otra etiqueta" spellcheck="false" title="Escribe una etiqueta del Workshop y pulsa Intro"></div></div>`;
      h += chipGroup("Mostrar", "s.hideMine", [["", "Todos"], ["1", "Sin los que ya tengo"]], s.hideMine ? "1" : "", false);
    }
    h += `<div class="fpanel-foot"><button class="btn ghost xs" data-mact="clear-filters"${activeFilters().length ? "" : " disabled"}>Quitar los filtros</button><button class="btn primary xs" data-mact="close-filters">Listo</button></div>`;
    setHTML(box, h);
  }

  function onFilterChip(key, v) {
    const [obj, field] = key.split(".");
    if (key === "stag") {
      const s = MS.search;
      if (s.tags.includes(v)) { s.tags = s.tags.filter((x) => x !== v); s.exclude.push(v); }
      else if (s.exclude.includes(v)) s.exclude = s.exclude.filter((x) => x !== v);
      else s.tags.push(v);
      runSearch();
      return;
    }
    const o = { h: MS.h, f: MS.f, p: MS.p, s: MS.search }[obj];
    if (Array.isArray(o[field])) o[field] = o[field].includes(v) ? o[field].filter((x) => x !== v) : [...o[field], v];
    else if (field === "hideMine") o.hideMine = v === "1";
    else o[field] = o[field] === v && field !== "state" && field !== "filter" && field !== "kind" ? "" : v;
    renderModBar(); renderModList();
  }

  // ---------- fila del buscador, panel, fichas y barra de elegidos ----------
  function renderModBar() {
    if (S.view !== "mods") return;
    const sel = (id, list, cur, title) => `<select class="fsel" id="${id}" title="${esc(title)}">${list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const sb = $("#mod-sortbox"), st = $("#mod-stat"), acts = $("#mod-actions");
    const l = MS.list;
    const st0 = (h) => setHTML(st, h);
    if (MS.home) {
      setHTML(sb, sel("mh-sort", HSORTS, MS.h.sort, "Orden"));
      const n = S.games ? homeGames().length : 0;
      st0(S.games ? plural(n, "juego", "juegos") : "");
      setHTML(acts, "");
    } else if (MS.tab === "subs") {
      const old = MS.f.state === "history";
      setHTML(sb, sel("mf-sort", old ? XSORTS : LSORTS, old ? MS.f.hsort : MS.f.sort, "Orden"));
      const vis = visibleMods(), src = sourceMods();
      st0(!l || l.noGame ? "" : (vis.length !== src.length ? `<b>${nf0.format(vis.length)}</b> de ${nf0.format(src.length)}` : plural(src.length, "mod", "mods") + (!old && l.diskSize ? " · " + fmtBytes(l.diskSize) : "")) + (l.pending ? ` · <span title="Steam va mandando los nombres y las imágenes poco a poco"><span class="spinner xs"></span>faltan datos de ${nf0.format(l.pending)}</span>` : ""));
      setHTML(acts, `<button class="ibtn" data-mact="subs-menu" title="Más opciones">${ic("more")}</button>`);
    } else if (MS.tab === "presets") {
      setHTML(sb, sel("mp-sort", PSORTS, MS.p.sort, "Orden"));
      const ps = filteredPresets(), autos = ps.filter((p) => p.auto).length;
      st0(MS.presets ? plural(ps.length - autos, "preset", "presets") + (autos ? " · " + plural(autos, "copia", "copias") : "") : "");
      const n = [...MS.pchecked].filter(presetById).length;
      setHTML(acts, (n ? `<button class="btn ghost sm" data-mact="puncheck">Ninguno</button><button class="btn go sm" data-mact="activate-checked"${n > 1 ? "" : " disabled"} title="${n > 1 ? "Suscribirte a los mods de todos y quitar los demás" : "Elige otro más para activarlos a la vez"}">${ic("layers")}${n > 1 ? `Activar los ${n} juntos` : "1 elegido"}</button>` : "") + `<button class="btn ${n ? "ghost" : "primary"} sm" data-mact="new-menu">${ic("plus")}Nuevo preset</button>`);
    } else {
      const s = MS.search;
      const sorts = SSORTS.filter(([v]) => v !== "relevance" || s.q);
      setHTML(sb, sel("ms-sort", sorts, s.sort, "Orden") + (s.sort === "trend" ? sel("ms-days", SPERIODS, s.days, "De qué periodo") : ""));
      st0(s.loading ? `<span class="spinner xs"></span>buscando…` : s.total ? plural(s.total, "mod", "mods") : "");
      setHTML(acts, `<button class="ibtn" data-mact="search-menu" title="Más opciones">${ic("more")}</button>`);
    }
    $("#mod-views-o").hidden = MS.home || MS.tab === "presets";
    $$("#mod-views button").forEach((b) => b.classList.toggle("on", b.dataset.v === MS.view));
    // filtros
    const af = activeFilters();
    const fb = $("#mod-fbtn");
    fb.classList.toggle("on", MS.fopen);
    fb.setAttribute("aria-expanded", MS.fopen);
    $("#mod-fcount").textContent = af.length || "";
    $("#mod-opts").hidden = !MS.fopen;
    const panel = $("#mod-filters");
    if (MS.fopen) keepField(panel, () => renderFilterPanel(panel));
    setHTML($("#mod-active"), af.length && !MS.fopen ? af.map(([t, k]) => `<span class="chip afil">${esc(t)}<button data-rmf="${esc(k)}" title="Quitar este filtro">${ic("x")}</button></span>`).join("") + `<button class="btn ghost xs" data-mact="clear-filters">Quitar todos</button>` : "");
    $("#mod-active").hidden = !af.length || MS.fopen;
    renderBulk();
  }

  // barra de abajo con lo que se puede hacer con los mods elegidos
  function renderBulk() { keepField($("#mod-bulk"), paintBulk); }
  function paintBulk() {
    const box = $("#mod-bulk");
    const ok = !MS.home && (MS.tab === "subs" || MS.tab === "search") && MS.checked.size > 0;
    box.hidden = !ok;
    if (!ok) return;
    const ids = [...MS.checked];
    const ms = ids.map(modById).filter(Boolean);
    const toSub = ms.filter((m) => !m.subscribed).length, toUnsub = ms.filter((m) => m.subscribed).length;
    const size = ms.reduce((s, m) => s + modSize(m), 0);
    box.innerHTML = (MS.pickOpen ? `<div class="picklist"><div class="pl-h"><div class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="pick-q" placeholder="Buscar entre los elegidos" spellcheck="false" autocomplete="off" value="${esc(MS.pickQ)}"></div><button class="ibtn" data-mact="pick-list" title="Cerrar la lista">${ic("x")}</button></div><div class="pl-items" id="pick-items">${pickItems()}</div></div>` : "") +
      `<button class="btn ghost sm pickbtn${MS.pickOpen ? " on" : ""}" data-mact="pick-list" title="Ver y repasar los elegidos"><b>${ids.length}</b> ${ids.length === 1 ? "elegido" : "elegidos"}${size ? " · " + fmtBytes(size) : ""}<svg viewBox="0 0 24 24"><path d="${MS.pickOpen ? "m6 9 6 6 6-6" : "m18 15-6-6-6 6"}"/></svg></button>
      ${toSub ? `<button class="btn go sm" data-mact="sub-checked">${ic("plus")}Suscribirse${toSub !== ids.length ? " a " + toSub : ""}</button>` : ""}
      ${toUnsub ? `<button class="btn ghost sm danger-txt" data-mact="unsub-checked">${ic("minus")}Quitar${toUnsub !== ids.length ? " " + toUnsub : ""}</button>` : ""}
      <button class="btn ghost sm" data-mact="to-preset">${ic("layers")}Añadir a un preset…</button>
      <input class="tag-add" id="mod-bulk-tag" maxlength="24" placeholder="+ etiqueta tuya" spellcheck="false" title="Escribe y pulsa Intro para ponérsela a todos los elegidos">
      ${ms.some((m) => (m.myTags || []).length) ? `<button class="btn ghost sm" data-mact="bulk-untag">Quitar etiqueta…</button>` : ""}
      <span class="grow"></span>
      <button class="btn ghost sm" data-mact="uncheck">Ninguno</button>`;
  }

  // la lista de elegidos (con su buscador)
  function pickItems() {
    const q = norm(MS.pickQ.trim());
    const list = [...MS.checked].map((id) => modById(id) || { id, title: "Mod " + id }).filter((m) => !q || norm(m.title + " " + (m.author || "")).includes(q));
    if (!list.length) return `<div class="note" style="padding:10px">${MS.checked.size ? "Ninguno coincide." : "No hay ninguno elegido."}</div>`;
    return list.map((m) => `<div class="pl-it">${thumbMod(m)}<div style="min-width:0"><div class="rn">${esc(m.title)}</div><div class="rs">${[m.subscribed ? "Suscrito" : "Sin suscripción", modSize(m) ? fmtBytes(modSize(m)) : ""].filter(Boolean).join(" · ")}</div></div><button class="ibtn" data-unpick="${m.id}" title="Quitarlo de los elegidos">${ic("x")}</button></div>`).join("");
  }

  function renderModList() {
    const box = $("#mod-list");
    if (S.view !== "mods") return;
    if (MS.home) { renderHomeList(box); return; }
    if (!S.games) { box.innerHTML = S.gamesErr ? gamesErrHTML() : spinnerBox("Leyendo tu biblioteca…"); return; }
    if (MS.tab === "subs") renderModSubs(box);
    else if (MS.tab === "presets") renderPresetList(box);
    else renderSearch(box);
  }

  function modChips(m, mode) {
    const out = [];
    const acc = m.subscribedBy && S.accounts.find((a) => a.steamId === m.subscribedBy);
    if (m.missing) out.push(`<span class="chip bad" title="Lo ha borrado su autor o lo ha hecho privado">Ya no existe</span>`);
    if (m.removed) out.push(`<span class="chip off" title="Quitado ${esc(fmtDate(m.removed))}">Quitado ${esc(ago(m.removed))}</span>`);
    else if (mode === "search") { if (m.subscribed) out.push(`<span class="chip token">${ic("check")}Suscrito</span>`); }
    else if (!m.subscribed && m.installed) {
      const other = m.subscribedBy && MS.list && m.subscribedBy !== MS.list.account;
      out.push(`<span class="chip off" title="Steam lo tiene en el disco pero la cuenta abierta no está suscrita">${other ? "De " + esc(acc ? display(acc) : "otra cuenta") : "Sin suscripción"}</span>`);
    } else if (m.subscribed && !m.installed && !m.downloading && !m.pending) out.push(`<span class="chip ask" title="Steam lo bajará cuando el juego esté instalado o lo abras">Sin bajar</span>`);
    if (m.downloading) out.push(`<span class="chip token">Bajando ${Math.round((m.progress || 0) * 100)}%</span>`);
    else if (m.pending) out.push(`<span class="chip token">En cola</span>`);
    else if (m.needsUpdate) out.push(`<span class="chip ask" title="Steam lo actualizará">Actualizar</span>`);
    for (const t of (m.myTags || []).slice(0, 3)) out.push(`<span class="chip from">#${esc(t)}</span>`);
    return out.join("");
  }
  function votesHTML(m) {
    const t = (m.votesUp || 0) + (m.votesDown || 0);
    if (!m.hasVotes || !t) return "";
    const pct = Math.round(m.votesUp / t * 100);
    return `<span class="votes" title="${nf0.format(m.votesUp)} a favor · ${nf0.format(m.votesDown)} en contra"><span class="vbar"><i style="width:${pct}%"></i></span>${pct}%</span>`;
  }
  function thumbMod(m) {
    return `<div class="mthumb">${m.preview ? `<img src="/img/mod/${m.id}" alt="" loading="lazy" draggable="false" onload="this.classList.add('on')" onerror="this.remove()">` : ""}${m.downloading ? `<i class="bar" style="width:${Math.round((m.progress || 0) * 100)}%"></i>` : ""}</div>`;
  }
  const dm = (u) => { const d = new Date(u * 1000), now = new Date(); return d.getDate() + "/" + (d.getMonth() + 1) + (d.getFullYear() === now.getFullYear() ? "" : "/" + d.getFullYear()); };
  // desde cuándo: de los que ya estaban la primera vez que se miró solo se sabe que son de antes
  const sinceText = (m) => m.before ? "antes del " + dm(m.since) : ago(m.since);
  const checkHTML = (m) => `<label class="ckz"><input type="checkbox" class="ck" data-check="${m.id}" title="Elegir (Mayús para elegir varios seguidos)"></label>`;
  const rowClass = (m, mode) => !m.subscribed && mode !== "search" ? " dim" : "";
  function modRow(m, mode) {
    const sub = [], by = MS.f.sort;
    if (m.author) sub.push(esc(m.author));
    const size = modSize(m);
    if (size) sub.push(fmtBytes(size));
    if (mode !== "search" && by === "since" && m.subscribed && m.since) sub.push("suscrito " + esc(sinceText(m)));
    else if (m.updated && (mode !== "search" || MS.search.sort === "updated")) sub.push("actualizado " + esc(ago(m.updated)));
    if ((mode === "search" || by === "subs") && m.subscriptions) sub.push(nf0.format(m.subscriptions) + " suscriptores");
    const v = mode === "search" || by === "votes" ? votesHTML(m) : "";
    if (v) sub.push(v);
    return `<div class="mrow${rowClass(m, mode)}" data-mod="${m.id}" draggable="true">${checkHTML(m)}${thumbMod(m)}
      <div class="mtxt"><div class="mn" title="${esc(m.title)}">${esc(m.title)}</div><div class="ms">${sub.join(" · ") || "&nbsp;"}</div></div>
      <div class="mchips">${modChips(m, mode)}</div>
      <div class="macts">${modAct(m)}<button class="ibtn" data-mmenu="${m.id}" title="Más opciones">${ic("more")}</button></div>
    </div>`;
  }
  // valoración: % de votos a favor y cuántos votos
  function ratingHTML(m) {
    const t = (m.votesUp || 0) + (m.votesDown || 0);
    if (!m.hasVotes || !t) return `<span class="novotes">Sin votos</span>`;
    const pct = Math.round(m.votesUp / t * 100);
    return `<span class="votes" title="${nf0.format(m.votesUp)} a favor · ${nf0.format(m.votesDown)} en contra"><span class="vbar"><i style="width:${pct}%"></i></span><b>${pct} %</b><small>${nf0.format(t)} ${t === 1 ? "voto" : "votos"}</small></span>`;
  }
  const subsHTML = (m) => m.subscriptions ? `<span title="Suscriptores">${ic("users")}${nf0.format(m.subscriptions)}</span>` : "";
  const waitMark = `<span class="ibtn wait" title="Cambiándolo…"><span class="spinner xs"></span></span>`;
  const modAct = (m) => MS.pend.has(m.id) ? waitMark : !m.subscribed
    ? `<button class="ibtn sub" data-sub="${m.id}" title="${m.removed ? "Volver a suscribirse" : "Suscribirse"}">${ic("plus")}</button>`
    : `<button class="ibtn danger" data-unsub="${m.id}" title="Quitar la suscripción">${ic("minus")}</button>`;
  const modImg = (m, cls) => `<div class="mthumb ${cls || ""}">${m.preview ? `<img src="/img/mod/${m.id}" alt="" loading="lazy" draggable="false" onload="this.classList.add('on')" onerror="this.remove()">` : ""}${m.downloading ? `<i class="bar" style="width:${Math.round((m.progress || 0) * 100)}%"></i>` : ""}</div>`;

  // vista de detalles: imagen grande y todo lo que se sabe
  function modDetailRow(m, mode) {
    const tags = [...(m.myTags || []).map((t) => `<span class="chip from">#${esc(t)}</span>`), ...(m.tags || []).slice(0, 6).map((t) => `<span class="chip tag clickable" data-wtag="${esc(t)}">${esc(t)}</span>`)].join("");
    return `<div class="mrow drow${rowClass(m, mode)}" data-mod="${m.id}" draggable="true">${checkHTML(m)}
      ${modImg(m, "big")}
      <div class="mtxt">
        <div class="mn" title="${esc(m.title)}">${esc(m.title)}</div>
        <div class="ms">${m.author ? "de <b>" + esc(m.author) + "</b>" : "&nbsp;"}</div>
        ${m.summary ? `<div class="msum">${esc(m.summary)}</div>` : ""}
        ${tags ? `<div class="mtags">${tags}</div>` : ""}
      </div>
      <div class="mstats">
        ${ratingHTML(m)}
        <div class="mst">${subsHTML(m)}${modSize(m) ? `<span>${fmtBytes(modSize(m))}</span>` : ""}</div>
        <div class="mst">${m.updated ? `<span>actualizado ${esc(ago(m.updated))}</span>` : ""}</div>
        <div class="mchips">${modChips({ ...m, myTags: [] }, mode)}</div>
      </div>
      <div class="macts">${modAct(m)}<button class="ibtn" data-mmenu="${m.id}" title="Más opciones">${ic("more")}</button></div>
    </div>`;
  }
  // vista de cuadrícula: imágenes grandes
  function modCard(m, mode) {
    return `<div class="mcard${rowClass(m, mode)}" data-mod="${m.id}" draggable="true">
      <div class="mc-img">${modImg(m, "card")}${checkHTML(m)}
        <div class="mc-chips">${modChips({ ...m, myTags: [] }, mode)}</div>
        <div class="mc-act">${modAct(m)}<button class="ibtn" data-mmenu="${m.id}" title="Más opciones">${ic("more")}</button></div>
      </div>
      <div class="mc-t" title="${esc(m.title)}">${esc(m.title)}</div>
      <div class="mc-r">${ratingHTML(m)}</div>
      <div class="mc-m">${[subsHTML(m), modSize(m) ? `<span>${fmtBytes(modSize(m))}</span>` : "", m.author ? `<span>${esc(m.author)}</span>` : ""].filter(Boolean).join("")}</div>
    </div>`;
  }

  // lo que cambia sin redibujar la fila: si es la que se está viendo y si está elegida
  function markRow(el, id) {
    const on = MS.checked.has(id);
    el.classList.toggle("sel", !!MS.sel && MS.sel.kind === "mod" && MS.sel.id === id);
    el.classList.toggle("checked", on);
    const c = el.querySelector("[data-check]");
    if (c && c.checked !== on) c.checked = on;
  }
  function markRows() {
    $("#mod-list").classList.toggle("picking", MS.checked.size > 0);
    $$("#ml-rows [data-mod]").forEach((el) => markRow(el, +el.dataset.mod));
    $$("#ml-rows [data-group]").forEach((el) => { const b = $("button", el), g = drawn[+el.dataset.group]; if (b && g) b.textContent = groupAll(g); });
  }
  let drawn = []; // los grupos que se ven: [{ label, mods }]
  const groupAll = (g) => g.mods.every((m) => MS.checked.has(m.id)) ? "Ninguno" : "Elegir todos";
  // la lista: arriba los avisos, luego los grupos con sus mods y abajo lo que falte (cargar más…)
  function drawRows(groups, mode, head, foot) {
    const box = $("#mod-list");
    if (!$("#ml-rows")) { box.innerHTML = `<div id="ml-head"></div><div id="ml-rows"></div><div id="ml-foot"></div>`; }
    setHTML($("#ml-head"), head || "");
    setHTML($("#ml-foot"), foot || "");
    drawn = groups;
    MS.shown = groups.flatMap((g) => g.mods.map((m) => m.id));
    const rows = $("#ml-rows"), make = MS.view === "grid" ? modCard : MS.view === "details" ? modDetailRow : modRow;
    rows.className = MS.view === "grid" ? "mgrid" : MS.view === "details" ? "mlist details" : "mlist";
    box.classList.toggle("picking", MS.checked.size > 0);
    const byKey = new Map(), keys = [];
    groups.forEach((g, i) => {
      byKey.set("g" + i, g); keys.push("g" + i);
      for (const m of g.mods) { byKey.set(m.id, m); keys.push(m.id); }
    });
    syncRows(rows, [MS.app, mode || "", MS.view].join("|"), keys,
      (k) => typeof k === "string" ? `<div class="mgroup" data-group="${k.slice(1)}"><span class="label">${esc(byKey.get(k).label)}</span><span class="mini fstat">${nf0.format(byKey.get(k).mods.length)}</span><span class="line"></span><button class="btn ghost xs" data-mact="check-all" data-g="${k.slice(1)}" title="Para suscribirte, quitarlos, ponerles una etiqueta o llevarlos a un preset de una vez">Elegir todos</button></div>` : make(byKey.get(k), mode),
      (el, k) => { if (typeof k === "number") markRow(el, k); else { const b = $("button", el); b.textContent = groupAll(byKey.get(k)); } });
  }
  const groupHead = (label, n) => `<div class="mgroup"><span class="label">${esc(label)}</span><span class="mini fstat">${n}</span><span class="line"></span></div>`;

  // ---------- avisos de arriba de la lista: una línea cada uno, y solo si hay algo que hacer ----------
  const hint = (icon, html, btns, x) => `<div class="hintl">${ic(icon)}<span>${html}</span>${btns || ""}${x ? `<button class="ibtn" data-mact="${x}" title="Quitar este aviso">${ic("x")}</button>` : ""}</div>`;
  const hbtn = (act, label) => `<button class="btn ghost xs" data-mact="${act}">${label}</button>`;
  function liveHint(l) {
    if (l.live || l.connecting) return "";
    const g = modGame(), name = esc(g ? g.name : "este juego");
    if (l.gameOpen) {
      const open = `<b>${esc(l.gameOpenName || "un juego")}</b>`;
      if (S.steam.runningApp !== l.gameOpen) return hint("game", `Ya has cerrado ${open}.`, hbtn("connect", "Leer tus mods de Steam"));
      return hint("game", `Tienes ${open} abierto. Para cambiar mods${l.gameOpen === MS.app ? "" : ` de ${name}`}, ciérralo: Steam no deja las dos cosas a la vez.`, hbtn("connect", "Volver a mirar"));
    }
    if (notOwnedErr(l.liveError)) {
      const own = ownersOf(MS.app);
      return hint("login", `<b>La cuenta abierta en Steam no tiene ${name}.</b> ${own.length ? "Aquí sale lo que hay en este PC." : "Ninguna de tus cuentas guardadas lo tiene."}`, own.length ? hbtn("switch-owner", "Cambiar a " + esc(display(own[0]))) + (own.length > 1 ? hbtn("switch-owner-menu", "Otra cuenta…") : "") : "");
    }
    if (l.liveError) return hint("alert", `${esc(l.liveError)}. Aquí sale lo que hay en este PC.`, hbtn("connect", "Reintentar"));
    return hint("plug", "Aquí sale lo que hay en este PC. Para ver todas tus suscripciones y cambiarlas, conecta con Steam.", hbtn("connect", "Conectar"));
  }

  // mods suscritos que necesitan otro al que no lo estás
  function modLacks(l) {
    if (!l || !l.live) return [];
    const subs = new Set(subscribedIds()), ok = new Set(MS.okNeeds[MS.app] || []);
    return l.mods.filter((m) => m.subscribed && !ok.has(m.id) && (m.children || []).some((c) => !subs.has(c) && !MS.gone.has(c) && !(modById(c) || {}).missing));
  }
  function forgetNeeds(ids) {
    MS.okNeeds[MS.app] = [...new Set([...(MS.okNeeds[MS.app] || []), ...ids])].slice(-300);
    store.set("modNeedsOk", MS.okNeeds);
  }

  // qué ha cambiado desde la última partida (o desde la anterior, si se acaba de jugar)
  function dayName(u) {
    const d = new Date(u * 1000), t = new Date(), days = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    if (days <= 0) return "hoy a las " + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
    return days === 1 ? "ayer" : days < 7 ? "el " + ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"][d.getDay()] : "el " + d.getDate() + " de " + new Intl.DateTimeFormat("es-ES", { month: "long" }).format(d);
  }
  function modChanges(l) {
    const g = gameById(MS.app);
    if (!g || !l || l.noGame) return null;
    const last = g.lastPlayed || 0, ref = last && !g.running && Date.now() / 1000 - last > 6 * 3600 ? last : g.prevPlayed || 0;
    if (!ref) return null;
    const out = [];
    for (const m of l.mods) {
      if (m.subscribed && m.since > ref && !m.before) out.push({ m, t: m.since, what: "Puesto" });
      else if ((m.updated || 0) > ref && !m.missing) out.push({ m, t: m.updated, what: "Actualizado", news: true });
    }
    for (const m of l.history || []) if ((m.removed || 0) > ref) out.push({ m, t: m.removed, what: "Quitado", back: true });
    if (!out.length || out.every((x) => x.t <= (MS.seen[MS.app] || 0))) return null;
    out.sort((a, b) => b.t - a.t);
    for (const m of l.mods) if (m.missing) out.push({ m, t: 0, what: "Ya no existe en el Workshop" });
    return { ref, list: out, n: out.filter((x) => x.t).length };
  }
  function subsHints(l) {
    let h = liveHint(l);
    if (MS.f.state === "history" || l.connecting) return h;
    const lack = modLacks(l);
    if (lack.length) h += hint("alert", lack.length === 1 ? `<b>${esc(lack[0].title)}</b> necesita otro mod que no tienes.` : `<b>${lack.length} mods</b> necesitan otros que no tienes.`, hbtn("fix-needs", "Arreglar"), "hide-needs");
    const c = modChanges(l);
    if (c) {
      h += hint("clock", `<b>${plural(c.n, "mod ha", "mods han")} cambiado</b> desde que jugaste ${dayName(c.ref)}.`, `<button class="btn ghost xs" data-mact="chg" aria-expanded="${MS.chgOpen}">${MS.chgOpen ? "Ocultar" : "Ver cuáles"}</button>`, "hide-chg");
      if (MS.chgOpen) h += `<div class="chg">${c.list.slice(0, 60).map((x) => `<div class="chg-i"><button class="lnk" data-rmod="${x.m.id}">${esc(x.m.title)}</button><small>${x.what}${x.t ? " " + esc(ago(x.t)) : ""}</small>${x.news ? `<button class="btn ghost xs" data-news="${x.m.id}">Qué trae</button>` : x.back && !x.m.missing ? `<button class="btn ghost xs" data-sub="${x.m.id}">Volver a poner</button>` : ""}</div>`).join("")}${c.list.length > 60 ? `<div class="note">Y ${c.list.length - 60} más.</div>` : ""}</div>`;
    }
    return h;
  }

  function switchOwnerHTML() {
    const own = ownersOf(MS.app);
    if (!own.length) return `<p>Ninguna de tus cuentas guardadas tiene este juego.</p>`;
    return `<div class="row-btns"><button class="btn primary sm" data-mact="switch-owner">${ic("login")}Cambiar a ${esc(display(own[0]))}</button>${own.length > 1 ? `<button class="btn ghost sm" data-mact="switch-owner-menu">Otra cuenta…</button>` : ""}</div>`;
  }

  function renderModSubs(box) {
    const l = MS.list;
    if (!l) { box.innerHTML = spinnerBox("Leyendo los mods…"); return; }
    const g = modGame();
    if (l.noGame) {
      box.innerHTML = `<div class="empty">${ic("puzzle")}<b>${esc(g ? g.name : "Este juego")} no está en tu biblioteca</b><p>Tienes presets de este juego que te han pasado. Para suscribirte a sus mods, entra en Steam con una cuenta que lo tenga.</p><div class="row-btns"><button class="btn ghost sm" data-mact="tab-presets">Ver sus presets</button></div></div>`;
      return;
    }
    const vis = visibleMods(), old = MS.f.state === "history", h = subsHints(l);
    if (!sourceMods().length) {
      MS.shown = [];
      if (old) { box.innerHTML = h + `<div class="empty">${ic("clock")}<b>Todavía no hay ninguno</b><p>Aquí saldrán los mods que quites de este juego (desde aquí o desde Steam), para poder volver a ponerlos.</p><div class="row-btns"><button class="btn ghost sm" data-mact="clear-filters">Ver los que tengo</button></div></div>`; return; }
      const why = l.live ? "La cuenta abierta en Steam no está suscrita a ningún mod de este juego." : "En este PC no hay mods de este juego.";
      box.innerHTML = h + `<div class="empty">${ic("puzzle")}<b>Sin mods de ${esc(g ? g.name : "este juego")}</b><p>${why}</p><div class="row-btns"><button class="btn primary sm" data-mact="tab-search">${ic("search")}Buscar en el Workshop</button><button class="btn ghost sm" data-mact="paste">${ic("paste")}Pegar preset</button></div></div>`;
      return;
    }
    if (!vis.length) { MS.shown = []; box.innerHTML = h + `<div class="empty">${ic("search")}<b>Ningún mod coincide</b><p>Prueba con otro nombre o quita los filtros.</p><div class="row-btns"><button class="btn ghost sm" data-mact="clear-filters">Ver todos</button></div></div>`; return; }
    if (MS.f.state !== "all") { drawRows([{ label: lbl(MSTATES, MS.f.state), mods: vis }], "", h); return; }
    const subs = vis.filter((m) => m.subscribed), rest = vis.filter((m) => !m.subscribed);
    drawRows([{ label: "Suscritos", mods: subs }, { label: l.live ? "En este PC, sin suscripción de esta cuenta" : "En este PC", mods: rest }].filter((x) => x.mods.length), "", h);
  }

  function presetMatch(p, q) {
    const f = MS.p;
    if (f.kind === "mine" && (p.from || p.auto)) return false;
    if (f.kind === "received" && !p.from) return false;
    if (f.kind === "auto" && !p.auto) return false;
    if (f.from && p.from !== f.from) return false;
    if (!f.tags.every((t) => (p.tags || []).includes(t))) return false;
    return !q || q.split(/\s+/).every((w) => norm([p.name, p.author, p.from, p.notes, (p.tags || []).join(" ")].join(" ")).includes(w.replace(/^#/, "")));
  }
  function filteredPresets() {
    const q = norm(MS.q.trim());
    const subs = new Set(subscribedIds());
    const have = (p) => p.mods.length ? p.mods.filter((m) => subs.has(m.id)).length / p.mods.length : 0;
    const by = { recent: (a, b) => b.updated - a.updated, name: (a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }), mods: (a, b) => b.mods.length - a.mods.length, have: (a, b) => have(b) - have(a) }[MS.p.sort] || (() => 0);
    return gamePresets().filter((p) => presetMatch(p, q)).sort(by);
  }
  const canPlay = (p) => { const g = gameById(p.appid); return !!g && g.installed; }; // para «Activar y jugar» tiene que estar instalado
  const playBtn = (p, cls) => { const no = MS.list && MS.list.noGame; return canPlay(p) ? `<button class="btn go ${cls}" data-pplay="${esc(p.id)}"${no ? " disabled" : ""} title="Deja puestos solo estos mods y abre el juego">${ic("play")}Activar y jugar</button>` : `<button class="btn go ${cls}" data-pact="${esc(p.id)}"${no ? " disabled" : ""} title="Suscribirte a estos mods y quitar los demás">${ic("layers")}Activar</button>`; };
  function presetCard(p, subs) {
    const have = p.mods.filter((m) => subs.has(m.id)).length, all = have === p.mods.length;
    const sel = MS.sel && MS.sel.kind === "preset" && MS.sel.id === p.id;
    const by = [plural(p.mods.length, "mod", "mods"), p.from ? "de " + esc(p.from) : p.author && !p.auto && p.author !== display(activeAcc() || { name: "" }) ? "hecho por " + esc(p.author) : "", esc(ago(p.updated) || fmtDate(p.updated))].filter(Boolean).join(" · ");
    return `<div class="pcard${sel ? " sel" : ""}${p.auto ? " auto" : ""}${MS.pchecked.has(p.id) ? " checked" : ""}" data-preset="${esc(p.id)}">
      <div class="ph"><div class="pt"><div class="pn" title="${esc(p.name)}">${esc(p.name)}</div><div class="pg">${by}</div></div>
        <label class="ckz"><input type="checkbox" class="ck" data-pcheck="${esc(p.id)}"${MS.pchecked.has(p.id) ? " checked" : ""} title="Elegir para activar varios juntos"></label>
        <button class="ibtn" data-pmenu="${esc(p.id)}" title="Más opciones">${ic("more")}</button></div>
      ${(p.tags || []).length ? `<div class="pchips">${p.tags.map((t) => `<span class="chip tag">#${esc(t)}</span>`).join("")}</div>` : ""}
      <div class="pf"><span title="${have} de ${p.mods.length} ya suscritos">${all ? "Los tienes todos" : `Tienes ${have} de ${p.mods.length}`}</span>${playBtn(p, "sm")}</div>
    </div>`;
  }
  function renderPresetList(box) {
    if (!MS.presets) { box.innerHTML = spinnerBox("Leyendo los presets…"); return; }
    if (MS.presetsErr) { box.innerHTML = `<div class="empty">${ic("alert")}<b>No se han podido leer los presets</b><p>${esc(MS.presetsErr)}</p><div class="row-btns"><button class="btn primary sm" data-mact="presets-retry">${ic("refresh")}Reintentar</button></div></div>`; return; }
    const all = gamePresets();
    const ps = filteredPresets();
    if (!all.length) {
      box.innerHTML = `<div class="empty">${ic("layers")}<b>Todavía no hay presets de este juego</b><p>Un preset es una lista de mods que activas de golpe: te suscribe a los suyos y quita los demás. Guarda lo que tienes ahora, o pega uno que te hayan pasado por un chat.</p><div class="row-btns"><button class="btn primary sm" data-mact="new-preset"${subscribedIds().length ? "" : " disabled"}>${ic("save")}Guardar lo que tengo ahora</button><button class="btn ghost sm" data-mact="paste">${ic("paste")}Pegar preset</button><button class="btn ghost sm" data-mact="import">${ic("file")}Abrir archivo…</button></div></div>`;
      return;
    }
    if (!ps.length) { box.innerHTML = `<div class="empty">${ic("search")}<b>Ningún preset coincide</b><p>Prueba con otro nombre o quita los filtros.</p><div class="row-btns"><button class="btn ghost sm" data-mact="clear-filters">Ver todos</button></div></div>`; return; }
    const subs = new Set(subscribedIds());
    const mine = ps.filter((p) => !p.auto), autos = ps.filter((p) => p.auto), grid = (l) => `<div class="pgrid">${l.map((p) => presetCard(p, subs)).join("")}</div>`;
    box.classList.toggle("picking", MS.pchecked.size > 0);
    setHTML(box, (mine.length ? grid(mine) : `<div class="note">${MS.p.kind === "auto" ? "" : "Aún no has guardado ninguno: solo hay copias automáticas."}</div>`) +
      (autos.length ? fold("p-autos", "Copias automáticas", `<p class="note">Lo que tenías puesto antes de quitar mods. Se guardan las cinco últimas de cada juego.</p>` + grid(autos), { extra: String(autos.length), open: MS.p.kind === "auto" || !mine.length }) : ""));
    // una casilla pulsada no cambia el HTML, y si el nuevo es el de antes no se vuelve a poner
    for (const c of $$("[data-pcheck]", box)) { c.checked = MS.pchecked.has(c.dataset.pcheck); c.closest(".pcard").classList.toggle("checked", c.checked); }
  }

  function renderSearch(box) {
    const s = MS.search;
    if (MS.list && MS.list.noGame) { box.innerHTML = `<div class="empty">${ic("search")}<b>Necesitas tener el juego</b><p>Para buscar en su Workshop, entra en Steam con una cuenta que lo tenga.</p></div>`; return; }
    if (s.err && !s.mods.length) {
      const own = notOwnedErr(s.err), open = gameOpenErr(s.err);
      box.innerHTML = `<div class="empty">${ic(open ? "game" : "plug")}<b>${own ? "La cuenta abierta no tiene este juego" : open ? "Cierra el juego para buscar desde aquí" : "No se puede buscar ahora"}</b><p>${esc(s.err)}. ${open ? "Para buscar en el Workshop, TurboGAMES se conecta un momento con Steam como si fuera el juego." : "Para buscar en el Workshop desde aquí, Steam tiene que estar abierto con una cuenta que tenga el juego."}</p>${own ? switchOwnerHTML() : ""}<div class="row-btns"><button class="btn ${own ? "ghost" : "primary"} sm" data-mact="search-retry">${ic("refresh")}Reintentar</button><button class="btn ghost sm" data-mact="workshop-web">${ic("globe")}Abrir el Workshop en el navegador</button></div></div>`;
      return;
    }
    const vis = visibleMods();
    if (!vis.length) { MS.shown = []; box.innerHTML = s.loading ? spinnerBox("Buscando en el Workshop…") : (s.app === MS.app ? `<div class="empty">${ic("search")}<b>Nada por aquí</b><p>${s.mods.length ? "Ya tienes todos los de esta página: carga más o quita «Sin los que ya tengo»." : "Prueba con otras palabras o quita algún filtro."}${s.err ? ` No se ha podido cargar más: ${esc(s.err)}.` : ""}</p>${s.mods.length && !s.done ? `<div class="row-btns"><button class="btn ghost sm" data-mact="search-more">${s.err ? "Reintentar" : "Cargar más"}</button></div>` : ""}</div>` : ""); return; }
    const label = s.q ? `Resultados de «${s.q}»` : lbl(SSORTS, s.sort) + (s.sort === "trend" ? " " + lbl(SPERIODS, s.days) : "");
    drawRows([{ label, mods: vis }], "search", "",
      s.loading ? spinnerBox("Buscando…") : s.err ? `<div class="more-row"><span class="more-err">No se ha podido cargar más: ${esc(s.err)}.</span><button class="btn ghost sm" data-mact="search-more">${ic("refresh")}Reintentar</button></div>` : !s.done ? `<div class="more-row"><button class="btn ghost sm" data-mact="search-more">Cargar más</button></div>` : "");
  }

  async function runSearch(more) {
    const s = MS.search, app = MS.app;
    if (!app || (more && s.loading)) return;
    const tok = ++MS.searchTok; // si se pide otra antes de que llegue esta, vale la última
    s.err = "";
    if (!more) {
      const q = MS.tab === "search" ? MS.q.trim() : "";
      // con texto, lo normal es ordenar por parecido (si no se ha elegido otro orden)
      if (q && !s.q && !s.userSort) s.sort = "relevance";
      if (!q && s.sort === "relevance") s.sort = "trend";
      if (s.mods.length) s.was = s.mods; // mientras llega lo nuevo, los filtros siguen a mano
      s.mods = []; s.cursor = ""; s.done = false; s.total = 0; s.q = q;
    }
    s.app = app;
    s.loading = true;
    renderModBar(); renderModList();
    try {
      const r = await api.ModsSearch(app, { text: s.q, sort: s.sort, days: +s.days || 7, cursor: more ? s.cursor : "", tags: s.tags, exclude: s.exclude });
      if (tok !== MS.searchTok) return;
      const seen = new Set(s.mods.map((m) => m.id));
      s.mods = s.mods.concat((r.mods || []).filter((m) => !seen.has(m.id)));
      s.total = r.total; s.cursor = r.cursor; s.done = !r.cursor || !(r.mods || []).length;
    } catch (e) {
      if (tok !== MS.searchTok) return;
      s.err = errText(e);
    }
    s.loading = false;
    renderMods();
  }

  // ---------- ficha de un mod ----------
  function bbcode(src) {
    let s = esc(String(src || "").slice(0, 12000));
    const link = (u, t) => /^https?:\/\//i.test(u) ? `<a data-url="${u}">${t}</a>` : t;
    s = s.replace(/\[url=([^\]\s]+)\]([\s\S]*?)\[\/url\]/gi, (_, u, t) => link(u.replace(/&quot;|&#39;/g, ""), t))
      .replace(/\[url\]([\s\S]*?)\[\/url\]/gi, (_, u) => link(u, u))
      .replace(/\[img\][\s\S]*?\[\/img\]/gi, "")
      .replace(/\[previewyoutube=[^\]]*\][\s\S]*?\[\/previewyoutube\]/gi, "")
      .replace(/\[(b|h1|h2|h3)\]/gi, "<b>").replace(/\[\/(b|h1|h2|h3)\]/gi, "</b>")
      .replace(/\s*\[\*\]\s*/g, "\n• ")
      .replace(/\[\/?[a-z0-9]+(=[^\]]*)?\]/gi, "")
      .replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim()
      .replace(/\n/g, "<br>");
    return s;
  }
  function starsHTML(n) {
    if (n == null || n < 0) return "";
    return `<span class="stars" title="${n} de 5 estrellas">${[1, 2, 3, 4, 5].map((i) => `<svg viewBox="0 0 24 24" class="${i <= n ? "" : "o"}">${P.star}</svg>`).join("")}</span>`;
  }
  async function loadInfo(m) {
    if (MS.info.has(m.id)) return MS.info.get(m.id);
    const live = !!(MS.list && MS.list.live);
    const p = api.ModInfo(MS.app, m.id, live).catch((e) => ({ error: errText(e), gallery: [], required: [], commentList: [] }));
    MS.info.set(m.id, p);
    const d = await p;
    MS.info.set(m.id, d);
    if (d && d.mod && d.mod.known) {
      // trae datos más nuevos (votos, etiquetas…): se pasan al mod de la lista
      const cur = modById(m.id);
      if (cur) mhay.delete(cur);
      if (cur) for (const k of ["votesUp", "votesDown", "hasVotes", "subscriptions", "tags", "children", "author"]) if (d.mod[k] !== undefined && d.mod[k] !== "") cur[k] = d.mod[k];
    }
    if (MS.sel && MS.sel.kind === "mod" && MS.sel.id === m.id) renderModDetail();
    return d;
  }
  // si no se pudieron traer los datos de un mod, al volver a abrirlo se prueba otra vez
  const infoErr = (d) => d && !(d instanceof Promise) ? d.error || d.pageError || "" : "";
  function forgetFailed(id) { if (infoErr(MS.info.get(id))) MS.info.delete(id); }
  function presetsWith(id) { return gamePresets().filter((p) => !p.auto && p.mods.some((x) => x.id === id)); }
  const ytThumb = (v) => `https://i.ytimg.com/vi/${encodeURIComponent(v)}/mqdefault.jpg`;
  function galleryHTML(d) {
    const g = (d && d.gallery) || [];
    if (!g.length) return "";
    return `<div class="d-sec"><div class="sec-h"><span class="label">Imágenes y vídeos</span><span class="mini">${g.length}</span></div>
      <div class="gal">${g.map((x, i) => x.video
        ? `<button class="gal-it vid" data-gal="${i}" title="Ver el vídeo"><img src="${esc(ytThumb(x.video))}" alt="" loading="lazy" draggable="false" onerror="this.remove()"><i>${ic("play")}</i></button>`
        : `<button class="gal-it" data-gal="${i}" title="Ver en grande"><img src="${esc(x.url)}?imw=400&imh=225&ima=fit&impolicy=Letterbox" alt="" loading="lazy" draggable="false" onerror="this.remove()"></button>`).join("")}</div></div>`;
  }

  // abrir una ficha. from: se abre desde otra (un mod de un preset, uno que otro necesita…), así que se puede volver
  function openCard(sel, o = {}) {
    if (o.from && MS.sel) MS.trail.push({ sel: MS.sel, selMod: MS.selMod }); else if (!o.from) MS.trail = [];
    if (sel.kind === "mod") forgetFailed(sel.id);
    MS.sel = sel;
    MS.selMod = o.mod || null;
    markRows();
    $$("#mod-list .pcard").forEach((el) => el.classList.toggle("sel", sel.kind === "preset" && el.dataset.preset === sel.id));
    renderModDetail();
    $("#mod-detail").scrollTop = 0;
  }
  function cardBack() {
    const t = MS.trail.pop();
    if (!t) return false;
    MS.sel = t.sel; MS.selMod = t.selMod;
    markRows();
    renderModDetail();
    $("#mod-detail").scrollTop = 0;
    return true;
  }
  function backBar() {
    const t = MS.trail[MS.trail.length - 1];
    if (!t) return "";
    const x = t.sel.kind === "preset" ? (presetById(t.sel.id) || {}).name : (t.selMod || modById(t.sel.id) || {}).title;
    return `<button class="backbar" data-mact="card-back" title="Volver (Esc)">${ic("back")}<span>${esc(x || "Volver")}</span></button>`;
  }

  function renderModDetail() {
    const box = $("#mod-detail");
    if (MS.home || !MS.sel) { waiting.delete(box); box.dataset.of = ""; }
    if (MS.home) { renderHomeDetail(box); return; }
    if (!MS.sel) {
      const tips = { subs: ["Elige un mod", "Verás qué hace, sus imágenes, qué necesita y en qué presets está."], presets: ["Elige un preset", "Verás sus mods y cuáles te faltan, y podrás activarlo o mandárselo a alguien."], search: ["Busca mods nuevos", "Escribe arriba y pulsa Intro. Con + te suscribes, y si el mod necesita otros te lo dice antes."] }[MS.tab];
      setHTML(box, `<div class="empty-d">${ic(MS.tab === "presets" ? "layers" : "puzzle")}<b>${tips[0]}</b><span>${tips[1]}</span></div>`);
      return;
    }
    if (MS.sel.kind === "preset") { renderPresetDetail(box); return; }
    const m = modById(MS.sel.id);
    if (!m) { MS.sel = null; MS.trail = []; renderModDetail(); return; }
    if (!MS.info.has(m.id)) loadInfo(m);
    drawCard(box, "mod:" + m.id, () => paintModDetail(box, m), renderModDetail);
  }
  const reqItem = (r, subs) => `<div class="ritem" data-rmod="${r.id}">${thumbMod(r)}<div style="min-width:0"><div class="rn">${esc(r.title || "Mod " + r.id)}</div><div class="rs${subs.has(r.id) ? " ok" : ""}">${subs.has(r.id) ? "Lo tienes" : r.missing ? "Ya no existe" : "Te falta"}${r.size ? " · " + fmtBytes(r.size) : ""}</div></div>${subs.has(r.id) || r.missing ? "<span></span>" : modAct({ id: r.id })}</div>`;
  function paintModDetail(box, m) {
    const info = MS.info.get(m.id);
    const d = info && !(info instanceof Promise) ? info : null;
    const bad = infoErr(d), wait = MS.pend.has(m.id);
    const chips = modChips({ ...m, myTags: [] }, m.subscribed ? "search" : "") + (m.collection ? `<span class="chip">Colección</span>` : "") + (m.banned ? `<span class="chip bad">Bloqueado por Steam</span>` : "");
    const size = modSize(m), subs = new Set(subscribedIds());
    const n = (d && d.ratings) || (m.votesUp || 0) + (m.votesDown || 0);
    const rating = d && d.stars >= 0 ? starsHTML(d.stars) : votesHTML(m);
    const inP = presetsWith(m.id);
    let req = "";
    if (d && d.required && d.required.length) {
      const missing = d.required.filter((r) => !subs.has(r.id) && !r.missing);
      const rows = d.required.map((r) => reqItem(r, subs)).join("");
      req = missing.length || d.required.some((r) => r.missing && !subs.has(r.id))
        ? `<div class="d-sec"><div class="sec-h"><span class="label">Necesita</span><span class="mini">${d.required.length}</span>${missing.length && m.subscribed ? `<button class="btn ghost xs" data-mact="sub-req">${ic("plus")}Suscribirse a ${missing.length === 1 ? "el que falta" : "los " + missing.length + " que faltan"}</button>` : ""}</div>${rows}</div>`
        : fold("m-req", "Necesita", rows, { extra: "Lo tienes todo" });
    }
    const users = m.subscribed ? usersOf([m.id]) : [];
    const desc = d ? (d.description || "") : "";
    const comments = d && d.commentList && d.commentList.length
      ? d.commentList.map((c) => `<div class="comment"><div class="ca">${esc(c.author)}<span>${esc(ago(c.time))}</span></div><div class="ct">${esc(c.text)}</div></div>`).join("")
      : bad ? `<div class="note">No se han podido leer.</div>` : d ? `<div class="note">${d.commentsN ? "Steam solo enseña sus comentarios dentro de su página (el perfil del autor es privado)." : "Todavía no tiene comentarios."}</div>` : `<div class="note">Cargando…</div>`;
    const line = [size ? fmtBytes(size) : "", m.updated ? "actualizado " + esc(ago(m.updated)) : "", rating ? rating + (n ? ` <span>(${nf0.format(n)})</span>` : "") : ""].filter(Boolean).join(" · ");
    const kv = [["Suscriptores", m.subscriptions ? nf0.format(m.subscriptions) : ""], ["Suscrito", m.since && m.subscribed ? (m.before ? "antes del " + dm(m.since) : "desde el " + fmtDate(m.since)) : ""], ["Número", `<span class="mono">${m.id}</span>`]].filter((x) => x[1]).map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join("");
    box.innerHTML = `${backBar()}
      <div class="m-hero">${m.preview ? `<img src="/img/mod/${m.id}" alt="" draggable="false" onerror="this.remove()">` : ""}${d && d.gallery && d.gallery.length ? `<button class="hero-gal" data-gal="0" title="Ver las imágenes y vídeos">${ic("play")}${d.gallery.length}</button>` : ""}</div>
      <div class="d-title">
        <h2>${esc(m.title)}</h2>
        ${m.author ? `<div class="by">de <b>${esc(m.author)}</b></div>` : ""}
        ${line ? `<div class="by">${line}</div>` : ""}
        ${chips ? `<div class="d-chips">${chips}</div>` : ""}
        <div class="d-actions">${wait ? `<button class="btn ghost" disabled><span class="spinner xs"></span>Un momento…</button>` : m.subscribed ? `<button class="btn ghost danger-txt" data-unsub="${m.id}">${ic("minus")}Quitar</button>` : `<button class="btn go" data-sub="${m.id}">${ic("plus")}${m.removed ? "Volver a suscribirse" : "Suscribirse"}</button>`}<button class="ibtn" data-mmenu="${m.id}" title="Más opciones">${ic("more")}</button></div>
      </div>
      ${bad ? `<div class="d-sec"><div class="warn-box"><b>No se han podido leer sus datos.</b> ${esc(bad)}.<div class="row-btns" style="justify-content:flex-start"><button class="btn ghost sm" data-mact="info-retry">${ic("refresh")}Reintentar</button></div></div></div>` : ""}
      ${req}
      <div class="d-sec"><div class="sec-h"><span class="label">Descripción</span></div>${d ? (desc ? `<div class="desc${desc.length > 900 ? " long" : ""}" id="md-desc">${bbcode(desc)}</div>${desc.length > 900 ? `<div class="sec-foot"><button class="btn ghost xs" data-mact="desc-more">Leer todo</button></div>` : ""}` : `<div class="note">${bad ? "No se ha podido leer." : "Sin descripción."}</div>`) : `<div class="note">Cargando…</div>`}</div>
      ${d ? galleryHTML(d) : ""}
      ${fold("m-tags", "Tus etiquetas y presets", `<div class="tags" style="margin:0">${(m.myTags || []).map((t) => `<span class="chip from">#${esc(t)}<button data-muntag="${esc(t)}" title="Quitar">${ic("x")}</button></span>`).join("")}<input class="tag-add" id="md-tag" maxlength="24" placeholder="+ etiqueta" spellcheck="false" title="Para ordenarlos a tu manera: imprescindible, gráficos, probar… (Intro)"></div>
        <div class="g-tags" style="margin-top:10px">${inP.map((p) => `<button class="chip coll" data-goto-preset="${esc(p.id)}" title="Ver el preset">${ic("layers")}${esc(p.name)}</button>`).join("")}<button class="btn ghost xs" data-mact="mod-to-preset">${ic("plus")}Añadir a un preset…</button></div>`, { extra: [...(m.myTags || []).map((t) => "#" + esc(t)), inP.length ? plural(inP.length, "preset", "presets") : ""].filter(Boolean).join(" · ") })}
      ${fold("m-com", "Comentarios", comments + (d && d.commentsN ? `<div class="sec-foot"><button class="btn ghost xs" data-mact="mod-web">${ic("globe")}Ver todos en su página</button></div>` : ""), { extra: d && d.commentsN ? nf0.format(d.commentsN) : "" })}
      ${fold("m-more", "Más datos", `<div class="kv">${kv}</div>${users.length ? `<div class="note" style="margin-top:8px">Lo necesitan ${names(users, 4)}.</div>` : ""}
        ${m.tags && m.tags.length ? `<div class="g-tags" style="margin-top:10px">${m.tags.map((t) => `<span class="chip tag clickable" data-wtag="${esc(t)}" title="Ver solo los mods con esta etiqueta">${esc(t)}</span>`).join("")}</div>` : ""}
        ${m.installed && m.dir ? `<div class="path"><span title="${esc(m.dir)}">&lrm;${esc(m.dir)}&lrm;</span><button class="ibtn" data-mact="mod-folder" title="Abrir la carpeta">${ic("folder")}</button></div>` : ""}`)}`;
  }

  // ---------- visor de imágenes y vídeos ----------
  let lb = null; // { items, i }
  function openLightbox(items, i) {
    lb = { items, i };
    drawLightbox();
    $("#lightbox").hidden = false;
  }
  function drawLightbox() {
    if (!lb) return;
    const it = lb.items[lb.i], n = lb.items.length;
    $("#lb-stage").innerHTML = it.video
      ? `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(it.video)}?autoplay=1&rel=0" title="Vídeo" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`
      : `<img src="${esc(it.url)}" alt="" draggable="false">`;
    $("#lb-count").textContent = `${lb.i + 1} de ${n}`;
    $("#lb-open").textContent = it.video ? "Abrir en YouTube" : "Abrir la imagen";
    $("#lb-prev").hidden = $("#lb-next").hidden = n < 2;
  }
  function closeLightbox() { $("#lightbox").hidden = true; $("#lb-stage").innerHTML = ""; lb = null; }
  const lbMove = (d) => { if (!lb) return; lb.i = (lb.i + d + lb.items.length) % lb.items.length; drawLightbox(); };
  $("#lb-prev").addEventListener("click", () => lbMove(-1));
  $("#lb-next").addEventListener("click", () => lbMove(1));
  $("#lb-close").addEventListener("click", closeLightbox);
  $("#lightbox").addEventListener("mousedown", (e) => { if (e.target.id === "lightbox" || e.target.id === "lb-stage") closeLightbox(); });
  $("#lb-open").addEventListener("click", () => { if (!lb) return; const it = lb.items[lb.i]; rt.BrowserOpenURL(it.video ? "https://www.youtube.com/watch?v=" + encodeURIComponent(it.video) : it.url); });
  document.addEventListener("keydown", (e) => {
    if (!lb) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeLightbox(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopImmediatePropagation(); lbMove(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); e.stopImmediatePropagation(); lbMove(1); }
  }, true);

  // ---------- ficha de un preset ----------
  const pmTried = new Map(); // mod -> cuándo se preguntó por él: esto lo llama la ficha al dibujarse, y sin apuntarlo se llamarían sin parar
  async function loadPresetMods(p) {
    const now = Date.now(), ids = p.mods.map((m) => m.id).filter((id) => !MS.pmods.has(id) && now - (pmTried.get(id) || 0) > 30_000);
    if (!ids.length) return;
    for (const id of ids) pmTried.set(id, now);
    try {
      const list = await api.ModDetails(p.appid, ids);
      for (const m of list || []) MS.pmods.set(m.id, m);
    } catch { return; } // no hay nada nuevo que enseñar
    if (MS.sel && MS.sel.kind === "preset" && MS.sel.id === p.id) renderModDetail();
  }
  function renderPresetDetail(box) {
    const p = presetById(MS.sel.id);
    if (!p) { MS.sel = null; MS.trail = []; renderModDetail(); return; }
    if (p.mods.some((m) => !MS.pmods.has(m.id))) loadPresetMods(p);
    drawCard(box, "preset:" + p.id, () => paintPresetDetail(box, p), renderModDetail);
  }
  function paintPresetDetail(box, p) {
    const subs = new Set(subscribedIds());
    const have = p.mods.filter((m) => subs.has(m.id)).length;
    const size = p.mods.reduce((s, m) => s + ((MS.pmods.get(m.id) || {}).size || 0), 0);
    const known = !!MS.list && !MS.list.noGame, dead = p.mods.filter((m) => (MS.pmods.get(m.id) || {}).missing);
    const inP = new Set(p.mods.map((m) => m.id)), more = known ? MS.list.mods.filter((m) => m.subscribed && !inP.has(m.id)) : [], less = p.mods.filter((m) => !subs.has(m.id));
    const mod = (x) => MS.pmods.get(x.id) || modById(x.id) || { id: x.id, title: x.title };
    const row = (x, btn, st) => { const m = mod(x), ok = subs.has(x.id); return `<div class="ritem" data-rmod="${x.id}">${thumbMod(m)}<div style="min-width:0"><div class="rn">${esc(m.title || x.title || "Mod " + x.id)}</div><div class="rs${ok && !st ? " ok" : ""}">${st || (ok ? "Lo tienes" : m.missing ? "Ya no existe" : "Te falta")}${m.size ? " · " + fmtBytes(m.size) : ""}</div></div>${btn}</div>`; };
    const cmp = !known ? "" : fold("p-cmp", "Comparar con lo que tengo", !less.length && !more.length ? `<div class="note">Tienes justo estos mods.</div>` : `
        ${less.length ? `<div class="cmp-h">Solo en el preset<small>${less.length}</small></div>${less.slice(0, 200).map((x) => row(x, mod(x).missing ? "<span></span>" : modAct({ id: x.id }), mod(x).missing ? "Ya no existe" : "Te falta")).join("")}` : ""}
        ${more.length ? `<div class="cmp-h">Solo puestos<small>${more.length}</small></div>${more.slice(0, 200).map((x) => row(x, `<button class="ibtn" data-padd1="${x.id}" title="Añadirlo al preset">${ic("plus")}</button>`, "No está en el preset")).join("")}${more.length > 200 ? `<div class="note">Y ${more.length - 200} más.</div>` : ""}` : ""}
        <div class="sec-foot"><button class="btn ghost sm" data-mact="p-sync" title="El preset pasa a tener justo los mods que tienes puestos. Antes se guarda una copia.">${ic("save")}Guardar en el preset lo que tengo ahora</button></div>`,
        { extra: less.length || more.length ? [less.length ? `te ${less.length === 1 ? "falta" : "faltan"} ${less.length}` : "", more.length ? `te ${more.length === 1 ? "sobra" : "sobran"} ${more.length}` : ""].filter(Boolean).join(" · ") : "igual" });
    box.innerHTML = `${backBar()}
      <div class="d-title" style="padding-top:20px">
        <h2>${esc(p.name)}</h2>
        <div class="by">${esc(p.game || "")} · ${plural(p.mods.length, "mod", "mods")}${size ? " · " + fmtBytes(size) : ""}</div>
        <div class="by">${p.auto ? "Copia automática del " + esc(fmtDate(p.created)) : [p.from ? "Te lo pasó <b>" + esc(p.from) + "</b>" : "", p.author && p.author !== p.from ? "hecho por <b>" + esc(p.author) + "</b>" : "", known ? (have === p.mods.length ? "los tienes todos" : `tienes ${have} de ${p.mods.length}`) : ""].filter(Boolean).join(" · ")}</div>
        ${p.notes && !p.auto ? `<p class="pnote">${esc(p.notes)}</p>` : ""}
        <div class="d-actions">${playBtn(p, "")}<button class="btn ghost" data-pshare="${esc(p.id)}">${ic("share")}Compartir</button><button class="ibtn" data-pmenu="${esc(p.id)}" title="Más opciones">${ic("more")}</button></div>
      </div>
      ${dead.length ? `<div class="d-sec"><div class="hintl">${ic("alert")}<span>${dead.length === 1 ? "Uno de sus mods ya no existe" : `${dead.length} de sus mods ya no existen`} en el Workshop.</span><button class="btn ghost xs" data-mact="p-clean">${dead.length === 1 ? "Quitarlo" : "Quitarlos"} del preset</button></div></div>` : ""}
      ${cmp}
      ${fold("p-card", "Nombre, etiquetas y notas", `<div id="pd-card"><span class="saved" id="pd-saved">${ic("check")} Guardado</span>
        <label class="field"><span>Nombre</span><input id="pd-name" maxlength="80" value="${esc(p.name)}" spellcheck="false"></label>
        <div class="field-row"><label class="field"><span>Lo hizo</span><input id="pd-author" maxlength="64" value="${esc(p.author)}" placeholder="quien lo montó" spellcheck="false"></label><label class="field"><span>Te lo pasó</span><input id="pd-from" maxlength="64" value="${esc(p.from)}" placeholder="vacío si es tuyo" spellcheck="false"></label></div>
        <div class="tags">${(p.tags || []).map((t) => `<span class="chip tag">#${esc(t)}<button data-puntag="${esc(t)}" title="Quitar">${ic("x")}</button></span>`).join("")}<input class="tag-add" id="pd-tag" maxlength="24" placeholder="+ etiqueta" spellcheck="false" title="Escribe y pulsa Intro"></div>
        <textarea class="inp note-area" id="pd-notes" maxlength="4000" placeholder="Notas: para qué es, en qué servidor se usa…" spellcheck="false">${esc(p.notes)}</textarea></div>`, { extra: [...(p.tags || []).map((t) => "#" + esc(t)), p.notes ? "con notas" : ""].filter(Boolean).join(" · ") })}
      <div class="d-sec"><div class="sec-h"><span class="label">Mods</span><span class="mini">${p.mods.length}</span></div><div id="pd-mods"></div></div>`;
    // los presets grandes, por tandas
    const pm = $("#pd-mods", box), byId = new Map(p.mods.map((x) => [x.id, x]));
    syncRows(pm, p.id, p.mods.map((x) => x.id), (id) => row(byId.get(id), `<button class="ibtn danger" data-prm="${id}" title="Quitar del preset">${ic("x")}</button>`));
  }

  const pSavedFlash = debounce(() => { const s = $("#pd-saved"); if (s) s.classList.remove("on"); }, 1400);
  function patchPreset(p, patch, rerender) { return lastSave = savePreset(lastSave, p.id, patch, rerender); }
  async function savePreset(prev, id, patch, rerender) {
    await prev.catch(() => { }); // de uno en uno: cada cambio parte de cómo quedó el anterior
    const p = presetById(id);
    if (!p) return null;
    // una copia automática con nombre, notas o etiquetas pasa a ser tuya: ya no se borra sola
    const mine = p.auto && ["name", "notes", "tags"].some((k) => k in patch);
    if (mine) patch = { ...patch, auto: false };
    try {
      const saved = await api.SavePreset({ ...p, ...patch });
      const i = MS.presets.findIndex((x) => x.id === p.id);
      if (i >= 0) MS.presets[i] = saved;
      const s = $("#pd-saved"); if (s) { s.classList.add("on"); pSavedFlash(); }
      if (rerender || mine) renderMods(); else { renderModList(); renderModTop(); }
      if (mine) toast("Ahora es un preset tuyo: ya no se borrará solo");
      return saved;
    } catch (e) { fail(e); return null; }
  }
  // cambios que se pueden deshacer: se guarda cómo estaba y se vuelve a poner tal cual
  const copyOf = (x) => JSON.parse(JSON.stringify(x));
  async function restorePreset(was) {
    await api.RestorePreset(was);
    await loadPresets();
    if (MS.app === was.appid && MS.tab === "presets" && !MS.sel) openCard({ kind: "preset", id: was.id });
  }
  async function setPresetMods(p, mods, text) {
    const was = copyOf(p), s = await patchPreset(p, { mods }, true);
    if (s) undoToast(text, () => restorePreset(was));
    return s;
  }
  // para lo que cambia el preset entero: además se guarda una copia de cómo estaba
  async function remakePreset(p, mods, text) {
    try { await api.SavePreset({ ...copyOf(p), id: "", auto: true, source: "copia", name: p.name + " (como estaba)" }); }
    catch (e) { toast("No se ha cambiado: antes hay que guardar una copia y no se ha podido. " + errText(e), "error"); return; }
    if (await setPresetMods(p, mods, text)) loadPresets(true).then(() => renderModList());
  }
  function addToPreset(p, ids) {
    const have = new Set(p.mods.map((x) => x.id)), add = ids.filter((id) => !have.has(id));
    if (!add.length) { toast(ids.length === 1 ? `Ya está en «${p.name}»` : `Ya están todos en «${p.name}»`); return; }
    return setPresetMods(p, [...p.mods, ...add.map((id) => ({ id, title: (modById(id) || {}).title || "" }))], add.length === 1 ? `Añadido a «${p.name}»` : `${add.length} mods añadidos a «${p.name}»`);
  }
  function toPresetMenu(ids, x, y) {
    const ps = gamePresets().filter((p) => !p.auto), has = (p) => { const s = new Set(p.mods.map((m) => m.id)); return ids.every((id) => s.has(id)); };
    showMenu([{ head: ids.length === 1 ? "Añadir a…" : `Añadir los ${ids.length} a…` },
      { icon: "plus", label: "Un preset nuevo", fn: () => newPresetFrom(ids, "") }, ...(ps.length ? ["-"] : []),
      ...ps.slice(0, 60).map((p) => ({ icon: has(p) ? "check" : "layers", label: p.name, disabled: has(p), fn: () => addToPreset(p, ids) }))], x, y);
  }

  // ---------- etiquetas tuyas en los mods ----------
  async function tagMods(ids, add, remove) {
    if (!ids.length) return;
    try {
      const r = await api.SetModTags(ids, add || [], remove || []);
      for (const [k, tags] of Object.entries(r || {})) {
        const id = +k;
        for (const m of [...(MS.list ? MS.list.mods : []), ...((MS.list && MS.list.history) || []), ...MS.search.mods]) if (m.id === id) { m.myTags = tags || []; mhay.delete(m); }
        if (MS.selMod && MS.selMod.id === id) MS.selMod.myTags = tags || [];
      }
      renderMods();
      return true;
    } catch (e) { fail(e); return false; }
  }
  // quitar una etiqueta se puede deshacer
  async function untagMods(ids, t) {
    ids = ids.filter((id) => ((modById(id) || {}).myTags || []).includes(t));
    if (ids.length && await tagMods(ids, [], [t])) undoToast(`Etiqueta #${t} quitada` + (ids.length > 1 ? ` a ${ids.length} mods` : ""), () => tagMods(ids, [t], []));
  }

  // ---------- cambiar a una cuenta que tenga el juego ----------
  // Devuelve true si al final está dentro una cuenta que lo tiene.
  async function switchToOwner(a, then) {
    const g = modGame();
    if (!a) { toast("Ninguna de tus cuentas guardadas tiene este juego", "error"); return false; }
    await switchTo(a, { forceAsk: true, note: `La cuenta abierta en Steam no tiene <b>${esc(g ? g.name : "este juego")}</b>; <b>${esc(display(a))}</b> sí.${then ? " Cuando entre, se seguirá con los mods." : ""}` });
    await loadAccounts();
    const now = activeAcc();
    if (!now || now.key !== a.key) return false;
    MS.connect.add(MS.app);
    MS.info.clear();
    await loadMods({ live: true });
    if (then) await then();
    return true;
  }
  function ownerMenu(x, y, then) {
    const own = ownersOf(MS.app);
    showMenu([{ head: "Cambiar a…" }, ...own.map((a) => ({ html: `${avatarHTML(a, "sm", false)}<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(display(a))}</span>`, fn: () => switchToOwner(a, then) }))], x, y);
  }

  // ---------- suscribirse, quitar y activar ----------
  function showProgress(total, title) {
    for (const id of ["#mg-more", "#mg-dl", "#mg-play"]) $(id).hidden = true;
    $("#mg-title").textContent = title || "Cambiando mods…";
    $("#mg-text").textContent = "Preparando…";
    $("#mg-bar").style.width = "0%";
    $("#mg-count").textContent = `0 de ${total}`;
    $("#mg-stop").disabled = false;
    $("#mg-stop").textContent = "Parar";
    $("#m-progress").hidden = false;
  }
  rt.EventsOn("mods-progress", (p) => {
    if ($("#m-progress").hidden || !p) return;
    $("#mg-bar").style.width = Math.round((p.done / Math.max(1, p.total)) * 100) + "%";
    $("#mg-count").textContent = `${p.done} de ${p.total}`;
    if (p.title) $("#mg-text").innerHTML = `${p.op === "subscribe" ? "Suscribiendo a" : "Quitando"} <b>${esc(p.title)}</b>`;
  });
  $("#mg-stop").addEventListener("click", () => {
    if (waitRun) { waitRun.end("stop"); return; }
    api.ModsCancel(); $("#mg-stop").disabled = true; $("#mg-stop").textContent = "Parando…";
  });

  // Los cambios van en cola: lo que se pide mientras se hace otro se apunta y se hace después.
  // Se resuelve al terminar, con { ok, failed, canceled }, o con null si no se ha llegado a hacer.
  function changeMods(sub, unsub, title, o = {}) {
    return new Promise((end) => {
      MS.queue.push({ app: o.app || MS.app, sub, unsub, title, undo: !!o.undo, quiet: !!o.quiet, end });
      for (const id of [...sub, ...unsub]) MS.pend.add(id);
      renderModList(); renderModDetail();
      if (!MS.busy) runChanges();
    });
  }
  async function runChanges() {
    MS.busy = true;
    try {
      do {
        const done = [];
        let app = 0;
        while (MS.queue.length) {
          const job = MS.queue.shift();
          const r = await runChange(job);
          if (r) { app = job.app; done.push({ ...r, job }); }
          else if (!MS.queue.includes(job)) job.end(null);
        }
        if (app && app === MS.app) {
          MS.connect.add(app);
          MS.info.clear();
          await loadMods({ live: true });
        }
        // se sueltan solo las casillas de los que han cambiado de verdad
        const have = new Set(subscribedIds());
        for (const { job, ok, failed, canceled } of done) {
          if (!ok) continue;
          for (const id of job.sub) if (canceled ? have.has(id) : !failed.has(id)) pick(id, false);
          for (const id of job.unsub) if (canceled ? !have.has(id) : !failed.has(id)) pick(id, false);
        }
        for (const d of done) d.job.end(d);
      } while (MS.queue.length);
    } finally {
      MS.busy = false;
      MS.pend.clear();
      renderMods();
    }
  }
  // runChange hace un cambio de la cola. Devuelve null si al final no se ha llegado a hacer
  // (o se ha vuelto a apuntar), y si no { ok, failed, canceled }.
  async function runChange(job) {
    const { app, sub, unsub, title } = job, total = sub.length + unsub.length;
    const again = () => { MS.queue.unshift(job); };
    const drop = () => { // no se va a hacer: lo que quede de ese juego tampoco se podría
      const out = MS.queue.filter((x) => x.app === app);
      MS.queue = MS.queue.filter((x) => x.app !== app);
      for (const x of out) x.end(null);
    };
    if (total > 2) showProgress(total, title);
    try {
      const r = await api[job.noBackup ? "ModsChangeNoBackup" : "ModsChange"](app, sub, unsub);
      $("#m-progress").hidden = true;
      const failed = new Set((r.failed || []).map((f) => f.id));
      const done = [...sub, ...unsub].filter((id) => !failed.has(id)), one = done.length === 1 && !r.canceled && (modById(done[0]) || {}).title;
      const parts = [];
      if (one) parts.push(r.unsubscribed ? `«${one}» quitado` : `Suscrito a «${one}»`);
      else {
        if (r.subscribed) parts.push(plural(r.subscribed, "mod suscrito", "mods suscritos"));
        if (r.unsubscribed) parts.push(plural(r.unsubscribed, "suscripción quitada", "suscripciones quitadas"));
      }
      if (r.canceled) parts.push("parado a medias");
      if (job.undo && done.length) toast("Deshecho: como estaba");
      else if (r.unsubscribed && !r.canceled) {
        // quitar se deshace: se vuelve a poner lo quitado y se quita lo que se puso a cambio
        const out = unsub.filter((id) => !failed.has(id)), put = sub.filter((id) => !failed.has(id));
        undoToast(parts.join(" · "), () => changeMods(out, put, "Volviendo a como estaba…", { app, undo: true }));
      } else if (parts.length && !job.quiet) toast(parts.join(" · ") + (r.canceled && r.backup ? " · lo que tenías está en Presets, en las copias automáticas" : ""));
      if (failed.size) toast(`${plural(failed.size, "mod no se ha", "mods no se han")} podido cambiar. ${r.failed[0].title}: ${r.failed[0].error}`, "error", 0, { label: "Reintentar", fn: () => changeMods(sub.filter((id) => failed.has(id)), unsub.filter((id) => failed.has(id)), title, { app }) });
      if (r.backup) loadPresets(true);
      if (!r.canceled) for (const m of MS.search.mods) if (!failed.has(m.id)) { if (sub.includes(m.id)) m.subscribed = true; if (unsub.includes(m.id)) m.subscribed = false; }
      return { ok: true, failed, canceled: !!r.canceled };
    } catch (e) {
      $("#m-progress").hidden = true;
      const msg = errText(e), g = modGames().find((x) => x.appid === app);
      if (notOwnedErr(msg)) {
        // la cuenta abierta no tiene el juego: se ofrece cambiar a una que sí y seguir
        const own = ownersOf(app);
        if (!own.length) { toast(`Ninguna de tus cuentas guardadas tiene ${g ? g.name : "este juego"}`, "error"); drop(); return null; }
        const r = await ask({ title: "Hay que cambiar de cuenta", html: `<p>La cuenta abierta en Steam no tiene <b>${esc(g ? g.name : "este juego")}</b>. <b>${esc(display(own[0]))}</b> sí lo tiene.</p><p>Steam se cerrará un momento, entrará con ella y después se hará lo que has pedido.</p>`, ok: `Cambiar a ${display(own[0])} y seguir` });
        if (!r.ok || !(await switchToOwner(own[0], again))) drop();
        return null;
      }
      if (/no se ha podido guardar la copia/i.test(msg)) {
        const r = await ask({ title: "No se ha podido guardar la copia", html: `<p>${esc(msg)}.</p><p>Sin ella, para volver a como estabas tendrías que buscarlos en «Los que tuve antes».</p>`, ok: "Seguir sin copia", danger: true });
        if (r.ok) { job.noBackup = true; again(); return null; }
        return { ok: false };
      }
      if (gameOpenErr(msg)) {
        const r = await ask({ title: "Cierra el juego primero", html: `<p>${esc(msg)}.</p><p>En cuanto lo cierres se hace al momento: TurboGAMES se conecta solo para esto y se desconecta al terminar.</p>`, ok: "Ya lo he cerrado" });
        if (r.ok) { again(); return null; }
        drop();
      } else if (total === 1) {
        const r = await ask({ title: "No se ha podido hacer desde aquí", html: `<p>${esc(msg)}.</p><p>Puedes hacerlo en la página del mod dentro de Steam.</p>`, ok: "Abrir en Steam" });
        if (r.ok) api.OpenModInSteam(sub[0] || unsub[0]).catch(fail);
      } else toast(msg, "error");
      return { ok: false };
    }
  }

  // «Harmony», «Harmony y HugsLib», «Harmony, HugsLib y 3 más»
  function names(list, max = 3) {
    const t = list.map((m) => `<b>${esc(m.title || "Mod " + m.id)}</b>`), n = t.length;
    if (n > max) return t.slice(0, max - 1).join(", ") + ` y ${n - max + 1} más`;
    return n > 1 ? t.slice(0, -1).join(", ") + " y " + t[n - 1] : t[0] || "";
  }
  const needList = (list) => `<div class="prev-list">${list.map((m) => `<div><span>${esc(m.title || "Mod " + m.id)}</span><small>${m.size ? fmtBytes(m.size) : ""}</small></div>`).join("")}</div>`;
  // qué más hace falta para que esos mods funcionen. Se pregunta a Steam, pero como mucho 12 segundos.
  async function needsOf(app, ids) {
    let t;
    const late = new Promise((r) => { t = setTimeout(() => r(null), 12000); });
    const l = await Promise.race([api.ModNeeds(app, ids).catch(() => null), late]);
    clearTimeout(t);
    return l;
  }
  // los tuyos que necesitan alguno de esos (y los que necesitan a esos otros)
  function usersOf(ids) {
    const out = new Set(ids), res = [], mine = MS.list ? MS.list.mods.filter((m) => m.subscribed && (m.children || []).length) : [];
    for (let more = true; more;) {
      more = false;
      for (const m of mine) if (!out.has(m.id) && m.children.some((c) => out.has(c))) { out.add(m.id); res.push(m); more = true; }
    }
    return res;
  }

  async function subscribeIds(ids) {
    const doing = ids.some((id) => MS.pend.has(id)), app = MS.app;
    ids = ids.filter((id) => !(modById(id) || {}).subscribed && !MS.pend.has(id));
    if (!ids.length) { toast(doing ? "Ya se está haciendo" : "Ya estás suscrito"); return; }
    // primero se mira si necesitan otros mods: mientras, su botón da vueltas
    for (const id of ids) MS.pend.add(id);
    renderModList(); renderModDetail();
    const need = await needsOf(app, ids);
    for (const id of ids) MS.pend.delete(id);
    if (app !== MS.app) return; // se ha ido a otro juego antes de poder preguntarle
    const have = new Set(subscribedIds()), all = need || [];
    const lack = all.filter((m) => !m.missing && !have.has(m.id) && !MS.pend.has(m.id)), dead = all.filter((m) => m.missing && !have.has(m.id));
    for (const m of dead) MS.gone.add(m.id);
    const one = ids.length === 1 && (modById(ids[0]) || { id: ids[0], title: "este mod" }), size = [...ids.map((id) => modById(id) || {}), ...lack].reduce((s, m) => s + (m.size || 0), 0);
    const deadNote = dead.length ? `<div class="warn-box">También ${dead.length === 1 ? "necesita uno que ya no existe" : `necesitan ${dead.length} que ya no existen`} en el Workshop (${names(dead)}): puede que no funcione bien.</div>` : "";
    let plus = lack.map((m) => m.id);
    if (lack.length || ids.length > 3 || dead.length) {
      const g = modGame(), n = ids.length + lack.length;
      const r = await ask({
        title: one ? (lack.length ? `Necesita ${lack.length === 1 ? "otro mod" : `otros ${lack.length} mods`}` : `¿Suscribirse a ${one.title}?`) : `¿Suscribirse a ${ids.length} mods?`,
        html: (one && lack.length ? `<p><b>${esc(one.title)}</b> no funciona sin ${lack.length === 1 ? "este" : "estos"}:</p>${needList(lack)}` : !one && lack.length ? `<p>Además necesitan ${lack.length === 1 ? "este, que no tienes" : `estos ${lack.length}, que no tienes`}:</p>${needList(lack)}` : "") + deadNote +
          (size ? `<p>${n === 1 ? "Ocupa" : "En total ocupan"} unos <b>${fmtBytes(size)}</b>. Steam ${n === 1 ? "lo" : "los"} bajará ${g && g.installed ? "en cuanto pueda" : "cuando instales el juego"}.</p>` : ""),
        ok: lack.length ? `Añadir los ${n}` : "Suscribirse", alt: lack.length ? (one ? "Solo este" : `Solo los ${ids.length} elegidos`) : "",
      });
      if (!r.ok && !r.alt) { renderModList(); renderModDetail(); return; }
      if (r.alt) { plus = []; forgetNeeds(ids); }
    } else if (!need) toast("No se ha podido mirar si necesita otros mods: si falta alguno, saldrá un aviso arriba de la lista");
    changeMods([...ids, ...plus], [], "Suscribiendo a " + plural(ids.length + plus.length, "mod", "mods"));
  }
  // «2 mods necesitan otros que no tienes · Arreglar»
  async function fixNeeds(el) {
    const app = MS.app, bad = modLacks(MS.list);
    if (el) { el.disabled = true; el.textContent = "Mirando…"; }
    const l = await needsOf(app, bad.map((m) => m.id));
    if (app !== MS.app) return;
    if (!l) { MS.list && ($("#ml-head") || {}).lastHTML && ($("#ml-head").lastHTML = ""); renderModList(); toast("Steam no ha contestado a tiempo", "error", 0, { label: "Reintentar", fn: () => fixNeeds() }); return; }
    const have = new Set(subscribedIds());
    for (const m of l) if (m.missing) MS.gone.add(m.id);
    const lack = l.filter((m) => !m.missing && !have.has(m.id));
    if ($("#ml-head")) $("#ml-head").lastHTML = "";
    if (!lack.length) { renderModList(); toast("Lo que les falta ya no existe en el Workshop: no se puede arreglar"); return; }
    const r = await ask({ title: lack.length === 1 ? "Falta un mod" : `Faltan ${lack.length} mods`, html: `<p>${names(bad)} ${bad.length === 1 ? "no funciona" : "no funcionan"} sin ${lack.length === 1 ? "este" : "estos"}:</p>${needList(lack)}`, ok: lack.length === 1 ? "Añadirlo" : `Añadir los ${lack.length}` });
    if (r.ok) changeMods(lack.map((m) => m.id), [], "Suscribiendo a " + plural(lack.length, "mod", "mods")); else renderModList();
  }

  async function unsubscribeIds(ids, all) {
    ids = ids.filter((id) => (modById(id) || { subscribed: true }).subscribed && !MS.pend.has(id));
    if (!ids.length) return;
    const one = ids.length === 1 && modById(ids[0]), users = all ? [] : usersOf(ids);
    // uno suelto que no necesita nadie se quita sin preguntar: el aviso deja deshacerlo
    if (users.length || ids.length > 1) {
      const r = await ask({
        title: users.length ? (users.length === 1 ? "Lo necesita otro de tus mods" : `${one ? "Lo" : "Los"} necesitan ${users.length} de tus mods`) : all ? "¿Quitar todas las suscripciones?" : `¿Quitar ${ids.length} mods?`,
        html: (users.length ? `<p>Sin ${one ? `<b>${esc(one.title)}</b>` : "ellos"} ${users.length === 1 ? "puede dejar de funcionar" : "pueden dejar de funcionar"}:</p>${needList(users)}` : `<p>${all ? `Te quitarás de los <b>${ids.length}</b> mods de este juego.` : ""} Steam borrará sus archivos del disco.</p>`) + `<p>Se puede deshacer, y además se guarda antes una <b>copia automática</b> en Presets.</p>`,
        ok: users.length ? (one ? "Quitar solo este" : `Quitar solo los ${ids.length}`) : all ? "Quitar todo" : "Quitar", danger: true,
        alt: users.length ? (users.length === 1 ? "Quitar también ese" : `Quitar también esos ${users.length}`) : "",
      });
      if (!r.ok && !r.alt) return;
      if (r.alt) ids = [...ids, ...users.map((m) => m.id)]; else if (users.length) forgetNeeds(users.map((m) => m.id));
    }
    changeMods([], ids, all ? "Quitando todo…" : "Quitando mods…");
  }

  // juegos en los que, además de suscribirse, hay que marcar los mods dentro
  const INGAME = { 294100: "su menú «Mods»", 108600: "«Mods» del menú principal (o en cada partida)", 107410: "la pestaña «Mods» de su lanzador", 255710: "su «Administrador de contenido»", 281990: "su lanzador", 1158310: "su lanzador", 394360: "su lanzador", 236850: "su lanzador" };

  // exclusive: además quita los que no son suyos; play: al terminar espera a que se bajen y abre el juego
  let activating = false;
  async function activatePresets(list, exclusive, play) {
    if (activating) return; // un doble clic no pregunta dos veces
    activating = true;
    try { await askActivate(list, exclusive, play); } finally { activating = false; }
  }
  async function askActivate(list, exclusive, play) {
    // recién abierto el juego aún se están leyendo sus mods: se espera, que sin eso no se sabe qué sobra
    if (!MS.list || MS.list.connecting) {
      const app0 = MS.app;
      toast("Mirando qué mods tienes puestos…", "wait");
      for (let i = 0; i < 4 && MS.app === app0 && (!MS.list || MS.list.connecting); i++) await (modsRead || loadMods());
      if (MS.app !== app0) return;
    }
    if (!MS.list || MS.list.noGame) { toast("Necesitas tener el juego para activar sus mods", "error"); return; }
    if (!MS.list.live) {
      MS.connect.add(MS.app);
      await loadMods({ live: true });
      if (!MS.list || !MS.list.live) {
        const why = (MS.list || {}).liveError || "No se puede conectar con Steam";
        if (notOwnedErr(why) && ownersOf(MS.app).length) {
          const own = ownersOf(MS.app)[0];
          const r = await ask({ title: "Hay que cambiar de cuenta", html: `<p>La cuenta abierta en Steam no tiene este juego. <b>${esc(display(own))}</b> sí.</p><p>Steam se cerrará un momento, entrará con ella y después se activará el preset.</p>`, ok: `Cambiar a ${display(own)} y seguir` });
          if (r.ok) await switchToOwner(own, () => askActivate(list, exclusive, play));
          return;
        }
        toast(why + (gameOpenErr(why) ? "" : ". Sin eso no se sabe a qué estás suscrito."), "error", 0, { label: "Reintentar", fn: () => activatePresets(list, exclusive, play) });
        return;
      }
    }
    const app = MS.app, g = modGame();
    const want = new Set(list.flatMap((p) => p.mods.map((m) => m.id)));
    const subs = new Set(subscribedIds());
    const toSub = [...want].filter((id) => !subs.has(id));
    const toUnsub = exclusive ? [...subs].filter((id) => !want.has(id)) : [];
    const go = async (put, out) => {
      const r = put.length || out.length ? await changeMods(put, out, "Activando " + name, { quiet: play }) : { ok: true, failed: new Set() };
      if (!r || !r.ok || r.canceled) return;
      if (list.length > 1) { MS.pchecked.clear(); renderModBar(); renderModList(); }
      if (!play) return;
      const how = await waitMods(g, [...want].filter((id) => !r.failed.has(id) && !(modById(id) || {}).missing));
      if (how === "stop") { toast("Mods activados. El juego no se ha abierto"); return; }
      const now = gameById(app);
      if (now) playGame(now, activeAcc());
    };
    const name = list.length === 1 ? `«${list[0].name}»` : `${list.length} presets juntos`;
    if (!toSub.length && !toUnsub.length) {
      if (play) go([], []); else toast(exclusive ? "Ya tienes justo esos mods" : "Ya tienes todos sus mods");
      return;
    }
    const size = toSub.reduce((s, id) => s + ((MS.pmods.get(id) || modById(id) || {}).size || 0), 0);
    const fact = (n, cls, sign, one, many, extra) => n ? `<div class="fact"><b${cls ? ` class="${cls}"` : ""}>${sign}${n}</b><span>${n === 1 ? one : many}${extra || ""}</span></div>` : "";
    const html = `<div class="plan">${fact(toSub.length, "up", "+", "se pone", "se ponen", size ? " · " + fmtBytes(size) : "")}${fact(toUnsub.length, "down", "−", "se quita", "se quitan")}${fact(want.size - toSub.length, "", "", "ya lo tienes", "ya los tienes")}</div>
      ${toUnsub.length ? "<p>Se puede deshacer, y antes se guarda una <b>copia automática</b> de lo que tienes ahora.</p>" : ""}
      <p>${play ? (toSub.length ? "Cuando Steam termine de bajar los nuevos, se abre el juego." : "Después se abre el juego.") : toSub.length ? `Steam bajará los nuevos ${g && g.installed ? "en cuanto pueda" : "cuando instales el juego"}.` : ""}</p>
      ${INGAME[app] ? `<p class="note">${esc(g ? g.name : "Este juego")} pide además marcarlos en ${INGAME[app]}.</p>` : ""}`;
    const r = await ask({ title: `¿Activar ${name}?`, html, ok: play ? "Activar y jugar" : exclusive ? "Activar" : "Añadir", alt: exclusive && toUnsub.length && toSub.length ? "Solo añadir, sin quitar nada" : "" });
    if (r.alt) go(toSub, []); else if (r.ok) go(toSub, toUnsub);
  }

  // ---------- esperar a que Steam baje los mods ----------
  // Devuelve "ready", "play" (jugar sin esperar más) o "stop". Se mira en los archivos de Steam, sin conectarse.
  let waitRun = null;
  const WAIT = { every: 2000, slow: 75000 };
  async function waitMods(g, ids) {
    const look = () => api.ModsReady(g.appid, ids).catch(() => null);
    let r = ids.length ? await look() : null;
    if (!ids.length || (r && r.ready >= r.total)) return "ready";
    return new Promise((res) => {
      let best = r ? r.ready : 0, since = Date.now(), timer = null;
      const run = waitRun = { end(how) { if (waitRun !== run) return; waitRun = null; clearTimeout(timer); $("#m-progress").hidden = true; res(how); } };
      const draw = () => {
        const slow = Date.now() - since > WAIT.slow, off = !S.steam.running;
        $("#mg-title").textContent = "Bajando los mods…";
        $("#mg-text").innerHTML = off ? "Steam está cerrado: ábrelo para que siga bajándolos." : slow ? `Llevan un rato sin avanzar. Puede que Steam tenga las descargas paradas. Si juegas ya, lo normal es que las termine al abrir <b>${esc(g.name)}</b>.` : `En cuanto estén, se abre <b>${esc(g.name)}</b>.`;
        $("#mg-bar").style.width = Math.round(best / Math.max(1, ids.length) * 100) + "%";
        $("#mg-count").textContent = `Bajando ${Math.min(best + 1, ids.length)} de ${ids.length}`;
        const b = $("#mg-stop");
        b.disabled = false;
        b.textContent = "No jugar ahora";
        for (const id of ["#mg-more", "#mg-dl", "#mg-play"]) $(id).hidden = !slow && !off;
      };
      const tick = async () => {
        r = await look();
        if (waitRun !== run) return;
        if (r && r.ready >= r.total) { run.end("ready"); return; }
        if (r && r.ready > best) { best = r.ready; since = Date.now(); }
        draw();
        timer = setTimeout(tick, WAIT.every);
      };
      draw();
      $("#m-progress").hidden = false;
      timer = setTimeout(tick, WAIT.every);
    });
  }
  $("#mg-play").addEventListener("click", () => waitRun && waitRun.end("play"));
  $("#mg-dl").addEventListener("click", () => steamURL("open/downloads", "Se han abierto las descargas de Steam"));

  // ---------- crear, pegar y guardar presets ----------
  let presetDraft = null;
  function openPresetModal(draft, mode) {
    presetDraft = { ...draft, mode, preset: { ...draft.preset, mods: [...draft.preset.mods] } };
    const p = presetDraft.preset;
    $("#mpr-title").textContent = mode === "import" ? "Preset recibido" : "Nuevo preset";
    $("#mpr-name").value = p.name || "";
    $("#mpr-author").value = p.author || "";
    $("#mpr-from").value = mode === "import" ? (p.from || p.author || "") : (p.from || "");
    $("#mpr-tags").value = (p.tags || []).join(", ");
    $("#mpr-notes").value = p.notes || "";
    clearErrs($("#m-preset"));
    $("#mpr-more").open = !!folds["mpr-more"];
    $("#mpr-more .mini").textContent = mode === "import" && (p.from || p.author) ? "de " + (p.from || p.author) : "";
    // lo que te pasan se puede guardar y jugar de una vez; lo tuyo ya lo tienes puesto
    const play = mode === "import" && canPlay(p);
    $("#mpr-play").hidden = !play;
    $("#mpr-go").textContent = play ? "Solo guardarlo" : "Guardar preset";
    $("#mpr-go").className = `btn ${play ? "ghost" : "primary"} sm`;
    drawPresetDraft();
    $("#m-preset").hidden = false;
    focusSoon(() => $("#mpr-name"));
  }
  function drawPresetDraft() {
    const d = presetDraft, p = d.preset;
    const known = S.games && S.games.games.some((g) => g.appid === p.appid);
    $("#mpr-sum").innerHTML = `<div class="sum-box"><div class="tile">${ic("layers")}</div><div><b>${esc(p.game || "Juego " + p.appid)}</b>${plural(p.mods.length, "mod", "mods")}${d.size ? " · " + fmtBytes(d.size) : ""}${known ? "" : " · no tienes este juego en este PC"}</div></div>` +
      (d.warnings || []).map((w) => `<div class="warn-box">${esc(w)}</div>`).join("") +
      (d.mode === "import" ? `<p class="lead" style="margin:0 0 12px">${canPlay(p) ? "Si le das a «Guardar y jugar», verás qué mods se ponen y cuáles se quitan antes de cambiar nada." : "Guárdalo para tenerlo a mano: no se cambia nada hasta que lo actives."}</p>` : "");
    $("#mpr-mods").innerHTML = `<div class="field"><span>Mods</span><div class="prev-list">${p.mods.slice(0, 400).map((m) => `<div><span>${esc(m.title || "Mod " + m.id)}</span><small class="mono">${m.id}</small><button type="button" class="ibtn danger" data-drm="${m.id}" title="Quitar">${ic("x")}</button></div>`).join("")}${p.mods.length > 400 ? `<div><span>… y ${p.mods.length - 400} más</span></div>` : ""}</div></div>`;
  }
  $("#mpr-mods").addEventListener("click", (e) => {
    const b = e.target.closest("[data-drm]");
    if (!b || !presetDraft) return;
    presetDraft.preset.mods = presetDraft.preset.mods.filter((m) => m.id !== +b.dataset.drm);
    drawPresetDraft();
  });
  $("#mpr-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const d = presetDraft;
    if (!d) return;
    const p = { ...d.preset, name: $("#mpr-name").value.trim(), author: $("#mpr-author").value.trim(), from: $("#mpr-from").value.trim(), notes: $("#mpr-notes").value.trim(), tags: $("#mpr-tags").value.split(/[,\s]+/).map((t) => t.replace(/^#+/, "").trim()).filter(Boolean) };
    if (!p.name) { fieldErr($("#mpr-name"), "Ponle un nombre"); shake($("#m-preset")); return; }
    const long = p.tags.find((t) => [...t].length > 24);
    if (!fieldErr($("#mpr-tags"), long ? `«${long}» es muy larga: como mucho 24 letras` : new Set(p.tags.map((t) => t.toLowerCase())).size > 8 ? "Como mucho 8 etiquetas" : "")) { $("#mpr-more").open = true; shake($("#m-preset")); return; }
    const play = !!e.submitter && e.submitter.id === "mpr-play", btn = e.submitter || $("#mpr-go");
    btn.classList.add("busy");
    try {
      const saved = await api.SavePreset(p);
      $("#m-preset").hidden = true;
      presetDraft = null;
      await loadPresets(true);
      if (!play) toast(d.mode === "import" ? `Preset «${saved.name}» guardado` : "Preset guardado");
      openModGame(saved.appid, "presets");
      MS.sel = { kind: "preset", id: saved.id };
      setModTab("presets");
      if (play) activatePresets([saved], true, true);
    } catch (err) { fieldErr($("#mpr-name"), errText(err)); shake($("#m-preset")); }
    finally { btn.classList.remove("busy"); }
  });

  function newPresetFrom(ids, name) {
    if (!ids.length) return;
    const g = modGame();
    const mods = ids.map((id) => ({ id, title: (modById(id) || {}).title || "" }));
    const size = ids.reduce((s, id) => s + ((modById(id) || {}).size || 0), 0);
    const act = activeAcc();
    openPresetModal({ preset: { appid: MS.app, game: g ? g.name : "", name: name || "", author: act ? display(act) : "", from: "", tags: [], notes: "", mods, source: "propio" }, warnings: [], size }, "new");
  }

  function openPaste() {
    $("#mp-text").value = "";
    $("#mp-err").textContent = "";
    $("#m-paste").hidden = false;
    focusSoon(() => $("#mp-text"));
  }
  async function readPaste(fromFile) {
    const btn = fromFile ? $("#mp-file") : $("#mp-go");
    btn.classList.add("busy");
    try {
      const d = fromFile ? await api.ImportPresetFile() : await api.ParsePreset($("#mp-text").value);
      if (!d || !d.preset) return; // archivo no elegido
      $("#m-paste").hidden = true;
      openPresetModal(d, "import");
    } catch (e) {
      $("#mp-err").textContent = errText(e);
      $("#mp-err").classList.add("bad");
      $("#m-paste").hidden = false;
      shake($("#m-paste"));
    } finally { btn.classList.remove("busy"); }
  }
  $("#mp-go").addEventListener("click", () => readPaste(false));
  $("#mp-file").addEventListener("click", () => readPaste(true));
  $("#mp-text").addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); readPaste(false); } });

  async function copyPreset(p, full) {
    try {
      const t = await api.PresetText(p.id, full);
      await api.CopyText(t);
      if (full && t.length > 1900) toast("Preset copiado. Es largo: si el chat no lo deja, usa «Copiar solo el código» o «Guardar como archivo»");
      else toast(full ? "Preset copiado: pégalo en el chat" : "Código copiado: pégalo en el chat");
      if ((p.notes || "").length > 500) toast("Sus notas son largas: a quien lo pegue le llegarán las primeras 500 letras. En «Guardar como archivo» van enteras.");
    } catch (e) { fail(e); }
  }

  // una sola forma de compartir, con lo que hace cada una
  function shareMenu(p, x, y) {
    showMenu([
      { head: `Compartir «${p.name}»` },
      { icon: "copy", label: "Copiar para un chat", desc: "La lista con enlaces y un código. Quien tenga TurboGAMES lo pega y listo; los demás ven qué mods son.", fn: () => copyPreset(p, true) },
      { icon: "link", label: "Copiar solo el código", desc: "Mucho más corto, para chats que cortan los mensajes. Solo sirve con TurboGAMES.", fn: () => copyPreset(p, false) },
      { icon: "file", label: "Guardar como archivo…", desc: "Para listas muy largas: se manda el archivo y se suelta encima de TurboGAMES.", fn: () => api.ExportPresetFile(p.id).then((ok) => { if (ok) toast("Preset guardado"); }).catch(fail) },
      { icon: "layers", label: "Copiar la lista para un servidor", desc: p.appid === 108600 ? "Las líneas WorkshopItems= y Mods= para el archivo de ajustes del servidor." : "Los números de los mods separados por punto y coma, como los piden los servidores.", fn: () => copyServer(p) },
    ], x, y);
  }
  async function copyServer(p) {
    try {
      const r = await api.PresetServerList(p.id);
      await api.CopyText(r.text);
      const n = (r.missing || []).length;
      if (n) toast(`Lista copiada, pero ${n === 1 ? "falta el nombre interno de 1 mod que no está bajado" : `faltan los nombres internos de ${n} mods que no están bajados`} en este PC: ${r.missing.slice(0, 3).join(", ")}${n > 3 ? "…" : ""}`, "error");
      else toast("Lista copiada: pégala en los ajustes del servidor");
    } catch (e) { fail(e); }
  }

  function presetMenu(p, x, y) {
    const noGame = MS.list && MS.list.noGame;
    showMenu([
      { head: p.name },
      canPlay(p) ? { icon: "play", label: "Activar y jugar", fn: () => activatePresets([p], true, true), disabled: noGame } : null,
      { icon: "layers", label: "Activar sin jugar", fn: () => activatePresets([p], true), disabled: noGame },
      { icon: "plus", label: "Añadir los que me faltan, sin quitar nada", fn: () => activatePresets([p], false), disabled: noGame },
      "-",
      { icon: "share", label: "Compartir…", fn: () => setTimeout(() => shareMenu(p, x, y), 0) },
      { icon: "copy", label: "Duplicar", fn: async () => { try { const s = await api.SavePreset({ ...p, id: "", auto: false, name: p.name + " (copia)" }); await loadPresets(true); MS.sel = { kind: "preset", id: s.id }; MS.trail = []; renderMods(); } catch (e) { fail(e); } } },
      { icon: "trash", label: "Borrar", danger: true, fn: () => deletePreset(p) },
    ].filter(Boolean), x, y);
  }
  async function deletePreset(p) {
    const was = copyOf(p);
    try {
      await api.DeletePreset(p.id);
      if (MS.sel && MS.sel.id === p.id) { MS.sel = null; MS.trail = []; }
      MS.pchecked.delete(p.id);
      await loadPresets();
      undoToast(`Preset «${p.name}» borrado`, () => restorePreset(was));
    } catch (e) { fail(e); }
  }

  const modPage = (id) => "https://steamcommunity.com/sharedfiles/filedetails/?id=" + id;
  const modNews = (id) => rt.BrowserOpenURL("https://steamcommunity.com/sharedfiles/filedetails/changelog/" + id);
  function modMenu(m, x, y) {
    showMenu([
      { head: m.title },
      m.subscribed ? { icon: "minus", label: "Quitar", danger: true, fn: () => unsubscribeIds([m.id]) } : { icon: "plus", label: m.removed ? "Volver a suscribirse" : "Suscribirse", fn: () => subscribeIds([m.id]) },
      { icon: "layers", label: "Añadir a un preset…", fn: () => setTimeout(() => toPresetMenu([m.id], x, y), 0) },
      "-",
      { icon: "open", label: "Abrir en Steam", fn: () => api.OpenModInSteam(m.id).catch(fail) },
      { icon: "globe", label: "Abrir en el navegador", fn: () => rt.BrowserOpenURL(modPage(m.id)) },
      { icon: "clock", label: "Ver qué trae cada actualización", fn: () => modNews(m.id) },
      m.installed && m.dir ? { icon: "folder", label: "Abrir su carpeta", fn: () => api.OpenFolder(m.dir).catch(fail) } : null,
      { icon: "copy", label: "Copiar el enlace", fn: () => api.CopyText(modPage(m.id)).then(() => toast("Enlace copiado")).catch(fail) },
    ].filter(Boolean), x, y);
  }

  // ---------- eventos de la pestaña ----------
  $("#mod-game").addEventListener("change", (e) => openModGame(+e.target.value));
  $("#mod-back").addEventListener("click", goModHome);
  $("#mod-tab").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setModTab(b.dataset.v); });
  {
    const inp = $("#mod-q");
    const r = debounce(() => {
      if (!MS.home && MS.tab === "search") return;
      visKeep = !MS.home && MS.tab === "subs" ? visibleMods() : null;
      try { renderModList(); renderModBar(); } finally { visKeep = null; }
    }, 60);
    inp.addEventListener("input", () => { MS.q = inp.value; inp.parentElement.classList.toggle("has", !!inp.value); r(); });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !MS.home && MS.tab === "search") { e.preventDefault(); runSearch(); }
      if (e.key === "Escape" && inp.value) { e.stopPropagation(); clearModQ(); if (!MS.home && MS.tab === "search") { if (MS.search.q) runSearch(); } else { renderModList(); renderModBar(); } }
    });
  }
  // selects del orden
  $("#mod-sortbox").addEventListener("change", (e) => {
    const id = e.target.id, v = e.target.value;
    if (id === "ms-sort") { MS.search.sort = v; MS.search.userSort = true; store.set("modSort", v); runSearch(); }
    else if (id === "ms-days") { MS.search.days = +v; store.set("modDays", +v); runSearch(); }
    else if (id === "mf-sort") { if (MS.f.state === "history") MS.f.hsort = v; else { MS.f.sort = v; store.set("modListSort", v); } renderModBar(); renderModList(); }
    else if (id === "mh-sort") { MS.h.sort = v; store.set("modHomeSort", v); renderModBar(); renderModList(); }
    else if (id === "mp-sort") { MS.p.sort = v; store.set("modPresetSort", v); renderModBar(); renderModList(); }
  });
  $("#mod-fbtn").addEventListener("click", () => { MS.fopen = !MS.fopen; renderModBar(); });
  // etiqueta a los elegidos, y etiqueta del Workshop escrita a mano en la búsqueda
  document.addEventListener("keydown", (e) => {
    const id = e.target && e.target.id;
    if ((id !== "mod-bulk-tag" && id !== "ms-tagin") || (e.key !== "Enter" && e.key !== ",")) return;
    e.preventDefault();
    const t = e.target.value.replace(/^#+/, "").trim();
    if (!t) return;
    if (id === "ms-tagin") { e.target.value = ""; if (!MS.search.tags.includes(t)) MS.search.tags.push(t); runSearch(); return; }
    if (/[\s,#]/.test(t)) { toast("Sin espacios, comas ni #: usa una palabra o guiones", "error"); return; }
    const n = MS.checked.size;
    e.target.value = "";
    tagMods([...MS.checked], [t], []).then((ok) => {
      if (ok) toast(`#${t} puesta a ${plural(n, "mod", "mods")}`);
      else { const i = $("#mod-bulk-tag"); if (i && !i.value) i.value = t; }
    });
  });

  async function modAction(act, el) {
    const m = MS.sel && MS.sel.kind === "mod" ? modById(MS.sel.id) : null;
    switch (act) {
      case "connect": MS.connect.add(MS.app); loadMods({ live: true }); break;
      case "switch-owner": switchToOwner(ownersOf(MS.app)[0]); break;
      case "switch-owner-menu": { const r = el.getBoundingClientRect(); ownerMenu(r.left, r.bottom + 4); break; }
      case "reload": MS.info.clear(); loadMods(); break;
      case "paste": openPaste(); break;
      case "import": readPaste(true); break;
      case "save-all": newPresetFrom(subscribedIds(), ""); break;
      case "to-preset": { const r = el.getBoundingClientRect(); toPresetMenu([...MS.checked], r.left, r.top - 260); break; }
      case "mod-to-preset": if (m) { const r = el.getBoundingClientRect(); toPresetMenu([m.id], r.left, r.bottom + 4); } break;
      case "card-back": cardBack(); break;
      case "home-all": MS.homeAll = true; renderModList(); break;
      case "presets-retry": loadPresets(); break;
      case "fix-needs": fixNeeds(el); break;
      case "hide-needs": forgetNeeds(modLacks(MS.list).map((x) => x.id)); renderModList(); break;
      case "chg": MS.chgOpen = !MS.chgOpen; renderModList(); break;
      case "hide-chg": { const c = modChanges(MS.list); if (c) { MS.seen[MS.app] = Math.max(...c.list.map((x) => x.t)); store.set("modChgSeen", MS.seen); } MS.chgOpen = false; renderModList(); break; }
      case "p-sync": case "p-clean": {
        const p = MS.sel && presetById(MS.sel.id);
        if (!p) break;
        const sync = act === "p-sync", mods = sync ? subscribedIds().map((id) => ({ id, title: (modById(id) || {}).title || "" })) : p.mods.filter((x) => !(MS.pmods.get(x.id) || {}).missing);
        if (!mods.length) { toast(sync ? "Ahora no tienes ningún mod de este juego" : "Ya no existe ninguno de sus mods: bórralo si no lo quieres", "error"); break; }
        remakePreset(p, mods, sync ? `«${p.name}» tiene ahora lo que tienes puesto` : `${plural(p.mods.length - mods.length, "mod quitado", "mods quitados")} de «${p.name}»`);
        break;
      }
      case "new-preset": newPresetFrom(subscribedIds(), ""); break;
      case "sub-checked": subscribeIds([...MS.checked]); break;
      case "unsub-checked": unsubscribeIds([...MS.checked]); break;
      case "uncheck": clearPicks(); renderModBar(); markRows(); break;
      case "pick-list": MS.pickOpen = !MS.pickOpen; renderBulk(); if (MS.pickOpen) focusSoon(() => $("#pick-q")); break;
      case "check-all": {
        const g = drawn[+el.dataset.g];
        if (!g) break;
        const all = g.mods.every((x) => MS.checked.has(x.id));
        for (const x of g.mods) pick(x.id, !all);
        renderModBar(); markRows();
        break;
      }
      case "bulk-untag": {
        const ids = [...MS.checked];
        const tags = [...new Set(ids.flatMap((id) => (modById(id) || {}).myTags || []))];
        if (!tags.length) { toast("Los elegidos no tienen etiquetas tuyas"); break; }
        const r = el.getBoundingClientRect();
        showMenu([{ head: "Quitar a los elegidos…" }, ...tags.map((t) => ({ icon: "x", label: "#" + t, fn: () => untagMods(ids, t) }))], r.left - 160, r.top - 60 - tags.length * 34);
        break;
      }
      case "clear-filters": clearFilters(); break;
      case "close-filters": MS.fopen = false; renderModBar(); break;
      case "all-tags": { const k = el.dataset.k; if (MS.allTags.has(k)) MS.allTags.delete(k); else MS.allTags.add(k); renderModBar(); break; }
      case "subs-menu": {
        const r = el.getBoundingClientRect(), subs = subscribedIds();
        showMenu([{ head: "Mods de este juego" },
          { icon: "save", label: "Guardar lo que tengo como preset", fn: () => newPresetFrom(subscribedIds(), ""), disabled: !subs.length },
          { icon: "paste", label: "Pegar un preset…", fn: openPaste },
          { icon: "file", label: "Abrir un archivo de preset…", fn: () => readPaste(true) },
          { icon: "refresh", label: "Volver a leer mis mods", fn: () => { MS.info.clear(); loadMods(); } },
          "-",
          { icon: "trash", label: `Quitar todas las suscripciones (${subs.length})…`, danger: true, fn: () => unsubscribeIds(subscribedIds(), true), disabled: !subs.length },
        ], r.right - 260, r.bottom + 4);
        break;
      }
      case "search-menu": {
        const r = el.getBoundingClientRect();
        showMenu([{ head: "Workshop" },
          { icon: "globe", label: "Abrir el Workshop en el navegador", fn: () => rt.BrowserOpenURL("https://steamcommunity.com/app/" + MS.app + "/workshop/") },
          { icon: "refresh", label: "Volver a buscar", fn: () => runSearch() },
        ], r.right - 270, r.bottom + 4);
        break;
      }
      case "new-menu": {
        const r = el.getBoundingClientRect();
        showMenu([{ head: "Nuevo preset" },
          { icon: "save", label: "Con lo que tengo ahora", fn: () => newPresetFrom(subscribedIds(), ""), disabled: !subscribedIds().length },
          { icon: "paste", label: "Pegar uno que me han pasado…", fn: openPaste },
          { icon: "file", label: "Abrir un archivo (.txt o del lanzador de Arma 3)…", fn: () => readPaste(true) },
        ], r.right - 300, r.bottom + 4);
        break;
      }
      case "unsub-all": unsubscribeIds(subscribedIds(), true); break;
      case "activate-checked": activatePresets([...MS.pchecked].map(presetById).filter(Boolean), true); break;
      case "puncheck": MS.pchecked.clear(); renderModBar(); renderModList(); break;
      case "tab-search": setModTab("search"); break;
      case "tab-presets": setModTab("presets"); break;
      case "search-more": runSearch(true); break;
      case "search-retry": runSearch(); break;
      case "search-clear": clearModQ(); runSearch(); break;
      case "workshop-web": rt.BrowserOpenURL("https://steamcommunity.com/app/" + MS.app + "/workshop/"); break;
      case "mod-steam": if (m) api.OpenModInSteam(m.id).catch(fail); break;
      case "mod-web": if (m) rt.BrowserOpenURL("https://steamcommunity.com/sharedfiles/filedetails/?id=" + m.id); break;
      case "mod-folder": if (m && m.dir) api.OpenFolder(m.dir).catch(fail); break;
      case "info-retry": if (m) { MS.info.delete(m.id); renderModDetail(); } break;
      case "desc-more": { const d = $("#md-desc"); if (d) { d.classList.add("open"); el.remove(); } break; }
      case "sub-req": {
        const d = m && MS.info.get(m.id);
        if (d && d.required) { const subs = new Set(subscribedIds()); subscribeIds(d.required.filter((r) => !subs.has(r.id) && !r.missing).map((r) => r.id)); }
        break;
      }
    }
  }

  let lastCheck = null; // para elegir varios seguidos con Mayús
  function modClick(e) {
    const t = e.target;
    const url = t.closest("[data-url]");
    if (url) { e.preventDefault(); rt.BrowserOpenURL(url.dataset.url); return; }
    const hg = t.closest("[data-mgame]");
    if (hg) { openModGame(+hg.dataset.mgame); return; }
    const hp = t.closest("[data-home-preset]");
    if (hp) { const p = presetById(hp.dataset.homePreset); if (p) { openModGame(p.appid, "presets"); MS.sel = { kind: "preset", id: p.id }; setModTab("presets"); } return; }
    const fc = t.closest("[data-fk]");
    if (fc) { onFilterChip(fc.dataset.fk, fc.dataset.fv); return; }
    const rf = t.closest("[data-rmf]");
    if (rf) { removeFilter(rf.dataset.rmf); return; }
    const gal = t.closest("[data-gal]");
    if (gal) { const d = MS.sel && MS.info.get(MS.sel.id); if (d && d.gallery && d.gallery.length) openLightbox(d.gallery, +gal.dataset.gal); return; }
    if (t.classList.contains("ckz")) return; // el margen de la casilla: ya la marca el navegador
    const ck = t.closest("[data-check]");
    if (ck) {
      const id = +ck.dataset.check;
      const vis = MS.shown; // tal como se ven: van por grupos
      if (e.shiftKey && lastCheck != null && vis.includes(lastCheck)) {
        const [a, b] = [vis.indexOf(lastCheck), vis.indexOf(id)].sort((x, y) => x - y);
        for (const x of vis.slice(a, b + 1)) pick(x, ck.checked);
      } else pick(id, ck.checked);
      lastCheck = id;
      renderModBar();
      markRows();
      return;
    }
    const unp = t.closest("[data-unpick]");
    if (unp) { pick(+unp.dataset.unpick, false); renderModBar(); markRows(); return; }
    const vw = t.closest("#mod-views [data-v]");
    if (vw) { MS.view = vw.dataset.v; store.set("modView", MS.view); renderModBar(); renderModList(); return; }
    const pck = t.closest("[data-pcheck]");
    if (pck) { if (pck.checked) MS.pchecked.add(pck.dataset.pcheck); else MS.pchecked.delete(pck.dataset.pcheck); renderModBar(); $("#mod-list").classList.toggle("picking", MS.pchecked.size > 0); pck.closest(".pcard").classList.toggle("checked", pck.checked); return; }
    const stag = t.closest("[data-stag]");
    if (stag) { MS.search.tags = MS.search.tags.filter((x) => x !== stag.dataset.stag); runSearch(); return; }
    const wtag = t.closest("[data-wtag]");
    if (wtag) {
      const tg = wtag.dataset.wtag;
      if (MS.tab === "search") { if (!MS.search.tags.includes(tg)) { MS.search.tags.push(tg); runSearch(); } }
      else { if (!MS.f.wtags.includes(tg)) MS.f.wtags.push(tg); if (MS.f.state === "history") MS.f.state = "all"; if (MS.tab === "presets") setModTab("subs"); else { renderModBar(); renderModList(); } }
      return;
    }
    const mun = t.closest("[data-muntag]");
    if (mun) { const m = MS.sel && modById(MS.sel.id); if (m) untagMods([m.id], mun.dataset.muntag); return; }
    const nw = t.closest("[data-news]");
    if (nw) { modNews(+nw.dataset.news); return; }
    const sub = t.closest("[data-sub]");
    if (sub) { subscribeIds([+sub.dataset.sub]); return; }
    const uns = t.closest("[data-unsub]");
    if (uns) { unsubscribeIds([+uns.dataset.unsub]); return; }
    const mm = t.closest("[data-mmenu]");
    if (mm) { const m = modById(+mm.dataset.mmenu); const r = mm.getBoundingClientRect(); if (m) modMenu(m, r.left - 210, r.bottom + 4); return; }
    const pm = t.closest("[data-pmenu]");
    if (pm) { const p = presetById(pm.dataset.pmenu); const r = pm.getBoundingClientRect(); if (p) presetMenu(p, r.left - 230, r.bottom + 4); return; }
    const pp = t.closest("[data-pplay]");
    if (pp) { const p = presetById(pp.dataset.pplay); if (p) activatePresets([p], true, true); return; }
    const pa = t.closest("[data-pact]");
    if (pa) { const p = presetById(pa.dataset.pact); if (p) activatePresets([p], true); return; }
    const psh = t.closest("[data-pshare]");
    if (psh) { const p = presetById(psh.dataset.pshare), r = psh.getBoundingClientRect(); if (p) shareMenu(p, r.right - 330, r.bottom + 4); return; }
    const pad = t.closest("[data-padd1]");
    if (pad) { const p = presetById(MS.sel && MS.sel.id); if (p) addToPreset(p, [+pad.dataset.padd1]); return; }
    const prm = t.closest("[data-prm]");
    if (prm) {
      const p = presetById(MS.sel && MS.sel.id);
      if (!p) return;
      if (p.mods.length <= 1) { toast("Un preset necesita al menos un mod: bórralo si ya no lo quieres", "error"); return; }
      const x = p.mods.find((x) => x.id === +prm.dataset.prm);
      if (x) setPresetMods(p, p.mods.filter((y) => y !== x), `«${(MS.pmods.get(x.id) || {}).title || x.title || "Mod " + x.id}» quitado de «${p.name}»`);
      return;
    }
    const pun = t.closest("[data-puntag]");
    if (pun) { const p = presetById(MS.sel && MS.sel.id); if (p) { const was = copyOf(p), tg = pun.dataset.puntag; patchPreset(p, { tags: (p.tags || []).filter((x) => x !== tg) }, true).then((s) => { if (s) undoToast(`Etiqueta #${tg} quitada`, () => restorePreset(was)); }); } return; }
    const gp = t.closest("[data-goto-preset]");
    if (gp) { openCard({ kind: "preset", id: gp.dataset.gotoPreset }, { from: true }); return; }
    const rm = t.closest("[data-rmod]");
    if (rm) {
      const id = +rm.dataset.rmod;
      const prev = MS.sel && MS.info.get(MS.sel.id);
      const found = modById(id) || (prev && prev.required ? prev.required.find((x) => x.id === id) : null);
      openCard({ kind: "mod", id }, { from: !!rm.closest("#mod-detail"), mod: found || { id, title: "Mod " + id, tags: [], children: [] } });
      return;
    }
    const act = t.closest("[data-mact]");
    if (act) { modAction(act.dataset.mact, act); return; }
    const row = t.closest("[data-mod]");
    if (row) { openCard({ kind: "mod", id: +row.dataset.mod }); return; }
    const card = t.closest("[data-preset]");
    if (card) openCard({ kind: "preset", id: card.dataset.preset });
  }
  for (const id of ["#mod-list", "#mod-detail", "#mod-live", "#mod-filters", "#mod-active", "#mod-actions", "#mod-bulk", "#mod-sortbox", "#mod-views"]) $(id).addEventListener("click", modClick);
  // buscador de la lista de elegidos
  document.addEventListener("input", (e) => {
    if (e.target.id !== "pick-q") return;
    MS.pickQ = e.target.value;
    const box = $("#pick-items");
    if (box) box.innerHTML = pickItems();
  });
  $("#mod-list").addEventListener("contextmenu", (e) => {
    const row = e.target.closest("[data-mod]"), card = e.target.closest("[data-preset]");
    if (row) { e.preventDefault(); const m = modById(+row.dataset.mod); if (m) modMenu(m, e.clientX, e.clientY); }
    else if (card) { e.preventDefault(); const p = presetById(card.dataset.preset); if (p) presetMenu(p, e.clientX, e.clientY); }
  });
  $("#mod-list").addEventListener("dblclick", (e) => {
    const card = e.target.closest("[data-preset]");
    if (card && !e.target.closest("button,input,label")) { const p = presetById(card.dataset.preset); if (p) activatePresets([p], true, canPlay(p)); }
  });
  // fichas: se guardan al salir de cada campo
  $("#mod-detail").addEventListener("change", (e) => {
    const p = MS.sel && MS.sel.kind === "preset" && presetById(MS.sel.id);
    if (!p) return;
    const v = e.target.value.trim();
    if (e.target.id === "pd-name") { if (!v) { e.target.value = p.name; toast("El preset necesita un nombre", "error"); return; } patchPreset(p, { name: v }).then(() => { const h = $("#mod-detail .d-title h2"); if (h) h.textContent = v; }); }
    if (e.target.id === "pd-author") patchPreset(p, { author: v });
    if (e.target.id === "pd-from") patchPreset(p, { from: v });
    if (e.target.id === "pd-notes") patchPreset(p, { notes: v });
    if (e.target.id.startsWith("pd-") && e.target.id !== "pd-tag") e.target.defaultValue = e.target.value; // ya no está a medias
  });
  $("#mod-detail").addEventListener("keydown", (e) => {
    if (["pd-name", "pd-author", "pd-from"].includes(e.target.id) && e.key === "Enter") e.target.blur();
    if ((e.target.id === "pd-tag" || e.target.id === "md-tag") && (e.key === "Enter" || e.key === ",")) {
      e.preventDefault();
      const t = e.target.value.replace(/^#+/, "").trim();
      if (!t) return;
      if (/[\s,#]/.test(t)) { toast("Sin espacios, comas ni #: usa una palabra o guiones", "error"); return; }
      if (e.target.id === "md-tag") {
        const m = MS.sel && modById(MS.sel.id);
        if (!m) return;
        if ((m.myTags || []).length >= 8) { toast("Como mucho 8 etiquetas por mod", "error"); return; }
        e.target.value = "";
        tagMods([m.id], [t], []).then((ok) => { const i = $("#md-tag"); if (i && !ok && !i.value) i.value = t; focusBack(i); });
        return;
      }
      const p = MS.sel && presetById(MS.sel.id);
      if (!p) return;
      if ((p.tags || []).some((x) => x.toLowerCase() === t.toLowerCase())) { e.target.value = ""; return; }
      if ((p.tags || []).length >= 8) { toast("Como mucho 8 etiquetas", "error"); return; }
      e.target.value = "";
      patchPreset(p, { tags: [...(p.tags || []), t] }, true).then((ok) => { const i = $("#pd-tag"); if (i && !ok && !i.value) i.value = t; focusBack(i); });
    }
  });
  // al salir de la ventana (para ir a Steam a jugar, por ejemplo) se suelta la
  // conexión con Steam: mientras está, Steam cree que el juego está abierto
  let dropTimer = null;
  function dropSteamSoon() {
    clearTimeout(dropTimer);
    dropTimer = setTimeout(() => {
      if (document.hasFocus() || MS.busy || !MS.link.on) return;
      api.WorkshopDisconnect().catch(() => { });
    }, 1500);
  }
  window.addEventListener("blur", dropSteamSoon);
  document.addEventListener("visibilitychange", () => { if (document.hidden) dropSteamSoon(); });
  window.addEventListener("focus", () => clearTimeout(dropTimer));
  // la conexión con Steam se abre solo para lo que la necesita y se cierra sola al poco
  rt.EventsOn("workshop-link", (l) => {
    MS.link = l || { appid: 0, on: false };
    if (S.view === "mods") renderModTop();
  });

  // los datos de los mods (y los nombres de los autores) llegan después, por
  // tandas: se juntan con lo que hay y se vuelve a dibujar, sin pedir nada más
  const metaQueue = new Set();
  const applyMeta = debounce(async () => {
    if (!MS.list || !MS.app) { metaQueue.clear(); return; }
    const all = [...MS.list.mods, ...(MS.list.history || []), ...MS.search.mods];
    const ids = metaQueue.size ? [...metaQueue].filter((id) => all.some((m) => m.id === id) || MS.pmods.has(id)) : all.map((m) => m.id);
    metaQueue.clear();
    if (!ids.length) return;
    let d;
    try { d = await api.ModsCached(ids); } catch { return; }
    const by = new Map((d || []).map((m) => [m.id, m]));
    const keys = ["title", "author", "owner", "preview", "size", "updated", "tags", "votesUp", "votesDown", "score", "hasVotes", "subscriptions", "comments", "children", "missing", "banned", "collection", "known"];
    for (const m of all) {
      const x = by.get(m.id);
      if (!x || !x.known) continue;
      mhay.delete(m);
      for (const k of keys) if (x[k] !== undefined && !(k === "author" && !x[k])) m[k] = x[k];
    }
    for (const x of d || []) if (MS.pmods.has(x.id) && x.known) MS.pmods.set(x.id, x);
    if (S.view === "mods" && !MS.home) { renderModBar(); renderModList(); renderModDetail(); }
  }, 250);
  rt.EventsOn("mods-meta", (p) => {
    if (p && p.ids) for (const id of p.ids) metaQueue.add(id);
    if (p && MS.list && p.appid === MS.app && typeof p.left === "number") MS.list.pending = p.left;
    applyMeta();
  });

  // ---------- bóveda ----------
  async function refreshVault() {
    try { S.vault = await api.VaultState(); } catch { }
    if (!S.vault.unlocked) { S.secrets.clear(); S.reveal.clear(); }
    renderVaultBtn();
  }

  function strength(pw) {
    let s = 0;
    if (pw.length >= 8) s++;
    if (pw.length >= 12) s++;
    if (pw.length >= 16) s++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
    if (/\d/.test(pw)) s++;
    if (/[^\w\s]/.test(pw)) s++;
    const lvl = pw.length < 12 ? 0 : Math.min(4, Math.max(1, Math.round(s * 4 / 6)));
    return { lvl, label: ["Muy corta", "Débil", "Aceptable", "Buena", "Muy buena"][lvl], color: ["var(--bad)", "var(--bad)", "var(--warn)", "var(--ok)", "var(--ok)"][lvl] };
  }

  // then: qué se hace al abrirla; cancel: qué se hace si se cierra la ventana sin abrirla
  let vaultThen = null, vaultCancel = null;
  function openVault(mode, then, cancel) {
    if (mode === "create" && S.vault.damaged) { // hay bóveda, pero no se puede leer: no se crea otra encima
      if (!S.vault.rescue) { toast("No se puede leer la bóveda: " + S.vault.damaged + ". No se ha borrado nada: el archivo sigue en la carpeta de datos.", "error"); return; }
      mode = "rescue";
    }
    vaultThen = then || null;
    vaultCancel = cancel || null;
    const m = $("#m-vault"), f = $("#mv-form"), go = $("#mv-go");
    m.dataset.mode = mode;
    go.className = "btn primary sm";
    const pwField = (id, label, auto) => `<label class="field"><span>${label}</span><div class="pw"><input id="${id}" type="password" spellcheck="false" autocomplete="${auto || "off"}"><button type="button" class="ibtn" data-eye="${id}" title="Mostrar">${ic("eye")}</button></div></label>`;
    if (mode === "create") {
      $("#mv-title").textContent = "Crear la bóveda";
      f.innerHTML = `<div class="v-hero"><div class="tile">${ic("shield")}</div><p>Guarda las contraseñas de tus cuentas cifradas en este PC. Elige una contraseña maestra: no se guarda en ningún sitio y, si la olvidas, no hay forma de recuperar lo que haya dentro.</p></div>
        ${pwField("mv-a", "Contraseña maestra", "new-password")}<div class="strength"><i id="mv-str"></i></div><div class="hint" id="mv-strt">Al menos 12 caracteres. Mejor una frase larga que no uses en otro sitio.</div><div style="height:12px"></div>
        ${pwField("mv-b", "Repítela", "new-password")}<div class="hint" id="mv-err"></div>`;
      go.textContent = "Crear bóveda";
      if (S.vault.rescue) {
        f.insertAdjacentHTML("afterbegin", `<div class="warn-box" style="margin-bottom:14px">Hay una copia de una bóveda anterior en este PC. <button type="button" class="btn ghost xs" id="mv-rescue">Recuperarla</button></div>`);
        $("#mv-rescue").onclick = () => openVault("rescue", vaultThen, vaultCancel);
      }
    } else if (mode === "unlock") {
      $("#mv-title").textContent = "Abrir la bóveda";
      f.innerHTML = `<div class="v-hero"><div class="tile">${ic("lock")}</div><p>Escribe la contraseña maestra. Se cerrará sola tras ${S.settings.lockMinutes || 5} min sin usarla.</p></div>${pwField("mv-a", "Contraseña maestra", "current-password")}<div class="hint" id="mv-err"></div>`;
      go.textContent = "Abrir";
    } else if (mode === "rescue") {
      $("#mv-title").textContent = "Recuperar la bóveda";
      f.innerHTML = `<div class="v-hero"><div class="tile">${ic("shield")}</div><p>El archivo de la bóveda no se puede leer, pero TurboGAMES guarda siempre la versión anterior y está entera. Escribe tu contraseña maestra para volver a ella: solo puede faltarle el último cambio. El archivo dañado se queda guardado al lado.</p></div>${pwField("mv-a", "Contraseña maestra", "current-password")}<div class="hint" id="mv-err"></div>`;
      go.textContent = "Recuperar";
    } else if (mode === "change") {
      $("#mv-title").textContent = "Cambiar la contraseña maestra";
      f.innerHTML = `${pwField("mv-o", "Contraseña maestra actual", "current-password")}${pwField("mv-a", "Nueva contraseña maestra", "new-password")}<div class="strength"><i id="mv-str"></i></div><div class="hint" id="mv-strt">Al menos 12 caracteres.</div><div style="height:12px"></div>${pwField("mv-b", "Repite la nueva", "new-password")}<div class="hint" id="mv-err"></div>`;
      go.textContent = "Cambiar";
    } else if (mode === "destroy") {
      $("#mv-title").textContent = "Borrar la bóveda";
      f.innerHTML = `<div class="warn-box red">Se borrarán para siempre todas las contraseñas, correos y notas privadas guardadas. Las cuentas siguen en la lista.</div>${pwField("mv-a", "Contraseña maestra para confirmar", "current-password")}<div class="hint" id="mv-err"></div>`;
      go.textContent = "Borrar la bóveda";
      go.className = "btn danger-solid sm";
    }
    wireEyes(f);
    const a = $("#mv-a");
    if (a && $("#mv-str")) a.addEventListener("input", () => {
      const s = strength(a.value);
      $("#mv-str").style.width = (a.value ? (s.lvl + 1) * 20 : 0) + "%";
      $("#mv-str").style.background = s.color;
      $("#mv-strt").textContent = a.value ? s.label + (a.value.length < 12 ? ` · faltan ${12 - a.value.length} caracteres` : "") : "Al menos 12 caracteres. Mejor una frase larga que no uses en otro sitio.";
    });
    m.hidden = false;
    focusSoon(() => $("#mv-o") || a);
  }

  async function submitVault(e) {
    e.preventDefault();
    const m = $("#m-vault"), mode = m.dataset.mode, go = $("#mv-go");
    const val = (id) => ($(id) ? $(id).value : "");
    const err = (t) => { $("#mv-err").textContent = t; $("#mv-err").classList.add("bad"); const c = $(".modal-card", m); c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake"); };
    const a = val("#mv-a"), b = val("#mv-b");
    if ((mode === "create" || mode === "change") && a.length < 12) return err("La contraseña maestra debe tener al menos 12 caracteres.");
    if ((mode === "create" || mode === "change") && a !== b) return err("Las dos contraseñas no coinciden.");
    if (mode === "change" && !val("#mv-o")) return err("Escribe la contraseña maestra actual.");
    if (mode === "change" && val("#mv-o") === a) return err("La nueva es igual que la actual.");
    if ((mode === "create" || mode === "change") && a.trim() !== a) return err("La contraseña maestra no puede empezar ni acabar con un espacio.");
    if (!a) return err("Escribe la contraseña maestra.");
    go.classList.add("busy");
    try {
      if (mode === "create") S.vault = await api.VaultCreate(a);
      else if (mode === "unlock") S.vault = await api.VaultUnlock(a);
      else if (mode === "rescue") S.vault = await api.VaultRescue(a);
      else if (mode === "change") S.vault = await api.VaultChangeMaster(val("#mv-o"), a);
      else if (mode === "destroy") S.vault = await api.VaultDestroy(a);
      m.hidden = true;
      vaultCancel = null;
      S.secrets.clear(); S.reveal.clear();
      renderVaultBtn();
      toast({ create: "Bóveda creada", rescue: "Bóveda recuperada", unlock: "Bóveda abierta", change: "Contraseña maestra cambiada", destroy: "Bóveda borrada" }[mode]);
      await loadAccounts();
      const then = vaultThen; vaultThen = null;
      if (then && S.vault.unlocked) then();
    } catch (ex) {
      err(errText(ex));
      const i = $("#mv-o") || $("#mv-a"); if (i) { i.select(); i.focus(); }
    } finally { go.classList.remove("busy"); }
  }

  let popTimer = null;
  function openVaultPop() {
    const pop = $("#vault-pop");
    if (!pop.hidden) { closePop(); return; }
    const draw = () => {
      const left = Math.max(0, S.vault.locksIn | 0);
      const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, "0");
      pop.innerHTML = `<div class="pop-head"><div class="tile">${ic("unlock")}</div><div><b>Bóveda abierta</b><span>Se cierra sola en ${mm}:${ss}</span></div></div>
        <button class="mi" data-v="lock">${ic("lock")}Cerrar ahora</button>
        <button class="mi" data-v="change">${ic("key")}Cambiar la contraseña maestra</button>
        <hr><button class="mi danger" data-v="destroy">${ic("trash")}Borrar la bóveda…</button>`;
    };
    draw();
    const r = $("#wb-vault").getBoundingClientRect();
    pop.style.top = r.bottom + 6 + "px";
    pop.style.left = Math.max(8, Math.min(window.innerWidth - 292, r.right - 280)) + "px";
    pop.hidden = false;
    clearInterval(popTimer);
    popTimer = setInterval(() => { S.vault.locksIn = Math.max(0, (S.vault.locksIn || 0) - 1); draw(); }, 1000);
    pop.onclick = async (e) => {
      const b = e.target.closest("[data-v]");
      if (!b) return;
      closePop();
      if (b.dataset.v === "lock") { S.vault = await api.VaultLock(); S.secrets.clear(); S.reveal.clear(); renderVaultBtn(); renderAccDetail(); toast("Bóveda cerrada"); }
      else openVault(b.dataset.v);
    };
  }
  function closePop() { $("#vault-pop").hidden = true; clearInterval(popTimer); }

  async function vaultClick() {
    await refreshVault();
    if (S.vault.damaged) {
      openVault("create"); // enseña cómo recuperarla
      return;
    }
    if (!S.vault.exists) openVault("create");
    else if (!S.vault.unlocked) openVault("unlock");
    else openVaultPop();
  }

  // datos de acceso de una cuenta
  let secretFor = null;
  async function editSecret(a) {
    await refreshVault();
    if (!S.vault.exists) { openVault("create", () => editSecret(a)); return; }
    if (!S.vault.unlocked) { openVault("unlock", () => editSecret(a)); return; }
    let e;
    try { e = await api.VaultGet(a.name); } catch (err) { toast(errText(err), "error"); return; }
    secretFor = a;
    $("#ms-title").textContent = "Datos de acceso de " + display(a);
    $("#ms-pass").value = e.password || "";
    $("#ms-email").value = e.email || "";
    $("#ms-epass").value = e.emailPassword || "";
    $("#ms-rec").value = e.recovery || "";
    $("#ms-notes").value = e.notes || "";
    wireEyes($("#m-secret"));
    clearErrs($("#m-secret"));
    secretOrig = secretValues();
    $("#ms-clear").hidden = !(e.password || e.email || e.emailPassword || e.recovery || e.notes);
    $("#m-secret").hidden = false;
    focusSoon(() => $("#ms-pass"));
  }
  let secretOrig = "";
  const secretValues = () => JSON.stringify(["#ms-pass", "#ms-email", "#ms-epass", "#ms-rec", "#ms-notes"].map((i) => $(i).value));
  function secretCheck() {
    const email = $("#ms-email").value.trim(), rec = $("#ms-rec").value.trim(), epass = $("#ms-epass").value;
    let ok = fieldErr($("#ms-email"), emailError(email));
    ok = fieldErr($("#ms-rec"), recoveryError(rec)) && ok;
    ok = fieldErr($("#ms-epass"), epass && !email ? "Falta el correo de esta contraseña" : "") && ok;
    fieldErr($("#ms-pass"), spaceHint($("#ms-pass").value), true);
    return ok;
  }
  // escribir aquí cuenta como usar la bóveda: que no se cierre a medias
  let touched = 0;
  $("#m-secret").addEventListener("input", () => {
    if (Date.now() - touched < 20000 || !S.vault.unlocked) return;
    touched = Date.now();
    api.VaultTouch().then((v) => { S.vault = v; }).catch(() => { });
  });
  async function saveSecret(ev, clear, sure) {
    if (ev) ev.preventDefault();
    const a = secretFor;
    if (!a) return;
    if (clear && !sure && !(await confirmBox("¿Borrar sus datos de acceso?", `<p>Se borrarán la contraseña, el correo, el código de recuperación y las notas privadas de <b>${esc(display(a))}</b>.</p>`, "Borrar", true))) return;
    if (!clear && !secretCheck()) { shake($("#m-secret")); return; }
    if (!clear && secretValues() === secretOrig) { secretOrig = ""; $("#m-secret").hidden = true; return; }
    const e = clear ? {} : { password: $("#ms-pass").value, email: $("#ms-email").value.trim(), emailPassword: $("#ms-epass").value, recovery: $("#ms-rec").value.trim().toUpperCase(), notes: $("#ms-notes").value };
    if (!clear && !sure && !e.password && !e.email && !e.emailPassword && !e.recovery && !e.notes && secretOrig.replace(/[\[\]",]/g, "") !== "") {
      if (!(await confirmBox("¿Dejarla sin datos?", `<p>Has vaciado todos los campos: se borrará lo que había guardado de <b>${esc(display(a))}</b>.</p>`, "Borrar", true))) return;
    }
    try {
      await api.VaultSet(a.name, e);
      S.secrets.delete(a.key);
      secretOrig = "";
      $("#m-secret").hidden = true;
      toast(clear || (!e.password && !e.email && !e.recovery && !e.notes && !e.emailPassword) ? "Datos de acceso borrados" : "Guardado en la bóveda");
      await loadAccounts();
    } catch (err) {
      const msg = errText(err);
      if (!/cerrada/i.test(msg)) { toast(msg, "error"); return; }
      // se ha cerrado mientras se escribía: se abre y se sigue donde estaba, sin perder nada
      const back = () => { $("#m-secret").hidden = false; };
      $("#m-secret").hidden = true;
      openVault("unlock", () => { back(); saveSecret(null, clear, true); }, back);
    }
  }

  // ---------- añadir / olvidar ----------
  function openAdd(why) {
    const lead = $("#m-add .lead");
    lead.dataset.normal = lead.dataset.normal || lead.textContent;
    lead.textContent = typeof why === "string" ? why : lead.dataset.normal;
    $("#ma-name").value = "";
    $("#ma-pass").value = "";
    clearErrs($("#m-add"));
    const v = S.vault;
    $("#ma-pass").disabled = false;
    $("#ma-note").textContent = !v.exists ? "La contraseña se guardará cifrada: primero te pediré crear la bóveda." : !v.unlocked ? "Para guardar la contraseña te pediré abrir la bóveda." : "La contraseña se guarda cifrada en la bóveda.";
    wireEyes($("#m-add"));
    $("#m-add").hidden = false;
    focusSoon(() => $("#ma-name"));
  }
  // addCheck comprueba el formulario de añadir y dice qué cuenta sería
  function addCheck() {
    const inp = $("#ma-name"), name = inp.value.trim();
    let msg = accountNameError(name);
    const dup = !msg && S.accounts.find((x) => x.key === name.toLowerCase());
    if (dup && !dup.hidden) msg = `Ya la tienes en la lista${dup.persona && dup.persona !== dup.name ? " (" + dup.persona + ")" : ""}`;
    fieldErr(inp, msg);
    if (!msg && dup && dup.hidden) fieldErr(inp, "Estaba oculta: volverá a la lista", true);
    return { name, ok: !msg, dup };
  }
  async function addManual(andEnter) {
    const { name, ok, dup } = addCheck();
    const pass = $("#ma-pass").value;
    if (!ok) { shake($("#m-add")); $("#ma-name").focus(); return; }
    if (pass && pass.trim() === "") { fieldErr($("#ma-pass"), "La contraseña no puede ser solo espacios"); shake($("#m-add")); return; }
    if (dup && dup.hasSecret && pass) {
      if (!(await confirmBox("¿Cambiar su contraseña guardada?", `<p><b>${esc(display(dup))}</b> ya tiene una contraseña en la bóveda. Se cambiará por la nueva.</p>`, "Cambiarla"))) return;
    }
    const doIt = async () => {
      try {
        const res = await api.AddManualAccount(name);
        if (pass) {
          const prev = dup && S.vault.unlocked ? await api.VaultGet(name).catch(() => ({})) : {};
          await api.VaultSet(name, { ...prev, password: pass });
        }
        $("#m-add").hidden = true;
        await loadAccounts();
        const a = S.accounts.find((x) => x.key === name.toLowerCase());
        if (a) {
          clearAccFilters(); // que se vea, aunque hubiera una búsqueda puesta
          S.accSel = "";
          selectAccount(a.key);
          renderAccounts();
          selectAccount(a.key, true);
          if (andEnter) switchTo(a);
          else toast(res && res.restored ? `${display(a)} vuelve a la lista` : `${name} guardada`);
        }
      } catch (e) { fieldErr($("#ma-name"), errText(e)); $("#m-add").hidden = false; shake($("#m-add")); }
    };
    if (pass && !S.vault.unlocked) {
      $("#m-add").hidden = true;
      openVault(S.vault.exists ? "unlock" : "create", doIt, () => {
        $("#ma-note").textContent = "No se ha guardado nada todavía: abre la bóveda para guardar la contraseña, o borra la contraseña para guardar solo la cuenta.";
        $("#m-add").hidden = false;
      });
      return;
    }
    doIt();
  }

  let forgetFor = null;
  function openForget(a, o) { // o: las opciones que ya se habían elegido
    forgetFor = a;
    const kept = a.hasSecret && S.vault.exists;
    $("#mf-title").textContent = "¿Olvidar " + display(a) + "?";
    $("#mf-text").innerHTML = a.inSteam
      ? `Se quitará de la lista de TurboGAMES. Como Steam la sigue recordando, si no marcas la primera opción quedará en «Ocultas».`
      : `Se quitará de la lista de TurboGAMES.${kept ? " Si no borras sus datos de la bóveda, quedará en «Ocultas» para que puedas volver a ellos." : ""}`;
    $("#mf-steam-row").hidden = !a.inSteam;
    $("#mf-steam").checked = !!(o && o.steam);
    $("#mf-vault-row").hidden = !kept;
    $("#mf-vault").checked = kept && !!(o && o.vault);
    const note = () => {
      $("#mf-lose").hidden = !$("#mf-vault").checked || $("#mf-vault-row").hidden;
      const on = $("#mf-steam").checked && S.steam.running;
      $("#mf-note").hidden = !on;
      $("#mf-note").innerHTML = on ? `Steam se cerrará un momento para olvidarla y volverá a abrirse${a.active ? ", sin entrar en ninguna cuenta (es la que está abierta ahora)" : ""}.${S.steam.runningApp ? " <b>También se cerrará el juego que tienes abierto.</b>" : ""}` : "";
    };
    $("#mf-steam").onchange = $("#mf-vault").onchange = note;
    note();
    $("#m-forget").hidden = false;
  }
  async function doForget() {
    const a = forgetFor;
    if (!a) return;
    const o = { steam: a.inSteam && $("#mf-steam").checked, vault: a.hasSecret && S.vault.exists && $("#mf-vault").checked };
    if (o.vault && !S.vault.unlocked) { $("#m-forget").hidden = true; const back = () => openForget(a, o); openVault("unlock", back, back); return; }
    if (o.steam && (S.switching || S.steam.switching)) { toast("Espera a que termine el cambio de cuenta", "error"); return; }
    const btn = $("#mf-go");
    btn.classList.add("busy");
    try {
      await api.ForgetAccount(a.name, o);
      $("#m-forget").hidden = true;
      const kept = a.hasSecret && S.vault.exists && !o.vault;
      toast(o.steam ? `Steam ha olvidado ${display(a)}${kept ? ". Está en «Ocultas»: su contraseña sigue en la bóveda" : ""}` : a.inSteam || kept ? `${display(a)} está ahora en «Ocultas»` : `${display(a)} olvidada`);
      S.secrets.delete(a.key);
      await loadAccounts();
    } catch (e) { toast(errText(e), "error"); }
    finally { btn.classList.remove("busy"); }
  }

  // ---------- confirmación ----------
  // ask enseña una pregunta y devuelve { ok, alt, checked }.
  function ask({ title, html, ok, danger, alt, check }) {
    return new Promise((resolve) => {
      const m = $("#m-confirm");
      $("#mc-title").textContent = title;
      $("#mc-text").innerHTML = html;
      const go = $("#mc-go"), altB = $("#mc-alt");
      go.textContent = ok;
      go.className = "btn sm " + (danger ? "danger-solid" : "primary");
      altB.hidden = !alt;
      altB.textContent = alt || "";
      $("#mc-check-row").hidden = !check;
      $("#mc-check").checked = false;
      $("#mc-check-t").textContent = check || "";
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        obs.disconnect();
        m.hidden = true;
        resolve({ ok: v === "ok", alt: v === "alt", checked: v !== "no" && $("#mc-check").checked });
      };
      go.onclick = () => finish("ok");
      altB.onclick = () => finish("alt");
      const obs = new MutationObserver(() => { if (m.hidden) finish("no"); });
      obs.observe(m, { attributes: true, attributeFilter: ["hidden"] });
      m.hidden = false;
      focusSoon(() => go);
    });
  }
  async function confirmBox(title, html, okLabel, danger) {
    return (await ask({ title, html, ok: okLabel, danger })).ok;
  }

  // ---------- errores en los formularios ----------
  function fieldErr(input, msg, soft) {
    const field = input.closest(".field");
    let h = field && field.querySelector(".hint.ferr");
    if (field && !h) { h = document.createElement("div"); h.className = "hint ferr"; field.appendChild(h); }
    if (h) { h.textContent = msg || ""; h.hidden = !msg; h.classList.toggle("bad", !soft); h.classList.toggle("caps", !!soft); }
    input.classList.toggle("bad", !!msg && !soft);
    return !msg || soft;
  }
  function clearErrs(root) {
    $$(".hint.ferr, .hint.caps", root).forEach((h) => { h.textContent = h.classList.contains("ferr") ? "" : h.textContent; h.hidden = true; });
    $$(".bad", root).forEach((i) => { if (!i.classList.contains("hint")) i.classList.remove("bad"); });
  }
  function shake(m) { const c = $(".modal-card", m); c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake"); }

  // las mismas reglas que comprueba Go (accountNameError)
  function accountNameError(n) {
    if (!n) return "Escribe el usuario de Steam";
    if (n.includes("@")) return "Es el usuario con el que entras en Steam, no el correo";
    if (/\s/.test(n)) return "El usuario de Steam no lleva espacios";
    if (n.length < 3) return "El usuario de Steam tiene al menos 3 caracteres";
    if (n.length > 64) return "El usuario de Steam tiene como mucho 64 caracteres";
    if (!/^[A-Za-z0-9_]+$/.test(n)) return "El usuario de Steam solo lleva letras sin acentos, números y _";
    return "";
  }
  function emailError(v) {
    if (!v) return "";
    const at = v.lastIndexOf("@");
    if (at < 1 || !v.slice(at + 1).includes(".") || /[\s,;]/.test(v) || v.endsWith(".")) return "Ese correo no parece válido";
    return "";
  }
  function recoveryError(v) {
    if (!v) return "";
    return /^R\d{5}$/i.test(v) ? "" : "Es una R y 5 números, como R12345";
  }
  const spaceHint = (v) => v && v !== v.trim() ? "Ojo: empieza o acaba con un espacio" : "";

  // aviso de Bloq Mayús en los campos de contraseña
  function capsHint(input, on) {
    const field = input.closest(".field");
    if (!field) return;
    let h = field.querySelector(".hint.capslock");
    if (!h && on) { h = document.createElement("div"); h.className = "hint caps capslock"; h.textContent = "Bloq Mayús está activado"; field.appendChild(h); }
    if (h) h.hidden = !on;
  }
  for (const ev of ["keydown", "keyup"]) {
    document.addEventListener(ev, (e) => { if (e.target.matches && e.target.matches(".pw input") && e.getModifierState) capsHint(e.target, e.getModifierState("CapsLock")); });
  }
  document.addEventListener("focusout", (e) => { if (e.target.matches && e.target.matches(".pw input")) capsHint(e.target, false); });

  // ---------- ajustes ----------
  function openSettings() {
    const s = S.settings;
    drawDir();
    $("#s-silent").checked = !!s.startSilent;
    $("#s-confirm").checked = s.confirmSwitch !== false;
    $("#s-wsauto").checked = !s.workshopManual;
    $("#s-taskbar").checked = !!s.taskbarAccounts;
    setSeg("#s-after", s.afterSwitch || "nada");
    setSeg("#s-lock", String(s.lockMinutes || 5));
    setSeg("#s-clip", String(s.clipSeconds || 20));
    $("#s-ver").textContent = "TurboGAMES " + (S.version || "");
    $("#s-saved").classList.remove("on");
    $("#m-settings").hidden = false;
  }
  function drawDir() {
    const dir = S.settings.steamDir || "";
    $("#s-dir").textContent = dir || (S.steam.found ? S.steam.dir + " (automática)" : "No encontrada");
    $("#s-dir-auto").hidden = !dir;
  }
  function setSeg(sel, v) { $$(sel + " button").forEach((b) => b.classList.toggle("on", b.dataset.v === v)); }
  const segVal = (sel) => { const b = $(sel + " button.on"); return b ? b.dataset.v : ""; };
  // cada ajuste se guarda al tocarlo; si no se puede, vuelve a como estaba y se dice
  async function saveSettings(patch) {
    const s = { ...S.settings, startSilent: $("#s-silent").checked, confirmSwitch: $("#s-confirm").checked, workshopManual: !$("#s-wsauto").checked, taskbarAccounts: $("#s-taskbar").checked, afterSwitch: segVal("#s-after"), lockMinutes: +segVal("#s-lock"), clipSeconds: +segVal("#s-clip"), ...patch };
    s.steamDir = s.steamDir || "";
    const moved = s.steamDir !== (S.settings.steamDir || "");
    try {
      S.steam = await api.SaveSettings(s);
      S.settings = s;
      $("#s-saved").classList.add("on");
      savedSettings();
    } catch (e) { toast(errText(e), "error"); openSettings(); return; }
    if (!moved) { refreshVault(); return; }
    drawDir();
    S.games = null; gameMap.clear(); gameEls.clear();
    setView(S.view);
    await loadAccounts();
    ensureGames(true);
  }
  const savedSettings = debounce(() => $("#s-saved").classList.remove("on"), 1400);

  // ---------- menú contextual ----------
  function showMenu(items, x, y) {
    const m = $("#ctx");
    m.innerHTML = items.map((it, i) => {
      if (it === "-") return "<hr>";
      if (it.head) return `<div class="ch">${esc(it.head)}</div>`;
      return `<button data-i="${i}" class="${it.danger ? "danger" : ""}${it.desc ? " two" : ""}"${it.disabled ? " disabled" : ""}>${it.html || ic(it.icon) + (it.desc ? `<span>${esc(it.label)}<small>${esc(it.desc)}</small></span>` : esc(it.label))}</button>`;
    }).join("");
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + "px";
    m.style.top = Math.max(56, Math.min(y, window.innerHeight - r.height - 8)) + "px";
    m.onclick = (e) => {
      const b = e.target.closest("button[data-i]");
      if (!b) return;
      m.hidden = true;
      const it = items[+b.dataset.i];
      if (it && it.fn) it.fn();
    };
  }
  const closeMenu = () => { $("#ctx").hidden = true; };

  // ---------- avisos ----------
  // act pone un botón en el aviso ({ label, fn }): «Deshacer», «Reintentar»…
  function toast(text, kind = "ok", secs, act) {
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.innerHTML = ic(kind === "error" ? "alert" : kind === "secret" ? "lock" : kind === "wait" ? "clock" : "check") + `<span>${esc(sinJerga(text))}</span>${act ? `<button class="tact">${esc(act.label)}</button>` : ""}`;
    let dur = act ? 8000 : kind === "error" ? 6000 : 2800;
    if (kind === "secret" && secs) {
      dur = Math.min(secs, 8) * 1000;
      const bar = document.createElement("i");
      bar.className = "bar";
      bar.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: dur, easing: "linear", fill: "forwards" });
      el.appendChild(bar);
    }
    const bye = () => { if (el.gone) return; el.gone = true; el.classList.add("out"); setTimeout(() => el.remove(), 260); if (act && act.end) act.end(); };
    if (act) el.querySelector(".tact").onclick = () => { bye(); act.fn(); };
    $("#toasts").appendChild(el);
    // con el ratón encima no se va: da tiempo a pulsar el botón
    let t = setTimeout(bye, dur);
    if (act) { el.onmouseenter = () => clearTimeout(t); el.onmouseleave = () => { t = setTimeout(bye, 2500); }; }
    return bye;
  }
  // lo último que se ha quitado se puede deshacer con el botón del aviso o con Ctrl+Z
  let undo = null;
  function undoToast(text, fn) {
    if (undo) undo.close();
    const u = {};
    const run = async () => {
      if (undo === u) undo = null;
      try { await fn(); } catch (e) { toast(errText(e), "error"); }
    };
    u.close = toast(text, "ok", 0, { label: "Deshacer", fn: run, end: () => { if (undo === u) undo = null; } });
    u.run = () => { undo = null; u.close(); run(); };
    undo = u;
  }
  window.avisar = (t) => toast(t, "error");

  function wireEyes(root) {
    $$("[data-eye]", root).forEach((b) => {
      const inp = $("#" + b.dataset.eye);
      inp.type = "password";
      b.innerHTML = ic("eye");
      b.onclick = () => { const show = inp.type === "password"; inp.type = show ? "text" : "password"; b.innerHTML = ic(show ? "eyeoff" : "eye"); b.title = show ? "Ocultar" : "Mostrar"; };
    });
  }

  // ---------- carga ----------
  async function loadAccounts() {
    try { S.accounts = await api.Accounts() || []; }
    catch (e) { toast("No se pudieron leer las cuentas: " + errText(e), "error", 0, { label: "Reintentar", fn: loadAccounts }); }
    renderAccounts();
    renderPills();
    if (S.view === "games" && S.games) { renderGameAccSelect(); renderGameDetail(); }
  }
  const loadAccountsSoon = debounce(loadAccounts, 300);

  async function refreshStatus() {
    try { S.steam = await api.Status(); } catch { }
    renderPills();
  }

  async function openSteam() {
    try { await api.OpenSteam(); } catch (e) { toast(errText(e), "error"); }
  }

  // ---------- eventos de la interfaz ----------
  $("#wb-min").addEventListener("click", () => rt.WindowMinimise());
  $("#wb-max").addEventListener("click", () => rt.WindowToggleMaximise());
  $("#wb-close").addEventListener("click", () => rt.Quit());
  $(".titlebar").addEventListener("dblclick", (e) => { if (!e.target.closest("button,.pill,.nav")) rt.WindowToggleMaximise(); });
  $("#wb-settings").addEventListener("click", openSettings);
  $("#wb-steam").addEventListener("click", openSteam);
  $("#wb-vault").addEventListener("click", (e) => { e.stopPropagation(); vaultClick(); });
  $$("#nav button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));

  // buscadores
  for (const [id, key, render] of [["acc-q", "accQ", () => renderAccounts()], ["game-q", "gameQ", () => renderGames(true)]]) {
    const inp = $("#" + id);
    // al buscar otra cosa se empieza por arriba: el primero que sale suele ser el bueno
    const r = debounce(() => { $(id === "game-q" ? "#game-scroll" : "#acc-scroll").scrollTop = 0; render(); }, 60);
    inp.addEventListener("input", () => { S[key] = inp.value; inp.parentElement.classList.toggle("has", !!inp.value); r(); });
    inp.addEventListener("keydown", (e) => { if (e.key === "Escape" && inp.value) { e.stopPropagation(); inp.value = ""; S[key] = ""; inp.parentElement.classList.remove("has"); render(); }
      // de buscar a la lista sin coger el ratón: desde ahí, flechas para moverse e Intro para abrir
      if ((e.key === "Enter" || e.key === "ArrowDown") && !e.isComposing) { e.preventDefault(); e.stopPropagation(); render(); inp.blur(); }
    });
  }
  $$("[data-clear]").forEach((b) => b.addEventListener("click", () => { const i = $("#" + b.dataset.clear); i.value = ""; i.dispatchEvent(new Event("input")); i.focus(); if (i.id === "mod-q" && !MS.home && MS.tab === "search" && MS.search.q) runSearch(); }));

  $("#acc-filter").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.accFilter = b.dataset.v; renderAccounts(); });
  $("#acc-more").addEventListener("click", () => { showAccOpts(!S.accOpen); if (S.accOpen && S.accounts.length <= MANY) $("#acc-q").focus(); });
  $("#acc-clear").addEventListener("click", () => { clearAccFilters(); renderAccounts(); });
  $("#acc-nosteam").addEventListener("click", (e) => { if (e.target.closest("[data-act]")) { S.onlyAccounts = false; setView(S.view); } });
  $("#ns-accounts").addEventListener("click", () => { S.onlyAccounts = true; setView("accounts"); loadAccounts(); });
  $("#game-more").addEventListener("click", () => { S.gameOpen = !S.gameOpen; renderGames(); });
  $("#game-clear").addEventListener("click", () => { clearGameFilters(); renderGames(); });
  $("#acc-tag").addEventListener("change", (e) => { S.accTag = e.target.value; renderAccounts(); });
  $("#acc-sort").addEventListener("change", (e) => { S.accSort = e.target.value; store.set("accSort", S.accSort); renderAccounts(); });
  $("#acc-add").addEventListener("click", () => openAdd());
  $("#game-filter").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.gameFilter = b.dataset.v; renderGames(); });
  $("#game-acc").addEventListener("change", (e) => { S.gameAcc = e.target.value; renderGames(); });
  $("#game-sort").addEventListener("change", (e) => { S.gameSort = e.target.value; store.set("gameSort", S.gameSort); renderGames(); });
  $("#game-tag").addEventListener("change", (e) => { S.gameTag = e.target.value; renderGames(); });

  // tarjetas de cuenta
  const grid = $("#acc-grid");
  grid.addEventListener("click", (e) => {
    const add = e.target.closest("[data-act=add]");
    if (add) { openAdd(); return; }
    if (e.target.closest("[data-act=acc-clear]")) { clearAccFilters(); renderAccounts(); return; }
    const card = e.target.closest(".acc[data-key]");
    if (!card) return;
    const a = accByKey(card.dataset.key);
    const act = e.target.closest("[data-act]");
    if (act && act.dataset.act === "switch") { selectAccount(a.key); switchTo(a); return; }
    if (act && act.dataset.act === "menu") { const r = act.getBoundingClientRect(); selectAccount(a.key); accMenu(a, r.left - 200, r.bottom + 4); return; }
    selectAccount(a.key);
  });
  // arrastrar una tarjeta la cambia de sitio
  let drag = null; // { key } de una cuenta, o { mod } de un mod
  const unmark = () => $$(".drop-a, .drop-b, .drop-in").forEach((el) => el.classList.remove("drop-a", "drop-b", "drop-in"));
  document.addEventListener("dragend", () => { drag = null; unmark(); $("#mod-tray").hidden = true; $$(".dragging").forEach((el) => el.classList.remove("dragging")); });
  grid.addEventListener("dragstart", (e) => {
    const card = e.target.closest(".acc[data-key]");
    if (!card || S.accFilter !== "all" || S.accTag || S.accQ) { e.preventDefault(); return; }
    drag = { key: card.dataset.key };
    e.dataTransfer.setData("text/plain", card.dataset.key);
    e.dataTransfer.effectAllowed = "move";
    card.classList.add("dragging");
  });
  // en qué lado de qué tarjeta cae
  function accDrop(e) {
    const card = e.target.closest(".acc[data-key]");
    if (!card) return null;
    const r = card.getBoundingClientRect();
    return { card, after: e.clientX > r.left + r.width / 2 };
  }
  grid.addEventListener("dragover", (e) => {
    if (!drag || !drag.key) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const d = accDrop(e);
    unmark();
    if (d && d.card.dataset.key !== drag.key) d.card.classList.add(d.after ? "drop-b" : "drop-a");
  });
  grid.addEventListener("drop", (e) => {
    if (!drag || !drag.key) return;
    e.preventDefault();
    const d = accDrop(e), key = drag.key;
    unmark(); drag = null;
    if (!d || d.card.dataset.key === key) return;
    const keys = visibleAccounts().map((a) => a.key).filter((k) => k !== key);
    moveAcc(key, keys.indexOf(d.card.dataset.key) + (d.after ? 1 : 0));
  });
  grid.addEventListener("dblclick", (e) => {
    const card = e.target.closest(".acc[data-key]");
    if (!card || e.target.closest("button")) return;
    const a = accByKey(card.dataset.key);
    if (a && !a.active) switchTo(a);
  });
  grid.addEventListener("contextmenu", (e) => {
    const card = e.target.closest(".acc[data-key]");
    if (!card) return;
    e.preventDefault();
    const a = accByKey(card.dataset.key);
    selectAccount(a.key);
    accMenu(a, e.clientX, e.clientY);
  });

  // panel de la cuenta
  const det = $("#acc-detail");
  det.addEventListener("click", async (e) => {
    const a = accByKey(S.accSel);
    if (!a) return;
    const cf = e.target.closest("[data-copy-field]");
    if (cf) {
      if (await copyField(a, cf.dataset.copyField)) { cf.classList.add("done"); cf.innerHTML = ic("check"); setTimeout(() => { cf.classList.remove("done"); cf.innerHTML = ic("copy"); }, 1400); }
      return;
    }
    const rv = e.target.closest("[data-reveal]");
    if (rv) {
      const k = a.key + ":" + rv.dataset.reveal;
      if (S.reveal.has(k)) S.reveal.delete(k); else S.reveal.add(k);
      clearTimeout(revealTimer);
      revealTimer = setTimeout(coverSecrets, 30000); // que no se quede a la vista
      api.VaultTouch().then((v) => { S.vault = v; }).catch(() => { });
      $("#d-access").innerHTML = accessHTML(a, S.secrets.get(a.key) || {});
      return;
    }
    const un = e.target.closest("[data-untag]");
    if (un) {
      const tags = (a.tags || []).filter((t) => t !== un.dataset.untag);
      const was = a.tags;
      if (await patchAccount(a, { tags })) { renderAccDetail(); renderAccounts(); undoToast(`Etiqueta #${un.dataset.untag} quitada`, async () => { if (await patchAccount(a, { tags: was })) renderAccounts(); }); }
      return;
    }
    const pl = e.target.closest("[data-play]");
    if (pl) { const g = S.games && gameById(+pl.dataset.play); if (g) playGame(g, a); return; }
    const gi = e.target.closest("[data-game]");
    if (gi) { showGames(a, +gi.dataset.game); return; }
    const act = e.target.closest("[data-act]");
    if (!act) return;
    switch (act.dataset.act) {
      case "switch": switchTo(a); break;
      case "open-steam": openSteam(); break;
      case "menu": { const r = act.getBoundingClientRect(); accMenu(a, r.left - 200, r.bottom + 4); break; }
      case "vault-create": openVault("create", () => editSecret(a)); break;
      case "vault-unlock": openVault("unlock"); break;
      case "vault-rescue": openVault("rescue"); break;
      case "secret": editSecret(a); break;
      case "copy-id": api.CopyText(a.steamId).then(() => toast("SteamID copiado")).catch(fail); break;
      case "all-games": showGames(a); break;
    }
  });
  det.addEventListener("change", async (e) => {
    const a = accByKey(S.accSel);
    if (!a) return;
    if (e.target.id === "d-alias") { if (await patchAccount(a, { alias: e.target.value.trim() })) { $(".d-id h2").textContent = display(a); renderAccounts(); } }
    if (e.target.id === "d-notes") { if (await patchAccount(a, { notes: e.target.value })) { e.target.defaultValue = a.notes; renderAccountsSoon(); } }
  });
  det.addEventListener("keydown", async (e) => {
    const a = accByKey(S.accSel);
    if (!a) return;
    if (e.target.id === "d-alias" && e.key === "Enter") { e.target.blur(); }
    if (e.target.id === "d-tag" && (e.key === "Enter" || e.key === ",")) {
      e.preventDefault();
      const t = e.target.value.replace(/^#+/, "").trim();
      const errEl = $("#d-tag-err");
      const say = (m) => { if (errEl) errEl.textContent = m; };
      if (!t) { say(""); return; }
      if ((a.tags || []).some((x) => x.toLowerCase() === t.toLowerCase())) { say("Ya tiene esa etiqueta"); return; }
      if ((a.tags || []).length >= 8) { say("Como mucho 8 etiquetas por cuenta"); return; }
      if (/[\s,#]/.test(t)) { say("Sin espacios, comas ni #: usa una palabra o guiones"); return; }
      say("");
      const tags = [...(a.tags || []), t];
      e.target.value = "";
      if (await patchAccount(a, { tags })) await loadAccounts();
      else { const i = $("#d-tag"); if (i && !i.value) i.value = t; }
      focusBack($("#d-tag"));
    }
    if (e.target.id === "d-tag" && e.key === "Backspace" && !e.repeat && !e.target.value && (a.tags || []).length) {
      const tags = a.tags.slice(0, -1);
      if (await patchAccount(a, { tags })) { await loadAccounts(); focusBack($("#d-tag")); }
    }
  });
  const renderAccountsSoon = debounce(() => { const keep = document.activeElement && document.activeElement.id; if (!keep || !keep.startsWith("d-")) renderAccounts(); }, 400);

  // juegos
  const ggrid = $("#game-grid");
  ggrid.addEventListener("click", (e) => {
    if (e.target.closest("[data-act=game-clear]")) { clearGameFilters(); renderGames(); return; }
    const card = e.target.closest(".game[data-appid]");
    if (!card) return;
    const g = gameById(+card.dataset.appid);
    if (e.target.closest("[data-play]")) { selectGame(g.appid); playGame(g); return; }
    selectGame(g.appid);
  });
  ggrid.addEventListener("dblclick", (e) => {
    const card = e.target.closest(".game[data-appid]");
    if (!card || e.target.closest("[data-play]")) return; // ▶ ya lo ha abierto con el primer clic
    const g = gameById(+card.dataset.appid);
    if (g) playGame(g);
  });
  ggrid.addEventListener("contextmenu", (e) => {
    const card = e.target.closest(".game[data-appid]");
    if (!card) return;
    e.preventDefault();
    const g = gameById(+card.dataset.appid);
    selectGame(g.appid);
    gameMenu(g, e.clientX, e.clientY);
  });
  $("#game-detail").addEventListener("click", (e) => {
    const g = gameById(S.gameSel);
    if (!g) return;
    const pa = e.target.closest("[data-play-as]");
    if (pa) { playGame(g, accByKey(pa.dataset.playAs)); return; }
    const sr = e.target.closest("[data-star]");
    if (sr) { starAccount(g, sr.dataset.star); return; }
    const act = e.target.closest("[data-act]");
    if (!act) return;
    const r = act.getBoundingClientRect();
    const fail = (err) => toast(errText(err), "error");
    switch (act.dataset.act) {
      case "play": playGame(g); break;
      case "game-menu": gameMenu(g, r.left - 210, r.bottom + 4); break;
      case "folder": api.OpenFolder(g.dir).catch(fail); break;
      case "verify": steamURL("validate/" + g.appid, "Steam está verificando los archivos"); break;
      case "uninstall": steamURL("uninstall/" + g.appid, "Steam te preguntará si quieres desinstalarlo"); break;
      case "mods": openModGame(g.appid, "subs"); break;
    }
  });
  $("#game-detail").addEventListener("click", async (e) => {
    const g = gameById(S.gameSel);
    if (!g) return;
    const un = e.target.closest("[data-guntag]");
    if (un) {
      const was = g.tags, t = un.dataset.guntag;
      if (await setGameTags(g, (g.tags || []).filter((x) => x !== t))) undoToast(`Etiqueta #${t} quitada`, () => setGameTags(g, was));
      return;
    }
    const co = e.target.closest("[data-gcoll]");
    if (co) { S.gameTag = "c:" + co.dataset.gcoll; S.gameOpen = true; renderGames(); }
  });
  $("#game-detail").addEventListener("keydown", async (e) => {
    if (e.target.id !== "g-tag") return;
    const g = gameById(S.gameSel);
    if (!g) return;
    const say = (m) => { const el = $("#g-tag-err"); if (el) el.textContent = m; };
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      const t = e.target.value.replace(/^#+/, "").trim();
      if (!t) { say(""); return; }
      if ((g.tags || []).some((x) => x.toLowerCase() === t.toLowerCase())) { say("Ya tiene esa etiqueta"); return; }
      if ((g.tags || []).length >= 8) { say("Como mucho 8 etiquetas por juego"); return; }
      if (/[\s,#]/.test(t)) { say("Sin espacios, comas ni #: usa una palabra o guiones"); return; }
      e.target.value = "";
      if (!(await setGameTags(g, [...(g.tags || []), t]))) { const i = $("#g-tag"); if (i && !i.value) i.value = t; }
    }
    if (e.key === "Backspace" && !e.repeat && !e.target.value && (g.tags || []).length) await setGameTags(g, g.tags.slice(0, -1));
  });
  async function setGameTags(g, tags) {
    try {
      g.tags = await api.SetGameTags(g.appid, tags);
      S.gamesRaw = "";
      renderGames();
      const s = $("#g-saved"); if (s) { s.classList.add("on"); setTimeout(() => s.classList.remove("on"), 1400); }
      focusBack($("#g-tag"));
      return true;
    } catch (err) { toast(errText(err), "error"); return false; }
  }

  // modales
  // closeModal cierra un modal; si es el de datos de acceso con cambios sin
  // guardar, pregunta antes
  async function closeModal(m) {
    if (m.id === "m-progress") return; // se cierra solo al terminar (o con «Parar»)
    if (m.id === "m-secret" && secretOrig && secretValues() !== secretOrig) {
      if (!(await confirmBox("¿Descartar los cambios?", "<p>Has cambiado los datos de acceso y no los has guardado.</p>", "Descartar", true))) return;
    }
    if (m.id === "m-secret") secretOrig = "";
    m.hidden = true;
    if (m.id === "m-vault") { const back = vaultCancel; vaultThen = vaultCancel = null; if (back) back(); }
  }
  // un clic fuera cierra la ventana solo si no hay nada escrito en ella
  function clickOutside(m) {
    const typed = m.id !== "m-secret" && $$("input:not([type=checkbox]), textarea", m).some((i) => i.value && !i.disabled && i.getClientRects().length);
    if (typed) shake(m); else closeModal(m);
  }
  const topModal = () => $$(".modal").filter((m) => !m.hidden).pop();
  $$(".modal").forEach((m) => {
    m.addEventListener("mousedown", (e) => { if (e.target === m && e.detail < 2) clickOutside(m); }); // el segundo clic de un doble clic no cuenta
    $$("[data-close]", m).forEach((b) => b.addEventListener("click", () => closeModal(m)));
  });
  $("#mv-form").addEventListener("submit", submitVault);
  $("#ms-form").addEventListener("submit", (e) => saveSecret(e, false));
  $("#ms-clear").addEventListener("click", () => saveSecret(null, true));
  $("#ma-form").addEventListener("submit", (e) => { e.preventDefault(); addManual(false); });
  $("#ma-go").addEventListener("click", () => addManual(true));
  $("#ma-name").addEventListener("input", debounce(() => { if ($("#ma-name").value) addCheck(); else clearErrs($("#m-add")); }, 250));
  $("#ma-name").addEventListener("blur", () => { if ($("#ma-name").value) addCheck(); });
  $("#ma-pass").addEventListener("input", () => fieldErr($("#ma-pass"), spaceHint($("#ma-pass").value), true));
  for (const id of ["#ms-email", "#ms-rec", "#ms-epass", "#ms-pass"]) $(id).addEventListener("input", debounce(secretCheck, 300));
  $("#ms-rec").addEventListener("blur", (e) => { e.target.value = e.target.value.trim().toUpperCase(); secretCheck(); });
  $("#mf-go").addEventListener("click", doForget);
  $$("#m-settings input[type=checkbox]").forEach((i) => i.addEventListener("change", () => saveSettings()));
  $$("#m-settings .seg").forEach((sg) => sg.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && !b.classList.contains("on")) { setSeg("#" + sg.id, b.dataset.v); saveSettings(); } }));
  $("#s-dir-pick").addEventListener("click", async () => { try { const d = await api.PickSteamDir(); if (d) saveSettings({ steamDir: d }); } catch (e) { toast(errText(e), "error"); } });
  $("#s-dir-auto").addEventListener("click", () => saveSettings({ steamDir: "" }));
  $("#ns-pick").addEventListener("click", async () => {
    try {
      const d = await api.PickSteamDir();
      if (!d) return;
      S.steam = await api.SaveSettings({ ...S.settings, steamDir: d });
      S.settings.steamDir = d;
      setView(S.view);
      await loadAccounts();
      if (S.steam.found) ensureGames(true);
    } catch (e) { toast(errText(e), "error"); }
  });
  $("#ns-retry").addEventListener("click", async () => { const d = await api.Init(); applyInit(d); });

  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest("#ctx")) closeMenu();
    if (!e.target.closest("#vault-pop") && !e.target.closest("#wb-vault")) closePop();
  });
  window.addEventListener("blur", () => { closeMenu(); });
  window.addEventListener("resize", () => { closeMenu(); closePop(); });

  // teclado
  // al moverse con las flechas, lo marcado es la tarjeta y no el botón que se pulsó antes
  const busyWindow = () => !!topModal() || !$("#switch").hidden || !$("#lightbox").hidden;
  const leaveButton = () => { const b = document.activeElement; if (b && b.matches("button, a")) b.blur(); };
  document.addEventListener("keydown", (e) => {
    const inField = e.target.matches("input, textarea, select");
    if (e.key === "Escape") {
      if (!$("#ctx").hidden) { closeMenu(); return; }
      if (!$("#vault-pop").hidden) { closePop(); return; }
      const open = topModal();
      if (open) { e.preventDefault(); closeModal(open); return; }
      if (inField) { e.target.blur(); return; }
      if (S.view === "accounts" && S.accOpen) { e.preventDefault(); showAccOpts(false); return; }
      if (S.view === "games" && S.gameOpen) { e.preventDefault(); S.gameOpen = false; renderGames(); return; }
      if (S.view === "mods" && MS.fopen) { e.preventDefault(); MS.fopen = false; renderModBar(); return; }
      if (S.view === "mods" && $("#lightbox").hidden && cardBack()) { e.preventDefault(); return; }
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      if (busyWindow()) return;
      if (S.view === "accounts" && !S.accOpen) showAccOpts(true);
      const i = $(S.view === "games" ? "#game-q" : S.view === "mods" ? "#mod-q" : "#acc-q");
      if (S.view === "mods") i.closest(".searchrow").hidden = false;
      i.focus(); i.select();
      return;
    }
    if (e.ctrlKey && (e.key === "1" || e.key === "2" || e.key === "3")) { e.preventDefault(); if (!busyWindow()) setView({ 1: "accounts", 2: "games", 3: "mods" }[e.key]); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inField && undo) { e.preventDefault(); undo.run(); return; }
    if (inField || busyWindow() || !$("#ctx").hidden || !$("#vault-pop").hidden) return;
    if (e.key === "Enter" && e.target.closest("button, a, label")) return; // Intro pulsa lo que esté marcado
    if (S.view === "accounts") {
      const list = visibleAccounts();
      const i = list.findIndex((a) => a.key === S.accSel);
      if (e.key === "Enter" && i >= 0) { e.preventDefault(); const a = list[i]; if (!a.active) switchTo(a); return; }
      const cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").length);
      const mv = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
      if (mv && list.length) { e.preventDefault(); leaveButton(); const n = Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i + mv))); selectAccount(list[n].key, e.repeat ? "ya" : true); }
    } else if (S.view === "games" && S.games) {
      const { list } = visibleGames();
      const i = list.findIndex((g) => g.appid === S.gameSel);
      if (e.key === "Enter" && i >= 0) { e.preventDefault(); playGame(list[i]); return; }
      const cols = Math.max(1, getComputedStyle(ggrid).gridTemplateColumns.split(" ").length);
      const mv = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
      if (mv && list.length) {
        e.preventDefault();
        leaveButton();
        const n = Math.max(0, Math.min(list.length - 1, (i < 0 ? 0 : i + mv)));
        selectGame(list[n].appid);
        const el = $(`#game-grid .game[data-appid="${list[n].appid}"]`);
        // con la flecha apretada, suave no llega nunca: se perdería de vista el elegido
        if (el) el.scrollIntoView({ block: "nearest", behavior: e.repeat ? "auto" : "smooth" });
      }
    } else if (S.view === "mods") modKeys(e);
  });
  // Mods con el teclado: flechas para moverse, espacio elige, Supr quita, Intro entra (o activa el preset)
  function modKeys(e) {
    const box = $("#mod-list"), rows = !MS.home && MS.tab !== "presets";
    const els = rows ? null : $$(MS.home ? "[data-mgame]" : "[data-preset]", box).filter((el) => el.offsetParent);
    const ids = rows ? MS.shown : els.map((el) => MS.home ? +el.dataset.mgame : el.dataset.preset);
    if (!ids.length) return;
    const top = MS.trail.length ? MS.trail[0].sel : MS.sel, cur = MS.home ? MS.homeSel : top ? top.id : null, i = ids.indexOf(cur), on = i >= 0;
    const go = (n) => {
      const id = ids[n];
      leaveButton();
      if (MS.home) { MS.homeSel = id; els.forEach((el) => el.classList.toggle("sel", +el.dataset.mgame === id)); }
      else openCard({ kind: rows ? "mod" : "preset", id });
      const el = rows ? $(`#ml-rows [data-mod="${id}"]`) : els[n];
      if (el) el.scrollIntoView({ block: "nearest" });
    };
    const first = rows ? $("#ml-rows") : els[0].parentElement, gridded = !rows || MS.view === "grid";
    const cols = gridded ? Math.max(1, getComputedStyle(first).gridTemplateColumns.split(" ").length) : 1;
    const mv = { ArrowDown: cols, ArrowUp: -cols, ArrowRight: gridded ? 1 : 0, ArrowLeft: gridded ? -1 : 0, PageDown: cols * 6, PageUp: -cols * 6 }[e.key];
    if (mv) { e.preventDefault(); go(on ? Math.max(0, Math.min(ids.length - 1, i + mv)) : 0); return; }
    if (e.key === "Home" || e.key === "End") { e.preventDefault(); go(e.key === "Home" ? 0 : ids.length - 1); return; }
    if (!on || e.target.closest("button, a, summary, label") && (e.key === " " || e.key === "Enter")) return;
    if (e.key === " " && !MS.home) {
      e.preventDefault();
      if (rows) { pick(cur, !MS.checked.has(cur)); lastCheck = cur; renderModBar(); markRows(); }
      else { if (!MS.pchecked.delete(cur)) MS.pchecked.add(cur); renderModBar(); renderModList(); }
    } else if (e.key === "Delete" && !e.repeat && !MS.home) {
      e.preventDefault();
      if (!rows) { const p = presetById(cur); if (p) deletePreset(p); }
      else { const many = MS.checked.size ? [...MS.checked] : [cur], out = many.filter((id) => (modById(id) || {}).subscribed); if (out.length) unsubscribeIds(out); }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (MS.home) openModGame(cur); else if (!rows) { const p = presetById(cur); if (p) activatePresets([p], true, canPlay(p)); }
    }
  }
  // el botón «atrás» del ratón
  document.addEventListener("mouseup", (e) => {
    if (e.button !== 3 || S.view !== "mods") return;
    e.preventDefault();
    if (!busyWindow() && !cardBack() && !MS.home) goModHome();
  });

  // arrastrar un mod (o todos los elegidos): abajo salen los presets donde soltarlo
  $("#mod-list").addEventListener("dragstart", (e) => {
    const row = e.target.closest && e.target.closest("[data-mod]");
    if (!row) { e.preventDefault(); return; }
    const id = +row.dataset.mod, ids = MS.checked.has(id) ? [...MS.checked] : [id], ps = gamePresets().filter((p) => !p.auto);
    drag = { mods: ids };
    e.dataTransfer.setData("text/plain", modPage(id));
    e.dataTransfer.effectAllowed = "copy";
    row.classList.add("dragging");
    $("#mod-tray").innerHTML = `<span>${ids.length === 1 ? "Suéltalo" : `Suelta los ${ids.length}`} en un preset:</span>` + ps.slice(0, 24).map((p) => `<div class="tray-i" data-drop="${esc(p.id)}">${ic("layers")}${esc(p.name)}</div>`).join("") + `<div class="tray-i" data-drop="">${ic("plus")}Preset nuevo</div>`;
    setTimeout(() => { if (drag && drag.mods) $("#mod-tray").hidden = false; }, 0); // si aparece a la vez, el navegador corta el arrastre
  });
  for (const t of ["dragover", "drop"]) $("#mod-tray").addEventListener(t, (e) => {
    const to = e.target.closest("[data-drop]");
    if (!drag || !drag.mods) return;
    unmark();
    if (!to) return;
    e.preventDefault();
    if (t === "dragover") { e.dataTransfer.dropEffect = "copy"; to.classList.add("drop-in"); return; }
    const ids = drag.mods, p = presetById(to.dataset.drop);
    drag = null;
    $("#mod-tray").hidden = true;
    if (p) addToPreset(p, ids); else newPresetFrom(ids, "");
  });

  // soltar un archivo encima: si es un preset se abre, y si no, se ignora (sin esto, el
  // motor de la ventana podría abrirlo en lugar del programa)
  const canDrop = () => { const o = topModal(); return (!o || o.id === "m-paste") && $("#switch").hidden; };
  let veilTimer = null;
  const veil = (on) => { clearTimeout(veilTimer); $("#dropveil").hidden = !on; if (on) veilTimer = setTimeout(() => veil(false), 400); }; // al salir de la ventana no siempre se avisa
  for (const t of ["dragenter", "dragover", "drop"]) window.addEventListener(t, (e) => {
    const dt = e.dataTransfer, files = !!dt && [...dt.types].includes("Files");
    veil(files && t !== "drop" && canDrop());
    if (drag) { if (!e.defaultPrevented) { e.preventDefault(); if (dt) dt.dropEffect = "none"; } return; } // algo de la propia ventana
    if (!files && e.target.matches && e.target.matches("input, textarea")) return; // texto a un campo: lo normal
    e.preventDefault();
    if (t !== "drop") { if (dt) dt.dropEffect = files ? "copy" : "none"; return; }
    if (files && dt.files.length) dropPreset(dt.files[0]);
  });
  async function dropPreset(f) {
    if (!canDrop()) return;
    if (!/\.(txt|html?)$/i.test(f.name) || f.size > 8 << 20) { toast("Eso no parece un preset: suelta un .txt de TurboGAMES o el .html del lanzador de Arma 3", "error"); return; }
    try {
      const d = await api.ParsePreset(await f.text());
      $("#m-paste").hidden = true;
      openPresetModal(d, "import");
    } catch (e) { fail(e); }
  }

  // eventos de Go
  rt.EventsOn("steam", (s) => {
    const prev = S.steam;
    S.steam = s;
    if (S.switching) S.steam.switching = true;
    renderPills();
    if (prev.found !== s.found) setView(S.view);
    if (prev.activeId !== s.activeId || prev.running !== s.running) loadAccountsSoon();
    if (prev.activeId !== s.activeId && MS.list) { MS.list = null; MS.info.clear(); MS.search.app = 0; if (S.view === "mods") loadMods(); }
    if (prev.runningApp !== s.runningApp && S.games) {
      for (const g of S.games.games) g.running = !!s.runningApp && g.appid === s.runningApp;
      S.gamesRaw = "";
      if (S.view === "games") renderGames();
      if (S.view === "accounts") renderAccounts();
      if (!s.runningApp) S.gamesAt = 0; // al cerrar un juego cambian las horas
      if (s.runningApp) api.GameName(s.runningApp).then((n) => { S.runningName = n; renderPills(); }).catch(() => { });
      if (MS.list && MS.list.gameOpen) {
        if (S.view === "mods") renderMods();
        // al cerrar el juego se vuelven a leer sus mods solos (si no se ha pedido conectar a mano)
        if (!s.runningApp && wantLive(MS.app)) setTimeout(() => { if (S.steam.runningApp || !MS.list || !MS.list.gameOpen) return; if (S.view === "mods") loadMods(); else MS.list = null; }, 2500);
      }
    }
  });
  rt.EventsOn("accounts", () => { loadAccountsSoon(); S.gamesAt = 0; });
  rt.EventsOn("vault", (v) => {
    const was = S.vault.unlocked;
    S.vault = v;
    if (!v.unlocked) { S.secrets.clear(); S.reveal.clear(); clearTimeout(revealTimer); closePop(); }
    renderVaultBtn();
    renderAccDetail();
    if (was && !v.unlocked) toast("La bóveda se ha cerrado sola", "secret");
  });
  rt.EventsOn("switch", (p) => setStep(p.step));
  rt.EventsOn("clipCleared", () => toast("Portapapeles borrado", "secret"));

  // ---------- arranque ----------
  function bootStep(t) { const el = $("#boot-step"); if (el) el.textContent = t; }
  function bootDone() {
    const b = $("#boot");
    if (!b || b.classList.contains("gone")) return;
    b.classList.add("gone");
    setTimeout(() => b.remove(), 300);
  }
  function applyInit(d) {
    S.version = d.version;
    S.steam = d.steam || { found: false };
    S.settings = d.settings || {};
    S.vault = d.vault || {};
    S.accounts = d.accounts || [];
    if (d.error) toast(d.error, "error");
    if (d.games) { setGames(d.games); S.gamesAt = 0; }
    renderVaultBtn();
    renderPills();
    const direct = d.launch && (d.launch.account || d.launch.appid);
    setView(direct ? "accounts" : S.view);
    renderAccounts();
    if (S.steam.found) catchUp();
    if (direct) runLaunch(d.launch, true);
    // la primera pantalla ya está dibujada: fuera la de carga
    requestAnimationFrame(() => requestAnimationFrame(bootDone));
    setTimeout(bootDone, 120); // por si la ventana no se está dibujando (minimizada…)
  }
  // lo que ha salido es lo de la última vez: por detrás se lee lo de ahora y, si algo ha
  // cambiado, se cambia en su sitio (sin mover nada más)
  async function catchUp() {
    const slow = setTimeout(() => { S.syncing = true; renderPills(); }, 700);
    try {
      const before = JSON.stringify(S.accounts), l = await api.Accounts();
      if (JSON.stringify(l || []) !== before) { S.accounts = l || []; renderAccounts(); }
    } catch (e) { toast("No se pudieron leer las cuentas: " + errText(e), "error", 0, { label: "Reintentar", fn: catchUp }); }
    await ensureGames(true);
    clearTimeout(slow);
    S.syncing = false;
    renderPills();
  }
  rt.EventsOn("launch", (l) => runLaunch(l, false));

  bootStep("Leyendo tus cuentas…");
  const start = () => api.Init().then(applyInit).catch((e) => { bootDone(); toast(errText(e), "error", 0, { label: "Reintentar", fn: start }); });
  start();
  setTimeout(bootDone, 8000); // por si algo se queda colgado, que no tape la ventana
})();
