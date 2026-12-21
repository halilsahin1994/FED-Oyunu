'use strict';
// Fed Oyunu 2.0 - Savunma Sanayii ve Para Politikası Simülasyonu, YZ denetçi (sunucu)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');
const QRCode = require('qrcode');
const M = require('./lib/model');
const A = require('./lib/audit');
const E = require('./lib/events');
const D = require('./lib/defense');
const W = require('./lib/world');
const B = require('./lib/bots');
const dns = require('dns');

const APP_DIR = __dirname;
const DATA_DIR = process.pkg ? path.dirname(process.execPath) : __dirname;
const SAVE_FILE = path.join(DATA_DIR, 'fed-oyunu-kayit.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'fed-oyunu-ayarlar.json');
// Bulut modu: oyun bir sunucuda (ör. Render) çalışır; link kalıcıdır, yöneticinin bilgisayarı açık olmak zorunda değildir
const CLOUD = process.env.RENDER === 'true' || process.env.FED_CLOUD === '1';
const FIXED_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '') || null;
let PORT = Number(process.env.PORT) || (CLOUD ? 10000 : 3000);
const VERSION = '4.0';
// Bulutta her oyun ayrı bir odada (iş parçacığında) çalışır; ana süreç yalnızca yönlendirir (lib/odalar.js)
const WT = require('worker_threads');
const ROOM = WT.isMainThread ? null : ((WT.workerData && WT.workerData.room) || null);
if (CLOUD && WT.isMainThread && process.env.FED_ROOMS !== '0') {
  const { STATIC: ST0 } = require('./lib/statik');
  require('./lib/odalar').master({ file: __filename, appDir: __dirname, port: PORT, version: VERSION, publicUrl: FIXED_URL,
    hostKey: process.env.FED_HOST_KEY ? String(process.env.FED_HOST_KEY).trim() : crypto.randomBytes(5).toString('hex'), STATIC: ST0 });
  return;
}
const IS_MAIN_ROOM = !ROOM || ROOM === 'm';
let statTimer = null;

const rid = (n = 16) => crypto.randomBytes(n).toString('hex');
// Oyuncu jetonu ve ekran anahtarı oda ön ekini taşır (bulutta yönlendirme için)
const newToken = () => (ROOM ? ROOM + '_' : '') + rid(16);
const now = () => Date.now();
const clamp = M.clamp, r2 = M.r2;

// ---------------- Ayarlar (bilgisayarda kalıcı) ----------------
let local = { apiKey: process.env.ANTHROPIC_API_KEY || '', rememberKey: false };
try { Object.assign(local, JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))); } catch (_) { /* yok */ }
function saveLocal() {
  if (!IS_MAIN_ROOM) return;
  try {
    const o = { rememberKey: local.rememberKey, apiKey: local.rememberKey ? local.apiKey : '' };
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(o, null, 2));
  } catch (e) { console.error('Ayar kaydedilemedi:', e.message); }
}


// ---------------- Oyun durumu ----------------
let S = null;
const runtime = { hostKey: rid(5), displayKey: (ROOM ? ROOM + '_' : '') + rid(4), publicUrl: FIXED_URL, lastHostSeen: 0, authFails: {}, tunnel: { status: 'kapalı', message: '' }, lanUrls: [], internet: null };

const DEFAULT_SETTINGS = {
  maxPlayers: 10, totalRounds: 10, roundSeconds: 120, autoClose: true, endWhenAllSubmitted: true, aiEnabled: true,
  modelRound: 'claude-haiku-5-5', modelFinal: 'claude-sonnet-5-5', autoPenalty: true,
  autoFlow: true, countdownSeconds: 5, resultsSeconds: 45, eventMode: 'yz', defense: true, dilemmas: true, narration: true, sfx: true,
  bots: false, botTotal: 10, botDifficulty: 'orta', deals: true, netMode: 'internet', lanPick: 0, music: true, autoBreaking: true, coach: true,
};

function newGame(prevSettings) {
  const countries = {};
  for (const c of M.COUNTRIES) countries[c.code] = { code: c.code, st: M.initialState(c), start: M.initialState(c), playerId: null, def: D.initDef() };
  const keep = Object.assign({}, prevSettings || {});
  delete keep.nextShock;
  S = {
    gameId: rid(6), pin: String(100000 + crypto.randomInt(900000)), seed: crypto.randomInt(1e9),
    version: 1, createdAt: now(),
    phase: 'lobby', round: 0, roundStartedAt: null, roundEndsAt: null, countdownEndsAt: null, autoNextAt: null, paused: false, pausedRemaining: null,
    settings: Object.assign({}, DEFAULT_SETTINGS, keep),
    countries, players: {}, decisions: {}, telemetry: {}, gaps: {}, events: {}, dilemmas: {}, questions: {}, pendingEvent: null, deals: [], botLockAt: {}, mode: 'cok', ongoing: [],
    rounds: [], final: null, processing: null, log: [],
  };
  bump();
}

function bump() { S.version++; scheduleSave(); }
let saveTimer = null;
function scheduleSave() {
  if (ROOM) reportStat();
  if (!IS_MAIN_ROOM) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(SAVE_FILE, JSON.stringify(S)); } catch (e) { console.error('Kayıt yazılamadı:', e.message); }
  }, 400);
}
function loadGame() {
  try {
    const o = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8'));
    if (o && o.gameId && o.countries && o.events) {
      S = o;
      S.settings = Object.assign({}, DEFAULT_SETTINGS, S.settings);
      for (const c of M.COUNTRIES) if (!S.countries[c.code].def) S.countries[c.code].def = D.initDef();
      S.dilemmas = S.dilemmas || {}; S.questions = S.questions || {}; S.deals = S.deals || []; S.botLockAt = S.botLockAt || {}; S.mode = S.mode || 'cok'; S.ongoing = S.ongoing || [];
      for (const c of M.COUNTRIES) S.countries[c.code].def.imports = S.countries[c.code].def.imports || [];
      if (S.phase === 'processing' || S.phase === 'countdown') { S.phase = 'decision'; S.roundEndsAt = now() + 30000; }
      if (S.phase === 'results' && S.settings.autoFlow) S.autoNextAt = now() + 20000;
      if (S.final && S.final.aiStatus === 'pending') S.final.aiStatus = 'error';
      S.version++;
      return true;
    }
  } catch (_) { /* yok */ }
  return false;
}
function aiActive() { return !!(S.settings.aiEnabled && local.apiKey && runtime.internet !== false); }
function logEvent(msg) { S.log.push({ t: now(), msg }); if (S.log.length > 200) S.log.shift(); }

const { STATIC, MIME } = require('./lib/statik');
const country = code => M.COUNTRY_MAP[code];
const activePlayers = () => Object.values(S.players).filter(p => !p.kicked);
const humans = () => activePlayers().filter(p => !p.bot);
const playerOf = code => { const id = S.countries[code].playerId; return id ? S.players[id] : null; };
const trn = (x, d = 1) => Number(x).toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: d });
const projName = (id, code) => (!D.PROJECT_MAP[id] ? id : code ? D.effProject(code, id).product : D.PROJECT_MAP[id].short);

function compactState(c, st) {
  return { pi: st.pi, piE: st.piE, y: st.y, g: st.g, u: st.u, i: st.i, rr: st.rr, dep: st.dep, fx: st.fx, res: r2(st.res),
    months: c.reserveCurrency ? null : r2(M.monthsCover(c, st.res)), cred: st.cred };
}
function hashSeed(...parts) {
  const h = crypto.createHash('sha256').update(parts.join('|')).digest();
  return h.readUInt32LE(0);
}

// ---------------- Senaryo yönetmeni ----------------
function directorPlayers() {
  return activePlayers().map(p => {
    const c = country(p.country), cs = S.countries[p.country];
    return { code: p.country, name: c.name, total: p.total || 0, reserveCurrency: c.reserveCurrency, months: c.reserveCurrency ? 99 : r2(M.monthsCover(c, cs.st.res)),
      gap: r2(cs.st.pi - c.target), g: cs.st.g, completed: cs.def.completed.length, active: cs.def.active.length,
      activeNames: cs.def.active.map(a => projName(a.id, p.country)).join(', '), completedNames: cs.def.completed.map(a => projName(a.id, p.country)).join(', ') };
  });
}
// Olay oluşturma: "milli atılım" olayına havuzdan sıradaki Türk ürününü yerleştirir
function mat(pick, extra) {
  const ev = E.materialize(pick, extra);
  if (ev.id === 'milli') {
    S.milliUsed = S.milliUsed || [];
    let k = E.MILLI.findIndex((x, i) => !S.milliUsed.includes(i));
    if (k < 0) { S.milliUsed = []; k = 0; }
    S.milliUsed.push(k);
    const m = E.MILLI[k];
    Object.assign(ev, { target: 'TR', title: `${m.maker} ${m.verb || 'üretti'}: ${m.product}`, desc: `${m.role} Yerli ve milli savunma sanayimizden bir gurur daha!`, milli: m });
  }
  return ev;
}
const prevEventIds = () => S.rounds.map(r => (r.events && r.events[0] ? r.events[0].id : 'none'));

// ---------------- Botlar ----------------
function worldInv(code) { const def = S.countries[code].def; return { inv: def.completed.map(x => x.id), imp: (def.imports || []).map(x => x.id) }; }
function freeCountries() { return M.COUNTRIES.map(c => c.code).filter(code => { const p = playerOf(code); return !p || p.kicked; }); }
function addBot(code) {
  const used = new Set(activePlayers().map(p => p.name));
  const nm = B.NAMES.find(x => !used.has('🤖 ' + x)) || ('Bot' + (activePlayers().length + 1));
  const k = activePlayers().filter(p => p.bot).length;
  const pl = { id: rid(6), token: newToken(), name: '🤖 ' + nm, country: code, joinedAt: now(), lastSeen: now(), total: 0, bot: { style: B.STYLE_ORDER[k % B.STYLE_ORDER.length], difficulty: S.settings.botDifficulty } };
  S.players[pl.id] = pl; S.countries[code].playerId = pl.id;
  return pl;
}
const BOT_ORDER = ['US', 'CN', 'DE', 'TR', 'JP', 'IN', 'UK', 'FR', 'BR', 'KR', 'IT', 'CA', 'MX', 'ZA'];
function fillBots() {
  if (!S.settings.bots || S.phase !== 'lobby') return 0;
  const target = clamp(Math.round(S.settings.botTotal) || 10, 2, M.COUNTRIES.length);
  const free = BOT_ORDER.filter(c => freeCountries().includes(c));
  let added = 0;
  while (activePlayers().length < target && free.length) { addBot(free.shift()); added++; }
  if (added) { logEvent(`${added} bot oyuna eklendi`); bump(); }
  return added;
}
function clearBots() {
  for (const p of activePlayers().filter(x => x.bot)) { delete S.players[p.id]; if (S.countries[p.country].playerId === p.id) S.countries[p.country].playerId = null; }
  bump();
}
function botDecisions(n) {
  S.botLockAt[n] = {};
  for (const p of activePlayers().filter(x => x.bot)) botDecideOne(p, n);
}
function botDecideOne(p, n) {
  S.botLockAt[n] = S.botLockAt[n] || {};
  const pc = S.mode === 'pc' || !humans().length;
  {
    const c = country(p.country), cs = S.countries[p.country];
    const rng = M.mulberry32(hashSeed(S.seed, 'bot', n, p.country));
    const others = activePlayers().filter(x => x.id !== p.id).map(x => Object.assign({ code: x.country, human: !x.bot }, worldInv(x.country)));
    const dealsIn = S.settings.deals ? S.deals.filter(d => d.round === n && d.to === p.country && d.status === 'bekliyor') : [];
    const pendingOut = S.deals.filter(d => d.from === p.country && d.status === 'bekliyor');
    const d = B.decide({ c, st: cs.st, def: S.settings.defense ? cs.def : null, round: n, totalRounds: S.settings.totalRounds, style: p.bot.style, difficulty: p.bot.difficulty || S.settings.botDifficulty,
      rng, dilemmaId: S.dilemmas[n] && S.dilemmas[n][p.id], dealsIn, others, pendingOut });
    if (!S.settings.deals) d.deal = null;
    S.decisions[n][p.id] = Object.assign(d, { locked: false, at: 0, bot: true });
    const delay = pc ? 1.2 + rng() * 4.5 : 6 + rng() * Math.max(8, Math.min(60, S.settings.roundSeconds * 0.5) - 6);
    S.botLockAt[n][p.id] = now() + delay * 1000;
  }
}
function lockBots(all) {
  const n = S.round; const plan = S.botLockAt[n] || {}; const t = now(); let ch = false;
  for (const [pid, at] of Object.entries(plan)) {
    const d = S.decisions[n] && S.decisions[n][pid];
    if (d && !d.locked && (all || t >= at)) { d.locked = true; d.at = r2((t - S.roundStartedAt) / 1000); ch = true; }
  }
  if (ch) bump();
}

async function prepareNextEvent(n) {
  if (n > S.settings.totalRounds) return;
  if (S.pendingEvent && S.pendingEvent.forRound === n && S.pendingEvent.source === 'yönetici') return;
  if (S.settings.eventMode === 'manuel') { S.pendingEvent = mat({ id: 'none', source: 'yönetici', reason: 'Manuel mod: yönetici seçmedi.' }, { forRound: n }); bump(); return; }
  const rng = M.mulberry32(hashSeed(S.seed, 'dir', n));
  const pl = directorPlayers();
  const pick = E.ruleDirector({ round: n, prevIds: prevEventIds(), players: pl, ongoing: S.ongoing }, rng);
  S.pendingEvent = mat(pick, { forRound: n });
  bump();
  if (S.settings.eventMode === 'yz' && aiActive() && n > 1 && pl.length) {
    try {
      const ai = await A.aiDirector({ apiKey: local.apiKey, model: S.settings.modelRound }, {
        round: n, totalRounds: S.settings.totalRounds, prev: S.rounds.map(r => `T${r.n}: ${r.events && r.events[0] ? r.events[0].title : '-'}`).concat(S.ongoing.map(o => `SÜREN DURUM: ${ONGOING_TXT[o.id] || o.id} (T${o.since}'den beri; ateşkes seçilene kadar sürer)`)),
        players: pl.map(p => ({ code: p.code, name: p.name, total: p.total, gap: p.gap, g: p.g, months: p.reserveCurrency ? null : p.months, active: p.activeNames, completed: p.completedNames })),
        catalog: E.EVENTS.filter(e => !e.internal && !(e.id === 'war_eu' && S.ongoing.some(o => o.id === 'war_eu')) && !(e.id === 'ceasefire_eu' && !S.ongoing.some(o => o.id === 'war_eu'))).map(e => ({ id: e.id, kind: e.kind, tone: e.tone, targetable: !!e.targetable, title: e.title })),
      });
      const base = E.EVENT_MAP[ai.id] && !E.EVENT_MAP[ai.id].internal ? E.EVENT_MAP[ai.id] : null;
      if (base && ((base.id === 'war_eu' && S.ongoing.some(o => o.id === 'war_eu')) || (base.id === 'ceasefire_eu' && !S.ongoing.some(o => o.id === 'war_eu')))) return;
      const last = prevEventIds().slice(-1)[0];
      if (base && base.id !== 'none' && base.id === last) { logEvent('YZ yönetmen bir önceki turun olayını tekrar seçti; çeşitlilik için kart destesi önerisi korundu.'); return; }
      if (base && S.pendingEvent && S.pendingEvent.forRound === n && S.pendingEvent.source !== 'yönetici') {
        const codes = pl.map(p => p.code);
        if (base.id === 'milli' && !codes.includes('TR')) return;
        const target = base.id === 'milli' ? 'TR' : base.targetable ? (codes.includes(ai.target) ? ai.target : (pick.target && codes.includes(pick.target) ? pick.target : codes[0])) : null;
        const title = ai.title && (!base.targetable || ai.title.includes(country(target).name)) ? ai.title : null;
        S.pendingEvent = mat({ id: base.id, target, title, desc: ai.desc || null, source: 'yz', reason: ai.reason }, { forRound: n });
        bump();
      }
    } catch (e) { logEvent('YZ yönetmen kullanılamadı, kart destesi seçildi: ' + e.message); }
  }
}

// ---------------- Tur akışı ----------------
function startRound(n) {
  S.round = n; S.phase = 'decision';
  S.paused = false; S.pausedRemaining = null; S.autoNextAt = null; S.countdownEndsAt = null;
  let ev = S.pendingEvent && S.pendingEvent.forRound === n ? S.pendingEvent : null;
  if (!ev) {
    const rng = M.mulberry32(hashSeed(S.seed, 'dir', n));
    ev = mat(S.settings.eventMode === 'manuel' ? { id: 'none', source: 'yönetici' } : E.ruleDirector({ round: n, prevIds: prevEventIds(), players: directorPlayers(), ongoing: S.ongoing }, rng), { forRound: n });
  }
  S.events[n] = [Object.assign({}, ev, { at: now(), key: rid(4), main: true })];
  // Süren durumlar (savaş): başlangıç/bitiş ve her tur hafif etkiyle devam
  if (ev.id === 'war_eu' && !S.ongoing.some(o => o.id === 'war_eu')) S.ongoing.push({ id: 'war_eu', since: n });
  if (ev.id === 'ceasefire_eu') S.ongoing = S.ongoing.filter(o => o.id !== 'war_eu');
  if (ev.id !== 'war_eu' && S.ongoing.some(o => o.id === 'war_eu')) S.events[n].push(mat({ id: 'war_ongoing', source: 'durum', reason: 'Savaş ateşkese kadar sürer.' }, { at: now(), key: rid(4), ongoing: true }));
  S.pendingEvent = null;
  S.roundStartedAt = now();
  S.roundEndsAt = S.roundStartedAt + S.settings.roundSeconds * 1000;
  S.decisions[n] = {}; S.telemetry[n] = S.telemetry[n] || {}; S.gaps[n] = {};
  S.dilemmas[n] = {};
  if (S.settings.defense && S.settings.dilemmas) {
    for (const p of activePlayers()) {
      const def = S.countries[p.country].def;
      p.usedDilemmas = p.usedDilemmas || [];
      const shadyNow = def.offer && def.offer.shady && def.offer.round === n;
      if (p.usedDilemmas.length >= 4 && !shadyNow) continue;
      const id = D.pickDilemma(def, p.usedDilemmas, M.mulberry32(hashSeed(S.seed, 'dl', n, p.id)), n, country(p.country));
      if (id) { S.dilemmas[n][p.id] = id; if (id !== 'sonkullanici') p.usedDilemmas.push(id); }
    }
  }
  botDecisions(n);
  // Otomatik son dakika: bazı turlarda süre ortasında ikinci bir olay kendiliğinden patlar
  { const r = M.mulberry32(hashSeed(S.seed, 'brk', n)); S.breakAt = S.settings.autoBreaking !== false && S.settings.eventMode !== 'manuel' && n >= 2 && r() < 0.4 ? S.roundStartedAt + S.settings.roundSeconds * (0.3 + 0.25 * r()) * 1000 : null; }
  logEvent(`Tur ${n} başladı: ${S.events[n][0].title}`);
  bump();
}

function autoBreak() {
  const n = S.round; const evs = S.events[n] || [];
  const rng = M.mulberry32(hashSeed(S.seed, 'brk2', n));
  const pl = directorPlayers();
  let pick = null;
  for (let t = 0; t < 4 && !pick; t++) {
    const c = E.ruleDirector({ round: n, prevIds: prevEventIds().concat(evs.map(e => e.id)), players: pl, ongoing: S.ongoing }, rng);
    if (c.id !== 'none' && !evs.some(e => e.id === c.id)) pick = c;
  }
  if (!pick) return;
  const ev = mat(Object.assign({}, pick, { source: 'deste', reason: 'Otomatik son dakika gelişmesi.' }), { at: now(), key: rid(4), injected: true, auto: true });
  evs.push(ev);
  if (ev.id === 'war_eu' && !S.ongoing.some(o => o.id === 'war_eu')) S.ongoing.push({ id: 'war_eu', since: n });
  if (ev.id === 'ceasefire_eu') S.ongoing = S.ongoing.filter(o => o.id !== 'war_eu');
  if (S.roundEndsAt) S.roundEndsAt = Math.max(S.roundEndsAt, now() + 30000);
  logEvent('Otomatik son dakika: ' + ev.title);
  bump();
}

function startCountdown(reason) {
  if (S.phase !== 'decision') return;
  S.phase = 'countdown';
  S.countdownEndsAt = now() + S.settings.countdownSeconds * 1000;
  S.countdownReason = reason;
  bump();
}

function closeRound() {
  if (S.phase !== 'decision' && S.phase !== 'countdown') return;
  S.phase = 'processing';
  S.processing = { startedAt: now(), message: aiActive() ? 'Yapay zekâ denetçi kararları inceliyor…' : 'Kararlar işleniyor…' };
  bump();
  processRound(S.round).catch(e => {
    console.error('Tur işlenemedi:', e);
    logEvent('Tur işleme hatası: ' + e.message);
    S.phase = 'results'; S.processing = null; bump();
  });
}

