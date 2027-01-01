/* TurboBLOCK · saltar los patrocinios de YouTube (mundo aislado). Solo está puesto si se ha
 * encendido en las opciones. Los trozos los busca lib/patrocinios.js en SponsorBlock. */
(() => {
  if (globalThis.__turboblockSponsor?.alive()) return;

  const videoId = () => {
    const m = /^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(location.pathname);
    return m ? m[1] : location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') || '' : '';
  };
  const RETRY = [2, 6, 20, 60]; // si no contestan, segundos hasta volver a preguntar

  let id = '', turn = 0, timer = 0;
  let parts = []; // { from, to, seen }: seen es que lo quiere ver
  let visits = []; // los momentos del vídeo a los que has ido tú
  let moving = null; // el vídeo que estás moviendo tú, hasta que se para en un sitio
  let jumping = NaN; // a dónde lo está llevando esto
  let stopped = false;

  // Al actualizarse la extensión, lo que ya estaba en la página se queda sin poder hablar con ella.
  const alive = () => { try { return !stopped && !!chrome.runtime.id; } catch { return false; } };
  const inside = (t, p) => t > p.from + 1 && t < p.to;

  function load(video) {
    clearTimeout(timer);
    id = video;
    turn++;
    parts = [];
    visits = [];
    moving = null;
    jumping = NaN;
    if (video) ask(turn, 0);
  }

  async function ask(mine, tries) {
    let r = null;
    try { r = await chrome.runtime.sendMessage({ type: 'sponsor', video: id }); } catch { /* se vuelve a probar */ }
    if (mine !== turn || !alive()) return;
    if (Array.isArray(r)) parts = r.map(([from, to]) => ({ from, to, seen: visits.some((t) => inside(t, { from, to })) }));
    else if (tries < RETRY.length) timer = setTimeout(ask, RETRY[tries] * 1000, mine, tries + 1);
    // Y si no hay manera, el vídeo se ve entero.
  }

  // El vídeo de la página: ni las muestras que se mueven solas ni un anuncio de YouTube.
  const mine = (v) => v instanceof HTMLVideoElement && Number.isFinite(v.duration) && !v.closest('.ad-showing, #inline-preview-player');
  // Hasta que no ha andado un poco, quien lo mueve es YouTube (un enlace con &t=, seguir por donde ibas…).
  const ran = (v) => { let s = 0; for (let i = 0; i < v.played.length; i++) s += v.played.end(i) - v.played.start(i); return s > 0.5; };

  function jump(video, to) {
    jumping = to;
    video.currentTime = to;
  }

  function check(ev) {
    if (!alive()) { stop(); return; }
    const now = videoId();
    if (now !== id) { load(now); return; }
    const v = ev.target;
    if (!mine(v) || v.paused || v.seeking) return;
    arrived(v);
    const end = (p) => Math.min(p.to, v.duration - 0.1);
    const p = parts.find((x) => !x.seen && v.currentTime >= x.from && v.currentTime < end(x) - 0.5);
    if (!p) return;
    const back = v.currentTime, at = turn;
    jump(v, end(p));
    globalThis.__turboblockNotice?.({
      text: 'Patrocinio saltado', seconds: 8,
      buttons: [{ id: 'back', text: 'Volver', run() { if (at === turn) { p.seen = true; jump(v, back); } } }],
    });
  }

  // Si eres tú quien va a ese trozo, es que lo quieres ver. YouTube cambia a veces el vídeo por
  // debajo y entonces no avisa de que ha llegado: por eso también se mira en check().
  function seeking(ev) {
    const v = ev.target;
    if (!mine(v) || Math.abs(v.currentTime - jumping) < 1) return;
    jumping = NaN;
    if (ran(v)) moving = v;
  }
  function seeked(ev) {
    jumping = NaN;
    if (mine(ev.target)) arrived(ev.target);
  }
  function arrived(v) {
    if (v !== moving) return;
    moving = null;
    visits.push(v.currentTime);
    for (const p of parts) if (inside(v.currentTime, p)) p.seen = true;
  }

  // Los sucesos de un vídeo no suben por la página, pero sí se pueden ver al bajar.
  const EVENTS = { timeupdate: check, seeking, seeked };
  function stop() {
    stopped = true;
    clearTimeout(timer);
    for (const t in EVENTS) document.removeEventListener(t, EVENTS[t], true);
  }
  for (const t in EVENTS) document.addEventListener(t, EVENTS[t], true);
  globalThis.__turboblockSponsor = { alive, stop };
  load(videoId());
})();
