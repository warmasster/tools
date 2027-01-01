// Todo el QA de una vez, sin tocar la pantalla.  node qa/qa.mjs [herramienta…] [--rapido] [--sin-go]
// Va con pocas cosas a la vez, para poder seguir usando el PC. Sin prioridad baja: Windows
// la arrincona en los núcleos pequeños y, si están ocupados, no arranca ni Chrome.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { INTERFACES } from './herramientas.mjs';
import { RAIZ } from './interfaz.mjs';
import { ENTORNO } from './lib/puente.mjs';

const args = process.argv.slice(2), ids = args.filter((a) => !a.startsWith('--')).map((a) => a.toLowerCase());
const rapido = args.includes('--rapido'), sinGo = args.includes('--sin-go');
const SAL = join(RAIZ, 'qa', 'informe');
mkdirSync(SAL, { recursive: true });

const nodo = (que, ...a) => [process.execPath, [join(RAIZ, 'qa', que), ...a], RAIZ];
// Una prueba que escucha fuera de 127.0.0.1 saca el aviso del cortafuegos: aquí nunca van las TURBO…_REAL.
const LIMPIO = Object.fromEntries(Object.entries(ENTORNO).filter(([k]) => !/^TURBO\w+_/.test(k)));
const GO = ['turbosend', 'turbocut', 'turbogames', 'turbomenu', 'turbovault', 'turbocam', 'turbomon', 'turboblock/native', 'installer'];

const tareas = [
  { id: 'reglas', nombre: 'Reglas del código (contrato con Go, guardado seguro, nombres que no se cambian)', orden: nodo('estatico.mjs'), pesa: 1 },
  { id: 'formatos', nombre: 'Lo que guardó cualquier versión se sigue leyendo', orden: nodo('formatos.mjs'), pesa: 1 },
  { id: 'autoprueba', nombre: 'El QA ve los fallos puestos a propósito', orden: nodo('autoprueba.mjs'), pesa: 1 },
];
if (!sinGo) {
  for (const c of GO) tareas.push({ id: 'go-' + c, de: c.split('/')[0].replace('installer', 'turbosetup'), nombre: `Pruebas de ${c}`, orden: ['go', ['test', '-short', './...'], join(RAIZ, c)], antes: ['go', ['vet', './...']], pesa: 1 });
  // La de velocidad tarda sola medio minuto: aparte.
  tareas.push({ id: 'go-turbodl', de: 'turbodl', nombre: 'Pruebas de turbodl', orden: ['go', ['test', '-short', '-skip', 'Speedup', './...'], join(RAIZ, 'turbodl/native')], antes: ['go', ['vet', './...']], pesa: 1 });
  tareas.push({ id: 'go-turbodl-velocidad', de: 'turbodl', nombre: 'Prueba de velocidad de turbodl', orden: ['go', ['test', '-short', '-run', 'Speedup', '.'], join(RAIZ, 'turbodl/native')], pesa: 1 });
}
for (const h of INTERFACES) tareas.push({ id: h.id, de: h.id, nombre: `Ventana de ${h.id}`, orden: nodo('interfaz.mjs', h.id, ...(rapido ? ['--rapido'] : [])), informe: h.id, pesa: 2 });
for (const e of ['turbodl', 'turboblock', 'turbovault']) tareas.push({ id: 'ext-' + e, de: e, nombre: `Extensión de ${e}`, orden: nodo('extensiones.mjs', e), informe: 'extensiones-' + e, pesa: 2 });
for (const [m, de] of [['turbosend-web', 'turbosend'], ['turbocam-movil', 'turbocam'], ['turbomenu-movil', 'turbomenu']]) tareas.push({ id: m, de, nombre: `Página ${m}`, orden: nodo('moviles.mjs', m), informe: m, pesa: 1 });

// Cada botón, uno a uno; y los aspectos de TurboSETUP en cada herramienta.
for (const f of readdirSync(join(RAIZ, 'qa/botones')).filter((x) => /^[a-z].*\.mjs$/.test(x))) tareas.push({ id: 'botones-' + f.slice(0, -4), de: f.split(/[-.]/)[0], nombre: `Botones de ${f.slice(0, -4)}`, orden: nodo('botones/' + f), pesa: 1 });
for (const id of [...INTERFACES.map((h) => h.id), 'turbodl', 'turboblock']) tareas.push({ id: 'aspectos-' + id, de: id, nombre: `Aspectos de ${id}`, orden: nodo('aspectos.mjs', id), pesa: 1 });

