"use strict";
// ---------- atajos de teclado ----------
// Se pulsa el atajo y se teclea el nuevo. Mientras tanto TurboMON suelta los suyos, para
// que Windows no se los quede.
const atajosQue = {
  combo: { get: s => s.overlay.combo, set: (s, v) => { s.overlay.combo = v; s.overlay.hotkey = true; }, que: "poner y quitar el overlay", busy: "hotkeyBusy" },
  modeCombo: { get: s => s.overlay.modeCombo, set: (s, v) => { s.overlay.modeCombo = v; }, que: "pasar de «Solo FPS» a «Completo»", busy: "modeBusy" },
  segCombo: { get: s => s.segCombo, set: (s, v) => { s.segCombo = v; }, que: "medir un tramo", busy: "segBusy" },
};

function atajoBtn(k) {
  const v = atajosQue[k].get(state.settings), on = state.tecleando === k;
  return `<button class="kbd kbd-btn ${on ? "on" : ""}" data-act="atajo" data-arg="${k}" aria-label="Atajo para ${atajosQue[k].que}: ${esc(v || "ninguno")}. Pulsa para cambiarlo">${on ? "Teclea el atajo…" : esc(v || "Elegir")}</button>`;
}
const atajoCogido = k => !!(state.live && state.live.agent[atajosQue[k].busy]);

// nombreTecla: cómo se llama esa tecla en un atajo («» si no vale).
function nombreTecla(e) {
  const k = e.keyCode;
  if (k >= 65 && k <= 90 || k >= 48 && k <= 57) return String.fromCharCode(k);
  if (k >= 112 && k <= 135) return "F" + (k - 111);
  if (k >= 96 && k <= 105) return "Num " + (k - 96);
  return { 45: "Insert", 46: "Supr", 36: "Inicio", 35: "Fin", 33: "RePág", 34: "AvPág", 19: "Pausa", 145: "Bloq Despl" }[k] || "";
}

function finTeclear() {
  if (!state.tecleando) return;
  state.tecleando = "";
  clearInterval(finTeclear.t);
  App.PauseHotkeys(false).catch(() => { });
  render();
}

window.addEventListener("keydown", async e => {
  const que = state.tecleando;
  if (!que) return;
  if (e.key === "Tab") return finTeclear();
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.key === "Escape") return finTeclear();
  if (["Control", "Alt", "AltGraph", "Shift", "Meta"].includes(e.key) || e.repeat) return;
  const t = nombreTecla(e);
  if (!t) return toast("Esa tecla no se puede usar en un atajo", true);
  const combo = (e.ctrlKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Mayús+" : "") + t;
  const otro = Object.keys(atajosQue).find(k => k !== que && atajosQue[k].get(state.settings) === combo);
  if (otro) return toast(`${combo} ya lo usas para ${atajosQue[otro].que}`, true);
  try {
    const v = await App.CheckCombo(combo);
    if (state.tecleando !== que) return;
    finTeclear();
    if (await saveSettings(s => atajosQue[que].set(s, v))) toast(`Atajo cambiado: ${v}`);
  } catch (err) { const m = errMsg(err); toast(m.charAt(0).toUpperCase() + m.slice(1), true); }
}, true);
document.addEventListener("pointerdown", e => { if (state.tecleando && !e.target.closest(".kbd-btn")) finTeclear(); });
window.addEventListener("blur", finTeclear);

Object.assign(actions, {
  atajo: k => {
    if (state.tecleando === k) return finTeclear();
    state.tecleando = k;
    const pausa = () => App.PauseHotkeys(true).catch(() => { });
    clearInterval(finTeclear.t);
    finTeclear.t = setInterval(pausa, 10000); // TurboMON los recupera solo a los 15 s, por si esta ventana se cerrara
    pausa();
    render();
  },
  atajoquita: () => saveSettings(s => { s.overlay.modeCombo = ""; }),
});
