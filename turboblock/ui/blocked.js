// La regla de malware redirige aquí con la URL original detrás de "#".
const $ = (id) => document.getElementById(id);
const url = location.hash.slice(1);
const isWeb = /^https?:\/\//.test(url);
let host = '';
try { host = new URL(url).hostname; } catch {}
$('url').textContent = url || '—';
// Cualquier web puede meter esta página en un marco (tiene que ser accesible para la
// redirección): ahí no se deja entrar, para que no te hagan pulsar el botón a ciegas.
let framed = true;
try { framed = window.top !== window; } catch {}
if (framed || !isWeb) $('go').hidden = $('always').hidden = true;

const ask = (msg) => chrome.runtime.sendMessage(msg).catch((e) => ({ error: e.message }));
const site = host.replace(/^www\./, '');

// Por qué se ha parado: no es lo mismo una estafa que una web de anuncios.
const WHY = {
  malware: ['Esta web es peligrosa', 'Está en las listas de estafas y de webs que instalan virus. Lo más seguro es no entrar ni escribir nada en ella.'],
  ads: ['Esta página es de anuncios', 'Está en las listas de publicidad. No tiene por qué ser peligrosa, pero no suele haber nada que ver.'],
  privacy: ['Esta página es de un rastreador', 'Sirve para apuntar por dónde navegas. Si venías de un enlace, puede que solo sea un paso intermedio.'],
  user: ['Esta página la bloqueas tú', 'La para uno de tus filtros. Se cambia en las opciones de TurboBLOCK, en «Mis filtros».'],
};
if (!framed && isWeb) {
  ask({ type: 'whyBlocked', url }).then((r) => {
    const w = WHY[r?.cat];
    if (w) { $('title').textContent = w[0]; $('why').textContent = w[1]; }
    if (r?.cat === 'user') $('always').hidden = true; // un filtro tuyo manda más: se quita allí
  });
  try { chrome.runtime.connect({ name: 'page' }); } catch { /* la extensión se acaba de recargar */ }
}

$('back').onclick = () => {
  if (framed) { history.back(); return; }
  // Con «?parte» se ha llegado aquí después del error de Chrome: la de antes está dos pasos atrás.
  // Sin página a la que volver (se abrió en una pestaña nueva) se deja la pestaña en blanco.
  const blank = () => chrome.tabs.update({ url: 'chrome://newtab/' });
  if (location.search === '?parte' && history.length > 2) {
    history.go(-2);
    setTimeout(blank, 1500);
  } else chrome.tabs.goBack().catch(blank);
};

async function enter(type) {
  if (framed || !isWeb) return;
  const r = await ask({ type, host, url });
  if (r?.error) { $('msg').textContent = 'No se ha podido abrir: ' + r.error; return; }
  location.replace(url);
}
$('go').onclick = () => enter('allowOnce');
$('always').onclick = () => {
  if (confirm(`${site} se abrirá siempre, sin avisar. Hazlo solo si la conoces y sabes que está bien. ¿Permitirla?`)) enter('allowAlways');
};
