/* La pantalla «Aspecto»: cambia cómo se ven todas las Turbo, o solo una. Se guarda solo. */
(() => {
  "use strict";
  const $ = (s) => document.querySelector(s), P = window.Paleta, { api, rt, toast, esc, ICONS } = window.Setup;
  const NOMBRES = { turbosetup: "TurboSETUP", turbosend: "TurboSEND", turbocut: "TurboCUT", turbodl: "TurboDL", turboblock: "TurboBLOCK", turbomenu: "TurboMENU", turbogames: "TurboGAMES", turbovault: "TurboVAULT", turbocam: "TurboCAM", turbomon: "TurboMON" };
  // Desde qué versión hace caso cada una (las de antes se quedan como estaban).
  const DESDE = { turbosend: "2.3.0", turbocut: "1.3.0", turbodl: "1.2.0", turboblock: "1.2.0", turbomenu: "1.1.0", turbogames: "1.2.0", turbovault: "1.1.0", turbocam: "1.0.10", turbomon: "1.2.0" };
  const ACENTOS = ["#8ab8ff", "#7ad7e0", "#86d6a6", "#d3e36b", "#ffd166", "#ffab6b", "#ff8fa3", "#d9a0ff", "#1f5eff", "#b3261e"];
  const FINO = [["--bg", "Fondo"], ["--bg2", "Barras"], ["--panel", "Fichas"], ["--panel2", "Botones y campos"], ["--alto", "Al pasar el ratón"], ["--brd", "Líneas"], ["--brd2", "Líneas marcadas"], ["--txt", "Letra"], ["--muted", "Letra secundaria"], ["--dim", "Letra apagada"], ["--acento", "Botón principal"], ["--sobre", "Letra del botón principal"], ["--ok", "Bien"], ["--warn", "Ojo"], ["--bad", "Mal"], ["--rojo", "Botón de borrar"]];

  const D = { todas: null, cada: {}, mios: [], letras: [] };
  let para = "todas", listo = false, cargando = null;
  const pasado = [], futuro = [];
  let gesto = null; // cómo estaba antes de empezar a mover un deslizador

  const foto = () => JSON.stringify({ todas: D.todas, cada: D.cada, mios: D.mios });
  const de = (id) => (id !== "todas" && D.cada[id]) || D.todas || null;
  const ajustes = () => P.completa((de(para) || {}).ajustes);
  const propio = () => para !== "todas" && !!D.cada[para];

  // ---------- guardar ----------
  let reloj = 0, ultimo = "", fallo = "";
  function guarda(ya) {
    clearTimeout(reloj);
    reloj = setTimeout(async () => {
      const t = foto();
      if (t === ultimo) return;
      try { await api.GuardaAspecto(JSON.parse(t)); ultimo = t; fallo = ""; } catch (e) {
        const m = "No se ha podido guardar el aspecto: " + ((e && e.message) || e);
        if (m !== fallo) toast(m, "error");
        fallo = m;
      }
    }, ya ? 0 : 180);
  }
  /** Lo que se ve en esta misma ventana. */
  function enVivo() {
    let s = document.getElementById("aspecto-vivo");
    const hoja = document.querySelector('link[href="aspecto.css"]');
    if (!s) { s = document.createElement("style"); s.id = "aspecto-vivo"; hoja.after(s); }
    const t = P.css(de("turbosetup"));
    if (s.textContent !== t) s.textContent = t;
    hoja.disabled = true;
  }
  addEventListener("aspecto", () => { if (listo) enVivo(); }); // al volver a la ventana manda lo que hay aquí

  /** Cambia algo. firme: se ha acabado de elegir (se puede deshacer hasta aquí). */
  function cambia(parte, firme = true) {
    if (!gesto) gesto = foto();
    const r = P.calcula({ ...ajustes(), estilo: "", ...parte });
    if (para === "todas") D.todas = P.deFabrica(r) ? null : r; else D.cada[para] = r;
    if (firme) asienta();
    pinta(firme); guarda(firme);
  }
  function asienta() {
    if (gesto && gesto !== foto()) { pasado.push(gesto); if (pasado.length > 100) pasado.shift(); futuro.length = 0; }
    gesto = null;
  }
  function vuelve(de, a) {
    if (!de.length) return;
    gesto = null;
    a.push(foto()); Object.assign(D, JSON.parse(de.pop()));
    pinta(true); guarda(true);
  }
  const deshaz = () => vuelve(pasado, futuro), rehaz = () => vuelve(futuro, pasado);

  // ---------- piezas ----------
  const trozo = (n, t, sub, c) => `<section class="asp-s" data-s="${n}"><h2>${t}</h2>${sub ? `<p>${sub}</p>` : ""}${c}</section>`;
  const fila = (t, sub, c) => `<div class="fil"><div class="fil-t"><b>${t}</b>${sub ? `<span>${sub}</span>` : ""}</div><div class="fil-c">${c}</div></div>`;
  const desliza = (k, t, sub, min, max, paso, a, b) => fila(t, sub, `<div class="des"><input type="range" data-k="${k}" min="${min}" max="${max}" step="${paso}" aria-label="${t}"><div class="des-t"><span>${a}</span><output data-v="${k}"></output><span>${b}</span></div></div>`);
  const color = (k, t, sub, auto) => fila(t, sub, `<div class="col" data-col="${k}"><label class="cbox" title="Elegir un color"><input type="color" data-c="${k}" aria-label="${t}"><i></i></label><input class="inp hex" data-h="${k}" maxlength="7" spellcheck="false" aria-label="${t}, en código"><button class="btn ghost sm" data-auto="${k}" title="${auto[1]}">${auto[0]}</button></div>`);
  const seg = (k, t, sub, op) => fila(t, sub, `<div class="seg" role="group" aria-label="${t}">${op.map(([v, n]) => `<button data-seg="${k}" data-val="${v}">${n}</button>`).join("")}</div>`);

  function construye() {
    $("#asp-l").innerHTML =
      `<div class="hero"><h1>Aspecto</h1><p>Cambia cómo se ven todas las Turbo. Se guarda solo, y cada una lo coge al volver a su ventana.</p></div>
      <div class="asp-para"><label for="asp-para">Cambiar</label><select class="inp" id="asp-para"><option value="todas">Todas las herramientas</option>${Object.entries(NOMBRES).map(([id, n]) => `<option value="${id}">Solo ${n}</option>`).join("")}</select><button class="btn ghost sm" id="asp-como" title="Quita su aspecto propio">Como las demás</button></div>
      <p class="asp-nota" id="asp-nota"></p>` +
      trozo("estilos", "Estilos hechos", "", `<div class="ests" id="ests"></div>`) +
      trozo("colores", "Colores", "",
        color("fondo", "Fondo", "De él salen las barras, las fichas y las líneas", ["Normal", "Vuelve al fondo de fábrica"]) +
        color("acento", "Botones y lo elegido", "", ["Como la letra", "Los botones, del color de la letra"]) +
        `<div class="acs" role="group" aria-label="Colores rápidos">${ACENTOS.map((c) => `<button data-ac="${c}" style="--c:${c}" title="${c}" aria-label="Botones en ${c}"></button>`).join("")}</div>` +
        color("texto", "Letra", "", ["Automática", "El color que mejor se lee sobre el fondo"]) +
        desliza("contraste", "Contraste de la letra", "", -1, 1, 0.1, "Suave", "Fuerte")) +
      trozo("forma", "Forma", "",
        desliza("curva", "Esquinas", "", 0, 4, 0.2, "Rectas", "Redondas") + desliza("lineas", "Líneas", "", 0, 2.5, 0.1, "Sin líneas", "Marcadas") +
        desliza("capas", "Relieve de las fichas", "", 0, 2, 0.1, "Plano", "Separadas") + seg("sombra", "Sombra de menús y avisos", "", [["0", "Ninguna"], ["1", "Suave"], ["2", "Marcada"]])) +
      trozo("letra", "Letra", "",
        fila("Tipo de letra", "Cualquiera de las que tienes en Windows", `<select class="inp" data-k="letra" aria-label="Tipo de letra"><option value="">Hanken (la de siempre)</option>${D.letras.map((l) => `<option>${esc(l)}</option>`).join("")}</select>`) +
        desliza("zoom", "Tamaño", "Se nota al cerrar y volver a abrir cada programa", 0.8, 1.5, 0.05, "Pequeño", "Grande")) +
      trozo("mov", "Movimiento", "", fila("Animaciones", "Lo que aparece, desaparece o se desliza", `<label class="check"><input type="checkbox" data-anima><i></i><span class="oculto">Animaciones</span></label>`)) +
      `<details class="asp-s" id="asp-fino"><summary>Color a color</summary><p>Para cambiar uno suelto. Lo que toques aquí manda sobre lo de arriba.</p><div class="finos">${FINO.map(([k, t]) => `<div class="fino" data-f="${k}"><label class="cbox" title="Elegir un color"><input type="color" data-fc="${k}" aria-label="${t}"><i></i></label><span>${t}</span><button class="ibtn" data-fx="${k}" title="Volver al automático" aria-label="${t}: volver al automático"><svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button></div>`).join("")}</div></details>` +
      trozo("compartir", "Compartir", "Un código corto con este aspecto, para pasárselo a alguien o llevarlo a otro PC.", `<div class="asp-bots"><button class="btn ghost sm" id="asp-copia">Copiar código</button><button class="btn ghost sm" id="asp-pega-cod">Usar un código</button></div>`);
    $("#pv-caja").innerHTML = `<div class="pv" id="pv" aria-hidden="true">
      <div class="pv-t"><img id="pv-ic" alt="" width="16" height="16"><b id="pv-n"></b><span class="grow"></span><i></i><i></i></div>
      <div class="pv-c">
        <div class="pv-nav"><span class="on">Todo</span><span>Recientes</span><span>Ajustes</span></div>
        <div class="pv-f"><div class="pv-r on"><em></em><b>Vídeos del verano</b><span>12,4 GB</span></div><div class="pv-r"><em></em><b>Copias antiguas</b><span>3,1 GB</span></div><div class="pv-r"><em></em><b>Descargas</b><span>820 MB</span></div></div>
        <div class="pv-bar"><i></i></div>
        <div class="pv-l"><small class="ok">Listo</small><small class="warn">Falta poco</small><small class="bad">Ha fallado</small></div>
        <div class="pv-l"><span class="pv-sw on"></span><span>Encendido</span><span class="pv-sw"></span><span class="d">Apagado</span></div>
        <div class="pv-in">Buscar…</div>
        <div class="pv-l"><span class="pv-b p">Guardar</span><span class="pv-b">Cancelar</span><span class="pv-b r">Borrar</span></div>
        <div class="pv-menu"><span>Abrir</span><span class="on">Cambiar nombre</span></div>
      </div></div>`;
    escucha();
  }

  const minis = (a) => { const c = P.colores(P.completa(a)); return `--m-bg:${c["--bg"]};--m-panel:${c["--panel"]};--m-brd:${c["--brd2"]};--m-txt:${c["--txt"]};--m-dim:${c["--dim"]};--m-ac:${c["--acento"]};--m-r:${Math.min(4, P.completa(a).curva) * 3}px`; };
  const estilo = (id, nombre, a, mio) => `<div class="est-c"><button class="est" data-est="${esc(id)}" style="${minis(a)}"><span class="mini"><i></i><i></i><i></i></span><b>${esc(nombre)}</b></button>${mio ? `<button class="est-x" data-estx="${esc(id)}" title="Borrar «${esc(nombre)}»"><svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>` : ""}</div>`;
  const TEXTO = {
    curva: (v) => (v === 0 ? "Rectas" : v === 1 ? "Normal" : Math.round(v * 5) + " px"), zoom: (v) => Math.round(v * 100) + " %", contraste: (v) => (v === 0 ? "Normal" : (v > 0 ? "+" : "−") + Math.round(Math.abs(v) * 100) + " %"),
    lineas: (v) => (v === 0 ? "Sin líneas" : v === 1 ? "Normal" : Math.round(v * 100) + " %"), capas: (v) => (v === 0 ? "Plano" : v === 1 ? "Normal" : Math.round(v * 100) + " %"),
  };

  /** Pone la pantalla de acuerdo con lo elegido. */
  function pinta(entera = true) {
    enVivo();
    const a = ajustes(), c = P.colores(a), r = de(para), f = P.fondo(a);
    // muestra
    const pv = $("#pv"), v = P.variables(P.calcula(a));
    pv.removeAttribute("style");
    for (const [k, x] of Object.entries({ ...c, "--curva": "1", "--sombra": "0 0 0 transparent", "--letra": '"Hanken", system-ui, sans-serif', ...v })) pv.style.setProperty(k, x);
    pv.style.zoom = a.zoom;
    pv.style.colorScheme = f.claro ? "light" : "dark";
    const id = para === "todas" ? "turbocut" : para;
    $("#pv-n").textContent = NOMBRES[id];
    $("#pv-ic").src = id === "turbosetup" ? "logo.svg" : ICONS[id];
    const p = P.pegas(a);
    $("#asp-pega").hidden = !p.length && !f.tocado;
    $("#asp-pega").textContent = p.length ? "Ojo: " + p.join(", y ") + "." : f.tocado ? `Con un fondo ni claro ni oscuro no se lee bien nada: se usa ${f.claro ? "más claro" : "más oscuro"}.` : "";
    $("#asp-des").disabled = !pasado.length; $("#asp-reh").disabled = !futuro.length;
    $("#asp-fabrica").disabled = para === "todas" ? !D.todas && !Object.keys(D.cada).length : P.deFabrica(r) && !propio();

    const enfocado = document.activeElement, pon = (e, x) => { if (e && e !== enfocado) e.value = x; else if (e && entera && e.type !== "text") e.value = x; };
    for (const [k, ver] of Object.entries({ fondo: a.fondo, acento: c["--acento"], texto: c["--txt"] })) {
      const caja = document.querySelector(`[data-col="${k}"]`), auto = k === "fondo" ? a.fondo === P.AJUSTES.fondo : !a[k];
      caja.querySelector("i").style.background = ver; pon(caja.querySelector("[data-c]"), ver);
      const h = caja.querySelector("[data-h]"); if (h !== enfocado || entera) h.value = ver; h.classList.remove("mal");
      const b = caja.querySelector("[data-auto]"); b.classList.toggle("on", auto); b.setAttribute("aria-pressed", auto);
    }
    for (const b of document.querySelectorAll("[data-ac]")) { b.classList.toggle("on", b.dataset.ac === a.acento); b.setAttribute("aria-pressed", b.dataset.ac === a.acento); }
    for (const e of document.querySelectorAll("#asp-l [data-k]")) {
      const k = e.dataset.k;
      if (k === "letra") { if (a.letra && ![...e.options].some((o) => o.value === a.letra)) e.add(new Option(a.letra + " (no está en este PC)", a.letra)); e.value = a.letra; continue; }
      if (+e.value !== a[k]) e.value = a[k];
      const m = +e.min; e.style.setProperty("--p", ((a[k] - m) / (+e.max - m)) * 100 + "%");
      document.querySelector(`[data-v="${k}"]`).textContent = TEXTO[k](+(+a[k]).toFixed(2)); e.setAttribute("aria-valuetext", TEXTO[k](+(+a[k]).toFixed(2)));
    }
    for (const b of document.querySelectorAll("[data-seg]")) { const on = String(a[b.dataset.seg]) === b.dataset.val; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
    $("[data-anima]").checked = !a.quieto;
    for (const [k] of FINO) { const e = document.querySelector(`[data-f="${k}"]`), si = k in a.fino; e.classList.toggle("si", si); e.querySelector("i").style.background = c[k]; pon(e.querySelector("input"), c[k]); e.querySelector("[data-fx]").disabled = !si; }
    if (!entera) return;
    $("#asp-para").value = para;
    for (const o of $("#asp-para").options) if (o.value !== "todas") o.textContent = "Solo " + NOMBRES[o.value] + (D.cada[o.value] ? " · propio" : "");
    $("#asp-como").hidden = !propio();
    nota();
    $("#ests").innerHTML = P.ESTILOS.map((e) => estilo(e.id, e.nombre, e.a)).join("") + D.mios.map((m) => estilo("mio:" + m.nombre, m.nombre, m.ajustes, true)).join("") +
      `<div class="est-c"><button class="est nuevo" id="est-nuevo" title="Guarda lo que tienes ahora con un nombre"><span class="mini"><svg viewBox="0 0 24 24"><path d="M12 5v14"/><path d="M5 12h14"/></svg></span><b>Guardar este</b></button></div>`;
    for (const b of document.querySelectorAll("[data-est]")) { const on = b.dataset.est === a.estilo; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
  }
  /** Qué versión instalada es demasiado vieja para hacer caso. */
  function nota() {
    const menor = (x, y) => { const a = String(x).split(".").map(Number), b = y.split(".").map(Number); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0); return false; };
    const v = window.Setup.herramientas().filter((t) => t.installed && !t.broken && DESDE[t.id] && menor(t.installedVersion, DESDE[t.id]) && (para === "todas" || para === t.id));
    const nombres = (l) => l.map((t) => t.name).join(", ").replace(/, ([^,]*)$/, " y $1");
    const hay = v.filter((t) => !menor(t.version, DESDE[t.id])), falta = v.filter((t) => !hay.includes(t)); // falta: esa versión aún no ha salido
    const partes = [];
    if (para !== "todas" && !propio()) partes.push(`${NOMBRES[para]} va ahora como las demás. Si cambias algo aquí, tendrá su propio aspecto.`);
    if (hay.length) partes.push(`${nombres(hay)} todavía no ${hay.length > 1 ? "cambian" : "cambia"} de aspecto: ${hay.length > 1 ? "actualízalas" : "actualízala"} en «Herramientas».`);
    if (falta.length) partes.push(`${nombres(falta)} ${falta.length > 1 ? "cambiarán" : "cambiará"} de aspecto con su próxima versión.`);
    if (para === "turbodl" || para === "turboblock") partes.push("Se nota al abrir la ventanita de la extensión en Chrome.");
    $("#asp-nota").textContent = partes.join(" "); $("#asp-nota").hidden = !partes.length;
  }

  // ---------- una pregunta con un campo ----------
  let alAceptar = null;
  function pregunta(titulo, sub, boton, valor, f) {
    $("#mt-titulo").textContent = titulo; $("#mt-sub").textContent = sub; $("#mt-ok").textContent = boton; $("#mt-valor").value = valor; $("#mt-valor").setAttribute("aria-label", titulo); $("#mt-mal").hidden = true;
    alAceptar = f; $("#m-texto").hidden = false; $("#mt-valor").focus(); $("#mt-valor").select();
  }
  const cierraTexto = () => { $("#m-texto").hidden = true; alAceptar = null; };
  $("#mt-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const mal = alAceptar && alAceptar($("#mt-valor").value.trim());
    if (mal) { $("#mt-mal").textContent = mal; $("#mt-mal").hidden = false; $("#mt-valor").focus(); } else cierraTexto();
  });
  document.querySelectorAll("[data-cierra-texto]").forEach((b) => b.addEventListener("click", cierraTexto));

  // ---------- eventos ----------
  function escucha() {
    const L = $("#asp-l");
    L.addEventListener("input", (e) => {
      const t = e.target, d = t.dataset;
      if (d.k && t.type === "range") cambia({ [d.k]: +t.value }, false);
      else if (d.c) cambia({ [d.c]: t.value }, false);
      else if (d.fc) cambia({ fino: { ...ajustes().fino, [d.fc]: t.value } }, false);
      else if (d.h) { const v = hexDe(t.value); t.classList.toggle("mal", !v); if (v) cambia({ [d.h]: v }, false); }
    });
    L.addEventListener("change", (e) => {
      const t = e.target, d = t.dataset;
      if (t.id === "asp-para") { para = t.value; pinta(); return; }
      if (d.k === "letra") cambia({ letra: t.value });
      else if (d.anima !== undefined) cambia({ quieto: !t.checked });
      else if (d.k || d.c || d.fc || d.h) { asienta(); pinta(true); guarda(true); }
    });
    L.addEventListener("dblclick", (e) => { const k = e.target.dataset.k; if (k && e.target.type === "range") cambia({ [k]: P.AJUSTES[k] }); }); // doble clic: vuelve a lo normal
    L.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      const d = b.dataset, a = ajustes();
      if (d.auto) cambia({ [d.auto]: P.AJUSTES[d.auto] });
      else if (d.ac) cambia({ acento: d.ac });
      else if (d.seg) cambia({ [d.seg]: +d.val });
      else if (d.fx) { const f = { ...a.fino }; delete f[d.fx]; cambia({ fino: f }); }
      else if (d.est) {
        const mio = D.mios.find((m) => "mio:" + m.nombre === d.est), x = mio ? mio.ajustes : P.ESTILOS.find((s) => s.id === d.est).a;
        cambia({ ...P.AJUSTES, zoom: a.zoom, quieto: a.quieto, ...x, estilo: d.est }); // el tamaño y las animaciones no son del estilo
      } else if (d.estx) { gesto = foto(); D.mios = D.mios.filter((m) => "mio:" + m.nombre !== d.estx); asienta(); pinta(); guarda(true); toast("Estilo borrado. Con Ctrl+Z vuelve."); }
      else if (b.id === "est-nuevo") pregunta("Guardar este estilo", "Ponle un nombre para volver a él cuando quieras.", "Guardar", "", (n) => {
        if (!n) return "Escribe un nombre";
        gesto = foto();
        const { zoom, quieto, ...x } = a, id = "mio:" + n.slice(0, 40), m = { nombre: n.slice(0, 40), ajustes: { ...x, estilo: id } }, i = D.mios.findIndex((y) => y.nombre === m.nombre);
        if (i >= 0) D.mios[i] = m; else D.mios.push(m);
        const r = P.calcula({ ...a, estilo: id });
        if (para === "todas") D.todas = P.deFabrica(r) ? null : r; else D.cada[para] = r;
        asienta(); pinta(); guarda(true); toast(i >= 0 ? `«${m.nombre}» cambiado por este` : `«${m.nombre}» guardado`);
      });
      else if (b.id === "asp-como") { gesto = foto(); delete D.cada[para]; asienta(); pinta(); guarda(true); }
      else if (b.id === "asp-copia") copia(P.aCodigo(a));
      else if (b.id === "asp-pega-cod") pregunta("Usar un código", "Pega aquí el código que te han pasado. Empieza por TAS1:", "Usar", "", (t) => { try { cambia({ ...P.deCodigo(t), zoom: a.zoom, quieto: a.quieto }); } catch (x) { return x.message; } });
    });
    $("#asp-des").addEventListener("click", deshaz); $("#asp-reh").addEventListener("click", rehaz);
    $("#asp-fabrica").addEventListener("click", () => {
      gesto = foto();
      if (para === "todas") { D.todas = null; D.cada = {}; } else D.cada[para] = P.calcula({});
      asienta(); pinta(); guarda(true); toast(para === "todas" ? "Todas como al principio" : `${NOMBRES[para]}, como al principio`);
    });
  }
  function hexDe(t) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t.trim());
    return m ? "#" + (m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]).toLowerCase() : "";
  }
  async function copia(t) {
    try { if (rt.ClipboardSetText) { if (!(await rt.ClipboardSetText(t))) throw 0; } else await navigator.clipboard.writeText(t); toast("Código copiado"); }
    catch { toast("No se ha podido copiar el código", "error"); }
  }

  // ---------- entrar ----------
  async function carga() {
    if (listo) return true;
    cargando = cargando || (async () => {
      const x = await api.Aspecto();
      D.todas = x.todas || null; D.cada = x.cada || {}; D.mios = (x.mios || []).filter((m) => m && m.nombre); D.letras = x.letras || [];
      ultimo = foto(); construye(); listo = true;
      if (x.aviso) toast(x.aviso, "error");
    })();
    try { await cargando; return true; } catch (e) { cargando = null; toast("No se ha podido leer el aspecto: " + ((e && e.message) || e), "error"); return false; }
  }
  async function ir(donde) {
    if (donde === "aspecto" && !(await carga())) return;
    for (const v of ["herramientas", "aspecto"]) $("#v-" + v).hidden = v !== donde;
    document.querySelectorAll("[data-ir]").forEach((b) => { const on = b.dataset.ir === donde; b.classList.toggle("on", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    if (donde === "aspecto") pinta();
  }
  document.querySelectorAll("[data-ir]").forEach((b) => b.addEventListener("click", () => ir(b.dataset.ir)));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") cierraTexto();
    if ($("#v-aspecto").hidden || !$("#m-texto").hidden || !listo || !e.ctrlKey || e.altKey) return;
    if (e.target.matches('input.inp')) return; // en un campo, Ctrl+Z es del campo
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); deshaz(); } else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); rehaz(); }
  });
})();
