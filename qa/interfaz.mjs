// Revisa las interfaces con Chrome invisible.  node qa/interfaz.mjs [herramienta…] [--rapido] [--nulos]
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INTERFACES } from './herramientas.mjs';
import { Explorador } from './lib/explorar.mjs';
import { Informe } from './lib/informe.mjs';
import { Navegador } from './lib/navegador.mjs';
import { arrancar } from './lib/puente.mjs';
import { servir } from './lib/servidor.mjs';

// Pestañas a la vez: un tercio de los hilos (dibujar gasta bastante),
// para que el PC se pueda seguir usando.
const OBREROS = Math.max(2, Math.min(10, Math.floor(os.cpus().length / 3)));
export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function interfaces(informe, ids = [], { rapido = false, nulos = false, obreros = OBREROS } = {}) {
  const lista = INTERFACES.filter((h) => !ids.length || ids.includes(h.id));
  const nav = await new Navegador().abrir();
  try {
    for (const h of lista) {
      console.log(`  ${h.id}…`);
      const t0 = Date.now();
      let srv;
      try {
        srv = h.puente ? await arrancar(h.id, h.carpeta) : await servir(join(RAIZ, h.carpeta));
        const e = new Explorador(nav, { aislada: true, ...h, url: srv.url }, informe, obreros);
        await e.explorar();
        await e.menus();
        if (!rapido) for (const [m, t] of [['largo', 'Textos largos'], ['vacio', 'Sin datos'], ['fallos', 'Todo falla'], ...(nulos ? [['nulos', 'Listas nulas']] : [])]) if (!(h.sinVariantes || []).includes(m)) await e.variante(m, t);
        await e.antesDeCargar();
        await e.avisosRepetidos();
        const c = informe.cuenta(h.id);
        informe.paso(`Interfaz de ${h.id}`, !c.grave, `${e.pantallas.length} pantallas, ${e.menusVistos} menús, ${e.clics} clics, ${c.grave} graves, ${c.medio} medios, ${c.leve} leves`, Date.now() - t0);
        console.log(`  ${h.id}: ${e.pantallas.length} pantallas, ${e.menusVistos} menús, ${e.clics} clics · ${c.grave} graves, ${c.medio} medios, ${c.leve} leves · ${Math.round((Date.now() - t0) / 1000)} s`);
      } catch (err) {
        informe.paso(`Interfaz de ${h.id}`, false, err.stack);
        console.log(`  ${h.id}: ERROR ${err.stack}`);
      } finally { await srv?.cerrar(); }
    }
  } finally { await nav.cerrar(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const inf = new Informe(join(RAIZ, 'qa', 'informe', a.find((x) => !x.startsWith('--')) || 'todo'));
  await interfaces(inf, a.filter((x) => !x.startsWith('--')), { rapido: a.includes('--rapido'), nulos: a.includes('--nulos') });
  inf.escribir();
  inf.imprimir();
  process.exit(inf.lista().some((f) => f.nivel === 'grave') ? 1 : 0);
}
