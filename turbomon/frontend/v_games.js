"use strict";
// ---------- partidas ----------
const limitTxt = { gpu: "Limita la gráfica", cpu: "Limita el procesador", cap: "FPS limitados" };
function prevOf(s) {
  const list = state.sessions || [];
  const i = list.findIndex(x => x.id === s.id);
  return list.slice(i + 1).find(x => x.game === s.game);
}
function delta(v, prev) {
  if (prev == null || !prev) return "";
  const d = (v - prev) / prev * 100;
  if (Math.abs(d) < 2) return `<span class="delta">=</span>`;
  return `<span class="delta ${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"} ${n(Math.abs(d))} %</span>`;
}
function verdict(s) {
  if (s.limit === "gpu") return `<b>La gráfica va al máximo (${n(s.gpu.avg)} %):</b> es lo normal en juegos exigentes. Para más FPS, baja la calidad o la resolución, o activa DLSS/FSR.`;
  if (s.limit === "cpu") return `<b>Lo que frena es el procesador</b>: algún hilo va casi al 100 % mientras la gráfica (${n(s.gpu.avg)} %) tiene margen. Cierra lo que tengas de fondo; subir gráficos aquí casi no te quitaría FPS.`;
  if (s.limit === "cap") return `<b>Los FPS están clavados en ${s.cap}:</b> hay un límite puesto (sincronización vertical, el límite del juego o el de la gráfica). El equipo podría dar más.`;
  return `Ni la gráfica ni el procesador van al máximo: el juego va holgado.`;
}
// Las partidas juntas por juego (el más reciente primero).
function gameGroups() {
  const by = new Map();
  for (const s of state.sessions || []) {
    const k = (s.exe || s.game).toLowerCase();
    if (!by.has(k)) by.set(k, { exe: k, name: s.game, list: [], secs: 0 });
    const g = by.get(k);
    g.list.push(s);
    g.secs += s.secs;
  }
  return [...by.values()];
}

// driverChange: si desde que cambió el driver de la gráfica (o Windows) el juego va distinto.
function driverChange(list) {
  const asc = list.slice().reverse();
  for (const [key, label] of [["gpuDriver", "driver de la gráfica"], ["winBuild", "Windows"]]) {
    for (let i = asc.length - 1; i > 0; i--) {
      const a = asc[i - 1][key], b = asc[i][key];
      if (!a || !b || a === b) continue;
      const before = asc.slice(0, i).filter(x => x[key] === a).slice(-3);
      const after = asc.slice(i).filter(x => x[key] === b).slice(0, 3);
      const avg = v => v.reduce((t, x) => t + x.fpsAvg, 0) / v.length;
      const d = (avg(after) / avg(before) - 1) * 100;
      return { label, from: a, to: b, d, at: asc[i].start, n: before.length + after.length };
    }
  }
  return null;
}

function trendChart(list, chg, cmp) {
  const asc = list.slice(0, 24).reverse();
  if (asc.length < 2) return "";
  const max = Math.max(...asc.map(s => s.fpsAvg)) * 1.08 || 1;
  const on = s => (cmp ? cmp.picks.includes(s.id) : state.sel === s.id);
  const cols = asc.map(s => `<button class="tb ${on(s) ? "on" : ""} ${chg && s.start === chg.at ? "chg" : ""}" data-act="${cmp ? "cmppick" : "opengame"}" data-arg="${esc(s.id)}" title="${esc(when(s.start))}: ${n(s.fpsAvg)} FPS (1 % bajo ${n(s.low1)})${s.gpuDriver ? " · driver " + esc(s.gpuDriver) : ""}">
      <i style="height:${(s.fpsAvg / max * 100).toFixed(1)}%"></i><em style="bottom:${(s.low1 / max * 100).toFixed(1)}%"></em></button>`).join("");
  return `<div class="trend"><div class="trend-bars">${cols}</div>
    <div class="legend"><span><i style="background:var(--txt)"></i>FPS de media por partida</span><span><i style="background:var(--warn)"></i>1 % bajo</span>${chg ? `<span><i style="background:color-mix(in srgb, var(--warn) 70%, transparent)"></i>cambio de ${esc(chg.label)}</span>` : ""}</div></div>`;
}
// nombreJuego: el nombre con el que se conoce un programa.
function nombreJuego(exe) {
  const s = (state.sessions || []).find(x => (x.exe || "").toLowerCase() === exe), p = (state.profiles || {})[exe];
  return s ? s.game : (p && p.name) || exe.replace(/\.exe$/, "");
}

