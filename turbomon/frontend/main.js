"use strict";
// Arranque, navegación, datos comunes y acciones generales. Cada vista
// (v_*.js) se apunta en `views` con su render, y si quiere enter (al entrar) y
// after (después de pintar, para los canvas).

function render() {
  const v = views[state.view];
  if (!v) return;
  morph(document.getElementById(state.view), state.closed ? renderClosed() : v.render());
  if (v.after && !state.closed) requestAnimationFrame(v.after);
  // aviso de FPS sin permiso y medalla de la revisión
  const b = $("#banner"), l = state.live;
  const off = state.view === "home" && !state.closed && fpsOff(l);
  b.hidden = !off;
  if (off) morph(b, `${IC.warn}<div class="txt"><b>${off.title}</b> ${esc(off.text)}</div>${fpsBtn(off)}`);
  const r = state.report, badge = $("#checks-badge");
  if (r) {
    const bad = r.results.filter(x => x.status === "bad").length, warn = r.results.filter(x => x.status === "warn").length;
    badge.textContent = bad + warn ? String(bad + warn) : "";
    badge.className = "badge" + (bad ? " bad" : "");
  }
  const fb = $("#fix-badge");
  if (fb) {
    const n = (typeof fixAlerts === "function") ? fixAlerts() : 0;
    fb.textContent = n ? String(n) : "";
  }
}

// Con TurboMON cerrado del todo no hay nada que enseñar (y preguntarle lo volvería a arrancar).
function renderClosed() {
  if (state.closed === "closing") return `<div class="empty">Cerrando TurboMON…</div>`;
  return `<div class="closed"><h1>TurboMON está cerrado</h1><p class="sub">No mide nada, no apunta partidas y el overlay está quitado.</p>
    <button class="btn primary" data-act="reopen" ${state.busy.reopen ? "disabled" : ""}>${state.busy.reopen ? "Abriendo…" : "Volver a abrirlo"}</button></div>`;
}

function goView(name, sub) {
  if (!views[name]) name = "home";
  state.view = name;
  if (sub !== undefined) state.sub[name] = sub;
  document.querySelectorAll("[data-v]").forEach(b => b.classList.toggle("on", b.dataset.v === name));
  document.querySelectorAll(".view").forEach(x => x.classList.toggle("on", x.id === "v-" + name));
  const inner = document.getElementById(name);
  inner.classList.remove("anim"); void inner.offsetWidth; inner.classList.add("anim");
  const v = views[name];
  state.menu = "";
  if (v.enter) v.enter();
  render();
  document.getElementById("v-" + name).scrollTop = 0;
}

// atras deshace el último paso dentro de una pantalla: cierra un menú o la comparación, o
// vuelve a la lista de problemas. Dice si había algo que deshacer.
function atras() {
  if (state.menu) { state.menu = ""; render(); return true; }
  if (state.view === "games" && state.cmp) { actions.cmpoff(); return true; }
  if (state.view === "fix" && state.sub.fix) {
    const id = state.sub.fix;
    actions.sub("");
    document.getElementById("v-fix").scrollTop = 0;
    const el = document.querySelector(`.fix-card[data-arg="${CSS.escape(id)}"]`);
    if (el) el.focus({ preventScroll: true });
    return true;
  }
  return false;
}
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || e.defaultPrevented || !$("#modal").hidden) return;
  if (e.target.matches && e.target.matches("input")) return e.target.blur();
  if (atras()) e.preventDefault();
});
document.addEventListener("mouseup", e => { if (e.button === 3 && $("#modal").hidden && atras()) e.preventDefault(); }); // el botón «atrás» del ratón

