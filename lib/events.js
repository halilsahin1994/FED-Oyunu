'use strict';
// Olay kataloğu (makro + savunma), etkileri ve kural tabanlı senaryo yönetmeni.
// Etkiler oyun içi ve temsilidir.
const { COUNTRY_MAP } = require('./model');

const EVENTS = [
  { id: 'none', kind: 'makro', title: 'Sakin çeyrek', desc: 'Önemli bir küresel gelişme beklenmiyor. Piyasalar merkez bankalarının kararlarına odaklanmış durumda.' },
  { id: 'oil', kind: 'makro', title: 'Petrol fiyatlarında sert artış', desc: 'Jeopolitik gerilim nedeniyle petrol fiyatları %40 yükseldi. Enerji ithalatçıları enflasyon ve büyüme baskısıyla, ihracatçılar gelir artışıyla karşı karşıya.' },
  { id: 'recession', kind: 'makro', title: 'Küresel talep daralması', desc: 'Dünya ticareti yavaşlıyor, sipariş endeksleri sert düştü. İhracata bağımlı ekonomiler daha çok etkilenecek.' },
  { id: 'riskoff', kind: 'makro', title: 'Küresel risk iştahında çöküş', desc: 'Yatırımcılar güvenli limanlara kaçıyor. Gelişmekte olan ülke kurları ve risk primleri baskı altında.' },
  { id: 'supply', kind: 'makro', title: 'Tedarik zinciri krizi', desc: 'Kritik limanlardaki aksaklıklar ve navlun fiyatlarındaki artış küresel maliyetleri yukarı itiyor.' },
  { id: 'tech', kind: 'makro', title: 'Yapay zekâ kaynaklı verimlilik artışı', desc: 'Teknoloji yatırımları verimliliği artırıyor: büyüme destekleniyor, maliyet baskısı hafifliyor.' },
  { id: 'food', kind: 'makro', title: 'Gıda fiyatlarında sıçrama', desc: 'Kuraklık ve hasat kayıpları gıda fiyatlarını yükseltti. Gıdanın sepette ağırlığı yüksek ülkeler daha çok etkilenecek.' },
  { id: 'bank', kind: 'makro', targetable: true, title: 'Bankacılık krizi', desc: 'Büyük bir bankanın batma riski panik yarattı. Kriz ülkesinde kredi daralıyor, kur ve risk primi baskı altında; diğer ülkelerde risk primleri yükseliyor.' },
  { id: 'embargo', kind: 'savunma', targetable: true, title: 'Savunma ambargosu', desc: 'Kritik savunma bileşenlerinde ihracat kısıtlaması getirildi. İthal parçaya bağımlı projeler gecikebilir, risk primi yükseliyor.' },
  { id: 'tension', kind: 'savunma', title: 'Bölgesel gerilim tırmanıyor', desc: 'Sınır hattında gerilim arttı. Gelişmekte olan ülkelerde risk primi yükseliyor, dünyada savunma ürünlerine talep artıyor.' },
  { id: 'exportboom', kind: 'savunma', title: 'Küresel savunma talebinde patlama', desc: 'Birçok ülke savunma bütçesini artırdı. Envanterinde yerli sistem bulunan ülkelere ihracat teklifleri yağabilir.' },
  { id: 'chip', kind: 'savunma', title: 'Çip ve elektronik tedarik krizi', desc: 'Savunma elektroniğinde kullanılan çiplerde arz sıkıntısı var. Yerlilik oranı düşük projeler gecikme riskiyle karşı karşıya.' },
  { id: 'cyber', kind: 'savunma', targetable: true, title: 'Siber saldırı', desc: 'Kritik altyapıya ve finans sistemine yönelik büyük bir siber saldırı gerçekleşti. Siber kalkanı olmayan ülke ağır etkilenecek.' },
  { id: 'rawmat', kind: 'savunma', title: 'Titanyum ve hammadde fiyatlarında sıçrama', desc: 'Havacılık ve savunmada kullanılan hammaddelerin fiyatı hızla yükseldi. Bu çeyrek tüm savunma projeleri daha pahalı.' },
  { id: 'peace', kind: 'savunma', title: 'Barış görüşmelerinde ilerleme', desc: 'Bölgesel barış görüşmelerinde önemli adım atıldı. Risk primleri geriliyor, savunma ihracat talebi zayıflıyor.' },
  { id: 'fair', kind: 'savunma', title: 'Uluslararası savunma fuarı', desc: 'Dünyanın en büyük savunma fuarı açıldı. Envanterinde yerli sistemi olan ülkeler vitrine çıkıyor; ihracat görüşmeleri hızlanıyor.' },
  // Olumlu, ülkeye özel olaylar
  { id: 'discovery', kind: 'makro', targetable: true, title: 'Petrol ve doğalgaz keşfi', icon: '🛢️', desc: 'Büyük bir petrol ve doğalgaz rezervi keşfedildi. Enerji ithalatı azalacak; döviz girişi, yatırım ve büyüme beklentisi güçleniyor.' },
  { id: 'fdi', kind: 'makro', targetable: true, title: 'Büyük yabancı yatırım', icon: '💼', desc: 'Küresel şirketler milyarlarca dolarlık fabrika ve teknoloji yatırımı açıkladı. Büyüme ve istihdam destekleniyor, kur rahatlıyor.' },
  { id: 'ratingup', kind: 'makro', targetable: true, title: 'Kredi notu artışı', icon: '📈', desc: 'Uluslararası derecelendirme kuruluşları kredi notunu yükseltti. Risk primi düşüyor, sermaye girişi hızlanıyor.' },
  { id: 'tourism', kind: 'makro', targetable: true, title: 'Turizm gelirlerinde rekor', icon: '🏖️', desc: 'Turist sayısı ve harcamaları rekor kırdı. Döviz girişi artıyor, cari denge ve kur rahatlıyor.' },
  { id: 'tradedeal', kind: 'makro', targetable: true, title: 'Serbest ticaret anlaşması', icon: '🤝', desc: 'Büyük pazarlarla serbest ticaret anlaşması imzalandı. İhracat siparişleri ve yatırım iştahı artıyor.' },
  // Savaş ve ticaret yolu senaryoları (oyun senaryosudur; etkiler temsili)
  { id: 'war_eu', kind: 'savunma', zone: 'ukrayna', title: 'Rusya–Ukrayna savaşı tırmanıyor', icon: '⚔️', desc: 'Senaryo: Doğu Avrupa’da çatışmalar yoğunlaştı. Enerji ve tahıl fiyatları yükseliyor, Avrupa ekonomileri baskı altında; dünyada hava savunma ve mühimmat talebi patlıyor. Savaş, ateşkes gelene kadar sürecek.' },
  { id: 'war_ongoing', kind: 'savunma', zone: 'ukrayna', internal: true, title: 'Doğu Avrupa’da savaş sürüyor', icon: '💥', desc: 'Rusya–Ukrayna savaşı devam ediyor: enerji fiyatlarında baskı ve savunma ürünlerine yüksek talep sürüyor.' },
  { id: 'ceasefire_eu', kind: 'savunma', zone: 'ukrayna', title: 'Rusya–Ukrayna’da ateşkes ilan edildi', icon: '🕊️', desc: 'Senaryo: Taraflar ateşkeste uzlaştı. Enerji fiyatları geriliyor, Avrupa’da güven toparlanıyor; savunma ihracat talebi bir miktar yavaşlıyor.' },
  { id: 'redsea', kind: 'makro', zone: 'kizildeniz', title: 'Kızıldeniz’de ticaret gemilerine saldırılar', icon: '🚢', desc: 'Senaryo: Kızıldeniz ve Babülmendep’teki saldırılar nedeniyle gemiler Ümit Burnu’nu dolaşıyor. Navlun ve teslim süreleri uzuyor; Avrupa ve Türkiye ithalat maliyetlerinde artış görüyor.' },
  // Türk savunma sanayiinden yerli ve milli atılım haberleri (hedef her zaman Türkiye; başlık aşağıdaki havuzdan)
  { id: 'milli', kind: 'savunma', targetable: true, onlyTR: true, title: 'Yerli ve milli atılım', icon: '🇹🇷', desc: 'Türk savunma sanayiinden yeni bir yerli ve milli ürün.' },
  { id: 'harvest', kind: 'makro', title: 'Dünya genelinde rekor hasat', icon: '🌾', desc: 'Elverişli hava koşulları rekor hasat getirdi. Gıda fiyatları düşüyor; gıdanın sepette ağırlığı yüksek ülkelerde enflasyon geriliyor.' },
];
// Olayın tonu: haritada renk ve sunumda dil için
const POSITIVE = new Set(['tech', 'exportboom', 'peace', 'fair', 'discovery', 'fdi', 'ratingup', 'tourism', 'tradedeal', 'harvest', 'ceasefire_eu', 'milli']);
// Yalnızca gerçek ürünler; tanımlar kamuya açık kaynaklara dayanır
const MILLI = [
  { maker: 'HAVELSAN', verb: 'geliştirdi', product: 'KOVAN yeni nesil iş yönetim sistemi', project: 'siber', role: 'Kurumların insan kaynakları, finans ve lojistik süreçlerini yerli ve güvenli bir altyapıyla yöneten milli yazılım (ERP); SSB, Sahil Güvenlik Komutanlığı ve BOTAŞ gibi kurumlarda kullanılıyor, ilk ihracatını Azerbaycan Savunma Bakanlığı’na yaptı.' },
  { maker: 'ASELSAN', product: 'GÖKDENİZ yakın hava savunma sistemi', project: 'havasavunma', role: '35 mm topuyla gemileri füze, uçak ve İHA tehditlerine karşı son katmanda koruyan yakın savunma silah sistemi.' },
  { maker: 'TUSAŞ', product: 'HÜRJET jet eğitim ve hafif taarruz uçağı', project: 'ucak', role: 'Pilot adaylarını yeni nesil savaş uçaklarına hazırlayan, hafif taarruz görevleri de yapabilen jet uçağı.' },
  { maker: 'ROKETSAN', product: 'ATMACA gemisavar füzesi', project: 'fuze', role: 'Su üstü hedeflerine karşı uzun menzilli, yüksek isabetli seyir füzesi.' },
  { maker: 'ROKETSAN', product: 'ALKA yönlendirilmiş enerji silah sistemi', project: 'dronsavar', role: 'Elektromanyetik karıştırma ve lazerle mini ve mikro İHA ile dronları etkisiz hale getiren çok yakın hibrit hava savunma sistemi; ÇELİK KUBBE’nin son katmanında görev alıyor.' },
  { maker: 'HAVELSAN', product: 'BARKAN insansız kara aracı', project: 'dronsavar', role: 'Keşif ve gözetleme yapabilen, uzaktan komuta edilen insansız kara aracı.' },
  { maker: 'ASELSAN', product: 'KORKUT namlulu hava savunma sistemi', project: 'havasavunma', role: 'Alçak irtifadaki uçak, helikopter ve İHA tehditlerine karşı mobil hava savunması sağlar.' },
  { maker: 'STM', product: 'KARGU döner kanatlı vurucu İHA', project: 'iha', role: 'Taşınabilir, otonom yetenekli döner kanatlı vurucu İHA.' },
  { maker: 'TUSAŞ', product: 'GÖKBEY genel maksat helikopteri', project: 'helikopter', role: 'Arama-kurtarma, taşıma ve sıhhi tahliye görevleri yapabilen genel maksat helikopteri.' },
  { maker: 'ASELSAN', product: 'MURAD AESA radarı', project: 'ucak', role: 'Savaş uçaklarının yerli gözü: hedefleri çok uzaktan tespit eden elektronik taramalı radar.' },
  { maker: 'ASELSAN', product: 'GÖKBERK lazer silah sistemi', project: 'dronsavar', role: 'Lazerle mini ve mikro İHA’ları fiziksel olarak imha eden yönlendirilmiş enerji silahı; ÇELİK KUBBE’nin dron savunma katmanında yer alıyor.' },
  { maker: 'ASELSAN', product: 'EJDERHA yüksek güçlü elektromanyetik anti-İHA sistemi', project: 'dronsavar', role: 'Yüksek güçlü elektromanyetik enerjiyle İHA ve dronların elektronik sistemlerini etkisiz hale getirir.' },
  { maker: 'ROKETSAN', product: 'MİDLAS dikey atım sistemi', project: 'deniz', role: 'Gemilerden farklı tipte füzelerin dikey olarak atılmasını sağlayan milli dikey atım sistemi; ilk atışı TCG İSTANBUL fırkateyninden yapıldı.' },
  { maker: 'HAVELSAN', verb: 'geliştirdi', product: 'ADVENT savaş yönetim sistemi', project: 'deniz', role: 'Gemideki radar, sonar, elektronik harp ve silah verilerini tek bir taktik tabloda birleştiren milli savaş yönetim sistemi.' },
];
const EUROPE = ['DE', 'FR', 'IT', 'UK'];
const ICONS = { oil: '🛢️', recession: '📉', riskoff: '🌪️', supply: '🚢', tech: '🤖', food: '🌾', bank: '🏦', embargo: '⛔', tension: '⚠️', exportboom: '📦', chip: '🔌', cyber: '💻', rawmat: '⛏️', peace: '🕊️', fair: '🎪' };
for (const e of EVENTS) { e.tone = e.id === 'none' ? 'notr' : POSITIVE.has(e.id) ? 'olumlu' : 'olumsuz'; e.icon = e.icon || ICONS[e.id] || '📰'; }
const EVENT_MAP = Object.fromEntries(EVENTS.map(e => [e.id, e]));

