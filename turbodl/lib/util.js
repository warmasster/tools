// Utilidades compartidas (service worker, offscreen, worker y páginas).

export const MiB = 1024 * 1024;

export function formatBytes(n) {
  if (n == null || n < 0 || !Number.isFinite(n)) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i === 0 ? 0 : n < 10 ? 2 : n < 100 ? 1 : 0).replace('.', ',')} ${units[i]}`;
}

export function formatSpeed(bps) {
  return bps > 0 ? `${formatBytes(bps)}/s` : '—';
}

export function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  seconds = Math.round(seconds);
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60), s = seconds % 60;
  if (m < 60) return `${m} min ${String(s).padStart(2, '0')} s`;
  const h = Math.floor(m / 60);
  return `${h} h ${String(m % 60).padStart(2, '0')} min`;
}

/** Duración legible a partir de milisegundos ("850 ms", "32 s", "1 min 05 s"). */
export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 10_000) return `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  return formatEta(ms / 1000);
}

/** «de hoy», «de ayer», «del 3 de diciembre». */
export function fromDay(t, now = new Date()) {
  const d = new Date(t);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return 'de hoy';
  if (days === 1) return 'de ayer';
  const year = d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' };
  return `del ${d.toLocaleDateString('es', { day: 'numeric', month: 'long', ...year })}`;
}

/** Tiempo descargando (sin pausas ni cola), contando el tramo en curso. */
export function activeMsOf(rec, now = Date.now()) {
  const running = rec.status === 'downloading' && rec.runningSince ? Math.max(0, now - rec.runningSince) : 0;
  return (rec.activeMs || 0) + running;
}

export function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}

// Sitio de un host: los dos últimos trozos (tres en dominios como algo.co.uk o
// algo.com.es). Es la misma regla que usa el motor nativo para las cookies.
const SECOND_LEVEL = new Set(['co', 'com', 'net', 'org', 'gov', 'gob', 'edu', 'ac', 'or', 'ne', 'go']);
export function siteOf(host) {
  host = String(host || '').toLowerCase().replace(/\.$/, '');
  // Direcciones IP y nombres sin punto: el host entero (192.168.1.10 no es «1.10»).
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':') || !host.includes('.')) return host;
  const parts = host.split('.');
  if (parts.length <= 2) return parts.join('.');
  const n = SECOND_LEVEL.has(parts[parts.length - 2]) && parts[parts.length - 1].length === 2 ? 3 : 2;
  return parts.slice(-n).join('.');
}

export function sameSite(a, b) {
  return !!a && !!b && siteOf(a) === siteOf(b);
}

/** true si `host` es `domain` o un subdominio suyo. */
export function domainMatches(host, domain) {
  domain = domain.trim().toLowerCase().replace(/^\*?\.?/, '');
  if (!domain) return false;
  domain = hostOf(`http://${domain}`) || domain; // «españa.es» llega de Chrome como «xn--espaa-rta.es»
  return host === domain || host.endsWith('.' + domain);
}

/** Nombre de archivo válido en Windows/macOS/Linux para chrome.downloads. */
export function sanitizeFilename(name) {
  // Fuera las marcas de dirección y de anchura cero: disfrazan nombres
  // («factura\u202Etxt.exe» se ve como «facturaexe.txt»).
  name = String(name || '').replace(/[\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  name = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*~]/g, '_').trim();
  // Windows no admite nombres que terminen en punto o espacio, ni nombres reservados.
  name = name.replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(name)) name = '_' + name;
  if (name.startsWith('.')) name = '_' + name;
  if (name.length > 200) {
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : '';
    name = name.slice(0, 200 - ext.length) + ext;
  }
  return name || 'descarga';
}

export function basename(path) {
  return String(path || '').split(/[\\/]/).pop();
}

/** Quita los %XX de un nombre. Las webs antiguas no los mandan en UTF-8 («espa%F1a.zip»). */
function decodeName(s) {
  return s.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    const bytes = Uint8Array.from(run.slice(1).split('%'), (x) => parseInt(x, 16));
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
  });
}

/** Las cabeceras llegan byte a byte: si esos bytes son UTF-8, se leen como UTF-8. */
function utf8Header(s) {
  if (!/[\x80-\xff]/.test(s) || /[^\x00-\xff]/.test(s)) return s;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0))); } catch { return s; }
}

export function filenameFromUrl(url) {
  try {
    return decodeName(new URL(url).pathname.split('/').filter(Boolean).pop() || '');
  } catch { return ''; }
}

/** Extrae el nombre de un Content-Disposition (soporta filename*=UTF-8''...). */
export function parseContentDisposition(header) {
  if (!header) return '';
  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header);
  if (star) return decodeName(star[2].trim().replace(/^"|"$/g, ''));
  const plain = /filename\s*=\s*("((?:\\.|[^"\\])*)"|[^;]+)/i.exec(header);
  if (plain) return utf8Header((plain[2] ?? plain[1]).replace(/\\(.)/g, '$1').trim());
  return '';
}

/** Content-Range: "bytes 0-0/12345" → {start, end, total} (total null si es "*"). */
export function parseContentRange(header) {
  const m = /^\s*bytes\s+(\d+)-(\d+)\/(\d+|\*)\s*$/i.exec(header || '');
  if (!m) return null;
  return { start: Number(m[1]), end: Number(m[2]), total: m[3] === '*' ? null : Number(m[3]) };
}

/** Validador para If-Range: solo ETag fuerte (los débiles W/ no valen) o Last-Modified. */
export function ifRangeValidator(rec) {
  if (rec.etag && !/^W\//i.test(rec.etag)) return rec.etag;
  return rec.lastModified || null;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
