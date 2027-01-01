// Qué se prueba de cada herramienta. Tamaños de ventana: los de su main.go.

const v = (min, normal, grande = [1920, 1040]) => ({ min, normal, grande });

export const INTERFACES = [
  // Estas dos van con su Go de verdad (qa/puente) sobre datos de muestra.
  {
    id: 'turbosend', carpeta: 'turbosend', puente: true, ...v([980, 640], [1320, 840]),
    ignorar: [/contraste #welcome>div\.drop>p/], // el degradado es solo el borde: el texto va sobre el fondo oscuro
    sinEscape: [/^#settings Ajustes › /], // con algo cambiado, Escape pregunta «¿Guardar los cambios?»
  },
  { id: 'turbocut', carpeta: 'turbocut', puente: true, ...v([1020, 660], [1320, 840]) },
  { id: 'turbosetup', carpeta: 'installer/frontend', ...v([700, 540], [860, 640], [1400, 900]), calladas: ['Extensions'] }, // si falla, su tarjeta ya dice que no se sabe
  {
    id: 'turbogames', carpeta: 'turbogames/frontend', ...v([1000, 660], [1280, 820]), maxPantallas: 90,
    sinEscape: [/#switch/], // mientras Steam cambia de cuenta no se puede dejar a medias: tiene su botón
    ignorarErrores: [/\/img\/app\//], // las portadas las da Go: en la muestra no hay
    ignorar: [/texto-cortado #md-desc/], // la descripción larga se corta adrede y tiene «Ver más»
    inicios: [{}, { nombre: 'Juego abierto', url: '?abierto' }, { nombre: 'Bóveda abierta', preparar: abreGames }, { nombre: 'Bóveda dañada', url: '?danada' },
      { nombre: 'Workshop en detalles', guardado: { 'tg:modView': '"details"' }, preparar: aWorkshop, profundidad: 1 }, { nombre: 'Workshop en cuadrícula', guardado: { 'tg:modView': '"grid"' }, preparar: aWorkshop, profundidad: 1 },
      { nombre: 'Mods con avisos', url: '?falta', preparar: (p, modo) => aWorkshop(p, modo, true), profundidad: 1 }],
  },
  {
    id: 'turbomenu', carpeta: 'turbomenu/frontend', min: [460, 420], normal: [460, 560], maxPantallas: 70,
    css: '.win{width:100vw!important;height:100vh!important}', // la de muestra se da su tamaño ella sola
    calladas: ['Resize', 'Show', 'Close', 'Thumb', 'ImagePreview', 'FitView', 'CutStrip', 'CutFrame', 'Cancel'], // si fallan no hay nada que contarle a nadie
    inicios: ['reduce', 'reduce-image', 'reduce-multi', 'reduce-pdf', 'reduce-carpeta', 'reduce-zip', 'convert', 'convert-image', 'qr', 'send', 'receive', 'safe', 'origin', 'lock', 'lock-folder', 'folder', 'home', 'menu', 'rename', 'text', 'zip', 'lock-drive'].map((m) => ({ nombre: m, url: '#' + m })),
  },
  {
    id: 'turbovault', carpeta: 'turbovault/frontend', ...v([840, 560], [1180, 760]), maxPantallas: 70, calladas: ['QuickHide'], // la ventana pequeña se esconde
    inicios: [{}, { nombre: 'Primera vez', url: '?nueva' }, { nombre: 'Abierta', preparar: abreVault }, { nombre: 'Abierta y vacía', url: '?vacia', preparar: abreVault }, { nombre: 'Ventana pequeña', url: '?mode=quick', tam: { min: [420, 340], normal: [560, 440], grande: [700, 900] } }, { nombre: 'Bóveda dañada', url: '?danada' }],
  },
  { id: 'turbocam', carpeta: 'turbocam/frontend', ...v([980, 640], [1240, 780]), maxPantallas: 60 },
  {
    id: 'turbomon', carpeta: 'turbomon/frontend', ...v([960, 640], [1180, 780]), maxPantallas: 80,
    inicios: [{}, { nombre: 'PC con problemas', url: '?mal' }, { nombre: 'Sin permiso de FPS', url: '?nofps' }, { nombre: 'Sin juego', url: '?nogame' }],
  },
];

/** Abre las bóvedas de muestra con su contraseña de muestra. */
async function abreVault(p) {
  await p.js("document.querySelector('#lk-pw')?.focus()");
  await p.escribir('maestra-de-prueba');
  await p.js("document.querySelector('#lk-go').click()");
  await p.js("new Promise((ok) => { const t = setInterval(() => { if (!document.querySelector('#lk-pw')?.offsetParent) { clearInterval(t); ok(); } }, 50); setTimeout(ok, 3000); })");
}
async function abreGames(p) {
  await p.js(`(async () => {
    const ver = (e) => e && e.offsetParent;
    const boton = [...document.querySelectorAll('button')].find((b) => ver(b) && /bóveda/i.test(b.title + b.textContent));
    boton?.click(); await new Promise((r) => setTimeout(r, 400));
    const i = [...document.querySelectorAll('input[type=password]')].find(ver);
    if (!i) return; i.focus(); i.value = 'maestra123'; i.dispatchEvent(new Event('input', { bubbles: true }));
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); i.form?.requestSubmit();
    await new Promise((r) => setTimeout(r, 900));
  })()`);
}
/** Mods › un juego › Buscar en el Workshop. */
async function aWorkshop(p, modo, lista) {
  await p.js(`(async () => {
    const pulsa = async (f) => { for (let i = 0; i < 60; i++) { const e = f(); if (e) { e.click(); await new Promise((r) => setTimeout(r, 350)); return; } await new Promise((r) => setTimeout(r, 50)); } throw new Error('No se llega al Workshop de muestra'); };
    const boton = (re) => () => [...document.querySelectorAll('button')].find((b) => b.offsetParent && re.test(b.innerText.trim()));
    await pulsa(boton(/^Mods$/));
    if (${modo === 'vacio'}) return; // sin juegos no hay Workshop que abrir
    await pulsa(() => document.querySelector('[data-mgame]')); if (${!!lista}) return; await pulsa(() => document.querySelector('#mod-tab [data-v=search]'));
  })()`);
}
