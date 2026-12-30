// Comprueba que el QA ve los fallos puestos a propósito y no se inventa otros.
import { join } from 'node:path';
import { Explorador } from './lib/explorar.mjs';
import { Informe } from './lib/informe.mjs';
import { Navegador } from './lib/navegador.mjs';
import { servir } from './lib/servidor.mjs';
import { RAIZ } from './interfaz.mjs';

const TIENE = [
  ['no-hace-nada', '#muerto'], ['no-hace-nada', '#muerto2'], ['tapado', '#tapado'], ['fuera', '#fuera'], ['fuera', '#oculto'],
  ['js-error', 'noExiste'], ['js-promesa', 'sin atender'], ['sin-nombre', '#icono'], ['texto-cortado', '#corta'], ['textos-montados', '#t2'], ['contraste', '#gris'], ['texto-roto', '#nulo'], ['js-error', 'null (reading \'n\')'],
  ['sin-nombre', '#casilla-muda'], ['tapado', '#lejos-tapado'], ['cuelgue', '#bucle'],
];
const NO = ['#bien', '#llega', '#reloj', '#abre', '#dentro', '#menu', '#rueda', '#pronto', '#casilla', '#lejos', '.fila', '#avisa', '#casilla-apagada'];

export async function autoprueba() {
  const inf = new Informe(join(RAIZ, 'qa', 'informe', 'autoprueba'));
  const nav = await new Navegador({ limite: 8000 }).abrir(), srv = await servir(join(RAIZ, 'qa', 'autoprueba'));
  try { const e = new Explorador(nav, { id: 'autoprueba', url: srv.url, min: [960, 400], normal: [1000, 500] }, inf, 3); await e.explorar(); await e.variante('fallos', 'Todo falla'); await e.antesDeCargar(); } finally { srv.cerrar(); await nav.cerrar(); }
  const l = inf.lista();
  const mal = [];
  for (const [t, d] of TIENE) if (!l.some((f) => f.tipo === t && `${f.familia} ${f.nombre} ${f.detalle}`.includes(d))) mal.push(`No ve: ${t} en ${d}`);
  for (const d of NO) for (const f of l) if (f.familia.endsWith(d) && !/contraste/.test(f.tipo)) mal.push(`Se inventa: ${f.tipo} en ${d} (${f.detalle})`);
  return mal;
}
if (process.argv[1]?.endsWith('autoprueba.mjs')) { const m = await autoprueba(); console.log(m.length ? m.join('\n') : 'El QA ve todos los fallos puestos a propósito'); process.exitCode = m.length ? 1 : 0; }
