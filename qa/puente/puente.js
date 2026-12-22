// Lado del navegador del puente: window.go y window.runtime como los pone Wails, pero
// hablando por HTTP con el Go de verdad.
(() => {
  const cola = {};
  const App = {};
  for (const n of Object.keys(window.__qaMetodos)) App[n] = async (...a) => {
    const r = await (await fetch('/__go/' + n, { method: 'POST', body: JSON.stringify(a.map((x) => x === undefined ? null : x)) })).json();
    if ('error' in r) { if (/^QA-/.test(r.error)) console.error(r.error); throw r.error; }
    return r.ok;
  };
  const on = (n, f) => { (cola[n] = cola[n] || []).push(f); return () => { cola[n] = cola[n].filter((g) => g !== f); }; };
  const anota = (n) => (...a) => { window.__qa && window.__qa.anota('ventana.' + n, a.join(' ').slice(0, 80)); };
  const rt = {
    EventsOn: on, EventsOnMultiple: on, EventsOnce: on, EventsOff: (n) => { delete cola[n]; },
    EventsEmit: (n, ...a) => { fetch('/__emite/' + n, { method: 'POST', body: JSON.stringify(a) }); },
    WindowIsMaximised: async () => false, WindowIsMinimised: async () => false, WindowIsFullscreen: async () => false, WindowGetSize: async () => ({ w: innerWidth, h: innerHeight }),
    ClipboardGetText: async () => '', ClipboardSetText: async () => { window.__qa && window.__qa.anota('portapapeles.escribir'); return true; },
    OnFileDrop: () => {}, OnFileDropOff: () => {}, ResolveFilePaths: () => {}, CanResolveFilePaths: () => false,
  };
  window.runtime = new Proxy(rt, { get: (t, k) => t[k] || anota(String(k)) });
  window.go = { main: { App } };
  const es = new EventSource('/__eventos');
  es.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.tipo === 'js') { (0, eval)(d.nombre); return; }
    for (const f of (cola[d.nombre] || []).slice()) f(...(d.datos || []));
  };
})();
