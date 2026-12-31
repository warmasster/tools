"use strict";
// TurboCAM en el móvil: abre la cámara y se la da tal cual a WebRTC, como hace una
// videollamada. El navegador la comprime con el chip de vídeo y la manda directa al
// PC sin que esta página toque ni un fotograma; el encuadre, el giro, el zoom y el
// color los pone el PC. Solo si no hay conexión directa se mandan desde aquí, uno a
// uno, por la conexión de siempre (H.264 y, si no se puede, JPEG).
(() => {
  const found = new Map();
  const $ = (s) => { let e = found.get(s); if (!e) { e = document.querySelector(s); if (e) found.set(s, e); } return e; };
  // Escribir en la página obliga al navegador a repasarla aunque ponga lo mismo: solo si cambia.
  const put = (e, k, v) => { if (e[k] !== v) e[k] = v; };
  const css = (e, k, v) => { if (e.style[k] !== v) e.style[k] = v; };
  const app = $("#app"), video = $("#video");

  // ---------- identidad del móvil ----------
  const store = {
    get(k) { try { return localStorage.getItem("turbocam." + k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem("turbocam." + k, v); } catch { /* modo privado */ } },
  };
  function newID() {
    const a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
  }
  const deviceID = store.get("id") || newID();
  store.set("id", deviceID);

  function guessModel() {
    const ua = navigator.userAgent;
    if (/iPhone/.test(ua)) return "iPhone";
    if (/iPad/.test(ua)) return "iPad";
    const m = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/);
    if (m && m[1] && m[1] !== "K") return m[1].trim();
    if (/Android/.test(ua)) return "Android";
    return "Móvil";
  }
  let model = guessModel();
  // Chrome para Android ya no pone el modelo en el agente: se pide aparte.
  if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
    navigator.userAgentData.getHighEntropyValues(["model"]).then((v) => {
      if (v.model) { model = v.model; if (S.connected) sendState(true); }
    }).catch(() => {});
  }

  const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  // ---------- estado ----------
  const DEFAULT_ADJUST = { facing: "user", lens: "", zoom: 1, panX: 0, panY: 0, brightness: 1, contrast: 1, saturation: 1, mirror: false, rotate: 0, fit: "cover", torch: false, res: 0, fps: 0 };
  const S = {
    cfg: { role: "main", w: 1280, h: 720, fps: 30, adjust: { ...DEFAULT_ADJUST }, pc: "", name: "", frozen: false, covered: false, watched: false },
    stream: null, track: null, caps: {}, cameras: [],
    // up: la conexión de siempre está abierta; connected: se habla con el PC por algún
    // sitio (también vale el canal de datos de WebRTC).
    connected: false, up: false, transport: null, started: false, starting: false, again: false, opened: "",
    session: newID(), configured: false, cfgN: 0,
    seq: 0, inflight: 0, nextAt: 0, q: 0.65, sent: new Map(), rtt: 0, rttN: 0,
    frames: 0, fpsNow: 0, bytes: 0, kbps: 0, sentCount: 0, netBusy: 0, cpuBusy: 0,
    encMs: 0, avgSize: 0, scaleStep: 0, better: 0, worse: 0, sentW: 0, sentH: 0,
    camFrames: 0, camFps: 0, capKey: "", connAt: 0, startAt: 0, shownAt: 0, camSeen: null, camDead: 0, lastAck: 0, lastPong: 0, netFps: 0, rttMin: 0, rttMinAt: 0,
    black: false, wake: null, stopped: false, bye: "", filterOK: false,
    hidden: document.visibilityState === "hidden",
  };

  // ---------- conexión ----------
  const base = location.pathname.endsWith("/") ? location.pathname : location.pathname + "/";
  // El plan B por HTTP es para Safari con el certificado propio, que no abre el
  // WebSocket aunque la página se haya aceptado. Solo se cuenta un fallo si el PC sí
  // contesta (si no, es que está cerrado o el túnel aún arranca, y eso no es culpa del
  // WebSocket), se recuerda unas horas como mucho y, mientras tanto, cada 15 s se
  // vuelve a probar el WebSocket por si ya va.
  const wsURL = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + base + "ws";
  let wsFails = 0;
  let wsBlocked = Date.now() - Number(store.get("wsBlocked") || 0) < 6 * 3600e3;
  if (new URLSearchParams(location.search).has("http")) wsBlocked = true; // ?http: empezar por HTTP (pruebas)
  let retryDelay = 1000, retryTimer = 0;

  // Si el vídeo va por WebRTC, rehacer la conexión de siempre no lo corta: el PC
  // reconoce la sesión (session) y todo sigue como estaba.
  function connect() {
    clearTimeout(retryTimer);
    if (S.bye) return;
    if (S.transport) S.transport.close();
    S.up = false;
    S.transport = (wsBlocked || wsFails >= 2 || !("WebSocket" in window)) ? httpTransport() : wsTransport();
  }

  function wsWorks() {
    wsFails = 0;
    if (wsBlocked) { wsBlocked = false; store.set("wsBlocked", "0"); }
  }

  setInterval(() => {
    if (!S.up || !S.transport || S.transport.kind !== "http" || !("WebSocket" in window) || S.bye) return;
    let probe;
    try { probe = new WebSocket(wsURL); } catch { return; }
    const kill = setTimeout(() => { try { probe.close(); } catch { } }, 8000);
    probe.onopen = () => {
      clearTimeout(kill);
      try { probe.close(); } catch { }
      wsWorks();
      connect(); // ya va: se pasa al WebSocket
    };
  }, 15000);

  function scheduleReconnect() {
    clearTimeout(retryTimer);
    if (S.bye) return;
    retryTimer = setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 1.6, 8000);
  }

  function onOpen() {
    S.up = S.connected = true;
    everConnected = true;
    clearTimeout(lostTimer);
    lostTimer = 0;
    if (!S.bye) $("#notice").hidden = true; // quita «TurboCAM se ha cerrado»
    retryDelay = 1000;
    S.inflight = 0;
    S.sent.clear();
    S.lastAck = S.lastPong = S.connAt = performance.now();
    H.forceKey = true; // el PC empieza a decodificar de cero
    if (R.pc && R.pc.connectionState !== "connected") { rtcStop(false); R.failAt = 0; } // era la de la red de antes
    sendState(true);
    render();
  }

  function onClosed() {
    const was = S.connected;
    S.up = false;
    S.inflight = 0;
    S.connected = rtcTalks(); // por WebRTC todo sigue: se reconecta sin que se note
    if (!S.connected) rtcStop(false);
    if (was !== S.connected) render();
    scheduleReconnect();
    if (!S.connected && (was || !everConnected)) watchLost();
  }

  function wsTransport() {
    const ws = new WebSocket(wsURL);
    ws.binaryType = "arraybuffer";
    let opened = false, late = false;
    // Hay redes y navegadores en los que el WebSocket ni abre ni falla: no se espera más.
    const limit = setTimeout(() => { late = true; ws.onclose(); try { ws.close(); } catch { } }, 6000);
    const t = {
      kind: "ws",
      send(obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); },
      sendBlob(b) { if (ws.readyState === 1) ws.send(b); },
      backlog() { return ws.bufferedAmount; },
      close() { clearTimeout(limit); ws.onclose = null; try { ws.close(); } catch { } },
    };
    ws.onopen = () => {
      clearTimeout(limit);
      if (late) return;
      opened = true;
      wsWorks();
      ws.send(JSON.stringify({ t: "hello", id: deviceID, name: S.cfg.name || model, model, session: S.session }));
      onOpen();
    };
    ws.onmessage = (ev) => { if (typeof ev.data === "string") onMessage(ev.data); };
    ws.onclose = () => {
      clearTimeout(limit);
      ws.onclose = null;
      // No ha abierto: ¿es el WebSocket o es que el PC no contesta?
      if (!opened && location.protocol === "https:") {
        fetch(base + "alive?t=" + Date.now(), { cache: "no-store" }).then((r) => {
          if (!r.ok) return;
          wsFails += late ? 2 : 1;
          if (wsFails >= 2) { wsBlocked = true; store.set("wsBlocked", String(Date.now())); }
        }).catch(() => {});
      }
      if (S.transport === t) onClosed();
    };
    return t;
  }

  function httpTransport() {
    const q = new URLSearchParams({ id: deviceID, name: S.cfg.name || model, model, session: S.session });
    const es = new EventSource(base + "ev?" + q);
    let conn = "", busy = 0;
    const limit = setTimeout(() => { if (!conn) t.close(true); }, 12000);
    const post = (body, type) => {
      if (!conn) return;
      busy += body.size || body.length || 0;
      fetch(base + "x?c=" + conn, { method: "POST", body, headers: { "Content-Type": type }, cache: "no-store" })
        .then((r) => { if (r.status === 410) t.close(true); })
        .catch(() => {})
        .finally(() => { busy -= body.size || body.length || 0; });
    };
    const t = {
      kind: "http",
      send(obj) { post(JSON.stringify(obj), "application/json"); },
      sendBlob(b) { post(b, "application/octet-stream"); },
      backlog() { return busy; },
      close(reconnect) {
        clearTimeout(limit);
        es.close();
        if (reconnect && S.transport === t) onClosed();
      },
    };
    es.onmessage = (ev) => {
      if (!conn) {
        try { const m = JSON.parse(ev.data); if (m.t === "conn") { conn = m.c; onOpen(); return; } } catch { }
      }
      onMessage(ev.data);
    };
    es.onerror = () => { if (es.readyState === 2 && S.transport === t) onClosed(); };
    return t;
  }

  // Los avisos van por el canal de datos de WebRTC si está abierto (no pasa por el
  // túnel) y, si no, por la conexión de siempre.
  function send(obj) {
    if (rtcTalks() && !R.shaky) { try { R.dc.send(JSON.stringify(obj)); return; } catch { /* por la de siempre */ } }
    if (S.up && S.transport) S.transport.send(obj);
  }

  function onMessage(text) {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    switch (m.t) {
      case "config": applyConfig(m); break;
      case "hi": if (!m.resumed) { S.cfgN = R.k = 0; rtcStop(false); } break; // el PC se ha vuelto a abrir o ha olvidado la sesión
      case "ack": onAck(m); break;
      case "pong": S.lastPong = performance.now(); if (m.ts) addRTT(performance.now() - m.ts); break;
      case "key": H.forceKey = true; break;
      case "rtc": rtcAnswer(m.sdp); break;
      case "ice": if (R.pc && m.c && m.c.candidate) {
        R.remote++;
        R.pc.addIceCandidate(m.c).catch((e) => { R.remoteBad++; R.badWhy = String(e && e.message || e).slice(0, 60); });
      } break;
      case "rtcok": // ya se ve en el PC lo que va por WebRTC
        if (!R.pc || (m.k && m.k <= R.k)) break; // de una conexión que ya no está, o uno de antes que llega tarde
        R.k = m.k || 0;
        R.live = true; R.shaky = R.cut = false; R.badAt = 0; R.liveAt = performance.now(); R.why = "";
        feed();
        sendState(true); render();
        break;
      case "rtcshaky": // al PC no le llega nada: por la conexión de siempre mientras vuelve
        if (!R.pc || (m.k && m.k <= R.k)) break;
        R.k = m.k || 0;
        R.shaky = true; R.live = false; R.badAt = R.badAt || performance.now(); H.forceKey = true;
        feed(); render();
        break;
      case "rtcoff": rtcStop(true); break;
      case "rtcworse": // por la conexión de siempre iba mejor: no se insiste en un rato
        R.why = "por aquí llegaba a tirones";
        rtcStop(true);
        R.failAt = performance.now() + 10 * 60000;
        break;
      case "rtcretry": R.failAt = 0; R.fails = 0; break; // al final no iba mejor
      case "codec": if (m.h264 === false) { S.cfg.h264 = false; h264Fail("el PC no decodifica H.264"); } break;
      case "photo": takePhoto(); break;
      case "bye": onBye(m.reason); break;
    }
  }

  function onBye(reason) {
    if (S.bye === "forgotten") return; // ya lo dice el aviso de «olvidado»
    if (reason === "closed") {
      rtcStop(false);
      notice("💤", "TurboCAM se ha cerrado en el PC", "Si vuelve a abrirse con el mismo enlace, la imagen seguirá sola. Si el enlace cambia, escanea el código nuevo.",
        null, null, "Escanear el código nuevo", openScan);
      return; // se reintenta solo
    }
    S.bye = reason || "bye";
    if (S.transport) S.transport.close();
    rtcStop(false);
    S.connected = S.up = false;
    stopCamera();
    const txt = {
      replaced: ["📱", "Abierto en otra pestaña", "Este móvil se ha conectado desde otra pestaña o ventana."],
      kicked: ["👋", "Desconectado desde el PC", "Puedes volver a conectarte cuando quieras."],
      full: ["🚦", "Hay demasiados móviles", "Desconecta alguno en el PC y vuelve a probar."],
    }[reason] || ["⚠️", "Se ha cortado la conexión", "Vuelve a intentarlo."];
    notice(txt[0], txt[1], txt[2], "Volver a conectar", () => location.reload());
  }

  // ---------- configuración que manda el PC ----------
  function applyConfig(c) {
    if (c.n && c.n <= S.cfgN) return; // la misma, o una de antes que ha llegado tarde por el otro camino
    S.cfgN = c.n || 0;
    const prev = S.cfg;
    S.cfg = { ...prev, ...c, adjust: { ...DEFAULT_ADJUST, ...(c.adjust || {}) } };
    // Lo que se está moviendo con el dedo manda: esto es el eco de hace un momento.
    if (dragKey && performance.now() - dragSeen < 1000) S.cfg.adjust[dragKey] = prev.adjust[dragKey];
    S.configured = true;
    const a = S.cfg.adjust, pa = prev.adjust;
    if (S.started && (a.facing !== pa.facing || a.lens !== pa.lens)) startCamera();
    else if (S.track) { applyTrackControls(); checkCapture(); rtcParams(); }
    syncSheet();
    render();
    // Después de pintar: en algunos Android, preguntar por los códecs para la página un momento.
    setTimeout(() => { if (rtcWanted()) rtcStart(); }, 0);
  }

  // ---------- cámara ----------
  const wantedCamera = () => S.cfg.adjust.facing + "|" + S.cfg.adjust.lens;

  async function startCamera() {
    if (S.starting) { S.again = true; return; }
    S.starting = true;
    S.again = false;
    // El PC dice qué cámara y a qué tamaño: se le espera un momento, para no abrirla dos veces.
    for (let i = 0; i < 24 && !S.configured; i++) await new Promise((r) => setTimeout(r, 50));
    const a = S.cfg.adjust;
    stopCamera(true);
    clearTimeout(reopenTimer);
    reopenTimer = 0;
    const [cw, ch] = captureSize();
    S.capKey = cw + "x" + ch;
    S.opened = wantedCamera();
    const video0 = { width: { ideal: cw }, height: { ideal: ch }, frameRate: { ideal: 30, max: 30 } };
    const tries = [];
    if (a.lens) tries.push({ ...video0, deviceId: { exact: a.lens } });
    tries.push({ ...video0, facingMode: a.facing });
    tries.push({ facingMode: a.facing });
    tries.push(true);
    let err = null;
    for (const v of tries) {
      try {
        S.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: v });
        err = null;
        break;
      } catch (e) {
        err = e;
        if (e && (e.name === "NotAllowedError" || e.name === "SecurityError")) break;
      }
    }
    S.starting = false;
    if (S.bye || S.stopped) { stopCamera(); return; } // mientras se abría se ha pulsado «Dejar de emitir»
    if (err || !S.stream) { cameraError(err); return; }
    const track = S.track = S.stream.getVideoTracks()[0];
    try { track.contentHint = "motion"; } catch { /* no lo admite */ }
    track.addEventListener("ended", () => { if (S.track === track && !S.stopped && !S.hidden) startCamera(); });
    track.addEventListener("mute", () => sendState(true));
    track.addEventListener("unmute", () => sendState(true));
    S.started = true;
    S.startAt = performance.now();
    rtcTrack(); // al PC cuanto antes; lo demás puede esperar
    stageW = 0;
    video.srcObject = S.stream;
    video.play().catch(() => {});
    $("#start-err").hidden = true;
    app.dataset.screen = "live";
    readCaps();
    applyTrackControls();
    keepAwake();
    feed();
    sendState(true);
    render();
    listCameras().then(() => sendState(true));
    // Mientras se abría se ha pedido otra cosa (otra cámara, por ejemplo).
    if (S.again && S.opened !== wantedCamera()) startCamera();
  }

  // Hasta que no llega la primera imagen (o al girar el móvil) no se sabe su tamaño.
  video.addEventListener("resize", () => { rtcParams(); render(); });

  // La cámara se abre a la resolución justa para lo que se manda (más si hay zoom
  // digital): abrirla a 1080p para mandar 360p obliga al móvil a mover el triple de
  // píxeles en cada fotograma, y muchos móviles no pasan de 15 fps a 1080p.
  const CAPTURES = [[640, 480], [1280, 720], [1920, 1080]];
  function captureSize() {
    const z = nativeZoom() ? 1 : Math.max(1, S.cfg.adjust.zoom || 1);
    // cw, ch: el tamaño a pleno rendimiento. Aunque ahora nadie mire y se mande poco, la
    // cámara no se reabre por eso: al volver a mirar habría un corte de un segundo.
    const w = S.cfg.cw || S.cfg.w, h = S.cfg.ch || S.cfg.h;
    const long = Math.max(w, h) * z, short = Math.min(w, h) * z;
    for (const c of CAPTURES) if (c[0] >= long * 0.95 && c[1] >= short * 0.95) return c;
    return CAPTURES[CAPTURES.length - 1];
  }

  // Si el PC pide otro tamaño, la cámara se vuelve a abrir, con un respiro por si el
  // cambio dura poco (reabrirla corta la imagen medio segundo).
  let reopenTimer = 0;
  function checkCapture() {
    if (!S.started || S.starting) return;
    const [w, h] = captureSize();
    if (w + "x" + h === S.capKey) { clearTimeout(reopenTimer); reopenTimer = 0; return; }
    if (!reopenTimer) reopenTimer = setTimeout(() => {
      reopenTimer = 0;
      const [w2, h2] = captureSize();
      if (S.started && w2 + "x" + h2 !== S.capKey) startCamera();
    }, 1500);
  }
  function stopCamera(keepScreen) {
    if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
    S.stream = null;
    S.track = null;
    video.srcObject = null;
    S.started = false;
    feed();
    if (!keepScreen) app.dataset.screen = "start";
  }

  function cameraError(e) {
    const name = e && e.name;
    let msg = "No se pudo abrir la cámara.";
    if (!window.isSecureContext) msg = "El navegador solo deja usar la cámara en páginas seguras (https). Abre el enlace del QR tal cual.";
    else if (name === "NotAllowedError") msg = "Has denegado el permiso de la cámara. Actívalo en los ajustes del navegador para esta página (el candado junto a la dirección) y vuelve a pulsar Empezar.";
    else if (name === "NotReadableError") msg = "Otra app está usando la cámara. Ciérrala y vuelve a probar.";
    else if (name === "NotFoundError" || name === "OverconstrainedError") msg = "No se encuentra esa cámara. Prueba con la otra.";
    const el = $("#start-err");
    el.textContent = msg;
    el.hidden = false;
    app.dataset.screen = "start";
    send({ t: "state", live: false, error: msg });
  }

  function readCaps() {
    let c = {};
    try { c = S.track.getCapabilities ? S.track.getCapabilities() : {}; } catch { }
    S.caps = {
      zoom: c.zoom ? { min: c.zoom.min, max: c.zoom.max, step: c.zoom.step || 0.1 } : null,
      torch: !!c.torch,
    };
    LUZ.caps = c.exposureCompensation && c.exposureCompensation.min < 0 ? c.exposureCompensation : null;
    Object.assign(LUZ, { ev: 0, best: 0, bestFps: 0, slow: 0, ok: 0, at: performance.now(), next: 0, every: 120000, trying: false, giveUp: 0, gaveFps: 0, wait: 300000, track: S.track });
  }

  // Con poca luz el móvil alarga la exposición y la cámara baja de 30 a 24, 20 o menos
  // imágenes por segundo. Se le pide un poco menos, lo justo para que vuelva a 30, y el PC
  // le devuelve el brillo. De vez en cuando se prueba a quitarlo, por si ya hay más luz.
  const LUZ = { caps: null, ev: 0, best: 0, bestFps: 0, slow: 0, ok: 0, at: 0, next: 0, every: 120000, trying: false, giveUp: 0, gaveFps: 0, wait: 300000, track: null };
  function exposure(ev, now) {
    LUZ.ev = ev; LUZ.at = now; LUZ.slow = LUZ.ok = 0;
    applyTrackControls();
    sendState(true);
  }
  function lowLight(now) {
    if (!LUZ.caps || LUZ.track !== S.track || !S.started || S.hidden || S.cfg.fps < 25 || !S.camFps) return;
    if (now - LUZ.at < 2500) return; // la cámara tarda un momento en hacer caso
    if (S.camFps < 27) { LUZ.slow++; LUZ.ok = 0; } else { LUZ.ok++; LUZ.slow = 0; }
    if (LUZ.ok >= 3) {
      if (LUZ.trying) { LUZ.trying = false; LUZ.every = 120000; LUZ.next = now + 20000; } // ya hay más luz
      LUZ.best = LUZ.ev; LUZ.bestFps = 30;
      if (!LUZ.next) LUZ.next = now + LUZ.every;
      if (LUZ.ev < 0 && now >= LUZ.next) { LUZ.trying = true; exposure(Math.min(0, LUZ.ev + 0.5), now); }
      return;
    }
    if (LUZ.slow < 3) return;
    if (LUZ.trying) { // todavía no
      LUZ.trying = false;
      LUZ.every = Math.min(LUZ.every * 2, 960000); LUZ.next = now + LUZ.every;
      exposure(LUZ.best, now);
      return;
    }
    if (LUZ.giveUp > now) {
      if (LUZ.gaveFps && Math.abs(S.camFps - LUZ.gaveFps) < 3) return;
      if (!LUZ.gaveFps) { LUZ.gaveFps = S.camFps; return; }
      LUZ.giveUp = 0; LUZ.wait = 300000; // la luz ha cambiado: se prueba otra vez
    }
    if (S.camFps > LUZ.bestFps * 1.1) { LUZ.best = LUZ.ev; LUZ.bestFps = S.camFps; }
    const ev = LUZ.ev - 0.5;
    if (ev >= Math.max(LUZ.caps.min, -1.5)) { LUZ.next = 0; exposure(ev, now); return; }
    // Ni con esas: no es la luz, o es muy poca. Se deja lo que mejor ha ido.
    LUZ.gaveFps = 0; LUZ.giveUp = now + LUZ.wait; LUZ.wait = Math.min(LUZ.wait * 2, 3600000);
    if (LUZ.ev !== LUZ.best) exposure(LUZ.best, now);
    LUZ.bestFps = 0;
  }

  async function listCameras() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      S.cameras = all.filter((d) => d.kind === "videoinput" && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || "Cámara " + (i + 1) }));
    } catch { S.cameras = []; }
  }

  function nativeZoom() { return S.caps.zoom && S.caps.zoom.max > S.caps.zoom.min; }

  function applyTrackControls() {
    if (!S.track || !S.track.applyConstraints) return;
    const a = S.cfg.adjust, adv = {};
    if (nativeZoom()) adv.zoom = Math.min(S.caps.zoom.max, Math.max(S.caps.zoom.min, a.zoom));
    if (S.caps.torch) adv.torch = !!a.torch;
    if (LUZ.caps && LUZ.at) adv.exposureCompensation = LUZ.ev;
    if (Object.keys(adv).length) S.track.applyConstraints({ advanced: [adv] }).catch(() => {});
  }

  // ---------- dibujo y envío ----------
  //
  // Cada fotograma: createImageBitmap recorta y escala en la GPU solo la parte que se
  // ve, un codificador en segundo plano lo gira, le pone los filtros y lo pasa a JPEG,
  // y la página lo manda. Hay varios codificadores a la vez, así que el JPEG (lo más
  // caro) no limita los fotogramas por segundo. Sin workers, se hace aquí mismo.
  const probe = document.createElement("canvas").getContext("2d");
  S.filterOK = (() => { try { probe.filter = "blur(1px)"; return probe.filter === "blur(1px)"; } catch { return false; } })();

  // geometry calcula cómo poner el vídeo en un lienzo de w x h con los retoques.
  // pcFx: el espejo y el color los pone el PC (vídeo H.264): aquí se calcula el recorte
  // sin espejo (con el encuadre al revés, que después del espejo del PC queda igual).
  function geometry(w, h, vw = video.videoWidth, vh = video.videoHeight, pcFx = false) {
    if (!vw || !vh) return null;
    let a = S.cfg.adjust;
    if (pcFx) a = { ...a, mirror: false, panX: a.mirror ? -(a.panX || 0) : a.panX, brightness: 1, contrast: 1, saturation: 1 };
    const rot = ((a.rotate || 0) % 360 + 360) % 360;
    const rw = rot % 180 ? vh : vw, rh = rot % 180 ? vw : vh;
    const contain = a.fit === "contain";
    const s = (contain ? Math.min(w / rw, h / rh) : Math.max(w / rw, h / rh)) * (nativeZoom() ? 1 : a.zoom);
    const maxX = Math.max(0, (rw * s - w) / 2), maxY = Math.max(0, (rh * s - h) / 2);
    const tx = w / 2 - (a.panX || 0) * maxX, ty = h / 2 - (a.panY || 0) * maxY;
    // Las esquinas del lienzo llevadas al vídeo dan la parte que se ve.
    const r = rot * Math.PI / 180, cos = Math.round(Math.cos(r)), sin = Math.round(Math.sin(r));
    let x0 = vw, y0 = vh, x1 = 0, y1 = 0;
    for (const [px, py] of [[0, 0], [w, 0], [0, h], [w, h]]) {
      let ux = px - tx;
      const uy = py - ty;
      if (a.mirror) ux = -ux;
      const vx = (ux * cos + uy * sin) / s + vw / 2, vy = (-ux * sin + uy * cos) / s + vh / 2;
      x0 = Math.min(x0, vx); x1 = Math.max(x1, vx); y0 = Math.min(y0, vy); y1 = Math.max(y1, vy);
    }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(vw, Math.ceil(x1)); y1 = Math.min(vh, Math.ceil(y1));
    const cw = x1 - x0, ch = y1 - y0;
    if (cw < 2 || ch < 2) return null;
    const custom = a.brightness !== 1 || a.contrast !== 1 || a.saturation !== 1;
    return {
      w, h, s, tx, ty, rot, mirror: !!a.mirror, cx: x0, cy: y0, cw, ch,
      bw: Math.max(1, Math.round(cw * s)), bh: Math.max(1, Math.round(ch * s)),
      ox: ((x0 + x1) / 2 - vw / 2) * s, oy: ((y0 + y1) / 2 - vh / 2) * s,
      filter: S.filterOK && custom ? `brightness(${a.brightness}) contrast(${a.contrast}) saturate(${a.saturation})` : "",
      fill: contain || rw * s < w - 1 || rh * s < h - 1,
    };
  }

  // Codificadores. encode devuelve { blob, ms } o null.
  const enc = (() => {
    const canWork = typeof Worker === "function" && typeof OffscreenCanvas === "function" &&
      "convertToBlob" in OffscreenCanvas.prototype && typeof createImageBitmap === "function";
    const n = canWork ? Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 2)) : 0;
    const workers = [];
    let nextID = 1, failed = !canWork;
    const waiting = new Map();
    for (let i = 0; i < n; i++) {
      const wk = new Worker("encoder.js");
      wk.busy = false;
      wk.onmessage = (e) => {
        wk.busy = false;
        const done = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if (e.data.error) { failed = true; if (done) done(null); return; }
        if (done) done({ blob: e.data.blob, ms: e.data.ms });
      };
      wk.onerror = () => { wk.busy = false; failed = true; };
      workers.push(wk);
    }
    // Plan B: en la página, de uno en uno.
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { alpha: false });
    let mainBusy = false;
    function encodeHere(g, q, frame) {
      mainBusy = true;
      const t0 = performance.now();
      if (canvas.width !== g.w || canvas.height !== g.h) { canvas.width = g.w; canvas.height = g.h; }
      paintFrame(ctx, frame || video, g, false);
      if (frame) frame.close();
      return new Promise((res) => canvas.toBlob((blob) => {
        mainBusy = false;
        res(blob ? { blob, ms: performance.now() - t0 } : null);
      }, "image/jpeg", q));
    }
    return {
      get count() { return failed ? 1 : workers.length; },
      idle() { return failed ? !mainBusy : workers.some((w) => !w.busy); },
      // frame: un VideoFrame de la cámara (se cierra aquí) o null para usar el vídeo.
      async encode(g, q, frame) {
        if (failed) return encodeHere(g, q, frame);
        const wk = workers.find((w) => !w.busy);
        if (!wk) { if (frame) frame.close(); return null; }
        wk.busy = true;
        let bitmap;
        try {
          bitmap = await createImageBitmap(frame || video, g.cx, g.cy, g.cw, g.ch, { resizeWidth: g.bw, resizeHeight: g.bh, resizeQuality: "medium" });
        } catch {
          wk.busy = false;
          failed = true; // este navegador no recorta así: plan B
          return null;
        } finally {
          if (frame) frame.close();
        }
        const id = nextID++;
        return new Promise((res) => {
          waiting.set(id, res);
          wk.postMessage({ id, bitmap, g, q }, [bitmap]);
        });
      },
    };
  })();

  function header(kind, n) {
    const b = new Uint8Array(5);
    b[0] = kind;
    new DataView(b.buffer).setUint32(1, n, true);
    return b;
  }

  // Tamaño que se manda: el que pide el PC o, en automático, algo menos si el móvil
  // no da para más.
  const SCALES = [1, 0.75, 0.5];
  // full: sin la reducción automática (para elegir a qué resolución abrir la cámara).
  function sendSize(full) {
    let { w, h } = S.cfg;
    const k = S.cfg.adjust.res || full ? 1 : SCALES[S.scaleStep];
    if (k < 1) { w = Math.round(w * k / 2) * 2; h = Math.round(h * k / 2) * 2; }
    return [Math.max(w, 64), Math.max(h, 36)];
  }

  // Fotogramas de la cámara, solo para la conexión de siempre: por WebRTC los coge el
  // navegador y aquí no se lee ninguno. Con MediaStreamTrackProcessor llegan todos tal
  // cual salen de la cámara, aunque la pantalla esté en negro; si no existe, se sigue
  // al vídeo de la página (requestVideoFrameCallback) o, en último caso, un temporizador.
  const hasProcessor = typeof MediaStreamTrackProcessor === "function";
  let feeding = null;
  function feed() {
    if (!S.started || !S.track || (R.live && !R.cut) || rtcSoon()) { feeding = null; return; }
    if (feeding && feeding.track === S.track) return;
    feeding = { track: S.track, presented: 0 };
    if (hasProcessor) readFrames(feeding);
    else pump(feeding);
  }

  async function readFrames(me) {
    let reader;
    try {
      reader = new MediaStreamTrackProcessor({ track: me.track, maxBufferSize: 1 }).readable.getReader();
    } catch { pump(me); return; }
    for (;;) {
      let r;
      try { r = await reader.read(); } catch { break; }
      if (r.done) break;
      const f = r.value;
      if (feeding !== me) { f.close(); break; }
      S.camFrames++;
      if (!tick(f)) f.close();
    }
    try { reader.cancel().catch(() => {}); } catch { /* ya cerrado */ }
  }

  function pump(me) {
    if (feeding !== me) return;
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback((_, meta) => onVideoFrame(me, meta));
    else setTimeout(() => onVideoFrame(me), 1000 / 30);
  }

  function onVideoFrame(me, meta) {
    if (feeding !== me) return;
    if (meta && meta.presentedFrames) {
      S.camFrames += Math.max(1, Math.min(4, meta.presentedFrames - me.presented));
      me.presented = meta.presentedFrames;
    } else S.camFrames++;
    tick(null);
    pump(me);
  }

  // En camino a la vez: los que caben en el tiempo de ida y vuelta (más uno), para
  // no frenar por la latencia de internet sin dejar que se acumule retraso.
  function maxInflight(interval) {
    if (!S.rttN) return 3;
    if (useH264()) return Math.max(3, Math.min(10, Math.ceil(S.rtt / interval) + 3));
    return Math.max(2, Math.min(6, Math.ceil(S.rtt / interval) + 1));
  }

  // tick decide si toca mandar este fotograma. Devuelve true si se queda con frame
  // (y entonces lo cierra él).
  function tick(frame) {
    if (!S.started) return false;
    const now = performance.now();
    const interval = 1000 / Math.max(1, S.cfg.fps || 1);
    // Los fotogramas de la cámara no llegan clavados (25 ms, luego 40…): se admite
    // uno hasta medio intervalo antes de su hora, y la hora siguiente cuenta desde la
    // que tocaba, no desde la de llegada. Así no se pierden por el baile.
    if (now < S.nextAt - interval * 0.5 || !S.up || S.hidden) return false;
    const backlog = S.transport ? S.transport.backlog() : 0;
    const h264 = useH264();
    if (h264 ? !h264Idle() : !enc.idle()) { S.cpuBusy++; return false; }
    // Con H.264 cada fotograma es pequeño: en la cola de salida no se deja más de un
    // cuarto de segundo de vídeo (si no, se acumula retraso).
    const maxBacklog = h264 ? Math.max(64e3, H.br / 32) : Math.max(400e3, S.avgSize * 4);
    if (S.inflight >= maxInflight(interval) || backlog > maxBacklog) { S.netBusy++; return false; }
    return h264 ? sendH264(now, frame) : sendFrame(now, frame);
  }

  function takeSlot(now) {
    const interval = 1000 / Math.max(1, S.cfg.fps || 1);
    S.nextAt = Math.max(S.nextAt, now - interval * 0.5) + interval;
  }

  // ---------- H.264 por hardware ----------
  //
  // El móvil comprime con su codificador de vídeo (el mismo que usa para grabar), que
  // casi no gasta CPU y deja cada fotograma en unos pocos KB: diez veces menos que un
  // JPEG. Si el navegador o el PC no pueden, se sigue con JPEG.
  const H = {
    ok: typeof VideoEncoder === "function" && typeof VideoFrame === "function" && typeof OffscreenCanvas === "function",
    failed: "", enc: null, cfg: null, key: "", configuring: null, hw: false,
    br: 0, minBr: 0, maxBr: 0, cfgBr: 0, cfgAt: 0, up: 0,
    forceKey: true, lastKey: 0, canvas: null, ctx: null, crop: null, lastOut: 0, resets: [],
    info: "", infoAt: -1e9, path: "",
  };

  // Si el codificador deja de dar fotogramas (algunos móviles se cuelgan al volver de
  // segundo plano o tras un cambio de tamaño), se rehace; si pasa mucho, a JPEG.
  setInterval(() => {
    const now = performance.now();
    if (!H.enc || H.enc.state !== "configured" || H.enc.encodeQueueSize === 0) return;
    if (now - H.lastOut < 2000 || now - H.cfgAt < 2000) return;
    H.resets = H.resets.filter((t) => now - t < 60000).concat(now);
    if (H.resets.length > 3) { h264Fail("el codificador se cuelga"); return; }
    try { H.enc.close(); } catch { }
    H.enc = null;
    H.key = "";
  }, 1000);

  // ?jpeg en el enlace: sin H.264 (para comparar).
  if (new URLSearchParams(location.search).has("jpeg")) H.failed = "desactivado en el enlace";

  // ?canvas en el enlace: siempre por el lienzo (sin el recorte directo).
  if (new URLSearchParams(location.search).has("canvas")) H.crop = false;

  function useH264() { return H.ok && !H.failed && S.cfg.h264 === true; }
  function h264Idle() { return !H.enc || H.enc.state !== "configured" || H.enc.encodeQueueSize < 2; }

  function h264Fail(why) {
    if (H.failed) return;
    H.failed = why || "error";
    try { if (H.enc && H.enc.state !== "closed") H.enc.close(); } catch { }
    H.enc = null;
    H.key = "";
    sendState(true);
  }

  // Bits por píxel: de lo justo a muy bueno. Con pocos fotogramas por segundo se
  // cuenta como si fueran 10 (cada uno lleva más cambio).
  function brFor(w, h, fps, k) { return Math.round(w * h * Math.max(fps, 10) * k); }

  // Nivel H.264 según los macrobloques por fotograma y por segundo.
  function avcLevel(w, h, fps) {
    const mbs = Math.ceil(w / 16) * Math.ceil(h / 16), rate = mbs * fps;
    if (mbs <= 1620 && rate <= 40500) return "1E";
    if (mbs <= 3600 && rate <= 108000) return "1F";
    if (mbs <= 8192 && rate <= 245760) return "28";
    return "2A";
  }

  // h264Ready: el codificador está listo para w x h a fps; si no, lo prepara (tarda
  // unos milisegundos) y de mientras no se manda nada.
  function h264Ready(w, h, fps) {
    const key = w + "x" + h + "@" + fps;
    if (H.key === key && H.enc && H.enc.state === "configured") return true;
    if (!H.configuring) H.configuring = h264Configure(w, h, fps, key).finally(() => { H.configuring = null; });
    return false;
  }

  async function h264Configure(w, h, fps, key) {
    const lvl = avcLevel(w, h, fps);
    const minBr = brFor(w, h, fps, 0.02), maxBr = brFor(w, h, fps, 0.15);
    // Al cambiar de tamaño se conserva lo aprendido de la red (en proporción).
    const br = H.maxBr ? Math.max(minBr, Math.min(maxBr, Math.round(H.br / H.maxBr * maxBr))) : brFor(w, h, fps, 0.07);
    let chosen = null, hw = false;
    outer: for (const accel of ["prefer-hardware", "no-preference"]) {
      for (const prof of ["42E0", "4D00", "6400"]) {
        const c = {
          codec: "avc1." + prof + lvl, width: w, height: h, bitrate: br, framerate: fps,
          latencyMode: "realtime", hardwareAcceleration: accel, avc: { format: "annexb" },
        };
        try {
          const r = await VideoEncoder.isConfigSupported(c);
          if (r.supported) { chosen = c; hw = accel === "prefer-hardware"; break outer; }
        } catch { /* esa combinación no */ }
      }
    }
    if (!chosen) { h264Fail("el navegador no comprime H.264"); return; }
    try {
      if (!H.enc || H.enc.state === "closed") H.enc = new VideoEncoder({ output: onChunk, error: (e) => h264Fail(String(e && e.message || e)) });
      H.enc.configure(chosen);
    } catch (e) { h264Fail(String(e && e.message || e)); return; }
    Object.assign(H, { cfg: chosen, key, hw, br, minBr, maxBr, cfgBr: br, cfgAt: performance.now(), lastOut: performance.now(), forceKey: true });
    sendState(true);
  }

  // Cambiar la tasa de bits sin rehacer el codificador (Chrome lo admite al vuelo).
  function h264SetBitrate(br) {
    if (!H.enc || H.enc.state !== "configured" || !H.cfg) return;
    if (Math.abs(br - H.cfgBr) < H.cfgBr * 0.08 || performance.now() - H.cfgAt < 1500) return;
    try {
      H.cfg = { ...H.cfg, bitrate: br };
      H.enc.configure(H.cfg);
      H.cfgBr = br;
      H.cfgAt = performance.now();
    } catch (e) { h264Fail(String(e && e.message || e)); }
  }

  // makeFrame prepara el fotograma que se manda, de w x h y con los retoques. Sin
  // retoques, se recorta el de la cámara sin copiar nada (el codificador lo escala);
  // si no, se pinta en un lienzo. Devuelve un VideoFrame (hay que cerrarlo) o null.
  function makeFrame(now, frame, w, h) {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (frame && now - H.infoAt > 3000) {
      // Cómo llegan los fotogramas de la cámara (para diagnosticar codificadores raros).
      H.infoAt = now;
      const vr = frame.visibleRect || {};
      H.info = `${frame.format} cod ${frame.codedWidth}x${frame.codedHeight} vis ${vr.x},${vr.y},${vr.width}x${vr.height} ` +
        `disp ${frame.displayWidth}x${frame.displayHeight} rot ${frame.rotation || 0} vídeo ${vw}x${vh}`;
    }
    if (frame && (frame.displayWidth !== vw || frame.displayHeight !== vh || frame.rotation)) frame = null;
    const g = geometry(w, h, vw, vh, true); // espejo y color, en el PC
    if (!g) return null;
    try {
      if (frame && !g.rot && !g.fill && H.crop !== false) {
        H.path = "recorte";
        const vr = frame.visibleRect || { x: 0, y: 0 };
        return new VideoFrame(frame, {
          visibleRect: { x: (vr.x + g.cx) & ~1, y: (vr.y + g.cy) & ~1, width: g.cw & ~1, height: g.ch & ~1 },
          timestamp: frame.timestamp,
        });
      }
      if (!H.canvas || H.canvas.width !== w || H.canvas.height !== h) {
        H.canvas = new OffscreenCanvas(w, h);
        H.ctx = H.canvas.getContext("2d", { alpha: false });
      }
      H.path = "lienzo";
      paintFrame(H.ctx, frame || video, g, false);
      return new VideoFrame(H.canvas, { timestamp: Math.round(now * 1000) });
    } catch {
      if (H.crop === null) { H.crop = false; return null; } // recortar así no va: siempre por el lienzo
      throw new Error("no se pudo preparar el fotograma");
    }
  }

  function sendH264(now, frame) {
    const [w, h] = sendSize();
    const fps = Math.max(1, S.cfg.fps || 1);
    if (!h264Ready(w, h, fps)) return false;
    let vf;
    try { vf = makeFrame(now, frame, w, h); } catch (e) { h264Fail(e.message); return false; }
    if (!vf) return false;
    const key = H.forceKey || now - H.lastKey > 6000;
    if (key) { H.forceKey = false; H.lastKey = now; }
    takeSlot(now);
    S.sentW = w; S.sentH = h;
    try { H.enc.encode(vf, { keyFrame: key }); } catch (e) { h264Fail(String(e && e.message || e)); }
    vf.close();
    return false; // el fotograma de la cámara lo cierra quien llama
  }

  function onChunk(chunk) {
    H.lastOut = performance.now();
    if (!S.up || !S.transport) { H.forceKey = true; return; }
    const n = (S.seq = (S.seq + 1) >>> 0);
    const b = new Uint8Array(6 + chunk.byteLength);
    b[0] = 3;
    new DataView(b.buffer).setUint32(1, n, true);
    b[5] = chunk.type === "key" ? 1 : 0;
    chunk.copyTo(b.subarray(6));
    S.avgSize = S.avgSize ? S.avgSize * 0.9 + chunk.byteLength * 0.1 : chunk.byteLength;
    if (!S.inflight) S.lastAck = performance.now(); // la espera empieza ahora
    S.inflight++;
    S.sentCount++;
    S.sent.set(n, performance.now());
    S.bytes += chunk.byteLength;
    S.transport.sendBlob(b);
  }

  function sendFrame(now, frame) {
    const [w, h] = sendSize();
    // El fotograma de la cámara se usa si viene igual que lo enseña el vídeo; si
    // viene sin girar (móvil en vertical), se coge del vídeo, que ya lo gira.
    const vw = video.videoWidth, vh = video.videoHeight;
    if (frame && (frame.displayWidth !== vw || frame.displayHeight !== vh || frame.rotation)) frame = null;
    const g = geometry(w, h, vw, vh);
    if (!g) return false;
    takeSlot(now);
    S.sentW = w; S.sentH = h;
    const n = (S.seq = (S.seq + 1) >>> 0);
    enc.encode(g, S.q, frame).then((r) => {
      if (!r || !S.up || !S.transport) return;
      S.encMs = S.encMs ? S.encMs * 0.85 + r.ms * 0.15 : r.ms;
      S.avgSize = S.avgSize ? S.avgSize * 0.9 + r.blob.size * 0.1 : r.blob.size;
      if (!S.inflight) S.lastAck = performance.now();
      S.inflight++;
      S.sentCount++;
      S.sent.set(n, performance.now());
      S.bytes += r.blob.size;
      S.transport.sendBlob(new Blob([header(1, n), r.blob]));
    });
    return !!frame;
  }

  // ---------- WebRTC ----------
  //
  // Lo normal: la pista de la cámara va tal cual a WebRTC, directa al PC por UDP. El
  // navegador la comprime con el chip de vídeo, ajusta la tasa a lo que da la red y
  // reenvía lo que se pierde, todo fuera de esta página: aquí no se toca ni un
  // fotograma, así que aunque la página vaya cargada el vídeo no se entera. Se negocia
  // nada más entrar, antes de abrir la cámara, y así la imagen sale al momento. Los
  // avisos del PC van por un canal de datos de la misma conexión: si se cae el túnel o
  // el WebSocket, el vídeo sigue.
  const R = {
    ok: typeof RTCPeerConnection === "function",
    pc: null, sender: null, dc: null, key: "",
    why: "",      // por qué no va (para la hoja y el PC)
    live: false,  // el PC ya enseña lo que llega por aquí
    cut: false,   // se ha cortado y el navegador está intentando recuperarla
    shaky: false, // el PC dice que no le llega nada
    badAt: 0,     // desde cuándo va mal (0: va bien)
    startAt: 0, upAt: 0, liveAt: 0, failAt: 0, fails: 0, noCodec: 0,
    kbps: 0, hw: false, fps: 0, camFps: 0, rtt: 0, impl: "", codec: "", limit: "", pair: "", bytes: 0, bytesAt: 0,
    local: {}, remote: 0, remoteBad: 0, badWhy: "", k: 0,
  };
  const RETRY = [1000, 3000, 8000, 20000, 60000];

  // ?nortc en el enlace: sin WebRTC (para comparar). ?vp8: sin H.264 por WebRTC.
  if (new URLSearchParams(location.search).has("nortc")) R.ok = false;
  const onlyVP8 = new URLSearchParams(location.search).has("vp8");

  function rtcWanted() {
    return R.ok && !R.pc && S.up && !S.bye && !S.hidden && S.cfg.rtc === true && performance.now() >= R.failAt;
  }

  // rtcTalks: el canal de datos está abierto y la conexión, viva.
  function rtcTalks() { return !!(R.pc && R.dc && R.dc.readyState === "open" && R.pc.connectionState === "connected"); }

  // Al empezar se espera un momento a WebRTC antes de mandar nada por la conexión de
  // siempre: suele tardar menos de un segundo y así no se empieza dos veces.
  function rtcSoon() {
    if (!S.configured) return true;
    if (!R.ok || S.cfg.rtc !== true || R.fails || R.shaky || R.cut) return false;
    const wait = performance.now() - Math.max(S.startAt, S.connAt);
    return wait < (R.pc && R.pc.connectionState === "connected" ? 3000 : 2500);
  }

  // Si algo falla al preparar WebRTC, se dice por qué (en la hoja y en el PC) y se
  // vuelve a probar más tarde; el vídeo sigue por la conexión de siempre.
  async function rtcStart() {
    let pc = null;
    try { await rtcStart2((x) => { pc = x; }); } catch (e) {
      if (pc && R.pc !== pc) return; // se ha cerrado a medias: no es culpa de la de ahora
      R.why = "no arranca: " + String(e && e.message || e).slice(0, 80);
      if (R.pc) rtcStop(true);
      else R.failAt = performance.now() + RETRY[RETRY.length - 1];
    }
  }

  async function rtcStart2(opened) {
    const caps = RTCRtpSender.getCapabilities ? RTCRtpSender.getCapabilities("video") : null;
    const some = (re) => caps ? caps.codecs.filter((c) => re.test(c.mimeType)) : [];
    const h264 = S.cfg.h264 === true && !onlyVP8 ? some(/h264/i) : [], vp8 = S.cfg.vp8 === true ? some(/vp8/i) : [];
    // En Android, el navegador tarda un poco en saber si hay chip de H.264: se vuelve a mirar.
    if (caps && !h264.length && S.cfg.h264 === true && !onlyVP8 && R.noCodec < 3) {
      R.noCodec++;
      R.failAt = performance.now() + 300;
      setTimeout(() => { if (rtcWanted()) rtcStart(); }, 320);
      return;
    }
    if (caps && !h264.length && !vp8.length) { R.why = "este navegador no manda H.264 por WebRTC"; R.failAt = performance.now() + 60000; sendState(true); return; }

    const pc = R.pc = new RTCPeerConnection({ iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }], bundlePolicy: "max-bundle" });
    opened(pc);
    Object.assign(R, { live: false, cut: false, shaky: false, badAt: 0, startAt: performance.now(), upAt: 0, key: "", local: {}, remote: 0, remoteBad: 0, badWhy: "", pair: "", bytes: 0, bytesAt: 0 });
    const dc = R.dc = pc.createDataChannel("avisos");
    dc.onopen = () => { if (R.dc === dc) { S.connected = true; sendState(true); render(); } };
    dc.onmessage = (e) => { if (typeof e.data === "string") onMessage(e.data); };
    const tr = pc.addTransceiver(S.track || "video", { direction: "sendonly" });
    R.sender = tr.sender;
    if (tr.setCodecPreferences && caps) {
      // Primero el perfil que mejor llevan los codificadores por hardware.
      const rank = (c) => (/42e01f/.test(c.sdpFmtpLine || "") ? 0 : /42001f/.test(c.sdpFmtpLine || "") ? 1 : 2) + (/packetization-mode=1/.test(c.sdpFmtpLine || "") ? 0 : 5);
      try { tr.setCodecPreferences(h264.sort((a, b) => rank(a) - rank(b)).concat(vp8, some(/rtx/i))); } catch { /* las suyas */ }
    }
    pc.onicecandidate = (e) => {
      if (!e.candidate || R.pc !== pc) return;
      const ty = e.candidate.type || (/ typ (\w+)/.exec(e.candidate.candidate) || [])[1] || "?";
      R.local[ty] = (R.local[ty] || 0) + 1;
      send({ t: "ice", c: e.candidate.toJSON() });
    };
    pc.onconnectionstatechange = () => {
      if (R.pc !== pc) return;
      const st = pc.connectionState;
      if (st === "failed" || st === "closed") { R.why = R.why || (R.upAt ? "se ha cortado" : "la red no deja conexión directa"); rtcStop(true); return; }
      if (st === "connected" && !R.upAt) R.upAt = performance.now();
      // Un corte corto se arregla solo. Mientras, el vídeo va por la conexión de siempre.
      const cut = st === "disconnected";
      if (cut && !R.cut) { R.badAt = R.badAt || performance.now(); H.forceKey = true; }
      if (!cut && R.cut && !R.shaky) R.badAt = 0;
      R.cut = cut;
      feed();
      render();
    };
    await pc.setLocalDescription(await pc.createOffer());
    if (R.pc === pc) send({ t: "rtc", sdp: pc.localDescription.sdp });
  }

  async function rtcAnswer(sdp) {
    const pc = R.pc;
    if (!pc || !sdp) return;
    try {
      await pc.setRemoteDescription({ type: "answer", sdp });
      if (R.pc === pc) rtcTrack();
    } catch (e) { if (R.pc !== pc) return; R.why = "respuesta no válida: " + String(e && e.message || e).slice(0, 60); rtcStop(true); }
  }

  // rtcTrack pone la cámara de ahora en la conexión (sin volver a negociar nada).
  function rtcTrack() {
    if (!R.sender) return;
    R.key = "";
    const pc = R.pc;
    if (R.sender.track !== S.track) R.sender.replaceTrack(S.track).catch((e) => { if (R.pc !== pc) return; R.why = "no coge la cámara: " + String(e && e.message || e).slice(0, 60); rtcStop(true); });
    rtcParams();
  }

  // Tamaño, fotogramas y tope de tasa de bits. Se manda la imagen entera de la cámara,
  // reducida solo hasta donde la parte que se ve siga teniendo el tamaño que pide el PC.
  // En reposo (un fotograma por segundo) la tasa es tan baja que el navegador encoge la
  // imagen por su cuenta, y al volver tarda unos 20 segundos en devolverla a su tamaño. Al
  // cambiar el tipo de contenido de la pista se rehace el codificador y empieza limpio; va
  // un poco después de subir la tasa, que si no vuelve a encogerla.
  function rtcHint(rest) {
    clearTimeout(R.hintT);
    const set = (h) => { const t = S.track; try { if (t && t.contentHint !== h) t.contentHint = h; } catch { /* no lo admite */ } };
    if (rest) set("detail"); else R.hintT = setTimeout(() => set("motion"), 120);
  }

  function rtcParams() {
    if (!R.sender || !R.pc || !R.pc.remoteDescription) return;
    const { w, h } = S.cfg, fps = Math.max(1, S.cfg.fps || 1), vw = video.videoWidth, vh = video.videoHeight;
    const g = vw ? geometry(w, h, vw, vh, true) : null;
    let down = g ? Math.min(1 / g.s, Math.min(vw, vh) / 180) : 1;
    if (down < 1.2) down = 1; // por tan poco no compensa escalar
    const sw = (vw || w) / down, sh = (vh || h) / down, max = Math.min(8e6, Math.max(150e3, brFor(sw, sh, fps, 0.15)));
    const key = down.toFixed(3) + "@" + fps + "/" + max;
    if (key === R.key) return;
    R.key = key;
    try {
      const prm = R.sender.getParameters();
      if (!prm.encodings || !prm.encodings.length) return;
      Object.assign(prm.encodings[0], { maxBitrate: max, maxFramerate: fps, scaleResolutionDownBy: down });
      // Ante poca red, antes menos resolución que tirones.
      prm.degradationPreference = "maintain-framerate";
      R.sender.setParameters(prm).then(() => rtcHint(fps < 5), () => { R.key = ""; }); // si no, se vuelve a probar en un segundo
    } catch { R.key = ""; }
  }

  // rtcDetail: para el diagnóstico (lo apunta el PC).
  function rtcDetail() {
    if (!R.pc) return "";
    const loc = Object.entries(R.local).map(([k, v]) => k + ":" + v).join(",");
    return `${R.pc.connectionState} ice ${R.pc.iceConnectionState} reunir ${R.pc.iceGatheringState} míos ${loc || "0"} suyos ${R.remote}` +
      (R.remoteBad ? ` rechazados ${R.remoteBad} (${R.badWhy})` : "") + (R.pair ? ` · ${R.pair}` : "") +
      (R.codec ? ` · ${R.codec} ${R.impl} ${R.hw ? "hw" : "sw"} límite ${R.limit}` : "");
  }

  // rtcState: cómo va WebRTC, en pocas palabras.
  function rtcState() {
    if (R.live && !R.cut) return "directa";
    if (!R.ok) return R.why || "este navegador no tiene WebRTC";
    if (S.cfg.rtc !== true) return "el PC no lo ofrece";
    if (R.cut || R.shaky) return "recuperando la conexión…";
    if (R.pc) return R.upAt ? "conectado, sin vídeo todavía" : "conectando…";
    const left = Math.round((R.failAt - performance.now()) / 1000);
    if (R.why) return R.why + (left > 0 ? ` · otra vez en ${left} s` : "");
    return "esperando";
  }

  // fail: no ha salido o se ha caído; se vuelve a probar más tarde (cada vez más tarde).
  function rtcStop(fail) {
    const pc = R.pc, dc = R.dc;
    if (!pc) return;
    const wasLive = R.live;
    if (fail) {
      R.failAt = performance.now() + RETRY[Math.min(R.fails, RETRY.length - 1)];
      R.fails++;
    }
    R.pc = R.dc = R.sender = null;
    R.live = R.cut = R.shaky = false;
    R.badAt = 0;
    try { if (dc) { dc.onopen = dc.onmessage = null; dc.close(); } } catch { /* ya cerrado */ }
    try { pc.close(); } catch { /* ya cerrada */ }
    const was = S.connected;
    S.connected = S.up;
    if (fail) send({ t: "rtcstop" });
    if (was && !S.connected && !S.bye) watchLost();
    H.forceKey = true; // el vídeo vuelve por la conexión de siempre: el PC necesita un clave
    feed();
    if (wasLive || fail || was !== S.connected) { sendState(true); render(); }
  }

  // Números de WebRTC (para la hoja y el PC).
  async function rtcStats() {
    const pc = R.pc, sender = R.sender;
    if (!sender || pc.connectionState !== "connected") return;
    let st;
    try { st = await pc.getStats(); } catch { return; }
    if (R.pc !== pc) return;
    st.forEach((r) => {
      if (r.type === "outbound-rtp" && r.kind === "video") {
        if (R.bytesAt && r.timestamp > R.bytesAt) S.rtcKbps = Math.round((r.bytesSent - R.bytes) * 8 / (r.timestamp - R.bytesAt));
        R.bytes = r.bytesSent; R.bytesAt = r.timestamp;
        R.fps = Math.round(r.framesPerSecond || 0);
        R.kbps = Math.round((r.targetBitrate || 0) / 1000);
        R.impl = r.encoderImplementation || "";
        R.limit = r.qualityLimitationReason || "none";
        R.hw = r.powerEfficientEncoder === true || /mediacodec|hardware|external|videotoolbox/i.test(R.impl);
        const c = r.codecId && st.get(r.codecId);
        if (c) R.codec = c.mimeType.replace(/^video\//i, "");
        if (R.live && r.frameWidth) { S.sentW = r.frameWidth; S.sentH = r.frameHeight; }
      }
      if (r.type === "media-source" && r.kind === "video") R.camFps = Math.round(r.framesPerSecond || 0);
      if (r.type === "remote-inbound-rtp" && r.kind === "video" && r.roundTripTime) R.rtt = Math.round(r.roundTripTime * 1000);
      if (r.type === "transport" && r.selectedCandidatePairId) {
        const p = st.get(r.selectedCandidatePairId), l = p && st.get(p.localCandidateId), m = p && st.get(p.remoteCandidateId);
        if (l && m) R.pair = `${l.candidateType}→${m.candidateType} ${l.protocol || ""}${l.networkType ? " " + l.networkType : ""}`;
      }
    });
  }

  function onAck(m) {
    S.lastAck = performance.now();
    S.inflight = Math.max(0, S.inflight - 1);
    const t0 = S.sent.get(m.n);
    if (t0 !== undefined) { S.sent.delete(m.n); addRTT(performance.now() - t0); }
    if (S.sent.size > 60) S.sent.clear();
    S.frames++;
  }

  function addRTT(ms) {
    S.rtt = S.rttN ? S.rtt * 0.8 + ms * 0.2 : ms;
    S.rttN++;
    // La mínima de los últimos 10 s es la latencia de la red sin colas: si la media se
    // aleja mucho, se está acumulando vídeo por el camino.
    const now = performance.now();
    if (!S.rttMin || ms < S.rttMin || now - S.rttMinAt > 10000) { S.rttMin = ms; S.rttMinAt = now; }
  }

  // Cada segundo se ajusta solo:
  //  - la red no da abasto (fotogramas esperando a la red) → menos calidad;
  //  - el móvil no da abasto (todos los codificadores ocupados) → en automático,
  //    menos resolución (bajar la calidad apenas ahorra trabajo al móvil);
  //  - sobra de todo → poco a poco, más calidad y más resolución.
  setInterval(() => {
    const now = performance.now();
    S.fpsNow = R.live ? R.fps : S.frames; S.frames = 0;
    S.camFps = !S.started ? 0 : R.live ? R.camFps : S.camFrames; S.camFrames = 0;
    S.kbps = R.live ? S.rtcKbps || 0 : Math.round(S.bytes * 8 / 1000); S.bytes = 0;
    // La cámara daba imagen y ha dejado de darla sin avisar: se abre de nuevo.
    if (S.camFps > 0) { S.camSeen = S.track; S.camDead = 0; }
    else if (S.started && !S.starting && !S.hidden && S.cfg.fps > 4 && (R.live || feeding) && S.camSeen === S.track && now - S.shownAt > 4000) {
      if (++S.camDead >= 5) { S.camDead = 0; S.camSeen = null; startCamera(); } // solo una vez por cámara abierta
    }
    checkCapture(); // por si el cambio de tamaño llegó mientras se abría la cámara
    lowLight(now);
    if (rtcWanted()) rtcStart();
    else if (R.pc && S.cfg.rtc !== true) rtcStop(false);
    else if (R.pc && !R.upAt && now - R.startAt > 12000) { // no conecta
      send({ t: "state", rtcDbg: "al rendirse: " + rtcDetail() });
      R.why = "la red no deja conexión directa";
      rtcStop(true);
    } else if (R.badAt && !S.hidden && now - R.badAt > 5000) { // se ha cortado y no vuelve: otra nueva
      R.why = "se ha cortado";
      rtcStop(true);
    } else if (R.pc && R.upAt && !R.live && !R.badAt && S.started && !S.hidden && S.cfg.fps > 4 && now - Math.max(R.upAt, S.startAt, S.shownAt) > 8000) {
      send({ t: "state", rtcDbg: "sin vídeo: " + rtcDetail() });
      R.why = "conecta, pero no llega el vídeo";
      rtcStop(true);
    }
    if (R.live && now - R.liveAt > 30000) R.fails = 0; // va bien: si se cae, se reintenta enseguida
    if (R.pc) { rtcParams(); rtcStats(); }
    if (R.live && now - R.liveAt < 5000) sendState(false); // los primeros números, sin esperar
    feed();
    const target = Math.max(1, S.cfg.fps), interval = 1000 / target;
    const sent = S.sentCount, net = S.netBusy, cpu = S.cpuBusy;
    S.sentCount = 0; S.netBusy = 0; S.cpuBusy = 0;
    if (!feeding || !S.up || target <= 4 || S.hidden) { render(); return; } // por WebRTC lo ajusta el propio navegador
    const short = sent < target * 0.85;
    if (useH264() && H.cfg) {
      // Tasa de bits: baja deprisa si la red no da abasto o si crece la cola por el
      // camino (la latencia sube sobre la mínima); sube despacio si va holgado.
      const queued = S.rttN > 3 && S.rtt > S.rttMin + Math.max(80, interval * 3);
      if ((short && net > target * 0.2) || queued) { H.br = Math.max(H.minBr, Math.round(H.br * 0.75)); H.up = 0; }
      else if (!short && net === 0 && ++H.up >= 3) { H.br = Math.min(H.maxBr, Math.round(H.br * 1.15)); H.up = 0; }
      h264SetBitrate(H.br);
      S.q = H.maxBr ? H.br / H.maxBr : S.q;
    } else if (short && net > target * 0.2) S.q = Math.max(0.3, S.q - 0.05);
    else if (!short && net === 0 && S.rtt < interval * 3) S.q = Math.min(0.82, S.q + 0.02);
    if (!S.cfg.adjust.res) {
      if (short && cpu > target * 0.2) {
        S.better = 0;
        if (++S.worse >= 2 && S.scaleStep < SCALES.length - 1) { S.scaleStep++; S.worse = 0; }
      } else if (cpu === 0 && (useH264() || S.encMs < interval * enc.count * 0.35)) {
        S.worse = 0;
        if (++S.better >= 5 && S.scaleStep > 0) { S.scaleStep--; S.better = 0; }
      } else { S.worse = 0; S.better = 0; }
    }
    render();
  }, 1000);

  // Señal de vida y estado cada 4 s (también mide la latencia). La señal va siempre por la
  // conexión de siempre, para saber si sigue viva aunque el vídeo vaya por WebRTC.
  setInterval(() => {
    if (S.up && S.transport) S.transport.send({ t: "ping", ts: performance.now() });
    if (S.connected) sendState(false);
  }, 4000);

  // Una conexión puede quedarse muerta sin cerrarse (el túnel se atasca, el móvil
  // cambia de wifi a datos…): si no llega nada del PC en un rato, se rehace.
  setInterval(() => {
    if (!S.up || S.bye) return;
    const now = performance.now();
    if ((S.inflight > 0 && now - S.lastAck > 5000) || now - S.lastPong > 11000) {
      S.inflight = 0;
      connect();
      S.connected = rtcTalks();
      render();
    }
  }, 1000);

  // Al cambiar de red (de wifi a datos) no se espera a que caduque nada: si el PC no
  // contesta en 3 s, se vuelve a conectar, y WebRTC se prueba de nuevo.
  function netChanged() {
    if (S.bye) return;
    R.failAt = 0;
    if (!S.up) { retryDelay = 1000; connect(); return; }
    S.lastPong = Math.min(S.lastPong, performance.now() - 8000);
    S.transport.send({ t: "ping", ts: performance.now() });
  }
  window.addEventListener("online", netChanged);
  if (navigator.connection && navigator.connection.addEventListener) {
    let kind = navigator.connection.type;
    navigator.connection.addEventListener("change", () => { if (navigator.connection.type !== kind) { kind = navigator.connection.type; netChanged(); } });
  }

  let battery = null;
  if (navigator.getBattery) navigator.getBattery().then((b) => {
    battery = b;
    const up = () => sendState(true);
    b.addEventListener("levelchange", up);
    b.addEventListener("chargingchange", up);
  }).catch(() => {});

  let lastState = "";
  function sendState(force) {
    const st = {
      t: "state",
      visible: !S.hidden,
      live: !!(S.started && S.track && S.track.readyState === "live" && !S.track.muted),
      q: Math.round(S.q * 100) / 100,
      rtt: Math.round(S.rtt),
      caps: { ...S.caps, cameras: S.cameras, filters: S.filterOK, model },
      camW: video.videoWidth, camH: video.videoHeight,
      dz: !nativeZoom(), // el zoom es digital: lo pone el PC
      ev: LUZ.track === S.track ? LUZ.ev : 0, // lo que se le ha quitado de exposición
      rtc: rtcState(), rtcDbg: rtcDetail(), codec: R.live ? R.codec.toLowerCase() || "h264" : useH264() ? "h264" : "jpeg",
      enc: R.live ? `${R.codec} ${R.impl} ${R.hw ? "hw" : "sw"}` : H.cfg ? `${H.cfg.codec} ${H.cfg.width}x${H.cfg.height} ${H.hw ? "hw" : "sw"} ${H.path} · ${H.info}` : H.info, hw: R.live ? R.hw : useH264() && H.hw,
      kbps: R.live ? R.kbps : useH264() ? Math.round(H.cfgBr / 1000) : 0,
    };
    if (R.live && R.rtt) st.rtt = R.rtt;
    if (battery) { st.battery = Math.round(battery.level * 100) / 100; st.charging = battery.charging; }
    const key = JSON.stringify(st);
    if (!force && key === lastState) { send({ t: "state", q: st.q, rtt: st.rtt, cam: S.camFps, kbps: st.kbps }); return; }
    lastState = key;
    st.cam = S.camFps;
    send(st);
  }

  // ---------- foto ----------
  // A la resolución del vídeo, con el mismo encuadre que lo que se emite.
  function takePhoto() {
    if (!S.started || !video.videoWidth) return;
    const c = document.createElement("canvas"), cx = c.getContext("2d", { alpha: false });
    const a = S.cfg.adjust, rot = (a.rotate || 0) % 180;
    let w = rot ? video.videoHeight : video.videoWidth;
    let h = Math.round(w * S.cfg.h / S.cfg.w);
    const vh = rot ? video.videoWidth : video.videoHeight;
    if (h > vh) { h = vh; w = Math.round(h * S.cfg.w / S.cfg.h); }
    const g = geometry(w & ~1, h & ~1);
    if (!g) return;
    c.width = g.w; c.height = g.h;
    cx.imageSmoothingQuality = "high";
    paintFrame(cx, video, g, false);
    c.toBlob((blob) => {
      if (!blob || !S.up) { toast("No se ha podido mandar la foto"); return; }
      S.transport.sendBlob(new Blob([header(2, 0), blob]));
      flash();
    }, "image/jpeg", 0.93);
  }

  function flash() {
    const f = document.createElement("div");
    f.style.cssText = "position:absolute;inset:0;background:#fff;z-index:60;opacity:.85;transition:opacity .35s";
    app.appendChild(f);
    requestAnimationFrame(() => { f.style.opacity = "0"; });
    setTimeout(() => f.remove(), 400);
    toast("📸 Foto guardada en el PC");
  }

  // ---------- pantalla ----------
  async function keepAwake() {
    if (!("wakeLock" in navigator) || S.hidden || !S.started) return;
    try {
      if (S.wake && !S.wake.released) return;
      S.wake = await navigator.wakeLock.request("screen");
    } catch { /* sin batería o no permitido: el modo negro sigue ayudando */ }
  }

  document.addEventListener("visibilitychange", () => {
    S.hidden = document.visibilityState === "hidden";
    if (S.hidden) {
      sendState(true);
      return;
    }
    // Al volver: la cámara puede haberse parado (Android la corta en segundo plano).
    if (S.started && (!S.track || S.track.readyState !== "live")) startCamera();
    else if (S.started) {
      if (IOS) { // el iPhone deja la vista previa en negro aunque la cámara siga
        video.srcObject = null;
        setTimeout(() => { if (S.stream) { video.srcObject = S.stream; video.play().catch(() => {}); } }, 100);
      } else video.play().catch(() => {});
      feeding = null;
      feed();
      // Y a veces la cámara no vuelve sola: se abre otra vez.
      const track = S.track;
      setTimeout(() => { if (S.track === track && track && track.muted && !S.hidden && !S.bye) startCamera(); }, 1500);
    }
    keepAwake();
    S.shownAt = performance.now();
    if (R.pc && R.upAt && R.pc.connectionState !== "connected") rtcStop(false); // se cayó mientras no se veía
    R.failAt = 0;
    if (!S.up && !S.bye) connect();
    else if (rtcWanted()) rtcStart();
    sendState(true);
    render();
  });

  window.addEventListener("pageshow", (e) => { if (e.persisted && !S.up) connect(); });
  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener)
    navigator.mediaDevices.addEventListener("devicechange", () => listCameras().then(() => sendState(true)));

  function fullscreen(on) {
    const d = document;
    if (on && !d.fullscreenElement && d.documentElement.requestFullscreen) d.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    if (!on && d.fullscreenElement) d.exitFullscreen().catch(() => {});
  }

  function setBlack(on) {
    S.black = on;
    $("#black").hidden = !on;
    const hint = $("#black-hint");
    hint.classList.remove("gone");
    if (on) {
      setTimeout(() => hint.classList.add("gone"), 3500);
      fullscreen(true);
    }
    render();
  }

  let lastTap = 0;
  $("#black").addEventListener("pointerdown", () => {
    const now = Date.now();
    if (now - lastTap < 350) setBlack(false);
    else { $("#black-hint").classList.remove("gone"); setTimeout(() => $("#black-hint").classList.add("gone"), 2500); }
    lastTap = now;
  });

  // Los controles se esconden solos para no tapar la imagen.
  let calmTimer = 0;
  function wake() {
    app.classList.remove("calm");
    clearTimeout(calmTimer);
    calmTimer = setTimeout(() => { if ($("#sheet").hidden) app.classList.add("calm"); }, 5000);
  }
  $("#stage").addEventListener("pointerdown", wake);

  // ---------- controles ----------
  function adjust(patch) {
    clearTimeout(dragTimer);
    dragTimer = 0;
    S.cfg.adjust = { ...S.cfg.adjust, ...patch };
    send({ t: "adjust", adjust: S.cfg.adjust });
    if ("facing" in patch || "lens" in patch) startCamera();
    else { applyTrackControls(); checkCapture(); }
    syncSheet();
    render();
  }

  // Mientras se arrastra un control: el PC lo va viendo (unas 10 veces por segundo).
  let dragAt = 0, dragTimer = 0, dragKey = "", dragSeen = 0;
  function adjustSoon() {
    if (dragTimer) return;
    dragTimer = setTimeout(() => { dragTimer = 0; dragAt = performance.now(); send({ t: "adjust", adjust: S.cfg.adjust, drag: true }); },
      Math.max(0, 100 - (performance.now() - dragAt)));
  }

  $("#go").addEventListener("click", () => {
    S.bye = ""; S.stopped = false;
    fullscreen(true);
    startCamera();
  });
  $("#b-flip").addEventListener("click", () => {
    wake();
    if (S.cameras.length > 2 && S.cfg.adjust.lens) {
      // Con varias lentes, va pasando por todas.
      const i = S.cameras.findIndex((c) => c.id === S.cfg.adjust.lens);
      adjust({ lens: S.cameras[(i + 1) % S.cameras.length].id });
      return;
    }
    const facing = S.cfg.adjust.facing === "user" ? "environment" : "user";
    adjust({ facing, lens: "", mirror: facing === "user" ? S.cfg.adjust.mirror : false, zoom: 1 });
  });
  $("#b-torch").addEventListener("click", () => { wake(); adjust({ torch: !S.cfg.adjust.torch }); });
  $("#b-black").addEventListener("click", () => setBlack(true));
  $("#b-full").addEventListener("click", () => { wake(); fullscreen(!document.fullscreenElement); });
  $("#b-tune").addEventListener("click", () => openSheet(true));
  $("#sheet-bg").addEventListener("click", () => openSheet(false));
  $("#b-stop").addEventListener("click", () => {
    openSheet(false);
    S.stopped = true;
    stopCamera();
    sendState(true);
    render();
  });

  function openSheet(on) {
    $("#sheet").hidden = !on;
    $("#sheet-bg").hidden = !on;
    if (on) { app.classList.remove("calm"); syncSheet(); }
    else wake();
  }

  const zr = $("#zoom-range");
  zr.addEventListener("input", () => {
    wake();
    S.cfg.adjust.zoom = Number(zr.value); dragKey = "zoom"; dragSeen = performance.now();
    applyTrackControls();
    if (!nativeZoom()) adjustSoon();
    render();
  });
  zr.addEventListener("change", () => adjust({ zoom: Number(zr.value) }));

  for (const k of ["brightness", "contrast", "saturation"]) {
    const el = $("#a-" + k);
    el.addEventListener("input", () => { S.cfg.adjust[k] = Number(el.value); dragKey = k; dragSeen = performance.now(); adjustSoon(); render(); });
    el.addEventListener("change", () => adjust({ [k]: Number(el.value) }));
  }
  $("#a-mirror").addEventListener("click", () => adjust({ mirror: !S.cfg.adjust.mirror }));
  $("#a-rotate").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) adjust({ rotate: Number(b.dataset.v) }); });
  $("#a-fit").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) adjust({ fit: b.dataset.v }); });
  $("#a-lens").addEventListener("change", (e) => adjust({ lens: e.target.value }));
  $("#a-reset").addEventListener("click", () => adjust({ ...DEFAULT_ADJUST, facing: S.cfg.adjust.facing, lens: S.cfg.adjust.lens, res: S.cfg.adjust.res, fps: S.cfg.adjust.fps }));
  $("#a-res").addEventListener("change", (e) => { S.scaleStep = 0; adjust({ res: Number(e.target.value) }); });
  $("#a-fps").addEventListener("change", (e) => adjust({ fps: Number(e.target.value) }));

  // Instalar como app (solo con certificado de verdad: el enlace de Cloudflare).
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; $("#b-install").hidden = false; });
  $("#b-install").addEventListener("click", async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    $("#b-install").hidden = true;
  });
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js", { scope: base }).catch(() => { /* certificado propio: sin app instalable */ });
  }

  // ---------- pintar ----------
  const fmt1 = (v) => v.toFixed(1).replace(".", ",");
  const pct = (v) => Math.round(v * 100) + "%";

  function syncSheet() {
    if ($("#sheet").hidden) return;
    const a = S.cfg.adjust;
    for (const k of ["brightness", "contrast", "saturation"]) {
      const el = $("#a-" + k);
      if (document.activeElement !== el) put(el, "value", String(a[k]));
      put($("#v-" + k), "textContent", pct(a[k]));
    }
    put($("#filter-note"), "hidden", S.filterOK);
    $("#a-mirror").classList.toggle("on", !!a.mirror);
    $("#a-mirror").setAttribute("aria-checked", String(!!a.mirror));
    for (const b of $("#a-rotate").children) b.classList.toggle("on", Number(b.dataset.v) === a.rotate);
    for (const b of $("#a-fit").children) b.classList.toggle("on", b.dataset.v === a.fit);
    const sel = $("#a-lens");
    put($("#lens-row"), "hidden", S.cameras.length < 2);
    const opts = [`<option value="">Automática (${a.facing === "user" ? "delantera" : "trasera"})</option>`]
      .concat(S.cameras.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`)).join("");
    if (sel.dataset.k !== opts) { sel.innerHTML = opts; sel.dataset.k = opts; }
    put(sel, "value", a.lens || "");
    put($("#a-res"), "value", String(a.res || 0));
    put($("#a-fps"), "value", String(a.fps || 0));
    const vw = video.videoWidth, vh = video.videoHeight;
    const rows = [
      ["Conectado a", S.cfg.pc || "—"],
      ["Conexión", !S.connected ? "sin conexión" : R.live ? "WebRTC · directa al PC"
        : !S.up ? "WebRTC" : (S.transport.kind === "ws" ? "WebSocket" : "HTTP") + (location.hostname.endsWith("trycloudflare.com") ? " · Cloudflare" : " · directa") + (R.pc ? " (probando WebRTC…)" : "")],
      ["Cámara", vw ? `${vw}×${vh} · ${S.camFps} fps` + (camSlow() ? " (¿poca luz?)" : "") : "—"],
      ["Se envía", `${S.sentW || S.cfg.w}×${S.sentH || S.cfg.h} · ${S.fpsNow} fps · ${S.kbps} kb/s`],
      ["WebRTC", rtcState()],
      ["Calidad", R.live ? (R.rtt ? `${R.rtt} ms` : "—") : pct(S.q) + (S.rttN ? ` · ${Math.round(S.rtt)} ms` : "")],
      ["Compresión", R.live ? `${R.codec || "H.264"}${R.hw ? " por hardware" : ""}` + (R.kbps ? ` · hasta ${fmt1(R.kbps / 1000)} Mb/s` : "") + (R.limit === "bandwidth" ? " (la red da para esto)" : R.limit === "cpu" ? " (el móvil da para esto)" : "")
        : useH264() ? `H.264${H.hw ? " por hardware" : ""}` + (H.cfgBr ? ` · ${fmt1(H.cfgBr / 1e6)} Mb/s` : "")
        : `JPEG · ${enc.count} ${enc.count === 1 ? "hilo" : "hilos"}` + (S.encMs ? ` · ${Math.round(S.encMs)} ms por imagen` : "") + (H.failed ? ` (sin H.264: ${H.failed})` : "")],
    ].map(([k, v]) => `<span>${k}</span><b>${esc(v)}</b>`).join("");
    if (infoRows !== rows) { infoRows = rows; $("#info").innerHTML = rows; }
  }
  let infoRows = "";

  // La cámara da menos fotogramas de los que se piden: casi siempre es poca luz (el
  // móvil alarga la exposición), y eso no se arregla desde aquí.
  function camSlow() {
    return S.started && S.camFps > 0 && S.camFps < Math.min(S.cfg.fps, 30) * 0.75;
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  function render() {
    const c = S.cfg, a = c.adjust;
    // Vista previa: el vídeo con los mismos retoques que lo que se envía. Los colores,
    // solo si se han tocado: un filtro obliga a la gráfica a repintar cada fotograma.
    // Primero se gira y después se espeja (al revés sale otra cosa), y al girarla se
    // ajusta para que quepa.
    const z = (nativeZoom() ? 1 : a.zoom) * turnFit();
    const plain = !a.rotate && !a.mirror && z === 1;
    css(video, "transform", plain ? "" : `scale(${a.mirror ? -z : z}, ${z}) rotate(${a.rotate}deg)`);
    const tinted = S.filterOK && (a.brightness !== 1 || a.contrast !== 1 || a.saturation !== 1);
    css(video, "filter", tinted ? `brightness(${a.brightness}) contrast(${a.contrast}) saturate(${a.saturation})` : "");
    // En negro no hace falta pintar la vista previa, salvo que los fotogramas salgan de ella.
    css($("#stage"), "visibility", S.black && ((R.live && !R.cut) || hasProcessor) ? "hidden" : "");
    placeFrame();

    // Estado
    let kind = "", text;
    if (!S.connected) { kind = " bad"; text = S.bye ? "Desconectado" : "Buscando el PC…"; }
    else if (S.stopped || !S.started) text = "Conectado · sin emitir";
    else if (c.covered) { kind = " idle"; text = "Tapada desde el PC"; }
    else if (c.frozen) { kind = " idle"; text = "Imagen congelada en el PC"; }
    else if (c.role === "spare") { kind = " idle"; text = "En espera en " + (c.pc || "el PC"); }
    else if (c.watched) { kind = " live"; text = "En directo en " + (c.pc || "el PC"); }
    else if (c.fps <= 2) { kind = " idle"; text = "En reposo: nadie está mirando"; }
    else { kind = " ok"; text = "Conectado a " + (c.pc || "el PC"); }
    put($("#status"), "className", "status" + kind);
    put($("#status-text"), "textContent", text);
    const sc = $("#start-conn");
    put(sc, "className", "conn " + (S.connected ? "ok" : ""));
    put(sc.lastElementChild, "textContent", S.connected ? "Conectado a " + (c.pc || "el PC") : "Conectando con el PC…");

    const res = $("#chip-res");
    put(res, "hidden", !S.connected || !S.started || c.role === "spare");
    // El lado corto, como se suele decir (720p), vaya el móvil de pie o tumbado.
    put(res, "textContent", `${S.sentH ? Math.min(S.sentW, S.sentH) : c.h}p · ${S.fpsNow} fps`);
    const mode = $("#chip-mode");
    const slowCam = camSlow(), slowNet = !R.live && S.q < (useH264() ? 0.3 : 0.45), slowPhone = !R.live && !c.adjust.res && S.scaleStep > 0;
    put(mode, "hidden", !(S.connected && S.started && c.fps > 4 && (slowCam || slowNet || slowPhone)));
    put(mode, "textContent", slowCam ? `Cámara a ${S.camFps} fps: ¿poca luz?` : slowNet ? "Red lenta" : "Resolución reducida");

    // Botones
    put($("#b-torch"), "hidden", !S.caps.torch);
    $("#b-torch").classList.toggle("on", !!a.torch);
    put($("#b-full"), "hidden", !document.documentElement.requestFullscreen);
    const zoomMax = nativeZoom() ? S.caps.zoom.max : 5, zoomMin = nativeZoom() ? S.caps.zoom.min : 1;
    put(zr, "min", String(zoomMin)); put(zr, "max", String(Math.min(zoomMax, 10))); put(zr, "step", String(nativeZoom() ? S.caps.zoom.step : 0.05));
    if (document.activeElement !== zr) put(zr, "value", String(a.zoom));
    put($("#zoom-val"), "textContent", fmt1(a.zoom) + "×");
    put($("#zoom"), "hidden", !S.started);

    put($("#black-dot"), "className", "dot" + (!S.connected ? " bad" : c.fps <= 2 ? " idle" : ""));
    put($("#black-hint"), "textContent", !S.connected ? "Sin conexión con el PC: se reconecta solo. Toca dos veces para volver."
      : !S.started ? "No está emitiendo. Toca dos veces para volver."
      : "Sigue emitiendo. Toca dos veces para volver.");
    syncSheet();
  }

  // El recuadro marca lo que se ve en el PC (con el encuadre «rellenar»). Si se ve todo
  // no hay nada que marcar. El tamaño de la pantalla se guarda: preguntarlo cada vez
  // obliga al navegador a recolocar la página.
  let stageW = 0, stageH = 0;
  function stageSize() {
    if (!stageW) { const st = $("#stage"); stageW = st.clientWidth; stageH = st.clientHeight; }
  }

  // Lo que hay que encoger (o agrandar) el vídeo girado 90° para que entre en la pantalla.
  function turnFit() {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !((S.cfg.adjust.rotate || 0) % 180)) return 1;
    stageSize();
    return Math.min(stageW / vh, stageH / vw) / Math.min(stageW / vw, stageH / vh) || 1;
  }

  function placeFrame() {
    const f = $("#frame");
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || S.cfg.adjust.fit === "contain") { css(f, "display", "none"); return; }
    stageSize();
    const rot = (S.cfg.adjust.rotate || 0) % 180;
    const rw = rot ? vh : vw, rh = rot ? vw : vh;
    const shown = Math.min(stageW / rw, stageH / rh); // escala del vídeo en pantalla (contain)
    const target = S.cfg.w / S.cfg.h;
    // Con zoom digital el vídeo ya se ve agrandado: el recuadro se queda igual.
    let fw = rw * shown, fh = fw / target;
    if (fh > rh * shown) { fh = rh * shown; fw = fh * target; }
    if (S.cfg.adjust.zoom === 1 && rw * shown - fw < 2 && rh * shown - fh < 2) { css(f, "display", "none"); return; }
    css(f, "display", "block");
    css(f, "borderWidth", `${Math.max(0, Math.round((stageH - fh) / 2))}px ${Math.max(0, Math.round((stageW - fw) / 2))}px`);
  }

  window.addEventListener("resize", () => { stageW = 0; render(); });

  // ---------- avisos ----------
  let noticeAction = null, noticeAction2 = null;
  function notice(ic, title, text, btn, action, btn2, action2) {
    $("#notice-ic").textContent = ic;
    $("#notice-title").textContent = title;
    $("#notice-text").textContent = text;
    const b = $("#notice-btn"), b2 = $("#notice-btn2");
    b.hidden = !btn;
    b.textContent = btn || "";
    b2.hidden = !btn2;
    b2.textContent = btn2 || "";
    noticeAction = action || null;
    noticeAction2 = action2 || null;
    $("#notice").hidden = false;
  }
  $("#notice-btn").addEventListener("click", () => { $("#notice").hidden = true; if (noticeAction) noticeAction(); });
  $("#notice-btn2").addEventListener("click", () => { $("#notice").hidden = true; if (noticeAction2) noticeAction2(); });

  // ---------- otro PC: escanear un código ----------
  //
  // Cada enlace de Cloudflare es un sitio distinto para el navegador, y cambia cada
  // vez que se abre TurboCAM en el PC: desde aquí se puede pasar al nuevo sin salir.
  const LINK_RE = /^https:\/\/[^/\s]+\/c\/[0-9a-f]{32}\/?$/i;
  let scanStream = null, scanTimer = 0, resumeAfterScan = false;

  async function openScan() {
    openSheet(false);
    $("#notice").hidden = true;
    resumeAfterScan = S.started;
    if (S.started) stopCamera(true);
    $("#scan").hidden = false;
    $(".scan-box").classList.remove("found");
    $("#scan-input").value = "";
    const msg = $("#scan-msg");
    msg.textContent = "Apunta al código QR de la ventana de TurboCAM en el PC.";
    let det = null;
    try { if ("BarcodeDetector" in window) det = new BarcodeDetector({ formats: ["qr_code"] }); } catch { det = null; }
    if (!det) { msg.textContent = "Este navegador no lee códigos desde aquí: escanéalo con la app de la cámara o pega el enlace."; return; }
    try {
      scanStream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } });
    } catch {
      msg.textContent = "No se pudo abrir la cámara para escanear. Pega el enlace.";
      return;
    }
    const v = $("#scan-video");
    v.srcObject = scanStream;
    v.play().catch(() => {});
    const loop = async () => {
      if (!scanStream) return;
      try {
        for (const c of await det.detect(v)) if (goTo(c.rawValue, true)) return;
      } catch { /* aún sin imagen */ }
      scanTimer = setTimeout(loop, 200);
    };
    loop();
  }

  function closeScan(resume) {
    clearTimeout(scanTimer);
    if (scanStream) scanStream.getTracks().forEach((t) => t.stop());
    scanStream = null;
    $("#scan-video").srcObject = null;
    $("#scan").hidden = true;
    if (resume && resumeAfterScan && !S.bye) startCamera();
  }

  function goTo(url, fromCamera) {
    url = String(url || "").trim();
    if (!LINK_RE.test(url)) {
      $("#scan-msg").textContent = fromCamera ? "Ese código no es de TurboCAM: busca el de la ventana de TurboCAM." : "Ese enlace no es de TurboCAM.";
      return false;
    }
    if (!url.endsWith("/")) url += "/";
    $(".scan-box").classList.add("found");
    closeScan(false);
    location.href = url;
    return true;
  }

  $("#scan-form").addEventListener("submit", (e) => { e.preventDefault(); goTo($("#scan-input").value, false); });
  $("#scan-cancel").addEventListener("click", () => closeScan(true));
  $("#b-scan").addEventListener("click", openScan);
  $("#start-scan").addEventListener("click", openScan);

  // ---------- olvidar este PC ----------
  $("#b-forget").addEventListener("click", () => {
    openSheet(false);
    notice("🧹", "¿Olvidar este PC?", "El móvil se desconecta y deja de entrar solo. En el PC se borran sus ajustes. Para volver, se escanea el código otra vez.",
      "Olvidar", forget, "Cancelar", () => {});
  });

  async function forget() {
    send({ t: "forget" });
    S.bye = "forgotten";
    stopCamera();
    const t = S.transport;
    S.connected = S.up = false;
    setTimeout(() => { rtcStop(false); if (t) t.close(); }, 400); // que salga el «olvídame» antes de cerrar
    try { Object.keys(localStorage).filter((k) => k.startsWith("turbocam.")).forEach((k) => localStorage.removeItem(k)); } catch { /* modo privado */ }
    try {
      if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
      if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
    } catch { /* nada que borrar */ }
    notice("🧹", "PC olvidado", "Este móvil ya no se conecta a ese PC. Para volver, o para usar otro, escanea su código.", "Escanear un código", openScan);
    render();
  }

  // ---------- ¿dónde está el PC? ----------
  //
  // Si no conecta en unos segundos, se mira si es que el PC está apagado o que el
  // enlace ya no vale (TurboCAM se ha vuelto a abrir y Cloudflare ha dado otro, o se
  // ha renovado el secreto), y se ofrece escanear el nuevo.
  let everConnected = false, lostTimer = 0;
  function watchLost() {
    if (lostTimer) return; // ya está contando (los reintentos no lo reinician)
    lostTimer = setTimeout(async () => {
      lostTimer = 0;
      if (S.connected || S.bye || !$("#scan").hidden) return;
      let state = "off";
      try {
        const r = await fetch(base + "alive?t=" + Date.now(), { cache: "no-store" });
        state = r.ok ? "ok" : r.status === 404 ? "gone" : "off";
      } catch { state = "off"; }
      if (S.connected || S.bye || state === "ok") return;
      if (state === "gone") {
        notice("🔗", "Este enlace ya no vale", "En el PC se ha cambiado el enlace de TurboCAM. Escanea el código nuevo de su ventana.", "Escanear el código nuevo", openScan);
      } else {
        notice("📡", "No encuentro el PC", "TurboCAM no responde en este enlace. Si lo has vuelto a abrir en el PC, el enlace de Cloudflare es otro: escanea el código nuevo. Si no, sigo intentándolo solo.",
          "Escanear el código nuevo", openScan, "Seguir esperando", watchLost);
      }
    }, everConnected ? 15000 : 6000);
  }

  let toastTimer = 0;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }

  // ---------- arranque ----------
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const el = $("#start-err");
    el.textContent = "Este navegador no deja usar la cámara aquí. Abre el enlace del código QR (empieza por https) con Chrome o Safari.";
    el.hidden = false;
    $("#go").disabled = true;
  }
  connect();
  watchLost();
  render();
  wake();
  // Si el permiso ya se dio otra vez, se empieza sin tocar nada.
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: "camera" }).then((p) => { if (p.state === "granted") startCamera(); }).catch(() => {});
  }
})();
