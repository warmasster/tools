/* Ajustes de TurboSETUP, y «Mis Turbo»: un archivo para llevarse a otro PC lo que se tiene. */
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const { api, esc, ICONS, toast, busca, fmtSize, prueba, motivo, instalaVarias, alAcabar, leeAjustes, ajustesDe, herramientas } = window.Setup, { abre } = window.Dialogo;

  // ---------- ajustes ----------
  async function ajustes() {
    await leeAjustes();
    const hay = herramientas().some((t) => t.installed);
    const que = await abre({
      titulo: "Ajustes",
      cuerpo: `<label class="aj"><span><b>Avisarme cuando salga una versión nueva</b><small>Mira una vez al día, al encender el PC, y se cierra: no se queda abierto.</small></span><span class="check"><input type="checkbox" id="aj-avisos"><i></i></span></label>
        <p class="ojo" id="aj-nota" role="status" hidden></p>
        <div class="aj"><span><b>Llevarme mis Turbo a otro PC</b><small>Un archivo con la lista de las que tienes y sus ajustes.</small></span></div>
        <div class="aj-bots"><button class="btn ghost sm" data-aj="guardar"${hay ? "" : ' disabled title="Todavía no tienes ninguna instalada"'}>Guardar mis Turbo…</button><button class="btn ghost sm" data-aj="traer">Traer mis Turbo…</button></div>`,
      alMontar(x, d) {
        const c = x.querySelector("#aj-avisos"), nota = x.querySelector("#aj-nota");
        const pinta = () => {
          const a = ajustesDe() || {};
          c.checked = !!a.avisos; c.disabled = !a.puede && !a.avisos;
          nota.textContent = a.apagado ? "Está apagado en Windows: Administrador de tareas, «Aplicaciones de arranque», TurboSETUP. Enciéndelo ahí o vuelve a marcarlo aquí." : c.disabled ? "Instala antes alguna herramienta." : "";
          nota.hidden = !nota.textContent;
        };
        pinta();
        c.addEventListener("change", async () => { await prueba(() => api.SetAlerts(c.checked)); await leeAjustes(); pinta(); });
        x.addEventListener("click", (e) => { const b = e.target.closest("[data-aj]"); if (b) d.cierra(b.dataset.aj); });
      },
    });
    if (que === "guardar") guardar();
    if (que === "traer") traer();
  }

  // ---------- mis Turbo ----------
  const marca = (attr, texto, nota, si) => `<label class="marca"><input type="checkbox" ${attr}${si ? " checked" : ""}><i></i><span>${esc(texto)}${nota ? `<small>${esc(nota)}</small>` : ""}</span></label>`;
  const fila = (id, nombre, version, dentro) => `<div class="mt" data-t="${esc(id)}">${ICONS[id] ? `<img src="${ICONS[id]}" alt="" width="28" height="28">` : "<i></i>"}<div><b>${esc(nombre)}</b> <span class="flojo">${esc(version || "")}</span>${dentro}</div></div>`;
  /** Lo marcado: de cada herramienta, qué piezas. */
  const elegido = (x) => ({
    aspecto: !!x.querySelector("[data-aspecto]")?.checked,
    herramientas: Object.fromEntries([...x.querySelectorAll("[data-t]")].map((f) => [f.dataset.t, [...f.querySelectorAll("[data-p]:checked")].map((c) => c.dataset.p)])),
  });

  async function guardar() {
    let v;
    try { v = await api.PackInfo(); } catch (e) { return toast(motivo(e), "error"); }
    const e = await abre({
      titulo: "Guardar mis Turbo",
      ancha: true,
      cuerpo: `<p>Se guarda la lista de las que tienes y lo que marques. En el otro PC, ábrelo desde Ajustes, «Traer mis Turbo…».</p><div class="mts">` +
        ((v && v.herramientas) || []).map((t) => fila(t.id, t.nombre, t.version, ((t.piezas || []).map((p) => marca(`data-p="${esc(p.id)}"`, p.nombre, [p.nota, fmtSize(p.bytes)].filter(Boolean).join(" "), !p.delicada)).join("") || (t.navegador ? '<p class="flojo">Sus ajustes están en el navegador y no van en el archivo.</p>' : "")))).join("") +
        (v && v.aspecto ? `<div class="mt"><i></i><div>${marca("data-aspecto", "Los colores que has elegido", "", true)}</div></div>` : "") + "</div>",
      botones: [{ texto: "Cancelar" }, { texto: "Guardar…", clase: "primary", foco: true, valor: elegido }],
    });
    if (!e) return;
    await prueba(async () => { const ruta = await api.PackSave(e); if (ruta) toast("Tus Turbo están guardadas", "ok", { detalle: ruta }); });
  }

  async function traer() {
    let v;
    try { v = await api.PackOpen(); } catch (e) { return toast(motivo(e), "error"); }
    if (!v || !v.ruta) return;
    const nota = (t, p) => {
      if (!p.hay) return p.nota;
      if (t.id === "turbovault" && p.id === "boveda") return "Aquí ya hay una bóveda y no se toca: la del archivo se deja al lado.";
      return p.suma ? "Se añaden a lo que ya tienes aquí." : "Aquí ya hay. Si lo marcas se cambia, y lo de ahora se guarda en una copia.";
    };
    const r = await abre({
      titulo: "Traer mis Turbo",
      ancha: true,
      cuerpo: `<p>${v.fecha ? `Guardadas el ${new Date(v.fecha * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}. ` : ""}Elige qué quieres en este PC.</p><div class="mts">` +
        (v.herramientas || []).map((t) => {
          const c = busca(t.id), falta = !t.puesta;
          return fila(t.id, t.nombre, falta ? "" : "ya la tienes", (falta ? (c && c.available ? marca("data-i", "Instalarla", "", true) : '<p class="flojo">Ahora no se puede instalar: no está en la lista de GitHub.</p>') : "") +
            (t.piezas || []).map((p) => marca(`data-p="${esc(p.id)}"`, p.nombre, nota(t, p), !p.delicada && (!p.hay || p.suma))).join("") +
            (t.navegador && !(t.piezas || []).length ? '<p class="flojo">Sus ajustes están en el navegador y no van en el archivo.</p>' : ""));
        }).join("") +
        (v.aspecto ? `<div class="mt"><i></i><div>${marca("data-aspecto", "Los colores", "", true)}</div></div>` : "") + "</div>",
      botones: [{ texto: "Cancelar" }, { texto: "Traer", clase: "primary", foco: true, valor: (x) => ({ e: elegido(x), poner: [...x.querySelectorAll("[data-i]:checked")].map((c) => c.closest("[data-t]").dataset.t) }) }],
    });
    if (!r) return;
    const algo = r.e.aspecto || Object.values(r.e.herramientas).some((p) => p.length);
    let aviso = null;
    if (algo) {
      let l;
      try { l = (await api.PackBring(r.e)) || []; } catch (e) { return toast(motivo(e), "error"); }
      const mal = l.some((x) => x.mal);
      aviso = [mal ? "No se ha podido traer todo" : "Ajustes traídos", mal ? "error" : "ok", l.map((x) => x.texto).join("\n")];
    }
    if (r.poner.length) await instalaVarias(r.poner, "Instaladas"); else if (algo) await alAcabar();
    // La pantalla de Aspecto ya abierta tiene los colores de antes: se empieza de nuevo.
    if (r.e.aspecto && $("#asp-l").children.length) {
      sessionStorage.setItem("aviso", JSON.stringify(aviso));
      return location.reload();
    }
    if (r.e.aspecto) dispatchEvent(new Event("focus"));
    if (aviso) toast(aviso[0], aviso[1], { detalle: aviso[2] });
  }

  const tras = sessionStorage.getItem("aviso");
  if (tras) {
    sessionStorage.removeItem("aviso");
    const [m, k, detalle] = JSON.parse(tras);
    toast(m, k, { detalle });
  }

  Object.assign(window.Setup, { ajustes, guardar, traer });
})();