function pauseGame() {
  if (S.paused) return;
  S.paused = true;
  if (S.phase === 'decision' && S.roundEndsAt) { S.pausedRemaining = Math.max(0, S.roundEndsAt - now()); S.roundEndsAt = null; }
  if (S.phase === 'results') S.autoNextAt = null;
  logEvent('Oyun duraklatıldı'); bump();
}
function resumeGame() {
  if (!S.paused) return;
  S.paused = false;
  if (S.phase === 'decision') { S.roundEndsAt = now() + (S.pausedRemaining || 30000); S.pausedRemaining = null; }
  if (S.phase === 'results' && S.settings.autoFlow) S.autoNextAt = now() + 12000;
  logEvent('Oyun devam ediyor'); bump();
}
function injectEvent(b) {
  if (S.phase !== 'decision') return 'Son dakika olayı yalnızca karar süresinde patlatılabilir.';
  const base = E.EVENT_MAP[b.id];
  if (!base || base.id === 'none' || base.internal) return 'Geçerli bir olay seç.';
  if (base.id === 'war_eu' && S.ongoing.some(o => o.id === 'war_eu')) return 'Savaş zaten sürüyor.';
  if (base.id === 'ceasefire_eu' && !S.ongoing.some(o => o.id === 'war_eu')) return 'Süren bir savaş yok.';
  let target = null;
  if (base.onlyTR) target = 'TR';
  else if (base.targetable) { target = country(b.target) ? b.target : null; if (!target) return 'Bu olay için hedef ülke seç.'; }
  const title = String(b.title || '').trim().slice(0, 90) || null;
  const desc = String(b.desc || '').trim().slice(0, 300) || null;
  const ev = mat({ id: base.id, target, title, desc, source: 'yönetici' }, { at: now(), key: rid(4), injected: true });
  S.events[S.round].push(ev);
  if (base.id === 'war_eu') S.ongoing.push({ id: 'war_eu', since: S.round });
  if (base.id === 'ceasefire_eu') S.ongoing = S.ongoing.filter(o => o.id !== 'war_eu');
  if (S.roundEndsAt) S.roundEndsAt = Math.max(S.roundEndsAt, now() + 30000);
  logEvent('Son dakika olayı: ' + ev.title);
  bump();
  return null;
}

function summarizeTel(tel, gaps, text) {
  tel = tel || {};
  const hidden = (tel.hidden || []).filter(e => e.dur >= 2);
  const g = (gaps || []).filter(e => e.dur >= 6);
  const sum = a => a.reduce((s, e) => s + e.dur, 0);
  return {
    away: Math.round(Math.max(sum(hidden), sum(g))), exits: Math.max(hidden.length, g.length),
    pasteChars: (tel.pastes || []).reduce((s, p) => s + (p.len || 0), 0),
    copyChars: (tel.copies || []).reduce((s, p) => s + (p.len || 0), 0),
    typed: tel.typed || 0, len: (text || '').length, submitAt: tel.submitAt != null ? Math.round(tel.submitAt) : null,
  };
}

const ACTION_TXT = { yok: 'Değişiklik yok', baslat: 'Yeni proje başlat', hizlandir: 'Hızlandır', ertele: 'Ertele', iptal: 'İptal et' };

// Saf simülasyon çekirdeği: ekonomi + savunma (YZ'siz, deterministik). Hem gerçek tur işleme hem tekrar oynatma kullanır.
function simulateCore(x) {
  const { n, stOf, defOf, playerOfCode, decs, events, dilemmas, aiOn, detectedOf, defenseOn, seed } = x;
  const dealList = x.deals || [];
  const codes = M.COUNTRIES.map(c => c.code);
  const prevSt = {}, piE = {}, dec = {}, info = {}, effE = {}, defRes = {};
  for (const code of codes) {
    const c = country(code); const st = stOf(code);
    prevSt[code] = st; piE[code] = M.expectations(c, st);
    const p = playerOfCode(code);
    if (p) {
      const d = decs[p.id];
      if (d) {
        dec[code] = { i: d.i, rr: d.rr, fxi: d.fxDir === 'yok' ? 0 : (d.fxDir === 'al' ? -1 : 1) * (d.fxLevel / 100) * st.res, guide: d.guide || 0, qe: d.qe || 0, credit: d.credit || 0 };
        info[code] = { submitted: true, priority: d.priority, gerekce: d.gerekce || '', fxDir: d.fxDir, fxLevel: d.fxLevel, player: p, d };
      } else {
        dec[code] = { i: st.i, rr: st.rr, fxi: 0 };
        info[code] = { submitted: false, priority: null, gerekce: '', fxDir: 'yok', fxLevel: 0, player: p, d: {} };
      }
    } else {
      const t = M.taylor(c, st);
      dec[code] = { i: Math.round((0.5 * st.i + 0.5 * t) * 4) / 4, rr: st.rr, fxi: 0 };
      info[code] = { auto: true };
    }
  }
  // Tedarik zinciri: bu tur kritik alt sistemlere küresel talep
  const capAdj = {};
  for (const e of events) {
    if (e.id === 'chip') capAdj.elektronik = (capAdj.elektronik || 0) - 4;
    if (e.id === 'rawmat') { capAdj.celik = (capAdj.celik || 0) - 1; capAdj.motor = (capAdj.motor || 0) - 1; }
    if (e.id === 'peace' || e.id === 'ceasefire_eu') capAdj.muhimmat = (capAdj.muhimmat || 0) + 1;
    if (e.id === 'war_eu' || e.id === 'war_ongoing') capAdj.muhimmat = (capAdj.muhimmat || 0) - 1;
  }
  const entries = defenseOn ? codes.filter(code => !info[code].auto).map(code => ({ code, ids: D.projectedActive(defOf(code), (info[code].d && info[code].d.def) || { type: 'yok' }) })) : [];
  const supply = D.supplyMap(entries, capAdj, entries.length);
  // Oyuncular arası anlaşmalar: bu tur yanıtlanan teklifler (tur başı durumuna göre doğrulanır)
  const sales = {}, buys = {}, dealStatus = {}, boughtNow = new Set();
  for (const dl of dealList) {
    const seller = playerOfCode(dl.from), buyer = playerOfCode(dl.to);
    if (!defenseOn || !seller || !buyer) { dealStatus[dl.id] = 'gecersiz'; continue; }
    const rep = decs[buyer.id] && decs[buyer.id].dealReplies ? decs[buyer.id].dealReplies[dl.id] : null;
    const sd = defOf(dl.from), bd = defOf(dl.to);
    const valid = sd.completed.some(a => a.id === dl.project) && !bd.completed.some(a => a.id === dl.project) && !(bd.imports || []).some(a => a.id === dl.project);
    if (!valid) { dealStatus[dl.id] = 'gecersiz'; continue; }
    if (rep !== 'kabul') { dealStatus[dl.id] = rep === 'ret' ? 'ret' : 'cevapsiz'; continue; }
    if (boughtNow.has(dl.to + ':' + dl.project)) { dealStatus[dl.id] = 'gecersiz'; continue; }
    boughtNow.add(dl.to + ':' + dl.project);
    dealStatus[dl.id] = 'kabul';
    const sc = country(dl.from), bc = country(dl.to);
    (sales[dl.from] = sales[dl.from] || []).push({ id: dl.id, to: dl.to, toName: bc.name, toFlag: bc.flag, project: dl.project, amount: dl.amount });
    (buys[dl.to] = buys[dl.to] || []).push({ id: dl.id, from: dl.from, fromName: sc.name, fromFlag: sc.flag, project: dl.project, product: D.effProject(dl.from, dl.project).product, amount: dl.amount });
  }
  // Savunma ve olay etkileri (dışsal)
  for (const code of codes) {
    const c = country(code); const def = defOf(code);
    const comb = E.combinedEffect(events, c, def);
    effE[code] = comb.m;
    if (!info[code].auto && defenseOn) {
      const p = info[code].player; const d = info[code].d || {};
      const dlId = dilemmas && dilemmas[p.id];
      defRes[code] = D.applyDefense({ c, def, round: n, rng: M.mulberry32(hashSeed(seed, 'def', n, code)), hooks: comb.hk, supply, st: prevSt[code],
        action: d.def || { type: 'yok' }, offerDecision: d.offer, dilemma: dlId ? { id: dlId, choice: d.dilemma } : null, aiDetect: aiOn, priorDetected: detectedOf(p.id),
        p2pSales: sales[code] || [], p2pBuys: buys[code] || [] });
    }
  }
  const tot = { rr: 0, pe: 0, y: 0 };
  for (const code of codes) { const w = country(code).w; tot.rr += w * (dec[code].i - piE[code]); tot.pe += w * piE[code]; tot.y += w * prevSt[code].y; }
  const results = {};
  for (const code of codes) {
    const c = country(code); const st = prevSt[code]; const w = c.w;
    const world = { realRate: (tot.rr - w * (dec[code].i - piE[code])) / (1 - w), piE: (tot.pe - w * piE[code]) / (1 - w), yPrev: (tot.y - w * st.y) / (1 - w) };
    const rng = M.mulberry32(hashSeed(seed, n, code));
    const noise = { pi: M.gauss(rng), y: M.gauss(rng), dep: M.gauss(rng) };
    const effD = defRes[code] ? defRes[code].effD : null;
    const { next, meta } = M.step(c, st, dec[code], world, effE[code], noise, effD);
    const iT = M.taylor(c, st);
    const bench = M.step(c, st, { i: iT, rr: st.rr, fxi: 0 }, world, effE[code], noise, effD);
    const L = M.loss(c, st, next, dec[code]);
    const Lb = M.loss(c, st, bench.next, { i: iT });
    const contrib = meta.contrib; delete meta.contrib;
    results[code] = { code, auto: !!info[code].auto, prev: compactState(c, st), nextRaw: next, meta, contrib, taylor: iT, L: r2(L), Lb: r2(Lb),
      dec: { i: dec[code].i, rr: dec[code].rr, fxi: r2(dec[code].fxi), fxDir: info[code].fxDir || 'yok', fxLevel: info[code].fxLevel || 0, guide: dec[code].guide || 0, qe: dec[code].qe || 0, credit: dec[code].credit || 0 } };
  }
  return { codes, prevSt, dec, info, defRes, results, supply, dealStatus };
}

async function processRound(n) {
  const events = S.events[n] || [];
  const decs = S.decisions[n] || {};
  // Danışmanın bu turdaki önerisi (sonuç ekranında karşılaştırma için), oyuncu durumları güncellenmeden önce
  const coachOf = {};
  if (S.settings.coach !== false) for (const p of humans()) {
    const d = decs[p.id]; if (!d) continue;
    try { const x = previewCtx(p, d); const a = advise(x, d); coachOf[p.country] = { best: a.best, free: a.free, lo: a.lo, hi: a.hi, iT: a.iT, tools: a.tools, i: d.i }; } catch (_) { /* yok */ }
  }
  const aiOn = aiActive();
  const core = simulateCore({ n, stOf: c => S.countries[c].st, defOf: c => S.countries[c].def, deals: S.deals.filter(d => d.round === n && d.status === 'bekliyor'),
    playerOfCode: c => { const p = playerOf(c); return p && !p.kicked ? p : null; }, decs, events, dilemmas: S.dilemmas[n] || {}, aiOn,
    detectedOf: pid => (S.players[pid].detectedCount || 0), defenseOn: S.settings.defense, seed: S.seed });
  const { codes, prevSt, dec, info, defRes, results, supply, dealStatus } = core;
  for (const [id, st] of Object.entries(dealStatus || {})) { const dl = S.deals.find(x => x.id === id); if (dl) { dl.status = st; dl.resolvedRound = n; } }
  for (const code of codes) {
    const dr = defRes[code] && defRes[code].dilemmaResult;
    if (dr) { const p = info[code].player; p.dilemmaLog = p.dilemmaLog || []; p.dilemmaLog.push(Object.assign({ round: n }, dr)); if (dr.detected) p.detectedCount = (p.detectedCount || 0) + 1; }
  }
  // Denetim (yalnız oyuncular)
  const playerCodes = codes.filter(code => !info[code].auto);
  const devices = {}, ips = {};
  for (const p of activePlayers()) {
    if (p.deviceId) (devices[p.deviceId] = devices[p.deviceId] || []).push(p);
    if (p.ip) (ips[p.ip] = ips[p.ip] || []).push(p);
  }
  const texts = [];
  for (const code of playerCodes) {
    const c = country(code); const R = results[code]; const inf = info[code]; const p = inf.player;
    R.playerId = p.id; R.playerName = p.name; R.submitted = inf.submitted; R.priority = inf.priority; R.gerekce = inf.gerekce; R.bot = !!p.bot;
    const pol = A.policyControls(c, prevSt[code], dec[code], R.nextRaw, R.meta, R.taylor, inf);
    const tel = (S.telemetry[n] || {})[p.id] || {};
    const gaps = (S.gaps[n] || {})[p.id] || [];
    const sharedDevice = p.deviceId && devices[p.deviceId].length > 1 ? devices[p.deviceId].filter(x => x.id !== p.id).map(x => x.name).join(', ') : null;
    let sharedIp = p.ip && ips[p.ip].length > 1 ? ips[p.ip].filter(x => x.id !== p.id).map(x => x.name).join(', ') : null;
    if (sharedIp && p.ipFlagged === sharedIp) sharedIp = null; else if (sharedIp) p.ipFlagged = sharedIp;
    const integ = p.bot ? [] : inf.submitted || (tel.hidden && tel.hidden.length) ? A.integrityControls(tel, gaps, inf.gerekce, { sharedDevice, sharedIp }) : [];
    const dr = defRes[code];
    R.findings = pol.concat(integ, dr ? dr.findings : []);
    R.tel = summarizeTel(tel, gaps, inf.gerekce);
    const cs = S.countries[code];
    R.cap = cs.def.capacity;
    if (dr) {
      const act = (inf.d && inf.d.def) || { type: 'yok' };
      R.def = { action: { type: act.type, project: act.project || null, projects: act.projects || null, label: (ACTION_TXT[act.type] || act.type) + (act.projects && act.projects.length > 1 ? ' (' + act.projects.length + ' proje)' : '') }, logs: dr.logs, spend: dr.spend, exportRevenue: dr.exportRevenue,
        effD: dr.effD, highlights: dr.highlights, dilemma: dr.dilemmaResult, govAdjust: dr.govAdjust, fraudDetected: dr.fraudDetected,
        state: D.defPublic(c, cs.def) };
    }
    if (!p.bot && inf.gerekce && inf.gerekce.trim().length >= 20) texts.push({ code, name: p.name, text: inf.gerekce });
  }
  const sim = A.similarityFlags(texts);
  for (const code of Object.keys(sim)) results[code].findings.push(...sim[code]);
  for (const code of playerCodes) results[code].comm = A.heuristicComm(results[code].gerekce, results[code].findings);

  // Öne çıkanlar (sinevizyon vitrini)
  const highlights = [];
  for (const code of playerCodes) {
    const R = results[code]; if (!R.def) continue;
    for (const hl of R.def.highlights) highlights.push(Object.assign({ code, country: country(code).name, flag: country(code).flag, player: R.playerName, projectName: hl.project ? (hl.product || D.PROJECT_MAP[hl.project].name) : null, projectIcon: hl.project ? D.PROJECT_MAP[hl.project].icon : null }, hl,
      hl.type === 'complete' ? { contrib: R.contrib } : {}));
  }

  // Yapay zekâ denetçi + spiker (paralel)
  let news = null, aiError = null, aiUsed = false, narration = null;
  const evTitles = events.map(e => e.title);
  const aiCodes = playerCodes.filter(code => !info[code].player.bot);
  if (aiOn && playerCodes.length) {
    const payload = {
      round: n, totalRounds: S.settings.totalRounds, shock: { title: evTitles.join(' + '), desc: events.map(e => e.desc).join(' ') },
      items: aiCodes.map(code => {
        const c = country(code); const R = results[code]; const nx = compactState(c, R.nextRaw);
        return { code, name: c.name, bank: c.bank, scenario: c.scenario, target: c.target, prev: R.prev, dec: R.dec, priority: R.priority ? M.PRIORITIES[R.priority].label : null,
          submitted: R.submitted, taylor: R.taylor, next: nx, gerekce: R.gerekce,
          defense: R.def ? `eylem: ${R.def.action.label}${R.def.action.project ? ' (' + projName(R.def.action.project) + ')' : ''}; gelişmeler: ${R.def.logs.map(l => l.text).join(' ') || 'yok'}` : 'modül kapalı',
          telemetry: `uygulamadan ayrılma ${R.tel.away} sn (${R.tel.exits} kez), yapıştırılan ${R.tel.pasteChars} karakter, kopyalanan ${R.tel.copyChars} karakter, klavyeyle yazılan ${R.tel.typed} karakter, gerekçe uzunluğu ${R.tel.len}, gönderim ${R.tel.submitAt != null ? R.tel.submitAt + '. saniye' : '-'}`,
          rules: R.findings.map(f => `[${f.risk}] ${f.baslik}`) };
      }),
    };
    const nPayload = narrationPayload(n, events, results, playerCodes, highlights);
    const [audit, narr] = await Promise.allSettled([
      aiCodes.length ? A.aiRoundAudit({ apiKey: local.apiKey, model: S.settings.modelRound }, payload) : Promise.reject(new Error('Denetlenecek canlı oyuncu yok')),
      S.settings.narration ? A.aiNarration({ apiKey: local.apiKey, model: S.settings.modelRound }, nPayload) : Promise.resolve(null),
    ]);
    if (narr.status === 'fulfilled' && narr.value) narration = narr.value;
    if (audit.status === 'fulfilled') {
      const ai = audit.value;
      news = ai.news; aiUsed = true;
      for (const code of aiCodes) {
        const x = ai.countries[code]; if (!x) continue;
        const R = results[code];
        R.comm = R.submitted ? x.comm : 0;
        R.ai = { summary: x.summary, opinion: x.opinion, aiStyle: x.aiStyle };
        R.findings.push(...x.extra);
        if (x.aiStyle && x.aiStyle.level !== 'Düşük' && R.gerekce && R.gerekce.length >= 40) {
          R.findings.push({ kod: 'B7', baslik: 'Gerekçede yapay zekâ üslubu göstergesi', risk: x.aiStyle.level === 'Yüksek' ? 'Orta' : 'Düşük',
            aciklama: x.aiStyle.why || 'Metin üslubu yapay zekâ üretimine benziyor.', oneri: 'Bu bir göstergedir, kanıt değildir; telemetri bulgularıyla birlikte değerlendirilmeli.', tur: 'bütünlük', otomatikCeza: false });
        }
      }
    } else if (aiCodes.length) { aiError = audit.reason && audit.reason.message; console.error('YZ denetim hatası:', aiError); }
  }
  if (!news) news = templateNews(events, results, playerCodes);

  // Puanlar ve güvenilirlik
  for (const code of codes) {
    const c = country(code); const R = results[code];
    const ec = M.econScores(R.L, R.Lb, c);
    if (!R.auto) {
      R.findings.sort((a, b) => A.RISK_ORDER[b.risk] - A.RISK_ORDER[a.risk]);
      let gov = A.governanceScore(R.findings, R.comm, S.settings.autoPenalty);
      if (R.def) gov = r2(clamp(gov + R.def.govAdjust, 0, 100));
      R.scores = { stability: ec.stability, benchmark: ec.benchmark, governance: gov, comm: R.comm, total: Math.round(0.3 * ec.stability + 0.4 * ec.benchmark + 0.3 * gov) };
      if (coachOf[code]) R.coach = coachOf[code];
      R.opinion = (R.ai && R.ai.opinion) || A.opinionFrom(R.findings);
      if (R.def && R.def.fraudDetected) R.opinion = 'Olumsuz';
    }
    const highPolicy = R.auto ? 0 : R.findings.filter(f => f.tur === 'politika' && f.risk === 'Yüksek').length;
    R.nextRaw.cred = M.updateCredibility(c, prevSt[code], R.nextRaw, dec[code], { highPolicyFindings: highPolicy, commQuality: R.auto ? 5 : R.comm, fraudDetected: !!(R.def && R.def.fraudDetected) });
    R.next = compactState(c, R.nextRaw);
    S.countries[code].st = R.nextRaw;
    delete R.nextRaw;
  }
  const prevTotals = {};
  for (const code of playerCodes) {
    const p = S.players[results[code].playerId];
    prevTotals[code] = p.total || 0;
    p.total = (p.total || 0) + results[code].scores.total;
  }
  if (!narration) narration = templateNarration(n, events, results, playerCodes, highlights);
  // Yeni oyuncular arası anlaşma teklifleri (gelecek tur yanıtlanır)
  if (S.settings.defense && S.settings.deals && n < S.settings.totalRounds) {
    for (const code of playerCodes) {
      const p = info[code].player; const d = decs[p.id];
      if (!d || !d.deal) continue;
      const to = d.deal.to, proj = d.deal.project, bp = playerOf(to);
      if (!bp || bp.kicked || to === code || !D.PROJECT_MAP[proj]) continue;
      const sd = S.countries[code].def, bd = S.countries[to].def;
      if (!sd.completed.some(a => a.id === proj) || bd.completed.some(a => a.id === proj) || (bd.imports || []).some(a => a.id === proj)) continue;
      if (S.deals.some(x => x.status === 'bekliyor' && x.from === code && x.to === to && x.project === proj)) continue;
      S.deals.push({ id: rid(4), offeredRound: n, round: n + 1, from: code, to, project: proj, product: D.effProject(code, proj).product, amount: D.dealPrice(country(code), country(to), proj), status: 'bekliyor', resolvedRound: null });
    }
  }
  const audit = auditSummary(results, playerCodes);
  const beats = buildBeats(n, events, results, playerCodes, highlights, prevTotals, audit);
  const beatsDur = beats.reduce((t, b) => t + b.dur, 0);
  S.rounds.push({ n, events: events.map(e => publicEvent(e, true)), shock: events[0], news, narration, highlights, prevTotals, beats, beatsDur: r2(beatsDur), audit, aiUsed, aiError, aiOn, defenseOn: S.settings.defense, supply, results, processedAt: now() });
  createQuestions(n, results, playerCodes.filter(code => !info[code].player.bot));
  S.phase = 'results'; S.processing = null;
  S.autoNextAt = S.settings.autoFlow && !S.paused && S.mode !== 'pc' ? now() + Math.max(S.settings.resultsSeconds, beatsDur + 15) * 1000 : null;
  logEvent(`Tur ${n} işlendi${aiUsed ? ' (YZ denetçi)' : ''}${aiError ? ' - YZ hatası: ' + aiError : ''}`);
  bump();
  if (n < S.settings.totalRounds) prepareNextEvent(n + 1);
}