function titleFor(ev, target) {
  const base = EVENT_MAP[ev.id] || EVENT_MAP.none;
  if (!base.targetable || !target) return base.title;
  const c = COUNTRY_MAP[target];
  return `${base.title}: ${c ? c.name : target}`;
}

// Bir olayın bir ülkeye makro etkisi ve savunma kancaları
function eventEffect(ev, c, def) {
  const m = { dPi: 0, dY: 0, dRisk: 0, dDep: 0, dRes: 0 };
  const hk = { delayAdd: () => 0, costMult: 1, exportMult: 1 };
  if (!ev) return { m, hk };
  const isT = ev.target === c.code;
  const hasDone = id => !!(def && ((def.completed && def.completed.some(x => x.id === id)) || (def.imports && def.imports.some(x => x.id === id))));
  const nDone = def && def.completed ? def.completed.length : 0;
  switch (ev.id) {
    case 'oil':
      m.dPi = 0.8 - 0.6 * c.energy; m.dY = 0.55 * c.energy - 0.05;
      m.dDep = -1.5 * Math.max(0, c.energy) + Math.max(0, -c.energy) * (c.em ? 1.0 : 0.3); break;
    case 'recession': {
      const k = ['KR', 'CN', 'MX', 'DE'].includes(c.code) ? 1.3 : 1;
      m.dY = -1.2 * k; m.dPi = -0.3; if (c.em) m.dDep = 1.0; break;
    }
    case 'riskoff':
      if (c.em) { m.dRisk = 2.5; m.dDep = 3; } else if (c.safeHaven) m.dDep = -2; else m.dDep = 0.5;
      m.dY = c.em ? -0.4 : -0.1; break;
    case 'supply': m.dPi = c.energy < 0 ? 1.2 : 1.0; m.dY = -0.4; break;
    case 'tech': { const k = ['US', 'KR', 'CN'].includes(c.code) ? 1.5 : 1; m.dY = 0.5 * k; m.dPi = -0.4 * k; break; }
    case 'food': m.dPi = c.code === 'BR' ? 0.6 : c.em ? 1.2 : 0.4; m.dY = c.em ? -0.2 : 0; break;
    case 'bank':
      if (isT) { m.dY = -2.5; m.dRisk = 3; m.dDep = c.reserveCurrency ? 1 : 4; m.dPi = 0.3; }
      else { m.dRisk = c.em ? 0.6 : 0.1; m.dY = -0.3; }
      break;
    case 'embargo':
      if (isT) { m.dRisk = 1.0; m.dDep = c.em ? 1.5 : 0.6; m.dY = -0.3; hk.delayAdd = p => 0.4 * (1 - p.local); }
      break;
    case 'tension':
      if (c.em) m.dRisk = 0.8; if (c.safeHaven) m.dDep = -1; m.dPi = 0.2; hk.exportMult = 1.6; break;
    case 'exportboom':
      hk.exportMult = 2.2; if (nDone) m.dY = 0.2; break;
    case 'chip':
      m.dPi = 0.4; m.dY = -0.2; hk.delayAdd = p => (p.local < 0.65 ? 0.25 : 0.05); break;
    case 'cyber':
      if (isT) { const k = hasDone('siber') ? 0.2 : 1; m.dY = -1.2 * k; m.dRisk = 0.8 * k; m.dDep = 1.0 * k; }
      else m.dRisk = 0.1;
      break;
    case 'rawmat': hk.costMult = 1.25; m.dPi = 0.3; break;
    case 'peace': if (c.em) m.dRisk = -0.5; m.dY = 0.1; hk.exportMult = 0.5; break;
    case 'fair': hk.exportMult = 1.5; if (nDone) m.dY = 0.15; break;
    case 'discovery': if (isT) { m.dY = 0.5; m.dRisk = -0.6; m.dDep = -1.5; m.dPi = c.energy < 0 ? -0.2 : 0; m.dRes = 0.08 * c.importsQ; } break;
    case 'fdi': if (isT) { m.dY = 0.4; m.dRisk = -0.4; m.dDep = -0.8; m.dRes = 0.04 * c.importsQ; } break;
    case 'ratingup': if (isT) { m.dRisk = -0.9; m.dDep = -1.0; } break;
    case 'tourism': if (isT) { m.dY = 0.2; m.dDep = -0.8; m.dRes = 0.03 * c.importsQ; } break;
    case 'tradedeal': if (isT) { m.dY = 0.35; m.dDep = -0.4; } else m.dY = 0.03; break;
    case 'harvest': m.dPi = c.em ? -0.5 : -0.25; break;
    case 'milli': if (isT) { m.dRisk = -0.3; m.dY = 0.15; hk.exportMult = 1.4; } break;
    case 'war_eu':
      if (c.energy < 0) { m.dPi += 0.6; m.dY -= 0.25; } else if (c.energy > 0) { m.dY += 0.15; m.dDep -= 0.3; }
      if (EUROPE.includes(c.code)) { m.dY -= 0.3; m.dPi += 0.2; m.dRisk += 0.2; }
      if (c.em) { m.dRisk += 0.4; m.dPi += 0.2; }
      if (c.code === 'TR') m.dRisk += 0.3;
      hk.exportMult = 2.0; hk.delayAdd = p => 0.1 * (1 - p.local); break;
    case 'war_ongoing':
      if (c.energy < 0) m.dPi += 0.2;
      if (EUROPE.includes(c.code)) m.dY -= 0.1;
      if (c.em) m.dRisk += 0.1;
      hk.exportMult = 1.4; break;
    case 'ceasefire_eu':
      if (c.energy < 0) { m.dPi -= 0.3; m.dY += 0.1; }
      if (EUROPE.includes(c.code)) { m.dY += 0.2; m.dRisk -= 0.2; }
      if (c.em) m.dRisk -= 0.3;
      hk.exportMult = 0.7; break;
    case 'redsea':
      m.dPi = 0.3 + (EUROPE.includes(c.code) || c.code === 'TR' ? 0.15 : 0); m.dY = -0.1;
      hk.costMult = 1.1; hk.delayAdd = () => 0.05; break;
    default: break;
  }
  return { m, hk };
}

