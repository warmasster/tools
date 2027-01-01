// Lo que se puede comprobar leyendo el código, sin ejecutar nada:
//   · cada función que llama la interfaz existe en Go y recibe los datos que espera,
//   · cada aviso que espera la interfaz lo manda alguien, y cada #id que busca existe,
//   · el JavaScript y el JSON se pueden leer,
//   · lo que nunca puede cambiar (identificadores, carpetas de datos) sigue igual,
//   · nada escribe datos del usuario sin el guardado seguro.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { P as PALETA } from './lib/aspectos.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const lee = (f) => readFileSync(join(RAIZ, f), 'utf8');
const APPS = ['turbosend', 'turbocut', 'turbogames', 'turbomenu', 'turbovault', 'turbocam', 'turbomon', 'installer'];

/** Archivos del repo (los de git más los nuevos sin añadir). */
const todos = execFileSync('git', ['-C', RAIZ, '-c', 'core.quotepath=off', 'ls-files', '-co', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter((f) => f && existsSync(join(RAIZ, f)));
const de = (carpeta, re) => todos.filter((f) => f.startsWith(carpeta + '/') && re.test(f));

/** Separa por comas lo que hay entre paréntesis a partir de i (que apunta al «(»). */
function argumentos(s, i) {
  const out = [];
  let nivel = 0, a = i + 1, com = '';
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (com) { if (c === '\\') k++; else if (c === com) com = ''; continue; }
    if (c === '"' || c === "'" || c === '`') { com = c; continue; }
    if (c === '(' || c === '[' || c === '{') nivel++;
    else if (c === ')' || c === ']' || c === '}') { if (!--nivel) { const u = s.slice(a, k).trim(); if (u) out.push(u); return out; } }
    else if (c === ',' && nivel === 1) { out.push(s.slice(a, k).trim()); a = k + 1; }
  }
  return out;
}
const linea = (s, i) => s.slice(0, i).split('\n').length;

export function estatico() {
  const mal = [], nota = (t) => mal.push(t);

  for (const t of APPS) {
    const go = de(t, /^[^/]+\/[^/]+\.go$/).filter((f) => !f.endsWith('_test.go')).map((f) => lee(f).replace(/\r/g, ''));
    const met = new Map();
    for (const s of go) for (const m of s.matchAll(/^func \(\w+ \*App\) ([A-Z]\w*)\(/gm)) {
      const p = argumentos(s, m.index + m[0].length - 1);
      met.set(m[1], { n: p.length, varios: p.some((x) => x.includes('...')) });
    }
    const js = de(t, /\/frontend\/(?!wailsjs\/)[^/]+\.js$/).map((f) => [f, lee(f).replace(/\r/g, '')]);
    const html = lee(`${t}/frontend/index.html`);
    const junto = js.map((x) => x[1]).join('\n');
    const gojunto = go.join('\n');

    // F4: funciones y número de datos
    for (const [f, s] of js) if (!/mock/.test(f)) for (const m of s.matchAll(/(?<![\w.$])(?:api|App|Go\(\))\.([A-Z]\w*)\(/g)) {
      if (/^\s*(\/\/|\*)/.test(s.slice(s.lastIndexOf('\n', m.index) + 1, m.index))) continue;
      const g = met.get(m[1]), a = argumentos(s, m.index + m[0].length - 1);
      if (!g) nota(`${f}:${linea(s, m.index)}: llama a ${m[1]}() y no existe en Go`);
      else if (!a.some((x) => x.startsWith('...')) && (g.varios ? a.length < g.n - 1 : a.length !== g.n)) nota(`${f}:${linea(s, m.index)}: ${m[1]}() espera ${g.n} datos y recibe ${a.length}`);
    }
    // avisos de Go que se esperan y nadie manda
    for (const [f, s] of js) if (!/mock/.test(f)) for (const m of s.matchAll(/EventsOn(?:ce)?\(\s*["'`]([\w:.-]+)["'`]/g)) {
      if (!m[1].startsWith('wails:') && !gojunto.includes(`"${m[1]}"`)) nota(`${f}:${linea(s, m.index)}: espera el aviso «${m[1]}» y Go no lo manda nunca`);
    }
    // #id que se buscan y no existen, y repetidos
    const ids = new Set([...(html + junto).matchAll(/\bid\s*[=:]\s*\\?["'`]([\w-]+)/g)].map((m) => m[1]));
    for (const m of junto.matchAll(/\.id\s*=\s*["'`]([\w-]+)["'`]/g)) ids.add(m[1]);
    for (const [f, s] of js) for (const m of s.matchAll(/(?:\$|querySelector|getElementById)\(\s*["'`]#?([\w-]+)["'`]\s*[,)]/g)) {
      if (!/["'`]#/.test(m[0]) && !m[0].startsWith('getElementById')) continue;
      if (!ids.has(m[1]) && !new RegExp(`["'\`]${m[1]}["'\`]`).test(junto) && ![...junto.matchAll(/id=\\?["']([\w-]*)\$\{/g)].some((x) => x[1] && m[1].startsWith(x[1]))) nota(`${f}:${linea(s, m.index)}: busca #${m[1]} y no existe`);
    }
    const vistos = new Set();
    for (const m of html.matchAll(/\sid="([^"]+)"/g)) { if (vistos.has(m[1])) nota(`${t}/frontend/index.html: el id «${m[1]}» está repetido`); vistos.add(m[1]); }
    for (const m of html.matchAll(/(?:src|href)="([^"#:?]+)"/g)) if (!existsSync(join(RAIZ, t, 'frontend', m[1])) && !m[1].startsWith('/')) nota(`${t}/frontend/index.html: enlaza ${m[1]} y no existe`);
    if (!html.includes('comun.js')) nota(`${t}: su index.html no carga comun.js`);
    if (!/window\.avisar\s*=/.test(junto)) nota(`${t}: no define window.avisar (los fallos sin atender no se enseñarían)`);
  }

  // JavaScript y JSON legibles
  for (const f of todos.filter((x) => /\.m?js$/.test(x))) try { execFileSync(process.execPath, ['--check', join(RAIZ, f)], { stdio: 'pipe' }); } catch (e) { nota(`${f}: no se puede leer (${String(e.stderr).split('\n').find((l) => /Error/.test(l)) || 'error'})`); }
  for (const f of todos.filter((x) => x.endsWith('.json'))) try { JSON.parse(lee(f).replace(/^\uFEFF/, '')); } catch (e) { nota(`${f}: JSON roto (${e.message})`); }

  // copias que tienen que ser iguales
  for (const n of ['guardado.go', 'comun.js', 'tinta.css', 'hanken.woff2', 'aspecto.go', 'aspecto_ventana.go', 'aspecto.css', 'aspecto.js', 'memoria.go']) {
    const l = todos.filter((f) => basename(f) === n), s = l.map((f) => n.endsWith('.woff2') ? readFileSync(join(RAIZ, f), 'latin1') : lee(f).replace(/\r/g, ''));
    for (let i = 1; i < l.length; i++) if (s[i] !== s[0]) nota(`${l[i]} no es igual que ${l[0]}: es el mismo archivo copiado, cámbialo en todas`);
  }

  // el aspecto que se elige en TurboSETUP
  const P = PALETA, tinta = Object.fromEntries([...lee('installer/frontend/tinta.css').replace(/^[^]*?:root/, '').split('}')[0].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const valor = (n) => { let v = tinta[n]; for (let m; (m = /^var\((--[\w-]+)\)$/.exec(v || '')); ) v = tinta[m[1]]; return (v || '').replace(/^#(\w)(\w)(\w)$/, '#$1$1$2$2$3$3'); };
  for (const [n, v] of Object.entries(P.FABRICA)) if (valor(n) !== v) nota(`installer/frontend/paleta.js: ${n} es ${v} y en tinta.css es ${valor(n) || 'nada'}`);
  const ago = lee('installer/aspecto.go').replace(/\r/g, '');
  for (const n of Object.keys(P.FABRICA)) if (!new RegExp(`[" ]${n.slice(2)}[" ]`).test(ago)) nota(`installer/aspecto.go: no conoce ${n} y TurboSETUP lo guarda`);
  for (const x of [1, 2]) if (!ago.includes(P.variables({ sombra: x })['--sombra'])) nota(`installer/aspecto.go: la sombra ${x} no es la de paleta.js`);
  if (!ago.includes(P.css({ quieto: true }).trim())) nota('installer/aspecto.go: lo de quitar las animaciones no es lo mismo que en paleta.js');
  for (const t of APPS) {
    const id = t === 'installer' ? 'turbosetup' : t, go = de(t, /^[^/]+\/[^/]+\.go$/).map(lee).join('\n'), h = lee(`${t}/frontend/index.html`);
    if (!go.includes(`aspectoServir("${id}")`) || !go.includes(`aspectoAplicar("${id}"`)) nota(`${t}: no usa el aspecto elegido en TurboSETUP`);
    if (!(h.indexOf('href="aspecto.css"') > h.indexOf('href="style.css"') && h.includes('href="style.css"'))) nota(`${t}/frontend/index.html: aspecto.css tiene que ir detrás de style.css`);
  }
  // la letra se pide a la vez que el resto: si no, el texto se coloca dos veces y da un saltito
  for (const f of todos.filter((x) => /(frontend\/index|^turbodl\/\w+|^turboblock\/\w+|turbovault\/extension\/\w+)\.html$/.test(x))) {
    const m = lee(f).match(/<link rel="stylesheet" href="(ui\/)?tinta\.css">/);
    if (m && !lee(f).slice(0, m.index).includes(`<link rel="preload" href="${m[1] || ''}hanken.woff2" as="font" type="font/woff2" crossorigin>`)) nota(`${f}: falta el preload de hanken.woff2 antes de tinta.css`);
  }
  // un color escrito a mano no cambia con el aspecto
  for (const f of todos.filter((x) => /(frontend|turbodl\/ui|turboblock\/ui|turbovault\/extension)\/(style|theme|manager|popup|options)\.css$/.test(x))) lee(f).split('\n').forEach((l, i) => {
    if (/--txt: #eef0f3|background: #fff;|asp-fabrica/.test(l)) return; // encima de una imagen, el papel de un QR y el botón que se tiene que ver siempre
    for (const m of l.matchAll(/(?<![-\w])(?:color|background(?:-color)?|border(?:-\w+)*|fill|stroke):[^;}]*?(#(?:101216|13151a|171a20|1e222a|262b34|2c313b|414856|b3b8c2|8d94a1|62d49c|f0b849|ff8f85)\b)/gi)) nota(`${f}:${i + 1}: ${m[1]} escrito a mano; hay que usar la variable de tinta.css`);
  });

  // D2: guardar siempre con escribeSeguro. Lo que hay aquí no son datos del usuario (se dice qué es).
  for (const f of todos.filter((x) => x.endsWith('.go') && !x.endsWith('_test.go') && !/(^|\/)dev\//.test(x))) {
    const s = lee(f).replace(/\r/g, '').split('\n');
    s.forEach((l, i) => { if (/os\.WriteFile\(/.test(l) && !/^\s*\/\//.test(l) && !DIRECTAS.some(([a, b]) => f.endsWith(a) && b.test(l))) nota(`${f}:${i + 1}: escribe sin el guardado seguro: ${l.trim().slice(0, 110)}`); });
  }

  // D8: lo que no se puede cambiar nunca sin dejar tirado a quien ya lo usa
  for (const [f, que, porque] of FIJO) if (!lee(f).includes(que)) nota(`${f}: falta «${que}» (${porque})`);

  // D7: ni instalar ni desinstalar borran la carpeta de datos (sí la caché de la ventana)
  for (const f of todos.filter((x) => /(^|\/)(install\w*|main|app)\.go$/.test(x))) {
    lee(f).split('\n').forEach((l, i) => { if (/os\.(RemoveAll|Remove)\(/.test(l) && /dataDir\(\)|EnviadorV2|UserConfigDir/.test(l) && !/webview|cache/i.test(l)) nota(`${f}:${i + 1}: borra datos del usuario: ${l.trim().slice(0, 110)}`); });
  }

  // Q3: una prueba que escucha en toda la red saca el aviso del cortafuegos en la pantalla
  for (const f of todos.filter((x) => x.endsWith('_test.go') || x.startsWith('qa/'))) {
    lee(f).split('\n').forEach((l, i) => { if (/(net\.Listen\w*|ListenAndServe\w*)\(.*"(:|0\.0\.0\.0)/.test(l)) nota(`${f}:${i + 1}: la prueba escucha en toda la red: ${l.trim().slice(0, 100)}`); });
  }

  // el código no nombra a nadie que no sea Fernando
  const nadie = new RegExp(['cla' + 'ude', 'anthro' + 'pic', 'co-authored' + '-by', 'chat' + 'gpt'].join('|'), 'i');
  for (const f of todos.filter((x) => /\.(go|js|mjs|css|html|md|json|ps1|yml|c|h|txt)$/.test(x))) { const s = lee(f), m = s.replace(/cla\u0075de\.exe/g, '').match(nadie); if (m) nota(`${f}:${linea(s, m.index)}: menciona «${m[0]}»`); }
  return mal;
}

// [final de la ruta, línea]: escrituras directas que están bien.
const DIRECTAS = [
  ['guardado.go', /dst|\.bak/], ['turbovault/internal/vault/vault.go', /\.bak/], // la copia .bak: mientras se escribe, el original está entero
  ['turboblock/native/compile.go', /./], ['turboblock/native/lists.go', /./], // listas que se vuelven a bajar
  ['install_windows.go', /manifestPath/], ['install_other.go', /hostName/], ['sys_other.go', /hostName/], ['turbovault/install.go', /./], ['turbodl/native/embed.go', /./], ['turbomenu/menu.go', /./], ['turbomon/install.go', /./], ['turbocam/camreg.go', /./], // piezas del propio programa
  ['.go', /Zone\.Identifier/], ['turbocam/nativecam.go', /msg/], ['turbomon/net.go', /wifiMarker/], ['turbosend/app.go', /flag/], ['turbomenu/internal/media/hw.go', /./], ['turbomon/internal/prefetch/prefetch.go', /./], // marcas y cosas que se vuelven a calcular
  ['turbomon/agent.go', /tmp/], ['turbosend/control.go', /tmp/], ['turbosend/direct.go', /recordPath/], // puerto y clave de esta sesión
  ['turbogames/images.go', /tmp/], // portadas bajadas
  ['turbogames/presets.go', /path/], ['turbocam/engine.go', /path/], ['turbomenu/internal/docs/office.go', /out/], ['turbomenu/internal/docs/pdf.go', /name/], // archivos nuevos que crea quien lo usa
];
const FIJO = [
  ['turbosend/settings.go', 'EnviadorV2', 'ahí están los chats y ajustes de siempre'],
  ['turbodl/native/main.go', 'loafabaafjgjbfobghcldnkofbjjficn', 'el ID de la extensión'],
  ['turbodl/native/main.go', 'com.turbodl.native', 'con ese nombre la llama la extensión'],
  ['turboblock/native/main.go', 'bdgliednephldclmchggpdnahalgdcif', 'el ID de la extensión'],
  ['turboblock/native/main.go', 'com.turboblock.native', 'con ese nombre la llama la extensión'],
  ['turbovault/main.go', 'pchkjmmbookdihnaekobdmkmimknihbo', 'el ID de la extensión'],
  ['turbovault/main.go', 'com.turbovault.native', 'con ese nombre la llama la extensión'],
  ['turbovault/settings.go', 'boveda.tvault', 'el archivo de la bóveda'],
  ['turbogames/app.go', 'boveda.dat', 'el archivo de la bóveda'],
  ['turbomenu/send.go', 'EnviadorV2', 'habla con TurboSEND por esa carpeta'],
];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const m = estatico(); console.log(m.length ? m.join('\n') : 'Todo bien'); process.exitCode = m.length ? 1 : 0; }