function narrationPayload(n, events, results, playerCodes, highlights) {
  const arr = playerCodes.map(code => ({ code, c: country(code), R: results[code], p: S.players[results[code].playerId] }));
  const order = arr.slice().sort((a, b) => ((b.p.total || 0) + b.R.scores_tmp) - ((a.p.total || 0) + a.R.scores_tmp));
  void order;
  const ranked = arr.slice().sort((a, b) => (b.p.total || 0) - (a.p.total || 0));
  return {
    round: n, totalRounds: S.settings.totalRounds, events: events.map(e => e.title),
    items: ranked.map((x, k) => ({ rank: k + 1, name: x.c.name, player: x.p.name, score: '?', total: x.p.total || 0, piFrom: x.R.prev.pi, piTo: x.R.nextRaw ? x.R.nextRaw.pi : x.R.next.pi, target: x.c.target, g: x.R.nextRaw ? x.R.nextRaw.g : x.R.next.g,
      highlights: (x.R.def ? x.R.def.highlights : []).map(h => h.type === 'complete' ? (h.doneText || h.product + ' envantere girdi') : h.type === 'export' ? trn(h.amount) + ' milyar dolar ihracat' : h.type === 'detected' ? 'denetçi usulsüzlük tespit etti' : h.type === 'delay' ? 'proje gecikti' : '').filter(Boolean).join(', ') })),
    notes: highlights.map(h => `${h.country}: ${h.type === 'complete' ? (h.doneText || h.projectName + ' envantere girdi') : h.type === 'export' ? trn(h.amount) + ' milyar dolarlık ihracat, alıcı ' + h.buyer : h.type === 'detected' ? 'suistimal tespit edildi' : 'proje gecikmesi'}`),
  };
}

function templateNews(events, results, playerCodes) {
  const arr = playerCodes.map(code => ({ code, c: country(code), R: results[code] }));
  const ev = events[0] || { id: 'none', title: '' };
  if (!arr.length) return ev.title + '.';
  const hike = arr.filter(x => x.R.dec.i > x.R.prev.i + 0.1).map(x => x.c.name);
  const cut = arr.filter(x => x.R.dec.i < x.R.prev.i - 0.1).map(x => x.c.name);
  const weak = arr.slice().sort((a, b) => b.R.nextRaw.dep - a.R.nextRaw.dep)[0];
  let t = ev.id === 'none' ? 'Sakin geçen çeyrekte ' : `“${ev.title}” gelişmesinin damga vurduğu çeyrekte `;
  t += hike.length ? `${hike.join(', ')} faiz artırdı` : 'faiz artıran olmadı';
  t += cut.length ? `; ${cut.join(', ')} ise faiz indirdi. ` : '. ';
  if (weak && weak.R.nextRaw.dep > 2) t += `${weak.c.name} para birimi %${trn(weak.R.nextRaw.dep, 1)} değer kaybetti.`;
  return t;
}

function templateNarration(n, events, results, playerCodes, highlights) {
  const arr = playerCodes.map(code => ({ c: country(code), R: results[code], p: S.players[results[code].playerId] }));
  if (!arr.length) return `Tur ${n} tamamlandı.`;
  const parts = [`Tur ${n} tamamlandı.`];
  const ev = events[0];
  if (ev && ev.id !== 'none') parts.push(`Bu çeyreğin gündemi: ${ev.title}.`);
  const byTotal = arr.slice().sort((a, b) => (b.p.total || 0) - (a.p.total || 0));
  parts.push(`Zirvede ${byTotal[0].c.name} var, toplam ${byTotal[0].p.total} puan.`);
  const best = arr.slice().sort((a, b) => b.R.scores.total - a.R.scores.total)[0];
  if (best !== byTotal[0]) parts.push(`Turun en iyisi ${best.c.name}, ${best.R.scores.total} puan topladı.`);
  for (const h of highlights.filter(x => x.type === 'complete').slice(0, 2)) parts.push(h.code === 'TR' ? `Türkiye'den yerli ve milli bir gurur: ${D.effProject('TR', h.project).product} envantere girdi!` : `${h.country}, ${D.effProject(h.code, h.project).product} üretti.`);
  for (const h of highlights.filter(x => x.type === 'export').slice(0, 2)) parts.push(`${h.country}, ${h.buyer} ile ${trn(h.amount)} milyar dolarlık ihracat anlaşması imzaladı.`);
  for (const h of highlights.filter(x => x.type === 'detected').slice(0, 2)) parts.push(`Dikkat! Denetçi ${h.country} tarafında usulsüzlük yakaladı: ${h.short || 'gizli teklif'}.`);
  const dis = arr.map(x => ({ x, d: x.R.prev.pi - x.R.next.pi })).sort((a, b) => b.d - a.d)[0];
  if (dis && dis.d > 0.5) parts.push(`${dis.x.c.name} enflasyonu ${trn(dis.d)} puan düşürdü.`);
  parts.push(n < S.settings.totalRounds ? 'Sıradaki tur birazdan başlıyor.' : 'Ve son tur da tamamlandı! Sonuçlar birazdan açıklanacak.');
  return parts.join(' ');
}

// ---------------- Danışman: öneri, etki önizlemesi ve denetçi ön uyarısı ----------------
// Oyuncunun taslak kararını modelde bir çeyrek ileri sarar (gürültü yok, bu çeyreğin olayları dahil, diğer ülkeler faizini korur).
// Gizli teklif ve savunma gecikmesi gibi şans unsurları önizlemeye katılmaz; sonuç "tahmini"dir.
const ZERO_NOISE = { pi: 0, y: 0, dep: 0 };
function draftDec(st, b) {
  const i = num(b.i, -1, 100, 0.25); const rr = num(b.rr, 0, 40, 0.5);
  const fxDir = ['sat', 'al'].includes(b.fxDir) ? b.fxDir : 'yok';
  const fxLevel = [5, 10, 20].includes(Number(b.fxLevel)) ? Number(b.fxLevel) : 0;
  return { i: i == null ? st.i : i, rr: rr == null ? st.rr : rr, fxi: fxDir === 'yok' || !fxLevel ? 0 : (fxDir === 'al' ? -1 : 1) * (fxLevel / 100) * st.res,
    guide: [-1, 0, 1].includes(Number(b.guide)) ? Number(b.guide) : 0, qe: [-2, -1, 0, 1, 2].includes(Number(b.qe)) ? Number(b.qe) : 0, credit: [-1, 0, 1].includes(Number(b.credit)) ? Number(b.credit) : 0, fxDir, fxLevel };
}
function previewCtx(p, b) {
  const n = S.round, code = p.country, c = country(code), cs = S.countries[code], st = cs.st;
  let rr = 0, pe = 0, y = 0;
  for (const c2 of M.COUNTRIES) { if (c2.code === code) continue; const s2 = S.countries[c2.code].st; const e2 = M.expectations(c2, s2); rr += c2.w * (s2.i - e2); pe += c2.w * e2; y += c2.w * s2.y; }
  const w = 1 - c.w;
  const world = { realRate: rr / w, piE: pe / w, yPrev: y / w };
  const comb = E.combinedEffect(S.events[n] || [], c, cs.def);
  let effD = null, defLogs = [];
  if (S.settings.defense) {
    const def = JSON.parse(JSON.stringify(cs.def));
    const act = b.def && typeof b.def === 'object' ? b.def : { type: 'yok' };
    const supply = D.supplyMap([{ code, ids: D.projectedActive(def, act) }], {}, Math.max(3, activePlayers().length));
    const r = D.applyDefense({ c, def, round: n, rng: M.mulberry32(hashSeed(S.seed, 'onizleme', n, code)), hooks: comb.hk, supply, st, action: act,
      offerDecision: ['kabul', 'ret'].includes(b.offer) ? b.offer : null, dilemma: null, aiDetect: false, priorDetected: 0, p2pSales: [], p2pBuys: [] });
    effD = r.effD; defLogs = r.logs || [];
  }
  return { c, st, world, comb, effD, defLogs, iT: M.taylor(c, st) };
}
function evalDec(x, dec) { const o = M.step(x.c, x.st, dec, x.world, x.comb.m, ZERO_NOISE, x.effD); return { next: o.next, meta: o.meta, L: M.loss(x.c, x.st, o.next, dec) }; }
function benchOf(x) { return evalDec(x, { i: x.iT, rr: x.st.rr, fxi: 0 }); }
const policyFlags = (x, dec, ev, b) => A.policyControls(x.c, x.st, dec, ev.next, ev.meta, x.iT, { submitted: true, gerekce: b.gerekce || 'taslak gerekçe', priority: b.priority || 'enflasyon', fxDir: dec.fxDir, fxLevel: dec.fxLevel, d: {} })
  .filter(f => f.risk !== 'Düşük' && !/^D/.test(f.kod));
// Önerilen faiz ve araç ayarı: modelde beklenen kaybı en aza indiren, denetim bulgusu doğurmayan seçim.
// Varsayım: oyuncu kararına uygun bir gerekçe yazacak. Faiz bir turda en fazla stepCap kadar değişir (kademeli politika).
// Bulgusuz seçenek yoksa en az bulgu doğuran seçenek önerilir; gerekirse öncelik de önerilir (ör. faiz indirirken "Enflasyonla mücadele" tutarsız olur).
const PRIO_ORDER = ['enflasyon', 'buyume', 'finansal', 'kur'];
// İleriye bakan amaç: bu çeyreğin kaybı + faiz ve araçlar aynı kalırsa sonraki iki çeyreğin kaybı (olaysız varsayım).
// Para politikası gecikmeli çalıştığı için yalnızca bu çeyreğe bakmak faizi gereğinden fazla oynatır.
const NEUTRAL_M = { dPi: 0, dY: 0, dRisk: 0, dDep: 0, dRes: 0 };
function lookLoss(x, dec, ev) {
  let L = ev.L, prev = ev.next;
  const hold = Object.assign({}, dec, { fxi: 0, fxDir: 'yok', fxLevel: 0 });
  for (const wgt of [0.8, 0.6]) {
    const o = M.step(x.c, prev, hold, x.world, NEUTRAL_M, ZERO_NOISE, null);
    L += wgt * M.loss(x.c, prev, o.next, hold); prev = o.next;
  }
  return L;
}
function advise(x, b) {
  const base = draftDec(x.st, b);
  const Lb = benchOf(x).L;
  const i0 = x.st.i, stepCap = Math.max(1.5, 0.125 * Math.abs(i0));
  const gb = Object.assign({}, b, { gerekce: String(b.gerekce || '').trim().length >= 15 ? b.gerekce : 'Danışman varsayımı: kararın gerekçesi yazılacak.' });
  const defPr = b.priority || (x.st.pi - x.c.target > 1 ? 'enflasyon' : x.st.y < -1 ? 'buyume' : 'enflasyon');
  const weight = fl => fl.reduce((t, f) => t + (f.risk === 'Yüksek' ? 3 : 1), 0);
  const better = (a, c) => !c || a.w < c.w || (a.w === c.w && a.L < c.L - 1e-9);
  const scan = (tools, pr) => {
    const bb = Object.assign({}, gb, { priority: pr });
    const span = Math.max(5, Math.abs(x.iT) * 0.3);
    const lo = Math.max(-0.5, Math.floor((Math.min(x.iT - span, i0 - stepCap)) * 4) / 4), hi = Math.min(100, Math.max(x.iT + span, i0 + stepCap));
    let free = null, near = null; const ok = [];
    for (let i = lo; i <= hi + 1e-9; i += 0.25) {
      const dec = Object.assign({}, base, tools, { i: r2(i) }); const ev = evalDec(x, dec);
      const c = { i: r2(i), L: lookLoss(x, dec, ev), w: weight(policyFlags(x, dec, ev, bb)) };
      if (c.w === 0 && (!free || c.L < free.L)) free = c;
      if (Math.abs(i - i0) <= stepCap + 1e-9 && better(c, near)) near = c;
      if (c.w === 0 && ev.L <= Lb + 1e-9) ok.push(c.i);
    }
    return { free, near, ok };
  };
  const zero = { guide: 0, qe: 0, credit: 0 };
  // Öncelik: tüm öncelikler denenir; oyuncunun seçtiği öncelik belirgin biçimde kötü değilse korunur (gereksiz uyarı yapılmaz)
  let pr = defPr, s1 = scan(zero, pr);
  const own = s1.near;
  for (const p2 of PRIO_ORDER) {
    if (p2 === defPr) continue;
    const t = scan(zero, p2);
    if (!t.near) continue;
    const clearlyBetter = !own || t.near.w < own.w || (t.near.w === own.w && t.near.L < own.L * 0.97 - 0.05);
    if (clearlyBetter && better(t.near, s1.near)) { s1 = t; pr = p2; }
  }
  const bb = Object.assign({}, gb, { priority: pr });
  const i1 = (s1.near || { i: i0 }).i;
  let bestTools = zero, bestC = null;
  for (const g of [-1, 0, 1]) for (const q of [-1, 0, 1]) for (const cr of [-1, 0, 1]) {
    const t = { guide: g, qe: q, credit: cr }; const dec = Object.assign({}, base, t, { i: i1 }); const ev = evalDec(x, dec);
    // Gereksiz araç kullanımı ve birbirine ters yönde araçlar (ör. tahvil satıp krediyi gevşetmek) cezalandırılır: tutarlı bir duruş önerilir
    const dI1 = i1 - i0, dirs = [Math.abs(dI1) >= 0.25 ? Math.sign(dI1) : 0, g, -q, cr].filter(v => v !== 0), mixed = dirs.some(v => v > 0) && dirs.some(v => v < 0);
    const c = { w: weight(policyFlags(x, dec, ev, bb)), L: lookLoss(x, dec, ev) + 0.05 * (Math.abs(g) + Math.abs(q) + Math.abs(cr)) + (mixed ? 0.5 : 0) };
    if (better(c, bestC)) { bestC = c; bestTools = t; }
  }
  const s2 = scan(bestTools, pr);
  const near = s2.near || s1.near || { i: i0, w: 0 };
  const free = s2.free || s1.free || near;
  // Uygun aralık: en iyi değeri içeren ve ölçütten kötü olmayan, bulgusuz ardışık faizler
  const ok = s2.ok.length ? s2.ok : s1.ok;
  let lo = free.i, hi = free.i;
  while (ok.includes(r2(lo - 0.25))) lo = r2(lo - 0.25);
  while (ok.includes(r2(hi + 0.25))) hi = r2(hi + 0.25);
  return { best: near.i, free: free.i, gradual: Math.abs(near.i - free.i) >= 1, lo, hi, iT: x.iT, tools: bestTools, stepCap: r2(stepCap),
    priority: pr, priorityChanged: !!b.priority && pr !== b.priority, flagged: near.w > 0 };
}
const GUIDE_TXT = { '-1': 'Gevşek', 0: 'Nötr', 1: 'Sıkı' }, CREDIT_TXT = { '-1': 'Gevşek', 0: 'Normal', 1: 'Sıkı' };
const QE_TXT = { '-2': 'Güçlü tahvil satışı', '-1': 'Tahvil satışı', 0: 'Değişiklik yok', 1: 'Tahvil alımı', 2: 'Güçlü tahvil alımı' };
function coachTips(p, x, adv, b) {
  const c = x.c, st = x.st, gap = r2(st.pi - c.target), months = M.monthsCover(c, st.res), tips = [];
  const fp = v => '%' + String(r2(v)).replace('.', ',');
  tips.push({ k: 'durum', t: `Enflasyon ${fp(st.pi)}, hedef ${fp(c.target)}: ` + (gap > 0.5 ? `hedefin ${String(gap).replace('.', ',')} puan üzerinde.` : gap < -0.5 ? `hedefin ${String(-gap).replace('.', ',')} puan altında.` : 'hedefe yakın.') +
    ` Büyüme ${fp(st.g)}` + (st.y < -1 ? ', ekonomi zayıf.' : st.y > 1 ? ', ekonomi ısınıyor.' : '.') + (c.reserveCurrency ? '' : ` Rezervin ${String(r2(months)).replace('.', ',')} aylık ithalata yetiyor.`) });
  const inR = adv.best >= adv.lo - 1e-9 && adv.best <= adv.hi + 1e-9;
  tips.push({ k: 'faiz', t: `Önerilen politika faizi ${fp(adv.best)}` + (adv.hi > adv.lo ? ` (uygun aralık ${fp(adv.lo)}–${fp(adv.hi)})` : '') + '. ' +
    (inR ? `Bu aralıkta kalırsan kural bazlı ölçütü (${fp(adv.iT)}) yakalar ya da geçersin; "ölçüte göre başarı" puanın 50'nin üstüne çıkar.`
      : `Uygun aralığa tek turda gitmek çok büyük bir adım olur ve denetçi "ani faiz değişikliği" bulgusu verir. Bu tur ${fp(adv.best)}'e kademeli bir adım at, sonraki turlarda aralığa doğru devam et.`) +
    (adv.gradual && inR ? ` Daha iddialı değer ${fp(adv.free)} ama kademeli gitmek daha güvenli.` : '') });
  const PR_TXT = { enflasyon: 'Enflasyonla mücadele', buyume: 'Büyümeyi destekle', kur: 'Kur istikrarı', finansal: 'Finansal istikrar' };
  if (adv.priorityChanged) tips.push({ k: 'oncelik', t: `Önceliğini "${PR_TXT[adv.priority]}" yapman önerilir: bu kararla "${PR_TXT[b && b.priority] || 'mevcut öncelik'}" beyanı çelişir ve denetçi "öncelik ile karar tutarsız" bulgusu verir.` });
  if (adv.flagged) tips.push({ k: 'denetim', t: 'Bu tur hiçbir seçenek denetçi uyarısından tamamen kaçınamıyor; önerilen ayar en az uyarıyı doğurur. Gerekçende nedenini açıkça yaz.' });
  const tl = adv.tools;
  if (!tl.guide && !tl.qe && !tl.credit) tips.push({ k: 'araclar', t: 'Ek araçlara bu tur gerek yok: faiz kararı yeterli. Yönlendirme "Nötr", tahvil "Değişiklik yok", kredi sınırı "Normal" kalsın.' });
  else tips.push({ k: 'araclar', t: `Ek araçlar için öneri: ileriye dönük yönlendirme "${GUIDE_TXT[tl.guide]}", tahvil "${QE_TXT[tl.qe]}", kredi büyüme sınırı "${CREDIT_TXT[tl.credit]}".` +
    (tl.guide > 0 ? ' Sıkı mesaj, güvenilirliğin yüksekse beklentileri aşağı çeker.' : tl.guide < 0 ? ' Gevşek mesaj büyümeyi destekler ama enflasyon yüksekken güveni zedeler.' : '') });
  if (!c.reserveCurrency) {
    if (months < 3) tips.push({ k: 'kur', t: 'Rezervin kritik (3 ayın altında): döviz satma. Döviz alarak ya da faizi yüksek tutarak rezerv biriktir; yoksa denetçi "rezerv yetersiz" bulgusu verir.' });
    else if (st.dep > 4 && months > 5) tips.push({ k: 'kur', t: `Paran geçen çeyrek ${String(r2(st.dep)).replace('.', ',')}% değer kaybetti ve rezervin yeterli: küçük bir döviz satışı kuru destekler.` });
  }
  const evs = (S.events[S.round] || []).filter(e => !e.ongoing && e.id !== 'none');
  for (const e of evs.slice(0, 1)) {
    const base = E.EVENT_MAP[e.id] || {};
    const tone = e.tone || base.tone;
    tips.push({ k: 'olay', t: `Bu çeyreğin gelişmesi "${e.title}": ` + (tone === 'olumlu' ? 'ekonomini destekler; aşırı gevşemeye gerek yok.' : tone === 'olumsuz' ? 'baskı yaratabilir; önerilen faiz bu etkiyi hesaba katıyor.' : 'önerilen faiz bu gelişmenin etkisini hesaba katıyor.') });
  }
  if (S.settings.defense) {
    const def = S.countries[p.country].def, left = S.settings.totalRounds - S.round + 1;
    if (!def.active.length && !def.completed.length && left >= 3) {
      const quick = D.PROJECTS.map(pr => D.effProject(p.country, pr.id)).filter(pr => pr.duration <= left).sort((a, b) => a.duration - b.duration || b.exportP - a.exportP)[0];
      if (quick) tips.push({ k: 'savunma', t: `Savunma: henüz projen yok. ${quick.product} ${quick.duration} turda biter; bitince caydırıcılık ve ihracat geliri getirir. İstediğin kadar projeyi aynı anda başlatabilirsin ama her proje bütçe ve enflasyon yükü getirir.` });
    } else if (def.active.length >= 3) tips.push({ k: 'savunma', t: `Savunma: ${def.active.length} proje aynı anda yürüyor. Bütçe yükü talebi ve enflasyonu artırır, ithal parçalar rezervini azaltır; faizi biraz daha sıkı tutman gerekebilir.` });
  }
  tips.push({ k: 'denetim', t: 'Denetim: 1-2 cümlelik, kararınla uyumlu bir gerekçe yaz. Gizli teklif gelirse "Reddet" yönetişim puanını artırır; kabul edersen yakalanma olasılığı %45–70.' });
  return tips;
}
function previewFor(p, b) {
  const x = previewCtx(p, b);
  const dec = draftDec(x.st, b);
  const ev = evalDec(x, dec), bench = benchOf(x);
  const sc = M.econScores(ev.L, bench.L, x.c);
  const flags = policyFlags(x, dec, ev, b).map(f => ({ kod: f.kod, baslik: f.baslik, risk: f.risk, aciklama: f.aciklama, neden: f.neden || '' }));
  const gov = A.governanceScore(policyFlags(x, dec, ev, b), 3, true);
  const adv = advise(x, b);
  const c = x.c, n0 = x.st, nx = ev.next;
  const pack = st => ({ pi: r2(st.pi), y: r2(st.y), g: r2(st.g), u: r2(st.u), dep: r2(st.dep), months: c.reserveCurrency ? null : r2(M.monthsCover(c, st.res)) });
  return { ok: true, round: S.round, target: c.target, reserveCurrency: !!c.reserveCurrency, now: pack(n0), next: pack(nx), bench: pack(bench.next), taylor: x.iT,
    score: { stability: sc.stability, benchmark: sc.benchmark, total: Math.round(0.3 * sc.stability + 0.4 * sc.benchmark + 0.3 * gov) }, flags, advice: adv, tips: coachTips(p, x, adv, b),
    defense: x.defLogs.slice(0, 4).map(l => l.text) };
}