// Birden çok olayın toplam etkisi
function combinedEffect(events, c, def) {
  const m = { dPi: 0, dY: 0, dRisk: 0, dDep: 0, dRes: 0 };
  const fns = []; let costMult = 1, exportMult = 1;
  for (const ev of events || []) {
    const e = eventEffect(ev, c, def);
    for (const k of Object.keys(m)) m[k] += e.m[k];
    fns.push(e.hk.delayAdd); costMult *= e.hk.costMult; exportMult *= e.hk.exportMult;
  }
  return { m, hk: { delayAdd: p => fns.reduce((s, f) => s + f(p), 0), costMult, exportMult } };
}

// Kural tabanlı senaryo yönetmeni: oyunun gidişatına göre ağırlıklı seçim
function ruleDirector(ctx, rng) {
  // ctx: {round, prevIds:[], players:[{code,total,months,reserveCurrency,completed,active}]}
  if (ctx.round <= 1) return { id: 'none', target: null, source: 'deste', reason: 'İlk tur sakin başlar.' };
  const pl = ctx.players;
  const w = {};
  for (const e of EVENTS) w[e.id] = e.internal ? 0 : e.kind === 'savunma' ? 1.2 : 1;
  // Süren savaş: tekrar başlamaz; uzadıkça ateşkes olasılığı artar
  const war = (ctx.ongoing || []).find(o => o.id === 'war_eu');
  w.milli = pl.some(p => p.code === 'TR') ? 0.8 : 0;
  if (war) { w.war_eu = 0; w.ceasefire_eu = 0.4 + 0.5 * Math.max(0, ctx.round - war.since - 1); } else { w.ceasefire_eu = 0; w.war_eu = ctx.round >= 3 ? 0.9 : 0; }
  w.none = ctx.round <= 3 ? 0.8 : 0.35;
  const leader = pl.slice().sort((a, b) => b.total - a.total)[0];
  const weak = pl.filter(p => !p.reserveCurrency).sort((a, b) => a.months - b.months)[0];
  const done = pl.reduce((s, p) => s + p.completed, 0), act = pl.reduce((s, p) => s + p.active, 0);
  if (leader && ctx.round >= 3) { w.embargo += 1.0; w.cyber += 0.8; }
  if (weak && weak.months < 4) { w.bank += 0.8; w.riskoff += 0.8; }
  if (done >= 2) { w.exportboom += 1.0; w.fair += 0.8; }
  if (act >= 3) { w.chip += 0.6; w.rawmat += 0.6; }
  if (!done && ctx.round >= 4) w.fair += 0.4;
  // Olumlu/olumsuz denge: art arda olumsuz olaylardan sonra olumlu olay olasılığı artar
  const lastTones = ctx.prevIds.slice(-2).map(id => (EVENT_MAP[id] || {}).tone);
  const negRun = lastTones.filter(t => t === 'olumsuz').length;
  for (const e of EVENTS) if (e.tone === 'olumlu') w[e.id] *= negRun === 2 ? 2.2 : negRun === 1 ? 1.4 : 0.9;
  for (const id of ctx.prevIds.slice(-2)) w[id] = (w[id] || 0) * 0.1;
  const ids = Object.keys(w); const tot = ids.reduce((s, k) => s + w[k], 0);
  let r = rng() * tot, id = ids[ids.length - 1];
  for (const k of ids) { r -= w[k]; if (r <= 0) { id = k; break; } }
  let target = null, reason = 'Ağırlıklı rastgele seçim.';
  if (EVENT_MAP[id].targetable && pl.length) {
    if (id === 'milli') { target = 'TR'; reason = 'Türk savunma sanayiinden yerli ve milli atılım.'; }
    else if ((id === 'embargo' || id === 'cyber') && leader) { target = leader.code; reason = 'Lider ülkeye baskı (yarışı dengeleme).'; }
    else if (id === 'bank' && weak) { target = weak.code; reason = 'Rezervi en zayıf ülke.'; }
    else if (EVENT_MAP[id].tone === 'olumlu' && rng() < 0.6) { const last = pl.slice().sort((a, b) => a.total - b.total)[0]; target = last.code; reason = 'Geride kalan ülkeye fırsat (yarışı dengeleme).'; }
    else { target = pl[Math.floor(rng() * pl.length)].code; }
  } else if (id === 'exportboom' || id === 'fair') reason = 'Envantere giren sistemler var; ihracat fırsatı.';
  else if (id === 'chip' || id === 'rawmat') reason = 'Çok sayıda aktif savunma projesi var.';
  return { id, target, source: 'deste', reason };
}

function materialize(pick, extra) {
  const base = EVENT_MAP[pick.id] || EVENT_MAP.none;
  return Object.assign({ id: base.id, kind: base.kind, tone: base.tone, icon: base.icon, target: pick.target || null, title: pick.title || titleFor(base, pick.target), desc: pick.desc || base.desc, source: pick.source || 'deste', reason: pick.reason || '' }, extra || {});
}

module.exports = { MILLI, EVENTS, EVENT_MAP, eventEffect, combinedEffect, ruleDirector, materialize, titleFor };
