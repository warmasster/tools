"use strict";
// ---------- ajustes ----------
const cogidoTxt = `<span class="hot">Lo está usando otro programa y no funciona: pulsa sobre él y elige otro.</span>`;

function renderSettings() {
  const s = state.settings, l = state.live;
  if (!s) return `<div class="empty">Cargando…</div>`;
  const o = s.overlay;
  const a = l ? l.agent : null, off = fpsOff(l);
  const warnChip = (k, label) => `<button class="chip ${s[k] ? "on" : ""}" aria-pressed="${!!s[k]}" data-act="flag" data-arg="${k}">${label}</button>`;
  return `<div class="head"><div><h1>Ajustes</h1><p class="sub">Los cambios se guardan y se aplican al momento.</p></div></div>
    <div class="grid g2">
      <div class="card"><div class="card-h"><div class="ic">${IC.fps}</div><h2>Overlay</h2>${sw("overlay", "", o.on, "Overlay en el juego")}</div>
        ${ovPreview("")}
        ${ovOpciones("")}
        <div class="opt"><div class="t"><b>Tamaño</b></div><div class="range"><input type="range" aria-label="Tamaño del overlay" min="75" max="200" step="5" value="${o.scale}" data-range="scale"><span>${o.scale} %</span></div></div>
        <div class="opt"><div class="t"><b>Opacidad</b></div><div class="range"><input type="range" aria-label="Opacidad del overlay" min="40" max="100" step="2" value="${o.opacity}" data-range="opacity"><span>${o.opacity} %</span></div></div>
        <div class="opt"><div class="t"><b>Solo con un juego delante</b><p>Se esconde en el escritorio, el navegador…</p></div>${sw("ovflag", "gameOnly", o.gameOnly, "Overlay solo con un juego delante")}</div>
        <div class="opt"><div class="t"><b>Avisarme en el juego</b><p>Una línea durante unos segundos si algo lo está frenando, una vez por partida. Sale aunque el overlay esté quitado.</p></div>${sw("flag", "warn", s.warn, "Avisarme en el juego")}</div>
        ${s.warn ? `<div class="chips ov-chips">${warnChip("warnVram", "Memoria de la gráfica llena")}${warnChip("warnTemp", "Gráfica muy caliente")}${warnChip("warnCpu", "Procesador frenado")}${warnChip("warnDisk", "Otro programa con el disco")}</div>` : ""}
        <div class="opt"><div class="t"><b>Atajo para ponerlo y quitarlo</b><p>${o.hotkey && atajoCogido("combo") ? cogidoTxt : "Pulsa sobre él para cambiarlo."}</p></div>${o.hotkey ? atajoBtn("combo") : ""}${sw("ovflag", "hotkey", o.hotkey, "Atajo para poner y quitar el overlay")}</div>
        <div class="opt"><div class="t"><b>Atajo para «Solo FPS» o «Completo»</b>${o.modeCombo && atajoCogido("modeCombo") ? `<p>${cogidoTxt}</p>` : ""}</div>${atajoBtn("modeCombo")}${o.modeCombo ? `<button class="link" data-act="atajoquita">Quitar</button>` : ""}</div>
        <div class="note">El overlay se ve encima de los juegos en <b>ventana</b> o <b>pantalla completa sin bordes</b>. En «pantalla completa exclusiva» Windows no deja poner nada encima: cámbialo en las opciones gráficas del juego (casi todos lo tienen). No se mete en el juego, así que no da problemas con los antitrampas.</div>
      </div>
      <div class="pila">
        <div class="card"><div class="card-h"><div class="ic">${IC.shield}</div><h2>Medida de FPS</h2></div>
          ${off && off.act !== "enablefps" ? `<p class="sub" style="margin:0 0 12px"><b>${off.title}</b> ${esc(off.text)}</p>${fpsBtn(off, "btn amber")}` : a && a.elevated ? `<div class="allgood">${IC.ok}<div><b>Activada.</b> TurboMON tiene permiso para ver los fotogramas (sin preguntarte cada vez).</div></div>
            <div class="note"><button class="link" data-act="dropfps" ${state.busy.dropfps ? "disabled" : ""}>Quitar el permiso</button></div>`
            : `<p class="sub" style="margin:0 0 12px">Para medir los FPS, Windows exige permiso de administrador (es lo mismo que necesitan MSI Afterburner o PresentMon). Se pide <b>una vez</b> y TurboMON se reinicia un momento.</p><button class="btn amber" data-act="enablefps">${IC.shield}Activar FPS</button>`}</div>
        <div class="card"><div class="card-h"><div class="ic">${IC.game}</div><h2>Partidas</h2>${sw("flag", "sessions", s.sessions, "Apuntar las partidas")}</div>
          <p class="sub" style="margin:0 0 10px">Apuntar cada partida (FPS, CPU, gráfica, temperaturas). Ocupa unos 3-15 KB por partida.</p>
          ${s.sessions ? `<div class="opt"><div class="t"><b>Avisarme al acabar</b><p>Un resumen al cerrar el juego. Al pulsarlo se abre esa partida.</p></div></div>
            ${seg("resumen", [["no", "Nunca"], ["mal", "Si algo ha ido mal"], ["siempre", "Siempre"]], s.summary, "Avisarme al acabar")}
            <div class="opt mt-s"><div class="t"><b>Medir un tramo con una tecla</b><p>${s.segments && atajoCogido("segCombo") ? cogidoTxt : "Púlsala al empezar una carrera o un combate y otra vez al acabar: sale el resultado y se guarda en la partida."}</p></div>${s.segments ? atajoBtn("segCombo") : ""}${sw("flag", "segments", s.segments, "Medir un tramo con una tecla")}</div>` : ""}
          <dl class="kv mt-s"><dt>Guardadas</dt><dd>${state.sessions ? state.sessions.length : "—"}</dd><dt>Espacio</dt><dd>${a ? size(a.histBytes) : "—"}</dd></dl>
          <div style="margin-top:12px"><button class="btn sm danger" data-act="cleargames">${IC.trash}Borrar todas las partidas</button></div></div>
        <div class="card"><div class="card-h"><div class="ic">${IC.info}</div><h2>TurboMON</h2></div>
          <div class="opt"><div class="t"><b>Arrancar con Windows</b><p>Se queda junto a la flechita de la barra de tareas. Si no, solo funciona cuando lo abras tú.</p></div>${sw("boot", "", state.boot, "Arrancar TurboMON con Windows")}</div>
          <dl class="kv mt-s"><dt>Versión</dt><dd>${a ? esc(a.version) : "—"}</dd><dt>Lo que gasta en segundo plano</dt><dd>${a ? `${n(a.cpu, 2)} % CPU · ${n(a.memMB)} MB` : "—"}</dd>
          <dt>Abierto desde hace</dt><dd>${a ? dur(a.startedAgo) : "—"}</dd></dl>
          <div class="note">Sin nada mirando (ni overlay, ni esta ventana, ni un juego), solo lee procesador y memoria cada 5 s. Al cerrar esta ventana, ella deja de gastar del todo.</div>
          <div style="margin-top:12px"><button class="btn sm ghost" data-act="quitall">Cerrar TurboMON del todo</button></div></div>
      </div>
    </div>`;
}