// ---------------- Oyuncunun kendi isteğiyle çıkışı ----------------
// Lobide ülke boşalır; oyun sürerken ülke bota devredilir (botlar kapalıysa otomatik pilota geçer). Oyuncu isterse PIN ile yeniden katılıp ülkesini bottan geri alabilir.
function leaveGame(pl) {
  const code = pl.country, name = pl.name;
  if (S.phase === 'lobby') {
    delete S.players[pl.id];
    if (S.countries[code].playerId === pl.id) S.countries[code].playerId = null;
    if (S.mode === 'pc' && humans().length) { S.settings.bots = true; fillBots(); }
  } else if (S.phase === 'finished') {
    pl.token = newToken(); pl.left = true;
  } else if (S.settings.bots || S.mode === 'pc') {
    const used = new Set(activePlayers().map(x => x.name));
    const nm = B.NAMES.find(x => !used.has('🤖 ' + x)) || ('Bot' + (activePlayers().length + 1));
    const k = activePlayers().filter(x => x.bot).length;
    Object.assign(pl, { token: newToken(), name: '🤖 ' + nm, humanName: name, leftAt: S.round, bot: { style: B.STYLE_ORDER[k % B.STYLE_ORDER.length], difficulty: S.settings.botDifficulty } });
    const n = S.round, d = S.decisions[n] && S.decisions[n][pl.id];
    if ((S.phase === 'decision' || S.phase === 'countdown') && !(d && d.locked)) botDecideOne(pl, n);
  } else {
    pl.kicked = true;
    if (S.countries[code].playerId === pl.id) S.countries[code].playerId = null;
  }
  if (S.pcOwner === pl.id) { const other = humans()[0]; S.pcOwner = other ? other.id : null; }
  logEvent(`${name} oyundan çıktı (${country(code).name})`);
  bump();
}

// ---------------- Tek kişilik oyun (yönetici panelinden ya da bulutta açılış sayfasından) ----------------
function createSoloGame(b) {
  const code = country(b.country) ? b.country : 'TR';
  const name = String(b.name || 'Oyuncu').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Oyuncu';
  newGame(Object.assign({}, S.settings, { bots: true, botTotal: clamp(Math.round(Number(b.botTotal) || 10), 2, M.COUNTRIES.length), botDifficulty: ['kolay', 'orta', 'zor'].includes(b.botDifficulty) ? b.botDifficulty : 'orta', countdownSeconds: 3 }));
  S.mode = 'pc';
  const pl = { id: rid(6), token: newToken(), name: name.length >= 2 ? name : 'Oyuncu', country: code, joinedAt: now(), lastSeen: now(), deviceId: String(b.deviceId || 'pc').slice(0, 64), ip: '127.0.0.1', total: 0 };
  S.players[pl.id] = pl; S.countries[code].playerId = pl.id; S.pcOwner = pl.id;
  fillBots();
  logEvent(`Tek kişilik oyun: ${pl.name} (${country(code).name}) + ${activePlayers().length - 1} bot`);
  bump();
  return { ok: true, token: pl.token };
}
// Bulutta sunucu boştaysa herkes yeni oyun kurabilir: son 10 dakikada aktif canlı oyuncu yoksa ve yönetici paneli açık değilse.
// Biten oyunun oyuncusu hemen yeni oyun açabilir.
function soloAllowed(pl) {
  if (ROOM && ROOM !== 'm') return humans().length === 0; // bulutta yeni oda: ilk oyuncu kurar
  if (!CLOUD) return false;
  if (S.phase === 'processing') return false;
  if (S.phase === 'finished' && pl && S.players[pl.id] === pl) return true;
  if (now() - (runtime.lastHostSeen || 0) < 3 * 60000) return false;
  const active = humans().some(x => x.lastSeen && now() - x.lastSeen < (S.phase === 'finished' ? 2 : 10) * 60000);
  return !active;
}

// ---------------- Denetim masası: her turda TÜM ülkeler aynı kurallarla denetlenir ----------------
// Ülke usulsüzlükleri (gizli teklifler) ve yüksek riskli politika bulguları herkese açıktır.
// Oyuncu davranışı (ekrandan ayrılma, yapıştırma) yalnızca canlı oyuncuda ölçülebilir ve yalnızca oyuncunun kendisine gösterilir.
function auditSummary(results, playerCodes) {
  const irregular = [], risky = []; let clean = 0;
  for (const code of playerCodes) {
    const R = results[code], c = country(code);
    const fs = R.findings.filter(f => !(f.tur === 'bütünlük' && f.grup !== 'usulsuzluk'));
    if (!fs.some(f => f.risk !== 'Düşük')) clean++;
    for (const f of fs) {
      if (f.grup === 'usulsuzluk') irregular.push({ code, name: c.name, flag: c.flag, bot: !!R.bot, kod: f.kod, short: f.baslik.replace('Usulsüzlük tespit edildi: ', ''), neOldu: f.neOldu, kanit: f.kanit, kural: f.kural, yontem: f.yontem, sonuc: f.sonuc });
      else if (f.risk === 'Yüksek') risky.push({ code, name: c.name, flag: c.flag, bot: !!R.bot, kod: f.kod, baslik: f.baslik, aciklama: f.aciklama, neden: f.neden || '' });
    }
  }
  // Önceki turda da aynı ülkede aynı bulgu varsa "süren" sayılır; anlatımda yalnızca yeniler seslendirilir
  const prev = S.rounds.length ? S.rounds[S.rounds.length - 1].audit : null;
  const seen = new Set(prev ? (prev.riskyAll || prev.risky || []).map(x => x.code + ':' + x.kod) : []);
  for (const x of risky) x.isNew = !seen.has(x.code + ':' + x.kod);
  risky.sort((a, b) => (b.isNew - a.isNew));
  return { scanned: playerCodes.length, irregular, risky: risky.slice(0, 8), riskyAll: risky.map(x => ({ code: x.code, kod: x.kod })), riskyCount: risky.length, newRisky: risky.filter(x => x.isNew).length, clean };
}

// ---------------- Tur yayını (harita üzerinde sırayla canlandırılan anlar) ----------------
const ONGOING_TXT = { war_eu: 'Rusya–Ukrayna savaşı' };
const BEAT_BASE = { olay: 3.6, faiz: 4, basla: 3.6, envanter: 4.6, ihracat: 5, anlasma: 5, denetim: 9, tarama: 3.4, gecikme: 2.6, ekonomi: 4.6, lider: 4.2 };
function statusOf(pi, target, g) {
  if (Math.abs(pi - target) <= 1 && g >= 1) return 'altin';
  if (pi - target > 3) return 'enf';
  if (g < 0.5) return 'durg';
  return 'denge';
}
// Türkiye'nin savunma üretimleri için coşkulu duyuru (oyunun tasarım tercihi)
function makerVoice(m) { const a = String(m || '').split(',').map(x => x.trim()).filter(Boolean); return a.length > 1 ? a.slice(0, 2).join(' ve ') : (a[0] || 'Türk savunma sanayii'); }
function trPraise(k, prod, p, verb) {
  const vb = verb || 'üretti';
  const mk = makerVoice(p.maker), role = p.role ? p.role.replace(/\.$/, '') + '.' : '';
  const T = [
    `Müjde, müjde! ${mk} ${vb}: ${prod}! Peki ne işe yarıyor? ${role} Yerli ve milli savunma sanayimizden bir gurur daha! Tebrikler Türkiye!`,
    `Ve Türkiye'den muhteşem bir haber! ${mk} ${vb}: ${prod}! Peki ne işe yarıyor? ${role} Tamamen yerli, tamamen milli! Gurur duyuyoruz!`,
    `Türk savunma sanayii yine sahnede! ${mk} ${vb}: ${prod}! Peki ne işe yarıyor? ${role} Türkiye'nin caydırıcılığı bir kat daha arttı! Bravo!`,
  ];
  return T[Math.abs(k) % T.length];
}
function namesList(arr, max = 2) {
  const n = [...new Set(arr)].map(code => country(code).name);
  if (n.length <= max) return n.length > 1 ? n.slice(0, -1).join(', ') + ' ve ' + n[n.length - 1] : n[0] || '';
  return n.slice(0, max).join(', ') + ' ve ' + (n.length - max) + ' ülke';
}
function buildBeats(n, events, results, playerCodes, highlights, prevTotals, audit) {
  const beats = [];
  const nm = code => country(code).name, fl = code => country(code).flag;
  const add = (b, quick) => { b.dur = quick ? 1.4 : Math.max(BEAT_BASE[b.k] || 4, b.v ? b.v.length / 15 + 1 : 0); if (quick) { b.quick = true; b.v = ''; } beats.push(b); };
  for (const e of events) {
    if (e.id === 'none') continue;
    const base = E.EVENT_MAP[e.id] || {};
    if (e.id === 'milli' && e.milli) {
      const m = e.milli, p = { maker: m.maker, role: m.role };
      add({ k: 'olay', ev: e.id, tone: 'olumlu', icon: '🇹🇷', code: 'TR', tr: true, product: m.product, maker: m.maker, role: m.role, project: m.project, t: `🇹🇷 YERLİ VE MİLLİ · ${m.maker} ${m.verb || 'üretti'}: ${m.product}!`, v: trPraise(n, m.product, p, m.verb) });
      continue;
    }
    add({ k: 'olay', ev: e.id, tone: e.tone || base.tone, icon: e.icon || base.icon, zone: base.zone || null, code: e.target || null, t: `${e.icon || base.icon || '📰'} ${e.title}`, v: e.ongoing ? e.title + '.' : (e.injected ? 'Son dakika! ' : (e.tone || base.tone) === 'olumlu' ? 'Güzel haber! ' : 'Sıcak gelişme! ') + e.title + '!' });
  }
  if (playerCodes.length) {
    const rates = playerCodes.map(code => ({ code, d: r2(results[code].dec.i - results[code].prev.i), i: results[code].dec.i }));
    const up = rates.filter(x => x.d > 0.001).map(x => x.code), dn = rates.filter(x => x.d < -0.001).map(x => x.code);
    const v = [up.length ? `Artıranlar: ${namesList(up)}.` : '', dn.length ? `İndirenler: ${namesList(dn)}.` : ''].filter(Boolean).join(' ') || 'Bu tur hiçbir ülke faizi değiştirmedi.';
    add({ k: 'faiz', items: rates, t: `🏦 Faiz kararları: ${up.length} artış · ${dn.length} indirim · ${rates.length - up.length - dn.length} sabit`, v: 'Ve faiz kararları geldi! ' + v });
  }
  const starts = playerCodes.flatMap(code => (results[code].def ? results[code].def.logs.filter(l => l.t === 'start').map(l => ({ code, project: l.p, product: D.effProject(code, l.p).product })) : []));
  if (starts.length) {
    const trS = starts.find(x => x.code === 'TR'), rest = starts.filter(x => x.code !== 'TR');
    const vTr = trS ? `Türkiye kolları sıvadı! Yerli ve milli ${trS.product} projesi başladı! ` : '';
    const vRest = rest.length ? (rest.length <= 2 ? rest.map(x => `${nm(x.code)}, ${x.product} projesine başladı.`).join(' ') : `${rest.length} ülke yeni savunma projesine başladı.`) : '';
    add({ k: 'basla', items: starts, t: '🏗️ Yeni projeler: ' + starts.map(x => `${fl(x.code)} ${x.product}`).join(', '), v: (vTr + vRest).trim() });
  }
  // Canlı oyuncuların anları tek tek, botlarınki gruplanarak oynatılır (yayın kısa kalsın)
  const human = code => !results[code].bot;
  const comp = highlights.filter(h => h.type === 'complete').map(h => Object.assign({}, h, { prod: D.effProject(h.code, h.project).product }));
  // Türkiye'nin üretimleri her zaman ayrı ve övgüyle; diğer ülkeler tarafsız ("üretti")
  const compSolo = comp.filter(h => h.code === 'TR').concat(comp.filter(h => h.code !== 'TR' && human(h.code)).slice(0, 2)), compRest = comp.filter(h => !compSolo.includes(h));
  const compBeat = h => { const p = D.effProject(h.code, h.project); return { k: 'envanter', code: h.code, project: h.project, product: h.prod, maker: p.maker, role: p.role, tr: h.code === 'TR', eff: h.effects }; };
  for (const h of compSolo) {
    const p = D.effProject(h.code, h.project);
    if (h.code === 'TR') add(Object.assign(compBeat(h), { t: `🇹🇷 YERLİ VE MİLLİ · ${p.maker} üretti: ${h.prod}!`, v: trPraise(n + comp.indexOf(h), h.prod, p) }));
    else add(Object.assign(compBeat(h), { t: `${fl(h.code)} ${nm(h.code)}: ${h.prod} üretti (${p.maker})`, v: `${nm(h.code)}, ${h.prod} üretti.` }));
  }
  if (compRest.length === 1) { const h = compRest[0]; const p = D.effProject(h.code, h.project); add(Object.assign(compBeat(h), { t: `${fl(h.code)} ${nm(h.code)}: ${h.prod} üretti (${p.maker})`, v: `${nm(h.code)}, ${h.prod} üretti.` })); }
  else if (compRest.length > 1) add({ k: 'envanter', items: compRest.map(h => ({ code: h.code, project: h.project, product: h.prod })), t: '🎉 Envantere girenler: ' + compRest.map(h => `${fl(h.code)} ${h.prod}`).join(', '), v: `${new Set(compRest.map(h => h.code)).size} ülkede yeni sistemler envantere girdi.` });
  const exp = highlights.filter(h => h.type === 'export' && !h.shady && h.buyerCode);
  const expSolo = exp.filter(h => h.code === 'TR').concat(exp.filter(h => h.code !== 'TR' && human(h.code)).slice(0, 2)), expRest = exp.filter(h => !expSolo.includes(h));
  const expBeat = h => ({ code: h.code, to: h.buyerCode, toName: h.buyer, toFlag: h.buyerFlag, buyer: true, project: h.project, product: h.product, amount: h.amount, gEff: h.gEff });
  for (const h of expSolo) {
    if (h.code === 'TR') add(Object.assign({ k: 'ihracat', tr: true, t: `🇹🇷 İHRACAT BAŞARISI · yerli ve milli ${h.product} → ${h.buyerFlag} ${h.buyer} · ${trn(h.amount)} mlr $`, v: `İşte bu! Türk savunma sanayiinden dev ihracat! Yerli ve milli ${h.product}, ${h.buyer} ile imzalanan ${trn(h.amount, 0)} milyar dolarlık anlaşmayla dünyaya açılıyor! Gurur duyuyoruz!` }, expBeat(h)));
    else add(Object.assign({ k: 'ihracat', t: `🌍 ${fl(h.code)} ${nm(h.code)} → ${h.buyerFlag} ${h.buyer} · ${h.product} · ${trn(h.amount)} mlr $ · büyümeye +${trn(h.gEff, 2)}`, v: `${nm(h.code)}, ${h.buyer} ile ${trn(h.amount, 0)} milyar dolarlık ${h.product} anlaşması imzaladı.` }, expBeat(h)));
  }
  if (expRest.length) {
    const big = expRest.slice().sort((a, b) => b.amount - a.amount)[0];
    add({ k: 'ihracat', items: expRest.map(expBeat), t: '🌍 İhracat anlaşmaları: ' + expRest.map(h => `${fl(h.code)}→${h.buyerFlag} ${h.product} (${trn(h.amount)} mlr $)`).join(', '),
      v: expRest.length === 1 ? `${nm(big.code)}, ${big.buyer} ile ${trn(big.amount, 0)} milyar dolarlık anlaşma imzaladı.` : `${expRest.length} ihracat anlaşması; en büyüğü ${nm(big.code)} ile ${big.buyer} arasında, ${trn(big.amount, 0)} milyar dolar.` });
  }
  const p2p = highlights.filter(h => h.type === 'p2p');
  const p2pBeat = h => ({ code: h.code, to: h.to, toName: h.toName, toFlag: h.toFlag, project: h.project, product: h.product, amount: h.amount, gEff: h.gEff });
  const p2pSolo = p2p.filter(h => human(h.code) || human(h.to)).slice(0, 3), p2pRest = p2p.filter(h => !p2pSolo.includes(h));
  for (const h of p2pSolo) {
    if (h.code === 'TR') add(Object.assign({ k: 'anlasma', tr: true, t: `🇹🇷 İHRACAT BAŞARISI · yerli ve milli ${h.product} → ${h.toFlag} ${h.toName} · ${trn(h.amount)} mlr $`, v: `Bir ihracat başarısı daha! ${h.toName}, yerli ve milli ${h.product} için Türkiye ile ${trn(h.amount, 0)} milyar dolarlık anlaşma imzaladı! Türk savunma sanayii dünyaya açılıyor!` }, p2pBeat(h)));
    else add(Object.assign({ k: 'anlasma', t: `🤝 ${fl(h.code)} ${nm(h.code)} ⇄ ${h.toFlag} ${h.toName} · ${h.product} · ${trn(h.amount)} mlr $`, v: `${nm(h.code)} ile ${h.toName} anlaştı: ${h.product}, ${trn(h.amount, 0)} milyar dolar.` }, p2pBeat(h)));
  }
  if (p2pRest.length) add({ k: 'anlasma', items: p2pRest.map(p2pBeat), t: '🤝 Ülkeler arası anlaşmalar: ' + p2pRest.map(h => `${fl(h.code)}→${h.toFlag} ${h.product}`).join(', '),
    v: p2pRest.length === 1 ? `${nm(p2pRest[0].code)} ile ${p2pRest[0].toName} anlaştı: ${p2pRest[0].product}.` : `${p2pRest.length} ülke arası savunma anlaşması imzalandı.` });
  // Denetim: her usulsüzlük açıklamasıyla (ülke ayrımı yok; Türkiye dahil herkese aynı dil)
  if (audit) {
    const irr = audit.irregular;
    irr.slice(0, 3).forEach((it, k) => add({ k: 'denetim', code: it.code, item: it,
      t: `🚨 USULSÜZLÜK · ${it.flag} ${it.name}: ${it.short}`,
      v: `${k ? 'Bir usulsüzlük daha!' : 'Dikkat! Denetçi usulsüzlük yakaladı!'} ${it.name}! ${it.short}. ${(it.neOldu.match(/^[^.]+\./) || [it.neOldu])[0]} ${(it.sonuc || '').split(',')[0].replace(/\.$/, '')}; yönetişim puanı 10 puan düştü.` }));
    if (irr.length > 3) add({ k: 'denetim', items: irr.slice(3).map(x => ({ code: x.code })), t: '🚨 Diğer usulsüzlükler: ' + irr.slice(3).map(x => `${x.flag} ${x.name} (${x.short})`).join(', '), v: `Denetçi ${namesList(irr.slice(3).map(x => x.code))} tarafında da usulsüzlük yakaladı.` });
    const rk = audit.risky;
    add({ k: 'tarama', items: rk.map(x => ({ code: x.code, kod: x.kod })), all: playerCodes.slice(),
      t: `🔍 Denetim taraması: ${audit.scanned} ülke denetlendi · ${irr.length} usulsüzlük · ${audit.riskyCount} yüksek riskli bulgu · ${audit.clean} ülke temiz` + (rk.length ? ' · ' + rk.slice(0, 3).map(x => `${x.flag} ${x.baslik}`).join(', ') : ''),
      v: (nw => nw.length ? `Denetim taraması tamam! Yeni yüksek riskli bulgu: ${nw.slice(0, 2).map(x => x.name + ', ' + x.baslik.toLocaleLowerCase('tr-TR')).join('; ')}.` : '')(rk.filter(x => x.isNew)) }, !rk.some(x => x.isNew) && !!irr.length);
  }
  const delays = highlights.filter(h => h.type === 'delay').map(h => ({ code: h.code, product: h.product }));
  if (delays.length) add({ k: 'gecikme', items: delays, t: '⏱ Gecikenler: ' + delays.map(x => `${fl(x.code)} ${x.product}`).join(', '), v: '' });
  if (playerCodes.length) {
    const items = playerCodes.map(code => { const R = results[code], c = country(code); return { code, g: R.next.g, gd: r2(R.next.g - R.prev.g), pi: R.next.pi, pid: r2(R.next.pi - R.prev.pi), target: c.target, st: statusOf(R.next.pi, c.target, R.next.g) }; });
    const gold = items.filter(x => x.st === 'altin').map(x => x.code);
    const best = items.slice().sort((a, b) => b.gd - a.gd)[0];
    add({ k: 'ekonomi', items, t: `📊 Ekonomiler: ${gold.length} ülke altın bölgede` + (best && best.gd > 0.2 ? ` · en hızlı büyüme artışı ${fl(best.code)} ${nm(best.code)} (+${trn(best.gd)})` : ''),
      v: (gold.length ? `Altın bölgede ${namesList(gold)}.` : 'Altın bölgede ülke yok.') + (best && best.gd > 0.3 ? ` ${nm(best.code)} hızlandı.` : '') });
    const lb = playerCodes.map(code => ({ code, pts: results[code].scores.total, total: S.players[results[code].playerId].total || 0, prev: prevTotals[code] || 0 }));
    const lead = lb.slice().sort((a, b) => b.total - a.total)[0];
    const prevLead = lb.slice().sort((a, b) => b.prev - a.prev)[0];
    const changed = n > 1 && prevLead && lead && prevLead.code !== lead.code;
    add({ k: 'lider', code: lead.code, items: lb.map(x => ({ code: x.code, pts: x.pts })), t: `👑 Zirvede ${fl(lead.code)} ${nm(lead.code)} · ${lead.total} puan` + (changed ? ' · liderlik el değiştirdi!' : ''),
      v: (changed ? 'Büyük sürpriz! Liderlik el değiştirdi! ' : '') + `Ve zirvede ${nm(lead.code)} var! Toplam ${lead.total} puan!` + (lead.code === 'TR' ? ' Türkiye zirvede, harika gidiyor!' : '') });
  }
  return beats;
}

