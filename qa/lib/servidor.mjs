// Servidor local para las interfaces: sirve la carpeta tal cual, pero envuelve los
// datos de muestra para poder apuntar qué llama cada botón (los archivos no se tocan).

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

export function envuelve(js) {
  return js
    .replace(/(\?\s*window\.go\.main\.App\s*:\s*)((?:window\.)?(?:mockApi|demoApi|__tvMock)\(\))/g, '$1window.__qa.envolver($2)')
    .replace(/(\? window\.runtime : )(api\.__rt)/, '$1window.__qa.envolverRuntime($2)')
    .replace(/(window\.runtime\s*\|\|\s*)(mockRuntime\(\)|\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\})/g, '$1window.__qa.envolverRuntime($2)');
}

/** aspecto: los colores de /aspecto.css, como los que manda cada programa cuando se eligen en TurboSETUP. */
export async function servir(carpeta, { aspecto = '' } = {}) {
  const raiz = resolve(carpeta);
  const srv = createServer(async (q, r) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (aspecto && p === '/aspecto.css') { r.writeHead(200, { 'content-type': TIPOS['.css'], 'cache-control': 'no-store' }).end(aspecto); return; }
    if (p.endsWith('/')) p += 'index.html';
    const f = normalize(join(raiz, p));
    if (!f.startsWith(raiz)) { r.writeHead(403).end(); return; }
    try {
      let b = await readFile(f);
      if (/\.m?js$/.test(f)) b = Buffer.from(envuelve(b.toString('utf8')));
      r.writeHead(200, { 'content-type': TIPOS[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(b);
    } catch { r.writeHead(p === '/favicon.ico' ? 204 : 404).end(); }
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${srv.address().port}/`, cerrar: () => { srv.closeAllConnections?.(); srv.close(); } };
}
