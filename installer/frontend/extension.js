/* Los pasos para poner una extensión en el navegador, con el tic cuando aparece. Solo se mira:
   quien la pone es quien usa el PC, en la página de extensiones. */
(() => {
  "use strict";
  const { api, esc, busca, motivo, prueba, extensionDe, miraExtensiones } = window.Setup, { abre } = window.Dialogo;

  // Tres dibujos pequeños: la página, el interruptor y el botón.
  const marco = (d) => `<svg class="dib" viewBox="0 0 132 76" aria-hidden="true"><rect class="m" x="1" y="1" width="130" height="74" rx="4"/><path class="l" d="M1 17h130"/><circle class="p" cx="9" cy="9" r="2"/><circle class="p" cx="16" cy="9" r="2"/>${d}</svg>`;
  const DIB = {
    pagina: marco('<rect class="f" x="26" y="5" width="98" height="8" rx="3"/><path class="v" d="M31 9h46"/><rect class="m" x="12" y="28" width="32" height="36" rx="3"/><rect class="m" x="50" y="28" width="32" height="36" rx="3"/><rect class="m" x="88" y="28" width="32" height="36" rx="3"/>'),
    modo: (izq) => marco(izq
      ? '<path class="l" d="M44 17v58"/><path class="t" d="M9 31h26M9 39h18"/><rect class="v s" x="9" y="52" width="24" height="12" rx="6"/><circle class="b" cx="27" cy="58" r="4"/><rect class="m" x="54" y="28" width="30" height="36" rx="3"/><rect class="m" x="90" y="28" width="30" height="36" rx="3"/>'
      : '<path class="t" d="M12 29h26M66 29h24"/><rect class="v s" x="96" y="23" width="24" height="12" rx="6"/><circle class="b" cx="114" cy="29" r="4"/><rect class="m" x="12" y="42" width="32" height="24" rx="3"/><rect class="m" x="50" y="42" width="32" height="24" rx="3"/>'),
    boton: marco('<rect class="v s" x="12" y="24" width="50" height="13" rx="3"/><path class="b" d="M19 30.5h36"/><path class="t" d="M70 30.5h22"/><rect class="m" x="12" y="45" width="32" height="22" rx="3"/><path class="m" d="M58 51h9l3 3h16v13H58z"/>'),
  };

  function extension(id) {
    const t = busca(id);
    if (!t) return;
    let e = extensionDe(id), nav = "", reloj = 0, tarjeta = null, antes = "", mirado = false;
    const elegido = () => { const l = (e && e.navegadores) || []; return l.find((n) => n.id === nav) || l[0]; };

    function pinta() {
      const l = (e && e.navegadores) || [], n = elegido(), cuerpo = tarjeta.querySelector(".modal-body");
      const clave = JSON.stringify([l, n && n.id, e && e.carpeta, e && e.mal, mirado]);
      if (clave === antes) return;
      antes = clave;
      const foco = document.activeElement && cuerpo.contains(document.activeElement) ? document.activeElement.dataset.x + "|" + (document.activeElement.dataset.nav || "") : "";
      if (!n) {
        cuerpo.innerHTML = e && e.mal ? `<p>No he podido mirar qué navegadores tienes. ${esc(e.mal)}</p>` : mirado ? "<p>No encuentro Chrome, Edge ni Brave en este PC, y la extensión funciona en esos. Cuando tengas uno, vuelve aquí.</p>" : "<p>Un momento…</p>";
        return;
      }
      const est = {
        puesta: ["ok", `Ya está puesta en ${n.nombre}.`],
        apagada: ["warn", `Está puesta en ${n.nombre}, pero apagada. Abre su página y enciende su interruptor.`],
        falta: ["", `Esperando a que aparezca en ${n.nombre}… Tarda unos segundos.`],
        nose: ["warn", `No puedo ver desde aquí si está en ${n.nombre}. Cuando acabes, mira que salga encendida en esa página.`],
      }[n.estado] || ["", ""];
      const abrir = `<button class="btn primary sm" data-x="abre">Abrir en ${esc(n.nombre)}</button>`;
      cuerpo.innerHTML = (l.length > 1 ? `<div class="seg" role="group" aria-label="Navegador">${l.map((x) => `<button data-x="nav" data-nav="${esc(x.id)}" class="${x === n ? "on" : ""}" aria-pressed="${x === n}">${esc(x.nombre)}</button>`).join("")}</div>` : "") +
        `<p class="ext-est ${est[0]}" role="status">${n.estado === "falta" ? '<i class="gira" aria-hidden="true"></i>' : n.estado === "puesta" ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>' : ""}<span>${esc(est[1])}</span>${n.estado === "puesta" ? '<button class="btn primary sm" data-cerrar>Listo</button>' : ""}</p>` +
        (n.estado === "apagada" ? `<div class="ext-uno">${abrir}</div>` : `<ol class="pasos">
          <li>${DIB.pagina}<div><b>Abre la página de extensiones</b><span>Si no se abre sola, escribe ${esc(n.pagina)} arriba.</span>${abrir}</div></li>
          <li>${DIB.modo(/izquierda/.test(n.lado))}<div><b>Enciende «Modo de desarrollador»</b><span>Está ${esc(n.lado)}.</span></div></li>
          <li>${DIB.boton}<div><b>Pulsa «${esc(n.boton)}»</b><span>Pide una carpeta: pega esta ruta arriba del todo, pulsa Intro y luego «Seleccionar carpeta».</span><div class="ruta"><code>${esc(e.carpeta)}</code><button class="btn ghost sm" data-x="copia">Copiar</button></div></div></li>
        </ol>`);
      if (foco) { const [x, m] = foco.split("|"); cuerpo.querySelector(`[data-x="${x}"]${m ? `[data-nav="${m}"]` : ""}`)?.focus(); }
    }
    async function mira() {
      try { e = ((await api.Extensions()) || []).find((x) => x.id === id) || e; } catch (x) {
        e = { ...e, mal: motivo(x), navegadores: ((e && e.navegadores) || []).map((n) => ({ ...n, estado: "nose" })) };
      }
      mirado = true;
      if (tarjeta && tarjeta.isConnected) pinta();
    }

    let veces = 0;
    return abre({
      titulo: `Poner ${t.name} en el navegador`,
      ancha: true,
      alMontar(x) {
        tarjeta = x;
        const l = (e && e.navegadores) || [];
        nav = (l.find((n) => n.estado === "falta" || n.estado === "apagada") || l[0] || {}).id || "";
        pinta(); mira();
        reloj = setInterval(() => { if (++veces < 450) mira(); }, 2000);
        x.addEventListener("click", async (ev) => {
          const b = ev.target.closest("[data-x]");
          if (!b) return;
          if (b.dataset.x === "nav") { nav = b.dataset.nav; pinta(); }
          if (b.dataset.x === "abre") prueba(() => api.OpenExtensionPage(id, elegido().id));
          if (b.dataset.x === "copia" && await prueba(() => api.CopyExtensionFolder(id))) { b.textContent = "Copiada"; setTimeout(() => { b.textContent = "Copiar"; }, 2000); }
        });
      },
      alCerrar() { clearInterval(reloj); miraExtensiones(); },
    });
  }

  window.Setup.extension = extension;
})();
