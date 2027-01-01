"use strict";
// ---------- ajustes de un juego, objetivo de FPS y «¿Falta un juego?» ----------

function gameSettings(g) {
  const pr = (state.profiles || {})[g.exe] || {};
  const pf = state.prefetch && state.prefetch[g.exe];
  const psw = (key, on, label) => sw("prof", g.exe, on, label, { key, name: g.name });
  const labOn = [];
  if (pr.cores && pr.cores !== "all") labOn.push(["cores", { pcores: "Solo núcleos de rendimiento", nosmt: "Un hilo por núcleo", nocore0: "Lejos del núcleo 0", ccd: "Solo el primer chip" }[pr.cores] || pr.cores]);
  if (pr.priority === "high") labOn.push(["priority", "Prioridad alta"]);
  if (pr.gpuHigh) labOn.push(["gpuHigh", "Prioridad alta en la gráfica"]);
  let pre = ""; // en un NVMe no se notaría: ni se enseña
  if (pf && pf.disk && pf.disk !== "nvme") pre = `<div class="opt"><div class="t"><b>Precarga aprendida</b><p>Está en un ${pf.disk === "hdd" ? "disco duro" : "SSD SATA"}. TurboMON aprende qué lee el juego al cargar y, al abrirlo, se lo adelanta con la prioridad más baja.
      ${pf.learned ? `Aprendido: ${n(pf.learned / GB, 1)} GB en ${n(pf.files)} archivos (${pf.runs} ${pf.runs === 1 ? "vez" : "veces"}).` : pf.learning ? "Aprendiendo ahora…" : "Aún no ha aprendido nada: juega una vez."}
      ${pf.lastWarm ? ` La última vez adelantó ${n(pf.lastWarm.bytes / GB, 1)} GB en ${n(pf.lastWarm.secs)} s.` : ""}</p></div>${psw("prefetch", pr.prefetch, "Precarga aprendida")}</div>`;
  const modo = pr.overlay ? pr.overlay.mode : "";
  return `<div class="card mt" data-key="ajustes"><div class="card-h"><div class="ic">${IC.wrench}</div><h2>Ajustes de este juego</h2><span class="meta">se ponen solos al abrirlo</span></div>
    ${objetivo(g, pr)}
    <div class="opt"><div class="t"><b>Overlay en este juego</b></div>${seg("ovjuego", [["", "Como siempre"], ["mine", "A mi manera"], ["never", "Nunca"]], modo, "Overlay en este juego", { exe: g.exe })}</div>
    ${modo === "mine" && state.settings ? `<div class="ovjuego">${ovPreview(g.exe)}${ovOpciones(g.exe)}</div>` : ""}
    <div class="opt"><div class="t"><b>Ratón encerrado</b><p>El ratón no se escapa a la otra pantalla mientras juegas.</p></div>${psw("lockCursor", pr.lockCursor, "Ratón encerrado")}</div>
    <div class="opt"><div class="t"><b>Ventana sin bordes</b><p>Pon el juego en ventana y TurboMON lo estira a toda la pantalla sin marco.</p></div>${psw("borderless", pr.borderless, "Ventana sin bordes")}</div>
    ${pre}
    ${labOn.length ? `<div class="opt"><div class="t"><b>Del laboratorio</b><p>Ajustes que demostraron mejorar este juego.</p></div><div class="chips">${labOn.map(([k, t]) => `<span class="chip ok">${esc(t)}<button class="link" data-act="labunset" data-arg="${esc(g.exe)}" data-key="${k}" data-name="${esc(g.name)}" title="Quitar «${esc(t)}» de este juego">Quitar</button></span>`).join("")}</div></div>` : ""}
    <div class="opt"><div class="t"></div><button class="link" data-act="nogame" data-arg="${esc(g.exe)}">Esto no es un juego</button></div></div>`;
}

// ---------- ¿qué toco para llegar a…? ----------
const hzPantalla = () => { const m = (state.comps && state.comps.monitors) || [], p = m.find(x => x.primary) || m[0]; return p ? p.hz : 0; };

function objetivo(g, pr) {
  const hz = hzPantalla(), meta = pr.goal === -1 ? hz : pr.goal || 0;
  const op = [["60", "60"], ["120", "120"]];
  if (hz && ![60, 120].includes(hz) || pr.goal === -1) op.push(["-1", `${hz || "—"}, los de mi pantalla`]);
  return `<div class="opt"><div class="t"><b>¿Cuántos FPS quieres?</b>${meta ? "" : "<p>Te digo qué tocar para llegar.</p>"}</div>${seg("goal", op, String(pr.goal || ""), "FPS que quieres", { exe: g.exe })}</div>
    ${meta ? consejos(g.list[0], meta, hz) : ""}`;
}

