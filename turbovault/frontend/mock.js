/* Datos de muestra para ver la interfaz en un navegador normal (sin Wails).
   En la app de verdad no se usa: allí está window.go. Contraseña maestra de
   muestra: "maestra-de-prueba". */
window.__tvMock = function () {
  const handlers = {};
  const emit = (n, d) => (handlers[n] || []).forEach((f) => f(d));
  const now = () => Math.floor(Date.now() / 1000);
  let unlocked = false, danada = new URLSearchParams(location.search).has('danada'), exists = !danada && !new URLSearchParams(location.search).has('nueva'), expires = 0, fails = 0;
  let pending = null, cardReq = null, rev = 1;
  const settings = { cards: true, cardAsk: true, cardMask: true, sessionMin: 10, clipSeconds: 20, revealSec: 30, lockOnClose: false, lockOnMin: false, autoBreach: false, notifyFill: false, autostart: true, hideCapture: true, gen: { mode: 'random', length: 20, lower: true, upper: true, digits: true, symbols: true, noAmbiguous: false, words: 5, sep: '-', capitalize: true, number: true }, backups: [], sessionFixed: false, sortBy: 'name', backupQuiet: 0, quickKey: 'ctrl+shift+space', quickBusy: false };
  try { settings.sortBy = sessionStorage.getItem('muestra:orden') || 'name'; } catch { /* sin guardar */ } // el orden se recuerda, como en el programa
  let n = 0;
  const id = () => 'm' + (++n);
  const items = [];
  const secrets = {};
  const brandOf = (n) => (/^4/.test(n) ? 'visa' : /^(5[1-5]|2[2-7])/.test(n) ? 'mastercard' : /^3[47]/.test(n) ? 'amex' : '');
  const cardInfo = (x, sec) => {
    if (x.type !== 'card' || !sec.card) return;
    const n = String(sec.card.number || '').replace(/\D/g, '');
    sec.card.number = n;
    let y = String(sec.card.expYear || ''); if (y.length === 2) y = '20' + y;
    sec.card.expYear = y; sec.card.expMonth = String(sec.card.expMonth || '').padStart(2, '0');
    x.brand = brandOf(n); x.last4 = n.slice(-4); x.exp = y ? `${y}-${sec.card.expMonth}` : '';
    if (!x.title) x.title = `${x.brand ? x.brand[0].toUpperCase() + x.brand.slice(1) : 'Tarjeta'} •••• ${x.last4}`;
  };
  const add = (it, sec) => {
    const x = Object.assign({ id: id(), type: 'login', urls: [], username: '', fav: false, created: now() - 86400 * 400, updated: now() - 86400 * 20, used: now() - 3600, uses: 3, score: 4 }, it);
    if (!x.id) x.id = id();
    x.hasPassword = !!sec.password; x.hasTotp = !!sec.totp; x.hasNotes = !!sec.notes;
    cardInfo(x, sec);
    if (!x.hasPassword) x.score = -1;
    x.pwChanged = x.updated;
    items.push(x);
    secrets[x.id] = Object.assign({ password: '', notes: '', totp: '', fields: [], history: [] }, sec);
  };
  add({ title: 'Google', urls: ['https://accounts.google.com'], username: 'fernando@gmail.com', fav: true }, { password: 'tH7$-qPz!8vK-2mW#9xR', totp: 'JBSWY3DPEHPK3PXP', recovery: ['1111 2222', '3333 4444', '5555 6666', '7777 8888', '9999 0000'].map((code, i) => ({ code, used: i === 0 })), history: [{ password: 'viejaClave2021', until: now() - 86400 * 90 }] });
  add({ title: 'Steam', urls: ['https://store.steampowered.com'], username: 'fer_gamer', fav: true, tags: ['Juegos'] }, { password: 'Caracol-Bisonte-faro7', fields: [{ name: 'Código de recuperación', value: 'R12345', hidden: true }] });
  add({ title: 'Banco', urls: ['https://www.mibanco.es'], username: '12345678Z', score: 1 }, { password: 'Fernando1999!' });
  add({ title: 'Netflix', urls: ['https://netflix.com'], username: 'fernando@gmail.com', score: 1 }, { password: 'Fernando1999!' });
  add({ title: 'Router de casa', urls: ['http://192.168.1.1'], username: 'admin', score: 0 }, { password: 'admin1234' });
  add({ title: 'GitHub', urls: ['https://github.com'], username: 'warmasster', tags: ['Trabajo'] }, { password: 'kX9#mQ2$vL7&pR4!zN5^', totp: 'otpauth://totp/GitHub:warmasster?secret=JBSWY3DPEHPK3PXP&issuer=GitHub' });
  add({ title: 'Wifi de casa', type: 'note' }, { notes: 'Red: MiCasa_5G\nClave: alcachofa-Tambor-92' });
  add({ title: 'Amazon', urls: ['https://amazon.es'], username: 'fernando@gmail.com', score: 3 }, { password: 'Pelicano.Vereda.Lince.4' });
  add({ title: 'Visa del banco', type: 'card', fav: true }, { card: { holder: 'FERNANDO GARCIA', number: '4242424242424242', expMonth: '08', expYear: '2028', cvc: '123', pin: '1234' } });
  add({ title: 'Mastercard antigua', type: 'card' }, { card: { holder: 'FERNANDO GARCIA', number: '5555555555554444', expMonth: '03', expYear: '2024', cvc: '987' } });
  const events = [
    { t: now() - 60, kind: 'fill', title: 'GitHub', origin: 'https://github.com', src: 'Chrome' },
    { t: now() - 300, kind: 'unlock', src: 'agente' },
    { t: now() - 86400, kind: 'lock', title: 'Se acabó el tiempo de la sesión', src: 'agente' },
    { t: now() - 86400 - 600, kind: 'add', title: 'Amazon', src: 'app' },
  ];
  // Lo que Go no manda cuando está vacío («omitempty»): aquí tampoco llega, para que la pantalla se pruebe con lo mismo.
  const FICHA = 'urls username fav tags pwChanged used uses deleted hasPassword hasTotp hasNotes fields brand last4 exp ignore', OMITE = {
    state: 'damaged rescue expires waitUntil fails rev breached extBad extVersion pair cardReq', items: FICHA, save: FICHA, revert: FICHA,
    get: FICHA + ' hidden holder number expMonth expYear cvc pin password notes totp history card recovery', checkBackup: FICHA + ' mine theirs', importPlan: 'username host password totp other more', testTotp: 'issuer account' };
  const comoGo = (cmd, x) => {
    if (!OMITE[cmd] || !x || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map((y) => comoGo(cmd, y));
    const quita = new Set(OMITE[cmd].split(' ')), vacio = (v) => v === undefined || v === null || v === false || v === 0 || v === '' || (Array.isArray(v) && !v.length);
    return Object.fromEntries(Object.entries(x).filter(([k, v]) => !(quita.has(k) && vacio(v))).map(([k, v]) => [k, comoGo(cmd, v)]));
  };
  const state = () => comoGo('state', { ...(danada ? { damaged: 'El archivo de la bóveda está dañado', rescue: true } : {}), exists, unlocked, expires: unlocked ? expires : 0, now: Date.now(), sessionMin: settings.sessionMin, count: items.filter((i) => !i.deleted).length, rev, version: 'muestra', fails, pair: unlocked ? pending : null, cardReq: unlocked ? cardReq : null });
  const push = () => setTimeout(() => emit('state', state()), 10);
  const cambia = () => { rev++; push(); };
  const ok = (data) => ({ ok: true, data });
  const err = (error, code = 'error') => ({ ok: false, error, code });
  const strength = (pw) => {
    const len = (pw || '').length;
    let score = len < 8 ? 0 : len < 11 ? 1 : len < 14 ? 2 : len < 18 ? 3 : 4;
    if (/^(fernando|password|123456|contrase)/i.test(pw)) score = 0;
    return { score, label: ['Muy débil', 'Débil', 'Aceptable', 'Fuerte', 'Muy fuerte'][score], bits: len * 5, crack: ['al instante', '3 horas', '20 años', 'siglos', 'millones de años'][score], warning: score < 2 ? 'Es demasiado corta.' : '' };
  };
  const gen = (o) => {
    const sets = { lower: 'abcdefghijkmnopqrstuvwxyz', upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ', digits: '23456789', symbols: '!#$%&*+-=?@' };
    if (o.mode === 'words') {
      const w = ['caracol', 'bisonte', 'faro', 'ciruela', 'tambor', 'lince', 'vereda', 'pelicano', 'alcachofa', 'girasol'];
      const out = []; for (let i = 0; i < o.words; i++) { let x = w[Math.floor(Math.random() * w.length)]; if (o.capitalize) x = x[0].toUpperCase() + x.slice(1); out.push(x); }
      if (o.number) out[0] += Math.floor(Math.random() * 10);
      return out.join(o.sep);
    }
    if (o.mode === 'pin') { let s = ''; for (let i = 0; i < o.length; i++) s += Math.floor(Math.random() * 10); return s; }
    let all = ''; for (const k of ['lower', 'upper', 'digits', 'symbols']) if (o[k]) all += sets[k];
    let s = ''; for (let i = 0; i < o.length; i++) s += all[Math.floor(Math.random() * all.length)];
    return s;
  };
  const PEND = 'Contraseña nueva (sin confirmar)';
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // códigos que cambian con el reloj, como los de verdad (pero inventados)
  const paso = (k, n) => { let h = 7; for (const c of k + (Math.floor(Date.now() / 30000) + n)) h = (h * 31 + c.charCodeAt(0)) % 1000003; return String(100000 + (h * 7919) % 899999); };
  const queda = () => 30 - (Math.floor(Date.now() / 1000) % 30);
  const ignorados = {}; // id → avisos que no se quieren ver
  const quita = (l, k) => l.filter((x) => !(ignorados[x.id] || []).includes(k));
  const deImportar = () => Array.from({ length: 42 }, (_, i) => ({ i, type: 'login', title: ['Spotify', 'Correos', 'Wallapop', 'Renfe', 'Netflix'][i] || `Web ${i + 1}`, username: i === 4 ? 'fernando@gmail.com' : `yo${i + 1}@example.com`, host: ['spotify.com', 'correos.es', 'wallapop.com', 'renfe.com', 'netflix.com'][i] || `web${i + 1}.example`, password: true, other: i === 4 }));
  const totp = () => ({ code: String(100000 + Math.floor(Math.random() * 899999)), left: 30 - (Math.floor(Date.now() / 1000) % 30), period: 30 });

  const api = {
    __rt: {
      EventsOn: (n, f) => { (handlers[n] = handlers[n] || []).push(f); },
      WindowMinimise() {}, WindowToggleMaximise() {}, Quit() { console.log('Quit'); }, WindowIsMinimised: async () => false,
      OnFileDrop: (f) => { window.__mockDrop = (...rutas) => f(100, 100, rutas); },
    },
    ReadScreenQR: async () => { await new Promise((r) => setTimeout(r, 300)); return 'otpauth://totp/Ejemplo:yo@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Ejemplo'; },
    ReadImageQR: async () => 'otpauth://totp/Ejemplo:yo@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Ejemplo',
    QuickHide: async () => {}, QuickBack: async () => {}, OpenMain: async () => {},
    Mode: async () => new URLSearchParams(location.search).get('mode') || '',
    SetMode: async () => {},
    Version: async () => 'muestra',
    PickFile: async () => 'C:\\Users\\yo\\Descargas\\Contraseñas de Chrome.csv',
    PickSaveFile: async () => 'C:\\Users\\yo\\Desktop\\exportacion.csv',
    PickFolder: async () => 'E:\\Copias TurboVAULT',
    ShowInFolder: async () => {},
    DataFolder: async () => 'C:\\Users\\yo\\AppData\\Roaming\\TurboVAULT',
    OpenURL: async () => {},
    Protect: async () => {},
    KillOtherAgent: async () => {},
    ExtensionInfo: async () => ({ dir: 'C:\\Users\\yo\\AppData\\Local\\TurboVAULT\\extension', installed: true, loaded: [], host: true, id: 'x' }),
    SetupExtension: async () => ({ opened: true, browser: { name: 'Edge', page: 'edge://extensions/', load: 'Cargar desempaquetada', toggle: 'en la columna de la izquierda' } }),
    Call: async (cmd, a) => { const r = await api.orden(cmd, a); return r.ok ? { ...r, data: comoGo(cmd, r.data) } : r; },
    orden: async (cmd, a) => {
      a = a || {};
      await new Promise((r) => setTimeout(r, cmd === 'unlock' ? 400 : 30));
      const need = !['state', 'unlock', 'create', 'lock', 'settings', 'strength', 'suggest', 'generate', 'setSettings', 'checkBackup', 'restore', 'backupTargets', 'copyText'].includes(cmd);
      if (need && !unlocked) return err('La bóveda está cerrada.', 'locked');
      switch (cmd) {
        case 'state': return ok(state());
        case 'unlock':
          if (a.master !== 'maestra-de-prueba') { fails++; return err('contraseña maestra incorrecta', 'wrong'); }
          unlocked = true; fails = 0; expires = Date.now() + settings.sessionMin * 60000; push(); return ok(state());
        case 'create': exists = true; unlocked = true; expires = Date.now() + settings.sessionMin * 60000; push(); return ok(state());
        case 'lock': unlocked = false; push(); return ok(null);
        case 'items': return ok(items.filter((i) => !!i.deleted === !!a.trash).map((i) => Object.assign({}, i)));
        case 'get': { const it = items.find((i) => i.id === a.id); const s = secrets[a.id]; return ok({ item: it, secret: s, totp: s.totp ? totp() : undefined }); }
        case 'totp': return ok(totp());
        case 'save': {
          let it = items.find((i) => i.id === a.item.id);
          if (it && !a.force && a.item.updated && a.item.updated !== it.updated) return err('Esta entrada ha cambiado mientras la editabas.', 'stale');
          for (const u of a.item.urls || []) if (/\s/.test(u.trim()) || !/[.:]/.test(u.replace(/^\w+:\/\//, '//:'))) return err(`«${u}» no es una web. Escribe algo como ejemplo.com.`, 'badurl');
          if (a.item.type === 'card' && a.secret.card && String(a.secret.card.number || '').replace(/\D/g, '').length < 12) return err('El número de la tarjeta debe tener entre 12 y 19 cifras.', 'invalid');
          if (!it) { add(Object.assign({}, a.item, { id: undefined, created: now(), updated: now(), uses: 0, used: 0 }), a.secret); it = items[items.length - 1]; } else { const antes = secrets[it.id].password; Object.assign(it, a.item, { updated: Math.max(now(), it.updated + 1) }); secrets[it.id] = Object.assign(secrets[it.id], a.secret);
            if (antes && antes !== a.secret.password) { secrets[it.id].history = [{ password: antes, until: now() }, ...(secrets[it.id].history || [])]; secrets[it.id].fields = (secrets[it.id].fields || []).filter((f) => f.name !== PEND); it.pwChanged = now(); } it.hasPassword = !!a.secret.password; it.hasTotp = !!a.secret.totp; cardInfo(it, secrets[it.id]); }
          it.score = it.hasPassword ? strength(a.secret.password).score : -1;
          it.tags = (a.item.tags || []).slice();
          cambia(); return ok(it);
        }
        case 'delete': { const it = items.find((i) => i.id === a.id); it.deleted = it.deleted || now(); } cambia(); return ok(null);
        case 'untrash': items.find((i) => i.id === a.id).deleted = 0; cambia(); return ok(null);
        case 'purge': items.splice(items.findIndex((i) => i.id === a.id), 1); cambia(); return ok(null);
        case 'emptyTrash': for (let i = items.length - 1; i >= 0; i--) if (items[i].deleted) items.splice(i, 1); cambia(); return ok(0);
        case 'fav': items.find((i) => i.id === a.id).fav = a.on; return ok(null);
        case 'copy': return ok({ clearIn: a.field === 'username' ? 0 : settings.clipSeconds });
        case 'copyText': return ok({ clearIn: settings.clipSeconds });
        case 'generate': { const o = Object.assign({}, settings.gen, a || {}); if (a && a.mode && a.mode !== 'pin') settings.gen = o; const p = gen(o); return ok({ password: p, bits: 100, strength: strength(p) }); }
        case 'suggest': { const p = gen({ mode: 'words', words: 5, sep: '-', capitalize: true, number: true }); return ok({ password: p, bits: 55, strength: strength(p) }); }
        case 'strength': return ok(strength(a.password));
        case 'health': {
          const live = items.filter((i) => !i.deleted && i.type === 'login');
          const cards = quita(items.filter((i) => !i.deleted && i.type === 'card' && i.exp).filter((i) => { const [y, m] = i.exp.split('-').map(Number), d = new Date(); return (y - d.getFullYear()) * 12 + m - d.getMonth() - 1 <= 2; }).map((i) => ({ id: i.id, title: i.title, username: '', host: '', score: -1, note: `${i.exp < new Date().toISOString().slice(0, 7) ? 'Caducó' : 'Caduca'} en ${i.exp.slice(5)}/${i.exp.slice(2, 4)}` })), 'card');
          const hi = (i) => ({ id: i.id, title: i.title, username: i.username, host: (i.urls[0] || '').replace(/^https?:\/\//, ''), score: i.score });
          const weak = quita(live.filter((i) => i.score >= 0 && i.score <= 1).map(hi), 'weak');
          const iguales = {};
          for (const i of live) { const p = secrets[i.id].password; if (p) (iguales[p] = iguales[p] || []).push(i); }
          const reused = Object.values(iguales).map((g) => quita(g.map(hi), 'reused')).filter((g) => g.length > 1);
          const fix = live.filter((i) => weak.some((x) => x.id === i.id) || reused.some((g) => g.some((x) => x.id === i.id)))
            .map((i) => ({ ...hi(i), with: (reused.find((g) => g.some((x) => x.id === i.id)) || []).filter((x) => x.id !== i.id).map((x) => x.title), weak: weak.some((x) => x.id === i.id), pending: (secrets[i.id].fields || []).some((f) => f.name === PEND) }))
            .sort((x, y) => y.with.length - x.with.length || x.score - y.score || x.title.localeCompare(y.title));
          return ok({ total: live.length, score: 64, weak, reused, old: quita(live.slice(0, 1).map((i) => Object.assign(hi(i), { note: 'Sin cambiar desde 08/2025' })), 'old'), insecure: quita(live.filter((i) => /^http:/.test(i.urls[0] || '') && !/\/\/(192\.168|10)\./.test(i.urls[0])).map(hi), 'insecure'), breached: [], cards, fix, ignored: Object.keys(ignorados).filter((k) => ignorados[k].length), noTotp: 5, breachAt: 0 });
        }
        case 'breach': { const h = (await api.Call('health')).data; h.breached = [Object.assign({}, h.weak[0], { note: 'Aparece 1.234 veces en filtraciones' })]; h.breachAt = Date.now(); return ok(h); }
        case 'events': return ok(events);
        case 'clearEvents': events.length = 0; return ok(null);
        case 'never': return ok(new URLSearchParams(location.search).has('vacia') ? null : ['facebook.com']);
        case 'setNever': return ok(null);
        case 'pairs': return ok(new URLSearchParams(location.search).has('vacia') ? null : [{ hash: 'h', name: 'Chrome', created: now() - 86400 * 3 }]);
        case 'unpair': return ok(null);
        case 'approvePair': case 'rejectPair': pending = null; push(); return ok(null);
        case 'approveCard':
          if (!cardReq || a.nonce !== cardReq.nonce) return err('Ya no hay ninguna tarjeta esperando confirmación.', 'notfound');
          if (a.master !== 'maestra-de-prueba') return err('contraseña maestra incorrecta', 'wrong');
          cardReq = null; push(); return ok(null);
        case 'rejectCard': cardReq = null; push(); return ok(null);
        case 'settings': return ok(settings);
        case 'setSettings':
          if (/^ctrl\+alt\+[a-z0-9]$/.test(a.quickKey || '')) return err('Ctrl + Alt con una letra o un número es lo mismo que la tecla AltGr (la de @ y €), y estorbaría al escribir. Prueba con Ctrl + Mayús.', 'invalid');
          if (a.quickKey === 'ctrl+shift+a') return err('Ese atajo ya lo usa otro programa. Prueba con otro.', 'busy');
          if (a.sortBy) try { sessionStorage.setItem('muestra:orden', a.sortBy); } catch { /* sin guardar */ }
          Object.assign(settings, a); if (a.sessionMin && unlocked) { expires = Date.now() + a.sessionMin * 60000; push(); } return ok(settings);
        case 'verifyMaster': return a.master === 'maestra-de-prueba' ? ok(null) : err('Contraseña maestra incorrecta.', 'wrong');
        case 'changeMaster': return ok(null);
        case 'importPlan': return ok({ source: /\.json$/i.test(a.path) ? 'Bitwarden' : 'Chrome', mark: 'huella', rows: deImportar(), dupes: 3, skipped: 1, left: [] });
        case 'import': return ok({ source: 'Chrome', added: a.pick ? a.pick.length : 42, dupes: 3, skipped: 1, left: [], wiped: !!a.wipe });
        case 'bulk': {
          let n = 0;
          for (const i of items.filter((x) => a.ids.includes(x.id))) {
            n++;
            if (a.do === 'delete') i.deleted = i.deleted || now();
            if (a.do === 'untrash') i.deleted = 0;
            if (a.do === 'purge') items.splice(items.indexOf(i), 1);
            if (a.do === 'fav' || a.do === 'unfav') i.fav = a.do === 'fav';
            if (a.do === 'tag') { if ((i.tags || []).includes(a.tag)) n--; else i.tags = [...(i.tags || []), a.tag].sort(); }
            if (a.do === 'untag') i.tags = (i.tags || []).filter((t) => t !== a.tag);
          }
          cambia(); return ok(n);
        }
        case 'ignore': for (const i of a.ids) { const s = new Set(ignorados[i] || []); a.kinds.forEach((k) => (a.on ? s.add(k) : s.delete(k))); ignorados[i] = [...s]; } return ok(a.ids.length);
        case 'revert': {
          const it = items.find((i) => i.id === a.id), s = secrets[a.id], o = (s.history || [])[a.index];
          if (!o || o.until !== a.until) return err('Las contraseñas anteriores han cambiado. Míralas otra vez.', 'stale');
          s.history = [{ password: s.password, until: now() }, ...s.history.filter((x) => x !== o)]; s.password = o.password; it.updated = Math.max(now(), it.updated + 1); it.pwChanged = now(); it.score = strength(s.password).score;
          cambia(); return ok(Object.assign({}, it));
        }
        case 'recovery': {
          const l = secrets[a.id].recovery || [], c = l.find((x) => x.code === a.code);
          if (!c) return err('Ese código ya no está en la entrada.', 'notfound');
          if (a.used && c.used) return err('Ese código ya está usado.', 'used');
          c.used = !!a.used; cambia(); return ok({ left: l.filter((x) => !x.used).length, clearIn: a.used ? settings.clipSeconds : 0 });
        }
        case 'pending': { const s = secrets[a.id]; s.fields = (s.fields || []).filter((f) => f.name !== PEND); if (a.password) s.fields.push({ name: PEND, value: a.password, hidden: true }); cambia(); return ok(null); }
        case 'find': {
          const ws = fold(a.q).trim().split(/\s+/).filter(Boolean), out = [];
          for (const i of items) {
            const base = fold([i.title, i.username, ...(i.urls || []), ...(i.tags || [])].join(' ')), s = secrets[i.id];
            if (ws.every((w) => base.includes(w))) continue;
            const f = (s.fields || []).find((x) => ws.every((w) => (base + ' ' + fold(x.name)).includes(w)));
            if (f) out.push({ id: i.id, where: `encontrado en el campo «${f.name}»` });
            else if (s.notes && ws.every((w) => (base + ' ' + fold(s.notes)).includes(w))) out.push({ id: i.id, where: 'encontrado en las notas' });
          }
          return ok(out);
        }
        case 'codes': return ok(items.filter((i) => !i.deleted && i.hasTotp).map((i) => ({ id: i.id, code: paso(i.id, 0), next: paso(i.id, 1), left: queda(), period: 30 })));
        case 'testTotp': {
          const s = String(a.secret).trim();
          if (!/^otpauth:/.test(s) && !/^[A-Z2-7 =]{8,}$/i.test(s)) return err('Esa clave no vale. Tiene letras y números del 2 al 7, sin otros signos. Cópiala otra vez de la web o lee el código QR.', 'invalid');
          const m = /^otpauth:\/\/totp\/(?:([^:?]+):)?([^?]+)/.exec(s);
          return ok({ code: paso(s, 0), left: queda(), period: 30, issuer: m ? decodeURIComponent(m[1] || '') : '', account: m ? decodeURIComponent(m[2]) : '' });
        }
        case 'extend': if (settings.sessionFixed) return err('Está puesto que se cierre siempre a su hora.', 'denied'); expires = Date.now() + settings.sessionMin * 60000; push(); return ok(null);
        case 'quickInfo': return ok(new URLSearchParams(location.search).has('admin') ? { target: '', title: 'Administrador de discos', app: 'mmc.exe', admin: true } : { target: 'v1', title: 'Iniciar sesión en Steam', app: 'steam.exe', admin: false });
        case 'quickWrite': return ok(null);
        case 'setBackupKeep': { const b = settings.backups.find((x) => x.id === a.id); if (b) b.keep = a.keep; return ok(settings.backups); }
        case 'merge': return ok({ added: a.keys.filter((k) => /^n/.test(k)).length, updated: a.keys.filter((k) => /^[uhg]/.test(k)).length, trashed: a.keys.filter((k) => /^t/.test(k)).length, saved: '' });
        case 'exportInfo': return ok({ entries: 8, cards: 2, history: 1, trash: items.filter((i) => i.deleted).length });
        case 'export': return ok(items.length);
        case 'backupTargets': return ok(settings.backups);
        case 'addBackupTarget': if (settings.backups.some((b) => b.path === a.path)) return err('Esa carpeta ya está en la lista.', 'dupe'); settings.backups.push({ id: 'b1', path: a.path, current: a.path, label: 'USB KINGSTON', keep: 10, connected: true, kind: 'usb', lastCopy: Date.now(), copies: 1 }); return ok(settings.backups);
        case 'removeBackupTarget': settings.backups = settings.backups.filter((b) => b.id !== a.id); return ok(settings.backups);
        case 'backupNow': return ok(a.path ? a.path + '\\TurboVAULT-2026-10-24.tvault' : settings.backups);
        case 'checkBackup': return a.master && a.master !== 'maestra-de-prueba' ? err('La contraseña maestra de esa copia no es esa.', 'wrong') : ok(a.master ? { items: 8, created: now() - 86400 * 30, rev: 3, compared: unlocked, same: 5, newer: 1, missing: unlocked ? items.filter((i) => ['Amazon', 'Visa del banco'].includes(i.title)) : [], rows: !unlocked ? [] : [
          { key: 'n1', kind: 'new', item: { type: 'login', title: 'Correos', username: 'yo@example.com', urls: ['https://correos.es'] }, changes: [], theirs: now() - 86400 * 40 },
          { key: 'n2', kind: 'new', item: { type: 'login', title: 'Wallapop', username: 'yo@example.com', urls: ['https://wallapop.com'] }, changes: [], theirs: now() - 86400 * 44 },
          { key: 'u1', kind: 'update', item: items[3], changes: ['la contraseña'], mine: now() - 86400 * 90, theirs: now() - 86400 * 31 },
          { key: 'h1', kind: 'history', item: items[0], changes: ['las contraseñas anteriores'], mine: now() - 86400 * 20, theirs: now() - 86400 * 60 },
          { key: 'g1', kind: 'gone', item: { type: 'login', title: 'Foro viejo', username: 'yo', urls: ['https://foro.example'] }, changes: [], mine: now() - 86400 * 5, theirs: now() - 86400 * 200 },
        ] } : null);
        case 'restore': danada = false; exists = true; unlocked = false; push(); return ok({ saved: '' });
      }
      return err('Orden desconocida: ' + cmd);
    },
  };
  window.__mockPair = () => { pending = { code: '482 913', browser: 'Chrome' }; push(); };
  window.__mockCard = () => { unlocked = true; expires = Date.now() + settings.sessionMin * 60000; cardReq = { nonce: 'n' + Date.now(), title: 'Visa del banco', card: 'Visa •••• 4242', brand: 'visa', host: 'tienda.es', browser: 'Chrome' }; push(); };
  setTimeout(() => emit('agent', { ok: true }), 0);
  return api;
};
