"use strict";
// Datos de muestra para ver la ventana en un navegador (sin TurboSETUP.exe).
// Dentro de la aplicación window.go ya existe y este archivo no hace nada.
// ?primera enseña un PC sin ninguna instalada; ?sinred, sin internet.
(function () {
  if (window.go) return;
  const q = location.search, sinred = q.includes("sinred"), oyen = {};
  const emite = (n, d) => (oyen[n] || []).forEach((f) => f(d));
  const duerme = (ms) => new Promise((r) => setTimeout(r, ms));
  const web = "https://github.com/warmasster/tools";
  const T = (id, name, version, size, summary, mas = {}) => ({ id, name, version, size, summary, kind: "app", open: false, available: true, installed: false, installedVersion: "", update: false, broken: false, half: false, restart: false, skipped: false, prev: "", extension: false, asks: false, help: `${web}/tree/main/${id}#readme`, notes: `${web}/releases/tag/${id}-v${version}`, ...mas });
  const puesta = (v, mas) => ({ installed: true, installedVersion: v, ...mas });
  const tools = [
    T("turbosend", "TurboSEND", "2.0.0", 13.4e6, "Envía y recibe archivos de cualquier tamaño en chats. El otro lado solo necesita el navegador.", puesta("1.9.0", { update: true })),
    T("turbocut", "TurboCUT", "1.0.0", 12.1e6, "Analiza el disco a toda velocidad y te ayuda a liberar espacio.", puesta("1.0.0", { prev: "0.9.0" })),
    T("turbodl", "TurboDL", "1.1.0", 7.4e6, "Gestor de descargas multiconexión para Chrome, con motor nativo de hasta 64 conexiones.", puesta("1.1.0", { kind: "setup", extension: true, asks: true })),
    T("turbovault", "TurboVAULT", "1.0.1", 12.8e6, "Tus contraseñas cifradas en tu PC, con extensión para Chrome que rellena y guarda al iniciar sesión, códigos 2FA, generador y copias en USB.", puesta("1.0.1", { kind: "setup", open: true, extension: true, asks: true, prev: "1.0.0" })),
    T("turbomenu", "TurboMENU", "1.0.2", 14.1e6, "Añade «Turbo» al clic derecho.", puesta("1.0.1", { kind: "setup", open: true, broken: true })),
    T("turbogames", "TurboGAMES", "1.0.0", 11.2e6, "Todas tus cuentas de Steam a un clic, con sus contraseñas en una bóveda cifrada, y tus juegos con sus portadas y quién los ha jugado."),
    T("turbocam", "TurboCAM", "1.0.9", 12.2e6, "Usa el móvil como webcam del PC.", { kind: "setup", open: true, asks: true }),
    T("turboblock", "TurboBLOCK", "1.1.4", 8.6e6, "Bloqueador de anuncios para Chrome.", { kind: "setup", extension: true, asks: true }),
  ];
  if (q.includes("primera")) for (const t of tools) Object.assign(t, { installed: false, installedVersion: "", update: false, broken: false, prev: "" });
  const de = (id) => tools.find((t) => t.id === id), ahora = () => Math.floor(Date.now() / 1000), para = new Set();
  const vista = (checked, error = "") => ({ tools: structuredClone(tools), error, checked, version: "1.0.0", setupLatest: "1.0.0", setupUpdate: false, root: "C:\\Users\\tú\\AppData\\Local\\Programs\\Turbo", repo: web });
  const ajustes = { escritorio: true, avisos: false, ofrecer: true, apagado: false };
  const ext = { turbodl: "falta", turboblock: "falta", turbovault: "puesta" };
  let leido = ahora() - 7200, aspecto = { mios: [{ nombre: "El de casa", ajustes: { fondo: "#1a1420", acento: "#c9a2ff", curva: 2 } }], cada: {} };

  async function baja(id, size) {
    para.delete(id);
    for (let d = 0; d <= size; d += size / 25) { await duerme(60); if (para.has(id)) return false; emite("progress", { id, done: d, total: size, fase: "" }); }
    emite("progress", { id, done: size, total: size, fase: "" });
    return true;
  }
  const nada = { message: "", detail: "", restart: false, cancelled: false, offline: false }, cancelado = { ...nada, cancelled: true };
  const bajadas = new Set();

  window.go = { main: { App: {
    async Arranque() { return { ver: "", nuevas: false }; },
    async Local() { return vista(leido); },
    async Catalog() { await duerme(500); if (sinred) return vista(leido, "No hay conexión a internet."); leido = ahora(); return vista(leido); },
    async Prepare(id) { if (sinred) return { ...nada, offline: true, message: "No hay conexión a internet." }; if (!(await baja(id, de(id).size))) return cancelado; bajadas.add(id); return nada; },
    async Install(id) {
      const t = de(id);
      if (sinred) return { ...nada, offline: true, message: "No hay conexión a internet." };
      if (!bajadas.has(id) && !(await baja(id, t.size))) return cancelado;
      emite("progress", { id, done: 0, total: 0, fase: "instala" });
      await duerme(t.asks ? 1500 : 400);
      const antes = t.installed ? t.installedVersion : "";
      Object.assign(t, { installed: true, installedVersion: t.version, update: false, broken: false, half: false, skipped: false, prev: antes && antes !== t.version ? antes : t.prev });
      return { ...nada, message: antes ? `${t.name} actualizado a la ${t.version}` : `${t.name} ${t.version} instalado` };
    },
    async GoBack(id) {
      const t = de(id);
      emite("progress", { id, done: 0, total: 0, fase: "copia" });
      await duerme(700);
      Object.assign(t, { installedVersion: t.prev, prev: "", skipped: true });
      return { ...nada, message: `${t.name} ha vuelto a la ${t.installedVersion}` };
    },
    async Restart(id) { await duerme(600); de(id).restart = false; return { ...nada, message: de(id).name + " ya va con la " + de(id).installedVersion }; },
    async UninstallInfo(id) { return { abierta: id === "turbocut", que: "tus ajustes", bytes: 48000, carpetas: ["C:\\Users\\tú\\AppData\\Roaming\\" + de(id).name], confirma: "" }; },
    async Uninstall(id, cerrar, datos) { await duerme(700); Object.assign(de(id), { installed: false, update: false, broken: false }); return { ...nada, message: de(id).name + " desinstalado", detail: datos ? "Sus ajustes y archivos están en la papelera." : "" }; },
    async OpenOnes(ids) { return ids.filter((id) => id === "turbosend"); },
    async News(id) { return [{ version: (de(id) || { version: "1.0.1" }).version, cambios: ["Los envíos grandes siguen por donde iban si se corta la conexión.", "Se pueden mandar carpetas enteras."] }]; },
    async Extensions() {
      return ["turbodl", "turboblock", "turbovault"].filter((id) => de(id).installed).map((id) => ({
        id, estado: ext[id], donde: ext[id] === "puesta" ? ["Chrome"] : [], carpeta: `C:\\Users\\tú\\AppData\\Local\\Programs\\Turbo\\${de(id).name}\\extension`,
        navegadores: [{ id: "chrome", nombre: "Chrome", estado: ext[id], pagina: "chrome://extensions/", boton: "Cargar descomprimida", lado: "arriba a la derecha" }, { id: "edge", nombre: "Edge", estado: "falta", pagina: "edge://extensions/", boton: "Cargar desempaquetada", lado: "en la columna de la izquierda" }],
      }));
    },
    async OpenExtensionPage(id) { setTimeout(() => { ext[id] = "puesta"; }, 5000); },
    async Settings() { return { ...ajustes, puede: tools.some((t) => t.installed) }; },
    async SetAlerts(si) { ajustes.avisos = si; ajustes.ofrecer = false; return { ...ajustes, puede: true }; },
    async SetDesktop(si) { ajustes.escritorio = si; },
    async PackInfo() { return { ruta: "", fecha: 0, aspecto: true, herramientas: [{ id: "turbosend", nombre: "TurboSEND", version: "1.9.0", navegador: false, puesta: true, piezas: [{ id: "ajustes", nombre: "Ajustes", nota: "", delicada: false, bytes: 1800, hay: false }, { id: "chats", nombre: "Chats", nota: "Lo que os habéis escrito. Los archivos enviados no van.", delicada: true, bytes: 340000, hay: false }] }, { id: "turbodl", nombre: "TurboDL", version: "1.1.0", navegador: true, puesta: true, piezas: [] }] }; },
    async PackSave() { return "C:\\Users\\tú\\Desktop\\Mis Turbo.turbo"; },
    async PackOpen() { return { ruta: "C:\\Users\\tú\\Desktop\\Mis Turbo.turbo", fecha: ahora() - 86400, aspecto: true, herramientas: [{ id: "turbogames", nombre: "TurboGAMES", version: "1.0.0", navegador: false, puesta: false, piezas: [{ id: "ajustes", nombre: "Ajustes, cuentas y listas de mods", nota: "", delicada: false, bytes: 5200, hay: false }] }, { id: "turbosend", nombre: "TurboSEND", version: "1.9.0", navegador: false, puesta: true, piezas: [{ id: "ajustes", nombre: "Ajustes", nota: "", delicada: false, bytes: 1800, hay: true }, { id: "chats", nombre: "Chats", nota: "", delicada: true, bytes: 340000, hay: true, suma: true }] }] }; },
    async PackBring() { return []; },
    async Aspecto() { return { ...structuredClone(aspecto), letras: ["Arial", "Bahnschrift", "Calibri", "Cascadia Code", "Comic Sans MS", "Consolas", "Georgia", "Segoe UI", "Verdana"], aviso: "" }; },
    async GuardaAspecto(a) { aspecto = structuredClone(a); },
    async UpdateSelf() { return nada; },
    async Cancel(id) { para.add(id); },
    async Open() { }, async OpenURL() { }, async OpenFolder() { }, async CopyExtensionFolder() { }, async CerrarYa() { },
  } } };
  window.runtime = { EventsOn(n, f) { (oyen[n] = oyen[n] || []).push(f); }, WindowMinimise() { }, Quit() { } };
})();