// ---------------- Oyun sonu raporu ----------------
function avg(a) { return a.length ? r2(a.reduce((s, x) => s + x, 0) / a.length) : 0; }

function buildFinal() {
  const items = [];
  for (const p of activePlayers()) {
    const code = p.country; const c = country(code);
    const rs = S.rounds.map(r => ({ n: r.n, R: r.results[code] })).filter(x => x.R && x.R.playerId === p.id);
    if (!rs.length) continue;
    const all = rs.flatMap(({ n, R }) => R.findings.map(f => Object.assign({ round: n }, f)));
    const integ = all.filter(f => f.tur === 'bütünlük');
    const startSt = rs[0].R.prev, endSt = rs[rs.length - 1].R.next;
    const pol = all.filter(f => f.tur !== 'bütünlük');
    const integHigh = integ.filter(f => f.risk === 'Yüksek').length, integMed = integ.filter(f => f.risk === 'Orta').length;
    const polHigh = pol.filter(f => f.risk === 'Yüksek').length;
    const opinion = integHigh >= 2 || polHigh >= 4 ? 'Olumsuz' : (integHigh || integMed || polHigh) ? 'Şartlı' : 'Olumlu';
    const dlog = p.dilemmaLog || [];
    const undetected = dlog.filter(x => x.choice === 'kabul' && !x.detected).length;
    const fraudLevel = integHigh || undetected ? 'Yüksek' : integMed ? 'Orta' : 'Düşük';
    const def = S.countries[code].def;
    items.push({ code, name: c.name, flag: c.flag, bank: c.bank, target: c.target, player: p.name, playerId: p.id, bot: p.bot ? p.bot.style : null, total: p.total || 0, roundsPlayed: rs.length,
      avg: { stability: avg(rs.map(x => x.R.scores.stability)), benchmark: avg(rs.map(x => x.R.scores.benchmark)), governance: avg(rs.map(x => x.R.scores.governance)), comm: avg(rs.map(x => x.R.scores.comm)) },
      start: startSt, end: endSt,
      counts: { 'Yüksek': all.filter(f => f.risk === 'Yüksek').length, 'Orta': all.filter(f => f.risk === 'Orta').length, 'Düşük': all.filter(f => f.risk === 'Düşük').length },
      integrity: integ.map(f => ({ round: f.round, kod: f.kod, baslik: f.baslik, risk: f.risk, aciklama: f.aciklama })),
      policy: pol.filter(f => f.risk !== 'Düşük').map(f => ({ round: f.round, kod: f.kod, baslik: f.baslik, risk: f.risk, aciklama: f.aciklama, tur: f.tur })),
      defense: { completed: def.completed.map(x => ({ id: x.id, round: x.round, name: D.effProject(code, x.id).full, icon: D.PROJECT_MAP[x.id].icon })), active: def.active.map(a => ({ id: a.id, progress: a.progress, duration: D.PROJECT_MAP[a.id].duration, name: D.effProject(code, a.id).full })),
        cancelled: def.cancelled.map(x => ({ id: x.id, round: x.round, name: D.effProject(code, x.id).full })), imports: (def.imports || []).map(x => ({ id: x.id, round: x.round, name: x.product, from: x.from, amount: x.amount })), capacity: def.capacity, exportRevenue: def.exportRevenue, spent: r2(def.spentTotal * D.sizeF(c)), delays: def.delays, gBoost: r2(def.gBoost), riskCut: r2(def.riskCut) },
      dilemmas: dlog.map(x => Object.assign({}, x, { title: D.DILEMMA_MAP[x.id].title })),
      opinion, fraudLevel });
  }
  items.sort((a, b) => b.total - a.total);
  items.forEach((x, k) => { x.rank = k + 1; });
  const awards = [];
  if (items.length) {
    awards.push({ id: 'champion', emoji: '🏆', title: 'Yılın Merkez Bankası', code: items[0].code, reason: `En yüksek toplam puan (${items[0].total})` });
    const def = items.slice().sort((a, b) => b.defense.capacity - a.defense.capacity || b.defense.exportRevenue - a.defense.exportRevenue)[0];
    if (def && def.defense.capacity > 0) awards.push({ id: 'defense', emoji: '🛡️', title: 'Savunma Sanayii Yıldızı', code: def.code, reason: `Savunma kapasitesi ${def.defense.capacity}/100, ${def.defense.completed.length} sistem envanterde` });
    const exp = items.slice().sort((a, b) => b.defense.exportRevenue - a.defense.exportRevenue)[0];
    if (exp && exp.defense.exportRevenue > 0) awards.push({ id: 'export', emoji: '🌍', title: 'İhracat Şampiyonu', code: exp.code, reason: `${trn(exp.defense.exportRevenue)} milyar $ savunma ihracatı` });
    const hasHuman = items.some(x => !x.bot);
    const pool = hasHuman ? items.filter(x => !x.bot) : items;
    if (items[0].bot && hasHuman) { const hb = pool[0]; awards.push({ id: 'human', emoji: '🧑‍✈️', title: 'En İyi Canlı Oyuncu', code: hb.code, reason: `Botlara karşı en yüksek puan (${hb.total})` }); }
    const ethic = pool.map(x => ({ x, rej: x.dilemmas.filter(d => d.choice === 'ret').length, acc: x.dilemmas.filter(d => d.choice === 'kabul').length })).filter(o => o.rej > 0 && o.acc === 0).sort((a, b) => b.rej - a.rej)[0];
    if (ethic) awards.push({ id: 'ethic', emoji: '⚖️', title: 'Etik Duruş', code: ethic.x.code, reason: `${ethic.rej} gizli teklifin hepsini reddetti` });
    const clean = pool.filter(x => !x.integrity.some(f => f.risk !== 'Düşük') && !x.dilemmas.some(d => d.choice === 'kabul')).sort((a, b) => b.avg.governance - a.avg.governance || b.total - a.total)[0];
    if (clean) awards.push({ id: 'clean', emoji: '🧾', title: 'En Temiz Denetim', code: clean.code, reason: `Bütünlük ihlali yok, yönetişim ortalaması ${trn(clean.avg.governance, 0)}` });
    const dis = items.map(x => ({ x, d: Math.abs(x.start.pi - x.target) - Math.abs(x.end.pi - x.target) })).sort((a, b) => b.d - a.d)[0];
    if (dis && dis.d > 0.2) awards.push({ id: 'disinflation', emoji: '📉', title: 'Hedefe En Çok Yaklaşan', code: dis.x.code, reason: `Enflasyonu hedefe ${trn(dis.d, 1)} puan yaklaştırdı` });
  }
  const dl = items.flatMap(x => x.dilemmas);
  const stats = { offered: dl.length, accepted: dl.filter(d => d.choice === 'kabul').length, rejected: dl.filter(d => d.choice === 'ret').length, unanswered: dl.filter(d => d.choice === 'cevapsiz').length,
    detected: dl.filter(d => d.detected).length, byAI: dl.filter(d => d.byAI).length, undetected: dl.filter(d => d.choice === 'kabul' && !d.detected).length };
  // Tüm ülkelerin kabul ettiği gizli teklifler: yakalananlar ve denetçinin kaçırdıkları (oyun sonunda açıklanır)
  const irregular = items.flatMap(x => x.dilemmas.filter(d => d.choice === 'kabul').map(d => ({ code: x.code, name: x.name, flag: x.flag, bot: !!x.bot, round: d.round,
    title: (D.DILEMMA_MAP[d.id] || {}).short || d.title, detected: !!d.detected, byAI: !!d.byAI, explain: d.explain || null }))).sort((a, b) => a.round - b.round || a.name.localeCompare(b.name, 'tr'));
  const deals = S.deals.map(d => ({ id: d.id, offeredRound: d.offeredRound, round: d.round, from: d.from, to: d.to, fromName: country(d.from).name, toName: country(d.to).name, fromFlag: country(d.from).flag, toFlag: country(d.to).flag, product: d.product, amount: d.amount, status: d.status }));
  return { generatedAt: now(), items, awards, stats, deals, irregular, ai: null, aiStatus: 'none', aiError: null };
}

// Nihai görüş: kural tabanlı görüş taban kabul edilir; YZ görüşü daha sıkıysa onu alır, daha yumuşaksa kural görüşü korunur.
const OP_RANK = { 'Olumlu': 0, 'Şartlı': 1, 'Olumsuz': 2 }, RISK_RANK = { 'Düşük': 0, 'Orta': 1, 'Yüksek': 2 };
function mergeOpinions() {
  if (!S.final || !S.final.ai) return;
  for (const it of S.final.items) {
    if (it.opinionRule === undefined) { it.opinionRule = it.opinion; it.fraudRule = it.fraudLevel; }
    const ai = S.final.ai.countries && S.final.ai.countries[it.code];
    it.opinionAI = ai && OP_RANK[ai.opinion] !== undefined ? ai.opinion : null;
    it.fraudAI = ai && RISK_RANK[ai.fraudLevel] !== undefined ? ai.fraudLevel : null;
    it.opinion = it.opinionAI && OP_RANK[it.opinionAI] > OP_RANK[it.opinionRule] ? it.opinionAI : it.opinionRule;
    it.fraudLevel = it.fraudAI && RISK_RANK[it.fraudAI] > RISK_RANK[it.fraudRule] ? it.fraudAI : it.fraudRule;
  }
}

async function runFinalAI() {
  if (!S.final || !aiActive() || !S.final.items.some(x => !x.bot)) return;
  S.final.aiStatus = 'pending'; S.final.aiError = null; bump();
  try {
    const payload = {
      rounds: S.rounds.length, shocks: S.rounds.map(r => `T${r.n}: ${(r.events || []).map(e => e.title).join(' + ')}`),
      items: S.final.items.filter(it => !it.bot).map(it => ({
        code: it.code, name: it.name, player: it.player, rank: it.rank, total: it.total, target: it.target, start: it.start, end: it.end, avg: it.avg,
        defense: `envanterde: ${it.defense.completed.map(x => x.name + ' (T' + x.round + ')').join(', ') || 'yok'}; süren: ${it.defense.active.map(x => x.name + ' ' + x.progress + '/' + x.duration).join(', ') || 'yok'}; iptal: ${it.defense.cancelled.map(x => x.name).join(', ') || 'yok'}; toplam harcama ${trn(it.defense.spent)} milyar $, ihracat ${trn(it.defense.exportRevenue)} milyar $, gecikme ${it.defense.delays}, kapasite ${it.defense.capacity}/100`,
        dilemmas: it.dilemmas.map(d => `T${d.round} ${d.title}: ${d.choice}${d.choice === 'kabul' ? (d.detected ? ' - TESPİT EDİLDİ' + (d.byAI ? ' (YZ analitiği)' : '') : ' - TESPİT EDİLEMEDİ') : ''}`).join('; '),
        rounds: S.rounds.map(r => ({ n: r.n, R: r.results[it.code] })).filter(x => x.R && x.R.playerId === it.playerId).map(({ n, R }) => ({
          n, i: R.dec.i, rr: R.dec.rr, fxi: R.dec.fxi, priority: R.priority ? M.PRIORITIES[R.priority].label : null, pi: R.next.pi, g: R.next.g,
          findings: R.findings.filter(f => f.tur !== 'bütünlük').map(f => `[${f.risk}] ${f.baslik}`).join('; '),
          integrity: R.findings.filter(f => f.tur === 'bütünlük').map(f => `[${f.risk}] ${f.baslik}: ${f.aciklama}`).join('; '),
          aiStyle: R.ai && R.ai.aiStyle ? R.ai.aiStyle.level : null, gerekce: R.gerekce,
        })),
      })),
    };
    S.final.ai = await A.aiFinalReport({ apiKey: local.apiKey, model: S.settings.modelFinal }, payload);
    mergeOpinions();
    S.final.aiStatus = 'done';
  } catch (e) {
    S.final.aiStatus = 'error'; S.final.aiError = e.message; console.error('YZ rapor hatası:', e.message);
  }
  bump();
}

function finalNarration(F) {
  if (!F || !F.items.length) return 'Oyun sona erdi.';
  const t = [`Ve oyun sona erdi! Büyük an geldi! Yılın merkez bankası ödülü ${F.items[0].name} ekibine! ${F.items[0].bot ? 'Bot' : F.items[0].player} yönetiminde tam ${F.items[0].total} puan!` + (F.items[0].code === 'TR' ? ' Türkiye zirvede! Tebrikler Türkiye!' : '')];
  if (F.items[1]) t.push(`İkinci sırada ${F.items[1].name}, üçüncü sırada ${F.items[2] ? F.items[2].name : '...'} var.`);
  for (const a of F.awards.filter(x => x.id !== 'champion').slice(0, 3)) t.push(`${a.title} ödülü: ${country(a.code).name}.`);
  if (F.irregular && F.irregular.length) t.push(`Denetim cephesinde: ${new Set(F.irregular.map(x => x.code)).size} ülkede ${F.irregular.length} usulsüzlük yaşandı ve denetçi bunların ${F.irregular.filter(x => x.detected).length} tanesini yakaladı.`);
  t.push('Hepinizi tebrik ediyoruz!');
  return t.join(' ');
}

function finishGame() {
  if (S.phase === 'decision' || S.phase === 'countdown') { S._finishAfter = true; closeRound(); return; }
  if (S.phase === 'processing') { S._finishAfter = true; return; }
  S.phase = 'finished'; S.roundEndsAt = null; S.autoNextAt = null; S.paused = false;
  S.final = buildFinal();
  S.final.narration = finalNarration(S.final);
  logEvent('Oyun bitti');
  bump();
  runFinalAI();
}

function advance() { if (S.round >= S.settings.totalRounds) finishGame(); else startRound(S.round + 1); }

setInterval(() => {
  if (!S) return;
  const t = now();
  if (S.phase === 'decision' && !S.paused) {
    lockBots(false);
    if (S.breakAt && now() >= S.breakAt) { S.breakAt = null; autoBreak(); }
    const hum = humans(); const dd0 = S.decisions[S.round] || {};
    if (hum.length && hum.every(x => dd0[x.id] && dd0[x.id].locked)) lockBots(true);
    const act = activePlayers(); const dd = S.decisions[S.round] || {};
    const allLocked = act.length > 0 && act.every(x => dd[x.id] && dd[x.id].locked);
    if (S.settings.endWhenAllSubmitted && allLocked) startCountdown('Herkes kararını kilitledi');
    else if (S.settings.autoClose && S.roundEndsAt && t >= S.roundEndsAt) startCountdown('Süre doldu');
  }
  if (S.phase === 'countdown' && S.countdownEndsAt && t >= S.countdownEndsAt) closeRound();
  if (S.phase === 'results') {
    if (S._finishAfter) { S._finishAfter = false; finishGame(); }
    else if (S.settings.autoFlow && !S.paused && S.autoNextAt && t >= S.autoNextAt) advance();
  }
}, 300);

