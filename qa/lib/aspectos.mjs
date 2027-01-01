// Los aspectos que se prueban y cómo abrir una herramienta con uno puesto.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { arrancar } from './puente.mjs';
import { servir } from './servidor.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** El mismo cálculo que usa TurboSETUP. */
function paleta() {
  const w = {};
  new Function('window', readFileSync(join(RAIZ, 'installer/frontend/paleta.js'), 'utf8'))(w);
  return w.Paleta;
}
export const P = paleta();
// Los que vienen hechos y otros dos difíciles: el más suave que se puede poner, en oscuro y en claro.
export const ASPECTOS = {
  ...Object.fromEntries(P.ESTILOS.map((e) => [e.id, e.a])),
  'suave-oscuro': { fondo: '#3a3f2a', acento: '#7a5c9e', contraste: -1, capas: 2, lineas: 0, curva: 4, sombra: 2 },
  'suave-claro': { fondo: '#d9c7c7', acento: '#b0b64a', contraste: -1, capas: 2, lineas: 0, curva: 4, sombra: 2 },
};

/** Sirve una herramienta con un aspecto puesto (id de ASPECTOS; vacío, el de fábrica). */
export async function conAspecto(h, id) {
  if (id && !ASPECTOS[id]) throw new Error(`No hay ningún aspecto «${id}». Hay: ${Object.keys(ASPECTOS).join(', ')}`);
  const r = id && P.calcula(ASPECTOS[id]);
  if (!h.puente) return servir(join(RAIZ, h.carpeta), { aspecto: r ? P.css(r) : '' });
  if (!r) return arrancar(h.id, h.carpeta);
  const dir = mkdtempSync(join(tmpdir(), 'turboqa-aspecto-')), f = join(dir, 'aspecto.json');
  writeFileSync(f, JSON.stringify({ todas: r }));
  const s = await arrancar(h.id, h.carpeta, { TURBO_ASPECTO: f });
  return { ...s, cerrar: async () => { await s.cerrar(); rmSync(dir, { recursive: true, force: true }); } };
}