// ---------- datos comunes ----------
async function poll() {
  clearTimeout(poll.t);
  const turn = poll.turn = (poll.turn || 0) + 1;
  try {
    const l = await App.Live();
    if (poll.turn !== turn || state.closed) return;
    state.live = l;
    state.offline = false;
    if (l.open) abrePartida(l.open); // se ha pulsado el aviso de esa partida
    // El overlay se puede poner y quitar desde la bandeja o con el atajo: los
    // ajustes se vuelven a leer si no cuadran, y cada 10 s por si acaso.
    if (!state.settings || l.agent.overlay !== state.settings.overlay.on || Date.now() - (poll.last || 0) > 10000) {
      poll.last = Date.now();
      await loadSettings(true);
    }
  } catch (e) {
    if (poll.turn !== turn) return;
    state.offline = true;
    if (/está cerrado/.test(errMsg(e))) state.closed = "closed"; // desde la bandeja
  }
  if (!document.hidden) render();
  if (!state.closed) poll.t = setTimeout(poll, 1000);
}

// ---------- ajustes ----------
// Los cambios se ven al momento y se guardan de uno en uno, en orden. good es lo último que
// se sabe guardado: a eso se vuelve si algo falla.
const saving = { good: null, next: null, run: null, seq: 0, hold: false };
const settingsBusy = () => !!(saving.run || saving.next || saving.hold);

async function loadSettings(quiet) {
  const seq = saving.seq;
  try {
    const s = await App.Settings();
    // Si mientras tanto se ha cambiado algo o hay un mando cogido, lo leído ya no vale.
    if (seq === saving.seq && !settingsBusy()) { state.settings = s; saving.good = copy(s); }
  } catch (e) { }
  if (!quiet) render();
}

function saveSettings(mut) {
  const s = copy(state.settings);
  mut(s);
  return keepSettings(s, () => App.SaveSettings(saving.next));
}

function keepSettings(s, send) {
  saving.seq++;
  state.settings = s; saving.next = s; saving.send = send;
  render();
  if (!saving.run) saving.run = (async () => {
    let ok = true;
    try {
      while (saving.next) {
        const p = saving.send();
        saving.next = null;
        const r = await p;
        saving.good = copy(r);
        if (!saving.next) state.settings = r;
      }
    } catch (e) {
      ok = false; saving.next = null;
      if (saving.good) state.settings = copy(saving.good);
      toast(errMsg(e), true);
    }
    saving.run = null;
    render();
    return ok;
  })();
  return saving.run;
}

async function abrePartida(id) {
  await loadSessions();
  if (state.sessions.some(s => s.id === id)) actions.opengame(id);
  else toast("Esa partida ya no está guardada", true);
}

