// Chrome invisible para las pruebas, por el protocolo de DevTools sobre una tubería
// (sin dependencias). No enseña ventanas, no suena, no sale a Internet, no toca el
// portapapeles y usa un perfil temporal que se borra al cerrar.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const CHROME = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);

export const espera = (ms) => new Promise((r) => setTimeout(r, ms));
/** Límite para Promise.race: no deja el programa vivo cuando ya ha ganado lo otro. */
export const plazo = (ms) => new Promise((r) => setTimeout(r, ms).unref());

export class Navegador {
  constructor({ extensiones = false, camara = false } = {}) { this.extensiones = extensiones; this.camara = camara; }

  /** Si Chrome no arranca a la primera (el PC está muy cargado), se intenta otra vez. */
  async abrir() {
    for (let i = 0; ; i++) {
      try { return await this.arrancar(); } catch (e) { if (i || !this.proc) throw e; await this.cerrar(); }
    }
  }

  async arrancar() {
    if (!CHROME) throw new Error('No encuentro Chrome. Pon su ruta en la variable CHROME.');
    this.perfil = mkdtempSync(join(tmpdir(), 'turboqa-chrome-'));
    const args = [
      `--user-data-dir=${this.perfil}`, '--remote-debugging-pipe', '--headless=new',
      '--mute-audio', '--no-first-run', '--no-default-browser-check', '--disable-search-engine-choice-screen',
      '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps',
      '--disable-features=Translate,MediaRouter,OptimizationHints',
      // sin Internet: solo este PC
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE localhost , EXCLUDE *.localhost',
      '--force-device-scale-factor=1', '--lang=es-ES', '--window-size=1280,800',
      '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    ];
    if (this.extensiones) args.push('--enable-unsafe-extension-debugging');
    if (this.camara) args.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'); // una de mentira: la de verdad no se toca
    this.proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
    this.fin = new Promise((r) => this.proc.once('exit', r));
    this.n = 0; this.pend = new Map(); this.oyentes = new Set();
    let buf = Buffer.alloc(0);
    this.proc.stdio[4].on('data', (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      let i;
      while ((i = buf.indexOf(0)) >= 0) {
        const m = JSON.parse(buf.subarray(0, i).toString('utf8'));
        buf = buf.subarray(i + 1);
        if (m.id) {
          const p = this.pend.get(m.id);
          if (!p) continue;
          this.pend.delete(m.id); clearTimeout(p.t);
          m.error ? p.no(new Error(`${p.metodo}: ${m.error.message}`)) : p.si(m.result);
        } else for (const f of this.oyentes) f(m);
      }
    });
    this.proc.stdio[3].on('error', () => {});
    await this.pide('Target.setDiscoverTargets', { discover: true });
    return this;
  }

  pide(metodo, params = {}, sessionId, ms = 30_000) {
    const id = ++this.n;
    return new Promise((si, no) => {
      const t = setTimeout(() => { if (this.pend.delete(id)) no(new Error(`${metodo}: Chrome no contesta`)); }, ms);
      this.pend.set(id, { si, no, t, metodo });
      this.proc.stdio[3].write(JSON.stringify({ id, method: metodo, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    });
  }

  async pagina(opts) { const p = new Pagina(this, opts); await p.abrir(); return p; }

  async cerrar() {
    await this.pide('Browser.close', {}, undefined, 4000).catch(() => {});
    await Promise.race([this.fin, plazo(6000)]);
    // Solo el Chrome que ha abierto esta prueba (y sus hijos), por su número de proceso.
    if (this.proc.exitCode === null) spawnSync('taskkill', ['/PID', String(this.proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    for (let i = 0; i < 10; i++) {
      try { rmSync(this.perfil, { recursive: true, force: true }); return; } catch { await espera(300); }
    }
  }
}

export class Pagina {
  /** inicio: guion que se ejecuta antes que los de la página. */
  constructor(nav, { inicio = '', ancho = 1280, alto = 800 } = {}) {
    this.nav = nav; this.inicio = inicio; this.ancho = ancho; this.alto = alto;
    this.errores = []; this.dialogos = [];
  }

  async abrir() {
    const { targetId } = await this.nav.pide('Target.createTarget', { url: 'about:blank', newWindow: true }); // en ventana aparte: una pestaña de fondo no se dibuja
    this.targetId = targetId;
    this.s = (await this.nav.pide('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    this.oye = (m) => { if (m.sessionId === this.s) this.evento(m); };
    this.nav.oyentes.add(this.oye);
    await Promise.all([this.pide('Page.enable'), this.pide('Runtime.enable'), this.pide('Log.enable'), this.pide('Emulation.setFocusEmulationEnabled', { enabled: true })]);
    if (this.inicio) await this.pide('Page.addScriptToEvaluateOnNewDocument', { source: this.inicio });
    await this.tam(this.ancho, this.alto);
  }

  evento(m) {
    const p = m.params;
    if (m.method === 'Runtime.exceptionThrown') {
      const e = p.exceptionDetails;
      const txt = e.exception?.description || e.exception?.value || e.text;
      this.errores.push({ tipo: /in promise/.test(e.text) ? 'promesa' : 'error', texto: String(txt).slice(0, 600), donde: `${(e.url || '').split('/').pop()}:${(e.lineNumber ?? 0) + 1}` });
    } else if (m.method === 'Runtime.consoleAPICalled' && p.type === 'error') {
      this.errores.push({ tipo: 'consola', texto: p.args.map((a) => a.description || a.value || a.type).join(' ').slice(0, 600), donde: '' });
    } else if (m.method === 'Log.entryAdded' && p.entry.level === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(p.entry.text)) {
      this.errores.push({ tipo: 'red', texto: p.entry.text.slice(0, 300), donde: (p.entry.url || '').replace(/^https?:\/\/[^/]+/, '') });
    } else if (m.method === 'Page.javascriptDialogOpening') {
      this.dialogos.push(p.message);
      this.pide('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
    } else if (m.method === 'Page.loadEventFired') this.cargada?.();
  }

  pide(metodo, params, ms) { return this.nav.pide(metodo, params, this.s, ms); }

  async tam(ancho, alto, escala = 1) {
    this.ancho = ancho; this.alto = alto;
    await this.pide('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: escala, mobile: false });
  }

  async ir(url) {
    const lista = new Promise((r) => { this.cargada = r; });
    const r = await this.pide('Page.navigate', { url });
    if (r.errorText) throw new Error(`No carga ${url}: ${r.errorText}`);
    await Promise.race([lista, plazo(15_000)]);
  }

  async js(expresion, ms) {
    const r = await this.pide('Runtime.evaluate', { expression: expresion, awaitPromise: true, returnByValue: true, userGesture: true }, ms);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }

  mover(x, y) { return this.pide('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }

  /** Clic de verdad, por coordenadas: le llega a lo que esté encima, como a una persona. */
  async clic(x, y, { boton = 'left', veces = 1 } = {}) {
    await this.mover(x, y);
    for (let i = 1; i <= veces; i++) {
      await this.pide('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: boton, buttons: boton === 'right' ? 2 : 1, clickCount: i });
      await this.pide('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: boton, clickCount: i });
    }
  }

  async tecla(key, { code = key, vk = 0, texto = '', mods = 0 } = {}) {
    const base = { key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods };
    await this.pide('Input.dispatchKeyEvent', { type: texto ? 'keyDown' : 'rawKeyDown', ...base, ...(texto ? { text: texto } : {}) });
    await this.pide('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }
  escape() { return this.tecla('Escape', { vk: 27 }); }
  escribir(texto) { return this.pide('Input.insertText', { text: texto }); }

  async foto() { return Buffer.from((await this.pide('Page.captureScreenshot', { format: 'webp', quality: 70 })).data, 'base64'); }

  /** Devuelve los errores desde la última vez y los olvida. */
  sacaErrores() { const e = this.errores; this.errores = []; return e; }

  async cerrar() {
    this.nav.oyentes.delete(this.oye);
    await this.nav.pide('Target.closeTarget', { targetId: this.targetId }).catch(() => {});
  }
}
