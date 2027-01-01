"use strict";
// ---------- la muestra del overlay ----------
// Se usa en Ajustes (para todos los juegos) y en Juegos (para uno). exe dice de cuál se
// habla: «» son los ajustes de siempre.
const esquinas = { ti: [0, 0], td: [100, 0], bi: [0, 100], bd: [100, 100] };
const ovSitio = o => (o.free ? [o.x || 0, o.y || 0] : esquinas[o.corner] || [0, 0]);

function ovDe(exe) {
  if (!exe) return state.settings.overlay;
  const p = (state.profiles || {})[exe];
  return (p && p.overlay) || state.settings.overlay;
}
function editaOv(exe, mut) {
  if (!exe) return saveSettings(s => mut(s.overlay));
  return saveProfile(exe, nombreJuego(exe), p => { p.overlay = copy(p.overlay); mut(p.overlay); });
}

function ovPreview(exe) {
  const s = state.settings, l = state.live, o = ovDe(exe), gen = s.overlay;
  const g = mainGPU(l) || {};
  const f = l && l.fps && l.fps.presenting ? l.fps : { fps: 144, low1: 101, frameMs: 6.9 };
  const fc = v => v >= 60 ? "var(--ok)" : v >= 30 ? "var(--warn)" : "var(--bad)";
  const rows = [];
  let top = `<span class="f" style="color:${fc(f.fps)}">${n(f.fps)}</span><span class="s">FPS</span>`;
  if (!o.fpsOnly && o.low1) top += `<span class="s">&nbsp; 1 %</span><span class="n" style="color:${fc(f.low1)}">${n(f.low1)}</span>`;
  if (!o.fpsOnly && o.frameMs) top += `<span class="s">&nbsp; ${n(f.frameMs, 1)} ms</span>`;
  rows.push(`<div class="r">${top}</div>`);
  if (!o.fpsOnly) {
    const c = l ? l.cpu : { usage: 41, temp: 66, mhz: 4600 };
    let cpu = "";
    if (o.cpu) cpu += `<span class="n">${n(c.usage)} %</span>`;
    if (o.cpuTemp && c.temp) cpu += `<span class="n">&nbsp;${n(c.temp)}°</span>`;
    if (o.clock && c.mhz) cpu += `<span class="s">&nbsp;${n(c.mhz / 1000, 1)} GHz</span>`;
    if (o.power && c.powerW) cpu += `<span class="s">&nbsp;${n(c.powerW)} W</span>`;
    if (cpu) rows.push(`<div class="r"><span class="l">CPU</span>${cpu}</div>`);
    let gp = "";
    if (o.gpu) gp += `<span class="n">${n(g.usage ?? 97)} %</span>`;
    if (o.gpuTemp && (g.temp || !l)) gp += `<span class="n">&nbsp;${n(g.temp ?? 68)}°</span>`;
    if (o.clock && g.clockMHz) gp += `<span class="s">&nbsp;${n(g.clockMHz)} MHz</span>`;
    if (gp) rows.push(`<div class="r"><span class="l">GPU</span>${gp}</div>`);
    if (o.ram && l) rows.push(`<div class="r"><span class="l">RAM</span><span class="n">${gb(l.mem.used)}</span><span class="s">/ ${gb(l.mem.total, 0)} GB</span></div>`);
    if (o.ping) rows.push(`<div class="r"><span class="l">PING</span><span class="n">23</span><span class="s">ms</span></div>`);
    if (o.vram && g.vram) rows.push(`<div class="r"><span class="l">VRAM</span><span class="n">${gb(g.vramUsed)}</span><span class="s">/ ${gb(g.vram, 0)} GB</span></div>`);
  }
  const k = gen.scale / 100 * 0.82, [x, y] = ovSitio(o);
  // En x % del hueco: el punto x % de la caja cae en el x % de la pantalla.
  const pos = `left:calc(10px + (100% - 20px) * ${x / 100});top:calc(10px + (100% - 20px) * ${y / 100});transform-origin:0 0;transform:scale(${k.toFixed(2)}) translate(-${x}%,-${y}%)`;
  return `<div class="ov-preview ${gen.on ? "" : "quitado"}" data-ovexe="${esc(exe)}"><div class="scene"></div>
    <div class="ovbox" tabindex="0" role="group" aria-label="Sitio del overlay: muévelo con las flechas" style="${pos};opacity:${gen.on ? gen.opacity / 100 : .4}">${rows.join("")}</div>
    ${gen.on ? "" : `<span class="ov-off">Quitado</span>`}</div>`;
}

