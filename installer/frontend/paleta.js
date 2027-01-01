/* Calcula todos los colores de las Turbo a partir de unos pocos ajustes, de forma que siempre se lean.
   No toca la pantalla: recibe lo elegido y devuelve lo que se guarda. Con los ajustes de fábrica no cambia nada. */
window.Paleta = (() => {
  "use strict";
  // ---------- color: sRGB ↔ OKLCH (claridad, viveza y tono, tal como los ve el ojo) ----------
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  function lch(hex) {
    const [r, g, b] = rgb(hex).map(lin);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(A, B), h: Math.atan2(B, A) };
  }
  function crudo({ l, c, h }) {
    const A = c * Math.cos(h), B = c * Math.sin(h);
    const L = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3, M = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3, S = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
  }
  /** A «#rrggbb». Si el color no existe en pantalla, se le quita viveza hasta que exista. */
  function hex(o) {
    const x = { l: Math.min(1, Math.max(0, o.l)), c: o.c, h: o.h };
    let v = crudo(x);
    for (let i = 0; i < 40 && v.some((n) => n < -0.0005 || n > 1.0005); i++) { x.c *= 0.9; v = crudo(x); }
    return "#" + v.map((n) => Math.round(gam(Math.min(1, Math.max(0, n))) * 255).toString(16).padStart(2, "0")).join("");
  }
  const lum = (h) => { const [r, g, b] = rgb(h).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  /** Contraste entre dos colores, de 1 a 21. Para leer hace falta 4,5. */
  const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  /** Mueve la claridad de un color hasta que contraste con todos los fondos lo que se pide. */
  function legible(color, fondos, pide, claro) {
    const o = lch(color), peor = (l) => Math.min(...fondos.map((f) => contraste(hex({ ...o, l }), f)));
    if (peor(o.l) >= pide) return color;
    let a = o.l, b = claro ? 0 : 1; // con fondo claro se oscurece; con fondo oscuro se aclara
    if (peor(b) < pide) return hex({ ...o, l: b });
    for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (peor(m) >= pide) b = m; else a = m; }
    return hex({ ...o, l: b });
  }
  /** El tono que da justo ese contraste sobre los fondos (para los textos secundarios). */
  function justo(o, fondos, pide, claro) {
    let a = Math.max(...fondos.map((f) => lch(f).l)), b = claro ? 0 : 1;
    if (claro) a = Math.min(...fondos.map((f) => lch(f).l));
    for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (Math.min(...fondos.map((f) => contraste(hex({ ...o, l: m }), f))) >= pide) b = m; else a = m; }
    return hex({ ...o, l: b });
  }

  // ---------- lo de fábrica (igual que en tinta.css: lo comprueba el QA) ----------
  const FABRICA = {
    "--bg": "#101216", "--bg2": "#13151a", "--panel": "#171a20", "--panel2": "#1e222a", "--alto": "#262b34", "--brd": "#2c313b", "--brd2": "#414856",
    "--txt": "#eef0f3", "--muted": "#b3b8c2", "--dim": "#8d94a1", "--sobre": "#101216", "--ok": "#62d49c", "--warn": "#f0b849", "--bad": "#ff8f85", "--rojo": "#b3261e",
    "--acento": "#eef0f3", "--acento2": "#ffffff", "--sobre-est": "#101216", "--vivo": "#ffffff", "--bola": "#ffffff", "--velo": "#ffffff", "--hueco": "#000000", "--tapa": "#0a0b0e",
    "--g1": "#eef0f3", "--g2": "#c3c8d1", "--g3": "#a2a9b5", "--g4": "#7f8796", "--g5": "#636b7a", "--g6": "#434a57",
  };
  const AJUSTES = { estilo: "tinta", fondo: "#101216", acento: "", texto: "", contraste: 0, capas: 1, lineas: 1, curva: 1, sombra: 0, letra: "", zoom: 1, quieto: false, fino: {} };

  const ESTILOS = [
    { id: "tinta", nombre: "Tinta", a: {} },
    { id: "carbon", nombre: "Carbón", a: { fondo: "#000000", capas: 1.15 } },
    { id: "papel", nombre: "Papel", a: { fondo: "#f4f2ed" } },
    { id: "nieve", nombre: "Nieve", a: { fondo: "#ffffff", acento: "#1f5eff", curva: 1.6 } },
    { id: "pizarra", nombre: "Pizarra", a: { fondo: "#121924", acento: "#8ab8ff" } },
    { id: "bosque", nombre: "Bosque", a: { fondo: "#0f1713", acento: "#86d6a6" } },
    { id: "vino", nombre: "Vino", a: { fondo: "#1b1015", acento: "#f59ab3", curva: 1.6 } },
    { id: "cafe", nombre: "Café", a: { fondo: "#19130e", acento: "#e8b27e" } },
    { id: "oceano", nombre: "Océano", a: { fondo: "#edf4f8", acento: "#0a669f" } },
    { id: "lavanda", nombre: "Lavanda", a: { fondo: "#f4f1fb", acento: "#6440bd", curva: 2.2, sombra: 1 } },
    { id: "terminal", nombre: "Terminal", a: { fondo: "#040805", acento: "#62f09a", texto: "#c9f5d6", curva: 0, letra: "Consolas" } },
    { id: "alto", nombre: "Alto contraste", a: { fondo: "#000000", acento: "#ffe14d", contraste: 1, capas: 1.4, fino: { "--brd": "#6f6f6f", "--brd2": "#b4b4b4" } } },
  ];

  const HEX = /^#[0-9a-f]{6}$/i;
  const entre = (v, a, b, si) => (Number.isFinite(+v) && v !== "" && v !== null && typeof v !== "boolean" ? Math.min(b, Math.max(a, +v)) : si);
  /** Deja unos ajustes completos y dentro de sus límites, vengan de donde vengan (también de un código pegado). */
  function completa(x) {
    const o = x && typeof x === "object" ? x : {}, color = (v, si) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : si), fino = {};
    for (const [k, v] of Object.entries(o.fino && typeof o.fino === "object" ? o.fino : {})) if (Object.hasOwn(FABRICA, k) && color(v, "")) fino[k] = color(v);
    return {
      estilo: typeof o.estilo === "string" ? o.estilo.slice(0, 60) : AJUSTES.estilo,
      fondo: color(o.fondo, AJUSTES.fondo), acento: color(o.acento, ""), texto: color(o.texto, ""),
      contraste: entre(o.contraste, -1, 1, 0), capas: entre(o.capas, 0, 2, 1), lineas: entre(o.lineas, 0, 2.5, 1),
      curva: entre(o.curva, 0, 4, 1), sombra: Math.round(entre(o.sombra, 0, 2, 0)), zoom: entre(o.zoom, 0.8, 1.5, 1),
      letra: typeof o.letra === "string" && /^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,63}$/u.test(o.letra) ? o.letra : "", quieto: o.quieto === true, fino,
    };
  }
  /** Sobre un fondo ni claro ni oscuro no hay letra que se lea bien: se lleva al lado más cercano, con su mismo color. */
  function fondo(a) {
    const o = lch(a.fondo), claro = o.l >= 0.62, l = claro ? Math.max(o.l, 0.86) : Math.min(o.l, 0.32);
    return { claro, hex: l === o.l ? a.fondo : hex({ ...o, l }), tocado: l !== o.l };
  }
  const esClaro = (a) => fondo(a).claro;

  /** Todos los colores, uno por uno. */
  function colores(a) {
    const { claro, hex: bg } = fondo(a), F = FABRICA, f = lch(bg), igual = a.fondo === AJUSTES.fondo;
    const p = { ...F };
    if (!igual || a.capas !== 1 || a.lineas !== 1) {
      const base = lch(F["--bg"]).l, c = f.c, tinte = (l, k = 1) => hex({ l, c: c * k, h: f.h });
      if (!claro) {
        const mas = (n, k) => f.l + (lch(F[n]).l - base) * k;
        p["--bg"] = bg; p["--bg2"] = tinte(mas("--bg2", a.capas));
        p["--panel"] = tinte(mas("--panel", a.capas), 1.1); p["--panel2"] = tinte(mas("--panel2", a.capas), 1.2); p["--alto"] = tinte(mas("--alto", Math.max(a.capas, 0.6)), 1.3);
        p["--brd"] = tinte(mas("--brd", a.lineas * (a.lineas < 1 ? Math.max(a.capas, 0.4) : 1)), 1.4); p["--brd2"] = tinte(mas("--brd2", Math.max(a.lineas, 0.55)), 1.5);
        if (!igual) p["--tapa"] = tinte(Math.max(0, f.l - 0.045));
      } else {
        const menos = (n) => tinte(f.l - n, 1.15);
        p["--bg"] = bg; p["--bg2"] = menos(0.014 * a.capas);
        p["--panel"] = f.l > 0.975 ? menos(0.018 * a.capas) : tinte(Math.min(0.995, f.l + 0.026 * a.capas), 0.6);
        p["--panel2"] = menos(0.04 * a.capas); p["--alto"] = menos(0.075 * Math.max(a.capas, 0.6));
        p["--brd"] = menos(0.095 * a.lineas); p["--brd2"] = menos(0.2 * Math.max(a.lineas, 0.55)); p["--tapa"] = tinte(Math.min(0.995, f.l + 0.03), 0.5);
      }
    }
    const fondos = [p["--bg"], p["--panel"], p["--panel2"]];
    if (claro) {
      p["--txt"] = hex({ l: 0.22, c: Math.min(f.c * 1.5, 0.03), h: f.h }); p["--vivo"] = p["--acento2"] = "#000000"; p["--velo"] = "#000000";
      p["--hueco"] = hex({ l: f.l - 0.22, c: f.c, h: f.h });
      p["--ok"] = "#17784a"; p["--warn"] = "#8a5a00"; p["--bad"] = "#b5362b"; p["--sobre-est"] = "#ffffff"; p["--sobre"] = "#ffffff";
      [0.24, 0.38, 0.47, 0.56, 0.64, 0.72].forEach((l, i) => { p["--g" + (i + 1)] = hex({ l, c: 0.012, h: f.h }); });
    } else if (!igual) p["--txt"] = hex({ l: lch(F["--txt"]).l, c: Math.min(f.c * 0.35, 0.02), h: f.h });
    if (a.texto) p["--txt"] = legible(a.texto, fondos, 7, claro);
    if (!igual || a.capas !== 1 || a.contraste || a.texto) {
      const t = lch(p["--txt"]), o = { c: Math.min(0.03, Math.max(t.c, f.c * 0.8)), h: a.texto ? t.h : f.h }, k = 2 ** (a.contraste * 0.55);
      if (a.contraste > 0) p["--txt"] = legible(p["--txt"], fondos, 7 + 9 * a.contraste, claro);
      p["--muted"] = justo(o, fondos, Math.max(5.6, 8 * k), claro); p["--dim"] = justo(o, fondos, Math.max(4.6, 5.2 * k), claro);
      for (const n of ["--ok", "--warn", "--bad"]) p[n] = legible(p[n], fondos, claro ? 6.4 : 5.2, claro); // van sobre su propio color aguado
    }
    p["--acento"] = p["--txt"];
    if (claro) p["--bola"] = p["--dim"];
    if (a.acento) {
      const x = lch(a.acento);
      p["--acento"] = a.acento; p["--acento2"] = hex({ ...x, l: x.l + (x.l > 0.9 ? -0.05 : claro ? -0.06 : 0.06) });
    }
    Object.assign(p, a.fino);
    // La letra que va encima del acento y de los estados: la que mejor se lea, si no se ha elegido a mano.
    const encima = (n, sobre) => (contraste("#ffffff", n) > contraste(sobre, n) ? "#ffffff" : sobre);
    if (!a.fino["--sobre"] && (a.acento || a.fino["--acento"] || a.fino["--txt"] || a.texto || !igual)) p["--sobre"] = encima(p["--acento"], "#101216");
    if (!a.fino["--sobre-est"] && (a.fino["--ok"] || a.fino["--warn"])) p["--sobre-est"] = encima(p["--ok"], "#101216");
    return p;
  }

  /** Lo que se guarda: solo lo que cambia respecto a lo de fábrica, y los ajustes para poder volver a enseñarlos. */
  function calcula(x) {
    const a = completa(x), p = colores(a), c = {};
    for (const n of Object.keys(FABRICA)) if (p[n] !== FABRICA[n] && !(n === "--acento" && p[n] === p["--txt"])) c[n] = p[n];
    return { claro: esClaro(a), colores: c, ...(a.curva !== 1 ? { curva: a.curva } : {}), ...(a.sombra ? { sombra: a.sombra } : {}), ...(a.letra ? { letra: a.letra } : {}), ...(a.zoom !== 1 ? { zoom: a.zoom } : {}), ...(a.quieto ? { quieto: true } : {}), ajustes: a };
  }
  const deFabrica = (r) => !r || (!r.claro && !Object.keys(r.colores || {}).length && r.curva === undefined && !r.sombra && !r.letra && (r.zoom || 1) === 1 && !r.quieto);

  const SOMBRAS = ["", "0 8px 28px rgba(0, 0, 0, .28)", "0 14px 48px rgba(0, 0, 0, .5)"];
  /** Lo mismo que aspecto.go: las variables que se ponen en la página. */
  function variables(r) {
    const v = {};
    if (!r) return v;
    for (const n of Object.keys(r.colores || {}).sort()) v[n] = r.colores[n];
    if (r.curva !== undefined) v["--curva"] = (+r.curva).toFixed(2);
    if (r.sombra) v["--sombra"] = SOMBRAS[r.sombra];
    if (r.letra) v["--letra"] = `"${r.letra}", "Hanken", system-ui, "Segoe UI", sans-serif`;
    return v;
  }
  const QUIETO = "*, *::before, *::after { animation-duration: .01ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; transition-delay: 0s !important; }\n";
  function css(r) {
    const l = [...(r && r.claro ? ["color-scheme: light"] : []), ...Object.entries(variables(r)).map(([k, v]) => k + ": " + v)];
    return (l.length ? ":root { " + l.join("; ") + "; }\n" : "") + (r && r.quieto ? QUIETO : "");
  }

  /** Lo que cuesta leer de una paleta, para avisar. */
  function pegas(a) {
    const p = colores(completa(a)), m = [], c = (x, y) => contraste(p[x], p[y]);
    if (Math.min(c("--txt", "--bg"), c("--txt", "--panel"), c("--txt", "--panel2")) < 4.5) m.push("la letra casi no se distingue del fondo");
    else if (Math.min(c("--muted", "--panel2"), c("--dim", "--panel2"), c("--dim", "--bg")) < 4.4) m.push("los textos secundarios cuestan de leer");
    if (c("--acento", "--bg") < 1.9) m.push("el color de los botones se confunde con el fondo");
    if (c("--sobre", "--acento") < 4.4) m.push("la letra de los botones cuesta de leer");
    return m;
  }

  // ---------- compartir ----------
  const MARCA = "TAS1:";
  function aCodigo(a) {
    const x = completa(a), corto = {};
    for (const k of Object.keys(AJUSTES)) if (JSON.stringify(x[k]) !== JSON.stringify(AJUSTES[k])) corto[k] = x[k];
    return MARCA + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(corto)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function deCodigo(t) {
    const m = /TAS1:([A-Za-z0-9_-]{2,4000})/.exec(String(t || ""));
    if (!m) throw new Error("Eso no es un código de aspecto. Empieza por TAS1:");
    try {
      const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
      if (!o || typeof o !== "object" || Array.isArray(o)) throw 0;
      return completa(o);
    } catch { throw new Error("El código está cortado o mal copiado"); }
  }
  return { AJUSTES, FABRICA, ESTILOS, completa, calcula, colores, variables, css, deFabrica, pegas, contraste, esClaro, fondo: (a) => fondo(completa(a)), aCodigo, deCodigo };
})();
