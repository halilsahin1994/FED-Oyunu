'use strict';
// Bulut sürümü: her oyun kendi "odasında" (ayrı bir iş parçacığında) çalışır.
// Ana oda (m) yönetici panelinin oyunudur; "Yeni oyun başlat" her seferinde yeni bir oda açar.
// Ana süreç statik dosyaları dağıtır ve her isteği jetonun/PIN'in/ekran anahtarının ait olduğu odaya yönlendirir.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const { STATIC, MIME } = require('./statik');
const M = require('./model');

function master(o) {
  const rooms = new Map();
  const pins = new Map();
  const MAX_ROOMS = Math.max(2, Number(process.env.FED_MAX_ROOMS) || 8);
  const COUNTRIES = M.COUNTRIES.map(c => ({ code: c.code, name: c.name, flag: c.flag }));
  let seq = 0;

  function spawn(id) {
    const w = new Worker(o.file, { workerData: { room: id, hostKey: id === 'm' ? o.hostKey : null }, resourceLimits: { maxOldGenerationSizeMb: 128 } });
    const r = { id, w, pending: new Map(), created: Date.now(), lastReq: Date.now(), stat: {} };
    w.on('message', m => {
      if (m.type === 'res') { const cb = r.pending.get(m.id); if (cb) { r.pending.delete(m.id); cb(m); } return; }
      if (m.type === 'stat') {
        r.stat = m.stat || {};
        for (const [k, v] of pins) if (v === id) pins.delete(k);
        const pin = r.stat.pin;
        if (pin) { if (pins.has(pin) && pins.get(pin) !== id) w.postMessage({ type: 'repin' }); else pins.set(pin, id); }
      }
    });
    w.on('error', e => console.error('Oda hatası (' + id + '):', e.message));
    w.on('exit', () => {
      for (const cb of r.pending.values()) cb({ status: 503, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ ok: false, error: 'Oyun odası kapandı.' }) });
      if (rooms.get(id) === r) rooms.delete(id);
      for (const [k, v] of pins) if (v === id) pins.delete(k);
      if (id === 'm' && !r.stopping) { console.error('Ana oda kapandı; yeniden başlatılıyor.'); setTimeout(() => rooms.set('m', spawn('m')), 1000); }
    });
    rooms.set(id, r);
    return r;
  }
  function stopRoom(r) { r.stopping = true; r.w.terminate(); rooms.delete(r.id); for (const [k, v] of pins) if (v === r.id) pins.delete(k); }
  function idleOf(r) { return Date.now() - r.lastReq; }
  // Boşta odaları kapat: 30 dk istek yok; bitmiş ve 10 dk sessiz; canlı oyuncusu kalmamış ve 5 dk sessiz
  setInterval(() => {
    for (const r of [...rooms.values()]) {
      if (r.id === 'm') continue;
      const idle = idleOf(r), st = r.stat || {};
      if (idle > 30 * 60000 || (st.phase === 'finished' && idle > 10 * 60000) || (st.humans === 0 && idle > 5 * 60000)) stopRoom(r);
    }
  }, 60000);
  function canCreate() {
    if (rooms.size < MAX_ROOMS) return true;
    const cand = [...rooms.values()].filter(r => r.id !== 'm' && (r.stat.phase === 'finished' || r.stat.humans === 0 || idleOf(r) > 5 * 60000)).sort((a, b) => b.lastReq - a.lastReq).pop();
    if (cand) { stopRoom(cand); return true; }
    return false;
  }
  function newRoom() {
    let id; do { id = 'r' + crypto.randomBytes(3).toString('hex'); } while (rooms.has(id));
    return spawn(id);
  }

  const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const ipOf = req => String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
  function readRaw(req) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', ch => { size += ch.length; if (size > 128 * 1024) { reject(new Error('too big')); req.destroy(); } else chunks.push(ch); });
      req.on('end', () => resolve(Buffer.concat(chunks))); req.on('error', reject);
    });
  }
  function forward(r, method, url, headers, body, ip) {
    return new Promise(resolve => {
      const id = ++seq;
      const t = setTimeout(() => { r.pending.delete(id); resolve({ status: 504, headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify({ ok: false, error: 'Sunucu yanıt vermedi.' }) }); }, 30000);
      r.pending.set(id, m => { clearTimeout(t); resolve(m); });
      r.lastReq = Date.now();
      r.w.postMessage({ type: 'req', id, method, url, headers, body, ip });
    });
  }
  function write(res, out) {
    res.writeHead(out.status || 200, out.headers || {});
    res.end(typeof out.body === 'string' ? out.body : Buffer.from(out.body || ''));
  }
  // Jeton, ekran anahtarı: "<oda>_<rastgele>". Ön eki olmayan eski jetonlar ana odaya gider.
  const prefixRoom = t => { const m = /^(m|r[0-9a-f]{6})_/.exec(String(t || '')); if (!m) return 'm'; return rooms.has(m[1]) ? m[1] : null; };
  const isHost = (req, url) => (req.headers['x-host-key'] || url.searchParams.get('key')) === o.hostKey;

  async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    try {
      if (!p.startsWith('/api/')) {
        const f = STATIC[p];
        if (!f) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Bulunamadı'); }
        const data = fs.readFileSync(path.join(o.appDir, 'public', f));
        res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
        return res.end(data);
      }
      if (p === '/api/health') return json(res, 200, { ok: true, version: o.version, rooms: rooms.size });
      if (p === '/api/lobbyinfo') return json(res, 200, { ok: true, cloud: true, multi: true, soloAllowed: rooms.size < MAX_ROOMS || [...rooms.values()].some(r => r.id !== 'm' && (r.stat.phase === 'finished' || r.stat.humans === 0)), countries: COUNTRIES });
      const ip = ipOf(req);
      const headers = { 'content-type': req.headers['content-type'] || '', 'x-host-key': req.headers['x-host-key'] || '', 'x-forwarded-for': ip };
      const body = req.method === 'POST' ? await readRaw(req) : null;
      let js = {};
      if (body && body.length) { try { js = JSON.parse(body.toString('utf8')); } catch (_) { /* yok */ } }
      // Yeni oyun: her seferinde yeni oda
      if (p === '/api/solo' || (p === '/api/host/pc-solo' && isHost(req, url))) {
        if (!canCreate()) return json(res, 200, { ok: false, error: 'Sunucu şu an dolu: aynı anda en fazla ' + (MAX_ROOMS - 1) + ' ayrı oyun oynanabiliyor. Birkaç dakika sonra tekrar dene.' });
        const r = newRoom();
        return write(res, await forward(r, 'POST', '/api/solo', headers, body, ip));
      }
      if (p === '/api/rooms' || p === '/api/rooms/close') {
        if (!isHost(req, url)) return json(res, 403, { ok: false, error: 'Yönetici şifresi geçersiz.' });
        if (p === '/api/rooms/close') { const r = rooms.get(js.id); if (r && r.id !== 'm') stopRoom(r); return json(res, 200, { ok: true }); }
        return json(res, 200, { ok: true, max: MAX_ROOMS, rooms: [...rooms.values()].map(r => ({ id: r.id, main: r.id === 'm', created: r.created, idleSec: Math.round(idleOf(r) / 1000), ...r.stat })) });
      }
      let target = 'm';
      const tok = url.searchParams.get('token') || js.token;
      const dk = url.searchParams.get('d');
      if (tok) {
        const t = prefixRoom(tok);
        if (t === null) return json(res, 200, { ok: false, needJoin: true, error: 'Bu oyun sona erdi ya da kapandı. Yeni oyun başlatabilir ya da başka bir oyuna katılabilirsin.' });
        target = t;
      } else if (dk) target = prefixRoom(dk) || 'm';
      else if (js.pin) target = pins.get(String(js.pin).trim()) || 'm';
      const r = rooms.get(target) || rooms.get('m');
      return write(res, await forward(r, req.method, req.url, headers, body, ip));
    } catch (e) {
      console.error('İstek hatası:', e.message);
      if (!res.headersSent) json(res, 400, { ok: false, error: 'İstek işlenemedi.' });
    }
  }

  spawn('m');
  const server = http.createServer(handler);
  server.keepAliveTimeout = 65000;
  server.listen(o.port, '0.0.0.0', () => {
    console.log('FED OYUNU ' + o.version + ' bulut modunda çalışıyor (port ' + o.port + '), aynı anda en fazla ' + (MAX_ROOMS - 1) + ' ayrı oyun.');
    console.log('Oyun linki    : ' + (o.publicUrl || '(PUBLIC_URL tanımlı değil)'));
    console.log('Yönetici      : ' + (o.publicUrl || '') + '/yonetici');
    console.log(process.env.FED_HOST_KEY ? 'Yönetici şifresi FED_HOST_KEY ortam değişkeninden alındı.' : 'Yönetici şifresi (FED_HOST_KEY tanımlanmadığı için rastgele üretildi): ' + o.hostKey);
  });
}
module.exports = { master };
