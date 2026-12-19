'use strict';
// Sinevizyon ekranı: dünya haritası üzerinde lobi, karar, tur yayını ve final.
(function () {
  const { h, $, clear, fmt, poller, serverNow, lineChart, chartDefs, fmtClock, opinionBadge, riskBadge } = FO;
  const app = $('#app'), conn = $('#conn'), overlay = $('#overlay'), ctrl = $('#ctrl');
  const qs = new URLSearchParams(location.search);
  const dkey = qs.get('d') || '', hkey = qs.get('key') || '';
  const auth = dkey ? 'd=' + encodeURIComponent(dkey) : 'key=' + encodeURIComponent(hkey);
  let D = null, scr = null;
  let localSfx = true, localVoice = true, localMusic = true, lastTickSec = null, lastCd = null;
  const seenEvents = new Set(); let firstData = true, narratedFinal = false, playedRound = 0;

  function joinUrl() { return D.joinBase ? D.joinBase + '/?pin=' + D.pin : null; }
  function qrImg(cls) { return h('img', { class: cls || '', alt: 'Katılım karekodu', src: '/api/display/qr.svg?' + auth + '&text=' + encodeURIComponent(joinUrl()) }); }

  // ---------- Ses ve müzik kontrolleri ----------
  function applyAudio() {
    SES.setSfx(localSfx && (!D || D.flow.sfx)); SES.setVoice(localVoice && (!D || D.flow.narration)); SES.setMusic(localMusic && (!D || D.flow.music !== false));
    renderCtrl();
  }
  function renderCtrl() {
    clear(ctrl).append(
      h('button', { onclick: () => { localSfx = !localSfx; applyAudio(); }, title: 'Ses efektleri (M)' }, SES.sfx ? '🔊' : '🔇'),
      h('button', { onclick: () => { localVoice = !localVoice; applyAudio(); }, title: 'Seslendirme (N)' }, SES.voice ? '🗣️' : '🤐'),
      h('button', { onclick: () => { localMusic = !localMusic; applyAudio(); }, title: 'Müzik (B)' }, SES.musicOn ? '🎵' : '🎵̸'),
      h('button', { onclick: () => { if (scr && scr.replay) scr.replay(); }, title: 'Tur yayınını tekrar oynat (R)' }, '🔁'),
      h('button', { onclick: toggleFs, title: 'Tam ekran (F)' }, '⛶'));
  }
  function toggleFs() { if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); else document.exitFullscreen(); }
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (k === 'm') { localSfx = !localSfx; applyAudio(); }
    if (k === 'n') { localVoice = !localVoice; applyAudio(); }
    if (k === 'b') { localMusic = !localMusic; applyAudio(); }
    if (k === 'f') toggleFs();
    if (k === 'r' && scr && scr.replay) scr.replay();
  });
  function showUnlock() {
    overlay.className = 'ov show unlock';
    clear(overlay).appendChild(h('div', { class: 'ovbox' }, h('div', { style: { fontSize: '4rem' } }, '🌍'), h('h1', null, 'Fed Oyunu · Sinevizyon'),
      h('p', { class: 'muted', style: { fontSize: '1.2rem' } }, 'Ses efektleri, müzik ve spiker anlatımı için başlat. (Tarayıcılar sesi ancak bir tıklamadan sonra açar.)'),
      h('button', { class: 'btn primary big', style: { fontSize: '1.4rem', padding: '18px 34px' }, onclick: () => { SES.unlock(); applyAudio(); toggleFs(); afterUnlock(); setMusicForPhase(); if (!ovQueue.length) setTimeout(() => SES.say('Hoş geldiniz! Fed Oyunu başlıyor! Heyecan dorukta!'), 300); } }, '🔊 Sesli sunumu başlat'),
      h('div', { style: { height: '10px' } }), h('button', { class: 'btn ghost', onclick: () => { afterUnlock(); } }, 'Sessiz devam et'), FO.voicePicker()));
  }
  function hideOverlay() { overlay.className = 'ov'; clear(overlay); }
  function setMusicForPhase() {
    if (!D) return;
    const m = { lobby: 'sakin', decision: 'gergin', countdown: 'gergin', processing: 'gergin', results: 'aksiyon', finished: 'sakin' }[D.phase] || 'off';
    SES.music(D.paused ? 'sakin' : m);
  }

  // ---------- Son dakika katmanı ----------
  const ovQueue = []; let ovBusy = false, unlocked = false;
  function queueBreaking(e) { ovQueue.push(e); if (!ovBusy && unlocked) nextBreaking(); }
  function afterUnlock() { unlocked = true; hideOverlay(); if (!ovBusy && ovQueue.length) setTimeout(nextBreaking, 300); }
  function nextBreaking() {
    const e = ovQueue.shift();
    if (!e) { ovBusy = false; return; }
    ovBusy = true;
    const good = e.tone === 'olumlu';
    overlay.className = 'ov show breaking' + (good ? ' good' : '') + (e.milli ? ' tr' : '');
    clear(overlay).appendChild(h('div', { class: 'ovbox' }, h('div', { class: 'brk' }, e.milli ? '🇹🇷 YERLİ VE MİLLİ · MÜJDE' : e.injected ? '⚡ SON DAKİKA' : good ? '🟢 İYİ HABER · TUR ' + D.round : '📰 TUR ' + D.round + ' · BU ÇEYREĞİN GELİŞMESİ'),
      e.milli ? h('div', { style: { marginTop: '18px' } }, Harita.iconSvg(e.milli.project, 150, '#ffd36b')) : h('div', { style: { fontSize: '5rem', marginTop: '18px' } }, e.icon || '📰'),
      h('h1', { class: 'brk-title' }, e.title), h('p', { class: 'brk-desc' }, e.desc), e.source === 'yönetici' ? h('div', { class: 'muted' }, '🎬 Oyun yöneticisi ekledi') : h('div', { class: 'muted' }, '🎲 Otomatik senaryo')));
    SES.play(e.milli ? 'fanfare' : e.injected ? 'siren' : good ? 'success' : 'breaking');
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      setTimeout(() => { hideOverlay(); if (scr && scr.onEvent) scr.onEvent(e); setTimeout(nextBreaking, 400); }, 1200);
    };
    setTimeout(() => SES.say((e.milli ? 'Müjde, müjde! ' : e.injected ? 'Son dakika, son dakika! ' : good ? 'Güzel haber! ' : 'Tur ' + D.round + ' başlıyor! ') + e.title + '! ' + e.desc + (e.milli ? ' Tebrikler Türkiye!' : ''), { onend: finish, tr: !!e.milli }), 900);
    setTimeout(finish, 16000);
  }
  function checkEvents() {
    if (!D || (D.phase !== 'decision' && D.phase !== 'countdown')) return;
    for (const e of D.events || []) {
      if (!e.key || seenEvents.has(e.key) || e.ongoing) continue;
      seenEvents.add(e.key);
      const fresh = e.at && serverNow() - e.at < 45000;
      if (!firstData || fresh) queueBreaking(e);
    }
  }

  // ---------- Ortak parçalar ----------
  function header(right) {
    return h('div', { class: 'hdr' }, h('div', { class: 'brand' }, h('span', { class: 'logo' }, '🌍'), 'FED OYUNU · Savunma ve Para Politikası'),
      h('div', { class: 'mid' }, D.phase === 'lobby' ? 'Katılım açık' : D.phase === 'finished' ? 'Oyun bitti' : 'Tur ' + D.round + ' / ' + D.totalRounds), right || h('span'));
  }
  const W = () => (D.world && D.world.players) || [];
  function mapKey() {
    return h('div', { class: 'mapkey' }, Object.entries(Harita.STATUS).map(([k, x]) => h('span', null, h('b', { style: { background: x.color } }), x.icon + ' ' + x.label)),
      h('span', null, h('b', { style: { background: '#243860' } }), 'Oyuncusuz ülke'), h('span', null, '★ Altın bölge: enflasyon hedefe ±1 puan, büyüme %1 üzeri'));
  }
  function feedItem(text, cls) { return h('div', { class: 'fi ' + (cls || '') }, text); }

  function render() {
    const k = D.phase + ':' + D.round + (D.phase === 'finished' ? ':' + (D.final ? D.final.items.length : 0) : '');
    if (!scr || scr.key !== k) {
      if (scr && scr.destroy) scr.destroy();
      scr = ({ lobby: lobbyScreen, decision: decisionScreen, countdown: countdownScreen, processing: processingScreen, results: resultsScreen, finished: finishedScreen }[D.phase] || lobbyScreen)();
      scr.key = k;
      setMusicForPhase();
    } else if (scr.update) scr.update();
  }

  // ---------- Lobi: katılan ülkeler haritada yanar ----------
  function lobbyScreen() {
    const pill = h('span', { class: 'pill', style: { fontSize: '1.2rem' } });
    const mapBox = h('div', { class: 'mapwrap' });
    const plist = h('div', { class: 'chips' });
    const urlEl = h('div', { class: 'url', style: { marginTop: '8px' } });
    const qrWrap = h('div', { class: 'qrbox' });
    clear(app).append(header(pill), h('div', { class: 'lobby2' },
      h('div', null, h('div', { class: 'card' }, h('div', { class: 'muted' }, 'Oyun PIN\'i'), h('div', { class: 'pinbig' }, D.pin)), qrWrap,
        h('div', { class: 'card steps' }, h('div', null, '① Telefon kamerasıyla karekodu okut'), h('div', null, '② PIN\'i ve adını yaz'), h('div', null, '③ Ülkeni seç'), urlEl)),
      h('div', null, h('div', { class: 'card', style: { padding: '8px' } }, mapBox), plist)));
    let map = null, known = null, lastQr = '';
    Harita.create(mapBox, { mode: 'lobby' }).then(m => { map = m; update(); });
    function update() {
      const hum = D.players.filter(p => !p.bot).length, bots = D.players.filter(p => p.bot).length;
      pill.textContent = hum + ' / ' + D.maxPlayers + ' oyuncu' + (bots ? ' · ' + bots + ' bot' : '');
      const t = D.tunnel || {};
      urlEl.textContent = D.joinBase || (t.status === 'bağlanıyor' ? 'İnternet linki hazırlanıyor…' : '⚠ İnternet linki yok: yönetici panelinden yeniden deneyin ya da 📶 yerel ağ moduna geçin.');
      const qk = joinUrl(); if (qk !== lastQr) { lastQr = qk; clear(qrWrap); if (qk) qrWrap.appendChild(qrImg()); }
      clear(plist).append(...D.players.map(p => h('span', { class: 'chip' + (p.bot ? ' bot' : '') }, p.flag + ' ' + p.country + ' · ' + p.name)));
      if (!map) return;
      map.update(W().map(p => Object.assign({}, p, { locked: false })), 'lobby');
      const codes = W().map(p => p.code);
      if (known) for (const c of codes) if (!known.includes(c)) { map.stamp(c, '✅', null, { size: 60 }); map.pulse(c, '#5ee0a0', 2); SES.play('join'); }
      known = codes;
    }
    return { update };
  }

  // ---------- Karar: kim kararını verdi, bekleyen anlaşmalar ----------
  function decisionScreen() {
    const timerEl = h('div', { class: 'bigtimer' }, '–:––');
    const evrow = h('div', { class: 'evrow' });
    const mapBox = h('div', { class: 'mapwrap' });
    const feed = h('div', { class: 'feed' });
    const lockPill = h('div', { class: 'pill', style: { fontSize: '1.1rem' } });
    const title = h('h2', { style: { margin: 0 } });
    clear(app).append(header(timerEl), evrow,
      h('div', { class: 'res2' }, h('div', { class: 'mainpanel map' }, h('div', { class: 'spread', style: { margin: '0 0 8px' } }, title, lockPill), mapBox, mapKeyDecision()),
        h('div', { class: 'side' }, h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '📡 Canlı akış'), feed))),
      h('div', { class: 'corner' }, joinUrl() ? qrImg() : null, h('div', null, h('div', { class: 'small muted' }, 'Geç katılım'), h('div', { style: { fontWeight: 900, fontSize: '1.4rem' } }, D.pin))));
    let map = null, locked = null, dealsSeen = new Set();
    const items = [];
    Harita.create(mapBox, { mode: 'decision' }).then(m => { map = m; update(); });
    function addFeed(text, cls) { items.unshift(feedItem(text, cls)); if (items.length > 10) items.pop(); clear(feed).append(...items); }
    function mapKeyDecision() { return h('div', { class: 'mapkey' }, h('span', null, h('b', { style: { background: '#2d5cb5' } }), '⏳ Düşünüyor'), h('span', null, h('b', { style: { background: '#2f9e6c' } }), '🔒 Kararını verdi'), h('span', null, h('b', { style: { background: '#243860' } }), 'Oyuncusuz ülke')); }
    function update() {
      clear(evrow).append(...(D.events || []).map(e => h('div', { class: 'card shockbig' + (e.injected ? ' inj' : '') + (e.tone === 'olumlu' ? ' good' : '') }, h('div', { class: 'muted' }, (e.icon || '📰') + ' ' + (e.injected ? 'Son dakika' : 'Bu çeyreğin gelişmesi')), h('div', { class: 't' }, e.title), h('div', null, e.desc))));
      const done = W().filter(p => p.locked).length;
      title.textContent = D.paused ? '⏸ Oyun duraklatıldı' : 'Merkez bankaları karar veriyor…';
      lockPill.textContent = '🔒 ' + done + ' / ' + W().length + ' kararını verdi';
      if (!map) return;
      map.update(W(), 'decision');
      map.setZones(Harita.zonesOf(D.events));
      const now = W().filter(p => p.locked).map(p => p.code);
      if (locked) for (const c of now) if (!locked.includes(c)) { const p = W().find(x => x.code === c); map.stamp(c, '🔒', null, { size: 54 }); SES.play('lock'); addFeed('🔒 ' + p.flag + ' ' + p.country + ' kararını verdi' + (p.bot ? ' (bot)' : ''), 'k-lock'); }
      else if (!locked) for (const p of W().filter(x => x.locked)) addFeed('🔒 ' + p.flag + ' ' + p.country + ' kararını verdi', 'k-lock');
      locked = now;
      for (const d of (D.world.deals || []).filter(x => x.status === 'bekliyor' && x.round === D.round)) {
        if (dealsSeen.has(d.id)) continue; dealsSeen.add(d.id);
        const a = W().find(p => p.code === d.from), b = W().find(p => p.code === d.to);
        if (a && b) addFeed(`🤝 ${a.flag} ${a.country}, ${b.flag} ${b.country} ülkesine ${d.product} teklif etti (${fmt(d.amount, 1)} mlr $)`, 'k-anlasma');
      }
    }
    function onEvent(e) { if (map && e.target) { map.pulse(e.target, e.tone === 'olumlu' ? '#3fdf9f' : '#ff5d6c', 3); map.stamp(e.target, e.icon || '⚡', null, { size: 80 }); } else if (map) map.flash(e.tone === 'olumlu' ? '#3fdf9f' : '#ff9d3c'); }
    const tick = setInterval(() => {
      if (D.paused) { timerEl.textContent = '⏸'; timerEl.classList.remove('low'); return; }
      const left = D.roundEndsAt - serverNow();
      timerEl.textContent = fmtClock(left);
      timerEl.classList.toggle('low', left < 20000);
      const sec = Math.ceil(left / 1000);
      if (sec <= 10 && sec > 0 && sec !== lastTickSec) { lastTickSec = sec; SES.play('tick'); }
    }, 250);
    return { update, onEvent, destroy() { clearInterval(tick); } };
  }
  function countdownScreen() {
    lastCd = null;
    const num = h('div', { class: 'cdown' }, '');
    clear(app).append(header(), h('div', { class: 'center', style: { marginTop: '10vh' } }, h('h1', { style: { fontSize: '2.4rem' } }, '⏳ ' + (D.countdownReason || 'Süre doldu')), num, h('p', { class: 'muted', style: { fontSize: '1.4rem' } }, 'Kararlar kilitleniyor…')));
    const t = setInterval(() => {
      const sec = Math.max(0, Math.ceil((D.countdownEndsAt - serverNow()) / 1000));
      num.textContent = sec > 0 ? sec : '🚀';
      if (sec !== lastCd) { lastCd = sec; SES.play(sec > 0 ? 'beep' : 'go'); }
    }, 200);
    return { destroy() { clearInterval(t); } };
  }
  function processingScreen() {
    const msg = h('h1');
    clear(app).append(header(), h('div', { class: 'center', style: { marginTop: '18vh' } }, h('div', { class: 'spinner', style: { width: '90px', height: '90px' } }), msg,
      h('p', { class: 'muted', style: { fontSize: '1.2rem' } }, 'Kararlar ekonomiye yansıtılıyor, savunma projeleri ilerliyor, anlaşmalar imzalanıyor, denetim bulguları hazırlanıyor.')));
    const update = () => { msg.textContent = '🤖 ' + ((D.processing && D.processing.message) || 'Kararlar işleniyor…'); };
    update();
    return { update };
  }

  // ---------- Sonuçlar: harita üzerinde tur yayını, sonra paneller ----------
  function resultsScreen() {
    const nextEl = h('div', { class: 'bigtimer small' }, '');
    const tag = h('span', { class: 'pill metric-tag' }, '');
    const main = h('div', { class: 'mainpanel' });
    const race = h('div', { class: 'race' });
    const feed = h('div', { class: 'feed grid2' });
    clear(app).append(header(h('div', { class: 'row' }, tag, nextEl)),
      h('div', { class: 'res2' }, main,
        h('div', { class: 'side' }, h('div', { class: 'card' }, h('h2', { style: { marginTop: 0 } }, '🏁 Sıralama'), race))),
      D.lastRound && D.lastRound.news ? h('div', { class: 'ticker' }, h('div', { class: 'tk' }, '📰 ' + D.lastRound.news + (D.lastRound.narration ? '   ·   🎙️ ' + D.lastRound.narration : ''))) : null);
    const finalP = W();
    const preP = finalP.map(p => Object.assign({}, p, { pi: p.prevPi != null ? p.prevPi : p.pi, g: p.prevG != null ? p.prevG : p.g, total: p.total - (p.last || 0), last: null }));
    let map = null, rot = null, idx = 0, tok = { stop: false };
    const caption = h('div', { class: 'caption' }, '');
    const mapBox = h('div', { class: 'mapwrap' });
    const mapHold = h('div', { class: 'mapholder' }, mapBox);
    const mapPanel = h('div', null, mapHold, caption, feed, mapKey());
    const PANELS = [['🌍 Dünya haritası: tüm ülkelerin durumu', () => mapPanel], ['🔍 Denetim masası: tüm ülkeler', auditPanel], ['🛡️ Savunma sanayii ve tedarik zinciri', defensePanel], ['📈 Ülke grafikleri: enflasyon ve faiz', gridPanel]];
    // Denetim masası: bu tur tüm ülkelerin denetim sonucu (Türkiye dahil herkes aynı kurallarla)
    function auditPanel() {
      const A = D.world && D.world.audit;
      if (!A) return h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Denetim verisi yok.'));
      return h('div', { class: 'card auditpanel' },
        h('div', { class: 'grid4' }, h('div', null, h('b', null, A.scanned), ' ülke tarandı'), h('div', null, h('b', null, A.irregular.length), ' usulsüzlük'), h('div', null, h('b', null, A.riskyCount), ' yüksek riskli bulgu'), h('div', null, h('b', null, A.clean), ' ülke temiz')),
        A.irregular.length ? A.irregular.slice(0, 3).map(x => h('div', { class: 'irrbox', style: { marginTop: '10px' } }, h('div', { style: { fontWeight: 900, fontSize: '1.3rem' } }, '🚨 ' + x.flag + ' ' + x.name + ' · ' + x.short), FO.explainBlock(x)))
          : h('p', { style: { fontSize: '1.2rem' } }, '✓ Bu tur hiçbir ülkede usulsüzlük yakalanmadı.'),
        A.risky.length ? h('div', { style: { marginTop: '10px' } }, h('b', null, '⚠️ Yüksek riskli bulgular'), h('ul', null, A.risky.slice(0, 5).map(x => h('li', null, x.flag + ' ' + x.name + ': ' + x.baslik + ' — ' + x.aciklama)))) : null,
        h('p', { class: 'small muted' }, 'Denetçi her tur tüm ülkeleri aynı kurallarla tarar. Ekrandan ayrılma, yapıştırma gibi oyuncu davranışı bulguları yalnızca canlı oyuncularda ölçülür ve yalnızca oyuncunun kendisine gösterilir.'));
    }
    function show(i) {
      const [t, fn] = PANELS[i % PANELS.length]; tag.textContent = t;
      const charts = [];
      const el = fn(charts);
      if (el !== mapPanel || main.firstChild !== mapPanel) { clear(main).appendChild(el); }
      requestAnimationFrame(() => charts.forEach(f => f()));
    }
    function startRotation() { clearInterval(rot); idx = 0; show(0); fillFeed((D.world && D.world.beats) || []); caption.textContent = '★ Altın bölgedeki ülkeler: ' + (finalP.filter(p => Harita.statusOf(p.pi, p.target, p.g) === 'altin').map(p => p.flag + ' ' + p.country).join(', ') || 'yok'); rot = setInterval(() => { idx++; show(idx); }, 15000); }
    show(0);
    barRace(race, false);
    Harita.create(mapBox, { mode: 'results' }).then(m => {
      map = m;
      const beats = (D.world && D.world.beats) || [];
      const play = !firstData && playedRound !== D.round && beats.length;
      if (play) { playedRound = D.round; runBeats(beats); }
      else { map.update(finalP, 'results'); map.setZones(Harita.zonesOf(D.lastRound && D.lastRound.events)); barRace(race, true); fillFeed(beats); startRotation(); }
    });
    if (firstData) playedRound = D.round;
    function fillFeed(beats) { clear(feed).append(...beats.slice().reverse().slice(0, 6).map(b => feedItem(b.t, 'k-' + b.k))); }
    function runBeats(beats) {
      clearInterval(rot); tok.stop = true; tok = { stop: false };
      show(0); map.update(preP, 'results'); map.setZones([]); barRace(race, false); clear(feed);
      SES.stopSpeech(); SES.play('whoosh');
      const items = [];
      Harita.playBeats(map, beats, { voice: true, token: tok,
        onBeat: (b) => {
          caption.textContent = b.t;
          items.forEach(x => x.classList.remove('now'));
          const it = feedItem(b.t, 'now k-' + b.k); items.unshift(it); clear(feed).append(...items.slice(1, 7));
          if (b.k === 'ekonomi') map.update(finalP, 'results');
          if (b.k === 'lider') barRace(race, true);
          Harita.beatOverlay(mapHold, b, finalP, Math.max(2500, (b.dur - 0.6) * 1000));
        },
        onEnd: () => { map.setZones(Harita.zonesOf(D.lastRound && D.lastRound.events)); setTimeout(() => { if (!tok.stop) startRotation(); }, 2500); } });
    }
    const t = setInterval(() => { nextEl.textContent = D.paused ? '⏸ Duraklatıldı' : D.autoNextAt ? (D.round >= D.totalRounds ? 'Final ' : 'Sonraki tur ') + fmtClock(D.autoNextAt - serverNow()) : ''; }, 250);
    return { destroy() { clearInterval(t); clearInterval(rot); tok.stop = true; }, replay() { if (map && D.world && D.world.beats) runBeats(D.world.beats); } };
  }

  // ---------- Sıralama yarışı ----------
  function barRace(box, animate) {
    const rows = D.leaderboard.map(r => Object.assign({}, r, { prev: D.prevTotals && D.prevTotals[r.code] != null ? D.prevTotals[r.code] : Math.max(0, r.total - (r.last || 0)) }));
    const prevOrder = rows.slice().sort((a, b) => b.prev - a.prev).map(r => r.code);
    const max = Math.max(1, ...rows.map(r => r.total));
    const RH = rows.length > 8 ? 46 : 56;
    clear(box);
    box.style.height = rows.length * RH + 'px';
    const els = {};
    for (const r of rows) {
      const bar = h('div', { class: 'rbar' }, h('i'));
      const tot = h('strong', { class: 'rtot' }, String(r.prev));
      const el = h('div', { class: 'rrow', style: { height: RH - 4 + 'px' } }, h('span', { class: 'rrank' }), h('span', { class: 'rfl' }, r.flag),
        h('div', { class: 'rmid' }, h('div', { class: 'rname' }, r.country, h('span', { class: 'muted' }, ' · ' + r.name), r.last != null && animate ? h('span', { class: 'rlast' }, ' +' + r.last) : null), bar), tot);
      el.style.transform = `translateY(${prevOrder.indexOf(r.code) * RH}px)`;
      bar.firstChild.style.width = (r.prev / max * 100) + '%';
      el.querySelector('.rrank').textContent = prevOrder.indexOf(r.code) + 1;
      box.appendChild(el); els[r.code] = { el, bar, tot, r };
    }
    if (!animate) return;
    setTimeout(() => {
      rows.forEach((r, k) => {
        const x = els[r.code];
        x.el.style.transform = `translateY(${k * RH}px)`;
        x.bar.firstChild.style.width = (r.total / max * 100) + '%';
        x.el.querySelector('.rrank').textContent = k + 1;
        const t0 = performance.now();
        const f = t => { const q = Math.min(1, (t - t0) / 1400); x.tot.textContent = Math.round(r.prev + (r.total - r.prev) * q); if (q < 1) requestAnimationFrame(f); };
        requestAnimationFrame(f);
      });
    }, 500);
  }

  // ---------- Ülke grafikleri ----------
  function countryCard(p, charts, compact) {
    const sr = D.series.find(x => x.code === p.code);
    const defs = chartDefs(sr, D.totalRounds, { prefixKey: 'sc-' });
    const a = h('div', { class: 'chartbox' }), b = h('div', { class: 'chartbox' });
    const ch = compact ? 92 : 140;
    charts.push(() => { lineChart(a, Object.assign(defs.pi, { height: ch })); lineChart(b, Object.assign(defs.i, { height: ch })); });
    const last = sr.points[sr.points.length - 1];
    return h('div', { class: 'ccard' + (compact ? ' compact' : '') },
      h('div', { class: 'head' }, h('span', { class: 'fl' }, p.flag), h('div', { style: { minWidth: 0 } }, h('div', { class: 'cn' }, p.country), h('div', { class: 'muted small ell' }, p.name + ' · ' + p.bank)),
        h('div', { class: 'sc' }, p.last ? h('b', null, p.last.total) : null)),
      p.last ? h('div', { class: 'row', style: { gap: '6px', margin: '0 0 4px' } }, opinionBadge(p.last.opinion), p.last.integrity ? h('span', { class: 'badge risk-high' }, '⚑ ' + p.last.integrity) : null, p.completedIcons ? h('span', { class: 'small' }, '🛡️' + p.completedIcons) : null) : null,
      h('div', { class: compact ? 'stack' : 'two' }, a, b),
      h('div', { class: 'nums' }, h('span', null, 'Enf. ', h('b', null, '%' + fmt(last.pi))), h('span', null, 'Büy. ', h('b', null, '%' + fmt(last.g))), h('span', null, 'Kap. ', h('b', null, String(last.cap || 0)))));
  }
  function gridPanel(charts) {
    const n = D.players.length;
    const cols = n <= 3 ? Math.max(1, n) : n <= 6 ? 3 : Math.ceil(n / 2);
    const rows = Math.ceil(n / cols);
    return h('div', { class: 'cgrid', style: { gridTemplateColumns: 'repeat(' + cols + ', minmax(0, 1fr))' } }, D.players.map(p => countryCard(p, charts, n > 6 || rows > 2)));
  }
  // ---------- Savunma vitrini + tedarik zinciri ----------
  function defensePanel() {
    const hl = D.highlightsFull || [];
    const supply = D.lastRound && D.lastRound.supply;
    const cards = hl.filter(x => x.type !== 'delay' && !(x.type === 'export' && x.shady)).concat(hl.filter(x => x.type === 'delay')).slice(0, 6).map(x => {
      if (x.type === 'complete') {
        const sv = x.contrib ? (x.contrib.g.find(c => c.k === 'savunma') || {}).v : null;
        return h('div', { class: 'hcard good' }, h('div', { class: 'hk' }, '🎉 ENVANTERE GİRDİ'), h('div', { class: 'ht' }, x.flag + ' ', Harita.iconSvg(x.project, 26), ' ' + (x.product || x.projectName)),
          h('ul', null, h('li', null, 'Potansiyel büyüme +' + fmt(x.effects.gBoost, 2) + ' puan (kalıcı)'), h('li', null, 'Risk primi −' + fmt(x.effects.riskCut, 2) + ' puan (caydırıcılık)'), h('li', null, 'İthalat ikamesi ≈ ' + fmt(x.effects.impSub, 1) + ' mlr $/tur'), sv != null ? h('li', null, 'Bu tur büyümeye savunma katkısı: ' + (sv >= 0 ? '+' : '') + fmt(sv, 2)) : null));
      }
      if (x.type === 'export') return h('div', { class: 'hcard good' }, h('div', { class: 'hk' }, '🌍 İHRACAT'), h('div', { class: 'ht' }, x.flag + ' ' + x.country + ' → ' + (x.buyerFlag || '') + ' ' + x.buyer), h('p', null, (x.product || '') + ' · ' + fmt(x.amount, 1) + ' milyar $ döviz girişi'));
      if (x.type === 'p2p') return h('div', { class: 'hcard good' }, h('div', { class: 'hk' }, '🤝 ÜLKELER ARASI ANLAŞMA'), h('div', { class: 'ht' }, x.flag + ' ' + x.country + ' → ' + x.toFlag + ' ' + x.toName), h('p', null, (x.product || '') + ' · ' + fmt(x.amount, 1) + ' milyar $'));
      if (x.type === 'detected') return h('div', { class: 'hcard bad' }, h('div', { class: 'hk' }, '🚨 DENETÇİ YAKALADI'), h('div', { class: 'ht' }, x.flag + ' ' + x.country), h('p', null, 'Gizli teklif kabul edilmiş ve tespit edildi' + (x.byAI ? ' (YZ analitiği).' : '.')));
      return h('div', { class: 'hcard warn' }, h('div', { class: 'hk' }, '⏱ GECİKME'), h('div', { class: 'ht' }, x.flag + ' ' + (x.product || '')), h('p', null, 'Proje takvimin gerisinde kaldı.'));
    });
    const sup = supply ? Object.entries(supply).map(([, v]) => {
      const mx = Math.max(v.cap, v.demand, 1);
      return h('div', { class: 'srow' + (v.excess > 0 ? ' choke' : '') }, h('div', { class: 'sl' }, v.icon + ' ' + v.name), h('div', { class: 'sbar' }, h('i', { style: { width: (v.demand / mx * 100) + '%' } }), h('b', { style: { left: (v.cap / mx * 100) + '%' } })),
        h('div', { class: 'sv' }, v.demand + ' / ' + v.cap + (v.excess > 0 ? ' ⛔ darboğaz' : '')), v.excess > 0 ? h('div', { class: 'sc' }, v.countries.map(c => (D.players.find(p => p.code === c) || {}).flag || c).join(' ')) : h('div', { class: 'sc' }));
    }) : [];
    return h('div', { class: 'defp' },
      h('div', null, h('h2', null, '🛡️ Savunma sanayii vitrini'), cards.length ? h('div', { class: 'hgrid' }, cards) : h('p', { class: 'muted', style: { fontSize: '1.2rem' } }, 'Bu tur envantere giren sistem ya da ihracat yok.')),
      h('div', null, h('h2', null, '⛓ Küresel tedarik zinciri'), h('p', { class: 'muted', style: { marginTop: 0 } }, 'Bu tur kritik alt sistemlere talep / kapasite. Kapasite aşılırsa maliyet ve gecikme riski artar; yerlilik oranı yüksek olan daha az etkilenir.'), h('div', { class: 'sgrid' }, sup)));
  }

  // ---------- Final ----------
  function finishedScreen() {
    const F = D.final || { items: [], awards: [] };
    const top3 = F.items.slice(0, 3);
    const order = [top3[1], top3[0], top3[2]];
    const cls = ['p2', 'p1', 'p3'], lbl = ['2', '1', '3'];
    const lb = Object.fromEntries(D.leaderboard.map(r => [r.code, r]));
    const mapBox = h('div', { class: 'mapwrap' });
    clear(app).append(header(),
      h('div', { class: 'fin2' },
        h('div', null, h('div', { class: 'podium' }, order.map((x, k) => x ? h('div', { class: 'pod ' + cls[k] }, h('div', { class: 'fl' }, x.flag), h('div', { style: { fontWeight: 900, fontSize: '1.3rem' } }, x.name), h('div', { class: 'muted' }, x.player + ' · ' + x.total + ' puan'), h('div', { class: 'blk' }, lbl[k])) : h('div', { class: 'pod' }))),
          h('div', { class: 'awards' }, F.awards.map(a => h('div', { class: 'award', style: { fontSize: '1.05rem' } }, h('span', { class: 'e' }, a.emoji), h('div', null, h('strong', null, a.title), h('div', null, a.flag + ' ' + a.country), h('div', { class: 'small muted' }, a.reason)))))),
        h('div', { class: 'card', style: { padding: '8px' } }, mapBox, mapKey())),
      h('div', { class: 'card' }, h('h2', null, 'Final sıralaması, rozetler ve denetim görüşü'), h('table', { class: 't fintable' },
        h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Ülke'), h('th', null, 'Oyuncu'), h('th', { class: 'num' }, 'Puan'), h('th', null, '📈 İstikrar'), h('th', null, '🛡️ Caydırıcılık'), h('th', null, '🌍 İhracat'), h('th', null, '🧾 Denetim'), h('th', null, 'Görüş'), h('th', null, 'Suistimal riski'))),
        h('tbody', null, F.items.map(x => { const b = (lb[x.code] || {}).badges || {}; return h('tr', null, h('td', null, x.rank), h('td', null, x.flag + ' ' + x.name), h('td', null, x.player), h('td', { class: 'num' }, h('strong', null, x.total)), h('td', null, b.istikrar), h('td', null, b.caydiricilik), h('td', null, b.ihracat), h('td', null, b.denetim), h('td', null, opinionBadge(x.opinion)), h('td', null, riskBadge(x.fraudLevel))); })))),
      F.stats && F.stats.offered ? h('p', { class: 'muted center', style: { fontSize: '1.1rem' } }, `🕵️ Oyun boyunca ${F.stats.offered} gizli teklif · ${F.stats.accepted} kabul · denetçi ${F.stats.detected} tanesini yakaladı, ${F.stats.undetected} tanesini kaçırdı · ${F.stats.rejected} etik ret`) : null);
    Harita.create(mapBox, { mode: 'final' }).then(m => { m.update(W(), 'final'); if (F.items[0]) setTimeout(() => { m.stamp(F.items[0].code, '🏆', null, { size: 90, ms: 6000 }); m.pulse(F.items[0].code, '#f5b83d', 4); }, 1200); });
    if (!narratedFinal && !firstData) { narratedFinal = true; SES.play('fanfare'); setTimeout(() => SES.say(F.narration), 1500); }
    if (firstData) narratedFinal = true;
    return {};
  }

  let rsz = null;
  window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { if (D && scr && (D.phase === 'lobby' || D.phase === 'finished')) { scr.key = ''; render(); } }, 300); });

  renderCtrl();
  showUnlock();
  poller(v => `/api/display/state?${auth}&v=${v}`, j => {
    if (!j.ok) { clear(app).append(h('div', { class: 'card center' }, h('h2', null, 'Ekran anahtarı geçersiz'), h('p', { class: 'muted' }, 'Bu sayfayı yönetici panelindeki "Sinevizyon ekranını aç" düğmesiyle aç.'))); return; }
    const pausedChanged = D && D.paused !== j.paused;
    D = j; applyAudio(); render(); checkEvents(); if (pausedChanged) setMusicForPhase(); firstData = false;
  }, e => conn.classList.toggle('hidden', !e));
})();
