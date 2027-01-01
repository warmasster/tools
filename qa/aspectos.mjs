// Los aspectos de TurboSETUP en todas las herramientas: que todo se siga leyendo con cada uno.
//   node qa/aspectos.mjs [herramienta…] [--solo=papel,nieve]
// Abre las pantallas principales de cada ventana, extensión incluida, y mide el contraste de cada texto.
// Para mirar uno a fondo (menús, ventanitas…): node qa/interfaz.mjs turbocut --rapido --aspecto=papel
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archivos, copia, EXTENSIONES, lee } from './extensiones.mjs';
import { INTERFACES } from './herramientas.mjs';
import { ASPECTOS, conAspecto, P } from './lib/aspectos.mjs';
import { Navegador, espera } from './lib/navegador.mjs';
import { servir } from './lib/servidor.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Pone un aspecto en una página ya abierta. */
const pon = (p, css) => p.js(`(() => { let s = document.getElementById('aspecto-vivo'); if (!s) { s = document.createElement('style'); s.id = 'aspecto-vivo'; document.querySelector('link[href="aspecto.css"]').after(s); } s.textContent = ${JSON.stringify(css + '*,*::before,*::after{animation:none!important;transition:none!important}')}; dispatchEvent(new Event('aspecto')); })()`);

/** Las extensiones: primero, que el aspecto llegue del programa a la página; luego, cada estilo en cada ventana. */
async function enExtensiones(ids, mira) {
  const papel = P.css(P.calcula(ASPECTOS.papel)), muestra = await archivos();
  await Promise.all(EXTENSIONES.filter((h) => !ids.length || ids.some((i) => h.id.startsWith(i))).map(async (h) => {
    const nav = await new Navegador({ extensiones: true }).abrir();
    let srv, url, dir;
    try {
      if (h.falso) {
        dir = copia(h.de, h.falso);
        writeFileSync(join(dir, 'qa-falso.js'), `globalThis.__qaServidor = 'http://127.0.0.1:${muestra.address().port}/'; globalThis.__qaAspecto = ${JSON.stringify(papel)};\n` + lee(h.falso));
        url = `chrome-extension://${(await nav.pide('Extensions.loadUnpacked', { path: dir })).id}/`;
        await espera(1200);
      } else { srv = await servir(join(RAIZ, h.de)); url = srv.url; }
      for (const [i, e] of h.inicios.entries()) {
        const [w, a] = h.normal, p = await nav.pagina({ ancho: w, alto: a, inicio: `window.__qaModo='';globalThis.__qaAspecto=${JSON.stringify(papel)};${h.antes || ''}\n${PAGINA}` });
        await p.ir(url + e.url); await espera(400);
        if (e.preparar) await e.preparar(p);
        for (let k = 0; k < 40 && (await p.js("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()")) !== ASPECTOS.papel.fondo; k++) await espera(50);
        const bg = await p.js("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()");
        if (bg !== ASPECTOS.papel.fondo) mira.mal(h.id, 'aspecto', e.url, `No le llega el aspecto elegido (fondo ${bg})`);
        await mira(h, p, `${i}-0`, !h.pagina);
        await p.cerrar();
      }
    } catch (x) { mira.mal(h.id, 'error', '', x.message.split('\n')[0]); } finally { await nav.cerrar(); await srv?.cerrar(); if (dir) rmSync(dir, { recursive: true, force: true }); }
  }));
  muestra.close(); muestra.closeAllConnections();
}

const PAGINA = readFileSync(join(RAIZ, 'qa/lib/pagina.js'), 'utf8');
const TIPOS = new Set(['contraste', 'texto-se-sale', 'desborde', 'textos-montados', 'error-js']);
export async function aspectos(ids = [], solo = [], { obreros = 5 } = {}) {
  const mal = new Map(), apunta = (h, m, pantalla, id) => {
    const c = `${h}|${m.tipo}|${m.familia}`;
    if (!mal.has(c)) mal.set(c, { h, pantalla, ...m, en: [] });
    if (id && !mal.get(c).en.includes(id)) mal.get(c).en.push(id);
  };
  const mira = async (h, p, pantalla, fija = true) => {
    for (const [id, x] of Object.entries(ASPECTOS)) {
      if (solo.length && !solo.includes(id)) continue;
      await pon(p, P.css(P.calcula(x)));
      n++;
      for (const m of await p.js(`__qa.revisar({fija:${fija}})`, 60_000)) if (TIPOS.has(m.tipo)) apunta(h.id, m, pantalla, id);
    }
  };
  mira.mal = (h, tipo, familia, detalle) => apunta(h, { tipo, familia, detalle }, '', '');
  const nav = await new Navegador().abrir();
  let n = 0;
  const tareas = [], srvs = [], ext = enExtensiones(ids, mira);
  try {
    for (const h of INTERFACES.filter((x) => !ids.length || ids.includes(x.id))) {
      // El Go de verdad se abre una vez y se le cambia la hoja; las de muestra también.
      const srv = await conAspecto(h, ''); srvs.push(srv);
      for (const [i, e] of (h.inicios || [{}]).entries()) tareas.push(async () => {
        const [w, a] = e.tam?.normal || h.normal, p = await nav.pagina({ aislada: true, ancho: w, alto: a, inicio: `window.__qaModo='';${PAGINA}` });
        try {
          await p.ir(srv.url + (e.url || ''));
          await espera(h.puente ? 1500 : 700);
          if (e.preparar) await e.preparar(p);
          const cuantas = await p.js(`(window.__pest = [...document.querySelectorAll('.nav button, nav button, .side button, .tabs button, [data-view], [data-tab]')].filter((b) => b.offsetParent && b.innerText.trim())).length`);
          for (let k = -1; k < Math.min(cuantas, 9); k++) {
            if (k >= 0) { await p.js(`window.__pest[${k}].isConnected && window.__pest[${k}].click()`); await espera(350); }
            await mira(h, p, `${i}-${k + 1}`);
          }
        } catch (x) { mira.mal(h.id, 'error', String(i), x.message.split('\n')[0]); }
        await p.cerrar();
      });
    }
    await Promise.all(Array.from({ length: obreros }, async () => { for (let t; (t = tareas.shift());) await t(); }));
    await ext;
  } finally { await nav.cerrar(); for (const s of srvs) await s.cerrar(); }
  return { n, mal: [...mal.values()] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), t0 = Date.now();
  const r = await aspectos(a.filter((x) => !x.startsWith('--')), (a.find((x) => x.startsWith('--solo=')) || '').slice(7).split(',').filter(Boolean));
  for (const m of r.mal) console.log(`${m.h} [${m.tipo}] ${m.detalle} · ${m.familia} · pantalla ${m.pantalla} · ${m.en.join(', ')}`);
  console.log(`${r.n} pantallas con ${Object.keys(ASPECTOS).length} aspectos, ${r.mal.length} pegas · ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exit(r.mal.length ? 1 : 0);
}
