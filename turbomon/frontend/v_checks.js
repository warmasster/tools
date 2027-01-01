"use strict";
// ---------- revisión ----------
function renderChecks() {
  const r = state.report;
  if (!r) return `<div class="empty">Revisando tu PC…</div>`;
  const [t, p] = scoreText(r);
  const groups = {};
  r.results.forEach(x => (groups[x.group] = groups[x.group] || []).push(x));
  const stTxt = { ok: "Bien", warn: "Mejorable", bad: "Mal", info: "Info" };
  const html = Object.keys(groups).map(g => `<div class="group"><h3>${esc(g)}</h3>${groups[g].map(x => {
    const open = state.open.has(x.id);
    const a = (state.arreglos || []).find(y => y.check === x.id);
    return `<div class="chk ${x.status} ${open ? "open" : ""}" data-key="${esc(x.id)}">
      <button class="chk-row" data-act="toggle" data-arg="${esc(x.id)}" aria-expanded="${open}"><span class="dot ${x.status}"></span><div class="t"><b>${esc(x.title)}</b></div>
        <span class="val">${esc(x.value)}</span><span class="pill-st ${x.status}">${stTxt[x.status]}</span><span class="chev">${IC.chev}</span></button>
      <div class="chk-body"><p>${esc(x.detail)}</p>${x.howTo && x.howTo.length ? `<ol>${x.howTo.map(h => `<li>${esc(h)}</li>`).join("")}</ol>` : ""}
        ${x.fix ? `<button class="btn sm primary" data-act="fix" data-arg="${esc(x.fix)}" ${state.busy[x.fix] ? "disabled" : ""}>${IC.wrench}${esc(x.fixLabel || "Arreglar")}</button>` : ""}
        ${a ? `<div class="arreglado">${IC.undo}<span>Arreglado ${dia(a.at)}: ${esc(a.text)}.${arregloNota(a)}</span>${deshacerHTML(a)}</div>` : ""}</div>
    </div>`;
  }).join("")}</div>`).join("");
  const l = state.arreglos || [];
  return `<div class="check-head">${ring(r.score, 104)}<div class="grow"><h1>${esc(t)}</h1><p class="sub">${esc(p)} Revisado ${when(r.time)}.</p></div>
      <button class="btn ghost" data-act="recheck" ${state.checking ? "disabled" : ""}>${IC.refresh}Revisar otra vez</button></div>
    ${l.length ? `<div class="mb">${fold("arreglos", "Lo que ha cambiado TurboMON", `${l.length} ${l.length === 1 ? "cosa" : "cosas"}`, () => `<p class="sub">Así estaba tu Windows antes de cada arreglo. Puedes volver atrás cuando quieras.</p>
      ${l.map(a => `<div class="opt" data-key="${esc(a.id)}"><div class="t"><b>${esc(a.title)}</b><p>${esc(a.text)} · ${when(a.at)}.${arregloNota(a)}</p></div>${deshacerHTML(a)}</div>`).join("")}`)}</div>` : ""}
    <div class="groups">${html}</div>`;
}

const arregloNota = a => a.state === "cambiado" ? ` Después alguien lo ha cambiado (ahora: ${esc(a.now)}).` : a.state === "nosabe" ? ` Ahora no se puede deshacer: ${esc(a.now)}.` : "";
const deshacerHTML = a => `<button class="btn sm ghost" data-act="undofix" data-arg="${esc(a.id)}" aria-label="Deshacer: ${esc(a.title)}" ${a.state === "nosabe" || state.busy[a.id] ? "disabled" : ""}>Deshacer</button>`;
const deshacerBtn = a => ({ label: "Deshacer", act: "undofix", arg: a.id });

views.checks = { render: renderChecks, enter: () => { loadArreglos(); if (!state.report || Date.now() / 1000 - state.report.time > 60) runChecks(); } };

async function loadArreglos() {
  try { state.arreglos = await App.Arreglos(); } catch (e) { state.arreglos = state.arreglos || []; }
  render();
}

// ---------- arreglar y deshacer ----------
// haz pide un arreglo (o deshacerlo) y se ocupa de lo que falte: una pregunta, o los 15
// segundos de «¿Se ve bien?» si ha cambiado una pantalla.
async function haz(id, pide, hecho) {
  if (state.busy[id]) return;
  state.busy[id] = true; render();
  try {
    let r = await pide(false);
    if (r.pregunta) {
      if (!await confirmBox("¿Deshacer de todas formas?", r.pregunta, "Dejarlo como estaba")) return;
      r = await pide(true);
    }
    if (r.prueba) {
      const c = await seVeBien(r.prueba);
      r = await App.KeepScreen(c === true); // sin contestar, también: no se espera a que vuelva ella
      if (c === "tarde") hecho = "Nadie ha contestado: la pantalla ha vuelto a como estaba";
      else if (!c) hecho = "La pantalla está como antes";
    }
    state.report = r;
    delete state.busy[id];
    render();
    toast(hecho, false, r.hecho && deshacerBtn(r.hecho));
  } catch (e) { toast("No se pudo: " + errMsg(e), true); } finally {
    delete state.busy[id];
    await loadArreglos();
  }
}

// seVeBien: la cuenta atrás. Devuelve true, false o «tarde». La pantalla vuelve sola aunque
// esta ventana se cierre: de eso se encarga TurboMON por detrás.
function seVeBien(p) {
  return new Promise(res => {
    const fin = Date.now() + p.secs * 1000;
    let tarde = false;
    $("#modal-card").innerHTML = `<h2>¿Se ve bien?</h2><p>${esc(p.title)}: ${esc(p.text)}.</p>
      <div class="cuenta"><b id="cuenta" aria-live="off">${p.secs}</b><span>Si no contestas, vuelve a como estaba</span></div>
      <div class="btns"><button class="btn ghost" data-r="0">Volver a como estaba</button><button class="btn primary" data-r="1">Se ve bien</button></div>`;
    const t = setInterval(() => {
      const q = Math.ceil((fin - Date.now()) / 1000);
      const el = $("#cuenta");
      if (el) el.textContent = Math.max(0, q);
      if (q <= 0) { tarde = true; $("#modal").onclick({ target: $("#modal") }); }
    }, 200);
    openModal(b => { clearInterval(t); res(tarde ? "tarde" : b === "1"); });
  });
}

Object.assign(actions, {
  fix: id => haz(id, () => App.Fix(id), "Arreglado"),
  undofix: id => { toastFuera(true); return haz(id, f => App.UndoFix(id, f), "Deshecho: está como antes del arreglo"); },
});
