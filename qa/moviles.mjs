// Revisa las páginas que se abren en el móvil (o en el navegador de otra persona).
//   node qa/moviles.mjs [turbosend-web] [turbocam-movil] [turbomenu-movil]
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RAIZ } from './interfaz.mjs';
import { Explorador } from './lib/explorar.mjs';
import { Informe } from './lib/informe.mjs';
import { espera, Navegador } from './lib/navegador.mjs';
import { arrancar, arrancarPrueba } from './lib/puente.mjs';
import { servir } from './lib/servidor.mjs';

const MOVIL = { sinEscape: [/./], min: [320, 568], normal: [390, 844], grande: [844, 390] }; // pequeño, normal y tumbado
const NAVEGADOR = { min: [360, 640], normal: [1100, 760], grande: [1920, 1040] };

/** Entra en el chat con un nombre, si lo pide. */
async function entra(p) {
  await p.js(`(async () => {
    for (let i = 0; i < 40 && document.querySelector('#join').hidden && document.querySelector('#text').disabled; i++) await new Promise((r) => setTimeout(r, 50));
    if (document.querySelector('#join').hidden) return;
    document.querySelector('#join-name').value = 'Marta';
    document.querySelector('#join-form').requestSubmit();
    for (let i = 0; i < 60 && document.querySelector('#text').disabled; i++) await new Promise((r) => setTimeout(r, 50));
  })()`);
}

const FICHEROS = [['Fotos/playa.jpg', 4200000], ['Fotos/un nombre de archivo larguísimo que no cabe en la pantalla de ningún móvil.jpg', 3100000], ['vídeo de la boda.mp4', 1900000000]].map(([name, size]) => ({ name, size }));
/** Lo que contesta el PC a la página del QR de TurboMENU. */
const QR = `{
  const como = location.search.slice(1), real = window.fetch;
  const info = { mode: como === 'recibir' ? 'receive' : 'send', name: 'Fotos del viaje', pc: 'PC-DE-ANA', files: ${JSON.stringify(FICHEROS)}, zip: true };
  if (como === 'uno') info.files = info.files.slice(2);
  info.total = info.files.reduce((n, f) => n + f.size, 0);
  let n = 0;
  window.fetch = async (u, o) => {
    u = String(u);
    if (/\\/info$/.test(u)) return como === 'cerrado' ? new Response('', { status: 404 }) : Response.json(info);
    if (/\\/dl\\//.test(u)) { n++; return Response.json({ started: true, done: n > 3, bytes: Math.min(info.total, n * info.total / 4), total: info.total, speed: 9e6 }); }
    if (/\\/t(\\?|$)/.test(u)) return Response.json(o && o.method === 'POST' ? { ok: true } : { n: 1, texts: /n=0/.test(u) ? [{ id: 'a', text: 'La clave del wifi: playa2026', url: '' }] : [] });
    return real(u, o);
  };
  HTMLAnchorElement.prototype.click = function () { window.__qa && window.__qa.anota('descarga', this.href); };
}`;

export const MOVILES = [
  {
    id: 'turbosend-web', ...NAVEGADOR, pagina: true, subdominios: true, obreros: 3,
    async abre() {
      const s = await arrancar('turbosend', 'turbosend');
      try {
        const st = (await (await fetch(s.url + '__go/GetState', { method: 'POST', body: '[]' })).json()).ok;
        return { url: `http://127.0.0.1:${st.port}/`, cerrar: () => s.cerrar() };
      } catch (e) { await s.cerrar(); throw e; }
    },
    ignorarErrores: [/404 \(Not Found\)/, /410 \(Gone\)/], // enlaces que ya no valen: salen a propósito
    inicios: [{ nombre: 'Portada', url: '' }, { nombre: 'No existe', url: 'r/no-existe' }, { nombre: 'Entrar', url: 'r/sala2', preparar: async (p) => { await p.js('localStorage.clear()'); await p.ir(await p.js('location.href')); await espera(400); } }, { nombre: 'Chat', url: 'r/sala1', preparar: entra }],
  },
  {
    id: 'turbocam-movil', ...MOVIL, camara: true, obreros: 1, // un móvil: con dos, el PC echa al primero
    // La pregunta de instalar la página la hace Chrome y deja la pestaña parada hasta que alguien contesta.
    antes: "addEventListener('beforeinstallprompt', (e) => { Object.defineProperty(e, 'prompt', { value: () => { __qa.anota('instalar'); } }); Object.defineProperty(e, 'userChoice', { value: Promise.resolve({ outcome: 'dismissed' }) }); }, true);",
    abre: () => arrancarPrueba('turbocam', 'turbocam', 'TestMovilQA', 'turbocam_movil_test.go'),
    inicios: [{ nombre: 'Inicio', url: '' }, { nombre: 'Emitiendo', url: '', preparar: async (p) => { await p.js("document.querySelector('#go').click()"); await p.js("new Promise((ok) => { const t = setInterval(() => { if (document.querySelector('#app').dataset.screen !== 'start') { clearInterval(t); ok(); } }, 60); setTimeout(ok, 5000); })"); await espera(400); } }],
  },
  {
    id: 'turbomenu-movil', ...MOVIL, obreros: 2, antes: QR,
    abre: () => servir(join(RAIZ, 'turbomenu', 'web')),
    inicios: ['varios', 'uno', 'recibir', 'cerrado'].map((e) => ({ nombre: e, url: `phone.html?${e}` })),
  },
];

async function una(h, informe) {
  const t0 = Date.now();
  let nav, srv;
  try {
    srv = await h.abre();
    nav = await new Navegador({ camara: h.camara }).abrir();
    const e = new Explorador(nav, { ...h, url: srv.url }, informe, h.obreros);
    await e.explorar();
    for (const [m, t] of h.id === 'turbomenu-movil' ? [['largo', 'Textos largos']] : []) await e.variante(m, t);
    const c = informe.cuenta(h.id);
    informe.paso(`Página ${h.id}`, !c.grave, `${e.pantallas.length} pantallas, ${e.clics} clics, ${c.grave} graves, ${c.medio} medios, ${c.leve} leves`, Date.now() - t0);
    console.log(`  ${h.id}: ${e.pantallas.length} pantallas, ${e.clics} clics · ${c.grave} graves, ${c.medio} medios, ${c.leve} leves · ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (err) {
    informe.paso(`Página ${h.id}`, false, err.stack);
    console.log(`  ${h.id}: ERROR ${err.stack}`);
  } finally { await nav?.cerrar(); await srv?.cerrar(); }
}

export async function moviles(informe, ids = []) { await Promise.all(MOVILES.filter((h) => !ids.length || ids.includes(h.id)).map((h) => una(h, informe))); }

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inf = new Informe(join(RAIZ, 'qa', 'informe', process.argv[2] || 'moviles'));
  await moviles(inf, process.argv.slice(2));
  inf.escribir();
  inf.imprimir();
  process.exit(inf.salida());
}