function sessionDetail(sel) {
  const p = prevOf(sel);
  const st = sel.stutter;
  const extra = [];
  if (st && st.secs >= 60) extra.push(`<span class="chip ${st.perMin >= 2 ? "warnc" : st.perMin < 0.5 ? "ok" : ""}">${n(st.perMin, 1)} tirones/min</span>`);
  if (sel.gpuTemp.max >= 85) extra.push(`<span class="chip warnc">gráfica a ${n(sel.gpuTemp.max)}°</span>`);
  if (sel.cpuTemp.max >= 95) extra.push(`<span class="chip warnc">procesador a ${n(sel.cpuTemp.max)}°</span>`);
  if (sel.ping && sel.ping.avg) extra.push(`<span class="chip">ping ${n(sel.ping.avg)} ms</span>`);
  if (sel.gov && sel.gov.capSecs) extra.push(`<span class="chip ok">ahorro: ${n(sel.gov.mhzOn / 1000, 1)} GHz</span>`);
  if (sel.throttle >= 10) extra.push(`<span class="chip warnc">procesador frenado el ${n(sel.throttle)} %</span>`);
  if (sel.onIGPU) extra.push(`<span class="chip warnc">con la gráfica integrada</span>`);
  const tr = sel.segments || [];
  return `<div class="card mt detalle" data-key="detalle"><div class="card-h"><div class="ic">${IC.game}</div><h2>Partida de${/^(hoy|ayer)/.test(when(sel.start)) ? "" : "l"} ${when(sel.start)}</h2><span class="meta">${dur(sel.secs)}</span>
      ${compartirMenu(sel)}<button class="btn sm ghost" data-act="delgame" data-arg="${esc(sel.id)}" title="Borrar esta partida">${IC.trash}</button></div>
    <input class="nota" type="text" maxlength="80" data-key="nota-${esc(sel.id)}" data-nota="${esc(sel.id)}" aria-label="Nota de esta partida" placeholder="Apunta qué has cambiado: con DLSS, sombras en medio…" value="${esc(sel.note || "")}">
    <div class="stats">
      ${statBox(n(sel.fpsAvg) + delta(sel.fpsAvg, p && p.fpsAvg), "", "FPS de media" + (p ? `, antes ${n(p.fpsAvg)}` : ""), fpsCls(sel.fpsAvg))}
      ${statBox(n(sel.low1) + delta(sel.low1, p && p.low1), "", "1 % bajo" + (p ? `, antes ${n(p.low1)}` : ""), fpsCls(sel.low1))}
      ${statBox(n(sel.gpu.avg), "%", `gráfica (máx. ${n(sel.gpu.max)})`)}
      ${statBox(n(sel.cpu.avg), "%", `procesador (hilo ${n(sel.maxCore)})`)}
    </div>
    ${extra.length ? `<div class="chips mt-s">${extra.join("")}</div>` : ""}
    ${sinGrafica(sel) ? `<p class="note">${SIN_GRAFICA}</p>` : `<div class="gchart"><canvas id="gchart"></canvas></div>
    <div class="legend"><span><i style="background:var(--txt)"></i>FPS</span><span><i style="background:var(--dim)"></i>Gráfica %</span><span><i style="background:var(--warn);opacity:.7"></i>Procesador %</span></div>`}
    <div class="verdict">${IC.info}<div>${verdict(sel)}${sel.turbo ? ` Jugaste con el modo juego Turbo puesto${sel.purges ? ` (soltó la memoria en espera ${sel.purges} ${sel.purges === 1 ? "vez" : "veces"})` : ""}.` : ""}
      ${st && (st.suspects || st.period) ? ` <button class="link" data-act="seestut" data-arg="${esc(sel.id)}">Ver los tirones</button>` : ""}</div></div>
    ${tr.length ? `<div class="tramos"><div class="lab-hh">Tramos medidos${tr.length > 1 ? `<button class="link" data-act="cmptramos" data-arg="${esc(sel.id)}">Comparar los dos últimos</button>` : ""}</div>
      ${tr.map(x => `<div class="tramo"><b>Tramo ${x.n}</b><span>${durTramo(x.secs)}</span><span><b class="${fpsCls(x.fpsAvg)}">${n(x.fpsAvg)}</b> FPS</span><span>1 % ${n(x.low1)}</span><span>${x.hitches ? `${n(x.hitches)} ${x.hitches === 1 ? "tirón" : "tirones"}` : "sin tirones"}</span></div>`).join("")}</div>` : ""}
    ${fold("masdatos", "Más datos", "", () => `<div class="stats">
      ${statBox(n(sel.low01), "", "0,1 % bajo", fpsCls(sel.low01))}
      ${statBox(n(sel.ram.avg, 1), "GB", `RAM de ${n(sel.ramTotal, 0)}`)}
      ${sel.vramTotal ? statBox(n(sel.vram.avg, 1), "GB", `VRAM de ${n(sel.vramTotal, 0)}`) : ""}
      ${sel.gpuTemp.max ? statBox(n(sel.gpuTemp.max), "°C", "gráfica, lo más alto", tempCls(sel.gpuTemp.max)) : ""}
      ${sel.cpuTemp.max ? statBox(n(sel.cpuTemp.max), "°C", "procesador, lo más alto", tempCls(sel.cpuTemp.max)) : ""}</div>
      ${sel.gpuDriver ? `<p class="note">Driver de la gráfica: ${esc(sel.gpuDriver)}.</p>` : ""}`)}</div>`;
}