function consejos(s, meta, hz) {
  const falta = meta - s.fpsAvg;
  const cola = hz && meta > hz + 1 ? ` Tu pantalla es de ${hz} Hz: no enseña más de ${hz} por segundo.` : "";
  if (falta <= meta * 0.03) {
    const justo = s.low1 < meta * 0.7;
    return `<div class="allgood">${IC.ok}<div><b>Llegas: ${n(s.fpsAvg)} de media en la última partida.</b>${justo ? ` A ratos baja a ${n(s.low1)}: si te molesta, baja un punto las sombras o pon el límite del juego en ${meta}.` : ""}${cola}</div></div>`;
  }
  const xmp = state.report && state.report.results.some(x => x.id === "ram_xmp" && x.status === "bad");
  const vram = s.vramTotal && s.vram.avg >= s.vramTotal * 0.95;
  const t = [];
  if (s.limit === "cap") {
    t.push(`Hay un límite puesto en ${s.cap} FPS. Quita la sincronización vertical y mira si el juego o la app de la gráfica tienen un tope puesto.`);
    t.push("Cuando lo quites, juega otra partida: entonces se verá qué limita de verdad.");
  } else if (s.limit === "cpu") {
    t.push("Limita el procesador: baja lo que le da trabajo a él (gente y coches por la calle, distancia a la que se ven las cosas, físicas).");
    t.push("Cierra lo que tengas de fondo, sobre todo el navegador.");
    if (xmp) t.push("Tu RAM no va a su velocidad: en Revisión tienes cómo activarla, y aquí se nota.");
    t.push("Bajar la resolución o las texturas aquí casi no ayuda.");
  } else if (s.limit === "gpu") {
    if (vram) t.push("La memoria de la gráfica va llena: baja las texturas un punto.");
    t.push("Activa DLSS, FSR o XeSS en «Calidad», si el juego lo tiene: es lo que más sube con menos diferencia a la vista.");
    t.push("Baja sombras, reflejos y niebla. Si tiene trazado de rayos, quítalo.");
    if (!vram) t.push("Si aún falta, baja la resolución un punto.");
  } else {
    t.push("Ni la gráfica ni el procesador van al máximo: mira si el juego tiene un límite de FPS o la sincronización vertical puesta.");
    t.push("Prueba a cerrar lo que tengas de fondo.");
  }
  return `<div class="verdict">${IC.fps}<div><b>Te faltan ${n(falta)} FPS</b> (la última partida fue a ${n(s.fpsAvg)}).${cola}<ol>${t.slice(0, 3).map(x => `<li>${esc(x)}</li>`).join("")}</ol>
    <p class="note">Son consejos generales: cada juego llama a esto de una manera.</p></div></div>`;
}

// ---------- ¿falta un juego? ----------
async function faltaUnJuego() {
  let ab = [];
  try { ab = await App.OpenPrograms(); await loadProfiles(); } catch (e) { return toast(errMsg(e), true); }
  const pr = state.profiles || {};
  const yo = Object.entries(pr).filter(([, p]) => p.kind === "game").map(([exe, p]) => ({ exe, name: p.name || exe }));
  const no = Object.entries(pr).filter(([, p]) => p.kind === "no").map(([exe, p]) => ({ exe, name: p.name || exe }));
  ab = ab.filter(x => !pr[x.exe] || !pr[x.exe].kind);
  const fila = (x, q, t) => `<div class="row-item"><div class="ri-t"><b>${esc(x.name)}</b><span>${esc(x.exe)}</span></div>${x.game ? `<span class="chip ok">ya cuenta</span>` : `<button class="btn sm ghost" data-r="${q}:${esc(x.exe)}" aria-label="${t}: ${esc(x.name)}">${t}</button>`}</div>`;
  $("#modal-card").innerHTML = `<h2>¿Falta un juego?</h2><p>Ábrelo y elígelo aquí: desde entonces TurboMON lo cuenta como juego.</p>
    <div class="rows abiertos">${ab.length ? ab.map(x => fila(x, "game", "Es un juego")).join("") : `<div class="empty">No hay ningún otro programa abierto. Abre el juego y vuelve a entrar aquí.</div>`}
    ${yo.length ? `<div class="lab-hh">Los que has añadido</div>${yo.map(x => fila(x, "", "Quitar")).join("")}` : ""}
    ${no.length ? `<div class="lab-hh">Los que has dicho que no son juegos</div>${no.map(x => fila(x, "", "Volver a contarlo")).join("")}` : ""}</div>
    <div class="btns"><button class="btn ghost" data-r="0" data-first>Cerrar</button></div>`;
  openModal(async b => {
    const i = b.indexOf(":");
    if (i < 0) return;
    const kind = b.slice(0, i), exe = b.slice(i + 1), x = [...ab, ...yo, ...no].find(y => y.exe === exe);
    if (await saveProfile(exe, x.name, p => { if (kind) p.kind = kind; else delete p.kind; })) toast(kind ? `${x.name} ya cuenta como juego: saldrá aquí cuando juegues` : `${x.name}: ahora lo decide TurboMON`);
    loadSessions();
  });
}

Object.assign(actions, {
  goal: (a, el) => saveProfile(el.dataset.exe, nombreJuego(el.dataset.exe), p => { if (p.goal === +a) delete p.goal; else p.goal = +a; }),
  ovjuego: (a, el) => saveProfile(el.dataset.exe, nombreJuego(el.dataset.exe), p => { if (a) p.overlay = Object.assign(copy(state.settings.overlay), p.overlay, { mode: a }); else delete p.overlay; }),
  addgame: () => faltaUnJuego(),
  nogame: async exe => {
    const name = nombreJuego(exe);
    if (!await confirmBox(`¿${name} no es un juego?`, "TurboMON deja de apuntarlo y esconde sus partidas. No se borran: si te equivocas, está en «¿Falta un juego?».", "No es un juego")) return;
    if (!await saveProfile(exe, name, p => { p.kind = "no"; })) return;
    toast(`${name} ya no cuenta como juego`);
    state.sel = null; state.selData = null; state.gsel = "";
    views.games.enter();
  },
});
