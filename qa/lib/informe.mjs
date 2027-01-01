// Junta los fallos, quita repetidos y escribe el informe (HTML con capturas y JSON).

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PESO = { grave: 0, medio: 1, leve: 2 };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Informe {
  constructor(carpeta) {
    this.carpeta = carpeta;
    rmSync(carpeta, { recursive: true, force: true });
    mkdirSync(join(carpeta, 'fotos'), { recursive: true });
    this.fallos = new Map(); this.fotos = []; this.notas = []; this.pasos = []; this.inicio = Date.now();
  }
  fallo(f) {
    // El mismo fallo en varias pantallas o tamaños es uno solo.
    const k = [f.herramienta, f.tipo, f.familia, /^(texto|textos|contraste|js|no-hace|fallo)/.test(f.tipo) ? f.detalle.replace(/\d+/g, '#') : ''].join('|');
    const v = this.fallos.get(k);
    if (v) { v.veces++; if (f.tam && !v.tams.includes(f.tam)) v.tams.push(f.tam); if (PESO[f.nivel] < PESO[v.nivel]) Object.assign(v, f); return; }
    this.fallos.set(k, { ...f, veces: 1, tams: f.tam ? [f.tam] : [] });
  }
  foto(id, donde, tam, datos) {
    const n = `fotos/${id}-${String(this.fotos.length + 1).padStart(4, '0')}.webp`;
    writeFileSync(join(this.carpeta, n), datos);
    this.fotos.push({ id, donde, tam, n });
    return n;
  }
  nota(id, t) { if (process.env.QA_VER) console.log('nota:', id, t); this.notas.push({ id, t }); }
  paso(nombre, ok, detalle = '', ms = 0) { this.pasos.push({ nombre, ok, detalle, ms }); }
  /** Falla si hay algo grave o si una pantalla no llegó ni a abrirse. */
  salida() { return this.pasos.some((p) => !p.ok) || this.lista().some((f) => f.nivel === 'grave') ? 1 : 0; }
  lista(id) { return [...this.fallos.values()].filter((f) => !id || f.herramienta === id).sort((a, b) => PESO[a.nivel] - PESO[b.nivel] || a.tipo.localeCompare(b.tipo)); }
  cuenta(id) { const c = { grave: 0, medio: 0, leve: 0 }; for (const f of this.lista(id)) c[f.nivel]++; return c; }

  /** El resumen por la consola. */
  imprimir() {
    for (const f of this.lista()) console.log(`[${f.nivel}] ${f.herramienta} · ${f.tipo} · ${f.nombre} · ${f.detalle} (${f.pantalla}) ${f.tams.join(',')} ×${f.veces}`);
    const n = new Map();
    for (const x of this.notas) n.set(x.id + ' ' + x.t, (n.get(x.id + ' ' + x.t) || 0) + 1);
    for (const [t, k] of n) console.log(`nota: ${t} ×${k}`);
  }
  escribir() {
    const l = this.lista();
    writeFileSync(join(this.carpeta, 'informe.json'), JSON.stringify({ fecha: new Date().toISOString(), pasos: this.pasos, fallos: l, notas: this.notas, fotos: this.fotos }, null, 1));
    const ids = [...new Set([...l.map((f) => f.herramienta), ...this.fotos.map((f) => f.id)])];
    const c = this.cuenta();
    const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>QA de las herramientas Turbo</title>
<style>body{font:14px/1.5 system-ui,sans-serif;background:#0c0e16;color:#e8eaf2;margin:0;padding:28px;max-width:1300px;margin:auto}h1{font-size:24px}h2{margin-top:36px;font-size:18px}
table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:7px 10px;border-bottom:1px solid #232738;vertical-align:top}th{color:#98a0b8;font-weight:600}
.n{display:inline-block;padding:1px 9px;border-radius:99px;font-weight:600;font-size:12px}.grave{background:#5b1a27;color:#ffb4c0}.medio{background:#574010;color:#ffdf9a}.leve{background:#27304a;color:#bfd0ff}.ok{background:#12452f;color:#9af0c6}
code{color:#aab3cf;font-size:12px;word-break:break-all}details{margin:12px 0}summary{cursor:pointer}.fotos{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px}.fotos img{width:100%;border-radius:8px;border:1px solid #232738}.fotos figcaption{font-size:12px;color:#98a0b8}figure{margin:0}a{color:#9ec1ff}</style>
<h1>QA de las herramientas Turbo</h1><p>${new Date().toLocaleString('es-ES')} · ${Math.round((Date.now() - this.inicio) / 1000)} s · <span class="n grave">${c.grave} graves</span> <span class="n medio">${c.medio} medios</span> <span class="n leve">${c.leve} leves</span></p>
<table><tr><th>Comprobación<th>Resultado<th>Detalle</tr>${this.pasos.map((p) => `<tr><td>${esc(p.nombre)}<td><span class="n ${p.ok ? 'ok' : 'grave'}">${p.ok ? 'bien' : 'falla'}</span><td>${p.ok ? esc(p.detalle) : `<details><summary>Ver</summary><pre>${esc(p.detalle)}</pre></details>`}</tr>`).join('')}</table>
${ids.map((id) => { const f = this.lista(id), fo = this.fotos.filter((x) => x.id === id); return `<h2>${esc(id)}</h2>${f.length ? `<table><tr><th>Nivel<th>Qué<th>Dónde</tr>${f.map((x) => `<tr><td><span class="n ${x.nivel}">${x.nivel}</span><td><b>${esc(x.tipo)}</b> · ${esc(x.nombre)}<br>${esc(x.detalle)}<br><code>${esc(x.familia)}</code><td>${esc(x.pantalla)}${x.tams.length ? `<br>${x.tams.join(', ')}` : ''}${x.foto ? `<br><a href="${x.foto}">captura</a>` : ''}</tr>`).join('')}</table>` : '<p><span class="n ok">sin fallos</span></p>'}
<details><summary>${fo.length} capturas</summary><div class="fotos">${fo.map((x) => `<figure><a href="${x.n}"><img loading="lazy" src="${x.n}"></a><figcaption>${esc(x.donde)} · ${x.tam}</figcaption></figure>`).join('')}</div></details>`; }).join('')}
${this.notas.length ? `<h2>Notas</h2><ul>${this.notas.map((n) => `<li>${esc(n.id)}: ${esc(n.t)}</li>`).join('')}</ul>` : ''}</html>`;
    writeFileSync(join(this.carpeta, 'index.html'), html);
  }
}
