(() => {
  "use strict";
  const { fmtBytes, fmtSpeed, fmtTime, esc, linkify, initial, sleep, rangos, keyProof, canTurbo, TurboJob, Uploader, nf0 } = window.EnvLib;
  const $ = (s, el = document) => el.querySelector(s);

  const roomId = decodeURIComponent(location.pathname.split("/").filter(Boolean)[1] || "");
  const API = "/api/r/" + encodeURIComponent(roomId);
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };
  let mid = LS.get("env:mid:" + roomId);
  // Al pasar a la conexión directa (otra dirección) se sigue siendo la misma persona: el
  // enlace la lleva detrás de la almohadilla, que no se manda a ningún sitio.
  const carried = /^#m=([0-9a-f]{48})$/.exec(location.hash);
  if (carried) {
    if (!mid) { mid = carried[1]; LS.set("env:mid:" + roomId, mid); }
    history.replaceState(null, "", location.pathname);
  }
  if (!mid) {
    mid = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    LS.set("env:mid:" + roomId, mid);
  }

  const saveMid = () => { LS.set("env:mid:" + roomId, mid); if (S && S.room.id) LS.set("env:mid:" + S.room.id, mid); };

  const COLORS = ["#2a303a", "#343b47", "#3f4754", "#4a5362", "#565f70"];
  const I = {
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
    folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    video: '<path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    app: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 8h20"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  };
  const svg = (n) => `<svg viewBox="0 0 24 24">${I[n] || I.file}</svg>`;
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
  let S = null;            // {room, me, via, conns, chunk, inChunk, direct}
  let es = null;
  let online = false;
  let errCount = 0;
  const els = new Map();   // id -> elemento de mensaje
  const dls = new Map();   // envío del anfitrión -> {job, state, p, err, res}
  const ups = new Map();   // envío propio -> {files, up, p, state, err}
  const prog = new Map();  // progreso de envíos entrantes visto por el servidor
  let typingList = [];
  let hiddenUnread = 0;

  const msgs = $("#msgs");
  const text = $("#text");
  const sendBtn = $("#send");

  function toast(t, kind) {
    const el = document.createElement("div");
    el.className = "toast" + (kind ? " " + kind : "");
    el.textContent = t;
    $("#toasts").appendChild(el);
    setTimeout(() => el.remove(), kind === "error" ? 5000 : 2600);
  }

  async function api(path, opts) {
    let r;
    try { r = await fetch(API + path, Object.assign({ cache: "no-store", headers: { "Content-Type": "application/json", "X-Member": mid } }, opts || {})); }
    catch { throw Object.assign(new Error("No hay conexión con el ordenador de " + hostName()), { net: true }); }
    let data = null;
    try { data = await r.json(); } catch {}
    if (!r.ok) throw Object.assign(new Error((data && data.error) || "HTTP " + r.status), { net: r.status >= 500, data });
    return data;
  }

  /** «1 archivo», «3 archivos» */
  const cuantos = (n, uno, varios) => nf0.format(n) + " " + (n === 1 ? uno : varios);
  /** Lo que no se puede deshacer pide otro clic en el mismo botón. true: ya es el segundo. */
  function seguro(b) {
    if (b.dataset.confirm) return true;
    const antes = b.innerHTML;
    b.dataset.confirm = "1";
    b.classList.add("sure");
    b.textContent = "¿Seguro? Pulsa otra vez";
    setTimeout(() => { if (!b.isConnected) return; delete b.dataset.confirm; b.classList.remove("sure"); b.innerHTML = antes; }, 3500);
    return false;
  }

  // ---------- arranque ----------
  // Por qué no se puede estar en el chat (lo que contesta el PC de quien invita).
  function noPasa(why) {
    const t = {
      not_found: ["Este chat ya no existe", "Puede que lo hayan borrado o que el enlace esté mal copiado."],
      old_link: ["Este enlace ya no vale", "Lo han cambiado por otro. Pide el nuevo a quien te lo mandó."],
      closed: ["Este chat está cerrado", "Tenía un día de cierre y ya ha pasado. Si lo vuelven a abrir, recarga esta página."],
      kicked: ["Ya no estás en este chat", "Quien lo creó te ha quitado. Si crees que es un error, díselo."],
    }[why];
    if (!t) return false;
    stopped = true;
    gone(t[0], t[1]);
    return true;
  }
  async function boot() {
    let data;
    try {
      data = await api("");
      // Con otro enlace del mismo chat se sigue siendo la misma persona.
      const mio = !data.me && data.room.id !== roomId && LS.get("env:mid:" + data.room.id);
      if (mio && mio !== mid) { mid = mio; data = await api(""); }
    } catch (e) {
      if (noPasa(e.message)) return;
      msgs.innerHTML = `<div class="sys">No se puede conectar con el ordenador de origen.<br>Puede que esté apagado o que haya cerrado TurboSEND.<br><br><button class="fbtn" id="rt">${svg("refresh")} Reintentar</button></div>`;
      $("#rt").onclick = boot;
      return;
    }
    S = data;
    if (!S.me) return askName();
    saveMid();
    online = true;
    start();
  }

  function askName() {
    const host = S.room.hostName || "tu amigo";
    $("#join-t").textContent = `${host} te invita a un chat`;
    $("#join-name").value = LS.get("env:name") || "";
    $("#join-key").hidden = $("#join-h").hidden = !S.clave;
    if (S.clave && location.protocol === "http:") $("#join-h").textContent = "Te la tiene que dar quien te ha mandado el enlace. Esta conexión no va cifrada: si vais a pasaros algo delicado, pídele el enlace de Cloudflare.";
    $("#join").hidden = false;
    setTimeout(() => $(S.clave && $("#join-name").value ? "#join-key" : "#join-name").focus(), 50);
    renderHeader();
  }
  $("#join-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("#join-name").value.trim();
    if (!name) { toast("Escribe tu nombre para entrar", "error"); $("#join-name").focus(); return; }
    const pass = $("#join-key").value, go = $("#join-go");
    if (S.clave && !pass.trim()) { toast("Escribe la clave del chat", "error"); $("#join-key").focus(); return; }
    if (go.disabled) return;
    go.disabled = true;
    try {
      let d;
      for (let vez = 0; ; vez++) {
        const req = { mid, name };
        if (S.clave) {
          go.textContent = "Comprobando…";
          await sleep(20); // que se vea antes de ponerse con la cuenta
          Object.assign(req, { reto: S.clave.reto, prueba: await keyProof(pass, S.clave) });
        }
        try { d = await api("/join", { method: "POST", body: JSON.stringify(req) }); break; } catch (err) {
          if (err.data && err.data.clave) S.clave = err.data.clave;
          if (!err.data || err.data.why !== "reto" || vez > 1) throw err; // la pregunta había caducado: con la nueva
        }
      }
      S = d;
      saveMid();
      LS.set("env:name", name);
      $("#join").hidden = true;
      start();
    } catch (err) {
      if (noPasa(err.message)) { $("#join").hidden = true; return; }
      toast(err.message, "error");
      if (err.data && err.data.clave) { askKey(); $("#join-key").select(); }
    } finally { go.disabled = false; go.textContent = "Entrar"; }
  });
  function askKey() { $("#join-key").hidden = $("#join-h").hidden = false; $("#join-key").focus(); }

  function start() {
    text.disabled = false;
    sendBtn.disabled = false;
    renderAll(true);
    connect();
  }

  // canal en tiempo real por long-polling (los túneles temporales no dejan pasar SSE)
  const tempLink = location.hostname.endsWith(".trycloudflare.com"); // cambia cada vez que se abre TurboSEND
  let since = -1, polling = false, stopped = false;
  const handlers = {
    hello: (d) => { S = Object.assign(S, d); for (const id of ups.keys()) syncUp(id); renderAll(false); },
    msg: (m) => { addMessage(m); if (m.from !== S.me.pid) ping(); },
    out: (v) => { S.room.out[v.id] = v; renderAll(false); },
    in: (v) => {
      const old = S.room.in[v.id];
      if (old && old.files && !v.files) v.files = old.files;
      S.room.in[v.id] = v;
      syncUp(v.id);
      renderAll(false);
    },
    got: (d) => { // ha llegado entero (también si lo ha bajado el navegador por su cuenta)
      LS.set("env:got:" + d.id, "1");
      const x = dls.get(d.id);
      if (x && x.state === "normal") dls.delete(d.id);
      renderAll(false);
    },
    members: (m) => { // quien ya no está sigue teniendo nombre en lo que escribió
      const fuera = (S.room.members || []).filter((x) => !m.some((y) => y.pid === x.pid));
      S.room.ex = (S.room.ex || []).concat(fuera);
      S.room.members = m;
      renderHeader();
    },
    typing: (list) => { typingList = list.filter((t) => t.pid !== S.me.pid); renderTyping(); },
    progress: (p) => { prog.set(p.bundle, p); applyLive(); },
    upload: (d) => startUpload(d.bundle),
    room: (d) => { if (d.name) S.room.name = d.name; if (d.host) S.room.hostName = d.host; renderAll(false); },
    minis: (on) => { S.minis = on; renderAll(false); },
    kicked: () => { cutAll(); noPasa("kicked"); },
    closed: () => { cutAll(); noPasa("closed"); },
    deleted: () => { stopped = true; gone("Este chat se ha cerrado", `${hostName()} ha borrado el chat.`); },
  };
  // Pone lo que estoy enviando de acuerdo con lo que dice el otro PC.
  function syncUp(id) {
    const u = ups.get(id), v = S.room.in[id];
    if (!u || !v) return;
    if (v.status === "rejected" || v.status === "cancelled") {
      if (u.up) u.up.cancel();
      // Ya no hay nada a medias: cerrar la página no tiene que preguntar. Si lo paró quien lo
      // iba a recibir, puede cambiar de idea mientras esto siga abierto.
      if (v.status === "rejected" || v.by === "host") Object.assign(u, { up: null, p: null, state: "off" });
      else ups.delete(id);
    } else if (v.status === "done") u.state = "done";
  }

  function cutAll() {
    for (const u of ups.values()) if (u.up) u.up.cancel();
    for (const d of dls.values()) if (d.job) d.job.cancel();
    ups.clear();
    dls.clear();
    for (const m of document.querySelectorAll(".modal")) m.hidden = true;
  }

  // Ha vuelto la conexión: sigue solo lo que se paró por el corte.
  function carryOn() {
    for (const [id, u] of ups) {
      const st = (S.room.in[id] || {}).status;
      if ((u.state === "fail" && u.net) || (u.state === "wait" && !u.up && (st === "accepted" || st === "transferring"))) { u.state = "wait"; startUpload(id); }
    }
    for (const [, d] of dls) if (d.state === "fail" && d.net) { d.state = "run"; d.job.resume(); }
    renderAll(false);
  }

  let wake = () => {};
  window.addEventListener("online", () => wake());
  function connect() {
    if (polling) return;
    polling = true;
    (async () => {
      while (!stopped) {
        try {
          const r = await fetch(`${API}/poll?since=${since}&p=2${errCount ? "&now=1" : ""}`, { cache: "no-store", headers: { "X-Member": mid } });
          if (r.status === 404 || r.status === 403) {
            stopped = true;
            cutAll();
            const d = await r.json().catch(() => null);
            if (!noPasa(d && d.error) && !(r.status === 404 && noPasa("not_found"))) location.reload();
            break;
          }
          if (!r.ok) throw new Error("HTTP " + r.status);
          const d = await r.json();
          const back = !online || errCount > 0;
          if (back) { online = true; errCount = 0; renderHeader(); setBanner(""); }
          since = d.seq;
          for (const ev of d.events) {
            try { handlers[ev.name] && handlers[ev.name](ev.data); } catch (e) { console.error(e); }
          }
          if (back) carryOn();
        } catch (e) {
          online = false;
          errCount++;
          renderHeader();
          if (errCount >= 2) setBanner(`${hostName()} está desconectado. ` + (tempLink ? "Si es un corte, esto sigue solo en cuanto vuelva. Si ha cerrado TurboSEND, pídele el enlace nuevo: este ya no servirá." : "En cuanto vuelva a abrir TurboSEND seguiréis por donde ibais."));
          await new Promise((res) => { wake = res; setTimeout(res, Math.min(5000, 800 * errCount)); });
        }
      }
      polling = false;
    })();
  }

  function gone(t, p) {
    text.disabled = true;
    sendBtn.disabled = true;
    $("#composer").style.display = "none";
    $("#pasted").hidden = $("#boost").hidden = true;
    setBanner("");
    $("#members").innerHTML = $("#typing").innerHTML = "";
    $("#sub").hidden = true;
    els.clear();
    msgs.innerHTML = `<div class="sys" style="margin:auto"><b style="font-size:17px">${esc(t)}</b><br>${esc(p)}</div>`;
    $("#title").textContent = document.title = "TurboSEND";
  }

  function setBanner(t, info) {
    const b = $("#banner");
    b.hidden = !t;
    b.className = "banner" + (info ? " info" : "");
    b.textContent = t;
  }

  const hostName = () => (S && S.room && S.room.hostName) || "El anfitrión";
  function member(pid) {
    if (pid === "host") return { name: hostName(), color: -1 };
    return (S.room.members || []).find((m) => m.pid === pid) || (S.room.ex || []).find((m) => m.pid === pid) || { name: "Alguien", color: 0 };
  }
  const colorOf = (m) => (m.color < 0 ? "#3f4754" : COLORS[m.color % COLORS.length]);

  // ---------- cabecera ----------
  function renderHeader() {
    if (!S || stopped) return;
    const host = hostName();
    $("#title").textContent = host;
    document.title = (hiddenUnread ? `(${hiddenUnread}) ` : "") + `${host} · TurboSEND`;
    $("#host-av").textContent = initial(host);
    const dot = $("#sub .dot");
    dot.className = "dot " + (online ? "on" : errCount >= 2 ? "off" : "wait");
    $("#sub-txt").textContent = online ? "conectado" : errCount >= 2 ? "desconectado" : "conectando…";
    const others = (S.room.members || []).filter((m) => !S.me || m.pid !== S.me.pid);
    $("#members").innerHTML = others.slice(0, 5).map((m) =>
      `<div class="av" style="--avc:${colorOf(m)}" title="${esc(m.name)}${m.online ? " · conectado" : ""}">${esc(initial(m.name))}<i class="st ${m.online ? "on" : ""}"></i></div>`
    ).join("") + (others.length > 5 ? `<span class="more">+${others.length - 5}</span>` : "");
    const b = $("#boost");
    if (S.direct) { b.hidden = false; b.href = S.direct + "#m=" + mid; b.title = "Conexión directa al PC de " + host + " (más rápida, sin pasar por Cloudflare)"; }
    else b.hidden = true;
  }

  function renderTyping() {
    const t = $("#typing");
    if (!typingList.length) { t.innerHTML = ""; return; }
    const names = typingList.map((x) => x.name);
    const who = names.length === 1 ? names[0] + " está escribiendo" : names.slice(0, -1).join(", ") + " y " + names.slice(-1) + " están escribiendo";
    t.innerHTML = `<span class="dots"><i></i><i></i><i></i></span>${esc(who)}…`;
    clearTimeout(renderTyping.t);
    renderTyping.t = setTimeout(() => { typingList = []; renderTyping(); }, 5000);
  }

  // ---------- mensajes ----------
  const timeFmt = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit" });
  const dayFmt = new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long" });
  function dayLabel(ms) {
    const d = new Date(ms), now = new Date();
    const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()), b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diff = Math.round((b - a) / 86400000);
    if (diff === 0) return "Hoy";
    if (diff === 1) return "Ayer";
    const s = dayFmt.format(d);
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  const withLinks = (s) => linkify(s, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
  const emojiOnly = (s) => /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s){1,12}$/u.test(s) && !/[0-9#*]/.test(s);

  function addMessage(m) {
    if (S.room.messages.some((x) => x.id === m.id)) return;
    S.room.messages.push(m);
    renderAll(false);
  }

  function msgHTML(m, prev, next) {
    if (m.kind === "system") return `<div class="sys">${esc(m.text)}</div>`;
    const mine = S.me && m.from === S.me.pid;
    const who = member(m.from);
    const sameAsPrev = prev && prev.from === m.from && prev.kind !== "system" && m.time - prev.time < 5 * 60e3;
    const sameAsNext = next && next.from === m.from && next.kind !== "system" && next.time - m.time < 5 * 60e3;
    const cls = ["row", mine ? "me" : "", sameAsPrev ? "" : "first", sameAsNext ? "" : "last"].join(" ");
    const av = `<div class="av ${m.from === "host" ? "host" : ""}" style="--avc:${colorOf(who)}">${esc(initial(who.name))}</div>`;
    const nm = !mine && !sameAsPrev ? `<span class="nm">${esc(who.name)}</span>` : "";
    const tm = `<span class="tm">${timeFmt.format(new Date(m.time))}</span>`;
    let body = "";
    if (m.kind === "text") {
      const big = emojiOnly(m.text);
      body = `<div class="bub${big ? " emoji" : ""}">${big ? "" : nm}<span class="tx">${big ? esc(m.text) : withLinks(m.text)}</span>${tm}</div>`;
    } else if (m.kind === "out") {
      body = `<div class="bub file" data-out="${esc(m.bundle)}">${nm}${outCard(m.bundle)}${tm}</div>`;
    } else if (m.kind === "in") {
      body = `<div class="bub file" data-in="${esc(m.bundle)}">${nm}${inCard(m.bundle, mine)}${tm}</div>`;
    }
    return `<div class="${cls}">${av}${body}</div>`;
  }

  function fileHead(name, kind, meta) {
    const t = typeOf(name, kind);
    return `<div class="fc"><div class="tile">${svg(t)}</div><div class="fc-i"><div class="fc-n" title="${esc(name)}">${esc(name)}</div><div class="fc-m">${meta}</div></div></div>`;
  }
  const metaOf = (v) => v.some ? `${fmtBytes(v.someTotal)} · ${nf0.format(v.some)} de ${cuantos(v.count, "archivo", "archivos")}`
    : fmtBytes(v.total) + (v.kind === "multi" && !/^[\d.]+ archivos$/.test(v.name) ? " · " + cuantos(v.count, "archivo", "archivos") : "");
  /** Quién soy, para pedir algo de un envío. */
  const soy = () => (S.me ? `m=${encodeURIComponent(S.me.pid)}&k=${encodeURIComponent(S.pase || "")}` : "");

  // ---------- miniaturas ----------
  // Las hace el PC de quien envía y pesan unos pocos KB. Solo se piden las que se ven, y
  // ninguna si el móvil está ahorrando datos.
  const red = navigator.connection || {};
  const ahorra = !!red.saveData || /2g/.test(red.effectiveType || "");
  const sinFoto = new Set(); // las que han fallado
  const fotoURL = (id, i, v, s) => `/t/${encodeURIComponent(id)}/${i}?s=${s}&v=${v.total}&${soy()}`;
  const conFoto = (v) => (S.minis === false || ahorra ? [] : (v.minis || []).filter((i) => !sinFoto.has(v.id + "|" + i)));
  function fotosHTML(v) {
    const l = conFoto(v);
    if (!l.length) return "";
    return `<div class="fotos n${l.length}">` + l.map((i) => `<button class="foto${(v.videos || []).includes(i) ? " vid" : ""}" data-act="zoom" data-id="${esc(v.id)}" data-i="${i}" title="Ver en grande"><img loading="lazy" decoding="async" alt="" src="${esc(fotoURL(v.id, i, v, "p"))}" data-f="${esc(v.id)}|${i}"></button>`).join("") + "</div>";
  }
  msgs.addEventListener("error", (e) => { if (e.target.dataset && e.target.dataset.f) { sinFoto.add(e.target.dataset.f); renderAll(false); } }, true);
  const progBlock = (lanes) => `<div class="pbar"><i data-bar></i></div><div class="pinfo"><span data-l></span><span data-r></span></div>${lanes ? `<div class="lanes" data-lanes>${"<i><b></b></i>".repeat(lanes)}</div>` : ""}`;

  // tarjeta de un envío del anfitrión
  function outCard(id) {
    const v = S.room.out[id];
    if (!v || v.gone) return fileHead("Envío retirado", "file", `${esc(hostName())} lo ha quitado del chat`);
    const d = dls.get(id), libre = !d || d.state === "normal" || d.state === "done";
    const fotos = fotosHTML(v);
    let html = fileHead(v.name, v.kind, metaOf(v)) + fotos;
    if (v.preview && v.preview.length && !fotos) html += `<div class="preview">${v.preview.map((p) => `<span>${esc(p)}</span>`).join("")}</div>`;
    if (v.kind === "multi" && v.count > 1 && libre) html += `<button class="vertodos" data-act="files" data-id="${esc(id)}">Ver los ${cuantos(v.count, "archivo", "archivos")}</button>`;
    const normal = v.kind === "multi" ? `/z/${encodeURIComponent(id)}?${soy()}` : `/d/${encodeURIComponent(id)}/0?${soy()}`;
    if (d && d.state === "run") {
      html += progBlock(d.lanes) + `<div class="fc-acts"><button class="fbtn ghost" data-act="dl-cancel" data-id="${esc(id)}">${svg("x")} Cancelar</button></div>`;
    } else if (d && d.state === "fail") {
      html += `<div class="fc-st bad">${svg("alert")}<span>${esc(d.err)}</span></div><div class="fc-acts">${d.final ? "" : `<button class="fbtn pri" data-act="dl-resume" data-id="${esc(id)}">${svg("refresh")} Reanudar</button>`}<button class="fbtn ghost" data-act="dl-cancel" data-id="${esc(id)}">${d.final ? "Vale" : "Cancelar"}</button></div>`;
    } else if (d && d.state === "done") {
      html += `<div class="fc-st ok">${svg("check")}<span>${d.part ? cuantos(d.part, "archivo descargado y verificado", "archivos descargados y verificados") : "Descargado y verificado"} · ${fmtTime(d.res.secs)} · media ${fmtSpeed(d.res.avg)}</span></div>` + lostLines(d.res.lost);
    } else {
      const got = LS.get("env:got:" + id);
      const turbo = canTurbo && (v.kind === "multi" || v.total >= 24 * 1024 * 1024);
      html += `<div class="fc-acts">`;
      if (turbo) {
        html += `<button class="fbtn pri" data-act="dl-turbo" data-id="${esc(id)}">${svg("zap")} ${v.kind === "multi" ? "Descargar en carpeta" : "Descargar"}</button>`;
        html += `<a class="fbtn ghost" href="${normal}" data-act="dl-normal" data-id="${esc(id)}" title="${v.kind === "multi" ? "Descargar todo como un ZIP" : "Descarga normal del navegador"}">${v.kind === "multi" ? "ZIP" : svg("download")}</a>`;
      } else {
        html += `<a class="fbtn pri" href="${normal}" data-act="dl-normal" data-id="${esc(id)}">${svg("download")} Descargar${v.kind === "multi" ? " (ZIP)" : ""}</a>`;
      }
      html += `</div>`;
      if (d && d.state === "normal") html += `<div class="fc-st">${svg("download")}<span>Lo está bajando tu navegador: míralo en sus descargas.</span></div>`;
      else if (got) html += `<div class="fc-st ok">${svg("check")}<span>Ya lo descargaste</span></div>`;
    }
    return html;
  }

  // Lo que no ha llegado de una carpeta, y por qué.
  function lostLines(lost) {
    return [["falta", "ya no está", "ya no están"], ["cambia", "no deja de cambiar", "no dejan de cambiar"]].map(([why, one, many]) => {
      const l = lost.filter((x) => x.why === why).map((x) => x.rel.split("/").slice(1).join("/") || x.rel);
      if (!l.length) return "";
      const names = l.slice(0, 5).join(", ") + (l.length > 5 ? ` y ${nf0.format(l.length - 5)} más` : "");
      return `<div class="fc-st bad">${svg("alert")}<span>${l.length > 1 ? "Faltan" : "Falta"} ${esc(names)}: ${l.length > 1 ? many : one} en el PC de ${esc(hostName())}.</span></div>`;
    }).join("");
  }

  // tarjeta de algo que un invitado envía al anfitrión
  function inCard(id, mine) {
    const v = S.room.in[id];
    if (!v) return fileHead("Archivos", "file", "");
    const u = ups.get(id);
    let html = fileHead(v.name, v.kind, metaOf(v));
    if (mine && u && u.fotos && u.fotos.length) html += `<div class="fotos n${u.fotos.length}">${u.fotos.map((f) => `<div class="foto" style="cursor:default"><img alt="" src="${f}"></div>`).join("")}</div>`;
    const host = hostName();
    const st = v.status;
    if (st === "done" || (u && u.state === "done")) {
      html += `<div class="fc-st ok">${svg("check")}<span>${v.some ? `${mine ? esc(host) + " ha querido" : "Entregados"} ${nf0.format(v.some)} de ${nf0.format(v.count)}` + (mine ? ", y ya los tiene" : "") : mine ? "Entregado a " + esc(host) : "Entregado"}</span></div>`;
    } else if (st === "rejected") {
      html += `<div class="fc-st bad">${svg("x")}<span>${esc(host)} no lo ha aceptado${mine && u ? ". Si cambia de idea, se enviará solo mientras tengas esto abierto" : ""}</span></div>`;
    } else if (st === "cancelled") {
      html += `<div class="fc-st">${svg("x")}<span>Cancelado</span></div>`;
    } else if (st === "failed") {
      html += `<div class="fc-st bad">${svg("alert")}<span>${esc(v.error || "Ha fallado")}</span></div>`;
    } else if (st === "offered") {
      html += `<div class="fc-st">${svg("clock")}<span>${mine ? "Esperando a que " + esc(host) + " lo acepte…" : "Esperando a " + esc(host)}</span></div>`;
      if (mine) {
        html += `<div class="fc-st">${svg("alert")}<span>${u && u.files ? "Mantén esta página abierta: cuando lo acepte, se enviará desde aquí." : `Como has vuelto a abrir la página, cuando lo acepte tendrás que elegir otra vez ${v.kind === "multi" ? "los archivos" : "el archivo"}.`}</span></div>`;
        html += `<div class="fc-acts"><button class="fbtn ghost" data-act="up-cancel" data-id="${esc(id)}">${svg("x")} Cancelar</button></div>`;
      }
    } else { // accepted / transferring
      const running = u && u.up;
      if (mine && !running && !(u && u.files)) {
        html += `<div class="fc-st">${svg("upload")}<span>${esc(host)} lo ha aceptado. Vuelve a elegir ${v.kind === "multi" ? "los archivos" : "el archivo"} para enviarlo${v.received ? " (seguirá donde se quedó)" : ""}.</span></div>`;
        html += `<div class="fc-acts"><button class="fbtn pri" data-act="reselect" data-id="${esc(id)}" data-kind="files">${svg("file")} Elegir archivos</button>${v.kind === "multi" ? `<button class="fbtn" data-act="reselect" data-id="${esc(id)}" data-kind="dir">${svg("folder")} Carpeta</button>` : ""}<button class="fbtn ghost" data-act="up-cancel" data-id="${esc(id)}">${svg("x")}</button></div>`;
      } else {
        html += progBlock(0);
        if (mine) html += `<div class="fc-acts"><button class="fbtn ghost" data-act="up-cancel" data-id="${esc(id)}">${svg("x")} Cancelar</button></div>`;
        if (u && u.state === "fail") html += `<div class="fc-st bad">${svg("alert")}<span>${esc(u.err)}</span></div><div class="fc-acts"><button class="fbtn pri" data-act="up-retry" data-id="${esc(id)}">${svg("refresh")} Reintentar</button></div>`;
      }
    }
    return html;
  }

  function nearBottom() { return msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 140; }

  function renderAll(forceBottom) {
    if (!S) return;
    renderHeader();
    const stick = forceBottom || nearBottom();
    const list = S.room.messages;
    const seen = new Set();
    let prevEl = null;
    const skel = msgs.querySelector(".skel");
    if (skel) skel.remove();
    if (!list.length && !msgs.querySelector(".empty")) {
      msgs.innerHTML = `<div class="sys empty" style="margin:auto">Aquí aparecerá todo lo que os mandéis.<br>Escribe algo o arrastra archivos a esta ventana para enviárselos a <b>${esc(hostName())}</b>.</div>`;
    } else if (list.length) {
      const e = msgs.querySelector(".empty");
      if (e) e.remove();
    }
    if (S.room.older && list.length) {
      let o = els.get("older");
      if (!o) {
        o = document.createElement("div");
        o.className = "sys";
        o.innerHTML = `<button class="fbtn" data-act="older">${svg("clock")} Ver mensajes anteriores</button>`;
        els.set("older", o);
      }
      seen.add("older");
      if (msgs.firstChild !== o) msgs.insertBefore(o, msgs.firstChild);
      prevEl = o;
    }
    let lastDay = "";
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const day = dayLabel(m.time);
      if (day !== lastDay) {
        lastDay = day;
        const key = "day:" + day;
        seen.add(key);
        let d = els.get(key);
        if (!d) { d = document.createElement("div"); d.className = "day"; d.textContent = day; els.set(key, d); }
        const want = prevEl ? prevEl.nextSibling : msgs.firstChild;
        if (want !== d) msgs.insertBefore(d, want);
        prevEl = d;
      }
      const html = msgHTML(m, list[i - 1], list[i + 1]);
      seen.add(m.id);
      let el = els.get(m.id);
      if (!el) { el = document.createElement("div"); el.className = "msg nuevo"; els.set(m.id, el); setTimeout(() => el.classList.remove("nuevo"), 400); }
      if (el._h !== html) { el.innerHTML = html; el._h = html; }
      const want = prevEl ? prevEl.nextSibling : msgs.firstChild;
      if (want !== el) msgs.insertBefore(el, want);
      prevEl = el;
    }
    for (const [k, el] of els) if (!seen.has(k)) { el.remove(); els.delete(k); }
    applyLive();
    if (stick) msgs.scrollTop = msgs.scrollHeight;
  }

  // aplica los números de progreso sin rehacer las tarjetas
  function applyLive() {
    for (const [id, d] of dls) {
      if (d.state !== "run" || !d.p) continue;
      const card = msgs.querySelector(`[data-out="${CSS.escape(id)}"]`);
      if (!card) continue;
      setProg(card, d.p.done, d.p.total, d.p.speed, d.p.phase);
      const lanes = card.querySelectorAll("[data-lanes] i");
      d.p.lanes.forEach((l, k) => {
        if (!lanes[k]) return;
        lanes[k].className = l.retry ? "retry" : "";
        lanes[k].firstChild.style.width = Math.round(l.frac * 100) + "%";
      });
    }
    for (const card of msgs.querySelectorAll("[data-in]")) {
      const id = card.dataset.in;
      const u = ups.get(id);
      const v = S.room.in[id];
      if (!v || !card.querySelector("[data-bar]")) continue;
      if (u && u.p) setProg(card, u.p.done, u.p.total, u.p.speed, "");
      else {
        const p = prog.get(id);
        setProg(card, p ? p.bytes : v.received, v.someTotal || v.total, p ? p.speed : 0, p ? "" : "Esperando…");
      }
    }
  }
  function setProg(card, done, total, speed, phase) {
    const pct = total ? Math.min(100, (done / total) * 100) : 100;
    const bar = card.querySelector("[data-bar]");
    if (bar) bar.style.width = pct.toFixed(1) + "%";
    const l = card.querySelector("[data-l]"), r = card.querySelector("[data-r]");
    if (l) l.textContent = phase || (speed > 0 ? `${fmtSpeed(speed)} · quedan ${fmtTime((total - done) / speed)}` : "Conectando…");
    if (r) r.textContent = `${Math.floor(pct)}% · ${fmtBytes(done)}`;
  }

  // ---------- descargas de lo que envía el anfitrión ----------
  // elegidos: solo esos (sus números); sin nada, todo.
  async function startTurbo(id, elegidos) {
    const v = S.room.out[id];
    if (!v) return;
    let targets;
    try {
      if (v.kind === "multi") targets = { dir: await showDirectoryPicker({ id: "enviador", mode: "readwrite", startIn: "downloads" }) };
      else targets = { single: await showSaveFilePicker({ id: "enviador", suggestedName: v.name, startIn: "downloads" }) };
    } catch (e) {
      if (e && e.name === "AbortError") return;
      return toast("Tu navegador no deja elegir dónde guardar; usa la descarga normal.", "error");
    }
    let info;
    try {
      const f = elegidos ? rangos(elegidos) : "", cabe = f.length < 6000;
      const r = await fetch(`/api/s/${encodeURIComponent(id)}?${f && cabe ? `f=${f}&` : ""}${soy()}`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      info = await r.json();
      if (!cabe) { // muchos sueltos: se piden todos y se separan aquí
        const si = new Set(elegidos);
        info.files = info.files.filter((x) => si.has(x.i));
        info.total = info.files.reduce((a, x) => a + (x.missing ? 0 : x.size), 0);
      }
    } catch { return toast("Ese envío ya no está disponible", "error"); }
    info.conns = S.conns || info.conns;
    info.m = S.me.pid;
    info.k = S.pase;
    info.part = !!elegidos;
    const d = { state: "run", p: null, lanes: Math.max(1, Math.min(16, info.conns || 4)), part: elegidos ? elegidos.length : 0 };
    d.job = new TurboJob(info, targets, {
      progress: (p) => { d.p = p; applyLive(); },
      done: (res) => { d.state = "done"; d.res = res; if (!elegidos) LS.set("env:got:" + id, "1"); renderAll(false); },
      fail: (e) => { d.state = "fail"; d.err = e && e.message ? e.message : String(e); d.net = !!(e && e.net); d.final = !!(e && e.final); renderAll(false); },
    });
    dls.set(id, d);
    renderAll(false);
    d.job.run();
  }

  // ---------- enviar archivos al anfitrión ----------
  async function offer(list) {
    if (!list.length) return;
    try {
      const r = await api("/offer", { method: "POST", body: JSON.stringify({ mid, files: list.map((x) => ({ rel: x.rel, size: x.file.size })) }) });
      const u = { files: list.map((x, i) => ({ i, file: x.file, size: x.file.size, rel: x.rel })), state: "wait" };
      ups.set(r.bundle, u);
      renderAll(true);
      if (S.minis !== false && !ahorra) misFotos(r.bundle, u).catch(() => {});
      return true;
    } catch (e) { toast(e.message, "error"); }
    return false;
  }

  // Quien lo recibe ve las fotos antes de aceptarlas: se le manda una copia muy pequeña de las
  // primeras, hechas aquí de una en una y cuando el navegador está libre.
  const libre = () => new Promise((ok) => (window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 1500 }) : setTimeout(ok, 200)));
  async function misFotos(bid, u) {
    const l = u.files.filter((f) => /^image\/(jpeg|png|webp|gif|bmp|avif)$/.test(f.file.type) && f.size < 40e6).slice(0, 4);
    u.fotos = [];
    for (const f of l) {
      await libre();
      if (ups.get(bid) !== u) return;
      try {
        let im;
        try { im = await createImageBitmap(f.file, { resizeWidth: 480, resizeQuality: "medium" }); } catch { im = await createImageBitmap(f.file); }
        const k = Math.min(1, 480 / im.width, 640 / im.height), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(im.width * k));
        c.height = Math.max(1, Math.round(im.height * k));
        const x = c.getContext("2d");
        x.fillStyle = "#fff"; // lo transparente, en blanco
        x.fillRect(0, 0, c.width, c.height);
        x.drawImage(im, 0, 0, c.width, c.height);
        im.close();
        const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", .72));
        if (!b || b.size > 300e3) continue;
        await fetch(`${API}/in/${encodeURIComponent(bid)}/mini/${f.i}`, { method: "PUT", body: b, headers: { "X-Member": mid } });
        u.fotos.push(URL.createObjectURL(b));
        if (ups.get(bid) === u) renderAll(false);
      } catch { } // una que no se puede leer: se queda con su icono
    }
  }

  async function startUpload(bid) {
    const u = ups.get(bid);
    if (!u || !u.files) { renderAll(false); return; }
    if (u.state === "run") return;
    u.state = "run";
    let st;
    try { st = await api(`/in/${encodeURIComponent(bid)}`); }
    catch (e) { u.state = "fail"; u.err = e.message; u.net = !!e.net; renderAll(false); return; }
    if (ups.get(bid) !== u) return; // lo han cancelado mientras tanto
    const missing = {};
    for (const f of st.files) missing[f.i] = f.missing;
    const files = u.files.filter((f) => missing[f.i] !== undefined);
    u.up = new Uploader({ room: roomId, mid, bid, chunk: st.chunk, conns: S.conns, files, missing }, {
      progress: (p) => { u.p = p; applyLive(); },
      done: () => { u.state = "sent"; u.up = null; renderAll(false); },
      fail: (e) => { u.state = "fail"; u.err = e.message; u.net = !!e.net; u.up = null; renderAll(false); },
    });
    renderAll(false);
    u.up.run();
  }

  let reselectFor = null;
  function pick(kind, forBundle) {
    reselectFor = forBundle || null;
    const inp = kind === "dir" ? $("#f-dir") : $("#f-files");
    inp.value = "";
    inp.click();
  }
  function onPicked(input) {
    const list = [...input.files].map((f) => ({ file: f, rel: f.webkitRelativePath || f.name }));
    if (!list.length) return;
    if (reselectFor) return reselect(reselectFor, list);
    offer(list);
  }
  $("#f-files").addEventListener("change", (e) => onPicked(e.target));
  $("#f-dir").addEventListener("change", (e) => onPicked(e.target));

  // vuelve a asociar los archivos elegidos con un envío ya aceptado (tras recargar la página)
  async function reselect(bid, list) {
    reselectFor = null;
    const v = S.room.in[bid];
    if (!v || !v.files) return;
    let pide = new Set(); // puede que solo haya pedido unos cuantos: los demás no faltan
    try { pide = new Set((await api(`/in/${encodeURIComponent(bid)}`)).files.map((f) => f.i)); } catch { }
    const byRel = new Map(list.map((x) => [x.rel, x.file]));
    const byNameSize = new Map(list.map((x) => [x.file.name + "|" + x.file.size, x.file]));
    const files = [];
    let missing = 0;
    v.files.forEach((f, i) => {
      const name = f.rel.split("/").pop();
      const file = (byRel.get(f.rel) && byRel.get(f.rel).size === f.size ? byRel.get(f.rel) : null) || byNameSize.get(name + "|" + f.size);
      if (file) files.push({ i, file, size: f.size, rel: f.rel });
      else if (!pide.size || pide.has(i)) missing++;
    });
    if (!files.length) return toast("Esos no son los archivos de este envío", "error");
    if (missing) toast(`${missing === 1 ? "Falta" : "Faltan"} ${cuantos(missing, "archivo", "archivos")} de este envío; se enviará el resto`, "error");
    ups.set(bid, { files, state: "wait" });
    startUpload(bid);
  }

  async function cancelUpload(bid) {
    const u = ups.get(bid);
    if (u && u.up) u.up.cancel();
    try { await api(`/in/${encodeURIComponent(bid)}/cancel`, { method: "POST" }); } catch {}
  }

  // ---------- clics en tarjetas ----------
  msgs.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const id = b.dataset.id;
    switch (b.dataset.act) {
      case "dl-turbo": startTurbo(id); break;
      case "dl-normal":
        dls.set(id, { state: "normal" });
        setTimeout(() => renderAll(false), 50);
        break; // el enlace sigue su curso
      case "dl-cancel": {
        const d = dls.get(id);
        if (!(d && d.final) && !seguro(b)) break;
        if (d && d.job) d.job.cancel();
        dls.delete(id);
        renderAll(false);
        break;
      }
      case "files": openFiles(id); break;
      case "zoom": openZoom(id, +b.dataset.i); break;
      case "dl-resume": { const d = dls.get(id); if (d && d.job) { d.state = "run"; renderAll(false); d.job.resume(); } break; }
      case "up-cancel": if ((S.room.in[id] || {}).status === "offered" || seguro(b)) cancelUpload(id); break; // si aún no ha salido nada, no hay nada que perder
      case "up-retry": { const u = ups.get(id); if (u) { u.state = "wait"; startUpload(id); } break; }
      case "reselect": pick(b.dataset.kind, id); break;
      case "older": loadOlder(b); break;
    }
  });

  // ---------- los archivos de un envío ----------
  // La lista llega por partes: puede haber miles. Con «Marcar todos» no hace falta haberlos
  // cargado: se apuntan los que se quitan.
  let F = null;
  function openFiles(id) {
    const v = S.room.out[id];
    if (!v) return;
    F = { id, v, n: v.count, total: v.total, todos: false, sel: new Map(), q: "", next: 0, turno: 0 };
    $("#fl-name").textContent = v.name;
    $("#fl-sub").textContent = metaOf(v);
    $("#fl-q").value = "";
    $("#fl-q").hidden = v.count <= 12;
    $("#fl").innerHTML = "";
    $("#files").hidden = false;
    pieFiles();
    masFiles(true);
    $("#fl").focus();
  }
  async function masFiles(nueva) {
    if (!F || (F.pidiendo && !nueva) || F.next < 0) return;
    const f = F, turno = nueva ? ++f.turno : f.turno, el = $("#fl");
    f.pidiendo = true;
    let l;
    try {
      const r = await fetch(`/api/s/${encodeURIComponent(f.id)}?n=100&from=${f.next}&q=${encodeURIComponent(f.q)}&${soy()}`, { cache: "no-store" });
      if (!r.ok) throw new Error();
      l = await r.json();
    } catch {
      if (f !== F || turno !== f.turno) return;
      f.pidiendo = false;
      if (nueva) el.innerHTML = `<div class="sys">No se puede leer la lista.<br><br><button class="fbtn" id="fl-r">${svg("refresh")} Reintentar</button></div>`;
      if (nueva) $("#fl-r").onclick = () => masFiles(true);
      return;
    }
    if (f !== F || turno !== f.turno) return;
    f.pidiendo = false;
    f.next = l.next;
    const filas = l.files.map((x) => {
      const k = x.rel.lastIndexOf("/") + 1, dir = x.rel.slice(0, k), name = x.rel.slice(k);
      const dentro = `<span title="${esc(x.rel)}">${dir ? `<small>${esc(dir)}</small>` : ""}${esc(name)}</span>`;
      if (x.state) return `<div class="fi no">${dentro}<em>ya no está</em></div>`;
      return `<label class="fi"><input type="checkbox" data-f="${x.i}" data-s="${x.size}"${f.todos !== f.sel.has(x.i) ? " checked" : ""}>${dentro}<em>${fmtBytes(x.size)}</em></label>`;
    }).join("");
    if (nueva) { f.estos = false; pieFiles(); }
    if (nueva) { el.innerHTML = filas || `<div class="sys">Ningún archivo se llama así</div>`; el.scrollTop = 0; }
    else el.insertAdjacentHTML("beforeend", filas);
    llenaFiles();
  }
  function llenaFiles() { const el = $("#fl"); if (el.scrollHeight - el.scrollTop - el.clientHeight < 600) masFiles(); }
  function pieFiles() {
    let n = F.sel.size, t = [...F.sel.values()].reduce((a, b) => a + b, 0);
    if (F.todos) { n = F.n - n; t = F.total - t; }
    F.marcados = n;
    const b = $("#fl-get");
    b.disabled = !n || F.marcando;
    b.textContent = n ? `Descargar ${nf0.format(n)} (${fmtBytes(t)})` : "Marca los que quieras";
    $("#fl-all").textContent = F.marcando ? "Marcando…" : F.q ? (F.estos ? "Desmarcar estos" : "Marcar estos") : F.todos && !F.sel.size ? "Ninguno" : "Marcar todos";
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
        const r = await fetch(`/api/s/${encodeURIComponent(f.id)}?n=500&from=${desde}&q=${encodeURIComponent(q)}&${soy()}`, { cache: "no-store" });
        if (!r.ok) throw new Error();
        const t = await r.json();
        if (f !== F || q !== f.q) return;
        l.push(...t.files.filter((x) => !x.state));
        desde = t.next;
      }
    } catch { if (f === F) toast("No se han podido marcar. Vuelve a intentarlo.", "error"); return; }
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
  $("#fl-q").addEventListener("input", () => { clearTimeout(flT); flT = setTimeout(() => { F.q = $("#fl-q").value.trim(); F.next = 0; masFiles(true); }, 250); });
  /** Deja que el navegador baje algo por su cuenta. */
  function baja(url) {
    const a = document.createElement("a");
    a.href = url;
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast("Lo está bajando tu navegador: míralo en sus descargas");
  }
  $("#fl-get").addEventListener("click", () => {
    const { id, n, todos, sel, marcados } = F, l = [];
    if (!marcados) return;
    for (let i = 0; i < n; i++) if (todos !== sel.has(i)) l.push(i);
    if (l.length === 1) baja(`/d/${encodeURIComponent(id)}/${l[0]}?${soy()}`);
    else if (canTurbo) startTurbo(id, l.length === n ? null : l);
    else {
      const f = l.length === n ? "" : rangos(l);
      if (f.length > 6000) return toast("Son demasiados sueltos para una vez. Marca menos, o descarga todo.", "error");
      baja(`/z/${encodeURIComponent(id)}?${f ? `f=${f}&` : ""}${soy()}`);
    }
    $("#files").hidden = true;
  });

  // ---------- una foto en grande ----------
  let Z = null;
  function openZoom(id, i) {
    const v = S.room.out[id];
    if (!v) return;
    const l = conFoto(v);
    Z = { id, v, l, k: Math.max(0, l.indexOf(i)) };
    $("#zoom").hidden = false;
    pintaZoom();
    $("#z-get").focus({ preventScroll: true });
  }
  async function pintaZoom() {
    const z = Z, i = z.l[z.k], im = $("#z-img");
    $("#z-prev").hidden = z.k === 0;
    $("#z-next").hidden = z.k === z.l.length - 1;
    $("#z-get").href = `/d/${encodeURIComponent(z.id)}/${i}?${soy()}`;
    $("#z-name").textContent = z.v.kind === "multi" ? "" : z.v.name;
    im.src = fotoURL(z.id, i, z.v, "p"); // la pequeña ya está; la grande la sustituye al llegar
    const g = new Image();
    g.onload = () => { if (z === Z && i === z.l[z.k]) im.src = g.src; };
    g.src = fotoURL(z.id, i, z.v, "g");
    if (z.v.kind === "multi") try {
      const d = await (await fetch(`/api/s/${encodeURIComponent(z.id)}?n=1&from=${i}&${soy()}`)).json();
      if (z === Z && i === z.l[z.k]) $("#z-name").textContent = d.files[0].rel.split("/").pop() + " · " + fmtBytes(d.files[0].size);
    } catch { }
  }
  const pasaZoom = (d) => { if (Z && Z.l[Z.k + d] !== undefined) { Z.k += d; pintaZoom(); } };
  $("#z-prev").addEventListener("click", () => pasaZoom(-1));
  $("#z-next").addEventListener("click", () => pasaZoom(1));
  let dedo = null;
  $("#zoom").addEventListener("touchstart", (e) => { dedo = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  $("#zoom").addEventListener("touchend", (e) => {
    const d = dedo === null ? 0 : e.changedTouches[0].clientX - dedo;
    dedo = null;
    if (Math.abs(d) > 60) pasaZoom(d > 0 ? -1 : 1);
  });
  // Estas dos se cierran con la X, pulsando fuera o con Escape.
  for (const m of [$("#files"), $("#zoom")]) m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-shut]")) m.hidden = true; });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") for (const m of [$("#zoom"), $("#files")]) if (!m.hidden) { m.hidden = true; break; }
    if (!$("#zoom").hidden && (e.key === "ArrowLeft" || e.key === "ArrowRight")) pasaZoom(e.key === "ArrowLeft" ? -1 : 1);
  });

  // Los chats largos llegan por partes: al entrar, solo los últimos mensajes.
  let loadingOlder = false;
  async function loadOlder(btn) {
    const first = S.room.messages[0];
    if (!first || loadingOlder) return;
    loadingOlder = true;
    btn.disabled = true;
    try {
      const d = await api(`/history?before=${encodeURIComponent(first.id)}`);
      const have = new Set(S.room.messages.map((m) => m.id));
      const add = (d.messages || []).filter((m) => !have.has(m.id));
      Object.assign(S.room.out, d.out || {});
      S.room.older = !!d.older && add.length > 0;
      const h = msgs.scrollHeight, top = msgs.scrollTop;
      S.room.messages = add.concat(S.room.messages);
      renderAll(false);
      msgs.scrollTop = top + (msgs.scrollHeight - h); // que no salte lo que estabas leyendo
    } catch (e) {
      toast(e.message, "error");
    } finally {
      loadingOlder = false;
      btn.disabled = false;
    }
  }

  // ---------- escribir ----------
  function autosize() { text.style.height = "auto"; text.style.height = Math.min(160, text.scrollHeight) + "px"; text.style.overflowY = text.scrollHeight > 160 ? "auto" : "hidden"; }
  let lastTyping = 0;
  text.addEventListener("input", () => {
    autosize();
    if (Date.now() - lastTyping > 2500 && text.value.trim()) {
      lastTyping = Date.now();
      api("/typing", { method: "POST", body: JSON.stringify({ mid }) }).catch(() => {});
    }
  });
  text.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  sendBtn.addEventListener("click", send);
  async function send() {
    const t = text.value.trim();
    if (pegado.length) sendPasted();
    if (!t) return;
    text.value = "";
    autosize();
    lastTyping = 0;
    try {
      const m = await api("/msg", { method: "POST", body: JSON.stringify({ mid, text: t }) });
      addMessage(m);
      msgs.scrollTop = msgs.scrollHeight;
    } catch (e) {
      text.value = t;
      autosize();
      toast(online ? e.message : "Sin conexión: el mensaje no se ha enviado", "error");
    }
  }

  // ---------- pegar ----------
  // Una captura o archivos copiados se quedan encima del campo hasta que se envían o se quitan.
  let pegado = []; // [{file, rel, url}]
  document.addEventListener("paste", (e) => {
    const dt = e.clipboardData;
    if (!S || !S.me || stopped || !dt || !dt.files.length || dt.types.includes("text/plain") || !$("#files").hidden) return; // texto: como siempre
    e.preventDefault();
    const d = new Date(), hora = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}.${String(d.getSeconds()).padStart(2, "0")}`;
    for (const f of dt.files) {
      // Una captura llega siempre como «image.png»: con la hora se distinguen.
      const rel = /^image\.\w+$/.test(f.name) ? `Captura ${hora}${pegado.length ? ` (${pegado.length + 1})` : ""}.${f.name.split(".").pop()}` : f.name;
      pegado.push({ file: f, rel, url: f.type.startsWith("image/") && f.size < 20e6 ? URL.createObjectURL(f) : "" });
    }
    paintPasted();
    text.focus();
  });
  function paintPasted() {
    $("#pasted").hidden = !pegado.length;
    $("#pasted-l").innerHTML = pegado.map((p, i) => `<div class="pitem"><div class="tile">${p.url ? `<img alt="" src="${p.url}">` : svg(typeOf(p.rel))}</div><div><b title="${esc(p.rel)}">${esc(p.rel)}</b><span>${fmtBytes(p.file.size)}</span></div><button class="cbtn" data-quita="${i}" title="Quitar">${svg("x")}</button></div>`).join("");
  }
  $("#pasted-l").addEventListener("click", (e) => {
    const b = e.target.closest("[data-quita]");
    if (!b) return;
    for (const p of pegado.splice(+b.dataset.quita, 1)) if (p.url) URL.revokeObjectURL(p.url);
    paintPasted();
  });
  async function sendPasted() {
    const l = pegado;
    pegado = [];
    paintPasted();
    if (await offer(l)) { for (const p of l) if (p.url) URL.revokeObjectURL(p.url); }
    else { pegado = l.concat(pegado); paintPasted(); } // no ha salido: que no se pierda
  }
  $("#pasted-send").addEventListener("click", sendPasted);

  // adjuntar
  const menu = $("#att-menu");
  $("#att").addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  document.addEventListener("click", () => { menu.hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) { menu.hidden = true; $("#att").focus(); } });
  menu.addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (b) pick(b.dataset.pick); });

  // ---------- arrastrar y soltar ----------
  const veil = $("#veil");
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  // El velo se quita al salir, al soltar o si deja de llegar «dragover»: contar entradas y
  // salidas falla cuando el chat se redibuja debajo del ratón.
  let overT = 0;
  const unveil = () => { clearTimeout(overT); veil.classList.remove("on"); };
  const dragging = (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (!S || !S.me) return;
    clearTimeout(overT);
    overT = setTimeout(unveil, 1500);
    if (veil.classList.contains("on")) return;
    $("#veil-t").textContent = "Suelta para enviárselo a " + hostName();
    veil.classList.add("on");
  };
  window.addEventListener("dragenter", dragging);
  window.addEventListener("dragover", dragging);
  window.addEventListener("dragleave", (e) => { if (hasFiles(e) && !e.relatedTarget) unveil(); });
  window.addEventListener("drop", async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    unveil();
    if (!S || !S.me) return;
    const entries = [...e.dataTransfer.items].filter((i) => i.kind === "file").map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    const plain = [...e.dataTransfer.files];
    let list = [];
    if (entries.length) {
      const walk = async (entry, path) => {
        if (entry.isFile) {
          const f = await new Promise((res, rej) => entry.file(res, rej));
          list.push({ file: f, rel: path + f.name });
        } else if (entry.isDirectory) {
          const reader = entry.createReader();
          let batch;
          do {
            batch = await new Promise((res, rej) => reader.readEntries(res, rej));
            for (const c of batch) await walk(c, path + entry.name + "/");
          } while (batch.length);
        }
      };
      try { for (const en of entries) await walk(en, ""); } catch { list = plain.map((f) => ({ file: f, rel: f.name })); }
    } else list = plain.map((f) => ({ file: f, rel: f.name }));
    if (!list.length) return toast("Esa carpeta está vacía: no hay nada que enviar", "error");
    offer(list);
  });

  // ---------- avisos ----------
  let actx = null;
  function ping() {
    if (!document.hidden) return;
    hiddenUnread++;
    renderHeader();
    try {
      actx = actx || new AudioContext();
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(880, actx.currentTime); o.frequency.exponentialRampToValueAtTime(1320, actx.currentTime + 0.08);
      g.gain.setValueAtTime(0.0001, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.12, actx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.35);
      o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.4);
    } catch {}
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { hiddenUnread = 0; renderHeader(); } });
  window.addEventListener("beforeunload", (e) => {
    const busy = [...ups.values()].some((u) => u.up || u.state === "wait") || [...dls.values()].some((d) => d.state === "run");
    if (busy) { e.preventDefault(); e.returnValue = ""; }
  });

  boot();
})();
