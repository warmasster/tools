// Programa de mentira de TurboBLOCK: dice que las listas están al día.
{
  chrome.runtime.connectNative = () => {
    const oye = [];
    return {
      postMessage: (m) => setTimeout(() => oye.forEach((f) => f({ id: m.id, ok: true, result: { build: m.build }, css: globalThis.__qaAspecto || '' })), 30),
      disconnect() { }, onMessage: { addListener: (f) => oye.push(f) }, onDisconnect: { addListener() { } },
    };
  };
  // Las órdenes de verdad de Chrome, para las pruebas que usan una pestaña de verdad.
  const de = (o, k) => o[k].bind(o);
  globalThis.__qaDeVerdad = { get: de(chrome.tabs, 'get'), reload: de(chrome.tabs, 'reload'), create: de(chrome.tabs, 'create'), mete: de(chrome.scripting, 'executeScript') };
  const web = { id: 1, url: 'https://www.periodico.example/noticia/un-titulo-largo', title: 'Una noticia', index: 0, active: true };
  chrome.tabs.get = async () => web;
  chrome.tabs.reload = async () => { };
  chrome.tabs.create = async () => web;
  // Los guiones que la extensión vuelve a poner en las pestañas abiertas, sí; el panel de ocultar, no.
  const { mete } = globalThis.__qaDeVerdad;
  chrome.scripting.executeScript = async (o) => (o.files && !o.files.some((f) => /picker|aviso|ocultos/.test(f)) ? mete(o) : []);
  chrome.declarativeNetRequest.getMatchedRules = async () => ({ rulesMatchedInfo: Array.from({ length: 23 }, (_, i) => ({ tabId: 1, timeStamp: Date.now(), rule: { ruleId: 1 + i, rulesetId: i % 3 ? 'ads' : 'privacy' } })) });
  // Los ajustes y las cuentas, como al principio.
  chrome.runtime.onMessage.addListener((m, _s, responde) => {
    if (m?.qa !== 'siembra') return;
    const dias = {};
    for (let i = 0; i < 20; i++) { const d = new Date(Date.now() - i * 864e5); dias[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`] = { ads: 300 + i * 17, privacy: 200 + i * 9, popups: i % 4 }; }
    chrome.storage.local.set({ settings: { allow: ['banco.example', 'tienda.example'], popupAllow: ['foro.example'], userFilters: '! Mis filtros\nperiodico.example##.aviso' }, statsDays: dias, statsTotal: { ads: 48210, privacy: 23904, malware: 12, popups: 311, since: Date.now() - 90 * 864e5 } }).then(() => responde({ ok: true }));
    return true;
  });
}
