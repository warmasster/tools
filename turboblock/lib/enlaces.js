// «Copiar enlace limpio»: quita de un enlace lo que solo sirve para saber de dónde vienes.
// Usa las reglas que ya trae «Rastreadores» (rules/privacy.json) y las marcas de campaña de siempre.

import { hostOf, hostIn } from './util.js';

const CAMPAIGN = /^(utm_\w+|gclid|gclsrc|dclid|gbraid|wbraid|gad_source|gad_campaignid|srsltid|fbclid|igsh|igshid|mibextid|msclkid|yclid|ttclid|twclid|li_fat_id|mc_cid|mc_eid|mkt_tok|vero_id|oly_enc_id|oly_anon_id|_openstat|wickedid|_hsenc|_hsmi|__hs\w+)$/i;

// Lo mismo que sensitiveParam en native/scriptlet.go: sin esto fallan inicios de sesión,
// pagos y enlaces firmados. No se quita venga de donde venga.
const KEEP = new Set(('code state sid key sig next url uri redirect return continue ticket otp scope response_type client_id nonce '
  + 'authuser samlrequest samlresponse relaystate assertion jwt signature expires policy hash hmac page lang q').split(' '));
const KEEP_PART = /token|auth|session|csrf|xsrf|pass|login|redirect|return|callback|oauth|secret|signature|credential|_key$|_url$|_uri$|^x-amz-|^x-goog-/;
const keep = (p) => KEEP.has(p) || KEEP_PART.test(p);

/** El patrón de una regla de Chrome (||web.com^ruta*) como expresión regular. */
export function urlFilterRe(f) {
  let head = '', tail = '';
  if (f.startsWith('||')) { head = '^[a-z][a-z0-9+.-]*://([^/?#]*\\.)?'; f = f.slice(2); } else if (f.startsWith('|')) { head = '^'; f = f.slice(1); }
  if (f.endsWith('|')) { tail = '$'; f = f.slice(0, -1); }
  return new RegExp(head + f.replace(/[.+?${}()|[\]\\/]/g, '\\$&').replace(/\*/g, '.*').replace(/\^/g, '(?:[^\\w.%-]|$)') + tail, 'i');
}

let rules = null;
async function cleaners() {
  if (rules) return rules;
  const all = await (await fetch(chrome.runtime.getURL('rules/privacy.json'))).json();
  rules = [];
  for (const { condition: c, action } of all) {
    const params = action.redirect?.transform?.queryTransform?.removeParams;
    // Las que dependen de desde dónde se pide no se pueden mirar con el enlace suelto.
    if (params && !c.initiatorDomains && !c.regexFilter) rules.push({ params, hosts: c.requestDomains, not: c.excludedRequestDomains || [], re: c.urlFilter && urlFilterRe(c.urlFilter) });
  }
  rules.push({ params: ['si', 'feature'], hosts: ['youtube.com'], not: [] });
  return rules;
}

export async function cleanLink(url) {
  const host = hostOf(url);
  const m = /^([^?#]*)\?([^#]*)(#.*)?$/.exec(url);
  if (!host || !m) return url;
  const out = new Set();
  for (const r of await cleaners().catch(() => [])) {
    if ((r.hosts && !hostIn(host, r.hosts)) || hostIn(host, r.not) || (r.re && !r.re.test(url))) continue;
    for (const p of r.params) out.add(p.toLowerCase());
  }
  // Se trabaja con el texto tal cual: volver a montar la dirección podría cambiar lo que se queda.
  const left = m[2].split('&').filter((kv) => {
    let k = kv.split('=')[0];
    try { k = decodeURIComponent(k); } catch { /* raro: se mira como está */ }
    k = k.toLowerCase();
    return keep(k) || !(out.has(k) || CAMPAIGN.test(k));
  });
  return m[1] + (left.length ? '?' + left.join('&') : '') + (m[3] || '');
}
