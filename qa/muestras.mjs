// Datos de muestra que se dejan en la carpeta temporal antes de arrancar el Go de cada
// herramienta. Todo inventado: aquí no va nunca nada de un PC de verdad.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const escribe = (f, d) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, typeof d === 'string' || Buffer.isBuffer(d) ? d : JSON.stringify(d)); };
const min = 60_000, ahora = Date.now();

export const MUESTRAS = {
  turbosend(base) {
    const dir = join(base, 'AppData', 'Roaming', 'EnviadorV2');
    const mio = join(base, 'Mis archivos', 'vídeo de la boda.mp4');
    escribe(mio, Buffer.alloc(300_000, 7));
    escribe(join(dir, 'settings.json'), { hostName: 'Ana', port: 48931, tunnel: false, upnp: false, lanLink: false, forceDirect: false, connections: 4, recvDir: join(base, 'Recibidos'), autoAccept: false, sounds: false, rev: 1 });
    escribe(join(dir, 'v1-imported'), '1');
    escribe(join(dir, 'bundles.json'), [
      { id: 'env1', name: 'vídeo de la boda.mp4', kind: 'file', files: [{ path: mio, rel: 'vídeo de la boda.mp4', size: 300000, modTime: Math.floor(ahora / 1000) }], total: 300000, created: Math.floor(ahora / 1000), downloads: 2, sources: [mio], roomId: 'sala1' },
      { id: 'env2', name: 'archivo que ya no está.zip', kind: 'file', files: [{ path: join(base, 'no-existe.zip'), rel: 'archivo que ya no está.zip', size: 5e9, modTime: 1 }], total: 5e9, created: 1, downloads: 0, sources: [], roomId: 'sala1' },
    ]);
    const m = (id, from, kind, x, t) => ({ id, time: ahora - t * min, from, kind, ...x });
    escribe(join(dir, 'rooms', 'sala1.json'), {
      id: 'sala1', name: 'Fotos del viaje', nameSet: true, created: ahora - 9e6, updated: ahora, auto: '', unread: 2,
      members: [{ pid: 'p1', midHash: 'x', name: 'Luis', color: 1, joined: ahora - 9e6, lastSeen: ahora - 5e5 }, { pid: 'p2', midHash: 'y', name: '<img src=x onerror=window.__xss=1>', color: 5, joined: ahora - 8e6, lastSeen: ahora }],
      messages: [
        m('m0', 'system', 'system', { text: 'Luis ha entrado' }, 3000), m('m1', 'p1', 'text', { text: 'Hola, ¿me pasas el vídeo? https://ejemplo.es/una/direccion/muy/larga/que/no/cabe/en/una/linea/de/ninguna/manera?x=1' }, 2900),
        m('m2', 'host', 'text', { text: 'Claro, ahí va\nte lo mando ahora' }, 40), m('m3', 'host', 'out', { bundle: 'env1' }, 39), m('m4', 'host', 'out', { bundle: 'env2' }, 30),
        m('m5', 'p2', 'text', { text: '<b>negrita</b><script>window.__xss=1</script>' }, 20),
        m('m6', 'p1', 'in', { bundle: 'rec1' }, 10), m('m7', 'p1', 'in', { bundle: 'rec2' }, 9), m('m8', 'p1', 'in', { bundle: 'rec3' }, 8), m('m9', 'p1', 'in', { bundle: 'rec4' }, 7),
      ],
      in: [
        { id: 'rec1', from: 'p1', name: 'IMG_2041.jpg', kind: 'file', total: 4200000, chunk: 8388608, files: [{ rel: 'IMG_2041.jpg', size: 4200000 }], status: 'offered', received: 0, created: ahora - 10 * min },
        { id: 'rec2', from: 'p1', name: 'fotos (42 archivos)', kind: 'multi', total: 9e8, chunk: 8388608, files: [{ rel: 'a/1.jpg', size: 9e8, done: true, final: join(base, 'Recibidos', 'a', '1.jpg') }], status: 'done', received: 9e8, root: join(base, 'Recibidos', 'a'), created: ahora - 9 * min, finished: ahora - 8 * min },
        { id: 'rec3', from: 'p1', name: 'factura.pdf', kind: 'file', total: 90000, chunk: 8388608, files: [{ rel: 'factura.pdf', size: 90000 }], status: 'rejected', received: 0, created: ahora - 8 * min },
        { id: 'rec4', from: 'p1', name: 'copia.iso', kind: 'file', total: 4e9, chunk: 8388608, files: [{ rel: 'copia.iso', size: 4e9 }], status: 'failed', error: 'No hay sitio en el disco', received: 1e9, created: ahora - 7 * min },
      ],
    });
    for (let i = 2; i <= 14; i++) escribe(join(dir, 'rooms', `sala${i}.json`), { id: `sala${i}`, name: i === 3 ? 'Un chat con un nombre larguísimo que de ninguna manera cabe en la lista' : `Chat ${i}`, nameSet: true, created: ahora - i * 1e7, updated: ahora - i * 1e7, members: [], messages: i === 5 ? [] : [m('x' + i, 'host', 'text', { text: 'Último mensaje del chat ' + i }, i * 200)], in: [], auto: i === 4 ? 'on' : '', unread: 0 });
    return {};
  },

  turbocut(base) {
    const raiz = join(base, 'Disco de muestra');
    const f = (p, n) => escribe(join(raiz, p), Buffer.alloc(n, p.length));
    const rep = Buffer.alloc(1_500_000, 3);
    f('Vídeos/viaje a la nieve.mp4', 6_000_000); f('Vídeos/2025/cumple.mkv', 4_000_000); f('Fotos/IMG_1.jpg', 900_000); f('Fotos/IMG_2.jpg', 800_000);
    escribe(join(raiz, 'Fotos/copia.jpg'), rep); escribe(join(raiz, 'Descargas/copia (1).jpg'), rep); escribe(join(raiz, 'Descargas/otra.jpg'), rep);
    f('Descargas/instalador.exe', 3_000_000); f('Descargas/cosas.zip', 2_000_000); f('Documentos/apuntes.pdf', 500_000); f('Documentos/notas.txt', 1200); f('Música/canción.mp3', 700_000);
    f('proyecto/node_modules/lib/index.js', 400_000); f('Carpeta con un nombre larguísimo que no cabe en su columna de ninguna manera/archivo también con un nombre muy pero que muy largo.dat', 1_100_000);
    f('$RECYCLE.BIN/x.tmp', 10); for (let i = 0; i < 260; i++) f(`Muchos/archivo ${String(i).padStart(3, '0')}.log`, 2000 + i * 11);
    mkdirSync(join(raiz, 'Vacía'), { recursive: true });
    escribe(join(base, 'AppData', 'Roaming', 'TurboCUT', 'ajustes.json'), { measure: 'size', alwaysAdmin: false, history: true, showHidden: true, showDeltas: true, deltaMin: 1 });
    return { TURBOQA_CARPETA: raiz };
  },
};
