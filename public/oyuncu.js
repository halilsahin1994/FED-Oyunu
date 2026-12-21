'use strict';
(function () {
  const { h, $, clear, fmt, pct, signed, poller, post, serverNow, findingsList, explainBlock, lineChart, chartDefs, fmtClock, opinionBadge, riskBadge, contribChart, badgesRow } = FO;
  const app = $('#app'), top = $('#top'), conn = $('#conn'), side = $('#side');
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* yok */ } },
    del(k) { try { localStorage.removeItem(k); } catch (_) { /* yok */ } },
  };
  let token = store.get('fo_token');
  { const t = new URLSearchParams(location.search).get('t'); if (t) { token = t; store.set('fo_token', t); history.replaceState(null, '', '/'); } }
  // ---------------- Ses ----------------
  // Tarayıcılar sesi ancak sayfaya bir dokunuş/tıklama yapıldıktan sonra açar. Bu yüzden ilk dokunuşta ses kilidi açılır.
  // Varsayılan: tek kişilik/paylaşılan oyunda ses açık; sinevizyonlu çok oyunculu oyunda kapalı (anlatımı sinevizyon yapar). Oyuncu 🔊 düğmesiyle değiştirebilir.
  const soundPref = () => { const v = store.get('fo_sound'); return v === '1' ? true : v === '0' ? false : null; };
  const soundOn = () => { const v = soundPref(); return v == null ? !!(D && D.mode === 'pc') : v; };
  let sndBtn = null;
  function applySound() {
    const on = soundOn();
    SES.setVoice(on); SES.setSfx(on);
    if (!on || !(D && D.mode === 'pc')) { SES.setMusic(false); SES.music('off'); }
    updateSoundBtn();
  }
  function updateSoundBtn() {
    if (!sndBtn) return;
    const on = soundOn();
    sndBtn.textContent = on ? (SES.enabled ? '🔊' : '🔈 Sesi aç') : '🔇';
    sndBtn.title = on ? (SES.enabled ? 'Ses açık (kapatmak için dokun)' : 'Sesi açmak için dokun') : 'Ses kapalı (açmak için dokun)';
    sndBtn.classList.toggle('attn', on && !SES.enabled);
  }
  function toggleSound(ev) {
    if (ev) ev.stopPropagation();
    if (!SES.enabled) { SES.unlock(); store.set('fo_sound', '1'); }
    else store.set('fo_sound', soundOn() ? '0' : '1');
    applySound();
    if (soundOn()) { SES.play('success'); SES.say('Ses açık!'); } else SES.stopSpeech();
    if (D) renderWorld();
  }
  ['pointerdown', 'touchend', 'keydown'].forEach(evn => document.addEventListener(evn, () => {
    if (!SES.enabled) { SES.unlock(); applySound(); if (D) renderWorld(); if (pendingNarrow && soundOn()) { const f = pendingNarrow; pendingNarrow = null; setTimeout(f, 300); } } else SES.resume();
  }, { passive: true, capture: true }));
  let deviceId = store.get('fo_dev');
  if (!deviceId) { deviceId = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('fo_dev', deviceId); }
  const qs = new URLSearchParams(location.search);
  let D = null, screenKey = '', pollerRef = null, draft = null, chartJobs = [];

  // ---------------- Telemetri (adil oyun) ----------------
  const T = { round: 0 };
  function resetTel(round) {
    Object.assign(T, { round, hidden: [], pastes: [], copies: [], typed: 0, deleted: 0, blurs: 0, activeTypingMs: 0, submitAt: null, _hiddenAt: null, _blurAt: null, _lastKey: 0, _dirty: false });
    try { const s = JSON.parse(sessionStorage.getItem('fo_tel_' + round) || 'null'); if (s) Object.assign(T, s, { _hiddenAt: null, _blurAt: null }); } catch (_) { /* yok */ }
  }
  const inDecision = () => !!token && D && D.phase === 'decision' && T.round === D.round;
  const rel = () => (D && D.roundStartedAt ? (serverNow() - D.roundStartedAt) / 1000 : 0);
  function telPayload() { return { hidden: T.hidden, pastes: T.pastes, copies: T.copies, typed: T.typed, deleted: T.deleted, blurs: T.blurs, activeTypingMs: T.activeTypingMs, submitAt: T.submitAt }; }
  function persistTel() { try { sessionStorage.setItem('fo_tel_' + T.round, JSON.stringify(telPayload())); } catch (_) { /* yok */ } }
  let telTimer = null;
  function sendTel(now) {
    T._dirty = true; persistTel();
    if (telTimer && !now) return;
    clearTimeout(telTimer);
    telTimer = setTimeout(() => {
      telTimer = null;
      if (!T._dirty || !token) return;
      T._dirty = false;
      post('/api/telemetry', { token, round: T.round, telemetry: telPayload() }).catch(() => { T._dirty = true; });
    }, now ? 0 : 2500);
  }
  function awayEnd() {
    if (T._hiddenAt != null) {
      const dur = Math.round((rel() - T._hiddenAt) * 10) / 10;
      if (dur >= 1) T.hidden.push({ at: Math.round(T._hiddenAt * 10) / 10, dur });
      T._hiddenAt = null; sendTel(true);
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!inDecision()) return;
    if (document.hidden) { T._hiddenAt = rel(); T._blurAt = null; persistTel(); }
    else awayEnd();
  });
  window.addEventListener('blur', () => { if (inDecision() && !document.hidden) { T.blurs++; T._blurAt = rel(); } });
  window.addEventListener('focus', () => {
    if (!inDecision() || T._blurAt == null) return;
    const dur = rel() - T._blurAt;
    if (dur >= 2) T.hidden.push({ at: Math.round(T._blurAt * 10) / 10, dur: Math.round(dur * 10) / 10 });
    T._blurAt = null; sendTel();
  });
  window.addEventListener('pagehide', () => {
    if (!inDecision() || !token) return;
    try { navigator.sendBeacon('/api/telemetry', new Blob([JSON.stringify({ token, round: T.round, telemetry: telPayload() })], { type: 'text/plain' })); } catch (_) { /* yok */ }
  });
  document.addEventListener('copy', () => {
    if (!inDecision()) return;
    const len = String(window.getSelection ? window.getSelection() : '').length;
    if (len) { T.copies.push({ at: Math.round(rel() * 10) / 10, len }); sendTel(); }
  });
  function wireTextarea(ta) {
    let pastedAt = -10;
    ta.addEventListener('paste', e => {
      const txt = (e.clipboardData && e.clipboardData.getData('text')) || '';
      pastedAt = Date.now();
      T.pastes.push({ at: Math.round(rel() * 10) / 10, len: txt.length || 1 }); sendTel();
    });
    ta.addEventListener('beforeinput', e => {
      const t = Date.now();
      if (T._lastKey && t - T._lastKey < 3000) T.activeTypingMs += t - T._lastKey;
      T._lastKey = t;
      if (e.inputType === 'insertText' && e.data) T.typed += e.data.length;
      else if (e.inputType === 'insertFromPaste' && Date.now() - pastedAt > 500) { T.pastes.push({ at: Math.round(rel() * 10) / 10, len: (e.data || '').length || 1 }); sendTel(); }
      else if (e.inputType && e.inputType.startsWith('delete')) T.deleted++;
    });
    ta.addEventListener('compositionend', e => { if (e.data) T.typed += e.data.length; });
  }
  setInterval(() => { if (inDecision() && T._dirty) sendTel(true); }, 10000);

  // ---------------- Giriş ----------------
  function soloCard(countries, again) {
    const nm = h('input', { type: 'text', maxlength: 20, placeholder: 'Adın', value: (D && D.me && D.me.name) || '' });
    const cs = h('select', null, countries.map(c => h('option', { value: c.code, selected: c.code === ((D && D.me && D.me.country.code) || 'TR') ? true : null }, c.flag + ' ' + c.name)));
    const diff = h('select', null, [['kolay', 'Kolay'], ['orta', 'Orta'], ['zor', 'Zor']].map(([v, l]) => h('option', { value: v, selected: v === 'orta' ? true : null }, l + ' botlar')));
    const er = h('div', { class: 'err' });
    const btn = h('button', { class: 'btn primary block big', onclick: async () => {
      const name = nm.value.trim(); if (name.length < 2) { er.textContent = 'Adını yaz.'; return; }
      btn.disabled = true; SES.unlock();
      try {
        const r = await post('/api/solo', { name, country: cs.value, botTotal: 10, botDifficulty: diff.value, deviceId, token });
        if (!r.ok) { er.textContent = r.error; btn.disabled = false; return; }
        token = r.token; store.set('fo_token', token); screenKey = ''; start();
      } catch (_) { er.textContent = 'Sunucuya ulaşılamadı.'; btn.disabled = false; }
    } }, again ? '🔁 Yeni oyun başlat' : '▶ Yeni oyun başlat');
    return h('div', { class: 'card' }, h('h3', null, again ? '🔁 Yeni oyun' : '👤 PIN\'in yok mu? Yeni oyun kur'),
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Seçtiğin ülkeyi sen, diğer ülkeleri botlar yönetir. Oyun başlayınca "🔗 Paylaş" ile linki arkadaşlarına gönderebilirsin; katılanlar botların yerini alır.'),
      h('div', { class: 'row' }, nm, cs, diff), h('div', { style: { height: '8px' } }), btn, er);
  }
  function showJoin(msg) {
    screenKey = 'join';
    clear(top); clear(app);
    let pin = (qs.get('pin') || '').replace(/\D/g, '').slice(0, 6);
    let selected = null, countries = [], refresh = null, full = false;
    const countEl = h('span', { class: 'pill', style: { whiteSpace: 'nowrap' } });
    const err = h('div', { class: 'err' }, msg || '');
    const pinIn = h('input', { type: 'text', inputmode: 'numeric', maxlength: 6, class: 'pin-input', placeholder: '______', value: pin, autocomplete: 'off' });
    const step1 = h('div', { class: 'card' }, h('label', { class: 'lbl' }, 'Oyun PIN\'i'), pinIn, h('div', { style: { height: '10px' } }),
      h('button', { class: 'btn primary block big', onclick: checkPin }, 'Devam'), err);
    const nameIn = h('input', { type: 'text', maxlength: 20, placeholder: 'Adın / takma adın', autocomplete: 'nickname' });
    const grid = h('div', { class: 'countries' });
    const err2 = h('div', { class: 'err' });
    const joinBtn = h('button', { class: 'btn primary block big', onclick: join }, 'Oyuna katıl');
    const step2 = h('div', { class: 'hidden' },
      h('div', { class: 'card' }, h('label', { class: 'lbl' }, 'Adın'), nameIn,
        h('div', { class: 'spread', style: { marginTop: '10px' } }, h('label', { class: 'lbl', style: { margin: 0 } }, 'Yöneteceğin ülkenin merkez bankası'), countEl), h('div', { style: { height: '6px' } }), grid),
      h('div', { class: 'notice' }, h('strong', null, 'Adil oyun bildirimi: '),
        'Bu oyun bir denetim simülasyonudur. Karar süresince oyun ekranından ayrılma süreleri, metin kopyalama/yapıştırma ve yazma örüntüleri kaydedilir ve tur raporlarında ve gün sonu raporunda değerlendirilir. Adın, kararların ve gerekçelerin oyun yöneticisinin bilgisayarında saklanır; yapay zekâ denetçi açıksa değerlendirme için yapay zekâ servisine (Anthropic) gönderilir. Kamera, mikrofon veya konum kullanılmaz.'),
      h('div', { style: { height: '10px' } }), joinBtn, err2);
    const soloBox = h('div');
    app.append(h('div', { class: 'hero' }, h('div', { class: 'brand', style: { justifyContent: 'center' } }, h('span', { class: 'logo' }, '🏦'), 'FED OYUNU'),
      h('h1', null, 'Merkez Bankası Simülasyonu'), h('p', { class: 'muted' }, 'Bir ülkenin merkez bankasını yönet. Yapay zekâ denetçi her kararını inceliyor.'),
      h('button', { class: 'btn', style: { marginTop: '6px' }, onclick: () => REHBER.slides() }, '🎓 Nasıl oynanır? (2 dakika)')), step1, step2, soloBox);
    // Bulut sürümü: sunucu boştaysa PIN'siz yeni oyun kurulabilir (botlara karşı; "Paylaş" ile arkadaşlar çağrılır)
    if (!pin) fetch('/api/lobbyinfo' + (token ? '?token=' + encodeURIComponent(token) : ''), { cache: 'no-store' }).then(r => r.json()).then(info => {
      if (!info || !info.cloud) return;
      if (!info.soloAllowed) { soloBox.append(h('p', { class: 'small muted center' }, info.multi ? 'Sunucu şu an dolu (çok sayıda oyun açık). Birkaç dakika sonra sayfayı yenile ya da arkadaşından PIN iste.' : 'Şu an sunucuda bir oyun sürüyor. Katılmak için PIN\'i oyunu kuran kişiden iste.')); return; }
      soloBox.append(soloCard(info.countries));
    }).catch(() => {});

    function renderCountries() {
      clear(grid);
      for (const c of countries) {
        const b = h('button', { class: 'cbtn' + (selected === c.code ? ' sel' : '') + (c.bot ? ' botc' : ''), disabled: (c.taken && !full) || (full && !c.taken) ? true : null, onclick: () => { selected = c.code; renderCountries(); } },
          h('span', { class: 'fl' }, c.flag), h('span', { class: 'nm' }, c.name),
          h('span', { class: 'csub' }, c.taken ? 'Alındı · ' + c.player : c.bot ? '🤖 Bot yönetiyor · devral' : c.bank + ' · hedef %' + fmt(c.target, 0)));
        grid.appendChild(b);
      }
    }
    async function loadCountries() {
      try { const r = await post('/api/check', { pin }); if (r.ok) { applyCount(r); countries = r.countries; if (!full && selected && countries.find(c => c.code === selected && c.taken)) selected = null; renderCountries(); } } catch (_) { /* yok */ }
    }
    function applyCount(r) {
      full = r.playerCount >= r.maxPlayers;
      countEl.textContent = r.playerCount + '/' + r.maxPlayers + ' oyuncu';
      joinBtn.textContent = full ? 'Tekrar katıl (aynı ad ve ülke)' : 'Oyuna katıl';
      if (full) err2.textContent = 'Oyun dolu (' + r.maxPlayers + '/' + r.maxPlayers + '). Daha önce katıldıysan aynı ad ve ülkeyle tekrar girebilirsin.';
      else if (err2.textContent.startsWith('Oyun dolu')) err2.textContent = '';
    }
    async function checkPin() {
      pin = pinIn.value.replace(/\D/g, '');
      err.textContent = '';
      if (pin.length !== 6) { err.textContent = 'PIN 6 haneli olmalı.'; return; }
      try {
        const r = await post('/api/check', { pin });
        if (!r.ok) { err.textContent = r.error; return; }
        applyCount(r); countries = r.countries; renderCountries();
        step1.classList.add('hidden'); step2.classList.remove('hidden');
        nameIn.focus();
        refresh = setInterval(() => { if (screenKey !== 'join') clearInterval(refresh); else loadCountries(); }, 3000);
      } catch (_) { err.textContent = 'Sunucuya ulaşılamadı.'; }
    }
    async function join() {
      err2.textContent = '';
      const name = nameIn.value.trim();
      if (name.length < 2) { err2.textContent = 'Adını yaz.'; return; }
      if (!selected) { err2.textContent = 'Bir ülke seç.'; return; }
      joinBtn.disabled = true;
      try {
        const r = await post('/api/join', { pin, name, country: selected, deviceId });
        if (!r.ok) { err2.textContent = r.error; joinBtn.disabled = false; loadCountries(); return; }
        token = r.token; store.set('fo_token', token);
        clearInterval(refresh);
        screenKey = '';
        start();
      } catch (_) { err2.textContent = 'Sunucuya ulaşılamadı.'; joinBtn.disabled = false; }
    }
    pinIn.addEventListener('keydown', e => { if (e.key === 'Enter') checkPin(); });
    if (pin.length === 6) checkPin();
  }

  // ---------------- Ortak parçalar ----------------
  function topBar(extra) {
    const me = D.me;
    clear(top);
    top.appendChild(h('div', { class: 'topbar' }, h('div', { class: 'wrap' },
      h('div', { class: 'brand' }, h('span', { style: { fontSize: '1.6rem' } }, me.country.flag), h('div', null, h('div', null, me.country.name), h('div', { class: 'small muted' }, me.name + ' · ' + me.country.bank))),
      h('div', { class: 'row' }, extra || null, D.share ? h('button', { class: 'btn small', onclick: openShare, title: 'Arkadaşlarını davet et' }, '🔗 Paylaş') : null, D.mode === 'pc' && (!D.share || D.share.owner) && hasHostKey() ? h('a', { class: 'btn ghost small', href: '/yonetici', title: 'Yönetici paneline dön' }, '⚙ Yönetici') : null,
        (sndBtn = h('button', { class: 'btn ghost small sndbtn', onclick: toggleSound }, '🔊')),
        h('button', { class: 'btn ghost small exitbtn', onclick: leave, title: 'Oyundan çık' }, '🚪 Çıkış')))));
    updateSoundBtn();
  }
  // Çıkış: oyuncu oyundan ayrılır; oyun sürüyorsa ülkesini bot yönetir
  async function leave() {
    const msg = D.phase === 'lobby' ? 'Oyundan çıkmak istiyor musun? Ülken boşalacak.'
      : D.phase === 'finished' ? 'Çıkış yapılsın mı?'
        : 'Oyundan çıkmak istiyor musun?\n\nÜlkeni bundan sonra bir bot yönetecek. İstersen aynı PIN ile yeniden katılıp ülkeni bottan geri alabilirsin.';
    if (!confirm(msg)) return;
    try { await post('/api/leave', { token }); } catch (_) { /* yok */ }
    try { SES.stopSpeech(); SES.music('off'); } catch (_) { /* yok */ }
    if (pollerRef) pollerRef.stop();
    store.del('fo_token'); token = null; screenKey = ''; decEls = null;
    showJoin('Oyundan çıktın. İstersen yeniden katılabilirsin.');
  }
  function hasHostKey() { try { return !!sessionStorage.getItem('fo_hostkey'); } catch (_) { return false; } }
  // ---------------- Paylaşım (tek kişilik oyunda da link paylaşılabilir) ----------------
  function copyBtn(text, label) {
    return h('button', { class: 'btn small', onclick: async ev => { const b = ev.currentTarget; try { await navigator.clipboard.writeText(text); b.textContent = '✓ Kopyalandı'; } catch (_) { prompt('Kopyala:', text); } setTimeout(() => { b.textContent = label || '📋 Kopyala'; }, 1600); } }, label || '📋 Kopyala');
  }
  function shareBtn(text, title) {
    if (!navigator.share) return null;
    return h('button', { class: 'btn small primary', onclick: () => navigator.share({ title: 'Fed Oyunu', text: title, url: text }).catch(() => {}) }, '📤 Gönder (WhatsApp vb.)');
  }
  function shareCard() {
    const sh = D.share; if (!sh) return null;
    const note = !sh.joinUrl ? (sh.tunnel === 'bağlanıyor' ? 'İnternet linki hazırlanıyor… birkaç saniye sonra burada görünecek.' : 'Paylaşılabilir adres bulunamadı. Yönetici panelinden 🌐 İnternetli moda geçebilir ya da bilgisayarı bir Wi-Fi ağına bağlayabilirsin.')
      : sh.netMode === 'yerel' ? '📶 İnternetsiz mod: bu link yalnızca aynı Wi-Fi\'ye bağlı kişilerde çalışır. Uzaktaki arkadaşlar için yönetici panelinden 🌐 İnternetli moda geç.'
        : sh.cloud ? '☁️ Oyun bulut sunucusunda: link kalıcıdır, herkes kendi telefonundan ya da bilgisayarından katılabilir.' : '🌐 Bu link internet üzerinden her yerden çalışır. Bilgisayar ve bu pencere açık kaldığı sürece oyun sürer.';
    return h('div', { class: 'card share' }, h('h3', null, '🔗 Oyunu paylaş'),
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Tek kişilik oyunu arkadaşlarınla paylaşabilirsin. Linke girenler bir botun ülkesini devralır (oyun sürerken bile). ' + (sh.freeBots ? sh.freeBots + ' ülke şu an bot yönetiminde.' : 'Boş ülke kalmadı.')),
      sh.joinUrl ? h('div', { class: 'joinbox' }, h('img', { class: 'qr', alt: 'Katılım karekodu', src: '/api/qr.svg?token=' + encodeURIComponent(token) + '&text=' + encodeURIComponent(sh.joinUrl) }),
        h('div', null,
          h('div', { class: 'lbl' }, '🎮 Oyuna katılma linki'), h('div', { class: 'url' }, sh.joinUrl), h('div', { class: 'row' }, copyBtn(sh.joinUrl), shareBtn(sh.joinUrl, 'Fed Oyunu\'na katıl! PIN: ' + sh.pin)),
          h('div', { class: 'small muted' }, 'PIN: ', h('b', null, sh.pin)),
          h('div', { class: 'lbl', style: { marginTop: '10px' } }, '📺 Yalnızca izleme linki (harita ve anlatım)'), h('div', { class: 'url small' }, sh.watchUrl), h('div', { class: 'row' }, copyBtn(sh.watchUrl), shareBtn(sh.watchUrl, 'Fed Oyunu\'nu canlı izle'))))
        : null,
      h('p', { class: 'small', style: { margin: '8px 0 0' } }, note));
  }
  function openShare() {
    let ov = document.getElementById('shareov');
    if (ov) ov.remove();
    ov = h('div', { id: 'shareov', class: 'modal', onclick: e => { if (e.target === ov) ov.remove(); } }, h('div', { class: 'modal-box' }, shareCard(), h('div', { class: 'center' }, h('button', { class: 'btn', onclick: () => ov.remove() }, 'Kapat'))));
    document.body.appendChild(ov);
  }

  function seriesFromHistory() {
    const me = D.me;
    return { code: me.country.code, target: me.country.target, reserveCurrency: me.country.reserveCurrency, points: me.history.map(x => Object.assign({ n: x.n }, x.st)) };
  }
  function kpis(st) {
    const c = D.me.country;
    return h('div', { class: 'kpis' },
      kpi('Enflasyon', pct(st.pi), 'hedef %' + fmt(c.target, 0)),
      kpi('Büyüme', pct(st.g), 'yıllık'),
      kpi('İşsizlik', pct(st.u), ''),
      kpi('Kur', (st.dep > 0 ? '+' : '') + fmt(st.dep) + '%', st.dep > 0 ? 'değer kaybı (çeyrek)' : 'değer kazancı (çeyrek)'),
      c.reserveCurrency ? kpi('Rezerv', fmt(st.res, 0) + ' mlr $', '') : kpi('Rezerv', fmt(st.months) + ' ay', 'ithalat karşılama'),
      kpi('Güvenilirlik', '%' + fmt(st.cred * 100, 0), 'piyasa güveni'));
  }
  function kpi(k, v, d) { return h('div', { class: 'kpi' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v), h('div', { class: 'd' }, d)); }
  function chartBox(def) {
    const box = h('div', { class: 'chartbox' });
    chartJobs.push(() => lineChart(box, def));
    return box;
  }
  function flushCharts() { const jobs = chartJobs; chartJobs = []; if (!jobs.length) return; requestAnimationFrame(() => jobs.forEach(f => f())); lastCharts = jobs; }
  let lastCharts = [];
  let rsz = null;
  window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => lastCharts.forEach(f => f()), 200); });
  function leaderboardCard(limit) {
    const lb = D.leaderboard || [];
    const rows = lb.slice(0, limit || 50);
    return h('div', { class: 'card' }, h('h3', null, '🏁 Liderlik tablosu'),
      h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Ülke'), h('th', { class: 'num' }, 'Tur'), h('th', { class: 'num' }, 'Toplam'))),
        h('tbody', null, rows.map((r, k) => h('tr', { class: r.code === D.me.country.code ? 'me' : '' }, h('td', null, k + 1), h('td', null, r.flag + ' ' + r.country, h('div', { class: 'small muted' }, r.name + (r.badges ? ` · 📈${r.badges.istikrar} 🛡️${r.badges.caydiricilik} 🌍${r.badges.ihracat} 🧾${r.badges.denetim}` : ''))), h('td', { class: 'num' }, r.last == null ? '–' : r.last), h('td', { class: 'num' }, h('strong', null, r.total)))))));
  }

  // ---------------- Ekranlar ----------------
  let lastEvCount = 0, lastRoundSeen = 0;
  function render() {
    if (!D) return;
    renderWorld();
    const qsig = (D.me.questions || []).map(q => q.id + (q.answer ? '1' : '0') + (q.open ? 'o' : '')).join(',');
    const key = D.phase + ':' + D.round + (D.phase === 'finished' ? ':' + (D.final && D.final.aiStatus) : '') + (D.phase === 'results' || D.phase === 'decision' ? ':' + qsig : '');
    const phaseKey = D.phase + ':' + D.round;
    if (D.phase === 'decision' && D.round !== lastRoundSeen) { lastRoundSeen = D.round; lastEvCount = 0; }
    if (key !== screenKey) {
      const phaseChanged = !screenKey.startsWith(phaseKey);
      if (D.phase === 'decision' && screenKey.startsWith(phaseKey) && decEls) { screenKey = key; updateDecision(); return; }
      screenKey = key;
      chartJobs = [];
      ({ lobby: showLobby, decision: showDecision, countdown: showCountdown, processing: showProcessing, results: showResults, finished: showFinished }[D.phase] || showLobby)();
      flushCharts();
      if (phaseChanged) window.scrollTo(0, 0);
    } else if (D.phase === 'decision') updateDecision();
  }

  function showLobby() {
    const me = D.me, c = me.country;
    decEls = null;
    // Tek kişilik oyunda ilk kez gelene kısa eğitim (bir kez)
    if (D.mode === 'pc' && !store.get('fo_slides_v1') && !document.querySelector('.modal')) setTimeout(() => { if (!document.querySelector('.modal')) REHBER.slides(() => store.set('fo_slides_v1', '1')); }, 600);
    topBar(h('span', { class: 'pill' }, 'Lobi'));
    const parts = [
      h('div', { class: 'card center' }, h('div', { style: { fontSize: '3rem' } }, c.flag), h('h2', null, 'Hoş geldin, ' + me.name + '!'),
        h('p', { class: 'muted' }, c.name + ' merkez bankası ve savunma sanayii senin yönetiminde.'),
        D.mode === 'pc' ? [h('p', { class: 'small' }, 'Rakiplerin: ' + D.world.players.filter(p => p.code !== c.code).map(p => p.flag + ' ' + p.country + (p.bot ? '' : ' (' + p.name + ')')).join(', ')),
          D.share && !D.share.owner ? h('p', { class: 'muted small' }, 'Oyunu ' + (D.share.ownerName || 'kurucu') + ' başlatacak…')
            : h('button', { class: 'btn primary big pcbtn', onclick: async ev => { ev.currentTarget.disabled = true; SES.unlock(); await post('/api/pc/start', { token }); } }, '▶ Oyunu başlat')]
          : [h('div', { class: 'spinner' }), h('p', { class: 'muted small' }, 'Oyunun başlaması bekleniyor…')]),
      h('div', { class: 'card' }, h('h3', null, '📋 Başlangıç durumu'), h('p', null, c.scenario), kpis(me.st), h('p', { class: 'small muted' }, 'Başlangıç değerleri temsilidir; oyun için sadeleştirilmiştir.')),
    ];
    if (D.share) parts.push(shareCard());
    if (D.mode === 'pc') parts.push(h('div', { class: 'card center' }, h('h3', null, '🔊 Spiker'), h('p', { class: 'small muted', style: { margin: 0 } }, 'Geniş ekranda tur yayını sesli anlatılır.'), FO.voicePicker()));
    if (me.catalog) parts.push(h('div', { class: 'card' }, h('h3', null, '🛡️ Savunma sanayii projelerin'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'İstediğin kadar projeyi aynı anda yürütebilirsin; ama her proje bütçe harcar ve enflasyonu biraz artırır.'),
      h('div', { class: 'pgrid' }, me.catalog.map(p => h('div', { class: 'pcard' }, h('span', { class: 'pn' }, p.icon + ' ' + p.product), h('div', { class: 'muted' }, p.maker), h('div', null, p.duration + ' tur · ' + fmt(p.costRound, 1) + ' mlr $/tur · yerlilik %' + Math.round(p.local * 100)))))));
    parts.push(howTo());
    clear(app).append(...parts);
  }
  function howTo() {
    return h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h3', null, '🎮 Nasıl oynanır?'), h('button', { class: 'btn primary small', onclick: () => REHBER.slides() }, '🎓 Kısa eğitimi aç')), h('ul', { class: 'small', style: { paddingLeft: '18px', margin: 0 } },
      h('li', null, 'Oyun ' + D.totalRounds + ' turdan oluşur; her tur bir çeyrektir ve ' + Math.round(D.roundSeconds / 60 * 10) / 10 + ' dakika sürer. Kararını verip "Kilitle" dediğinde onaylamış olursun; herkes kilitleyince geri sayım başlar.'),
      h('li', null, 'Her turda önceliğini seç, faizi ve kur müdahalesini ayarla; istersen ek araçları (zorunlu karşılık, yönlendirme, tahvil, kredi sınırı) kullan; savunma projelerini yönet ve kararını kısaca gerekçelendir. Danışman her turda öneri ve tahmini sonuç gösterir.'),
      h('li', null, 'Projeler tamamlanınca "envantere girer": potansiyel büyüme, istihdam ve caydırıcılık artar, ihracat teklifleri gelir. Aynı alt sisteme (motor, çip…) çok ülke yüklenirse tedarik darboğazı oluşur.'),
      h('li', null, 'Bazen "gizli teklif" alırsın. Kabul etmek kısa vadede kazandırır ama denetçi yakalayabilir. Yakalanırsan savunma yapma hakkın olur.'),
      h('li', null, 'Puan = makro istikrar (%30) + kural bazlı merkez bankasına göre başarı (%40) + denetim/yönetişim (%30). Oyundan çıkıp başka uygulamaya geçmek ve dışarıdan metin yapıştırmak bulgu olarak raporlanır.')));
  }
  function eventsBanner() {
    const box = h('div');
    const evs = D.events || [];
    for (const e of evs) box.appendChild(h('div', { class: 'banner-ev' + (e.injected ? ' flash' : '') }, h('div', { class: 'lbl' }, e.injected ? '⚡ SON DAKİKA' : '📰 BU ÇEYREĞİN GELİŞMESİ'), h('div', { style: { fontWeight: 800 } }, e.title), h('div', { class: 'small' }, e.desc)));
    return box;
  }

  // ---- Karar ekranı ----
  let decEls = null;
  function showDecision() {
    const me = D.me, st = me.st, n = D.round;
    if (T.round !== n) resetTel(n);
    try { draft = JSON.parse(sessionStorage.getItem('fo_draft_' + n) || 'null'); } catch (_) { draft = null; }
    if (!draft) draft = me.decision ? JSON.parse(JSON.stringify(me.decision)) : { i: st.i, rr: st.rr, fxDir: 'yok', fxLevel: 0, guide: 0, qe: 0, credit: 0, priority: null, gerekce: '', def: { type: 'yok' }, offer: null, dilemma: null, deal: null, dealReplies: {} };
    if (!draft.def) draft.def = { type: 'yok' };
    if (!draft.dealReplies) draft.dealReplies = {};
    for (const k of ['guide', 'qe', 'credit']) if (draft[k] == null) draft[k] = 0;
    const locked = !!(me.decision && me.decision.locked);
    const coachOn = !(D.flow && D.flow.coach === false);
    const soloHuman = (D.world && D.world.players ? D.world.players.filter(x => !x.bot).length : 2) <= 1;
    const saveDraft = () => { try { sessionStorage.setItem('fo_draft_' + n, JSON.stringify(draft)); } catch (_) { /* yok */ } schedulePreview(); };
    // ---- Danışman ve tahmini sonuç ----
    let pv = null, pvTimer = null, pvSeq = 0;
    const coachBox = h('div', null, h('p', { class: 'small muted' }, 'Danışman durumunu inceliyor…'));
    const pvBox = h('div', null, h('p', { class: 'small muted' }, 'Tahmin hesaplanıyor…'));
    function schedulePreview() { if (!coachOn || locked) return; clearTimeout(pvTimer); pvTimer = setTimeout(runPreview, 280); }
    async function runPreview() {
      const seq = ++pvSeq;
      try {
        const r = await post('/api/preview', { token, i: draft.i, rr: draft.rr, fxDir: draft.fxDir, fxLevel: draft.fxLevel, guide: draft.guide, qe: draft.qe, credit: draft.credit, priority: draft.priority, gerekce: draft.gerekce, def: draft.def, offer: draft.offer });
        if (seq !== pvSeq || !r.ok) return;
        pv = r; renderCoach(); renderPv(); drawRate(); renderTools();
      } catch (_) { /* yok */ }
    }
    const fp = v => '%' + fmt(v, 2);
    function renderCoach() {
      clear(coachBox);
      if (!pv) return;
      coachBox.append(h('ul', { class: 'tips' }, pv.tips.map(t => h('li', { class: 'tip-' + t.k }, t.t))),
        h('div', { class: 'coachbtns' },
          h('button', { class: 'btn primary', onclick: applyAdvice }, '✨ Önerilen ayarları uygula'),
          h('button', { class: 'btn', onclick: () => REHBER.slides() }, '🎓 Nasıl oynanır?'),
          h('button', { class: 'btn ghost', onclick: () => REHBER.tour() }, '🧭 Ekranı tanıt')));
    }
    function applyAdvice(ev) {
      if (!pv) return;
      const a = pv.advice;
      draft.i = a.best; draft.guide = a.tools.guide; draft.qe = a.tools.qe; draft.credit = a.tools.credit;
      draft.priority = a.priority || draft.priority || (pv.now.pi - pv.target > 1 ? 'enflasyon' : pv.now.y < -1 ? 'buyume' : 'enflasyon');
      if (pv.now.months != null && pv.now.months < 3 && draft.fxDir === 'sat') { draft.fxDir = 'yok'; draft.fxLevel = 0; }
      saveDraft(); renderPrio(); drawRate(); renderFx(); drawRr(); renderTools();
      const b = ev && ev.currentTarget; if (b) { b.textContent = '✓ Öneriler uygulandı'; setTimeout(() => { b.textContent = '✨ Önerilen ayarları uygula'; }, 1800); }
    }
    function renderPv() {
      clear(pvBox);
      if (!pv) return;
      const t = pv.target, a = pv.now, b = pv.next;
      const better = (x0, x1, ref) => Math.abs(x1 - ref) < Math.abs(x0 - ref) - 0.05 ? 'good' : Math.abs(x1 - ref) > Math.abs(x0 - ref) + 0.05 ? 'bad' : '';
      const depTxt = x => (x > 0 ? '+' : '') + fmt(x) + '%';
      const tr = (label, v0, v1, cls, hint) => h('tr', null, h('td', null, label, hint ? h('div', { class: 'small muted' }, hint) : null), h('td', null, v0), h('td', { class: 'muted' }, '→'), h('td', { class: cls }, h('b', null, v1)));
      pvBox.append(...[h('table', { class: 'pvt' }, h('tbody', null,
        tr('Enflasyon', fp(a.pi), fp(b.pi), better(a.pi, b.pi, t), 'hedef %' + fmt(t, 0)),
        tr('Büyüme', fp(a.g), fp(b.g), b.y > a.y + 0.05 ? 'good' : b.y < a.y - 0.05 ? 'bad' : '', 'yıllık'),
        tr('İşsizlik', fp(a.u), fp(b.u), b.u < a.u - 0.05 ? 'good' : b.u > a.u + 0.05 ? 'bad' : ''),
        tr('Kur', depTxt(a.dep), depTxt(b.dep) + (Math.abs(b.dep) < 0.05 ? ' (sabit)' : b.dep > 0 ? ' (değer kaybı)' : ' (değer kazancı)'), Math.abs(b.dep) <= 3 ? 'good' : 'bad', 'çeyreklik; + = değer kaybı'),
        b.months != null ? tr('Rezerv', fmt(a.months) + ' ay', fmt(b.months) + ' ay', b.months >= 3 ? (b.months >= a.months ? 'good' : '') : 'bad', 'ithalat karşılama') : null)),
        h('div', { class: 'pvscore ' + (pv.score.benchmark >= 50 ? 'good' : 'bad') }, 'Tahmini tur puanı: ', h('b', null, pv.score.total + '/100'),
          h('span', { class: 'small' }, ' · ölçüte göre başarı ' + Math.round(pv.score.benchmark) + (pv.score.benchmark >= 50 ? ' (ölçütün önündesin)' : ' (ölçütün gerisindesin)'))),
        pv.flags.length ? h('div', { class: 'pvflags' }, pv.flags.map(f => h('div', null, '⚠️ ', h('b', null, 'Denetçi uyarısı: ' + f.baslik), ' — ' + f.aciklama, f.neden ? h('div', { class: 'small muted' }, f.neden) : null)))
          : h('div', { class: 'small good', style: { marginTop: '6px' } }, '✓ Bu kararla denetçinin politika uyarısı beklenmiyor. Gerekçe yazmayı unutma.'),
        pv.defense && pv.defense.length ? h('div', { class: 'small muted', style: { marginTop: '6px' } }, '🛡️ ' + pv.defense.join(' · ')) : null,
        h('p', { class: 'small muted', style: { margin: '6px 0 0' } }, 'Tahmin bu çeyreğin gelişmelerini içerir; diğer ülkelerin kararları, sürpriz haberler ve şans etkileri sonucu değiştirebilir.')].filter(Boolean));
    }
    const timer = h('div', { class: 'timer' }, '–:––');
    topBar(h('div', { class: 'row' }, h('span', { class: 'pill' }, 'Tur ' + n + '/' + D.totalRounds), timer));
    const banner = eventsBanner();
    if ((D.events || []).length > lastEvCount) { if (lastEvCount > 0 || n > 0) SES.vibrate([200, 100, 200]); lastEvCount = (D.events || []).length; }

    // Öncelik
    const prioWrap = h('div', { class: 'prio' });
    const renderPrio = () => { clear(prioWrap); for (const [k, v] of Object.entries(D.priorities)) prioWrap.appendChild(h('button', { class: 'p-' + k + (draft.priority === k ? ' sel' : ''), onclick: () => { draft.priority = k; saveDraft(); renderPrio(); } }, v.label)); };
    renderPrio();

    // Faiz
    const defs = chartDefs(seriesFromHistory(), D.totalRounds);
    const rateChart = h('div', { class: 'chartbox' });
    const rateVal = h('div', { class: 'n' }), rateChg = h('div', { class: 'c' });
    const rateHint = h('div', { class: 'small', style: { margin: '6px 0 0' } }), rateFx = h('p', { class: 'small muted', style: { margin: '4px 0 0' } });
    const drawRate = () => {
      rateVal.textContent = '%' + fmt(draft.i, 2);
      const d = draft.i - st.i; rateChg.textContent = Math.abs(d) < 0.001 ? 'değişiklik yok' : signed(d) + ' puan';
      if (pv && pv.advice) {
        const a = pv.advice, inR = draft.i >= a.lo - 1e-9 && draft.i <= a.hi + 1e-9, onStep = !inR && Math.abs(draft.i - a.best) < 0.01;
        rateVal.parentElement.classList.toggle('inrange', inR || onStep); rateVal.parentElement.classList.toggle('outrange', !inR && !onStep);
        rateHint.textContent = (inR ? '✅ Önerilen aralıktasın. ' : onStep ? '✅ Önerilen kademeli adımdasın. ' : '🧭 ') + 'Önerilen ' + fp(a.best) + (a.hi > a.lo ? ' (uygun aralık ' + fp(a.lo) + '–' + fp(a.hi) + ')' : '') + ' · kural bazlı ölçüt ' + fp(a.iT);
      }
      rateFx.textContent = d > 0.001 ? '↑ Faiz artışı neyi tetikler? Krediler pahalanır, talep ve enflasyon 1–2 çeyrekte düşer; paran değerlenir; büyüme yavaşlar, işsizlik artabilir.'
        : d < -0.001 ? '↓ Faiz indirimi neyi tetikler? Kredi ve harcama canlanır, büyüme desteklenir; ama enflasyon ve kur baskısı artabilir.'
          : 'Faizi sabit tutmak mevcut duruşu korur. Enflasyon hedefin üzerindeyse faizin beklenen enflasyondan yüksek olmasına dikkat et.';
      lineChart(rateChart, Object.assign({}, defs.i, { ghost: { x: n, y: draft.i }, title: 'Politika faizi', subtitle: 'kesikli = senin kararın' }));
    };
    const setI = dv => { draft.i = Math.max(-1, Math.min(100, Math.round((draft.i + dv) * 4) / 4)); saveDraft(); drawRate(); };
    const rateStep = h('div', { class: 'stepper' }, h('button', { onclick: () => setI(-1) }, '−1'), h('button', { onclick: () => setI(-0.25) }, '−¼'), h('div', { class: 'val' }, rateVal, rateChg), h('button', { onclick: () => setI(0.25) }, '+¼'), h('button', { onclick: () => setI(1) }, '+1'));

    // Zorunlu karşılık
    const rrVal = h('div', { class: 'n' }), rrChg = h('div', { class: 'c' });
    const drawRr = () => { rrVal.textContent = '%' + fmt(draft.rr, 1); const d = draft.rr - st.rr; rrChg.textContent = Math.abs(d) < 0.001 ? 'değişiklik yok' : signed(d, 1) + ' puan'; };
    const setRr = dv => { draft.rr = Math.max(0, Math.min(40, Math.round((draft.rr + dv) * 2) / 2)); saveDraft(); drawRr(); };
    const rrStep = h('div', { class: 'stepper' }, h('button', { onclick: () => setRr(-2) }, '−2'), h('button', { onclick: () => setRr(-0.5) }, '−½'), h('div', { class: 'val' }, rrVal, rrChg), h('button', { onclick: () => setRr(0.5) }, '+½'), h('button', { onclick: () => setRr(2) }, '+2'));

    // Ek araçlar: zorunlu karşılık, ileriye dönük yönlendirme, tahvil, kredi sınırı
    const toolsBox = h('div');
    const GUIDE_FX = { '-1': 'Gevşek mesaj ("faizler bir süre düşük kalacak"): büyümeyi destekler ama enflasyon yüksekken güveni zedeler.', 0: 'Nötr: piyasaya ek bir mesaj verilmez.', 1: 'Sıkı mesaj ("gerekirse daha da sıkılaştırırız"): beklentileri aşağı çeker, parayı destekler. Bu turda faizi indirirsen çelişki olur, güven düşer.' };
    const QE_FX = v => v < 0 ? 'Tahvil satışı (parasal sıkılaştırma): uzun vadeli faizler yükselir; büyüme ve enflasyon yavaşlar, para değerlenir.' : v > 0 ? 'Tahvil alımı (parasal genişleme): uzun vadeli faizler düşer, büyüme desteklenir; ama enflasyon ve kur baskısı artar' + (me.country.reserveCurrency ? '.' : ', gelişmekte olan ülkede risk primi de yükselir.') : 'Bilanço değişmez.';
    const CREDIT_FX = { '-1': 'Gevşek sınır: kredi ve büyüme hızlanır; enflasyon ve finansal risk artar.', 0: 'Normal kredi koşulları.', 1: 'Sıkı sınır: kredi ve enflasyon yavaşlar, finansal risk azalır; büyüme biraz düşer.' };
    function renderTools() {
      clear(toolsBox);
      const rec = pv && pv.advice ? pv.advice.tools : null;
      const seg = (key, opts) => { const sg = h('div', { class: 'seg', style: { gridTemplateColumns: 'repeat(' + opts.length + ', 1fr)' } }); for (const [v, l] of opts) sg.appendChild(h('button', { class: draft[key] === v ? 'sel' : '', onclick: () => { draft[key] = v; saveDraft(); renderTools(); } }, l, rec && rec[key] === v ? h('span', { class: 'star', title: 'Danışmanın önerisi' }, ' ★') : null)); return sg; };
      toolsBox.append(
        h('div', { class: 'tool' }, h('div', { class: 'tl' }, '🏛️ Zorunlu karşılık oranı'), rrStep, h('p', { class: 'small muted' }, 'Artırmak bankaların kredi verebileceği parayı azaltır: kredi, talep ve enflasyon yavaşlar. Azaltmak krediyi canlandırır.')),
        h('div', { class: 'tool' }, h('div', { class: 'tl' }, '📣 İleriye dönük yönlendirme'), seg('guide', [[-1, 'Gevşek'], [0, 'Nötr'], [1, 'Sıkı']]), h('p', { class: 'small muted' }, GUIDE_FX[draft.guide])),
        h('div', { class: 'tool' }, h('div', { class: 'tl' }, '📄 Tahvil alım-satımı (bilanço)'), seg('qe', [[-2, 'Güçlü satış'], [-1, 'Satış'], [0, 'Yok'], [1, 'Alım'], [2, 'Güçlü alım']]), h('p', { class: 'small muted' }, QE_FX(draft.qe))),
        h('div', { class: 'tool' }, h('div', { class: 'tl' }, '🧮 Kredi büyüme sınırı'), seg('credit', [[-1, 'Gevşek'], [0, 'Normal'], [1, 'Sıkı']]), h('p', { class: 'small muted' }, CREDIT_FX[draft.credit])),
        rec ? h('p', { class: 'small', style: { margin: '4px 0 0' } }, '★ = danışmanın önerisi') : null);
    }

    // Kur müdahalesi
    const dirSeg = h('div', { class: 'seg' }), lvlSeg = h('div', { class: 'seg' }), fxNote = h('div', { class: 'small muted', style: { marginTop: '6px' } });
    const renderFx = () => {
      clear(dirSeg); clear(lvlSeg);
      [['sat', 'Döviz sat', 'parayı destekle'], ['yok', 'Müdahale yok', ''], ['al', 'Döviz al', 'rezerv biriktir']].forEach(([k, l, s2]) =>
        dirSeg.appendChild(h('button', { class: draft.fxDir === k ? 'sel' : '', onclick: () => { draft.fxDir = k; if (k === 'yok') draft.fxLevel = 0; else if (!draft.fxLevel) draft.fxLevel = 5; saveDraft(); renderFx(); } }, l, s2 ? h('div', { class: 'small muted' }, s2) : null)));
      [[5, 'Küçük', '%5'], [10, 'Orta', '%10'], [20, 'Büyük', '%20']].forEach(([v, l, s2]) =>
        lvlSeg.appendChild(h('button', { class: draft.fxLevel === v ? 'sel' : '', disabled: draft.fxDir === 'yok' ? true : null, onclick: () => { draft.fxLevel = v; saveDraft(); renderFx(); } }, l, h('div', { class: 'small muted' }, s2 + ' rezerv'))));
      const amt = draft.fxDir === 'yok' ? 0 : st.res * draft.fxLevel / 100;
      fxNote.textContent = draft.fxDir === 'yok' ? 'Rezervin: ' + fmt(st.res, 0) + ' milyar $' : '≈ ' + fmt(amt, 1) + ' milyar $ ' + (draft.fxDir === 'sat' ? 'satılacak (rezerv azalır, kur desteklenir)' : 'alınacak (rezerv artar, kur zayıflar)');
    };
    renderFx();

    // Savunma sanayii
    let defCard = null;
    if (me.def && me.catalog) {
      const box = h('div');
      const renderDef = () => {
        clear(box);
        const d = me.def; const act = draft.def;
        const cat = Object.fromEntries(me.catalog.map(p => [p.id, p]));
        if (D.lastRound && D.lastRound.supply) {
          const ch = Object.values(D.lastRound.supply).filter(x => x.excess > 0);
          if (ch.length) box.appendChild(h('div', { class: 'small', style: { color: '#ffd77a', marginBottom: '6px' } }, '⛓ Geçen tur darboğaz: ' + ch.map(x => `${x.icon} ${x.name} (${x.demand}/${x.cap})`).join(', ')));
        }
        if (d.active.length) for (const a of d.active) {
          const p = cat[a.id];
          box.appendChild(h('div', { class: 'proj' }, h('div', { class: 'ph' }, h('strong', null, p.icon + ' ' + p.product), h('span', { class: 'small muted' }, a.progress + '/' + a.duration + ' tur')),
            h('div', { class: 'bar' }, h('i', { style: { width: Math.min(100, a.progress / a.duration * 100) + '%' } })),
            h('div', { class: 'pm' }, p.maker + ' · harcanan ' + fmt(a.spent, 1) + ' mlr $' + (a.delays ? ' · ' + a.delays + ' gecikme' : '') + ' · ' + p.subs.join(', '))));
        } else box.appendChild(h('p', { class: 'small muted', style: { margin: '0 0 6px' } }, 'Aktif projen yok.'));
        if (d.completed.length) box.appendChild(h('div', { class: 'small', style: { margin: '4px 0 8px' } }, '✅ Envanterde: ' + d.completed.map(x => cat[x.id].icon + ' ' + cat[x.id].product).join(', ') + ' · Kapasite ' + d.capacity + '/100'));
        const types = [['yok', 'Devam'], ['baslat', 'Yeni proje'], ['hizlandir', 'Hızlandır'], ['ertele', 'Ertele'], ['iptal', 'İptal']];
        const seg = h('div', { class: 'seg', style: { gridTemplateColumns: 'repeat(5, 1fr)' } });
        for (const [k, l] of types) {
          const busyIds = id => d.active.some(a => a.id === id) || d.completed.some(a => a.id === id) || (d.imports || []).some(a => a.id === id);
          const dis = (k === 'baslat' && me.catalog.every(p => busyIds(p.id))) || (['hizlandir', 'ertele', 'iptal'].includes(k) && !d.active.length);
          seg.appendChild(h('button', { class: act.type === k ? 'sel' : '', disabled: dis ? true : null, onclick: () => {
            draft.def = k === 'baslat' ? { type: 'baslat', projects: [], project: null } : { type: k, project: ['hizlandir', 'ertele', 'iptal'].includes(k) ? d.active[0].id : null }; saveDraft(); renderDef();
          } }, l));
        }
        box.appendChild(seg);
        if (act.type === 'baslat') {
          const grid = h('div', { class: 'pgrid', style: { marginTop: '8px' } });
          const sel = new Set(act.projects || (act.project ? [act.project] : []));
          for (const p of me.catalog) {
            const taken = d.active.some(a => a.id === p.id) || d.completed.some(a => a.id === p.id) || (d.imports || []).some(a => a.id === p.id);
            grid.appendChild(h('button', { class: 'pcard' + (sel.has(p.id) ? ' sel' : ''), disabled: taken ? true : null, onclick: () => { if (sel.has(p.id)) sel.delete(p.id); else sel.add(p.id); const arr = [...sel]; draft.def = { type: 'baslat', projects: arr, project: arr[0] || null }; saveDraft(); renderDef(); } },
              sel.has(p.id) ? h('span', { class: 'pchk' }, '✓') : null,
              h('span', { class: 'pn' }, p.icon + ' ' + p.product), h('div', { class: 'muted' }, p.maker),
              h('div', null, p.duration + ' tur · ' + fmt(p.costRound, 1) + ' mlr $/tur'), h('div', { class: 'muted' }, 'Yerlilik %' + Math.round(p.local * 100) + (p.exportP < 0.1 ? ' · ihracat yok' : '') + ' · ' + p.desc)));
          }
          box.appendChild(h('p', { class: 'small', style: { margin: '0 0 6px' } }, 'Birden çok proje seçebilirsin. ' + (sel.size ? 'Seçilen: ' + sel.size + ' proje · bu tur ek harcama ≈ ' + fmt([...sel].reduce((t, id) => t + (cat[id] ? cat[id].costRound : 0), 0), 1) + ' mlr $' : 'Henüz seçim yok.')));
          box.appendChild(grid);
        } else if (['hizlandir', 'ertele', 'iptal'].includes(act.type) && d.active.length > 1) {
          const seg2 = h('div', { class: 'seg', style: { gridTemplateColumns: '1fr 1fr', marginTop: '8px' } });
          for (const a of d.active) seg2.appendChild(h('button', { class: act.project === a.id ? 'sel' : '', onclick: () => { draft.def = { type: act.type, project: a.id }; saveDraft(); renderDef(); } }, cat[a.id].icon + ' ' + cat[a.id].product));
          box.appendChild(seg2);
        }
        const hint = { yok: 'Projeler planlandığı gibi ilerler.', baslat: 'Yeni proje bu turdan itibaren bütçe harcar; ithal bileşen payı rezervini azaltır.', hizlandir: 'Bu tur maliyet %60 artar, ilerleme iki kat olur (gecikme riski biraz artar).', ertele: 'Bu tur harcama yapılmaz, ilerleme durur.', iptal: 'Harcanan para batık maliyet olur; istihdam kaybı yaşanır.' }[act.type];
        box.appendChild(h('p', { class: 'small muted', style: { margin: '6px 0 0' } }, hint));
      };
      renderDef();
      defCard = h('div', { class: 'card' }, h('h3', null, '5 · Savunma sanayii'), box);
    }

    // İhracat teklifi (şüpheli değilse)
    let offerCard = null;
    const offer = me.def && me.def.offer && me.def.offer.round === n && !me.def.offer.shady ? me.def.offer : null;
    if (offer) {
      const row = h('div', { class: 'seg', style: { gridTemplateColumns: '1fr 1fr', marginTop: '8px' } });
      const renderOffer = () => { clear(row); [['kabul', '✅ Kabul et'], ['ret', 'Reddet']].forEach(([k, l]) => row.appendChild(h('button', { class: draft.offer === k ? 'sel' : '', onclick: () => { draft.offer = k; saveDraft(); renderOffer(); } }, l))); };
      renderOffer();
      offerCard = h('div', { class: 'card offer' }, h('h3', null, '📨 İhracat teklifi'), h('p', { style: { margin: 0 } }, `${offer.buyerFlag || ''} ${offer.buyer}, ${offer.product} için ${fmt(offer.amount, 1)} milyar $ teklif ediyor. Kabul edersen döviz girer, rezervin artar ve kurun rahatlar.`), row);
    }
    // İkilem (gizli teklif)
    let dlCard = null;
    if (me.dilemma) {
      const row = h('div', { class: 'row2' });
      const renderDl = () => { clear(row); row.append(h('button', { class: 'acc' + (draft.dilemma === 'kabul' ? ' sel' : ''), onclick: () => { draft.dilemma = 'kabul'; saveDraft(); renderDl(); } }, me.dilemma.accept), h('button', { class: 'rej' + (draft.dilemma === 'ret' ? ' sel' : ''), onclick: () => { draft.dilemma = 'ret'; saveDraft(); renderDl(); } }, me.dilemma.reject)); };
      renderDl();
      const extra = me.def && me.def.offer && me.def.offer.shady ? h('p', { class: 'small muted' }, `Teklif: ${me.def.offer.buyer}, ${me.def.offer.product}, ${fmt(me.def.offer.amount, 1)} milyar $.`) : null;
      dlCard = h('div', { class: 'card dilemma' }, h('div', { class: 'small', style: { fontWeight: 900, letterSpacing: '.1em', color: '#c9bfff' } }, '📩 YALNIZCA SEN GÖRÜYORSUN'), h('h3', { style: { margin: '4px 0' } }, me.dilemma.title), h('p', { style: { margin: 0 } }, me.dilemma.text), extra, row,
        h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, 'Kararın denetçi tarafından incelenebilir. Seçmezsen teklif reddedilmiş sayılır.'));
    }

    // Oyuncular arası anlaşmalar: gelen teklifler
    let dealsInCard = null;
    if ((me.dealsIn || []).length) {
      const box = h('div');
      const renderIn = () => {
        clear(box);
        for (const d of me.dealsIn) {
          const seg = h('div', { class: 'seg', style: { gridTemplateColumns: '1fr 1fr', marginTop: '6px' } });
          [['kabul', '✅ Satın al'], ['ret', 'Reddet']].forEach(([k, l]) => seg.appendChild(h('button', { class: draft.dealReplies[d.id] === k ? 'sel' : '', onclick: () => { draft.dealReplies[d.id] = k; saveDraft(); renderIn(); } }, l)));
          box.appendChild(h('div', { class: 'proj' }, h('strong', null, d.fromFlag + ' ' + d.fromName + ' → ', Harita.iconSvg(d.project, 18), ' ' + d.product + ' · ' + fmt(d.amount, 1) + ' mlr $'),
            h('div', { class: 'small muted' }, 'Kabul edersen caydırıcılığın hemen +' + d.capGain + ' artar. Ödeme rezervinden çıkar; ithal olduğu için yerli sanayine ve büyümene katkısı olmaz.'), seg));
        }
      };
      renderIn();
      dealsInCard = h('div', { class: 'card dealcard' }, h('h3', null, '🤝 Sana gelen anlaşma teklifleri'), box, h('p', { class: 'small muted', style: { margin: '6px 0 0' } }, 'Yanıt vermezsen teklif reddedilmiş sayılır.'));
    }
    // Oyuncular arası anlaşmalar: teklif ver
    let dealOutCard = null;
    if (me.canDeal && me.def && me.def.completed.length) {
      const cat = Object.fromEntries((me.catalog || []).map(p => [p.id, p]));
      const own = me.def.completed.map(x => x.id).filter(id => cat[id] && cat[id].exportP >= 0.1);
      const box = h('div');
      const renderOut = () => {
        clear(box);
        const pick = draft.deal;
        const seg = h('div', { class: 'seg', style: { gridTemplateColumns: 'repeat(' + Math.min(4, own.length + 1) + ', 1fr)' } });
        seg.appendChild(h('button', { class: !pick ? 'sel' : '', onclick: () => { draft.deal = null; saveDraft(); renderOut(); } }, 'Teklif yok'));
        for (const id of own) seg.appendChild(h('button', { class: pick && pick.project === id ? 'sel' : '', onclick: () => { draft.deal = { project: id, to: null }; saveDraft(); renderOut(); } }, Harita.iconSvg(id, 16), ' ' + cat[id].product));
        box.appendChild(seg);
        if (pick && pick.project) {
          const targets = (D.world.players || []).filter(o => o.code !== me.country.code && !o.inv.includes(pick.project) && !o.imp.includes(pick.project));
          const grid = h('div', { class: 'countries', style: { marginTop: '8px' } });
          for (const o of targets) {
            const price = me.dealPrices && me.dealPrices[o.code] ? me.dealPrices[o.code][pick.project] : null;
            grid.appendChild(h('button', { class: 'cbtn' + (pick.to === o.code ? ' sel' : ''), onclick: () => { draft.deal = { project: pick.project, to: o.code }; saveDraft(); renderOut(); } },
              h('span', { class: 'fl' }, o.flag), h('span', { class: 'nm' }, o.country), h('span', { class: 'csub' }, (o.bot ? '🤖 bot · ' : '') + (price != null ? fmt(price, 1) + ' mlr $' : ''))));
          }
          box.appendChild(targets.length ? grid : h('p', { class: 'small muted' }, 'Bu ürüne sahip olmayan oyuncu kalmadı.'));
        }
        const pend = (me.dealsOut || []).filter(x => x.status === 'bekliyor');
        if (pend.length) box.appendChild(h('p', { class: 'small', style: { margin: '6px 0 0' } }, '⏳ Bekleyen tekliflerin: ' + pend.map(x => x.toFlag + ' ' + x.toName + ' · ' + x.product).join(', ')));
      };
      renderOut();
      dealOutCard = h('div', { class: 'card dealcard' }, h('h3', null, '🤝 Başka ülkeye satış teklifi'), box,
        h('p', { class: 'small muted', style: { margin: '6px 0 0' } }, 'Teklifin gelecek tur karşı tarafa gider. Kabul ederse ihracat geliri alırsın: rezervin artar, kurun rahatlar, büyümen desteklenir.'));
    }

    // Gerekçe
    const ta = h('textarea', { rows: 3, maxlength: 280, placeholder: 'Kararını 1-2 cümleyle açıkla. Örn: "Petrol şoku enflasyonu artıracak; beklentileri korumak için faizi 50 baz puan artırdım, hava savunma projesini hızlandırdım."' });
    ta.value = draft.gerekce || '';
    const cnt = h('span', { class: 'small muted' });
    const upd = () => { cnt.textContent = ta.value.length + '/280'; };
    ta.addEventListener('input', () => { draft.gerekce = ta.value; saveDraft(); upd(); });
    wireTextarea(ta); upd();
    // Gerekçe taslağı: kararından otomatik başlangıç metni (yalnızca tek canlı oyuncunun olduğu oyunlarda; benzer metin bulgusunu önlemek için)
    function makeGerekce() {
      const c = me.country, dI = draft.i - st.i, gap = st.pi - c.target, out = [];
      out.push('Enflasyon %' + fmt(st.pi, 1) + (gap > 0.5 ? ', hedefin ' + fmt(gap, 1) + ' puan üzerinde' : gap < -0.5 ? ', hedefin ' + fmt(-gap, 1) + ' puan altında' : ', hedefe yakın') + '; ' +
        (Math.abs(dI) < 0.01 ? 'faizi %' + fmt(draft.i, 2) + ' seviyesinde sabit tuttum.' : 'faizi %' + fmt(st.i, 2) + ' seviyesinden %' + fmt(draft.i, 2) + ' seviyesine ' + (dI > 0 ? 'yükselttim.' : 'indirdim.')));
      const tight = [], loose = [];
      if (draft.guide > 0) tight.push('sıkı yönlendirme'); else if (draft.guide < 0) loose.push('gevşek yönlendirme');
      if (draft.qe < 0) tight.push('tahvil satışı'); else if (draft.qe > 0) loose.push('tahvil alımı');
      if (draft.credit > 0) tight.push('kredi sınırı'); else if (draft.credit < 0) loose.push('kredi gevşemesi');
      const list = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' ve ' + a[a.length - 1] : a[0];
      if (tight.length) out.push(list(tight).replace(/^./, x => x.toLocaleUpperCase('tr-TR')) + ' ile beklentileri çapalıyorum.');
      if (loose.length) out.push(list(loose).replace(/^./, x => x.toLocaleUpperCase('tr-TR')) + ' ile büyümeyi destekliyorum.');
      if (draft.fxDir === 'sat') out.push('Kuru desteklemek için döviz satıyorum.'); else if (draft.fxDir === 'al') out.push('Rezerv için döviz alıyorum.');
      const pj = draft.def && draft.def.type === 'baslat' ? (draft.def.projects || []).map(id => (me.catalog.find(x => x.id === id) || {}).product).filter(Boolean) : [];
      if (pj.length) out.push((pj.length > 2 ? pj.length + ' savunma projesi' : pj.join(' ve ')) + ' başlatıyorum.');
      // 280 karakteri aşmadan yalnızca tam cümleler eklenir
      let t = '';
      for (const x of out) { const n = t ? t + ' ' + x : x; if (n.length > 280) break; t = n; }
      return t;
    }
    const draftBtn = soloHuman ? h('button', { class: 'btn small', onclick: () => { const t2 = makeGerekce(); ta.value = t2; draft.gerekce = t2; T.typed = (T.typed || 0) + t2.length; saveDraft(); upd(); } }, '📝 Gerekçe taslağı') : null;

    const sentBox = h('div', { class: 'sent hidden' });
    const err = h('div', { class: 'err' });
    const saveBtn = h('button', { class: 'btn block', onclick: () => send(false) }, 'Kaydet (değiştirilebilir)');
    const lockBtn = h('button', { class: 'btn primary block big lockbtn', 'data-tour': 'kilitle', onclick: () => { if (confirm('Kararın kilitlenecek ve artık değiştiremeyeceksin. Emin misin?')) send(true); } }, '🔒 Kararı kilitle ve onayla');
    const form = h('div');
    async function send(lock) {
      err.textContent = '';
      if (!draft.priority) { err.textContent = 'Önce önceliğini seç.'; return; }
      if (draft.def && draft.def.type === 'baslat' && !(draft.def.projects || []).length && !draft.def.project) { err.textContent = 'Başlatacağın projeleri seç ya da "Devam"ı işaretle.'; return; }
      if (draft.deal && !draft.deal.to) { err.textContent = 'Satış teklifi için bir ülke seç ya da "Teklif yok"u işaretle.'; return; }
      saveBtn.disabled = lockBtn.disabled = true;
      if (T.submitAt == null) T.submitAt = Math.round(rel() * 10) / 10;
      try {
        const r = await post('/api/decision', { token, round: n, i: draft.i, rr: draft.rr, fxDir: draft.fxDir, fxLevel: draft.fxLevel, guide: draft.guide, qe: draft.qe, credit: draft.credit, priority: draft.priority, gerekce: draft.gerekce, def: draft.def, offer: draft.offer, dilemma: draft.dilemma, deal: draft.deal, dealReplies: draft.dealReplies, lock, telemetry: telPayload() });
        if (!r.ok) { err.textContent = r.error || 'Gönderilemedi.'; saveBtn.disabled = lockBtn.disabled = false; return; }
        persistTel();
        if (lock) { applyLocked(); SES.vibrate(80); }
        else { sentBox.textContent = '✓ Kaydedildi (' + new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '). Hazır olunca kilitle.'; sentBox.classList.remove('hidden'); saveBtn.disabled = lockBtn.disabled = false; }
      } catch (_) { err.textContent = 'Bağlantı hatası, tekrar dene.'; saveBtn.disabled = lockBtn.disabled = false; }
    }
    function applyLocked() {
      form.style.pointerEvents = 'none'; form.style.opacity = '.55';
      clear(actions).appendChild(h('div', { class: 'locked' }, '🔒 Kararın kilitlendi. Diğer oyuncular bekleniyor…'));
    }
    const actions = h('div', null, sentBox, h('div', { style: { height: '6px' } }), saveBtn, h('div', { style: { height: '8px' } }), lockBtn, err);
    if (me.decision && !locked) { sentBox.textContent = '✓ Kaydedildi. Hazır olunca kilitle.'; sentBox.classList.remove('hidden'); }

    const others = h('div', { class: 'charts two' }, chartBox(defs.pi), chartBox(defs.g), chartBox(defs.u), chartBox(defs.fx), chartBox(defs.res));
    if (defCard) defCard.setAttribute('data-tour', 'savunma');
    const toolsOpen = draft.guide || draft.qe || draft.credit || Math.abs(draft.rr - st.rr) > 0.01;
    form.append(
      h('div', { class: 'card', 'data-tour': 'durum' }, h('h3', null, '📊 Ülkenin şu anki durumu'), kpis(st)),
      coachOn ? h('div', { class: 'card coach', 'data-tour': 'danisman' }, h('h3', null, '🧭 Danışman'), coachBox) : '',
      dlCard || '', dealsInCard || '', offerCard || '',
      h('div', { class: 'card', 'data-tour': 'oncelik' }, h('h3', null, '1 · Önceliğin'), prioWrap),
      h('div', { class: 'card', 'data-tour': 'faiz' }, h('h3', null, '2 · Politika faizi'), rateStep, coachOn ? rateHint : '', rateFx, h('div', { style: { height: '8px' } }), rateChart),
      h('div', { class: 'card', 'data-tour': 'kur' }, h('h3', null, '3 · Kur müdahalesi'), dirSeg, h('div', { style: { height: '6px' } }), lvlSeg, fxNote),
      h('details', { class: 'card toolcard', 'data-tour': 'ekaraclar', open: toolsOpen ? true : null }, h('summary', null, h('h3', { style: { display: 'inline' } }, '4 · Ek araçlar'), h('span', { class: 'small muted' }, ' · zorunlu karşılık, yönlendirme, tahvil, kredi sınırı (isteğe bağlı)')), toolsBox),
      defCard || '', dealOutCard || '',
      coachOn ? h('div', { class: 'card pvcard', 'data-tour': 'tahmin' }, h('h3', null, '🔮 Bu kararla tahmini sonuç (gelecek çeyrek)'), pvBox) : '',
      h('div', { class: 'card', 'data-tour': 'gerekce' }, h('div', { class: 'spread' }, h('h3', null, (defCard ? '6' : '5') + ' · Gerekçe'), h('div', { class: 'row' }, draftBtn, cnt)), ta, h('p', { class: 'small muted', style: { margin: '6px 0 0' } }, '🔎 Denetçi okuyacak. Kendi cümlelerinle yaz; oyundan çıkma ve yapıştırma kayda geçer.')));
    renderTools();
    const qCard = questionsCard();
    clear(app).append(h('div', { id: 'evbanner' }, banner), qCard || '', form, actions,
      h('div', { class: 'card' }, h('details', null, h('summary', null, '📈 Diğer grafikler'), h('div', { style: { height: '8px' } }), others)));
    drawRr();
    requestAnimationFrame(drawRate);
    decEls = { timer, n };
    const otherJobs = chartJobs; chartJobs = [];
    lastCharts = [drawRate].concat(otherJobs);
    for (const d of Object.values(defs)) FO.markSeen(d.key, d.points.length);
    others.closest('details').addEventListener('toggle', () => requestAnimationFrame(() => otherJobs.forEach(f => f())));
    if (locked) applyLocked();
    if (coachOn && !locked) {
      runPreview();
      // İlk karar ekranında adım adım tanıtım turu (bir kez)
      if (!store.get('fo_tour_v2')) setTimeout(() => { if (decEls && decEls.n === n) REHBER.tour(() => store.set('fo_tour_v2', '1')); }, 700);
    }
  }
  function updateDecision() {
    if (!decEls) return;
    const evs = D.events || [];
    if (evs.length > lastEvCount) {
      lastEvCount = evs.length;
      const b = document.getElementById('evbanner');
      if (b) { clear(b).appendChild(eventsBanner()); window.scrollTo({ top: 0, behavior: 'smooth' }); }
      SES.vibrate([300, 120, 300, 120, 300]);
    }
  }

  function questionsCard() {
    const qs = (D.me.questions || []).filter(q => q.open || (q.answer && q.round === D.round));
    if (!qs.length) return null;
    return h('div', { class: 'card qcard' }, h('h3', null, '🔎 Denetçinin sorusu'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Denetçi şu bulgu hakkında tek cümlelik açıklamanı istiyor. Savunman gün sonu raporunda yer alacak.'),
      qs.map(q => {
        if (q.answer) return h('div', { class: 'proj' }, h('strong', null, 'T' + q.round + ' · ' + q.baslik), h('div', { class: 'small' }, '“' + q.answer + '”'), h('div', { class: 'small muted' }, '✓ Savunman kaydedildi.'));
        const inp = h('textarea', { rows: 2, maxlength: 240, placeholder: 'Örn: "Bildirim geldiği için uygulamadan çıktım, başka bir kaynak kullanmadım."' });
        const e = h('div', { class: 'err' });
        return h('div', { class: 'proj' }, h('strong', null, 'T' + q.round + ' · ' + q.baslik), h('div', { class: 'small muted' }, q.aciklama), inp,
          h('button', { class: 'btn', style: { marginTop: '6px' }, onclick: async ev => { const btn = ev.currentTarget; btn.disabled = true; const r = await post('/api/answer', { token, qid: q.id, text: inp.value }); if (!r.ok) { e.textContent = r.error; btn.disabled = false; } else { const box = btn.closest('.proj'); if (box) box.replaceWith(h('div', { class: 'proj' }, h('strong', null, 'T' + q.round + ' · ' + q.baslik), h('div', { class: 'small' }, '“' + inp.value.trim() + '”'), h('div', { class: 'small muted' }, '✓ Savunman kaydedildi.'))); } } }, 'Savunmayı gönder'), e);
      }));
  }

  function showCountdown() {
    decEls = null; awayEnd(); if (T._dirty) sendTel(true);
    topBar(h('span', { class: 'pill' }, 'Tur ' + D.round + ' · kararlar kilitleniyor'));
    cdEl = h('div', { class: 'cdown' }, '5');
    clear(app).append(h('div', { class: 'card center' }, h('h2', null, '⏳ ' + (D.countdownReason || 'Süre doldu')), cdEl, h('p', { class: 'muted' }, 'Kararlar kilitleniyor, sonuçlar birazdan…')));
  }
  let cdEl = null;

  function showProcessing() {
    decEls = null; awayEnd(); if (T._dirty) sendTel(true);
    topBar(h('span', { class: 'pill' }, 'Tur ' + D.round + ' · işleniyor'));
    const d = D.me.decision;
    clear(app).append(h('div', { class: 'card center' }, h('div', { class: 'spinner' }), h('h2', null, '🤖 ' + ((D.processing && D.processing.message) || 'Kararlar işleniyor…')),
      d ? h('p', { class: 'muted' }, 'Kararın: faiz %' + fmt(d.i, 2) + ', zorunlu karşılık %' + fmt(d.rr, 1) + (d.fxDir !== 'yok' ? ', döviz ' + (d.fxDir === 'sat' ? 'satışı' : 'alımı') + ' %' + d.fxLevel : '')) : h('p', { class: 'muted' }, 'Bu tur karar göndermedin; önceki kararın uygulanacak.')));
  }

  function countUp(el, to) {
    const t0 = performance.now();
    const f = t => { const k = Math.min(1, (t - t0) / 1200); el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  }
  function subBox(k, v) { return h('div', { class: 'sub' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, fmt(v, 0)), h('div', { class: 'bar' }, h('i', { style: { width: Math.max(0, Math.min(100, v)) + '%' } }))); }

  function billCard(R) {
    const gains = [`+${R.scores.total} puan`];
    const dd = R.def;
    if (dd) {
      for (const l of dd.logs) { if (l.t === 'complete') gains.push(l.text.replace('🎉 ', '')); if (l.t === 'export') gains.push(l.text.replace('🌍 ', '')); }
    }
    gains.push('büyüme %' + fmt(R.next.g));
    const spent = [];
    if (dd && dd.spend) spent.push('savunmaya ' + fmt(dd.spend, 1) + ' mlr $');
    if (R.dec.fxDir === 'sat') spent.push('döviz satışına ' + fmt(Math.abs(R.dec.fxi), 1) + ' mlr $');
    const overrun = R.findings.filter(f => f.kod === 'S12' || f.kod === 'S13');
    if (overrun.length) spent.push(overrun[0].baslik.toLowerCase());
    if (dd && dd.logs.some(l => l.t === 'supply')) spent.push('tedarik darboğazı maliyeti');
    const top = R.findings.find(f => f.risk === 'Yüksek') || R.findings.find(f => f.risk === 'Orta');
    const det = dd && dd.dilemma && dd.dilemma.detected;
    return h('div', { class: 'card' }, h('h3', null, '🧾 Turun faturası'), h('div', { class: 'bill' },
      h('div', null, h('b', null, '✅ Kazandın:'), gains.join(' · ')),
      h('div', null, h('b', null, '💸 Harcadın:'), spent.length ? spent.join(' · ') : 'ek harcama yok'),
      h('div', null, h('b', null, '🔎 Denetçi (sen):'), det ? '🚨 gizli teklifi yakaladı!' : top ? top.baslik + ' (' + top.risk.toLowerCase() + ' risk)' : 'temiz tur, önemli bulgu yok'),
      worldAuditLine()));
  }

  function worldAuditLine() {
    const A = D.world && D.world.audit; if (!A) return null;
    return h('div', null, h('b', null, '🌍 Denetçi (dünya):'), A.scanned + ' ülke tarandı · ' + (A.irregular.length ? A.irregular.length + ' usulsüzlük (' + A.irregular.map(x => x.flag + ' ' + x.name).join(', ') + ')' : 'usulsüzlük yok') + ' · ' + A.riskyCount + ' yüksek riskli bulgu');
  }
  // Denetim masası: bu tur tüm ülkelerin denetim sonucu
  function auditDeskCard() {
    const A = D.world && D.world.audit; if (!A) return null;
    return h('div', { class: 'card' }, h('h3', null, '🌍 Denetim masası · tüm ülkeler'),
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Denetçi her turda ' + A.scanned + ' ülkenin tamamını aynı kurallarla tarar. Bu tur: ' + A.irregular.length + ' usulsüzlük, ' + A.riskyCount + ' yüksek riskli bulgu, ' + A.clean + ' ülke temiz.'),
      A.irregular.length ? A.irregular.map((x, k) => h('details', { class: 'irrbox', open: k === 0 ? true : null }, h('summary', null, '🚨 ' + x.flag + ' ' + x.name + (x.code === D.me.country.code ? ' (sen)' : '') + ' · ' + x.short), explainBlock(x)))
        : h('p', { class: 'small' }, '✓ Bu tur hiçbir ülkede usulsüzlük yakalanmadı.'),
      A.risky.length ? h('div', { style: { marginTop: '8px' } }, h('b', { class: 'small' }, 'Yüksek riskli bulgular'), h('ul', { class: 'small', style: { paddingLeft: '18px', margin: '4px 0 0' } }, A.risky.map(x => h('li', null, x.flag + ' ' + x.name + ': ' + x.baslik + ' — ' + x.aciklama + (x.neden ? ' ' : ''), x.neden ? h('span', { class: 'muted' }, '(' + x.neden + ')') : null)))) : null,
      h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, 'Not: Ekrandan ayrılma, metin yapıştırma gibi "oyuncu davranışı" bulguları yalnızca canlı oyuncularda ölçülebilir ve yalnızca oyuncunun kendisine gösterilir.'));
  }

  function showResults() {
    decEls = null;
    const me = D.me, R = me.lastResult;
    const nextEl = h('span', { class: 'pill', id: 'autonext' }, '');
    topBar(h('div', { class: 'row' }, h('span', { class: 'pill' }, 'Tur ' + D.round + ' sonuçları'), nextEl));
    const defs = chartDefs(seriesFromHistory(), D.totalRounds);
    const parts = [];
    if (R) {
      parts.push(billCard(R));
      if (R.coach) {
        const cc = R.coach, f2 = v => '%' + fmt(v, 2), inR = cc.i >= cc.lo - 1e-9 && cc.i <= cc.hi + 1e-9;
        parts.push(h('div', { class: 'card coach' }, h('h3', null, '🧭 Danışman değerlendirmesi'),
          h('p', { style: { margin: 0 } }, inR ? `👍 Faizin (${f2(cc.i)}) önerilen aralıktaydı (${f2(cc.lo)}–${f2(cc.hi)}). Kural bazlı ölçüt ${f2(cc.iT)} idi.`
            : cc.best != null && Math.abs(cc.i - cc.best) <= 0.26 ? `👍 Faizini (${f2(cc.i)}) önerilen kademeli adımla ayarladın. Uygun aralık ${f2(cc.lo)}–${f2(cc.hi)}; sonraki turlarda o yöne devam et.`
            : cc.i < cc.lo ? `Faizin (${f2(cc.i)}) önerilen aralığın (${f2(cc.lo)}–${f2(cc.hi)}) altındaydı: ölçüte göre daha gevşek bir politika izledin. Enflasyon beklenenden yavaş düşebilir; gelecek turda faizi artırmayı düşün.`
              : `Faizin (${f2(cc.i)}) önerilen aralığın (${f2(cc.lo)}–${f2(cc.hi)}) üstündeydi: daha sıkı bir politika izledin. Enflasyon hızlı düşer ama büyüme ve istihdam zarar görebilir.`)));
      }
      const big = h('div', { class: 'score-big' }, '0');
      parts.push(h('div', { class: 'card' }, h('div', { class: 'spread' }, h('div', null, h('div', { class: 'small muted' }, 'Tur puanın'), big),
        h('div', { style: { textAlign: 'right' } }, h('div', { class: 'small muted' }, 'Toplam'), h('div', { style: { fontSize: '1.6rem', fontWeight: 800 } }, me.total), h('div', { class: 'small muted' }, 'Sıra: ' + me.rank + '/' + D.leaderboard.length))),
        h('div', { class: 'subs' }, subBox('Makro istikrar', R.scores.stability), subBox('Kurala göre başarı', R.scores.benchmark), subBox('Denetim/yönetişim', R.scores.governance)),
        h('div', { style: { height: '8px' } }), badgesRow(me.badges)));
      requestAnimationFrame(() => countUp(big, R.scores.total));
      const qc = questionsCard(); if (qc) parts.push(qc);
      if (R.def && R.def.dilemma && R.def.dilemma.detected) parts.push(h('div', { class: 'banner-ev flash' }, h('div', { class: 'lbl' }, '🚨 DENETÇİ YAKALADI'), h('div', { style: { fontWeight: 800 } }, R.def.dilemma.title), R.def.dilemma.explain ? explainBlock(R.def.dilemma.explain) : h('div', { class: 'small' }, 'Kabul ettiğin gizli teklif tespit edildi: yönetişim puanın ve güvenilirliğin düştü.')));
      const rowsDef = [
        ['Politika faizi', R.prev.i, R.next.i, 2], ['Enflasyon', R.prev.pi, R.next.pi, 1], ['Büyüme', R.prev.g, R.next.g, 1], ['İşsizlik', R.prev.u, R.next.u, 1],
        ['Kur değer kaybı', R.prev.dep, R.next.dep, 1], me.country.reserveCurrency ? ['Rezerv (mlr $)', R.prev.res, R.next.res, 0] : ['Rezerv (ay)', R.prev.months, R.next.months, 1], ['Güvenilirlik', R.prev.cred * 100, R.next.cred * 100, 0]];
      parts.push(h('div', { class: 'card' }, h('h3', null, '🎯 Hamlen ve sonucu'),
        R.submitted ? null : h('p', { class: 'err' }, 'Bu tur karar göndermedin; önceki kararın uygulandı.'),
        h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Gösterge'), h('th', { class: 'num' }, 'Önce'), h('th', { class: 'num' }, 'Sonra'), h('th', { class: 'num' }, 'Fark'))),
          h('tbody', null, rowsDef.map(([k, a, b, d]) => h('tr', null, h('td', null, k), h('td', { class: 'num' }, fmt(a, d)), h('td', { class: 'num' }, h('strong', null, fmt(b, d))), h('td', { class: 'num muted' }, b - a > 0.005 ? '▲ ' + fmt(b - a, d) : b - a < -0.005 ? '▼ ' + fmt(a - b, d) : '='))))),
        h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, 'Kural bazlı merkez bankası (Taylor kuralı) bu tur faizi %' + fmt(R.taylor, 2) + ' yapardı.')));
      if (R.contrib) {
        const gBox = h('div', { class: 'chartbox', style: { padding: '10px' } }), pBox = h('div', { class: 'chartbox', style: { padding: '10px' } });
        parts.push(h('div', { class: 'card' }, h('h3', null, '🧩 Sonucu neler belirledi?'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Yaklaşık katkılar. Savunma sanayii satırı projelerinin ekonomiye etkisini gösterir.'), gBox, h('div', { style: { height: '8px' } }), pBox));
        chartJobs.push(() => {
          contribChart(gBox, R.contrib.g, { title: 'Büyüme (yıllık %)', highlight: 'savunma', total: R.next.g, totalLabel: 'Toplam büyüme' });
          contribChart(pBox, R.contrib.pi, { title: 'Enflasyondaki değişim (puan)', highlight: 'savunma', total: R.next.pi - R.prev.pi, totalLabel: 'Toplam değişim' });
        });
      }
      const outDone = (me.dealsOut || []).filter(x => x.status !== 'bekliyor');
      if (R.def) parts.push(h('div', { class: 'card' }, h('h3', null, '🛡️ Savunma sanayii'), R.def.logs.length ? h('ul', { class: 'small', style: { paddingLeft: '18px', margin: '0 0 6px' } }, R.def.logs.map(l => h('li', null, l.text))) : h('p', { class: 'small muted' }, 'Bu tur savunma tarafında hareket yok.'),
        outDone.length ? h('p', { class: 'small', style: { margin: '0 0 6px' } }, '🤝 Tekliflerin: ' + outDone.map(x => x.toFlag + ' ' + x.toName + ' (' + x.product + '): ' + ({ kabul: '✅ kabul etti', ret: '❌ reddetti', cevapsiz: 'yanıt vermedi', gecersiz: 'geçersiz' }[x.status] || x.status)).join(' · ')) : null,
        h('div', { class: 'small muted' }, 'Kapasite ' + R.def.state.capacity + '/100 · toplam ihracat ' + fmt(R.def.state.exportRevenue, 1) + ' mlr $' + (R.def.state.offer ? ' · gelecek tur yeni bir ihracat teklifin var!' : ''))));
    }
    parts.push(h('div', { class: 'card' }, h('h3', null, '📈 Ülkenin grafikleri'), h('div', { class: 'charts two' }, chartBox(defs.pi), chartBox(defs.i), chartBox(defs.g), chartBox(defs.u), chartBox(defs.fx), chartBox(defs.res))));
    if (R) parts.push(h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h3', null, '🔎 Denetim raporu'), opinionBadge(R.opinion)),
      R.ai && R.ai.summary ? h('p', null, R.ai.summary) : null,
      h('div', { class: 'small muted', style: { marginBottom: '8px' } }, 'Gerekçe/iletişim puanı: ' + fmt(R.scores.comm, 0) + '/10'),
      findingsList(R.findings)));
    { const ad = auditDeskCard(); if (ad) parts.push(ad); }
    if (D.lastRound && D.lastRound.news) parts.push(h('div', { class: 'card' }, h('h3', null, '📰 Piyasa haberi'), h('p', { style: { margin: 0 } }, D.lastRound.news)));
    if (!isWide()) parts.push(worldCard());
    parts.push(leaderboardCard(10));
    if (D.mode === 'pc' && D.share && !D.share.owner) parts.push(h('p', { class: 'center muted small' }, D.round >= D.totalRounds ? 'Final sonuçlarını ' + (D.share.ownerName || 'kurucu') + ' açacak…' : 'Sonraki turu ' + (D.share.ownerName || 'oyunu kuran oyuncu') + ' başlatacak…'));
    else if (D.mode === 'pc') parts.push(h('div', { class: 'center' }, h('button', { class: 'btn primary big pcbtn', onclick: async ev => { ev.currentTarget.disabled = true; SES.stopSpeech(); await post('/api/pc/next', { token }); } }, D.round >= D.totalRounds ? '🏁 Final sonuçlarını gör' : '▶ Sonraki tur (' + (D.round + 1) + '/' + D.totalRounds + ')')));
    else parts.push(h('p', { class: 'center muted small' }, D.round >= D.totalRounds ? 'Son tur tamamlandı. Sonuçlar birazdan açıklanacak…' : D.flow && D.flow.autoFlow ? 'Sonraki tur otomatik başlayacak.' : 'Sonraki turu yönetici başlatacak…'));
    clear(app).append(...parts);
  }

  function showFinished() {
    decEls = null;
    const me = D.me, F = D.final || {};
    topBar(h('span', { class: 'pill' }, 'Oyun bitti'));
    const mine = F.mine;
    const defs = chartDefs(seriesFromHistory(), D.totalRounds);
    const myAwards = (F.awards || []).filter(a => a.code === me.country.code);
    const parts = [h('div', { class: 'card center' }, h('div', { class: 'small muted' }, 'Final sıralaman'), h('div', { class: 'score-big' }, '#' + me.rank),
      h('div', null, 'Toplam ' + me.total + ' puan · ' + D.leaderboard.length + ' oyuncu'), h('div', { style: { height: '8px' } }), badgesRow(me.badges),
      myAwards.length ? h('div', { style: { marginTop: '10px' } }, myAwards.map(a => h('div', { class: 'award' }, h('span', { class: 'e' }, a.emoji), h('div', null, h('strong', null, a.title), h('div', { class: 'small muted' }, a.reason))))) : null)];
    if (F.awards && F.awards.length) parts.push(h('div', { class: 'card' }, h('h3', null, '🏅 Ödüller'), F.awards.map(a => h('div', { class: 'award' }, h('span', { class: 'e' }, a.emoji), h('div', null, h('strong', null, a.title + ': ' + a.flag + ' ' + a.country), h('div', { class: 'small muted' }, a.reason))))));
    const myDl = (F.mine && F.mine.dilemmas) || [];
    if (myDl.length) parts.push(h('div', { class: 'card dilemma' }, h('h3', null, '🕵️ Kara kutu: gizli tekliflerin'),
      h('ul', { class: 'small', style: { paddingLeft: '18px', margin: 0 } }, myDl.map(d => h('li', null, 'T' + d.round + ' · ' + d.title + ' → ' + (d.choice === 'kabul' ? (d.detected ? '🚨 kabul ettin, denetçi yakaladı' + (d.byAI ? ' (YZ analitiği)' : '') : '😶 kabul ettin, denetçi kaçırdı') : d.choice === 'ret' ? '⚖️ reddettin' : 'yanıt vermedin'))))));
    if (mine) {
      parts.push(h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h3', null, '📑 Gün sonu denetim değerlendirmen'), opinionBadge((F.ai && F.ai.opinion) || mine.opinion)),
        F.aiStatus === 'pending' ? h('p', { class: 'muted' }, '🤖 Yapay zekâ denetçi raporunu yazıyor…') : null,
        F.ai ? [h('p', null, F.ai.overall), F.ai.defense ? h('p', null, h('strong', null, '🛡️ Savunma: '), F.ai.defense) : null,
          F.ai.strengths && F.ai.strengths.length ? h('div', null, h('strong', null, 'Güçlü yönler'), h('ul', null, F.ai.strengths.map(x => h('li', null, x)))) : null,
          F.ai.improve && F.ai.improve.length ? h('div', null, h('strong', null, 'Gelişim alanları'), h('ul', null, F.ai.improve.map(x => h('li', null, x)))) : null,
          h('div', { class: 'row' }, h('strong', null, 'Suistimal değerlendirmesi:'), riskBadge(F.ai.fraudLevel)), h('p', null, F.ai.fraud)]
          : h('div', null, h('div', { class: 'row' }, h('strong', null, 'Suistimal risk seviyesi:'), riskBadge(mine.fraudLevel)),
            h('p', { class: 'small muted' }, 'Bulgu dağılımı: ' + mine.counts['Yüksek'] + ' yüksek, ' + mine.counts['Orta'] + ' orta, ' + mine.counts['Düşük'] + ' düşük riskli.')),
        mine.defense ? h('p', { class: 'small' }, '🛡️ Envanterde: ' + (mine.defense.completed.map(x => x.icon + ' ' + x.name).join(', ') || 'yok') + ' · ihracat ' + fmt(mine.defense.exportRevenue, 1) + ' mlr $') : null,
        mine.integrity.length ? h('details', null, h('summary', null, 'Bütünlük bulguları (' + mine.integrity.length + ')'), findingsList(mine.integrity.map(f => Object.assign({ tur: 'bütünlük' }, f)), { round: true, noAdvice: true })) : h('p', { class: 'small' }, '✓ Bütünlük bulgusu yok.')));
    }
    if (F.irregular && F.irregular.length) parts.push(h('div', { class: 'card' }, h('h3', null, '🌍 Tüm ülkelerin usulsüzlükleri (oyun sonu açıklaması)'),
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Oyun boyunca ' + new Set(F.irregular.map(x => x.code)).size + ' ülkede ' + F.irregular.length + ' usulsüzlük yaşandı; denetçi ' + F.irregular.filter(x => x.detected).length + ' tanesini yakaladı. Kaçırılanlar ilk kez burada açıklanıyor.'),
      F.irregular.map(x => h('details', { class: 'irrbox' + (x.detected ? '' : ' missed') }, h('summary', null, 'T' + x.round + ' · ' + x.flag + ' ' + x.name + (x.code === me.country.code ? ' (sen)' : '') + ' · ' + x.title + ' · ' + (x.detected ? '🚨 yakalandı' : '😶 denetçi kaçırdı')), x.explain ? explainBlock(Object.assign({}, x.explain, x.detected ? {} : { sonuc: null })) : null))));
    parts.push(h('div', { class: 'card' }, h('h3', null, '📈 Oyun boyunca ülken'), h('div', { class: 'charts two' }, chartBox(defs.pi), chartBox(defs.i), chartBox(defs.g), chartBox(defs.u), chartBox(defs.fx), chartBox(defs.res))));
    parts.push(leaderboardCard());
    if (D.share && D.share.cloud) { const box = h('div'); parts.push(box); fetch('/api/lobbyinfo?token=' + encodeURIComponent(token), { cache: 'no-store' }).then(r => r.json()).then(info => { if (info.soloAllowed) box.append(soloCard(info.countries, true)); }).catch(() => {}); }
    parts.push(h('p', { class: 'center muted small' }, 'Katıldığın için teşekkürler! 🎉'));
    clear(app).append(...parts);
  }

  // ---------------- Dünya: harita ve tur yayını ----------------
  const isWide = () => window.innerWidth >= 1100;
  let narrowPlayed = 0, pendingNarrow = null;
  const worldPlayers = () => (D.world.players || []).map(p => Object.assign({}, p, { me: p.code === D.me.country.code }));
  // Dar ekran (telefon): sonuç ekranında küçük harita + akış + "Haritada izle"
  function worldCard() {
    const box = h('div', { class: 'mapholder' }), cap = h('div', { class: 'small', style: { minHeight: '1.4em', margin: '6px 0', fontWeight: 700 } }), feed = h('div', { class: 'feed' });
    const beats = D.world.beats || [];
    let map = null, tok = { stop: false };
    const playNarrow = () => {
      if (!map) return; tok.stop = true; tok = { stop: false };
      const fin = worldPlayers();
      map.update(fin.map(p => Object.assign({}, p, { pi: p.prevPi != null ? p.prevPi : p.pi, g: p.prevG != null ? p.prevG : p.g })), 'results'); map.setZones([]);
      SES.stopSpeech();
      Harita.playBeats(map, beats, { voice: soundOn(), token: tok,
        onBeat: b => { cap.textContent = b.t; if (b.k === 'ekonomi') map.update(fin, 'results'); Harita.beatOverlay(box, b, fin, Math.max(2500, (b.dur - 0.6) * 1000)); },
        onEnd: () => { cap.textContent = ''; map.setZones(Harita.zonesOf(D.lastRound && D.lastRound.events)); } });
    };
    const btn = h('button', { class: 'btn', onclick: () => { SES.unlock(); playNarrow(); } }, '▶ Haritada izle');
    Harita.create(box, { mini: true, mode: 'results' }).then(m => {
      map = m; m.update(worldPlayers(), 'results'); m.setZones(Harita.zonesOf(D.lastRound && D.lastRound.events));
      // Ses açıksa tur yayını telefonda da kendiliğinden sesli oynar (her tur bir kez)
      if (soundOn() && narrowPlayed !== D.round && beats.length) {
        if (SES.enabled) { narrowPlayed = D.round; playNarrow(); }
        else { const r = D.round; pendingNarrow = () => { if (narrowPlayed !== r && D.round === r && D.phase === 'results') { narrowPlayed = r; playNarrow(); } }; }
      }
    });
    feed.append(...beats.slice().reverse().map(b => h('div', { class: 'fi small k-' + b.k }, b.t)));
    return h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h3', { style: { margin: 0 } }, '🌍 Dünyada bu tur'), btn), box, cap,
      h('div', { class: 'mapkey' }, Object.values(Harita.STATUS).map(x => h('span', null, h('b', { style: { background: x.color } }), x.label))), h('div', { style: { height: '8px' } }), feed);
  }
  // Geniş ekran (bilgisayar): sağda büyük harita; sonuçlarda tur yayını kendiliğinden oynar
  let wmap = null, wkey = '', wTok = { stop: false }, wPlayed = 0, wFirst = true;
  function renderWorld() {
    const wide = isWide() && D && D.world && D.me;
    document.body.classList.toggle('wide', !!wide);
    if (D && D.mode === 'pc' && SES.enabled && soundOn()) { SES.setMusic(true); SES.music({ lobby: 'sakin', decision: 'gergin', countdown: 'gergin', processing: 'gergin', results: 'aksiyon', finished: 'sakin' }[D.phase] || 'off'); }
    if (!wide) { if (wkey) { clear(side); wkey = ''; wmap = null; wTok.stop = true; } wFirst = false; return; }
    const mode = D.phase === 'results' ? 'results' : D.phase === 'finished' ? 'final' : D.phase === 'lobby' ? 'lobby' : 'decision';
    const k = D.phase + ':' + D.round + ':' + window.innerWidth;
    if (k !== wkey) {
      wkey = k; wTok.stop = true; const tok = wTok = { stop: false };
      const box = h('div', { class: 'mapholder' }), cap = h('div', { class: 'caption' }), feed = h('div', { class: 'feed' });
      const title = mode === 'results' ? 'Tur ' + D.round + ' yayını' : mode === 'decision' ? 'Tur ' + D.round + ' · kararlar' : mode === 'final' ? 'Final' : 'Lobi';
      clear(side).append(h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h3', { style: { margin: 0 } }, '🌍 Dünya · ' + title), mode === 'results' ? h('button', { class: 'btn', onclick: () => play() }, '🔁 Tekrar oynat') : null),
        box, cap, mode === 'results' || mode === 'final' ? h('div', { class: 'mapkey' }, Object.values(Harita.STATUS).map(x => h('span', null, h('b', { style: { background: x.color } }), x.icon + ' ' + x.label))) : null, h('div', { style: { height: '8px' } }), feed));
      wmap = null;
      const fill = () => clear(feed).append(...(D.world.beats || []).slice().reverse().map(b => h('div', { class: 'fi k-' + b.k }, b.t)));
      function play() {
        if (!wmap) return;
        wTok.stop = true; const t2 = wTok = { stop: false };
        const fin = worldPlayers();
        wmap.update(fin.map(p => Object.assign({}, p, { pi: p.prevPi != null ? p.prevPi : p.pi, g: p.prevG != null ? p.prevG : p.g, total: p.total - (p.last || 0), last: null })), 'results'); wmap.setZones([]);
        clear(feed); const items = [];
        SES.stopSpeech();
        Harita.playBeats(wmap, D.world.beats || [], { voice: soundOn(), token: t2,
          onBeat: b => { cap.textContent = b.t; items.forEach(x => x.classList.remove('now')); const it = h('div', { class: 'fi now k-' + b.k }, b.t); items.unshift(it); clear(feed).append(...items);
            if (b.k === 'ekonomi') wmap.update(fin, 'results');
            Harita.beatOverlay(box, b, fin, Math.max(2500, (b.dur - 0.6) * 1000)); },
          onEnd: () => { wmap.setZones(Harita.zonesOf(D.lastRound && D.lastRound.events)); } });
      }
      Harita.create(box, { mode }).then(m => {
        if (tok.stop) return;
        wmap = m;
        if (mode === 'results') {
          const beats = D.world.beats || [];
          if (!wFirst && wPlayed !== D.round && beats.length) { wPlayed = D.round; play(); }
          else { wPlayed = D.round; m.update(worldPlayers(), 'results'); m.setZones(Harita.zonesOf(D.lastRound && D.lastRound.events)); fill(); }
        } else { m.update(worldPlayers(), mode); m.setZones(Harita.zonesOf(mode === 'decision' ? D.events : mode === 'final' && D.lastRound ? D.lastRound.events : [])); }
        if (mode === 'decision') feed.append(...(D.world.deals || []).filter(x => x.status === 'bekliyor' && x.round === D.round).map(x => { const a = D.world.players.find(p => p.code === x.from), b = D.world.players.find(p => p.code === x.to); return a && b ? h('div', { class: 'fi k-anlasma' }, `🤝 ${a.flag} ${a.country} → ${b.flag} ${b.country}: ${x.product} teklifi`) : null; }));
      });
    } else if (wmap && mode !== 'results') { wmap.update(worldPlayers(), mode); if (mode === 'decision') wmap.setZones(Harita.zonesOf(D.events)); }
    wFirst = false;
  }
  window.addEventListener('resize', () => { if (D) renderWorld(); });

  // Zamanlayıcılar
  setInterval(() => {
    if (!D) return;
    if (D.phase === 'decision' && decEls) {
      if (D.paused) { decEls.timer.textContent = '⏸ ' + fmtClock(D.pausedRemaining || 0); decEls.timer.classList.remove('low'); return; }
      const left = D.roundEndsAt - serverNow();
      decEls.timer.textContent = fmtClock(left);
      decEls.timer.classList.toggle('low', left < 20000);
    } else if (D.phase === 'countdown' && cdEl) {
      cdEl.textContent = Math.max(1, Math.ceil((D.countdownEndsAt - serverNow()) / 1000));
    } else if (D.phase === 'results') {
      const el = document.getElementById('autonext');
      if (el) el.textContent = D.paused ? '⏸ duraklatıldı' : D.autoNextAt ? (D.round >= D.totalRounds ? 'Final ' : 'Sonraki tur ') + fmtClock(D.autoNextAt - serverNow()) : '';
    }
  }, 250);

  function start() {
    if (pollerRef) pollerRef.stop();
    if (!token) { showJoin(); return; }
    pollerRef = poller(v => `/api/state?token=${encodeURIComponent(token)}&v=${v}`, j => {
      if (j.needJoin) { store.del('fo_token'); token = null; pollerRef.stop(); showJoin(j.phase === 'finished' ? 'Bu oyun bitti.' : ''); return; }
      if (!j.ok) return;
      D = j; render();
    }, e => { conn.classList.toggle('hidden', !e); });
  }
  start();
})();
