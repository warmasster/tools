(() => {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const { abre, esc, recuerda } = window.Dialogo;
  const api = window.go.main.App, rt = window.runtime; // en un navegador, los de mock.js

  const ICONS = { turbosend: "icons/turbosend.svg", turbocut: "icons/turbocut.svg", turbodl: "icons/turbodl.png", turboblock: "icons/turboblock.svg", turbomenu: "icons/turbomenu.svg", turbogames: "icons/turbogames.svg", turbovault: "icons/turbovault.svg", turbocam: "icons/turbocam.svg", turbomon: "icons/turbomon.svg" };
  const I = {
    down: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
    up: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
    open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    redo: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    ok: '<path d="M20 6 9 17l-5-5"/>',
    err: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16.5v.01"/>',
    mas: '<path d="M12 5.5v.01"/><path d="M12 12v.01"/><path d="M12 18.5v.01"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  };
  const ic = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[n]}</svg>`;
  const PROPIO = "__setup"; // así se llama TurboSETUP a sí mismo al contar cómo va

  const S = {
    cat: null,
    mirado: false,       // se ha podido leer GitHub desde que se abrió
    leyendo: false,
    intento: 0,          // cuándo se intentó por última vez
    busy: new Map(),     // lo que está en marcha, por id
    cola: null,          // «Instalar todas» o «Actualizar las mías»
    ext: new Map(),      // cómo está cada extensión en el navegador
    ajustes: null,
    news: new Map(),     // lo que trae cada versión, ya leído
    despliega: new Set(),
    orden: [],           // el de la lista: no cambia mientras se instala
    mia: new Map(),
  };

  // ---------- textos ----------
  function fmtSize(b) {
    if (!b) return "";
    const u = ["B", "KB", "MB", "GB"];
    let i = 0;
    while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
    return (i >= 2 ? b.toFixed(1) : Math.round(b)).toString().replace(".", ",") + " " + u[i];
  }
  const junta = (l) => (l.length < 2 ? l[0] || "" : l.slice(0, -1).join(", ") + " y " + l.at(-1));
  const frase = (t) => (/[.!?…]$/.test(t) ? t : t + ".");
  function hace(seg) {
    const s = Math.max(0, Date.now() / 1000 - seg), n = (v, uno, varios) => `hace ${v} ${v === 1 ? uno : varios}`;
    if (s < 60) return "ahora mismo";
    if (s < 3600) return n(Math.floor(s / 60), "min", "min");
    if (s < 86400) return n(Math.floor(s / 3600), "hora", "horas");
    return n(Math.floor(s / 86400), "día", "días");
  }
  /** Un fallo tal como hay que contarlo. */
  const motivo = (e) => String(sinJerga((e && e.message) || e || "Algo no ha salido bien. Vuelve a intentarlo.")).replace(/^Error:\s*/, "");

  // Los avisos cortos se van solos; los que cuentan algo que hacer se quedan hasta cerrarlos.
  function toast(msg, kind = "ok", { detalle = "", accion = "", alPulsar } = {}) {
    msg = String(sinJerga(msg));
    const queda = !!(detalle || accion || msg.length > 90), t = document.createElement("div");
    t.className = `toast ${kind}${queda ? " queda" : ""}`;
    t.setAttribute("role", kind === "ok" ? "status" : "alert");
    t.innerHTML = ic(kind === "ok" ? "ok" : "err") + `<div><span>${esc(msg)}</span>${detalle ? `<small>${esc(detalle)}</small>` : ""}${accion ? `<button class="enl">${esc(accion)}</button>` : ""}</div>` +
      (queda ? `<button class="wb" data-quita title="Cerrar aviso">${ic("x")}</button>` : "");
    const fuera = () => { t.classList.add("out"); setTimeout(() => t.remove(), 300); };
    if (queda) t.querySelector("[data-quita]").addEventListener("click", fuera);
    if (accion) t.querySelector(".enl").addEventListener("click", () => { fuera(); alPulsar(); });
    const caja = $("#toasts");
    caja.appendChild(t);
    while (caja.children.length > 4) caja.firstElementChild.remove();
    if (!queda) setTimeout(fuera, kind === "ok" ? 4200 : 7000);
  }
  window.avisar = (t) => toast(t, "error");

  /** Llama a algo que solo puede salir bien o dar un motivo. Dice si ha ido bien. */
  async function prueba(f, antes = "") {
    try { await f(); return true; } catch (e) { toast(antes + motivo(e), "error"); return false; }
  }
  const openURL = (url) => prueba(() => api.OpenURL(url));

  // ---------- la lista ----------
  const lista = () => (S.cat && S.cat.tools) || [];
  const busca = (id) => lista().find((t) => t.id === id);
  const abrible = (t) => t.kind !== "setup" || t.open;
  const instalable = (t) => t.available && (!t.installed || t.update || t.broken || t.half);

  function ponLista(v) {
    const antes = new Map(lista().map((t) => [t.id, t.version]));
    S.cat = { ...(v || {}), tools: (v && v.tools) || [] };
    // Lo leído de «Qué trae» era de otra versión.
    for (const t of lista()) if (antes.has(t.id) && antes.get(t.id) !== t.version) { S.news.delete(t.id); S.despliega.delete(t.id); }
    colocaLista(true);
  }
  /** Primero lo que pide algo. Mientras se instala, nada cambia de sitio. */
  function colocaLista(ordena) {
    if (S.busy.size || S.cola) return;
    if (ordena || !S.orden.length) {
      const pide = (t) => (t.half || t.broken || t.update || t.restart ? 0 : 1);
      S.orden = lista().map((t, i) => [t.installed ? pide(t) : 0, i, t.id]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
    }
    S.mia = new Map(lista().map((t) => [t.id, t.installed]));
  }

  /** Lee GitHub. A mano, dice siempre cómo ha ido. */
  async function load({ mano = false } = {}) {
    if (S.leyendo) return;
    S.leyendo = true; S.intento = Date.now();
    $("#wb-refresh").classList.add("spin");
    avisos(); pie();
    let v;
    try { v = await api.Catalog(); } catch (e) { v = { ...(S.cat || {}), error: motivo(e) }; }
    S.leyendo = false;
    $("#wb-refresh").classList.remove("spin");
    S.mirado = !(v && v.error);
    ponLista(v);
    render();
    if (mano && S.mirado && !S.cat.setupUpdate && !lista().some((t) => t.update)) toast("Todo al día");
    if (mano && !S.mirado) $("#err-banner").scrollIntoView({ block: "nearest" });
    miraExtensiones();
  }
  /** Lo que cambia en este PC, sin internet. */
  async function refresca() {
    try {
      const v = await api.Local();
      if (v && S.cat && v.checked > (S.cat.checked || 0)) S.mirado = true; // se ha leído al ir a instalar
      S.cat = { ...v, tools: (v && v.tools) || [], error: S.cat && !S.mirado ? S.cat.error : "" };
    } catch { return; }
    colocaLista(false);
    render();
  }
  async function miraExtensiones() {
    const l = lista().filter((t) => t.installed && t.extension);
    if (!l.length) return;
    try { S.ext = new Map(((await api.Extensions()) || []).map((e) => [e.id, e])); } catch { S.ext = new Map(l.map((t) => [t.id, { estado: "nose" }])); } // no se sabe, y así se dice
    render();
  }
  async function leeAjustes() {
    try { S.ajustes = (await api.Settings()) || {}; } catch { return; }
    $("#desktop").checked = !!S.ajustes.escritorio;
    avisos();
  }

  function render() {
    const c = S.cat || { tools: [] }, vuelve = document.activeElement.closest?.(".tool") ? recuerda() : null;
    $("#ver").textContent = c.version ? "v" + c.version : "";
    $("#where").textContent = c.root ? "Se instala en " + c.root : "";

    const por = (id) => { const i = S.orden.indexOf(id); return i < 0 ? 1e3 : i; };
    const todas = [...c.tools].sort((a, b) => por(a.id) - por(b.id));
    const suya = (t) => S.mia.get(t.id) ?? t.installed;
    pinta($("#mias"), todas.filter(suya));
    pinta($("#otras"), todas.filter((t) => !suya(t)));
    const hayMias = todas.some(suya), hayOtras = todas.some((t) => !suya(t));
    $("#s-mias").hidden = !hayMias;
    $("#s-otras").hidden = !hayOtras && hayMias;
    $("#cab-otras").hidden = !hayOtras;
    $("#otras-t").textContent = hayMias ? "Para añadir" : "Todas";
    if (!todas.length) $("#otras").innerHTML = c.error ? "" : S.leyendo || !S.cat ? '<div class="skel"></div><div class="skel"></div><div class="skel"></div>' : '<div class="empty">Todavía no hay herramientas publicadas.</div>';
    const faltan = c.tools.filter((t) => t.available && !t.installed);
    $("#all").hidden = faltan.length < 2 || !!S.cola || S.busy.has(PROPIO);
    $("#all").textContent = "Instalar todas";
    avisos();
    for (const [id, p] of S.busy) if (id === PROPIO) paintSelf(p); else paintProgress(id, p);
    pie();
    if (vuelve) vuelve();
  }
  function pinta(caja, l) {
    if (l.length && !caja.dataset.vista) { caja.dataset.vista = 1; caja.classList.add("first"); setTimeout(() => caja.classList.remove("first"), 1200); }
    caja.innerHTML = l.map(card).join("");
    l.forEach((t, i) => { caja.children[i].style.animationDelay = i * 40 + "ms"; });
  }

  /** Lo de arriba: de uno en uno, lo que más importa. Lo que ha fallado se ve siempre. */
  function avisos() {
    const c = S.cat || { tools: [] }, puestas = c.tools.filter((t) => t.installed);
    $("#err-banner").hidden = !c.error;
    $("#err-title").textContent = c.tools.length ? "No se ha podido mirar si hay versiones nuevas" : "No se ha podido leer la lista de herramientas";
    $("#err-text").textContent = c.error ? frase(c.error) + (c.checked ? ` Lo de abajo es lo que se sabía ${hace(c.checked)}.` : puestas.length ? " Abajo está lo que tienes instalado." : "") : "";

    const yo = S.busy.get(PROPIO);
    $("#self-banner").hidden = !c.setupUpdate && !yo;
    if (!yo) $("#self-text").textContent = c.setupUpdate ? `Tienes la ${c.version} y está la ${c.setupLatest}.` : "";
    const go = $("#self-go"), espera = !yo && (S.busy.size > 0 || !!S.cola);
    go.textContent = yo ? "Cancelar" : "Actualizar";
    go.className = "btn sm " + (yo ? "ghost" : "primary");
    go.disabled = espera || !!(yo && yo.total && yo.done >= yo.total);
    go.title = espera ? "Cuando acabe lo que se está instalando" : "";
    $("#self-que").setAttribute("aria-expanded", S.despliega.has(PROPIO));
    $("#self-news").hidden = !S.despliega.has(PROPIO);
    $("#self-news").innerHTML = novedades(PROPIO, "");

    const ups = puestas.filter((t) => t.update), sub = $("#hero-sub");
    sub.textContent = !puestas.length ? "Elige qué instalar. Se descargan de GitHub y se actualizan desde aquí."
      : S.leyendo ? "Mirando si hay algo nuevo…" : ups.length === 1 && !S.cola ? `Hay una versión nueva de ${ups[0].name}.` : S.mirado && !ups.length && !c.setupUpdate ? "Todo al día." : "";
    sub.hidden = !sub.textContent;
    $("#nuevas").hidden = ups.length < 2 || !!S.cola || !!yo; // si es una sola, está la primera con su botón
    $("#nuevas-t").textContent = `${ups.length} por actualizar`;
    $("#nuevas-cuales").textContent = junta(ups.map((t) => t.name));
    $("#mias-go").textContent = `Actualizar las mías (${ups.length})`;
    $("#mias-go").disabled = ups.every((t) => S.busy.has(t.id));

    $("#ofrece").hidden = !(S.ajustes && S.ajustes.ofrecer) || !!c.error || !!c.setupUpdate || ups.length > 0 || !puestas.length || S.busy.size > 0 || !!S.cola;
  }
  function pie() {
    const c = S.cat || {};
    $("#mirado").textContent = S.leyendo ? "Mirando si hay algo nuevo…" : !c.checked || !S.intento ? "" : S.mirado ? `Mirado ${hace(c.checked)}` : `Sin mirar desde ${hace(c.checked)}`;
  }

  // ---------- una ficha ----------
  const enCola = (id) => !!S.cola && S.cola.faltan.has(id);

  function card(t) {
    const icon = ICONS[t.id] ? `<img class="tool-ic" src="${ICONS[t.id]}" alt="">` : '<div class="tool-ic blank"></div>';
    const chip = (clase, texto, titulo = "") => `<span class="chip ${clase}"${titulo ? ` title="${esc(titulo)}"` : ""}>${texto}</span>`;
    let et;
    if (enCola(t.id)) et = chip("", S.cola.bajadas.has(t.id) ? "Bajada, esperando su turno" : "En cola");
    else if (t.broken) et = chip("bad", ic("err") + "Falta el programa");
    else if (t.half) et = chip("up", "A medias");
    else if (t.update) et = chip("up", `${esc(t.installedVersion)} → ${esc(t.version)}`);
    else if (t.installed) et = S.mirado ? chip("ok", `${ic("ok")}Instalado · ${esc(t.installedVersion)}`) : chip("", `Instalado · ${esc(t.installedVersion)}`, "No se ha podido mirar si hay una más nueva");
    else et = chip("", `${esc(t.version)}${t.size ? " · " + fmtSize(t.size) : ""}`);

    const quieta = S.busy.has(PROPIO) || enCola(t.id) ? " disabled" : "";
    const p = principal(t);
    const abierta = S.despliega.has(t.id);
    const que = t.update && !t.broken ? `<button class="enl" data-act="que" aria-expanded="${abierta}">Qué trae</button>` : "";
    const boton = p ? `<button class="btn ${p.clase} sm" data-act="${p.act}"${p.titulo ? ` title="${esc(p.titulo)}"` : ""}${quieta}>${ic(p.icono)}${esc(p.texto)}</button>` : "";
    const nota = notaDe(t);

    return `<article class="tool${t.update ? " has-update" : ""}" data-id="${esc(t.id)}" aria-label="${esc(t.name)}">
      <div class="tool-top">
        ${icon}
        <div class="tool-txt">
          <div class="tool-name"><h3>${esc(t.name)}</h3>${et}</div>
          <div class="tool-sum">${esc(t.summary || "")}</div>
        </div>
        <div class="tool-act">${que}${boton}<button class="ibtn" data-act="menu" title="Más de ${esc(t.name)}" aria-haspopup="menu">${ic("mas")}</button></div>
      </div>
      ${nota ? `<div class="tool-nota${nota.suave ? " suave" : ""}"><span>${esc(nota.texto)}</span>${nota.act ? `<button class="enl" data-act="${nota.act}">${esc(nota.boton)}</button>` : ""}</div>` : ""}
      ${abierta ? `<div class="news">${novedades(t.id, t.notes)}<button class="enl" data-act="que">Ocultar</button></div>` : ""}
      <div class="prog">
        <div class="prog-bar indet"><i></i></div>
        <div class="prog-row"><span class="prog-t" role="status">Conectando con GitHub…</span><span class="grow"></span><button class="enl" data-act="cancel">Cancelar</button></div>
      </div>
    </article>`;
  }

  /** El botón de cada ficha: lo que toca hacer ahora con ella. */
  function principal(t) {
    if (!t.installed) return t.available ? { act: "install", clase: "primary", icono: "down", texto: "Instalar" } : null;
    if (t.broken) return t.available ? { act: "install", clase: "amber", icono: "redo", texto: "Reparar", titulo: "Vuelve a descargarla en su sitio" } : null;
    if (t.half) return t.available ? { act: "install", clase: "amber", icono: "redo", texto: "Terminar" } : null;
    if (t.update) return { act: "install", clase: "amber", icono: "up", texto: "Actualizar" };
    if (t.restart) return { act: "restart", clase: "amber", icono: "redo", texto: "Reiniciar" };
    if (abrible(t)) return { act: "open", clase: "primary", icono: "open", texto: "Abrir" };
    const e = S.ext.get(t.id);
    if (e && e.estado === "falta") return { act: "ext", clase: "amber", icono: "open", texto: "Hacerlo ahora" };
    if (e && e.estado === "apagada") return { act: "ver", clase: "amber", icono: "open", texto: "Encenderla" };
    const n = e && navegadorDe(e);
    return { act: "ver", clase: "primary", icono: "open", texto: "Ver en " + (n ? n.nombre : "el navegador"), titulo: "Abre la página de extensiones" };
  }
  /** Una línea de más, solo cuando hay algo que saber. */
  function notaDe(t) {
    if (S.busy.has(t.id) || enCola(t.id) || !t.installed) return null;
    if (t.broken) return { texto: "Está apuntada como instalada, pero su programa ya no está." };
    if (t.half) return { texto: "Se quedó a medio instalar." };
    if (t.restart && !t.update) return { texto: "Tienes abierta la versión de antes. Al reiniciarla se usa la nueva." };
    const e = t.extension && S.ext.get(t.id);
    if (e && e.estado === "falta") {
      const donde = (e.navegadores || []).length === 1 ? e.navegadores[0].nombre : "el navegador";
      // Con ventana, sirve también sin la extensión: se dice, pero no se insiste.
      return abrible(t) ? { texto: `Su extensión no está puesta en ${donde}.`, act: "ext", boton: "Ponerla", suave: true } : { texto: `Le falta un paso: poner su extensión en ${donde}.` };
    }
    if (e && e.estado === "apagada") return { texto: `Su extensión está apagada en ${junta(e.donde || [])}.`, ...(abrible(t) ? { act: "ver", boton: "Encenderla", suave: true } : {}) };
    if (e && e.estado === "nose") return { texto: "No he podido ver si su extensión está puesta en el navegador.", act: "ext", boton: "Cómo se pone", suave: true };
    if (t.skipped) return { texto: `Has vuelto a la ${t.installedVersion}. Cuando quieras la ${t.version}, está en su menú ⋮.`, suave: true };
    return null;
  }
  const navegadorDe = (e) => { const l = e.navegadores || []; return l.find((n) => (e.donde || []).includes(n.nombre)) || l[0]; };

  // ---------- qué trae cada versión ----------
  function novedades(id, web) {
    const n = S.news.get(id);
    if (!n) return "";
    if (n.leyendo) return '<p class="flojo">Un momento…</p>';
    const enlace = web ? ' <button class="enl" data-act="web">Verlo en GitHub</button>' : "";
    if (n.mal) return `<p class="flojo">${esc(n.mal)} <button class="enl" data-act="otra">Reintentar</button></p>`;
    if (!n.l.length) return `<p class="flojo">No hay nada apuntado de esta versión.${enlace}</p>`;
    return n.l.map((v) => `<h4>Versión ${esc(v.version)}</h4><ul>${(v.cambios || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`).join("");
  }
  async function leeNovedades(id) {
    S.news.set(id, { leyendo: true });
    render();
    try { S.news.set(id, { l: (await api.News(id)) || [] }); } catch (e) { S.news.set(id, { mal: motivo(e) }); }
    render();
  }
  function despliega(id) {
    if (S.despliega.delete(id)) return render();
    S.despliega.add(id);
    if (S.news.get(id)?.l) render(); else leeNovedades(id);
  }

  // ---------- el menú ⋮ ----------
  let menu = null;
  function cierraMenu(foco = true) {
    if (!menu) return;
    const m = menu; menu = null;
    m.caja.remove();
    if (foco) $(`.tool[data-id="${CSS.escape(m.id)}"] [data-act=menu]`)?.focus({ preventScroll: true });
  }
  function abreMenu(id, x, y) {
    const t = busca(id);
    if (!t) return;
    cierraMenu(false);
    const p = principal(t), op = [], pon = (act, texto, clase = "") => op.push(`<button role="menuitem" data-act="${act}" class="${clase}">${esc(texto)}</button>`);
    const libre = !S.busy.has(id) && !S.busy.has(PROPIO) && !enCola(id);
    if (t.installed && !t.broken && abrible(t) && (!p || p.act !== "open")) pon("open", "Abrir");
    if (t.available && !t.update) pon("que", S.despliega.has(id) ? "Ocultar qué trae" : t.installed && !t.skipped ? `Qué trajo la ${t.version}` : "Qué trae");
    pon("como", "Cómo se usa");
    if (t.installed && t.extension && !t.broken) pon("ext", "Ponerla en el navegador…");
    if (libre && t.installed && t.available) {
      if (t.skipped) pon("install", `Actualizar a la ${t.version}`);
      if (!t.update && !t.broken && !t.half && !t.skipped) pon("install", "Reinstalar");
      if (t.prev && !t.broken && !t.half) pon("atras", `Volver a la ${t.prev}…`);
    }
    if (libre && t.installed) pon("uninstall", "Desinstalar…", "mal");
    const caja = document.createElement("div");
    caja.className = "menu"; caja.setAttribute("role", "menu"); caja.setAttribute("aria-label", t.name);
    caja.innerHTML = op.join("");
    $(".app").appendChild(caja);
    const r = caja.getBoundingClientRect();
    caja.style.left = Math.max(8, Math.min(x - (y.alto ? r.width : 0), innerWidth - r.width - 8)) + "px";
    const abajo = y.abajo ?? y, arriba = y.arriba ?? y;
    caja.style.top = (abajo + r.height + 8 <= innerHeight ? abajo : Math.max(8, arriba - r.height)) + "px";
    menu = { id, caja };
    caja.querySelector("button").focus({ preventScroll: true });
    caja.addEventListener("click", (e) => {
      const b = e.target.closest("[data-act]");
      if (b) { cierraMenu(); haz(b.dataset.act, id); }
    });
  }
  addEventListener("pointerdown", (e) => { if (menu && !e.target.closest(".menu, [data-act=menu]")) cierraMenu(false); }, true);
  addEventListener("resize", () => cierraMenu(false));
  $("#v-herramientas").addEventListener("scroll", () => cierraMenu(false));
  addEventListener("keydown", (e) => {
    if (!menu) return;
    const l = [...menu.caja.querySelectorAll("button")], i = l.indexOf(document.activeElement);
    const va = { ArrowDown: (i + 1) % l.length, ArrowUp: (i - 1 + l.length) % l.length, Home: 0, End: l.length - 1 }[e.key];
    if (va !== undefined) { e.preventDefault(); l[va].focus(); }
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopImmediatePropagation(); cierraMenu(); }
  }, true);

  // ---------- cómo va ----------
  rt.EventsOn("progress", (p) => {
    const b = p && S.busy.get(p.id);
    if (!b) return;
    const now = performance.now();
    if (b.fase !== p.fase || b.t0 === undefined || p.done < b.d0) { b.t0 = now; b.d0 = p.done; b.speed = 0; }
    const secs = (now - b.t0) / 1000;
    if (secs > 0.5) b.speed = (p.done - b.d0) / secs;
    b.done = p.done; b.total = p.total; b.fase = p.fase || "";
    if (p.id === PROPIO) paintSelf(b); else paintProgress(p.id, b);
  });

  /** [qué se dice, si se puede cancelar] */
  function cuenta(id, b) {
    const t = busca(id), n = t ? t.name : "";
    switch (b.fase) {
      case "reconecta": return ["Se ha cortado la conexión. Reconectando…", true];
      case "espera": return [`Esperando a que cierres ${n}…`, true];
      case "cierra": return [`Cerrando ${n}… Si te pregunta algo, contéstale.`, true];
      case "admin": return [`${n} está abierto como administrador: ciérralo tú y sigo.`, true];
      case "copia": return ["Guardando una copia de sus ajustes…", false];
      case "instala": return [t && t.asks ? "Instalando… Si se abre una ventana, sigue sus pasos." : "Instalando…", false];
      case "quita": return ["Desinstalando…", false];
    }
    if (!b.total) return ["Conectando con GitHub…", true];
    if (b.done >= b.total) return ["Comprobando que ha llegado bien…", false];
    return [`${fmtSize(b.done)} de ${fmtSize(b.total)}` + (b.speed ? ` · ${fmtSize(b.speed)}/s` : ""), true];
  }
  function paintProgress(id, b) {
    const el = $(`.tool[data-id="${CSS.escape(id)}"]`);
    if (!el) return;
    el.classList.add("busy");
    el.querySelectorAll(".tool-act .btn").forEach((x) => (x.disabled = true));
    const [texto, para] = cuenta(id, b), bar = el.querySelector(".prog-bar"), mide = b.total > 0 && b.done < b.total && (!b.fase || b.fase === "reconecta");
    bar.classList.toggle("indet", !mide);
    bar.querySelector("i").style.width = mide ? ((b.done / b.total) * 100).toFixed(1) + "%" : "";
    const txt = el.querySelector(".prog-t");
    if (txt.textContent !== texto) txt.textContent = texto;
    el.querySelector("[data-act=cancel]").hidden = !para;
  }
  function paintSelf(b) {
    const [texto] = cuenta(PROPIO, b);
    $("#self-text").textContent = b.total && b.done >= b.total ? "Ya está. Se reinicia solo…" : texto;
    $("#self-go").disabled = !!(b.total && b.done >= b.total);
  }

  // ---------- instalar ----------
  /** Si alguna está abierta, qué se hace con ella. null: mejor no hacer nada. */
  async function preguntaAbiertas(ids) {
    let abiertas = [];
    if (ids.length) try { abiertas = (await api.OpenOnes(ids)) || []; } catch { }
    const n = abiertas.map((id) => busca(id)?.name).filter(Boolean);
    if (!n.length) return "";
    const varias = n.length > 1;
    return abre({
      titulo: `${junta(n)} ${varias ? "están abiertos" : "está abierto"}`,
      cuerpo: `<p>Para ponerle${varias ? "s" : ""} la versión nueva hay que cerrarlo${varias ? "s" : ""} un momento. ¿${varias ? "Los" : "Lo"} cierro y ${varias ? "los" : "lo"} vuelvo a abrir? Si tiene${varias ? "n" : ""} algo a medias, te preguntará${varias ? "n" : ""} antes.</p>`,
      botones: [{ texto: varias ? "Cuando los cierre yo" : "Cuando lo cierre yo", valor: "luego" }, { texto: "Ahora", valor: "cerrar", clase: "primary", foco: true }],
    });
  }

  /** Pone algo en marcha en una ficha y cuenta cómo acaba. Devuelve lo que ha contestado Go, o { mal }. */
  async function enMarcha(id, haz, { callado = false, fase = "" } = {}) {
    if (S.busy.has(id)) return { cancelled: true };
    const n = busca(id)?.name || "TurboSETUP", b = { fase };
    S.busy.set(id, b);
    render();
    let r;
    try { r = (await haz()) || {}; } catch (e) { r = { mal: motivo(e) }; }
    S.busy.delete(id);
    if (!callado) {
      if (r.mal) toast(`${n}: ${r.mal}`, "error", { accion: "Reintentar", alPulsar: () => enMarcha(id, haz, { fase }).then(alAcabar) });
      else if (r.offline) toast(r.message, "error", { accion: "Reintentar", alPulsar: () => enMarcha(id, haz, { fase }).then(alAcabar) });
      else if (r.message && !r.cancelled) toast(r.message, "ok", { detalle: r.detail });
    }
    return r;
  }
  async function alAcabar(id) {
    await refresca();
    miraExtensiones();
    leeAjustes();
    if (typeof id === "string") enseña(id);
  }

  async function install(id) {
    const t = busca(id);
    if (!t || S.busy.has(id)) return;
    const nueva = !t.installed, abierta = t.installed ? await preguntaAbiertas([id]) : "";
    if (abierta === null) return;
    const r = await enMarcha(id, () => api.Install(id, $("#desktop").checked, abierta));
    S.despliega.delete(id); S.news.delete(id);
    await alAcabar(nueva && !r.mal && !r.offline && !r.cancelled ? id : null);
  }

  /** Varias de una vez: se bajan todas, luego se instalan las que van solas y al final las que
      preguntan algo, para no tener que estar pendiente. */
  async function instalaVarias(ids, verbo) {
    if (S.cola || !ids.length) return;
    const abierta = await preguntaAbiertas(ids.filter((id) => busca(id)?.installed));
    if (abierta === null || S.cola) return;
    const q = S.cola = { faltan: new Set(ids), bajadas: new Set(), para: false, ahora: null, hechas: [], mal: [], pegas: [], sinRed: "" };
    const nombre = (id) => busca(id)?.name || id;
    const uno = async (id, haz) => {
      q.ahora = id;
      // Puede que ya se haya instalado a mano mientras esperaba.
      if (!busca(id) || !instalable(busca(id)) || S.busy.has(id)) { q.faltan.delete(id); return null; }
      q.faltan.delete(id);
      const r = await enMarcha(id, haz, { callado: true });
      if (r.offline) { q.sinRed = r.message; q.faltan.add(id); } else if (r.mal) q.mal.push([nombre(id), r.mal]);
      return r.mal || r.offline || r.cancelled ? null : r;
    };
    const marcha = (titulo, sub) => { $("#marcha").hidden = false; $("#marcha-t").textContent = titulo; $("#marcha-sub").textContent = sub; };
    let i = 0;
    for (const id of ids) {
      if (q.para || q.sinRed) break;
      marcha(`Bajando ${++i} de ${ids.length}`, nombre(id));
      if (await uno(id, () => api.Prepare(id))) { q.bajadas.add(id); q.faltan.add(id); }
    }
    // Con la conexión cortada, lo que ya está bajado se instala igual.
    const listas = ids.filter((id) => q.bajadas.has(id)), solas = listas.filter((id) => !busca(id)?.asks), conmigo = listas.filter((id) => busca(id)?.asks);
    i = 0;
    for (const id of [...solas, ...conmigo]) {
      if (q.para) break;
      i++;
      const resto = conmigo.length - conmigo.indexOf(id);
      if (conmigo.includes(id)) { marcha("Ahora te toca a ti", `${nombre(id)} te enseña sus pasos o te pide permiso${resto > 1 ? `. Quedan ${resto}` : ""}`); $(`.tool[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" }); }
      else marcha(`Instalando ${i} de ${listas.length}`, nombre(id));
      const r = await uno(id, () => api.Install(id, $("#desktop").checked, abierta));
      if (r) { q.hechas.push(nombre(id)); if (r.detail) q.pegas.push(`${nombre(id)}: ${r.detail}`); }
      await refresca();
    }
    S.cola = null;
    $("#marcha").hidden = true;
    ids.forEach((id) => { S.despliega.delete(id); S.news.delete(id); });
    await alAcabar();
    // Un solo resumen de todo.
    const l = [q.hechas.length ? `${verbo}: ${junta(q.hechas)}.` : ""], quedan = ids.filter((id) => q.faltan.has(id)).map(nombre);
    if (q.sinRed) l.push(`${frase(q.sinRed)} Se queda${quedan.length > 1 ? "n" : ""} sin hacer: ${junta(quedan)}.`);
    const texto = l.filter(Boolean).join(" "), detalle = [...q.mal.map(([n, m]) => `${n}: ${m}`), ...q.pegas].join("\n");
    if (q.sinRed || q.mal.length) toast(texto || "No se ha podido con todas.", "error", { detalle, accion: "Reintentar", alPulsar: () => instalaVarias(ids.filter((id) => busca(id) && instalable(busca(id))), verbo) });
    else if (texto) toast(texto, "ok", { detalle });
  }
  function parar() {
    if (!S.cola) return;
    S.cola.para = true;
    if (S.cola.ahora) api.Cancel(S.cola.ahora);
    $("#marcha-t").textContent = "Parando…";
    $("#marcha-sub").textContent = S.busy.size ? "Acaba lo que tiene entre manos y para" : "";
  }

  // ---------- volver a la versión anterior ----------
  async function atras(id) {
    const t = busca(id), boveda = id === "turbovault", nav = t.extension && !abrible(t);
    let abierta = [];
    try { abierta = (await api.OpenOnes([id])) || []; } catch { }
    const si = await abre({
      titulo: `¿Volver a la ${t.prev}?`,
      cuerpo: `<p>${esc(t.name)} pasa de la ${esc(t.installedVersion)} a la ${esc(t.prev)}. ${nav ? "Sus ajustes están en el navegador y no se tocan. Después, recárgala en su página de extensiones." : "Antes se guarda una copia de sus ajustes, por si la versión vieja no entiende algo de lo nuevo."}</p>
        ${boveda ? "<p><b>Tu bóveda se copia y no se toca.</b> Si la has usado con la versión nueva, puede que la vieja no sepa abrirla. No pierdes nada: vuelve a actualizar y se abre.</p>" : ""}
        ${abierta.length ? `<p>Está abierto: se cierra y se vuelve a abrir.</p>` : ""}
        <p>No te volverá a pedir la ${esc(t.version)}. Cuando la quieras, está en su menú ⋮.</p>
        ${boveda ? '<label class="marca"><input type="checkbox" id="at-leido"><i></i><span>Lo he leído</span></label>' : ""}`,
      botones: [{ texto: "Cancelar", foco: true }, { texto: `Volver a la ${t.prev}`, valor: true, clase: "primary" }],
      alMontar(tarjeta) {
        const c = tarjeta.querySelector("#at-leido"), b = tarjeta.querySelector('[data-b="1"]');
        if (c) { b.disabled = true; c.addEventListener("change", () => { b.disabled = !c.checked; }); }
      },
    });
    if (!si) return;
    await enMarcha(id, () => api.GoBack(id));
    alAcabar();
  }

  // ---------- desinstalar ----------
  function queSeQuita(t) {
    if (t.broken && t.kind === "setup") return "Falta su programa: se vuelve a bajar un momento para que quite todo lo que dejó puesto.";
    if (t.id === "turbomenu") return "Se quita «Turbo» del clic derecho y el programa.";
    if (t.extension) return `Se quita el programa y la copia de la extensión. Después, quita también ${t.name} en la página de extensiones de tu navegador.`;
    return "Se borra el programa y sus accesos directos.";
  }
  async function quitar(id) {
    const t = busca(id);
    let d;
    try { d = await api.UninstallInfo(id); } catch { }
    d = { abierta: false, que: "", bytes: 0, confirma: "", ...d, carpetas: (d && d.carpetas) || [] };
    const hay = d.carpetas.length > 0;
    const r = await abre({
      titulo: `¿Desinstalar ${t.name}?`,
      cuerpo: `<p>${esc(queSeQuita(t))}${d.abierta ? " Está abierto: se cierra antes, y si tiene algo a medias te preguntará." : ""}</p>` +
        (hay ? `<label class="marca"><input type="checkbox" id="un-datos"><i></i><span>Borrar también ${esc(d.que)}${d.bytes ? ` (${fmtSize(d.bytes)})` : ""}<small>Van a la papelera. Si no lo marcas, se quedan en ${esc(junta(d.carpetas))}</small></span></label>` : ""),
      botones: [{ texto: "Cancelar", foco: true }, { texto: d.abierta ? "Cerrar y desinstalar" : "Desinstalar", clase: "danger-solid", valor: (x) => ({ datos: !!x.querySelector("#un-datos")?.checked }) }],
    });
    if (!r) return;
    if (r.datos && d.confirma) {
      const s = await abre({
        titulo: `¿Borrar ${d.que}?`,
        cuerpo: `<p>${esc(d.confirma)}</p>`,
        botones: [{ texto: "No, dejarlos", valor: "no", foco: true }, { texto: "Borrar y desinstalar", valor: "si", clase: "danger-solid" }],
      });
      if (!s) return;
      r.datos = s === "si";
    }
    await enMarcha(id, () => api.Uninstall(id, d.abierta, r.datos), { fase: d.abierta ? "cierra" : "quita" });
    alAcabar();
  }

  // ---------- cerrar con algo en marcha ----------
  let preguntando = false;
  async function salir(seguro) {
    if (seguro !== true && !S.busy.size && !S.cola) return rt.Quit();
    if (preguntando) return;
    preguntando = true;
    const n = [...S.busy.keys()].map((id) => busca(id)?.name || "TurboSETUP");
    const si = await abre({
      titulo: "¿Cerrar TurboSETUP?",
      cuerpo: `<p>Todavía está con ${esc(junta(n) || "algo")}. Si cierras ahora, la descarga se pierde y lo que se esté instalando puede quedarse a medias.</p>`,
      botones: [{ texto: "Cerrar igualmente", valor: true }, { texto: "Seguir", clase: "primary", foco: true }],
    });
    preguntando = false;
    if (si) api.CerrarYa();
  }
  rt.EventsOn("cerrar", () => salir(true)); // Alt+F4: Go ya sabe que hay algo a medias

  // ---------- llegar a una en concreto ----------
  function enseña(id) {
    const el = $(`.tool[data-id="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    el.classList.remove("resalta"); void el.offsetWidth; el.classList.add("resalta");
    el.querySelector(".tool-act .btn")?.focus({ preventScroll: true });
  }
  function llega(l) {
    if (!l || (!l.ver && !l.nuevas)) return;
    $("[data-ir=herramientas]").click();
    if (l.ver) enseña(l.ver); else $("#v-herramientas").scrollTop = 0;
  }
  rt.EventsOn("ver", async (l) => { await load(); llega(l); });
  rt.EventsOn("aviso", (t) => toast(t, "error"));

  // ---------- qué hace cada botón ----------
  function haz(act, id) {
    const t = busca(id);
    if (!t) return;
    switch (act) {
      case "install": return install(id);
      case "cancel": return api.Cancel(id);
      case "uninstall": return quitar(id);
      case "atras": return atras(id);
      case "que": return despliega(id);
      case "otra": return leeNovedades(id);
      case "web": return openURL(t.notes);
      case "como": return openURL(t.help);
      case "ext": return window.Setup.extension(id);
      case "open": return prueba(() => api.Open(id), t.name + ": ");
      case "restart": return enMarcha(id, () => api.Restart(id), { fase: "cierra" }).then(alAcabar);
      case "ver": {
        const n = S.ext.get(id) && navegadorDe(S.ext.get(id));
        return n ? prueba(() => api.OpenExtensionPage(id, n.id)) : window.Setup.extension(id);
      }
    }
  }
  $("#v-herramientas").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"), ficha = b && b.closest(".tool");
    if (!ficha) return;
    if (b.dataset.act !== "menu") return haz(b.dataset.act, ficha.dataset.id);
    if (menu && menu.id === ficha.dataset.id) return cierraMenu();
    const r = b.getBoundingClientRect();
    abreMenu(ficha.dataset.id, r.right, { alto: true, abajo: r.bottom + 4, arriba: r.top - 4 });
  });
  document.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const f = e.target.closest(".tool");
    if (f && !window.Dialogo.hay()) abreMenu(f.dataset.id, e.clientX, e.clientY);
  });

  $("#all").addEventListener("click", () => instalaVarias(S.orden.filter((id) => busca(id) && busca(id).available && !busca(id).installed), "Instaladas"));
  $("#mias-go").addEventListener("click", () => {
    const l = S.orden.filter((id) => busca(id)?.update && !S.busy.has(id));
    if (l.length === 1) install(l[0]); else instalaVarias(l, "Actualizadas"); // la otra ya está en ello
  });
  $("#marcha-para").addEventListener("click", parar);
  $("#self-que").addEventListener("click", () => despliega(PROPIO));
  $("#self-news").addEventListener("click", (e) => { if (e.target.closest("[data-act=otra]")) leeNovedades(PROPIO); });
  $("#self-go").addEventListener("click", async () => {
    if (S.busy.has(PROPIO)) return api.Cancel(PROPIO);
    await enMarcha(PROPIO, () => api.UpdateSelf());
    render();
  });
  $("#of-si").addEventListener("click", () => ponAvisos(true));
  $("#of-no").addEventListener("click", () => ponAvisos(false));
  async function ponAvisos(si) {
    if (await prueba(async () => { S.ajustes = await api.SetAlerts(si); }) && si) toast("Hecho. Te aviso cuando salga algo nuevo");
    avisos();
  }
  $("#desktop").addEventListener("change", (e) => prueba(() => api.SetDesktop(e.target.checked)));
  $("#err-retry").addEventListener("click", () => load({ mano: true }));
  $("#wb-refresh").addEventListener("click", () => load({ mano: true }));
  $("#wb-ajustes").addEventListener("click", () => window.Setup.ajustes());
  $("#where").addEventListener("click", () => prueba(() => api.OpenFolder()));
  $("#repo").addEventListener("click", () => openURL((S.cat && S.cat.repo) || "https://github.com/warmasster/tools"));
  $("#wb-min").addEventListener("click", () => rt.WindowMinimise());
  $("#wb-close").addEventListener("click", salir);
  addEventListener("keydown", (e) => { if (e.key === "F5") { e.preventDefault(); if (!window.Dialogo.hay()) load({ mano: true }); } });

  // Al volver a la ventana: lo de este PC, y si hace rato, también GitHub.
  const RATO = 30 * 60e3;
  let ultima = Date.now();
  addEventListener("focus", async () => {
    if (S.busy.size || S.cola || S.leyendo) return;
    if (Date.now() - S.intento > RATO) return load();
    if (Date.now() - ultima < 3000) return;
    ultima = Date.now();
    await refresca();
    miraExtensiones();
  });
  setInterval(() => { if (!document.hidden) { pie(); if (S.cat && S.cat.error) avisos(); } }, 30e3);

  // Lo que usan las demás pantallas (extension.js, ajustes.js y aspecto-editor.js).
  window.Setup = {
    api, rt, toast, esc, ICONS, fmtSize, junta, motivo, prueba, busca, enseña, instalaVarias, ponAvisos, alAcabar, leeAjustes,
    extensionDe: (id) => S.ext.get(id), miraExtensiones,
    ajustesDe: () => S.ajustes, herramientas: lista, ventanitaAbierta: () => window.Dialogo.hay(),
  };

  (async () => {
    render();
    leeAjustes();
    // Primero lo que ya se sabe, que sale al momento; luego, si hay algo nuevo.
    try { const v = await api.Local(); if (v && (v.tools || []).length) { ponLista(v); render(); } } catch { }
    let l = null;
    try { l = await api.Arranque(); } catch { }
    if (l && l.ver && busca(l.ver)) llega(l);
    await load();
    if (!window.Dialogo.hay() && !S.busy.size) llega(l);
  })();
})();
