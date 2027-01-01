// "Mis filtros": la misma sintaxis que las listas (la parte más usada), compilada
// aquí a reglas dinámicas de declarativeNetRequest y a datos cosméticos.
//
//   ||dominio.com^              bloquear un dominio
//   ||dominio.com/ruta$script   con opciones: script, image, xhr, third-party, domain=…
//   @@||dominio.com^            excepción
//   ##.selector                 ocultar en todas las webs
//   dominio.com##.selector      ocultar en una web (también :has-text(), :upward()…)
//   dominio.com#@#.selector     no ocultar ahí

import { cleanHost } from './util.js';

export const USER_PRIORITY = { block: 40, allow: 45 };
export const USER_RULE_BASE = 1000; // ids de reglas dinámicas de "Mis filtros"
const MAX_USER_RULES = 5000;

const TYPES = {
  script: 'script', image: 'image', stylesheet: 'stylesheet', css: 'stylesheet',
  xmlhttprequest: 'xmlhttprequest', xhr: 'xmlhttprequest', subdocument: 'sub_frame', frame: 'sub_frame',
  media: 'media', font: 'font', websocket: 'websocket', ping: 'ping', other: 'other', object: 'object',
  document: 'main_frame', doc: 'main_frame',
};

const PROC_RE = /:(has-text|-abp-contains|contains|upward|nth-ancestor|remove|style|matches-css|matches-css-before|matches-css-after|matches-attr|matches-path|min-text-length|xpath|remove-attr|remove-class)\(/;
// Terminaciones: «com##.x» valdría para todas las webs .com. Casi siempre es que falta el nombre.
const ENDINGS = new Set('com net org es info io tv eu gov gob edu cat gal eus uk fr de it pt mx ar co cl pe us me app dev online xyz top site shop'.split(' '));

/** El dominio de un filtro, o '' si no se entiende: nunca se aplica a todas las webs por no entenderlo. */
function domain(d) {
  if (/^([a-z0-9-]+\.)+\*$/.test(d)) return d;
  if (/[/:?#@\\]/.test(d)) return '';
  const h = cleanHost('http://' + d.replace(/^\*?\./, ''));
  return ENDINGS.has(h) ? '' : h;
}

function domains(list, sep) {
  const pos = [], neg = [], bad = [];
  for (let d of list.split(sep)) {
    d = d.trim().toLowerCase();
    if (!d) continue;
    const n = d.startsWith('~');
    const h = domain(n ? d.slice(1) : d);
    if (h) (n ? neg : pos).push(h); else bad.push(d);
  }
  return { pos, neg, bad };
}
const badHost = (l) => `«${l[0]}» no es una web: pon solo el dominio, como ejemplo.com`;

/** Los filtros de un texto, sin comentarios ni líneas en blanco. */
export const filterLines = (text) => String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('!'));

/**
 * Lo que se ha ocultado a mano en una web: [{ line, sel }]. Solo las líneas que son de esa
 * web y de ninguna más: quitar otra cambiaría también otras webs.
 */
export function hiddenIn(text, host) {
  const out = [];
  for (const line of filterLines(text)) {
    const m = /^([^\s,#/|$~]+)##([^+^].*)$/.exec(line);
    const d = m && domain(m[1].toLowerCase());
    if (d && (host === d || host.endsWith('.' + d)) && !PROC_RE.test(m[2])) out.push({ line, sel: m[2].trim() });
  }
  return out;
}

/**
 * Devuelve { rules, spec, generic, popups, errors, css }. css son los selectores de cada
 * línea: si están bien escritos solo lo sabe una página (el programa de fondo no puede mirarlo).
 */
export function compileUserFilters(text) {
  const rules = [];
  const spec = {}; // dominio -> { h, u, p, c }
  const generic = []; // selectores para todas las webs
  const popups = [];
  const errors = [];
  const css = []; // { line, text, sel }
  const entry = (k) => (spec[k] ||= { h: [], u: [], p: [], c: [] });

  const lines = String(text || '').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('!') || line.startsWith('[')) return;
    const fail = (why) => errors.push({ line: i + 1, text: line, why });

    // Cosméticos
    const m = /^([^/|$#\s]*)(#@#|##)(.+)$/.exec(line);
    if (m) {
      let [, doms, sep, sel] = m;
      sel = sel.trim().replace(/:-abp-has\(/g, ':has(').replace(/:-abp-contains\(|:contains\(/g, ':has-text(').replace(/:nth-ancestor\(/g, ':upward(');
      if (sel.startsWith('+js(') || sel.startsWith('^')) return fail('Los scriptlets y el filtrado de HTML solo funcionan en las listas');
      const { pos, neg, bad } = domains(doms, ',');
      if (bad.length) return fail(badHost(bad));
      const proc = PROC_RE.test(sel);
      css.push({ line: i + 1, text: line, sel: sel.split(PROC_RE)[0] });
      if (sep === '#@#') {
        if (!pos.length) return fail('Una excepción necesita dominio (dominio.com#@#…)');
        for (const d of pos) entry(d).u.push(sel);
        return;
      }
      if (!pos.length) {
        if (proc) return fail('Los selectores especiales necesitan dominio (dominio.com##…)');
        generic.push([sel, neg]);
        return;
      }
      for (const d of pos) {
        const st = /^(.*):style\((.+)\)$/.exec(sel);
        if (st && !PROC_RE.test(st[1])) entry(d).c.push(`${st[1]}{${st[2]}}`);
        else if (proc) entry(d).p.push(sel);
        else entry(d).h.push(sel);
      }
      for (const d of neg) entry(d).u.push(sel);
      return;
    }

    if (/^[^/|@][^|@]*#@?#./.test(line)) return fail('Delante de ## va solo la web, como en ejemplo.com##.banner');

    // Red
    let allow = false, pat = line, opts = '';
    if (pat.startsWith('@@')) { allow = true; pat = pat.slice(2); }
    const dollar = pat.lastIndexOf('$');
    if (dollar >= 0 && /^~?[a-z0-9_-]+/.test(pat.slice(dollar + 1))) { opts = pat.slice(dollar + 1); pat = pat.slice(0, dollar); }
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(pat) && !opts) pat = `||${pat.toLowerCase()}^`;
    const cond = {};
    const types = [], notTypes = [];
    let important = false, popup = false, matchCase = false;
    for (const o of opts ? opts.split(',') : []) {
      const [name, val] = o.trim().split('=');
      const neg = name.startsWith('~');
      const n = neg ? name.slice(1) : name;
      if (TYPES[n]) { (neg ? notTypes : types).push(TYPES[n]); continue; }
      switch (n) {
        case 'third-party': case '3p': cond.domainType = neg ? 'firstParty' : 'thirdParty'; break;
        case 'first-party': case '1p': cond.domainType = neg ? 'thirdParty' : 'firstParty'; break;
        case 'domain': case 'from': {
          const { pos, neg: ng, bad } = domains(val || '', '|');
          if (bad.length) return fail(badHost(bad));
          if ([...pos, ...ng].some((d) => d.endsWith('*'))) return fail('En $domain no valen asteriscos: escribe la web entera');
          if (pos.length) cond.initiatorDomains = pos;
          if (ng.length) cond.excludedInitiatorDomains = ng;
          break;
        }
        case 'important': important = true; break;
        case 'popup': popup = true; break;
        case 'match-case': matchCase = true; break;
        case 'all': types.push('main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'); break;
        default: return fail(`Opción no admitida: ${n}`);
      }
    }
    if (errors.length && errors[errors.length - 1].line === i + 1) return;
    if (popup && !types.length) {
      const h = /^\|\|([a-z0-9.-]+)\^?$/.exec(pat);
      if (h && !allow) popups.push(h[1]);
      else fail('$popup solo admite ||dominio^');
      return;
    }
    if (/^\/.*\/$/.test(pat)) {
      cond.regexFilter = pat.slice(1, -1);
    } else {
      pat = pat.replace(/^\*+/, '').replace(/\*+$/, '');
      if (!/^[\x21-\x7e]*$/.test(pat)) return fail('El patrón tiene caracteres no válidos');
      if (pat && pat !== '|' && pat !== '||') cond.urlFilter = pat;
    }
    if (!cond.urlFilter && !cond.regexFilter && !cond.initiatorDomains) return fail('Filtro demasiado general: bloquearía todo');
    if (matchCase) cond.isUrlFilterCaseSensitive = true;
    if (types.length) cond.resourceTypes = [...new Set(types)];
    if (notTypes.length) cond.excludedResourceTypes = [...new Set(notTypes)];
    let action = { type: allow ? 'allow' : 'block' };
    if (allow && types.includes('main_frame')) { action = { type: 'allowAllRequests' }; cond.resourceTypes = ['main_frame', 'sub_frame']; }
    if (rules.length >= MAX_USER_RULES) return fail('Demasiados filtros de red');
    rules.push({
      id: USER_RULE_BASE + rules.length,
      priority: allow ? USER_PRIORITY.allow : USER_PRIORITY.block + (important ? 2 : 0),
      action,
      condition: cond,
      _line: i + 1,
    });
  });
  for (const k of Object.keys(spec)) {
    const e = spec[k];
    for (const f of ['h', 'u', 'p', 'c']) if (!e[f].length) delete e[f];
  }
  return { rules, spec, generic, popups, errors, css };
}
