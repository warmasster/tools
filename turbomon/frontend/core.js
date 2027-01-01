"use strict";
const App = window.go.main.App;
const RT = window.runtime;
const $ = s => document.querySelector(s);
const GB = 1 << 30;

const state = {
  view: "home", live: null, settings: null, report: null, checking: false, open: new Set(),
  sessions: null, sel: null, selData: null, procs: null, procSort: "mem", busy: {}, offline: false, sub: {},
};

// Vistas: cada v_*.js se apunta aquí con { render, enter, after }.
const views = {};

// ---------- utilidades ----------
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (v, d = 0) => (v == null || isNaN(v) ? "—" : Number(v).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }));
const gb = (b, d = 1) => n(b / GB, d);
const rate = b => b >= 1 << 20 ? n(b / (1 << 20), 1) + " MB/s" : b >= 1024 ? n(b / 1024, 0) + " KB/s" : n(b, 0) + " B/s";
const size = b => b >= 1 << 20 ? n(b / (1 << 20), 1) + " MB" : n(b / 1024, 0) + " KB";
function dur(s) {
  s = Math.round(s || 0);
  if (s < 60) return s + " s";
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}
function when(ts) {
  const d = new Date(ts * 1000), now = new Date();
  const hm = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 864e5);
  if (diff === 0) return "hoy, " + hm;
  if (diff === 1) return "ayer, " + hm;
  return d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" }) + ", " + hm;
}
// dia: «hoy», «ayer» o «el 3 de mayo», para frases.
function dia(ts) {
  const t = when(ts).split(", ");
  return t[0] === "hoy" || t[0] === "ayer" ? t[0] : "el " + new Date(ts * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "long" });
}
const fpsCls = v => v >= 60 ? "good" : v >= 30 ? "hot" : "vhot";
const tempCls = v => v >= 85 ? "vhot" : v >= 75 ? "hot" : "";
const pctBar = (v, cls = "") => `<div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, v || 0)).toFixed(1)}%"></i></div>`;
const mainGPU = l => (l && l.gpus || []).slice().sort((a, b) => (b.dedicated - a.dedicated) || (b.vram - a.vram))[0];

const IC = {
  fps: '<svg viewBox="0 0 24 24"><path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>',
  cpu: '<svg viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/></svg>',
  gpu: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="9" cy="12" r="3"/><path d="M15 10h4M15 14h4M6 18v3M10 18v3"/></svg>',
  ram: '<svg viewBox="0 0 24 24"><path d="M3 7h18v9H3z"/><path d="M7 7v9M11 7v9M15 7v9M19 16v3M5 16v3"/></svg>',
  disk: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/></svg>',
  pc: '<svg viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/></svg>',
  ok: '<svg viewBox="0 0 24 24"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>',
  broom: '<svg viewBox="0 0 24 24"><path d="m13 11 9-9"/><path d="M14.6 12.6c.8.8.9 2.1.2 3L10 22l-8-8 6.4-4.8c.9-.7 2.2-.6 3 .2Z"/><path d="m6.8 10.4 6.8 6.8"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  wrench: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/></svg>',
  shield: '<svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  net: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><path d="M12 5h.01M12 12h.01M12 19h.01" stroke-width="3"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
  vs: '<svg viewBox="0 0 24 24"><path d="M8 3v18M4 7l4-4 4 4"/><path d="M16 21V3M12 17l4 4 4-4"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M3 7v6h6"/><path d="M3 13a9 9 0 1 0 3-7.7L3 8"/></svg>',
  game: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="6"/><path d="M6 12h4M8 10v4"/></svg>',
};

// sparkline: valores → <svg> con línea y relleno.
function spark(vals, max, color = "url(#sg)", h = 38) {
  vals = (vals || []).slice(-60);
  if (vals.length < 2) return `<svg viewBox="0 0 100 ${h}" preserveAspectRatio="none"></svg>`;
  // Con máximo fijo (porcentajes) la escala va de 0 a ese máximo; si no, se ajusta
  // a lo que hay para que se vea cómo varía.
  const hi = max || Math.max(1, ...vals) * 1.08;
  const lo = max ? 0 : Math.min(...vals) * 0.85;
  const span = Math.max(hi - lo, 1e-6);
  const pts = vals.map((v, i) => [(i / (vals.length - 1)) * 100, h - 2 - ((Math.min(v, hi) - lo) / span) * (h - 4)]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" ");
  const id = "g" + Math.random().toString(36).slice(2, 7);
  return `<svg viewBox="0 0 100 ${h}" preserveAspectRatio="none"><defs><linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--txt)" stop-opacity=".14"/><stop offset="1" stop-color="var(--txt)" stop-opacity="0"/></linearGradient></defs>
    <path d="${line} L100 ${h} L0 ${h} Z" fill="url(#${id}f)" stroke="none"/><path d="${line}" stroke="${color === "url(#sg)" ? "var(--txt)" : color}" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg>`;
}

