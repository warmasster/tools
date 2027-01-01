// Utilidades compartidas por el service worker y las páginas de la extensión.
// (Los scripts de contenido no pueden importar módulos: copian lo que necesitan.)

// Debe coincidir con cosmetic.js y con fnv32 de native/compile.go.
export function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function hash2(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = Math.imul(h, 33) ^ s.charCodeAt(i);
  return (h >>> 0) | 1;
}

// Reparto de los datos cosméticos en chrome.storage.local: un script de contenido
// solo lee las porciones de las claves que le tocan.
export const SPEC_SHARDS = 512;
export const GEN_SHARDS = 512;
export const specShard = (key) => 'c' + (fnv(key) % SPEC_SHARDS);
export const genShard = (token) => 'g' + (fnv(token) % GEN_SHARDS);

// Filtro de Bloom con las clases/ids que tienen selectores genéricos: el script de
// contenido mira cada clase de la página aquí antes de pedir nada.
export function makeBloom(tokens) {
  const n = Math.max(tokens.length, 1);
  let m = 1024;
  while (m < n * 12) m *= 2;
  const k = 7;
  const bits = new Uint8Array(m >> 3);
  for (const t of tokens) {
    const h1 = fnv(t), h2 = hash2(t);
    for (let i = 0; i < k; i++) {
      const idx = (h1 + Math.imul(i, h2)) & (m - 1);
      bits[idx >> 3] |= 1 << (idx & 7);
    }
  }
  let bin = '';
  for (let i = 0; i < bits.length; i += 0x8000) bin += String.fromCharCode.apply(null, bits.subarray(i, i + 0x8000));
  return { m, k, b: btoa(bin) };
}

export function bloomHas(bloom, bin, t) {
  const h1 = fnv(t), h2 = hash2(t);
  for (let i = 0; i < bloom.k; i++) {
    const idx = (h1 + Math.imul(i, h2)) & (bloom.m - 1);
    if (!((bin.charCodeAt(idx >> 3) >> (idx & 7)) & 1)) return false;
  }
  return true;
}

// Dominio "registrable" aproximado (sin lista de sufijos públicos): las dos últimas
// etiquetas, o tres si la penúltima es corta (co.uk, com.es, gob.mx...).
export function siteOf(host) {
  if (!host) return '';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return host;
  const p = host.split('.');
  if (p.length <= 2) return host;
  const sld = p[p.length - 2];
  const n = sld.length <= 3 && ['co', 'com', 'net', 'org', 'gov', 'gob', 'edu', 'ac', 'or', 'ne', 'go'].includes(sld) ? 3 : 2;
  return p.slice(-n).join('.');
}

export function hostOf(url) {
  try { return new URL(url).hostname; } catch { return ''; }
}

// ¿host es dominio o subdominio de alguno de la lista?
export function hostIn(host, list) {
  if (!host) return false;
  for (const d of list) {
    if (host === d || host.endsWith('.' + d)) return true;
  }
  return false;
}

// Patrones de coincidencia de Chrome para un dominio y sus subdominios.
export const matchPattern = (h) => `*://*.${h}/*`;

const LABEL = /^(?!-)[\p{L}\p{N}_-]{1,63}$/u;

/**
 * El dominio de lo que haya escrito alguien (o de una dirección entera), o '' si no puede
 * ser una web. Las eñes y las tildes pasan a la forma que usa Chrome por dentro. Un nombre
 * suelto (el «nas» de casa) solo vale con http:// delante: a secas, casi siempre es que
 * falta un trozo.
 */
export function cleanHost(s) {
  s = String(s ?? '').trim().toLowerCase();
  const url = s.includes('://');
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#\\].*$/, '');
  if (s.includes('@')) return '';
  s = s.replace(/:\d+$/, '').replace(/^\*?\./, '').replace(/\.$/, '');
  if (s.length > 253 || !s.split('.').every((l) => LABEL.test(l))) return '';
  if (!s.includes('.') && !url && s !== 'localhost') return '';
  if (/[^\x00-\x7f]/.test(s)) s = hostOf('http://' + s);
  return s;
}

/** Igual, y sin el «www.»: así vale para la web entera. */
export const normalizeHost = (s) => cleanHost(s).replace(/^www\.(?=.+\.)/, '');

/** Una web como se lee: xn--maana-pta.es -> mañana.es. Por dentro se guarda siempre la otra forma. */
export const showHost = (h) => h.split('.').map((x) => (x.startsWith('xn--') ? unpuny(x.slice(4)) ?? x : x)).join('.');

/** Punycode (RFC 3492): Chrome lo hace por dentro, pero no lo deja usar. */
function unpuny(s) {
  const cut = s.lastIndexOf('-'), out = cut > 0 ? [...s.slice(0, cut)] : [];
  let n = 128, i = 0, bias = 72, at = cut > 0 ? cut + 1 : 0;
  while (at < s.length) {
    const old = i;
    for (let w = 1, k = 36; ; k += 36) {
      const d = parseInt(s[at++], 36); // a-z valen 0-25 y las cifras 26-35
      if (Number.isNaN(d)) return null;
      const digit = d < 10 ? d + 26 : d - 10, t = Math.min(26, Math.max(1, k - bias));
      i += digit * w;
      if (digit < t) break;
      w *= 36 - t;
    }
    let delta = Math.floor((i - old) / (old ? 2 : 700)), k = 0;
    for (delta += Math.floor(delta / (out.length + 1)); delta > 455; k += 36) delta = Math.floor(delta / 35);
    bias = k + Math.floor(36 * delta / (delta + 38));
    n += Math.floor(i / (out.length + 1));
    i %= out.length + 1;
    if (n > 0x10ffff) return null;
    out.splice(i++, 0, String.fromCodePoint(n));
  }
  return out.join('');
}

export function fmtNum(n) {
  return new Intl.NumberFormat('es-ES').format(n || 0);
}

export function timeAgo(date) {
  if (!date) return 'nunca';
  const s = Math.max(0, (Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return 'hace un momento';
  if (s < 3570) return `hace ${cuantos(Math.round(s / 60), 'minuto')}`;
  if (s < 84600) return `hace ${cuantos(Math.round(s / 3600), 'hora')}`;
  return `hace ${cuantos(Math.round(s / 86400), 'día')}`;
}

/** 1 hora, 3 horas, 1.200 filtros… */
export const cuantos = (n, uno, varios = uno + 's') => `${fmtNum(n)} ${n === 1 ? uno : varios}`;

/** Lo que falta para una hora: «50 minutos», «3 horas». */
export function timeLeft(t) {
  const min = Math.max(1, Math.round((t - Date.now()) / 60_000));
  return min < 60 ? cuantos(min, 'minuto') : cuantos(Math.round(min / 60), 'hora');
}
