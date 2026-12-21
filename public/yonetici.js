'use strict';
(function () {
  const { h, $, clear, fmt, poller, post, serverNow, lineChart, chartDefs, fmtClock, opinionBadge, riskBadge, findingsList, badgesRow } = FO;
  const bar = $('#bar'), main = $('#main'), tabsEl = $('#tabs'), conn = $('#conn');
  const qs = new URLSearchParams(location.search);
  let KEY = qs.get('key') || '';
  try { if (KEY) sessionStorage.setItem('fo_hostkey', KEY); else KEY = sessionStorage.getItem('fo_hostkey') || ''; } catch (_) { /* yok */ }
  const HK = { 'x-host-key': KEY };
  let D = null, tab = 'kontrol', key = '', timerEl = null, liveEls = {}, charts = [], pollRef = null;

  function toast(msg) { const t = h('div', { class: 'toast' }, msg); document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
  async function act(action, body, okMsg) {
    try { const r = await post('/api/host/' + action, body || {}, HK); if (!r.ok && r.error) toast('⚠ ' + r.error); else if (okMsg) toast(okMsg); if (pollRef) pollRef.force(); return r; }
    catch (_) { toast('⚠ Bağlantı hatası'); }
  }
  const joinUrl = () => (D.joinBase ? D.joinBase + '/?pin=' + D.pin : null);
  const displayUrl = () => location.origin + '/ekran?d=' + D.displayKey;
  const qr = (text, size) => h('img', { alt: 'Karekod', src: '/api/host/qr.svg?key=' + encodeURIComponent(KEY) + '&text=' + encodeURIComponent(text), style: size ? { width: size + 'px', height: size + 'px' } : null });
  function copyRow(text) {
    const inp = h('input', { type: 'text', readonly: true, value: text });
    return h('div', { class: 'copyrow' }, inp, h('button', { class: 'btn', onclick: () => { inp.select(); try { navigator.clipboard.writeText(text); } catch (_) { document.execCommand('copy'); } toast('Kopyalandı'); } }, 'Kopyala'));
  }
  const cname = code => { const c = D.countries.find(x => x.code === code); return c ? c.flag + ' ' + c.name : code; };
  const pname = (id, code) => { const p = D.projects.find(x => x.id === id); const pr = code && D.productNames && D.productNames[code] && D.productNames[code][id]; return p ? p.icon + ' ' + (pr || p.short) : id; };
  const SRC = { yz: '🎲 Otomatik (YZ)', deste: '🎲 Otomatik', 'yönetici': '🎬 Yönetici', durum: '⚔️ Süren durum' };

  // ---------- üst şerit ----------
  function renderBar() {
    const phaseTxt = { lobby: 'Lobi', decision: 'Karar süresi', countdown: 'Geri sayım', processing: 'İşleniyor', results: 'Tur sonuçları', finished: 'Oyun bitti' }[D.phase];
    timerEl = h('div', { class: 'timer' }, '');
    clear(bar).appendChild(h('div', { class: 'hbar' }, h('div', { class: 'hwrap' },
      h('div', { class: 'brand' }, h('span', { class: 'logo' }, '🏦'), h('div', null, 'Fed Oyunu · Yönetici', h('div', { class: 'small muted' }, 'PIN ' + D.pin + ' · ' + D.players.length + '/' + D.maxPlayers + ' oyuncu'))),
      h('div', { class: 'row' }, h('span', { class: 'pill' }, phaseTxt + (D.round ? ' · Tur ' + D.round + '/' + D.totalRounds : '') + (D.paused ? ' · ⏸' : '')), timerEl,
        D.phase !== 'lobby' && D.phase !== 'finished' ? (D.paused ? h('button', { class: 'btn good', onclick: () => act('resume', {}, 'Devam') }, '▶ Devam') : h('button', { class: 'btn', onclick: () => act('pause', {}, 'Duraklatıldı') }, '⏸ Duraklat')) : null,
        h('a', { class: 'btn primary', href: displayUrl(), target: '_blank', rel: 'noopener' }, '📺 Sinevizyon ekranını aç')))));
  }
  function renderTabs() {
    clear(tabsEl);
    [['kontrol', '🎛 Oyun'], ['olay', '🎬 Senaryo'], ['savunma', '🛡️ Savunma'], ['grafik', '📈 Grafikler'], ['denetim', '🔎 Denetim'], ['ayar', '⚙ Ayarlar'], ['rapor', '📑 Rapor ve tekrar oynatma']].forEach(([k, l]) =>
      tabsEl.appendChild(h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; key = ''; renderTabs(); render(); } }, l)));
  }

  function render() {
    renderBar();
    const k = tab + ':' + D.phase + ':' + D.round + ':' + D.paused + ':' + (tab === 'kontrol' && D.phase === 'lobby' ? D.players.map(p => p.id + p.code).join(',') + (D.publicUrl || '') + D.tunnel.status + D.settings.bots + D.settings.botTotal + D.settings.botDifficulty + D.settings.netMode + D.settings.lanPick + (D.lanUrls || []).join() + D.internet : '') + (tab === 'kontrol' ? D.settings.netMode + D.tunnel.status + (D.joinBase || '') : '') +
      (tab === 'olay' ? JSON.stringify(D.pendingEvent) + (D.eventsMeta || []).length : '') + (tab === 'rapor' || D.phase === 'finished' ? (D.final ? D.final.aiStatus : '') : '') + (tab === 'grafik' ? D.series.length : '') +
      (tab === 'denetim' ? (D.questions || []).filter(q => q.answer).length : '') + (tab === 'kontrol' && (D.phase === 'decision' || D.phase === 'countdown') ? D.players.filter(p => p.locked).length + ':' + (D.eventsMeta || []).length : '');
    if (k !== key) {
      key = k; charts = []; liveEls = {};
      clear(main);
      ({ kontrol: renderKontrol, olay: renderOlay, savunma: renderSavunma, grafik: renderGrafik, denetim: renderDenetim, ayar: renderAyar, rapor: renderRapor }[tab])();
      requestAnimationFrame(() => charts.forEach(f => f()));
    }
    updateLive();
  }

  // ---------- Oyun (kontrol) ----------
  function joinCard() {
    const t = D.tunnel || {};
    const yerel = D.settings.netMode === 'yerel';
    const seg = h('div', { class: 'seg', style: { gridTemplateColumns: '1fr 1fr', marginBottom: '10px' } },
      h('button', { class: !yerel ? 'sel' : '', onclick: () => act('net', { netMode: 'internet' }, 'İnternet modu') }, '🌐 İnternetli', h('div', { class: 'small muted' }, 'herkes kendi interneti')),
      h('button', { class: yerel ? 'sel' : '', onclick: () => act('net', { netMode: 'yerel' }, 'Yerel ağ modu') }, '📶 İnternetsiz', h('div', { class: 'small muted' }, 'aynı Wi-Fi / hotspot')));
    const lanSel = (D.lanUrls || []).length > 1 ? h('select', { onchange: e => act('net', { lanPick: Number(e.target.value) }, 'Adres seçildi') }, D.lanUrls.map((u, k) => h('option', { value: k, selected: k === D.settings.lanPick ? true : null }, u))) : null;
    const status = yerel
      ? (D.joinBase ? '📶 Yerel ağ adresi: oyuncular bu bilgisayarla AYNI Wi-Fi\'ye ya da aynı hotspot\'a bağlanıp karekodu okutur. İnternet gerekmez.' : '⚠ Bu bilgisayar bir ağa bağlı değil. Bir telefonun hotspot\'unu aç (mobil veri kapalı olabilir), bilgisayarı ve oyuncuları ona bağla.')
      : D.publicUrl ? '🌐 İnternet linki hazır: herkes kendi internetiyle katılabilir.' : t.status === 'bağlanıyor' ? '⏳ İnternet linki hazırlanıyor…' : '⚠ ' + (t.message || 'İnternet linki yok').replace(/\.?$/, '.') + ' Şimdilik yalnızca aynı ağdakiler katılabilir.';
    if (D.cloud) {
      const ju = joinUrl();
      return h('div', { class: 'card' }, h('h3', null, '📲 Katılım (☁️ bulut sunucusu)'),
        h('div', { class: 'joinbox' }, ju ? qr(ju) : null,
          h('div', null, h('div', { class: 'muted small' }, 'Oyun PIN\'i'), h('div', { class: 'pinmid' }, D.pin),
            h('div', { class: 'small', style: { margin: '6px 0' } }, '☁️ Oyun bulutta çalışıyor: link kalıcıdır, bilgisayarın kapalı olsa bile herkes telefonundan ya da bilgisayarından katılabilir.'),
            ju ? copyRow(ju) : h('p', { class: 'err' }, 'Sunucunun genel adresi bulunamadı (PUBLIC_URL ortam değişkenini tanımla).'))),
        D.multi ? roomsBox() : null,
        h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, 'Ücretsiz bulut planında sunucu 15 dakika kimse girmezse uykuya geçer; ilk girişte yaklaşık 1 dakikada uyanır. Uyandığında önceki oyun silinir: raporu oyun biter bitmez indir. Yapay zekâ: ' + (D.aiActive ? '✅ açık' : 'kapalı (anahtar girilmedi)') + '.'));
    }
    const ju = joinUrl();
    return h('div', { class: 'card' }, h('h3', null, '📲 Katılım ve bağlantı'), seg,
      h('div', { class: 'joinbox' }, ju ? qr(ju) : h('div', { class: 'small muted', style: { width: '170px', textAlign: 'center' } }, t.status === 'bağlanıyor' ? '⏳ İnternet linki hazırlanıyor…' : '⚠ İnternet linki yok'),
        h('div', null, h('div', { class: 'muted small' }, 'Oyun PIN\'i'), h('div', { class: 'pinmid' }, D.pin),
          h('div', { class: 'small', style: { margin: '6px 0' } }, status), lanSel ? h('div', null, h('label', { class: 'lbl' }, 'Karekoddaki yerel adres'), lanSel) : null,
          ju ? copyRow(ju) : null,
          !yerel && !ju && t.status !== 'bağlanıyor' ? h('button', { class: 'btn ghost', style: { marginTop: '6px' }, onclick: () => act('net', { netMode: 'yerel' }, 'Yerel ağ modu') }, '📶 Şimdilik yerel ağ linkini kullan (aynı Wi-Fi)') : null,
          !yerel && !D.publicUrl && t.status !== 'bağlanıyor' ? h('button', { class: 'btn ghost', style: { marginTop: '6px' }, onclick: () => act('retunnel', {}, 'İnternet linki yeniden deneniyor…') }, '🔄 İnternet linkini yeniden dene') : null)),
      h('p', { class: 'small muted', style: { margin: '8px 0 0' } }, 'Yapay zekâ: ' + (D.internet === false ? '📴 internet yok, kural tabanlı denetim ve şablon anlatım kullanılıyor' : D.aiActive ? '✅ açık' : 'kapalı (anahtar girilmedi ya da kapatıldı)') + '. Harita, ses efektleri ve oyunun tamamı internetsiz çalışır.'));
  }
  function modeCard() {
    const st = D.settings;
    const total = h('input', { type: 'number', min: 2, max: D.countries.length, value: st.botTotal, style: { width: '90px' } });
    total.addEventListener('change', () => act('settings', { botTotal: Number(total.value) }));
    const diff = h('select', { onchange: e => act('settings', { botDifficulty: e.target.value }) }, [['kolay', 'Kolay'], ['orta', 'Orta'], ['zor', 'Zor']].map(([v, l]) => h('option', { value: v, selected: st.botDifficulty === v ? true : null }, l)));
    const botChk = h('input', { type: 'checkbox', checked: st.bots ? true : null });
    botChk.addEventListener('change', () => act('settings', { bots: botChk.checked }, botChk.checked ? 'Botlar açık' : 'Botlar kapalı (yalnızca canlı oyuncular)'));
    return h('div', { class: 'card' }, h('h3', null, '🤖 Botlar'),
      h('label', { class: 'chk' }, botChk, h('span', null, 'Boş ülkeleri botlar oynasın', h('div', { class: 'small muted' }, 'Açıkken oyun başlarken toplam ülke sayısına kadar boş ülkeleri botlar alır. Kapalıyken yalnızca canlı oyuncular oynar; diğer ülkeler arka planda otomatik pilotta kalır.'))),
      h('div', { class: 'row', style: { margin: '6px 0' } }, h('span', { class: 'small' }, 'Toplam ülke (canlı + bot):'), total, h('span', { class: 'small' }, 'Bot zorluğu:'), diff),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => act('bots', { action: 'fill' }, 'Botlar eklendi') }, '🤖 Botları şimdi ekle'), D.players.some(p => p.bot) ? h('button', { class: 'btn ghost', onclick: () => act('bots', { action: 'clear' }, 'Botlar çıkarıldı') }, 'Botları çıkar') : null),
      h('p', { class: 'small muted' }, 'Lobide bir oyuncu botun ülkesini seçerse bot başka bir boş ülkeye geçer.'));
  }
  // Açılış seçimi: tek başına (bu bilgisayarda, aynı pencerede) ya da arkadaşlarla
  let friendsChosen = false;
  try { friendsChosen = sessionStorage.getItem('fo_mode') === 'cok'; } catch (_) { /* yok */ }
  function welcomeCard() {
    const nm = h('input', { type: 'text', maxlength: 20, placeholder: 'Adın', value: 'Oyuncu', style: { maxWidth: '220px' } });
    const cs = h('select', { style: { maxWidth: '240px' } }, D.countries.map(c => h('option', { value: c.code, selected: c.code === 'TR' ? true : null }, c.flag + ' ' + c.name)));
    const pcTotal = h('input', { type: 'number', min: 2, max: D.countries.length, value: 10, style: { width: '80px' } });
    const pcDiff = h('select', { style: { width: 'auto' } }, [['kolay', 'Kolay'], ['orta', 'Orta'], ['zor', 'Zor']].map(([v, l]) => h('option', { value: v, selected: v === 'orta' ? true : null }, l)));
    const startSolo = async ev => {
      if (!D.multi && D.players.some(p => !p.bot) && !confirm('Mevcut oyun silinip tek kişilik oyun açılsın mı?')) return;
      ev.currentTarget.disabled = true;
      const r = await act('pc-solo', { name: nm.value, country: cs.value, botTotal: Number(pcTotal.value), botDifficulty: pcDiff.value });
      if (r && r.ok) location.href = '/?t=' + encodeURIComponent(r.token); else ev.currentTarget.disabled = false;
    };
    return h('div', { class: 'card welcome' }, h('h2', { style: { marginTop: 0 } }, 'Nasıl oynayacaksınız?'),
      h('div', { class: 'wgrid' },
        h('div', { class: 'wopt' }, h('div', { class: 'wic' }, '👤'), h('h3', null, 'Tek başıma oynayacağım'),
          h('p', { class: 'small muted' }, D.cloud ? 'Bu pencerede oynarsın; seçtiğin ülkeyi sen, diğerlerini botlar yönetir. Oyun içindeki "🔗 Paylaş" ile arkadaşlarını da çağırabilirsin.' : 'Bu bilgisayarda, bu pencerede oynarsın. Telefon, karekod ve internet gerekmez. Seçtiğin ülkeyi sen, diğerlerini botlar yönetir.'),
          h('div', { class: 'row' }, nm, cs), h('div', { class: 'row', style: { marginTop: '6px' } }, h('span', { class: 'small' }, 'Toplam ülke:'), pcTotal, h('span', { class: 'small' }, 'Bot zorluğu:'), pcDiff),
          h('button', { class: 'btn primary big block', style: { marginTop: '10px' }, onclick: startSolo }, '▶ Oyuna başla')),
        h('div', { class: 'wopt' }, h('div', { class: 'wic' }, '👥'), h('h3', null, 'Arkadaşlarla oynayacağız'),
          h('p', { class: 'small muted' }, 'Herkes kendi telefonundan karekodu okutup katılır. Sinevizyonda dünya haritası ve tur yayını gösterilir. İstersen boş ülkeleri botlar oynar.'),
          h('button', { class: 'btn big block', style: { marginTop: '10px' }, onclick: () => { friendsChosen = true; try { sessionStorage.setItem('fo_mode', 'cok'); } catch (_) { /* yok */ } key = ''; render(); } }, '👥 Çok oyunculu lobiyi aç'))));
  }
  // Bulutta açık oyun odaları: her "Yeni oyun başlat" ayrı bir oda açar; ana oda bu paneldeki oyundur
  let roomsEl = null, roomsTimer = null, roomsData = null, roomsAt = 0;
  function roomsBox() {
    roomsEl = h('div', { class: 'rooms' }, h('div', { class: 'small muted' }, 'Açık oyunlar yükleniyor…'));
    if (roomsData && Date.now() - roomsAt < 10000) drawRooms(roomsData); else loadRooms();
    clearInterval(roomsTimer); roomsTimer = setInterval(() => { if (roomsEl && document.body.contains(roomsEl)) loadRooms(); else clearInterval(roomsTimer); }, 15000);
    return h('div', { style: { marginTop: '10px' } }, h('h4', { style: { margin: '6px 0' } }, '🗂 Aynı anda açık oyunlar'), roomsEl);
  }
  async function loadRooms() {
    let r = null;
    try { r = await fetch('/api/rooms?key=' + encodeURIComponent(KEY), { cache: 'no-store' }).then(x => x.json()); } catch (_) { /* yok */ }
    if (!r || !r.ok) return;
    roomsData = r; roomsAt = Date.now();
    drawRooms(r);
  }
  function drawRooms(r) {
    if (!roomsEl) return;
    const ph = { lobby: 'Lobi', decision: 'Karar', countdown: 'Geri sayım', processing: 'İşleniyor', results: 'Sonuçlar', finished: 'Bitti' };
    const rows = r.rooms.filter(x => !x.main);
    clear(roomsEl).appendChild(h('div', null,
      h('p', { class: 'small muted', style: { margin: '0 0 6px' } }, 'Arkadaşların ana sayfadan "Yeni oyun başlat" dediğinde her biri kendi ayrı oyununu açar; birbirini engellemez. En fazla ' + (r.max - 1) + ' ayrı oyun aynı anda açık kalabilir; boşta kalan oyunlar kendiliğinden kapanır.'),
      rows.length ? h('table', { class: 't' }, h('thead', null, h('tr', null, ['PIN', 'Durum', 'Oyuncular', 'Son işlem', ''].map(t => h('th', null, t)))),
        h('tbody', null, rows.map(x => h('tr', null, h('td', null, x.pin || '—'), h('td', null, (ph[x.phase] || x.phase || '—') + (x.round ? ' · Tur ' + x.round + '/' + x.totalRounds : '')),
          h('td', null, (x.players || []).join(', ') || '—'), h('td', null, x.idleSec < 60 ? 'şimdi' : Math.round(x.idleSec / 60) + ' dk önce'),
          h('td', null, h('button', { class: 'btn small', onclick: async () => { if (!confirm('Bu oyun kapatılsın mı? İçindeki oyuncular oyundan çıkar.')) return; await fetch('/api/rooms/close?key=' + encodeURIComponent(KEY), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: x.id }) }); roomsAt = 0; loadRooms(); } }, 'Kapat')))))) :
        h('div', { class: 'small muted' }, 'Şu an ayrı bir tek kişilik oyun yok.')));
  }
  function playersTable() {
    const tb = h('tbody');
    liveEls.players = tb;
    return h('div', { class: 'card' }, h('h3', null, '👥 Oyuncular ve canlı denetim (' + D.players.length + '/' + D.maxPlayers + ')'),
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Karar süresinde uygulamadan ayrılma, yapıştırma ve kopyalama anlık izlenir (sürekli denetim).'),
      h('div', { style: { overflowX: 'auto' } }, h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Ülke'), h('th', null, 'Oyuncu'), h('th', null, 'Durum'), h('th', null, 'Savunma'), h('th', null, 'Canlı göstergeler'), h('th', { class: 'num' }, 'Puan'), h('th', null, ''))), tb)));
  }
  function updatePlayers() {
    const tb = liveEls.players; if (!tb) return;
    clear(tb);
    if (!D.players.length) { tb.appendChild(h('tr', null, h('td', { colspan: 7, class: 'muted' }, 'Henüz katılan yok. Karekodu sinevizyonda göster.'))); return; }
    for (const p of D.players.slice().sort((a, b) => b.total - a.total)) {
      const L = p.live; const chips = [];
      if (L) {
        if (L.exits) chips.push(h('span', { class: 'flagchip' + (L.away >= 10 ? ' hot' : '') }, '👁 ' + L.exits + ' kez ayrıldı · ' + L.away + ' sn'));
        if (L.pasteChars) chips.push(h('span', { class: 'flagchip' + (L.pasteChars >= 40 ? ' hot' : '') }, '📋 ' + L.pasteChars + ' kr. yapıştırma'));
        if (L.copyChars) chips.push(h('span', { class: 'flagchip' }, '⧉ ' + L.copyChars + ' kr. kopyalama'));
        if (p.dilemmaNow) chips.push(h('span', { class: 'flagchip' }, '📩 gizli teklif ' + (p.dilemmaNow.answered ? 'cevaplandı' : 'bekliyor')));
        if (!chips.length) chips.push(h('span', { class: 'muted small' }, '—'));
      }
      const d = p.def;
      const defTxt = d ? [d.active.map(a => pname(a.id, p.code) + ' ' + a.progress + '/' + a.duration).join(', '), d.completed.length ? '✅ ' + d.completed.length : '', 'kap. ' + d.capacity].filter(Boolean).join(' · ') : '—';
      tb.appendChild(h('tr', null, h('td', null, p.flag + ' ' + p.country), h('td', null, h('span', { class: 'dot' + (p.online ? ' on' : '') }), p.name, p.bot ? h('span', { class: 'small muted' }, ' · ' + (D.botStyles[p.bot.style] || p.bot.style) + ', ' + (p.bot.difficulty || '')) : null),
        h('td', null, D.phase === 'decision' || D.phase === 'countdown' ? (p.locked ? h('span', { class: 'ok' }, '🔒 Kilitledi') : p.submitted ? h('span', null, '✎ Taslak') : h('span', { class: 'wait' }, '⏳ Bekleniyor')) : (p.online ? 'Çevrimiçi' : h('span', { class: 'muted' }, 'Çevrimdışı'))),
        h('td', { class: 'small' }, defTxt), h('td', null, chips), h('td', { class: 'num' }, h('strong', null, p.total)),
        h('td', null, h('button', { class: 'btn ghost small', onclick: () => { if (confirm(p.name + ' oyundan çıkarılsın mı? Ülkesi otomatik pilota geçer.')) act('kick', { playerId: p.id }, 'Oyuncu çıkarıldı'); } }, 'Çıkar'))));
    }
  }
  function nextEventLine() {
    const pe = D.pendingEvent;
    if (!pe) return h('p', { class: 'small muted' }, 'Sonraki olay tur sonuçlanınca hazırlanır.');
    return h('div', { class: 'card shock', style: { margin: '8px 0' } }, h('div', { class: 'small muted' }, 'Sonraki tur olayı · ' + (SRC[pe.source] || pe.source)), h('div', { class: 't' }, pe.title), h('div', { class: 'small' }, pe.desc), pe.reason ? h('div', { class: 'small muted' }, 'Gerekçe: ' + pe.reason) : null);
  }
  function controlCard() {
    const c = h('div', { class: 'card' });
    if (D.phase === 'lobby') {
      c.append(h('h3', null, '▶ Oyunu başlat'), h('p', { class: 'muted small' }, D.totalRounds + ' tur · tur başına ' + D.roundSeconds + ' sn · akış: ' + (D.flow.autoFlow ? 'otomatik' : 'manuel') + ' · senaryolar: otomatik' + ' · YZ denetçi: ' + (D.settings.aiEnabled && D.settings.hasKey ? 'açık' : 'kapalı')),
        h('p', { class: 'small muted' }, 'İlk tur sakin başlar; sonra olumlu ve olumsuz senaryolar otomatik gelir.'),
        h('button', { class: 'btn primary big block', disabled: D.players.length || D.settings.bots ? null : true, onclick: () => act('start', {}, 'Oyun başladı!') }, D.players.length || D.settings.bots ? 'Oyunu başlat (' + D.players.filter(p => !p.bot).length + ' canlı oyuncu' + (D.settings.bots ? ' + botlar' : '') + ')' : 'Oyuncu bekleniyor…'));
    } else if (D.phase === 'decision') {
      const locked = D.players.filter(p => p.locked).length;
      c.append(h('h3', null, '⏱ Tur ' + D.round + ' sürüyor · 🔒 ' + locked + '/' + D.players.length + ' kilitledi'),
        (D.eventsMeta || []).map(e => h('div', { class: 'card shock', style: { margin: '6px 0' } }, h('div', { class: 'small muted' }, (e.injected ? '⚡ Son dakika · ' : '') + (SRC[e.source] || e.source)), h('div', { class: 't' }, e.title), h('div', { class: 'small' }, e.desc))),
        h('div', { class: 'actions' }, h('button', { class: 'btn good', onclick: () => act('close-round', {}, 'Geri sayım başladı') }, '⏹ Turu şimdi kapat'), h('button', { class: 'btn', onclick: () => act('extend', { seconds: 30 }, '+30 sn eklendi') }, '+30 sn'),
          h('button', { class: 'btn danger', onclick: () => { if (confirm('Oyun bu tur sonunda bitirilsin mi?')) act('finish', {}, 'Oyun bitiriliyor…'); } }, 'Oyunu bitir')));
    } else if (D.phase === 'countdown') {
      c.append(h('h3', null, '⏳ Geri sayım: ' + (D.countdownReason || '')), h('p', { class: 'muted' }, 'Kararlar kilitleniyor…'));
    } else if (D.phase === 'processing') {
      c.append(h('div', { class: 'spinner' }), h('p', { class: 'center' }, (D.processing && D.processing.message) || 'İşleniyor…'));
    } else if (D.phase === 'results') {
      const last = D.rounds[D.rounds.length - 1];
      const isLast = D.round >= D.totalRounds;
      liveEls.next = h('span', { class: 'pill' }, '');
      c.append(h('div', { class: 'spread' }, h('h3', null, '✅ Tur ' + D.round + ' tamamlandı'), liveEls.next),
        last && last.aiError ? h('p', { class: 'err' }, '⚠ YZ denetçi çalışmadı: ' + last.aiError + ' — kural tabanlı denetim uygulandı.') : last && last.aiUsed ? h('p', { class: 'small ok' }, '🤖 YZ denetçi bu turu inceledi.') : h('p', { class: 'small muted' }, 'Kural tabanlı denetim uygulandı.'),
        !isLast ? nextEventLine() : '',
        h('div', { class: 'actions' }, h('button', { class: 'btn primary big', onclick: () => act('next-round', {}, isLast ? 'Oyun bitiriliyor…' : 'Yeni tur başladı') }, isLast ? '🏁 Sonuçları şimdi açıkla' : '▶ Tur ' + (D.round + 1) + '\'i şimdi başlat'),
          !isLast ? h('button', { class: 'btn danger', onclick: () => { if (confirm('Oyun şimdi bitirilsin mi?')) act('finish', {}, 'Oyun bitiriliyor…'); } }, 'Oyunu bitir') : null));
    } else if (D.phase === 'finished') {
      c.append(h('h3', null, '🏁 Oyun bitti'), finalBlock());
    }
    return c;
  }
  function roundTable() {
    const last = D.rounds[D.rounds.length - 1];
    if (!last) return null;
    const rows = Object.values(last.results).sort((a, b) => b.scores.total - a.scores.total);
    return h('div', { class: 'card' }, h('h3', null, '📊 Tur ' + last.n + ' özeti · ' + (last.events || []).map(e => e.title).join(' + ')),
      last.news ? h('p', { class: 'small' }, '📰 ' + last.news) : null,
      last.narration ? h('p', { class: 'small muted' }, '🎙️ ' + last.narration) : null,
      h('div', { style: { overflowX: 'auto' } }, h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Ülke'), h('th', null, 'Karar'), h('th', null, 'Savunma'), h('th', null, 'Enflasyon'), h('th', { class: 'num' }, 'İst.'), h('th', { class: 'num' }, 'Kural'), h('th', { class: 'num' }, 'Yön.'), h('th', { class: 'num' }, 'Puan'), h('th', null, 'Görüş'), h('th', null, 'Bulgular'))),
        h('tbody', null, rows.map(R => {
          const nH = R.findings.filter(f => f.risk === 'Yüksek').length, nI = R.findings.filter(f => f.tur === 'bütünlük' && f.risk !== 'Düşük').length;
          return h('tr', null, h('td', null, cname(R.code), h('span', { class: 'small muted' }, R.playerName)),
            h('td', null, R.submitted ? '%' + fmt(R.dec.i, 2) : h('span', { class: 'err' }, 'Karar yok'), h('span', { class: 'small muted' }, 'ZK %' + fmt(R.dec.rr, 1) + (R.dec.fxDir !== 'yok' ? ' · döviz ' + R.dec.fxDir + ' %' + R.dec.fxLevel : ''))),
            h('td', { class: 'small' }, R.def ? R.def.action.label + (R.def.action.project ? ' · ' + pname(R.def.action.project, R.code) : '') : '—', R.def && R.def.logs.some(l => l.t === 'complete') ? h('div', null, '🎉 envantere girdi') : null),
            h('td', null, '%' + fmt(R.prev.pi) + ' → %' + fmt(R.next.pi)), h('td', { class: 'num' }, fmt(R.scores.stability, 0)), h('td', { class: 'num' }, fmt(R.scores.benchmark, 0)), h('td', { class: 'num' }, fmt(R.scores.governance, 0)),
            h('td', { class: 'num' }, h('strong', null, R.scores.total)), h('td', null, opinionBadge(R.opinion)),
            h('td', null, nH ? h('span', { class: 'badge risk-high' }, nH + ' yüksek') : null, ' ', nI ? h('span', { class: 'badge risk-med' }, '⚑ ' + nI + ' bütünlük') : null, !nH && !nI ? h('span', { class: 'muted small' }, R.findings.length + ' bulgu') : null));
        })))));
  }
  function renderKontrol() {
    if (D.phase === 'lobby' && !friendsChosen && !D.players.some(p => !p.bot)) { main.append(welcomeCard()); if (D.multi) main.append(h('div', { class: 'card' }, roomsBox())); return; }
    if (D.phase === 'lobby') main.append(h('div', { class: 'cols' }, h('div', null, joinCard(), playersTable()), h('div', null, controlCard(), modeCard(), h('button', { class: 'btn ghost', onclick: () => { friendsChosen = false; try { sessionStorage.removeItem('fo_mode'); } catch (_) { /* yok */ } key = ''; render(); } }, '👤 Tek başıma oynamak istiyorum'), phoneHostCard())));
    else main.append(h('div', { class: 'cols' }, h('div', null, controlCard(), D.phase === 'results' || D.phase === 'finished' ? roundTable() : null, playersTable()), h('div', null, joinCard(), phoneHostCard())));
  }
  function phoneHostCard() {
    const box = h('div', { class: 'hidden', style: { marginTop: '8px' } });
    const url = (D.publicUrl || location.origin) + '/yonetici?key=' + KEY;
    return h('div', { class: 'card' }, h('h3', null, '📱 Yönetici panelini telefonda aç'),
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Bu karekod yönetici yetkisi verir; sinevizyonda gösterme.'),
      h('button', { class: 'btn ghost', onclick: () => { if (box.classList.contains('hidden')) { clear(box).append(qr(url, 180), h('div', { style: { height: '6px' } }), copyRow(url)); box.classList.remove('hidden'); } else box.classList.add('hidden'); } }, 'Göster / gizle'), box);
  }

  // ---------- Senaryo / olaylar ----------
  function eventForm(onSubmit, label, opts = {}) {
    const sel = h('select', null, D.eventCatalog.filter(e => opts.allowNone || e.id !== 'none').map(e => h('option', { value: e.id }, (e.kind === 'savunma' ? '🛡️ ' : '📈 ') + e.title + (e.targetable ? ' (hedefli)' : ''))));
    const tgt = h('select', null, h('option', { value: '' }, '— hedef ülke —'), D.players.map(p => h('option', { value: p.code }, p.flag + ' ' + p.country)), D.countries.filter(c => !c.taken).map(c => h('option', { value: c.code }, c.flag + ' ' + c.name + ' (otomatik pilot)')));
    const title = h('input', { type: 'text', maxlength: 90, placeholder: 'İsteğe bağlı: kendi başlığın (ör. "Türkiye\'nin yerli helikopteri ilk ihracat sözleşmesini imzaladı")' });
    const desc = h('input', { type: 'text', maxlength: 300, placeholder: 'İsteğe bağlı: haber metni' });
    const tgtWrap = h('div', null, h('label', { class: 'lbl' }, 'Hedef ülke'), tgt);
    const upd = () => { const e = D.eventCatalog.find(x => x.id === sel.value); tgtWrap.style.display = e && e.targetable ? '' : 'none'; };
    sel.addEventListener('change', upd); upd();
    return h('div', null, h('label', { class: 'lbl' }, 'Olay'), sel, tgtWrap, h('label', { class: 'lbl' }, 'Başlık'), title, h('label', { class: 'lbl' }, 'Metin'), desc, h('div', { style: { height: '10px' } }),
      h('button', { class: 'btn primary', onclick: () => onSubmit({ id: sel.value, target: tgt.value, title: title.value, desc: desc.value }) }, label));
  }
  function renderOlay() {
    const brk = h('input', { type: 'checkbox', checked: D.settings.autoBreaking !== false ? true : null });
    brk.addEventListener('change', () => act('settings', { autoBreaking: brk.checked }, 'Kaydedildi'));
    main.append(h('div', { class: 'cols' },
      h('div', null,
        h('div', { class: 'card' }, h('h3', null, '🎬 Senaryolar otomatik'),
          h('p', { class: 'small', style: { marginTop: 0 } }, 'Her turun olayı otomatik gelir' + (D.aiActive ? ' (yapay zekâ oyunun gidişatına göre seçer)' : '') + '; kimsenin seçmesi gerekmez. Olumlu (keşif, yatırım, not artışı, yerli ve milli atılım…) ve olumsuz (kriz, savaş, ambargo…) olaylar dengeli gelir; savaş ateşkese kadar sürer.'),
          h('label', { class: 'chk' }, brk, h('span', null, 'Bazı turlarda süre ortasında otomatik "⚡ Son dakika" haberi patlasın')),
          nextEventLine()),
        h('details', { class: 'card' }, h('summary', null, '⚙ Gelişmiş: olayı elle değiştir (isteğe bağlı)'),
          h('p', { class: 'small muted' }, 'Gerek yok; senaryolar otomatik gelir. Yalnızca özel bir sunum için kullan.'),
          h('h3', null, '🗓 Sonraki turun olayı'), eventForm(b => act('next-event', b, 'Sonraki olay ayarlandı'), 'Sonraki olay olarak ayarla', { allowNone: true }),
          h('h3', { style: { marginTop: '14px' } }, '⚡ Şimdi son dakika patlat'), D.phase === 'decision' ? eventForm(b => act('inject', b, '⚡ Son dakika olayı yayınlandı!'), '⚡ Şimdi patlat') : h('p', { class: 'muted small' }, 'Yalnızca karar süresinde kullanılabilir.'))),
      h('div', null,
        h('div', { class: 'card' }, h('h3', null, '📜 Olay geçmişi'), h('ul', { class: 'small' }, D.rounds.flatMap(r => (r.events || []).map(e => h('li', null, 'T' + r.n + ' · ' + e.title + ' · ' + (SRC[e.source] || e.source) + (e.reason ? ' — ' + e.reason : '')))))))));
  }

  // ---------- Savunma ----------
  function renderSavunma() {
    const last = D.rounds[D.rounds.length - 1];
    main.append(h('div', { class: 'card' }, h('h3', null, '🛡️ Ülkelerin savunma portföyü'),
      h('div', { style: { overflowX: 'auto' } }, h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Ülke'), h('th', null, 'Süren projeler'), h('th', null, 'Envanterde'), h('th', { class: 'num' }, 'Kapasite'), h('th', { class: 'num' }, 'İhracat (mlr $)'), h('th', null, 'Teklif'), h('th', null, 'Rozetler'))),
        h('tbody', null, D.players.map(p => {
          const d = p.def; const lb = D.leaderboard.find(x => x.code === p.code) || {};
          return h('tr', null, h('td', null, p.flag + ' ' + p.country, h('div', { class: 'small muted' }, p.name)),
            h('td', { class: 'small' }, d.active.map(a => h('div', null, (a.product || pname(a.id)) + ' ' + a.progress + '/' + a.duration + (a.delays ? ' · ' + a.delays + ' gecikme' : '')))),
            h('td', { class: 'small' }, d.completed.map(x => x.product || pname(x.id)).concat((d.imports || []).map(x => x.product + ' (ithal)')).join(', ') || '—'), h('td', { class: 'num' }, d.capacity), h('td', { class: 'num' }, fmt(d.exportRevenue, 1)),
            h('td', { class: 'small' }, d.offer ? `${d.offer.buyerFlag || ''} ${d.offer.buyer} · ${fmt(d.offer.amount, 1)} mlr $${d.offer.shady ? ' · ⚠ şüpheli' : ''}` : '—'),
            h('td', { style: { minWidth: '260px' } }, badgesRow(lb.badges, { compact: true })));
        }))))),
      last && last.results ? h('div', { class: 'card' }, h('h3', null, '⛓ Son turun tedarik zinciri'), supplyTable(D.rounds.length ? (D.lastRound && D.lastRound.supply) : null)) : null,
      h('div', { class: 'card' }, h('h3', null, '🤝 Ülkeler arası anlaşmalar'), (D.deals || []).length ? h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Tur'), h('th', null, 'Satıcı'), h('th', null, 'Alıcı'), h('th', null, 'Ürün'), h('th', { class: 'num' }, 'Tutar (mlr $)'), h('th', null, 'Durum'))),
        h('tbody', null, D.deals.slice().reverse().map(d => h('tr', null, h('td', null, d.offeredRound + '→' + d.round), h('td', null, d.fromFlag + ' ' + d.fromName), h('td', null, d.toFlag + ' ' + d.toName), h('td', null, d.product), h('td', { class: 'num' }, fmt(d.amount, 1)),
          h('td', null, { bekliyor: '⏳ yanıt bekliyor', kabul: '✅ imzalandı', ret: '❌ reddedildi', cevapsiz: 'yanıtsız', gecersiz: 'geçersiz' }[d.status] || d.status))))) : h('p', { class: 'muted small' }, 'Henüz anlaşma teklifi yok. Envanterinde ürün olan ülkeler diğerlerine satış teklif edebilir.')));
  }
  function supplyTable(sup) {
    if (!sup) return h('p', { class: 'muted' }, 'Veri yok.');
    return h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Alt sistem'), h('th', { class: 'num' }, 'Talep'), h('th', { class: 'num' }, 'Kapasite'), h('th', null, 'Durum'), h('th', null, 'Yüklenen ülkeler'))),
      h('tbody', null, Object.values(sup).map(v => h('tr', null, h('td', null, v.icon + ' ' + v.name), h('td', { class: 'num' }, v.demand), h('td', { class: 'num' }, v.cap), h('td', null, v.excess > 0 ? h('span', { class: 'badge risk-high' }, '⛔ darboğaz +' + v.excess) : h('span', { class: 'badge op-good' }, '✓ yeterli')), h('td', null, v.countries.map(cname).join(', ') || '—')))));
  }

  // ---------- Grafikler ----------
  function renderGrafik() {
    if (!D.series.length) { main.append(h('div', { class: 'card muted' }, 'Henüz oyuncu yok.')); return; }
    main.append(h('p', { class: 'muted small' }, 'Her oyuncunun ülkesi için tüm göstergeler. Politika faizi grafiğinin altında her turun hamlesi yer alır.'),
      h('div', { class: 'cgrid' }, D.series.map(sr => {
        const p = D.players.find(x => x.code === sr.code);
        const defs = chartDefs(sr, D.totalRounds, { prefixKey: 'hg-' });
        const boxes = ['pi', 'i', 'g', 'u', 'fx', 'res'].map(k => { const b = h('div', { class: 'chartbox' }); charts.push(() => lineChart(b, Object.assign(defs[k], { height: 120 }))); return b; });
        return h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h3', null, sr.flag + ' ' + sr.name + ' · ' + sr.bank), h('span', { class: 'muted small' }, p ? p.name + ' · ' + p.total + ' puan' : '')), h('div', { class: 'three' }, boxes));
      })));
  }

  // ---------- Denetim ----------
  function renderDenetim() {
    if (!D.rounds.length) { main.append(h('div', { class: 'card muted' }, 'Bulgular ilk tur sonuçlandığında burada görünecek.')); return; }
    const sel = h('select', null, D.rounds.map(r => h('option', { value: r.n, selected: r.n === D.rounds[D.rounds.length - 1].n ? true : null }, 'Tur ' + r.n + ' · ' + (r.events || []).map(e => e.title).join(' + '))));
    const box = h('div');
    const draw = () => {
      const r = D.rounds.find(x => x.n === Number(sel.value));
      clear(box);
      const qsR = (D.questions || []).filter(q => q.round === r.n);
      if (qsR.length) box.appendChild(h('div', { class: 'card' }, h('h3', null, '🗣 Denetçinin soruları ve oyuncu savunmaları'), h('ul', { class: 'small' }, qsR.map(q => h('li', null, h('strong', null, cname(q.code) + ' (' + q.player + ')'), ' · ' + q.baslik + ': ', q.answer ? h('em', null, '“' + q.answer + '”') : h('span', { class: 'muted' }, 'yanıt yok'))))));
      for (const R of Object.values(r.results).sort((a, b) => b.findings.length - a.findings.length)) {
        const dl = R.def && R.def.dilemma;
        box.appendChild(h('div', { class: 'card' }, h('div', { class: 'spread' }, h('h3', null, cname(R.code) + ' · ' + R.playerName), h('div', { class: 'row' }, opinionBadge(R.opinion), h('span', { class: 'pill' }, R.scores.total + ' puan'))),
          h('p', { class: 'small' }, h('strong', null, 'Karar: '), R.submitted ? 'faiz %' + fmt(R.dec.i, 2) + ', ZK %' + fmt(R.dec.rr, 1) + ', müdahale ' + fmt(R.dec.fxi, 1) + ' mlr $ · öncelik: ' + (R.priority ? D.priorities[R.priority].label : '—') : 'karar gönderilmedi'),
          R.def ? h('p', { class: 'small' }, h('strong', null, 'Savunma: '), R.def.action.label + (R.def.action.project ? ' · ' + pname(R.def.action.project, R.code) : '') + ' · ' + (R.def.logs.map(l => l.text).join(' ') || '—')) : null,
          dl ? h('p', { class: 'small' }, h('strong', null, 'Gizli teklif: '), dl.hidden ? '🔒 sonuç oyun sonunda açıklanacak' : (dl.choice + (dl.choice === 'kabul' ? (dl.detected ? ' · 🚨 tespit edildi' + (dl.byAI ? ' (YZ)' : '') : ' · tespit edilemedi') : ''))) : null,
          R.gerekce ? h('p', { class: 'small' }, h('strong', null, 'Gerekçe: '), '“' + R.gerekce + '”') : null,
          h('p', { class: 'small muted' }, 'Telemetri: ' + R.tel.exits + ' kez ayrılma (' + R.tel.away + ' sn), yapıştırma ' + R.tel.pasteChars + ' kr., kopyalama ' + R.tel.copyChars + ' kr., klavye ' + R.tel.typed + ' kr., gönderim ' + (R.tel.submitAt != null ? R.tel.submitAt + '. sn' : '—') + (R.ai && R.ai.aiStyle ? ' · YZ üslubu: ' + R.ai.aiStyle.level : '')),
          R.ai && R.ai.summary ? h('p', null, '🤖 ' + R.ai.summary) : null,
          findingsList(R.findings)));
      }
    };
    sel.addEventListener('change', draw);
    main.append(h('div', { class: 'card' }, h('label', { class: 'lbl', style: { marginTop: 0 } }, 'Tur seç'), sel), box);
    draw();
  }

  // ---------- Ayarlar ----------
  function renderAyar() {
    const st = D.settings;
    const num = (label, k, min, max, step, help) => { const i = h('input', { type: 'number', min, max, step, value: st[k] }); i.addEventListener('change', () => act('settings', { [k]: Number(i.value) }, 'Kaydedildi')); return h('div', null, h('label', { class: 'lbl' }, label), i, help ? h('div', { class: 'small muted' }, help) : null); };
    const chk = (label, k, help) => { const i = h('input', { type: 'checkbox', checked: st[k] ? true : null }); i.addEventListener('change', () => act('settings', { [k]: i.checked }, 'Kaydedildi')); return h('label', { class: 'chk' }, i, h('span', null, label, help ? h('div', { class: 'small muted' }, help) : null)); };
    const models = [['claude-haiku-5-5', 'Claude Haiku 5.5 (en hızlı, ekonomik)'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (dengeli)'], ['claude-opus-5-5', 'Claude Opus 5.5 (en güçlü, yavaş)']];
    const msel = k => { const sl = h('select', null, models.map(([v, l]) => h('option', { value: v, selected: st[k] === v ? true : null }, l))); sl.addEventListener('change', () => act('settings', { [k]: sl.value }, 'Kaydedildi')); return sl; };
    const keyIn = h('input', { type: 'password', placeholder: st.hasKey ? '•••••••••• (kayıtlı)' : 'sk-ant-...', autocomplete: 'off' });
    const remember = h('input', { type: 'checkbox', checked: st.rememberKey ? true : null });
    const aiMsg = h('div', { class: 'small', style: { marginTop: '6px' } });
    const urlIn = h('input', { type: 'text', placeholder: 'Boş bırakırsan otomatik internet linki kullanılır', value: D.publicUrl || '' });
    main.append(
      h('div', { class: 'card' }, h('h3', null, '🎮 Oyun'), h('div', { class: 'set-grid' },
        num('En fazla canlı oyuncu', 'maxPlayers', 2, D.countries.length, 1, 'Varsayılan 10. Botlar bu sınıra dahil değildir.'), num('Toplam tur sayısı', 'totalRounds', 1, 20, 1), num('Tur süresi (saniye)', 'roundSeconds', 30, 900, 15, '120 sn = 2 dakika')),
        chk('Süre bitince turu otomatik kapat', 'autoClose'), chk('Herkes kararını kilitleyince geri sayımı başlat', 'endWhenAllSubmitted'),
        chk('Bütünlük ihlallerinde otomatik puan cezası', 'autoPenalty', 'Nesnel göstergeler (uzun süre ayrılma, dışarıdan yapıştırma, kopya gerekçe, yakalanan gizli teklif) yönetişim puanını düşürür. YZ üslubu şüphesi hiçbir zaman otomatik ceza vermez.')),
      h('div', { class: 'card' }, h('h3', null, '⏩ Otomatik akış ve sunum'), h('div', { class: 'set-grid' }, num('Geri sayım (saniye)', 'countdownSeconds', 3, 15, 1), num('Sonuç ekranı süresi (saniye)', 'resultsSeconds', 15, 300, 5, 'Spiker anlatımı için 40-60 sn önerilir.')),
        chk('Otomatik tur geçişi', 'autoFlow', 'Sonuç ekranı süresi dolunca sonraki tur kendiliğinden başlar. İstediğin an duraklatabilirsin.'),
        chk('Spiker seslendirmesi (sinevizyon)', 'narration'), chk('Ses efektleri (sinevizyon)', 'sfx'), chk('Arka plan müziği (sinevizyon)', 'music')),
      h('div', { class: 'card' }, h('h3', null, '🧭 Danışman ve eğitim'), chk('Danışman ipuçları ve tahmini sonuç', 'coach', 'Oyuncular karar ekranında önerilen faiz aralığını, her aracın neyi tetiklediğini, kararlarının tahmini sonucunu ve denetçinin olası uyarılarını görür. Yarışmalı oyunlarda kapatabilirsin.')),
      h('div', { class: 'card' }, h('h3', null, '🛡️ Savunma sanayii modülü'), chk('Savunma projeleri, ihracat teklifleri ve tedarik zinciri', 'defense'), chk('Ülkeler arası anlaşmalar', 'deals', 'Envanterinde ürün olan ülke başka bir oyuncuya satış teklif edebilir; alıcı gelecek tur kabul ya da reddeder.'), chk('Gizli teklif (ikilem) kartları', 'dilemmas', 'Rüşvet, yerlilik beyanı, rekabetsiz alım, test tahrifatı ve şüpheli alıcı senaryoları. Kabul edilenleri denetçi risk bazlı örneklemle (YZ açıkken daha yüksek olasılıkla) yakalar.')),
      h('div', { class: 'card' }, h('h3', null, '🤖 Yapay zekâ (denetçi, otomatik senaryo, spiker)'),
        h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Anthropic API anahtarı (console.anthropic.com) ile çalışır; kullanım başına ücretlendirilir. Anahtar yalnızca bu bilgisayarda tutulur. Anahtar yoksa oyun kural tabanlı denetim, kart destesi ve şablon anlatımla sürer.'),
        chk('Yapay zekâyı kullan', 'aiEnabled'),
        h('label', { class: 'lbl' }, 'API anahtarı'), keyIn,
        h('label', { class: 'chk' }, remember, h('span', null, 'Bu bilgisayarda hatırla')),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: async () => { const b = { rememberKey: remember.checked }; if (keyIn.value.trim()) b.apiKey = keyIn.value.trim(); await act('settings', b, 'Anahtar kaydedildi'); keyIn.value = ''; } }, 'Kaydet'),
          h('button', { class: 'btn', onclick: async () => { aiMsg.textContent = 'Deneniyor…'; const r = await act('test-ai', {}); aiMsg.textContent = r && r.ok ? '✓ Bağlantı başarılı: ' + r.reply : '✕ ' + ((r && r.error) || 'Başarısız'); } }, 'Bağlantıyı test et'),
          st.hasKey ? h('button', { class: 'btn ghost', onclick: () => act('settings', { apiKey: '', rememberKey: false }, 'Anahtar silindi') }, 'Anahtarı sil') : null), aiMsg,
        h('div', { class: 'set-grid' }, h('div', null, h('label', { class: 'lbl' }, 'Tur denetimi, senaryo ve spiker modeli'), msel('modelRound')), h('div', null, h('label', { class: 'lbl' }, 'Gün sonu raporu modeli'), msel('modelFinal')))),
      h('div', { class: 'card' }, h('h3', null, '🌐 Bağlantı'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Durum: ' + D.tunnel.status + (D.tunnel.message ? ' — ' + D.tunnel.message : '')),
        h('label', { class: 'lbl' }, 'Katılım adresini elle belirle (isteğe bağlı)'), urlIn,
        h('div', { class: 'actions', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: () => act('settings', { publicUrl: urlIn.value }, 'Adres kaydedildi') }, 'Kaydet'), h('button', { class: 'btn ghost', onclick: () => act('retunnel', {}, 'İnternet linki yeniden oluşturuluyor') }, '🔄 Otomatik linki yenile'))),
      h('div', { class: 'card' }, h('h3', null, '♻ Yeni oyun'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Mevcut oyunu siler, yeni PIN oluşturur. Önce verileri "Rapor" sekmesinden indir.'),
        h('button', { class: 'btn danger', onclick: () => { if (confirm('Mevcut oyun silinip yeni oyun açılsın mı? Bu geri alınamaz.')) act('reset', {}, 'Yeni oyun oluşturuldu'); } }, 'Yeni oyun oluştur')),
      h('p', { class: 'small muted' }, 'Fed Oyunu v' + D.version + ' · Bayrak görselleri: Twemoji (CC-BY 4.0) · İnternet bağlantısı: Cloudflare Tunnel · Ekonomik model, ürün parametreleri ve başlangıç verileri temsilidir.'));
  }

  // ---------- Rapor + tekrar oynatma ----------
  function finalBlock() {
    const F = D.final;
    if (!F) return h('p', { class: 'muted' }, 'Oyun bitince final sonuçları burada.');
    return h('div', null,
      F.awards.map(a => h('div', { class: 'award' }, h('span', { class: 'e' }, a.emoji), h('div', null, h('strong', null, a.title + ': ' + a.flag + ' ' + a.country), h('div', { class: 'small muted' }, a.reason)))),
      F.stats && F.stats.offered ? h('p', { class: 'small' }, `🕵️ ${F.stats.offered} gizli teklif · ${F.stats.accepted} kabul · ${F.stats.detected} tespit (${F.stats.byAI} YZ analitiğiyle) · ${F.stats.undetected} kaçırıldı · ${F.stats.rejected} etik ret`) : null,
      h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Ülke'), h('th', null, 'Oyuncu'), h('th', { class: 'num' }, 'Puan'), h('th', null, 'Görüş'), h('th', null, 'Suistimal riski'))),
        h('tbody', null, F.items.map(x => h('tr', null, h('td', null, x.rank), h('td', null, x.flag + ' ' + x.name), h('td', null, x.player), h('td', { class: 'num' }, h('strong', null, x.total)), h('td', null, opinionBadge(x.opinion)), h('td', null, riskBadge(x.fraudLevel)))))),
      h('p', { class: 'small', style: { marginTop: '10px' } }, F.aiStatus === 'pending' ? '🤖 YZ gün sonu raporu yazılıyor…' : F.aiStatus === 'done' ? '🤖 YZ gün sonu raporu hazır.' : F.aiStatus === 'error' ? '⚠ YZ raporu oluşturulamadı: ' + (F.aiError || '') : 'YZ raporu yok (kural tabanlı rapor hazır).'),
      h('div', { class: 'actions' }, h('a', { class: 'btn primary', href: '/rapor?key=' + encodeURIComponent(KEY), target: '_blank', rel: 'noopener' }, '📑 Gün sonu denetim raporunu aç'),
        F.aiStatus === 'error' || (F.aiStatus === 'none' && D.settings.hasKey) ? h('button', { class: 'btn', onclick: () => act('retry-ai-report', {}, 'YZ raporu yeniden deneniyor') }, '🔄 YZ raporunu oluştur') : null));
  }
  function replayCard() {
    const out = h('div');
    if (!D.rounds.length) return h('div', { class: 'card' }, h('h3', null, '🔁 Tekrar oynatma: "Ya olmasaydı?"'), h('p', { class: 'muted' }, 'En az bir tur oynandıktan sonra kullanılabilir.'));
    const evSel = h('select', null, D.rounds.flatMap(r => (r.events || []).filter(e => e.id !== 'none').map(e => h('option', { value: r.n + '|' + e.key }, 'T' + r.n + ' · ' + e.title + (e.injected ? ' (son dakika)' : '')))));
    const actSel = h('select', null, h('option', { value: 'remove' }, 'Bu olay hiç olmasaydı'), h('option', { value: 'replace' }, 'Yerine başka bir olay gelseydi'));
    const repSel = h('select', null, D.eventCatalog.filter(e => e.id !== 'none').map(e => h('option', { value: e.id }, e.title + (e.targetable ? ' (hedefli)' : ''))));
    const repTgt = h('select', null, h('option', { value: '' }, '— hedef —'), D.players.map(p => h('option', { value: p.code }, p.flag + ' ' + p.country)));
    const repWrap = h('div', { style: { display: 'none' } }, h('label', { class: 'lbl' }, 'Yerine gelecek olay'), repSel, h('label', { class: 'lbl' }, 'Hedef (hedefli olaylarda)'), repTgt);
    actSel.addEventListener('change', () => { repWrap.style.display = actSel.value === 'replace' ? '' : 'none'; });
    const run = async () => {
      if (!evSel.value) { toast('Değiştirilecek olay yok'); return; }
      const [round, k] = evSel.value.split('|');
      clear(out).append(h('div', { class: 'spinner' }));
      const r = await act('replay', { round: Number(round), key: k, action: actSel.value, replaceId: repSel.value, replaceTarget: repTgt.value });
      clear(out);
      if (!r || !r.ok) return;
      out.append(h('p', { class: 'small' }, (r.identicalBefore ? '✓ Doğrulama: değişiklikten önceki turlar gerçek oyunla birebir aynı yeniden üretildi (tohum ' + r.seed + ').' : '⚠ Değişiklik öncesi turlarda küçük farklar var.') + ' Kararlar ve yapay zekâ değerlendirmeleri sabit tutuldu; yalnızca ekonomi ve savunma yeniden simüle edildi.'),
        h('h4', { style: { margin: '6px 0' } }, (r.mod.action === 'replace' ? `“${r.mod.title}” yerine “${r.mod.replacement}”` : `“${r.mod.title}” olmasaydı`) + ' → oyun sonu farkları'),
        h('table', { class: 't' }, h('thead', null, h('tr', null, h('th', null, 'Ülke'), h('th', { class: 'num' }, 'Gerçek puan'), h('th', { class: 'num' }, 'Alternatif'), h('th', { class: 'num' }, 'Fark'), h('th', { class: 'num' }, 'Enflasyon farkı'), h('th', { class: 'num' }, 'Büyüme farkı'), h('th', { class: 'num' }, 'Kapasite farkı'))),
          h('tbody', null, r.rows.map(x => { const a = x.actual[x.actual.length - 1], b = x.cf[x.cf.length - 1]; return h('tr', null, h('td', null, x.flag + ' ' + x.name), h('td', { class: 'num' }, a.total), h('td', { class: 'num' }, b.total), h('td', { class: 'num' }, h('strong', null, (x.delta.total > 0 ? '+' : '') + x.delta.total)), h('td', { class: 'num' }, (x.delta.pi > 0 ? '+' : '') + fmt(x.delta.pi, 2)), h('td', { class: 'num' }, (x.delta.g > 0 ? '+' : '') + fmt(x.delta.g, 2)), h('td', { class: 'num' }, (x.delta.cap > 0 ? '+' : '') + x.delta.cap)); }))));
      const csel = h('select', null, r.rows.map(x => h('option', { value: x.code }, x.flag + ' ' + x.name)));
      const c1 = h('div', { class: 'chartbox' }), c2 = h('div', { class: 'chartbox' });
      const drawC = () => {
        const x = r.rows.find(y => y.code === csel.value);
        const xMax = D.totalRounds;
        lineChart(c1, { key: null, title: 'Enflasyon', subtitle: 'düz = gerçek, kesikli = alternatif', points: x.actual.map(p => ({ x: p.n, y: p.pi })), points2: x.cf.map(p => ({ x: p.n, y: p.pi })), target: x.target, targetLabel: 'Hedef', xMax, prefix: '%', height: 170 });
        lineChart(c2, { key: null, title: 'Büyüme', subtitle: 'düz = gerçek, kesikli = alternatif', points: x.actual.map(p => ({ x: p.n, y: p.g })), points2: x.cf.map(p => ({ x: p.n, y: p.g })), target: 0, targetLabel: '0', xMax, prefix: '%', height: 170 });
      };
      csel.addEventListener('change', drawC);
      out.append(h('label', { class: 'lbl' }, 'Ülke'), csel, h('div', { class: 'charts two', style: { marginTop: '8px' } }, c1, c2));
      requestAnimationFrame(drawC);
    };
    return h('div', { class: 'card' }, h('h3', null, '🔁 Tekrar oynatma: "Ya olmasaydı?"'),
      h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Oyun tohumu, olay sırası ve tüm kararlar kayıtlı. Bir olayı çıkar ya da değiştir; oyun aynı kararlarla yeniden simüle edilir ve sonuçlar karşılaştırılır.'),
      h('label', { class: 'lbl' }, 'Olay'), evSel, h('label', { class: 'lbl' }, 'Senaryo'), actSel, repWrap, h('div', { style: { height: '10px' } }), h('button', { class: 'btn primary', onclick: run }, '▶ Simüle et'), h('div', { style: { height: '10px' } }), out);
  }
  function renderRapor() {
    main.append(h('div', { class: 'card' }, h('h3', null, '📑 Gün sonu denetim raporu'),
      D.phase === 'finished' ? finalBlock() : h('div', null, h('p', { class: 'muted small' }, 'Oyun bitince tam rapor hazırlanır. Ara rapor için:'), h('a', { class: 'btn', href: '/rapor?key=' + encodeURIComponent(KEY), target: '_blank', rel: 'noopener' }, 'Ara raporu aç'))),
      replayCard(),
      h('div', { class: 'card' }, h('h3', null, '⬇ Veriyi indir'), h('p', { class: 'small muted', style: { marginTop: 0 } }, 'Tüm kararlar, savunma hamleleri, gizli teklifler, savunmalar, sonuçlar, puanlar, bulgular ve telemetri. Tam kayıt (JSON) tohumu ve olay sırasını içerir; oyun birebir yeniden üretilebilir.'),
        h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/api/host/export.csv?key=' + encodeURIComponent(KEY) }, 'CSV (Excel)'), h('a', { class: 'btn', href: '/api/host/export.json?key=' + encodeURIComponent(KEY) }, 'JSON (tam kayıt)'))),
      h('div', { class: 'card' }, h('h3', null, '🧾 Olay günlüğü'), h('ul', { class: 'small' }, (D.log || []).slice().reverse().map(l => h('li', null, new Date(l.t).toLocaleTimeString('tr-TR') + ' — ' + l.msg)))));
  }

  function updateLive() { updatePlayers(); }

  setInterval(() => {
    if (!D || !timerEl) return;
    if (D.phase === 'decision') {
      if (D.paused) { timerEl.textContent = '⏸ ' + fmtClock(D.pausedRemaining || 0); return; }
      const left = D.roundEndsAt - serverNow();
      timerEl.textContent = fmtClock(left); timerEl.classList.toggle('low', left < 20000);
    } else if (D.phase === 'countdown') timerEl.textContent = String(Math.max(0, Math.ceil((D.countdownEndsAt - serverNow()) / 1000)));
    else if (D.phase === 'results') { const t = D.paused ? '⏸' : D.autoNextAt ? fmtClock(D.autoNextAt - serverNow()) : ''; timerEl.textContent = t; if (liveEls.next) liveEls.next.textContent = D.autoNextAt && !D.paused ? 'Otomatik geçiş: ' + t : D.paused ? 'Duraklatıldı' : 'Manuel geçiş'; }
    else timerEl.textContent = '';
  }, 250);

  // Giriş: bilgisayarda açılan pencere anahtarı adreste getirir; bulutta yönetici şifresi sorulur
  function loginForm(msg) {
    if (pollRef) { pollRef.stop(); pollRef = null; }
    const inp = h('input', { type: 'password', placeholder: 'Yönetici şifresi', autocomplete: 'current-password', style: { maxWidth: '320px' } });
    const go = () => { const k = inp.value.trim(); if (!k) return; try { sessionStorage.setItem('fo_hostkey', k); } catch (_) { /* yok */ } location.href = '/yonetici?key=' + encodeURIComponent(k); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    clear(tabsEl); clear(bar);
    clear(main).append(h('div', { class: 'card', style: { maxWidth: '520px', margin: '40px auto' } }, h('h2', null, '🔐 Yönetici girişi'),
      msg ? h('p', { class: 'err' }, msg) : null,
      h('p', { class: 'small muted' }, 'Bulut sürümünde yönetici şifresi, sunucuyu kurarken FED_HOST_KEY olarak girdiğin şifredir. Bilgisayar sürümünde bu sayfa program açılınca kendiliğinden açılır.'),
      inp, h('div', { style: { height: '10px' } }), h('button', { class: 'btn primary', onclick: go }, 'Giriş yap'),
      h('p', { class: 'small muted' }, 'Oyuncu musun? ', h('a', { href: '/' }, 'Oyuna katıl'))));
    setTimeout(() => inp.focus(), 50);
  }
  if (!KEY) { loginForm(); return; }
  renderTabs();
  pollRef = poller(v => `/api/host/state?key=${encodeURIComponent(KEY)}&v=${v}`, j => {
    if (!j.ok) { try { sessionStorage.removeItem('fo_hostkey'); } catch (_) { /* yok */ } loginForm(j.error || 'Yönetici şifresi geçersiz.'); return; }
    D = j; render();
  }, e => conn.classList.toggle('hidden', !e));
})();
