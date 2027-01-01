// Librería común de la página del chat: formato, CRC32, descarga turbo y subida por bloques.
window.EnvLib = (() => {
  "use strict";

  const nf1 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 1 });
  const nf0 = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
  function fmtBytes(n) {
    if (!isFinite(n) || n < 0) n = 0;
    const u = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? nf0.format(n) : nf1.format(n)) + " " + u[i];
  }
  const fmtSpeed = (b) => fmtBytes(b) + "/s";
  function fmtTime(s) {
    if (!isFinite(s) || s < 0) return "—";
    s = Math.round(s);
    if (s < 60) return s + " s";
    const m = Math.floor(s / 60), r = s % 60;
    if (m < 60) return m + " min" + (r ? " " + r + " s" : "");
    return Math.floor(m / 60) + " h " + (m % 60) + " min";
  }
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Enlaces de un mensaje, sin llevarse la comilla o el paréntesis que tengan pegados.
  // Se buscan en el texto tal cual y se escapa cada trozo después.
  function linkify(s, link) {
    let out = "", last = 0;
    for (const m of s.matchAll(/\bhttps?:\/\/[^\s<>"«»“”]+/gi)) {
      let u = m[0];
      for (;;) {
        const c = u[u.length - 1], open = { ")": "(", "]": "[" }[c];
        if (".,;:!?'’".includes(c) || (open && u.split(c).length > u.split(open).length)) u = u.slice(0, -1);
        else break;
      }
      if (/\/\/$/.test(u)) continue;
      out += esc(s.slice(last, m.index)) + link(esc(u));
      last = m.index + u.length;
    }
    return out + esc(s.slice(last));
  }

  // La primera letra (o el emoji entero) de un nombre.
  const seg = window.Intl && Intl.Segmenter ? new Intl.Segmenter("es", { granularity: "grapheme" }) : null;
  function initial(n) {
    n = (n || "").trim() || "?";
    const c = seg ? seg.segment(n)[Symbol.iterator]().next().value.segment : [...n][0];
    return c.toUpperCase();
  }

  /** [0,1,2,7] -> «0-2,7» */
  function rangos(l) {
    const out = [];
    for (let i = 0; i < l.length; i++) {
      const a = i;
      while (l[i + 1] === l[i] + 1) i++;
      out.push(a === i ? l[a] : l[a] + "-" + l[i]);
    }
    return out.join(",");
  }

  // ---------- la clave para entrar ----------
  // No se manda nunca: se contesta a una pregunta que solo sabe responder quien la tiene, y
  // esa respuesta no vale para otra vez. En las páginas http no hay crypto.subtle: SHA-256 a mano.
  const SHA_K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  const SHA_0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Uint32Array(64);
  function shaBlock(h, w) { // h: 8 palabras, se cambia; w: 16 palabras
    W.set(w);
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      W[i] = W[i - 16] + W[i - 7] + ((a >>> 7 | a << 25) ^ (a >>> 18 | a << 14) ^ a >>> 3) + ((b >>> 17 | b << 15) ^ (b >>> 19 | b << 13) ^ b >>> 10);
    }
    let [a, b, c, d, e, f, g, x] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (x + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + SHA_K[i] + W[i]) | 0;
      const t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c)) | 0;
      x = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += x;
  }
  const words = (b) => { const w = new Uint32Array(b.length / 4); for (let i = 0; i < b.length; i++) w[i >> 2] |= b[i] << (24 - 8 * (i & 3)); return w; };
  const bytes = (w) => { const b = new Uint8Array(w.length * 4); for (let i = 0; i < b.length; i++) b[i] = w[i >> 2] >>> (24 - 8 * (i & 3)); return b; };
  /** SHA-256 de unos bytes; con «from», siguiendo tras un primer bloque ya hecho. */
  function sha256(data, from) {
    const h = Uint32Array.from(from || SHA_0), n = data.length + (from ? 64 : 0);
    const p = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
    p.set(data);
    p[data.length] = 0x80;
    new DataView(p.buffer).setUint32(p.length - 4, n * 8);
    const w = words(p);
    for (let i = 0; i < w.length; i += 16) shaBlock(h, w.subarray(i, i + 16));
    return bytes(h);
  }
  function hmacKey(key) {
    if (key.length > 64) key = sha256(key);
    const pad = (x) => { const b = new Uint8Array(64).fill(x), h = Uint32Array.from(SHA_0); key.forEach((v, i) => { b[i] ^= v; }); shaBlock(h, words(b)); return h; };
    return [pad(0x36), pad(0x5c)];
  }
  const hmac = (k, data) => sha256(sha256(data, k[0]), k[1]);
  async function pbkdf2(pass, salt, rounds) {
    if (window.crypto.subtle) {
      const k = await crypto.subtle.importKey("raw", pass, "PBKDF2", false, ["deriveBits"]);
      return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, k, 256));
    }
    const k = hmacKey(pass), s = new Uint8Array(salt.length + 4);
    s.set(salt);
    s[s.length - 1] = 1;
    // Con todo ya en palabras: 60.000 vueltas son medio segundo en un móvil normal.
    const u = words(hmac(k, s)), out = Uint32Array.from(u), h = new Uint32Array(8), w = new Uint32Array(16);
    w[8] = 0x80000000; w[15] = 96 * 8;
    for (let i = 1; i < rounds; i++) {
      w.set(u); h.set(k[0]); shaBlock(h, w);
      w.set(h); u.set(k[1]); shaBlock(u, w);
      for (let j = 0; j < 8; j++) out[j] ^= u[j];
      if (i % 5000 === 0) await sleep(0); // que la página siga viva
    }
    return bytes(out);
  }
  /** Contesta a la pregunta {sal, vueltas, reto} con la clave escrita. */
  async function keyProof(pass, { sal, vueltas, reto }) {
    const utf = new TextEncoder(), salt = Uint8Array.from(atob(sal), (c) => c.charCodeAt(0));
    const k = await pbkdf2(utf.encode(pass.trim()), salt, vueltas);
    const sig = hmac(hmacKey(sha256(k)), utf.encode(reto));
    return btoa(String.fromCharCode(...k.map((b, i) => b ^ sig[i])));
  }

  // ---------- CRC32 (slicing-by-4) ----------
  const CRC_T = (() => {
    const t = new Int32Array(1024);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    for (let n = 0; n < 256; n++) {
      let c = t[n];
      for (let k = 1; k < 4; k++) { c = t[c & 0xff] ^ (c >>> 8); t[k * 256 + n] = c; }
    }
    return t;
  })();
  function crcUpdate(crc, b) {
    const T = CRC_T, len = b.length;
    let i = 0;
    for (; i + 4 <= len; i += 4) {
      crc ^= b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24);
      crc = T[768 + (crc & 0xff)] ^ T[512 + ((crc >>> 8) & 0xff)] ^ T[256 + ((crc >>> 16) & 0xff)] ^ T[crc >>> 24];
    }
    for (; i < len; i++) crc = T[(crc ^ b[i]) & 0xff] ^ (crc >>> 8);
    return crc;
  }
  const crc32 = (b) => (crcUpdate(-1, b) ^ -1) >>> 0;

  const canTurbo = window.isSecureContext && "showSaveFilePicker" in window && "showDirectoryPicker" in window && !!window.ReadableStream;

  class Speedo {
    constructor() { this.s = []; }
    get(bytes) {
      const now = performance.now();
      this.s.push([now, bytes]);
      while (this.s.length > 2 && now - this.s[0][0] > 3000) this.s.shift();
      const [t0, b0] = this.s[0];
      const dt = (now - t0) / 1000;
      return dt > 0.2 ? Math.max(0, (bytes - b0) / dt) : 0;
    }
    reset() { this.s = []; }
  }

  function safeName(s) {
    s = s.replace(/[<>:"\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/, "");
    return s || "_";
  }
  async function freeName(dir, name) {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
    for (let n = 1; n < 1000; n++) {
      const cand = n === 1 ? name : `${base} (${n})${ext}`;
      try { await dir.getFileHandle(cand); } catch { return cand; }
    }
    return name;
  }

  // Lee de una respuesta trozos del tamaño que se le pida.
  function filler(reader) {
    let rest = new Uint8Array(0);
    return async (buf, onBytes) => {
      let pos = 0;
      while (pos < buf.length) {
        if (!rest.length) {
          const { done, value } = await reader.read();
          if (done) throw new Error("conexión cortada");
          rest = value;
        }
        const n = Math.min(rest.length, buf.length - pos);
        buf.set(rest.subarray(0, n), pos);
        rest = rest.subarray(n);
        pos += n;
        if (onBytes) onBytes(pos);
      }
      return buf;
    };
  }
  const u32 = (b, i = 0) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const MISSING = 0xffffffff, TOO_BIG = 0xfffffffe; // ver handleBatch en server.go

  function diskError(e) {
    const err = new Error(e && e.name === "QuotaExceededError" ? "No cabe en el disco. Haz sitio y dale a Reanudar." : "No se pudo escribir en el disco: " + (e && e.message ? e.message : e));
    err.fatal = true;
    return err;
  }

  // ---------- descarga turbo ----------
  // Pocas peticiones largas en paralelo; cada bloque de 8 MB llega con su CRC32 y se
  // escribe en su sitio. Si una conexión acaba antes, roba la mitad del trabajo a otra.
  // Si un archivo cambia en el PC de origen mientras se baja, se empieza ese otra vez; si
  // ya no está, se sigue con los demás y al final se dice cuál falta (lost).
  // hooks: progress(p), done(r), fail(err: .net = de conexión, .final = no se puede seguir)
  const stale = () => new Error("ya se está bajando otra vez");
  class TurboJob {
    constructor(info, targets, hooks) {
      this.info = info;
      this.targets = targets;
      this.hooks = hooks || {};
      this.tid = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join("");
      this.B = Math.min(info.chunk || 8 << 20, 16 << 20);
      this.conns = Math.max(1, Math.min(16, info.conns || 4));
      this.total = info.total;
      this.doneBytes = 0;
      this.verified = 0;
      this.retries = 0;
      this.speedo = new Speedo();
      this.pendingWrite = 0;
      this.dirCache = new Map();
      this.ctrls = new Set();
      this.active = new Set();
      this.who = info.m ? "&m=" + encodeURIComponent(info.m) + "&k=" + encodeURIComponent(info.k || "") : "";
      // Si no son todos, se dice cuántos y lo que ocupan: así quien envía ve bien por dónde va.
      this.mq = this.who + (info.part ? `&pn=${info.files.length}&pt=${info.total}` : "");
      const B = this.B;
      this.lost = []; // {rel, why: "falta" | "cambia"}
      this.files = [];
      info.files.forEach((f, n) => {
        const i = f.i ?? n;
        if (f.missing) { this.lost.push({ rel: f.rel, why: "falta" }); return; }
        const blocks = Math.ceil(f.size / B);
        // gen cambia cada vez que se empieza de nuevo: lo pedido antes ya no cuenta.
        this.files.push({ i, rel: f.rel, size: f.size, v: f.v || "", blocks, left: blocks, gen: 0, resets: 0, done: 0, ok: 0, fh: null, w: null, opening: null, chain: Promise.resolve(), closed: false });
      });
      this.queue = [];
      let batch = null;
      for (const f of this.files) {
        if (f.size === 0) continue;
        if (f.size <= B && !targets.single) {
          if (!batch || batch.bytes + f.size > 64 << 20 || batch.files.length >= 400) {
            batch = { type: "batch", files: [], pos: 0, bytes: 0, got: 0, tries: 0 };
            this.queue.push(batch);
          }
          batch.files.push(f);
          batch.bytes += f.size;
          continue;
        }
        this.queueFile(f);
      }
      this.lanes = Array.from({ length: this.conns }, () => ({ item: null, retry: false }));
    }

    blockLen(f, b) { return Math.min(this.B, f.size - b * this.B); }

    queueFile(f) {
      const per = Math.max(1, Math.min(32, Math.ceil(f.blocks / this.conns)));
      for (let b = 0; b < f.blocks; b += per) {
        this.queue.push({ type: "seg", f, gen: f.gen, start: b, next: b, end: Math.min(f.blocks, b + per), got: 0, tries: 0 });
      }
    }

    // Olvida lo que se llevaba de un archivo.
    forget(f) {
      f.gen++;
      this.doneBytes -= f.done;
      this.verified -= f.ok;
      f.done = f.ok = 0;
      if (f.w && !f.closed) f.w.abort().catch(() => {});
      f.w = f.opening = null;
      f.closed = false;
      f.chain = Promise.resolve();
      this.queue = this.queue.filter((x) => x.f !== f);
    }

    // Lo empieza otra vez: ha cambiado en el origen (now) o no se ha podido escribir, y
    // entonces Chrome tira el archivo entero y hay que volver a pedir todos sus bloques.
    restart(f, now) {
      this.forget(f);
      if (now) { this.total += now.size - f.size; f.size = now.size; f.v = now.v || ""; }
      f.blocks = f.left = Math.ceil(f.size / this.B);
      this.queueFile(f); // los vacíos se crean al final (run)
    }

    // Se queda sin ese archivo y sigue con el resto.
    async drop(f, why) {
      this.forget(f);
      this.total -= f.size;
      this.files = this.files.filter((x) => x !== f);
      this.lost.push({ rel: f.rel, why });
      if (f.dir && f.fh) await f.dir.removeEntry(f.fh.name).catch(() => {}); // el vacío que se había creado
      if (this.targets.single || !this.files.length) throw this.noFiles();
    }

    noFiles() {
      const err = new Error(this.lost.some((x) => x.why === "falta") || !this.lost.length ? "Ya no está en el ordenador de origen: lo han movido o borrado." : "No deja de cambiar en el ordenador de origen. Pide que te lo manden cuando esté terminado.");
      err.fatal = err.final = true;
      return err;
    }

    // Pregunta cómo está ahora un archivo que ha cambiado (o que es más grande que un bloque).
    refresh(f) {
      return f.refreshing || (f.refreshing = (async () => {
        const res = await fetch(`/api/s/${encodeURIComponent(this.info.id)}?f=${f.i}${this.who}`, { cache: "no-store" });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const now = (await res.json()).files[0];
        if (!now || now.missing) await this.drop(f, "falta");
        else if (++f.resets > 5) await this.drop(f, "cambia");
        else this.restart(f, now);
      })().finally(() => { f.refreshing = null; }));
    }

    async writableFor(f) {
      if (f.w) return f.w;
      if (f.opening) return f.opening;
      const gen = f.gen;
      const opening = (async () => {
        let fh = f.fh;
        if (fh) { /* se vuelve a empezar: el mismo archivo, no una copia */ }
        else if (this.targets.single) fh = this.targets.single;
        else {
          const parts = f.rel.split("/").map(safeName);
          const name = parts.pop();
          let dir = this.targets.dir, key = "";
          for (const p of parts) {
            key += "/" + p;
            let d = this.dirCache.get(key);
            if (!d) { d = await dir.getDirectoryHandle(p, { create: true }); this.dirCache.set(key, d); }
            dir = d;
          }
          fh = await dir.getFileHandle(await freeName(dir, name), { create: true });
          f.dir = dir;
        }
        f.fh = fh;
        const w = await fh.createWritable({ keepExistingData: false });
        if (gen !== f.gen) { w.abort().catch(() => {}); throw stale(); }
        f.w = w;
        return w;
      })();
      f.opening = opening;
      opening.catch(() => { if (f.opening === opening) f.opening = null; });
      return opening;
    }

    async close(f) {
      f.closed = true;
      await f.w.close();
    }

    async run() {
      this.started = performance.now();
      const from = this.doneBytes; // al reanudar, la media es de lo de ahora
      this.fatal = null;
      this.phase = "";
      this.timer = setInterval(() => this.report(), 250);
      try {
        if (!this.files.length) throw this.noFiles();
        await Promise.all(this.lanes.map((lane) => this.worker(lane)));
        if (this.fatal) throw this.fatal;
        this.phase = "Guardando en disco…";
        this.report();
        await Promise.all(this.files.map((f) => f.chain));
        if (this.fatal) throw this.fatal;
        for (const f of this.files) if (f.size === 0 && !f.closed) {
          try { await this.writableFor(f); await this.close(f); } catch (e) { this.forget(f); throw diskError(e); }
        }
        await Promise.all(this.files.filter((f) => f.w && !f.closed).map((f) => this.close(f).catch((e) => { this.restart(f); throw diskError(e); })));
        clearInterval(this.timer);
        fetch(`/fin/${encodeURIComponent(this.info.id)}?t=${this.tid}`, { method: "POST", keepalive: true }).catch(() => {});
        const secs = (performance.now() - this.started) / 1000;
        this.hooks.done && this.hooks.done({ secs, avg: (this.total - from) / Math.max(secs, 0.001), lost: this.lost });
      } catch (e) {
        clearInterval(this.timer);
        if (this.cancelled) return;
        if (e && e.final) this.cancel();
        this.hooks.fail && this.hooks.fail(e);
      }
    }

    steal() {
      let best = null, rem = 0;
      for (const it of this.active) {
        if (it.type !== "seg" || it.gen !== it.f.gen) continue;
        const r = it.end - it.next - 1;
        if (r > rem) { rem = r; best = it; }
      }
      if (!best || rem < 3) return null;
      const mid = best.end - Math.floor(rem / 2);
      const n = { type: "seg", f: best.f, gen: best.gen, start: mid, next: mid, end: best.end, got: 0, tries: 0 };
      best.end = mid;
      return n;
    }

    async worker(lane) {
      while (!this.fatal && !this.cancelled) {
        const it = this.queue.shift() || this.steal();
        if (!it) return;
        this.active.add(it);
        lane.item = it;
        let wait = 0;
        try {
          if (it.type === "seg") await this.runSeg(it);
          else await this.runBatch(it);
          lane.retry = false;
        } catch (e) {
          this.doneBytes -= it.got;
          it.got = 0;
          if (this.cancelled) return;
          if (e && (e.changed || e.missing) && it.gen === it.f.gen) {
            try { e = await (e.missing ? this.drop(it.f, "falta") : this.refresh(it.f)); } catch (x) { e = x; }
            if (this.cancelled) return;
          }
          // Lo que era de un archivo que ya se ha empezado otra vez no se repite.
          if (it.type !== "seg" || it.gen === it.f.gen) this.queue.unshift(it);
          else if (!e || !e.fatal) continue;
          if (e && e.fatal) { this.setFatal(e); return; }
          if (this.fatal) return;
          it.tries++;
          this.retries++;
          lane.retry = true;
          if (it.tries > 8) { this.setFatal(Object.assign(new Error("Se ha cortado la conexión. En cuanto vuelva, sigue donde se quedó."), { net: true })); return; }
          wait = Math.min(8000, 400 * 2 ** (it.tries - 1));
        } finally {
          this.active.delete(it);
          lane.item = null;
        }
        if (wait) await sleep(wait);
      }
    }

    async open(url) {
      const ctrl = new AbortController();
      this.ctrls.add(ctrl);
      try {
        const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
        const why = res.headers.get("X-Motivo");
        if (why === "falta") throw Object.assign(new Error("falta"), { missing: true });
        if (why === "fuera") throw Object.assign(new Error("Ya no estás en este chat: no se puede descargar."), { fatal: true, final: true });
        if (why === "cambiado") throw Object.assign(new Error("ha cambiado"), { changed: true });
        if (res.status === 410 || res.status === 404) throw Object.assign(new Error("Lo han retirado: ya no se puede descargar."), { fatal: true, final: true });
        if (!res.ok) throw new Error("HTTP " + res.status);
        const reader = res.body.getReader();
        return { reader, done: () => { this.ctrls.delete(ctrl); reader.cancel().catch(() => {}); } };
      } catch (e) {
        this.ctrls.delete(ctrl);
        throw e;
      }
    }

    // Un bloque de len bytes y su CRC.
    async readBlock(fill, it, len) {
      let had = 0;
      const buf = await fill(new Uint8Array(len + 4), (pos) => {
        const now = Math.min(pos, len);
        it.got += now - had;
        this.doneBytes += now - had;
        had = now;
      });
      const data = buf.subarray(0, len);
      if (crc32(data) !== u32(buf, len)) throw new Error("CRC no coincide");
      it.got = 0;
      return data;
    }

    async runSeg(it) {
      const f = it.f, B = this.B;
      if (it.gen !== f.gen) throw stale();
      const off = it.next * B;
      const len = Math.min(f.size, it.end * B) - off;
      if (len <= 0) return;
      const { reader, done } = await this.open(`/c/${encodeURIComponent(this.info.id)}/${f.i}?off=${off}&len=${len}&bs=${B}&v=${encodeURIComponent(f.v)}&t=${this.tid}${this.mq}`);
      try {
        const fill = filler(reader);
        while (it.next < it.end) {
          const data = await this.readBlock(fill, it, this.blockLen(f, it.next));
          await this.write(f, it.gen, it.next++, data);
        }
      } finally { done(); }
    }

    // Varios pequeños seguidos: de cada uno llega su tamaño de ahora, los datos y el CRC.
    async runBatch(it) {
      const list = it.files.slice(it.pos).map((f) => f.i).join(",");
      const { reader, done } = await this.open(`/m/${encodeURIComponent(this.info.id)}?f=${list}&t=${this.tid}${this.mq}`);
      try {
        const fill = filler(reader);
        while (it.pos < it.files.length) {
          const f = it.files[it.pos];
          const size = u32(await fill(new Uint8Array(4)));
          if (size === MISSING) { it.pos++; await this.drop(f, "falta"); continue; }
          if (size === TOO_BIG) { await this.refresh(f); it.pos++; continue; }
          const data = await this.readBlock(fill, it, size);
          this.total += size - f.size;
          f.size = size;
          f.blocks = f.left = 1;
          it.pos++;
          await this.write(f, f.gen, 0, data);
        }
      } finally { done(); }
    }

    async write(f, gen, block, data) {
      if (gen !== f.gen) { this.doneBytes -= data.length; throw stale(); }
      f.done += data.length;
      f.ok++;
      this.verified++;
      let w;
      try { w = await this.writableFor(f); } catch (e) {
        if (gen !== f.gen) throw stale();
        this.restart(f);
        throw diskError(e);
      }
      this.pendingWrite += data.length;
      f.chain = f.chain.then(async () => {
        try {
          if (gen !== f.gen) return;
          await w.write({ type: "write", position: block * this.B, data });
          if (gen === f.gen && --f.left === 0 && !this.targets.single) await this.close(f);
        } catch (e) {
          if (gen === f.gen && !this.cancelled) { this.restart(f); this.setFatal(diskError(e)); }
        } finally { this.pendingWrite -= data.length; }
      });
      while (this.pendingWrite > 384 * 1024 * 1024 && !this.fatal && !this.cancelled) await sleep(30);
    }

    setFatal(e) {
      if (this.fatal) return;
      this.fatal = e;
      for (const c of this.ctrls) { try { c.abort(); } catch {} }
    }

    cancel() {
      this.cancelled = true;
      clearInterval(this.timer);
      for (const c of this.ctrls) { try { c.abort(); } catch {} }
      for (const f of this.files) if (f.w && !f.closed) { f.closed = true; f.w.abort().catch(() => {}); }
    }

    resume() {
      for (const l of this.lanes) { l.item = null; l.retry = false; }
      for (const j of this.queue) j.tries = 0;
      this.speedo.reset();
      this.run();
    }

    laneFraction(it) {
      if (!it) return 0;
      if (it.type === "batch") {
        const cur = it.files[it.pos];
        return Math.min(1, (it.pos + (cur ? it.got / Math.max(1, cur.size) : 0)) / it.files.length);
      }
      const span = it.end - it.start;
      return span > 0 ? Math.min(1, (it.next - it.start + it.got / this.B) / span) : 1;
    }

    report() {
      const done = Math.max(0, Math.min(this.doneBytes, this.total));
      this.hooks.progress && this.hooks.progress({
        done, total: this.total, speed: this.speedo.get(this.doneBytes), verified: this.verified, blocks: this.files.reduce((a, f) => a + f.blocks, 0),
        retries: this.retries, phase: this.phase,
        lanes: this.lanes.map((l) => ({ active: !!l.item, retry: l.retry, frac: this.laneFraction(l.item) })),
      });
    }
  }

  // ---------- subida por bloques (invitado -> anfitrión) ----------
  // files: [{i, file, size}], missing: {i: [bloques]}. Cada bloque va con su CRC32.
  class Uploader {
    constructor(opts, hooks) {
      this.o = opts;
      this.hooks = hooks || {};
      this.jobs = [];
      this.total = 0;
      this.doneBytes = 0;
      for (const f of opts.files) {
        this.total += f.size;
        const miss = opts.missing[f.i];
        const all = Math.ceil(f.size / opts.chunk);
        const set = miss ? new Set(miss) : null;
        for (let c = 0; c < all; c++) {
          const len = Math.min(opts.chunk, f.size - c * opts.chunk);
          if (set && !set.has(c)) { this.doneBytes += len; continue; }
          this.jobs.push({ f, c, len, sent: 0, tries: 0 });
        }
      }
      this.inflight = new Set();
      this.speedo = new Speedo();
    }

    live() {
      let b = this.doneBytes;
      for (const j of this.inflight) b += j.sent;
      return Math.min(b, this.total);
    }

    async run() {
      this.started = performance.now();
      this.timer = setInterval(() => {
        const live = this.live();
        this.hooks.progress && this.hooks.progress({ done: live, total: this.total, speed: this.speedo.get(live) });
      }, 250);
      try {
        const n = Math.max(6, Math.min(8, this.o.conns || 6));
        await Promise.all(Array.from({ length: n }, () => this.worker()));
        clearInterval(this.timer);
        if (this.cancelled) return;
        if (this.fatal) throw this.fatal;
        this.hooks.done && this.hooks.done({ secs: (performance.now() - this.started) / 1000 });
      } catch (e) {
        clearInterval(this.timer);
        if (!this.cancelled) this.hooks.fail && this.hooks.fail(e);
      }
    }

    async worker() {
      while (!this.fatal && !this.cancelled) {
        const j = this.jobs.shift();
        if (!j) return;
        this.inflight.add(j);
        try {
          await this.send(j);
          this.doneBytes += j.len;
        } catch (e) {
          if (this.cancelled) return;
          if (e && e.fatal) { this.fatal = e; return; }
          j.tries++;
          if (j.tries > 8) { this.fatal = Object.assign(new Error("Se ha cortado la conexión. En cuanto vuelva, sigue donde se quedó."), { net: true }); this.jobs.unshift(j); return; }
          this.jobs.unshift(j);
          await sleep(Math.min(8000, 400 * 2 ** (j.tries - 1)));
        } finally {
          j.sent = 0;
          this.inflight.delete(j);
        }
      }
    }

    async send(j) {
      const off = j.c * this.o.chunk;
      let buf;
      try {
        buf = new Uint8Array(await j.f.file.slice(off, off + j.len).arrayBuffer());
      } catch (e) {
        const err = new Error("No se puede leer «" + j.f.file.name + "». ¿Lo has movido o borrado?");
        err.fatal = true;
        throw err;
      }
      const crc = crc32(buf).toString(16);
      await new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        this.xhrs = this.xhrs || new Set();
        this.xhrs.add(x);
        x.open("PUT", `/api/r/${encodeURIComponent(this.o.room)}/in/${encodeURIComponent(this.o.bid)}/${j.f.i}?off=${off}`);
        x.setRequestHeader("X-Member", this.o.mid);
        x.setRequestHeader("X-CRC32", crc);
        x.setRequestHeader("Content-Type", "application/octet-stream");
        x.upload.onprogress = (e) => { j.sent = e.loaded; };
        x.onload = () => {
          this.xhrs.delete(x);
          if (x.status === 204 || x.status === 200) return resolve();
          let msg = "HTTP " + x.status;
          try { msg = JSON.parse(x.responseText).error || msg; } catch {}
          const err = new Error(msg);
          if (x.status === 403 || x.status === 409 || x.status === 404) err.fatal = true;
          reject(err);
        };
        x.onerror = () => { this.xhrs.delete(x); reject(new Error("conexión cortada")); };
        x.onabort = () => { this.xhrs.delete(x); reject(new Error("cancelado")); };
        x.send(buf);
      });
    }

    cancel() {
      this.cancelled = true;
      clearInterval(this.timer);
      if (this.xhrs) for (const x of this.xhrs) x.abort();
    }
  }

  return { fmtBytes, fmtSpeed, fmtTime, esc, linkify, initial, sleep, rangos, sha256, pbkdf2, keyProof, crc32, canTurbo, TurboJob, Uploader, nf0, nf1 };
})();
