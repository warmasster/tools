// Programa de mentira de TurboDL: contesta lo mismo que TurboDL.exe y no baja nada.
{
  const TOTAL = 734003200, DIR = 'C:\\Users\\Ejemplo\\Downloads\\';
  chrome.runtime.connectNative = () => {
    const oye = [];
    const manda = (m) => setTimeout(() => oye.forEach((f) => f(m)), 5);
    const progreso = (id, hecho, speed) => manda({ type: 'progress', id, progress: { bytesDone: TOTAL * hecho, size: TOTAL, speed, eta: speed ? 40 : -1, connections: speed ? 16 : 0, segments: [[0, TOTAL / 2, TOTAL * hecho * 0.7, 1], [TOTAL / 2, TOTAL, TOTAL / 2 + TOTAL * hecho * 0.3, 1]] } });
    const orden = {
      hello: () => ({ version: '1.1.2', downloadsDir: DIR.slice(0, -1) }),
      start: ({ id, filename }) => {
        manda({ type: 'info', id, info: { partPath: DIR + filename + '.part', finalPath: DIR + filename, rangeOK: true, size: TOTAL } });
        manda({ type: 'status', id, status: 'downloading' });
        progreso(id, 0.42, 48e6);
        if (/informe/.test(filename)) manda({ type: 'status', id, status: 'done', path: DIR + filename, size: TOTAL });
        if (/instalador/.test(filename)) manda({ type: 'status', id, status: 'error', error: 'El servidor ha cortado la conexión.' });
        if (/pel/.test(filename)) manda({ type: 'status', id, status: 'paused' });
        return {};
      },
      pause: ({ id }) => { progreso(id, 0.42, 0); manda({ type: 'status', id, status: 'paused' }); return {}; },
      cancel: () => ({}), setConnections: () => ({}), open: () => ({}), show: () => ({}), stat: () => ({ exists: true, size: TOTAL }),
    };
    return {
      postMessage: (m) => manda({ type: 'reply', reqId: m.reqId, ok: !!orden[m.cmd], result: orden[m.cmd]?.(m), error: orden[m.cmd] ? '' : 'orden desconocida: ' + m.cmd }),
      disconnect() { }, onMessage: { addListener: (f) => oye.push(f) }, onDisconnect: { addListener() { } },
    };
  };
  chrome.notifications.create = (...a) => { const f = a.find((x) => typeof x === 'function'); f?.('qa'); return Promise.resolve('qa'); };
  let ultima = Promise.resolve();
  chrome.runtime.onMessage.addListener((m, _s, responde) => {
    if (m?.qa !== 'siembra') return;
    ultima = ultima.then(async () => {
      const t = self.turbodl, { downloads, history } = await t.list();
      await chrome.storage.local.remove('settings');
      for (const d of downloads) await t.cancel(d.id).catch(() => { });
      if (history.length < 2) for (const f of ['informe trimestral.pdf', 'informe de gastos con un nombre bastante largo.xlsx']) await t.addUrl(__qaServidor + encodeURIComponent(f), '');
      for (const f of ['copia de seguridad.zip', 'película de las vacaciones.mkv', 'instalador.exe']) await t.addUrl(__qaServidor + encodeURIComponent(f), '');
    }).then(() => responde({ ok: true }), (e) => responde({ ok: false, error: String(e) }));
    return true;
  });
}
