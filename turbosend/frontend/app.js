(() => {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const api = window.go.main.App;
  const rt = window.runtime;

  const nf1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function fmtBytes(n) {
    if (!isFinite(n) || n < 0) n = 0;
    const u = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? nf0.format(n) : nf1.format(n)) + " " + u[i];
  }
  function splitSpeed(bps) {
    if (bps < 1024) return ["0", "MB/s"];
    const u = ["B/s", "KB/s", "MB/s", "GB/s"];
    let i = 0, n = bps;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return [n >= 100 ? nf0.format(n) : nf1.format(n), u[i]];
  }
  const fmtSpeed = (b) => splitSpeed(b).join(" ");
  function fmtETA(s) {
    if (!isFinite(s) || s <= 0) return "";
    s = Math.round(s);
    if (s < 60) return s + " s";
    const m = Math.floor(s / 60);
    return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min";
  }
  const timeFmt = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit" });
  const dateFmt = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short" });
  const dayFmt = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long" });
  function shortWhen(ms) {
    const d = new Date(ms), now = new Date();
    if (d.toDateString() === now.toDateString()) return timeFmt.format(d);
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return "Ayer";
    return dateFmt.format(d);
  }
  /** «hoy 18:40», «ayer 18:40», «3 ene 18:40» */
  function cuando(ms) {
    const s = shortWhen(ms), t = timeFmt.format(new Date(ms));
    return s === t ? "hoy " + t : (s === "Ayer" ? "ayer" : s) + " " + t;
  }
  /** «1 persona», «3 personas» */
  const cuantos = (n, uno, varios) => nf0.format(n) + " " + (n === 1 ? uno : varios);
  function dayLabel(ms) {
    const d = new Date(ms), now = new Date();
    const diff = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (diff === 0) return "Hoy";
    if (diff === 1) return "Ayer";
    const s = dayFmt.format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  const I = {
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    video: '<path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    app: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 8h20"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    reveal: '<path d="m6 14 1.45-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5c0-1.1.9-2 2-2h3.93a2 2 0 0 1 1.66.9l.82 1.2a2 2 0 0 0 1.66.9H18a2 2 0 0 1 2 2v2"/>',
    open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
    msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    gente: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    wifi: '<path d="M5 13a10 10 0 0 1 14 0"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M12 20h.01"/>',
  };
  const svg = (n) => `<svg viewBox="0 0 24 24">${I[n] || I.file}</svg>`;
  const COLORS = ["#2a303a", "#343b47", "#3f4754", "#4a5362", "#565f70"];
  const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
  const letras = new Intl.Segmenter("es", { granularity: "grapheme" }); // un emoji cuenta como una
  const initial = (n) => letras.segment((n || "").trim() || "?")[Symbol.iterator]().next().value.segment.toUpperCase();
  const TYPES = [
    ["image", "jpg jpeg png gif webp heic bmp tif tiff svg raw cr2 nef arw psd avif"],
    ["video", "mp4 mkv mov avi webm wmv flv m4v ts m2ts"],
    ["music", "mp3 wav flac aac ogg m4a opus wma"],
    ["archive", "zip rar 7z tar gz bz2 xz zst iso"],
    ["doc", "pdf doc docx txt md odt rtf xls xlsx csv ppt pptx epub"],
    ["app", "exe msi apk dmg appx msix jar"],
  ];
  function typeOf(name, kind) {
    if (kind === "multi") return "folder";
    const ext = (name.split(".").pop() || "").toLowerCase();
    for (const [icon, exts] of TYPES) if (exts.split(" ").includes(ext)) return icon;
    return "file";
  }

  // ---------- estado ----------
  let S = null;        // estado global (cada 500 ms)
  let R = null;        // chat abierto
  let active = "";
  let typingWho = [];
  const els = new Map();
  // En un chat largo solo están puestos los últimos mensajes: los de antes llegan al subir.
  const TROZO = 200;
  let desde = null; // el más antiguo que está puesto: {id, time}

  function toast(text, kind = "ok", onClick) {
    const el = document.createElement("div");
    el.className = "toast " + kind + (onClick ? " click" : "");
    el.innerHTML = svg(kind === "error" ? "alert" : kind === "msg" ? "msg" : "check") + `<span>${esc(sinJerga(text))}</span>`;
    if (onClick) el.addEventListener("click", () => { onClick(); el.remove(); });
    $("#toasts").appendChild(el);
    setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 260); }, kind === "error" ? 6000 : kind === "msg" ? 5000 : 2400);
  }
  window.avisar = (t) => toast(t, "error");
  const call = (p) => Promise.resolve(p).catch((e) => toast(String(e), "error"));
  /** Lo que no se puede deshacer pide otro clic en el mismo botón. true: ya es el segundo. */
  function seguro(b, dice = "¿Seguro?") {
    if (b.dataset.confirm) return true;
    const antes = b.innerHTML;
    b.dataset.confirm = "1";
    b.classList.add("sure");
    b.textContent = dice;
    setTimeout(() => { if (!b.isConnected || !b.dataset.confirm) return; delete b.dataset.confirm; b.classList.remove("sure"); b.innerHTML = antes; }, 3500);
    return false;
  }

  // ---------- píldoras ----------
  function tunnelBadge(t) {
    const dom = t.mode === "domain";
    switch (t.status) {
      case "online": return ["ok", dom ? "Tu dominio" : "Listo"];
      case "checking": return ["wait", "Verificando"];
      case "starting": return ["wait", dom ? "Conectando dominio" : "Conectando"];
      case "preparing": return ["wait", "Descargando " + Math.round((t.progress || 0) * 100) + "%"];
      case "error": return ["bad", "Reconectando"];
      default: return ["off", "Apagado"];
    }
  }
  function directBadge(d) {
    switch (d.status) {
      case "verified": return ["ok", "Comprobado"];
      case "ok": return ["ok", "Puerto abierto"];
      case "manual": return ["ok", "Forzado"];
      case "searching": return ["wait", "Buscando router"];
      case "cgnat": return ["bad", "CG-NAT"];
      case "noupnp": return ["bad", "Sin UPnP"];
      case "error": return ["bad", "Error"];
      default: return ["off", "Apagado"];
    }
  }
  function renderPills() {
    const [tc, tt] = tunnelBadge(S.tunnel), [dc, dt] = directBadge(S.direct);
    const html = `<span class="pill"><i class="dot ${tc}"></i><b>Cloudflare</b>${tt}</span><span class="pill"><i class="dot ${dc}"></i><b>Directo</b>${dt}</span><span class="pill"><i class="dot ${S.lan ? "ok" : ""}"></i><b>Red local</b>${S.lan ? "Activa" : "—"}</span>`;
    const el = $("#pills");
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
  }

  // ---------- lista de chats ----------
  // Por el nombre y lo último que se ha dicho se busca al momento; en todo lo demás (mensajes
  // y archivos) lo hace Go, y aquí se enseña el trozo encontrado.
  let hallado = null, buscaT = 0; // hallado: {q, m: chat -> trozo}
  function busca() {
    clearTimeout(buscaT);
    const q = $("#q").value.trim();
    if (!q) hallado = null;
    else buscaT = setTimeout(async () => {
      const l = await api.Search(q);
      if ($("#q").value.trim() !== q) return; // ya se busca otra cosa
      hallado = { q, m: new Map((l || []).map((h) => [h.id, h])) };
      renderRooms();
    }, 90);
    if (S) renderRooms();
  }
  const hallazgo = (id) => { const q = $("#q").value.trim(); return q && hallado && hallado.q === q ? hallado.m.get(id) : null; };
  // Sin tildes ni mayúsculas, y con las mismas letras: así se sabe dónde está cada una.
  const llano = (s) => [...s].map((c) => { const x = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return x.length === c.length ? x : c; }).join("");
  function resalta(t, q) {
    const i = llano(t).indexOf(llano(q));
    return i < 0 ? esc(t) : esc(t.slice(0, i)) + "<mark>" + esc(t.slice(i, i + q.length)) + "</mark>" + esc(t.slice(i + q.length));
  }
  let marca = ""; // el que se está eligiendo con las flechas
  function renderRooms() {
    const q = $("#q").value.trim();
    const listo = hallado && hallado.q === q, lq = llano(q);
    const list = q ? S.rooms.filter((r) => (listo ? hallado.m.has(r.id) : llano(r.name).includes(lq) || llano(r.preview || "").includes(lq))) : S.rooms;
    let html = list.map((r) => {
      const h = hallazgo(r.id);
      const prev = h && h.text ? `<span class="ri-prev hit">${h.file ? "📎 " : ""}${resalta(h.text, q)}</span>`
        : `<span class="ri-prev">${esc(r.preview || (r.members ? cuantos(r.members, "persona", "personas") : "Sin mensajes todavía"))}</span>`;
      const av = `<div class="av big rav" style="--avg:${COLORS[hash(r.id) % COLORS.length]}">${esc(initial(r.name))}${r.online ? '<i class="st"></i>' : ""}</div>`;
      const badges = (r.pending ? `<span class="badge pend" title="Archivos esperando a que los aceptes">📥 ${r.pending}</span>` : "") + (r.unread && r.id !== active ? `<span class="badge">${r.unread}</span>` : "");
      return `<div class="ritem${r.id === active ? " on" : ""}${r.unread && r.id !== active ? " unread" : ""}${r.id === marca ? " cur" : ""}" id="r-${esc(r.id)}" role="option" aria-selected="${r.id === active}" data-room="${esc(r.id)}">${av}<div class="ri-main"><div class="ri-top"><span class="ri-name">${h && !h.text ? resalta(r.name, q) : esc(r.name)}</span><span class="ri-time">${shortWhen(r.updated)}</span></div><div class="ri-bot" data-drop="Enviar a ${esc(r.name)}">${prev}${badges}</div></div></div>`;
    }).join("");
    if (!S.rooms.length) html = `<div class="rooms-empty">Aún no tienes chats.<br>Crea uno con el botón <b>+</b> o soltando archivos.</div>`;
    else if (!list.length) html = `<div class="rooms-empty">${listo ? `Nada coincide con «${esc(q)}»` : "Buscando…"}</div>`;
    const el = $("#rooms");
    if (el._h !== html) { el.innerHTML = html; el._h = html; pintaDestino(); }
    const unread = S.rooms.reduce((a, r) => a + (r.id === active && document.hasFocus() ? 0 : r.unread), 0);
    const title = (unread ? `(${unread}) ` : "") + "TurboSEND";
    if (document.title !== title) { document.title = title; api.SetTitle(title); }
  }
  function abreHallado(id) {
    const h = hallazgo(id);
    marca = "";
    openRoom(id, h ? h.msg : "");
  }
  $("#rooms").addEventListener("click", (e) => { const it = e.target.closest("[data-room]"); if (it) abreHallado(it.dataset.room); });
  $("#q").addEventListener("input", () => { marca = ""; busca(); });
  // Con el teclado: flechas para elegir e Intro para abrir, desde la lista o desde el buscador.
  function eligeChat(e) {
    const ids = [...document.querySelectorAll("#rooms [data-room]")].map((x) => x.dataset.room);
    const paso = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key];
    if (e.target.id === "q" && (e.key === "Home" || e.key === "End")) return;
    if (e.key === "Enter" && ids.length) {
      const id = ids.includes(marca) ? marca : e.target.id === "q" ? ids[0] : active;
      e.preventDefault();
      if (id) abreHallado(id);
    } else if (paso && ids.length) {
      e.preventDefault();
      let i = ids.indexOf(marca);
      if (i < 0) i = ids.indexOf(active);
      marca = ids[Math.max(0, Math.min(ids.length - 1, i < 0 ? (paso > 0 ? 0 : ids.length - 1) : i + paso))];
      renderRooms();
      $("#rooms").setAttribute("aria-activedescendant", "r-" + marca);
      document.getElementById("r-" + marca).scrollIntoView({ block: "nearest" });
    } else if (e.key === "Escape" && e.target.id === "q" && e.target.value) {
      e.stopPropagation();
      e.target.value = "";
      busca();
    }
  }
  $("#rooms").addEventListener("keydown", eligeChat);
  $("#q").addEventListener("keydown", eligeChat);
  $("#rooms").addEventListener("focus", (e) => { if (S && e.target.matches(":focus-visible") && !marca) { marca = active || (S.rooms[0] || {}).id || ""; renderRooms(); } });
  $("#rooms").addEventListener("blur", () => { if (marca) { marca = ""; renderRooms(); } });
  function sinLeer() {
    const l = S.rooms, i = l.findIndex((r) => r.id === active);
    const r = [...l.slice(i + 1), ...l.slice(0, i + 1)].find((x) => x.unread && x.id !== active);
    if (r) openRoom(r.id); else toast("No hay nada más sin leer", "msg");
  }
  const conVentanita = () => [...document.querySelectorAll(".modal")].some((m) => !m.hidden);
  document.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || e.altKey || e.metaKey || !S || conVentanita()) return;
    const k = e.key.toLowerCase();
    if (k === "n" && !e.shiftKey) newRoom();
    else if (k === "f" && !e.shiftKey) { $("#q").focus(); $("#q").select(); }
    else if (k === "tab") sinLeer();
    else return;
    e.preventDefault();
  });

  // ---------- abrir chat ----------
  async function openRoom(id, msg) {
    if (msg && id === active && R) { vaA(msg); return; }
    if (id !== active) cierraLoDelChat();
    keepDraft();
    active = id;
    R = null; // hasta que llegue, nada de lo de aquí puede ir al chat de antes
    api.SetActiveRoom(id);
    els.clear();
    desde = null;
    sinFoto.clear();
    $("#msgs").innerHTML = "";
    typingWho = [];
    text.value = drafts[id] || "";
    autosize();
    pintaPegado();
    await loadRoom(true);
    if (id !== active) return;
    if (S) renderRooms();
    autosize();
    text.focus();
    if (msg) vaA(msg);
  }
  /** Lo que hay abierto encima es del chat de antes: con otro delante, actuaría sobre ese. */
  function cierraLoDelChat() {
    closePops();
    for (const m of ["#accm", "#filesm", "#zoomm", "#pathm"]) $(m).hidden = true;
  }
  /** Lleva a un mensaje y lo señala un momento. */
  function vaA(msg) {
    if (R && !els.has(msg)) { // es de los de antes: se ponen todos hasta él, y alguno más
      const i = R.messages.findIndex((m) => m.id === msg);
      if (i < 0) return;
      desde = R.messages[Math.max(0, i - 40)];
      renderRoom(false, true);
    }
    const el = els.get(msg), row = el && el.firstElementChild;
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    row.classList.add("flash");
    setTimeout(() => row.classList.remove("flash"), 1800);
  }
  function closeRoom() {
    cierraLoDelChat();
    keepDraft();
    active = "";
    R = null;
    text.value = "";
    api.SetActiveRoom("");
    $("#room").hidden = true;
    $("#welcome").hidden = false;
    if (S) renderRooms();
  }
  let loadTimer = null;
  function scheduleLoad() { clearTimeout(loadTimer); loadTimer = setTimeout(() => loadRoom(false), 120); }
  async function loadRoom(bottom) {
    const id = active;
    if (!id) return;
    let r;
    try { r = await api.GetRoom(id); } catch { if (id === active) { dropDraft(id); closeRoom(); } return; }
    if (id !== active) return; // ya se ha abierto otro
    R = r;
    $("#welcome").hidden = true;
    $("#room").hidden = false;
    renderRoom(bottom);
    if (R.unread && document.hasFocus()) api.MarkRead(active);
  }

  const member = (pid) => pid === "host" ? { name: (S && S.settings.hostName) || "Tú", color: -1 } : (R.members.find((m) => m.pid === pid) || (R.ex || []).find((m) => m.pid === pid) || { name: "Alguien", color: 0 });
  const colorOf = (m) => (m.color < 0 ? "#3f4754" : COLORS[m.color % COLORS.length]);

  function renderRoomHead() {
    const on = R.members.filter((m) => m.online);
    $("#r-av").className = "av big rav";
    $("#r-av").style.setProperty("--avg", COLORS[hash(R.id) % COLORS.length]);
    $("#r-av").innerHTML = esc(initial(R.name)) + (on.length ? '<i class="st"></i>' : "");
    const nm = $("#r-name");
    if (nm.contentEditable !== "true") nm.textContent = R.name;
    let sub;
    if (typingWho.length) sub = typingWho.join(", ") + " escribiendo…";
    else if (!R.members.length) sub = "Nadie ha entrado todavía · pulsa Invitar";
    else if (on.length) sub = on.map((m) => m.name).join(", ") + (on.length === 1 ? " está conectado" : " están conectados");
    else sub = R.members.map((m) => m.name).join(", ") + " · desconectado" + (R.members.length > 1 ? "s" : "");
    if (R.clave) sub += " · pide clave";
    if (R.hasta && !R.cerrado) sub += " · se cierra el " + finDe(R.hasta);
    $("#r-sub").textContent = sub;
    $("#r-members").innerHTML = R.members.slice(0, 6).map((m) => `<div class="av" style="--avc:${colorOf(m)}" title="${esc(m.name)}${m.online ? " · conectado" : ""}">${esc(initial(m.name))}${m.online ? '<i class="st"></i>' : ""}</div>`).join("") + (R.members.length > 6 ? `<span class="more">+${R.members.length - 6}</span>` : "");
  }

  const finFmt = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const finDe = (ms) => finFmt.format(new Date(ms)).replace(", ", " a las ");
  // La franja de arriba: solo cuando hay algo que hacer con el enlace.
  let franjaVista = "";
  function renderStrip() {
    const el = $("#strip"), s = S && S.rooms.find((r) => r.id === active);
    let html = "";
    if (R && R.cerrado) html = `<span>Este chat se cerró el ${esc(finDe(R.hasta))}: no puede entrar nadie.</span><button class="btn ghost sm" data-strip="reopen">Volver a abrirlo</button>`;
    else if (R && s && s.oldLink && franjaVista !== active + S.tunnel.url) html = `<span>El enlace de antes ya no vale.</span><button class="btn primary sm" data-strip="copy">Copiar el nuevo</button><button class="ibtn" data-strip="ok" title="Quitar este aviso">${svg("x")}</button>`;
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
    el.hidden = !html;
  }
  $("#strip").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-strip]");
    if (!b) return;
    if (b.dataset.strip === "reopen") { call(api.SetRoomEnd(active, 0).then(() => toast("El chat vuelve a estar abierto"))); return; }
    if (b.dataset.strip === "copy") {
      const r = await api.GetRoom(active), url = r && r.links && r.links.cloudflare;
      if (!url) return toast("El enlace nuevo aún no está listo. Espera un momento.", "error");
      try { await api.CopyText(url); } catch (x) { return toast(String(x), "error"); }
      toast("Enlace nuevo copiado: pégaselo a quien estaba en el chat");
    }
    enlaceCopiado();
  });
  function enlaceCopiado() {
    franjaVista = active + S.tunnel.url;
    call(api.LinkCopied(active));
    renderStrip();
  }

  // Enlaces de un mensaje, sin llevarse la comilla o el paréntesis que tengan pegados.
  function linkify(s) {
    let out = "", last = 0;
    for (const m of s.matchAll(/\bhttps?:\/\/[^\s<>"«»“”]+/gi)) {
      let u = m[0];
      for (;;) {
        const c = u[u.length - 1], open = { ")": "(", "]": "[" }[c];
        if (".,;:!?'’".includes(c) || (open && u.split(c).length > u.split(open).length)) u = u.slice(0, -1);
        else break;
      }
      if (/\/\/$/.test(u)) continue;
      out += esc(s.slice(last, m.index)) + `<a href="#" data-url="${esc(u)}">${esc(u)}</a>`;
      last = m.index + u.length;
    }
    return out + esc(s.slice(last));
  }
  const emojiOnly = (s) => /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s){1,12}$/u.test(s) && !/[0-9#*]/.test(s);

  function fileHead(name, kind, meta) {
    const t = typeOf(name, kind);
    return `<div class="fc"><div class="tile">${svg(t)}</div><div class="fc-i"><div class="fc-n" title="${esc(name)}">${esc(name)}</div><div class="fc-m">${meta}</div></div></div>`;
  }
  const metaOf = (v) => v.some ? `${fmtBytes(v.someTotal)} · ${nf0.format(v.some)} de ${cuantos(v.count, "archivo", "archivos")}`
    : fmtBytes(v.total) + (v.kind === "multi" && !/^[\d.]+ archivos$/.test(v.name) ? " · " + cuantos(v.count, "archivo", "archivos") : "");

  // Las fotos se piden después de pintar la tarjeta (ver pintaFotos): aquí solo va el hueco.
  const sinFoto = new Set(); // de estos no sale (el archivo ya no está, o está roto)
  const claveFoto = (kind, v, i) => `${kind}|${v.id}|${i}|${v.status || ""}`;
  const conFoto = (kind, v) => (v.minis || []).filter((i) => !sinFoto.has(claveFoto(kind, v, i)));
  function fotosHTML(kind, v) {
    const l = conFoto(kind, v);
    if (!l.length) return "";
    return `<div class="fotos n${l.length}">` + l.map((i) => `<button class="foto${(v.videos || []).includes(i) ? " vid" : ""}" data-act="zoom" data-kind="${kind}" data-id="${esc(v.id)}" data-i="${i}" title="Ver en grande">${svg("image")}<img alt="" data-mini="${esc(claveFoto(kind, v, i))}"></button>`).join("") + "</div>";
  }
  const verTodos = (kind, v) => v.kind === "multi" && v.count > 1 ? `<button class="lnk vertodos" data-act="files" data-kind="${kind}" data-id="${esc(v.id)}">Ver los ${cuantos(v.count, "archivo", "archivos")}</button>` : "";
  const quienes = new Set(); // envíos en los que se está mirando a quién le ha llegado

  function outCard(id) {
    const v = R.out[id];
    if (!v || v.gone) return fileHead("Envío retirado", "file", "Ya no se puede descargar");
    let h = fileHead(v.name, v.kind, metaOf(v) + (v.downloads ? ` · <button class="lnk" data-act="who" data-id="${esc(id)}" aria-expanded="${quienes.has(id)}" title="Ver a quién le ha llegado">${cuantos(v.downloads, "descarga", "descargas")}</button>` : ""));
    if (quienes.has(id)) h += `<div class="quien" data-who="${esc(id)}"></div>`;
    h += fotosHTML("out", v);
    if (v.preview && v.preview.length && !conFoto("out", v).length) h += `<div class="preview">${v.preview.map((p) => `<span>${esc(p)}</span>`).join("")}</div>`;
    h += verTodos("out", v);
    if (v.path) h += `<div class="fc-path" title="${esc(v.path)}">${esc(v.path)}</div>`;
    h += `<div class="livetx" data-live="${esc(id)}"></div>`;
    h += `<div class="fc-acts"><button class="fbtn" data-act="reveal-out" data-id="${esc(id)}">${svg("reveal")} Mostrar</button><button class="fbtn ghost danger" data-act="retire" data-id="${esc(id)}" title="Retirar (dejará de poder descargarse)">${svg("trash")}</button></div>`;
    return h;
  }

  function inCard(id) {
    const v = R.in[id];
    if (!v) return "";
    const who = member(v.from);
    const mem = R.members.find((m) => m.pid === v.from);
    let h = fileHead(v.name, v.kind, metaOf(v)) + fotosHTML("in", v) + verTodos("in", v);
    const volver = mem && mem.online ? `<div class="fc-acts"><button class="fbtn" data-act="accept" data-id="${esc(id)}">Aceptar de todas formas</button></div>` : "";
    switch (v.status) {
      case "offered":
        h += `<div class="fc-st">${svg("download")}<span>${esc(who.name)} quiere enviarte esto</span></div>`;
        h += `<div class="fc-acts"><button class="fbtn pri" data-act="accept" data-id="${esc(id)}">${svg("download")} Descargar</button><button class="fbtn ghost" data-act="reject" data-id="${esc(id)}">Rechazar</button></div>`;
        break;
      case "accepted":
      case "transferring":
        h += `<div class="pbar"><i data-bar></i></div><div class="pinfo"><span data-l>${mem && mem.online ? "Empezando…" : ""}</span><span data-r></span></div>`;
        if (!(mem && mem.online)) h += `<div class="fc-st warn">${svg("clock")}<span>${esc(who.name)} ha cerrado la página. Cuando vuelva tendrá que elegir otra vez ${v.count === 1 ? "el archivo" : "los archivos"}; seguirá donde iba.</span></div>`;
        h += `<div class="fc-acts"><button class="fbtn ghost" data-act="cancel-in" data-id="${esc(id)}">${svg("x")} Cancelar</button></div>`;
        break;
      case "done":
        h += `<div class="fc-st ok">${svg("check")}<span>${v.some ? `Recibidos ${nf0.format(v.some)} de ${nf0.format(v.count)}, y verificados` : "Recibido y verificado"}</span></div>`;
        h += `<div class="fc-acts"><button class="fbtn pri" data-act="open-in" data-id="${esc(id)}">${svg("open")} Abrir</button><button class="fbtn" data-act="reveal-in" data-id="${esc(id)}">${svg("reveal")} Mostrar en carpeta</button></div>`;
        break;
      case "rejected": h += `<div class="fc-st">${svg("x")}<span>Lo rechazaste</span></div>` + volver; break;
      case "cancelled": h += `<div class="fc-st">${svg("x")}<span>${v.by === "host" ? "Lo cancelaste" : "Cancelado"}</span></div>` + (v.by === "host" ? volver : ""); break;
      case "failed":
        h += `<div class="fc-st bad">${svg("alert")}<span>${esc(v.error || "Ha fallado")}</span></div><div class="fc-acts"><button class="fbtn pri" data-act="accept" data-id="${esc(id)}">Reintentar</button></div>`;
        break;
    }
    return h;
  }

  function msgHTML(m, prev, next) {
    if (m.kind === "system") return `<div class="sys">${esc(m.text)}</div>`;
    const mine = m.from === "host";
    const who = member(m.from);
    const sameP = prev && prev.from === m.from && prev.kind !== "system" && m.time - prev.time < 5 * 60e3;
    const sameN = next && next.from === m.from && next.kind !== "system" && next.time - m.time < 5 * 60e3;
    const cls = ["row", mine ? "me" : "", sameP ? "" : "first", sameN ? "" : "last"].join(" ");
    const av = `<div class="av" style="--avc:${colorOf(who)}">${esc(initial(who.name))}</div>`;
    const nm = !mine && !sameP ? `<span class="nm">${esc(who.name)}</span>` : "";
    const tm = `<span class="tm">${timeFmt.format(new Date(m.time))}</span>`;
    let body = "";
    if (m.kind === "text") {
      const big = emojiOnly(m.text);
      body = `<div class="bub${big ? " emoji" : ""}">${big ? "" : nm}<span class="tx">${big ? esc(m.text) : linkify(m.text)}</span>${tm}</div>`;
    } else if (m.kind === "out") body = `<div class="bub file" data-out="${esc(m.bundle)}">${outCard(m.bundle)}${tm}</div>`;
    else if (m.kind === "in") body = `<div class="bub file" data-in="${esc(m.bundle)}">${nm}${inCard(m.bundle)}${tm}</div>`;
    return `<div class="${cls}">${av}${body}</div>`;
  }

  /** Por qué mensaje se empieza a pintar. */
  function principio(list, abajo) {
    let i = -1;
    if (desde) {
      i = list.findIndex((m) => m.id === desde.id);
      if (i < 0) i = list.findIndex((m) => m.time >= desde.time); // ese ya no está
    }
    // abajo del todo no hace falta cargar con lo que se puso al subir
    if (i < 0 || (abajo && list.length - i > TROZO * 2)) i = Math.max(0, list.length - TROZO);
    desde = list[i];
    return i;
  }
  /** Al acercarse arriba se ponen otros cuantos, sin que se mueva lo que se está leyendo. */
  function masAntiguos() {
    const box = $("#msgs");
    if (!R || !desde || box.scrollTop > 600) return;
    const i = R.messages.findIndex((m) => m.id === desde.id);
    if (i <= 0) return;
    const resto = box.scrollHeight - box.scrollTop;
    desde = R.messages[Math.max(0, i - TROZO)];
    renderRoom(false, true);
    box.scrollTop = box.scrollHeight - resto;
  }
  $("#msgs").addEventListener("scroll", masAntiguos, { passive: true });
  // La tecla Inicio va al primer mensaje de verdad, aunque aún no estuviera puesto.
  document.addEventListener("keydown", (e) => {
    const box = $("#msgs"), en = document.activeElement;
    if (e.key !== "Home" || e.shiftKey || e.altKey || e.metaKey || e.defaultPrevented || !R || !desde || desde === R.messages[0]) return;
    if (conVentanita() || (en && en !== document.body && !box.contains(en))) return;
    e.preventDefault();
    desde = R.messages[0];
    renderRoom(false, true);
    box.scrollTop = 0;
  });

  function renderRoom(bottom, subiendo) {
    if (!R) return;
    renderRoomHead();
    renderStrip();
    const box = $("#msgs");
    const stick = bottom || (!subiendo && box.scrollHeight - box.scrollTop - box.clientHeight < 140);
    const list = R.messages;
    if (!list.length) {
      els.clear();
      desde = null;
      box.innerHTML = `<div class="empty-room"><div class="ic">${svg("link")}</div><b>Chat listo</b>Invita a alguien con el enlace, o arrastra aquí archivos para dejárselos preparados.<br><button class="btn primary sm" id="er-invite">${svg("link")} Invitar</button></div>`;
      $("#er-invite").onclick = (e) => { e.stopPropagation(); toggleInvite(); };
      return;
    }
    const empty = box.querySelector(".empty-room");
    if (empty) empty.remove();
    const seen = new Set();
    let prevEl = null, lastDay = "";
    const ini = principio(list, stick), deGolpe = bottom || subiendo || !els.size; // solo lo que acaba de llegar entra animado
    for (let i = ini; i < list.length; i++) {
      const m = list[i];
      const day = dayLabel(m.time);
      if (day !== lastDay) {
        lastDay = day;
        const key = "day:" + day;
        seen.add(key);
        let d = els.get(key);
        if (!d) { d = document.createElement("div"); d.className = "day"; d.textContent = day; els.set(key, d); }
        const want = prevEl ? prevEl.nextSibling : box.firstChild;
        if (want !== d) box.insertBefore(d, want);
        prevEl = d;
      }
      const html = msgHTML(m, list[i - 1], list[i + 1]);
      seen.add(m.id);
      let el = els.get(m.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "msg";
        els.set(m.id, el);
        if (!deGolpe) { el.classList.add("nuevo"); setTimeout(() => el.classList.remove("nuevo"), 400); }
      }
      if (el._h !== html) { el.innerHTML = html; el._h = html; }
      const want = prevEl ? prevEl.nextSibling : box.firstChild;
      if (want !== el) box.insertBefore(el, want);
      prevEl = el;
    }
    for (const [k, el] of els) if (!seen.has(k)) { el.remove(); els.delete(k); }
    applyLive();
    pintaFotos();
    if (stick) box.scrollTop = box.scrollHeight;
  }

  // ---------- miniaturas ----------
  const fotos = new Map(); // las últimas vistas: al redibujar una tarjeta no se vuelven a pedir
  async function foto(clave, grande) {
    const k = clave + (grande ? "|g" : ""), [kind, id, i] = clave.split("|");
    if (fotos.has(k)) return fotos.get(k);
    const src = await api.Mini(kind, active, id, +i, !!grande);
    if (!src) { // la tarjeta se queda sin ella; se vuelve a probar al abrir otra vez el chat
      if (!grande) { sinFoto.add(clave); renderRoom(false); }
      return "";
    }
    fotos.set(k, src);
    if (fotos.size > 240) fotos.delete(fotos.keys().next().value);
    return src;
  }
  const alVer = new IntersectionObserver((l) => {
    for (const x of l) if (x.isIntersecting) {
      const im = x.target.querySelector("img");
      alVer.unobserve(x.target);
      foto(im.dataset.mini).then((src) => { if (src) im.src = src; }).catch(() => {});
    }
  }, { root: $("#msgs"), rootMargin: "400px" });
  function pintaFotos() {
    for (const im of document.querySelectorAll("#msgs img[data-mini]:not([src])")) {
      const ya = fotos.get(im.dataset.mini);
      if (ya) im.src = ya; else alVer.observe(im.parentElement); // sin foto, la imagen no ocupa y no se «ve»
    }
  }

  // progreso en vivo dentro de las tarjetas
  function applyLive() {
    if (!R || !S) return;
    const box = $("#msgs");
    for (const card of box.querySelectorAll("[data-in]")) {
      const v = R.in[card.dataset.in];
      if (!v || !card.querySelector("[data-bar]")) continue;
      const t = S.transfers.find((x) => x.shareId === v.id && x.dir === "in");
      const done = t ? Math.max(t.bytes, v.received) : v.received;
      const total = v.someTotal || v.total; // si no se han pedido todos, los pedidos
      const pct = total ? Math.min(100, (done / total) * 100) : 100;
      card.querySelector("[data-bar]").style.width = pct.toFixed(1) + "%";
      const l = card.querySelector("[data-l]"), r = card.querySelector("[data-r]");
      if (t && t.status === "active" && t.speed > 0) l.textContent = `${fmtSpeed(t.speed)} · quedan ${fmtETA((total - done) / t.speed)}`;
      else if (t && t.status === "active") l.textContent = "Recibiendo…";
      r.textContent = `${Math.floor(pct)}% · ${fmtBytes(done)}`;
    }
    for (const box2 of box.querySelectorAll("[data-live]")) {
      const id = box2.dataset.live, v = R.out[id];
      const list = S.transfers.filter((t) => t.shareId === id && t.dir !== "in" && t.status !== "stalled").slice(0, 4);
      const html = list.map((t) => {
        const p = t.total ? Math.min(100, (t.bytes / t.total) * 100) : 0;
        const right = t.status === "done" ? (v && t.total < v.total ? "✓ enviada una parte" : "✓ enviado") : `${Math.floor(p)}% · ${t.speed > 0 ? fmtSpeed(t.speed) : "…"}`;
        return `<div class="lt"><div class="lt-top"><span>${esc(t.who || t.ip)}${t.turbo ? " ⚡" : ""}</span><span>${right}</span></div><div class="pbar"><i style="width:${p.toFixed(1)}%"></i></div></div>`;
      }).join("");
      if (box2._h !== html) { box2.innerHTML = html; box2._h = html; }
    }
    for (const el of box.querySelectorAll("[data-who]")) pintaQuien(el);
  }

  // ---------- a quién le ha llegado ----------
  const llegadas = new Map(); // envío -> {l, t}
  function pintaQuien(el) {
    const id = el.dataset.who, d = llegadas.get(id);
    if (!d || Date.now() - d.t > 1500) {
      llegadas.set(id, { l: d && d.l, t: Date.now() });
      api.GetDeliveries(active, id).then((l) => { llegadas.set(id, { l, t: Date.now() }); if (el.isConnected) pintaQuien(el); }).catch(() => {});
    }
    if (!d || !d.l) return;
    const v = R && R.out[id];
    const como = (x) => ({
      enviado: `<span class="ok">enviado ${cuando(x.when)}</span>`,
      parte: `<span>${v ? `${nf0.format(x.n)} de ${cuantos(v.count, "archivo", "archivos")}` : "en parte"}, ${cuando(x.when)}</span>`,
      ahora: `<span>${x.pct} %</span>`,
      cortado: `<span>se cortó en el ${x.pct} %</span>`,
    }[x.state] || "<span>todavía no</span>");
    const html = d.l.list.map((x) => `<div><b>${esc(x.name)}</b>${como(x)}</div>`).join("") + (d.l.sin ? `<div><span>${d.l.list.length ? "Y " : ""}${cuantos(d.l.sin, "descarga", "descargas")} de antes, sin nombre</span></div>` : "");
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
  }

  // clics dentro del chat
  $("#msgs").addEventListener("click", (e) => {
    const a = e.target.closest("a[data-url]");
    if (a) { e.preventDefault(); call(api.OpenURL(a.dataset.url)); return; }
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const id = b.dataset.id;
    switch (b.dataset.act) {
      case "accept": call(api.AcceptBundle(active, id)); break;
      case "reject": api.RejectBundle(active, id); break;
      case "cancel-in": if (seguro(b, "¿Seguro? Pulsa otra vez")) api.CancelBundle(active, id); break;
      case "files": openFiles(b.dataset.kind, id); break;
      case "zoom": openZoom(b.dataset.kind, id, +b.dataset.i); break;
      case "who":
        if (!quienes.delete(id)) { quienes.add(id); llegadas.delete(id); }
        renderRoom(false);
        break;
      case "open-in": call(api.OpenBundle(active, id)).then((why) => why && toast(why, "msg")); break;
      case "reveal-in": call(api.RevealBundle(active, id)); break;
      case "reveal-out": call(api.RevealOut(id)); break;
      case "retire":
        if (seguro(b)) { api.DeleteBundle(active, id); toast("Envío retirado"); }
        break;
    }
  });

  // ---------- escribir ----------
  // Lo que se deja a medias se queda en su chat, también al cerrar la ventana.
  let drafts = {};
  try { drafts = JSON.parse(localStorage.getItem("borradores")) || {}; } catch {}
  function saveDrafts() { try { localStorage.setItem("borradores", JSON.stringify(drafts)); } catch {} }
  function keepDraft() {
    if (!active) return;
    if (text.value.trim()) drafts[active] = text.value; else delete drafts[active];
    saveDrafts();
  }
  function dropDraft(id) { if (id === active) text.value = ""; delete drafts[id]; saveDrafts(); }
  const text = $("#text");
  function autosize() { text.style.height = "auto"; text.style.height = Math.min(160, text.scrollHeight) + "px"; text.style.overflowY = text.scrollHeight > 160 ? "auto" : "hidden"; }
  let lastTyping = 0;
  text.addEventListener("input", () => {
    autosize();
    clearTimeout(text._t);
    text._t = setTimeout(keepDraft, 400);
    if (active && Date.now() - lastTyping > 2500 && text.value.trim()) { lastTyping = Date.now(); api.Typing(active); }
  });
  text.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  $("#send").addEventListener("click", send);
  function send() {
    const t = text.value.trim();
    if (!active) return;
    enviaPegado();
    if (!t) return;
    const id = active;
    dropDraft(id);
    autosize();
    lastTyping = 0;
    Promise.resolve(api.SendText(id, t)).catch((e) => { // no ha salido: que no se pierda
      toast(String(e), "error");
      if (id !== active) { if (!drafts[id]) { drafts[id] = t; saveDrafts(); } }
      else if (!text.value) { text.value = t; autosize(); keepDraft(); }
    });
  }

  // ---------- pegar ----------
  // Archivos copiados en el Explorador (van por su ruta) o una captura (se guarda en la carpeta
  // de TurboSEND). Se quedan encima del campo hasta que se envían o se quitan.
  const pegado = new Map(); // chat -> [{path, name, size, dir, url, nuestra}]
  const enBase64 = (f) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(",") + 1)); r.onerror = () => mal("No se ha podido leer lo que has copiado. Prueba a copiarlo otra vez."); r.readAsDataURL(f); });
  document.addEventListener("paste", async (e) => {
    const dt = e.clipboardData, t = e.target;
    if (!dt || !dt.types.includes("Files") || dt.types.includes("text/plain") || conVentanita()) return; // texto: como siempre
    if (t !== text && t.closest && t.closest("input, textarea, [contenteditable=true]")) return;
    e.preventDefault();
    const copiado = [...dt.files]; // después ya no se puede leer
    if (!active) await newRoom();
    if (!active) return;
    const id = active, lista = [];
    try {
      for (const p of (await api.ClipboardFiles()) || []) {
        const f = copiado.find((x) => x.name === p.name && x.type.startsWith("image/") && x.size < 20e6);
        lista.push({ ...p, url: f ? URL.createObjectURL(f) : "" });
      }
      if (!lista.length) for (const f of copiado) if (f.type.startsWith("image/")) lista.push({ ...await api.SavePasted(f.name, await enBase64(f)), url: URL.createObjectURL(f), nuestra: true });
    } catch (x) { toast(String(x), "error"); }
    if (!lista.length) { toast("Eso no se puede pegar aquí. Copia archivos, una captura o texto.", "error"); return; }
    const ya = pegado.get(id) || [];
    pegado.set(id, ya.concat(lista.filter((p) => !ya.some((y) => y.path === p.path))));
    pintaPegado();
    if (id === active) text.focus();
  });
  function pintaPegado() {
    const l = pegado.get(active) || [];
    $("#pasted").hidden = !l.length;
    $("#pasted-l").innerHTML = l.map((p, i) => `<div class="pitem"><div class="tile">${p.url ? `<img src="${p.url}" alt="">` : svg(p.dir ? "folder" : typeOf(p.name))}</div><div><b title="${esc(p.name)}">${esc(p.name)}</b><span>${p.dir ? "Carpeta" : fmtBytes(p.size)}</span></div><button class="ibtn" data-quita="${i}" title="Quitar">${svg("x")}</button></div>`).join("");
  }
  function sueltaPegado(l) { for (const p of l) if (p.url) URL.revokeObjectURL(p.url); }
  $("#pasted-l").addEventListener("click", (e) => {
    const b = e.target.closest("[data-quita]");
    if (!b) return;
    const l = pegado.get(active), fuera = l.splice(+b.dataset.quita, 1);
    if (fuera[0].nuestra) api.DropPasted(fuera[0].path);
    sueltaPegado(fuera);
    pintaPegado();
    text.focus();
  });
  function tiraPegado(id) {
    const l = pegado.get(id) || [];
    for (const p of l) if (p.nuestra) api.DropPasted(p.path);
    sueltaPegado(l);
    pegado.delete(id);
  }
  function enviaPegado() {
    const id = active, l = pegado.get(id) || [];
    if (!l.length) return;
    pegado.delete(id);
    pintaPegado();
    api.SendPasted(id, l.map((p) => p.path)).then(() => sueltaPegado(l), (x) => {
      toast(String(x), "error");
      pegado.set(id, l);
      pintaPegado();
    });
  }
  $("#pasted-send").addEventListener("click", () => { enviaPegado(); text.focus(); });
  const attMenu = $("#att-menu");
  $("#att").addEventListener("click", (e) => { e.stopPropagation(); attMenu.hidden = !attMenu.hidden; });
  attMenu.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pick]");
    if (!b) return;
    attMenu.hidden = true;
    if (b.dataset.pick === "path") { openPath(); return; }
    call(b.dataset.pick === "folder" ? api.PickFolder(active) : api.PickFiles(active));
  });

  // ---------- enviar por su ruta ----------
  const pathm = $("#pathm"), ptext = $("#p-text");
  function openPath() {
    $("#p-err").hidden = true;
    ptext.value = "";
    pathm.hidden = false;
    ptext.focus();
  }
  async function sendPath() {
    const b = $("#p-send");
    if (b.disabled) return;
    b.disabled = true;
    try { await api.SendByPath(active || "", ptext.value); pathm.hidden = true; }
    catch (e) { const t = String(e.message || e); $("#p-err").textContent = t[0].toUpperCase() + t.slice(1); $("#p-err").hidden = false; ptext.focus(); }
    b.disabled = false;
  }
  $("#p-send").addEventListener("click", sendPath);
  ptext.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); sendPath(); } });

  // ---------- cabecera del chat ----------
  $("#r-name").addEventListener("dblclick", startRename);
  function startRename() {
    if (!R) return;
    const n = $("#r-name"), id = active, was = R.name;
    n.contentEditable = "true";
    n.focus();
    const r = document.createRange(); r.selectNodeContents(n);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const done = (save) => {
      n.onkeydown = n.onblur = null; // antes que nada: dejar de editarlo dispara «blur»
      n.contentEditable = "false";
      const v = n.textContent.trim();
      if (save && v && v !== was) {
        call(api.RenameRoom(id, v));
        if ([...v].length > 80) toast("Es muy largo: se queda en las primeras 80 letras", "msg");
        if (id === active) return;
      }
      n.textContent = R ? R.name : was;
    };
    n.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); done(true); } if (e.key === "Escape") { e.preventDefault(); done(false); } };
    n.onblur = () => done(true);
  }

  function place(pop, anchor) {
    const r = anchor.getBoundingClientRect();
    pop.style.top = r.bottom + 8 + "px";
    pop.style.left = Math.max(12, Math.min(window.innerWidth - pop.offsetWidth - 12, r.right - pop.offsetWidth)) + "px";
  }
  function closePops() { $("#invite").hidden = true; $("#rmenu").hidden = true; attMenu.hidden = true; }
  document.addEventListener("click", (e) => { if (!e.target.closest(".pop, #r-invite, #r-menu, #att")) closePops(); });

  function linkRow(cls, icon, label, url, na) {
    return `<div class="link ${cls}"${url ? ` data-qr="${esc(url)}" data-que="${esc(label)}"` : ""}><span class="kind">${svg(icon)}${label}</span>${url ? `<span class="url" title="${esc(url)}">${esc(url.replace(/^https?:\/\//, ""))}</span>` : `<span class="url na">${esc(na)}</span>`}<button class="copy" data-copy="${esc(url || "")}" ${url ? "" : "disabled"}>${svg("copy")}<span>Copiar</span></button></div>`;
  }
  function inviteHTML() {
    const L = (R && R.links) || {};
    const t = S.tunnel, d = S.direct;
    const naCf = t.status === "off" ? "Túnel desactivado" : t.status === "error" ? "Reconectando…" : "Conectando con Cloudflare…";
    const naDir = d.status === "cgnat" ? "No disponible (CG-NAT)" : d.status === "noupnp" ? "No disponible (sin UPnP)" : d.status === "searching" ? "Buscando el router…" : "No disponible";
    return linkRow("direct", "zap", "Directo", L.direct, naDir) + linkRow("cf", "cloud", t.mode === "domain" ? "Tu dominio" : "Cloudflare", L.cloudflare, naCf) + linkRow("lan", "home", "Red local", L.lan, "Sin red local");
  }
  const invLinks = () => { const L = (R && R.links) || {}; return { direct: L.direct, cf: S.tunnel.status === "online" ? L.cloudflare : "", lan: L.lan }; };
  function paintInvite() {
    const L = invLinks(), t = S.tunnel;
    const html = inviteHTML();
    const box = $("#inv-links");
    if (box._h !== html) { box.innerHTML = html; box._h = html; }
    pintaQR();
    const out = L.direct || L.cf;
    const soon = ["starting", "checking", "preparing", "error"].includes(t.status) || S.direct.status === "searching";
    const b = $("#inv-msg");
    b.disabled = !out && (soon || !L.lan);
    b.lastChild.textContent = out ? "Copiar invitación" : soon ? "Esperando el enlace…" : L.lan ? "Copiar invitación para tu red local" : "No hay ningún enlace";
    $("#inv-note").textContent = !out && !soon ? (L.lan ? "Solo vale para quien esté en tu misma red. Para invitar a alguien de fuera, activa Cloudflare en Ajustes." : "Activa Cloudflare en Ajustes para tener un enlace.")
      : t.mode === "domain" ? "Los enlaces de tu dominio no cambian." : "El enlace de Cloudflare cambia cada vez que abres TurboSEND. El directo ⚡ se mantiene mientras no cambie tu IP.";
  }
  // Un código para el móvil. El del enlace por el que se pasa el ratón; si no, el que vale
  // desde cualquier sitio.
  const qrs = new Map();
  let qrDe = "";
  async function pintaQR(url) {
    const filas = [...document.querySelectorAll("#inv-links [data-qr]")];
    const fila = filas.find((f) => f.dataset.qr === (url || qrDe)) || filas.find((f) => f.classList.contains("cf")) || filas[0];
    for (const f of filas) f.classList.toggle("on", f === fila);
    const box = $("#qr");
    const enseña = (si) => { // con el código al lado la ventanita es más ancha
      box.hidden = !si;
      $("#invite").classList.toggle("conqr", !!si);
      if (!$("#invite").hidden) place($("#invite"), $("#r-invite"));
    };
    if (!fila) { enseña(false); return; }
    const u = qrDe = fila.dataset.qr;
    if (!qrs.has(u)) { qrs.set(u, await api.QR(u)); if (u !== qrDe) return; }
    if (box._u !== u) { $("#qr-img").innerHTML = qrs.get(u); box._u = u; }
    $("#qr-t").textContent = "Apunta con la cámara · " + fila.dataset.que;
    enseña(qrs.get(u));
  }
  for (const ev of ["mouseover", "focusin"]) $("#inv-links").addEventListener(ev, (e) => { const f = e.target.closest("[data-qr]"); if (f && f.dataset.qr !== qrDe) pintaQR(f.dataset.qr); });

  // Con la ventanita abierta, los enlaces salen en cuanto los hay.
  let invKey = "";
  function followInvite() {
    if ($("#invite").hidden) return;
    const k = [S.tunnel.status, S.tunnel.mode, S.tunnel.url, S.direct.status, S.direct.publicIP, S.direct.extPort, S.lan].join("|");
    if (k === invKey) return;
    invKey = k;
    loadRoom(false).then(() => { if (R && !$("#invite").hidden) paintInvite(); });
  }
  function toggleInvite() {
    const pop = $("#invite");
    $("#rmenu").hidden = true;
    if (!pop.hidden) { pop.hidden = true; return; }
    loadRoom(false).then(() => {
      if (!R) return;
      pop.hidden = false;
      qrDe = "";
      paintInvite();
      place(pop, $("#r-invite"));
    });
  }
  $("#r-invite").addEventListener("click", (e) => { e.stopPropagation(); toggleInvite(); });
  $("#invite").addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy]");
    if (b && b.dataset.copy) { copyBtn(b, b.dataset.copy); if (b.closest(".cf")) enlaceCopiado(); }
  });
  $("#inv-msg").addEventListener("click", () => {
    const L = invLinks(), cf = L.cf;
    const lines = [`¡Hola! Te abro un chat para pasarnos archivos (de cualquier tamaño) y escribirnos:`, ""];
    if (L.direct) lines.push("⚡ " + L.direct);
    if (cf) lines.push((L.direct ? "☁️ Si el rápido no va: " : "🔗 ") + cf);
    if (!L.direct && !cf && L.lan) lines.push("🏠 " + L.lan + " (tienes que estar en mi misma red)");
    lines.push("", "Se abre en el navegador, sin instalar nada.");
    call(api.CopyText(lines.join("\n")).then(() => { toast("Invitación copiada: pégala en WhatsApp, Discord…"); if (cf) enlaceCopiado(); }));
  });
  function copyBtn(b, text) {
    api.CopyText(text).then(() => {
      b.classList.add("done");
      b.innerHTML = svg("check") + "<span>Copiado</span>";
      setTimeout(() => { b.classList.remove("done"); b.innerHTML = svg("copy") + "<span>Copiar</span>"; }, 1500);
    });
  }

  $("#r-menu").addEventListener("click", (e) => {
    e.stopPropagation();
    const m = $("#rmenu");
    $("#invite").hidden = true;
    if (!m.hidden || !R) { m.hidden = true; return; }
    for (const b of m.querySelectorAll("[data-auto]")) b.classList.toggle("sel", (R.auto || "") === b.dataset.auto);
    $("#auto-def").textContent = S.settings.autoAccept ? "(ahora: sí)" : "(ahora: no)";
    const del = m.querySelector('[data-rm="delete"]');
    delete del.dataset.confirm;
    del.lastChild.textContent = "Eliminar chat";
    m.hidden = false;
    place(m, $("#r-menu"));
  });
  $("#rmenu").addEventListener("click", (e) => {
    const a = e.target.closest("[data-auto]");
    if (a) { api.SetRoomAuto(active, a.dataset.auto); if (R) R.auto = a.dataset.auto; $("#rmenu").hidden = true; toast("Preferencia guardada"); return; }
    const b = e.target.closest("[data-rm]");
    if (!b) return;
    if (b.dataset.rm === "rename") { $("#rmenu").hidden = true; startRename(); }
    if (b.dataset.rm === "recv") { $("#rmenu").hidden = true; api.OpenRecvDir(active); }
    if (b.dataset.rm === "access") { $("#rmenu").hidden = true; openAccess(); }
    if (b.dataset.rm === "delete") {
      if (b.dataset.confirm) { $("#rmenu").hidden = true; const id = active; dropDraft(id); closeRoom(); tiraPegado(id); api.DeleteRoom(id); toast("Chat eliminado"); }
      else { b.dataset.confirm = "1"; b.lastChild.textContent = "Pulsa otra vez: se borra el chat y su enlace"; }
    }
  });

  // ---------- quién puede entrar ----------
  $("#r-members").addEventListener("click", (e) => { e.stopPropagation(); closePops(); openAccess(); });
  let A = null, accNota = ""; // lo último que ha dicho Go, y lo que se acaba de hacer
  let poniendo = "";          // «clave» o «fecha»: lo que se está escribiendo
  async function openAccess() {
    accNota = poniendo = "";
    await loadAccess();
    if (A) $("#accm").hidden = false;
  }
  async function loadAccess() {
    try { A = await api.GetAccess(active); } catch (e) { A = null; $("#accm").hidden = true; toast(String(e), "error"); return; }
    paintAccess();
  }
  function paintAccess() {
    const gente = A.members.length ? A.members.map((m) => `<div class="per"><div class="av" style="--avc:${colorOf(m)}">${esc(initial(m.name))}${m.online ? '<i class="st"></i>' : ""}</div><div><b>${esc(m.name)}</b><span>${m.online ? "Conectado ahora" : "Ha entrado, ahora no está"}</span></div><button class="btn ghost sm" data-ac="kick" data-pid="${esc(m.pid)}">Quitar</button></div>`).join("")
      : `<p class="hint">Aún no ha entrado nadie. Con «Invitar» tienes el enlace.</p>`;
    const nota = accNota ? `<div class="nota"><span>${esc(accNota)}</span></div>` : "";
    const cifra = A.sinCifrar && (A.clave || poniendo === "clave") ? " Ojo: el enlace directo y el de tu red van sin cifrar y ahí no protege igual. Para algo delicado, pasa el de Cloudflare." : "";
    let clave = `<div class="row"><div><b>Pedir una clave</b><span>${A.clave ? "Quien entre por primera vez tiene que escribirla." : "Además del enlace, hay que saberse la clave."}${cifra}</span></div>`;
    clave += poniendo === "clave" ? "</div>" : A.clave ? `<div class="btnrow"><button class="btn ghost sm" data-ac="key">Cambiarla</button><button class="btn ghost sm" data-ac="nokey">Quitarla</button></div></div>` : `<button class="btn ghost sm" data-ac="key">Poner clave</button></div>`;
    if (poniendo === "clave") clave += `<div class="row claves"><input class="txt" id="ac-key" maxlength="60" placeholder="Al menos 4 letras o números" aria-label="Clave" autocomplete="off" spellcheck="false"><button class="btn primary sm" data-ac="savekey">Poner</button><button class="btn ghost sm" data-ac="undo">Cancelar</button></div><p class="hint">Apúntala o mándasela ya: aquí no se guarda y no se puede volver a ver.</p>`;
    const fin = `<div class="row"><div><b>Cerrar el chat</b><span>${A.cerrado ? `Se cerró el ${esc(finDe(A.hasta))}: no puede entrar nadie.` : A.hasta ? `Se cierra solo el ${esc(finDe(A.hasta))}. Lo que hay no se borra.` : "Puedes ponerle un día. A partir de ahí no entra nadie, pero lo que hay no se borra."}</span></div>
      <select class="txt" id="ac-end" aria-label="Cuándo se cierra">${A.hasta ? `<option value="=" selected>${A.cerrado ? "Cerrado" : "El " + esc(dateFmt.format(new Date(A.hasta)))}</option>` : ""}<option value="0">Nunca</option><option value="1">Dentro de un día</option><option value="7">Dentro de una semana</option><option value="30">Dentro de un mes</option><option value="d"${poniendo === "fecha" ? " selected" : ""}>Elegir el día…</option></select></div>`
      + (poniendo === "fecha" ? `<div class="row claves"><input class="txt" type="date" id="ac-day" min="${hoyISO()}" aria-label="Último día"><button class="btn primary sm" data-ac="saveday">Poner</button><button class="btn ghost sm" data-ac="undo">Cancelar</button></div>` : "");
    $("#acc").innerHTML = `<div class="gente">${gente}</div>${nota}
      <div class="row"><div><b>El enlace</b><span>Vale para cualquiera que lo tenga. Si lo cambias, el de antes deja de valer para gente nueva; quien ya está dentro sigue igual.</span></div><button class="btn ghost sm" data-ac="link">Cambiar el enlace</button></div>
      ${clave}${fin}`;
  }
  const hoyISO = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 10); };
  async function ponAcceso(p, nota) { // hace algo, lo cuenta y vuelve a mirar cómo queda
    try { await p; } catch (e) { toast(String(e), "error"); return; }
    accNota = nota || "";
    poniendo = "";
    await loadAccess();
  }
  function ponClave() { ponAcceso(api.SetRoomKey(active, $("#ac-key").value), "Clave puesta. Quien ya está dentro no la necesita."); }
  $("#acc").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ac]");
    if (!b) return;
    const m = A.members.find((x) => x.pid === b.dataset.pid);
    switch (b.dataset.ac) {
      case "kick": if (seguro(b)) ponAcceso(api.Kick(active, m.pid), `${m.name} ya no ve el chat ni puede bajar nada. Con el enlace podría volver desde otro navegador: si no quieres, cámbialo aquí debajo.`); break;
      case "link": if (seguro(b)) ponAcceso(api.ChangeLink(active), "Enlace cambiado. El nuevo está en «Invitar»."); break;
      case "key": poniendo = "clave"; paintAccess(); $("#ac-key").focus(); break;
      case "nokey": if (seguro(b)) ponAcceso(api.SetRoomKey(active, ""), "Ya no pide clave."); break;
      case "savekey": if ($("#ac-key").value.trim()) ponClave(); else $("#ac-key").focus(); break;
      case "saveday": {
        const v = $("#ac-day").value;
        if (!v) { $("#ac-day").focus(); break; }
        ponAcceso(api.SetRoomEnd(active, new Date(v + "T23:59:00").getTime()));
        break;
      }
      case "undo": poniendo = ""; paintAccess(); break;
    }
  });
  $("#acc").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "ac-key" && e.target.value.trim()) ponClave(); });
  $("#acc").addEventListener("change", (e) => {
    if (e.target.id !== "ac-end") return;
    const v = e.target.value;
    if (v === "d") { poniendo = "fecha"; paintAccess(); $("#ac-day").focus(); }
    else if (v !== "=") ponAcceso(api.SetRoomEnd(active, +v ? Date.now() + v * 864e5 : 0));
  });

  // ---------- los archivos de un envío ----------
  // La lista llega por partes: puede haber miles.
  let F = null;
  function rangos(l) { // [0,1,2,7] -> «0-2,7»
    const out = [];
    for (let i = 0; i < l.length; i++) {
      const a = i;
      while (l[i + 1] === l[i] + 1) i++;
      out.push(a === i ? l[a] : l[a] + "-" + l[i]);
    }
    return out.join(",");
  }
  function openFiles(kind, id) {
    const v = (kind === "out" ? R.out : R.in)[id];
    if (!v) return;
    const m = R.members.find((x) => x.pid === v.from), aqui = m && m.online;
    const quedan = v.some ? v.count - v.some : v.count;
    // Se puede elegir mientras no esté ya en marcha y haya quien lo mande.
    const elige = kind === "in" && (v.status === "offered" || aqui && (v.status === "rejected" || v.status === "cancelled" && v.by === "host" || v.status === "done" && v.some));
    F = { kind, id, room: active, elige, n: v.count, count: quedan, total: v.total - (v.some ? v.someTotal : 0), entero: !v.some, todos: false, sel: new Map(), q: "", next: 0, turno: 0 };
    $("#fl-name").textContent = v.name;
    $("#fl-sub").textContent = metaOf(v);
    $("#fl-q").value = "";
    $("#fl-q").closest(".fl-top").hidden = v.count <= 12 && !elige;
    $("#fl-foot").hidden = $("#fl-all").hidden = !elige;
    $("#filesm").hidden = false;
    $("#fl").innerHTML = "";
    pieFiles();
    masFiles(true);
    $("#fl").focus();
  }
  async function masFiles(nueva) {
    if (!F || F.pidiendo && !nueva || F.next < 0) return;
    const f = F, turno = nueva ? ++f.turno : f.turno;
    f.pidiendo = true;
    let l;
    try { l = await api.ListFiles(f.kind, f.room, f.id, f.next, f.q); }
    catch (e) { if (f === F) { $("#filesm").hidden = true; toast(String(e), "error"); } return; }
    if (f !== F || turno !== f.turno) return;
    f.pidiendo = false;
    f.next = l.next;
    const filas = l.files.map((x) => {
      const k = x.rel.lastIndexOf("/") + 1, dir = x.rel.slice(0, k), nombre = x.rel.slice(k);
      const dentro = `${svg(typeOf(nombre))}<span title="${esc(x.rel)}">${dir ? `<small>${esc(dir)}</small>` : ""}${esc(nombre)}</span>`;
      if (x.state) return `<div class="fi">${dentro}<em class="ok">✓ ${esc(x.state)}</em></div>`;
      if (!f.elige) return `<div class="fi">${dentro}<em>${fmtBytes(x.size)}</em></div>`;
      return `<label class="fi"><input type="checkbox" data-f="${x.i}" data-s="${x.size}"${f.todos !== f.sel.has(x.i) ? " checked" : ""}>${dentro}<em>${fmtBytes(x.size)}</em></label>`;
    }).join("");
    if (nueva) { f.estos = false; pieFiles(); }
    if (nueva) { $("#fl").innerHTML = filas || `<div class="fl-empty">Ningún archivo se llama así</div>`; $("#fl").scrollTop = 0; }
    else $("#fl").insertAdjacentHTML("beforeend", filas);
    llenaFiles();
  }
  function llenaFiles() { const el = $("#fl"); if (el.scrollHeight - el.scrollTop - el.clientHeight < 700) masFiles(); }
  // Con «Marcar todos» no hace falta haberlos cargado: se apuntan los que se quitan.
  function pieFiles() {
    let n = F.sel.size, t = [...F.sel.values()].reduce((a, b) => a + b, 0);
    if (F.todos) { n = F.count - n; t = F.total - t; }
    F.marcados = n;
    $("#fl-get").disabled = !n || F.marcando;
    $("#fl-get").textContent = n ? `Descargar ${nf0.format(n)} (${fmtBytes(t)})` : "Descargar";
    $("#fl-hint").textContent = n ? "" : "Marca los que quieras";
    $("#fl-all").textContent = F.marcando ? "Marcando…" : F.q ? (F.estos ? "Desmarcar estos" : "Marcar estos") : F.todos && !F.sel.size ? "No marcar ninguno" : "Marcar todos";
  }
  $("#fl").addEventListener("scroll", llenaFiles, { passive: true });
  $("#fl").addEventListener("change", (e) => {
    const i = +e.target.dataset.f;
    if (e.target.checked !== F.todos) F.sel.set(i, +e.target.dataset.s); else F.sel.delete(i);
    pieFiles();
  });
  // Buscando, solo se marcan los que salen: hay que traerlos todos, no solo los que se ven.
  async function marcaEstos() {
    if (F.marcando) return;
    const f = F, q = f.q, si = !f.estos, l = [];
    f.marcando = true; // con miles tarda un poco: que no se descargue lo de antes
    pieFiles();
    try {
      for (let desde = 0; desde >= 0;) {
        const t = await api.ListFiles(f.kind, f.room, f.id, desde, q);
        if (f !== F || q !== f.q) return;
        l.push(...t.files.filter((x) => !x.state));
        desde = t.next;
      }
    } catch (e) { if (f === F) toast(String(e), "error"); return; }
    finally { f.marcando = false; if (f === F) pieFiles(); }
    for (const x of l) if (si !== f.todos) f.sel.set(x.i, x.size); else f.sel.delete(x.i);
    f.estos = si;
    for (const c of document.querySelectorAll("#fl [data-f]")) c.checked = si;
    pieFiles();
  }
  $("#fl-all").addEventListener("click", () => {
    if (F.q) { marcaEstos(); return; }
    F.todos = !(F.todos && !F.sel.size);
    F.sel.clear();
    for (const c of document.querySelectorAll("#fl [data-f]")) c.checked = F.todos;
    pieFiles();
  });
  let flT = 0;
  $("#fl-q").addEventListener("input", () => { clearTimeout(flT); flT = setTimeout(() => { if (!F) return; F.q = $("#fl-q").value.trim(); F.next = 0; masFiles(true); }, 140); });
  $("#fl-get").addEventListener("click", async () => {
    const f = F, l = [];
    if (!f.marcados) return;
    for (let i = 0; i < f.n; i++) if (f.todos !== f.sel.has(i)) l.push(i);
    try { await (f.entero && l.length === f.n ? api.AcceptBundle(f.room, f.id) : api.AcceptSome(f.room, f.id, rangos(l))); $("#filesm").hidden = true; }
    catch (e) { toast(String(e), "error"); }
  });

  // ---------- una foto en grande ----------
  let Z = null;
  function openZoom(kind, id, i) {
    const v = (kind === "out" ? R.out : R.in)[id];
    if (!v) return;
    const l = conFoto(kind, v);
    Z = { kind, id, v, l, k: Math.max(0, l.indexOf(i)) };
    $("#z-img").removeAttribute("src");
    $("#zoomm").hidden = false;
    pintaZoom();
  }
  async function pintaZoom() {
    const z = Z, i = z.l[z.k], clave = claveFoto(z.kind, z.v, i), im = $("#z-img");
    $("#z-prev").hidden = z.k === 0;
    $("#z-next").hidden = z.k === z.l.length - 1;
    const b = $("#z-act");
    b.hidden = z.kind === "out";
    b.textContent = z.v.status === "done" ? "Mostrar en carpeta" : "Descargar";
    if (z.v.status !== "done" && z.v.status !== "offered") b.hidden = true;
    $("#z-name").textContent = z.v.count > 1 ? "" : z.v.name;
    $("#z-sub").textContent = "";
    if (fotos.has(clave)) im.src = fotos.get(clave);
    api.ListFiles(z.kind, active, z.id, i, "").then((l) => {
      if (z !== Z || i !== z.l[z.k] || !l.files[0]) return;
      $("#z-name").textContent = l.files[0].rel.split("/").pop();
      $("#z-sub").textContent = fmtBytes(l.files[0].size) + ((z.v.videos || []).includes(i) ? " · vídeo: aquí solo se ve una imagen" : "");
    }).catch(() => {});
    const src = await foto(clave, true).catch(() => "");
    if (src && z === Z && i === z.l[z.k]) im.src = src;
  }
  const pasaZoom = (d) => { if (Z && Z.l[Z.k + d] !== undefined) { Z.k += d; pintaZoom(); } };
  $("#z-prev").addEventListener("click", () => pasaZoom(-1));
  $("#z-next").addEventListener("click", () => pasaZoom(1));
  document.addEventListener("keydown", (e) => { if (!$("#zoomm").hidden && (e.key === "ArrowLeft" || e.key === "ArrowRight")) pasaZoom(e.key === "ArrowLeft" ? -1 : 1); });
  $("#z-act").addEventListener("click", () => {
    const { v, id, l, k } = Z;
    $("#zoomm").hidden = true;
    if (v.status === "done") call(api.RevealBundle(active, id));
    else call(v.count === 1 ? api.AcceptBundle(active, id) : api.AcceptSome(active, id, String(l[k])));
  });

  // ---------- nuevo chat / bienvenida ----------
  let creating = false; // un doble clic no crea dos
  async function newRoom() {
    if (creating) return;
    creating = true;
    try { await openRoom(await api.NewRoom()); } finally { setTimeout(() => { creating = false; }, 400); }
  }
  $("#new-room").addEventListener("click", newRoom);
  $("#w-new").addEventListener("click", newRoom);
  $("#w-files").addEventListener("click", () => call(api.PickFiles("")));
  $("#w-folder").addEventListener("click", () => call(api.PickFolder("")));

  // ---------- actividad ----------
  const layout = $("#layout");
  let showAct = window.innerWidth >= 1250;
  try { const v = localStorage.getItem("actividad"); if (v) showAct = v === "1"; } catch {}
  function setAct(v) { showAct = v; layout.classList.toggle("no-act", !v); $("#wb-act").classList.toggle("on", v); }
  setAct(showAct);
  $("#wb-act").addEventListener("click", () => {
    setAct(!showAct);
    try { localStorage.setItem("actividad", showAct ? "1" : "0"); } catch {}
    if (S) renderActivity();
  });

  function renderActivity() {
    if (!showAct) return;
    const [a, au] = splitSpeed(S.speed), [b, bu] = splitSpeed(S.speedIn);
    $("#sp-up").textContent = a; $("#sp-up-u").textContent = au;
    $("#sp-down").textContent = b; $("#sp-down-u").textContent = bu;
    drawSpark(S.history || [], S.historyIn || []);
    const list = [...S.transfers.filter((t) => t.status === "active"), ...S.transfers.filter((t) => t.status !== "active")].slice(0, 8);
    const act = S.transfers.filter((t) => t.status === "active").length;
    $("#tx-count").textContent = act ? act + " activa" + (act === 1 ? "" : "s") : "";
    const html = list.length ? list.map((t) => {
      const p = t.total ? Math.min(100, (t.bytes / t.total) * 100) : 0;
      const right = t.status === "done" ? "Completada" : t.status === "stalled" ? "En pausa" : t.speed > 0 ? fmtSpeed(t.speed) : "…";
      const via = { cloudflare: "Cloudflare", direct: "Directo", lan: "Red local", local: "Este PC" }[t.via] || t.via;
      return `<div class="tx ${t.dir === "in" ? "in" : "out"} ${t.status}"><div class="tx-top"><span class="dir ${t.dir === "in" ? "in" : "out"}">${t.dir === "in" ? "↓" : "↑"}</span><span class="nm" title="${esc(t.label)}">${esc(t.dir === "in" ? "De " + t.who : t.label)}</span><span class="sp">${right}</span></div><div class="tx-bar"><i style="width:${p.toFixed(1)}%"></i></div><div class="tx-sub"><span>${esc(t.dir === "in" ? via : (t.who || t.ip) + " · " + via)}${t.turbo ? " · turbo" : ""}</span><span>${fmtBytes(t.bytes)} / ${fmtBytes(t.total)}</span></div></div>`;
    }).join("") : `<div class="tx-empty">Aquí verás en directo lo que entra y sale</div>`;
    const el = $("#transfers");
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
    renderNet();
  }

  function renderNet() {
    const t = S.tunnel, d = S.direct;
    const [tc, tt] = tunnelBadge(t), [dc, dt] = directBadge(d);
    let td;
    if (t.status === "online") td = `<code>${esc(t.url.replace("https://", ""))}</code>${t.mode === "domain" ? "" : "<br>Cambia cada vez que abres TurboSEND."}${t.message ? "<br>" + esc(t.message) : ""}`;
    else if (t.status === "preparing") td = esc(t.message) + `<div class="npb"><i style="width:${Math.round((t.progress || 0) * 100)}%"></i></div>`;
    else td = esc(t.message || (t.status === "off" ? "Desactivado en ajustes." : "Conectando…"));
    if (t.domainErr) td += `<br><span class="warn">${esc(t.domainErr)}</span>`;
    let dd = esc(d.message || "");
    if (d.publicIP && (d.status === "ok" || d.status === "verified" || d.status === "manual")) dd = `<code>${esc(d.publicIP)}:${d.extPort}</code><br>` + dd;
    const html = `
      <div class="net-row"><div class="net-ic cf">${svg("cloud")}</div><div><div class="net-t">${t.mode === "domain" ? "Tu dominio" : "Cloudflare"} <i class="dot ${tc}"></i><small>${tt}</small></div><div class="net-d">${td}</div><div class="net-a">${t.status === "off" ? `<button class="mini" data-net="tunnel-on">Activar</button>` : `<button class="mini" data-net="tunnel">Reiniciar</button>`}<button class="mini" data-net="log">Registro</button></div></div></div>
      <div class="net-row"><div class="net-ic direct">${svg("zap")}</div><div><div class="net-t">Directo · UPnP <i class="dot ${dc}"></i><small>${dt}</small></div><div class="net-d">${dd}</div><div class="net-a">${d.status === "off" && !S.settings.upnp ? `<button class="mini" data-net="direct-on">Activar</button>` : `<button class="mini" data-net="direct">Reintentar</button>`}</div></div></div>
      <div class="net-row"><div class="net-ic lan">${svg("home")}</div><div><div class="net-t">Red local</div><div class="net-d">${S.lan ? `<code>${esc(S.lan.replace("http://", ""))}</code>` : "Sin red local"}</div></div></div>
      ${S.serverErr ? `<div class="net-row"><div class="net-ic">${svg("alert")}</div><div class="net-d" style="color:var(--bad)">${esc(S.serverErr)}</div></div>` : ""}`;
    const el = $("#net");
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
  }
  $("#net").addEventListener("click", (e) => {
    const b = e.target.closest("[data-net]");
    if (!b) return;
    if (b.dataset.net === "tunnel") { api.RestartTunnel(); toast("Reiniciando el túnel…"); }
    if (b.dataset.net === "direct") { api.RetryDirect(); toast("Buscando el router otra vez…"); }
    if (b.dataset.net === "tunnel-on") call(api.SaveSettings({ ...S.settings, tunnel: true }));
    if (b.dataset.net === "direct-on") call(api.SaveSettings({ ...S.settings, upnp: true }));
    if (b.dataset.net === "log") openLog();
  });

  const spark = $("#spark");
  function drawSpark(up, down) {
    const dpr = devicePixelRatio || 1, w = spark.clientWidth, ht = spark.clientHeight;
    if (!w) return;
    if (spark.width !== w * dpr) { spark.width = w * dpr; spark.height = ht * dpr; }
    const ctx = spark.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, ht);
    const N = 120;
    const pad = (h) => Array(Math.max(0, N - h.length)).fill(0).concat(h.slice(-N));
    const U = pad(up), D = pad(down);
    const max = Math.max(1024 * 1024, ...U, ...D) * 1.15;
    const x = (i) => (i / (N - 1)) * w, y = (v) => ht - 2 - (v / max) * (ht - 6);
    ctx.strokeStyle = tinta("--velo", .05); ctx.lineWidth = 1;
    for (let k = 1; k < 3; k++) { ctx.beginPath(); ctx.moveTo(0, (ht / 3) * k); ctx.lineTo(w, (ht / 3) * k); ctx.stroke(); }
    const line = (data, color, fillA) => {
      ctx.beginPath();
      data.forEach((v, i) => { if (!i) ctx.moveTo(x(i), y(v)); else ctx.quadraticCurveTo(x(i - 1), y(data[i - 1]), (x(i - 1) + x(i)) / 2, (y(data[i - 1]) + y(v)) / 2); });
      ctx.lineTo(w, y(data[N - 1]));
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
      ctx.lineTo(w, ht); ctx.lineTo(0, ht); ctx.closePath();
      const f = ctx.createLinearGradient(0, 0, 0, ht); f.addColorStop(0, fillA); f.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = f; ctx.fill();
    };
    line(D, tinta("--dim"), tinta("--dim", .14));
    line(U, tinta("--txt"), tinta("--txt", .12));
  }

  // ---------- ajustes ----------
  let draftRecv = "";
  async function openSettings() {
    if (!S) S = await api.GetState(); // recién abierto aún no han llegado los datos
    const s = S.settings;
    $("#s-name").value = s.hostName;
    $("#s-sounds").checked = s.sounds;
    $("#s-minis").checked = s.minis;
    $("#s-tray").checked = s.onClose === "tray";
    $("#s-start").checked = s.autoStart;
    draftRecv = s.recvDir;
    $("#s-recv").textContent = s.recvDir;
    $("#s-auto").checked = s.autoAccept;
    $("#s-limit").value = s.autoLimitGB || 0;
    $("#s-tunnel").checked = s.tunnel;
    $("#s-upnp").checked = s.upnp;
    $("#s-showdirect").checked = s.showDirectOnTunnel;
    $("#s-lan").checked = s.lanLink;
    $("#s-force").checked = s.forceDirect;
    $("#s-conns").value = s.connections;
    $("#s-conns-v").textContent = s.connections;
    $("#s-port").value = s.port;
    $("#s-host").value = s.tunnelHost || "";
    $("#s-token").value = s.tunnelToken || "";
    $("#s-token").type = "password";
    $("#s-svc").textContent = "localhost:" + S.port;
    Promise.all([api.Version(), api.Actualizado()]).then(([v, otra]) => {
      $("#s-ver").textContent = "TurboSEND " + v + (otra ? " · la nueva, al volver a abrirlo" : "");
      $("#s-ver").title = otra ? "Ya está puesta una versión más nueva. Se usará cuando cierres TurboSEND del todo y lo abras otra vez." : "";
    }).catch(() => {});
    markBad("");
    askSave(false);
    $("#s-mas").open = false;
    $("#settings").hidden = false;
    puestos = JSON.stringify(formSettings());
  }
  // Lo que hay puesto en el formulario. Lo que no sale en él se queda como estaba.
  let puestos = "";
  function formSettings() {
    return {
      ...S.settings,
      hostName: $("#s-name").value, sounds: $("#s-sounds").checked, minis: $("#s-minis").checked, recvDir: draftRecv,
      // Sin tocarlo sigue sin decidir: se pregunta la primera vez que se cierra.
      onClose: $("#s-tray").checked ? "tray" : S.settings.onClose ? "quit" : "", autoStart: $("#s-start").checked,
      autoAccept: $("#s-auto").checked, autoLimitGB: +$("#s-limit").value || 0,
      tunnel: $("#s-tunnel").checked, upnp: $("#s-upnp").checked, showDirectOnTunnel: $("#s-showdirect").checked, lanLink: $("#s-lan").checked,
      forceDirect: $("#s-force").checked, connections: +$("#s-conns").value, port: Math.trunc(+$("#s-port").value) || 0,
      tunnelHost: $("#s-host").value, tunnelToken: $("#s-token").value,
    };
  }
  const conCambios = () => JSON.stringify(formSettings()) !== puestos;
  function askSave(on) { $("#s-ask").hidden = $("#s-drop").hidden = !on; $("#s-ver").hidden = on; if (on) $("#s-save").focus(); }
  $("#s-drop").addEventListener("click", () => { $("#settings").hidden = true; });
  $("#settings").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input:not([type=checkbox])")) { e.preventDefault(); $("#s-save").click(); } });
  // Señala el campo del que habla el aviso.
  function markBad(msg) {
    for (const el of document.querySelectorAll("#settings .bad")) el.classList.remove("bad");
    const f = [["puerto", "#s-port"], ["límite", "#s-limit"], ["token", "#s-token"], ["dirección", "#s-host"]].find(([w]) => msg.toLowerCase().includes(w));
    if (f) { if (f[1] !== "#s-limit") $("#s-mas").open = true; $(f[1]).classList.add("bad"); $(f[1]).focus(); }
  }
  $("#wb-settings").addEventListener("click", openSettings);
  $("#s-conns").addEventListener("input", (e) => ($("#s-conns-v").textContent = e.target.value));
  $("#s-recv-pick").addEventListener("click", async () => { const p = await api.PickRecvDir(); if (p) { draftRecv = p; $("#s-recv").textContent = p; } });
  $("#s-recv-open").addEventListener("click", () => api.OpenRecvDir(""));
  $("#s-token-show").addEventListener("click", () => { const t = $("#s-token"); t.type = t.type === "password" ? "text" : "password"; });
  $("#s-save").addEventListener("click", async () => {
    const s = formSettings();
    const portChanged = s.port !== S.settings.port;
    const domChanged = s.tunnelHost.trim() !== (S.settings.tunnelHost || "") || s.tunnelToken.trim() !== (S.settings.tunnelToken || "");
    try {
      await api.SaveSettings(s);
      $("#settings").hidden = true;
      toast(portChanged ? "Guardado. El puerto nuevo se usará al reiniciar TurboSEND." : domChanged ? "Guardado. Reconectando el túnel…" : "Ajustes guardados");
    } catch (e) { toast(String(e), "error"); askSave(false); markBad(String(e)); }
  });
  $("#settings").addEventListener("input", (e) => e.target.classList.remove("bad"));
  $("#s-log").addEventListener("click", openLog);
  $("#s-data").addEventListener("click", () => api.OpenDataDir());
  async function openLog() {
    const lines = await api.TunnelLog();
    $("#log").textContent = lines && lines.length ? lines.join("\n") : "Sin registro todavía.";
    $("#logm").hidden = false;
    $("#log").scrollTop = $("#log").scrollHeight;
  }
  // Un recuadro se cierra pulsando fuera, pero no si solo se ha soltado ahí el ratón
  // (al seleccionar texto arrastrando).
  let pressed = null;
  document.addEventListener("mousedown", (e) => { pressed = e.target; }, true);
  function cierra(m) {
    if (m.id === "settings" && conCambios()) { askSave(true); return; }
    m.hidden = true;
  }
  document.addEventListener("click", (e) => {
    const x = e.target.closest("[data-close]");
    if (x) cierra(x.closest(".modal"));
    else if (e.target.classList.contains("modal") && pressed === e.target) cierra(e.target);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const top = [...document.querySelectorAll(".modal")].filter((m) => !m.hidden).pop(); // solo el de encima
    if (top) cierra(top); else closePops();
  });

  // ---------- ventana ----------
  $("#wb-min").addEventListener("click", () => rt.WindowMinimise());
  $("#wb-max").addEventListener("click", () => rt.WindowToggleMaximise());
  $("#wb-close").addEventListener("click", () => { if (S && !S.settings.onClose) askClose(); else rt.Quit(); });
  // La primera vez que se cierra se pregunta; después se hace lo que se eligió.
  function askClose() { closePops(); $("#closem").hidden = false; $("#c-tray").focus(); }
  $("#c-tray").addEventListener("click", () => { $("#closem").hidden = true; call(api.CloseAs("tray")); });
  $("#c-quit").addEventListener("click", () => { $("#closem").hidden = true; call(api.CloseAs("quit")); });
  $(".titlebar").addEventListener("dblclick", (e) => { if (!e.target.closest("button,.pill")) rt.WindowToggleMaximise(); });

  // ---------- arrastrar ----------
  // Sin esta llamada, Wails no le pide a Windows la ruta de lo que se suelta y no
  // se envía nada. Las rutas las recibe Go (OnFileDrop en app.go).
  if (rt.OnFileDrop) rt.OnFileDrop(() => {}, false);
  const veil = $("#veil");
  const isFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  // El velo se quita al salir de la ventana, al soltar o si deja de llegar «dragover»:
  // contar entradas y salidas falla cuando el chat se redibuja debajo del ratón. Por
  // lo mismo se acepta también en «dragenter»: si no, soltar justo entonces no hace nada.
  let overT = 0, destino = ""; // destino: el chat que hay debajo («+»: uno nuevo; «»: el abierto; null: por decir)
  const unveil = () => { clearTimeout(overT); veil.classList.remove("on"); ponDestino(""); };
  // Al soltar, Windows solo da las rutas: a qué chat van se le va diciendo a Go por el camino.
  // Se marca con una clase, sin redibujar la lista debajo del ratón.
  function ponDestino(d) {
    if (d === destino) return;
    destino = d;
    api.SetDropTarget(d);
    pintaDestino();
  }
  function pintaDestino() {
    for (const el of document.querySelectorAll(".ritem.aqui, .newbtn.aqui")) el.classList.remove("aqui");
    const el = destino === "+" ? $("#new-room") : destino && document.getElementById("r-" + destino);
    if (el) el.classList.add("aqui");
  }
  const dragging = (e) => {
    if (!isFiles(e)) return;
    e.preventDefault();
    clearTimeout(overT);
    overT = setTimeout(unveil, 1500);
    const t = e.target.nodeType === 1 ? e.target : e.target.parentElement;
    const it = t && t.closest("[data-room], #new-room");
    ponDestino(it ? it.dataset.room || "+" : "");
    if (it) { veil.classList.remove("on"); return; }
    if (veil.classList.contains("on")) return;
    $("#veil-t").textContent = R && active ? `Suelta para enviar a «${R.name}»` : "Suelta para crear un chat";
    $("#veil-p").textContent = R && active ? "Aparecerá en el chat listo para descargar" : "Se crea un chat con un enlace para compartir";
    veil.classList.add("on");
  };
  window.addEventListener("dragenter", dragging);
  window.addEventListener("dragover", dragging);
  window.addEventListener("dragleave", (e) => { if (isFiles(e) && !e.relatedTarget) unveil(); });
  window.addEventListener("drop", (e) => {
    if (isFiles(e)) e.preventDefault();
    clearTimeout(overT);
    veil.classList.remove("on");
    destino = null; // Go lo está usando ahora mismo; lo siguiente que se arrastre lo vuelve a decir
    pintaDestino();
  });

  // ---------- avisos ----------
  let actx = null;
  function ding() {
    if (!S || !S.settings.sounds) return;
    try {
      actx = actx || new AudioContext();
      const t0 = actx.currentTime;
      [[740, 0], [1110, 0.09]].forEach(([f, d]) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = "sine"; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.1, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.35);
        o.connect(g).connect(actx.destination); o.start(t0 + d); o.stop(t0 + d + 0.4);
      });
    } catch {}
  }
  rt.EventsOn("notify", (n) => {
    const focused = document.hasFocus();
    if (n.room === active && focused) return;
    if (!n.win && (n.kind === "msg" || n.kind === "in-done")) ding(); // «win»: ya ha avisado Windows
    if (!focused) api.FlashTaskbar();
    if (n.room !== active || !focused) {
      const room = S && S.rooms.find((r) => r.id === n.room);
      const txt = n.kind === "in-done" ? `Recibido en «${room ? room.name : "un chat"}»` : n.text;
      toast(txt, "msg", () => openRoom(n.room));
    }
  });
  window.addEventListener("focus", () => { if (active && R && R.unread) api.MarkRead(active); });

  // ---------- eventos desde Go ----------
  rt.EventsOn("state", (st) => {
    S = st;
    renderPills();
    renderRooms();
    renderActivity();
    applyLive();
    followInvite();
    renderStrip();
    if (active && !S.rooms.some((r) => r.id === active)) closeRoom();
  });
  rt.EventsOn("roomchg", (id) => {
    if (id === active) { scheduleLoad(); if (!$("#accm").hidden && !poniendo) loadAccess(); }
    if (hallado) busca();
  });
  rt.EventsOn("typing", (t) => {
    if (t.room !== active) return;
    typingWho = t.who || [];
    if (R) renderRoomHead();
    const el = $("#typing");
    el.innerHTML = typingWho.length ? `<span class="dots"><i></i><i></i><i></i></span>${esc(typingWho.join(", "))} está escribiendo…` : "";
    clearTimeout(el._t);
    el._t = setTimeout(() => { typingWho = []; el.innerHTML = ""; if (R) renderRoomHead(); }, 5000);
  });
  rt.EventsOn("open", (id) => openRoom(id));
  rt.EventsOn("newroom", () => newRoom());
  rt.EventsOn("closing", () => askClose());
  rt.EventsOn("busy", (b) => {
    $("#busy").classList.toggle("on", !!b.on);
    $("#busy-t").textContent = b.n ? "Contando archivos: " + nf0.format(b.n) : "Preparando envío…";
  });
  $("#busy-x").addEventListener("click", () => { api.CancelPrepare(); $("#busy").classList.remove("on"); });
  rt.EventsOn("toast", (t) => toast(t.text, t.kind));

  api.GetState().then((st) => {
    S = st;
    renderPills(); renderRooms(); renderActivity();
    if (S.rooms.length) openRoom(S.rooms[0].id);
  });
  setInterval(() => { if (R) renderRoom(false); }, 60000);
})();
