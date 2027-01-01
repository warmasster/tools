// Sacar enlaces de lo que se escribe, se pega o se suelta en el gestor.

const LOCAL = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i;

/**
 * Lo escrito en la casilla, como enlace. Si falta el «https://», se pone (guessed: true).
 * Si no es un enlace, lanza un error que dice qué hacer.
 */
export function asLink(text) {
  let s = String(text || '').trim().replace(/^[<"'«]+|[>"'»]+$/g, '');
  let guessed = false;
  if (!/^https?:/i.test(s)) {
    if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) throw new Error('TurboDL solo baja enlaces de webs, los que empiezan por http:// o https://.');
    s = s.replace(/^\/\//, '');
    if (!/^(localhost|\[[0-9a-f:]+\]|[^\s/:?#@]+\.[^\s/:?#@.]+)(:\d+)?([/?#]|$)/i.test(s)) {
      throw new Error('Eso no parece un enlace. Copia la dirección entera, por ejemplo web.com/archivo.zip.');
    }
    s = (LOCAL.test(s) ? 'http://' : 'https://') + s;
    guessed = true;
  }
  try {
    const u = new URL(s);
    if (u.hostname) return { url: u.href, guessed };
  } catch { /* abajo */ }
  throw new Error('Ese enlace no está bien escrito. Cópialo otra vez entero.');
}

/** Quita lo que va pegado detrás de un enlace dentro de un texto: «(mira web.com/a.zip).» */
function trimTail(s) {
  for (;;) {
    const last = s.at(-1);
    const open = { ')': '(', ']': '[', '}': '{' }[last];
    if (/[.,;:!?*]/.test(last) || (open && s.split(last).length > s.split(open).length)) s = s.slice(0, -1);
    else return s;
  }
}

/** Todos los enlaces de un texto y, si viene de una web, los que lleva por debajo. Sin repetir. */
export function linksFrom(text = '', html = '') {
  const out = new Set();
  const put = (s) => { try { const u = new URL(s); if (/^https?:$/.test(u.protocol) && u.hostname) out.add(u.href); } catch { /* no lo es */ } };
  for (const line of String(text).split(/[\r\n]+/)) {
    const found = line.match(/https?:\/\/[^\s<>"'`«»]+/gi);
    if (found) found.forEach((s) => put(trimTail(s)));
    else if (/^\s*[^\s/:?#@]+\.[a-z]{2,}(:\d+)?\/\S+\s*$/i.test(line)) put(`https://${line.trim()}`); // «web.com/a.zip» en su línea
  }
  if (html) {
    for (const a of new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]')) put(a.getAttribute('href'));
  }
  return [...out];
}
