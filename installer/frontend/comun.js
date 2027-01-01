/* Igual en todas las herramientas (lo comprueba el QA): si se cambia aquí, se copia a las demás.
   - Lo que no cabe y acaba en «…» se lee entero al pasar el ratón por encima.
   - Si algo falla y nadie lo ha contado, se cuenta: ningún botón se queda callado.
   - El aspecto elegido en TurboSETUP se pone al volver a la ventana, sin cerrar y abrir.
   Cada herramienta pone en window.avisar cómo enseña sus avisos. */
(() => {
  "use strict";
  const puestos = new WeakSet();
  addEventListener("mouseover", (e) => {
    for (let x = e.target, i = 0; x && x.nodeType === 1 && i < 4; x = x.parentElement, i++) {
      if (x.title && !puestos.has(x)) return; // ya explica algo
      const c = getComputedStyle(x), clamp = c.webkitLineClamp;
      const corta = (c.textOverflow === "ellipsis" && c.overflowX !== "visible" && x.scrollWidth > x.clientWidth) ||
        (clamp && clamp !== "none" && x.scrollHeight > x.clientHeight + 2);
      if (corta) { x.title = x.innerText.trim(); puestos.add(x); return; }
      if (puestos.has(x)) { x.removeAttribute("title"); puestos.delete(x); }
    }
  }, true);

  let antes = "", cuando = 0, tocado = 0;
  for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => { tocado = performance.now(); }, true);
  function avisa(t) {
    // Algo que falla cada segundo no llena la pantalla; si se ha vuelto a pulsar, se vuelve a decir.
    if (t === antes && tocado <= cuando && performance.now() - cuando < 8000) return;
    antes = t; cuando = performance.now();
    if (window.avisar) window.avisar(t);
  }
  /** Un error interno del programa («TypeError: …») no le dice nada a nadie: se cuenta normal. */
  window.sinJerga = (t) => (/^(Error: )?(Type|Reference|Syntax|Range)Error\b/.test(String(t)) ? "Algo no ha salido bien. Vuelve a intentarlo." : t);
  const interno = (x) => x instanceof TypeError || x instanceof ReferenceError || x instanceof SyntaxError || x instanceof RangeError;
  addEventListener("unhandledrejection", (e) => {
    const x = e.reason;
    if (interno(x)) return avisa("Algo no ha salido bien. Vuelve a intentarlo.");
    e.preventDefault();
    avisa(String((x && x.message) || x || "Algo ha fallado").replace(/^Error:\s*/, ""));
  });
  addEventListener("error", (e) => { if (e.error) avisa("Algo no ha salido bien. Vuelve a intentarlo."); });

  /** Un color de los de tinta.css tal como está ahora, para lo que se dibuja a mano: tinta("--txt", .5). */
  window.tinta = (nombre, alfa = 1) => {
    const c = getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
    if (alfa === 1 || !m) return c;
    const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
    return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4), 16)},${alfa})`;
  };
  const hoja = document.querySelector('link[href="aspecto.css"]');
  let puesto = null, mirando = false;
  async function aspecto() {
    if (mirando) return;
    mirando = true;
    try {
      const r = await fetch("aspecto.css", { cache: "no-store" }), t = r.ok ? await r.text() : puesto;
      if (t !== puesto && t !== null) {
        let s = document.getElementById("aspecto-vivo");
        if (!s) { s = document.createElement("style"); s.id = "aspecto-vivo"; hoja.after(s); }
        s.textContent = t; hoja.disabled = true; puesto = t;
        dispatchEvent(new Event("aspecto")); // para volver a pintar lo que se dibuja a mano
      }
    } catch { } // se queda como estaba
    mirando = false;
  }
  if (hoja) addEventListener("focus", aspecto);
})();
