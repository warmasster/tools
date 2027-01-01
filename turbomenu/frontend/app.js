(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ---------- iconos ----------
  const P = {
    shrink: '<path d="m15 15 6 6"/><path d="m15 9 6-6"/><path d="M21 16v5h-5"/><path d="M21 8V3h-5"/><path d="M3 16v5h5"/><path d="m3 21 6-6"/><path d="M3 8V3h5"/><path d="M9 9 3 3"/>',
    convert: '<path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>',
    send: '<path d="M14.5 21.5 22 2 2.5 9.5l8 3.5z"/><path d="M22 2 10.5 13"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
    phoneDown: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M12 7v6"/><path d="m9 10 3 3 3-3"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>',
    shieldOk: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    shieldX: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m14.5 9.5-5 5M9.5 9.5l5 5"/>',
    shieldQ: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4M12 16h.01"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.9-1"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18"/>',
    folderPlus: '<path d="M12 10v6M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    folderOpen: '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 7.5h4M3 12h18M3 16.5h4M17 7.5h4M17 16.5h4"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
    app: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
    drive: '<path d="M22 12H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11"/><path d="M6 16h.01M10 16h.01"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    ext: '<path d="M15 3h6v6M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    play: '<path d="M6 4v16l14-8z"/>',
    download: '<path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/>',
    upload: '<path d="M12 20V8"/><path d="m7 13 5-5 5 5"/><path d="M5 4h14"/>',
    trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    move: '<path d="M5 9 2 12l3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
    eject: '<path d="M5 17h14M12 4 5 13h14z"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    bolt: '<path d="M13 2 4.5 13.5H12L11 22l8.5-11.5H12z"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    chev: '<path d="m9 18 6-6-6-6"/>',
    sparkle: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
    paste: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    redo: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
    text: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M8.5 9h7M12 9v6.5"/>',
    rename: '<path d="M13 21h-3M13 3h-3M11.5 3v18"/><path d="M8 7H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h3M15 7h4a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-4"/>',
    arrow: '<path d="M4 12h15"/><path d="m13 6 6 6-6 6"/>',
    grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
    list: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="m3 6 1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>',
    hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  };
  const ic = (n) => `<svg viewBox="0 0 24 24">${P[n] || P.file}</svg>`;
  const chk = '<i><svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg></i>';

  const KIND = {
    video: { icon: "film", label: "Vídeo" },
    audio: { icon: "music", label: "Audio" },
    image: { icon: "image", label: "Imagen" },
    pdf: { icon: "doc", label: "PDF" },
    doc: { icon: "doc", label: "Documento" },
    exe: { icon: "app", label: "Programa" },
    archive: { icon: "archive", label: "Comprimido" },
    text: { icon: "doc", label: "Texto" },
    folder: { icon: "folder", label: "Carpeta" },
    drive: { icon: "drive", label: "Unidad" },
    other: { icon: "file", label: "Archivo" },
  };
  const ACT = {
    home: { label: "", icon: "bolt", w: 460 },
    reduce: { label: "Reducir tamaño", icon: "shrink", w: 440 },
    convert: { label: "Convertir", icon: "convert", w: 440 },
    send: { label: "Enviar con TurboSEND", icon: "send", w: 420 },
    qr: { label: "Pasar al móvil", icon: "phone", w: 380 },
    receive: { label: "Recibir del móvil", icon: "phoneDown", w: 380 },
    safe: { label: "¿Es seguro?", icon: "shield", w: 420 },
    lock: { label: "¿Qué lo bloquea?", icon: "lock", w: 430 },
    origin: { label: "¿De dónde salió?", icon: "globe", w: 420 },
    text: { label: "Copiar el texto", icon: "text", w: 440 },
    rename: { label: "Cambiar nombres", icon: "rename", w: 460 },
    folder: { label: "Nueva carpeta con esto", icon: "folderPlus", w: 400 },
    paste: { label: "Pegar como archivo", icon: "paste", w: 400 },
    menu: { label: "Tu menú", icon: "list", w: 420 },
    drop: { label: "", icon: "bolt", w: 460 }, // lo que se suelta encima de la ventana
  };

  // ---------- utilidades ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (n, d = 0) => Number(n).toLocaleString("es-ES", { maximumFractionDigits: d, minimumFractionDigits: d });
  function fmtSize(b) {
    if (b == null || isNaN(b)) return "—";
    const u = ["B", "KB", "MB", "GB", "TB"];
    let i = 0, n = Math.abs(b);
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (b < 0 ? "−" : "") + (i === 0 ? n : num(n, n < 10 ? 2 : n < 100 ? 1 : 0)) + " " + u[i];
  }
  function fmtDur(s) {
    if (!s || s < 0) return "";
    s = Math.round(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`;
  }
  function fmtEta(s) {
    if (s == null || !isFinite(s) || s < 0) return "calculando…";
    if (s < 5) return "unos segundos";
    if (s < 60) return `${Math.round(s / 5) * 5} s`;
    if (s < 3600) return `${Math.round(s / 60)} min`;
    return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
  }
  const plural = (n, a, b) => `${num(n)} ${n === 1 ? a : b}`;
  function fmtDate(t) {
    if (!t) return "";
    const d = new Date(typeof t === "number" ? t * 1000 : t);
    if (isNaN(d) || d.getFullYear() < 1980) return "";
    return d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }) + ", " + d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  }
  const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
  const errText = (e) => {
    if (e instanceof TypeError || e instanceof ReferenceError) { console.error(e); return "Algo no ha salido bien. Vuelve a intentarlo."; }
    return String(e && e.message ? e.message : e || "Algo ha fallado").replace(/^Error:\s*/, "");
  };

  // ---------- puente con Go ----------
  const hasGo = !!(window.go && window.go.main && window.go.main.App);
  const rt = window.runtime || { EventsOn() { }, EventsOff() { } };
  const api = hasGo ? window.go.main.App : mockApi();
  const on = (n, f) => rt.EventsOn(n, f);
  // Un único oyente por evento; cada vista pone su manejador y start() los limpia.
  const H = {}, subscribed = new Set();
  function sub(n, f) {
    H[n] = f;
    if (!subscribed.has(n)) { subscribed.add(n); rt.EventsOn(n, (d) => H[n] && H[n](d)); }
  }

  // ---------- estado ----------
  // work: lo que se perdería al cerrar ahora ({ title, text, … }) o null. esc: cierra el cuadro abierto.
  // keep: lo elegido antes de un trabajo, para volver a la pantalla tal como estaba.
  // from: el resultado desde el que se ha ido a «Enviar» o «Pasar al móvil», para volver a él.
  // home: se ha llegado desde la ventana de inicio, así que se puede volver a ella.
  const S = { job: null, gen: -1, shown: false, view: "", width: 440, files: [], deps: {}, timers: [], busy: false,
    work: null, esc: null, keep: null, from: null, home: false, sett: false, bg: false, safe: new Map(), safeKey: "", safeAt: "", vtAsked: new Set() };
  const body = $("#body"), foot = $("#foot");

  function clearTimers() { S.timers.forEach(clearInterval); S.timers = []; }
  const every = (f, ms) => { const t = setInterval(f, ms); S.timers.push(t); return t; };

  // Ajusta la altura de la ventana al contenido (y la enseña la primera vez).
  function fit(minH = 0) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const tb = $(".tb").offsetHeight, ft = foot.hidden ? 0 : foot.offsetHeight;
      const v = body.firstElementChild;
      const cs = getComputedStyle(body);
      let h = tb + (v ? v.offsetHeight : 0) + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + ft + 2;
      h = Math.max(h, minH, 180);
      h = Math.min(h, Math.max(420, screen.availHeight * 0.86 / (window.devicePixelRatio > 0 ? 1 : 1)));
      const box = $(".ask > div"); // una pregunta abierta tiene que caber entera
      if (box) h = Math.max(h, box.offsetHeight + 24);
      h = Math.ceil(h);
      if (!S.shown) {
        S.shown = true;
        api.Show(S.width, h);
      } else if (Math.abs(h - window.innerHeight) > 3) {
        api.Resize(S.width, h);
      }
    }));
  }

  function toast(text, kind = "ok") {
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.innerHTML = ic(kind === "ok" ? "check" : "alert") + `<span>${esc(sinJerga(text))}</span>`;
    $("#toasts").appendChild(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 250); }, 2600);
  }

  window.avisar = (t) => toast(t, "error");

  async function copy(text, btn, msg = "Copiado") {
    try { await api.CopyText(text); } catch (_) { navigator.clipboard && navigator.clipboard.writeText(text); }
    if (btn) { btn.classList.add("done"); btn.innerHTML = ic("check"); setTimeout(() => { btn.classList.remove("done"); btn.innerHTML = ic("copy"); }, 1400); }
    else toast(msg);
  }

  // Copia un enlace con un clic y lo marca un momento.
  async function copyLink(b) {
    try { await api.CopyText(b.dataset.cl); } catch (_) { navigator.clipboard && navigator.clipboard.writeText(b.dataset.cl); }
    b.classList.add("done");
    setTimeout(() => b.classList.remove("done"), 1400);
    toast("Enlace copiado");
  }

  function setFoot(html) {
    foot.hidden = !html;
    foot.innerHTML = html || "";
  }

  // Una pregunta dentro de la ventana. buttons: [texto, clase, qué hace]. Escape es «me quedo».
  function ask({ title, text, buttons }) {
    closeAsk();
    const el = document.createElement("div");
    el.className = "ask";
    el.innerHTML = `<div role="alertdialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3><p>${esc(text)}</p><div class="ask-b">${buttons.map(([t, c], i) => `<button class="btn ${c}" data-i="${i}">${esc(t)}</button>`).join("")}</div></div>`;
    $("#win").appendChild(el);
    $$("button", el).forEach((b) => (b.onclick = () => { closeAsk(); const f = buttons[+b.dataset.i][2]; if (f) f(); }));
    $("button", el).focus();
    fit();
  }
  function closeAsk() { const el = $(".ask"); if (el) { el.remove(); fit(); } }

  function setBody(html) {
    body.innerHTML = `<div class="view">${html}</div>`;
    body.scrollTop = 0;
  }

  // ---------- cabecera ----------
  let headSeq = 0;
  const thumbCache = new Map();
  async function thumbURL(path, size = 96) {
    const k = path + "|" + size;
    if (thumbCache.has(k)) return thumbCache.get(k);
    const p = (async () => { try { return await api.Thumb(path, size); } catch (_) { return ""; } })();
    thumbCache.set(k, p);
    return p;
  }

  function fileTile(kind) {
    const k = KIND[kind] || KIND.other;
    return `<div class="tile">${ic(k.icon)}</div>`;
  }

  function setHeader(job, extraSub) {
    const seq = ++headSeq;
    const a = ACT[job.action] || ACT.home;
    $("#act-badge").innerHTML = a.label ? ic(a.icon) + esc(a.label) : "";
    $("#act-badge").hidden = !a.label;
    const files = job.files || [];
    const th = $("#thumb");
    if (job.action === "home" || !files.length) {
      th.innerHTML = '<img src="logo.svg" alt="" class="icon">';
      $("#tb-title").textContent = "TurboMENU";
      $("#tb-sub").textContent = extraSub || "";
      return;
    }
    const f = files[0];
    th.innerHTML = fileTile(files.length > 1 ? "other" : f.kind);
    if (files.length === 1 || job.action === "receive") {
      $("#tb-title").textContent = f.name;
      thumbURL(f.path, 96).then((u) => {
        if (!u || seq !== headSeq) return;
        const isIcon = !["image", "video", "pdf"].includes(f.kind);
        th.innerHTML = `<img src="${u}" alt="" class="${isIcon ? "icon" : ""}">`;
      });
    } else {
      $("#tb-title").textContent = plural(files.length, "elemento", "elementos");
      const kinds = new Set(files.map((x) => x.kind));
      if (kinds.size === 1) th.innerHTML = fileTile(f.kind);
    }
    let sub = extraSub;
    if (sub == null) {
      if (files.length === 1) {
        const k = KIND[f.kind] || KIND.other;
        const ext = (f.ext || "").toUpperCase();
        sub = f.isDir ? k.label : `${k.label}${ext && ext !== k.label ? " " + esc(ext) : ""} · <b>${fmtSize(f.size)}</b>`;
        if (f.err) sub = `<span style="color:var(--bad)">${esc(f.err)}</span>`;
      } else {
        sub = `${job.total ? "<b>" + fmtSize(job.total) + "</b> en total · " : ""}${esc(files.slice(0, 3).map((x) => x.name).join(", "))}${files.length > 3 ? "…" : ""}`;
      }
    }
    $("#tb-sub").innerHTML = sub;
  }

  // ---------- arranque de un trabajo ----------
  function open(job) {
    clearTimers();
    closeAsk();
    for (const k in H) H[k] = null;
    S.work = S.esc = S.ren = null; S.safeAt = ""; S.vtUploading = false;
    S.job = job;
    S.gen = job.gen;
    S.deps = job.deps || {};
    S.view = job.action;
    S.busy = false;
    S.width = (ACT[job.action] || ACT.home).w;
    $("#wb-min").hidden = true;
    if (!["send", "qr"].includes(job.action)) S.from = null;
    if (job.action === "home") S.home = false;
    const back = $("#wb-back");
    back.hidden = !(S.from || S.home);
    back.title = S.from ? "Volver al resultado" : "Volver al inicio";
    back.setAttribute("aria-label", back.title);
    $$(".toast.act").forEach((t) => t.remove()); // su «Deshacer» era de otra pantalla
    setFoot("");
    setHeader(job);
  }

  async function start(job) {
    open(job);
    const r = R[job.action] || R.home;
    try { await r(job); } catch (e) { fail(errText(e)); }
  }

  function fail(msg, retry) {
    S.work = S.esc = null;
    setBody(`<div class="needbox"><div class="tile" style="--tile:var(--bad)">${ic("alert")}</div><h3>No se ha podido</h3><p>${esc(msg)}</p></div>`);
    setFoot(`<span class="grow"></span>${retry ? '<button class="btn ghost" id="f-retry">Reintentar</button>' : ""}<button class="btn primary" id="f-close">Cerrar</button>`);
    $("#f-close").onclick = close;
    if (retry) $("#f-retry").onclick = retry;
    fit();
  }

  // De «Enviar» o «Pasar al móvil» al resultado del que se venía; si no, a la ventana de inicio.
  async function goBack() {
    const b = S.from;
    if (!(b || S.home) || $(".ask")) return;
    const w = S.work && S.work();
    if (w) return ask({ title: w.title, text: w.back || "Si vuelves ahora, se corta a medias.", buttons: [["Esperar", "primary"], ["Volver igualmente", "ghost", () => { S.work = null; goBack(); }]] });
    try {
      if (!b) {
        for (const t of ["job", "text", "safe"]) api.Cancel(t);
        return start(await api.SetJob("home", []));
      }
      const job = await api.SetJob(b.job.action, b.job.files.map((f) => f.path));
      open(job);
      showResult(job, b.mode, b.res, b.sel);
    } catch (e) { toast(errText(e), "error"); }
  }

  // Cerrar pregunta antes si hay algo a medias que se perdería.
  function close() {
    if ($(".ask")) return;
    const w = S.work && S.work();
    if (w) ask(w); else api.Close();
  }
  const minimise = () => { S.bg = true; api.Minimise(); };
  addEventListener("focus", () => { if (S.bg) { S.bg = false; api.Seen(); } });
  on("close-ask", close); // Alt+F4 con algo en marcha

  // Rutas que llegan tarde (selección múltiple desde el menú clásico).
  on("paths", (job) => {
    if (!S.job || job.gen !== S.gen) return;
    if (S.busy) {
      S.job.files = job.files; S.job.total = job.total;
      if (S.job.action === "qr") setHeader(S.job); // el enlace ya los lleva: se los añade Go
      return;
    }
    if (S.ren) S.keep = { mode: "rename", sel: S.ren }; // lo que ya llevara escrito
    start(job);
  });
  on("job", (job) => { S.shown = false; S.keep = S.from = null; S.bg = S.home = S.sett = false; S.vtAsked.clear(); S.safe.clear(); start(job); });
  // Lo que se suelta encima: se pregunta qué hacer con ello.
  on("dropped", (paths) => {
    if (!S.job || !paths || !paths.length) return;
    if (S.work && S.work()) return toast("Espera a que acabe lo que está haciendo", "error");
    S.home = S.home || S.job.action === "home";
    chain("drop", paths).catch((e) => toast(errText(e), "error"));
  });
  on("reset", () => { clearTimers(); closeAsk(); S.work = S.esc = S.from = null; S.job = null; S.gen = -1; S.shown = false; body.innerHTML = ""; setFoot(""); });

  // ========================================================================
  // Vistas
  // ========================================================================
  const R = {};

  // ---------- inicio ----------
  R.home = async (job) => {
    const me = S.job, again = () => { if (S.job === me && !S.esc) R.home(); }; // si sigue aquí
    const [info, menu] = await Promise.all([api.HomeInfo(), api.MenuActions()]);
    if (job && S.job !== job) return;
    const d = info.deps || {};
    const dep = (icon, ok, title, sub, btn) => `<div class="dep"><div class="di ${ok ? "ok" : ""}">${ic(ok ? "check" : icon)}</div><div><b>${title}</b><span>${sub}</span></div>${btn || ""}</div>`;
    setHeader({ action: "home" }, "Versión " + esc(info.version));
    setBody(`
      <div class="hero"><img src="logo.svg" alt=""><div><h1>Turbo<b>MENU</b></h1><p>Acciones rápidas en el clic derecho de cualquier archivo o carpeta.</p></div></div>
      <div class="status ${info.installed ? "ok" : "no"}">
        <div class="tile sm" style="${info.installed ? "--tile:var(--ok)" : ""}">${ic(info.installed ? "check" : "bolt")}</div>
        <div class="st"><b>${info.installed ? "Está en tu clic derecho" : "Aún no está en el clic derecho"}</b><span>${info.installed ? (info.modern ? "Busca «Turbo» al pulsar con el botón derecho." : "En Windows 11 está en «Mostrar más opciones» (o Mayús + clic derecho).") : "Añádelo para usarlo desde el Explorador."}</span></div>
        <button class="btn ${info.installed ? "ghost sm" : "primary sm"}" id="h-menu">${info.installed ? "Quitar" : "Añadir"}</button>
      </div>
      <div class="card" style="margin-top:8px">
        <div class="dep"><div class="di">${ic("sparkle")}</div><div><b>Menú nuevo de Windows 11 <span class="tagk">beta</span></b><span>Que «Turbo» salga nada más pulsar con el botón derecho. Crea un certificado propio de TurboMENU en el que solo confía tu usuario.</span></div><label class="toggle"><input type="checkbox" id="h-mod" ${info.modern ? "checked" : ""} aria-label="Menú nuevo de Windows 11"><i></i></label></div>
        <button class="dep" id="h-mine"><span class="di">${ic("list")}</span><span class="dt"><b>Tu menú</b><span>Elige qué sale en «Turbo» y en qué orden</span></span>${ic("chev")}</button>
      </div>
      <div class="label">Qué puedes hacer<span class="gl"></span></div>
      <p class="dimtxt lead">Pulsa una y elige el archivo, o suéltalo aquí encima.</p>
      ${actCards(menu.actions)}
      <details class="sett" id="h-set" ${S.sett ? "open" : ""}><summary>${ic("chev")}Ajustes</summary>
      <div class="label">Lo que usa por detrás<span class="gl"></span></div>
      <div class="card">
        ${dep("film", d.ffmpeg, "Motor de vídeo y audio", d.ffmpeg ? "Listo para reducir y convertir vídeos y audios" : "Se descarga una vez (unos 90 MB) al usarlo por primera vez", d.ffmpeg ? "" : '<button class="btn ghost sm" id="h-ff">Descargar</button>')}
        ${dep("send", d.turbosend, "TurboSEND", d.turbosend ? "Instalado: puedes enviar desde el clic derecho" : d.turbosendOld ? "Tu versión es antigua: actualízala para enviar desde el clic derecho" : "Necesario para «Enviar con TurboSEND»", d.turbosend ? "" : `<button class="btn ghost sm" id="h-ts">${d.turbosendOld ? "Actualizar" : "Instalar"}</button>`)}
        ${dep("shield", d.virustotal, "VirusTotal", d.virustotal ? "Clave guardada: comprueba con decenas de antivirus" : "Opcional: con una clave gratuita, «¿Es seguro?» consulta 70 antivirus", d.virustotal ? '<button class="btn ghost sm" id="h-vt">Quitar</button>' : '<button class="btn ghost sm" id="h-vt">Añadir</button>')}
        ${dep("doc", d.office, "Office o LibreOffice", d.office ? esc(d.office) + ": puedes pasar documentos a PDF" : "Necesario para pasar documentos de Word, Excel o PowerPoint a PDF", "")}
      </div>
      <div class="label">Rapidez<span class="gl"></span></div>
      <div class="card"><div class="dep"><div class="di">${ic("bolt")}</div><div><b>Abrir al instante</b><span>Deja TurboMENU preparado al iniciar sesión (usa algo de memoria).</span></div><label class="toggle"><input type="checkbox" id="h-pre" ${info.prewarm ? "checked" : ""} aria-label="Abrir al instante"><i></i></label></div>
        <div class="dep"><div class="di">${ic("clock")}</div><div><b>Minutos preparado tras cerrar</b><span>Si lo vuelves a usar en ese rato, se abre al instante.</span></div><div class="seg mini" id="h-idle">${[5, 15, 30, 60].map((m) => `<button data-v="${m}" class="${(info.idleMins || 15) === m ? "on" : ""}">${m}</button>`).join("")}</div></div></div>
      <div class="label">Privacidad<span class="gl"></span></div>
      <div class="card"><div class="dep"><div class="di">${ic("hash")}</div><div><b>Preguntar si el archivo es conocido</b><span>En «¿Es seguro?», consulta la huella del archivo en CIRCL (un servicio público de Luxemburgo). El archivo no se sube.</span></div><label class="toggle"><input type="checkbox" id="h-known" ${d.knownLookup === "yes" ? "checked" : ""} aria-label="Preguntar si el archivo es conocido"><i></i></label></div></div>
      </details>
    `);
    useCards(menu.actions);
    $("#h-set").ontoggle = (e) => { S.sett = e.target.open; fit(); };
    $("#h-mine").onclick = () => { S.home = true; start({ ...S.job, action: "menu", files: [] }); };
    $("#h-menu").onclick = async () => {
      $("#h-menu").disabled = true;
      try {
        if (info.installed) await api.UninstallMenu(); else await api.InstallMenu();
        toast(info.installed ? "Quitado del clic derecho" : "Añadido al clic derecho");
        again();
      } catch (e) { toast(errText(e), "error"); const b = $("#h-menu"); if (b) b.disabled = false; }
    };
    const ff = $("#h-ff");
    if (ff) ff.onclick = () => downloadFFmpeg(ff).then(again).catch(() => { }); // el fallo ya lo ha contado
    const ts = $("#h-ts");
    if (ts) ts.onclick = () => api.OpenTurboSETUP();
    $("#h-vt").onclick = () => d.virustotal ? ask({
      title: "¿Quito la clave de VirusTotal?", text: "«¿Es seguro?» dejará de preguntar a los 70 antivirus. Para volver a usarlos tendrás que pegarla otra vez.",
      buttons: [["Dejarla", "primary"], ["Quitarla", "ghost", async () => { try { await api.SetVTKey(""); S.deps.virustotal = false; toast("Clave quitada"); } catch (e) { toast(errText(e), "error"); } again(); }]],
    }) : vtKeyDialog(() => start(S.job));
    // Un interruptor se queda donde está solo si se ha guardado.
    const saved = async (el, save) => {
      const v = el.checked;
      el.disabled = true;
      try { await save(v); return true; } catch (e) { el.checked = !v; toast("No se ha podido guardar: " + errText(e), "error"); return false; }
      finally { el.disabled = false; }
    };
    $("#h-pre").onchange = (e) => saved(e.target, (v) => api.SetPrewarm(v));
    $$("#h-idle button").forEach((b) => (b.onclick = async () => {
      try { await api.SetIdleMins(+b.dataset.v); $$("#h-idle button").forEach((x) => x.classList.toggle("on", x === b)); toast("Guardado"); } catch (e) { toast(errText(e), "error"); }
    }));
    $("#h-known").onchange = async (e) => {
      const v = e.target.checked ? "yes" : "no";
      if (await saved(e.target, () => api.SetKnownLookup(v))) { S.deps.knownLookup = v; toast(v === "yes" ? "Se consultará CIRCL" : "No se consultará fuera de tu PC"); }
    };
    $("#h-mod").onchange = async (e) => {
      const on = e.target.checked;
      e.target.disabled = true;
      toast(on ? "Añadiendo al menú nuevo… (unos segundos)" : "Quitando del menú nuevo…");
      try { await api.SetModernMenu(on); toast(on ? "Listo: pulsa con el botón derecho en un archivo" : "Quitado del menú nuevo"); }
      catch (err) { toast(errText(err), "error"); }
      again();
    };
    setFoot("");
    fit();
  };

  // ---------- las acciones, como tarjetas ----------
  // Las mismas y en el mismo orden que en el clic derecho: en el inicio salen todas y piden el
  // archivo; al soltar algo encima, solo las que valen para eso.
  const vale = (a, files) => files.every((f) => (f.kind === "drive" ? a.drive : f.isDir ? a.dirs : a.files && (!a.exts.length || a.exts.includes(String(f.ext || "").toLowerCase())))
    || (a.back && files.length === 1 && f.isDir && f.kind !== "drive"));
  const actCards = (list) => `<div class="opts">${list.map((a) => `<button class="opt" data-a="${esc(a.id)}"><span class="opt-top"><span class="opt-ic">${ic((ACT[a.id] || ACT.home).icon)}</span><b title="${esc(a.title)}">${esc(a.title)}</b></span><span class="opt-sub"><span class="os">${esc(a.needs ? "Necesita " + a.needs : a.sub)}</span></span></button>`).join("")}</div>`;
  const useCards = (list, files) => $$("[data-a]").forEach((b) => (b.onclick = () => doAction(list.find((a) => a.id === b.dataset.a), files)));

  async function doAction(a, files) {
    const job = S.job;
    if (a.needs && !files) { S.home = true; return start({ ...job, action: a.id, files: [] }); } // primero, lo que falta
    try {
      const need = a.back && !a.files; // se usan dentro de una carpeta
      let paths = files ? files.map((f) => f.path) : need ? [await api.PickFolder(a.id === "paste" ? "¿En qué carpeta lo guardo?" : "¿En qué carpeta guardo lo que mandes?", "")] : await api.PickFiles(a.id);
      paths = (paths || []).filter(Boolean);
      if (!paths.length || S.job !== job) return;
      if (a.id === "paste") {
        const p = await api.PasteInto(paths[0]);
        return toastAct(`Guardado como «${baseName(p)}»`, "Ver", () => api.Reveal(p));
      }
      S.home = true;
      await chain(a.id, paths);
    } catch (e) { toast(errText(e), "error"); }
  }

  R.drop = async (job) => {
    const files = job.files || [], { actions } = await api.MenuActions();
    if (S.job !== job) return;
    const list = actions.filter((a) => vale(a, files));
    setBody(`<div class="label">¿Qué hago con ${files.length === 1 ? "esto" : "estos " + files.length}?<span class="gl"></span></div>${actCards(list)}`);
    setFoot(`<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
    $("#f-close").onclick = close;
    useCards(list, files);
    fit();
  };

  // ---------- tu menú ----------
  R.menu = async (job) => {
    let list = (await api.MenuActions()).actions, changed = false;
    if (S.job !== job) return;
    setHeader(job, "Lo que sale en «Turbo» al pulsar con el botón derecho");
    const home = S.esc = async () => { S.esc = null; try { start(await api.SetJob("home", [])); } catch (e) { toast(errText(e), "error"); } };
    setBody(`<p class="dimtxt lead">Apaga lo que no uses y arrastra para ordenar.</p><div class="mine" id="mine"></div><div class="sr" id="m-say" aria-live="polite"></div>`);
    setFoot(`<button class="btn ghost" id="m-reset">${ic("undo")}Como venía</button><span class="grow"></span><button class="btn primary" id="f-close">Hecho</button>`);
    $("#f-close").onclick = home;
    const box = $("#mine");
    const where = (a) => (a.needs ? `Necesita ${a.needs}` : a.back ? "En el hueco de una carpeta" : "");
    const paint = (v) => {
      list = v.actions; changed = v.changed;
      $("#m-reset").hidden = !changed;
      box.innerHTML = list.map((a) => `<div class="mrow ${a.off ? "off" : ""}" data-m="${esc(a.id)}"><button class="grip" title="Arrastra, o usa las flechas" aria-label="Mover «${esc(a.title)}» con las flechas">${ic("grip")}</button><span class="mi">${ic((ACT[a.id] || ACT.home).icon)}</span><b>${esc(a.title)}</b><span class="dimtxt">${esc(where(a))}</span><label class="toggle"><input type="checkbox" ${a.off ? "" : "checked"} aria-label="${esc(a.title)}"><i></i></label></div>`).join("");
      fit();
    };
    const ids = () => $$(".mrow", box).map((x) => x.dataset.m);
    const off = () => $$(".mrow", box).filter((x) => !$("input", x).checked).map((x) => x.dataset.m);
    // Se guarda según se cambia. Si no se puede, se vuelve a lo que hay guardado.
    const save = async (orden, fuera) => {
      try {
        await api.SetMenuActions(orden, fuera);
        const v = await api.MenuActions();
        $("#m-reset").hidden = !v.changed;
        return true;
      } catch (e) {
        toast(errText(e), "error");
        paint(await api.MenuActions());
        return false;
      }
    };
    box.onchange = (e) => { e.target.closest(".mrow").classList.toggle("off", !e.target.checked); save(ids(), off()); };
    // Arrastrar: la fila se va cambiando de sitio con las de al lado según pasa por ellas.
    let drag = null, was = "";
    box.onpointerdown = (e) => {
      const g = e.target.closest(".grip");
      if (!g || e.button) return;
      drag = g.closest(".mrow"); was = ids().join();
      drag.classList.add("drag");
      box.setPointerCapture(e.pointerId);
    };
    box.onpointermove = (e) => {
      if (!drag) return;
      const over = $$(".mrow", box).find((x) => { const q = x.getBoundingClientRect(); return e.clientY >= q.top && e.clientY < q.bottom; });
      if (!over || over === drag) return;
      const q = over.getBoundingClientRect(), down = drag.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING;
      if (down ? e.clientY > q.top + q.height / 2 : e.clientY < q.top + q.height / 2) box.insertBefore(drag, down ? over.nextSibling : over);
    };
    box.onpointerup = box.onpointercancel = () => {
      if (!drag) return;
      drag.classList.remove("drag"); drag = null;
      if (ids().join() !== was) save(ids(), off());
    };
    // Con el teclado: flechas en el agarre. Se guarda al soltar la tecla.
    let moved = false;
    box.onkeydown = (e) => {
      const g = e.target.closest(".grip"), d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (!g || !d) return;
      e.preventDefault();
      const row = g.closest(".mrow"), to = d < 0 ? row.previousElementSibling : row.nextElementSibling;
      if (!to) return;
      box.insertBefore(row, d < 0 ? to : to.nextSibling);
      g.focus(); moved = true;
      row.scrollIntoView({ block: "nearest" });
      $("#m-say").textContent = `${$("b", row).textContent}: ${ids().indexOf(row.dataset.m) + 1} de ${ids().length}`;
    };
    box.onkeyup = () => { if (moved) { moved = false; save(ids(), off()); } };
    $("#m-reset").onclick = async () => {
      const orden = ids(), fuera = off();
      if (await save([], [])) { paint(await api.MenuActions()); toastUndo("El menú está como venía", async () => { if (await save(orden, fuera)) paint(await api.MenuActions()); }); }
    };
    paint(await api.MenuActions());
  };

  async function downloadFFmpeg(btn, onProgress) {
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>Descargando…'; }
    sub("ffmpeg-dl", (p) => {
      const pc = p.total ? Math.round((p.done / p.total) * 100) : 0;
      if (btn) btn.innerHTML = `<span class="spinner"></span>${pc} %`;
      onProgress && onProgress(p);
    });
    try {
      await api.DownloadFFmpeg();
      S.deps.ffmpeg = "ok";
      toast("Motor de vídeo listo");
    } catch (e) {
      toast(errText(e), "error");
      if (btn) { btn.disabled = false; btn.innerHTML = "Reintentar"; }
      throw e;
    } finally { H["ffmpeg-dl"] = null; }
  }

  // what: para qué hace falta, si no es para un vídeo. back: a dónde vuelve «Cancelar».
  function needFFmpeg(again, what, back) {
    setBody(`<div class="needbox">
      <div class="tile">${ic("film")}</div>
      <h3>Falta el motor de vídeo</h3>
      <p>${what ? `Para guardar en ${esc(what)}` : "Para trabajar con vídeo y audio"}, TurboMENU necesita FFmpeg. Se descarga una sola vez (unos 90 MB) de su página oficial y se queda guardado.</p>
      <div class="pbar" id="ff-bar" hidden><i></i></div>
    </div>`);
    setFoot(`<button class="btn ghost" id="f-close">${back ? "Volver" : "Cancelar"}</button><span class="grow"></span><button class="btn primary" id="ff-go">${ic("download")}Descargar y seguir</button>`);
    $("#f-close").onclick = back || close;
    $("#ff-go").onclick = async () => {
      const bar = $("#ff-bar");
      bar.hidden = false;
      try {
        await downloadFFmpeg($("#ff-go"), (p) => { bar.firstElementChild.style.width = (p.total ? (p.done / p.total) * 100 : 5) + "%"; });
        again();
      } catch (_) { }
    };
    fit();
  }

  function needOffice() {
    setBody(`<div class="needbox">
      <div class="tile">${ic("doc")}</div>
      <h3>Hace falta Office o LibreOffice</h3>
      <p>Para pasar documentos de Word, Excel o PowerPoint a PDF hace falta tener instalado Microsoft Office o LibreOffice (gratis). No se ha encontrado ninguno en este PC.</p>
    </div>`);
    setFoot(`<span class="grow"></span><button class="btn ghost" id="f-lo">${ic("ext")}Descargar LibreOffice</button><button class="btn primary" id="f-close">Cerrar</button>`);
    $("#f-close").onclick = close;
    $("#f-lo").onclick = () => api.OpenURL("https://es.libreoffice.org/descarga/libreoffice/");
    fit();
  }

  function needTurboSEND() {
    const old = S.deps.turbosendOld;
    setBody(`<div class="needbox">
      <div class="tile">${ic("send")}</div>
      <h3>${old ? "Hay que actualizar TurboSEND" : "TurboSEND no está instalado"}</h3>
      <p>${old ? "Tu TurboSEND es de una versión anterior que aún no sabe recibir envíos desde el clic derecho. Actualízalo con TurboSETUP y vuelve a probar." : "«Enviar con TurboSEND» usa TurboSEND por detrás para mandar archivos de cualquier tamaño por un enlace. Instálalo con TurboSETUP y vuelve a probar."}</p>
    </div>`);
    setFoot(`<button class="btn ghost" id="f-close">Cerrar</button><span class="grow"></span><button class="btn primary" id="f-ts">${ic("download")}${old ? "Actualizar" : "Instalar"} TurboSEND</button>`);
    $("#f-close").onclick = close;
    $("#f-ts").onclick = () => { api.OpenTurboSETUP(); close(); };
    fit();
  }

  // ---------- reducir y convertir ----------
  R.reduce = (job) => runPlan(job, "reduce");
  R.convert = (job) => runPlan(job, "convert");

  const filesKey = (job) => job.files.map((f) => f.path).join("|");
  // Tipos que «Convertir» sabe tratar, y cómo se llaman cuando vienen mezclados.
  const CONV = { image: "image", video: "media", audio: "media", pdf: "pdf", doc: "doc" };

  async function runPlan(job, mode) {
    const k = S.keep;
    S.keep = null;
    setBody(`<div class="prog"><div class="pbar indet"><i></i></div></div>`);
    const plan = await api.Plan(mode);
    if (S.job !== job) return;
    if (plan.error) return fail(plan.error);
    if (plan.info) setHeader(job, plan.info);
    if (plan.needs === "ffmpeg" && !S.deps.ffmpeg) return needFFmpeg(() => runPlan(job, mode));
    if (plan.needs === "office" && !S.deps.office) return needOffice();
    S.plan = plan;
    S.sel = { replace: false, start: 0, length: 0 };
    // Al volver de un trabajo cancelado (o que ha fallado), lo que se había elegido.
    const old = k && k.mode === mode && k.files === filesKey(job) ? k.sel : null;
    if (mode === "reduce") renderReduce(job, plan, old); else renderConvert(job, plan, old);
  }

  const badge = (o, last) => (last ? '<span class="rec">Lo último</span>' : o.rec ? '<span class="rec">Recomendado</span>' : "");
  function optCard(o, selected, last) {
    const iconHtml = o.brand ? `<span class="opt-ic brand">${esc(o.brand)}</span>` : o.icon ? `<span class="opt-ic">${ic(o.icon)}</span>` : "";
    return `<button class="opt ${selected ? "on" : ""} ${o.disabled ? "dis" : ""}" data-id="${esc(o.id)}" ${o.disabled ? 'title="' + esc(o.needs || "") + '"' : ""}>
      ${badge(o, last)}
      <span class="opt-top">${iconHtml}<b title="${esc(o.title)}">${esc(o.title)}</b></span>
      ${o.sub || o.est ? `<span class="opt-sub"><span class="os">${esc(o.sub || "")}</span>${o.est ? `<span class="est">≈ ${fmtSize(o.est)}</span>` : ""}</span>` : ""}
      ${o.disabled && o.needs ? `<span class="needs">${esc(o.needs)}</span>` : ""}
    </button>`;
  }
  const goalCard = (g, on, last) => (g.own ? `<div class="own">${optCard(g, on, last)}<button class="ox" data-del="${esc(g.id)}" title="Quitar «${esc(g.title)}»" aria-label="Quitar ${esc(g.title)}">${ic("x")}</button></div>` : optCard(g, on, last));
  const entHint = (t) => `<span class="hint ent" id="ent">${esc(t)}</span>`;
  const num1 = (s) => { const v = String(s).trim().replace(",", "."); return /^\d*\.?\d+$/.test(v) ? parseFloat(v) : NaN; };

  // Un aviso de abajo con «Deshacer» (u otra cosa que se pueda hacer).
  const toastUndo = (text, undo) => toastAct(text, "Deshacer", undo);
  function toastAct(text, label, undo) {
    const el = document.createElement("div");
    el.className = "toast ok act";
    el.innerHTML = ic("check") + `<span>${esc(text)}</span><button class="linkbtn">${esc(label)}</button>`;
    $("#toasts").appendChild(el);
    const t = setTimeout(() => el.remove(), 7000);
    $("button", el).onclick = () => { clearTimeout(t); el.remove(); undo(); };
  }

  // Lo que hace falta para no dar por bueno un peso que no ahorra nada.
  const noSave = (est, orig) => !!est && !!orig && est >= orig * 0.97;

  function renderReduce(job, plan, old) {
    if (plan.packed) return renderPacked(job);
    const sel = S.sel, files = job.files, many = files.length > 1;
    const orig = plan.origSize || job.total;
    const biggest = many ? Math.max(...files.map((f) => f.size || 0)) : orig;
    const zip = plan.kind === "zip", image = plan.kind === "image";
    const last = plan.last || {};
    const goals = plan.goals || [], quals = plan.qualities || [], presets = plan.presets || [];
    // Se abre como la última vez que se redujo algo de este tipo (menos «Reemplazar»).
    const from = old || (last.goal === "cust" && last.bytes < biggest ? { by: "peso", goal: "cust", targetBytes: last.bytes, change: last.change, all: last.all }
      : last.goal && goals.some((g) => g.id === last.goal) ? { by: "peso", goal: last.goal, change: last.change, all: last.all }
        : last.goal ? { change: last.change } : { by: last.preset || last.quality ? "calidad" : "", preset: last.preset, quality: last.quality, scale: last.scale, clean: last.clean });
    const isLast = (id) => !!id && (last.goal ? last.goal === id : last.preset === id);

    sel.by = from.by || ((plan.kind === "video" || plan.kind === "audio") && goals.length ? "peso" : "calidad");
    sel.goal = from.goal || (goals.find((g) => g.rec) || goals[0] || {}).id || "";
    sel.change = !!from.change && !!plan.change;
    sel.clean = !!from.clean && !!plan.photo;
    sel.start = from.start || 0; sel.length = from.length || 0;
    sel.picked = old ? old.picked : "";
    const goalOf = () => goals.find((g) => g.id === sel.goal);
    sel.all = from.all != null ? !!from.all : !!(goalOf() || {}).all;

    let html = plan.cut ? cutHTML(plan.cut) : "";
    if (image && !many) html += `
      <div class="compare" id="cmp"><img id="cmp-b" alt=""><div class="after-wrap"><img id="cmp-a" alt=""></div><div class="divider"></div><span class="tag l">Antes</span><span class="tag r">Después</span><span class="loading" id="cmp-l"><span class="spinner"></span></span></div>
      <div class="size-line"><span>Quedará en <b id="est">…</b></span><span class="pct" id="est-pct"></span></div>`;
    html += `<div class="seg tabs" id="by"><button data-by="peso">Hasta un peso</button><button data-by="calidad">${zip ? "ZIP normal" : "Por calidad"}</button></div>`;

    // --- hasta un peso ---
    // El ejemplo del campo: la mitad de lo que pesa, en números redondos.
    const kb = biggest < 1.2 * 1048576, half = biggest / (kb ? 2048 : 2097152);
    const eg = half >= 10 ? Math.round(half / 5) * 5 : half >= 1 ? Math.round(half) : "0,5";
    const units = (extra = "") => `<button data-u="KB" class="${kb ? "on" : ""}">KB</button><button data-u="MB" class="${kb ? "" : "on"}">MB</button>${extra}`;
    const fits = (plan.fitsIn || []);
    html += `<div id="t-peso" hidden>
      <div class="opts" id="goals">${goals.map((g) => goalCard(g, false, isLast(g.id))).join("")}<button class="opt add" id="g-add"><span class="opt-top"><span class="opt-ic">${ic("plus")}</span><b>Uno tuyo</b></span></button></div>
      ${fits.length ? `<p class="dimtxt fits">Tal como ${many ? "están ya caben" : "está ya cabe"} en ${esc(fits.length > 1 ? fits.slice(0, -1).join(", ") + " y " + fits[fits.length - 1] : fits[0])}.</p>` : ""}
      <div class="newsize" id="g-new" hidden>
        <div class="field"><input id="n-name" maxlength="24" placeholder="Nombre: Correo del trabajo" aria-label="Nombre del tamaño" spellcheck="false"></div>
        <div class="field"><input id="n-val" inputmode="decimal" placeholder="25" aria-label="Cuánto"><div class="seg mini" id="n-unit"><button data-u="KB">KB</button><button data-u="MB" class="on">MB</button>${["video", "image", "pdf"].includes(plan.kind) ? '<button data-u="px">px de ancho</button>' : ""}</div></div>
        <p class="badmsg" id="n-msg" role="alert" hidden></p>
        <div class="newsize-b"><button class="btn ghost sm" id="n-no">Cancelar</button><button class="btn primary sm" id="n-ok">Guardar</button></div>
      </div>
      <div class="label">O el peso que quieras<span class="gl"></span></div>
      <div class="field" id="cust-f"><input id="cust" inputmode="decimal" placeholder="Por ejemplo, ${eg}" aria-label="Peso máximo"><div class="seg mini" id="unit">${units()}</div></div>
      <p class="badmsg" id="cust-m" role="alert" hidden></p>
      ${many && !zip ? `<div class="seg" id="each" style="margin-top:8px"><button data-all="">Cada archivo</button><button data-all="1">Todos juntos</button></div>` : ""}
      ${plan.change ? `<label class="chk change"><input type="checkbox" id="change" ${sel.change ? "checked" : ""}>${chk}<span>Cambiar de formato si así queda mejor</span></label>` : ""}
      <div id="choices" aria-live="polite"></div>
    </div>`;

    // --- por calidad ---
    html += `<div id="t-calidad" hidden>`;
    if (image) {
      sel.quality = from.quality || plan.image.quality;
      sel.scale = (plan.image.scales.find((s) => s.id === from.scale) || plan.image.scales[0] || { id: "" }).id;
      if (many) html += `<div class="note">${ic("image")}<div class="nt">Se aplicará a las <b>${files.length} imágenes</b> la misma calidad y tamaño.</div></div>`;
      html += `<div class="label">Calidad<span class="gl"></span></div>
        <div class="qrow"><input type="range" class="range" id="q" min="10" max="100" value="${sel.quality}" aria-label="Calidad"><span class="qv"><b id="qv">${sel.quality}</b> %</span></div>
        <div class="label">Tamaño de la imagen<span class="gl"></span></div>
        <div class="seg" id="scales">${plan.image.scales.map((s) => `<button data-id="${s.id}" class="${s.id === sel.scale ? "on" : ""}">${esc(s.title)}${s.sub ? `<small>${esc(s.sub)}</small>` : ""}</button>`).join("")}</div>`;
    } else if (quals.length) {
      sel.preset = quals.some((q) => q.id === from.preset) ? from.preset : (quals.find((q) => q.rec) || quals[1] || quals[0]).id;
      html += `<div class="seg" id="quals">${quals.map((q) => `<button data-id="${q.id}">${esc(q.title)}<small>${q.est ? "≈ " + fmtSize(q.est) : ""}</small></button>`).join("")}</div>`;
    } else {
      sel.preset = (presets.find((p) => p.id === from.preset) || presets.find((p) => p.rec) || presets[0] || {}).id;
      html += `<div class="opts one" id="presets">${presets.map((p) => optCard(p, p.id === sel.preset, last.preset === p.id && presets.length > 1)).join("")}</div>`;
    }
    html += `<div class="note warn" id="nosave" hidden></div></div>`;

    if (plan.photo) html += photoHTML(plan.photo, many, sel.clean);
    if (plan.notes) html += plan.notes.map((n) => `<div class="note ${n.kind || ""}">${ic(n.kind === "warn" ? "alert" : "info")}<div class="nt">${esc(n.text)}</div></div>`).join("");
    const canReplace = !zip;
    if (canReplace && plan.noBin) html += `<div class="note">${ic("info")}<div class="nt">Está en una unidad sin papelera (USB o red): el original se queda y lo nuevo se guarda al lado.</div></div>`;
    setBody(html);
    const verb = zip ? "Comprimir" : "Reducir";
    setFoot(`${canReplace ? `<label class="chk ${plan.noBin ? "dis" : ""}" id="repl-l" title="${plan.noBin ? "Sin papelera no se reemplaza: no podrías recuperar el original" : "Si lo marcas, el original va a la papelera y la versión reducida ocupa su sitio"}"><input type="checkbox" id="repl" ${plan.noBin ? "disabled" : ""}>${chk}Reemplazar el original</label>` : ""}<span class="grow"></span>${entHint("Intro")}<button class="btn primary" id="go">${ic(zip ? "archive" : "shrink")}${verb}</button>`);
    const repl = $("#repl");
    if (repl) {
      repl.checked = sel.replace = !!(old && old.replace) && !plan.noBin;
      repl.onchange = () => (sel.replace = repl.checked);
    }

    // --- qué se puede pulsar ---
    let bad = "", saveNote = "";
    const target = () => (sel.goal === "cust" ? sel.custBytes || 0 : (goalOf() || {}).bytes || 0);
    const side = () => (sel.goal === "cust" ? 0 : (goalOf() || {}).side || 0);
    const ready = () => (sel.by === "calidad" ? !saveNote : !bad && !!(target() || side()) && !(list && list.done && !chosen()));
    const refresh = () => {
      $("#go").disabled = !ready();
      const again = sel.by === "peso" ? isLast(sel.goal) && (sel.goal !== "cust" || sel.custBytes === last.bytes) && !!last.change === sel.change : !!last.preset && last.preset === sel.preset;
      $("#ent").textContent = again ? "Intro para repetirlo" : "Intro para empezar";
      $("#ent").title = again ? "Es lo mismo que elegiste la última vez" : "";
      $("#ent").hidden = !ready();
      if (repl && !plan.noBin) {
        // Un trozo no sustituye al vídeo entero, ni un ZIP al documento.
        const cut = !!(sel.start || sel.length) || sel.by === "calidad" && sel.preset === "zip";
        repl.disabled = cut; $("#repl-l").classList.toggle("dis", cut);
        if (cut) repl.checked = sel.replace = false;
      }
    };

    // --- las formas de llegar al peso ---
    let list = null, early = null, seq = 0;
    const chosen = () => list && ((list.items || []).find((c) => c.id === sel.picked && c.fits) || (list.items || []).find((c) => c.fits));
    const showChoices = () => {
      const box = $("#choices");
      if (!box) return;
      const c = chosen();
      sel.format = c ? c.id : ""; sel.short = c ? c.short || 0 : 0;
      if (!list) { box.innerHTML = ""; return; }
      const rows = (list.items || []).filter((x) => x.fits);
      const wait = list.done ? "" : `<div class="calc"><span class="spinner"></span>${rows.length ? (sel.change || zip ? "Probando otras formas…" : "Comprobando cómo queda…") : "Calculando cómo quedaría…"}</div>`;
      const size = (x) => (x.about ? "≈ " : "") + fmtSize(x.size);
      if (sel.change || zip) {
        const best = rows.find((x) => x.rec) || rows[0];
        box.innerHTML = `<div class="chs" role="radiogroup" aria-label="Formas de llegar a ese peso">${rows.map((x) => `<button class="ch ${x === c ? "on" : ""}" role="radio" aria-checked="${x === c}" data-f="${esc(x.id)}">
          <span class="dotr"></span><span class="ch-t"><b>${esc(x.title)}</b>${x === best && rows.length > 1 ? '<span class="best">La mejor</span>' : ""}</span><span class="ch-s">${size(x)}</span>
          <span class="ch-d"><span class="look l${x.look}">${esc(x.lookText)}</span>${x.detail ? `<span>${esc(x.detail)}</span>` : ""}</span>
          ${x.note ? `<span class="ch-n">${esc(x.note)}</span>` : ""}</button>`).join("")}</div>${wait}`;
      } else {
        box.innerHTML = (c ? `<div class="onech"><span>Quedará en <b>${size(c)}</b></span><span class="look l${c.look}">${esc(c.lookText)}</span>${c.detail ? `<span class="od">${esc(c.detail)}</span>` : ""}</div>${c.note ? `<p class="dimtxt">${esc(c.note)}</p>` : ""}${c.look >= 3 && list.done && plan.change ? `<p class="dimtxt">Marca la casilla de arriba: en otro formato puede quedar mejor.</p>` : ""}` : "") + wait;
      }
      if (list.done && !c) {
        const least = list.least ? Math.ceil(list.least / 1024) * 1024 : 0;
        box.innerHTML += `<div class="note warn">${ic("alert")}<div class="nt">${least ? `<b>No cabe en ${fmtSize(target())}.</b> ${plan.change && !sel.change ? "Así, lo" : "Lo"} mínimo a lo que se puede llegar es ${fmtSize(least)}.<br><button class="btn ghost sm" id="ch-least">Usar ${fmtSize(least)}</button>` : esc(list.msg || "No se ha podido calcular. Prueba con otro peso.")}</div></div>`;
        if (least) $("#ch-least").onclick = () => { setCust(least); };
      }
      if (plan.better && sel.change) box.innerHTML += `<p class="dimtxt">Con el motor de vídeo se podrían probar también WEBP y AVIF. <button class="linkbtn" id="ch-ff">Descargarlo (unos 90 MB)</button></p>`;
      const ff = $("#ch-ff");
      if (ff) ff.onclick = () => { S.keep = { mode: "reduce", sel: { ...sel }, files: filesKey(job) }; needFFmpeg(() => runPlan(job, "reduce"), "WEBP y AVIF", () => runPlan(job, "reduce")); };
      $$(".ch", box).forEach((b) => {
        b.onclick = () => { sel.picked = b.dataset.f; showChoices(); showFit(); refresh(); const n = $(`.ch[data-f="${b.dataset.f}"]`); if (n) n.focus(); };
        b.ondblclick = () => { if (ready()) $("#go").click(); };
      });
    };
    let fitSeen = "";
    async function showFit() { // el antes y el después de la opción elegida
      const c = chosen();
      if (!$("#cmp") || sel.by !== "peso") return;
      const l = $("#cmp-l");
      if (!c) { l.hidden = !!(list && list.done); if (!list || list.done) { $("#est").textContent = "—"; $("#est-pct").textContent = ""; } return; }
      paintEst(c.size, orig);
      const key = list.id + "|" + c.id;
      if (!c.view || fitSeen === key) { if (!c.view && !fitSeen) l.hidden = true; return; }
      fitSeen = key; l.hidden = false;
      try {
        const v = await api.FitView(c.id);
        if (fitSeen !== key || !$("#cmp")) return;
        $("#cmp-b").src = v.before; $("#cmp-a").src = v.after;
      } catch (_) { if (fitSeen === key) fitSeen = ""; }
      if ($("#cmp-l")) $("#cmp-l").hidden = true;
    }
    let look = false; // recién marcada la casilla: que se vean las opciones aunque haya que bajar
    const got = (r) => {
      list = r; showChoices(); showFit(); refresh(); fit();
      if (look && r.items.length) requestAnimationFrame(() => { const b = $("#choices"); if (b) b.scrollIntoView({ block: "nearest" }); });
      if (r.done) look = false;
    };
    sub("choices", (r) => { if (S.busy) return; if (list && r.id === list.id) got(r); else early = r; });
    const ask4 = debounce(async (my) => {
      if (my !== seq || S.job !== job || S.busy) return;
      try {
        const r = await api.Choices({ target: target(), side: side(), all: many && !!sel.all, change: !!sel.change, clean: !!sel.clean, start: sel.start, length: sel.length });
        if (my !== seq || S.job !== job || S.busy || !$("#choices")) return;
        got(early && early.id === r.id ? early : r);
      } catch (e) { if (my === seq && $("#choices")) got({ id: -1, items: [], done: true, msg: errText(e) }); }
    }, 180);
    const recalc = () => {
      const my = ++seq;
      const on = sel.by === "peso" && !bad && !!(target() || side());
      sel.targetBytes = target(); sel.side = side();
      if (on) {
        list = { id: -2, items: [], done: false };
        showChoices(); ask4(my);
      } else {
        if (list) api.Cancel("choices");
        list = null; showChoices();
      }
      showFit(); refresh();
    };

    // --- pestañas, tarjetas y casilla ---
    const showBy = () => {
      $$("#by button").forEach((b) => b.classList.toggle("on", b.dataset.by === sel.by));
      $("#t-peso").hidden = sel.by !== "peso"; $("#t-calidad").hidden = sel.by !== "calidad";
    };
    const setBy = (by) => {
      sel.by = by; showBy(); recalc();
      if (by === "calidad") { fitSeen = ""; if (image) preview(job, sel, nosave); }
      fit();
    };
    $$("#by button").forEach((b) => (b.onclick = () => { if (b.dataset.by !== sel.by) setBy(b.dataset.by); }));
    const cust = $("#cust");
    const badCust = (t) => {
      bad = t;
      const m = $("#cust-m");
      $("#cust-f").classList.toggle("err", !!t);
      if (m.textContent !== t) { m.textContent = t; m.hidden = !t; fit(); }
    };
    const paintGoals = () => {
      $$("#goals .opt[data-id]").forEach((b) => b.classList.toggle("on", b.dataset.id === sel.goal));
      $$("#each button").forEach((b) => b.classList.toggle("on", !!b.dataset.all === !!sel.all));
    };
    let card = sel.goal === "cust" ? (goals[0] || {}).id || "" : sel.goal; // a ella se vuelve al borrar el peso escrito
    const pick = (id) => {
      sel.goal = card = id; sel.picked = "";
      if (many && goalOf()) sel.all = !!goalOf().all;
      cust.value = ""; badCust(""); paintGoals(); recalc();
    };
    const limit = () => (many && !sel.all ? biggest : orig);
    const readCust = () => {
      sel.unit = $("#unit .on").dataset.u;
      const v = num1(cust.value), b = Math.round(v * (sel.unit === "KB" ? 1024 : 1048576));
      sel.goal = "cust"; sel.custBytes = b > 0 ? b : 0; sel.picked = "";
      const part = sel.length ? sel.length / plan.cut.duration : 1;
      badCust(!(b > 0) ? "Tiene que ser un número mayor que 0." : limit() && b >= limit() * part ? `Ya pesa menos de lo que pides (${fmtSize(limit() * part)}): pon un número más pequeño.` : "");
      paintGoals(); recalc();
    };
    const setCust = (bytes) => {
      const kb = bytes < 1048576;
      $$("#unit button").forEach((b) => b.classList.toggle("on", b.dataset.u === (kb ? "KB" : "MB")));
      cust.value = kb ? String(Math.ceil(bytes / 1024)) : String(Math.ceil(bytes / 1048576 * 100) / 100).replace(".", ",");
      readCust();
    };
    cust.oninput = () => (cust.value.trim() ? readCust() : pick(card));
    $$("#unit button").forEach((b) => (b.onclick = () => { $$("#unit button").forEach((x) => x.classList.toggle("on", x === b)); if (cust.value.trim()) readCust(); }));
    $$("#goals .opt[data-id]").forEach((b) => { b.onclick = () => pick(b.dataset.id); b.ondblclick = () => { if (ready()) $("#go").click(); }; });
    $$("#each button").forEach((b) => (b.onclick = () => { sel.all = !!b.dataset.all; paintGoals(); if (sel.goal === "cust" && cust.value.trim()) readCust(); else recalc(); }));
    const change = $("#change");
    if (change) change.onchange = () => { sel.change = look = change.checked; sel.picked = ""; recalc(); fit(); };

    // --- tamaños propios ---
    const reopen = (goal) => { S.keep = { mode: "reduce", sel: { ...sel, by: "peso", goal }, files: filesKey(job) }; return runPlan(job, "reduce"); };
    const box = $("#g-new"), nmsg = (t) => { $("#n-msg").textContent = t; $("#n-msg").hidden = !t; fit(); };
    $("#g-add").onclick = () => { box.hidden = !box.hidden; if (!box.hidden) $("#n-name").focus(); fit(); };
    $("#n-no").onclick = () => { box.hidden = true; $("#g-add").focus(); fit(); };
    $$("#n-unit button").forEach((b) => (b.onclick = () => { $$("#n-unit button").forEach((x) => x.classList.toggle("on", x === b)); $("#n-val").placeholder = b.dataset.u === "px" ? "1920" : b.dataset.u === "KB" ? "500" : "25"; }));
    $("#n-ok").onclick = async () => {
      const u = $("#n-unit .on").dataset.u, v = num1($("#n-val").value);
      if (!$("#n-name").value.trim()) { nmsg("Ponle un nombre."); return $("#n-name").focus(); }
      if (!(v > 0)) { nmsg("Pon un número mayor que 0."); return $("#n-val").focus(); }
      try {
        const s = await api.AddSize($("#n-name").value.trim(), u === "px" ? 0 : Math.round(v * (u === "KB" ? 1024 : 1048576)), u === "px" ? Math.round(v) : 0);
        await reopen("own:" + s.id);
        if (S.job === job && !$(`#goals .opt[data-id="own:${s.id}"]`)) toast(`«${s.name}» guardado. Este archivo ya cabe ahí.`);
      } catch (e) { nmsg(errText(e)); }
    };
    box.onkeydown = (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); $("#n-ok").click(); } };
    $$("[data-del]").forEach((b) => (b.onclick = async () => {
      try {
        const g = await api.RemoveSize(b.dataset.del);
        await reopen(sel.goal === b.dataset.del ? "" : sel.goal);
        toastUndo(`«${g.name}» quitado`, async () => { try { await api.AddSize(g.name, g.bytes || 0, g.side || 0); if (S.job === job && !S.busy) await reopen(sel.goal); } catch (e) { toast(errText(e), "error"); } });
      } catch (e) { toast(errText(e), "error"); }
    }));

    // --- por calidad ---
    // Si no va a pesar menos, no se deja hacer: se propone la calidad que sí ahorra.
    function nosave(html, fix) {
      const n = $("#nosave");
      if (!n) return;
      saveNote = html || "";
      const h = html ? ic("alert") + `<div class="nt">${html}</div>` : "";
      if (n.dataset.h !== h) { n.dataset.h = h; n.innerHTML = h; n.hidden = !html; const b = $("#ns-fix"); if (b) b.onclick = fix; fit(); }
      refresh();
    }
    const est = {}; quals.forEach((q) => (est[q.id] = q.est));
    const part = () => (sel.length && plan.cut ? sel.length / plan.cut.duration : 1);
    const paintQuals = () => {
      if (!quals.length) return;
      $$("#quals button").forEach((b) => {
        const e = est[b.dataset.id], no = part() === 1 && noSave(e, orig);
        b.classList.toggle("on", b.dataset.id === sel.preset); b.classList.toggle("no", no);
        $("small", b).textContent = !e ? "" : no ? "no ahorra" : "≈ " + fmtSize(e * part());
      });
      if (part() === 1 && noSave(est[sel.preset], orig)) {
        const ok = quals.find((q) => est[q.id] && !noSave(est[q.id], orig));
        nosave(ok ? `Con esta calidad no pesaría menos: ya está bastante comprimido.<br><button class="btn ghost sm" id="ns-fix">Usar ${esc(ok.title)}</button>` : "Ya está muy comprimido: con ninguna calidad pesaría menos. Prueba con «Hasta un peso».", () => pickQ(ok.id));
      } else nosave("");
    };
    const pickQ = (id) => { sel.preset = id; $$("#presets .opt").forEach((b) => b.classList.toggle("on", b.dataset.id === id)); paintQuals(); refresh(); };
    $$("#presets .opt:not(.dis), #quals button").forEach((b) => { b.onclick = () => pickQ(b.dataset.id); b.ondblclick = () => { pickQ(b.dataset.id); if (ready()) $("#go").click(); }; });
    // Estimaciones más finas que llegan después (se codifica una muestra).
    sub("plan-est", (e) => { est[e.id] = e.est; paintQuals(); });

    if (image) {
      const q = $("#q"), qv = $("#qv");
      const paint = () => { q.style.setProperty("--p", ((q.value - 10) / 90) * 100 + "%"); qv.textContent = q.value; };
      paint();
      const prev = debounce(() => { if (sel.by === "calidad") preview(job, sel, nosave); }, 90);
      q.oninput = () => { sel.quality = +q.value; paint(); prev(); };
      sel.setQ = (v) => { q.value = v; q.oninput(); };
      $$("#scales button").forEach((b) => (b.onclick = () => { $$("#scales button").forEach((x) => x.classList.toggle("on", x === b)); sel.scale = b.dataset.id; prev(); }));
      const cmp = $("#cmp");
      if (cmp) {
        const move = (e) => { const r = cmp.getBoundingClientRect(); cmp.style.setProperty("--x", Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)) + "%"); };
        cmp.addEventListener("pointerdown", (e) => { cmp.setPointerCapture(e.pointerId); move(e); });
        cmp.addEventListener("pointermove", (e) => { if (e.buttons) move(e); });
      }
    }
    if (plan.photo) {
      const c = $("#clean");
      c.onchange = () => { sel.clean = c.checked; if (sel.by === "peso") recalc(); };
      $("#clean-only").onclick = () => execute(job, "clean", sel);
    }
    if (plan.cut) cutPanel(plan.cut, sel, () => { paintQuals(); if (sel.goal === "cust" && cust.value.trim()) readCust(); else recalc(); });
    $("#go").onclick = () => execute(job, "reduce", sel);
    paintGoals(); paintQuals(); showBy();
    if (sel.goal === "cust") setCust(from.custBytes || from.targetBytes || 0); else recalc();
    if (image && sel.by === "calidad") preview(job, sel, nosave);
    refresh();
    fit();
  }

  // Un ZIP, un RAR… ya va comprimido: se dice, y qué se puede hacer.
  function renderPacked(job) {
    setBody(`<div class="needbox"><div class="tile">${ic("archive")}</div><h3>Ya está comprimido</h3>
      <p>Meterlo en un ZIP no le quitaría peso. Si necesitas que ocupe menos, descomprímelo y usa «Reducir tamaño» en la carpeta: ahí se pueden hacer más ligeros las fotos y los vídeos de dentro.</p></div>`);
    setFoot(`<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
    $("#f-close").onclick = close;
    fit();
  }

  // ---------- datos privados de una foto ----------
  function photoHTML(p, many, on) {
    const cam = p.camera ? `la cámara (${esc(p.camera)})` : "", when = p.date ? `la fecha (${esc(p.date)})` : "";
    let t;
    if (many) t = p.place ? `<b>${p.place === 1 ? "Una de estas fotos dice" : `${p.place} de estas fotos dicen`} dónde se ${p.place === 1 ? "hizo" : "hicieron"}.</b>` : `Llevan dentro con qué cámara se hicieron${p.camera ? ` (${esc(p.camera)})` : ""}.`;
    else if (p.place) t = `<b>Esta foto dice dónde se hizo</b>${p.where ? ` (${esc(p.where)})` : ""}${cam || when ? ". También lleva " + [cam, when].filter(Boolean).join(" y ") : ""}.`;
    else t = `Lleva dentro ${[cam || "datos de la cámara", when].filter(Boolean).join(" y ")}.`;
    return `<div class="note ${p.place ? "warn" : ""}" id="photo">${ic(p.place ? "pin" : "info")}<div class="nt">${t}
      <div class="ph-b"><label class="chk"><input type="checkbox" id="clean" ${on ? "checked" : ""}>${chk}Quitar lugar y cámara</label><button class="linkbtn" id="clean-only" title="Una copia igual de buena, sin esos datos. No la hace más pequeña.">Solo quitarlos, sin reducir</button></div></div></div>`;
  }

  // ---------- usar solo un trozo del vídeo ----------
  const clock = (s) => { const t = Math.round(s * 10) / 10, m = Math.floor(t / 60), x = t - m * 60; return `${m >= 60 ? Math.floor(m / 60) + ":" + String(m % 60).padStart(2, "0") : m}:${String(Math.floor(x)).padStart(2, "0")}${t % 1 ? "," + Math.round((t % 1) * 10) : ""}`; };
  function cutHTML(c) {
    return `<div class="cutbox" id="cut"><button class="cut-h" id="cut-t" aria-expanded="false">${ic("scissors")}<b>Usar solo un trozo</b><span id="cut-s">Entero · ${clock(Math.floor(c.duration))}</span>${ic("chev")}</button>
      <div id="cut-b" hidden>
        <div class="cut-f" style="aspect-ratio:${c.width} / ${c.height}"><img id="cut-img" alt="Fotograma del corte"><span class="loading" id="cut-l"><span class="spinner"></span></span></div>
        <div class="cut-st" id="cut-st"><div class="cut-fr" id="cut-fr"></div><i class="cut-off l"></i><i class="cut-off r"></i><i class="cut-on"></i>
          <button class="cut-k a" id="cut-a" role="slider" aria-label="Principio" title="Principio: arrástralo o usa las flechas"></button><button class="cut-k z" id="cut-z" role="slider" aria-label="Final" title="Final: arrástralo o usa las flechas"></button></div>
        <div class="cut-i"><span id="cut-x"></span><button class="linkbtn" id="cut-r" hidden>Volver al vídeo entero</button></div>
      </div></div>`;
  }

  function cutPanel(c, sel, changed) {
    const D = c.duration, MIN = Math.min(0.5, D / 4);
    let a = sel.start || 0, z = sel.length ? a + sel.length : D, seq = 0, loaded = false;
    const st = $("#cut-st"), A = $("#cut-a"), Z = $("#cut-z"), r1 = (v) => Math.round(v * 10) / 10;
    const paint = () => {
      const pa = (a / D) * 100, pz = (z / D) * 100, whole = a <= 0 && z >= D;
      st.style.setProperty("--a", pa + "%"); st.style.setProperty("--z", pz + "%");
      for (const [k, v] of [[A, a], [Z, z]]) { k.setAttribute("aria-valuemin", 0); k.setAttribute("aria-valuemax", r1(D)); k.setAttribute("aria-valuenow", r1(v)); k.setAttribute("aria-valuetext", clock(v)); }
      $("#cut-x").innerHTML = `De <b>${clock(a)}</b> a <b>${clock(z)}</b> · dura ${clock(z - a)}`;
      $("#cut-s").textContent = whole ? "Entero · " + clock(Math.floor(D)) : `${clock(a)} – ${clock(z)}`;
      $("#cut").classList.toggle("on", !whole); $("#cut-r").hidden = whole;
    };
    const frame = debounce(async (at) => {
      const my = ++seq; $("#cut-l") && ($("#cut-l").hidden = false);
      try { const u = await api.CutFrame(c.path, at); if (my === seq && $("#cut-img") && u) $("#cut-img").src = u; } catch (_) { }
      if (my === seq && $("#cut-l")) $("#cut-l").hidden = true;
    }, 110);
    const tell = debounce(() => {
      const whole = a <= 0 && z >= D;
      sel.start = whole ? 0 : r1(a); sel.length = whole ? 0 : r1(z - a);
      changed();
    }, 120);
    const show = (which) => frame(which === "a" ? a : Math.max(z - 0.1, 0));
    const set = (which, v) => {
      if (which === "a") a = r1(Math.max(0, Math.min(v, z - MIN))); else z = v >= D - 0.05 ? D : r1(Math.min(D, Math.max(v, a + MIN)));
      paint(); show(which); tell();
    };
    for (const [k, w] of [[A, "a"], [Z, "z"]]) {
      const at = (e) => { const r = st.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * D; };
      k.addEventListener("pointerdown", (e) => { k.setPointerCapture(e.pointerId); k.focus(); e.preventDefault(); show(w); }); // pulsarlo sin moverlo enseña dónde cae
      k.addEventListener("pointermove", (e) => { if (e.buttons) set(w, at(e)); });
      k.addEventListener("keydown", (e) => {
        const now = w === "a" ? a : z, big = e.shiftKey ? 5 : 0.5;
        const v = { ArrowLeft: now - big, ArrowDown: now - big, ArrowRight: now + big, ArrowUp: now + big, PageDown: now - D / 10, PageUp: now + D / 10, Home: w === "a" ? 0 : a, End: w === "a" ? z : D }[e.key];
        if (v == null) return;
        e.preventDefault(); set(w, v);
      });
    }
    $("#cut-r").onclick = () => { a = 0; z = D; paint(); frame(0); tell(); A.focus(); };
    const open = async (v) => {
      $("#cut-b").hidden = !v; $("#cut-t").setAttribute("aria-expanded", v); fit();
      if (!v || loaded) return;
      loaded = true; frame(a);
      try {
        const imgs = await api.CutStrip(c.path);
        if ($("#cut-fr")) $("#cut-fr").innerHTML = (imgs || []).map((u) => (u ? `<img src="${u}" alt="">` : "<i></i>")).join("");
      } catch (_) { }
    };
    $("#cut-t").onclick = () => open($("#cut-b").hidden);
    paint();
    if (sel.length || sel.start) open(true);
  }

  function paintEst(size, orig) {
    $("#est").textContent = fmtSize(size);
    const pct = orig ? Math.round((1 - size / orig) * 100) : 0, ep = $("#est-pct");
    ep.textContent = pct > 0 ? `−${pct} %` : pct < 0 ? `+${-pct} % (pesaría más)` : "igual";
    ep.style.color = pct > 0 ? "" : "var(--warn)";
  }

  let prevSeq = 0;
  async function preview(job, sel, nosave) {
    if (!$("#est") || !job.files[0]) return; // con varias imágenes no hay antes y después que enseñar
    const seq = ++prevSeq;
    const l = $("#cmp-l"); if (l) l.hidden = false;
    const mine = () => seq === prevSeq && S.job === job && $("#est") && sel.by === "calidad" && !S.busy;
    try {
      const r = await api.ImagePreview(job.files[0].path, sel.quality, sel.scale);
      if (!mine()) return;
      if (!r.after) throw "no ha salido ninguna imagen";
      if (r.before && $("#cmp-b").src !== r.before) $("#cmp-b").src = r.before;
      $("#cmp-a").src = r.after;
      paintEst(r.size, r.origSize);
      if (r.origSize && r.size >= r.origSize) {
        nosave("Así no pesaría menos que ahora.");
        const q = await api.BetterQuality(job.files[0].path, sel.quality, sel.scale);
        if (!mine()) return;
        if (q > 0) nosave(`Así no pesaría menos que ahora.<br><button class="btn ghost sm" id="ns-fix">Usar calidad ${q} %</button>`, () => sel.setQ(q));
        else nosave("Ya está muy comprimida: bajando la calidad no pesaría menos. Hazla más pequeña o prueba con «Hasta un peso».");
      } else nosave("");
    } catch (e) {
      if (seq === prevSeq && $("#est")) { $("#est").textContent = "—"; toast("No se puede enseñar cómo quedará: " + errText(e), "error"); }
    } finally { if (seq === prevSeq && l) l.hidden = true; }
  }

  // Fotos, vídeos y PDF juntos: cada tipo tiene sus formatos, así que se elige con cuál empezar.
  function renderMixed(job, groups) {
    const name = { image: ["La imagen", "imágenes", "Las", "image"], media: ["El vídeo o audio", "vídeos y audios", "Los", "film"], pdf: ["El PDF", "PDF", "Los", "doc"], doc: ["El documento", "documentos", "Los", "doc"] };
    setBody(`<div class="needbox"><div class="tile">${ic("convert")}</div><h3>Hay tipos distintos mezclados</h3><p>Cada tipo se convierte a sus propios formatos. Elige con cuál empiezas.</p></div>
      <div class="opts one">${groups.map(([k, l]) => `<button class="opt" data-k="${k}"><span class="opt-top"><span class="opt-ic">${ic(name[k][3])}</span><b>${l.length === 1 ? name[k][0] : `${name[k][2]} ${l.length} ${name[k][1]}`}</b></span></button>`).join("")}</div>`);
    setFoot(`<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
    $("#f-close").onclick = close;
    $$("[data-k]").forEach((b) => (b.onclick = () => chain("convert", groups.find(([k]) => k === b.dataset.k)[1])));
    fit();
  }

  function renderConvert(job, plan, old) {
    const sel = S.sel;
    const targets = plan.targets || [];
    const kinds = {};
    job.files.forEach((f) => { const k = CONV[f.kind] || "no"; (kinds[k] = kinds[k] || []).push(f.path); });
    const can = Object.entries(kinds).filter(([k]) => k !== "no");
    if (!targets.length && can.length && Object.keys(kinds).length > 1) return renderMixed(job, can);
    const groups = [];
    for (const t of targets) {
      let g = groups.find((x) => x.name === (t.group || ""));
      if (!g) groups.push((g = { name: t.group || "", items: [] }));
      g.items.push(t);
    }
    // Se abre con lo último a lo que se convirtió algo de este tipo.
    const last = plan.last || {}, from = old || last;
    const first = targets.find((t) => !t.disabled && t.id === from.target) || targets.find((t) => !t.disabled);
    sel.target = first && first.id;
    sel.gifFps = from.gifFps; sel.gifWidth = from.gifWidth;
    sel.start = (old && old.start) || 0; sel.length = (old && old.length) || 0;
    let html = plan.cut && targets.length ? cutHTML(plan.cut) : "";
    for (const g of groups) {
      html += `<div class="label">${esc(g.name || "Formatos")}<span class="gl"></span></div><div class="opts">`;
      html += g.items.map((t) => `<button class="opt fmt ${t.id === sel.target ? "on" : ""} ${t.disabled ? "dis" : ""}" data-id="${esc(t.id)}" title="${esc(t.desc)}">
        ${last.target === t.id && !t.disabled ? '<span class="rec">Lo último</span>' : ""}<span class="ext">${esc(t.ext)}</span><span class="fd"><b>${esc(t.name)}${t.recent && last.target !== t.id ? ' <small style="color:var(--txt);font-weight:600">· reciente</small>' : ""}</b><span>${esc(t.disabled ? t.needs : t.desc)}</span></span></button>`).join("");
      html += `</div>${g.items.some((t) => t.gif) ? '<div id="gifopts"></div>' : ""}`; // sus ajustes, justo debajo
    }
    if (!targets.length) html = `<div class="needbox"><div class="tile">${ic("convert")}</div><h3>No hay conversiones para esto</h3><p>TurboMENU no sabe convertir este tipo de archivo a otro formato.</p></div>`;
    setBody(html);
    setFoot(targets.length ? `<span class="grow"></span>${entHint("Intro para empezar")}<button class="btn primary" id="go">${ic("convert")}Convertir</button>` : `<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
    if (!targets.length) { $("#f-close").onclick = close; return fit(); }
    const pick = (id) => {
      sel.target = id;
      $$(".opt.fmt").forEach((b) => b.classList.toggle("on", b.dataset.id === id));
      $("#ent").textContent = last.target === id ? "Intro para repetirlo" : "Intro para empezar";
      const t = targets.find((x) => x.id === id);
      const g = $("#gifopts");
      if (!g) return fit();
      if (t && t.gif) {
        sel.gifFps = sel.gifFps || 12; sel.gifWidth = sel.gifWidth || 480;
        g.innerHTML = `<div class="label">Ajustes del GIF<span class="gl"></span></div>
          <div class="seg" id="gw">${[320, 480, 640].map((w) => `<button data-v="${w}" class="${w === sel.gifWidth ? "on" : ""}">${w} px<small>${w === 320 ? "ligero" : w === 480 ? "normal" : "nítido"}</small></button>`).join("")}</div>
          <div class="seg" id="gf" style="margin-top:6px">${[8, 12, 15, 24].map((f) => `<button data-v="${f}" class="${f === sel.gifFps ? "on" : ""}">${f} fps</button>`).join("")}</div>`;
        $$("#gw button").forEach((b) => (b.onclick = () => { sel.gifWidth = +b.dataset.v; $$("#gw button").forEach((x) => x.classList.toggle("on", x === b)); }));
        $$("#gf button").forEach((b) => (b.onclick = () => { sel.gifFps = +b.dataset.v; $$("#gf button").forEach((x) => x.classList.toggle("on", x === b)); }));
      } else g.innerHTML = "";
      fit();
    };
    $$(".opt.fmt:not(.dis)").forEach((b) => { b.onclick = () => pick(b.dataset.id); b.ondblclick = () => { pick(b.dataset.id); execute(job, "convert", sel); }; });
    // Los que necesitan el motor de vídeo: se ofrece descargarlo y se vuelve con ese elegido.
    $$(".opt.fmt.dis").forEach((b) => (b.onclick = () => {
      const t = targets.find((x) => x.id === b.dataset.id), back = () => runPlan(job, "convert"), keep = (id) => { S.keep = { mode: "convert", sel: { ...sel, target: id }, files: filesKey(job) }; };
      const now = sel.target;
      needFFmpeg(() => { keep(t.id); return back(); }, t.name, () => { keep(now); return back(); });
    }));
    if (plan.cut) cutPanel(plan.cut, sel, () => { });
    if (sel.target) pick(sel.target);
    $("#go").onclick = () => execute(job, "convert", sel);
    fit();
  }

  // Lo que se le manda a Go: solo lo que toca.
  function runReq(mode, sel) {
    const r = { mode, preset: "", targetMB: 0, quality: 0, scale: "", target: "", gifFps: 0, gifWidth: 0, replace: !!sel.replace };
    if (mode === "clean") { r.replace = false; return r; }
    if (sel.length) { r.start = sel.start || 0; r.length = sel.length; }
    if (mode === "convert") return { ...r, target: sel.target || "", gifFps: sel.gifFps || 0, gifWidth: sel.gifWidth || 0 };
    if (sel.clean) r.clean = true;
    if (sel.by !== "peso") return { ...r, preset: sel.preset || "", quality: sel.quality || 0, scale: sel.scale || "" };
    r.goal = sel.goal;
    for (const k of ["targetBytes", "side", "all", "change", "format", "short"]) if (sel[k]) r[k] = sel[k];
    return r;
  }

  // ---------- ejecución con progreso y resultado ----------
  const DOING = { reduce: ["¿Dejo de reducir?", "Reduciendo…"], convert: ["¿Dejo de convertir?", "Convirtiendo…"], clean: ["¿Lo dejo?", "Quitando los datos…"] };
  // Lo que dice el aviso de Windows si ha acabado con la ventana escondida.
  const DONE = { reduce: ["Ya está reducido", "No se ha podido reducir"], convert: ["Ya está convertido", "No se ha podido convertir"], clean: ["La copia limpia está lista", "No se han podido quitar los datos"] };
  function doneText(job, mode, res) {
    const ok = (res.results || []).filter((r) => !r.error), bad = !!res.error || !ok.length, one = job.files.length === 1;
    const size = mode === "reduce" && !bad ? ` · ${fmtSize(ok.reduce((a, r) => a + (r.before || 0), 0))} → ${fmtSize(ok.reduce((a, r) => a + (r.after || 0), 0))}` : "";
    return [DONE[mode][bad ? 1 : 0], (one ? job.files[0].name : bad ? plural(job.files.length, "archivo", "archivos") : plural(ok.length, "archivo", "archivos")) + size];
  }
  async function execute(job, mode, sel) {
    if (S.busy) return;
    S.busy = true;
    $("#wb-min").hidden = false;
    let going = 0, waits = false; // por dónde va, para la pregunta de cerrar
    const stop = () => { api.Cancel("job"); $("#cancel").disabled = true; $("#cancel").textContent = "Cancelando…"; };
    S.work = () => ({
      title: DOING[mode][0],
      text: waits ? "Está esperando a que acabe otro trabajo de TurboMENU." : `Va por el ${going} %. Si cierras ahora, se pierde lo que lleva hecho.`,
      buttons: [["Seguir en segundo plano", "primary", minimise], ["Volver", "ghost"], ["Cancelar y cerrar", "ghost", () => { S.work = null; api.Close(); }]],
    });
    const files = job.files;
    const multi = files.length > 1;
    setBody(`<div class="prog">
      <div class="prog-top"><b id="pg-t">${DOING[mode][1]}</b><span id="pg-p">0 %</span></div>
      <div class="pbar" id="pg-bar"><i></i></div>
      <div class="prog-sub"><span id="pg-eta">Calculando el tiempo…</span><span id="pg-sp"></span></div>
    </div>${multi ? `<div class="items" id="pg-items">${files.map((f, i) => `<div class="item" data-i="${i}"><div class="ic">${ic((KIND[f.kind] || KIND.other).icon)}</div><div class="nm"><b>${esc(f.name)}</b><span>${fmtSize(f.size)}</span></div><span class="rt">En espera</span><div class="pbar sm"><i></i></div></div>`).join("")}</div>` : ""}`);
    setFoot(`<button class="btn ghost" id="bg" title="Esconde la ventana. Te avisa al acabar.">Seguir en segundo plano</button><span class="grow"></span><button class="btn ghost" id="cancel">Cancelar</button>`);
    $("#bg").onclick = minimise;
    $("#cancel").onclick = stop;
    fit();
    sub("job-progress", (p) => {
      if (S.job !== job) return;
      const pc = going = Math.max(0, Math.min(100, Math.floor((p.overall || 0) * 100)));
      if (waits !== !!p.queued) { waits = !!p.queued; $("#pg-bar").classList.toggle("indet", waits); $("#pg-t").textContent = waits ? "En cola" : DOING[mode][1]; }
      if (waits) { $("#pg-p").textContent = ""; $("#pg-eta").textContent = p.phase; $("#pg-sp").textContent = ""; return; }
      $("#pg-bar i").style.width = pc + "%";
      $("#pg-p").textContent = pc + " %";
      $("#pg-eta").textContent = p.eta != null && p.eta >= 0 ? `Quedan ${fmtEta(p.eta)}` : p.phase || "Calculando el tiempo…";
      $("#pg-sp").textContent = multi ? `${p.index + 1} de ${files.length}` : "";
      if (multi) {
        $$("#pg-items .item").forEach((el) => {
          const i = +el.dataset.i;
          if (i === p.index) { el.querySelector(".rt").textContent = Math.floor((p.frac || 0) * 100) + " %"; el.querySelector(".pbar i").style.width = (p.frac || 0) * 100 + "%"; }
          else if (i < p.index && !el.classList.contains("ok") && !el.classList.contains("err")) { el.querySelector(".rt").textContent = "✓"; el.querySelector(".pbar i").style.width = "100%"; }
        });
      }
    });
    let res;
    try {
      res = await api.Run(runReq(mode, sel));
    } catch (e) {
      res = { error: errText(e) };
    } finally { H["job-progress"] = null; }
    if (S.job !== job) return;
    S.busy = false; S.work = null;
    closeAsk();
    $("#wb-min").hidden = true;
    if (S.bg && !res.canceled) api.Finished(...doneText(job, mode, res)); // seguía en segundo plano
    showResult(job, mode, res, sel);
  }

  // Al cancelar un lote, lo que ya estaba hecho se queda en la carpeta: se dice y se elige.
  function showCanceled(job, made, again) {
    const n = made.length, all = job.files.length;
    setBody(`<div class="result"><div class="ring warn">${ic("alert")}</div><h2>Cancelado</h2>
      <p>${all === 1 ? "El archivo ya estaba terminado. ¿Te lo quedas?" : `${n} de ${all} ya ${n === 1 ? "estaba hecho. ¿Te lo quedas?" : "estaban hechos. ¿Te los quedas?"}`}</p></div>
      <div class="items">${made.map((r) => `<div class="item ok"><div class="ic">${ic("check")}</div><div class="nm"><b>${esc(baseName(r.out))}</b><span>${fmtSize(r.after)}</span></div><span></span></div>`).join("")}</div>`);
    setFoot(`<button class="btn ghost" id="c-back">Volver</button><span class="grow"></span><button class="btn ghost" id="c-del">${ic("trash")}${n === 1 ? "Borrarlo" : "Borrarlos"}</button><button class="btn primary" id="f-close">${n === 1 ? "Quedármelo" : "Quedármelos"}</button>`);
    $("#f-close").onclick = close;
    $("#c-back").onclick = again;
    $("#c-del").onclick = async () => {
      $("#c-del").disabled = true;
      try { await api.DiscardCanceled(); toast(n === 1 ? "Borrado" : "Borrados"); again(); } catch (e) { toast(errText(e), "error"); }
    };
    fit();
  }

  // Qué ha pasado con «Reemplazar el original».
  function replacedNote(res, made) {
    const note = (cls, i, t) => `<div class="note ${cls}" style="text-align:left">${ic(i)}<div class="nt">${t}</div></div>`;
    if (res.replaced) return note("", "info", made.length === 1 ? "Se ha reemplazado el original (el de antes está en la papelera)." : `Se han reemplazado los ${made.length} originales (los de antes están en la papelera).`);
    const bad = made.filter((r) => !r.replaced);
    const why = (bad.find((r) => r.replaceErr) || {}).replaceErr || "";
    const moved = /está en la papelera/.test(why);
    return note("warn", "alert", `<b>No se ha podido reemplazar ${made.length === 1 ? "el original" : `${bad.length} de ${made.length} originales`}.</b> ${why ? esc(why) + ". " : ""}${moved ? "" : made.length === 1 ? "El original sigue ahí y el nuevo está al lado." : "Siguen ahí y los nuevos están al lado."}`);
  }

  function showResult(job, mode, res, sel) {
    const results = res.results || [];
    const ok = results.filter((r) => !r.error && r.out);
    const again = () => { S.keep = { mode: mode === "clean" ? "reduce" : mode, sel, files: filesKey(job) }; start(job); };
    if (res.canceled) {
      if (ok.length) return showCanceled(job, ok, again);
      toast("Cancelado", "error");
      return again();
    }
    const same = results.filter((r) => r.same).length;
    if (!res.error && same && same === results.length) return allSame(results, mode, again);
    if (res.error || !ok.length) {
      const msg = res.error || (results.find((r) => r.error) || {}).error || "No se pudo terminar";
      return fail(msg, again);
    }
    const errors = results.filter((r) => r.error).length;
    const skipped = results.flatMap((r) => r.skipped || []);
    const before = ok.reduce((a, r) => a + (r.before || 0), 0), after = ok.reduce((a, r) => a + (r.after || 0), 0);
    const pct = before ? Math.round((1 - after / before) * 100) : 0;
    const one = ok.length === 1 && results.length === 1;
    const outs = ok.map((r) => r.out);
    const told = one && ok[0].note; // Go explica el resultado (p. ej. «ya cabía»)
    const bigger = mode === "reduce" && after >= before && !told;
    let head;
    if (mode === "reduce") {
      head = `<h2>${fmtSize(before)}<span class="arrow">→</span>${fmtSize(after)}${pct > 0 ? `<span class="pct">−${pct} %</span>` : `<span class="pct up">${pct === 0 ? "igual" : "+" + -pct + " %"}</span>`}</h2>`;
    } else {
      head = `<h2>${one ? esc(baseName(ok[0].out)) : mode === "clean" ? plural(ok.length, "copia limpia", "copias limpias") : plural(ok.length, "archivo convertido", "archivos convertidos")}</h2>`;
    }
    const kept = mode === "reduce" ? (same === 1 ? "ya cabía" : "ya cabían") : `ya ${same === 1 ? "estaba" : "estaban"} en ese formato`;
    const sub = one ? (mode === "reduce" ? esc(baseName(ok[0].out)) : mode === "clean" ? "Sin lugar ni cámara. La foto se ve exactamente igual." : fmtSize(after)) : `${plural(ok.length, "archivo", "archivos")}${errors ? ` · ${errors} con errores` : ""}${same ? ` · ${same} ${kept}` : ""}`;
    let list = "";
    if (!one) {
      list = `<div class="items">${results.map((r) => `<div class="item ${r.error ? "err" : "ok"}"><div class="ic">${ic(r.error ? "alert" : "check")}</div><div class="nm"><b>${esc(baseName(r.out || r.in))}</b><span>${esc(r.error || (r.same ? r.note || "Ya estaba en ese formato" : mode === "reduce" ? `${fmtSize(r.before)} → ${fmtSize(r.after)}` : fmtSize(r.after) + (r.note ? " · " + r.note : "")))}</span></div>${r.out ? `<span class="acts"><button class="ibtn" data-open="${esc(r.out)}" title="Abrir">${ic("play")}</button><button class="ibtn" data-reveal="${esc(r.out)}" title="Mostrar en la carpeta">${ic("folderOpen")}</button></span>` : ""}</div>`).join("")}</div>`;
    }
    const dts = S.deps.turbosend;
    const warn = bigger || skipped.length;
    setBody(`<div class="result"><div class="ring ${warn ? "warn" : ""}">${ic(warn ? "alert" : "check")}</div>${head}<p>${sub}</p>
      ${skipped.length ? `<div class="note warn" style="text-align:left">${ic("alert")}<div class="nt"><b>${skipped.length === 1 ? "1 archivo no se ha podido meter" : skipped.length + " archivos no se han podido meter"}:</b> ${esc(skipped.slice(0, 5).join(", "))}${skipped.length > 5 ? ` y ${skipped.length - 5} más` : ""}. Los está usando otro programa, no hay permiso o llevan a otra carpeta: no borres los originales.</div></div>` : ""}
      ${told ? `<div class="note" style="text-align:left">${ic("info")}<div class="nt">${esc(ok[0].note)}</div></div>` : ""}
      ${bigger ? `<div class="note warn" style="text-align:left">${ic("alert")}<div class="nt">El resultado no pesa menos que el original. Prueba con una calidad más baja.</div></div>` : ""}
      ${mode === "reduce" && (res.replaced || (sel && sel.replace)) ? replacedNote(res, ok) : ""}
      <div class="actions">
        ${one ? `<button class="btn ghost" id="r-open">${ic("play")}Abrir</button>` : ""}
        <button class="btn ghost ${one ? "" : "full"}" id="r-reveal">${ic("folderOpen")}Mostrar en la carpeta</button>
        <button class="btn ghost ${dts ? "" : "off"}" id="r-send" title="${dts ? "" : "Necesita TurboSEND"}">${ic("send")}Enviar con TurboSEND</button>
        <button class="btn ghost" id="r-qr">${ic("phone")}Pasar al móvil</button>
      </div>
      ${dts ? "" : '<p class="dimtxt" style="margin-top:8px">Para «Enviar con TurboSEND» hace falta tener TurboSEND instalado.</p>'}
    </div>${list}`);
    setFoot(`<span class="grow"></span><button class="btn primary" id="f-close">Hecho</button>`);
    $("#f-close").onclick = close;
    if (one) $("#r-open").onclick = () => api.Open(outs[0]);
    $("#r-reveal").onclick = () => (outs.length > 1 ? api.RevealAll(outs) : api.Reveal(outs[0])); // con varios, todos marcados
    const go = (action) => { S.from = { job, mode, res, sel }; chain(action, outs).catch((e) => { S.from = null; toast(errText(e), "error"); }); };
    $("#r-send").onclick = () => go("send");
    $("#r-qr").onclick = () => go("qr");
    $$("[data-open]").forEach((b) => (b.onclick = () => api.Open(b.dataset.open)));
    $$("[data-reveal]").forEach((b) => (b.onclick = () => api.Reveal(b.dataset.reveal)));
    fit();
  }

  // Nada que hacer: todos cabían ya en el peso, o ya estaban en ese formato.
  function allSame(results, mode, again) {
    setBody(`<div class="result"><div class="ring">${ic("check")}</div><h2>No hacía falta</h2><p>${mode === "reduce" ? "Todos pesan ya menos de lo que pides: se quedan como están." : "Todos estaban ya en ese formato: se quedan como están."}</p></div>`);
    setFoot(`<button class="btn ghost" id="c-back">Volver</button><span class="grow"></span><button class="btn primary" id="f-close">Hecho</button>`);
    $("#f-close").onclick = close;
    $("#c-back").onclick = again;
    fit();
  }

  const baseName = (p) => String(p || "").split(/[\\/]/).pop();

  // Pasa los archivos resultantes a otra acción en la misma ventana.
  async function chain(action, paths) {
    const job = await api.SetJob(action, paths);
    start(job);
  }

  // ---------- enviar con TurboSEND ----------
  R.send = async (job) => {
    if (!S.deps.turbosend) return needTurboSEND();
    setBody(`<div class="prog"><div class="prog-top"><b>Conectando con TurboSEND…</b></div><div class="pbar indet"><i></i></div></div>`);
    fit();
    let rooms;
    try { rooms = await api.SendRooms(); } catch (e) { return fail(errText(e), () => start(S.job)); }
    if (S.job !== job) return;
    const sel = { room: "" };
    const big = job.total > 2 * 1073741824 && job.files.some((f) => f.kind === "video");
    const initials = (n) => (String(n).trim().split(/\s+/).map((w) => w[0]).join("").slice(0, 2) || "?").toUpperCase();
    setBody(`
      ${big ? `<div class="note warn" style="margin-top:0">${ic("alert")}<div class="nt"><b>Es bastante grande (${fmtSize(job.total)}).</b> Si quieres que llegue antes, redúcelo primero.<br><button class="btn ghost sm" id="s-red">${ic("shrink")}Reducir antes</button></div></div>` : ""}
      <div class="label">¿A quién se lo mandas?<span class="gl"></span></div>
      ${rooms.length > 8 ? `<div class="field" style="margin-bottom:8px"><input id="s-find" type="search" aria-label="Buscar un chat" placeholder="Buscar entre ${rooms.length} chats" spellcheck="false"></div>` : ""}
      <div class="rooms ${rooms.length > 8 ? "many" : ""}" id="rooms">
        <button class="room on" data-id=""><span class="av new">${ic("plus")}</span><span><b>Chat nuevo</b><span>Crea un enlace nuevo para compartirlo</span></span><span></span></button>
        ${rooms.map((r) => `<button class="room" data-id="${esc(r.id)}"><span class="av">${esc(initials(r.name))}</span><span><b>${esc(r.name)}</b><span>${esc(r.preview || (r.members ? plural(r.members, "persona", "personas") : "Sin nadie todavía"))}</span></span>${r.online ? `<span class="on-dot">● ${r.online} en línea</span>` : "<span></span>"}</button>`).join("")}
      </div>
      <div id="newname" style="margin-top:10px"><div class="field"><input id="s-name" placeholder="Nombre del chat (opcional)" maxlength="40"></div></div>
    `);
    setFoot(`<span class="hint">${job.files.some((f) => f.isDir) ? "Las carpetas se envían con todo lo de dentro." : ""}</span><span class="grow"></span><span class="hint ent">Intro para enviar</span><button class="btn primary" id="go">${ic("send")}Enviar</button>`);
    $$(".room").forEach((b) => (b.onclick = () => { sel.room = b.dataset.id; $$(".room").forEach((x) => x.classList.toggle("on", x === b)); $("#newname").hidden = !!sel.room; fit(); }));
    const find = $("#s-find");
    if (find) {
      const flat = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      // El elegido no se esconde nunca: siempre se ve a quién se le va a mandar.
      find.oninput = () => { const q = flat(find.value.trim()); $$(".room").forEach((b) => (b.hidden = !!q && !b.classList.contains("on") && !flat($("b", b).textContent).includes(q))); };
      find.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const b = $$(".room").find((x) => !x.hidden && x.dataset.id && flat($("b", x).textContent).includes(flat(find.value.trim()))); if (b) b.click(); } };
    }
    const red = $("#s-red"); if (red) red.onclick = () => chain("reduce", job.files.map((f) => f.path));
    $("#go").onclick = async () => {
      $("#go").disabled = true; $("#go").innerHTML = '<span class="spinner"></span>Enviando…';
      try {
        const r = await api.SendTo(sel.room, sel.room ? "" : $("#s-name").value.trim(), job.files.map((f) => f.path));
        sendWatch(job, r);
      } catch (e) { toast(errText(e), "error"); $("#go").disabled = false; $("#go").innerHTML = ic("send") + "Enviar"; }
    };
    fit();
  };

  function sendWatch(job, r) {
    S.busy = true;
    const ready = "Comparte este enlace. Quien lo abra podrá descargarlo desde el navegador.";
    setBody(`<div class="result" style="padding-bottom:0"><div class="ring" id="sw-r">${ic("check")}</div><h2 id="sw-t">Listo para descargar</h2><p id="sw-s">${ready}</p><button class="btn ghost" id="sw-again" style="margin-top:12px" hidden>${ic("send")}Abrir TurboSEND</button></div>
      <div id="sw-links" style="margin-top:14px"><div class="pbar indet"><i></i></div></div>
      <div class="items" id="sw-tr"></div>
      <div class="note">${ic("info")}<div class="nt">TurboSEND se queda abierto (minimizado) para que puedan descargarlo. Si lo cierras, el enlace deja de funcionar.</div></div>`);
    setFoot(`<button class="btn ghost" id="sw-open">${ic("chat")}Ver el chat</button><span class="grow"></span><button class="btn ghost" id="f-close">Hecho</button>`);
    $("#f-close").onclick = close;
    $("#sw-open").onclick = () => api.ShowTurboSEND(r.room);
    let shown = "", misses = 0, down = false;
    // Sin TurboSEND el enlace no lleva a ninguna parte: se quita y se ofrece volver a abrirlo.
    const setDown = (v, t) => {
      down = v;
      $("#sw-r").className = "ring" + (v ? " warn" : "");
      $("#sw-r").innerHTML = ic(v ? "alert" : "check");
      $("#sw-s").textContent = v ? t : ready;
      $("#sw-again").hidden = !v; $("#sw-open").disabled = v;
      if (v) { $("#sw-t").textContent = "El enlace ya no funciona"; $("#sw-links").innerHTML = ""; $("#sw-tr").innerHTML = ""; shown = ""; }
      fit();
    };
    $("#sw-again").onclick = async () => {
      const b = $("#sw-again");
      b.disabled = true; b.innerHTML = '<span class="spinner"></span>Abriendo…';
      try { await api.OpenTurboSEND(); await tick(); } catch (e) { toast(errText(e), "error"); }
      b.disabled = false; b.innerHTML = ic("send") + "Abrir TurboSEND";
    };
    const tick = async () => {
      let st;
      try { st = await api.SendStatus(r.room, r.bundle); } catch (e) {
        if (S.job !== job) return;
        const t = errText(e);
        // Un corte suelto no es nada; si se ha cerrado, o falla tres veces seguidas, se dice.
        if (/cerrado/i.test(t) || ++misses >= 3) { if (!down) setDown(true, t); }
        return;
      }
      if (S.job !== job) return;
      misses = 0;
      if (down) setDown(false);
      const L = st.links || {};
      const key = [L.cloudflare, L.direct].join("|");
      if (key !== shown) {
        shown = key;
        const rows = [];
        if (L.cloudflare) rows.push(["cloud", "El enlace", L.cloudflare]);
        if (L.direct) rows.push(["bolt", rows.length ? "Otro más rápido, directo a tu PC (enseña tu dirección IP)" : "El enlace, directo a tu PC (enseña tu dirección IP)", L.direct]);
        $("#sw-links").innerHTML = rows.length ? rows.map(([i, t, u], n) => `<div class="label">${ic(i)}${t}<span class="gl"></span></div><div class="linkrow"><code>${esc(u)}</code>${n ? `<button class="ibtn" data-copy="${esc(u)}" title="Copiar">${ic("copy")}</button>` : ""}</div>${n ? "" : `<button class="btn primary wide" id="sw-copy">${ic("copy")}Copiar enlace</button>`}`).join("")
          : `<div class="prog-top"><span>Preparando el enlace…</span></div><div class="pbar indet"><i></i></div>`;
        $$("[data-copy]").forEach((b) => (b.onclick = () => copy(b.dataset.copy, b)));
        if (rows.length) $("#sw-copy").onclick = async () => {
          const b = $("#sw-copy"), word = (i, t) => { b.innerHTML = ic(i) + t; };
          await copy(rows[0][2], null, "Enlace copiado: pégalo en el chat");
          word("check", "Copiado"); setTimeout(() => word("copy", "Copiar enlace"), 1800);
        };
        fit();
      }
      const tr = st.transfers || [];
      const dl = (st.bundle && st.bundle.downloads) || 0;
      $("#sw-t").textContent = tr.length ? "Descargando…" : dl ? `Descargado ${plural(dl, "vez", "veces")}` : "Listo para descargar";
      $("#sw-tr").innerHTML = tr.map((t) => `<div class="item"><div class="ic">${ic("download")}</div><div class="nm"><b>${esc(t.who || "Alguien")}</b><span>${fmtSize(t.bytes)} de ${fmtSize(t.total)}${t.speed ? " · " + fmtSize(t.speed) + "/s" : ""}</span></div><span class="rt">${t.total ? Math.floor((t.bytes / t.total) * 100) : 0} %</span><div class="pbar sm"><i style="width:${t.total ? (t.bytes / t.total) * 100 : 0}%"></i></div></div>`).join("");
    };
    tick();
    every(tick, 1000);
    fit();
  }

  // ---------- pasar al móvil / recibir ----------
  R.qr = (job) => qrView(job, "send");
  R.receive = (job) => qrView(job, "receive");

  async function qrView(job, mode) {
    S.busy = true;
    const help = mode === "send" ? "Escanéalo con la cámara del móvil y se descarga. <b>No hace falta instalar nada.</b>" : "Escanéalo con la cámara del móvil y elige fotos o archivos, o pega un texto.";
    if (mode === "receive") setHeader(job, `Se guardará en <b>${esc(job.files[0] ? job.files[0].name : "")}</b>`);
    const waiting = '<div><div class="spinner"></div>Preparando el enlace…<div class="dimtxt" id="qr-msg" style="margin-top:4px"></div></div>';
    S.lastQR = null;
    S.work = () => {
      const q = S.lastQR || {};
      if (!(q.downloads || []).some((d) => !d.done && !d.failed) && !(q.uploads || []).some((u) => !u.done)) return null;
      return {
        title: mode === "send" ? "El móvil está descargando" : "El móvil está enviando", text: "Si cierras ahora, se corta a medias.",
        buttons: [["Esperar", "primary"], ["Seguir en segundo plano", "ghost", minimise], ["Cerrar igualmente", "ghost", () => { S.work = null; api.Close(); }]],
      };
    };
    setBody(`<div class="qrbox">
      <div class="qr wait" id="qr">${waiting}</div>
      <div class="qr-sel"><div class="qr-tabs" id="qr-tabs" hidden></div><p class="dimtxt" id="qr-why" hidden></p></div>
      <div class="qr-help">${help}</div>
      <div class="linkrow" id="qr-link" hidden><code id="qr-url"></code><button class="ibtn" id="qr-copy" title="Copiar el enlace">${ic("copy")}</button></div>
      <div class="note warn" id="qr-note" style="margin:0" hidden>${ic("alert")}<div class="nt">Este enlace está sin comprobar: puede que no funcione desde fuera de tu casa.</div></div>
    </div>
    <details class="qt" id="qt"><summary>${ic("chev")}Mandar un texto o un enlace al móvil</summary>
      <textarea id="qt-t" rows="3" aria-label="Texto para el móvil" placeholder="Escríbelo o pégalo aquí" spellcheck="false"></textarea>
      <div class="qt-b"><button class="btn ghost sm" id="qt-go" disabled>${ic("phone")}Mandar al móvil</button></div></details>
    <div class="items" id="qr-texts" hidden></div><div class="items" id="qr-items"></div>`);
    $("#qt").ontoggle = () => { if ($("#qt").open) $("#qt-t").focus(); fit(); };
    $("#qt-t").oninput = () => { $("#qt-go").disabled = !$("#qt-t").value.trim(); };
    $("#qt-t").onkeydown = (e) => { if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); $("#qt-go").click(); } };
    $("#qt-go").onclick = async () => {
      const t = $("#qt-t"), b = $("#qt-go"), v = t.value;
      b.disabled = true;
      try { await api.QRSendText(v); if (t.value === v) t.value = ""; t.focus(); } catch (e) { toast(errText(e), "error"); }
      b.disabled = !t.value.trim();
    };
    setFoot(`<span class="hint">${ic("clock").replace("<svg", '<svg style="width:13px;height:13px;vertical-align:-2px"')} Al cerrar, el enlace deja de funcionar.</span><span class="grow"></span><button class="btn primary" id="f-close">${mode === "receive" ? "Hecho" : "Cerrar"}</button>`);
    $("#f-close").onclick = close;
    fit(380);
    const st = { tab: "", key: "", picked: false, got: {} };
    // Lo que acaba de llegar se pone a la vista si la pantalla es pequeña y no cabe todo.
    const peek = (sel, n) => {
      if (n > (st.got[sel] || 0)) setTimeout(() => {
        const el = $(sel);
        if (el && document.activeElement !== $("#qt-t")) el.scrollIntoView({ block: "nearest" });
      }, 150);
      st.got[sel] = n;
    };
    const render = (q) => {
      if (!q || S.job !== job) return;
      const cfOK = !!q.cloudflare, dOK = !!q.direct && (q.dirStatus === "verified" || q.dirStatus === "ok");
      const cfBad = q.cfStatus === "error", dBad = ["error", "cgnat", "noupnp"].includes(q.dirStatus);
      // La pestaña elegida se ha quedado sin enlace: su código ya no abre nada.
      if (st.tab && !(st.tab === "cf" ? cfOK : dOK)) { st.tab = ""; st.key = ""; st.picked = false; }
      if (st.tab === "direct" && !st.picked && q.dirStatus !== "verified" && cfOK) st.tab = "";
      // Por defecto Cloudflare (funciona siempre). El directo, si está comprobado o si el seguro ha fallado.
      if (!st.tab) { if (cfOK) st.tab = "cf"; else if (dOK && (q.dirStatus === "verified" || cfBad)) st.tab = "direct"; }
      const tabs = $("#qr-tabs");
      tabs.hidden = !(cfOK || dOK);
      const dot = (s) => (s === "online" || s === "verified" || s === "ok" ? "on" : s === "error" || s === "cgnat" || s === "noupnp" ? "bad" : "wait");
      tabs.innerHTML = `<button class="qr-tab ${st.tab === "cf" ? "on" : ""} ${cfOK ? "" : "off"}" data-t="cf"><span class="dot ${dot(q.cfStatus)}"></span>${ic("cloud").replace("<svg", '<svg style="width:13px;height:13px"')}Funciona siempre</button>
        <button class="qr-tab ${st.tab === "direct" ? "on" : ""} ${dOK ? "" : "off"}" data-t="direct" title="${esc(q.dirMessage || "")}"><span class="dot ${dot(q.dirStatus)}"></span>${ic("bolt").replace("<svg", '<svg style="width:13px;height:13px"')}Más rápido</button>`;
      const why = { cf: "Va desde cualquier sitio, aunque el móvil use datos. Pasa por Cloudflare.", direct: "Va directo a tu PC, sin pasar por nadie. Si no abre, usa el otro." }[st.tab] || "";
      if ($("#qr-why").textContent !== why) { $("#qr-why").textContent = why; $("#qr-why").hidden = !why; fit(); }
      $$(".qr-tab:not(.off)", tabs).forEach((b) => (b.onclick = () => { st.tab = b.dataset.t; st.key = ""; st.picked = true; render(S.lastQR); }));
      const url = st.tab === "cf" ? q.cloudflare : st.tab === "direct" ? q.direct : "";
      const svg = st.tab === "cf" ? q.qrCF : q.qrDirect;
      if (url && st.key !== url) {
        st.key = url;
        $("#qr").className = "qr";
        $("#qr").innerHTML = svg + '<div class="qlogo"><img src="logo.svg" alt=""></div>';
        $("#qr-link").hidden = false;
        $("#qr-url").textContent = url;
        $("#qr-copy").onclick = () => copy(url, $("#qr-copy"));
        fit();
      } else if (!url) {
        const dead = cfBad && dBad, box = $("#qr");
        const want = dead ? "qr wait dead" : "qr wait";
        if (box.className !== want) {
          st.key = "";
          box.className = want;
          box.innerHTML = dead ? `<div>${ic("alert")}<b>No se ha podido crear el enlace</b><div class="dimtxt" id="qr-msg"></div><button class="btn ghost sm" id="qr-retry">Reintentar</button></div>` : waiting;
          $("#qr-link").hidden = true;
          if (dead) $("#qr-retry").onclick = () => start(job);
          fit();
        }
        const m = $("#qr-msg");
        if (m) m.textContent = q.cfStatus === "preparing" && q.cfProgress ? `Descargando lo necesario… ${Math.round(q.cfProgress * 100)} %` : q.cfStatus === "error" ? q.cfMessage || "" : "";
      }
      const unsure = st.tab === "direct" && q.dirStatus !== "verified";
      if ($("#qr-note").hidden === unsure) { $("#qr-note").hidden = !unsure; fit(); }
      // actividad
      const dlRow = (d) => {
        const pc = d.total ? Math.min(100, (d.bytes / d.total) * 100) : 0;
        const live = !d.done && !d.failed;
        const txt = d.done ? "Descargado en el móvil" : d.failed ? `Se cortó en el ${Math.floor(pc)} % (lo canceló o perdió la conexión)` : `${fmtSize(d.bytes)} de ${fmtSize(d.total)}${d.speed ? " · " + fmtSize(d.speed) + "/s" : ""}`;
        return `<div class="item ${d.done ? "ok" : d.failed ? "err" : ""}"><div class="ic">${ic(d.done ? "check" : d.failed ? "alert" : "download")}</div><div class="nm"><b>${esc(d.name)}</b><span>${txt}</span></div><span class="rt">${live ? Math.floor(pc) + " %" : ""}</span>${live ? `<div class="pbar sm"><i style="width:${pc}%"></i></div>` : ""}</div>`;
      };
      const items = mode === "send" ? (q.downloads || []).slice(-3).reverse().map(dlRow)
        : (q.uploads || []).map((u) => `<div class="item ${u.done ? "ok" : ""}"><div class="ic">${ic(u.done ? "check" : "upload")}</div><div class="nm"><b>${esc(u.name)}</b><span>${u.done ? fmtSize(u.size) + " · guardado" : `${fmtSize(u.got)} de ${fmtSize(u.size)}`}</span></div>${u.done ? `<span class="acts"><button class="ibtn" data-open="${esc(u.final)}" title="Abrir">${ic("play")}</button><button class="ibtn" data-reveal="${esc(u.final)}" title="Mostrar en la carpeta">${ic("folderOpen")}</button><button class="ibtn" data-cf="${esc(u.final)}" title="Copiar el archivo">${ic("copy")}</button></span>` : `<span class="rt">${u.size ? Math.floor((u.got / u.size) * 100) : 0} %</span><div class="pbar sm"><i style="width:${u.size ? (u.got / u.size) * 100 : 0}%"></i></div>`}</div>`);
      paintRows(items);
      texts(q.texts || []);
      peek("#qr-items .item", (q.uploads || []).length);
      peek("#qr-texts .txt:not(.mine)", (q.texts || []).filter((t) => !t.fromPC).length);
    };
    // Solo se repinta la fila que cambia: con cientos de fotos llegando, rehacer la lista ocho
    // veces por segundo se comía las pulsaciones en «Abrir». Las nuevas entran por arriba.
    const paintRows = (items) => {
      const box = $("#qr-items"), old = st.items || [], more = items.length - old.length;
      st.items = items;
      if (more < 0) { box.innerHTML = items.join(""); return fit(); }
      if (more) { box.insertAdjacentHTML("afterbegin", items.slice(0, more).join("")); fit(); }
      old.forEach((h, i) => { if (items[i + more] !== h) box.children[i + more].outerHTML = items[i + more]; });
    };
    $("#qr-items").onclick = async (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.open) return api.Open(b.dataset.open);
      if (b.dataset.reveal) return api.Reveal(b.dataset.reveal);
      try { await api.CopyFiles([b.dataset.cf]); toast("Copiado: pégalo en una carpeta o en un chat"); } catch (x) { toast(errText(x), "error"); }
    };
    // Los textos que van y vienen. Un enlace no se abre nunca solo.
    const texts = (list) => {
      const key = JSON.stringify(list), box = $("#qr-texts");
      if (st.texts === key) return;
      st.texts = key;
      box.hidden = !list.length;
      box.innerHTML = list.map((t) => `<div class="txt ${t.fromPC ? "mine" : ""}"><p>${esc(t.text)}</p><div><span class="dimtxt">${t.fromPC ? (t.seen ? "Ya está en el móvil" : "Le llegará al abrir la página") : "Del móvil"}</span>${!t.fromPC && t.url ? `<button class="btn ghost sm" data-url="${esc(t.url)}" title="${esc(t.url)}">${ic("ext")}Abrir</button>` : ""}<button class="btn ghost sm" data-ct="${esc(t.id)}">${ic("copy")}Copiar</button></div></div>`).join("");
      $$("[data-url]", box).forEach((b) => (b.onclick = () => api.OpenURL(b.dataset.url)));
      $$("[data-ct]", box).forEach((b) => (b.onclick = async () => copy(await api.QRText(b.dataset.ct), null, "Texto copiado")));
      fit();
    };
    sub("qr", (q) => { S.lastQR = q; render(q); });
    try { await api.StartQR(mode); } catch (e) { H.qr = null; return fail(errText(e), () => start(job)); }
    const q = await api.QRState();
    S.lastQR = q; render(q);
  }

  // ---------- ¿es seguro? ----------
  R.safe = (job) => {
    const files = job.files.filter((f) => !f.isDir);
    if (!files.length) return fail("Elige un archivo, no una carpeta.");
    // Lo ya comprobado se guarda: al volver de la clave o de un detalle no se repite.
    if (S.safeKey !== filesKey(job)) { S.safeKey = filesKey(job); S.safe.clear(); }
    if (job.files.length > 1) safeMany(job, files); else safeOne(job, files[0], files);
  };

  // Comprueba los archivos de uno en uno y va contando a la vista lo que llega.
  function safeQueue(job, files, view, prefer) {
    const next = () => {
      const f = prefer && !S.safe.has(prefer.path) ? prefer : files.find((x) => !S.safe.has(x.path));
      S.safeAt = f ? f.path : "";
      if (f) api.StartSafe(f.path);
    };
    sub("safe", (u) => {
      if (S.job !== job) return;
      const p = (u.evidence && u.evidence.path) || S.safeAt;
      if (u.step === "done") { S.safe.set(p, u); if (p === S.safeAt) next(); }
      view(u, p);
    });
    if (!S.safeAt) next();
  }

  const V_ICON = { clean: "shieldOk", suspicious: "shieldQ", dangerous: "shieldX", unknown: "shield" };
  const V_CLS = { clean: "clean", suspicious: "sus", dangerous: "bad", unknown: "unk" };
  const V_RANK = { clean: 0, unknown: 1, suspicious: 2, dangerous: 3 };
  const V_SPIN = '<span class="spinner" style="width:24px;height:24px;border-width:3px"></span>';

  // Varios archivos: el peor resultado arriba y uno por fila; al pulsar, el detalle.
  function safeMany(job, files) {
    setHeader(job);
    const dirs = job.files.length - files.length;
    setBody(`<div class="verdict wait" id="vd"></div><div class="items" id="sm"></div>
      ${dirs ? `<div class="note">${ic("folder")}<div class="nt">Las carpetas no se comprueban: solo los archivos.</div></div>` : ""}`);
    setFoot(`<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
    $("#f-close").onclick = close;
    const level = (f) => { const u = S.safe.get(f.path); return u ? (u.verdict && u.verdict.level) || "unknown" : ""; };
    const paint = () => {
      const got = files.filter((f) => level(f)), left = files.length - got.length, n = files.length;
      const worst = got.map(level).sort((a, b) => V_RANK[b] - V_RANK[a])[0] || "";
      const many = got.filter((f) => level(f) === worst), k = many.length;
      const names = many.slice(0, 3).map((f) => f.name).join(", ") + (k > 3 ? "…" : "");
      let title, text;
      if (left && V_RANK[worst] !== 3) { title = `Comprobando ${got.length + 1} de ${n}…`; text = (files.find((f) => f.path === S.safeAt) || {}).name || ""; }
      else if (worst === "clean") { title = n === 1 ? "Parece seguro" : `Los ${n} parecen seguros`; text = "Pulsa en uno para ver por qué."; }
      else if (worst === "dangerous") { title = k === 1 ? "Uno es peligroso" : `${k} son peligrosos`; text = `No lo${k === 1 ? "" : "s"} abras: ${names}`; }
      else if (worst === "suspicious") { title = k === 1 ? "Cuidado con uno" : `Cuidado con ${k}`; text = names; }
      else { title = k === 1 ? "De uno no se sabe" : `De ${k} no se sabe`; text = names; }
      const vd = $("#vd"), show = !left || V_RANK[worst] === 3;
      vd.className = "verdict " + (show ? V_CLS[worst] : "wait");
      vd.innerHTML = `<div class="vic">${left ? V_SPIN : ic(V_ICON[worst])}</div><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div>`;
      const order = left ? files : [...files].sort((a, b) => V_RANK[level(b)] - V_RANK[level(a)]);
      $("#sm").innerHTML = order.map((f) => {
        const l = level(f), u = S.safe.get(f.path);
        return `<button class="item sm-${V_CLS[l] || "wait"}" data-p="${files.indexOf(f)}" ${l ? "" : "disabled"}><div class="ic">${l ? ic(V_ICON[l]) : f.path === S.safeAt ? '<span class="spinner"></span>' : ic("clock")}</div><div class="nm"><b>${esc(f.name)}</b><span>${esc(l ? [u.verdict.title, u.verdict.summary].filter(Boolean).join(" · ") : f.path === S.safeAt ? "Comprobando…" : "En espera")}</span></div>${l ? `<span class="rt">${ic("chev")}</span>` : "<span></span>"}</button>`;
      }).join("");
      $$("[data-p]").forEach((b) => (b.onclick = () => safeOne(job, files[+b.dataset.p], files)));
      fit();
    };
    safeQueue(job, files, paint);
    paint();
  }

  function safeOne(job, f, files) {
    const back = job.files.length > 1;
    if (back) setHeader({ ...job, files: [f], total: f.size });
    const redo = (all) => { if (all) S.safe.clear(); else S.safe.delete(f.path); S.safeAt = ""; safeOne(job, f, files); };
    setBody(`<div class="verdict wait" id="vd"><div class="vic"><span class="spinner" style="width:24px;height:24px;border-width:3px"></span></div><div><h2>Comprobando…</h2><p id="vd-p">Calculando la huella del archivo</p></div></div>
      <p class="why" id="vd-why"></p>
      <div class="checks" id="checks"></div>
      <div id="vt-cta"></div>
      <details class="hashes" id="hashes" hidden><summary>${ic("chev")}Huellas del archivo</summary><div id="hash-list" style="margin-top:6px"></div></details>`);
    setFoot(`${back ? `<button class="btn ghost" id="s-back">Volver a la lista</button>` : ""}<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
    $("#f-close").onclick = close;
    if (back) $("#s-back").onclick = () => safeMany(job, files);
    fit(300);
    const rows = {
      virustotal: { icon: "shield", title: "Antivirus en la nube" },
      defender: { icon: "shield", title: "Microsoft Defender" },
      signature: { icon: "pen", title: "Firma digital" },
      origin: { icon: "globe", title: "De dónde viene" },
      known: { icon: "hash", title: "Archivo conocido" },
    };
    const state = (k, ev) => {
      const e = ev[k === "virustotal" ? "virusTotal" : k];
      const err = ev.errors && ev.errors[k];
      if (k === "virustotal" && !S.deps.virustotal) return ["na", "Sin activar", "Añade una clave gratuita para comprobarlo con 70 antivirus"];
      if (k === "known" && S.deps.knownLookup !== "yes") return S.deps.knownLookup === "no"
        ? ["na", "Desactivado", 'No se consulta fuera de tu PC. <button class="linkbtn" data-known="yes">Activar</button>', true]
        : ["na", "Sin consultar", 'Se puede preguntar a CIRCL (un servicio público de Luxemburgo) si el archivo es conocido: se manda su huella, no el archivo. <button class="linkbtn" data-known="yes">Consultar siempre</button> · <button class="linkbtn" data-known="no">No, gracias</button>', true];
      if (err) return ["na", "No disponible", err];
      if (!e) return null;
      switch (k) {
        case "virustotal":
          if (!e.found) return ["warn", "Nadie lo ha analizado antes", "Puedes enviarlo para que lo analicen"];
          return [e.malicious >= 5 ? "bad" : e.malicious > 0 ? "warn" : "ok", e.summary, e.detections && e.detections.length ? '<div class="engines">' + e.detections.slice(0, 8).map((d) => `<span>${esc(d.engine)}: ${esc(d.label)}</span>`).join("") + "</div>" : e.firstSeen ? "Visto por primera vez el " + fmtDate(e.firstSeen) : "", true];
        case "defender":
          if (!e.available) return ["na", "No disponible", e.summary];
          return [e.clean ? "ok" : "bad", e.summary, e.threats && e.threats.length ? esc(e.threats.join(", ")) : ""];
        case "signature":
          // Una foto o un PDF nunca llevan firma: no es ninguna pega.
          if (e.status === "unsigned" && !ev.signable) return ["na", "Este tipo de archivo no lleva firma", ""];
          return [e.status === "valid" ? "ok" : e.status === "unsigned" ? "warn" : "bad", e.summary, e.issuer ? "Emitido por " + esc(e.issuer) : ""];
        case "origin": {
          // Los enlaces se copian con un clic (la página y el archivo exacto).
          const links = [[e.referrer, "Página"], [e.host, "Archivo"]].filter(([u]) => u && /^[a-z]+:\/\//i.test(u))
            .map(([u, k]) => `<button class="clink" data-cl="${esc(u)}" title="Clic para copiar">${ic("copy")}<em>${k}</em><code>${esc(u)}</code></button>`).join("");
          return [e.marked ? "warn" : "ok", e.summary, links || (e.host ? esc(e.host) : ""), true];
        }
        case "known":
          return [e.known ? (e.malicious ? "bad" : "ok") : "na", e.summary, e.product ? esc(e.product) : ""];
      }
    };
    let done = false;
    const draw = (u) => {
      if (S.job !== job) return;
      const ev = u.evidence, v = u.verdict;
      done = u.step === "done";
      const vd = $("#vd");
      if (!vd) return; // está abierta la pantalla de la clave: al volver se empieza de nuevo
      if (done || (v && v.level !== "unknown")) {
        vd.className = "verdict " + (V_CLS[v.level] || "unk");
        vd.innerHTML = `<div class="vic">${done ? ic(V_ICON[v.level] || "shield") : V_SPIN}</div><div><h2>${esc(v.title)}</h2><p>${esc(v.summary)}</p></div>`;
      }
      $("#vd-why").textContent = done ? (v.why || []).join(" ") : "";
      const order = ["virustotal", "defender", "signature", "origin", "known"];
      $("#checks").innerHTML = order.map((k) => {
        const s = state(k, ev);
        const r = rows[k];
        if (!s) return `<div class="check"><span class="ci na"><span class="spinner" style="width:12px;height:12px;border-width:2px"></span></span><div class="ct"><b>${r.title}</b><span>Comprobando…</span></div><span></span></div>`;
        const [lvl, t, sub, raw] = s;
        return `<div class="check"><span class="ci ${lvl}">${ic(lvl === "ok" ? "check" : lvl === "bad" ? "x" : lvl === "warn" ? "alert" : "info")}</span><div class="ct"><b>${esc(r.title)}</b><span>${esc(t)}</span>${sub ? `<span>${raw ? sub : sub}</span>` : ""}</div>${k === "virustotal" && ev.virusTotal && ev.virusTotal.link ? `<button class="ibtn" data-url="${esc(ev.virusTotal.link)}" title="Ver la ficha">${ic("ext")}</button>` : "<span></span>"}</div>`;
      }).join("");
      $$("[data-url]").forEach((b) => (b.onclick = () => api.OpenURL(b.dataset.url)));
      $$("[data-cl]").forEach((b) => (b.onclick = () => copyLink(b)));
      $$("[data-known]").forEach((b) => (b.onclick = async () => {
        const v = b.dataset.known;
        try { await api.SetKnownLookup(v); } catch (e) { return toast("No se ha podido guardar: " + errText(e), "error"); }
        S.deps.knownLookup = v;
        if (v === "yes") redo(true); else draw(u);
      }));
      const cta = $("#vt-cta");
      if (!S.deps.virustotal) cta.innerHTML = `<div class="note">${ic("key")}<div class="nt"><b>Compruébalo con 70 antivirus.</b> Con una clave gratuita de VirusTotal se consulta la huella del archivo (el archivo no se sube).<br><button class="btn ghost sm" id="vt-add">${ic("key")}Añadir clave</button></div></div>`;
      else if (ev.virusTotal && !ev.virusTotal.found && !S.vtAsked.has(f.path)) cta.innerHTML = `<div class="note warn">${ic("upload")}<div class="nt"><b>Nadie lo ha analizado antes.</b> ¿Quieres enviarlo a VirusTotal para que lo analicen? El archivo se subirá a su servicio, que lo comparte con empresas de seguridad (y quien tenga una cuenta de pago puede descargarlo): no envíes documentos personales ni de trabajo.<br><button class="btn ghost sm" id="vt-up">${ic("upload")}Enviar a analizar</button></div></div>`;
      else if (!S.vtUploading) cta.innerHTML = "";
      const a = $("#vt-add"); if (a) a.onclick = () => vtKeyDialog(() => { S.esc = null; redo(true); });
      const up = $("#vt-up"); if (up) up.onclick = () => vtUpload(job, f, redo);
      if (ev.hashes) {
        $("#hashes").hidden = false;
        $("#hash-list").innerHTML = [["SHA-256", ev.hashes.sha256], ["SHA-1", ev.hashes.sha1], ["MD5", ev.hashes.md5]].map(([n, h]) => `<div class="hash"><span>${n}</span><code title="Clic para copiar">${esc(h)}</code><button class="ibtn" data-h="${esc(h)}" title="Copiar">${ic("copy")}</button></div>`).join("");
        $$("[data-h]").forEach((b) => (b.onclick = () => copy(b.dataset.h, b)));
        $$(".hash code").forEach((c) => (c.onclick = () => c.nextElementSibling.click()));
      }
      fit();
    };
    sub("safe-progress", (p) => { if (S.safeAt !== f.path) return; const el = $("#vd-p"); if (el && p.total) el.textContent = `Calculando la huella… ${Math.floor((p.done / p.total) * 100)} %`; });
    if (S.safe.has(f.path)) draw(S.safe.get(f.path));
    safeQueue(job, files, (u, p) => { if (p === f.path) draw(u); }, f);
  }

  async function vtUpload(job, f, redo) {
    S.vtAsked.add(f.path); S.vtUploading = true;
    const cta = $("#vt-cta");
    cta.innerHTML = `<div class="prog"><div class="prog-top"><b id="vu-t">Subiendo a VirusTotal…</b><span id="vu-p"></span></div><div class="pbar" id="vu-bar"><i></i></div><div class="prog-sub"><span>El análisis tarda uno o dos minutos.</span></div></div>`;
    fit();
    sub("vt-upload", (u) => {
      if (!$("#vu-bar")) return; // está mirando otro archivo
      if (u.stage === "upload" && u.total) { $("#vu-bar i").style.width = (u.sent / u.total) * 100 + "%"; $("#vu-p").textContent = Math.floor((u.sent / u.total) * 100) + " %"; }
      else { $("#vu-bar").className = "pbar indet"; $("#vu-t").textContent = "Analizando con decenas de antivirus…"; $("#vu-p").textContent = ""; }
    });
    try {
      await api.VTUpload(f.path);
      S.vtUploading = false;
      if (S.job !== job) return;
      if (cta.isConnected) redo(); else S.safe.delete(f.path); // si mira otra cosa, se repite al volver
    } catch (e) {
      S.vtUploading = false;
      S.vtAsked.delete(f.path); // se puede volver a pedir
      cta.innerHTML = `<div class="note bad">${ic("alert")}<div class="nt">${esc(errText(e))}<br><button class="btn ghost sm" id="vt-up">${ic("upload")}Reintentar</button></div></div>`;
      $("#vt-up", cta).onclick = () => vtUpload(job, f, redo);
      fit();
    }
  }

  function vtKeyDialog(done) {
    setBody(`<div class="needbox" style="padding-bottom:0"><div class="tile">${ic("key")}</div><h3>Clave gratuita de VirusTotal</h3>
      <p>Crea una cuenta gratis en VirusTotal, entra en tu perfil → <b>API key</b>, cópiala y pégala aquí. Solo se guarda en este PC.</p></div>
      <div class="field big" id="k-f"><input id="k" aria-label="Clave de VirusTotal" placeholder="Pega aquí la clave (64 caracteres)" spellcheck="false" autocomplete="off"></div>
      <p class="dimtxt" style="margin:8px 2px 0">Con la cuenta gratuita se pueden hacer 4 consultas por minuto.</p>`);
    setFoot(`<button class="btn ghost" id="k-site">${ic("ext")}Conseguir la clave</button><span class="grow"></span><button class="btn ghost" id="k-x">Cancelar</button><button class="btn primary" id="k-ok" disabled>Guardar</button>`);
    $("#k-site").onclick = () => api.OpenURL("https://www.virustotal.com/gui/my-apikey");
    const back = S.esc = () => { S.esc = null; start(S.job); };
    $("#k-x").onclick = back;
    $("#k").focus();
    $("#k").oninput = () => { $("#k-ok").disabled = !$("#k").value.trim(); $("#k-f").classList.remove("err"); };
    $("#k-ok").onclick = async () => {
      if (!$("#k").value.trim()) return;
      try { await api.SetVTKey($("#k").value); S.deps.virustotal = true; S.esc = null; toast("Clave guardada"); done(); }
      catch (e) { $("#k-f").classList.add("err"); toast(errText(e), "error"); }
    };
    $("#k").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("#k-ok").click(); } };
    fit();
  }

  // ---------- ¿de dónde salió? ----------
  R.origin = async (job) => {
    if (!job.files.length) return fail("No hay ningún archivo elegido.");
    if (job.files.length > 1) return originMany(job);
    const o = await api.GetOrigin(job.files[0].path);
    if (S.job === job) originOne(job, job.files[0], o);
  };

  // Varios archivos: de dónde salió cada uno; al pulsar, el detalle.
  async function originMany(job, all) {
    setHeader(job);
    const files = job.files;
    all = all || await Promise.all(files.map((f) => api.GetOrigin(f.path).catch(() => null)));
    if (S.job !== job) return;
    const from = (o) => (o && o.marked ? o.site || o.summary || o.zone || "Internet" : "Sin origen registrado");
    const n = all.filter((o) => o && o.marked).length;
    setBody(`<div class="label">${n ? `${n} de ${files.length} ${n === 1 ? "viene" : "vienen"} de internet` : "Ninguno guarda de dónde salió"}<span class="gl"></span></div>
      <div class="items" style="margin-top:0">${files.map((f, i) => `<button class="item" data-p="${i}"><div class="ic">${ic(all[i] && all[i].marked ? "globe" : (KIND[f.kind] || KIND.other).icon)}</div><div class="nm"><b>${esc(f.name)}</b><span>${esc(from(all[i]))}${all[i] && all[i].created ? " · " + esc(fmtDate(all[i].created)) : ""}</span></div><span class="rt">${ic("chev")}</span></button>`).join("")}</div>`);
    setFoot(`<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
    $("#f-close").onclick = close;
    $$("[data-p]").forEach((b) => (b.onclick = () => {
      const f = files[+b.dataset.p];
      setHeader({ ...job, files: [f], total: f.size });
      originOne(job, f, all[+b.dataset.p], () => originMany(job, all));
    }));
    fit();
  }

  function originOne(job, f, o, back) {
    const list = back ? '<button class="btn ghost" id="o-back">Volver a la lista</button>' : "";
    if (!o || !o.marked) {
      setBody(`<div class="needbox"><div class="tile">${ic("globe")}</div><h3>Sin origen registrado</h3><p>${esc((o && o.summary) || "Este archivo no tiene origen registrado.")}</p>${f.mod ? `<p class="dimtxt">Modificado el ${fmtDate(f.mod)}</p>` : ""}</div>`);
      setFoot(`${list}<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
      $("#f-close").onclick = close;
      if (back) $("#o-back").onclick = back;
      return fit();
    }
    const site = o.site || "";
    const page = o.referrer || "", link = o.host || "";
    setBody(`<div class="origin">
      <div class="site"><div class="fav" id="fav">${ic("globe")}</div><div style="min-width:0"><div class="dom">${esc(site || o.zone || "Internet")}</div><div class="when">${o.created ? "Descargado el " + esc(fmtDate(o.created)) : esc(o.zone || "")}</div></div></div>
      <div class="kv">
        ${page ? `<div><span>Página</span><div class="linkrow"><code>${esc(page)}</code><button class="ibtn" data-c="${esc(page)}" title="Copiar">${ic("copy")}</button></div></div>` : ""}
        ${link ? `<div><span>Enlace exacto</span><div class="linkrow"><code>${esc(link)}</code><button class="ibtn" data-c="${esc(link)}" title="Copiar">${ic("copy")}</button></div></div>` : ""}
      </div>
      ${o.fromArchive || (!page && !link) ? `<div class="note">${ic("info")}<div class="nt">${esc(o.summary)}</div></div>` : ""}
    </div>`);
    if (back) $("#body .view").insertAdjacentHTML("beforeend", '<button class="linkbtn" id="o-back" style="margin-top:8px">‹ Volver a la lista</button>');
    setFoot(`<button class="linkbtn" id="o-unmark" title="Quita el aviso de «este archivo viene de internet» al abrirlo">Quitar la marca de internet</button><span class="grow"></span>${link ? `<button class="btn ghost" id="o-copy">${ic("copy")}Copiar enlace</button>` : ""}${page || link ? `<button class="btn primary" id="o-open">${ic("ext")}Abrir la web</button>` : '<button class="btn primary" id="f-close">Cerrar</button>'}`);
    $$("[data-c]").forEach((b) => (b.onclick = () => copy(b.dataset.c, b)));
    $$(".linkrow code").forEach((c) => { c.title = "Clic para copiar"; c.onclick = () => c.nextElementSibling.click(); });
    if (back) $("#o-back").onclick = back;
    const oc = $("#o-copy"); if (oc) oc.onclick = () => copy(link);
    const oo = $("#o-open"); if (oo) oo.onclick = () => api.OpenURL(page || link);
    const fc = $("#f-close"); if (fc) fc.onclick = close;
    $("#o-unmark").onclick = async () => {
      const b = $("#o-unmark"), was = { marked: o.marked, summary: o.summary };
      b.disabled = true;
      try {
        await api.RemoveMark(f.path);
        b.hidden = true;
        Object.assign(o, { marked: false, summary: "Le has quitado la marca de internet." });
        toastUndo("Marca quitada", async () => {
          try { await api.RestoreMark(f.path); Object.assign(o, was); b.hidden = false; toast("La marca vuelve a estar"); } catch (e) { toast(errText(e), "error"); }
        });
      } catch (e) { toast(errText(e), "error"); }
      b.disabled = false;
    };
    // Sin icono de la web: pedirlo a un servicio de fuera le diría qué archivo miras.
    fit();
  }

  // ---------- ¿qué lo bloquea? ----------
  R.lock = async (job) => {
    const isDrive = job.files.some((f) => f.kind === "drive");
    setBody(`<div class="prog"><div class="prog-top"><b>Buscando qué lo está usando…</b></div><div class="pbar indet"><i></i></div></div>`);
    fit();
    const rep = await api.LockScan();
    if (S.job !== job) return;
    renderLock(job, rep, isDrive);
  };

  // fallo: por qué no se ha podido expulsar; se enseña con lo que aún la está usando.
  function renderLock(job, rep, isDrive, fallo) {
    const procs = (rep.procs || []).filter((p) => p.canClose || p.canUnlock).concat((rep.procs || []).filter((p) => !(p.canClose || p.canUnlock)));
    const kindTag = { service: "servicio", explorer: "Explorador", system: "sistema", critical: "sistema" };
    const noEject = isDrive && rep.eject === false; // el disco de Windows, uno interno o de red
    if (noEject) $("#act-badge").innerHTML = ic("lock") + "¿Qué lo está usando?";
    let html;
    if (!procs.length && fallo) {
      html = `<div class="needbox"><div class="tile" style="--tile:var(--warn)">${ic("alert")}</div><h3>Aún no se puede quitar</h3><p>${esc(fallo)} No se ve qué programa es. Cierra lo que tengas abierto de esta unidad, espera unos segundos y vuelve a probar.</p></div>`;
    } else if (!procs.length) {
      html = `<div class="needbox"><div class="tile" style="--tile:var(--ok)">${ic("unlock")}</div><h3>Nada lo está bloqueando</h3><p>${noEject ? "Ningún programa está usando esta unidad ahora mismo." : isDrive ? "Ya se puede expulsar con seguridad." : "Ningún programa lo está usando ahora mismo: ya puedes borrarlo, moverlo o renombrarlo."}</p></div>`;
    } else {
      html = (fallo ? `<div class="note warn" style="margin:0 0 10px">${ic("alert")}<div class="nt"><b>Aún no se puede quitar.</b> ${esc(fallo)} ${procs.length === 1 ? "Queda este:" : "Quedan estos:"}</div></div>` : "") +
        (fallo ? "" : `<div class="label">${plural(procs.length, "programa lo está usando", "programas lo están usando")}<span class="gl"></span></div>`) +
        procs.map((p) => `<div class="proc" data-pid="${p.pid}"><div class="pi">${p.icon ? `<img src="${p.icon}" alt="">` : ic("app")}</div>
          <div class="pn"><b>${esc(p.name)}${kindTag[p.kind] ? `<span class="tagk">${kindTag[p.kind]}</span>` : ""}</b><span class="st">${esc(p.hint || (p.fileCount > 1 ? plural(p.fileCount, "archivo", "archivos") : p.files && p.files.length ? baseName(p.files[0]) : p.exeName || ""))}</span></div>
          ${p.canClose || p.canUnlock ? `<span class="fr"><button class="btn ghost sm" data-free="${p.pid}">${ic("unlock")}Liberar</button></span>` : '<span class="dimtxt">Sin permiso</span>'}</div>`).join("");
    }
    if (noEject) html += `<div class="note">${ic("info")}<div class="nt">${esc(rep.ejectWhy || "Esta unidad no se puede expulsar.")}</div></div>`;
    if (rep.warnings && rep.warnings.length) html += rep.warnings.map((w) => `<div class="note warn">${ic("alert")}<div class="nt">${esc(w)}</div></div>`).join("");
    setBody(html);
    const n = procs.length;
    if (noEject) {
      setFoot(`<button class="btn ghost" id="l-re">${ic("redo")}Volver a mirar</button><span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
      $("#f-close").onclick = close;
    } else if (isDrive) {
      setFoot(`<button class="btn ghost" id="l-re">${ic("redo")}Volver a mirar</button><span class="grow"></span><button class="btn primary" id="l-eject">${ic("eject")}${n ? "Liberar y expulsar" : "Expulsar"}</button>`);
    } else {
      setFoot(`<button class="btn ghost" id="l-re" title="Volver a mirar" aria-label="Volver a mirar">${ic("redo")}</button><span class="grow"></span><button class="btn ghost" id="l-move">${ic("move")}${n ? "Liberar y mover" : "Mover"}</button><button class="btn danger" id="l-del">${ic("trash")}${n ? "Liberar y borrar" : "Borrar"}</button>`);
    }
    $("#l-re").onclick = () => R.lock(job).catch((e) => { if (S.job === job) fail(errText(e), () => start(job)); });
    const byPid = (id) => procs.find((p) => p.pid === +id);
    $$("[data-free]").forEach((b) => (b.onclick = () => freeOne(byPid(b.dataset.free), false)));
    const all = async () => {
      for (const p of procs) {
        if (!(p.canClose || p.canUnlock)) continue;
        const el = $(`.proc[data-pid="${p.pid}"]`);
        if (el && el.classList.contains("freed")) continue;
        const ok = await freeOne(p, false);
        if (!ok) return false;
      }
      return true;
    };
    // Mientras hace algo, los botones se apagan: un doble clic no lo pide dos veces.
    const btns = ["#l-del", "#l-move", "#l-eject", "#l-re"].map((s) => $(s)).filter(Boolean);
    const once = async (job1) => {
      btns.forEach((b) => (b.disabled = true));
      let ok = false;
      try { ok = await job1(); } catch (e) { toast(errText(e), "error"); }
      if (ok) setTimeout(close, 900); else btns.forEach((b) => (b.disabled = false));
    };
    const after = (op, dest) => once(async () => {
      const d = dest ? await dest() : "";
      if (dest && !d) return false;
      if (op === "eject") await api.CanEject(); // si no se puede, no se cierra ningún programa
      if (!(await all())) return false;
      try { await api.LockAfter(op, d); } catch (e) {
        if (op !== "eject") throw e;
        // Algo la tiene aún cogida: se vuelve a mirar y se enseña qué es.
        const why = errText(e), left = await api.LockScan();
        if (S.job === job) renderLock(job, left, isDrive, why);
        return false;
      }
      toast(op === "delete" ? "Enviado a la papelera" : op === "move" ? "Movido" : "Ya puedes quitar el USB");
      return true;
    });
    const del = $("#l-del"); if (del) del.onclick = () => after("delete");
    const mv = $("#l-move"); if (mv) mv.onclick = () => after("move", () => api.PickFolder("¿Adónde lo muevo?", job.files[0].dir));
    const ej = $("#l-eject"); if (ej) ej.onclick = () => after("eject");
    fit();
  }

  // Libera lo que tiene cogido un programa. how: false = cerrarlo por las buenas, true = a la
  // fuerza, "soltar" = dejarlo abierto y quitarle el archivo. Las dos últimas preguntan antes.
  async function freeOne(p, how) {
    const el = $(`.proc[data-pid="${p.pid}"]`), slot = el && $(".fr", el), old = el && $(".more", el);
    if (old) old.remove();
    if (slot) slot.innerHTML = '<button class="btn ghost sm" disabled><span class="spinner"></span></button>';
    let r;
    try { r = how === "soltar" ? await api.LockUnlock(p.pid) : await api.LockRelease(p.pid, how); } catch (e) { r = { ok: false, message: errText(e) }; }
    if (!slot) return r.ok;
    const st = $(".st", el);
    if (r.ok) {
      el.classList.add("freed");
      st.className = "st";
      st.textContent = r.message || "Liberado";
      slot.innerHTML = `<span class="rt" style="color:var(--ok);font-size:12px;font-weight:650">${ic("check").replace("<svg", '<svg style="width:14px;height:14px;vertical-align:-3px"')} Liberado</span>`;
      return true;
    }
    st.className = "st " + (r.status === "unsaved" ? "warn" : "bad");
    st.textContent = st.title = r.message || "No se ha podido cerrar";
    // Si no se puede forzar, se puede volver a probar (después de cerrarlo tú, por ejemplo).
    const can = r.canForce !== false, drop = can && p.canUnlock;
    slot.innerHTML = can && !drop ? '<button class="btn danger sm" data-how="force">Forzar</button>' : can ? "" : '<button class="btn ghost sm" data-how="again">Reintentar</button>';
    if (drop) el.insertAdjacentHTML("beforeend", '<div class="more"><button class="btn ghost sm" data-how="soltar">Soltar sin cerrarlo</button><button class="btn danger sm" data-how="force">Forzar el cierre</button></div>');
    $$("[data-how]", el).forEach((b) => (b.onclick = () => ({
      again: () => freeOne(p, false),
      force: () => ask({ title: `¿Cierro ${p.name} a la fuerza?`, text: "Se pierde lo que no hayas guardado en ese programa.", buttons: [["Dejarlo abierto", "primary"], ["Cerrarlo", "danger", () => freeOne(p, true)]] }),
      soltar: () => ask({ title: `¿Se lo quito a ${p.name}?`, text: "El programa sigue abierto, pero ya no podrá leer ni guardar ese archivo y puede fallar.", buttons: [["Dejarlo como está", "primary"], ["Soltarlo", "ghost", () => freeOne(p, "soltar")]] }),
    })[b.dataset.how]()));
    fit();
    return false;
  }

  // ---------- nueva carpeta con esto ----------
  R.folder = async (job) => {
    const names = await api.SuggestFolderNames();
    if (S.job !== job) return;
    const files = job.files;
    setBody(`<div class="label" style="margin-top:2px">Nombre de la carpeta<span class="gl"></span></div>
      <div class="field big"><input id="fn" aria-label="Nombre de la carpeta" value="${esc(names[0] || "Nueva carpeta")}" maxlength="120" spellcheck="false"></div>
      <p class="fn-note dimtxt" id="fn-note" aria-live="polite" hidden></p>
      ${names.length > 1 ? `<div class="chips">${names.slice(1).map((n) => `<button class="chip-s" data-n="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : ""}
      <div class="stack"><div class="thumbs" id="fthumbs">${files.slice(0, 5).map((f, i) => `<div data-i="${i}">${ic((KIND[f.kind] || KIND.other).icon)}</div>`).join("")}</div>
      <span class="hint">Se meterán ${plural(files.length, "elemento", "elementos")} en «${esc(files[0] ? baseName(files[0].dir) : "")}»</span></div>`);
    setFoot(`<span class="grow"></span><button class="btn ghost" id="f-close">Cancelar</button><button class="btn primary" id="go">${ic("folderPlus")}Crear carpeta</button>`);
    $("#f-close").onclick = close;
    const fn = $("#fn");
    setTimeout(() => { fn.focus(); fn.select(); }, 30);
    const put = (n) => { fn.value = n; fn.focus(); fn.select(); check(); };
    $$(".chip-s").forEach((b) => (b.onclick = () => put(b.dataset.n)));
    // Mientras se escribe: si ya hay una carpeta así, qué va a pasar y cómo evitarlo.
    let asked = 0;
    const check = async () => {
      const n = ++asked, c = await api.CheckFolder(fn.value).catch(() => null), el = $("#fn-note");
      if (!c || n !== asked || !el) return;
      const typed = fn.value.trim(), html = c.exists ? `Ya existe: se añadirá${files.length === 1 ? "" : "n"} a ella. <button class="linkbtn" id="fn-free">Mejor «${esc(c.free)}»</button>` : typed && c.name !== typed ? `Se llamará «${esc(c.name)}».` : "";
      if (el.innerHTML !== html) { el.innerHTML = html; el.hidden = !html; fit(); }
      $("#go").innerHTML = ic("folderPlus") + (c.exists ? "Añadir a la carpeta" : "Crear carpeta");
      const b = $("#fn-free"); if (b) b.onclick = () => put(c.free);
    };
    fn.oninput = debounce(check, 120);
    check();
    files.slice(0, 5).forEach((f, i) => thumbURL(f.path, 48).then((u) => { const el = $(`#fthumbs [data-i="${i}"]`); if (u && el) el.innerHTML = `<img src="${u}" class="${["image", "video"].includes(f.kind) ? "" : "icon"}">`; }));
    $("#go").onclick = async () => {
      $("#go").disabled = true;
      try {
        const r = await api.MakeFolder(fn.value);
        folderDone(job, r);
      } catch (e) { toast(errText(e), "error"); $("#go").disabled = false; }
    };
    fit();
  };

  function folderDone(job, r) {
    const moved = (r.moved || []).length, failed = (r.failed || []).length;
    setBody(`<div class="result"><div class="ring ${failed ? "warn" : ""}">${ic(failed ? "alert" : "check")}</div><h2>${esc(baseName(r.folder))}</h2>
      <p>${r.existed ? plural(moved, "elemento añadido", "elementos añadidos") + " a la que ya había" : plural(moved, "elemento movido", "elementos movidos")}${failed ? ` · ${failed} no se pudieron mover (${esc(r.errors[0] || "")})` : ""}</p>
      ${failed ? "" : '<div class="countdown" id="cd"><i></i></div>'}</div>`);
    setFoot(`<button class="btn ghost" id="f-undo">${ic("undo")}Deshacer</button><span class="grow"></span><button class="btn ghost" id="f-open">${ic("folderOpen")}Abrir</button><button class="btn primary" id="f-close">Hecho</button>`);
    $("#f-close").onclick = close;
    $("#f-open").onclick = () => { api.Open(r.folder); close(); };
    $("#f-undo").onclick = async () => {
      clearTimers();
      $("#f-undo").disabled = true;
      try { await api.UndoFolder(r); toast("Deshecho"); setTimeout(close, 700); } catch (e) { toast(errText(e), "error"); $("#f-undo").disabled = false; }
    };
    api.Reveal(r.folder);
    fit();
    if (failed) return; // hay algo que leer: no se cierra sola
    // Se cierra sola a los 6 s salvo que el ratón esté encima.
    let left = 6000, last = Date.now();
    const bar = $("#cd i");
    bar.style.transition = "none";
    every(() => {
      const now = Date.now();
      if (!document.querySelector(".win:hover")) left -= now - last;
      last = now;
      bar.style.width = Math.max(0, (left / 6000) * 100) + "%";
      if (left <= 0) { clearTimers(); close(); }
    }, 100);
  }

  // ---------- cambiar nombres ----------
  R.rename = async (job) => {
    const info = await api.RenameInfo(), k = S.keep && S.keep.mode === "rename" ? S.keep.sel : null;
    if (S.job !== job) return;
    S.keep = null;
    const sel = k || { mode: "text", find: "", put: "", case: false, ext: false, name: info.name || "", from: 1, by: "name", where: "before", style: "ymd" };
    S.ren = sel;
    const seg = (id, key, list) => `<div class="seg" id="${id}">${list.map(([v, t]) => `<button data-k="${key}" data-v="${v}" class="${sel[key] === v ? "on" : ""}" aria-pressed="${sel[key] === v}">${t}</button>`).join("")}</div>`;
    setBody(`${info.undo ? `<div class="note" id="n-old" style="margin-top:0">${ic("clock")}<div class="nt">Aquí ya cambiaste ${plural(info.undo, "nombre", "nombres")} el ${esc(fmtDate(info.undoAt))}. <button class="linkbtn" id="n-undo" title="${esc(info.sample)}">Deshacerlo</button></div></div>` : ""}
      <div class="seg tabs" id="n-mode">${[["text", "Cambiar texto"], ["number", "Numerar"], ["date", "Poner fecha"]].map(([v, t]) => `<button data-v="${v}">${t}</button>`).join("")}</div>
      <div data-p="text"><div class="two"><div class="field"><input id="n-find" aria-label="Texto que buscar" placeholder="Lo que pone ahora" spellcheck="false"></div><div class="field"><input id="n-put" aria-label="Texto que poner" placeholder="Cambiar por… (o nada)" spellcheck="false"></div></div>
        <details class="sett" ${sel.case || sel.ext ? "open" : ""}><summary>${ic("chev")}Más opciones</summary><div class="ph-b"><label class="chk"><input type="checkbox" id="n-case" ${sel.case ? "checked" : ""}>${chk}Distinguir mayúsculas</label><label class="chk"><input type="checkbox" id="n-ext" ${sel.ext ? "checked" : ""}>${chk}Cambiar también la extensión</label></div></details></div>
      <div data-p="number"><div class="two wide"><div class="field"><input id="n-name" aria-label="Nombre para todos" placeholder="Nombre" spellcheck="false"></div><div class="field"><span class="unit">Desde</span><input id="n-from" aria-label="Primer número" inputmode="numeric" maxlength="6"></div></div>${seg("n-by", "by", [["name", "Por nombre"], ["date", "Por fecha"]])}</div>
      <div data-p="date">${seg("n-where", "where", [["before", "Delante"], ["after", "Detrás"], ["only", "Solo la fecha"]])}${seg("n-style", "style", [["ymd", "2026-08-14"], ["dmy", "14-08-2026"]])}<p class="dimtxt">En las fotos, el día en que se hicieron.</p></div>
      <div class="label">Así quedan<span class="gl"></span></div><div class="ren" id="n-list"></div>`);
    setFoot(`<span class="hint" id="n-hint"></span><span class="grow"></span><button class="btn ghost" id="f-close">Cancelar</button><button class="btn primary" id="go" disabled>Cambiar nombres</button>`);
    $("#f-close").onclick = close;
    for (const [id, key] of [["n-find", "find"], ["n-put", "put"], ["n-name", "name"]]) { $("#" + id).value = sel[key]; $("#" + id).oninput = (e) => { sel[key] = e.target.value; plan(); }; }
    $("#n-from").value = sel.from;
    $("#n-from").oninput = (e) => { e.target.value = e.target.value.replace(/\D/g, ""); sel.from = +e.target.value || 0; plan(); };
    $("#n-case").onchange = (e) => { sel.case = e.target.checked; draw(); };
    $("#n-ext").onchange = (e) => { sel.ext = e.target.checked; draw(); };
    $$("[data-k]").forEach((b) => (b.onclick = () => { sel[b.dataset.k] = b.dataset.v; $$("button", b.parentNode).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); }); draw(); }));
    const mode = (m) => {
      sel.mode = m;
      $$("#n-mode button").forEach((b) => { b.classList.toggle("on", b.dataset.v === m); b.setAttribute("aria-pressed", b.dataset.v === m); });
      $$("[data-p]").forEach((x) => (x.hidden = x.dataset.p !== m));
      const f = { text: "#n-find", number: "#n-name" }[m];
      if (f) { $(f).focus(); $(f).select(); }
      draw();
    };
    $$("#n-mode button").forEach((b) => (b.onclick = () => mode(b.dataset.v)));
    const MAX = 200; // filas a la vista: con miles, la lista entera no la lee nadie
    let seq = 0;
    const draw = async () => {
      const n = ++seq, v = await api.RenamePlan({ ...sel });
      if (n !== seq || S.job !== job || !$("#n-list")) return;
      const rows = v.rows || [], first = [...rows.filter((r) => r.err), ...rows.filter((r) => !r.err)];
      $("#n-list").innerHTML = first.slice(0, MAX).map((r) => `<div class="rn ${r.err ? "bad" : r.to === r.from ? "same" : ""}"><span title="${esc(r.from)}">${esc(r.from)}</span>${ic("arrow")}<b title="${esc(r.to)}">${esc(r.to === r.from ? "Se queda igual" : r.to)}</b>${r.err || r.note ? `<em>${esc(r.err || r.note)}</em>` : ""}</div>`).join("") + (rows.length > MAX ? `<p class="dimtxt">Y ${num(rows.length - MAX)} más.</p>` : "");
      $("#go").disabled = !v.changes || !!v.bad;
      $("#go").textContent = v.changes && !v.bad ? `Cambiar ${plural(v.changes, "nombre", "nombres")}` : "Cambiar nombres";
      $("#n-hint").textContent = v.bad ? `${v.bad === 1 ? "Hay uno que no vale" : `Hay ${v.bad} que no valen`}` : sel.mode === "text" && sel.find && !v.changes ? "Ese texto no sale en ninguno" : rows.length === 1 && !v.changes ? "Con varios elegidos, los cambia todos" : "";
      fit();
    };
    const plan = debounce(draw, 90);
    const undo = async (b) => {
      b.disabled = true;
      try { const n = await api.RenameUndo(); toast(n === 1 ? "El nombre vuelve a ser el de antes" : `${num(n)} nombres vuelven a ser los de antes`); return true; }
      catch (e) { toast(errText(e), "error"); b.disabled = false; return false; }
    };
    // Con los nombres ya cambiados, lo elegido está en otra ruta: Go las da al día.
    const fresh = async () => start(await api.GetJob());
    if (info.undo) $("#n-undo").onclick = async () => { if (await undo($("#n-undo"))) fresh(); };
    $("#go").onclick = async () => {
      $("#go").disabled = true;
      let r;
      try { r = await api.RenameRun({ ...sel }); } catch (e) { toast(errText(e), "error"); return draw(); }
      if (S.job !== job) return;
      S.ren = null;
      const bad = r.failed || [];
      setBody(`<div class="result"><div class="ring ${bad.length ? "warn" : ""}">${ic(bad.length ? "alert" : "check")}</div><h2>${r.done ? plural(r.done, "nombre cambiado", "nombres cambiados") : "No se ha cambiado ninguno"}</h2>${bad.length ? `<div class="note warn" style="text-align:left">${ic("alert")}<div class="nt"><b>${bad.length === 1 ? "Uno se ha quedado como estaba" : `${bad.length} se han quedado como estaban`}.</b> ${esc(bad.slice(0, 3).map((x) => `${x.from}: ${x.err}`).join(" · "))}${bad.length > 3 ? "…" : ""}</div></div>` : ""}</div>`);
      setFoot(`${r.done ? `<button class="btn ghost" id="r-undo">${ic("undo")}Deshacer</button>` : ""}<span class="grow"></span>${r.first ? `<button class="btn ghost" id="r-reveal">${ic("folderOpen")}Ver en la carpeta</button>` : ""}<button class="btn primary" id="f-close">Hecho</button>`);
      $("#f-close").onclick = close;
      if (r.first) $("#r-reveal").onclick = () => api.Reveal(r.first);
      if (r.done) $("#r-undo").onclick = async () => { if (await undo($("#r-undo"))) { S.keep = { mode: "rename", sel }; fresh(); } };
      fit();
    };
    mode(sel.mode);
  };

  // ---------- copiar el texto ----------
  R.text = (job) => readText(job, "");

  async function readText(job, lang) {
    setBody(`<div class="prog"><div class="prog-top"><b>Leyendo el texto…</b><span id="t-n"></span></div><div class="pbar indet" id="t-bar"><i></i></div><div class="prog-sub"><span id="t-w">En tu PC, sin enviarlo a ningún sitio</span></div></div>`);
    setFoot(`<span class="grow"></span><button class="btn ghost" id="cancel">Cancelar</button>`);
    $("#cancel").onclick = () => { $("#cancel").disabled = true; api.Cancel("text"); };
    fit();
    sub("text-progress", (p) => {
      if (S.job !== job || !$("#t-bar")) return;
      if (p.files === 1 && p.pages === 1) return; // una sola foto: un momento
      $("#t-bar").className = "pbar";
      $("#t-bar i").style.width = Math.max(2, p.frac * 100) + "%";
      $("#t-n").textContent = p.pages > 1 ? `página ${p.page} de ${p.pages}` : `${p.index + 1} de ${p.files}`;
      if (p.files > 1) $("#t-w").textContent = p.name;
    });
    let v;
    try { v = await api.ReadText(lang); } catch (e) { if (S.job === job) fail(errText(e), () => readText(job, lang)); return; }
    finally { if (S.job === job) H["text-progress"] = null; }
    if (S.job !== job) return;
    if (v.canceled && !v.text) return S.home ? goBack() : close();
    if (v.noLang) return noLang(job);
    showText(job, v);
  }

  // A Windows le falta el lector: cómo se añade.
  function noLang(job) {
    setBody(`<div class="needbox"><div class="tile">${ic("text")}</div><h3>A Windows le falta el lector de textos</h3>
      <p>Lo trae cada idioma y se añade una sola vez, gratis:</p>
      <ol class="steps"><li>Abre los idiomas de Windows con el botón de abajo.</li><li>En los tres puntos de tu idioma, entra en «Opciones de idioma».</li><li>Instala «Reconocimiento óptico de caracteres».</li><li>Cuando acabe, vuelve aquí y pulsa «Probar otra vez».</li></ol></div>`);
    setFoot(`<button class="btn ghost" id="f-close">Cerrar</button><span class="grow"></span><button class="btn ghost" id="t-again">${ic("redo")}Probar otra vez</button><button class="btn primary" id="t-set">${ic("ext")}Abrir los idiomas</button>`);
    $("#f-close").onclick = close;
    $("#t-again").onclick = () => readText(job, "");
    $("#t-set").onclick = () => api.OpenLanguageSettings();
    fit();
  }

  function showText(job, v) {
    const langs = v.langs || [], bad = v.failed || [];
    const pick = langs.length > 1 ? `<label class="lang">Idioma <select id="t-lang" aria-label="Idioma del texto">${langs.map((l) => `<option value="${esc(l.tag)}" ${l.tag === v.lang ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>` : "";
    const warn = (v.canceled ? `<div class="note warn">${ic("alert")}<div class="nt">Lo has parado: esto es lo leído hasta ahí.</div></div>` : "") +
      (bad.length ? `<div class="note warn">${ic("alert")}<div class="nt"><b>${bad.length === 1 ? "Uno no se ha podido leer" : `${bad.length} no se han podido leer`}.</b> ${esc(bad.slice(0, 3).join(" · "))}${bad.length > 3 ? "…" : ""}</div></div>` : "");
    const relang = () => { const s = $("#t-lang"); if (s) s.onchange = () => readText(job, s.value); };
    if (!v.text) {
      setBody(`<div class="needbox"><div class="tile">${ic("text")}</div><h3>No se ve ningún texto</h3><p>Funciona mejor con letra de imprenta, recta y sin sombras. Si es una foto, hazla más de cerca.</p>${pick}</div>${warn}`);
      setFoot(`<span class="grow"></span><button class="btn primary" id="f-close">Cerrar</button>`);
      $("#f-close").onclick = close;
      relang();
      return fit();
    }
    setBody(`<div class="label">Repásalo por si alguna letra ha salido mal<span class="gl"></span>${pick}</div>
      <textarea class="read" id="t-text" aria-label="Texto leído" spellcheck="false"></textarea>${warn}`);
    setFoot(`<button class="btn ghost" id="t-save">${ic("doc")}Guardar como TXT</button><span class="grow"></span><button class="btn primary" id="go">${ic("copy")}Copiar</button>`);
    const t = $("#t-text");
    t.value = v.text;
    let edited = false;
    t.oninput = () => { edited = true; };
    S.work = () => edited && { title: "¿Cierras sin copiar el texto?", text: "Lo has corregido y aún no lo has copiado ni guardado.", back: "Lo has corregido y aún no lo has copiado ni guardado.", buttons: [["Volver", "primary"], ["Cerrar igualmente", "ghost", () => { S.work = null; api.Close(); }]] };
    const word = (i, s) => { const b = $("#go"); if (b) b.innerHTML = ic(i) + s; };
    $("#go").onclick = async () => { await copy(t.value, null, "Texto copiado"); edited = false; word("check", "Copiado"); setTimeout(() => word("copy", "Copiar"), 1800); };
    $("#t-save").onclick = async () => {
      const b = $("#t-save");
      b.disabled = true;
      try { const p = await api.SaveText(t.value); if (p) { edited = false; toastAct(`Guardado como «${baseName(p)}»`, "Ver", () => api.Reveal(p)); } } catch (e) { toast(errText(e), "error"); }
      b.disabled = false;
    };
    const s = $("#t-lang");
    if (s) s.onchange = () => {
      if (!edited) return readText(job, s.value);
      const to = s.value;
      s.value = v.lang;
      ask({ title: "¿Lo leo otra vez?", text: "Se pierde lo que has corregido.", buttons: [["Dejarlo así", "primary"], ["Leerlo otra vez", "ghost", () => readText(job, to)]] });
    };
    fit();
  }

  // ---------- teclado y ventana ----------
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter") return enter(e);
    if (e.key !== "Escape") return;
    e.preventDefault();
    if ($(".ask")) closeAsk(); else if (S.esc) S.esc(); else close(); // primero, el cuadro abierto
  });
  // Intro pulsa el botón principal. En un botón enfocado hace lo suyo, salvo en la tarjeta que
  // ya está elegida: ahí también empieza.
  function enter(e) {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey || $(".ask")) return;
    const b = $("#go") || $("#ff-go") || $("#sw-copy") || $("#f-close.primary");
    if (!b || b.disabled) return;
    if (b.id === "f-close" && S.job && /^(qr|receive)$/.test(S.job.action)) return; // cerrar corta el enlace: que no sea sin querer
    const t = e.target, own = t.closest && t.closest("button, a, summary, textarea");
    if (own && !(b.id === "go" && own.matches(".opt.on, .ch.on, .room.on"))) return;
    e.preventDefault();
    b.click();
  }
  $("#wb-back").onclick = goBack;
  $("#wb-close").onclick = close;
  $("#wb-min").onclick = minimise;
  // Soltar archivos encima. Sin OnFileDrop, Windows no da las rutas (las recoge Go y llegan
  // con «dropped»); sin preventDefault, el navegador de dentro abriría el archivo.
  if (rt.OnFileDrop) rt.OnFileDrop(() => { }, false);
  for (const n of ["dragenter", "dragover", "drop"]) document.addEventListener(n, (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes("Files")) e.preventDefault(); });
  document.addEventListener("contextmenu", (e) => { if (!e.target.closest("input, textarea, code")) e.preventDefault(); });

  // ---------- inicio ----------
  (async () => {
    try {
      const job = await api.GetJob();
      if (job.action) start(job);
    } catch (e) { fail(errText(e)); }
  })();

  // ========================================================================
  // Datos de prueba para ver la interfaz en un navegador normal (sin Go).
  // ========================================================================
  function mockApi() {
    const scen = (location.hash || "#reduce").slice(1);
    const [action, kind] = scen.split("-");
    const MB = 1048576, sizes = [{ id: "own:1", title: "Correo del trabajo", sub: "Menos de 20 MB", bytes: 20 * MB, icon: "pen", own: true }];
    const goal = (id, title, mb, extra) => ({ id, title, sub: `Menos de ${mb < 1 ? Math.round(mb * 1000) + " KB" : mb + " MB"}`, bytes: mb * MB, ...extra });
    const goalsFor = (big) => [goal("discord", "Discord", 10, { brand: "D", rec: kind == null }), goal("whatsapp", "WhatsApp", 16, { brand: "W" }), goal("correo", "Correo", 25, { icon: "mail", all: true }), goal("kb2048", "2 MB", 2, { icon: "gauge", sub: "Para webs y formularios" }), goal("kb1024", "1 MB", 1, { icon: "gauge", sub: "Para webs y formularios" }), ...sizes].filter((g) => g.bytes < big && (big < 12 * MB || g.icon !== "gauge"));
    // Las formas de llegar a un peso, según lo que haya seleccionado.
    const formas = (req) => {
      const c = (id, title, part, look, lookText, detail, note, extra) => ({ id, title, size: Math.round(req.target * part), look, lookText, detail, note, fits: true, ready: true, about: true, ...extra });
      if (kind === "image" || kind === "multi") {
        const v = { view: kind === "image", about: kind !== "image" }, all = [c("jpeg", "JPG", 0.97, 2, "Casi igual", "", "", v), c("webp", "WEBP", 0.98, 1, "Se ve igual", "", "Lo abren los navegadores y los móviles; algún programa antiguo, no.", { ...v, rec: true }), c("avif", "AVIF", 0.96, 1, "Se ve igual", "", "No lo abre todo: mejor para el móvil o una web que para el trabajo.", v), c("png", "PNG", 0.99, 3, "Se nota", "1200 × 900, 64 colores", "", v)];
        return req.change ? [all[1], all[2], all[0], all[3]] : [all[0]];
      }
      if (kind === "carpeta") return [c("split", "3 ZIP sueltos", 2.6, 0, "No pierde nada", "Cada uno pesa menos de " + fmtSize(req.target) + " y se abre por su cuenta", "", { rec: true }), c("inside", "Un ZIP con lo de dentro más ligero", 0.98, 2, "Casi igual", "Reduce 24 imágenes y 2 vídeos", "Lo demás va tal cual. Los originales no se tocan.")];
      if (kind === "pdf") return [c("doc", "PDF", 0.95, 1, "Se ve igual", "", "El texto queda igual de nítido: solo se tocan las imágenes.", { about: false })];
      const all = [c("hevc", "MP4 (H.265)", 0.95, 2, "Casi igual", "1080p", "No lo abre todo: va bien en móviles y teles nuevos; en algunos PC, no.", { short: 1080, rec: true }), c("av1", "MP4 (AV1)", 0.95, 2, "Casi igual", "1080p", "No lo abre todo: solo aparatos y programas de los últimos años.", { short: 1080 }), c("h264", "MP4", 0.95, 3, "Se nota", "720p", "", { short: 720 })];
      return req.change ? all : [all[2]];
    };
    let nList = 0;
    const mk = (name, kind, size) => ({ path: "C:\\Users\\Ana\\Vídeos\\" + name, name, ext: name.split(".").pop(), dir: "C:\\Users\\Ana\\Vídeos", kind, size, mod: 1761234567 });
    const files = {
      video: [mk("Vacaciones playa 2026.mp4", "video", 47185920)],
      image: [mk("IMG_20260814_183012.jpg", "image", 6291456)],
      pdf: [mk("Contrato alquiler.pdf", "pdf", 18874368)],
      multi: [mk("Vacaciones playa 01.jpg", "image", 4194304), mk("Vacaciones playa 02.jpg", "image", 5194304), mk("Vacaciones playa 03.jpg", "image", 3194304)],
      exe: [mk("SteamSetup.exe", "exe", 2411724)],
      carpeta: [{ path: "C:\\Users\\Ana\\Viaje a Lisboa", name: "Viaje a Lisboa", kind: "folder", isDir: true, dir: "C:\\Users\\Ana" }],
      zip: [mk("Copia de seguridad.zip", "archive", 94371840)],
      drive: [{ path: "E:\\", name: "E:", kind: "drive", isDir: true }],
      home: [],
      folder: [{ path: "C:\\Users\\Ana\\Descargas", name: "Descargas", kind: "folder", isDir: true, dir: "C:\\Users\\Ana" }],
    }[kind || (action === "home" || action === "menu" ? "home" : action === "safe" || action === "origin" ? "exe" : action === "text" ? "image" : action === "folder" || action === "rename" ? "multi" : action === "receive" ? "folder" : "video")] || [];
    const job = { action, files, total: files.reduce((a, f) => a + (f.size || 0), 0), gen: 1, version: "1.0.0", deps: { ffmpeg: "x", turbosend: "x", virustotal: false, office: "" } };
    const wait = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
    const ev = {};
    rt.EventsOn = (n, f) => ((ev[n] = ev[n] || []).push(f), () => { });
    const fire = (n, d) => (ev[n] || []).forEach((f) => f(d));
    const act = (id, title, sub, on, extra) => ({ id, title, sub, files: on.includes("f"), dirs: on.includes("d"), drive: on.includes("u"), back: on.includes("h"), exts: [], needs: "", off: false, ...extra });
    const fabrica = [
      act("reduce", "Reducir tamaño", "Para que quepa en un chat o un correo", "fd"), act("convert", "Convertir", "A otro formato", "f", { exts: ["mp4", "jpg", "pdf", "mp3"] }),
      act("text", "Copiar el texto", "De una foto o un PDF escaneado", "f", { exts: ["jpg", "png", "pdf"] }), act("send", "Enviar con TurboSEND", "A un chat, sin límite de tamaño", "fd"), act("qr", "Pasar al móvil", "Con un código QR", "fd"),
      act("safe", "¿Es seguro?", "Antivirus, firma y de dónde viene", "f"), act("lock", "¿Qué lo bloquea?", "Si no te deja borrarlo o moverlo", "fdu"), act("origin", "¿De dónde salió?", "La web de la que se descargó", "f"),
      act("rename", "Cambiar nombres", "De muchos a la vez", "fd"), act("folder", "Nueva carpeta con esto", "Mete dentro lo que elijas", "fd"), act("paste", "Pegar como archivo", "Lo que tengas copiado", "h"), act("receive", "Recibir del móvil", "Fotos, archivos y textos", "h")];
    let orden = [], fuera = [], nombres = files.map((f) => f.name), antes = null, nText = 0;
    const plan = (q) => nombres.map((n, i) => {
      const ext = n.slice(n.lastIndexOf(".")), stem = n.slice(0, n.length - ext.length);
      const to = q.mode === "number" ? `${q.name} ${String(q.from + i).padStart(2, "0")}${ext}` : q.mode === "date" ? (q.where === "only" ? "2026-08-14" : q.where === "after" ? stem + " 2026-08-14" : "2026-08-14 " + stem) + (q.where === "only" && i ? ` (${i + 1})` : "") + ext : q.find ? stem.split(q.find).join(q.put) + ext : n;
      return /[?*<>|":]/.test(to) ? { from: n, to, err: "Windows no deja usar " + /[?*<>|":]/.exec(to)[0] + " en un nombre" } : { from: n, to };
    });
    const qrNow = { cloudflare: "https://ejemplo.trycloudflare.com/q/abc/", cfStatus: "online", dirStatus: "verified", direct: "http://83.45.12.9:47832/q/abc/", qrCF: '<svg viewBox="0 0 21 21"><path d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0zM9 9h3v3H9zM15 15h3v3h-3z"/></svg>', qrDirect: '<svg viewBox="0 0 21 21"><path d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0z"/></svg>',
      downloads: [{ name: files[0] ? files[0].name : "x", bytes: 2e7, total: 4.7e7, speed: 5e6 }], uploads: [{ name: "IMG_2041.HEIC", size: 3e6, got: 3e6, done: true, final: "x" }, { name: "VID_2042.MOV", size: 9e7, got: 3e7 }],
      texts: action === "receive" ? [{ id: "m1", text: "Mira este piso: https://ejemplo.com/piso/123", url: "https://ejemplo.com/piso/123", fromPC: false, seen: true }] : [] };
    const svgImg = (c1, c2) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><defs><linearGradient id="a" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="400" height="260" fill="url(#a)"/><circle cx="300" cy="70" r="36" fill="#fde68a"/><path d="M0 200 120 120l90 70 70-50 120 90v70H0z" fill="#0f172a" opacity=".55"/></svg>`);
    return new Proxy({}, {
      get: (_, name) => async (...a) => {
        switch (name) {
          case "GetJob": return { ...job };
          case "Show": case "Resize": { const w = document.querySelector(".win"); w.style.height = a[1] + "px"; w.style.width = a[0] + "px"; return; }
          case "Thumb": return files[0] && files[0].kind === "image" ? svgImg("#0ea5e9", "#8b5cf6") : "";
          case "HomeInfo": return { installed: true, modern: false, prewarm: false, idleMins: 15, version: "1.0.0", deps: job.deps };
          case "Plan": {
            if (a[0] === "reduce") {
              const goals = goalsFor(kind === "multi" ? 5.2e6 : job.total || 6.4e7), change = kind !== "pdf";
              if (kind === "zip") return { kind: "zip", packed: true, origSize: job.total };
              if (kind === "carpeta") return { kind: "zip", info: "Carpeta · <b>61 MB</b> · 48 archivos", origSize: 6.4e7, goals, change, presets: [{ id: "zip", title: "Comprimir en «Viaje a Lisboa.zip»", icon: "archive", rec: true, sub: "Lo empaqueta todo en un único archivo comprimido, que se abre en cualquier PC." }] };
              if (kind === "image" || kind === "multi") return { kind: "image", origSize: job.total, goals, change, fitsIn: ["Discord", "WhatsApp", "Correo"], photo: kind === "image" ? { place: 1, where: "40,41690, −3,70340", date: "14 de agosto de 2026", camera: "Xiaomi 14T", count: 1 } : { place: 2, camera: "Xiaomi 14T", count: 3 }, image: { quality: 80, scales: [{ id: "100", title: "Original", sub: "4000 × 3000" }, { id: "75", title: "75 %", sub: "3000 × 2250" }, { id: "50", title: "50 %", sub: "2000 × 1500" }, { id: "25", title: "25 %", sub: "1000 × 750" }] } };
              if (kind === "pdf") return { kind: "pdf", origSize: job.total, goals, presets: [{ id: "screen", title: "Para leer en pantalla", sub: "Lo más ligero: ideal para enviar", est: 3145728, icon: "phone", rec: true }, { id: "print", title: "Para imprimir", sub: "Mantiene la nitidez de las imágenes", est: 9437184, icon: "doc" }] };
              return { kind: "video", info: "Vídeo MP4 · <b>45 MB</b> · 1080p · 2:31", needs: "ffmpeg", origSize: job.total, goals, change, cut: { path: files[0].path, duration: 151.4, width: 1920, height: 1080 }, last: { goal: "discord" }, qualities: [{ id: "high", title: "Alta", est: 28311552 }, { id: "medium", title: "Media", est: 15728640 }, { id: "low", title: "Baja", est: 7340032 }] };
            }
            if (kind === "image") return { kind: "image", targets: [["jpg", "JPG", "Se abre en cualquier sitio"], ["png", "PNG", "Sin pérdida y con transparencia"], ["webp", "WEBP", "Más ligera, para webs"], ["avif", "AVIF", "La más ligera, para lo moderno"], ["ico", "ICO", "Para iconos de Windows"], ["pdf", "PDF", "Para imprimir o mandar"]].map(([id, name, desc]) => ({ id, ext: id, name, desc, group: "Imagen", disabled: id === "webp" || id === "avif", needs: "Necesita el motor de vídeo: púlsalo para descargarlo" })) };
            return { kind: "video", cut: { path: files[0].path, duration: 151.4, width: 1920, height: 1080 }, last: { target: "gif" }, targets: [{ id: "mp4", ext: "mp4", name: "MP4", desc: "Se ve en todas partes", group: "Vídeo", recent: true }, { id: "webm", ext: "webm", name: "WEBM", desc: "Ideal para webs, más ligero", group: "Vídeo" }, { id: "mkv", ext: "mkv", name: "MKV", desc: "Guarda varias pistas y subtítulos", group: "Vídeo" }, { id: "mov", ext: "mov", name: "MOV", desc: "Para Mac y edición", group: "Vídeo" }, { id: "gif", ext: "gif", name: "GIF animado", desc: "Para mandar como animación", group: "Animación", gif: true }, { id: "mp3", ext: "mp3", name: "MP3", desc: "Solo el sonido, compatible con todo", group: "Solo audio" }, { id: "m4a", ext: "m4a", name: "M4A", desc: "Solo el sonido, mejor calidad", group: "Solo audio" }, { id: "wav", ext: "wav", name: "WAV", desc: "Sin pérdida, pesa mucho", group: "Solo audio" }] };
          }
          case "ImagePreview": await wait(120); return { before: svgImg("#0ea5e9", "#8b5cf6"), after: svgImg("#0891b2", "#7c3aed"), size: Math.round(job.total * (a[1] / 100) * 0.4 * (a[2] / 100)), origSize: job.total };
          case "Choices": {
            const id = ++nList, all = formas(a[0]);
            all.slice(1).concat([null]).forEach((_, i) => setTimeout(() => { if (id === nList) fire("choices", { id, items: all.slice(0, i + 1), done: i === all.length - 1 }); }, 400 * (i + 1)));
            await wait(60); return { id, items: [], done: false };
          }
          case "FitView": await wait(120); return { before: svgImg("#0ea5e9", "#8b5cf6"), after: svgImg("#0891b2", "#7c3aed") };
          case "BetterQuality": return 60;
          case "CutStrip": await wait(300); return Array.from({ length: 8 }, (_, i) => svgImg(i % 2 ? "#0ea5e9" : "#0891b2", "#8b5cf6"));
          case "CutFrame": await wait(80); return svgImg("#0ea5e9", "#8b5cf6");
          case "AddSize": { const s = { id: String(sizes.length + 1), name: a[0], bytes: a[1], side: a[2] }; sizes.push({ id: "own:" + s.id, title: a[0], sub: a[2] ? `${a[2]} píxeles de ancho como mucho` : "Menos de " + fmtSize(a[1]), bytes: a[1], side: a[2], icon: "pen", own: true }); return s; }
          case "RemoveSize": { const i = sizes.findIndex((s) => s.id === a[0]), s = sizes.splice(i, 1)[0]; return { id: "1", name: s.title, bytes: s.bytes, side: s.side }; }
          case "Run": for (let i = 0; i <= 20; i++) { await wait(80); fire("job-progress", { overall: i / 20, frac: i / 20, index: 0, eta: 20 - i, speed: 3.4 }); } return { results: files.map((f) => ({ in: f.path, out: f.path.replace(/(\.\w+)$/, " (reducido)$1"), before: f.size, after: Math.round(f.size * 0.19) })) };
          case "SendRooms": await wait(300); return [{ id: "a", name: "Marta", online: 1, members: 1, preview: "Tú: 📎 fotos.zip" }, { id: "b", name: "Grupo familia", members: 4, preview: "Papá: ¡gracias!" }];
          case "SendTo": await wait(400); return { room: "a", bundle: "x" };
          case "SendStatus": return { links: { cloudflare: "https://ejemplo-turbo.trycloudflare.com/r/abc", direct: "http://83.45.12.9:47831/r/abc" }, bundle: { downloads: 0 }, transfers: [] };
          case "StartQR": setTimeout(() => fire("qr", { ...qrNow }), 1200); return;
          case "QRSendText": qrNow.texts = [{ id: "p" + ++nText, text: a[0], url: "", fromPC: true, seen: false }, ...qrNow.texts]; fire("qr", { ...qrNow }); return;
          case "QRText": return (qrNow.texts.find((t) => t.id === a[0]) || {}).text || "";
          case "MenuActions": { const ids = orden.length ? orden : fabrica.map((x) => x.id); return { actions: ids.map((id) => ({ ...fabrica.find((x) => x.id === id), off: fuera.includes(id) })), changed: orden.length + fuera.length > 0 }; }
          case "SetMenuActions": if (a[1].length === fabrica.length) throw new Error("Deja al menos una. Para quitarlas todas, pulsa «Quitar» en el inicio"); orden = a[0].join() === fabrica.map((x) => x.id).join() ? [] : a[0]; fuera = a[1]; return;
          case "PickFiles": return ["C:\\Users\\Ana\\Vídeos\\Vacaciones playa 2026.mp4"];
          case "PickFolder": return "C:\\Users\\Ana\\Descargas";
          case "PasteInto": return a[0] + "\\Captura 2026-08-14 18.30.png";
          case "RenameInfo": return { name: "Vacaciones playa", undo: 0, undoAt: 0, sample: "" };
          case "RenamePlan": { const rows = plan(a[0]); return { rows, changes: rows.filter((x) => !x.err && x.to !== x.from).length, bad: rows.filter((x) => x.err).length }; }
          case "RenameRun": { const rows = plan(a[0]); antes = nombres; nombres = rows.map((x) => x.to); return { done: rows.filter((x) => x.to !== x.from).length, failed: [], first: "C:\\Users\\Ana\\Vídeos\\" + nombres[0] }; }
          case "RenameUndo": { const n = nombres.length; nombres = antes; return n; }
          case "ReadText": await wait(500); return { text: "FACTURA 2026/0412\n\nTaller Hermanos Ruiz\nCambio de aceite y filtro     48,50 €\nRevisión de frenos            35,00 €\n\nTotal                         83,50 €", pages: 1, empty: 0, failed: [], langs: [{ tag: "es-ES", name: "Español (España)" }, { tag: "en-US", name: "Inglés (Estados Unidos)" }], lang: a[0] || "es-ES" };
          case "SaveText": return files[0].path.replace(/\.\w+$/, ".txt");
          case "CheckFolder": return a[0].trim() === "Fotos" ? { name: "Fotos", exists: true, free: "Fotos (2)" } : { name: a[0].trim().replace(/[\\/:*?"<>|]/g, "_") || "Nueva carpeta", exists: false, free: "" };
          case "LockUnlock": await wait(300); return { ok: true, message: "Archivo soltado; el programa sigue abierto" };
          case "QRState": return { cfStatus: "starting", dirStatus: "searching" };
          case "StartSafe": setTimeout(() => fire("safe", { step: "signature", evidence: { signature: { status: "valid", summary: "Firmado por Valve Corp.", issuer: "DigiCert" }, origin: { marked: true, site: "steampowered.com", summary: "Descargado de steampowered.com", host: "https://cdn.akamai.steamstatic.com/client/installer/SteamSetup.exe" } }, verdict: { level: "unknown", title: "Comprobando…", summary: "" } }), 300);
            setTimeout(() => fire("safe", { step: "done", evidence: { hashes: { sha256: "a3f1c0ffee7b2d4e9a8c6b5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f", sha1: "0123456789abcdef0123456789abcdef01234567", md5: "0123456789abcdef0123456789abcdef" }, signature: { status: "valid", summary: "Firmado por Valve Corp.", issuer: "DigiCert" }, defender: { available: true, clean: true, summary: "Microsoft Defender no ha encontrado nada" }, origin: { marked: true, site: "steampowered.com", summary: "Descargado de steampowered.com", referrer: "https://store.steampowered.com/about/", host: "https://cdn.akamai.steamstatic.com/client/installer/SteamSetup.exe" }, known: { known: false, summary: "No aparece en la base de archivos conocidos" } }, verdict: { level: "clean", title: "Parece seguro", summary: "Firmado por Valve Corp.", why: ["Se descargó de steampowered.com ayer.", "Microsoft Defender no encuentra nada."] } }), 1300);
            return;
          case "GetOrigin": return { marked: true, zoneId: 3, zone: "Internet", site: "steampowered.com", referrer: "https://store.steampowered.com/about/", host: "https://cdn.akamai.steamstatic.com/client/installer/SteamSetup.exe", created: "2026-10-21T18:42:00Z", summary: "Descargado de steampowered.com" };
          case "LockScan": await wait(400); return { eject: true, procs: [{ pid: 4120, name: "Microsoft Word", exe: "WINWORD.EXE", kind: "app", canClose: true, canUnlock: true, files: [files[0] ? files[0].path : ""] }, { pid: 880, name: "Explorador de Windows", exe: "explorer.exe", kind: "explorer", canClose: true, files: ["a", "b"] }] };
          case "LockRelease": await wait(600); return a[0] === 4120 && !a[1] ? { ok: false, status: "unsaved", canForce: true, message: "Puede tener cambios sin guardar" } : { ok: true, message: "Liberado" };
          case "SuggestFolderNames": return ["Vacaciones playa", "Vacaciones playa 2026", "Fotos agosto 2026", "Fotos"];
          case "MakeFolder": return { folder: "C:\\x\\" + a[0], moved: files.map((f) => f.path), from: [], failed: [] };
          case "SetJob": { const fs = (a[1] || []).map((p) => files.find((f) => f.path === p) || { ...mk(baseName(p), /\.mp4$/.test(p) ? "video" : /\.\w+$/.test(p) ? "image" : "folder", 47185920), path: p, isDir: !/\.\w+$/.test(p) }); if (fs.length) { files.splice(0, files.length, ...fs); nombres = fs.map((f) => f.name); } Object.assign(job, { action: a[0], files: fs, total: fs.reduce((n, f) => n + (f.size || 0), 0), gen: job.gen + 1 }); return { ...job }; }
          default: return null;
        }
      },
    });
  }
})();