// ovOpciones: qué enseña y dónde.
function ovOpciones(exe) {
  const o = ovDe(exe), l = state.live;
  const sin = { cpuTemp: l && !l.cpu.temp, power: l && !l.cpu.powerW }; // lo que ahora no hay de dónde leer
  const chip = (k, label) => sin[k]
    ? `<button class="chip" disabled title="Necesita HWiNFO">${label}<small>necesita HWiNFO</small></button>`
    : `<button class="chip ${o[k] ? "on" : ""}" aria-pressed="${!!o[k]}" data-act="ovpon" data-arg="${k}" data-exe="${esc(exe)}">${label}</button>`;
  return `<div class="opt"><div class="t"><b>Qué enseña</b></div>${seg("ovmode", [["full", "Completo"], ["fps", "Solo FPS"]], o.fpsOnly ? "fps" : "full", "Qué enseña el overlay", { exe })}</div>
    ${o.fpsOnly ? "" : `<div class="chips ov-chips">${chip("low1", "1 % bajo")}${chip("frameMs", "Milisegundos")}${chip("cpu", "Uso de CPU")}${chip("cpuTemp", "Temp. CPU")}${chip("gpu", "Uso de gráfica")}${chip("gpuTemp", "Temp. gráfica")}${chip("ram", "RAM")}${chip("vram", "VRAM")}${chip("clock", "Frecuencias")}${chip("power", "Vatios CPU")}${chip("ping", "Ping")}</div>
      ${sin.cpuTemp || sin.power ? `<div class="note">Windows no da la temperatura ni los vatios del procesador. <button class="link" data-act="hwinfo">Cómo activarlos</button></div>` : ""}`}
    <div class="opt"><div class="t"><b>Dónde</b><p>Arrástralo en la muestra o elige una esquina.</p></div>
      <div class="corners">${Object.keys(esquinas).map(c => `<button data-c="${c}" class="${!o.free && o.corner === c ? "on" : ""}" aria-pressed="${!o.free && o.corner === c}" data-act="corner" data-arg="${c}" data-exe="${esc(exe)}" title="${{ ti: "Arriba a la izquierda", td: "Arriba a la derecha", bi: "Abajo a la izquierda", bd: "Abajo a la derecha" }[c]}"></button>`).join("")}</div></div>`;
}

// ponSitio deja la caja en x, y (% del hueco). Cerca de un borde o del centro se pega; en
// una esquina exacta vuelve a ser «esa esquina». corner se apunta siempre: es lo que
// entienden las versiones anteriores.
function ponSitio(o, x, y) {
  const pega = v => { v = Math.max(0, Math.min(100, v)); for (const p of [0, 50, 100]) if (Math.abs(v - p) < 5) return p; return Math.round(v * 10) / 10; };
  o.x = pega(x); o.y = pega(y);
  o.corner = (o.y < 50 ? "t" : "b") + (o.x < 50 ? "i" : "d");
  o.free = !(o.x % 100 === 0 && o.y % 100 === 0);
}

// Arrastrar la caja. Mientras se arrastra solo cambia la muestra; se guarda al soltar.
document.addEventListener("pointerdown", e => {
  const box = e.target.closest && e.target.closest(".ovbox");
  if (!box || e.button) return;
  const pv = box.parentElement, exe = pv.dataset.ovexe, a = pv.getBoundingClientRect(), b = box.getBoundingClientRect();
  const dx = e.clientX - b.left, dy = e.clientY - b.top, hx = a.width - 20 - b.width, hy = a.height - 20 - b.height;
  const antes = copy(ovDe(exe));
  let movida = false;
  e.preventDefault();
  box.focus({ preventScroll: true });
  const mueve = ev => {
    if (!movida && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
    movida = true; saving.hold = true;
    const pct = (v, h, y) => (h > 1 ? v / h * 100 : y);
    ponSitio(ovDe(exe), pct(ev.clientX - dx - a.left - 10, hx, 0), pct(ev.clientY - dy - a.top - 10, hy, 0));
    render();
  };
  const suelta = ev => {
    window.removeEventListener("pointermove", mueve); window.removeEventListener("pointerup", suelta); window.removeEventListener("pointercancel", suelta);
    saving.hold = false;
    if (!movida) return;
    const { x, y } = ovDe(exe);
    Object.assign(ovDe(exe), antes);
    if (ev.type === "pointerup") editaOv(exe, o => ponSitio(o, x, y)); else render();
  };
  window.addEventListener("pointermove", mueve); window.addEventListener("pointerup", suelta); window.addEventListener("pointercancel", suelta);
});
document.addEventListener("keydown", e => {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d || !e.target.classList || !e.target.classList.contains("ovbox")) return;
  e.preventDefault();
  editaOv(e.target.parentElement.dataset.ovexe, o => { const [x, y] = ovSitio(o); ponSitio(o, x + d[0] * 10, y + d[1] * 10); });
});

Object.assign(actions, {
  ovmode: (a, el) => editaOv(el.dataset.exe || "", o => { o.fpsOnly = a === "fps"; }),
  ovpon: (a, el) => editaOv(el.dataset.exe || "", o => { o[a] = !o[a]; }),
  corner: (a, el) => editaOv(el.dataset.exe || "", o => { o.corner = a; o.free = false; }),
});
