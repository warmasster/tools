// La ventanita de TurboVAULT pregunta al programa de fondo: aquí contesta esto.
{
  const como = location.search.slice(1) || 'abierta';
  const st = { agent: como !== 'sin-conexion', exists: como !== 'sin-boveda', unlocked: /abierta|sin-nada|sin-vincular/.test(como), paired: como !== 'sin-vincular', expires: Date.now() + 9 * 60000, error: como === 'sin-conexion' ? 'TurboVAULT no está instalado en este PC (o no se ha preparado la extensión desde sus ajustes).' : '' };
  const cuentas = [
    { id: 'a', title: 'Tienda de ejemplo', username: 'ana.garcia@correo.example', host: 'tienda.example', hasPassword: true, hasTotp: true },
    { id: 'b', title: 'Tienda (trabajo)', username: 'compras', host: 'tienda.example', hasPassword: true },
    { id: 'c', title: 'Foro', username: '', host: 'foro.example', hasPassword: true },
  ];
  const responde = (m) => {
    switch (m.type) {
      case 'aspecto': return globalThis.__qaAspecto || '';
      case 'popup:info': return { state: st, host: 'tienda.example', matches: st.unlocked && como === 'abierta' ? cuentas : [], code: '482 913' };
      case 'popup:search': return cuentas;
      case 'popup:copy': case 'popup:copyText': return { clearIn: 20 };
      case 'popup:generate': return { password: 'K7#mverde-Pino42' + String(Math.random()).slice(2, 6) };
      default: return true;
    }
  };
  window.chrome = { runtime: { id: 'qa', lastError: undefined, onMessage: { addListener() { } }, sendMessage: (m, f) => { const r = { ok: true, data: responde(m) }; if (f) setTimeout(() => f(r), 15); return Promise.resolve(r); } } };
}