function corre([prog, a, cwd]) {
  return new Promise((ok) => {
    const p = spawn(prog, a, { cwd, env: LIMPIO, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    p.on('error', (e) => ok({ codigo: 1, out: String(e) }));
    p.on('close', (c) => ok({ codigo: c ?? 1, out }));
  });
}

const cola = tareas.filter((t) => !ids.length || !t.de || ids.includes(t.de));
const CABEN = Math.max(2, Math.floor(os.cpus().length / 3)); // «peso» a la vez: un tercio de los hilos
let peso = 0, hechas = 0;
const t0 = Date.now(), total = cola.length;
console.log(`QA de ${total} partes. Nada sale en la pantalla; se puede seguir usando el PC.`);
await new Promise((fin) => {
  const sigue = () => {
    if (hechas === total) return fin();
    for (let i = 0; i < cola.length; i++) {
      const t = cola[i];
      if (peso && peso + t.pesa > CABEN) continue;
      cola.splice(i--, 1); peso += t.pesa;
      (async () => {
        const t1 = Date.now();
        let r = t.antes ? await corre([...t.antes, t.orden[2]]) : { codigo: 0, out: '' };
        if (!r.codigo) r = await corre(t.orden);
        t.r = r; t.s = Math.round((Date.now() - t1) / 1000);
        if (t.informe) try { const j = JSON.parse(readFileSync(join(SAL, t.informe, 'informe.json'), 'utf8')); t.c = { grave: 0, medio: 0, leve: 0 }; for (const f of j.fallos) t.c[f.nivel]++; } catch { r.codigo ||= 1; }
        peso -= t.pesa; hechas++;
        const cuenta = t.c ? ` · ${t.c.grave} graves, ${t.c.medio} medios, ${t.c.leve} leves` : '';
        console.log(`[${hechas}/${total}] ${r.codigo ? 'MAL ' : 'bien'} ${t.nombre}${cuenta} · ${t.s} s`);
        if (r.codigo) console.log(r.out.split('\n').filter((l) => !/^(ok|\?) /.test(l)).slice(-25).map((l) => '      ' + l.slice(0, 220)).join('\n'));
        sigue();
      })();
    }
  };
  sigue();
});

const mal = tareas.filter((t) => t.r?.codigo), hechasT = tareas.filter((t) => t.r);
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
writeFileSync(join(SAL, 'index.html'), `<!doctype html><html lang="es"><meta charset="utf-8"><title>QA de las herramientas Turbo</title><style>
body{margin:0;padding:32px;background:#0a0b12;color:#eceef8;font:15px/1.5 "Segoe UI",system-ui,sans-serif}main{max-width:980px;margin:auto}h1{font-size:24px;margin:0 0 4px}p{color:#9196ae;margin:0 0 22px}
table{width:100%;border-collapse:collapse}td,th{padding:9px 12px;border-bottom:1px solid rgba(255,255,255,.08);text-align:left}th{color:#9196ae;font-weight:600;font-size:13px}.b{color:#34d399}.m{color:#f87171}a{color:#a5b4fc}pre{white-space:pre-wrap;font-size:12px;color:#c3c7da;margin:0}</style>
<main><h1>${mal.length ? `${mal.length} partes con fallos` : 'Todo bien'}</h1><p>${new Date().toLocaleString('es-ES')} · ${hechasT.length} partes · ${Math.round((Date.now() - t0) / 60000)} min</p>
<table><tr><th></th><th>Parte</th><th>Graves</th><th>Medios</th><th>Leves</th><th>Tiempo</th></tr>${hechasT.map((t) => `<tr><td class="${t.r.codigo ? 'm' : 'b'}">${t.r.codigo ? '✗' : '✓'}</td><td>${t.informe && existsSync(join(SAL, t.informe, 'index.html')) ? `<a href="${t.informe}/index.html">${esc(t.nombre)}</a>` : esc(t.nombre)}${t.r.codigo && !t.informe ? `<pre>${esc(t.r.out.slice(-3000))}</pre>` : ''}</td><td>${t.c?.grave ?? ''}</td><td>${t.c?.medio ?? ''}</td><td>${t.c?.leve ?? ''}</td><td>${t.s} s</td></tr>`).join('')}</table></main></html>`);
console.log(`\n${mal.length ? `Con fallos: ${mal.map((t) => t.nombre).join(', ')}` : 'Todo bien'} · ${Math.round((Date.now() - t0) / 1000)} s\nInforme: ${pathToFileURL(join(SAL, 'index.html'))}`);
process.exit(mal.length ? 1 : 0);