async function loadBoot() {
  try { state.boot = await App.Startup(); render(); } catch (e) { }
}

views.settings = { render: renderSettings, enter: () => { loadSessions(); loadBoot(); } };

Object.assign(actions, {
  resumen: a => saveSettings(s => { s.summary = a; }),
  boot: async () => {
    if (state.busy.boot) return;
    const on = !state.boot;
    state.busy.boot = true; state.boot = on; render();
    try { await App.SetStartup(on); toast(on ? "TurboMON arrancará con Windows" : "TurboMON ya no arranca con Windows"); } catch (e) { toast(errMsg(e), true); }
    delete state.busy.boot;
    await loadBoot();
  },
  dropfps: async () => {
    const ses = state.live && state.live.session;
    if (!await confirmBox("¿Quitar el permiso de los FPS?", `TurboMON deja de medir los FPS y de apuntar partidas, y se reinicia un momento.${ses ? ` La partida de ${ses.game} se guarda hasta aquí.` : ""} Lo demás sigue igual, y puedes volver a darlo cuando quieras.`, "Quitar el permiso", true)) return;
    state.busy.dropfps = true; render();
    try { await App.DropFPS(); toast("Permiso quitado"); } catch (e) { toast(errMsg(e), true); }
    delete state.busy.dropfps; render();
  },
});