function ring(score, size = 118) {
  const r = 52, c = 2 * Math.PI * r;
  const col = score >= 90 ? "var(--ok)" : score >= 75 ? "var(--txt)" : score >= 50 ? "var(--warn)" : "var(--bad)";
  const off = c * (1 - (score || 0) / 100);
  return `<div class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 120 120"><circle class="bgc" cx="60" cy="60" r="${r}"/><circle class="fgc" cx="60" cy="60" r="${r}" stroke="${col}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" stroke-linecap="round"/></svg>
    <div class="val"><div><b class="num">${score == null ? "…" : score}</b><span>de 100</span></div></div></div>`;
}

// morph: aplica html sobre un elemento cambiando solo lo que cambia (así los
// botones no se rehacen cada segundo y los clics no se pierden).
function morph(el, html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  patchChildren(el, tpl.content);
}
function patchChildren(a, b) {
  const an = Array.from(a.childNodes), bn = Array.from(b.childNodes);
  for (let i = 0; i < bn.length; i++) {
    const x = an[i], y = bn[i];
    if (!x) { a.appendChild(y.cloneNode(true)); continue; }
    if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName || (x.dataset && y.dataset && x.dataset.key !== y.dataset.key)) { a.replaceChild(y.cloneNode(true), x); continue; }
    if (x.nodeType === 3 || x.nodeType === 8) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; continue; }
    if (x.nodeName === "CANVAS") continue;
    const focused = x === document.activeElement;
    for (const at of Array.from(x.attributes)) if (!y.hasAttribute(at.name)) x.removeAttribute(at.name);
    for (const at of Array.from(y.attributes)) {
      if (focused && at.name === "value") continue;
      if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
    }
    if (x.nodeName === "INPUT" && !focused) {
      if (x.type === "range" || x.type === "text") { if (x.value !== y.getAttribute("value")) x.value = y.getAttribute("value") || ""; }
      if (x.type === "checkbox") x.checked = y.hasAttribute("checked");
    }
    patchChildren(x, y);
  }
  for (let i = an.length - 1; i >= bn.length; i--) a.removeChild(an[i]);
}

// toast: un aviso corto abajo. Con b ({ label, act, arg }) lleva un botón y dura más.
function toast(msg, err, b) {
  const t = $("#toast");
  t.textContent = msg;
  if (b) t.insertAdjacentHTML("beforeend", `<button class="link" data-act="${b.act}" data-arg="${esc(b.arg)}">${esc(b.label)}</button>`);
  t.className = "toast on" + (err ? " err" : "") + (b ? " conboton" : "");
  clearTimeout(toast.t);
  toast.t = setTimeout(toastFuera, b ? 9000 : Math.max(3600, msg.length * 55));
}
function toastFuera(ya) {
  const t = $("#toast");
  if (!ya && t.contains(document.activeElement)) { toast.t = setTimeout(toastFuera, 3000); return; } // se está a punto de pulsar
  t.className = "toast";
  setTimeout(() => { if (!t.classList.contains("on")) t.textContent = ""; }, 260); // el botón no se queda al alcance del tabulador
}

