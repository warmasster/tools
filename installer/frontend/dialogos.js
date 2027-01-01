/* Las ventanitas de TurboSETUP. Todas se llevan igual: el foco entra y no se sale, Escape y pulsar
   fuera las cierran, y al cerrarse el foco vuelve a donde estaba.
   Dialogo.abre({ titulo, cuerpo, botones }) devuelve lo que se ha elegido, o null si se ha cerrado. */
(() => {
  "use strict";
  const pila = [], esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let n = 0, cerrada = -1e4;

  const enfocables = (e) => [...e.querySelectorAll("button, input, select, summary, a[href]")].filter((x) => !x.disabled && x.getClientRects().length);

  /** Cómo volver a poner el foco donde está ahora, aunque la lista se haya vuelto a pintar. */
  function recuerda() {
    const a = document.activeElement, ficha = a && a.closest(".tool"), que = a && a.dataset.act;
    return () => {
      const x = a && a.isConnected && a !== document.body ? a : ficha && document.querySelector(`.tool[data-id="${CSS.escape(ficha.dataset.id)}"] [data-act="${que}"]`);
      if (x) x.focus({ preventScroll: true });
    };
  }

  /** botones: [{ texto, valor, clase, foco }]. alMontar(tarjeta, d) prepara lo de dentro. */
  function abre({ titulo, cuerpo = "", botones = [], ancha = false, alMontar, alCerrar }) {
    const vuelve = recuerda(), caja = document.createElement("div"), id = "dlg-" + ++n;
    caja.className = "modal";
    caja.innerHTML = `<div class="modal-card${ancha ? " ancha" : ""}" role="dialog" aria-modal="true" aria-labelledby="${id}" tabindex="-1">
      <div class="modal-head"><h2 id="${id}">${esc(titulo)}</h2><button class="wb" data-cerrar title="Cerrar"><svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button></div>
      <div class="modal-body">${cuerpo}</div>
      ${botones.length ? `<div class="modal-foot">${botones.map((b, i) => `<button class="btn sm ${b.clase || "ghost"}" data-b="${i}">${esc(b.texto)}</button>`).join("")}</div>` : ""}</div>`;
    const tarjeta = caja.firstElementChild;
    return new Promise((ok) => {
      const d = {
        caja, tarjeta,
        cierra(valor = null) {
          const i = pila.indexOf(d);
          if (i < 0) return;
          pila.splice(i, 1);
          cerrada = performance.now();
          caja.remove();
          if (alCerrar) alCerrar();
          vuelve();
          ok(valor);
        },
      };
      let abajo = false; // que soltar fuera después de seleccionar algo dentro no la cierre
      caja.addEventListener("pointerdown", (e) => { abajo = e.target === caja; });
      caja.addEventListener("click", (e) => {
        if (e.target === caja) return abajo && d.cierra();
        if (e.target.closest("[data-cerrar]")) return d.cierra();
        const b = e.target.closest("[data-b]");
        if (b) { const q = botones[b.dataset.b]; d.cierra(typeof q.valor === "function" ? q.valor(tarjeta) : q.valor); }
      });
      document.querySelector(".app").appendChild(caja);
      pila.push(d);
      if (alMontar) alMontar(tarjeta, d);
      const i = botones.findIndex((b) => b.foco);
      (tarjeta.querySelector(i >= 0 ? `[data-b="${i}"]` : "[data-foco]") || tarjeta).focus({ preventScroll: true });
    });
  }

  addEventListener("keydown", (e) => {
    const d = pila.at(-1);
    if (!d) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); return d.cierra(); }
    if (e.key !== "Tab") return;
    const l = enfocables(d.tarjeta), i = l.indexOf(document.activeElement);
    if (!l.length) return e.preventDefault();
    if (e.shiftKey ? i <= 0 : i < 0 || i === l.length - 1) { e.preventDefault(); l.at(e.shiftKey ? -1 : 0).focus(); }
  }, true);

  // Con un doble clic en un botón de la ventanita, el segundo no le da a lo que hay detrás.
  addEventListener("click", (e) => { if (e.detail > 1 && performance.now() - cerrada < 500) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  window.Dialogo = { abre, recuerda, esc, hay: () => pila.length > 0 };
})();
