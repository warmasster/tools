/* El aspecto elegido en TurboSETUP, en las páginas de la extensión. Los colores los manda el programa del PC;
   aquí se guardan para que la próxima vez salgan puestos desde el principio.
   Este archivo es el mismo en todas las extensiones Turbo. */
(() => {
  "use strict";
  let puesto = null;
  function pon(css) {
    if (typeof css !== "string" || css === puesto) return;
    puesto = css;
    let s = document.getElementById("aspecto-vivo");
    if (!s) { s = document.createElement("style"); s.id = "aspecto-vivo"; document.head.append(s); }
    s.textContent = css;
    try { if (css) localStorage.setItem("aspecto", css); else localStorage.removeItem("aspecto"); } catch { }
  }
  try { pon(localStorage.getItem("aspecto") || ""); } catch { }
  /** Cada fondo lo devuelve a su manera; si el programa no está o es de antes, se queda como estaba. */
  const pide = () => chrome.runtime.sendMessage({ target: "background", cmd: "aspecto", type: "aspecto" }).then((r) => pon(typeof r === "string" ? r : r && r.ok ? r.result ?? r.data : null), () => {});
  pide();
  addEventListener("focus", pide);
  // La letra se pide por adelantado: si se ha elegido otra, se usa igual para que Chrome no avise de que sobra.
  addEventListener("load", () => document.fonts.load("16px Hanken").catch(() => {}));
})();