async function loadSessions() {
  try {
    state.sessions = await App.Sessions();
  } catch (e) { state.sessions = state.sessions || []; }
  render();
}
async function runChecks() {
  state.checking = true; render();
  try { state.report = await App.Checks(); } catch (e) { toast(errMsg(e), true); }
  state.checking = false; render();
  await loadArreglos();
}
// ---------- acciones generales ----------
Object.assign(actions, {
  go: (a, el) => goView(a, el && el.dataset.sub),
  sub: (a, el) => { state.sub[state.view] = a; render(); const v = views[state.view]; if (v && v.subEnter) v.subEnter(a); },
  overlay: async () => {
    const s = copy(state.settings), on = s.overlay.on = !s.overlay.on;
    // Si hay otros cambios guardándose, va con ellos.
    if (!await (saving.run ? keepSettings(s, () => App.SaveSettings(saving.next)) : keepSettings(s, () => App.SetOverlay(on)))) return;
    toast(on ? `Overlay puesto${hotkeyName() ? ` (${hotkeyName()} para quitarlo)` : ""}` : "Overlay quitado");
  },
  ovflag: a => saveSettings(s => { s.overlay[a] = !s.overlay[a]; }),
  flag: a => saveSettings(s => { s[a] = !s[a]; }),
  menu: a => { state.menu = state.menu === a ? "" : a; render(); const b = state.menu && document.querySelector(".menu button"); if (b) b.focus(); },
  howto: id => { state.open.add(id); goView("checks"); setTimeout(() => { const el = document.querySelector(`.chk[data-key="${CSS.escape(id)}"]`); el && el.scrollIntoView({ block: "center", behavior: "smooth" }); }, 50); },
  toggle: id => { state.open.has(id) ? state.open.delete(id) : state.open.add(id); render(); },
  recheck: () => runChecks(),
  enablefps: async () => {
    if (state.busy.enablefps) return;
    const ses = state.live && state.live.session;
    if (ses && !await confirmBox("TurboMON se reiniciará un momento", `Estás en una partida de ${ses.game}. Lo que lleva se guarda y, al volver, empieza a apuntarse otra.`, "Seguir")) return;
    state.busy.enablefps = true; render();
    toast("Windows te va a pedir permiso. TurboMON se reiniciará un momento…");
    try { await App.EnableFPS(); toast("FPS activados"); } catch (e) { toast(errMsg(e), true); }
    delete state.busy.enablefps; render();
  },
  retryfps: async () => {
    if (state.busy.retryfps) return;
    state.busy.retryfps = true; render();
    toast("Reiniciando TurboMON…");
    try {
      await App.RetryFPS();
      state.live = await App.Live();
      const off = fpsOff(state.live);
      if (off) toast("Sigue sin poder: " + (state.live.fps.reason || "no se sabe por qué"), true); else toast("Ya se miden los FPS");
    } catch (e) { toast(errMsg(e), true); }
    delete state.busy.retryfps; render();
  },
  quitall: async () => {
    if (!await confirmBox("¿Cerrar TurboMON del todo?", "Se quitan el overlay y el icono de la bandeja, y deja de apuntar partidas hasta que lo vuelvas a abrir (o reinicies).", "Cerrar del todo", true)) return;
    state.closed = "closing"; render();
    try { await App.QuitAgent(); state.closed = "closed"; render(); } catch (e) { state.closed = ""; toast(errMsg(e), true); poll(); }
  },
  reopen: async () => {
    state.busy.reopen = true; render();
    try { await App.OpenAgent(); state.closed = ""; } catch (e) { toast(errMsg(e), true); }
    delete state.busy.reopen;
    if (state.closed) return render();
    poll(); loadSessions(); goView(state.view);
  },
});

document.addEventListener("click", e => {
  if (state.menu && !e.target.closest(".menu, [data-act=menu]")) { state.menu = ""; render(); }
  const nb = e.target.closest("[data-v]");
  if (nb && !nb.dataset.act) {
    if (nb.dataset.v === state.view && atras()) return; // en la pestaña en la que ya se está, vuelve a la lista
    return goView(nb.dataset.v);
  }
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const f = actions[b.dataset.act];
  if (f) f(b.dataset.arg, b, e);
});
document.addEventListener("input", e => {
  const k = e.target.dataset && e.target.dataset.range;
  if (!k || !state.settings) return;
  saving.hold = true;
  state.settings.overlay[k] = +e.target.value;
  render(); // la vista previa cambia mientras se arrastra
});
document.addEventListener("change", e => {
  const k = e.target.dataset && e.target.dataset.range;
  if (!k) return;
  saving.hold = false;
  saveSettings(s => { s.overlay[k] = +e.target.value; });
});
// Si se suelta donde estaba no hay «change», pero el mando ya no está cogido.
for (const ev of ["pointerup", "pointercancel", "keyup", "blur"]) window.addEventListener(ev, () => setTimeout(() => { saving.hold = false; }));
$("#wb-min").onclick = () => RT.WindowMinimise();
$("#wb-max").onclick = () => RT.WindowToggleMaximise();
$("#wb-close").onclick = () => RT.Quit();
window.addEventListener("resize", () => { const v = views[state.view]; if (v && v.after) requestAnimationFrame(v.after); });
document.addEventListener("visibilitychange", () => !document.hidden && render());

loadSettings();
runChecks();
loadSessions();
poll();
goView("home");