// ---------------- Görünümler ----------------
function publicEvent(e, withMeta) {
  const base = E.EVENT_MAP[e.id] || {};
  const o = { id: e.id, kind: e.kind, tone: e.tone || base.tone || 'notr', icon: e.icon || base.icon || '📰', zone: base.zone || null, ongoing: !!e.ongoing, milli: e.milli || null, auto: !!e.auto, title: e.title, desc: e.desc, target: e.target || null, source: e.source, at: e.at || null, key: e.key || null, injected: !!e.injected };
  if (withMeta) o.reason = e.reason || '';
  return o;
}
function countryPublic(code) {
  const c = country(code); const p = playerOf(code);
  const has = !!(p && !p.kicked);
  return { code, name: c.name, flag: c.flag, bank: c.bank, taken: has && !p.bot, bot: has && !!p.bot, player: has ? p.name : null, scenario: c.scenario, target: c.target };
}
function leaderboard() {
  return activePlayers().map(p => {
    const c = country(p.country);
    const last = S.rounds.length ? S.rounds[S.rounds.length - 1].results[p.country] : null;
    return { code: p.country, flag: c.flag, country: c.name, name: p.name, bot: !!p.bot, total: p.total || 0, last: last && last.playerId === p.id ? last.scores.total : null, badges: badgesFor(p) };
  }).sort((a, b) => b.total - a.total);
}
function publicBase() {
  const last = S.rounds.length ? S.rounds[S.rounds.length - 1] : null;
  return { v: S.version, serverNow: now(), gameId: S.gameId, phase: S.phase, round: S.round, totalRounds: S.settings.totalRounds, maxPlayers: S.settings.maxPlayers, roundSeconds: S.settings.roundSeconds,
    roundStartedAt: S.roundStartedAt, roundEndsAt: S.roundEndsAt, countdownEndsAt: S.countdownEndsAt, countdownReason: S.countdownReason || '', autoNextAt: S.autoNextAt, paused: S.paused, pausedRemaining: S.pausedRemaining,
    events: (S.events[S.round] || []).map(e => publicEvent(e)), shock: S.events[S.round] ? publicEvent(S.events[S.round][0]) : null, processing: S.processing,
    flow: { autoFlow: S.settings.autoFlow, narration: S.settings.narration, sfx: S.settings.sfx, music: S.settings.music, defense: S.settings.defense, deals: S.settings.deals, coach: S.settings.coach !== false },
    lastRound: last ? { n: last.n, news: last.news, narration: last.narration, events: last.events.map(e => publicEvent(e)), highlights: last.highlights.map(h => Object.assign({}, h, { contrib: undefined })), supply: last.supply || null } : null,
    leaderboard: leaderboard(), priorities: M.PRIORITIES, world: worldPublic(last), mode: S.mode };
}
function joinBase() {
  if (CLOUD || FIXED_URL) return runtime.publicUrl;
  // İnternetli modda internet linki yoksa yerel adres sessizce gösterilmez (yalnızca aynı Wi-Fi'de çalışırdı)
  if (S.settings.netMode !== 'yerel') return runtime.publicUrl || null;
  return runtime.lanUrls[S.settings.lanPick] || runtime.lanUrls[0] || null;
}
function worldPublic(last) {
  const decs = S.decisions[S.round] || {};
  const lastN = last ? last.n : -1;
  return {
    players: activePlayers().map(p => {
      const c = country(p.country), cs = S.countries[p.country]; const R = last && last.results[p.country] && last.results[p.country].playerId === p.id ? last.results[p.country] : null;
      return { code: p.country, flag: c.flag, country: c.name, name: p.name, bot: !!p.bot, total: p.total || 0, target: c.target, pi: r2(cs.st.pi), g: r2(cs.st.g), i: cs.st.i,
        prevPi: R ? R.prev.pi : null, prevG: R ? R.prev.g : null, last: R && R.scores ? R.scores.total : null, cap: cs.def.capacity,
        inv: cs.def.completed.map(x => x.id), imp: (cs.def.imports || []).map(x => x.id), active: cs.def.active.map(a => a.id),
        locked: !!(decs[p.id] && decs[p.id].locked && (S.phase === 'decision' || S.phase === 'countdown')) };
    }),
    beats: last ? (last.beats || []) : [], beatsRound: lastN, beatsDur: last ? last.beatsDur || 0 : 0, audit: last ? last.audit || null : null,
    deals: S.deals.filter(d => d.status === 'bekliyor' || d.resolvedRound === lastN).map(d => ({ id: d.id, from: d.from, to: d.to, project: d.project, product: d.product, amount: d.amount, status: d.status, round: d.round })),
  };
}
function playerHistory(p) {
  const c = country(p.country);
  const hist = [{ n: 0, st: compactState(c, S.countries[p.country].start) }];
  for (const r of S.rounds) {
    const R = r.results[p.country];
    hist.push({ n: r.n, st: R.next, dec: R.dec, mine: R.playerId === p.id, score: R.playerId === p.id ? R.scores.total : null });
  }
  return hist;
}
function playerView(p) {
  const c = country(p.country);
  const v = publicBase();
  const last = S.rounds.length ? S.rounds[S.rounds.length - 1].results[p.country] : null;
  const myLast = last && last.playerId === p.id ? last : null;
  const d = S.decisions[S.round] && S.decisions[S.round][p.id];
  const cs = S.countries[p.country];
  const dlId = S.dilemmas[S.round] && S.dilemmas[S.round][p.id];
  const card = dlId ? D.DILEMMA_MAP[dlId] : null;
  v.me = { id: p.id, name: p.name, total: p.total || 0, rank: v.leaderboard.findIndex(x => x.code === p.country) + 1,
    country: { code: c.code, name: c.name, flag: c.flag, bank: c.bank, target: c.target, scenario: c.scenario, reserveCurrency: c.reserveCurrency, importsQ: c.importsQ },
    st: compactState(c, cs.st), history: playerHistory(p),
    def: S.settings.defense ? D.defPublic(c, cs.def) : null, catalog: S.settings.defense ? D.catalogPublic(c) : null,
    dilemma: card && (S.phase === 'decision' || S.phase === 'countdown') ? { id: card.id, title: card.title, text: card.text, accept: card.accept, reject: card.reject } : null,
    questions: myQuestions(p.id), badges: badgesFor(p),
    decision: d ? { i: d.i, rr: d.rr, fxDir: d.fxDir, fxLevel: d.fxLevel, priority: d.priority, gerekce: d.gerekce, at: d.at, def: d.def || null, offer: d.offer || null, dilemma: d.dilemma || null, deal: d.deal || null, dealReplies: d.dealReplies || {}, locked: !!d.locked } : null,
    lastResult: myLast ? { n: S.rounds[S.rounds.length - 1].n, scores: myLast.scores, findings: myLast.findings, ai: myLast.ai, opinion: myLast.opinion, prev: myLast.prev, next: myLast.next, dec: myLast.dec,
      submitted: myLast.submitted, taylor: myLast.taylor, coach: myLast.coach || null, contrib: myLast.contrib, def: myLast.def ? Object.assign({}, myLast.def, { dilemma: myLast.def.dilemma ? Object.assign({ title: D.DILEMMA_MAP[myLast.def.dilemma.id].title }, myLast.def.dilemma) : null }) : null } : null };
  if (S.mode === 'pc') {
    const jb = joinBase();
    v.share = { owner: !S.pcOwner || S.pcOwner === p.id, ownerName: S.pcOwner && S.players[S.pcOwner] ? S.players[S.pcOwner].name : null, pin: S.pin, joinBase: jb,
      joinUrl: jb ? jb + '/?pin=' + S.pin : null, watchUrl: jb ? jb + '/ekran?d=' + runtime.displayKey : null, netMode: S.settings.netMode, cloud: CLOUD, multi: !!ROOM, tunnel: runtime.tunnel.status, humans: humans().length,
      freeBots: activePlayers().filter(x => x.bot).length };
  }
  const inDec = S.phase === 'decision' || S.phase === 'countdown';
  v.me.dealsIn = S.deals.filter(x => x.round === S.round && x.to === p.country && x.status === 'bekliyor' && inDec).map(x => {
    const base = D.PROJECT_MAP[x.project]; const sc = country(x.from);
    return { id: x.id, from: x.from, fromName: sc.name, fromFlag: sc.flag, project: x.project, product: x.product, amount: x.amount, capGain: Math.round(base.capacity * 0.7), icon: base.icon };
  });
  v.me.dealsOut = S.deals.filter(x => x.from === p.country && (x.status === 'bekliyor' || x.resolvedRound === (S.rounds.length ? S.rounds[S.rounds.length - 1].n : -1))).map(x => ({ id: x.id, to: x.to, toName: country(x.to).name, toFlag: country(x.to).flag, product: x.product, amount: x.amount, status: x.status, round: x.round }));
  v.me.canDeal = !!(S.settings.defense && S.settings.deals && S.round < S.settings.totalRounds);
  if (v.me.canDeal) {
    v.me.dealPrices = {};
    for (const o of activePlayers()) if (o.id !== p.id) v.me.dealPrices[o.country] = Object.fromEntries(cs.def.completed.map(x => [x.id, D.dealPrice(c, country(o.country), x.id)]));
  }
  if (S.phase === 'finished' && S.final) {
    const it = S.final.items.find(x => x.playerId === p.id);
    v.final = { awards: S.final.awards.map(a => ({ ...a, flag: country(a.code).flag, country: country(a.code).name })), mine: it || null, irregular: S.final.irregular || [],
      ai: S.final.ai && S.final.ai.countries[p.country] ? S.final.ai.countries[p.country] : null, aiStatus: S.final.aiStatus };
  }
  return v;
}
// Grafik serileri: başlangıç (tur 0) + her turun sonucu
function seriesFor(code) {
  const c = country(code);
  const pts = [Object.assign({ n: 0, cap: 0 }, compactState(c, S.countries[code].start))];
  for (const r of S.rounds) {
    const R = r.results[code];
    pts.push(Object.assign({ n: r.n, fxi: R.dec.fxi, fxDir: R.dec.fxDir, fxLevel: R.dec.fxLevel, score: R.scores ? R.scores.total : null, auto: R.auto, cap: R.cap || 0 }, R.next));
  }
  return { code, name: c.name, flag: c.flag, bank: c.bank, target: c.target, reserveCurrency: c.reserveCurrency, points: pts };
}
function displayView() {
  const v = publicBase();
  v.pin = S.pin; v.publicUrl = runtime.publicUrl; v.tunnel = runtime.tunnel; v.lanUrls = runtime.lanUrls; v.joinBase = joinBase(); v.netMode = S.settings.netMode; v.cloud = CLOUD;
  const decs = S.decisions[S.round] || {};
  const last = S.rounds.length ? S.rounds[S.rounds.length - 1] : null;
  v.players = activePlayers().map(p => {
    const R = last && last.results[p.country] && last.results[p.country].playerId === p.id ? last.results[p.country] : null;
    const def = S.countries[p.country].def;
    return { name: p.name, code: p.country, flag: country(p.country).flag, country: country(p.country).name, bank: country(p.country).bank, total: p.total || 0, bot: !!p.bot,
      online: !!p.bot || now() - (p.lastSeen || 0) < 6000, submitted: !!decs[p.id], locked: !!(decs[p.id] && decs[p.id].locked),
      cap: def.capacity, completedIcons: def.completed.map(x => D.PROJECT_MAP[x.id].icon).join(''), completedNames: def.completed.map(x => D.effProject(p.country, x.id).product), activeCount: def.active.length, badges: badgesFor(p),
      last: R ? { total: R.scores.total, opinion: R.opinion, high: R.findings.filter(f => f.risk === 'Yüksek').length, integrity: R.findings.filter(f => f.tur === 'bütünlük' && f.risk !== 'Düşük').length } : null };
  });
  v.series = v.players.map(p => seriesFor(p.code));
  v.prevTotals = last ? last.prevTotals : {};
  v.highlightsFull = last ? last.highlights : [];
  v.final = S.final ? { awards: S.final.awards.map(a => ({ ...a, flag: country(a.code).flag, country: country(a.code).name })), stats: S.final.stats, narration: S.final.narration,
    items: S.final.items.map(x => ({ code: x.code, flag: x.flag, name: x.name, player: x.player, bot: x.bot, total: x.total, rank: x.rank, opinion: x.opinion, fraudLevel: x.fraudLevel, cap: x.defense.capacity })) } : null;
  return v;
}

function redactRound(r) {
  const fin = S.phase === 'finished';
  const res = {};
  for (const [k, R] of Object.entries(r.results)) {
    if (R.auto) continue;
    if (!fin && R.def && R.def.dilemma && R.def.dilemma.choice === 'kabul' && !R.def.dilemma.detected) res[k] = Object.assign({}, R, { def: Object.assign({}, R.def, { dilemma: { id: R.def.dilemma.id, hidden: true } }) });
    else res[k] = R;
  }
  return res;
}
function hostView() {
  const v = publicBase();
  v.displayKey = runtime.displayKey; v.cloud = CLOUD; v.multi = !!ROOM;
  v.series = activePlayers().map(p => seriesFor(p.country));
  v.pin = S.pin; v.settings = { ...S.settings, hasKey: !!local.apiKey, rememberKey: local.rememberKey };
  v.publicUrl = runtime.publicUrl; v.lanUrls = runtime.lanUrls; v.tunnel = runtime.tunnel; v.version = VERSION; v.joinBase = joinBase(); v.internet = runtime.internet; v.aiActive = aiActive();
  v.botStyles = Object.fromEntries(Object.entries(B.STYLES).map(([k, x]) => [k, x.label]));
  v.deals = S.deals.map(d => Object.assign({ fromName: country(d.from).name, toName: country(d.to).name, fromFlag: country(d.from).flag, toFlag: country(d.to).flag }, d));
  v.eventCatalog = E.EVENTS.filter(e => !e.internal).map(e => ({ id: e.id, title: e.title, kind: e.kind, tone: e.tone, icon: e.icon, targetable: !!e.targetable }));
  v.pendingEvent = S.pendingEvent ? publicEvent(S.pendingEvent, true) : null;
  v.eventsMeta = (S.events[S.round] || []).map(e => publicEvent(e, true));
  v.countries = M.COUNTRIES.map(c => ({ ...countryPublic(c.code), st: compactState(c, S.countries[c.code].st) }));
  v.projects = D.PROJECTS.map(p => ({ id: p.id, name: p.name, short: p.short, icon: p.icon, duration: p.duration }));
  v.productNames = Object.fromEntries(M.COUNTRIES.map(c => [c.code, Object.fromEntries(D.PROJECTS.map(p => [p.id, D.effProject(c.code, p.id).product]))]));
  const decs = S.decisions[S.round] || {};
  v.players = activePlayers().map(p => {
    const tel = (S.telemetry[S.round] || {})[p.id];
    const gaps = (S.gaps[S.round] || {})[p.id];
    const c = country(p.country); const def = S.countries[p.country].def;
    const dlId = S.dilemmas[S.round] && S.dilemmas[S.round][p.id];
    return { id: p.id, name: p.name, code: p.country, flag: c.flag, country: c.name, total: p.total || 0, bot: p.bot || null,
      online: !!p.bot || now() - (p.lastSeen || 0) < 6000, submitted: !!decs[p.id], locked: !!(decs[p.id] && decs[p.id].locked),
      live: S.phase === 'decision' || S.phase === 'countdown' ? summarizeTel(tel, gaps, decs[p.id] ? decs[p.id].gerekce : '') : null,
      def: D.defPublic(c, def), dilemmaNow: dlId ? { id: dlId, answered: !!(decs[p.id] && decs[p.id].dilemma) } : null };
  });
  v.rounds = S.rounds.map(r => ({ n: r.n, events: r.events, shock: r.shock, news: r.news, narration: r.narration, aiUsed: r.aiUsed, aiError: r.aiError, results: redactRound(r) }));
  v.final = S.final ? { ...S.final, awards: S.final.awards.map(a => ({ ...a, flag: country(a.code).flag, country: country(a.code).name })) } : null;
  v.questions = Object.entries(S.questions || {}).flatMap(([n, map]) => Object.entries(map).flatMap(([pid, qs]) => qs.map(q => Object.assign({ player: (S.players[pid] || {}).name, code: (S.players[pid] || {}).country }, q))));
  v.seed = S.seed;
  v.log = S.log.slice(-20);
  return v;
}

// ---------------- Denetçinin soru hakkı ----------------
const QUESTION_KODS = ['B1', 'B2', 'B3', 'B5', 'B8', 'B9', 'YZ-M'];
function createQuestions(n, results, playerCodes) {
  S.questions = S.questions || {};
  S.questions[n] = {};
  for (const code of playerCodes) {
    const R = results[code];
    const qs = R.findings.filter(f => (f.kod && f.kod.startsWith('S-')) || (f.tur === 'bütünlük' && f.risk === 'Yüksek' && QUESTION_KODS.includes(f.kod)) || (f.kod === 'B7' && f.risk === 'Orta')).slice(0, 2);
    if (qs.length) S.questions[n][R.playerId] = qs.map((f, k) => ({ id: `${n}-${k}`, round: n, kod: f.kod, baslik: f.baslik, aciklama: f.aciklama, answer: null, answeredAt: null }));
  }
}
function questionOpen(q) { return S.phase !== 'finished' && (S.round === q.round || (S.round === q.round + 1 && (S.phase === 'decision' || S.phase === 'countdown'))); }
function myQuestions(pid) {
  const out = [];
  for (const [n, map] of Object.entries(S.questions || {})) for (const q of (map[pid] || [])) out.push(Object.assign({}, q, { open: questionOpen(q) && !q.answer }));
  return out;
}
function answerQuestion(pid, qid, text) {
  for (const map of Object.values(S.questions || {})) for (const q of (map[pid] || [])) {
    if (q.id !== qid) continue;
    if (q.answer) return 'Bu soruyu zaten yanıtladın.';
    if (!questionOpen(q)) return 'Yanıt süresi doldu.';
    const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 240);
    if (t.length < 5) return 'Kısa da olsa bir açıklama yaz.';
    q.answer = t; q.answeredAt = now(); bump(); return null;
  }
  return 'Soru bulunamadı.';
}

// ---------------- Rozetler: İstikrar, Caydırıcılık, İhracat, Denetim ----------------
function badgesFor(p) {
  const code = p.country; const c = country(code); const def = S.countries[code].def;
  const rs = S.rounds.map(r => r.results[code]).filter(R => R && R.playerId === p.id && R.scores);
  const last3 = rs.slice(-3);
  return {
    istikrar: Math.round(last3.length ? last3.reduce((s2, R) => s2 + R.scores.stability, 0) / last3.length : 0),
    caydiricilik: Math.round(def.capacity),
    ihracat: Math.min(100, Math.round(def.exportRevenue / D.sizeF(c) * 12)),
    denetim: Math.round(rs.length ? rs.reduce((s2, R) => s2 + R.scores.governance, 0) / rs.length : 0),
  };
}

// ---------------- Deterministik tekrar oynatma ("Ya olmasaydı?") ----------------
function replayGame(mod) {
  const st = {}, def = {}, det = {};
  for (const c of M.COUNTRIES) { st[c.code] = JSON.parse(JSON.stringify(S.countries[c.code].start)); def[c.code] = D.initDef(); }
  const cf = {}, act = {}, tot = {}, totA = {};
  let identicalBefore = true, modTitle = '', replTitle = '';
  for (const r of S.rounds) {
    let evs = (S.events[r.n] || []).map(e => ({ id: e.id, target: e.target, key: e.key, title: e.title }));
    if (mod && r.n === mod.round) {
      const hit = evs.find(e => e.key === mod.key);
      modTitle = hit ? hit.title : '';
      if (mod.action === 'replace' && E.EVENT_MAP[mod.replaceId]) {
        const base = E.EVENT_MAP[mod.replaceId];
        const target = base.targetable ? (country(mod.replaceTarget) ? mod.replaceTarget : (hit && hit.target) || Object.keys(r.results).find(k => !r.results[k].auto)) : null;
        replTitle = E.titleFor(base, target);
        evs = evs.map(e => (e.key === mod.key ? { id: base.id, target, key: 'cf' } : e));
      } else evs = evs.filter(e => e.key !== mod.key);
    }
    const pmap = {};
    for (const [code, R] of Object.entries(r.results)) if (!R.auto) pmap[code] = { id: R.playerId, name: R.playerName };
    const core = simulateCore({ n: r.n, stOf: c => st[c], defOf: c => def[c], playerOfCode: c => pmap[c] || null, decs: S.decisions[r.n] || {}, events: evs, deals: S.deals.filter(d => d.round === r.n),
      dilemmas: S.dilemmas[r.n] || {}, aiOn: !!r.aiOn, detectedOf: pid => det[pid] || 0, defenseOn: r.defenseOn !== false, seed: S.seed });
    for (const code of core.codes) {
      const c = country(code); const C = core.results[code]; const R0 = r.results[code];
      const dr = core.defRes[code] && core.defRes[code].dilemmaResult;
      if (dr && dr.detected) det[pmap[code].id] = (det[pmap[code].id] || 0) + 1;
      let highPolicy = 0, comm = 5, fraud = false;
      if (!C.auto) {
        const pol = A.policyControls(c, st[code], core.dec[code], C.nextRaw, C.meta, C.taylor, core.info[code]);
        highPolicy = pol.filter(f => f.tur === 'politika' && f.risk === 'Yüksek').length;
        comm = R0.scores ? R0.scores.comm : 5;
        fraud = !!(core.defRes[code] && core.defRes[code].fraudDetected);
      }
      C.nextRaw.cred = M.updateCredibility(c, st[code], C.nextRaw, core.dec[code], { highPolicyFindings: highPolicy, commQuality: comm, fraudDetected: fraud });
      st[code] = C.nextRaw;
      if (C.auto) continue;
      const ec = M.econScores(C.L, C.Lb, c);
      const gov = R0.scores ? R0.scores.governance : 85;
      const total = Math.round(0.3 * ec.stability + 0.4 * ec.benchmark + 0.3 * gov);
      tot[code] = (tot[code] || 0) + total; totA[code] = (totA[code] || 0) + (R0.scores ? R0.scores.total : 0);
      const nx = compactState(c, C.nextRaw);
      (cf[code] = cf[code] || []).push({ n: r.n, pi: nx.pi, g: nx.g, months: nx.months, res: nx.res, cap: def[code].capacity, total: tot[code] });
      (act[code] = act[code] || []).push({ n: r.n, pi: R0.next.pi, g: R0.next.g, months: R0.next.months, res: R0.next.res, cap: R0.cap || 0, total: totA[code] });
      if ((!mod || r.n < mod.round) && (Math.abs(nx.pi - R0.next.pi) > 0.02 || Math.abs(nx.g - R0.next.g) > 0.02)) identicalBefore = false;
    }
  }
  const rows = Object.keys(cf).map(code => {
    const a = act[code][act[code].length - 1], b = cf[code][cf[code].length - 1];
    const c = country(code);
    return { code, name: c.name, flag: c.flag, target: c.target, player: (S.players[S.countries[code].playerId] || {}).name || '', actual: act[code], cf: cf[code],
      delta: { total: b.total - a.total, pi: r2(b.pi - a.pi), g: r2(b.g - a.g), cap: b.cap - a.cap } };
  }).sort((x, y) => y.delta.total - x.delta.total);
  return { ok: true, seed: S.seed, mod: mod ? { round: mod.round, action: mod.action, title: modTitle, replacement: replTitle } : null, identicalBefore, rows };
}