// sw: un interruptor. label es lo que leen los lectores de pantalla; data, más «data-…».
function sw(act, arg, on, label, data = {}, cls = "sm") {
  const d = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("");
  return `<button class="sw ${cls} ${on ? "on" : ""}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-act="${act}" data-arg="${esc(arg)}"${d}></button>`;
}
// seg: elegir una entre varias. items = [[valor, texto]…].
function seg(act, items, cur, label, data = {}) {
  const d = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("");
  return `<div class="seg" role="group" aria-label="${esc(label)}">${items.map(([v, t]) => `<button class="${v === cur ? "on" : ""}" aria-pressed="${v === cur}" data-act="${act}" data-arg="${esc(v)}"${d}>${esc(t)}</button>`).join("")}</div>`;
}
// fold: algo que se abre y se cierra pulsando su título. Se acuerda en state.open.
function fold(id, title, meta, body) {
  const open = state.open.has(id);
  return `<div class="fold ${open ? "open" : ""}" data-key="${esc(id)}"><button class="fold-h" data-act="toggle" data-arg="${esc(id)}" aria-expanded="${open}"><span class="chev">${IC.chev}</span><b>${esc(title)}</b><span class="meta">${meta || ""}</span></button>
    ${open ? `<div class="fold-b">${body()}</div>` : ""}</div>`;
}

window.avisar = t => toast(t, true);

// confirmBox pregunta antes de algo. Devuelve true o false; con un tercer botón (other), «otra»
// si es ese el que se pulsa.
function confirmBox(title, text, ok, danger, other) {
  return new Promise(res => {
    $("#modal-card").innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="btns"><button class="btn ghost" data-r="0">Cancelar</button>${other ? `<button class="btn ghost" data-r="2">${esc(other)}</button>` : ""}<button class="btn ${danger ? "danger" : "primary"}" data-r="1">${esc(ok)}</button></div>`;
    openModal(b => res(!b || b === "0" ? false : b === "1" ? true : "otra"));
  });
}

// openModal enseña lo que haya en #modal-card, con el foco dentro, y avisa al cerrarse con el
// botón pulsado («» si se cierra pulsando fuera o con Escape). El foco vuelve a donde estaba.
function openModal(done) {
  const m = $("#modal"), from = document.activeElement;
  if (!m.hidden && m.onclick) m.onclick({ target: m });
  m.hidden = false;
  (m.querySelector("[data-first]") || m.querySelector("[data-r]")).focus(); // el de no hacer nada
  m.onclick = e => {
    const b = e.target.closest("[data-r]");
    if (!b && e.target !== m) return;
    m.hidden = true; m.onclick = null;
    if (from && from.isConnected) from.focus({ preventScroll: true });
    done(b ? b.dataset.r : "");
  };
}
document.addEventListener("keydown", e => {
  const m = $("#modal");
  if (m.hidden) return;
  if (e.key === "Escape" && m.onclick) { e.preventDefault(); return m.onclick({ target: m }); } // como si se pulsara fuera
  if (e.key !== "Tab") return;
  const list = [...m.querySelectorAll("button:not(:disabled)")];
  const k = list.indexOf(document.activeElement);
  e.preventDefault(); // el tabulador no se sale de la pregunta
  if (list.length) list[(k + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus();
});

const errMsg = e => (e && e.message) || String(e || "error");
const copy = v => JSON.parse(JSON.stringify(v));

// hotkeyName: el atajo del overlay, «» si está apagado o lo tiene cogido otro programa.
const hotkeyKey = () => { const o = state.settings && state.settings.overlay; return o ? o.combo || "Ctrl+Alt+" + (o.hotkeyKey || "O") : ""; };
const hotkeyBusy = () => !!(state.live && state.live.agent.hotkeyBusy && state.settings && state.settings.overlay.hotkey);
const hotkeyName = () => (state.settings && state.settings.overlay.hotkey && !hotkeyBusy() ? hotkeyKey() : "");

// fpsOff dice por qué no se pueden medir los FPS y qué botón lo arregla (null si se pueden).
function fpsOff(l) {
  if (!l || l.fps.available) return null;
  if (!l.agent.elevated) return { title: "Los FPS están desactivados.", text: "Windows pide permiso de administrador una vez para poder verlos, y TurboMON se reinicia un momento. El resto funciona igual.", act: "enablefps", label: "Activar FPS" };
  const why = l.fps.reason || "Windows no ha dicho por qué";
  return { title: "Ahora mismo no se pueden medir los FPS.", text: `El permiso está dado, pero ha fallado: ${why.replace(/\.$/, "")}.`, act: "retryfps", label: "Volver a intentarlo" };
}
const fpsBtn = (o, cls = "btn sm amber") => `<button class="${cls}" data-act="${o.act}" ${state.busy[o.act] ? "disabled" : ""}>${o.act === "enablefps" ? IC.shield : IC.refresh}${o.label}</button>`;


// Acciones de los botones (data-act): cada vista añade las suyas.
const actions = {};
