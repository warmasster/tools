// Compila el Go de una herramienta con el puente del QA dentro y lo arranca aislado.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUESTRAS } from '../muestras.mjs';
import { espera, plazo } from './navegador.mjs';

const QA = resolve(dirname(fileURLToPath(import.meta.url)), '..'), RAIZ = resolve(QA, '..'), CACHE = join(QA, '.cache');
// Go compila como mucho con un tercio de los hilos, para dejar sitio a lo que se esté haciendo.
export const ENTORNO = { ...process.env, GOFLAGS: `${process.env.GOFLAGS || ''} -p=${Math.max(2, Math.floor(os.cpus().length / 3))}`.trim(), PATH: [join(process.env.LOCALAPPDATA, 'Programs', 'go', 'bin'), join(process.env.USERPROFILE, 'go', 'bin'), process.env.PATH].join(';') };

/** Go sin ventanas. */
export function go(args, { cwd, env = ENTORNO, ms = 600_000 } = {}) {
  return new Promise((ok) => {
    const p = spawn('go', args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }), ms);
    p.on('error', (e) => { clearTimeout(t); ok({ codigo: 1, salida: String(e) }); });
    p.on('exit', (c) => { clearTimeout(t); ok({ codigo: c ?? 1, salida: out }); });
  });
}

/** Carpetas de Windows de mentira: lo que guarde el programa cae aquí. */
export function aislado(base) {
  const e = { ...ENTORNO, USERPROFILE: base, HOME: base, APPDATA: join(base, 'AppData', 'Roaming'), LOCALAPPDATA: join(base, 'AppData', 'Local'), TEMP: join(base, 'Temp'), TMP: join(base, 'Temp'), TURBOQA: base };
  for (const d of [e.APPDATA, e.LOCALAPPDATA, e.TEMP]) mkdirSync(d, { recursive: true });
  return e;
}

/** Copia de Wails con un paquete de más (pkg/qa) que deja poner una ventana de mentira. */
async function wailsQA(mod) {
  const v = /github\.com\/wailsapp\/wails\/v2 (v[\d.]+)/.exec(mod)[1];
  const d = join(CACHE, 'wails-' + v);
  if (existsSync(join(d, 'pkg', 'qa', 'qa.go'))) return d;
  const r = await go(['env', 'GOMODCACHE'], { cwd: RAIZ });
  const tmp = d + '.' + process.pid;
  cpSync(join(r.salida.trim(), 'github.com', 'wailsapp', 'wails', 'v2@' + v), tmp, { recursive: true, filter: (s) => !/[\\/](node_modules|test|docs)([\\/]|$)/.test(s.slice(r.salida.trim().length)) });
  spawnSync('attrib', ['-R', join(tmp, '*'), '/S', '/D'], { windowsHide: true });
  mkdirSync(join(tmp, 'pkg', 'qa'), { recursive: true });
  const t = ['Frontend', 'Events', 'OpenDialogOptions', 'SaveDialogOptions', 'MessageDialogOptions', 'Screen', 'NotificationOptions', 'NotificationCategory', 'NotificationResult'];
  writeFileSync(join(tmp, 'pkg', 'qa', 'qa.go'), `package qa\n\nimport (\n\t"github.com/wailsapp/wails/v2/internal/frontend"\n\t"github.com/wailsapp/wails/v2/internal/logger"\n)\n\ntype (\n${t.map((x) => `\t${x} = frontend.${x}`).join('\n')}\n)\n\nfunc Logger() *logger.Logger { return logger.New(nil) }\n`);
  try { const { renameSync } = await import('node:fs'); renameSync(tmp, d); } catch { rmSync(tmp, { recursive: true, force: true }); }
  return d;
}

export async function compilar(id, carpeta) {
  const dir = join(RAIZ, carpeta), sal = join(CACHE, id);
  mkdirSync(sal, { recursive: true });
  const mod = readFileSync(join(dir, 'go.mod'), 'utf8');
  writeFileSync(join(sal, 'go.mod'), `${mod}\nreplace github.com/wailsapp/wails/v2 => ${JSON.stringify((await wailsQA(mod)).replaceAll('\\', '/'))}\n`);
  writeFileSync(join(sal, 'go.sum'), readFileSync(join(dir, 'go.sum')));
  writeFileSync(join(sal, 'overlay.json'), JSON.stringify({ Replace: { [join(dir, 'zz_puenteqa_test.go')]: join(QA, 'puente', 'puente_test.go'), [join(dir, 'zz_puenteqa_app_test.go')]: join(QA, 'puente', id + '_test.go') } }));
  const exe = join(sal, id + '-qa.exe');
  const r = await go(['test', '-c', '-vet=off', '-modfile=' + join(sal, 'go.mod'), '-overlay', join(sal, 'overlay.json'), '-o', exe, '.'], { cwd: dir });
  if (r.codigo) throw new Error(`No compila el puente de ${id}:\n${r.salida.slice(-4000)}`);
  return exe;
}

export async function arrancar(id, carpeta, env = {}) {
  const exe = await compilar(id, carpeta);
  const base = mkdtempSync(join(tmpdir(), 'turboqa-datos-'));
  const extra = MUESTRAS[id]?.(base) || {};
  return lanza(id, exe, base, 'TestPuenteQA', { TURBOQA_ID: id, TURBOQA_PUENTEJS: join(QA, 'puente', 'puente.js'), ...extra, ...env });
}

/** Una prueba de la propia herramienta (más un archivo de qa/puente) que se queda sirviendo. */
export async function arrancarPrueba(id, carpeta, prueba, archivo) {
  const dir = join(RAIZ, carpeta), sal = join(CACHE, id);
  mkdirSync(sal, { recursive: true });
  writeFileSync(join(sal, 'overlay-prueba.json'), JSON.stringify({ Replace: { [join(dir, 'zz_qa_test.go')]: join(QA, 'puente', archivo) } }));
  const exe = join(sal, id + '-prueba-qa.exe');
  const r = await go(['test', '-c', '-vet=off', '-overlay', join(sal, 'overlay-prueba.json'), '-o', exe, '.'], { cwd: dir });
  if (r.codigo) throw new Error(`No compila la prueba de ${id}:\n${r.salida.slice(-4000)}`);
  return lanza(id, exe, mkdtempSync(join(tmpdir(), 'turboqa-datos-')), prueba, {});
}

async function lanza(id, original, base, prueba, env) {
  // Se lanza una copia: así otra pasada puede compilar mientras esta sigue abierta.
  const exe = join(base, id + '-qa.exe');
  copyFileSync(original, exe);
  const p = spawn(exe, ['-test.run', `^${prueba}$`, '-test.timeout', '30m'], { cwd: base, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...aislado(base), ...env } });
  let out = '';
  const url = await new Promise((ok, no) => {
    const lee = (d) => { out += d; const m = /PUENTE (\S+)/.exec(out); if (m) ok(m[1]); };
    p.stdout.on('data', lee); p.stderr.on('data', lee);
    p.on('exit', () => no(new Error(`El puente de ${id} se ha cerrado:\n${out.slice(-3000)}`)));
    setTimeout(() => no(new Error(`El puente de ${id} no arranca:\n${out.slice(-3000)}`)), 60_000).unref(); // que no haga esperar a quien ya ha acabado
  });
  return {
    url, base, salida: () => out,
    async cerrar() {
      p.stdin.end();
      await Promise.race([new Promise((r) => p.once('exit', r)), plazo(8000)]);
      if (p.exitCode === null) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });
      for (let i = 0; i < 10; i++) { try { rmSync(base, { recursive: true, force: true }); return; } catch { await espera(200); } }
    },
  };
}
