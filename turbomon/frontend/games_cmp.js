"use strict";
// ---------- comparar dos partidas ----------
// Se marcan dos filas (partidas o tramos). A es siempre la más antigua: lo que se quiere
// saber es si lo último va mejor.

const cmpCorta = k => { const i = k.lastIndexOf("#"); return i < 0 ? [k, 0] : [k.slice(0, i), +k.slice(i + 1)]; };
function cmpInicio(k) {
  const [id, t] = cmpCorta(k), s = (state.sessions || []).find(x => x.id === id);
  if (!s) return 0;
  const x = t && (s.segments || []).find(y => y.n === t);
  return s.start + (x ? x.at : 0) + t / 1000;
}
const cmpOrden = cmp => cmp.picks.slice().sort((a, b) => cmpInicio(a) - cmpInicio(b));

// cmpDato junta lo que se compara de una partida o de un tramo («null» si ya no está).
function cmpDato(k) {
  const [id, t] = cmpCorta(k), s = (state.sessions || []).find(x => x.id === id);
  if (!s) return null;
  const full = state.cmpData && state.cmpData[id], ser = full && full.series, sinSerie = !!full && !ser;
  if (t) {
    const x = (s.segments || []).find(y => y.n === t);
    if (!x) return null;
    const de = ser ? Math.floor(x.at / ser.step) : 0;
    return { sinSerie, nombre: `Tramo ${t}, ${when(s.start)}`, nota: s.note, secs: x.secs, fps: x.fpsAvg, low1: x.low1, tir: x.hitches / Math.max(1, x.secs) * 60, hayTir: true,
      gpu: x.gpu, cpu: x.cpu, gpuT: x.gpuTemp, cpuT: x.cpuTemp, limit: "", serie: ser && { step: ser.step, v: (ser.fps || []).slice(de, de + Math.ceil(x.secs / ser.step) + 1) } };
  }
  const st = s.stutter;
  return { sinSerie, nombre: when(s.start), nota: s.note, secs: s.secs, fps: s.fpsAvg, low1: s.low1, tir: st ? st.perMin : 0, hayTir: !!(st && st.secs >= 60),
    gpu: s.gpu.avg, cpu: s.cpu.avg, gpuT: s.gpuTemp.avg, cpuT: s.cpuTemp.avg, limit: s.limit, cap: s.cap, drv: s.gpuDriver, serie: ser && { step: ser.step, v: ser.fps || [] } };
}

// cmpFrase dice en una frase cuál va mejor.
function cmpFrase(a, b) {
  const dif = (x, y) => (x ? (y / x - 1) * 100 : 0);
  const f = dif(a.fps, b.fps), l = dif(a.low1, b.low1);
  let tir = "";
  if (a.hayTir && b.hayTir && Math.abs(a.tir - b.tir) >= 0.4) { // con menos no se nota, por mucho que sea «el triple»
    const r = b.tir / Math.max(a.tir, 0.05);
    tir = r <= 0.35 ? "muchos menos tirones" : r <= 0.6 ? "la mitad de tirones" : r >= 2.8 ? "muchos más tirones" : r >= 1.7 ? "el doble de tirones" : "";
  }
  const menos = /menos|mitad/.test(tir);
  if (a.limit === "cap" && b.limit === "cap" && Math.abs(f) < 3) return `Las dos van clavadas en ${n(b.cap || b.fps)} FPS por un límite: así no se ve cuál va mejor${tir ? `, aunque la B tiene ${tir}` : ""}.`;
  const tope = f <= -3 && b.limit === "cap" ? ["B", b] : f >= 3 && a.limit === "cap" ? ["A", a] : null;
  if (tope) return `La ${tope[0]} va clavada en ${n(tope[1].cap || tope[1].fps)} FPS por un límite: así no se ve cuál va mejor.`;
  if (Math.abs(f) >= 3) {
    const mejor = f > 0;
    return `La B va un ${n(Math.abs(f))} % ${mejor ? "mejor" : "peor"}${tir ? `${mejor === menos ? " y con" : ", pero con"} ${tir}` : ""}.`;
  }
  if (tir) return `Van casi a los mismos FPS, pero la B tiene ${tir}.`;
  if (Math.abs(l) >= 8) return `Van casi a los mismos FPS, pero la B es ${l > 0 ? "más" : "menos"} estable: su 1 % bajo es un ${n(Math.abs(l))} % ${l > 0 ? "mejor" : "peor"}.`;
  return "Van prácticamente igual: la diferencia es tan pequeña que no se nota.";
}