// durTramo: los tramos son cortos; ahí «74 s» dice más que «1 min».
const durTramo = s => (s < 600 && s % 60 ? (s < 90 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`) : dur(s));

const faltaBtn = () => `<button class="link" data-act="addgame">¿Falta un juego?</button>`;

function renderGames() {
  const list = state.sessions;
  if (!list) return `<div class="empty">Cargando partidas…</div>`;
  const off = fpsOff(state.live);
  const why = sessionsOff() ? sessionsOffTxt() : off ? `<b>${off.title}</b> Sin verlos, TurboMON no sabe cuándo hay un juego y no apunta ninguna partida.<div class="btns-inline">${fpsBtn(off)}</div>` : "";
  if (!list.length && why) return `<div class="head"><div><h1>Juegos</h1><p class="sub">Todavía no hay ninguno.</p></div></div>
    <div class="card"><div class="empty">${why}</div></div>`;
  if (!list.length) return `<div class="head"><div><h1>Juegos</h1><p class="sub">Aquí aparecerán solos cuando juegues.</p></div></div>
    <div class="card"><div class="empty">TurboMON se da cuenta de cuándo tienes un juego delante y apunta cómo va: <b>FPS medios, 1 % bajo, tirones, CPU, gráfica, RAM y temperaturas</b>, con una gráfica de toda la partida. Cada una ocupa unos pocos KB.</div>${faltaBtn()}</div>`;
  const groups = gameGroups();
  const g = groups.find(x => x.exe === state.gsel) || groups[0];
  const items = groups.map(x => {
    const fps = x.list.slice(0, 10).reverse().map(s => s.fpsAvg);
    return `<button class="gitem ${x === g ? "on" : ""}" data-act="opengroup" data-arg="${esc(x.exe)}" data-key="${esc(x.exe)}">
      <div class="n"><b>${esc(x.name)}</b><span class="${fpsCls(x.list[0].fpsAvg)}">${n(x.list[0].fpsAvg)}<small> FPS</small></span></div>
      <div class="d"><span>${x.list.length} ${x.list.length === 1 ? "partida" : "partidas"} · ${dur(x.secs)}</span><span>${when(x.list[0].start)}</span></div>
      ${fps.length > 1 ? `<div class="gspark">${spark(fps, Math.max(...fps) * 1.1, "url(#sg)", 22)}</div>` : ""}</button>`;
  }).join("");
  const chg = driverChange(g.list);
  let chgNote = "";
  if (chg && chg.n >= 3 && Math.abs(chg.d) >= 5) {
    chgNote = chg.d < 0
      ? `<div class="verdict warnv">${IC.warn}<div><b>Desde que cambió el ${esc(chg.label)} (${esc(chg.from)} → ${esc(chg.to)}) vas un ${n(-chg.d)} % peor en ${esc(g.name)}.</b> Si no cambiaste la calidad gráfica, prueba a volver a la versión anterior o espera a la siguiente.</div></div>`
      : `<div class="allgood mt-s">${IC.ok}<div><b>Desde el ${esc(chg.label)} ${esc(chg.to)} vas un ${n(chg.d)} % mejor en ${esc(g.name)}.</b></div></div>`;
  }
  // Mientras se lee la gráfica ya se enseña lo demás, que viene en la lista: así no salta nada de sitio.
  const enLista = g.list.find(s => s.id === state.sel), sel = enLista && state.selData && state.selData.id === enLista.id ? state.selData : enLista;
  const avgF = g.list.reduce((t, s) => t + s.fpsAvg * s.secs, 0) / Math.max(1, g.secs);
  const cmp = state.cmp && state.cmp.exe === g.exe ? state.cmp : null;
  return `<div class="head"><div><h1>Juegos</h1><p class="sub">${groups.length} ${groups.length === 1 ? "juego" : "juegos"} · ${list.length} ${list.length === 1 ? "partida" : "partidas"} · ${sessionsOff() ? "ahora no se apuntan: están apagadas en Ajustes" : off ? "ahora no se apuntan: no se pueden ver los FPS" : "se apuntan solas cuando juegas"}.</p></div></div>
    <div class="games"><div class="glist">${items}${faltaBtn()}</div><div>
      <div class="card"><div class="card-h"><div class="ic">${IC.game}</div><h2>${esc(g.name)}</h2><span class="meta">${dur(g.secs)} en ${g.list.length} ${g.list.length === 1 ? "partida" : "partidas"} · ${n(avgF)} FPS de media</span></div>
        ${trendChart(g.list, chg && Math.abs(chg.d) >= 5 ? chg : null, cmp)}${chgNote}</div>
      ${cmp ? comparacion(g, cmp) : sel ? sessionDetail(sel) : ""}
      ${sessionList(g, cmp)}
      ${gameSettings(g)}</div></div>`;
}

// sessionList: todas las partidas del juego. Al comparar, cada fila (y cada tramo) se marca.
function sessionList(g, cmp) {
  if (g.list.length < 2 && !(g.list[0].segments || []).length) return "";
  const shown = state.rows && state.rows.exe === g.exe ? state.rows.n : 30;
  const marca = k => { const i = cmp ? cmpOrden(cmp).indexOf(k) : -1; return i < 0 ? "" : "AB"[i]; };
  const caja = k => (cmp ? `<i class="marca ${marca(k) ? "on" : ""}">${marca(k)}</i>` : "");
  const rows = g.list.slice(0, shown).map(s => {
    const on = cmp ? marca(s.id) : state.sel === s.id;
    return `<button class="srow ${on ? "on" : ""}" data-act="${cmp ? "cmppick" : "opengame"}" data-arg="${esc(s.id)}" data-key="${esc(s.id)}" ${cmp ? `aria-pressed="${!!on}"` : ""}>
      <span class="d">${caja(s.id)}${when(s.start)}${s.note ? `<em>${esc(s.note)}</em>` : ""}</span><span>${dur(s.secs)}</span><b class="${fpsCls(s.fpsAvg)}">${n(s.fpsAvg)} <small>FPS</small></b><span>1 % ${n(s.low1)}</span>
      <span class="${s.stutter && s.stutter.perMin >= 2 ? "hot" : ""}">${s.stutter && s.stutter.secs >= 60 ? n(s.stutter.perMin, 1) + " tir./min" : ""}</span>${s.limit ? `<span class="limit ${s.limit}">${limitTxt[s.limit]}</span>` : "<span></span>"}</button>
      ${cmp ? (s.segments || []).map(x => { const k = s.id + "#" + x.n; return `<button class="srow sub ${marca(k) ? "on" : ""}" data-act="cmppick" data-arg="${esc(k)}" data-key="${esc(k)}" aria-pressed="${!!marca(k)}">
      <span class="d">${caja(k)}Tramo ${x.n}</span><span>${durTramo(x.secs)}</span><b class="${fpsCls(x.fpsAvg)}">${n(x.fpsAvg)} <small>FPS</small></b><span>1 % ${n(x.low1)}</span><span></span><span></span></button>`; }).join("") : ""}`;
  }).join("");
  return `<div class="card mt" data-key="lista"><div class="card-h"><div class="ic">${IC.list}</div><h2>${cmp && cmp.picks.length < 2 ? (cmp.picks.length ? "Elige otra para compararla" : "Elige dos para compararlas") : "Todas las partidas"}</h2>
      ${cmp ? `<button class="btn sm ghost" data-act="cmpoff">Dejar de comparar</button>` : `<button class="btn sm ghost" data-act="cmpon" data-arg="${esc(g.exe)}">${IC.vs}Comparar</button>`}</div>
    <div class="srows">${rows}</div>${g.list.length > shown ? `<button class="link more" data-act="morerows" data-arg="${esc(g.exe)}">Ver ${Math.min(30, g.list.length - shown)} más (quedan ${g.list.length - shown})</button>` : ""}</div>`;
}

// ---------- la gráfica ----------
addEventListener("aspecto", () => drawGameChart());
// grafica dibuja líneas de FPS (y lo que venga en %) en un recuadro. lineas = [{ v, step, max, color, w, guiones, fondo }].
function grafica(c, x0, y0, w, h, lineas, letra = 11) {
  lineas = lineas.filter(l => l.v && l.v.length > 1);
  const deFPS = lineas.filter(l => !l.max);
  if (!deFPS.length) return;
  const maxF = Math.max(1, ...deFPS.map(l => Math.max(...l.v) * 1.12));
  const total = Math.max(...deFPS.map(l => l.v.length * l.step));
  const L = letra * 3.1, B = letra * 1.7, T = 6, W = w - L - 4, H = h - B - T;
  c.save();
  c.translate(x0, y0);
  c.font = `${letra}px Hanken, Segoe UI`; c.fillStyle = tinta("--dim"); c.strokeStyle = tinta("--velo", .06); c.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = T + H - H * i / 4;
    c.beginPath(); c.moveTo(L, y); c.lineTo(L + W, y); c.stroke();
    c.fillText(Math.round(maxF * i / 4), 2, y + 4);
  }
  for (let i = 0; i <= 4; i++) {
    const t = dur(total * i / 4).replace(" 0 min", "");
    c.fillText(t, Math.min(L + W * i / 4, L + W - c.measureText(t).width), h - 3);
  }
  for (const l of lineas) {
    const max = l.max || maxF;
    const X = i => L + W * Math.min(1, i * l.step / Math.max(1, total - l.step)), Y = v => T + H - H * Math.min(v, max) / max;
    c.beginPath();
    l.v.forEach((v, i) => (i ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v))));
    c.strokeStyle = l.color; c.lineWidth = l.w; c.setLineDash(l.guiones || []); c.stroke(); c.setLineDash([]);
    if (l.fondo) {
      const fg = c.createLinearGradient(0, T, 0, T + H); fg.addColorStop(0, tinta("--txt", .12)); fg.addColorStop(1, tinta("--txt", 0));
      c.lineTo(X(l.v.length - 1), T + H); c.lineTo(X(0), T + H); c.closePath(); c.fillStyle = fg; c.fill();
    }
  }
  c.restore();
}
// A los 90 días de una partida se borra su gráfica y queda el resumen.
const SIN_GRAFICA = "Las gráficas se guardan 90 días: de esta partida queda el resumen.";
const sinGrafica = s => s === state.selData && !(s.series && (s.series.fps || []).length);
const lineasDe = s => { const x = s.series || {}, k = x.step || 5; return [
  { v: x.gpu, step: k, max: 100, color: tinta("--dim", .75), w: 1.2 }, { v: x.cpu, step: k, max: 100, color: tinta("--warn", .55), w: 1.2 },
  { v: x.fps, step: k, color: tinta("--txt"), w: 2, fondo: true }]; };

function preparaCanvas(cv) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  cv.width = w * dpr; cv.height = h * dpr;
  const c = cv.getContext("2d");
  c.scale(dpr, dpr);
  c.clearRect(0, 0, w, h);
  return [c, w, h];
}
function drawGameChart() {
  const cv = document.getElementById("gchart"), s = state.selData;
  if (cv && s && s.series) { const [c, w, h] = preparaCanvas(cv); grafica(c, 0, 0, w, h, lineasDe(s)); }
  drawCmpChart();
}

async function openGame(id) {
  state.sel = id;
  render();
  let s = null, mal = "";
  try { s = await App.Session(id); } catch (e) { mal = errMsg(e); }
  if (state.sel !== id) return; // mientras se leía se ha pulsado otra
  if (mal) toast(mal, true);
  state.selData = s;
  render();
  if (state.verDetalle) { // al pulsar una partida se ve, aunque la lista esté más abajo
    state.verDetalle = false;
    const d = document.querySelector("#games .detalle");
    if (d) d.scrollIntoView({ block: d.getBoundingClientRect().top < 60 ? "start" : "nearest", behavior: "smooth" });
  }
}

views.games = {
  render: renderGames,
  after: drawGameChart,
  enter: async () => {
    await loadSessions();
    loadProfiles().then(render);
    if (!state.comps) loadComps(); // los hercios de la pantalla, para «¿Cuántos FPS quieres?»
    App.Prefetch().then(r => { state.prefetch = r; render(); }).catch(() => { });
    const groups = gameGroups();
    if (!groups.length) return;
    const g = groups.find(x => x.exe === state.gsel) || groups[0];
    state.gsel = g.exe;
    if (!g.list.find(s => s.id === state.sel)) openGame(g.list[0].id);
  },
};

Object.assign(actions, {
  opengame: id => {
    const s = (state.sessions || []).find(x => x.id === id);
    if (s) state.gsel = (s.exe || s.game).toLowerCase();
    state.cmp = null;
    if (state.view !== "games") { state.sel = id; goView("games"); }
    state.verDetalle = true;
    openGame(id);
  },
  opengroup: exe => {
    state.gsel = exe; state.cmp = null;
    const g = gameGroups().find(x => x.exe === exe);
    if (g) openGame(g.list[0].id); else render();
  },
  gofix: id => { state.stutSel = null; state.sub.fix = id; goView("fix"); },
  morerows: exe => { state.rows = { exe, n: (state.rows && state.rows.exe === exe ? state.rows.n : 30) + 30 }; render(); },
  // Los tirones de la partida que se está mirando, aunque no sea de las últimas.
  seestut: id => { state.stutSel = id; state.stutPin = state.selData && state.selData.id === id ? state.selData : null; state.sub.fix = "stutter"; goView("fix"); },
  labunset: async (exe, el) => {
    if (await saveProfile(exe, el.dataset.name, p => { delete p[el.dataset.key]; })) toast("Quitado: la próxima vez el juego se abre sin ese ajuste");
  },
  delgame: async id => {
    if (!await confirmBox("¿Borrar esta partida?", "Se borra del historial. No se puede deshacer.", "Borrar", true)) return;
    try { await App.DeleteSession(id); } catch (e) { toast(errMsg(e), true); }
    state.sel = null; state.selData = null; views.games.enter();
  },
  cleargames: async () => {
    if (!await confirmBox("¿Borrar todas las partidas?", "Se borra todo el historial de partidas. No se puede deshacer.", "Borrar todas", true)) return;
    try { await App.ClearSessions(); } catch (e) { toast(errMsg(e), true); }
    state.sel = null; state.selData = null; loadSessions();
  },
});