// ---------------- HTTP ----------------
const MIME_OLD = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' };
const STATIC_OLD = { '/': 'oyuncu.html', '/yonetici': 'yonetici.html', '/rapor': 'rapor.html', '/ekran': 'ekran.html', '/ekran.js': 'ekran.js', '/stil.css': 'stil.css', '/ortak.js': 'ortak.js', '/oyuncu.js': 'oyuncu.js', '/yonetici.js': 'yonetici.js', '/rapor.js': 'rapor.js', '/favicon.svg': 'favicon.svg', '/bayraklar.woff2': 'bayraklar.woff2', '/ses.js': 'ses.js', '/harita.js': 'harita.js', '/harita.json': 'harita.json', '/rehber.js': 'rehber.js' };

function send(res, code, obj, headers) {
  const body = typeof obj === 'string' || Buffer.isBuffer(obj) ? obj : JSON.stringify(obj);
  res.writeHead(code, Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, headers || {}));
  res.end(body);
}
function readBody(req) {
  if (req._raw) { try { return Promise.resolve(req._raw.length ? JSON.parse(req._raw.toString('utf8')) : {}); } catch (e) { return Promise.reject(e); } }
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', ch => { size += ch.length; if (size > 128 * 1024) { reject(new Error('too big')); req.destroy(); } else chunks.push(ch); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function clientIp(req) {
  return String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
}
const isHost = (req, url) => (req.headers['x-host-key'] || url.searchParams.get('key')) === runtime.hostKey;
const playerByToken = t => (t ? Object.values(S.players).find(p => p.token === t && !p.kicked) : null);

function num(x, lo, hi, step) { let v = Number(x); if (!isFinite(v)) return null; v = Math.round(v / step) * step; return r2(clamp(v, lo, hi)); }
function cleanTel(t) {
  const o = {}; if (!t || typeof t !== 'object') return o;
  const ev = (a, n) => (Array.isArray(a) ? a.slice(0, n).map(e => ({ at: r2(Number(e.at) || 0), dur: r2(Math.max(0, Number(e.dur) || 0)), len: Math.max(0, Math.floor(Number(e.len) || 0)) })) : []);
  o.hidden = ev(t.hidden, 60).map(({ at, dur }) => ({ at, dur }));
  o.pastes = ev(t.pastes, 60).map(({ at, len }) => ({ at, len }));
  o.copies = ev(t.copies, 60).map(({ at, len }) => ({ at, len }));
  for (const k of ['typed', 'deleted', 'blurs', 'activeTypingMs']) o[k] = Math.max(0, Math.floor(Number(t[k]) || 0));
  if (t.submitAt != null && isFinite(Number(t.submitAt))) o.submitAt = r2(Number(t.submitAt));
  return o;
}