function comparacion(g, cmp) {
  if (cmp.picks.length < 2) return "";
  const [a, b] = cmpOrden(cmp).map(cmpDato);
  if (!a || !b) return "";
  const largo = Math.max(a.secs, b.secs) / Math.max(1, Math.min(a.secs, b.secs));
  const fila = (t, x, y, d, u, bueno) => {
    if (!x && !y) return "";
    const p = bueno && x ? (y / x - 1) * 100 : 0, v = z => (z ? n(z, d) + u : "—"); // no siempre se sabe todo de una partida vieja
    return `<tr><th scope="row">${t}</th><td>${v(x)}</td><td>${v(y)}</td><td>${!bueno || !x || !y ? "" : Math.abs(p) < 2 ? "igual" : `<span class="delta ${p * bueno > 0 ? "up" : "down"}">${p > 0 ? "+" : "−"}${n(Math.abs(p))} %</span>`}</td></tr>`;
  };
  const cab = (l, x) => `<th scope="col"><i class="marca on">${l}</i>${esc(x.nombre)}<small>${durTramo(x.secs)}${x.nota ? " · " + esc(x.nota) : ""}</small></th>`;
  return `<div class="card mt detalle" data-key="cmp"><div class="card-h"><div class="ic">${IC.vs}</div><h2>${esc(cmpFrase(a, b))}</h2></div>
    ${largo >= 2 ? `<div class="verdict warnv">${IC.warn}<div>Una dura ${durTramo(Math.min(a.secs, b.secs))} y la otra ${durTramo(Math.max(a.secs, b.secs))}: puede que sean zonas distintas del juego, y eso engaña. Para estar seguro, repite el mismo sitio.</div></div>` : ""}
    <table class="cmp"><thead><tr><td></td>${cab("A", a)}${cab("B", b)}<td></td></tr></thead><tbody>
      ${fila("FPS de media", a.fps, b.fps, 0, "", 1)}${fila("1 % bajo", a.low1, b.low1, 0, "", 1)}
      ${a.hayTir && b.hayTir ? `<tr><th scope="row">Tirones por minuto</th><td>${n(a.tir, 1)}</td><td>${n(b.tir, 1)}</td><td>${Math.abs(a.tir - b.tir) < 0.2 ? "igual" : `<span class="delta ${b.tir < a.tir ? "up" : "down"}">${b.tir < a.tir ? "menos" : "más"}</span>`}</td></tr>` : ""}
      ${fila("Gráfica", a.gpu, b.gpu, 0, " %", 0)}${fila("Procesador", a.cpu, b.cpu, 0, " %", 0)}
      ${fila("Temperatura de la gráfica", a.gpuT, b.gpuT, 0, "°", 0)}${fila("Temperatura del procesador", a.cpuT, b.cpuT, 0, "°", 0)}
      ${a.drv && b.drv && a.drv !== b.drv ? `<tr><th scope="row">Driver de la gráfica</th><td>${esc(a.drv)}</td><td>${esc(b.drv)}</td><td></td></tr>` : ""}</tbody></table>
    ${a.sinSerie || b.sinSerie ? `<p class="note">Las gráficas se guardan 90 días: ${a.sinSerie && b.sinSerie ? "de estas dos" : `de la ${a.sinSerie ? "A" : "B"}`} queda el resumen.</p>` : `<div class="gchart"><canvas id="cchart"></canvas></div>
    <div class="legend"><span><i class="raya guiones"></i>FPS de la A</span><span><i class="raya"></i>FPS de la B</span></div>`}</div>`;
}

function drawCmpChart() {
  const cv = document.getElementById("cchart");
  if (!cv || !state.cmp || state.cmp.picks.length < 2) return;
  const [a, b] = cmpOrden(state.cmp).map(cmpDato);
  if (!a || !b || !a.serie || !b.serie) return;
  const [c, w, h] = preparaCanvas(cv);
  grafica(c, 0, 0, w, h, [{ v: a.serie.v, step: a.serie.step, color: tinta("--muted"), w: 1.6, guiones: [5, 4] }, { v: b.serie.v, step: b.serie.step, color: tinta("--txt"), w: 2 }]);
}

// cmpCarga lee las gráficas de las dos (la lista no las trae).
async function cmpCarga() {
  const cmp = state.cmp;
  state.cmpData = state.cmpData || {};
  for (const k of cmp.picks) {
    const id = cmpCorta(k)[0];
    if (!state.cmpData[id]) try { state.cmpData[id] = await App.Session(id); } catch (e) { toast(errMsg(e), true); }
  }
  if (state.cmp !== cmp) return;
  render();
  const d = document.querySelector("#games .detalle");
  if (d && cmp.picks.length === 2) d.scrollIntoView({ block: d.getBoundingClientRect().top < 60 ? "start" : "nearest", behavior: "smooth" });
}

Object.assign(actions, {
  cmpon: exe => {
    state.cmp = { exe, picks: state.sel ? [state.sel] : [] };
    render(); cmpCarga();
    const l = document.querySelector('#games [data-key="lista"]'); // el detalle se ha quitado de encima: que no se pierda
    if (l) l.scrollIntoView({ block: "center" });
  },
  cmpoff: () => { state.cmp = null; render(); },
  cmppick: k => {
    const p = state.cmp.picks.filter(x => x !== k);
    if (p.length === state.cmp.picks.length) p.push(k);
    state.cmp = { exe: state.cmp.exe, picks: p.slice(-2) };
    render(); cmpCarga();
  },
  cmptramos: id => {
    const s = state.sessions.find(x => x.id === id);
    state.cmp = { exe: (s.exe || s.game).toLowerCase(), picks: s.segments.slice(-2).map(x => id + "#" + x.n) };
    render(); cmpCarga();
  },
});

