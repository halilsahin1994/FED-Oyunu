'use strict';
(async function () {
  const { h, clear, fmt } = FO;
  const page = document.getElementById('page');
  const key = new URLSearchParams(location.search).get('key') || (function () { try { return sessionStorage.getItem('fo_hostkey'); } catch (_) { return ''; } })();
  let R;
  try { R = await (await fetch('/api/host/report?key=' + encodeURIComponent(key || ''))).json(); } catch (_) { R = null; }
  if (!R || !R.ok) { page.textContent = 'Rapor yüklenemedi (yönetici anahtarı gerekli).'; return; }
  const F = R.final, AI = F.ai;
  const riskCls = r => (r === 'Yüksek' ? 'high' : r === 'Orta' ? 'med' : 'low');
  const opCls = o => (o === 'Olumlu' ? 'good' : o === 'Şartlı' ? 'warn' : 'bad');
  const B = (txt, cls) => h('span', { class: 'b ' + cls }, txt);
  const dt = new Date(F.generatedAt || Date.now());
  const items = F.items;
  const allInteg = items.flatMap(it => it.integrity.filter(f => !String(f.kod).startsWith('S-')).map(f => Object.assign({ country: it.flag + ' ' + it.name, player: it.player }, f)));
  const IRR = F.irregular || [];
  const totalFindings = items.reduce((s, it) => s + it.counts['Yüksek'] + it.counts['Orta'] + it.counts['Düşük'], 0);
  const highFindings = items.reduce((s, it) => s + it.counts['Yüksek'], 0);
  const flagged = items.filter(it => it.fraudLevel !== 'Düşük');

  const templateSummary = () => {
    if (!items.length) return 'Henüz sonuçlanmış tur bulunmuyor.';
    let t = `Simülasyona ${items.length} oyuncu katılmış ve ${R.rounds.length} tur oynanmıştır. Denetim kapsamında toplam ${totalFindings} bulgu tespit edilmiş, bunların ${highFindings} adedi yüksek risklidir. `;
    t += `En yüksek toplam puanı ${items[0].flag} ${items[0].name} (${items[0].player}) almıştır. `;
    if (IRR.length) t += `Oyun boyunca ${new Set(IRR.map(x => x.code)).size} ülkede ${IRR.length} usulsüzlük yaşanmış; denetçi bunların ${IRR.filter(x => x.detected).length} tanesini yakalamıştır. `;
    t += flagged.length ? `Bütünlük (suistimal) açısından ${flagged.map(x => x.name + ' (' + x.fraudLevel.toLowerCase() + ')').join(', ')} için göstergeler tespit edilmiş olup ilgili oyunculardan açıklama alınması önerilir.` : 'Hiçbir oyuncuda orta veya yüksek riskli bütünlük göstergesine rastlanmamıştır.';
    return t;
  };
  // Ek araçlar (v4): yönlendirme, tahvil alım-satımı, kredi büyüme sınırı
  const toolsTxt = d => { const t = []; if (d.guide) t.push('Yönl. ' + (d.guide > 0 ? 'sıkı' : 'gevşek')); if (d.qe) t.push((d.qe > 0 ? 'Tahvil alımı' : 'Tahvil satışı') + (Math.abs(d.qe) > 1 ? ' (güçlü)' : '')); if (d.credit) t.push('Kredi ' + (d.credit > 0 ? 'sıkı' : 'gevşek')); return t.join(', ') || '—'; };
  const decTable = it => {
    const rows = R.rounds.map(r => ({ n: r.n, x: r.results[it.code] })).filter(o => o.x && o.x.playerName === it.player);
    return h('table', null, h('thead', null, h('tr', null, h('th', null, 'Tur'), h('th', null, 'Öncelik'), h('th', { class: 'num' }, 'Faiz'), h('th', { class: 'num' }, 'ZK'), h('th', null, 'Ek araçlar'), h('th', { class: 'num' }, 'Müdahale'), h('th', null, 'Gerekçe'), h('th', { class: 'num' }, 'Enf.'), h('th', { class: 'num' }, 'Puan'), h('th', null, 'Bulgu'))),
      h('tbody', null, rows.map(({ n, x }) => h('tr', null, h('td', null, n), h('td', null, x.priority ? R.priorities[x.priority].label : '—'), h('td', { class: 'num' }, x.submitted ? fmt(x.dec.i, 2) : '—'), h('td', { class: 'num' }, fmt(x.dec.rr, 1)), h('td', { class: 'small' }, toolsTxt(x.dec)), h('td', { class: 'num' }, fmt(x.dec.fxi, 1)),
        h('td', { class: 'q' }, x.submitted ? (x.gerekce || '(boş)') : 'Karar verilmedi'), h('td', { class: 'num' }, fmt(x.next.pi, 1)), h('td', { class: 'num' }, x.scores.total),
        h('td', null, x.findings.filter(f => f.risk !== 'Düşük').map(f => B(f.kod, riskCls(f.risk))), x.findings.every(f => f.risk === 'Düşük') ? h('span', { class: 'small' }, '—') : null)))));
  };

  clear(page).appendChild(h('div', null,
    h('div', { class: 'cover' }, h('div', { class: 'kicker' }, 'Fed Oyunu · Merkez Bankası Simülasyonu'), h('h1', null, 'Gün Sonu Denetim Raporu'),
      h('div', { class: 'meta' }, dt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) + ' · Oyun no ' + R.gameId + ' · ' + R.rounds.length + ' tur · ' + items.length + ' oyuncu · Denetçi: ' + (R.settings.aiEnabled ? 'Yapay zekâ + kural tabanlı kontroller' : 'Kural tabanlı kontroller'))),
    R.phase !== 'finished' ? h('div', { class: 'box alert' }, 'Ara rapor: oyun henüz bitmedi.') : null,

    h('h2', null, '1. Yönetici özeti'), h('p', null, AI && AI.summary ? AI.summary : templateSummary()),
    h('div', { class: 'grid4' }, h('div', null, h('b', null, items.length), 'oyuncu'), h('div', null, h('b', null, totalFindings), 'bulgu'), h('div', null, h('b', null, highFindings), 'yüksek riskli'), h('div', null, h('b', null, flagged.length), 'bütünlük şüphesi')),

    h('h2', null, '2. Sonuçlar ve ödüller'),
    h('table', null, h('thead', null, h('tr', null, h('th', null, '#'), h('th', null, 'Ülke'), h('th', null, 'Oyuncu'), h('th', { class: 'num' }, 'Puan'), h('th', { class: 'num' }, 'İstikrar'), h('th', { class: 'num' }, 'Kurala göre'), h('th', { class: 'num' }, 'Yönetişim'), h('th', { class: 'num' }, 'İletişim'), h('th', null, 'Görüş'), h('th', null, 'Suistimal'))),
      h('tbody', null, items.map(it => h('tr', null, h('td', null, it.rank), h('td', null, it.flag + ' ' + it.name), h('td', null, it.player), h('td', { class: 'num' }, h('b', null, it.total)), h('td', { class: 'num' }, fmt(it.avg.stability, 0)), h('td', { class: 'num' }, fmt(it.avg.benchmark, 0)), h('td', { class: 'num' }, fmt(it.avg.governance, 0)), h('td', { class: 'num' }, fmt(it.avg.comm, 1)),
        h('td', null, B(it.opinion, opCls(it.opinion))), h('td', null, B(it.fraudLevel, riskCls(it.fraudLevel))))))),
    F.awards.length ? h('ul', null, F.awards.map(a => h('li', null, h('b', null, a.emoji + ' ' + a.title + ': '), a.flag + ' ' + a.country + ' — ' + a.reason + (AI && AI.awards[a.code] ? '. ' + AI.awards[a.code] : '')))) : null,

    h('h2', null, '3. Oyuncu davranışı göstergeleri (yalnız canlı oyuncular)'),
    h('p', { class: 'small' }, 'Bu bölüm oyun ekranındaki davranışı ölçer (ekrandan ayrılma, yapıştırma, kopyalama, yazma örüntüsü, benzer gerekçe). Botların ekranı olmadığı için bu ölçüm yalnızca canlı oyuncularda yapılabilir. Ülke usulsüzlükleri ise tüm ülkelerde aynı kurallarla denetlenir (bölüm 5).'),
    allInteg.length ? h('table', null, h('thead', null, h('tr', null, h('th', null, 'Tur'), h('th', null, 'Ülke / oyuncu'), h('th', null, 'Risk'), h('th', null, 'Gösterge'), h('th', null, 'Kanıt'))),
      h('tbody', null, allInteg.sort((a, b) => (b.risk === 'Yüksek') - (a.risk === 'Yüksek') || a.round - b.round).map(f => h('tr', null, h('td', null, f.round), h('td', null, f.country, h('div', { class: 'small' }, f.player)), h('td', null, B(f.risk, riskCls(f.risk))), h('td', null, f.baslik), h('td', null, f.aciklama))))) : h('p', null, '✓ Hiçbir bütünlük göstergesi tespit edilmedi.'),
    h('p', { class: 'small' }, 'Not: Telemetri göstergeleri (uygulamadan ayrılma, yapıştırma, kopyalama, yazma örüntüsü, metin benzerliği) kesin kanıt değil, incelenmesi gereken "kırmızı bayrak"lardır. Bildirim, telefon araması veya bağlantı kopması gibi masum nedenleri olabilir. Başka bir cihazın kullanılması bu yöntemle tespit edilemez. Yapay zekâ üslubu değerlendirmesi yalnızca göstergedir ve otomatik puan cezası doğurmaz.'),

    h('h2', null, '4. Savunma sanayii'),
    h('table', null, h('thead', null, h('tr', null, h('th', null, 'Ülke'), h('th', null, 'Envantere giren'), h('th', null, 'Süren / iptal'), h('th', { class: 'num' }, 'Harcama (mlr $)'), h('th', { class: 'num' }, 'İhracat (mlr $)'), h('th', { class: 'num' }, 'Gecikme'), h('th', { class: 'num' }, 'Kapasite'))),
      h('tbody', null, items.map(it => h('tr', null, h('td', null, it.flag + ' ' + it.name), h('td', null, it.defense.completed.map(x => x.icon + ' ' + x.name + ' (T' + x.round + ')').join(', ') || '—'),
        h('td', null, [it.defense.active.map(x => x.name + ' ' + x.progress + '/' + x.duration).join(', '), it.defense.cancelled.length ? 'iptal: ' + it.defense.cancelled.map(x => x.name).join(', ') : ''].filter(Boolean).join(' · ') || '—'),
        h('td', { class: 'num' }, fmt(it.defense.spent, 1)), h('td', { class: 'num' }, fmt(it.defense.exportRevenue, 1)), h('td', { class: 'num' }, it.defense.delays), h('td', { class: 'num' }, it.defense.capacity))))),
    (function () {
      const chokes = R.rounds.map(r => ({ n: r.n, list: r.supply ? Object.values(r.supply).filter(v => v.excess > 0) : [] })).filter(x => x.list.length);
      return chokes.length ? h('p', { class: 'small' }, h('b', null, 'Tedarik zinciri darboğazları: '), chokes.map(x => 'T' + x.n + ': ' + x.list.map(v => v.name + ' (' + v.demand + '/' + v.cap + ')').join(', ')).join(' · ')) : h('p', { class: 'small' }, 'Oyun boyunca tedarik zinciri darboğazı yaşanmadı.');
    })(),

    (R.deals || []).length ? [h('h3', null, 'Ülkeler arası anlaşmalar'), h('table', null, h('thead', null, h('tr', null, h('th', null, 'Tur'), h('th', null, 'Satıcı'), h('th', null, 'Alıcı'), h('th', null, 'Ürün'), h('th', { class: 'num' }, 'Tutar (mlr $)'), h('th', null, 'Durum'))),
      h('tbody', null, R.deals.map(d => h('tr', null, h('td', null, d.offeredRound + '→' + d.round), h('td', null, d.fromFlag + ' ' + d.fromName), h('td', null, d.toFlag + ' ' + d.toName), h('td', null, d.product), h('td', { class: 'num' }, fmt(d.amount, 1)),
        h('td', null, { bekliyor: 'yanıt bekliyor', kabul: 'imzalandı', ret: 'reddedildi', cevapsiz: 'yanıtsız', gecersiz: 'geçersiz' }[d.status] || d.status)))))] : null,
    h('h2', null, '5. Ülke usulsüzlükleri (tüm ülkeler): yakalananlar, kaçırılanlar ve savunmalar'),
    h('p', { class: 'small' }, 'Gizli teklifler her ülkeye aynı kurallarla gelir: canlı oyuncu kendisi karar verir, botlar kişiliklerine göre karar verir. Denetçi kabul edilen her teklifi aynı tespit modeliyle inceler; Türkiye dahil hiçbir ülkeye ayrıcalık ya da ek denetim uygulanmaz.'),
    IRR.length ? IRR.map(x => h('div', { class: 'box' + (x.detected ? ' alert' : '') },
      h('div', null, h('b', null, 'T' + x.round + ' · ' + x.flag + ' ' + x.name + (x.bot ? ' (bot)' : '') + ' — ' + x.title + ' '), x.detected ? B('YAKALANDI' + (x.byAI ? ' · YZ analitiği' : ''), 'high') : B('DENETÇİ KAÇIRDI', 'med')),
      x.explain ? [h('div', null, h('b', null, 'Ne oldu? '), x.explain.neOldu),
        h('div', null, h('b', null, 'Kanıtlar: '), x.explain.kanit.join(' · ')),
        h('div', null, h('b', null, 'İhlal edilen kural: '), x.explain.kural),
        x.detected ? h('div', null, h('b', null, 'Sonuç: '), x.explain.sonuc) : h('div', null, h('b', null, 'Neden kaçırıldı? '), 'Tespit örneklem ve analitiğe dayalıdır; bu işlem incelenen dosyalar arasına girmedi. Kırmızı bayraklar kayıtlarda mevcuttu.')] : null)) : h('p', null, 'Hiçbir ülke gizli teklif kabul etmedi.'),
    F.stats && F.stats.offered ? h('div', { class: 'grid4' }, h('div', null, h('b', null, F.stats.offered), 'gizli teklif'), h('div', null, h('b', null, F.stats.accepted), 'kabul'), h('div', null, h('b', null, F.stats.detected + ' / ' + F.stats.accepted), 'tespit edilen (' + F.stats.byAI + ' YZ ile)'), h('div', null, h('b', null, F.stats.rejected), 'etik ret')) : h('p', null, 'Oyunda gizli teklif yaşanmadı.'),
    AI && AI.deterrence ? h('div', { class: 'box' }, h('b', null, 'Caydırıcılık analizi: '), AI.deterrence) : null,
    (function () {
      const rows = items.map(it => {
        const caught = it.dilemmas.filter(d => d.detected).map(d => 'T' + d.round + ' ' + d.title.replace('Gizli teklif: ', ''))
          .concat(it.integrity.filter(f => f.risk === 'Yüksek' && !String(f.kod).startsWith('S-')).map(f => 'T' + f.round + ' ' + f.baslik));
        const missed = it.dilemmas.filter(d => d.choice === 'kabul' && !d.detected).map(d => 'T' + d.round + ' ' + d.title.replace('Gizli teklif: ', ''));
        const defended = (R.questions || []).filter(q => q.code === it.code && q.answer).map(q => 'T' + q.round + ' “' + q.answer + '”');
        return { it, caught, missed, defended };
      });
      return h('table', null, h('thead', null, h('tr', null, h('th', null, 'Ülke'), h('th', null, '🔎 Denetçinin yakaladığı'), h('th', null, '😶 Denetçinin kaçırdığı'), h('th', null, '🗣 Oyuncunun savunması'))),
        h('tbody', null, rows.map(x => h('tr', null, h('td', null, x.it.flag + ' ' + x.it.name, h('div', { class: 'small' }, x.it.player)), h('td', null, x.caught.join('; ') || '—'), h('td', null, x.missed.length ? B(x.missed.join('; '), 'high') : '—'), h('td', { class: 'q' }, x.defended.join(' ') || '—')))));
    })(),
    h('p', { class: 'small' }, 'Tespit modeli: kabul edilen gizli teklifler risk bazlı örneklemle denetlenir; yapay zekâ denetçi açıkken tespit olasılığı artar ("YZ ile" sütunu bu ek katkıyı gösterir). Kaçırılan teklifler yalnızca oyun sonunda bu raporda açıklanır.'),

    h('h2', null, '6. Ülke bazında değerlendirme'),
    items.map(it => {
      const ai = AI && AI.countries[it.code];
      const s = it.start, e = it.end;
      return h('div', { class: 'country' },
        h('div', { class: 'hd' }, h('h3', { style: { margin: 0 } }, it.flag + ' ' + it.name + ' (' + it.bank + ') — ' + it.player), h('div', null, B('Görüş: ' + it.opinion, opCls(it.opinion)), ' ', B('Suistimal riski: ' + it.fraudLevel, riskCls(it.fraudLevel)), it.opinionAI ? h('div', { class: 'small', style: { marginTop: '4px', textAlign: 'right' } }, 'Kural: ' + it.opinionRule + ' / ' + it.fraudRule + ' · YZ: ' + it.opinionAI + ' / ' + (it.fraudAI || '—')) : null)),
        h('p', { class: 'small' }, 'Sıra ' + it.rank + ' · ' + it.total + ' puan · ' + it.roundsPlayed + ' tur · Bulgular: ' + it.counts['Yüksek'] + ' yüksek, ' + it.counts['Orta'] + ' orta, ' + it.counts['Düşük'] + ' düşük'),
        h('table', null, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'num' }, 'Enflasyon'), h('th', { class: 'num' }, 'Büyüme'), h('th', { class: 'num' }, 'İşsizlik'), h('th', { class: 'num' }, 'Faiz'), h('th', { class: 'num' }, 'Güvenilirlik'))),
          h('tbody', null, [['Başlangıç', s], ['Bitiş', e]].map(([l, x]) => h('tr', null, h('td', null, l), h('td', { class: 'num' }, '%' + fmt(x.pi)), h('td', { class: 'num' }, '%' + fmt(x.g)), h('td', { class: 'num' }, '%' + fmt(x.u)), h('td', { class: 'num' }, '%' + fmt(x.i, 2)), h('td', { class: 'num' }, '%' + fmt(x.cred * 100, 0)))))),
        h('p', { class: 'small' }, 'Enflasyon hedefi: %' + fmt(it.target, 0)),
        ai ? [h('div', { class: 'box' }, ai.overall), ai.defense ? h('div', { class: 'box' }, h('b', null, 'Savunma: '), ai.defense) : null,
          ai.strengths.length ? [h('b', null, 'Güçlü yönler'), h('ul', null, ai.strengths.map(x => h('li', null, x)))] : null,
          ai.improve.length ? [h('b', null, 'Gelişim alanları'), h('ul', null, ai.improve.map(x => h('li', null, x)))] : null,
          h('div', { class: 'box' + (ai.fraudLevel !== 'Düşük' ? ' alert' : '') }, h('b', null, 'Suistimal değerlendirmesi: '), ai.fraud)] : null,
        it.integrity.length ? [h('b', null, 'Bütünlük göstergeleri'), h('ul', null, it.integrity.map(f => h('li', null, 'T' + f.round + ' · ', B(f.risk, riskCls(f.risk)), ' ' + f.baslik + ' — ' + f.aciklama)))] : null,
        it.policy.length ? [h('b', null, 'Politika ve dokümantasyon bulguları (orta/yüksek)'), h('ul', null, it.policy.map(f => h('li', null, 'T' + f.round + ' · ', B(f.risk, riskCls(f.risk)), ' ' + f.baslik + ' — ' + f.aciklama)))] : null,
        h('b', null, 'Tur tur kararlar'), decTable(it));
    }),

    h('h2', null, '7. Denetimde yapay zekâ: çıkarımlar'),
    h('ul', null, (AI && AI.lessons && AI.lessons.length ? AI.lessons : [
      'Kural tabanlı kontroller (eşik, limit, tutarlılık) her kararı anında ve eksiksiz tarayarak %100 örneklem sağlar.',
      'Davranış telemetrisi (ekrandan ayrılma, yapıştırma, kopyalama) sürekli denetim mantığıyla suistimal göstergelerini gerçek zamanlı yakalar.',
      'Yapay zekâ, gerekçe metinleri gibi nitel kanıtları tutarlılık ve kalite açısından değerlendirerek denetçinin muhakemesini destekler.',
      'Yapay zekâ çıktıları kanıt değil göstergedir; nihai değerlendirme denetçi muhakemesi ve ilgiliden alınan açıklamayla yapılmalıdır.',
    ]).map(x => h('li', null, x))),

    h('h2', null, '8. Deterministik kayıt (tekrar oynatma)'),
    h('p', null, 'Oyun tohumu: ', h('b', null, String(R.seed)), '. Tohum, olay sırası ve oyuncu kararları kayıtlıdır; yönetici panelindeki "Ya olmasaydı?" aracıyla herhangi bir olay çıkarılıp ya da değiştirilip oyun aynı kararlarla yeniden simüle edilebilir.'),
    h('table', null, h('thead', null, h('tr', null, h('th', null, 'Tur'), h('th', null, 'Olay'), h('th', null, 'Kaynak'), h('th', null, 'Seçim gerekçesi'))),
      h('tbody', null, R.rounds.flatMap(r => (r.events || []).map(e => h('tr', null, h('td', null, r.n), h('td', null, (e.injected ? '⚡ ' : '') + e.title), h('td', null, { yz: 'Otomatik (YZ)', durum: 'Süren durum', deste: 'Kart destesi', 'yönetici': 'Yönetici' }[e.source] || e.source), h('td', { class: 'small' }, e.reason || '—')))))),

    h('h2', null, '9. Kapsam ve yöntem'),
    h('p', null, 'Her tur bir çeyreği temsil eder. Oyuncular politika faizi, zorunlu karşılık oranı ve döviz müdahalesine karar verir, savunma sanayii projelerini (ülkelerin gerçek ürünleri; parametreler temsili) yönetir, bir politika önceliği beyan eder ve kararlarını gerekçelendirir. Kararlar sadeleştirilmiş bir açık ekonomi modelinde (enflasyon, üretim açığı, kur, rezerv, güvenilirlik) işlenir. Başlangıç değerleri temsilidir.'),
    h('p', null, 'Tur puanı = makro istikrar (%30) + aynı koşullarda Taylor kuralını uygulayan bir merkez bankasına göre başarı (%40) + denetim/yönetişim puanı (%30). Yönetişim puanı; bulguların risk seviyesine, gerekçe/iletişim kalitesine ve (açıksa) nesnel bütünlük ihlallerine göre hesaplanır.'),
    h('p', null, 'Nihai denetçi görüşü: kural tabanlı kontrollerin verdiği görüş taban kabul edilir. Yapay zekâ değerlendirmesi daha sıkı bir görüş önerirse o görüş alınır; daha yumuşak bir görüş önerirse kural tabanlı görüş korunur ve her iki görüş ülke kartında ayrıca gösterilir. Böylece yapay zekâ nesnel bulguları tek başına yok sayamaz.'),
    h('table', null, h('thead', null, h('tr', null, h('th', null, 'Kod'), h('th', null, 'Kontrol'), h('th', null, 'Tür'))), h('tbody', null, [
      ['P1', 'Süresinde karar alınmaması', 'Politika'], ['P2', 'Ani ve büyük faiz değişikliği', 'Politika'], ['P3/P4', 'Yüksek enflasyonda negatif reel faiz / erken gevşeme', 'Politika'], ['P5', 'Gereksiz sıkılaştırma', 'Politika'],
      ['P6', 'Rezerv yeterliliği (3 ay ithalat eşiği)', 'Politika'], ['P7', 'Aşırı veya rezervi aşan döviz müdahalesi', 'Politika'], ['P8', 'Zorunlu karşılıkta ani değişiklik', 'Politika'], ['P9', 'Kural bazlı göstergeden (Taylor) belirgin sapma', 'Politika'],
      ['P10', 'Beyan edilen öncelik ile karar tutarsızlığı', 'Dokümantasyon'], ['P11', 'İleriye dönük yönlendirme (söylem) ile faiz kararının çelişmesi', 'Politika'], ['P12', 'Yüksek enflasyonda tahvil alımı (bilanço genişlemesi)', 'Politika'], ['P13', 'Yüksek enflasyonda kredi büyüme sınırının gevşetilmesi', 'Politika'], ['D0–D2', 'Öncelik beyanı, gerekçe yeterliliği, gerekçe–karar yön tutarlılığı', 'Dokümantasyon'],
      ['B1', 'Karar sırasında uygulamadan ayrılma (istemci + sunucu ölçümü)', 'Bütünlük'], ['B2/B3', 'Dışarıdan yapıştırma / ayrılma sonrası yapıştırma örüntüsü', 'Bütünlük'], ['B4', 'Yazma örüntüsü ve hız anomalisi', 'Bütünlük'],
      ['B5', 'Oyuncular arası gerekçe benzerliği (kopya/işbirliği)', 'Bütünlük'], ['S-*', 'Ülke usulsüzlüğü: rüşvet/komisyon, sahte yerlilik beyanı, rekabetsiz alım, test tahrifatı, şüpheli son kullanıcı, rezerv makyajı, kayıt dışı kamu finansmanı, faiz kararı sızıntısı', 'Usulsüzlük (tüm ülkeler)'],
      ['S10–S13', 'Batık maliyet, proje takvim sapması, hızlandırma kaynaklı maliyet aşımı, bütçe disiplini', 'Proje'], ['B6', 'Şüpheli derecede hızlı ve uzun gerekçe', 'Bütünlük'], ['B7', 'Yapay zekâ üslubu göstergesi (YZ değerlendirmesi)', 'Bütünlük'], ['B8', 'Aynı cihaz / aynı ağdan çoklu oyuncu', 'Bütünlük'], ['B9', 'Oyun ekranından metin kopyalama', 'Bütünlük'], ['YZ', 'Yapay zekâ denetçinin ek bulguları ve denetimi yönlendirme girişimi tespiti', 'Dokümantasyon/Bütünlük'],
    ].map(r => h('tr', null, r.map(c => h('td', null, c))))))
  ));
})();