async function handleApi(req, res, url) {
  const p = url.pathname;
  const host = isHost(req, url);

  if (p === '/api/health') return send(res, 200, { ok: true, version: VERSION });
  // ---- açılış: bulutta herkes boşta olan sunucuda yeni oyun kurabilir ----
  if (p === '/api/lobbyinfo' && req.method === 'GET') {
    const pl = playerByToken(url.searchParams.get('token'));
    return send(res, 200, { ok: true, cloud: CLOUD, soloAllowed: soloAllowed(pl), phase: S.phase, mode: S.mode, humans: humans().length, countries: M.COUNTRIES.map(c => ({ code: c.code, name: c.name, flag: c.flag })) });
  }
  if (p === '/api/solo' && req.method === 'POST') {
    const b = await readBody(req);
    const pl = playerByToken(b.token);
    if (!soloAllowed(pl)) return send(res, 200, { ok: false, error: 'Şu an sunucuda bir oyun sürüyor. Katılmak için PIN\'i oyunu kuran kişiden al ya da biraz sonra tekrar dene.' });
    return send(res, 200, createSoloGame(b));
  }
  // ---- oyuncu ----
  if (p === '/api/check' && req.method === 'POST') {
    const b = await readBody(req);
    if (String(b.pin || '').trim() !== S.pin) return send(res, 200, { ok: false, error: 'Oyun PIN\'i hatalı.' });
    return send(res, 200, { ok: true, phase: S.phase, maxPlayers: S.settings.maxPlayers, playerCount: humans().length, countries: M.COUNTRIES.map(c => countryPublic(c.code)) });
  }
  if (p === '/api/join' && req.method === 'POST') {
    const b = await readBody(req);
    if (String(b.pin || '').trim() !== S.pin) return send(res, 200, { ok: false, error: 'Oyun PIN\'i hatalı.' });
    if (S.phase === 'finished') return send(res, 200, { ok: false, error: 'Oyun bitti.' });
    const name = String(b.name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
    if (name.length < 2) return send(res, 200, { ok: false, error: 'Adın en az 2 karakter olmalı.' });
    const code = String(b.country || '');
    if (!country(code)) return send(res, 200, { ok: false, error: 'Ülke seçmelisin.' });
    const lower = name.toLocaleLowerCase('tr-TR');
    const same = activePlayers().find(x => x.name.toLocaleLowerCase('tr-TR') === lower);
    if (same) {
      if (same.country === code) { same.deviceId = String(b.deviceId || '').slice(0, 64) || same.deviceId; bump(); return send(res, 200, { ok: true, token: same.token, gameId: S.gameId, reclaimed: true }); }
      return send(res, 200, { ok: false, error: 'Bu isim başka bir oyuncu tarafından kullanılıyor.' });
    }
    if (humans().length >= S.settings.maxPlayers) return send(res, 200, { ok: false, error: `Oyun dolu (${S.settings.maxPlayers}/${S.settings.maxPlayers} oyuncu).` });
    const holder = playerOf(code);
    if (holder && !holder.kicked) {
      if (!holder.bot) return send(res, 200, { ok: false, error: 'Bu ülke alındı, başka bir ülke seç.' });
      if (S.phase !== 'lobby') {
        // Oyun sürerken botun ülkesini devral: ülkenin geçmişi ve puanı korunur, kararları artık canlı oyuncu verir
        holder.bot = null; holder.name = name; holder.token = newToken(); holder.deviceId = String(b.deviceId || '').slice(0, 64); holder.ip = clientIp(req); holder.lastSeen = now(); holder.tookOverAt = S.round;
        const dd = S.decisions[S.round] && S.decisions[S.round][holder.id];
        if (dd && S.phase === 'decision') { dd.locked = false; dd.inherited = true; delete dd.bot; }
        if (S.botLockAt[S.round]) delete S.botLockAt[S.round][holder.id];
        logEvent(`${name}, ${country(code).name} ülkesini bottan devraldı (tur ${S.round})`);
        bump();
        return send(res, 200, { ok: true, token: holder.token, gameId: S.gameId, tookOver: true });
      }
      // Lobide botun ülkesini canlı oyuncu alır; bot boş bir ülkeye geçer ya da çıkar
      const free = BOT_ORDER.filter(c2 => c2 !== code && freeCountries().includes(c2));
      if (free.length) { holder.country = free[0]; S.countries[free[0]].playerId = holder.id; } else { delete S.players[holder.id]; }
      S.countries[code].playerId = null;
    }
    const pl = { id: rid(6), token: newToken(), name, country: code, joinedAt: now(), lastSeen: now(), deviceId: String(b.deviceId || '').slice(0, 64), ip: clientIp(req), total: 0 };
    S.players[pl.id] = pl; S.countries[code].playerId = pl.id;
    logEvent(`${name} oyuna katıldı (${country(code).name})`);
    bump();
    return send(res, 200, { ok: true, token: pl.token, gameId: S.gameId });
  }
  if (p === '/api/state' && req.method === 'GET') {
    const pl = playerByToken(url.searchParams.get('token'));
    if (!pl) return send(res, 200, { ok: false, needJoin: true, gameId: S.gameId, phase: S.phase });
    const t = now();
    if (S.phase === 'decision' && !S.paused && pl.lastSeen && pl.lastSeen >= S.roundStartedAt && t - pl.lastSeen > 6000) {
      const g = (S.gaps[S.round] = S.gaps[S.round] || {}); (g[pl.id] = g[pl.id] || []).push({ at: r2((pl.lastSeen - S.roundStartedAt) / 1000), dur: r2((t - pl.lastSeen) / 1000) });
    }
    pl.lastSeen = t; pl.ip = clientIp(req) || pl.ip;
    if (Number(url.searchParams.get('v')) === S.version) return send(res, 200, { ok: true, same: true, v: S.version, serverNow: t });
    return send(res, 200, Object.assign({ ok: true }, playerView(pl)));
  }
  if (p === '/api/decision' && req.method === 'POST') {
    const b = await readBody(req);
    const pl = playerByToken(b.token);
    if (!pl) return send(res, 200, { ok: false, error: 'Oturum bulunamadı.' });
    if (S.phase !== 'decision' || Number(b.round) !== S.round) return send(res, 200, { ok: false, error: 'Bu tur için karar süresi doldu.' });
    const prev = S.decisions[S.round][pl.id];
    if (prev && prev.locked) return send(res, 200, { ok: false, error: 'Kararın kilitli; artık değiştirilemez.' });
    const i = num(b.i, -1, 100, 0.25), rr = num(b.rr, 0, 40, 0.5);
    if (i == null || rr == null) return send(res, 200, { ok: false, error: 'Geçersiz değer.' });
    const fxDir = ['sat', 'al', 'yok'].includes(b.fxDir) ? b.fxDir : 'yok';
    const fxLevel = [0, 5, 10, 20].includes(Number(b.fxLevel)) ? Number(b.fxLevel) : 0;
    const priority = M.PRIORITIES[b.priority] ? b.priority : null;
    const gerekce = String(b.gerekce || '').slice(0, 400);
    let def = null;
    if (S.settings.defense && b.def && typeof b.def === 'object') {
      const type = ['yok', 'baslat', 'hizlandir', 'ertele', 'iptal'].includes(b.def.type) ? b.def.type : 'yok';
      if (type === 'baslat') {
        // Birden çok proje aynı turda başlatılabilir
        const ids = [...new Set((Array.isArray(b.def.projects) ? b.def.projects : [b.def.project]).filter(x => D.PROJECT_MAP[x]))].slice(0, D.PROJECTS.length);
        def = ids.length ? { type, project: ids[0], projects: ids } : { type: 'yok' };
      } else {
        const project = D.PROJECT_MAP[b.def.project] ? b.def.project : null;
        def = type === 'yok' || !project ? { type: 'yok' } : { type, project };
      }
    }
    const offer = ['kabul', 'ret'].includes(b.offer) ? b.offer : null;
    const assigned = S.dilemmas[S.round] && S.dilemmas[S.round][pl.id];
    const dilemma = assigned && ['kabul', 'ret'].includes(b.dilemma) ? b.dilemma : null;
    let deal = null;
    if (S.settings.defense && S.settings.deals && S.round < S.settings.totalRounds && b.deal && typeof b.deal === 'object') {
      const to = String(b.deal.to || ''), proj = String(b.deal.project || '');
      const bp = country(to) ? playerOf(to) : null;
      const sd = S.countries[pl.country].def;
      if (bp && !bp.kicked && to !== pl.country && D.PROJECT_MAP[proj] && sd.completed.some(a => a.id === proj)) deal = { to, project: proj };
    }
    const dealReplies = {};
    if (b.dealReplies && typeof b.dealReplies === 'object') for (const dl of S.deals.filter(x => x.round === S.round && x.to === pl.country && x.status === 'bekliyor')) if (['kabul', 'ret'].includes(b.dealReplies[dl.id])) dealReplies[dl.id] = b.dealReplies[dl.id];
    const guide = [-1, 0, 1].includes(Number(b.guide)) ? Number(b.guide) : 0;
    const qe = [-2, -1, 0, 1, 2].includes(Number(b.qe)) ? Number(b.qe) : 0;
    const credit = [-1, 0, 1].includes(Number(b.credit)) ? Number(b.credit) : 0;
    S.decisions[S.round][pl.id] = { i, rr, fxDir: fxLevel ? fxDir : 'yok', fxLevel: fxDir === 'yok' ? 0 : fxLevel, guide, qe, credit, priority, gerekce, def, offer, dilemma, deal, dealReplies, locked: !!b.lock, at: r2((now() - S.roundStartedAt) / 1000) };
    if (b.telemetry) (S.telemetry[S.round] = S.telemetry[S.round] || {})[pl.id] = cleanTel(b.telemetry);
    bump();
    return send(res, 200, { ok: true, locked: !!b.lock });
  }
  if (p === '/api/preview' && req.method === 'POST') {
    const b = await readBody(req);
    const pl = playerByToken(b.token);
    if (!pl || pl.bot) return send(res, 200, { ok: false });
    if (S.settings.coach === false || !['decision', 'countdown'].includes(S.phase)) return send(res, 200, { ok: false, off: S.settings.coach === false });
    return send(res, 200, previewFor(pl, b));
  }
  if (p === '/api/leave' && req.method === 'POST') {
    const b = await readBody(req);
    const pl = playerByToken(b.token);
    if (!pl || pl.bot) return send(res, 200, { ok: true });
    leaveGame(pl);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/answer' && req.method === 'POST') {
    const b = await readBody(req);
    const pl = playerByToken(b.token);
    if (!pl) return send(res, 200, { ok: false, error: 'Oturum bulunamadı.' });
    const err = answerQuestion(pl.id, String(b.qid || ''), b.text);
    return send(res, 200, err ? { ok: false, error: err } : { ok: true });
  }
  if ((p === '/api/pc/start' || p === '/api/pc/next') && req.method === 'POST') {
    const b = await readBody(req);
    const pl = playerByToken(b.token);
    if (!pl || S.mode !== 'pc') return send(res, 200, { ok: false, error: 'Bu işlem yalnızca bilgisayarda tek kişilik oyunda kullanılabilir.' });
    if (p === '/api/pc/start') { if (S.phase !== 'lobby') return send(res, 200, { ok: false }); if (S.pcOwner && pl.id !== S.pcOwner && S.players[S.pcOwner]) return send(res, 200, { ok: false, error: 'Oyunu kuran oyuncu başlatır.' }); fillBots(); startRound(1); return send(res, 200, { ok: true }); }
    if (S.pcOwner && S.players[S.pcOwner] && !S.players[S.pcOwner].kicked && pl.id !== S.pcOwner) return send(res, 200, { ok: false, error: 'Tur geçişini oyunu kuran oyuncu yapar.' });
    if (S.phase !== 'results') return send(res, 200, { ok: false, error: 'Önce tur sonuçlanmalı.' });
    advance(); return send(res, 200, { ok: true });
  }
  if (p === '/api/qr.svg' && req.method === 'GET') {
    const pl = playerByToken(url.searchParams.get('token'));
    const text = String(url.searchParams.get('text') || '').slice(0, 300);
    if (!pl || !text) return send(res, 403, { ok: false });
    const svg = await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1530', light: '#ffffff' } });
    return send(res, 200, svg, { 'content-type': 'image/svg+xml' });
  }
  if (p === '/api/telemetry' && req.method === 'POST') {
    const b = await readBody(req);
    const pl = playerByToken(b.token);
    if (!pl) return send(res, 200, { ok: false });
    const n = Number(b.round);
    if (n === S.round && (S.phase === 'decision' || S.phase === 'countdown' || S.phase === 'processing')) {
      (S.telemetry[n] = S.telemetry[n] || {})[pl.id] = cleanTel(b.telemetry);
      bump();
    }
    return send(res, 200, { ok: true });
  }

  // ---- sinevizyon ekranı (salt okunur) ----
  if (p.startsWith('/api/display/')) {
    if (url.searchParams.get('d') !== runtime.displayKey && !host) return send(res, 403, { ok: false, error: 'Ekran anahtarı geçersiz.' });
    const action = p.slice('/api/display/'.length);
    if (action === 'state') {
      if (Number(url.searchParams.get('v')) === S.version) return send(res, 200, { ok: true, same: true, v: S.version, serverNow: now() });
      return send(res, 200, Object.assign({ ok: true }, displayView()));
    }
    if (action === 'qr.svg') {
      const svg = await QRCode.toString(url.searchParams.get('text') || '', { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1530', light: '#ffffff' } });
      return send(res, 200, svg, { 'content-type': 'image/svg+xml' });
    }
    return send(res, 404, { ok: false });
  }

  // ---- yönetici ----
  if (p.startsWith('/api/host/')) {
    const ip = clientIp(req) || '?';
    const af = runtime.authFails[ip];
    if (af && af.n >= 30 && now() - af.at < 10 * 60000) return send(res, 429, { ok: false, error: 'Çok fazla hatalı şifre denemesi. 10 dakika sonra tekrar dene.' });
    if (!host) { runtime.authFails[ip] = { n: (af && now() - af.at < 10 * 60000 ? af.n : 0) + 1, at: now() }; return send(res, 403, { ok: false, error: 'Yönetici şifresi geçersiz.', needKey: true }); }
    runtime.lastHostSeen = now();
    const action = p.slice('/api/host/'.length);
    if (action === 'state') {
      if (Number(url.searchParams.get('v')) === S.version) return send(res, 200, { ok: true, same: true, v: S.version, serverNow: now() });
      return send(res, 200, Object.assign({ ok: true }, hostView()));
    }
    if (action === 'qr.svg') {
      const text = url.searchParams.get('text') || '';
      const svg = await QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1530', light: '#ffffff' } });
      return send(res, 200, svg, { 'content-type': 'image/svg+xml' });
    }
    if (action === 'export.csv') return send(res, 200, '\ufeff' + exportCsv(), { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="fed-oyunu-veri-${S.gameId}.csv"` });
    if (action === 'export.json') {
      const o = JSON.parse(JSON.stringify(S)); for (const pl of Object.values(o.players)) delete pl.token;
      return send(res, 200, JSON.stringify(o, null, 1), { 'content-disposition': `attachment; filename="fed-oyunu-tam-kayit-${S.gameId}.json"` });
    }
    if (action === 'report') return send(res, 200, reportData());
    if (req.method !== 'POST') return send(res, 405, { ok: false });
    const b = await readBody(req);
    switch (action) {
      case 'settings': {
        const s = S.settings;
        if (b.maxPlayers != null) s.maxPlayers = clamp(Math.round(Number(b.maxPlayers) || 10), Math.max(2, humans().length), M.COUNTRIES.length);
        if (b.totalRounds != null) s.totalRounds = clamp(Math.round(Number(b.totalRounds) || 10), Math.max(1, S.round), 20);
        if (b.roundSeconds != null) s.roundSeconds = clamp(Math.round(Number(b.roundSeconds) || 120), 30, 900);
        if (b.countdownSeconds != null) s.countdownSeconds = clamp(Math.round(Number(b.countdownSeconds) || 5), 3, 15);
        if (b.resultsSeconds != null) s.resultsSeconds = clamp(Math.round(Number(b.resultsSeconds) || 45), 15, 300);
        for (const k of ['autoClose', 'endWhenAllSubmitted', 'aiEnabled', 'autoPenalty', 'autoFlow', 'defense', 'dilemmas', 'narration', 'sfx', 'bots', 'deals', 'music', 'autoBreaking', 'coach']) if (b[k] != null) s[k] = !!b[k];
        if (b.botTotal != null) s.botTotal = clamp(Math.round(Number(b.botTotal) || 10), 2, M.COUNTRIES.length);
        if (b.botDifficulty && ['kolay', 'orta', 'zor'].includes(b.botDifficulty)) { s.botDifficulty = b.botDifficulty; for (const x of activePlayers()) if (x.bot) x.bot.difficulty = b.botDifficulty; }
        if (b.bots === false && S.phase === 'lobby') clearBots();
        if (b.eventMode && ['yz', 'otomatik', 'manuel'].includes(b.eventMode)) s.eventMode = b.eventMode;
        if (b.modelRound) s.modelRound = String(b.modelRound).slice(0, 60);
        if (b.modelFinal) s.modelFinal = String(b.modelFinal).slice(0, 60);
        if (b.apiKey != null) { local.apiKey = String(b.apiKey).trim(); }
        if (b.rememberKey != null) local.rememberKey = !!b.rememberKey;
        if (b.apiKey != null || b.rememberKey != null) saveLocal();
        if (b.publicUrl != null) runtime.publicUrl = String(b.publicUrl).trim().replace(/\/+$/, '') || null;
        if (b.autoFlow === false) S.autoNextAt = null;
        if (b.autoFlow === true && S.phase === 'results' && !S.paused) S.autoNextAt = now() + S.settings.resultsSeconds * 1000;
        bump(); return send(res, 200, { ok: true });
      }
      case 'test-ai': {
        if (!local.apiKey) return send(res, 200, { ok: false, error: 'API anahtarı girilmedi.' });
        try {
          const t = await A.callClaude({ apiKey: local.apiKey, model: S.settings.modelRound, system: 'Kısa yanıt ver.', user: 'Sadece "Hazırım" yaz.', maxTokens: 20, timeoutMs: 20000 });
          return send(res, 200, { ok: true, reply: t.slice(0, 50) });
        } catch (e) { return send(res, 200, { ok: false, error: e.message }); }
      }
      case 'start':
        if (S.phase !== 'lobby') return send(res, 200, { ok: false, error: 'Oyun zaten başladı.' });
        fillBots();
        if (!activePlayers().length) return send(res, 200, { ok: false, error: 'Henüz katılan oyuncu yok. Botları açarak da başlatabilirsin.' });
        startRound(1); return send(res, 200, { ok: true });
      case 'close-round':
        if (S.phase === 'decision') startCountdown('Yönetici turu kapattı');
        else if (S.phase === 'countdown') closeRound();
        return send(res, 200, { ok: true });
      case 'extend':
        if (S.phase === 'decision' && S.roundEndsAt) { S.roundEndsAt = Math.max(S.roundEndsAt, now()) + clamp(Number(b.seconds) || 30, 5, 300) * 1000; bump(); }
        return send(res, 200, { ok: true });
      case 'next-round':
        if (S.phase !== 'results') return send(res, 200, { ok: false, error: 'Önce tur sonuçlanmalı.' });
        advance(); return send(res, 200, { ok: true });
      case 'pause': pauseGame(); return send(res, 200, { ok: true });
      case 'resume': resumeGame(); return send(res, 200, { ok: true });
      case 'inject': { const err = injectEvent(b); return send(res, 200, err ? { ok: false, error: err } : { ok: true }); }
      case 'next-event': {
        const base = E.EVENT_MAP[b.id];
        if (!base || base.internal) return send(res, 200, { ok: false, error: 'Geçersiz olay.' });
        const nextN = S.phase === 'lobby' ? 1 : (S.phase === 'results' ? S.round + 1 : S.round + 1);
        let target = null;
        if (base.onlyTR) target = 'TR';
        else if (base.targetable) { target = country(b.target) ? b.target : null; if (!target) return send(res, 200, { ok: false, error: 'Bu olay için hedef ülke seç.' }); }
        S.pendingEvent = mat({ id: base.id, target, title: String(b.title || '').trim().slice(0, 90) || null, desc: String(b.desc || '').trim().slice(0, 300) || null, source: 'yönetici', reason: 'Yönetici seçti.' }, { forRound: nextN });
        bump(); return send(res, 200, { ok: true });
      }
      case 'replay': {
        const mod = b.round ? { round: Number(b.round), key: String(b.key || ''), action: b.action === 'replace' ? 'replace' : 'remove', replaceId: b.replaceId, replaceTarget: b.replaceTarget } : null;
        try { return send(res, 200, replayGame(mod)); } catch (e) { console.error(e); return send(res, 200, { ok: false, error: 'Tekrar oynatma başarısız: ' + e.message }); }
      }
      case 'finish': finishGame(); return send(res, 200, { ok: true });
      case 'retry-ai-report':
        if (S.phase === 'finished') { runFinalAI(); return send(res, 200, { ok: true }); }
        return send(res, 200, { ok: false });
      case 'kick': {
        const pl = S.players[b.playerId];
        if (pl) { pl.kicked = true; if (S.countries[pl.country].playerId === pl.id) S.countries[pl.country].playerId = null; logEvent(`${pl.name} oyundan çıkarıldı`); bump(); }
        return send(res, 200, { ok: true });
      }
      case 'reset': newGame(S.settings); logEvent('Yeni oyun oluşturuldu'); return send(res, 200, { ok: true });
      case 'bots': {
        if (S.phase !== 'lobby') return send(res, 200, { ok: false, error: 'Botlar yalnızca lobide eklenip çıkarılabilir.' });
        if (b.action === 'clear') clearBots();
        else { S.settings.bots = true; fillBots(); }
        return send(res, 200, { ok: true });
      }
      case 'pc-solo': return send(res, 200, createSoloGame(b));
      case 'net': {
        if (b.netMode && ['internet', 'yerel'].includes(b.netMode)) {
          S.settings.netMode = b.netMode;
          if (CLOUD) { bump(); return send(res, 200, { ok: true }); }
          if (b.netMode === 'yerel') { stopTunnel(); tunnelProc = null; runtime.publicUrl = FIXED_URL; runtime.tunnel = { status: 'kapalı', message: 'Yerel ağ modu: internet linki kullanılmıyor.' }; }
          else if (!runtime.publicUrl) startTunnel();
        }
        if (b.lanPick != null) S.settings.lanPick = clamp(Math.round(Number(b.lanPick) || 0), 0, Math.max(0, runtime.lanUrls.length - 1));
        runtime.lanUrls = lanAddresses();
        bump(); return send(res, 200, { ok: true });
      }
      case 'retunnel': startTunnel(); return send(res, 200, { ok: true });
      default: return send(res, 404, { ok: false });
    }
  }
  return send(res, 404, { ok: false, error: 'Bulunamadı' });
}

function reportData() {
  const fin = S.final ? S.final : buildFinal();
  return { ok: true, gameId: S.gameId, seed: S.seed, createdAt: S.createdAt, phase: S.phase,
    settings: { totalRounds: S.settings.totalRounds, roundSeconds: S.settings.roundSeconds, autoPenalty: S.settings.autoPenalty, aiEnabled: aiActive(), eventMode: S.settings.eventMode, defense: S.settings.defense },
    final: Object.assign({}, fin, { awards: fin.awards.map(a => ({ ...a, flag: country(a.code).flag, country: country(a.code).name })) }),
    rounds: S.rounds.map(r => ({ n: r.n, events: r.events, shock: r.shock, news: r.news, narration: r.narration, aiUsed: r.aiUsed, supply: r.supply || null, results: Object.fromEntries(Object.entries(r.results).filter(([, R]) => !R.auto)) })),
    questions: Object.entries(S.questions || {}).flatMap(([n, map]) => Object.entries(map).flatMap(([pid, qs]) => qs.map(q => Object.assign({ code: (S.players[pid] || {}).country, player: (S.players[pid] || {}).name }, q)))),
    countries: Object.fromEntries(M.COUNTRIES.map(c => [c.code, { name: c.name, flag: c.flag, bank: c.bank, target: c.target, scenario: c.scenario }])), priorities: M.PRIORITIES,
    subsystems: D.SUBSYSTEMS, deals: (S.final ? S.final.deals : fin.deals) || [], mode: S.mode };
}

function exportCsv() {
  const dec = x => (x == null || x === '' ? '' : String(typeof x === 'number' ? r2(x) : x).replace('.', ','));
  const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""').replace(/\r?\n/g, ' ') + '"';
  const head = ['tur', 'olaylar', 'olay_kaynagi', 'ulke', 'oyuncu', 'oyuncu_turu', 'karar_verdi', 'oncelik', 'faiz', 'zorunlu_karsilik', 'yonlendirme', 'tahvil', 'kredi_siniri', 'mudahale_mlr_usd', 'gerekce', 'enflasyon_once', 'enflasyon_sonra', 'hedef', 'buyume', 'issizlik', 'kur_deger_kaybi', 'rezerv_ay', 'guvenilirlik', 'taylor_faiz',
    'savunma_eylemi', 'savunma_projesi', 'savunma_harcamasi_mlr_usd', 'ihracat_geliri_mlr_usd', 'savunma_kapasitesi', 'savunma_buyume_katkisi', 'darbogaz_alt_sistemler',
    'anlasmalar', 'ikilem', 'ikilem_karari', 'ikilem_tespit', 'ikilem_yz_tespit', 'denetci_sorusu_yaniti',
    'istikrar_puani', 'kurala_gore_puan', 'yonetisim_puani', 'iletisim_puani', 'tur_puani', 'denetci_gorusu', 'bulgu_sayisi', 'yuksek_riskli_bulgu', 'butunluk_bayraklari', 'uygulamadan_ayrilma_sn', 'ayrilma_sayisi', 'yapistirilan_karakter', 'kopyalanan_karakter', 'klavyeyle_yazilan', 'gonderim_sn', 'yz_uslubu', 'yz_ozet'];
  const rows = [head.join(';')];
  for (const r of S.rounds) for (const R of Object.values(r.results)) {
    if (R.auto) continue;
    const c = country(R.code);
    const dl = R.def && R.def.dilemma;
    const qa = ((S.questions[r.n] || {})[R.playerId] || []).map(x => x.answer).filter(Boolean).join(' | ');
    const savK = R.contrib ? (R.contrib.g.find(x => x.k === 'savunma') || {}).v : '';
    const choke = r.supply ? Object.values(r.supply).filter(x => x.excess > 0).map(x => x.name).join(' ') : '';
    const dls = S.deals.filter(d => d.resolvedRound === r.n && (d.from === R.code || d.to === R.code)).map(d => `${country(d.from).name}->${country(d.to).name} ${d.product} ${trn(d.amount)} (${d.status})`).join(' | ');
    rows.push([r.n, q((r.events || []).map(e => e.title).join(' + ')), q((r.events || []).map(e => e.source).join(' + ')), q(c.name), q(R.playerName), R.bot ? 'bot' : 'canli', R.submitted ? 'evet' : 'hayir', q(R.priority ? M.PRIORITIES[R.priority].label : ''), dec(R.dec.i), dec(R.dec.rr), q(GUIDE_TXT[R.dec.guide || 0]), q(QE_TXT[R.dec.qe || 0]), q(CREDIT_TXT[R.dec.credit || 0]), dec(R.dec.fxi), q(R.gerekce),
      dec(R.prev.pi), dec(R.next.pi), dec(c.target), dec(R.next.g), dec(R.next.u), dec(R.next.dep), dec(R.next.months), dec(R.next.cred), dec(R.taylor),
      q(R.def ? R.def.action.label : ''), q(R.def && R.def.action.project ? D.effProject(R.code, R.def.action.project).full : ''), dec(R.def ? R.def.spend : ''), dec(R.def ? R.def.exportRevenue : ''), R.cap || 0, dec(savK), q(choke),
      q(dls), q(dl ? D.DILEMMA_MAP[dl.id].title : ''), q(dl ? dl.choice : ''), dl ? (dl.detected ? 'evet' : 'hayir') : '', dl ? (dl.byAI ? 'evet' : 'hayir') : '', q(qa),
      dec(R.scores.stability), dec(R.scores.benchmark), dec(R.scores.governance), dec(R.scores.comm), dec(R.scores.total), q(R.opinion), R.findings.length, R.findings.filter(f => f.risk === 'Yüksek').length,
      q(R.findings.filter(f => f.tur === 'bütünlük').map(f => `${f.kod}:${f.risk}`).join(' ')), R.tel.away, R.tel.exits, R.tel.pasteChars, R.tel.copyChars, R.tel.typed, dec(R.tel.submitAt),
      q(R.ai && R.ai.aiStyle ? R.ai.aiStyle.level : ''), q(R.ai ? R.ai.summary : '')].join(';'));
  }
  return rows.join('\r\n');
}


async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    const f = STATIC[url.pathname];
    if (f) {
      const data = fs.readFileSync(path.join(APP_DIR, 'public', f));
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
      return res.end(data);
    }
    send(res, 404, 'Bulunamadı', { 'content-type': 'text/plain; charset=utf-8' });
  } catch (e) {
    console.error('İstek hatası:', e.message);
    if (!res.headersSent) send(res, 400, { ok: false, error: 'İstek işlenemedi.' });
  }
}

// ---------------- Ağ / tünel ----------------
function lanAddresses() {
  const out = [];
  for (const [name, arr] of Object.entries(os.networkInterfaces())) {
    for (const a of arr || []) {
      if (a.family === 'IPv4' && !a.internal && !/^169\.254/.test(a.address) && !/vEthernet|VirtualBox|VMware|docker|WSL/i.test(name)) out.push(`http://${a.address}:${PORT}`);
    }
  }
  return out;
}
let tunnelProc = null;
function findCloudflared() {
  const exe = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
  for (const pth of [path.join(DATA_DIR, exe), path.join(DATA_DIR, 'bin', exe), path.join(APP_DIR, exe)]) if (fs.existsSync(pth)) return pth;
  return 'cloudflared';
}
function startTunnel(proto) {
  if (CLOUD || FIXED_URL) { runtime.tunnel = { status: 'hazır', message: CLOUD ? 'Bulut sunucusu: kalıcı link' : 'Sabit link' }; return; }
  if (process.env.FED_NO_TUNNEL === '1') { runtime.tunnel = { status: 'kapalı', message: 'Tünel devre dışı' }; return; }
  if (tunnelProc) { try { tunnelProc.kill(); } catch (_) { /* yok */ } tunnelProc = null; }
  runtime.publicUrl = null;
  runtime.tunnel = { status: 'bağlanıyor', message: 'İnternet linki oluşturuluyor…' };
  if (S) bump();
  let bin = findCloudflared();
  let proc;
  try {
    proc = spawn(bin, ['tunnel', '--no-autoupdate'].concat(proto ? ['--protocol', proto] : []).concat(['--url', `http://127.0.0.1:${PORT}`]), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) { runtime.tunnel = { status: 'hata', message: 'Tünel programı başlatılamadı: ' + e.message }; if (S) bump(); return; }
  tunnelProc = proc;
  const timer = setTimeout(() => {
    if (!runtime.publicUrl && tunnelProc === proc) {
      // Bazı ağlar QUIC (UDP) bağlantısını engeller: bir kez HTTP/2 ile tekrar dene
      if (!proto) { try { proc.kill(); } catch (_) { /* yok */ } tunnelProc = null; startTunnel('http2'); runtime.tunnel.message = 'İlk deneme başarısız; HTTP/2 ile yeniden deneniyor…'; bump(); return; }
      runtime.tunnel = { status: 'hata', message: 'İnternet linki oluşturulamadı. Ağ (kurum ağı, güvenlik duvarı) tünel bağlantısını engelliyor olabilir.' }; bump();
    }
  }, 45000);
  const onData = buf => {
    const found = (String(buf).match(/https:\/\/[-a-z0-9]+\.trycloudflare\.com/g) || []).filter(u => !/\/\/api\./.test(u));
    const m = found.length ? [found[0]] : null;
    if (m && !runtime.publicUrl && tunnelProc === proc) {
      runtime.publicUrl = m[0];
      runtime.tunnel = { status: 'hazır', message: 'İnternet linki hazır' };
      clearTimeout(timer);
      console.log('\n  İnternet linki (oyuncular için): ' + m[0] + '\n');
      if (S) bump();
    }
  };
  proc.stdout.on('data', onData); proc.stderr.on('data', onData);
  proc.on('error', e => {
    clearTimeout(timer);
    if (tunnelProc !== proc) return;
    runtime.tunnel = { status: 'hata', message: e.code === 'ENOENT' ? 'cloudflared programı bulunamadı (oyun dosyasıyla aynı klasörde olmalı).' : 'Tünel hatası: ' + e.message };
    if (S) bump();
  });
  proc.on('exit', code => {
    if (tunnelProc !== proc) return;
    clearTimeout(timer); tunnelProc = null;
    if (runtime.tunnel.status !== 'hata') {
      runtime.publicUrl = null;
      if (!proto) { startTunnel('http2'); return; }
      runtime.tunnel = { status: 'hata', message: `Tünel kapandı (kod ${code}). "Yeniden dene" ile tekrar başlatabilirsin.` };
    }
    if (S) bump();
  });
}
function stopTunnel() { if (tunnelProc) { try { tunnelProc.kill(); } catch (_) { /* yok */ } } }
process.on('exit', stopTunnel);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stopTunnel(); process.exit(0); });

function openBrowser(u) {
  if (process.env.FED_NO_BROWSER === '1') return;
  const cmd = process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`;
  exec(cmd, () => { /* yok say */ });
}

// İnternet erişimi (YZ için) ve yerel ağ adresleri periyodik olarak kontrol edilir
function checkInternet() {
  if (process.env.ANTHROPIC_BASE_URL) { runtime.internet = true; return; }
  dns.lookup('api.anthropic.com', err => { const v = !err; if (runtime.internet !== v) { runtime.internet = v; if (S) bump(); } });
}
setInterval(checkInternet, 45000);
setInterval(() => {
  if (CLOUD) return;
  const l = lanAddresses();
  if (l.join(',') !== runtime.lanUrls.join(',')) { runtime.lanUrls = l; if (S) bump(); }
}, 15000);

// ---------------- Başlat ----------------
if (!IS_MAIN_ROOM || !loadGame()) newGame();
if (process.env.FED_HOST_KEY) runtime.hostKey = String(process.env.FED_HOST_KEY).trim();
else if (CLOUD) runtime.hostKey = rid(5); // bulutta şifre verilmediyse rastgele üretilir ve günlüğe yazılır
if (ROOM) runtime.hostKey = ROOM === 'm' && WT.workerData.hostKey ? WT.workerData.hostKey : rid(12);
if (CLOUD) S.settings.netMode = 'internet';
// Oda (iş parçacığı) modu: istekler ana süreçten mesajla gelir
function reportStat() {
  if (!ROOM || statTimer) return;
  statTimer = setTimeout(() => {
    statTimer = null;
    const own = S.pcOwner && S.players[S.pcOwner];
    WT.parentPort.postMessage({ type: 'stat', stat: { pin: S.pin, phase: S.phase, mode: S.mode, round: S.round, totalRounds: S.settings.totalRounds, humans: humans().length,
      players: humans().map(p => p.name + ' (' + country(p.country).name + ')').slice(0, 6), owner: own ? own.name : null } });
  }, 300);
}
if (ROOM) {
  WT.parentPort.on('message', m => {
    if (m.type === 'repin') { S.pin = String(100000 + crypto.randomInt(900000)); bump(); return; }
    if (m.type !== 'req') return;
    const req = { method: m.method, url: m.url, headers: m.headers || {}, socket: { remoteAddress: m.ip || '' }, _raw: m.body ? Buffer.from(m.body) : Buffer.alloc(0) };
    const res = { headersSent: false, _status: 200, _h: {},
      writeHead(code, hd) { this._status = code; Object.assign(this._h, hd || {}); this.headersSent = true; },
      setHeader(k, v) { this._h[k] = v; },
      end(body) { WT.parentPort.postMessage({ type: 'res', id: m.id, status: this._status, headers: this._h, body: body == null ? '' : (Buffer.isBuffer(body) ? body : String(body)) }); } };
    handler(req, res);
  });
  checkInternet();
  reportStat();
}
const server = ROOM ? null : http.createServer(handler);
if (server) server.keepAliveTimeout = 65000;
function listen(attempt) {
  server.once('error', e => {
    if (e.code === 'EADDRINUSE' && attempt < 15 && !process.env.PORT && !CLOUD) { PORT++; listen(attempt + 1); }
    else { console.error('Sunucu başlatılamadı:', e.message); process.exit(1); }
  });
  server.listen(PORT, '0.0.0.0', () => {
    if (CLOUD) {
      runtime.tunnel = { status: 'hazır', message: 'Bulut sunucusu: kalıcı link' };
      console.log('FED OYUNU ' + VERSION + ' bulut modunda çalışıyor (port ' + PORT + ').');
      console.log('Oyun linki    : ' + (runtime.publicUrl || '(PUBLIC_URL tanımlı değil)'));
      console.log('Yönetici      : ' + (runtime.publicUrl || '') + '/yonetici');
      console.log(process.env.FED_HOST_KEY ? 'Yönetici şifresi FED_HOST_KEY ortam değişkeninden alındı.' : 'Yönetici şifresi (FED_HOST_KEY tanımlanmadığı için rastgele üretildi): ' + runtime.hostKey);
      if (process.env.FED_HOST_KEY && runtime.hostKey.length < 6) console.log('UYARI: Yönetici şifresi çok kısa; en az 8 karakter önerilir.');
      checkInternet();
      return;
    }
    runtime.lanUrls = lanAddresses();
    const hostUrl = `http://localhost:${PORT}/yonetici?key=${runtime.hostKey}`;
    console.log('==============================================================');
    console.log('  FED OYUNU ' + VERSION + ' - Savunma Sanayii ve Para Politikası Simülasyonu');
    console.log('==============================================================');
    console.log('  Yönetici paneli : ' + hostUrl);
    console.log('  Oyun PIN        : ' + S.pin);
    if (runtime.lanUrls.length) console.log('  Yerel ağ        : ' + runtime.lanUrls.join('  '));
    console.log(S.settings.netMode === 'yerel' ? '  Yerel ağ modu: internet linki kullanılmıyor.' : '  İnternet linki oluşturuluyor... (yönetici panelinde görünecek)');
    console.log('  Oyun sürerken BU PENCEREYİ KAPATMA.');
    console.log('==============================================================');
    if (S.settings.netMode === 'yerel') runtime.tunnel = { status: 'kapalı', message: 'Yerel ağ modu: internet linki kullanılmıyor.' };
    else startTunnel();
    checkInternet();
    openBrowser(hostUrl);
  });
}
if (server) listen(0);