// ---------- la nota de cada partida ----------
document.addEventListener("change", async e => {
  const id = e.target.dataset && e.target.dataset.nota;
  if (!id) return;
  const nota = e.target.value;
  try {
    const r = await App.NoteSession(id, nota);
    for (const s of [(state.sessions || []).find(x => x.id === id), state.selData, state.cmpData && state.cmpData[id]]) if (s && s.id === id) s.note = r.note || "";
    toast(r.note ? "Nota guardada" : "Nota quitada");
  } catch (err) {
    toast(errMsg(err), true);
  }
  render();
});
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.nota) e.target.blur(); });

// ---------- compartir ----------
function compartirMenu(s) {
  const it = (act, t, p) => `<button role="menuitem" data-act="${act}" data-arg="${esc(s.id)}"><b>${t}</b><span>${p}</span></button>`;
  return `<div class="menu-w"><button class="btn sm ghost" data-act="menu" data-arg="share" aria-haspopup="menu" aria-expanded="${state.menu === "share"}">${IC.share}Compartir</button>
    ${state.menu === "share" ? `<div class="menu" role="menu">${it("shcopy", "Copiar imagen", "Para pegarla en un chat")}${it("shsave", "Guardar imagen", "Un PNG con el resumen y la gráfica")}${it("shdata", "Guardar datos", "Para abrirlos en una hoja de cálculo")}</div>` : ""}</div>`;
}

// tarjeta dibuja la partida en una imagen. Solo lleva el juego, la fecha, la nota, las cifras y qué procesador y gráfica son.
async function tarjeta(s) {
  if (document.fonts) await document.fonts.ready;
  const cv = document.createElement("canvas"), W = 1200, H = s.series ? 630 : 336, M = 56; // sin gráfica, sin hueco
  cv.width = W; cv.height = H;
  const c = cv.getContext("2d");
  const escribe = (t, x, y, px, peso, color, ancho) => {
    c.font = `${peso} ${px}px Hanken, Segoe UI`; c.fillStyle = color;
    if (ancho && c.measureText(t).width > ancho) { while (t.length > 1 && c.measureText(t + "…").width > ancho) t = t.slice(0, -1); t = t.trimEnd() + "…"; }
    c.fillText(t, x, y);
    return c.measureText(t).width;
  };
  c.fillStyle = tinta("--bg"); c.fillRect(0, 0, W, H);
  escribe(s.game, M, 92, 46, 700, tinta("--txt"), W - 2 * M - 180);
  escribe([new Date(s.start * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }), dur(s.secs), s.note].filter(Boolean).join(" · "), M, 130, 22, 500, tinta("--muted"), W - 2 * M);
  c.textAlign = "right"; escribe("TurboMON", W - M, 86, 22, 700, tinta("--dim")); c.textAlign = "left";
  const cifras = [[n(s.fpsAvg), "FPS de media"], [n(s.low1), "1 % bajo"], [n(s.gpu.avg) + " %", "gráfica"], [n(s.cpu.avg) + " %", "procesador"]];
  if (s.gpuTemp.max) cifras.push([n(s.gpuTemp.max) + "°", "gráfica, máximo"]);
  cifras.forEach(([v, t], i) => { const x = M + i * (W - 2 * M) / cifras.length; escribe(v, x, 212, 50, 700, tinta("--txt")); escribe(t, x, 242, 19, 500, tinta("--muted")); });
  if (s.series) grafica(c, M, 276, W - 2 * M, 270, lineasDe(s), 16);
  let x = M;
  for (const [col, t] of !s.series ? [] : [[tinta("--txt"), "FPS"], [tinta("--dim", .75), "Gráfica %"], [tinta("--warn", .55), "Procesador %"]]) { c.fillStyle = col; c.fillRect(x, 574, 16, 16); x += 26 + escribe(t, x + 24, 588, 18, 500, tinta("--muted")) + 28; }
  const cpu = shortCPU(state.live && state.live.cpu.name);
  c.textAlign = "right"; escribe([cpu, shortGPU(s.gpuName)].filter(Boolean).join(" · "), W - M, H - 42, 18, 500, tinta("--dim"), W - M - x - 20);
  return cv.toDataURL("image/png");
}

async function comparte(id, f) {
  state.menu = ""; render();
  const s = state.selData;
  if (!s || s.id !== id) return toast("Esa partida todavía se está leyendo. Prueba otra vez en un segundo", true);
  try { const t = await f(s); if (t) toast(t); } catch (e) { const m = errMsg(e); toast(m.charAt(0).toUpperCase() + m.slice(1), true); }
}
Object.assign(actions, {
  shcopy: id => comparte(id, async s => { await App.CopyImage(await tarjeta(s)); return "Imagen copiada: pégala donde quieras"; }),
  shsave: id => comparte(id, async s => { const f = await App.SaveImage(id, await tarjeta(s)); return f && `Guardada: ${f}`; }),
  shdata: id => comparte(id, async () => { const f = await App.SaveData(id); return f && `Guardados: ${f}`; }),
});
