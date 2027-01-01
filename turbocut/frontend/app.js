(() => {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
  const nf2 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
  const dtf = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" });
  const dtfLong = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const count = (n) => nf0.format(n || 0);

  function fmtBytes(n) {
    if (!isFinite(n) || n <= 0) return "0 B";
    const u = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= (i ? 1023.5 : 1024) && i < u.length - 1) { n /= 1024; i++; } // 1023,9 GB ya es 1 TB
    const f = i === 0 ? nf0 : (n >= 100 ? nf0 : (i >= 3 && n < 10 ? nf2 : nf1));
    return f.format(n) + " " + u[i];
  }
  function splitBytes(n) { const s = fmtBytes(n); const k = s.lastIndexOf(" "); return [s.slice(0, k), s.slice(k + 1)]; }
  function pct(a, b) {
    if (!b || a <= 0) return "0 %";
    const p = a / b * 100;
    if (p < 0.1) return "<0,1 %";
    return (p >= 10 ? nf0 : nf1).format(p) + " %";
  }
  const fmtDate = (u) => u ? dtf.format(new Date(u * 1000)) : "—";
  function ago(unix) {
    const s = Math.max(0, Date.now() / 1000 - unix);
    if (s < 90) return "hace un momento";
    if (s < 3600) return "hace " + Math.round(s / 60) + " min";
    if (s < 86400) return "hace " + Math.round(s / 3600) + " h";
    const d = Math.round(s / 86400);
    return d === 1 ? "ayer" : "hace " + d + " días";
  }
  /** La fecha en palabras, para lo que lleva mucho sin cambiar: «hace 3 años». */
  function agoLong(u) {
    if (!u) return "—";
    const d = Math.max(0, (Date.now() / 1000 - u) / 86400);
    if (d < 1) return "hoy";
    if (d < 2) return "ayer";
    if (d < 31) return "hace " + Math.floor(d) + " días";
    const m = Math.floor(d / 30.44), y = Math.floor(d / 365.25);
    if (y < 1) return m <= 1 ? "hace un mes" : "hace " + m + " meses";
    return y === 1 ? "hace un año" : "hace " + y + " años";
  }
  const baseName = (p) => p.replace(/\\$/, "").split("\\").pop();
  const parentPath = (p) => p.slice(0, Math.max(0, p.lastIndexOf("\\")));
  const some = (n, one, many) => (n === 1 ? "1 " + one : count(n) + " " + many);
  function fmtDur(s) {
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : s + " s";
  }
  function fmtSecs(s) {
    if (s < 1) return nf2.format(Math.max(0.01, s)) + " s";
    if (s < 60) return nf1.format(s) + " s";
    return Math.floor(s / 60) + " min " + Math.round(s % 60) + " s";
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const store = {
    get(k, d) { try { const v = localStorage.getItem("tc:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("tc:" + k, JSON.stringify(v)); } catch { } },
  };

  // ---------- iconos ----------
  const P = {
    folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 7.5h4M3 12h18M3 16.5h4M17 7.5h4M17 16.5h4"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    game: '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59l-.7 6.94A3 3 0 0 0 5 19c1 0 1.5-.5 2-1l1.4-1.4A2 2 0 0 1 9.8 16h4.4a2 2 0 0 1 1.4.6L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3.47l-.7-6.94A4 4 0 0 0 17.32 5z"/>',
    archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
    app: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
    code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
    brain: '<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M12 5v13"/>',
    cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    reveal: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    enter: '<path d="M5 12h14M12 5l7 7-7 7"/>',
    play: '<path d="m6 3 14 9-14 9V3z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
    chev: '<path d="m9 18 6-6-6-6"/>',
    chevd: '<path d="m6 9 6 6 6-6"/>',
    down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
    up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    drive: '<path d="M22 12H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><path d="M6 16h.01M10 16h.01"/>',
    usb: '<circle cx="10" cy="7" r="1"/><circle cx="4" cy="20" r="1"/><path d="M4.7 19.3 19 5M21 3l-3 1 2 2ZM9.26 7.68 5 12l2 5M10 14l5 2 3.5-3.5M18 12l1-1 1 1-1 1Z"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    gpu: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="9" cy="12" r="2.5"/><circle cx="16" cy="12" r="2.5"/>',
    apps: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    bug: '<path d="M8 2l1.88 1.88M14.12 3.88 16 2M9 7.13v-1a3 3 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6M12 20v-9M6.53 9C4.6 8.8 3 7.1 3 5M6 13H2M3 21c0-2.1 1.7-3.9 3.8-4M21 5c0 2.1-1.6 3.8-3.5 4M22 13h-4M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
    update: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    box: '<path d="m7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    memory: '<path d="M6 19v-3M10 19v-3M14 19v-3M18 19v-3M8 11V9M16 11V9M12 11V9M2 15h20M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v1.1a2 2 0 0 0 0 3.84V17a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5.06a2 2 0 0 0 0-3.84Z"/>',
    temp: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    broom: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72M14 7l3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9"/>',
    tup: '<path d="M22 7 13.5 15.5 8.5 10.5 2 17M16 7h6v6"/>',
    tdown: '<path d="M22 17 13.5 8.5 8.5 13.5 2 7M16 17h6v-6"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12h.01"/>',
    help: '<path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    zip: '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3M8 8l3 3M16 8l-3 3M8 16l3-3M16 16l-3-3"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  };
  const ic = (n) => `<svg viewBox="0 0 24 24">${P[n] || P.file}</svg>`;
  const catIcons = ["file", "film", "image", "music", "game", "archive", "app", "doc", "code", "brain", "cog"];

  // ---------- puente con Go ----------
  const hasGo = !!(window.go && window.go.main && window.go.main.App);
  const api = hasGo ? window.go.main.App : new Proxy({}, { get: () => () => Promise.reject("Abre TurboCUT.exe para usarlo") });
  const rt = window.runtime || { EventsOn() { }, WindowMinimise() { }, WindowToggleMaximise() { }, Quit() { } };

  // ---------- estado ----------
  const S = {
    info: null, cats: [], scan: null,
    cur: null, curPath: "", hist: [], fwd: [],
    undo: null, // lo último que se puede devolver de la papelera
    listing: null, tab: "explorar", search: "",
    sel: new Map(), focus: null,
    types: null, typeMode: "cat", hlCat: -1,
    bigCat: -1, bigExt: "", bigDays: 0, cands: null, cleanSel: new Set(), cleanInit: false, openCards: new Set(), growth: null,
    scanning: false,
    showMap: store.get("map", false),
    turboCard: store.get("turboCard", true), // la tarjeta amarilla, hasta que se cierra
  };
  /** El gris de cada categoría. Con otro aspecto se reparte entre su gris más marcado y el más flojo. */
  const catColor = (k) => {
    const c = (S.cats[k] || S.cats[0] || { color: "#373d48" }).color, a = tinta("--g1"), z = tinta("--g6");
    if (a === "#eef0f3" && z === "#434a57") return c;
    const n = (h, i) => parseInt(h.slice(i, i + 2), 16), t = (n(c, 1) - 0x37) / (0xf4 - 0x37);
    return "#" + [1, 3, 5].map((i) => Math.round(n(z, i) + (n(a, i) - n(z, i)) * t).toString(16).padStart(2, "0")).join("");
  };
  const catLabel = (k) => (S.cats[k] || { label: "Otros" }).label;

  // ---------- vistas ----------
  function show(view) {
    for (const v of ["home", "scan", "results"]) $("#v-" + v).classList.toggle("on", v === view);
    S.view = view;
    renderPills();
    if (view === "results") requestAnimationFrame(() => { resizeTreemap(true); });
  }

  function renderPills() {
    const el = $("#pills");
    const admin = S.info && S.info.admin;
    const parts = [];
    const res = S.view === "results" && S.scan;
    if (res) parts.push(`<span class="pill path" title="${esc(S.scan.root)}">${ic(S.scan.isDrive ? "drive" : "folder")}<b>${esc(rootName())}</b></span>`);
    // Con la tarjeta amarilla cerrada, el modo turbo se activa desde aquí; las dos a la vez, no.
    if (S.info && !admin && !S.turboCard && (res || S.view === "home")) parts.push(`<button class="pill turbo clickable" id="pill-mode" title="Vuelve a abrir TurboCUT como administrador: analiza varias veces más rápido y sin carpetas sin acceso">${ic("bolt")}<b>Activar modo turbo</b></button>`);
    else if (res ? S.scan.mode === "mft" : admin) parts.push(`<span class="pill turbo">${ic("bolt")}<b>Modo turbo</b></span>`);
    else if (res) parts.push(`<span class="pill" title="${admin ? "El modo turbo solo sirve para unidades NTFS de este ordenador" : ""}">Modo normal</span>`);
    el.innerHTML = parts.join("");
    const pm = $("#pill-mode");
    if (pm) pm.addEventListener("click", restartAdmin);
  }
  const rootName = () => (S.scan.isDrive ? "Disco " + S.scan.root.slice(0, 2) : baseName(S.scan.root));
  function closeTurboCard() {
    S.turboCard = false;
    store.set("turboCard", false);
    renderPills();
    renderHome();
    renderDisk();
  }

  // ---------- inicio ----------
  async function renderHome() {
    const info = S.info;
    if (!info) return; // aún no han llegado los datos: al llegar se dibuja
    const drives = info.drives || [];
    $("#drives").innerHTML = drives.map((d, i) => {
      const used = d.total - d.free;
      const p = d.total ? used / d.total : 0;
      const name = d.path.replace(/\\$/, "");
      const kind = d.kind === "usb" ? "Extraíble" : d.kind === "red" ? "Unidad de red" : "Disco local";
      return `<button class="drive" data-path="${esc(d.path)}" style="animation-delay:${i * 0.05}s">
        <div class="drive-top">
          <div class="tile">${ic(d.kind === "red" ? "globe" : d.kind === "usb" ? "usb" : "drive")}</div>
          <div><div class="drive-name">${esc(name)}${d.label ? `<small>${esc(d.label)}</small>` : ""}</div>
          <div class="drive-sub">${esc(kind)}${d.fs ? " · " + esc(d.fs) : ""}${d.fs === "NTFS" && d.kind !== "red" ? (info.admin ? " · ⚡ turbo" : "") : ""}</div></div>
          <span class="drive-go">${ic("enter")}</span>
        </div>
        <div class="usage${p > 0.9 ? " full" : ""}"><i style="width:${(p * 100).toFixed(1)}%"></i></div>
        <div class="drive-foot"><span><b>${fmtBytes(d.free)}</b> libres</span><span>${fmtBytes(used)} de ${fmtBytes(d.total)}</span></div>
      </button>`;
    }).join("");
    $$("#drives .drive").forEach((b) => b.addEventListener("click", () => startScan(b.dataset.path)));
    $("#back-results").hidden = !S.scan;
    const tc = $("#turbo-card");
    tc.hidden = !info.admin && !S.turboCard;
    if (info.admin) {
      tc.className = "turbo-card on";
      tc.innerHTML = `<div class="tile">${ic("bolt")}</div><div class="txt"><b>Modo turbo activo</b><p>TurboCUT lee directamente el índice del disco: un disco entero en segundos y sin carpetas sin acceso.</p></div>`;
    } else {
      tc.className = "turbo-card";
      tc.innerHTML = `<div class="tile">${ic("bolt")}</div><div class="txt"><b>Modo turbo</b><p>Con permiso de administrador TurboCUT lee el índice del disco en vez de abrir carpeta por carpeta: va varias veces más rápido y ve también las carpetas protegidas.</p></div>
        <button class="btn amber" id="turbo-go">${ic("bolt")}Activar modo turbo</button><button class="ibtn" id="turbo-no" title="No volver a enseñar esto">${ic("x")}</button>`;
      $("#turbo-go").addEventListener("click", () => restartAdmin());
      $("#turbo-no").addEventListener("click", closeTurboCard);
    }
  }

  async function restartAdmin() {
    try { await api.RestartAdmin(S.scan ? S.scan.root : ""); }
    catch (e) { toast(String(e), "error"); }
  }

  // ---------- escaneo ----------
  async function startScan(path) {
    if (S.scanning) return;
    hideCtx();
    $$(".modal").forEach((m) => { if (!m.hidden) closeModal(m); });
    $("#scan-title").textContent = "Analizando " + path;
    $("#scan-mode").textContent = "Preparando…";
    $("#scan-mode").className = "chip";
    for (const k of ["files", "dirs"]) $("#sc-" + k).textContent = "0";
    $("#sc-bytes").textContent = "0 B";
    $("#sc-time").textContent = "0 s";
    $("#scan-cur").textContent = " ";
    $("#scan-bar").classList.remove("det");
    $("#scan-bar i").style.width = "";
    show("scan");
    S.scanning = true;
    try { await api.Scan(path); }
    catch (e) { S.scanning = false; toast(String(e), "error"); show(S.scan ? "results" : "home"); }
  }

  function onProgress(p) {
    if (!S.scanning) return;
    const mft = p.mode === "mft";
    const m = $("#scan-mode");
    m.className = "chip" + (mft ? " turbo" : "");
    m.innerHTML = mft ? ic("bolt") + "Modo turbo · leyendo el índice" : "Modo normal · recorriendo carpetas";
    const bar = $("#scan-bar");
    if (mft && p.total > 0) {
      bar.classList.add("det");
      $("#scan-bar i").style.width = Math.min(100, p.done / p.total * 100).toFixed(1) + "%";
      $("#sc-files").textContent = count(p.done);
      $("#sc-files").nextElementSibling.textContent = "registros leídos";
      $("#sc-dirs").textContent = Math.round(p.done / p.total * 100) + " %";
      $("#sc-dirs").nextElementSibling.textContent = "del índice";
      $("#sc-bytes").textContent = p.files ? fmtBytes(p.bytes) : "…";
      $("#scan-cur").textContent = "Leyendo el índice del disco de un tirón";
    } else {
      bar.classList.remove("det");
      $("#sc-files").textContent = count(p.files);
      $("#sc-files").nextElementSibling.textContent = "archivos";
      $("#sc-dirs").textContent = count(p.dirs);
      $("#sc-dirs").nextElementSibling.textContent = "carpetas";
      $("#sc-bytes").textContent = fmtBytes(p.bytes);
      if (p.cur) $("#scan-cur").textContent = p.cur;
    }
    $("#sc-time").textContent = fmtSecs(p.seconds);
  }

  async function onScanned(info) {
    if (!S.info) { S.early = info; return; } // la ventana aún está arrancando: se enseña al acabar
    S.scanning = false;
    S.scan = info;
    S.hist = []; S.fwd = [];
    S.sel.clear();
    PROG.list = null;
    S.cands = null; S.growth = null; S.cleanSel.clear(); S.cleanInit = false; S.openCards.clear();
    S.bigCat = -1; S.bigExt = ""; S.bigDays = 0; S.hlCat = -1;
    DUP.state = "idle"; DUP.res = null; $("#dupe-badge").textContent = "";
    $("#q").value = ""; FIND.last = null; $("#f-stat").textContent = "";
    S.tab = "explorar";
    setTab("explorar", true);
    if (info.note) toast(info.note, "error");
    show("results");
    renderDisk();
    syncUndo().then(renderDisk);
    await go(info.rootId, { push: false });
    loadCleanupSummary();
    // Que el primer clic derecho ya sepa qué programas hay, y la barra de lo marcado, si hay otro disco.
    api.MenuFor([]).then((m) => { $("#sel-move").hidden = !m.disks; }, () => { });
  }

  function onScanFail(e) {
    if (!S.info) return;
    S.scanning = false;
    if (e && e.error) toast("No se pudo analizar: " + e.error, "error");
    show(S.scan ? "results" : "home");
    if (!S.scan) refreshHome();
  }

  async function refreshHome() {
    try { S.info.drives = await api.Drives(); } catch { }
    renderHome();
  }

  // ---------- navegación ----------
  /** Lo de una carpeta en el orden de la lista. Go manda lo que más ocupa; si hay tanto que no va
   *  todo de una vez, se le pide ya ordenado, para que lo primero sea de verdad lo primero. */
  async function listing(id, want = 0) {
    const m = mainList.state, up = m.dir > 0;
    const own = m.sort !== "size" || up;
    let L = await api.Listing(id);
    if (!L.more) return L;
    if (own) L = await api.ListingBy(id, m.sort, m.sort === "name" ? !up : up, 0);
    while (L.more && L.items.length < want) {
      const n = await api.ListingBy(id, m.sort, m.sort === "name" ? !up : up, L.items.length);
      L.items.push(...n.items); L.more = n.more; L.moreSize = n.moreSize;
    }
    L.sorted = true;
    return L;
  }
  async function go(id, opt = {}) {
    const { push = true, focus = null, keep = false } = opt;
    if (push && S.cur != null && S.cur !== id) { S.hist.push({ id: S.cur, path: S.curPath }); S.fwd = []; }
    // Manda lo último que se ha pulsado: lo que llegue tarde de otra carpeta ya no se enseña.
    const was = S.curPath, turn = keep ? go.turn : (go.turn = (go.turn || 0) + 1);
    const late = () => turn !== go.turn || keep && S.curPath !== was;
    let L;
    try { L = await listing(id, keep ? mainList.state.items.length : 0); }
    catch (e) {
      // el elemento ya no existe (se borró o se volvió a leer): se busca por ruta
      const target = opt.path || S.curPath;
      if (target) {
        try { const nid = await api.Locate(target); if (late()) return; if (nid !== id && nid >= 0) return go(nid, { ...opt, push: false, keep: false }); } catch { }
      }
      toast(String(e), "error");
      return;
    }
    if (late()) return;
    S.cur = id;
    S.curPath = L.path;
    S.listing = L;
    S.focus = focus;
    renderCrumbs();
    mainList.set(L.items, { total: L.node.size, more: L.more, moreSize: L.moreSize, sorted: L.sorted, paths: false, focus, keep });
    loadTreemap();
    loadTypes();
    if (S.tab === "grandes") loadBig(keep);
    if (S.tab === "buscar" && FIND.scope === "here") runFind(keep);
    if (S.tab === "duplicados" && DUP.state !== "done") renderDupes(); // el botón dice en qué carpeta va a buscar
    $("#nav-back").disabled = S.hist.length === 0;
    $("#nav-fwd").disabled = S.fwd.length === 0;
    $("#nav-up").disabled = L.crumbs.length <= 1;
    if (!keep) giveKeys();
  }
  const listOf = (tab) => ({ explorar: mainList, grandes: bigList, buscar: foundList })[tab];
  /** Las flechas mandan en la lista en cuanto se ve, sin tener que pinchar antes en ella. */
  function giveKeys() {
    const l = listOf(S.tab), at = document.activeElement;
    if (S.view === "results" && l && !openedModal() && $("#ctx").hidden && !(at && at.matches("input, select"))) l.box.focus({ preventScroll: true });
  }
  /** Estas pestañas no son de una carpeta: la ruta, «Subir» y «Atrás» llevan a «Carpetas». */
  const noFolder = () => ["duplicados", "limpieza", "programas", "crecido"].includes(S.tab);
  function toFolders() { if (noFolder()) setTab("explorar"); }

  function goUp() {
    const c = S.listing && S.listing.crumbs;
    if (!c || c.length < 2) return;
    toFolders();
    go(c[c.length - 2].id, { focus: S.cur });
  }
  /** Al volver se señala la carpeta de la que se viene, si está ahí. */
  function goHist(from, to) {
    const h = from.pop();
    if (!h) return;
    to.push({ id: S.cur, path: S.curPath });
    toFolders();
    const c = S.listing.crumbs, i = c.findIndex((x) => x.id === h.id);
    go(h.id, { push: false, path: h.path, focus: i >= 0 && c[i + 1] ? c[i + 1].id : null });
  }
  const goBack = () => goHist(S.hist, S.fwd);
  const goFwd = () => goHist(S.fwd, S.hist);

  function renderCrumbs() {
    if (!S.listing) return;
    const c = S.listing.crumbs;
    // la ruta entera: si no cabe, se estrechan las carpetas del medio (nunca se ocultan)
    let html = "";
    c.forEach((x, i) => {
      if (i > 0) html += `<span class="crumb-sep">${ic("chev")}</span>`;
      const last = i === c.length - 1;
      const name = i === 0 ? x.name.replace(/\\$/, "") : x.name;
      // la última es donde ya se está: solo es un botón si lleva a «Carpetas»
      const tag = last && !noFolder() ? "span" : "button";
      html += `<${tag} class="crumb${last ? " last" : ""}${i === 0 ? " root" + (name.length > 14 ? " deep" : "") : ""}" data-id="${x.id}" title="${esc(x.name)}">${esc(name)}</${tag}>`;
    });
    $("#crumbs").innerHTML = html;
    $("#crumbs").title = S.curPath;
    $("#copy-path").title = "Copiar la ruta: " + S.curPath;
    $$("#crumbs button").forEach((b) => b.addEventListener("click", () => {
      toFolders();
      if (!b.matches(".last")) go(+b.dataset.id);
    }));
  }
  $("#copy-path").addEventListener("click", async (e) => {
      const b = e.currentTarget;
      try {
        await api.CopyPath(S.cur);
        b.classList.add("done"); b.innerHTML = ic("check");
        setTimeout(() => { b.classList.remove("done"); b.innerHTML = ic("copy"); }, 1400);
        toast("Ruta copiada");
      } catch (er) { toast(String(er), "error"); }
  });

  // ---------- lista virtual ----------
  const ROW = 40;
  function makeList(box, opt) {
    box.tabIndex = 0;
    box.innerHTML = `<div class="lhead"></div><div class="lscroll"><div class="lspace"></div></div>`;
    const head = $(".lhead", box), scroller = $(".lscroll", box), space = $(".lspace", box);
    const L = { items: [], sorted: false, total: 0, max: 0, more: 0, moreSize: 0, paths: false, sort: opt.sort || "size", dir: -1, focus: -1, anchor: -1, added: new Set(), empty: opt.empty, onDir: opt.onDir, clicked: null };

    // Mayús+clic o Mayús+flechas: marca desde el último elemento tocado hasta este.
    // Lo que añadió el rango anterior se quita antes, así el rango se puede encoger.
    function selRange(a, b, on) {
      for (const id of L.added) S.sel.delete(id);
      L.added = new Set();
      const lo = Math.max(0, Math.min(a, b)), hi = Math.min(L.items.length - 1, Math.max(a, b));
      for (let j = lo; j <= hi; j++) {
        const it = L.items[j];
        if (!on) S.sel.delete(it.id);
        else if (!S.sel.has(it.id)) { S.sel.set(it.id, selItem(it, L)); L.added.add(it.id); }
      }
      renderSelbar();
    }
    function anchorAt(i) { L.anchor = i; L.added = new Set(); }
    function toggleAll() {
      const all = L.items.length && L.items.every((it) => S.sel.has(it.id));
      for (const it of L.items) { if (all) S.sel.delete(it.id); else if (!S.sel.has(it.id)) S.sel.set(it.id, selItem(it, L)); }
      if (!all && L.more) toast(`Marcados los ${count(L.items.length)} que se ven. Para los demás, pulsa antes «Ver más».`);
      L.added = new Set();
      renderSelbar();
      render();
    }
    function updHead() {
      const hk = $(".hk", head);
      if (!hk) return;
      let k = 0;
      for (const it of L.items) if (S.sel.has(it.id)) k++;
      hk.classList.toggle("on", k > 0 && k === L.items.length);
      hk.classList.toggle("some", k > 0 && k < L.items.length);
      hk.style.visibility = L.items.length ? "" : "hidden";
    }

    function sortItems() {
      const k = L.sort, d = L.dir;
      const f = {
        size: (a, b) => (a.size - b.size) * d || a.name.localeCompare(b.name, "es"),
        name: (a, b) => a.name.localeCompare(b.name, "es", { numeric: true }) * d,
        files: (a, b) => ((a.dir ? a.files : 0) - (b.dir ? b.files : 0)) * d || (a.size - b.size) * -1,
        mtime: (a, b) => (a.mtime - b.mtime) * d,
      }[k];
      L.items.sort(f);
    }
    function renderHead() {
      const col = (k, label, cls = "") => `<span class="${cls}${L.sort === k ? " on" : ""}" data-k="${k}" role="button" tabindex="0" title="Ordenar por ${label.toLowerCase()}">${label}${L.sort === k ? ic(L.dir < 0 ? "down" : "up") : ""}</span>`;
      head.innerHTML = `<span class="ckz" data-all title="Marcar todo (Ctrl+A)"><span class="ck hk">${ic("check")}</span></span><span></span>${col("name", L.paths ? "Nombre y ubicación" : "Nombre")}${col("size", "Tamaño", "")}<span class="r"></span>` +
        (L.paths ? "" : col("files", "Archivos", "r")) + col("mtime", "Modificado", "r") + `<span></span>`;
      $$("span[data-k]", head).forEach((s) => s.addEventListener("click", () => {
        const k = s.dataset.k;
        if (opt.onSort && k !== "files") { opt.onSort(k); return; }
        if (L.sort === k) L.dir = -L.dir; else { L.sort = k; L.dir = k === "name" ? 1 : -1; }
        const fid = L.items[L.focus] ? L.items[L.focus].id : null, keys = head.contains(document.activeElement);
        if (L.more && opt.onMore) { go(S.cur, { push: false }); return; } // hay más de lo que se ve: lo ordena todo Go
        sortItems(); renderHead();
        if (keys) $(`[data-k="${k}"]`, head).focus();
        L.focus = fid == null ? -1 : L.items.findIndex((x) => x.id === fid);
        render();
      }));
      $("[data-all]", head).addEventListener("click", toggleAll);
      updHead();
    }
    function rowHTML(it, i) {
      const selected = S.sel.has(it.id);
      const bw = L.max > 0 ? Math.max(0.4, it.size / L.max * 100) : 0;
      let tags = "";
      if (it.flags & 8) tags += `<span class="tag">enlace</span>`;
      if (it.flags & 2) tags += `<span class="tag lock">sin acceso</span>`;
      if (it.flags & 64) tags += `<span class="tag cloud">en la nube</span>`;
      if (it.flags & 128) tags += `<span class="tag" title="Otro nombre de un archivo que ya cuenta en otra carpeta: no ocupa más espacio">enlace duro</span>`;
      let delta = "";
      if (it.new) delta = ` <span class="dl new">nueva</span>`;
      else if (it.delta) delta = ` <span class="dl ${it.delta > 0 ? "up" : "down"}">${it.delta > 0 ? "▲" : "▼"} ${fmtBytes(Math.abs(it.delta))}</span>`;
      const icon = it.dir ? `<div class="ic dir">${ic("folder")}</div>` : `<div class="ic file" style="--cc:${catColor(it.cat)}">${ic(catIcons[it.cat] || "file")}</div>`;
      const sub = L.paths ? `<span class="p">${esc(it.path || "(aquí)")}</span>` : "";
      return `<div class="row-i${it.dir ? " dirrow" : ""}${selected ? " sel" : ""}${i === L.focus ? " focus" : ""}" data-i="${i}" style="top:${i * ROW}px">
        <span class="ckz" data-ck title="Marcar (Mayús+clic: marcar un rango)"><span class="ck">${ic("check")}</span></span>${icon}
        <div class="nm"><span class="t">${esc(it.name)}${it.know ? `<button class="know" data-know="${it.know}" tabindex="-1" title="¿Qué es esto?">?</button>` : ""}${tags}${delta}</span>${sub}</div>
        <div class="bar"><div class="b"><i style="width:${bw.toFixed(2)}%"></i></div><span class="pc">${pct(it.size, L.total)}</span></div>
        <span class="sz r">${fmtBytes(it.size)}</span>
        ${L.paths ? "" : `<span class="num r">${it.dir ? count(it.files) : ""}</span>`}
        <span class="num r"${opt.words ? ` title="${fmtDate(it.mtime)}"` : ""}>${opt.words ? agoLong(it.mtime) : fmtDate(it.mtime)}</span>
        <button class="ibtn danger act" data-del title="Borrar">${ic("trash")}</button>
      </div>`;
    }
    let raf = 0;
    function render() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const n = L.items.length;
        const h = scroller.clientHeight || 400;
        const top = scroller.scrollTop;
        const a = Math.max(0, Math.floor(top / ROW) - 6), b = Math.min(n, Math.ceil((top + h) / ROW) + 6);
        let html = "";
        for (let i = a; i < b; i++) html += rowHTML(L.items[i], i);
        if (L.more && b === n) html += `<button class="more-row" data-more style="top:${n * ROW}px">Ver más<span>${L.more === 1 ? "queda 1" : "quedan " + count(L.more)} (${fmtBytes(L.moreSize)})</span></button>`;
        if (!n) html = `<div class="empty">${L.empty ? L.empty() : `${ic("folder")}<b>Carpeta vacía</b>`}</div>`;
        space.style.height = n ? (n + (L.more ? 1 : 0)) * ROW + "px" : "100%";
        space.innerHTML = html;
        updHead();
      });
    }
    scroller.addEventListener("scroll", render, { passive: true });
    new ResizeObserver(render).observe(scroller);

    function rowOf(e) { const r = e.target.closest(".row-i"); return r ? +r.dataset.i : -1; }
    function setFocus(i, scroll = true) {
      if (i < 0 || i >= L.items.length) return;
      L.focus = i;
      if (scroll) {
        const y = i * ROW, h = scroller.clientHeight;
        if (y < scroller.scrollTop) scroller.scrollTop = y;
        else if (y + ROW > scroller.scrollTop + h) scroller.scrollTop = y + ROW - h;
      }
      render();
      syncView();
      if (opt.onFocus) opt.onFocus(L.items[i]);
    }
    /** La tanda siguiente de una carpeta con miles de cosas. */
    async function loadMore() {
      if (!L.more || !opt.onMore || L.loading) return;
      L.loading = true;
      try {
        const id = S.cur, n = L.items.length, r = await opt.onMore(id, n);
        if (id !== S.cur || L.items.length !== n) return;
        L.items.push(...r.items); L.more = r.more; L.moreSize = r.moreSize;
        setFocus(n);
        box.focus({ preventScroll: true });
      } catch (e) { toast(String(e), "error"); }
      finally { L.loading = false; }
    }
    space.addEventListener("click", (e) => {
      if (e.target.closest("[data-more]")) { loadMore(); return; }
      const i = rowOf(e);
      if (i < 0) return;
      const it = L.items[i];
      const kn = e.target.closest("[data-know]");
      if (kn) { setFocus(i, false); whatIs(kn.dataset.know, selItem(it, L)); return; }
      if (e.target.closest("[data-del]")) { setFocus(i, false); askDelete([selItem(it, L)]); return; }
      const onCk = e.target.closest("[data-ck]");
      // El segundo clic de un doble clic en una carpeta cae sobre lo que hay dentro de ella,
      // que ya se está enseñando: ni entra en otra ni abre nada.
      if (e.detail > 1 && !onCk && !e.shiftKey && !e.ctrlKey && (it.dir || L.clicked !== it.id)) return;
      L.clicked = it.id;
      if (e.shiftKey) {
        // en la casilla manda lo que le pase a esa (marcar o desmarcar); en la fila, siempre marca
        if (L.anchor < 0 || L.anchor >= L.items.length) L.anchor = L.focus >= 0 ? L.focus : i;
        selRange(L.anchor, i, onCk ? !S.sel.has(it.id) : true);
        setFocus(i, false); box.focus(); return;
      }
      if (onCk || e.ctrlKey) { toggleSel(it, L); anchorAt(i); setFocus(i, false); box.focus(); return; }
      anchorAt(i);
      if (it.dir) { openItem(it, L); return; }
      setFocus(i, false);
      box.focus();
    });
    /** El menú de lo señalado, pedido con el teclado. */
    function keyCtx() {
      const it = L.items[L.focus], r = it && $(`.row-i[data-i="${L.focus}"]`, space);
      if (!r || !$("#ctx").hidden) return;
      const b = r.getBoundingClientRect();
      showCtx(b.left + 90, b.bottom - 6, selItem(it, L), L);
    }
    space.addEventListener("mousedown", (e) => { if (e.shiftKey) e.preventDefault(); });
    space.addEventListener("dblclick", (e) => {
      const i = rowOf(e);
      if (i < 0 || e.shiftKey || e.ctrlKey || e.target.closest("[data-ck],[data-del],[data-know]") || L.items[i].dir || L.clicked !== L.items[i].id) return;
      openItem(L.items[i], L);
    });
    box.addEventListener("contextmenu", (e) => {
      if (e.target.closest(".lhead")) return;
      e.preventDefault();
      const i = rowOf(e);
      if (i < 0) { if (e.target === box) keyCtx(); else if (L.items.length) showCtx(e.clientX, e.clientY, null, L); return; }
      setFocus(i, false);
      showCtx(e.clientX, e.clientY, selItem(L.items[i], L), L);
    });
    box.addEventListener("keydown", (e) => {
      const n = L.items.length;
      if (!n || e.target.closest("[data-more], .lhead")) return;
      const page = Math.max(1, Math.floor(scroller.clientHeight / ROW) - 1);
      const k = e.key;
      const j = { ArrowDown: Math.min(n - 1, L.focus + 1), ArrowUp: Math.max(0, L.focus - 1), PageDown: Math.min(n - 1, L.focus + page), PageUp: Math.max(0, L.focus - page), Home: 0, End: n - 1 }[k];
      if (k === "ContextMenu" || k === "F10" && e.shiftKey) keyCtx();
      else if (k === "ArrowDown" && L.focus === n - 1 && L.more && !e.shiftKey) loadMore();
      else if (j != null && !e.altKey) {
        if (e.shiftKey) {
          if (L.anchor < 0 || L.anchor >= n) L.anchor = L.focus >= 0 ? L.focus : j;
          selRange(L.anchor, j, true);
        } else anchorAt(j);
        setFocus(j);
      }
      else if (k === "Enter" && L.items[L.focus]) openItem(L.items[L.focus], L);
      else if (k === " " && L.items[L.focus]) { toggleSel(L.items[L.focus], L); anchorAt(L.focus); render(); }
      else if ((k === "a" || k === "A") && e.ctrlKey) toggleAll();
      else if (k === "Delete") {
        if (S.sel.size) askDelete([...S.sel.values()], e.shiftKey);
        else if (L.items[L.focus]) askDelete([selItem(L.items[L.focus], L)], e.shiftKey);
      } else return;
      e.preventDefault();
    });

    return {
      box,
      set(items, o = {}) {
        // keep: es la misma lista, releída. Se queda en el sitio y señala lo mismo o, si ya no
        // está, lo que ha pasado a ocupar su lugar.
        const was = o.keep ? { top: scroller.scrollTop, i: L.focus, path: L.items[L.focus] && fullPath(L.items[L.focus], L) } : null;
        items = items || [];
        L.items = items.slice(); // Go manda null si no hay nada
        L.total = o.total || 0;
        L.more = o.more || 0; L.moreSize = o.moreSize || 0;
        L.paths = !!o.paths;
        L.abs = !!o.abs;
        L.base = o.base || S.curPath;
        if (o.sort) { L.sort = o.sort; L.dir = (o.sort === "name" ? 1 : -1) * (o.reverse ? -1 : 1); }
        L.max = items.reduce((m, x) => Math.max(m, x.size), 0);
        if (!L.paths) L.max = Math.max(L.max, 1);
        if (!o.sorted && (L.sort !== "size" || L.dir !== -1)) sortItems();
        box.classList.toggle("paths", L.paths);
        renderHead();
        L.focus = o.focus != null ? L.items.findIndex((x) => x.id === o.focus) : -1;
        if (was && L.focus < 0 && was.i >= 0) {
          L.focus = L.items.findIndex((x) => fullPath(x, L) === was.path);
          if (L.focus < 0) L.focus = Math.min(was.i, L.items.length - 1);
        }
        anchorAt(L.focus);
        syncView();
        if (was) {
          space.style.height = (L.items.length + (L.more ? 1 : 0)) * ROW + "px"; // antes de bajar, que haya hasta dónde
          scroller.scrollTop = was.top;
          render();
          return;
        }
        scroller.scrollTop = 0;
        if (L.focus >= 0) setFocus(L.focus); else render();
        if (o.focus != null && L.focus >= 0) flashRow(L.focus);
      },
      render,
      focusId(id) { const i = L.items.findIndex((x) => x.id === id); if (i >= 0) { setFocus(i); flashRow(i); box.focus(); } return i >= 0; },
      focused: () => (L.items[L.focus] ? selItem(L.items[L.focus], L) : null),
      /** El archivo siguiente (o el anterior), saltando las carpetas. */
      nextFile(d) {
        for (let i = L.focus + d; i >= 0 && i < L.items.length; i += d) if (!L.items[i].dir) { setFocus(i); return selItem(L.items[i], L); }
        return null;
      },
      filePos() {
        let n = 0, at = 0;
        L.items.forEach((x, i) => { if (!x.dir) { n++; if (i <= L.focus) at = n; } });
        return [at, n];
      },
      state: L,
    };
    function flashRow(i) {
      setTimeout(() => { const r = $(`.row-i[data-i="${i}"]`, space); if (r) { r.classList.remove("flash"); void r.offsetWidth; r.classList.add("flash"); } }, 60);
    }
  }

  function fullPath(it, L) {
    const base = (L && L.base) || S.curPath;
    const join = (a, b) => a.replace(/\\$/, "") + "\\" + b;
    if (L && L.abs) return join(it.path, it.name);
    if (L && L.paths) return join(it.path ? join(base, it.path) : base, it.name);
    return join(base, it.name);
  }
  function selItem(it, L) { return { id: it.id, name: it.name, size: it.size, dir: it.dir, flags: it.flags, cat: it.cat, mtime: it.mtime, path: it.fullPath || fullPath(it, L) }; }
  function toggleSel(it, L, force) {
    if (S.sel.has(it.id) && !force) S.sel.delete(it.id); else S.sel.set(it.id, selItem(it, L));
    renderSelbar();
  }
  /** Quita lo que ya va dentro de otra carpeta de la lista: se borra con ella y no ocupa dos veces. */
  function topmost(items) {
    const dirs = dirsOf(items);
    return dirs.size ? items.filter((x) => !insideOf(dirs, x.path)) : items;
  }
  const dirsOf = (items) => new Set(items.filter((x) => x.dir).map((x) => x.path.toLowerCase().replace(/\\$/, "")));
  /** Si una ruta está dentro de alguna de esas carpetas. */
  function insideOf(dirs, path) {
    const p = path.toLowerCase();
    for (let i = p.lastIndexOf("\\"); i > 0; i = p.lastIndexOf("\\", i - 1)) if (dirs.has(p.slice(0, i))) return true;
    return false;
  }
  /** Tras releer, borrar o cambiar los ajustes, los números de los elementos pueden ser otros: se buscan por su ruta.
   *  Lo que ya no está (o ya no se ve) deja de estar marcado y sale de los duplicados. */
  async function resync() {
    const sel = [...S.sel.values()], dup = DUP.res ? DUP.res.groups.flatMap((g) => g.files) : [];
    if (!sel.length && !dup.length) return;
    const all = sel.map((x) => [x.id, x.path]).concat(dup.map((f) => [f.id, f.path + "\\" + f.name]));
    let now;
    try { now = await api.Relocate(all.map((x) => x[0]), all.map((x) => x[1])); } catch { return; }
    S.sel.clear();
    sel.forEach((x, i) => { if (now[i].id >= 0) S.sel.set(now[i].id, { ...x, id: now[i].id, size: now[i].size, flags: now[i].flags }); });
    if (dup.length) {
      const fresh = new Map(dup.map((f, i) => [f, now[sel.length + i]]));
      const r = DUP.res;
      r.groups = r.groups.map((g) => ({ ...g, files: g.files.filter((f) => fresh.get(f).id >= 0 && fresh.get(f).mtime === f.mtime).map((f) => ({ ...f, id: fresh.get(f).id })) })).filter((g) => g.files.length > 1);
      r.groups.forEach((g) => { g.wasted = g.size * (g.files.length - 1); });
      r.wasted = r.groups.reduce((s, g) => s + g.wasted, 0);
      r.copies = r.groups.reduce((s, g) => s + g.files.length - 1, 0);
      $("#dupe-badge").textContent = r.wasted > 0 ? fmtBytes(r.wasted) : "";
      if (S.tab === "duplicados") renderDupes();
    }
    renderSelbar();
  }
  function renderSelbar() {
    const n = S.sel.size, on = n > 0 && ["explorar", "grandes", "buscar", "duplicados"].includes(S.tab);
    $("#selbar").classList.toggle("on", on);
    $("#selbar").inert = !on;
    if (!on) openBasket(false);
    if (!n) { checkMove.key = null; $("#sel-move").disabled = true; return; }
    let tot = 0;
    for (const v of topmost([...S.sel.values()])) tot += v.size;
    $("#sel-count").textContent = n === 1 ? "1 elemento seleccionado" : count(n) + " elementos seleccionados";
    $("#sel-size").textContent = fmtBytes(tot) + " en total";
    if (!$("#basket").hidden) renderBasket();
    checkMove();
  }

  // ---------- la cesta: lo que se va marcando ----------
  const BASKET_MAX = 400;
  function openBasket(on) {
    $("#basket").hidden = !on;
    $("#sel-open").setAttribute("aria-expanded", on);
    $("#sel-open").title = on ? "Cerrar la lista" : "Ver lo que has marcado";
    if (on) renderBasket();
  }
  function renderBasket() {
    const el = $("#basket"), all = [...S.sel.values()].sort((a, b) => b.size - a.size), top = new Set(topmost(all).map((x) => x.id));
    const y = el.scrollTop;
    el.innerHTML = all.slice(0, BASKET_MAX).map((x) => `<div class="bk${top.has(x.id) ? "" : " in"}" data-id="${x.id}">
      <button class="bk-go" title="Ir a donde está">${x.dir ? `<span class="ic dir">${ic("folder")}</span>` : `<span class="ic file">${ic(catIcons[x.cat || 0])}</span>`}
        <span class="n"><b>${esc(x.name)}</b><small>&lrm;${top.has(x.id) ? esc(parentPath(x.path)) : "ya va dentro de otra carpeta marcada"}&lrm;</small></span></button>
      <span class="z">${fmtBytes(x.size)}</span><button class="ibtn" data-out title="Quitar de lo marcado">${ic("x")}</button></div>`).join("") +
      (all.length > BASKET_MAX ? `<div class="del-more">y ${count(all.length - BASKET_MAX)} más pequeños</div>` : "");
    el.scrollTop = y;
  }
  $("#sel-open").addEventListener("click", () => openBasket($("#basket").hidden));
  $("#basket").addEventListener("click", (e) => {
    const row = e.target.closest(".bk");
    if (!row) return;
    const id = +row.dataset.id, x = S.sel.get(id);
    if (e.target.closest("[data-out]")) {
      const next = row.nextElementSibling || row.previousElementSibling, to = next && next.dataset.id;
      S.sel.delete(id);
      renderSelbar();
      renderAllSel();
      const b = to && $(`#basket .bk[data-id="${to}"] [data-out]`);
      if (b) b.focus(); else giveKeys();
    } else if (e.target.closest(".bk-go") && x) { openBasket(false); goTo(x.path); }
  });
  /** Lleva a la carpeta donde está algo y lo señala. */
  async function goTo(path) {
    try {
      const id = await api.Locate(path), dir = await api.Locate(parentPath(path) + (/^.:$/.test(parentPath(path)) ? "\\" : ""));
      if (dir < 0) return;
      if (S.tab !== "explorar") setTab("explorar");
      await go(dir, { focus: id });
    } catch (e) { toast(String(e), "error"); }
  }
  /** «Mover a…» solo sale si hay otro disco, y solo se puede pulsar si todo lo marcado se puede mover.
      Apagado en vez de escondido: si no, «Borrar…» cambiaba de sitio justo al ir a pulsarlo. */
  const checkMove = debounce(async () => {
    const ids = topmost([...S.sel.values()]).map((x) => x.id), key = ids.join();
    if (!ids.length || checkMove.key === key) return;
    checkMove.key = key;
    let m = {};
    try { m = await api.MenuFor(ids); } catch { }
    if (checkMove.key !== key) return;
    $("#sel-move").hidden = !m.disks;
    $("#sel-move").disabled = !m.move;
  }, 120);

  function openItem(it, L) {
    if (it.dir && L && L.onDir) L.onDir(it);
    else if (it.dir) go(it.id);
    else api.Open(it.id).catch((e) => toast(String(e), "error"));
  }

  const mainList = makeList($("#list"), {
    empty: () => `${ic("folder")}<b>Carpeta vacía</b>`,
    onMore: (id, from) => { const m = mainList.state, up = m.dir > 0; return api.ListingBy(id, m.sort, m.sort === "name" ? !up : up, from); },
    onFocus: (it) => { TM.selected = it ? it.id : null; drawHL(); },
  });
  const bigList = makeList($("#big"), {
    words: true, // «hace 3 años» dice más que la fecha
    empty: () => (S.bigDays ? `${ic("history")}<b>Nada lleva tanto tiempo sin cambios</b>` : `${ic("file")}<b>No hay archivos aquí</b>`),
  });

  // ---------- buscar en todo lo analizado ----------
  const FIND = { scope: "all", req: 0, prevTab: "explorar", last: null, reverse: false };
  const foundList = makeList($("#found"), {
    empty: findEmpty,
    onDir: (it) => { setTab("explorar"); go(it.id); },
    onSort: (k) => { FIND.reverse = $("#f-sort").value === k && !FIND.reverse; $("#f-sort").value = k; runFind(); },
  });
  function findQuery() {
    const size = $("#f-size").value, days = +$("#f-date").value || 0;
    const units = { m: 1 << 20, g: 1 << 30 };
    const q = {
      text: $("#q").value.trim(),
      scope: FIND.scope === "here" && S.cur != null ? S.cur : (S.scan ? S.scan.rootId : 0),
      cat: +$("#f-cat").value, kind: $("#f-kind").value, sort: $("#f-sort").value, reverse: FIND.reverse,
      minSize: 0, maxSize: 0, after: 0, before: 0,
    };
    if (size) {
      const v = parseFloat(size.replace("-", "")) * units[size.slice(-1)];
      if (size[0] === "-") q.maxSize = v; else q.minSize = v;
    }
    const now = Math.floor(Date.now() / 1000);
    if (days === 1) { const d = new Date(); d.setHours(0, 0, 0, 0); q.after = Math.floor(d / 1000); }
    else if (days > 0) q.after = now - days * 86400;
    else if (days < 0) q.before = now + days * 86400;
    for (const id of ["f-kind", "f-cat", "f-size", "f-date"]) $("#" + id).classList.toggle("on", !["", "-1"].includes($("#" + id).value));
    return q;
  }
  function findActive(q) { return !!(q.text || q.cat >= 0 || q.kind || q.minSize || q.maxSize || q.after || q.before); }
  function findEmpty() {
    if (FIND.last && FIND.last.tokens !== undefined && findActive(findQuery()))
      return `${ic("alert")}<b>No hay nada que coincida</b><p>Prueba con menos palabras, otro filtro o busca en «Todo» en vez de en esta carpeta.</p>`;
    const n = S.scan ? count(S.scan.files) : "todos los";
    return `${ic("file")}<b>Busca entre los ${n} archivos analizados</b><p>Escribe arriba: aparece al instante mientras escribes. Puedes combinar varias palabras y filtros.</p>
      <div class="hints"><code data-h="vacaciones .jpg">vacaciones .jpg</code><code data-h="ext:mp4,mkv">ext:mp4,mkv</code><code data-h='"copia de"'>"copia de"</code><code data-h="setup .exe">setup .exe</code></div>`;
  }
  $("#found").addEventListener("click", (e) => {
    const h = e.target.closest("[data-h]");
    if (!h) return;
    $("#q").value = h.dataset.h;
    $(".search").classList.add("has");
    runFind();
  });
  async function runFind(keep = false) {
    const q = findQuery();
    const req = ++FIND.req;
    $(".search").classList.toggle("has", !!q.text);
    if (!findActive(q)) {
      FIND.last = null;
      $("#f-stat").textContent = "";
      foundList.set([], { paths: true, abs: true, sort: q.sort, reverse: q.reverse });
      return;
    }
    try {
      const r = await api.Find(q);
      if (req !== FIND.req) return;
      FIND.last = r;
      const where = FIND.scope === "here" ? " en " + esc(r.base.split("\\").filter(Boolean).pop() || r.base) : "";
      $("#f-stat").innerHTML = r.total
        ? `<b>${count(r.total)}</b> ${r.total === 1 ? "resultado" : "resultados"}${where}${r.size ? " · " + fmtBytes(r.size) : ""}${r.total > r.items.length ? " · se ven los " + r.items.length + " primeros" : ""} · ${nf0.format(Math.max(1, r.ms))} ms`
        : "";
      foundList.set(r.items, { paths: true, abs: true, sort: q.sort, reverse: q.reverse, keep, total: S.scan ? S.scan.scanned : 0 });
    } catch (e) { if (req === FIND.req) toast(String(e), "error"); }
  }
  const runFindSoon = debounce(() => runFind(), 90);
  $("#q").addEventListener("input", () => {
    if (S.tab !== "buscar") { FIND.prevTab = S.tab; setTab("buscar", true); }
    runFindSoon();
  });
  $("#q").addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      $("#q").value = "";
      runFind();
      setTab(FIND.prevTab || "explorar");
      $("#q").blur();
    }
    if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); $("#found").focus(); }
  });
  $("#q-clear").addEventListener("click", () => { $("#q").value = ""; runFind(); $("#q").focus(); });
  for (const id of ["f-kind", "f-cat", "f-size", "f-date", "f-sort"]) $("#" + id).addEventListener("change", () => { if (id === "f-sort") FIND.reverse = false; runFind(); });
  $$("#f-scope button").forEach((b) => b.addEventListener("click", () => {
    FIND.scope = b.dataset.v;
    $$("#f-scope button").forEach((x) => x.classList.toggle("on", x === b));
    runFind();
  }));

  // ---------- duplicados ----------
  const DUP = { state: "idle", opts: { here: false, minSize: 1 << 20, includeSystem: false }, prog: null, res: null, shown: 120, keep: "old" };
  // nombre de la carpeta que se está viendo («C:», no «C:\\»)
  const curName = () => { const c = (S.listing && S.listing.crumbs) || []; return c.length ? c[c.length - 1].name.replace(/\\$/, "").split("\\").pop() : ""; };
  function renderDupes() {
    const el = $("#dupes");
    const o = DUP.opts;
    const scopeName = curName();
    const opts = `<div class="dupe-opts">
        <span class="lbl">Dónde</span><div class="seg mini-seg" id="d-scope"><button data-v="all" class="${o.here ? "" : "on"}">Todo lo analizado</button><button data-v="here" class="${o.here ? "on" : ""}" title="${esc(S.curPath)}">Solo en ${esc(scopeName)}</button></div>
        <span class="lbl">Desde</span><div class="seg mini-seg" id="d-min">${[[1 << 20, "1 MB"], [10 << 20, "10 MB"], [100 << 20, "100 MB"]].map(([v, l]) => `<button data-v="${v}" class="${o.minSize === v ? "on" : ""}">${l}</button>`).join("")}</div>
        <label class="chk"><input type="checkbox" id="d-sys" ${o.includeSystem ? "checked" : ""}>Incluir Windows, programas y AppData</label>
      </div>`;
    let html = `<div class="clean-head dupe-head"><div class="tile">${ic("copy")}</div><div class="txt">`;
    if (DUP.state === "done" && DUP.res) {
      const r = DUP.res;
      html += r.groups.length
        ? `<h2>Puedes liberar ${fmtBytes(r.wasted)} en duplicados</h2><p>${some(r.groups.length, "grupo", "grupos")} de archivos idénticos · ${some(r.copies, "copia", "copias")} de más · comprobado byte a byte en ${fmtSecs(r.seconds)}${r.skipped ? ` · ${some(r.skipped, "archivo no se pudo leer", "archivos no se pudieron leer")}` : ""}</p>`
        : `<h2>No hay duplicados</h2><p>Ningún archivo de más de ${fmtBytes(r.minSize)} está repetido${r.skipped ? ` (${some(r.skipped, "no se pudo leer", "no se pudieron leer")})` : ""}.</p>`;
      html += `</div><button class="btn ghost sm" id="d-again">${ic("refresh")}Buscar de nuevo</button></div>`;
    } else {
      html += `<h2>Encuentra archivos repetidos</h2><p>Primero compara tamaños, sin leer nada. Solo abre los archivos que coinciden y confirma que son idénticos byte a byte.</p></div>
        <button class="btn primary" id="d-go" ${DUP.state === "running" ? "disabled" : ""}>${ic("copy")}Buscar duplicados</button></div>`;
    }
    if (DUP.state !== "done") html += opts;
    if (DUP.state === "running") {
      html += `<div class="dprog"><div class="t"><b></b><span></span><button class="btn ghost sm" id="d-cancel">Cancelar</button></div><div class="dbar"><i></i></div></div>`;
    }
    if (DUP.state === "done" && DUP.res && DUP.res.groups.length) {
      html += `<div class="dtools"><span class="lbl">Marcar las copias y dejar</span>
        <div class="seg mini-seg" id="d-keep"><button data-v="old" class="${DUP.keep === "old" ? "on" : ""}">la más antigua</button><button data-v="new" class="${DUP.keep === "new" ? "on" : ""}">la más reciente</button><button data-v="short" class="${DUP.keep === "short" ? "on" : ""}">la de ruta más corta</button></div>
        <button class="btn primary sm" id="d-mark">${ic("check")}Marcar copias</button>
        <button class="btn ghost sm" id="d-unmark">Desmarcar</button></div>`;
      const groups = DUP.res.groups.slice(0, DUP.shown);
      html += groups.map((g, gi) => {
        const f0 = g.files[0];
        return `<div class="dgroup" data-g="${gi}"><div class="dg-top"><div class="ic file" style="--cc:${catColor(f0.cat)}">${ic(catIcons[f0.cat] || "file")}</div>
          <div class="n">${esc(f0.name)}<small>${fmtBytes(g.size)} × ${g.files.length}</small></div><div class="w">libera <b>${fmtBytes(g.wasted)}</b></div></div>` +
          g.files.map((f, fi) => `<div class="dfile${S.sel.has(f.id) ? " sel" : ""}" role="checkbox" tabindex="0" aria-checked="${S.sel.has(f.id)}" data-g="${gi}" data-f="${fi}" title="${esc(f.path + "\\" + f.name)}">
            <span class="ck${S.sel.has(f.id) ? " on" : ""}">${ic("check")}</span>
            <span class="dp">&lrm;${esc(f.path)}\\<b>${esc(f.name)}</b>&lrm;</span>
            <span class="dd">${fmtDate(f.mtime)}</span>
            <button class="ibtn" data-reveal title="Mostrar en el Explorador">${ic("reveal")}</button>
            <button class="ibtn" data-open title="Abrir">${ic("play")}</button></div>`).join("") + `</div>`;
      }).join("");
      if (DUP.res.groups.length > DUP.shown) html += `<div class="dmore"><button class="btn ghost sm" id="d-more">Ver ${count(Math.min(200, DUP.res.groups.length - DUP.shown))} grupos más (quedan ${count(DUP.res.groups.length - DUP.shown)})</button></div>`;
    }
    el.innerHTML = html;
    if (DUP.state === "running") paintDupProg();
    const on = (id, fn) => { const b = $(id); if (b) b.addEventListener("click", fn); };
    on("#d-go", startDupes);
    on("#d-again", () => { DUP.state = "idle"; dropDupeSel(); renderDupes(); });
    on("#d-cancel", () => api.CancelDupes());
    on("#d-more", () => { DUP.shown += 200; renderDupes(); });
    on("#d-mark", () => markDupes(true));
    on("#d-unmark", () => markDupes(false));
    $$("#d-scope button").forEach((b) => b.addEventListener("click", () => { DUP.opts.here = b.dataset.v === "here"; renderDupes(); }));
    $$("#d-min button").forEach((b) => b.addEventListener("click", () => { DUP.opts.minSize = +b.dataset.v; renderDupes(); }));
    $$("#d-keep button").forEach((b) => b.addEventListener("click", () => {
      DUP.keep = b.dataset.v;
      if (DUP.res.groups.some((g) => g.files.some((f) => S.sel.has(f.id)))) markDupes(true); else renderDupes(); // lo ya marcado sigue la regla nueva
    }));
    const sys = $("#d-sys");
    if (sys) sys.addEventListener("change", () => { DUP.opts.includeSystem = sys.checked; });
  }
  /** Cambia solo el texto y la barra: rehacer el panel en cada aviso (cada 150 ms) se comía los clics en «Cancelar». */
  function paintDupProg() {
    const box = $("#dupes .dprog");
    if (!box) return;
    const p = DUP.prog || { phase: "tamaños" };
    let t = "Comparando tamaños…", n = "", w = -1;
    if (p.phase === "principio") { t = "Leyendo el principio y el final de los candidatos…"; n = `${count(p.done)} de ${count(p.total)}`; w = p.total ? p.done / p.total : 0; }
    if (p.phase === "contenido") { t = "Comparando el contenido completo…"; n = `${fmtBytes(p.bytes)} de ${fmtBytes(p.bytesTotal)}`; w = p.bytesTotal ? p.bytes / p.bytesTotal : 0; }
    $(".t b", box).textContent = t;
    $(".t span", box).textContent = n;
    $(".dbar", box).classList.toggle("indet", w < 0);
    $(".dbar i", box).style.width = (w < 0 ? 30 : +(w * 100).toFixed(1)) + "%";
  }
  /** Suelta las copias marcadas de la búsqueda anterior: ya no se van a ver. */
  function dropDupeSel() {
    if (!DUP.res) return;
    for (const g of DUP.res.groups) for (const f of g.files) S.sel.delete(f.id);
    renderSelbar();
  }
  function dupeSel(f) { return { id: f.id, name: f.name, size: f.size, dir: false, flags: f.flags, cat: f.cat, path: f.path + "\\" + f.name }; }
  $("#dupes").addEventListener("click", (e) => {
    const row = e.target.closest(".dfile");
    if (!row) return;
    const g = DUP.res.groups[+row.dataset.g], f = g.files[+row.dataset.f];
    if (e.target.closest("[data-reveal]")) { api.Reveal(f.id).catch((er) => toast(String(er), "error")); return; }
    if (e.target.closest("[data-open]")) { api.Open(f.id).catch((er) => toast(String(er), "error")); return; }
    if (S.sel.has(f.id)) S.sel.delete(f.id);
    else {
      if (g.files.filter((x) => x.id !== f.id).every((x) => S.sel.has(x.id))) { toast("Deja al menos una copia de cada archivo", "error"); return; }
      S.sel.set(f.id, dupeSel(f));
    }
    row.classList.toggle("sel", S.sel.has(f.id));
    row.setAttribute("aria-checked", S.sel.has(f.id));
    $(".ck", row).classList.toggle("on", S.sel.has(f.id));
    renderSelbar();
  });
  function markDupes(mark) {
    if (!DUP.res) return;
    for (const g of DUP.res.groups) {
      for (const f of g.files) S.sel.delete(f.id);
      if (!mark) continue;
      const order = g.files.slice();
      if (DUP.keep === "old") order.sort((a, b) => a.mtime - b.mtime);
      if (DUP.keep === "new") order.sort((a, b) => b.mtime - a.mtime);
      if (DUP.keep === "short") order.sort((a, b) => (a.path + a.name).length - (b.path + b.name).length);
      order.slice(1).forEach((f) => S.sel.set(f.id, dupeSel(f)));
    }
    renderSelbar();
    renderDupes();
  }
  async function startDupes() {
    const o = DUP.opts;
    DUP.state = "running"; DUP.prog = null;
    renderDupes();
    try {
      await api.StartDupes({ scope: o.here && S.cur != null ? S.cur : S.scan.rootId, minSize: o.minSize, includeSystem: o.includeSystem });
    } catch (e) { DUP.state = "idle"; renderDupes(); toast(String(e), "error"); }
  }
  rt.EventsOn("dupes", (p) => { if (DUP.state !== "running") return; DUP.prog = p; if (S.tab === "duplicados") paintDupProg(); });
  rt.EventsOn("dupesdone", (r) => {
    if (r.result) {
      DUP.state = "done"; DUP.res = r.result; DUP.shown = 120;
      $("#dupe-badge").textContent = r.result.wasted > 0 ? fmtBytes(r.result.wasted) : "";
      if (S.tab !== "duplicados" && $("#m-space").hidden) toast(r.result.groups.length ? `Duplicados: puedes liberar ${fmtBytes(r.result.wasted)}` : "No hay duplicados");
    } else {
      DUP.state = "idle";
      if (r.error) toast(String(r.error), "error");
    }
    if (S.tab === "duplicados") renderDupes();
    if (!$("#m-space").hidden) { fillCopies(); paintSpace(); }
  });
  function renderAllSel() { mainList.render(); bigList.render(); foundList.render(); if (S.tab === "duplicados") renderDupes(); }

  // ---------- mapa (treemap) ----------
  const TM = { data: null, rects: [], hover: null, selected: null, area: 0, w: 0, h: 0, req: 0 };

  async function loadTreemap() {
    const wrap = $("#tm-wrap");
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!S.showMap || !w || !h || S.cur == null) return;
    const req = ++TM.req;
    try {
      const d = await api.Treemap(S.cur, w * h);
      if (req !== TM.req) return;
      TM.data = d; TM.area = w * h;
      drawTreemap();
    } catch { }
  }

  // Letra oscura sobre los grises claros y clara sobre los oscuros.
  const sobre = (hex) => (parseInt(hex.slice(1, 3), 16) > 120 ? "#101216" : "#eef0f3");

  function worst(row, sum, side) {
    let mx = 0, mn = Infinity;
    for (const a of row) { if (a > mx) mx = a; if (a < mn) mn = a; }
    const s2 = sum * sum, w2 = side * side;
    return Math.max(w2 * mx / s2, s2 / (w2 * mn));
  }
  // squarify: reparte rectángulos lo más cuadrados posible
  function squarify(kids, x, y, w, h, out) {
    const total = kids.reduce((s, k) => s + k.s, 0);
    if (total <= 0 || w <= 0 || h <= 0) return;
    const scale = (w * h) / total;
    let i = 0;
    while (i < kids.length) {
      const side = Math.min(w, h);
      const row = [kids[i].s * scale];
      let sum = row[0], best = worst(row, sum, side), j = i + 1;
      while (j < kids.length) {
        const a = kids[j].s * scale;
        row.push(a);
        const wr = worst(row, sum + a, side);
        if (wr > best) { row.pop(); break; }
        sum += a; best = wr; j++;
      }
      const thick = sum / side;
      if (w >= h) {
        let yy = y;
        for (let k = i; k < j; k++) { const hh = kids[k].s * scale / thick; out.push([kids[k], x, yy, thick, hh]); yy += hh; }
        x += thick; w -= thick;
      } else {
        let xx = x;
        for (let k = i; k < j; k++) { const ww = kids[k].s * scale / thick; out.push([kids[k], xx, y, ww, thick]); xx += ww; }
        y += thick; h -= thick;
      }
      i = j;
    }
  }

  function drawTreemap() {
    const wrap = $("#tm-wrap");
    const w = wrap.clientWidth, h = wrap.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    TM.w = w; TM.h = h;
    for (const c of [$("#tm"), $("#tm-hl")]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = $("#tm").getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = tinta("--bg");
    ctx.fillRect(0, 0, w, h);
    TM.rects = [];
    const d = TM.data;
    $("#tm-empty").hidden = !!(d && d.s > 0);
    if (!d || d.s <= 0) { drawHL(); return; }
    ctx.font = "600 11px Hanken, 'Segoe UI', sans-serif";
    ctx.textBaseline = "middle";
    const C = { panel: tinta("--panel"), panel2: tinta("--panel2"), velo: tinta("--velo", .07), dim: tinta("--dim"), muted: tinta("--muted"), alto: tinta("--alto"), brd2: tinta("--brd2") };
    const node = (n, x, y, w, h, depth, parent) => {
      if (w < 0.5 || h < 0.5) return;
      const r = { n, x, y, w, h, depth, parent };
      TM.rects.push(r);
      const dim = S.hlCat >= 0 && (n.d || n.i < 0 || n.k !== S.hlCat);
      if (n.d && n.c && n.c.length) {
        let ix = x, iy = y, iw = w, ih = h;
        if (depth > 0) {
          ctx.fillStyle = depth % 2 ? C.panel : C.panel2;
          ctx.fillRect(x, y, w - 1, h - 1);
          if (w > 56 && h > 40 && depth <= 5) {
            ctx.fillStyle = C.velo;
            ctx.fillRect(x, y, w - 1, 16);
            ctx.save();
            ctx.beginPath(); ctx.rect(x + 4, y, w - 10, 16); ctx.clip();
            ctx.fillStyle = S.hlCat >= 0 ? C.dim : C.muted;
            ctx.fillText(n.n || "", x + 6, y + 8.5);
            ctx.restore();
            iy += 17; ih -= 18; ix += 1; iw -= 3;
          } else { ix += 1; iy += 1; iw -= 3; ih -= 3; }
        }
        const out = [];
        squarify(n.c, ix, iy, iw, ih, out);
        for (const [c, cx, cy, cw, ch] of out) node(c, cx, cy, cw, ch, depth + 1, r);
        return;
      }
      const color = n.i < 0 ? C.alto : n.d ? C.brd2 : catColor(n.k);
      ctx.globalAlpha = dim ? 0.16 : 1;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w - 1, h - 1);
      ctx.globalAlpha = 1;
      if (w > 70 && h > 22 && n.i >= 0 && !dim) {
        ctx.save();
        ctx.beginPath(); ctx.rect(x + 3, y, w - 8, h); ctx.clip();
        ctx.fillStyle = sobre(color);
        ctx.fillText(n.n || "", x + 6, y + 10.5);
        ctx.restore();
      }
    };
    node(d, 0, 0, w, h, 0, null);
    drawHL();
  }

  function rectAt(px, py) {
    for (let i = TM.rects.length - 1; i >= 0; i--) {
      const r = TM.rects[i];
      if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) return r;
    }
    return null;
  }
  function drawHL() {
    const c = $("#tm-hl");
    const ctx = c.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, TM.w, TM.h);
    const outline = (r, color, lw) => { ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.strokeRect(r.x + lw / 2, r.y + lw / 2, Math.max(0, r.w - lw - 1), Math.max(0, r.h - lw - 1)); };
    if (TM.selected != null) {
      const r = TM.rects.find((x) => x.n.i === TM.selected);
      if (r) { ctx.fillStyle = tinta("--velo", .12); ctx.fillRect(r.x, r.y, r.w - 1, r.h - 1); outline(r, tinta("--bg"), 4); outline(r, tinta("--vivo"), 2); }
    }
    const h = TM.hover;
    if (h) {
      if (h.parent && h.parent.depth > 0) outline(h.parent, tinta("--txt", .45), 1);
      outline(h, tinta("--bg"), 3); outline(h, tinta("--vivo"), 1.5);
    }
  }
  function pathInMap(r) {
    const parts = [];
    for (let p = r; p && p.depth > 0; p = p.parent) parts.unshift(p.n.n);
    return parts;
  }
  const hl = $("#tm-hl");
  hl.addEventListener("mousemove", (e) => {
    const b = hl.getBoundingClientRect();
    const r = rectAt(e.clientX - b.left, e.clientY - b.top);
    if (r !== TM.hover) { TM.hover = r; drawHL(); }
    const tip = $("#tip");
    if (!r || r.depth === 0) { tip.hidden = true; return; }
    const parts = pathInMap(r);
    const name = r.n.i < 0 ? "Archivos pequeños" : r.n.n;
    const where = (r.n.i < 0 ? parts : parts.slice(0, -1)).join("\\");
    const color = r.n.i < 0 ? "var(--alto)" : r.n.d ? "var(--brd2)" : catColor(r.n.k);
    const kind = r.n.i < 0 ? "varios archivos" : r.n.d ? "carpeta" : catLabel(r.n.k).toLowerCase();
    tip.innerHTML = `<b>${esc(name)}</b>${where ? `<div class="tp">${esc(where)}</div>` : ""}<div class="tz"><i style="background:${color}"></i><em>${fmtBytes(r.n.s)}</em><span>${pct(r.n.s, TM.data.s)} · ${esc(kind)}</span></div>`;
    tip.hidden = false;
    const app = $("#app").getBoundingClientRect();
    let x = e.clientX + 14, y = e.clientY + 16;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    if (x + tw > app.width - 8) x = e.clientX - tw - 14;
    if (y + th > app.height - 8) y = e.clientY - th - 12;
    tip.style.left = x + "px"; tip.style.top = y + "px";
  });
  addEventListener("aspecto", () => { if (TM.data) drawTreemap(); });
  hl.addEventListener("mouseleave", () => { TM.hover = null; drawHL(); $("#tip").hidden = true; });
  hl.addEventListener("click", (e) => {
    const r = TM.hover;
    if (!r || r.depth === 0) return;
    let target = r.n.i < 0 ? r.parent : r;
    if (!target || target.depth === 0) return;
    if (target.depth === 1) { mainList.focusId(target.n.i); TM.selected = target.n.i; drawHL(); }
    else go(target.parent.n.i, { focus: target.n.i });
  });
  hl.addEventListener("dblclick", (e) => {
    const r = TM.hover;
    if (!r) return;
    let t = r.n.i < 0 ? r.parent : r;
    while (t && !t.n.d) t = t.parent;
    if (t && t.depth > 0) go(t.n.i);
  });
  hl.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const r = TM.hover;
    if (!r || r.depth === 0 || r.n.i < 0) return;
    const path = S.curPath.replace(/\\$/, "") + "\\" + pathInMap(r).join("\\");
    showCtx(e.clientX, e.clientY, { id: r.n.i, name: r.n.n, size: r.n.s, dir: !!r.n.d, flags: r.n.f || 0, cat: r.n.k || 0, path }, mainList.state);
  });

  const resizeTreemap = debounce((force) => {
    const wrap = $("#tm-wrap");
    const a = wrap.clientWidth * wrap.clientHeight;
    if (!a) return;
    if (force || !TM.data || a > TM.area * 1.25 || a < TM.area * 0.6) loadTreemap(); else drawTreemap();
  }, 120);
  new ResizeObserver(() => resizeTreemap()).observe($("#tm-wrap"));

  // separador entre lista y mapa
  (() => {
    const sp = $("#splitter"), wrap = $("#tm-wrap");
    const saved = store.get("tmHeight", null);
    if (saved) wrap.style.height = saved + "px";
    let startY = 0, startH = 0;
    const move = (e) => {
      const pane = $("#p-explorar").clientHeight;
      const hgt = Math.max(120, Math.min(pane - 160, startH - (e.clientY - startY)));
      wrap.style.height = hgt + "px";
    };
    const up = () => {
      sp.classList.remove("drag");
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      store.set("tmHeight", wrap.clientHeight);
    };
    sp.addEventListener("mousedown", (e) => {
      e.preventDefault();
      startY = e.clientY; startH = wrap.clientHeight;
      sp.classList.add("drag");
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", up);
    });
  })();

  // ---------- panel lateral ----------
  function renderDisk() {
    const s = S.scan;
    if (!s) return;
    const used = s.total - s.free;
    const other = Math.max(0, used - s.scanned);
    const vol = s.root.slice(0, 2);
    const w = (v) => s.total ? Math.max(0, v / s.total * 100).toFixed(2) + "%" : "0";
    let html;
    if (s.isDrive) {
      const [n, u] = splitBytes(s.free);
      html = `<div class="panel-top"><span class="label">Disco ${esc(vol)}</span><span class="label" style="text-transform:none;letter-spacing:0">${pct(used, s.total)} usado</span></div>
        <div class="big">${n}<small>${u} libres</small></div><div class="sub">de ${fmtBytes(s.total)} en total</div>
        <div class="stack"><i class="s1" style="width:${w(s.scanned)}"></i><i class="s2" style="width:${w(other)}"></i><i class="s3" style="flex:1"></i></div>
        <div class="legend">
          <div class="lg"><i style="background:var(--txt)"></i><span>Archivos analizados</span><b>${fmtBytes(s.scanned)}</b></div>
          <div class="lg"><i style="background:var(--dim)"></i><span>Sistema y sin acceso</span><b>${fmtBytes(other)}</b></div>
          <div class="lg"><i style="background:var(--alto)"></i><span>Libre</span><b>${fmtBytes(s.free)}</b></div>
        </div>`;
    } else {
      const [n, u] = splitBytes(s.scanned);
      html = `<div class="panel-top"><span class="label">Esta carpeta</span></div>
        <div class="big">${n}<small>${u}</small></div><div class="sub">${pct(s.scanned, s.total)} del disco ${esc(vol)} · quedan ${fmtBytes(s.free)} libres</div>
        <div class="stack"><i class="s1" style="width:${w(s.scanned)}"></i><i class="s2" style="width:${w(other)}"></i><i class="s3" style="flex:1"></i></div>
        <div class="legend">
          <div class="lg"><i style="background:var(--txt)"></i><span>Esta carpeta</span><b>${fmtBytes(s.scanned)}</b></div>
          <div class="lg"><i style="background:var(--dim)"></i><span>Resto del disco</span><b>${fmtBytes(other)}</b></div>
          <div class="lg"><i style="background:var(--alto)"></i><span>Libre</span><b>${fmtBytes(s.free)}</b></div>
        </div>`;
    }
    html += `<div class="stats"><span><b>${count(s.files)}</b> ${s.files === 1 ? "archivo" : "archivos"}</span><span><b>${count(s.dirs)}</b> ${s.dirs === 1 ? "carpeta" : "carpetas"}</span><span>analizado ${ago(s.when)}</span></div>`;
    if (s.denied > 0 && s.mode !== "mft") {
      html += `<div class="denied">${ic("lock")}<span>${some(s.denied, "carpeta sin acceso no se ha podido medir", "carpetas sin acceso no se han podido medir")}.</span></div>`;
    }
    html += `<button class="btn ghost sm wide" id="need">${ic("target")}Necesito espacio</button>`;
    const u = S.undo;
    if (u) html += `<div class="undo-line"><span title="${esc(u.name || "")}">En la papelera: <b>${u.name ? esc(u.name) : some(u.items, "elemento", "elementos")}</b> · ${fmtBytes(u.size)}</span><button class="link" id="undo-last" title="Devolverlo a su sitio (Ctrl+Z)">Deshacer</button></div>`;
    if (!S.info.admin && S.turboCard) {
      html += `<div class="turbo-mini"><b>${ic("bolt")}Modo turbo<button class="ibtn" id="side-turbo-no" title="No volver a enseñar esto">${ic("x")}</button></b>Lee el índice del disco directamente: varias veces más rápido y sin carpetas sin acceso.
        <button class="btn amber sm" id="side-turbo">${ic("bolt")}Activar modo turbo</button></div>`;
    }
    if (renderDisk.html === html) return; // si no cambia nada no se toca: se perdería el clic que se esté dando
    renderDisk.html = html;
    const el = $("#disk"), at = el.contains(document.activeElement) ? document.activeElement.id : "";
    el.innerHTML = html;
    if (at && $("#" + at)) $("#" + at).focus({ preventScroll: true });
    $("#need").addEventListener("click", openSpace);
    if (u) $("#undo-last").addEventListener("click", () => { if (S.undo) undoDelete(S.undo.id); });
    const b = $("#side-turbo");
    if (b) { b.addEventListener("click", restartAdmin); $("#side-turbo-no").addEventListener("click", closeTurboCard); }
  }

  async function loadTypes() {
    const id = S.cur;
    try {
      const t = await api.Types(id);
      if (id !== S.cur) return;
      S.types = t;
      renderTypes();
    } catch { }
  }
  function renderTypes() {
    const t = S.types;
    if (!t) return;
    const total = t.cats.reduce((s, c) => s + c.size, 0) || 1;
    let html = "";
    if (S.typeMode === "cat") {
      html = t.cats.filter((c) => c.size > 0).map((c) => `<div class="trow${S.hlCat === c.cat ? " on" : ""}" role="button" tabindex="0" data-cat="${c.cat}" title="Ver los archivos más grandes de este tipo">
        <i style="background:${catColor(c.cat)}"></i><span class="tn">${esc(catLabel(c.cat))}<small>${count(c.files)}</small></span><span class="tv">${fmtBytes(c.size)}</span>
        <div class="tb"><u style="width:${(c.size / total * 100).toFixed(2)}%;background:${catColor(c.cat)}"></u></div></div>`).join("");
    } else {
      const max = t.exts.length ? t.exts[0].size : 1;
      html = t.exts.slice(0, 18).map((e) => `<div class="trow" role="button" tabindex="0" data-cat="${e.cat}" data-ext=".${esc(e.ext)}" title="Ver los archivos más grandes de esta extensión">
        <i style="background:${catColor(e.cat)}"></i><span class="tn ext">.${esc(e.ext || "(sin extensión)")}<small>${count(e.files)}</small></span><span class="tv">${fmtBytes(e.size)}</span>
        <div class="tb"><u style="width:${(e.size / max * 100).toFixed(2)}%;background:${catColor(e.cat)}"></u></div></div>`).join("");
    }
    $("#types").innerHTML = html || `<div class="note">Sin archivos</div>`;
    $$("#types .trow").forEach((r) => {
      const cat = +r.dataset.cat;
      r.addEventListener("mouseenter", () => { S.hlCat = cat; drawTreemap(); });
      r.addEventListener("mouseleave", () => { S.hlCat = -1; drawTreemap(); });
      r.addEventListener("click", () => { S.bigCat = r.dataset.ext ? -1 : cat; S.bigExt = r.dataset.ext || ""; S.bigDays = 0; setTab("grandes"); });
    });
  }
  $$("#types-mode button").forEach((b) => b.addEventListener("click", () => {
    S.typeMode = b.dataset.m;
    $$("#types-mode button").forEach((x) => x.classList.toggle("on", x === b));
    renderTypes();
  }));

  async function loadCleanupSummary() {
    try {
      S.cands = (await api.Cleanup()) || [];
      // Lo seguro sale marcado la primera vez; después manda lo que se haya marcado o desmarcado.
      if (!S.cleanInit) S.cands.filter((c) => c.level === "seguro").forEach((c) => S.cleanSel.add(c.id));
      S.cleanInit = true;
    } catch { S.cands = []; }
    renderQuick();
    if (S.tab === "limpieza") renderClean();
  }
  function renderQuick() {
    const safe = sizeOf("seguro"), review = sizeOf("revisar"), bin = sizeOf("papelera");
    $("#clean-badge").textContent = safe > 0 ? fmtBytes(safe) : "";
    const [n, u] = splitBytes(safe);
    $("#quick").innerHTML = `<div class="panel-top"><span class="label">Limpieza rápida</span></div>` + (safe > 0
      ? `<div class="q-big">${n}<small>${u}</small></div>
      <p>se pueden liberar sin riesgo (temporales, cachés…)${review > 0 ? `, y otros <b>${fmtBytes(review)}</b> que conviene revisar.` : "."}</p>`
      : `<div class="q-none">No hay nada seguro que borrar</div>
      <p>${review > 0 ? `Pero revisa estos <b>${fmtBytes(review)}</b>: puede que ya no los quieras.` : bin > 0 ? `Lo que sí ocupa es la papelera: <b>${fmtBytes(bin)}</b>.` : "Ni temporales, ni cachés, ni descargas viejas."}</p>`) +
      (safe + review + bin > 0 ? `<button class="btn primary sm" id="quick-go">${ic("broom")}${safe > 0 ? "Ver qué se puede borrar" : "Revisarlo"}</button>` : "");
    if ($("#quick-go")) $("#quick-go").addEventListener("click", () => setTab("limpieza"));
  }
  const sizeOf = (level) => (S.cands || []).filter((x) => x.level === level).reduce((s, x) => s + x.size, 0);

  // ---------- pestañas ----------
  function setTab(tab, silent) {
    S.tab = tab;
    $$("#tabs button[data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab)); // el de «Mapa» no es una pestaña
    for (const t of ["explorar", "grandes", "buscar", "duplicados", "limpieza", "programas", "crecido"]) $("#p-" + t).hidden = t !== tab;
    if (tab === "buscar") requestAnimationFrame(() => foundList.render());
    renderCrumbs();
    renderSelbar();
    syncView();
    if (silent) return;
    if (tab === "grandes") loadBig();
    if (tab === "limpieza") { if (S.cands) renderClean(); else loadCleanupSummary(); }
    if (tab === "crecido") loadGrowth();
    if (tab === "programas") loadPrograms();
    if (tab === "buscar") { runFind(); setTimeout(() => $("#q").focus(), 0); }
    if (tab === "duplicados") renderDupes();
    if (tab === "explorar") requestAnimationFrame(() => { mainList.render(); resizeTreemap(); });
  }
  $$("#tabs button[data-tab]").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));

  const BIG_DAYS = [[0, "siempre"], [182, "6 meses"], [365, "1 año"], [730, "2 años"]];
  async function loadBig(keep = false) {
    const id = S.cur;
    try {
      const days = S.bigDays, items = (await api.TopFiles(id, S.bigCat, S.bigExt, days)) || [];
      if (id !== S.cur || days !== S.bigDays) return;
      const total = items.reduce((s, x) => s + x.size, 0), n = items.length;
      const at = document.activeElement && document.activeElement.dataset.days; // el botón pulsado sigue teniendo el teclado
      const sin = (one) => (days ? ` sin ${one ? "ningún cambio" : "cambios"} desde hace más de ${BIG_DAYS.find((x) => x[0] === days)[1]}` : "");
      $("#big-head").innerHTML = `<span class="bh">${n === 0 ? "Nada en" : n === 1 ? "<b>1</b> archivo en" : n < 300 ? `<b>${count(n)}</b> archivos de` : `Los <b>${count(n)}</b> archivos más grandes de`} <b>${esc(curName())}</b> y sus subcarpetas${sin(n < 2)}${n > 1 && n < 300 ? ", de mayor a menor" : ""}${n ? " · " + fmtBytes(total) : ""}</span>` +
        (S.bigExt || S.bigCat >= 0 ? `<button class="chip" id="big-cat" title="Quitar el filtro">${S.bigExt ? "" : `<i style="width:9px;height:9px;border-radius:3px;background:${catColor(S.bigCat)}"></i>`}Solo ${esc(S.bigExt === "." ? "sin extensión" : S.bigExt || catLabel(S.bigCat).toLowerCase())} ✕</button>` : "") +
        `<div class="big-by"><span>Sin cambios en</span><div class="seg mini-seg" id="big-days" role="group" aria-label="Sin cambios en">${BIG_DAYS.map(([v, l]) => `<button data-days="${v}" class="${v === days ? "on" : ""}" title="${v ? "Solo lo que no ha cambiado en más de " + l : "Todos los archivos"}">${v ? l : "Todos"}</button>`).join("")}</div></div>`;
      const bc = $("#big-cat");
      if (bc) bc.addEventListener("click", () => { S.bigCat = -1; S.bigExt = ""; loadBig(); });
      $$("#big-days button").forEach((b) => {
        if (b.dataset.days === at) b.focus({ preventScroll: true });
        b.addEventListener("click", () => { S.bigDays = +b.dataset.days; loadBig(); });
      });
      bigList.set(items, { total: S.listing ? S.listing.node.size : 0, paths: true, base: S.curPath, keep });
    } catch (e) { toast(String(e), "error"); }
  }

  // ---------- limpieza ----------
  function renderClean() {
    const c = S.cands || [];
    const el = $("#clean");
    if (!c.length) {
      el.innerHTML = `<div class="empty">${ic("check")}<b>No hay nada evidente que limpiar</b><p>No se han encontrado temporales, cachés ni descargas viejas en lo analizado.</p></div>`;
      return;
    }
    const safe = sizeOf("seguro"), review = sizeOf("revisar"), bin = sizeOf("papelera");
    const groups = [["seguro", "Seguro de borrar", "Se regeneran solos · se borran directamente, sin pasar por la papelera"], ["papelera", "Papelera", "Ya lo tiraste, pero sigue ocupando hasta que la vacíes"], ["revisar", "Revisa antes de borrar", "Puede que aún los quieras: mira dónde están"], ["info", "Para que lo sepas", "Ocupan mucho, pero no se borran desde aquí"]];
    const only = S.scan && !S.scan.isDrive ? " (solo dentro de esta carpeta)" : "";
    let html = `<div class="clean-head${safe > 0 ? "" : " none"}"><div class="tile">${ic("broom")}</div><div class="txt">` + (safe > 0
      ? `<h2>Puedes liberar ${fmtBytes(safe)} sin riesgo</h2><p>Temporales y cachés de lo que has analizado${only}. Marca lo que quieras y pulsa limpiar.</p>`
      : `<h2>No hay nada seguro que borrar</h2><p>${review > 0 ? `Pero revisa estos ${fmtBytes(review)}: puede que ya no los quieras${only}.` : bin > 0 ? `Lo que sí puedes vaciar es la papelera: ${fmtBytes(bin)}.` : "Lo que ves aquí abajo es solo para que lo sepas."}</p>`) + `</div></div>`;
    for (const [lvl, title, sub] of groups) {
      const items = c.filter((x) => x.level === lvl);
      if (!items.length) continue;
      html += `<div class="group-t"><span>${title}</span><span style="color:var(--dim);font-weight:500">${sub}</span><span class="gl"></span></div><div class="cards">`;
      html += items.map((x, i) => cardHTML(x, i)).join("");
      html += `</div>`;
    }
    if (c.some((x) => x.level === "seguro" || x.level === "revisar")) html += `<div class="clean-foot"><div class="sum" id="clean-sum"></div><button class="btn primary" id="clean-go">${ic("broom")}Limpiar lo marcado</button></div>`;
    el.innerHTML = html;
    $$("#clean .card").forEach((card) => {
      const id = card.dataset.id;
      $(".card-top", card).addEventListener("click", (e) => {
        if (e.target.closest("[data-empty]")) { askEmptyBin(); return; }
        if (e.target.closest("[data-ck]")) {
          if (S.cleanSel.has(id)) S.cleanSel.delete(id); else S.cleanSel.add(id);
          card.classList.toggle("on", S.cleanSel.has(id));
          $("[data-ck]", card).classList.toggle("on", S.cleanSel.has(id));
          $("[data-ck]", card).setAttribute("aria-checked", S.cleanSel.has(id));
          updateCleanSum();
          return;
        }
        card.classList.toggle("open");
        if (card.classList.contains("open")) S.openCards.add(id); else S.openCards.delete(id);
        $(".exp", card).setAttribute("aria-expanded", S.openCards.has(id));
      });
      $$("[data-reveal]", card).forEach((b) => b.addEventListener("click", (e) => {
        e.stopPropagation();
        api.RevealPath(b.dataset.reveal).catch((er) => toast(String(er), "error"));
      }));
      $$("[data-goto]", card).forEach((b) => b.addEventListener("click", (e) => {
        e.stopPropagation();
        setTab("explorar");
        go(+b.dataset.goto);
      }));
    });
    if ($("#clean-go")) $("#clean-go").addEventListener("click", askClean);
    updateCleanSum();
  }
  function cardHTML(x, i) {
    const on = S.cleanSel.has(x.id);
    const open = S.openCards.has(x.id);
    const where = (x.where || []).map((w) => `<div class="where"><span class="wp" title="${esc(w.path)}">${esc(w.path)}</span><span class="wz">${fmtBytes(w.size)}</span>
      ${w.id >= 0 ? `<button class="ibtn" data-goto="${w.id}" title="Ver en TurboCUT">${ic("enter")}</button>` : `<button class="ibtn" data-reveal="${esc(w.path)}" title="Abrir en el Explorador">${ic("reveal")}</button>`}</div>`).join("");
    const rest = x.whereMore ? `<div class="note">y ${count(x.whereMore)} ${x.whereMore === 1 ? "sitio" : "sitios"} más</div>` : "";
    const bin = x.level === "papelera", mark = !bin && x.level !== "info";
    const what = bin ? some(x.count, "elemento", "elementos") : x.count ? count(x.count) + (x.count === 1 ? " archivo" : " archivos") : "";
    return `<div class="card${on ? " on" : ""}${open ? " open" : ""}" data-id="${esc(x.id)}" data-level="${x.level}" style="animation-delay:${i * 0.03}s">
      <div class="card-top">
        ${mark ? `<button class="ck${on ? " on" : ""}" data-ck role="checkbox" aria-checked="${on}" aria-label="${esc(x.title)}">${ic("check")}</button>` : "<span></span>"}
        <div class="tile ${x.level}">${ic(x.icon)}</div>
        <div class="ct"><b>${esc(x.title)}${cardTag(x)}</b><p>${esc(x.desc)}${bin && x.when ? ` Lo último lo tiraste ${ago(x.when)}.` : ""}</p></div>
        ${bin ? `<button class="btn ghost sm" data-empty>${ic("trash")}Vaciar…</button>` : ""}
        <div class="cs"><b>${fmtBytes(x.size)}</b><span>${what}</span></div>
        <button class="ibtn exp" title="Dónde está" aria-expanded="${open}">${ic("chevd")}</button>
      </div>
      <div class="card-body">${x.tip ? `<div class="tipline">${esc(x.tip)}</div>` : ""}${where || `<div class="note">${x.level === "info" ? "" : "Sin ubicaciones"}</div>`}${rest}</div>
    </div>`;
  }
  function cardTag(x) {
    if (x.level === "revisar" && !x.permanent) return `<span class="lvl info" title="Podrás recuperarlo desde la papelera">a la papelera</span>`;
    if (x.level === "revisar" && x.permanent) return `<span class="lvl perm" title="No pasa por la papelera">se borra directamente</span>`;
    return "";
  }
  function updateCleanSum() {
    const c = (S.cands || []).filter((x) => S.cleanSel.has(x.id));
    const tot = c.reduce((s, x) => s + x.size, 0);
    const el = $("#clean-sum");
    if (el) el.innerHTML = c.length ? `<b>${fmtBytes(tot)}</b> marcados en ${c.length} ${c.length === 1 ? "grupo" : "grupos"}` : "Marca algún grupo para limpiarlo";
    const b = $("#clean-go");
    if (b) b.disabled = !c.length;
  }

  // ---------- qué ha crecido ----------
  async function loadGrowth() {
    const el = $("#grow");
    let dates = [];
    try { S.growth = await api.Growth(); dates = await api.Dates(); } catch (e) { el.innerHTML = ""; return; }
    const g = S.growth;
    if (!g.prevTime && !S.info.settings.history) {
      el.innerHTML = `<div class="empty">${ic("history")}<b>«Recordar escaneos» está apagado</b><p>Para saber qué ha crecido, TurboCUT tiene que guardar el tamaño de las carpetas grandes de cada análisis. Al encenderlo se guarda ya el de ahora.</p><button class="btn primary sm" id="grow-on">${ic("history")}Encenderlo</button></div>`;
      $("#grow-on").addEventListener("click", async () => {
        try {
          S.info.settings = await api.SaveSettings({ ...S.info.settings, history: true });
          S.scan = await api.Summary();
          await loadGrowth();
        } catch (e) { toast(String(e), "error"); }
      });
      return;
    }
    if (!g.prevTime) {
      el.innerHTML = `<div class="empty">${ic("history")}<b>Todavía no hay con qué comparar</b><p>TurboCUT recuerda el tamaño de las carpetas grandes cada vez que analizas. La próxima vez que analices ${esc(S.scan.root)} verás aquí qué ha crecido y qué ha bajado.</p></div>`;
      return;
    }
    const up = g.items.filter((x) => x.delta > 0), down = g.items.filter((x) => x.delta < 0);
    const tot = (S.scan.scanned || 0);
    const row = (x) => {
      const name = x.path.split("\\").filter(Boolean).pop() || x.path;
      return `<div class="grow-row${x.gone ? " gone" : ""}" ${x.id >= 0 ? `role="button" tabindex="0" data-id="${x.id}"` : ""} title="${esc(x.path)}">
        <span class="gn">${esc(name)}${x.new ? ' <span class="dl new">nueva</span>' : ""}${x.gone ? ' <span class="dl down">ya no existe</span>' : ""}</span>
        <div class="gd"><b>${x.delta > 0 ? "+" : "−"}${fmtBytes(Math.abs(x.delta))}</b><span>${x.gone ? "" : "ahora " + fmtBytes(x.size)}</span></div>
        <span class="gp">${esc(x.path)}</span></div>`;
    };
    const pos = $("#g-dates") ? $("#g-dates").scrollLeft : null;
    el.innerHTML = datesHTML(dates, g.prevTime) + `<p class="grow-note">Comparado con el análisis del <b>${dtfLong.format(new Date(g.prevTime * 1000))}</b> (${ago(g.prevTime)}).</p>
      ${g.note ? `<p class="grow-note warn">${esc(g.note)}</p>` : ""}
      <div class="gcols">
        <div class="gcol up"><h3>${ic("tup")}Ha crecido</h3>${up.map(row).join("") || `<div class="note">Nada ha crecido de forma notable.</div>`}</div>
        <div class="gcol down"><h3>${ic("tdown")}Ha bajado</h3>${down.map(row).join("") || `<div class="note">Nada ha bajado de forma notable.</div>`}</div>
      </div>`;
    $$("#grow .grow-row[data-id]").forEach((r) => r.addEventListener("click", () => { setTab("explorar"); go(+r.dataset.id); }));
    const strip = $("#g-dates");
    if (!strip) return;
    const on = $("button.on", strip);
    if (pos != null) strip.scrollLeft = pos;
    else if (on) strip.scrollLeft = on.offsetLeft - strip.clientWidth / 2 + on.clientWidth / 2;
    $$("button[data-t]", strip).forEach((b) => b.addEventListener("click", () => compareWith(+b.dataset.t)));
  }
  /** Las fechas guardadas de este disco y, encima, el espacio que quedaba libre en cada una. */
  function datesHTML(dates, prev) {
    const past = dates.filter((d) => !d.current);
    if (past.length < 2) return "";
    const day = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" }), year = new Date().getFullYear();
    const label = (t) => { const d = new Date(t * 1000); return day.format(d).replace(".", "") + (d.getFullYear() !== year ? " " + d.getFullYear() : ""); };
    const same = (d, i) => dates.some((x, j) => j !== i && label(x.time) === label(d.time));
    const W = 104, H = 46, pts = dates.map((d, i) => ({ d, x: i * W + W / 2 })).filter((p) => p.d.free > 0);
    let line = "";
    if (pts.length > 1) {
      const lo = Math.min(...pts.map((p) => p.d.free)), hi = Math.max(...pts.map((p) => p.d.free)), span = hi - lo || 1;
      for (const p of pts) p.y = H - 7 - (p.d.free - lo) / span * (H - 14);
      line = `<svg class="g-line" width="${dates.length * W}" height="${H}" viewBox="0 0 ${dates.length * W} ${H}" aria-hidden="true"><polyline points="${pts.map((p) => p.x + "," + p.y.toFixed(1)).join(" ")}"/>${pts.map((p) => `<circle cx="${p.x}" cy="${p.y.toFixed(1)}" r="${p.d.time === prev || p.d.current ? 4 : 2.5}"/>`).join("")}</svg>`;
    }
    return `<div class="g-dates"><div class="g-cap"><span>Comparar con</span>${line ? "<span>La línea es el espacio que quedaba libre</span>" : ""}</div><div class="g-strip" id="g-dates"><div style="width:${dates.length * W}px">${line}<div class="g-btns">${dates.map((d, i) => `<button ${d.current ? "disabled" : `data-t="${d.time}"`} class="${d.time === prev && !d.current ? "on" : ""}" title="${esc(dtfLong.format(new Date(d.time * 1000)))}">
      <b>${d.current ? "Ahora" : label(d.time)}${!d.current && same(d, i) ? `<i>${new Date(d.time * 1000).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}</i>` : ""}</b><span>${d.free > 0 ? fmtBytes(d.free) + " libres" : "&nbsp;"}</span></button>`).join("")}</div></div></div></div>`;
  }
  /** Otra fecha: cambian esta lista y las flechas de «Carpetas». */
  async function compareWith(t) {
    try {
      S.scan = await api.CompareWith(t);
      await loadGrowth();
      const b = $(`#g-dates button[data-t="${t}"]`);
      if (b) b.focus({ preventScroll: true });
      await go(S.cur, { push: false, path: S.curPath, keep: true });
    } catch (e) { toast(String(e), "error"); }
  }

  // ---------- borrar ----------
  const SYS = /^[a-z]:\\(windows|program files|program files \(x86\)|programdata|recovery|boot|system volume information|\$recycle\.bin|\$windows\.~bt|\$winreagent)(\\|$)/i;
  const USERS = /^[a-z]:\\users(\\[^\\]+)?(\\appdata)?$/i;
  let pendingDel = null;

  function askDelete(items, perm = false) {
    if (!items.length) return;
    items = topmost(items);
    pendingDel = { kind: "items", items };
    const total = items.reduce((s, x) => s + x.size, 0);
    const n = items.length;
    const nd = items.filter((x) => x.dir).length, nf = n - nd;
    const what = [nf ? `${count(nf)} ${nf === 1 ? "archivo" : "archivos"}` : "", nd ? `${count(nd)} ${nd === 1 ? "carpeta" : "carpetas"}` : ""].filter(Boolean).join(" y ");
    $("#del-title").textContent = n === 1 ? `¿Borrar «${items[0].name}»?` : `¿Borrar ${what}?`;
    const shown = items.slice().sort((a, b) => b.size - a.size).slice(0, 2000);
    $("#del-list").innerHTML = shown.map((x) => `<div class="del-it">${x.dir ? `<div class="ic dir">${ic("folder")}</div>` : `<div class="ic file" style="--cc:${catColor(x.cat || 0)}">${ic(catIcons[x.cat || 0])}</div>`}
      <div style="min-width:0"><div class="t">${esc(x.name)}</div><div class="p">${esc(x.path)}</div></div><span class="z">${fmtBytes(x.size)}</span></div>`).join("") +
      (n > shown.length ? `<div class="del-more">y ${count(n - shown.length)} más…</div>` : "");
    $("#del-total").innerHTML = `<span id="del-when"></span><b>${fmtBytes(total)}</b>`;
    const risky = items.filter((x) => SYS.test(x.path) || USERS.test(x.path) || (x.flags & 32));
    const all = new Set(items.map((x) => x.path.toLowerCase())), dirs = dirsOf(items.filter((x) => !risky.includes(x)));
    const mine = (S.info.yours || []).filter((y) => all.has(y.path.toLowerCase()) || insideOf(dirs, y.path)).map((y) => "«" + y.name + "»");
    const last = lastCopies(items), warn = $("#del-warn");
    warn.hidden = !risky.length && !mine.length && !last.length;
    warn.innerHTML = (mine.length ? `<p><b>Aquí está todo lo tuyo:</b> con esto ${mine.length === 1 ? "se va entera tu carpeta" : "se van enteras tus carpetas"} ${esc(listText(mine))}, con todo lo que has ido guardando. Si solo sobra una parte, entra y borra eso.</p>` : "") +
      (risky.length ? `<p><b>Cuidado:</b> ${risky.length === 1 ? "«" + esc(risky[0].name) + "» es" : count(risky.length) + " elementos son"} del sistema o de tu perfil de usuario. Borrarlo puede romper Windows o programas instalados.</p>` : "") +
      (last.length ? `<p><b>No quedaría ninguna copia</b> de «${esc(last[0])}»${last.length > 1 ? ` ni de ${last.length === 2 ? "otro archivo" : `otros ${count(last.length - 1)} archivos`}` : ""}: has marcado todas.</p>` : "") +
      (risky.length || mine.length ? `<label><input type="checkbox" id="del-risk"> Sé lo que hago, bórralo igualmente</label>` : "");
    if ($("#del-risk")) $("#del-risk").addEventListener("change", updateDelBtn);
    $("#del-perm-row").hidden = false;
    $("#del-perm").checked = perm;
    updateDelBtn();
    openModal("#m-delete");
  }
  /** Los archivos repetidos de los que, borrando eso, no quedaría ninguno. */
  function lastCopies(items) {
    if (!DUP.res) return [];
    const ids = new Set(items.map((x) => x.id)), dirs = dirsOf(items);
    return DUP.res.groups.filter((g) => g.files.every((f) => ids.has(f.id) || insideOf(dirs, f.path + "\\" + f.name))).map((g) => g.files[0].name);
  }
  const listText = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " y " + a[a.length - 1]);
  function updateDelBtn() {
    const perm = $("#del-perm").checked;
    const risk = $("#del-risk");
    const blocked = !$("#del-warn").hidden && risk && !risk.checked;
    const b = $("#del-go");
    if (pendingDel && pendingDel.kind !== "items") return;
    b.innerHTML = perm ? ic("trash") + "Borrar para siempre" : ic("trash") + "Enviar a la papelera";
    b.disabled = blocked;
    $("#del-when").textContent = perm ? "Espacio que se libera" : "Espacio que se libera, al vaciar la papelera";
    $("#del-note").textContent = perm ? "No se podrá recuperar." : "Podrás recuperarlo con «Deshacer» o desde la papelera.";
  }
  $("#del-perm").addEventListener("change", updateDelBtn);

  function askClean() {
    const c = (S.cands || []).filter((x) => S.cleanSel.has(x.id));
    if (!c.length) return;
    const skip = new Set(); // lo que se quita a mano de la lista
    pendingDel = { kind: "clean", ids: c.map((x) => x.id), skip };
    $("#del-title").textContent = `¿Limpiar ${c.length === 1 ? "«" + c[0].title + "»" : c.length + " grupos"}?`;
    $("#del-list").innerHTML = c.map((x) => `<div class="del-it"><div class="tile ${x.level}" style="width:28px;height:28px;border-radius:8px">${ic(x.icon)}</div>
      <div style="min-width:0"><div class="t">${esc(x.title)}</div><div class="p" style="direction:ltr">${x.permanent ? "se borra directamente" : "va a la papelera"}</div></div><span class="z">${fmtBytes(x.size)}</span></div>` +
      (x.items || []).map((f) => `<button class="del-it sub" role="checkbox" aria-checked="true" data-id="${f.id}" data-size="${f.size}" title="Quitar o poner en la lista"><span class="ck on">${ic("check")}</span>
      <span class="n"><span class="t">${esc(f.name)}</span><span class="p">${esc(f.path)}</span></span><span class="z">${fmtBytes(f.size)}</span></button>`).join("") +
      (x.itemsMore ? `<div class="del-more">y ${count(x.itemsMore)} más pequeños…</div>` : "")).join("");
    const review = c.filter((x) => x.level === "revisar");
    const warn = $("#del-warn");
    warn.hidden = !review.length;
    if (review.length) warn.innerHTML = `<b>Revisa:</b> ${review.map((x) => esc(x.title)).join(", ")} ${review.length === 1 ? "puede tener" : "pueden tener"} cosas que aún quieras.`;
    $("#del-perm-row").hidden = true;
    $("#del-note").textContent = "Lo que esté en uso por algún programa se salta solo; no pasa nada.";
    const paint = () => {
      const all = c.reduce((s, x) => s + x.size, 0), items = c.flatMap((x) => x.items || []);
      const total = all - items.reduce((s, f) => s + (skip.has(f.id) ? f.size : 0), 0);
      const bin = c.filter((x) => !x.permanent).reduce((s, x) => s + x.size - (x.items || []).reduce((t, f) => t + (skip.has(f.id) ? f.size : 0), 0), 0);
      $("#del-total").innerHTML = `<span>Espacio que se libera${bin > 0 ? (bin === total ? ", al vaciar la papelera" : " (una parte, al vaciar la papelera)") : ""}</span><b>${fmtBytes(total)}</b>`;
      const b = $("#del-go");
      b.disabled = !c.some((x) => !(x.items || []).length || x.itemsMore || x.items.some((f) => !skip.has(f.id)));
      b.innerHTML = ic("broom") + "Limpiar " + fmtBytes(total);
    };
    $$("#del-list .sub").forEach((r) => r.addEventListener("click", () => {
      const id = +r.dataset.id, on = skip.has(id);
      if (on) skip.delete(id); else skip.add(id);
      $(".ck", r).classList.toggle("on", on);
      r.setAttribute("aria-checked", on);
      paint();
    }));
    paint();
    openModal("#m-delete");
  }

  async function askEmptyBin() {
    let b;
    try { b = await api.Bin(); } catch (e) { toast(String(e), "error"); return; }
    if (!b.items) { toast("La papelera ya está vacía"); return; }
    pendingDel = { kind: "bin" };
    const name = "Papelera de " + b.drive.replace(/\\$/, "");
    $("#del-title").textContent = `¿Vaciar la papelera de ${b.drive.replace(/\\$/, "")}?`;
    $("#del-list").innerHTML = `<div class="del-it"><div class="tile" style="width:28px;height:28px;border-radius:8px">${ic("trash")}</div>
      <div style="min-width:0"><div class="t">${esc(name)}</div><div class="p" style="direction:ltr">${count(b.items)} ${b.items === 1 ? "elemento" : "elementos"}${b.when ? ", lo último de " + ago(b.when) : ""}: también lo que ya hubiera de antes</div></div><span class="z">${fmtBytes(b.size)}</span></div>`;
    $("#del-total").innerHTML = `<span>Espacio que se libera</span><b>${fmtBytes(b.size)}</b>`;
    $("#del-warn").hidden = true;
    $("#del-perm-row").hidden = true;
    $("#del-note").textContent = "No se podrá recuperar.";
    const go = $("#del-go");
    go.disabled = false;
    go.innerHTML = ic("trash") + "Vaciar la papelera";
    openModal("#m-delete");
  }

  $("#del-go").addEventListener("click", async () => {
    const p = pendingDel;
    if (!p) return;
    openBasket(false);
    pendingDel = null;
    closeModal($("#m-delete"));
    try {
      let res;
      if (p.kind === "clean") {
        res = await api.Clean(p.ids, [...p.skip]);
        p.ids.forEach((id) => S.cleanSel.delete(id));
      } else if (p.kind === "bin") {
        res = await api.EmptyBin();
      } else {
        res = await api.Delete(p.items.map((x) => x.id), $("#del-perm").checked);
        p.items.forEach((x) => S.sel.delete(x.id));
      }
      await afterDelete(res, p.kind === "clean");
    } catch (e) { toast(String(e), "error"); }
  });

  const failHTML = (f) => `<div class="fail"><div class="fp">${esc(f.path)}</div><div class="fr">${esc(f.reason)}</div>${f.apps && f.apps.length ? `<div class="fa">${f.apps.map((a) => `<span>${esc(a)}</span>`).join("")}</div><div class="fr">Cierra ${f.apps.length === 1 ? "ese programa" : "esos programas"} y vuelve a intentarlo.</div>` : ""}</div>`;
  /** Qué ha pasado, sin decir que está libre lo que sigue ocupando sitio. */
  function deleteText(res, clean) {
    const t = [];
    if (res.freed > 0) t.push(`Liberados ${fmtBytes(res.freed)}.`);
    if (res.binned > 0) t.push(`En la papelera: ${fmtBytes(res.binned)}. ${res.freed > 0 ? "Eso queda" : "El espacio queda"} libre al vaciarla.`);
    if (res.linked > 0) t.push(res.linked === 1 ? "Un archivo sigue en el disco con otro nombre: no libera espacio hasta borrarlos todos." : `${count(res.linked)} archivos siguen en el disco con otro nombre: no liberan espacio hasta borrarlos todos.`);
    if (!t.length && res.deleted > 0) t.push(res.deleted === 1 ? "Borrado." : `${count(res.deleted)} borrados.`);
    if (res.cancelled) t.push(res.deleted > 0 ? "El resto lo has cancelado." : "Cancelado: no se ha borrado nada.");
    if (clean && res.kept > 0) t.push(res.kept === 1 ? "Un elemento estaba en uso o es de hace poco y se ha dejado." : `${count(res.kept)} elementos estaban en uso o son de hace poco y se han dejado.`);
    return t.join(" ") || "No había nada que borrar";
  }

  async function afterDelete(res, clean) {
    S.scan = res.info;
    renderSelbar();
    await syncUndo();
    const failed = res.failed || [];
    if (failed.length) {
      const some = res.freed > 0 || res.binned > 0 || res.deleted > 0;
      $("#res-title").textContent = some ? "Hecho, con algunos avisos" : "No se pudo borrar";
      $("#res-body").innerHTML = `<div class="res-big">${fmtBytes(res.freed || res.binned || 0)}</div><div class="res-sub">${!res.freed && res.binned > 0 ? "en la papelera" : "liberados"} · ${count(res.deleted)} ${res.deleted === 1 ? "borrado" : "borrados"} · ${count(failed.length)} con problemas</div>` +
        failed.map(failHTML).join("");
      openModal("#m-result");
    } else {
      const acts = res.undo ? [{ label: "Deshacer", fn: () => undoDelete(res.undo.id) }] : [];
      if (res.binned > 0) acts.push({ label: "Vaciar la papelera…", fn: askEmptyBin });
      toast(deleteText(res, clean), "ok", acts);
    }
    await afterDisk();
  }
  /** Algo ha cambiado en el disco: se vuelve a pintar todo lo que se ve, sin moverse del sitio. */
  async function afterDisk(focus = null) {
    renderDisk();
    renderPills();
    S.cands = null;
    S.growth = null;
    checkMove.key = null;
    await resync();
    await go(S.cur, { push: false, path: S.curPath, keep: true, focus });
    if (S.tab === "buscar" && FIND.scope !== "here") runFind(true);
    if (S.tab === "duplicados") renderDupes();
    if (S.tab === "programas") loadPrograms(true); else PROG.list = null;
    if (S.tab === "crecido") loadGrowth();
    loadCleanupSummary();
  }

  // ---------- deshacer ----------
  async function syncUndo() {
    try { S.undo = await api.LastUndo(); } catch { S.undo = null; }
  }
  let undoing = false;
  async function undoDelete(id) {
    if (undoing) return;
    undoing = true;
    try {
      let r = await api.Undo(id, "");
      if (r.conflicts.length) {
        const n = r.conflicts.length, all = r.undo ? r.undo.items : n;
        const how = await ask(n === 1 ? `Ya hay otro «${baseName(r.conflicts[0])}»` : `Ya hay otras ${count(n)} cosas con esos nombres`,
          `<p class="say">${n === 1 ? "Después de borrarlo ha aparecido otra cosa con el mismo nombre en su carpeta" : "Después de borrarlas han aparecido otras con el mismo nombre en sus carpetas"}. ${n === 1 ? "La de ahora no se toca" : "Las de ahora no se tocan"}.</p>
          <div class="del-list">${r.conflicts.slice(0, 50).map((p) => `<div class="del-it"><div class="ic file">${ic("file")}</div><div style="min-width:0"><div class="t">${esc(baseName(p))}</div><div class="p">&lrm;${esc(parentPath(p))}&lrm;</div></div><span></span></div>`).join("")}${n > 50 ? `<div class="del-more">y ${count(n - 50)} más…</div>` : ""}</div>`,
          [{ v: "dejar", label: all > n ? "Devolver solo lo demás" : "Dejarlo en la papelera" }, { v: "nombre", label: "Devolver con otro nombre", cls: "primary" }]);
        if (!how || how === "dejar" && all === n) return;
        r = await api.Undo(id, how);
      }
      if (r.info && r.info.root) S.scan = r.info;
      S.undo = r.undo;
      const t = [];
      if (r.restored) t.push(`${r.restored === 1 ? `«${baseName(r.paths[0])}» ha vuelto` : count(r.restored) + " elementos han vuelto"} a su sitio.`);
      if (r.renamed) t.push(r.renamed === 1 ? "Con otro nombre, porque el suyo estaba ocupado." : `${count(r.renamed)} con otro nombre, porque el suyo estaba ocupado.`);
      if (r.left) t.push(r.left === 1 ? "Uno sigue en la papelera." : `${count(r.left)} siguen en la papelera.`);
      if (r.gone) t.push(r.gone === 1 ? "Uno ya no estaba en la papelera." : `${count(r.gone)} ya no estaban en la papelera.`);
      if (r.failed.length) showFails("No todo ha podido volver", t.join(" "), r.failed);
      else toast(t.join(" ") || "Ya no está en la papelera: no se puede devolver", r.restored ? "ok" : "error");
      let focus = null;
      if (r.paths.length && S.tab === "explorar" && parentPath(r.paths[0]).toLowerCase() === S.curPath.replace(/\\$/, "").toLowerCase()) focus = await api.Locate(r.paths[0]);
      await afterDisk(focus);
    } catch (e) {
      toast(String(e), "error");
      await syncUndo();
      renderDisk();
    } finally { undoing = false; }
  }
  function showFails(title, text, failed) {
    $("#res-title").textContent = title;
    $("#res-body").innerHTML = (text ? `<p class="say">${esc(text)}</p>` : "") + failed.map(failHTML).join("");
    openModal("#m-result");
  }

  // ---------- menú contextual ----------
  let ctxReq = 0;
  /** it: sobre qué se ha pulsado (null: el hueco de la lista). Si está marcado, el menú vale para todo lo marcado. */
  async function showCtx(x, y, it, L) {
    const req = ++ctxReq, m = $("#ctx");
    m.hidden = true;
    const many = !!it && S.sel.size > 1 && S.sel.has(it.id), what = many ? topmost([...S.sel.values()]) : it ? [it] : [];
    const ids = what.map((v) => v.id), list = L && L.items.length ? L : null;
    let can = null;
    // Lo que no se puede hacer con esto no sale. Si tarda, se enseña sin ello: el menú no cambia ya abierto.
    if (it) can = await Promise.race([api.MenuFor(ids).catch(() => null), new Promise((r) => setTimeout(r, 400, null))]);
    if (req !== ctxReq || openedModal() || S.view !== "results") return;
    can = can || {};
    const b = (a, icon, text, cls = "") => `<button role="menuitem" data-a="${a}"${cls ? ` class="${cls}"` : ""}>${ic(icon)}${text}</button>`;
    const one = it && !many, view = one && !it.dir && L === (listOf(S.tab) || {}).state && L.items[L.focus] && L.items[L.focus].id === it.id;
    const g = [
      one ? (it.dir ? b("enter", "enter", "Entrar en la carpeta") : b("open", "play", "Abrir") + (view ? b("view", "eye", "Ver en grande") : "")) + b("reveal", "reveal", "Mostrar en el Explorador") : "",
      (one ? b("copy", "copy", "Copiar ruta") + (it.dir ? b("refresh", "refresh", "Volver a leer esta carpeta") : "") : many ? b("copyall", "copy", "Copiar las rutas") : "") +
        (one && can.know ? b("know", "help", "¿Qué es esto?") : ""),
      (can.move ? b("move", "enter", "Mover a otro disco…") : "") + (one && can.compress ? b("zip", "zip", "Comprimir sin borrar…") : "") +
        (many ? b("savesel", "list", "Guardar lista de lo marcado…") : list ? b("save", "list", "Guardar esta lista…") : ""),
      it ? b("del", "trash", "Enviar a la papelera…", "danger") + b("perm", "trash", "Borrar para siempre…", "danger") : "",
    ].filter(Boolean);
    const total = what.reduce((s, v) => s + v.size, 0);
    m.innerHTML = (it ? `<div class="ch">${many ? some(S.sel.size, "elemento", "elementos") : esc(it.name)} · ${fmtBytes(total)}</div>` : "") + g.join("<hr>");
    m.hidden = false;
    const app = $("#app").getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, app.width - m.offsetWidth - 8)) + "px";
    m.style.top = Math.max(8, Math.min(y, app.height - m.offsetHeight - 8)) + "px";
    m.back = document.activeElement;
    $("button", m).focus({ preventScroll: true });
    $$("button", m).forEach((btn) => btn.addEventListener("click", async () => {
      hideCtx();
      const a = btn.dataset.a;
      try {
        if (a === "enter") { if (S.tab !== "explorar") setTab("explorar"); go(it.id); }
        if (a === "open") await api.Open(it.id);
        if (a === "view") openView(it);
        if (a === "reveal") await api.Reveal(it.id);
        if (a === "copy") { await api.CopyPath(it.id); toast("Ruta copiada"); }
        if (a === "copyall") { await api.CopyPaths([...S.sel.keys()]); toast(some(S.sel.size, "ruta copiada", "rutas copiadas")); }
        if (a === "refresh") await refreshFolder(it.id);
        if (a === "know") await whatIs(can.know, it);
        if (a === "move") await askMove(what);
        if (a === "zip") await askCompress(it);
        if (a === "savesel") await saveList([...S.sel.keys()], "Lo marcado en TurboCUT");
        if (a === "save") await saveList(L.more ? [] : L.items.map((v) => v.id), listName());
        if (a === "del") askDelete(what);
        if (a === "perm") askDelete(what, true);
      } catch (e) { toast(String(e), "error"); }
    }));
  }
  function hideCtx() {
    const m = $("#ctx");
    ctxReq++;
    if (m.hidden) return;
    const mine = m.contains(document.activeElement);
    m.hidden = true;
    if (mine && m.back && m.back.isConnected) m.back.focus({ preventScroll: true });
  }
  $("#ctx").addEventListener("keydown", (e) => {
    const all = $$("#ctx button"), i = all.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to == null && e.key !== "Tab") return;
    e.preventDefault();
    e.stopPropagation();
    if (to != null) all[to].focus();
  });
  const listName = () => (S.tab === "buscar" ? "Búsqueda de TurboCUT" : S.tab === "grandes" ? "Archivos más grandes de " + curName() : curName()).replace(/:/g, "");
  /** Guarda en una hoja de cálculo lo que se ve (sin ids: la carpeta entera, aunque aún no se haya pedido toda) o lo marcado. */
  async function saveList(ids, name) {
    const path = await api.SaveList(ids, S.cur, name);
    if (path) toast(`Lista guardada: ${baseName(path)}`, "ok", { label: "Ver dónde está", fn: () => api.RevealPath(path).catch((e) => toast(String(e), "error")) });
  }

  // ---------- preguntas y explicaciones ----------
  let askEnd = null;
  /** Enseña una pregunta y espera: devuelve el valor del botón pulsado, o null si se cierra. */
  function ask(title, body, buttons = [], cancel = "Cancelar") {
    if (askEnd) askEnd(null);
    return new Promise((done) => {
      askEnd = (v) => { askEnd = null; done(v); };
      $("#ask-title").textContent = title;
      $("#ask-body").innerHTML = body;
      $("#ask-foot").innerHTML = `<button class="btn ghost sm" data-close>${esc(cancel)}</button>` +
        buttons.map((b, i) => `<button class="btn ${b.cls || "ghost"} sm" data-i="${i}"${b.off ? " disabled" : ""}>${b.icon ? ic(b.icon) : ""}${esc(b.label)}</button>`).join("");
      $$("#ask-foot [data-i]").forEach((b) => b.addEventListener("click", () => {
        const end = askEnd, v = buttons[+b.dataset.i].v;
        askEnd = null;
        closeModal($("#m-ask"));
        if (end) end(v);
      }));
      openModal("#m-ask");
    });
  }

  const DEL_WORD = { no: ["lock", "No la borres"], ojo: ["alert", "Con cuidado"], si: ["check", "Se puede borrar"] };
  async function whatIs(key, it) {
    let w;
    try { w = await api.WhatIs(key); } catch (e) { toast(String(e), "error"); return; }
    const card = w.clean && (S.cands || []).find((c) => c.id === w.clean), b = [];
    if (card) b.push({ v: "limpieza", label: "Verlo en Limpieza", icon: "broom", cls: "primary" });
    else if (w.tab === "programas") b.push({ v: "programas", label: "Ver mis programas", cls: "primary" });
    else if (w.bin) b.push({ v: "bin", label: "Vaciar la papelera…", icon: "trash", cls: "primary" });
    const [icon, word] = DEL_WORD[w.del] || DEL_WORD.ojo;
    const v = await ask(w.title || it.name, `<p class="say">${esc(w.what)}</p><div class="wi ${esc(w.del)}">${ic(icon)}<div><b>${word}</b>${w.how ? `<p>${esc(w.how)}</p>` : ""}</div></div>`, b, "Entendido");
    if (v === "bin") askEmptyBin();
    if (v === "programas") setTab("programas");
    if (v === "limpieza") {
      S.openCards.add(card.id);
      setTab("limpieza");
      const c = $(`#clean .card[data-id="${CSS.escape(card.id)}"]`);
      if (c) { c.scrollIntoView({ block: "center" }); c.classList.add("flash"); }
    }
  }

  // ---------- algo largo en marcha (mover, comprimir) ----------
  const WORK = { copiando: "Copiando", quitando: "Quitando el original", mirando: "Mirando qué hay dentro", probando: "Probando con una muestra", comprimiendo: "Comprimiendo", descomprimiendo: "Descomprimiendo" };
  async function work(title, note, fn) {
    $("#w-title").textContent = title;
    $("#w-note").textContent = note;
    $("#w-name").innerHTML = "&nbsp;";
    $("#w-done").textContent = $("#w-left").textContent = "";
    $("#w-bar").classList.add("indet");
    $("#w-bar i").style.width = "";
    const c = $("#w-cancel");
    c.disabled = false; c.textContent = "Cancelar";
    openModal("#m-work", "#w-cancel");
    try { return await fn(); } finally { closeModal($("#m-work")); }
  }
  $("#w-cancel").addEventListener("click", () => {
    $("#w-cancel").disabled = true;
    $("#w-cancel").textContent = "Cancelando…";
    api.CancelWork();
  });
  rt.EventsOn("work", (p) => {
    if ($("#m-work").hidden) return;
    const f = p.total > 0 ? Math.min(1, p.done / p.total) : -1;
    $("#w-name").textContent = (WORK[p.phase] || "Trabajando") + (p.name ? ": " + p.name : "…");
    $("#w-bar").classList.toggle("indet", f < 0);
    $("#w-bar i").style.width = f < 0 ? "" : (f * 100).toFixed(1) + "%";
    $("#w-done").textContent = f < 0 ? (p.files ? some(p.files, "archivo", "archivos") : "") : `${fmtBytes(p.done)} de ${fmtBytes(p.total)}${p.of ? ` · ${count(p.files)} de ${some(p.of, "archivo", "archivos")}` : ""}`;
    $("#w-left").textContent = f > 0.03 && p.seconds > 4 ? "quedan unos " + aboutSecs(p.seconds * (1 - f) / f) : "";
  });
  const aboutSecs = (s) => (s < 60 ? Math.max(5, Math.ceil(s / 5) * 5) + " segundos" : s < 5400 ? some(Math.ceil(s / 60), "minuto", "minutos") : some(Math.round(s / 3600), "hora", "horas"));

  // ---------- mover a otro disco ----------
  let moving = null;
  async function askMove(items) {
    items = topmost(items);
    const ids = items.map((x) => x.id), p = await api.MovePlan(ids);
    if (p.why) { await ask("Esto es mejor dejarlo donde está", `<p class="say">${esc(p.why)}</p>`, [], "Entendido"); return; }
    moving = { ids, p, dest: (p.targets.find((t) => t.enough) || {}).path || "", own: "" };
    $("#mv-title").textContent = items.length === 1 ? `¿A qué disco muevo «${items[0].name}»?` : `¿A qué disco muevo estos ${count(items.length)} elementos?`;
    paintMove();
    openModal("#m-move", "#mv-body [aria-checked=true]");
  }
  function paintMove() {
    const { p, dest, own } = moving;
    const row = (path, icon, name, sub, free, off) => `<button class="mv" role="radio" aria-checked="${path === dest && !off}" data-path="${esc(path)}" ${off ? "disabled" : ""}><span class="rd"></span><span class="tile">${ic(icon)}</span>
      <span class="n"><b>${esc(name)}</b><small>${esc(sub)}</small></span><span class="z">${free}</span></button>`;
    $("#mv-body").innerHTML = `<p class="say">Son ${fmtBytes(p.size)}${p.files > 1 ? " en " + some(p.files, "archivo", "archivos") : ""}. Se copia, se comprueba que ha llegado igual y solo entonces se quita de aquí.</p>
      <div role="radiogroup" aria-label="Discos" class="mvs">${p.targets.map((t) => row(t.path, t.kind === "usb" ? "usb" : "drive", `${t.label || "Disco"} (${t.path.replace(/\\$/, "")})`, t.why || `Quedarían ${fmtBytes(t.free - p.size)} libres`, fmtBytes(t.free) + " libres", !t.enough)).join("")}
      ${own ? row(own, "folder", baseName(own) || own, own, "", false) : ""}</div>
      <button class="link" id="mv-pick">Elegir una carpeta…</button>${p.note ? `<div class="warn soft">${esc(p.note)}</div>` : ""}`;
    $("#mv-go").disabled = !dest;
    $$("#mv-body .mv").forEach((b) => b.addEventListener("click", () => { moving.dest = b.dataset.path; paintMove(); $("#mv-body [aria-checked=true]").focus(); }));
    $("#mv-pick").addEventListener("click", async () => {
      try {
        const d = await api.PickMoveFolder();
        if (d && moving) { moving.own = moving.dest = d; paintMove(); }
      } catch (e) { toast(String(e), "error"); }
    });
  }
  $("#mv-body").addEventListener("keydown", (e) => {
    const all = $$("#mv-body .mv:not([disabled])"), i = all.indexOf(document.activeElement);
    const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!d || i < 0) return;
    e.preventDefault();
    all[(i + d + all.length) % all.length].click();
  });
  $("#mv-go").addEventListener("click", async () => {
    const { ids, p, dest } = moving;
    try {
      closeModal($("#m-move"));
      const r = await work("Moviendo a " + dest, "Puedes cancelar cuando quieras: lo que no se haya movido entero se queda como estaba.", () => api.Move(ids, dest));
      if (r.info && r.info.root) S.scan = r.info;
      (r.removed || []).forEach((id) => S.sel.delete(id));
      renderSelbar();
      const done = r.moved ? `${r.moved === 1 ? `«${baseName(r.paths[0])}» está ahora en ${parentPath(r.paths[0])}` : `${count(r.moved)} elementos movidos a ${dest}`}. Aquí quedan ${fmtBytes(r.size)} más libres.` : "";
      if (r.failed.length) showFails(r.moved ? "No todo se ha podido mover" : "No se ha podido mover", done, r.failed);
      else if (r.cancelled) toast(done ? done + " El resto lo has cancelado y sigue donde estaba." : "Cancelado: todo sigue donde estaba");
      else toast(done, "ok", { label: "Ver dónde está", fn: () => api.RevealPath(r.paths[0]).catch((e) => toast(String(e), "error")) });
      if (r.moved) await afterDisk();
    } catch (e) { toast(String(e), "error"); }
  });

  // ---------- comprimir sin borrar ----------
  async function askCompress(it) {
    let p;
    try {
      p = await work("Mirando cuánto ahorraría", "Se prueba con una muestra. Todavía no se cambia nada.", () => api.CompressPlan(it.id));
    } catch (e) {
      if (String(e) !== "cancelado") throw e;
      return;
    }
    const b = [], worth = p.files > 0 && p.save > Math.max(10 << 20, p.onDisk * 0.02);
    if (p.done > 0) b.push({ v: "off", label: "Descomprimir", off: p.saved > p.free });
    if (worth) b.push({ v: "on", label: "Comprimir", icon: "zip", cls: "primary" });
    const body = (worth ? `<div class="res-big">≈ ${fmtBytes(p.save)}</div><div class="res-sub">es lo que ahorrarías, sin borrar nada: ahora ocupa ${fmtBytes(p.onDisk)}</div>
        <ul class="say"><li>Se abre y se usa igual que siempre, y desde este mismo menú vuelve a como estaba.</li>${p.programs ? "<li>Si es un juego, al actualizarse se descomprime en parte: habría que repetirlo. No lo hagas con juegos que usen DirectStorage (carga directa del disco): irían peor.</li>" : ""}</ul>`
      : `<p class="say">${p.done > 0 ? "Aquí ya está comprimido casi todo lo que se puede." : p.files > 0 ? `No merece la pena: solo ahorraría unos ${fmtBytes(Math.max(0, p.save))}.` : "Aquí no hay nada que comprimir: fotos, vídeos, música y archivos .zip ya vienen comprimidos."}</p>`) +
      (p.done > 0 ? `<div class="note">${some(p.done, "archivo ya está comprimido", "archivos ya están comprimidos")} y ${p.done === 1 ? "ahorra" : "ahorran"} ${fmtBytes(p.saved)}.${p.saved > p.free ? ` Para descomprimir hacen falta ${fmtBytes(p.saved)} libres y solo quedan ${fmtBytes(p.free)}.` : ""}</div>` : "");
    const v = await ask(worth ? `¿Comprimir «${it.name}»?` : `Comprimir «${it.name}»`, body, b, b.length ? "Cancelar" : "Entendido");
    if (!v) return;
    const on = v === "on";
    const r = await work(on ? `Comprimiendo «${it.name}»` : `Descomprimiendo «${it.name}»`, "Puedes cancelar cuando quieras: los archivos ya hechos se quedan así y los demás, como estaban.", () => api.Compress(it.id, on));
    if (r.info && r.info.root) S.scan = r.info;
    const t = [];
    if (on) t.push(r.saved > 0 ? `«${it.name}» ocupa ${fmtBytes(r.saved)} menos.` : "No se ha ahorrado nada.");
    else t.push(r.files ? `«${it.name}» está como antes de comprimirla.` : "No se ha descomprimido nada.");
    if (r.cancelled) t.push("El resto lo has cancelado.");
    if (r.skipped) t.push(`${some(r.skipped, "archivo se ha dejado como estaba", "archivos se han dejado como estaban")}: en uso o sin permiso.`);
    toast(t.join(" "));
    await afterDisk();
  }

  // ---------- ver un archivo antes de borrarlo ----------
  const VW = { cur: null, big: null, small: new Map(), req: 0 };
  const VIEW_WORD = { imagen: "Imagen", video: "Vídeo", audio: "Sonido", pdf: "PDF", texto: "Texto" };
  function viewFacts(it, v) {
    const ext = /.\.([^. ]{1,8})$/.exec(it.name);
    const f = [v && VIEW_WORD[v.kind] || (ext ? "Archivo " + ext[1].toUpperCase() : "Archivo")];
    if (v && v.width && v.height) f.push(`${v.width} × ${v.height}`);
    if (v && v.secs) f.push(fmtDur(v.secs));
    if (v && v.pages) f.push(some(v.pages, "página", "páginas"));
    f.push(fmtBytes(it.size));
    return f.join(" · ");
  }
  /** Arriba a la derecha, el archivo señalado. La miniatura solo se pide cuando el teclado para. */
  function syncView() {
    const l = S.view === "results" && listOf(S.tab), it = l ? l.focused() : null, el = $("#vista");
    if (!it || it.dir) { VW.cur = null; VW.req++; el.hidden = true; return; }
    const key = it.id + "/" + it.mtime + "/" + it.path;
    if (VW.cur && VW.cur.key === key) return;
    VW.cur = { ...it, key };
    VW.req++;
    paintView(it, VW.small.get(key));
    if (!VW.small.has(key)) askView(key);
  }
  const askView = debounce(async (key) => {
    if (!VW.cur || VW.cur.key !== key) return;
    const req = VW.req, it = VW.cur;
    let v = null;
    try { v = await api.Preview(it.id, false); } catch { return; }
    if (VW.small.size > 80) VW.small.clear();
    VW.small.set(key, v);
    if (req === VW.req) paintView(it, v);
  }, 260);
  function paintView(it, v) {
    const el = $("#vista");
    // Lo que no se suele poder enseñar (programas, .zip…), en pequeño. Se decide por el tipo, sin esperar
    // a la miniatura: si no, al llegar movería lo de debajo justo cuando se va a pulsar.
    const flat = !["imagen", "video", "documentos", "codigo"].includes((S.cats[it.cat] || {}).key) && !/\.(log|ini|cfg|conf|nfo|srt|vtt|inf|reg)$/i.test(it.name);
    const txt = !flat && v && v.kind === "texto";
    el.classList.toggle("flat", flat);
    el.hidden = false;
    el.innerHTML = `<button class="v-thumb${txt ? " txt" : ""}" id="v-big" title="Ver en grande">${v && v.img ? `<img src="${esc(v.img)}" alt="">` : txt ? `<pre>${esc(v.text.slice(0, 600))}</pre>` : ic(catIcons[it.cat] || "file")}</button>
      <div class="v-txt"><b title="${esc(it.path)}">${esc(it.name)}</b><span>${esc(viewFacts(it, v))}</span><span title="${esc(it.mtime ? dtfLong.format(new Date(it.mtime * 1000)) : "")}">Cambiado ${agoLong(it.mtime)}${v && v.cloud ? " · está en la nube" : ""}</span></div>`;
    $("#v-big").addEventListener("click", () => openView(it));
  }
  function openView(it) {
    openModal("#m-view", "#v-body");
    showBig(it);
  }
  async function showBig(it) {
    VW.big = it;
    const l = listOf(S.tab), [at, n] = l ? l.filePos() : [0, 0];
    $("#v-title").textContent = it.name;
    $("#v-info").textContent = viewFacts(it, VW.small.get(it.id + "/" + it.mtime + "/" + it.path)) + " · cambiado " + agoLong(it.mtime);
    $("#v-pos").textContent = n > 1 ? `${count(at)} de ${count(n)}` : "";
    $("#v-prev").disabled = at <= 1;
    $("#v-next").disabled = at >= n;
    paintMark();
    $("#v-body").innerHTML = `<div class="v-wait"><span class="spinner"></span></div>`;
    let v;
    try { v = await api.Preview(it.id, true); } catch (e) { v = { error: String(e) }; }
    if (VW.big !== it) return;
    if (!v.error) $("#v-info").textContent = viewFacts(it, v) + " · cambiado " + agoLong(it.mtime);
    const none = v.error || (v.cloud ? "Está solo en la nube: al abrirlo se descarga." : "No hay vista previa de este archivo.");
    $("#v-body").innerHTML = v.text ? `<pre>${esc(v.text)}${v.more ? "\n…" : ""}</pre>` : v.img && v.kind ? `<img src="${esc(v.img)}" alt="${esc(it.name)}">`
      : `<div class="empty">${v.img ? `<img src="${esc(v.img)}" alt="">` : ic(catIcons[it.cat] || "file")}<p>${esc(none)}</p></div>`;
    $("#v-body").scrollTop = 0;
  }
  function paintMark() {
    const on = S.sel.has(VW.big.id);
    $("#v-mark").innerHTML = on ? ic("x") + "Quitar de lo marcado" : ic("check") + "Marcar";
    $("#v-mark").classList.toggle("on", on);
  }
  function stepView(d) {
    const l = listOf(S.tab), it = l && l.nextFile(d);
    if (it) showBig(it);
  }
  function markView() {
    const it = VW.big;
    if (S.sel.has(it.id)) S.sel.delete(it.id); else S.sel.set(it.id, it);
    renderSelbar();
    renderAllSel();
    paintMark();
  }
  $("#v-prev").addEventListener("click", () => stepView(-1));
  $("#v-next").addEventListener("click", () => stepView(1));
  $("#v-mark").addEventListener("click", markView);
  $("#v-open").addEventListener("click", () => api.Open(VW.big.id).catch((e) => toast(String(e), "error")));
  $("#m-view").addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); stepView(e.key === "ArrowLeft" ? -1 : 1); }
    else if (e.key === " " && !e.target.closest("button")) { e.preventDefault(); markView(); }
  });

  // ---------- programas y juegos ----------
  const PROG = { list: null, icons: new Map(), wait: new Set(), req: 0 };
  async function loadPrograms(quiet) {
    if (PROG.list && !quiet) { renderPrograms(); return; }
    const req = ++PROG.req, el = $("#progs");
    if (!quiet) el.innerHTML = `<div class="empty"><span class="spinner"></span><p>Mirando qué hay instalado…</p></div>`;
    try {
      const list = await api.Programs();
      if (req !== PROG.req) return;
      PROG.list = list;
      renderPrograms();
    } catch (e) {
      if (req === PROG.req) el.innerHTML = `<div class="empty">${ic("alert")}<b>No se ha podido leer la lista de programas</b><p>${esc(String(e))}</p></div>`;
    }
  }
  function renderPrograms() {
    const el = $("#progs"), list = PROG.list, y = $("#p-programas").scrollTop;
    const at = el.contains(document.activeElement) && document.activeElement.closest(".pg"), key = at && at.dataset.key;
    const shop = `<p class="note">Las aplicaciones de la tienda de Microsoft no salen aquí: se quitan en <button class="link" id="pg-store">Configuración de Windows</button>.</p>`;
    if (!list.length) el.innerHTML = `<div class="empty">${ic("app")}<b>No hay programas que desinstalar</b>${shop}</div>`;
    else {
      const says = list.some((p) => !p.real && p.size > 0);
      el.innerHTML = `<div class="pane-head"><span><b>${count(list.length)}</b> ${list.length === 1 ? "programa o juego" : "programas y juegos, de mayor a menor"}</span></div>
        <div class="pgs">${list.map((p) => {
          const wait = PROG.wait.has(p.key), sub = [p.publisher || (p.kind === "steam" ? "Steam" : ""), p.when ? "instalado " + agoLong(p.when) : ""].filter(Boolean).join(" · ");
          return `<div class="pg" data-key="${esc(p.key)}"><span class="pi">${PROG.icons.get(p.key) ? `<img src="${esc(PROG.icons.get(p.key))}" alt="">` : ic(p.kind === "steam" ? "game" : "app")}</span>
            <span class="n"><b>${esc(p.name)}</b><small>${wait ? "Esperando a que acabe su desinstalador…" : esc(sub) || "&nbsp;"}</small></span>
            <span class="z"${p.real ? "" : ` title="${p.size > 0 ? "Lo que dice Windows: su carpeta no está en lo analizado" : "Windows no dice cuánto ocupa"}"`}>${p.size > 0 ? (p.real ? "" : "≈ ") + fmtBytes(p.size) : "—"}</span>
            ${p.id >= 0 ? `<button class="ibtn" data-dir title="Ver su carpeta">${ic("folder")}</button>` : "<span></span>"}
            ${wait ? `<button class="btn ghost sm" data-stop>Dejar de esperar</button>` : `<button class="btn ghost sm" data-un>Desinstalar…</button>`}</div>`;
        }).join("")}</div>${says ? `<p class="note">≈ es aproximado: la carpeta de ese programa no está en lo que has analizado, o la comparte con otros.</p>` : ""}${shop}`;
    }
    $("#pg-store").addEventListener("click", () => api.OpenAppsSettings().catch((e) => toast(String(e), "error")));
    $("#p-programas").scrollTop = y;
    const back = key && $(`#progs .pg[data-key="${CSS.escape(key)}"] .btn`);
    if (back) back.focus({ preventScroll: true });
    askIcons();
  }
  /** Los iconos, uno a uno y solo los que se van viendo. */
  const askIcons = debounce(() => {
    if (askIcons.on || S.tab !== "programas") return;
    askIcons.on = true;
    (async () => {
      const box = $("#p-programas");
      for (;;) {
        const h = box.getBoundingClientRect();
        const row = $$("#progs .pg").find((r) => { const b = r.getBoundingClientRect(), p = PROG.list.find((x) => x.key === r.dataset.key); return p && p.icon && !PROG.icons.has(p.key) && b.bottom > h.top - 200 && b.top < h.bottom + 200; });
        if (!row || S.tab !== "programas") break;
        const key = row.dataset.key;
        let src = "";
        try { src = await api.ProgramIcon(key); } catch { }
        PROG.icons.set(key, src);
        const now = src && $$("#progs .pg").find((r) => r.dataset.key === key);
        if (now) $(".pi", now).innerHTML = `<img src="${esc(src)}" alt="">`;
      }
    })().finally(() => { askIcons.on = false; });
  }, 60);
  $("#p-programas").addEventListener("scroll", askIcons, { passive: true });
  $("#progs").addEventListener("click", async (e) => {
    const row = e.target.closest(".pg"), p = row && (PROG.list || []).find((x) => x.key === row.dataset.key);
    if (!p) return;
    if (e.target.closest("[data-dir]")) { setTab("explorar"); go(p.id); return; }
    if (e.target.closest("[data-stop]")) { api.StopWaiting(p.key); return; }
    if (!e.target.closest("[data-un]")) return;
    const [how, label] = p.kind === "steam" ? ["Se abrirá Steam para que lo confirmes allí.", "Abrir Steam"]
      : p.settings ? ["Se abrirá la Configuración de Windows: búscalo en la lista y pulsa «Desinstalar».", "Abrir Configuración"] : ["Se abrirá su propio desinstalador.", "Abrir el desinstalador"];
    const v = await ask(`¿Desinstalar «${p.name}»?`, `<p class="say">${how} TurboCUT no borra nada por su cuenta: cuando acabe, te dice si ha dejado restos.</p>`,
      [{ v: "si", label, cls: "primary" }]);
    if (!v) return;
    try {
      await api.Uninstall(p.key);
      PROG.wait.add(p.key);
      renderPrograms();
    } catch (er) { toast(String(er), "error"); }
  });
  rt.EventsOn("uninstalled", async (d) => {
    PROG.wait.delete(d.key);
    if (d.gave) { if (S.tab === "programas" && PROG.list) renderPrograms(); return; }
    if (PROG.list) PROG.list = PROG.list.filter((p) => p.key !== d.key);
    if (S.view === "results") {
      if (d.info && d.info.root) S.scan = d.info;
      await afterDisk();
    }
    const freed = d.freed > 0 ? ` Se han liberado ${fmtBytes(d.freed)}.` : "";
    if (!d.files) { toast(`«${d.name}» se ha desinstalado.${freed}`); return; }
    const left = `${fmtBytes(d.left)} en ${some(d.files, "archivo", "archivos")}`;
    if (openedModal() || S.view !== "results") { toast(`«${d.name}» se ha desinstalado.${freed} Han quedado ${left} en ${d.path}`); return; }
    const v = await ask(`«${d.name}» ha dejado restos`, `<p class="say">Ya está desinstalado.${freed} Pero en su carpeta han quedado <b>${left}</b>:</p><p class="whole-path">${esc(d.path)}</p><p class="note">Suelen ser partidas guardadas, ajustes o cosas que añadiste tú. Míralo antes de borrarlo.</p>`,
      d.id >= 0 ? [{ v: "ver", label: "Ver qué hay" }, { v: "del", label: "Borrar los restos…", icon: "trash", cls: "danger-solid" }] : [{ v: "abrir", label: "Ver qué hay", cls: "primary" }], "Dejarlo");
    if (v === "abrir") api.RevealPath(d.path).catch((e) => toast(String(e), "error"));
    if (v !== "ver" && v !== "del") return;
    const id = await api.Locate(d.path);
    if (v === "ver") { if (S.tab !== "explorar") setTab("explorar"); go(id); }
    else askDelete([{ id, name: baseName(d.path), size: d.left, dir: true, flags: 0, cat: 0, path: d.path }]);
  });

  // ---------- necesito espacio ----------
  const SPACE = { plan: null, goal: store.get("goal", 10), rows: [], same: [], open: new Set() };
  async function openSpace() {
    SPACE.plan = null; SPACE.rows = []; SPACE.open.clear();
    $("#sp-list").innerHTML = `<div class="v-wait"><span class="spinner"></span></div>`;
    paintSpace();
    openModal("#m-space", "#sp-goal .on, #sp-other");
    try { SPACE.plan = await api.SpacePlan(); } catch (e) { closeModal($("#m-space")); toast(String(e), "error"); return; }
    SPACE.rows = SPACE.plan.groups.map((g) => ({ id: g.id, kind: g.kind, title: g.title, why: g.why + (g.kind === "papelera" && g.when ? ` Lo último lo tiraste ${ago(g.when)}.` : ""), icon: g.icon, safe: g.safe, perm: g.permanent, size: g.size, count: g.count, items: g.items, more: g.itemsMore || 0, on: false, hand: false, flip: new Set() }));
    const at = SPACE.rows.findIndex((r) => !r.safe && r.kind !== "papelera");
    SPACE.rows.splice(at < 0 ? SPACE.rows.length : at, 0, { id: "copias", kind: "copias", title: "Copias repetidas", why: "Archivos idénticos en varios sitios. Siempre se queda uno de cada: el más antiguo.", icon: "copy", safe: false, perm: false, size: 0, count: 0, items: [], more: 0, on: false, hand: false, flip: new Set() });
    fillCopies();
    autoMark();
    paintSpace();
  }
  /** Las copias que sobran, de la búsqueda de «Duplicados» (si ya se ha hecho). */
  function fillCopies() {
    const r = SPACE.rows.find((x) => x.id === "copias");
    if (!r) return;
    SPACE.same = DUP.state === "done" && DUP.res ? DUP.res.groups : []; // las de ahora: si algo cambia por detrás, DUP las rehace
    r.items = SPACE.same.flatMap((g, i) => g.files.slice().sort((a, b) => a.mtime - b.mtime).slice(1).map((f) => ({ ...dupeSel(f), mtime: f.mtime, group: i })));
    r.size = r.items.reduce((s, x) => s + x.size, 0);
    r.count = r.items.length;
  }
  /** Lo seguro se marca solo, de mayor a menor, hasta llegar. Lo que se ha tocado a mano no se cambia. */
  function autoMark() {
    const goal = SPACE.goal * 1073741824;
    let have = 0;
    for (const r of SPACE.rows) if (r.hand && r.on) have += r.size;
    for (const r of SPACE.rows.filter((x) => x.safe && !x.hand).sort((a, b) => b.size - a.size)) { r.on = have < goal; if (r.on) have += r.size; }
  }
  const picked = (r, x) => r.on !== r.flip.has(x.id);
  function rowState(r) {
    if (!r.items.length) return r.on ? "on" : "";
    if (!r.flip.size) return r.on ? "on" : "";
    return !r.more && r.flip.size === r.items.length ? (r.on ? "" : "on") : "some";
  }
  /** Si por otro lado se ha elegido también la copia que se iba a quedar (o la carpeta donde está), una de
   *  las otras se salva. Go lo vuelve a mirar al borrar, con lo que aquí no se ve (temporales y cachés). */
  function sparedCopies() {
    const out = new Set(), c = SPACE.rows.find((x) => x.id === "copias");
    if (!c || !c.items.length) return out;
    const all = SPACE.rows.flatMap((r) => r.items.filter((x) => picked(r, x))), ids = new Set(all.map((x) => x.id)), dirs = dirsOf(all), can = new Map();
    for (const x of c.items) if (!can.has(x.group) && picked(c, x) && !insideOf(dirs, x.path)) can.set(x.group, x.id);
    SPACE.same.forEach((g, i) => {
      if (can.has(i) && g.files.every((f) => ids.has(f.id) || insideOf(dirs, f.path + "\\" + f.name))) out.add(can.get(i));
    });
    return out;
  }
  /** Qué se ha elegido: cuánto queda libre al momento, cuánto pasa por la papelera y qué hay que pedir. */
  function spaceSum() {
    const spare = sparedCopies(), loose = new Map(), takes = (r, x) => picked(r, x) && !spare.has(x.id), out = { now: 0, bin: 0, groups: [], skip: [], ids: [], same: [], takes, spare };
    for (const r of SPACE.rows) {
      if (!r.items.length) { if (r.on && r.kind !== "copias") { out[r.perm ? "now" : "bin"] += r.size; out.groups.push(r.id); } continue; }
      const chosen = r.items.filter((x) => takes(r, x));
      if (r.kind === "copias") out.same = [...new Set(chosen.map((x) => x.group))].map((i) => SPACE.same[i].files.map((f) => f.id));
      if (r.on && r.more) out[r.perm ? "now" : "bin"] += Math.max(0, r.size - r.items.reduce((s, x) => s + x.size, 0));
      const whole = r.kind === "limpieza" && (r.on || chosen.length > 0 && !r.more && r.perm);
      if (whole && (chosen.length || r.more)) { out.groups.push(r.id); out.skip.push(...r.items.filter((x) => !takes(r, x)).map((x) => x.id)); }
      for (const x of chosen) {
        if (!whole) out.ids.push(x.id);
        const was = loose.get(x.id);
        loose.set(x.id, { ...x, perm: whole && r.perm || !!(was && was.perm) });
      }
    }
    for (const x of topmost([...loose.values()])) out[x.perm ? "now" : "bin"] += x.size;
    return out;
  }
  const SPACE_ROWS = 300;
  function paintSpace() {
    $$("#sp-goal button").forEach((b) => b.classList.toggle("on", +b.dataset.v === SPACE.goal));
    const own = !$("#sp-goal .on");
    if (document.activeElement !== $("#sp-other")) $("#sp-other").value = own ? String(SPACE.goal).replace(".", ",") : "";
    $(".sp-other").classList.toggle("on", own);
    const p = SPACE.plan, s = spaceSum(), goal = SPACE.goal * 1073741824, tot = s.now + s.bin;
    const w = (v) => Math.min(100, v / goal * 100).toFixed(2) + "%";
    $("#sp-bar .now").style.width = w(s.now);
    $("#sp-bar .bin").style.width = w(Math.min(s.bin, Math.max(0, goal - s.now)));
    $("#sp-bar").classList.toggle("ok", tot >= goal);
    $("#sp-say").textContent = !p ? "" : tot <= 0 ? "Marca lo que te sobre" : tot >= goal ? `Conseguido: ${fmtBytes(tot)}` : `${fmtBytes(tot)} · faltan ${fmtBytes(goal - tot)}`;
    $("#sp-free").textContent = p ? `Ahora hay ${fmtBytes(p.free)} libres en ${p.drive}${tot > 0 ? ` · quedarían ${fmtBytes(Math.min(p.total, p.free + tot))}` : ""}` : "";
    const go = $("#sp-go");
    go.disabled = !p || !(s.groups.length || s.ids.length);
    go.textContent = tot > 0 ? "Liberar " + fmtBytes(tot) : "Liberar";
    $("#sp-note").textContent = s.bin > 0 ? `${fmtBytes(s.bin)} van a la papelera: ese espacio queda libre al vaciarla.` : "";
    if (!p) return;
    const el = $("#sp-list"), y = el.scrollTop, at = el.contains(document.activeElement) ? document.activeElement.dataset.k : "";
    const it = (r, x, i) => { const on = s.takes(r, x); return `<div class="spi"><button class="ck${on ? " on" : ""}" data-k="i${r.id}/${x.id}" data-row="${r.id}" data-item="${x.id}" role="checkbox" aria-checked="${on}" aria-label="${esc(x.name)}">${ic("check")}</button>
      <span class="n"><b>${esc(x.name)}</b><small title="${esc(x.path)}">&lrm;${picked(r, x) && !on ? "se queda: es la última copia" : esc(x.path)}&lrm;</small></span><span class="d">${x.mtime ? agoLong(x.mtime) : ""}</span><span class="z">${fmtBytes(x.size)}</span>
      <button class="ibtn" data-show="${esc(x.path)}" title="Mostrar en el Explorador">${ic("reveal")}</button></div>`; };
    el.innerHTML = SPACE.rows.map((r) => {
      const st = rowState(r), open = SPACE.open.has(r.id), busy = r.kind === "copias" && DUP.state === "running", ask = r.kind === "copias" && DUP.state === "idle", none = r.kind === "copias" && !ask && !busy && !r.items.length;
      return `<div class="spg${st ? " on" : ""}"><div class="spr${ask || busy || none ? " off" : ""}">${ask || busy || none ? "<span></span>" : `<button class="ck ${st}" data-k="g${r.id}" data-row="${r.id}" role="checkbox" aria-checked="${st === "some" ? "mixed" : !!st}" aria-label="${esc(r.title)}">${ic("check")}</button>`}
        <span class="tile">${ic(r.icon)}</span><span class="n"><b>${esc(r.title)}${r.safe ? `<i class="lvl seguro">seguro</i>` : ""}</b><small>${none ? "No hay ninguna." : busy ? "Buscando… Puedes seguir eligiendo mientras tanto." : esc(r.why)}</small></span>
        ${ask ? `<button class="btn ghost sm" data-k="buscar" data-find>Buscar</button>` : busy ? `<button class="btn ghost sm" data-k="buscar" data-nofind>Cancelar</button>` : none ? "<span></span>" : `<span class="z">${fmtBytes(r.size)}</span>`}
        ${r.items.length ? `<button class="ibtn exp${open ? " open" : ""}" data-k="o${r.id}" data-open="${r.id}" aria-expanded="${open}" title="${open ? "Cerrar" : "Elegir uno a uno"}">${ic("chevd")}</button>` : "<span></span>"}</div>` +
        (open ? `<div class="spis">${r.items.slice(0, SPACE_ROWS).map((x, i) => it(r, x, i)).join("")}${r.more || r.items.length > SPACE_ROWS ? `<div class="del-more">y ${count(r.more + Math.max(0, r.items.length - SPACE_ROWS))} más pequeños${r.on ? ", también marcados" : ""}</div>` : ""}</div>` : "") + `</div>`;
    }).join("");
    el.scrollTop = y;
    if (at) { const b = $$("[data-k]", el).find((x) => x.dataset.k === at); if (b) b.focus({ preventScroll: true }); }
  }
  $("#sp-list").addEventListener("click", (e) => {
    const b = e.target.closest("button"), line = e.target.closest(".spr, .spi");
    if (b && b.dataset.show) { api.RevealPath(b.dataset.show).catch((er) => toast(String(er), "error")); return; }
    if (b && b.dataset.find != null) { DUP.opts.here = false; startDupes(); paintSpace(); return; }
    if (b && b.dataset.nofind != null) { api.CancelDupes(); return; }
    if (b && b.dataset.open) {
      const id = b.dataset.open, on = !SPACE.open.delete(id);
      if (on) SPACE.open.add(id);
      paintSpace();
      const box = $("#sp-list"), g = on && $(`[data-open="${id}"]`, box).closest(".spg"); // lo que se abre, a la vista
      if (g) box.scrollTop += Math.max(0, Math.min(g.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 10, g.getBoundingClientRect().top - box.getBoundingClientRect().top - 10));
      return;
    }
    const ck = b && b.dataset.row ? b : line && $("[data-row]", line); // pulsar en la fila vale igual que en la casilla
    if (!ck) return;
    const r = SPACE.rows.find((x) => x.id === ck.dataset.row);
    if (ck.dataset.item) { const id = +ck.dataset.item; if (!r.flip.delete(id)) r.flip.add(id); }
    else { r.on = rowState(r) !== "on"; r.flip.clear(); }
    r.hand = true;
    paintSpace();
  });
  function setGoal(v) {
    SPACE.goal = v;
    store.set("goal", v);
    autoMark();
    paintSpace();
  }
  $$("#sp-goal button").forEach((b) => b.addEventListener("click", () => setGoal(+b.dataset.v)));
  $("#sp-other").addEventListener("input", () => {
    const v = parseFloat($("#sp-other").value.replace(",", "."));
    if (v > 0 && v < 1e6) setGoal(v);
  });
  $("#sp-go").addEventListener("click", async () => {
    const s = spaceSum(), perm = SPACE.rows.filter((r) => !r.safe && r.perm && rowState(r));
    if (perm.length) {
      const v = await ask("Esto no se podrá recuperar", `<p class="say">${esc(listText(perm.map((r) => "«" + r.title + "»")))} ${perm.length === 1 ? "se borra" : "se borran"} para siempre, sin pasar por la papelera.</p>`, [{ v: "si", label: "Borrar para siempre", icon: "trash", cls: "danger-solid" }], "Volver");
      if (!v) return;
    }
    closeModal($("#m-space"));
    try { await afterDelete(await api.MakeRoom(s.groups, s.skip, s.ids, s.same), true); } catch (e) { toast(String(e), "error"); }
  });

  document.addEventListener("mousedown", (e) => { if (!e.target.closest("#ctx")) hideCtx(); });
  window.addEventListener("blur", hideCtx);

  let rereading = false;
  async function refreshFolder(id) {
    if (rereading) return; // ya se está leyendo: un segundo clic pediría una carpeta que está cambiando
    rereading = true;
    try {
      const res = await api.Refresh(id);
      S.scan = res.info;
      renderDisk();
      S.cands = null;
      await resync();
      await go(id === S.cur ? res.id : S.cur, { push: false, path: S.curPath, keep: true });
      if (S.tab === "buscar" && FIND.scope !== "here") runFind(true);
      loadCleanupSummary();
      toast("Carpeta actualizada");
    } catch (e) {
      if (String(e) !== "cancelado") throw e;
      toast("Cancelado: la carpeta se queda como estaba");
    } finally { rereading = false; }
  }

  // ---------- ajustes ----------
  function openSettings() {
    if (!S.info) { S.luego = openSettings; return; } // recién abierto: se abre en cuanto lleguen los datos
    const s = S.info.settings;
    $$("#s-measure button").forEach((b) => b.classList.toggle("on", b.dataset.v === s.measure));
    $("#s-hidden").checked = s.showHidden;
    $("#s-history").checked = s.history;
    $("#s-deltas").checked = !!s.showDeltas;
    const dm = String(s.deltaMin || 100);
    $$("#s-deltamin button").forEach((b) => b.classList.toggle("on", b.dataset.v === dm));
    if (!$("#s-deltamin button.on")) $("#s-deltamin button").classList.add("on");
    $("#s-admin").checked = s.alwaysAdmin;
    $("#s-ver").textContent = "TurboCUT " + S.info.version + (S.info.admin ? " · administrador" : "");
    openModal("#m-settings", "#s-measure .on");
  }
  for (const g of ["#s-measure", "#s-deltamin"]) $$(g + " button").forEach((b) => b.addEventListener("click", () => $$(g + " button").forEach((x) => x.classList.toggle("on", x === b))));
  $("#s-save").addEventListener("click", async () => {
    const old = S.info.settings;
    const s = {
      measure: ($("#s-measure button.on") || {}).dataset?.v || "alloc",
      showHidden: $("#s-hidden").checked,
      history: $("#s-history").checked,
      showDeltas: $("#s-deltas").checked,
      deltaMin: +(($("#s-deltamin button.on") || {}).dataset?.v || 100),
      alwaysAdmin: $("#s-admin").checked,
    };
    try {
      S.info.settings = await api.SaveSettings(s);
      closeModal($("#m-settings"));
      S.growth = null;
      if (S.tab === "crecido") loadGrowth();
      if (S.scan && (old.measure !== s.measure || old.showHidden !== s.showHidden || old.showDeltas !== s.showDeltas || old.deltaMin !== s.deltaMin)) {
        S.scan = await api.Summary();
        renderDisk();
        S.cands = null;
        await resync(); // otros tamaños, y sin marcar lo que ya no se ve
        await go(S.cur, { push: false, keep: true });
        if (S.tab === "buscar" && FIND.scope !== "here") runFind(true);
        loadCleanupSummary();
      }
      toast("Ajustes guardados");
    } catch (e) { toast(String(e), "error"); }
  });

  // ---------- modales / toasts ----------
  // Con una pregunta abierta, el teclado y el ratón son suyos: lo de detrás se queda quieto
  // hasta que se cierra.
  const behind = $$("#app > *").filter((x) => !x.matches(".modal, .toasts, .busy"));
  const openedModal = () => $$(".modal").filter((m) => !m.hidden).pop(); // la de encima
  let opener = null;
  function openModal(id, first = ".modal-foot [data-close]") {
    const m = $(id);
    hideCtx();
    if (!openedModal()) opener = document.activeElement;
    m.from = document.activeElement;
    m.hidden = false;
    behind.forEach((x) => { x.inert = true; });
    const f = $(first, m) || $("button", m);
    if (f) f.focus({ preventScroll: true });
  }
  function closeModal(m) {
    m.hidden = true;
    if (m.id === "m-delete") pendingDel = null;
    if (m.id === "m-move") moving = null;
    if (m.id === "m-view") VW.big = null;
    if (m.id === "m-ask" && askEnd) askEnd(null);
    if (openedModal()) { if (m.from && m.from.isConnected) m.from.focus({ preventScroll: true }); return; }
    behind.forEach((x) => { x.inert = false; });
    // Tras una pregunta se vuelve a la lista (el botón que la abrió puede no estar ya); tras los ajustes, a donde se estaba.
    const list = S.view === "results" && $({ explorar: "#list", grandes: "#big", buscar: "#found" }[S.tab] || "none");
    const back = (m.id === "m-settings" || !list) && opener && opener.isConnected ? opener : list;
    if (back) back.focus({ preventScroll: true });
    opener = null;
  }
  $$(".modal").forEach((m) => {
    m.addEventListener("mousedown", (e) => { if (e.target === m && m.dataset.fijo == null) closeModal(m); });
    m.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeModal(m); });
    m.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const all = $$("button, input, [tabindex]", m).filter((x) => !x.disabled && x.getClientRects().length);
      if (!all.length) return;
      const last = all[all.length - 1], at = document.activeElement;
      if (e.shiftKey && at === all[0]) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); all[0].focus(); }
    });
  });
  /** action: un botón ({ label, fn }) o varios. */
  function toast(text, kind = "ok", action = null) {
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.innerHTML = ic(kind === "error" ? "alert" : "check") + `<span>${esc(sinJerga(text))}</span>`;
    $("#toasts").appendChild(el);
    const bye = () => { el.classList.add("out"); setTimeout(() => el.remove(), 260); };
    const acts = [].concat(action || []);
    for (const a of acts) {
      const b = document.createElement("button");
      b.className = "btn ghost sm";
      b.textContent = a.label;
      b.addEventListener("click", () => { bye(); a.fn(); });
      el.appendChild(b);
    }
    if (acts.length) el.classList.add("acts");
    // lo largo necesita más tiempo para leerse, y lo que se puede pulsar, para llegar a pulsarlo
    const ms = acts.length ? 10000 : kind === "error" ? 6000 : Math.max(2600, text.length * 55);
    let timer = setTimeout(bye, ms);
    const wait = () => clearTimeout(timer), go = () => { clearTimeout(timer); timer = setTimeout(bye, 2500); };
    el.addEventListener("mouseenter", wait); el.addEventListener("mouseleave", go);
    el.addEventListener("focusin", wait); el.addEventListener("focusout", go);
  }

  window.avisar = (t) => toast(t, "error");

  // ---------- botones y teclado ----------
  $("#wb-min").addEventListener("click", () => rt.WindowMinimise());
  $("#wb-max").addEventListener("click", () => rt.WindowToggleMaximise());
  $("#wb-close").addEventListener("click", () => rt.Quit());
  $(".titlebar").addEventListener("dblclick", (e) => { if (!e.target.closest("button,.pill")) rt.WindowToggleMaximise(); });
  $("#wb-settings").addEventListener("click", openSettings);
  $("#wb-home").addEventListener("click", () => { if (S.scanning) return; show("home"); refreshHome(); });
  $("#back-results").addEventListener("click", () => show("results"));
  $("#pick-folder").addEventListener("click", async () => {
    try { const p = await api.PickFolder(); if (p) startScan(p); } catch (e) { toast(String(e), "error"); }
  });
  $("#scan-cancel").addEventListener("click", () => api.CancelScan());
  function applyMap() {
    $("#t-map").classList.toggle("on", S.showMap);
    $("#t-map").setAttribute("aria-pressed", S.showMap);
    $("#p-explorar").classList.toggle("nomap", !S.showMap);
  }
  applyMap();
  $("#t-map").addEventListener("click", () => {
    const other = S.tab !== "explorar"; // desde otra pestaña no se ve: el botón lleva a verlo, nunca lo quita
    S.showMap = other || !S.showMap;
    store.set("map", S.showMap);
    applyMap();
    if (other) setTab("explorar");
    if (S.showMap) requestAnimationFrame(() => resizeTreemap(true));
    mainList.render();
  });
  $("#nav-up").addEventListener("click", goUp);
  $("#nav-back").addEventListener("click", goBack);
  $("#nav-fwd").addEventListener("click", goFwd);
  $("#refresh").addEventListener("click", () => refreshFolder(S.cur).catch((e) => toast(String(e), "error")));
  $("#sel-clear").addEventListener("click", () => { S.sel.clear(); renderSelbar(); renderAllSel(); });
  $("#sel-delete").addEventListener("click", () => askDelete([...S.sel.values()]));
  $("#sel-move").addEventListener("click", () => askMove([...S.sel.values()]).catch((e) => toast(String(e), "error")));

  // Lo que se pulsa sin ser un botón (filas y cabeceras) vale también con Intro y con Espacio.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " " || !e.target.matches("div[role][tabindex], span[role][tabindex]")) return;
    e.preventDefault();
    e.target.click();
  });
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest("input");
    if (e.key === "Escape") {
      if (!$("#ctx").hidden) { hideCtx(); return; }
      const open = openedModal();
      if (open) { if (open.id === "m-work") $("#w-cancel").click(); else closeModal(open); return; }
      if (S.view !== "results" || typing) return;
      if (!$("#basket").hidden) { openBasket(false); giveKeys(); }
      else if (S.sel.size && $("#selbar").classList.contains("on")) { S.sel.clear(); renderSelbar(); renderAllSel(); giveKeys(); }
      return;
    }
    if (S.view !== "results" || openedModal()) return;
    if (e.key.toLowerCase() === "f" && e.ctrlKey) { e.preventDefault(); if (S.tab !== "buscar") { FIND.prevTab = S.tab; setTab("buscar"); } $("#q").focus(); $("#q").select(); return; }
    if (typing) return;
    if (e.key === "Backspace") { e.preventDefault(); goUp(); }
    if (e.key === "ArrowLeft" && e.altKey) { e.preventDefault(); goBack(); }
    if (e.key === "ArrowRight" && e.altKey) { e.preventDefault(); goFwd(); }
    if (e.key.toLowerCase() === "z" && e.ctrlKey && !e.shiftKey) { e.preventDefault(); if (S.undo) undoDelete(S.undo.id); else toast("No hay nada que deshacer"); }
    if (e.key === "F5") { e.preventDefault(); refreshFolder(S.cur).catch((er) => toast(String(er), "error")); }
  });
  window.addEventListener("mouseup", (e) => {
    if (S.view !== "results" || openedModal() || e.button !== 3 && e.button !== 4) return;
    e.preventDefault(); // sin esto, el botón de «adelante» sería también del navegador de dentro
    if (e.button === 3) goBack(); else goFwd();
  });

  // arrastrar una carpeta a la ventana
  if (rt.OnFileDrop) rt.OnFileDrop(() => { }, false); // sin esto Windows no da las rutas de lo que se suelta (las recoge Go)
  const withFiles = (e) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => { if (S.scanning || !withFiles(e)) return; dragDepth++; $("#veil").classList.add("on"); e.preventDefault(); });
  window.addEventListener("dragleave", () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $("#veil").classList.remove("on"); });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => { e.preventDefault(); dragDepth = 0; $("#veil").classList.remove("on"); });
  document.addEventListener("contextmenu", (e) => { if (!e.target.closest("input")) e.preventDefault(); });

  // ---------- eventos de Go ----------
  rt.EventsOn("progress", onProgress);
  rt.EventsOn("scanned", onScanned);
  rt.EventsOn("scanfail", onScanFail);
  rt.EventsOn("dropped", (p) => {
    $("#veil").classList.remove("on"); dragDepth = 0;
    if (!$("#m-work").hidden || $("#busy").classList.contains("on")) toast("Espera a que acabe lo que está en marcha para analizar otra carpeta", "error");
    else startScan(p);
  });
  rt.EventsOn("busy", (t) => { $("#busy").classList.toggle("on", !!t); if (t) $("#busy-t").textContent = t; });
  rt.EventsOn("busycancel", (on) => { $("#busy-x").hidden = !on; });
  $("#busy-x").addEventListener("click", () => api.CancelRefresh());

  // ---------- arranque ----------
  (async () => {
    try {
      S.info = await api.GetInfo();
    } catch (e) {
      S.info = { admin: false, drives: [], settings: {}, categories: [], version: "" };
    }
    S.cats = S.info.categories || [];
    $("#f-cat").insertAdjacentHTML("beforeend", S.cats.map((c, i) => i ? `<option value="${i}">${esc(c.label)}</option>` : "").join("") + `<option value="0">Otros</option>`);
    renderHome();
    show("home");
    if (S.luego) S.luego();
    if (S.info.startScan) startScan(S.info.startScan);
    else if (S.early || S.info.scan) onScanned(S.early || S.info.scan); // la página se recargó: el análisis sigue en memoria
  })();
  // refresca "analizado hace…" de vez en cuando
  setInterval(() => { if (S.view === "results") renderDisk(); }, 60000);
})();
