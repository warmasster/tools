"use strict";
// Datos de muestra para ver la ventana en un navegador, sin Steam ni Go. Dentro del programa no se usa.
//   ?abierto  con un juego abierto   ?bajando  Steam bajando un juego     ?danada  la bóveda estropeada
//   ?primera  la primera vez que se abre: sin nada guardado de la última vez
//   ?disco    un juego en un disco que no está conectado
//   ?falta    dos mods que necesitan otros que no están
//   ?grande   8 cuentas, 600 juegos, 900 mods y 40 presets, para medir lo que tarda
window.mockApi = function () {
  const now = Math.floor(Date.now() / 1000);
  const accounts = [
    { key: "nightowl_99", name: "nightowl_99", steamId: "76561198000000001", persona: "NightOwl", alias: "", notes: "La principal. Tiene CS2 Prime.", tags: ["principal"], pinned: true, hidden: false, inSteam: true, hasToken: true, hasSecret: true, active: true, autoLogin: true, offline: false, lastUsed: now - 600, added: now - 9e6, avatar: "", games: 14, minutes: 32140, recent: { appid: 294100, name: "RimWorld", lastPlayed: now - 3600 } },
    { key: "smurfito", name: "smurfito", steamId: "76561198000000002", persona: "Smurfito", alias: "Smurf CS", notes: "", tags: ["smurf", "cs2"], pinned: false, hidden: false, inSteam: true, hasToken: true, hasSecret: true, active: false, autoLogin: false, offline: false, lastUsed: now - 86400 * 3, added: now - 5e6, avatar: "", games: 4, minutes: 4200, recent: { appid: 730, name: "Counter-Strike 2", lastPlayed: now - 86400 * 3 } },
    { key: "familia_lopez", name: "familia_lopez", steamId: "76561198000000003", persona: "Lopez Family", alias: "", notes: "Compartida con mi hermano", tags: ["familia"], pinned: false, hidden: false, inSteam: true, hasToken: false, hasSecret: false, active: false, autoLogin: false, offline: false, lastUsed: now - 86400 * 40, added: now - 4e6, avatar: "", games: 6, minutes: 900, recent: { appid: 945360, name: "Among Us", lastPlayed: now - 86400 * 40 } },
    { key: "tradebot_eu", name: "tradebot_eu", steamId: "", persona: "", alias: "Intercambios", notes: "", tags: ["trade"], pinned: false, hidden: false, inSteam: false, hasToken: false, hasSecret: true, active: false, autoLogin: false, offline: false, lastUsed: 0, added: now - 1e5, avatar: "", games: 0, minutes: 0 },
  ];
  const games = [
    { appid: 294100, name: "RimWorld", prevPlayed: now - 86400 * 4, type: "game", workshop: true, mods: 6, modsSize: 1.4e9, tags: ["colonias", "pendiente-dlc"], collections: ["Favoritos"], minutes2w: 640, installed: true, dir: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\RimWorld", library: "C:\\Program Files (x86)\\Steam", size: 577e6, updated: now - 86400 * 20, lastPlayed: now - 3600, minutes: 19376, owner: "76561198000000001", players: [{ key: "nightowl_99", name: "nightowl_99", persona: "NightOwl", steamId: "76561198000000001", minutes: 19376, lastPlayed: now - 3600 }], running: false },
    { appid: 730, name: "Counter-Strike 2", type: "game", workshop: true, tags: ["competitivo"], collections: ["Favoritos", "Con amigos"], minutes2w: 180, installed: true, dir: "D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive", library: "D:\\SteamLibrary", size: 36e9, updated: now - 86400 * 2, lastPlayed: now - 86400 * 3, minutes: 9100, owner: "76561198000000002", players: [{ key: "smurfito", name: "smurfito", persona: "Smurfito", steamId: "76561198000000002", minutes: 4200, lastPlayed: now - 86400 * 3 }, { key: "nightowl_99", name: "nightowl_99", persona: "NightOwl", steamId: "76561198000000001", minutes: 4900, lastPlayed: now - 86400 * 9 }], running: false },
    { appid: 108600, name: "Project Zomboid", type: "game", workshop: true, mods: 3, tags: ["coop"], collections: ["Con amigos"], installed: true, dir: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\ProjectZomboid", library: "C:\\", size: 10.3e9, state: "update", updated: now - 86400 * 25, lastPlayed: now - 86400 * 15, minutes: 6200, owner: "76561198000000001", players: [{ key: "nightowl_99", name: "nightowl_99", persona: "NightOwl", steamId: "76561198000000001", minutes: 6200, lastPlayed: now - 86400 * 15 }], running: false },
    { appid: 945360, name: "Among Us", type: "game", collections: ["Con amigos"], installed: true, dir: "C:\\Games\\Among Us", library: "C:\\", size: 1.1e9, updated: now - 86400 * 60, lastPlayed: now - 86400 * 40, minutes: 900, owner: "76561198000000003", players: [{ key: "familia_lopez", name: "familia_lopez", persona: "Lopez Family", steamId: "76561198000000003", minutes: 900, lastPlayed: now - 86400 * 40 }], running: false },
    { appid: 239820, name: "Game Dev Tycoon", type: "game", installed: true, state: "missing", dir: "C:\\Games\\GDT", library: "C:\\", size: 168e6, updated: now - 86400 * 200, lastPlayed: 0, minutes: 0, owner: "76561198000000001", players: [], running: false },
    { appid: 107410, name: "Arma 3", type: "game", workshop: true, mods: 0, tags: ["milsim", "coop"], installed: false, dir: "", library: "", size: 0, updated: 0, lastPlayed: now - 86400 * 9, minutes: 41000, minutes2w: 0, owner: "", players: [{ key: "smurfito", name: "smurfito", persona: "Smurfito", steamId: "76561198000000002", minutes: 41000, lastPlayed: now - 86400 * 9 }], running: false },
    { appid: 1091500, name: "Cyberpunk 2077", type: "game", installed: false, dir: "", library: "", size: 0, updated: 0, lastPlayed: now - 86400 * 120, minutes: 5400, owner: "", players: [{ key: "nightowl_99", name: "nightowl_99", persona: "NightOwl", steamId: "76561198000000001", minutes: 5400, lastPlayed: now - 86400 * 120 }], running: false },
    { appid: 1304930, name: "The Outlast Trials", type: "game", installed: false, dir: "", library: "", size: 0, updated: 0, lastPlayed: 0, minutes: 0, owner: "", players: [], inLibrary: ["76561198000000002"], running: false },
    { appid: 4900640, name: "Shreddead Demo", type: "demo", installed: true, dir: "C:\\Games\\Shreddead", library: "C:\\", size: 420e6, updated: now - 86400 * 5, lastPlayed: now - 86400 * 6, minutes: 75, owner: "76561198000000001", players: [{ key: "nightowl_99", name: "nightowl_99", persona: "NightOwl", steamId: "76561198000000001", minutes: 75, lastPlayed: now - 86400 * 6 }], running: false },
  ];
  let vault = /[?&]danada\b/.test(location.search) ? { exists: false, unlocked: false, lockMinutes: 5, locksIn: 0, damaged: "el archivo de la bóveda está dañado", rescue: true } : { exists: true, unlocked: false, lockMinutes: 5, locksIn: 0 };
  // mods de muestra
  const myTags = { 2009463077: ["imprescindible"], 1561769193: ["imprescindible", "base"] };
  const mk = (id, title, author, size, o = {}) => ({ id, appid: o.appid || 294100, title, author, myTags: myTags[id] || [], since: now - 86400 * (6 + id % 40), before: id % 4 === 1, added: now - 86400 * (6 + id % 50), summary: "Añade " + title.toLowerCase() + " al juego con nuevas mecánicas, objetos y opciones. Compatible con la última versión y con los mods más usados.", owner: "7656119800" + id, preview: false, size, updated: now - 86400 * (o.days || 12), tags: o.tags || [], votesUp: o.up || 900, votesDown: o.down || 40, score: .9, hasVotes: true, subscriptions: o.subs || 120000, comments: 40, children: o.children || [], missing: !!o.missing, banned: false, collection: false, known: true, subscribed: o.sub !== false, subscribedBy: o.sub === false ? "" : "76561198000000001", installed: o.inst !== false, dir: o.inst === false ? "" : "C:\\Program Files (x86)\\Steam\\steamapps\\workshop\\content\\294100\\" + id, diskSize: o.inst === false ? 0 : size, needsUpdate: !!o.upd, downloading: !!o.dl, pending: false, progress: o.dl ? .42 : 0 });
  const mods = {
    294100: [
      mk(2009463077, "Harmony", "Brrainz", 1.2e6, { subs: 3.1e6, up: 24000, down: 300, tags: ["Library"] }),
      mk(818773962, "HugsLib", "UnlimitedHugs", 2.9e6, { subs: 1.9e6, up: 15000, down: 400, children: [2009463077] }),
      mk(1561769193, "Vanilla Expanded Framework", "Oskar Potocki", 48e6, { subs: 1.2e6, up: 9800, down: 210, upd: true, days: 1 }),
      mk(2023507013, "Vanilla Factions Expanded - Medieval", "Oskar Potocki", 410e6, { subs: 520000, children: [1561769193, 2009463077] }),
      mk(1631756268, "Dubs Bad Hygiene", "Dubwise", 95e6, { inst: false, subs: 880000 }),
      mk(735106432, "Prepare Carefully", "edbmods", 12e6, { sub: false, subs: 1.4e6 }),
      mk(3000000001, "Medieval Overhaul", "Sihv", 820e6, { dl: true, subs: 230000, children: [2009463077] }),
    ],
    108600: [
      mk(1299328280, "More Traits", "Dr_Cox1911", 11e6, { appid: 108600, subs: 1.9e6 }),
      mk(3807334881, "pz3d - Atmospheric Vanilla PZ in 3D", "kolpaque", 279e6, { appid: 108600, subs: 73000 }),
      mk(2169435993, "ModOptions", "star", 31000, { appid: 108600, missing: true }),
    ],
    107410: [],
  };
  const allMods = () => Object.values(mods).flat();
  let presets = [
    { id: "p1", appid: 294100, game: "RimWorld", name: "Medieval tranquilo", author: "NightOwl", from: "", tags: ["medieval"], notes: "Partida larga sin prisas", mods: [2009463077, 818773962, 1561769193, 2023507013, 3000000001].map((id) => ({ id, title: (allMods().find((m) => m.id === id) || {}).title || "" })), created: now - 86400 * 30, updated: now - 86400 * 2, auto: false, source: "propio" },
    { id: "p2", appid: 294100, game: "RimWorld", name: "Lo de Ana", author: "Ana", from: "Ana", tags: ["coop", "ligero"], notes: "", mods: [2009463077, 735106432, 1631756268].map((id) => ({ id, title: (allMods().find((m) => m.id === id) || {}).title || "" })), created: now - 86400 * 4, updated: now - 86400 * 4, auto: false, source: "pegado" },
    { id: "p3", appid: 107410, game: "Arma 3", name: "Antistasi", author: "Clan Lobo", from: "Pablo", tags: ["milsim", "coop"], notes: "Servidor de los viernes", mods: [{ id: 450814997, title: "CBA_A3" }, { id: 463939057, title: "ace" }, { id: 843577117, title: "RHSUSAF" }], created: now - 86400 * 10, updated: now - 86400 * 10, auto: false, source: "arma3" },
    { id: "p4", appid: 294100, game: "RimWorld", name: "Copia automática · 01/11/2026 18:20", author: "", from: "", tags: [], notes: "Lo que tenías suscrito antes de quitar mods.", mods: [{ id: 2009463077, title: "Harmony" }], created: now - 86400 * 4, updated: now - 86400 * 4, auto: true, source: "copia" },
  ];
  // ---------- la muestra grande ----------
  if (/[?&]grande\b/.test(location.search)) {
    const A = ["Sombra", "Acero", "Bosque", "Luna", "Dragón", "Tormenta", "Imperio", "Frontera", "Colonia", "Abismo", "Aurora", "Ceniza"], B = ["oculta", "eterno", "perdido", "salvaje", "rojo", "del norte", "infinita", "sin fin", "II", "Online", "Tycoon", "Remastered"];
    for (let i = 4; i < 8; i++) accounts.push({ ...accounts[1], key: "cuenta_" + i, name: "cuenta_" + i, steamId: "7656119800000000" + i, persona: "Jugador " + i, alias: "", tags: i % 2 ? ["smurf"] : ["trade", "eu"], hasSecret: i % 2 === 0, hasToken: i !== 5, lastUsed: now - 86400 * i * 6 });
    const con = accounts.filter((a) => a.steamId);
    for (let i = 0; games.length < 600; i++) {
      const jugado = i % 3 ? now - 86400 * (i + 2) : 0, inst = i % 4 === 0, quien = con.filter((_, j) => (i + j) % 5 === 0 || j === i % con.length);
      games.push({ appid: 2000000 + i * 10, name: A[i % 12] + " " + B[(i * 7 + (i / 12 | 0)) % 12] + (i > 143 ? " " + (i / 144 | 0) : ""), type: "game", workshop: i % 6 === 0, mods: i % 12 === 0 ? 3 : 0, tags: i % 9 === 0 ? ["pendiente"] : [], collections: i % 10 === 0 ? ["Con amigos"] : [], installed: inst, dir: inst ? "D:\\SteamLibrary\\steamapps\\common\\Juego " + i : "", library: inst ? "D:\\SteamLibrary" : "", size: inst ? (i % 90 + 1) * 1e9 : 0, updated: inst ? now - 86400 * (i % 200) : 0, lastPlayed: jugado, minutes: jugado ? 40000 - i * 60 : 0, owner: inst ? con[0].steamId : "", players: jugado ? quien.map((a, j) => ({ key: a.key, name: a.name, persona: a.persona, steamId: a.steamId, minutes: 4000 - i * 6 + j, lastPlayed: jugado - j * 86400 })) : [], inLibrary: quien.map((a) => a.steamId), running: false });
    }
    for (let i = 0; mods[294100].length < 900; i++) mods[294100].push(mk(2500000000 + i * 13, A[i % 12] + " " + B[(i * 5 + (i / 12 | 0)) % 12] + " " + i, "autor " + i % 60, (i % 80 + 1) * 1e6, { subs: 900 * (900 - i), up: 40 + i * 3 % 900, down: i % 90, days: i % 400 + 1, upd: i % 40 === 0, inst: i % 50 !== 0, tags: [["Interfaz", "Armas", "Clima", "Ropa"][i % 4], i % 2 ? "1.5" : "1.4"], children: i % 5 === 0 ? [2009463077] : [] }));
    games[0].mods = 900; games[0].modsSize = 38e9;
    for (let i = 0; presets.length < 40; i++) presets.push({ id: "g" + i, appid: i % 4 ? 294100 : 108600, game: i % 4 ? "RimWorld" : "Project Zomboid", name: "Partida " + (i + 1), author: i % 3 ? "NightOwl" : "Ana", from: i % 3 ? "" : "Ana", tags: i % 2 ? ["coop"] : [], notes: "", mods: mods[294100].slice(i * 10, i * 10 + 20 + i * 5).map((m) => ({ id: m.id, title: m.title })), created: now - 86400 * i, updated: now - 86400 * i, auto: false, source: "propio" });
  }
  if (/[?&]falta\b/.test(location.search)) for (const [i, t] of ["Combate ágil", "Cocina de invierno"].entries()) mods[294100].push(mk(2700000001 + i, t, "alguien", 9e6, { children: [2009463077, 5000000001 + i * 2] }));
  if (/[?&]disco\b/.test(location.search)) Object.assign(games[1], { installed: false, state: "away", dir: "", library: "E:\\SteamLibrary" });
  accounts.forEach((a, i) => { a.order = i + 1; });
  const libraries = [
    { path: "C:\\Program Files (x86)\\Steam", label: "", games: 5, size: 12.6e9, free: 84e9, total: 512e9 },
    { path: "D:\\SteamLibrary", label: "Juegos", games: 1, size: 36e9, free: 610e9, total: 1000e9 },
  ];
  const copia = (x) => JSON.parse(JSON.stringify(x)); // como al venir de Go: cada vez, datos nuevos
  const biblioteca = () => copia({ games, libraries });
  const secrets = { nightowl_99: { password: "correct-horse-battery", email: "night@example.com", recovery: "R12345" }, smurfito: { password: "smurf-pass-123" }, tradebot_eu: { password: "trade$$2026" } };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const status = { found: true, dir: "C:\\Program Files (x86)\\Steam", running: true, activeId: "76561198000000001", runningApp: /[?&]abierto\b/.test(location.search) ? 294100 : 0, autoLogin: "nightowl_99", switching: false };
  const emit = (n, d) => (window.__mockHandlers[n] || []).forEach((f) => f(d));
  // como el de verdad: «Tienes X abierto…» si hay un juego abierto, y si no, la
  // conexión se abre para la petición y se cierra sola a los 2 s
  let linkTimer = null, ready = 0;
  const link = (app) => {
    if (status.runningApp) {
      const g = games.find((x) => x.appid === status.runningApp), name = g ? g.name : "un juego";
      const w = games.find((x) => x.appid === app);
      const e = new Error(status.runningApp === app ? `Tienes ${name} abierto: ciérralo para gestionar sus mods desde aquí` : `Tienes ${name} abierto: ciérralo para gestionar desde aquí los mods de ${w ? w.name : "este juego"} (Steam no deja tener dos juegos abiertos a la vez)`);
      e.open = status.runningApp; e.openName = name;
      throw e;
    }
    clearTimeout(linkTimer);
    emit("workshop-link", { appid: app, on: true });
    linkTimer = setTimeout(() => emit("workshop-link", { appid: app, on: false }), 2000);
  };
  return {
    async Init() { return { version: "1.0 (muestra)", steam: status, settings: { lockMinutes: 5, clipSeconds: 20, afterSwitch: "nada", confirmSwitch: true, workshopManual: false }, vault, accounts: copia(accounts), games: /[?&]primera\b/.test(location.search) ? null : biblioteca(), launch: { account: "", appid: 0 } }; },
    async Accounts() { return copia(accounts.map((a) => ({ ...a, active: !!a.steamId && a.steamId === status.activeId }))); },
    async SetAccountOrder(keys) { for (const a of accounts) { const i = keys.indexOf(a.key); a.order = (i < 0 ? keys.length : i) + 1; } },
    async AccountShortcut(name) { return "Entrar como " + name + ".lnk"; },
    async GameShortcut(appid) { return (games.find((g) => g.appid === appid) || {}).name + " (TurboGAMES).lnk"; },
    async SetGameAccount(appid, key) { games.find((g) => g.appid === appid).account = key; },
    async Status() { return status; },
    async Games() { await wait(300); return biblioteca(); },
    async GameName() { return ""; },
    async UpdateAccount(name, p) { const a = accounts.find((x) => x.name === name); if (!a) throw "Esa cuenta ya no está."; Object.assign(a, p); },
    async AddManualAccount(name) { const old = accounts.find((x) => x.key === name.toLowerCase()); if (old) { if (!old.hidden) throw "Esa cuenta ya está en la lista"; old.hidden = false; return { restored: true }; } accounts.push({ key: name.toLowerCase(), name, steamId: "", persona: "", alias: "", notes: "", tags: [], inSteam: false, lastUsed: 0, games: 0, minutes: 0 }); return {}; },
    async ForgetAccount(name, o) {
      const i = accounts.findIndex((x) => x.name === name), a = accounts[i];
      if (o && o.vault) { a.hasSecret = false; delete secrets[name.toLowerCase()]; }
      if (o && o.steam) a.inSteam = false;
      if (a.inSteam || a.hasSecret) a.hidden = true; else accounts.splice(i, 1);
    },
    async SwitchTo(r) {
      for (const s of ["close", "prepare", "open", "login"]) { emit("switch", { step: s }); await wait(700); }
      const a = accounts.find((x) => x.name === r.name);
      if (!a.hasToken) { emit("switch", { step: "password" }); await wait(4000); }
      status.activeId = a.steamId || "x"; a.hasToken = true; a.lastUsed = Math.floor(Date.now() / 1000);
      return { ok: true };
    },
    async CancelWait() { },
    async Downloading() { return /[?&]bajando\b/.test(location.search) && status.running ? ["Baldur's Gate 3"] : []; },
    async PlayGame() { return { ok: true, already: true }; },
    async CopyField(name, f) { if (f === "name") return 0; if (!vault.unlocked) throw "La bóveda está cerrada"; return 20; },
    async CopyText() { },
    async VaultState() { return vault; },
    async VaultCreate(m) { await wait(400); vault = { ...vault, exists: true, unlocked: true, locksIn: 300 }; return vault; },
    async VaultUnlock(m) { await wait(400); if (m !== "maestra123") throw "Contraseña maestra incorrecta"; vault = { ...vault, unlocked: true, locksIn: 300 }; return vault; },
    async VaultRescue(m) { await wait(400); if (m !== "maestra123") throw "Contraseña maestra incorrecta"; vault = { exists: true, unlocked: true, lockMinutes: 5, locksIn: 300 }; return vault; },
    async VaultLock() { vault = { ...vault, unlocked: false }; return vault; },
    async VaultTouch() { return vault; },
    async VaultGet(name) { if (!vault.unlocked) throw "La bóveda está cerrada"; return secrets[name.toLowerCase()] || {}; },
    async VaultSet(name, e) { secrets[name.toLowerCase()] = e; const a = accounts.find((x) => x.name === name); if (a) a.hasSecret = !!(e.password || e.email); },
    async VaultChangeMaster() { return vault; },
    async VaultDestroy() { vault = { exists: false, unlocked: false }; return vault; },
    async SaveSettings() { return status; },
    async PickSteamDir() { return ""; },
    async OpenFolder() { }, async SteamURL() { }, async OpenSteam() { },
    async SetGameTags(appid, tags) { const g = games.find((x) => x.appid === appid); if (g) g.tags = tags; return tags; },
    async Mods(app, live) {
      await wait(250);
      if (app === 107410 && status.activeId !== "76561198000000002") return { appid: app, mods: [], history: [], live: false, liveError: "La cuenta abierta en Steam no tiene este juego", notOwned: true, account: status.activeId, diskSize: 0 };
      const l = (mods[app] || []).map((m) => ({ ...m, myTags: myTags[m.id] || [] }));
      if (live) {
        try { link(app); } catch (e) { return { appid: app, mods: l, history: [], live: false, liveError: e.message, gameOpen: e.open, gameOpenName: e.openName, account: status.activeId, diskSize: l.reduce((s, m) => s + (m.diskSize || 0), 0) }; }
      }
      const history = app === 294100 ? [mk(1541460369, "Rimfeller", "Oskar Potocki", 6e6, { sub: false, inst: false }), mk(1414302321, "Combat Extended", "N7Huntsman", 230e6, { sub: false, inst: false })].map((m, i) => ({ ...m, removed: now - 86400 * (3 + i * 20) })) : [];
      return { appid: app, mods: l, history, live: !!live, liveError: live ? "" : "", account: status.activeId, diskSize: l.reduce((s, m) => s + (m.diskSize || 0), 0) };
    },
    async SetModTags(ids, add, remove) { if (add.some((t) => t.length > 24)) throw "Una etiqueta tiene como mucho 24 letras"; if (add.length && ids.some((id) => (myTags[id] || []).length >= 8)) throw "No se ha cambiado nada: 1 de los elegidos ya tienen 8 etiquetas, que es el máximo"; const out = {}; for (const id of ids) { let t = (myTags[id] || []).filter((x) => !remove.some((r) => r.toLowerCase() === x.toLowerCase())); for (const a of add) if (!t.some((x) => x.toLowerCase() === a.toLowerCase())) t.push(a); myTags[id] = t; out[id] = t; } return out; },
    async ModsCached(ids) { return ids.map((id) => ({ ...(allMods().find((m) => m.id === id) || { id, title: "", known: false }) })); },
    async ModDetails(app, ids) { return ids.map((id) => ({ ...(allMods().find((m) => m.id === id) || { id, title: "", known: false }) })); },
    async ModInfo(app, id) {
      await wait(300);
      const m = allMods().find((x) => x.id === id) || { id, title: "Mod " + id, tags: [], children: [] };
      return { gallery: [{ video: "yHBGkPQ6tVk" }, { url: "https://images.steamusercontent.com/ugc/1/A/" }, { url: "https://images.steamusercontent.com/ugc/2/B/" }], mod: m, previewUrl: "", description: "[h1]" + m.title + "[/h1]\nUn mod de muestra con [b]negritas[/b] y un [url=https://example.com]enlace[/url].\n\n[list][*]Cosa uno[*]Cosa dos[/list]\n" + "Texto largo de relleno. ".repeat(60), required: (m.children || []).map((c) => ({ ...(allMods().find((x) => x.id === c) || { id: c, title: "Mod " + c }) })), stars: 4, ratings: 1234, commentsN: 56, commentList: [{ author: "Ana", text: "Va genial con la 1.5", time: now - 3600 * 5 }, { author: "Pablo", text: "¿Es compatible con Medieval Overhaul?\nGracias", time: now - 86400 * 2 }], pageError: "" };
    },
    async ModsSearch(app, sq) {
      const { text: q, cursor, tags, exclude } = sq;
      await wait(400);
      if (app === 107410 && status.activeId !== "76561198000000002") throw "La cuenta abierta en Steam no tiene este juego";
      try { link(app); } catch (e) { throw e.message; }
      const page = cursor ? +cursor : 0;
      const TG = ["Interfaz", "Animales", "Armas", "Clima", "Ropa", "Mapas"];
      let list = Array.from({ length: 12 }, (_, i) => mk(4000000000 + page * 12 + i, (q ? q + " " : "") + ["Mejor interfaz", "Más animales", "Armas medievales", "Clima realista", "Ropa nueva", "Mapas grandes"][i % 6] + " " + (page * 12 + i + 1), "autor" + i, (i + 1) * 3e6, { appid: app, sub: false, inst: false, subs: 90000 - i * 5000, tags: [TG[i % 6], i % 2 ? "1.5" : "1.4"] }));
      if (tags && tags.length) list = list.filter((m) => tags.every((t) => m.tags.includes(t)));
      if (exclude && exclude.length) list = list.filter((m) => !exclude.some((t) => m.tags.includes(t)));
      for (const m of list) m.subscribed = (mods[app] || []).some((x) => x.id === m.id);
      return { mods: list, total: 340, cursor: page < 2 ? String(page + 1) : "" };
    },
    async ModsChange(app, sub, unsub) {
      try { link(app); } catch (e) { throw e.message; }
      const total = sub.length + unsub.length;
      ready = 0;
      let done = 0, backup = "";
      if (unsub.length) { backup = "Copia automática"; presets.push({ id: "a" + Date.now(), appid: app, game: (games.find((g) => g.appid === app) || {}).name, name: "Copia automática · ahora", author: "", from: "", tags: [], notes: "", mods: (mods[app] || []).filter((m) => m.subscribed).map((m) => ({ id: m.id, title: m.title })), created: Math.floor(Date.now() / 1000), updated: Math.floor(Date.now() / 1000), auto: true, source: "copia" }); }
      for (const [op, ids] of [["unsubscribe", unsub], ["subscribe", sub]]) for (const id of ids) {
        const m = (mods[app] || []).find((x) => x.id === id);
        emit("mods-progress", { appid: app, done, total, title: m ? m.title : "Mod " + id, op });
        await wait(160);
        if (op === "unsubscribe") { if (m) { mods[app] = mods[app].filter((x) => x !== m); } }
        else if (m) m.subscribed = true;
        else (mods[app] = mods[app] || []).push(mk(id, "Mod nuevo " + id, "alguien", 5e6, { appid: app, inst: false }));
        done++;
      }
      return { subscribed: sub.length, unsubscribed: unsub.length, failed: [], canceled: false, backup };
    },
    async ModNeeds(app, ids) {
      await wait(200);
      const seen = new Set(ids), out = [];
      for (let next = ids; next.length;) {
        const more = [];
        for (const id of next) for (const c of ((allMods().find((m) => m.id === id) || {}).children || (id === 4000000001 ? [2009463077, 5000000001] : []))) if (!seen.has(c)) { seen.add(c); more.push(c); out.push(allMods().find((m) => m.id === c) || mk(c, "Biblioteca común", "alguien", 2e6, { appid: app, sub: false, inst: false })); }
        next = more;
      }
      return copia(out);
    },
    async ModsReady(app, ids) { ready = Math.min(ids.length, ready + 1); return { total: ids.length, ready, waiting: ids.slice(ready) }; },
    async ModsChangeNoBackup(app, sub, unsub) { return { ...(await this.ModsChange(app, sub, unsub)), backup: "" }; },
    async ModsCancel() { },
    async WorkshopDisconnect() { return true; },
    async OpenModInSteam() { },
    async Presets() { return presets.map((p) => ({ ...p, mods: [...p.mods], tags: [...p.tags] })).sort((a, b) => b.updated - a.updated); },
    async SavePreset(p) { if (!p.name) throw "Ponle un nombre al preset"; const n = { ...p, updated: Math.floor(Date.now() / 1000) }; if (!n.id) { n.id = "p" + Date.now(); n.created = n.updated; presets.push(n); } else presets = presets.map((x) => x.id === n.id ? n : x); return n; },
    async RestorePreset(p) { presets = presets.filter((x) => x.id !== p.id); presets.push(p); },
    async PresetServerList(id) { const p = presets.find((x) => x.id === id); return { text: p.mods.map((m) => m.id).join(";"), missing: [] }; },
    async DeletePreset(id) { presets = presets.filter((p) => p.id !== id); },
    async PresetText(id, full) { const p = presets.find((x) => x.id === id); return `Preset de TurboGAMES: «${p.name}» · ${p.game} · ${p.mods.length} mods\n` + (full ? p.mods.map((m, i) => `${i + 1}. ${m.title} — https://steamcommunity.com/sharedfiles/filedetails/?id=${m.id}`).join("\n") + "\n" : "") + "TGP1:muestra"; },
    async ParsePreset(text) {
      await wait(300);
      const ids = [...new Set([...String(text).matchAll(/id=(\d{3,})|(?:^|[=;,\s])(\d{6,})(?=$|[;,\s])/gm)].map((m) => +(m[1] || m[2])))];
      if (!ids.length) throw "No he encontrado ningún mod en ese texto. Pega un preset de TurboGAMES, enlaces del Workshop o sus números.";
      const name = (String(text).match(/«([^»]+)»/) || [])[1] || "Preset de RimWorld";
      const from = (String(text).match(/^De:\s*(.+)$/m) || [])[1] || "";
      return { preset: { id: "", appid: 294100, game: "RimWorld", name, author: from, from: "", tags: [], notes: "", mods: ids.map((id) => ({ id, title: (allMods().find((m) => m.id === id) || {}).title || "" })), source: "pegado" }, missing: 0, others: 0, local: 0, warnings: ids.length > 2 ? ["1 mod ya no existe, es privado o no se ha podido comprobar."] : [], size: ids.length * 4e6 };
    },
    async ImportPresetFile() { return this.ParsePreset("Preset de TurboGAMES: «Desde archivo»\nhttps://steamcommunity.com/sharedfiles/filedetails/?id=2009463077\n818773962"); },
    async ExportPresetFile() { return true; },
  };
};
