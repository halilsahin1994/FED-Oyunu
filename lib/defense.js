'use strict';
// Savunma sanayii modülü: proje kartları, envantere girme, ihracat teklifleri, ikilem (suistimal) kartları.
// Parametreler oyun içi ve temsilidir.
const { r2, clamp } = require('./model');
const W = require('./world');

const PROJECTS = [
  { id: 'iha', subs: ['elektronik', 'motor'], name: 'Silahlı İHA', short: 'Silahlı İHA', icon: '🛩️', duration: 2, cost: 1.0, local: 0.75, exportP: 0.55, rnd: 0.12, deter: 0.2, jobs: 0.1, capacity: 15, delayRisk: 0.10,
    desc: 'Hızlı geliştirilir, ihracat potansiyeli yüksek.', done: 'yerli silahlı İHA filosu envantere girdi' },
  { id: 'helikopter', subs: ['motor', 'elektronik'], name: 'Taarruz helikopteri', short: 'Taarruz helikopteri', icon: '🚁', duration: 3, cost: 1.5, local: 0.6, exportP: 0.35, rnd: 0.15, deter: 0.3, jobs: 0.15, capacity: 20, delayRisk: 0.15,
    desc: 'Orta maliyet, dengeli kazanım.', done: 'yerli taarruz helikopteri envantere girdi' },
  { id: 'havasavunma', subs: ['elektronik', 'muhimmat'], name: 'Uzun menzilli hava savunma', short: 'Hava savunma', icon: '🛡️', duration: 3, cost: 2.0, local: 0.55, exportP: 0.25, rnd: 0.15, deter: 0.6, jobs: 0.15, capacity: 25, delayRisk: 0.18,
    desc: 'Caydırıcılığı en yüksek; risk primini en çok düşürür.', done: 'uzun menzilli hava savunma sistemi göreve başladı' },
  { id: 'ucak', subs: ['motor', 'elektronik'], name: 'Muharip uçak', short: 'Muharip uçak', icon: '✈️', duration: 5, cost: 3.0, local: 0.5, exportP: 0.25, rnd: 0.35, deter: 0.5, jobs: 0.3, capacity: 35, delayRisk: 0.28,
    desc: 'En pahalı ve en riskli; teknoloji sıçraması en büyük.', done: 'milli muharip uçak envantere girdi' },
  { id: 'deniz', subs: ['celik', 'elektronik'], name: 'Fırkateyn / muhrip', short: 'Fırkateyn', icon: '🚢', duration: 4, cost: 2.0, local: 0.65, exportP: 0.3, rnd: 0.15, deter: 0.35, jobs: 0.25, capacity: 20, delayRisk: 0.15,
    desc: 'Yüksek istihdam, uzun süre.', done: 'milli fırkateyn denize indirildi ve envantere girdi' },
  { id: 'siber', subs: [], name: 'Siber savunma', short: 'Siber savunma', icon: '💻', duration: 2, cost: 0.7, local: 0.85, exportP: 0.15, rnd: 0.12, deter: 0.15, jobs: 0.08, capacity: 10, delayRisk: 0.08,
    desc: 'Ucuz ve hızlı; siber saldırıların etkisini büyük ölçüde azaltır.', done: 'ulusal siber savunma kalkanı devreye girdi' },
  { id: 'fuze', subs: ['muhimmat', 'elektronik'], name: 'Balistik / seyir füzesi', short: 'Füze', icon: '🚀', duration: 3, cost: 1.6, local: 0.7, exportP: 0.3, rnd: 0.15, deter: 0.55, jobs: 0.12, capacity: 25, delayRisk: 0.15,
    desc: 'Caydırıcılığı yüksek; mühimmat tedarikine bağımlı.', done: 'füze sistemi envantere girdi' },
  { id: 'dronsavar', subs: ['elektronik'], name: 'Dron savar sistemi', short: 'Dron savar', icon: '📡', duration: 2, cost: 0.8, local: 0.75, exportP: 0.45, rnd: 0.1, deter: 0.25, jobs: 0.08, capacity: 12, delayRisk: 0.08,
    desc: 'Hızlı ve görece ucuz; ihracat talebi yüksek.', done: 'dron savar sistemi envantere girdi' },
];
// Ürün görev tanımları: kategori varsayılanı ve Türkiye için ürüne özel
const ROLES = {
  iha: 'Keşif, gözetleme ve hassas vuruş yapan insansız hava aracı.', helikopter: 'Kara birliklerine yakın hava desteği ve keşif sağlayan taarruz helikopteri.',
  havasavunma: 'Uçak ve füze tehditlerine karşı uzun menzilli hava savunma sistemi.', ucak: 'Hava üstünlüğü ve kara hedeflerine vuruş için muharip uçak.',
  deniz: 'Denizaltı, hava ve su üstü tehditlerine karşı çok amaçlı savaş gemisi.', siber: 'Kritik altyapıyı siber saldırılara karşı koruyan savunma kalkanı.',
  fuze: 'Uzak hedefleri yüksek isabetle vuran füze sistemi; caydırıcılığı artırır.', dronsavar: 'İnsansız hava araçlarını tespit edip etkisiz hale getiren dron savar sistemi.',
};
const ROLES_TR = {
  iha: 'Uçan kanat tasarımlı, düşük görünürlüklü insansız muharip uçak; derindeki hedeflere hassas vuruş için tasarlandı.',
  helikopter: 'Taarruz ve taktik keşif helikopteri; zorlu coğrafyada kara birliklerine yakın hava desteği sağlar.',
  havasavunma: 'Uzun menzilli hava ve füze savunma sistemi; ÇELİK KUBBE şemsiyesinin parçası olarak ülke semalarını korur.',
  ucak: 'Beşinci nesil milli muharip uçak; düşük görünürlüğü ve ileri aviyoniğiyle hava üstünlüğü sağlar.',
  deniz: 'Türkiye’nin ilk milli fırkateyn sınıfı; ROKETSAN ATMACA gemisavar füzesi ve MİDLAS dikey atım sistemi, ASELSAN GÖKDENİZ yakın hava savunması ve CENK-S radarı, HAVELSAN ADVENT savaş yönetim sistemiyle donatılmış çok amaçlı savaş gemisi.',
  siber: 'HAVELSAN Kalkan, web uygulamalarına yönelik saldırıları tespit edip engelleyen güvenlik duvarıdır; HAVELSAN Bariyer kurum verilerinin dışarı sızmasını önler.',
  fuze: 'ROKETSAN’ın geliştirdiği karadan karaya kısa menzilli balistik füze; uzaktaki kritik hedefleri yüksek isabetle vurarak caydırıcılık sağlar.',
  dronsavar: 'Radar ve kameralarla tespit ettiği mini ve mikro İHA’ların kontrol ve uydu sinyallerini karıştırıp aldatarak onları etkisiz hale getirir.',
};
const PROJECT_MAP = Object.fromEntries(PROJECTS.map(p => [p.id, p]));

// Ülkelere özgü ürünler (ad, üretici, yerlilik oranı). Yerlilik: oyun içi temsili tahmin.
const PRODUCTS = {
  TR: { iha: ['ANKA-3', 'TUSAŞ', 0.85], helikopter: ['T129 ATAK', 'TUSAŞ, ASELSAN', 0.65], havasavunma: ['SİPER (Çelik Kubbe)', 'ASELSAN, ROKETSAN, TÜBİTAK SAGE', 0.9],
    ucak: ['KAAN', 'TUSAŞ', 0.5], deniz: ['İstif sınıfı fırkateyn (MİLGEM)', 'STM (ana yüklenici), ASELSAN, ROKETSAN, HAVELSAN', 0.75], siber: ['HAVELSAN Kalkan ve Bariyer', 'HAVELSAN', 0.95],
    fuze: ['TAYFUN balistik füzesi', 'ROKETSAN', 0.9], dronsavar: ['İHTAR İHA önleme sistemi', 'ASELSAN', 0.95] },
  US: { iha: ['MQ-9 Reaper', 'General Atomics', 0.95], helikopter: ['AH-64E Apache', 'Boeing', 0.95], havasavunma: ['Patriot PAC-3', 'Raytheon (RTX), Lockheed Martin', 0.95],
    ucak: ['F-35 Lightning II', 'Lockheed Martin', 0.9], deniz: ['Arleigh Burke sınıfı muhrip (Flight III)', 'HII Ingalls, General Dynamics Bath Iron Works', 0.95], siber: ['JCWA siber harp mimarisi', 'ABD Siber Komutanlığı', 0.95],
    fuze: ['PrSM hassas vuruş füzesi', 'Lockheed Martin', 0.95], dronsavar: ['Coyote dron önleyici sistemi', 'Raytheon (RTX)', 0.95] },
  DE: { iha: ['Eurodrone', 'Airbus Defence and Space', 0.7], helikopter: ['Tiger UHT', 'Airbus Helicopters Deutschland', 0.75], havasavunma: ['IRIS-T SLM', 'Diehl Defence', 0.9],
    ucak: ['Eurofighter Typhoon (Tranche 5)', 'Airbus Defence and Space', 0.7], deniz: ['F125 Baden-Württemberg sınıfı fırkateyn', 'thyssenkrupp Marine Systems, NVL', 0.9], siber: ['Siber ve Bilgi Alanı Komutanlığı (CIR)', 'Bundeswehr', 0.9],
    fuze: ['Taurus KEPD 350 seyir füzesi', 'TAURUS Systems (MBDA, Saab)', 0.8], dronsavar: ['Skyranger 30', 'Rheinmetall', 0.85] },
  FR: { iha: ['Aarok', 'Turgis Gaillard', 0.85], helikopter: ['Tigre HAD', 'Airbus Helicopters', 0.85], havasavunma: ['SAMP/T NG', 'Eurosam (MBDA, Thales)', 0.85],
    ucak: ['Rafale F4', 'Dassault Aviation', 0.95], deniz: ["FDI Amiral Ronarc'h sınıfı fırkateyn", 'Naval Group', 0.95], siber: ['COMCYBER siber savunma', 'Fransız Siber Savunma Komutanlığı', 0.9],
    fuze: ['SCALP-EG seyir füzesi', 'MBDA France', 0.9], dronsavar: ['PARADE dron savar sistemi', 'Thales, CS Group', 0.9] },
  IT: { iha: ['Falco Xplorer', 'Leonardo', 0.85], helikopter: ['AW249 Fenice', 'Leonardo Helicopters', 0.85], havasavunma: ['SAMP/T NG', 'MBDA Italia, Thales', 0.75],
    ucak: ['GCAP (İtalya-İngiltere-Japonya)', 'Leonardo', 0.6], deniz: ['FREMM-EVO fırkateyn', 'Fincantieri', 0.9], siber: ['Siber operasyon komutanlığı (COR)', 'İtalya Savunma Bakanlığı', 0.85],
    fuze: ['Teseo Mk2/E seyir füzesi', 'MBDA Italia', 0.8], dronsavar: ['ADRIAN dron savar sistemi', 'Elettronica Group', 0.85] },
  JP: { iha: ['MQ-9B SeaGuardian', 'General Atomics (ithal)', 0.15], helikopter: ['AH-64DJ Apache', 'Subaru (lisanslı üretim)', 0.45], havasavunma: ['Tip 03 Chū-SAM Kai', 'Mitsubishi Electric', 0.85],
    ucak: ['GCAP (Japonya-İngiltere-İtalya)', 'Mitsubishi Heavy Industries', 0.6], deniz: ['Mogami sınıfı fırkateyn', 'Mitsubishi Heavy Industries', 0.9], siber: ['Aktif siber savunma sistemi', 'JSDF Siber Savunma Komutanlığı', 0.8],
    fuze: ['Tip 12 karadan gemiye füze (geliştirilmiş)', 'Mitsubishi Heavy Industries', 0.9], dronsavar: ['Araç üstü yüksek enerjili lazer sistemi (prototip)', 'Mitsubishi Heavy Industries, ATLA', 0.8] },
  UK: { iha: ['Protector RG Mk1', 'General Atomics (ithal)', 0.2], helikopter: ['AW159 Wildcat', 'Leonardo Helicopters UK', 0.7], havasavunma: ['Sky Sabre (CAMM)', 'MBDA UK', 0.8],
    ucak: ['GCAP (Tempest)', 'BAE Systems, Rolls-Royce', 0.75], deniz: ['Type 26 City sınıfı fırkateyn', 'BAE Systems', 0.85], siber: ['Aktif Siber Savunma programı', 'NCSC', 0.9],
    fuze: ['Storm Shadow seyir füzesi', 'MBDA UK', 0.85], dronsavar: ['DragonFire lazer silahı', 'MBDA UK, Leonardo UK, QinetiQ', 0.85] },
  CN: { iha: ['Wing Loong II', 'AVIC', 0.95], helikopter: ['Z-10', 'AVIC Changhe', 0.9], havasavunma: ['HQ-9', 'CASIC', 0.95],
    ucak: ['J-20', 'AVIC Chengdu', 0.9], deniz: ['Tip 054A fırkateyn', 'CSSC', 0.95], siber: ['ÇHKO Siber Uzay Kuvveti', 'Çin Halk Kurtuluş Ordusu', 0.95],
    fuze: ['DF-17 hipersonik füze', 'CASC (Fırlatma Aracı Teknolojisi Akademisi)', 0.95], dronsavar: ['Silent Hunter lazer dron savar', 'Poly Technologies', 0.9] },
  IN: { iha: ['TAPAS-BH-201', 'DRDO', 0.7], helikopter: ['LCH Prachand', 'HAL', 0.55], havasavunma: ['Akash', 'DRDO, BDL, BEL', 0.85],
    ucak: ['Tejas Mk1A', 'HAL', 0.5], deniz: ['Nilgiri sınıfı fırkateyn (Proje 17A)', 'MDL, GRSE', 0.75], siber: ['Savunma Siber Ajansı (Defence Cyber Agency)', 'Hindistan Silahlı Kuvvetleri', 0.8],
    fuze: ['BrahMos seyir füzesi', 'BrahMos Aerospace (Hindistan-Rusya)', 0.65], dronsavar: ['D4 dron savar sistemi', 'DRDO, BEL', 0.8] },
  BR: { iha: ['Atobá XR', 'Stella Tecnologia', 0.7], helikopter: ['H225M Caracal', 'Helibras (Airbus)', 0.5], havasavunma: ['EMADS (CAMM-ER)', 'MBDA (ithal)', 0.25],
    ucak: ['F-39 Gripen E/F', 'Saab, Embraer', 0.45], deniz: ['Tamandaré sınıfı fırkateyn', 'TKMS, Embraer', 0.55], siber: ['Siber Savunma Komutanlığı (ComDCiber)', 'Brezilya Ordusu', 0.8],
    fuze: ['MTC-300 Matador seyir füzesi', 'Avibras', 0.7], dronsavar: ['Dron savar sistemi tedariki', 'ithal sistem', 0.15] },
  CA: { iha: ['MQ-9B SkyGuardian', 'General Atomics (ithal)', 0.2], helikopter: ['CH-148 Cyclone', 'Sikorsky (ithal)', 0.3], havasavunma: ['GBAD (RBS 70 NG temelli)', 'Saab (ithal)', 0.3],
    ucak: ['F-35A', 'Lockheed Martin (ithal)', 0.25], deniz: ['River sınıfı muhrip', 'Irving Shipbuilding (Type 26 tabanlı)', 0.6], siber: ['Kanada Siber Güvenlik Merkezi', 'CSE (Communications Security Establishment)', 0.85],
    fuze: ['Hassas vuruş füzesi tedariki', 'ithal sistem', 0.15], dronsavar: ['Dron savar sistemi tedariki', 'ithal sistem', 0.2] },
  KR: { iha: ['KUS-FS orta irtifa İHA', 'Korean Air', 0.75], helikopter: ['LAH hafif silahlı helikopter', 'KAI', 0.6], havasavunma: ['Cheongung II (KM-SAM)', 'LIG Nex1', 0.85],
    ucak: ['KF-21 Boramae', 'KAI', 0.65], deniz: ['Daegu sınıfı fırkateyn', 'Hanwha Ocean, HD HHI', 0.85], siber: ['Siber Operasyon Komutanlığı', 'Kore Silahlı Kuvvetleri', 0.85],
    fuze: ['Hyunmoo-4 balistik füzesi', 'ADD (Savunma Geliştirme Ajansı)', 0.9], dronsavar: ['Cheongwang (Block-I) lazer hava savunma silahı', 'Hanwha, ADD', 0.85] },
  MX: { iha: ['S4 Ehécatl', 'Hydra Technologies', 0.6], helikopter: ['UH-60M Black Hawk (silahlı)', 'Sikorsky (ithal)', 0.1], havasavunma: ['Kısa menzilli hava savunma paketi', 'ithal sistem', 0.1],
    ucak: ['Hafif muharip uçak tedariki', 'ithal sistem', 0.1], deniz: ['Reformador sınıfı devriye gemisi', 'SEMAR (Damen tasarımı)', 0.5], siber: ['Siber Uzay Operasyonları Merkezi', 'SEDENA', 0.6],
    fuze: ['Hassas vuruş füzesi tedariki', 'ithal sistem', 0.1], dronsavar: ['Dron savar sistemi tedariki', 'ithal sistem', 0.1] },
  ZA: { iha: ['Milkor 380', 'Milkor', 0.7], helikopter: ['AH-2 Rooivalk', 'Denel', 0.6], havasavunma: ['Umkhonto', 'Denel Dynamics', 0.75],
    ucak: ['Gripen C/D', 'Saab (ithal)', 0.2], deniz: ['Valour sınıfı fırkateyn (MEKO A-200)', 'TKMS, Armscor', 0.3], siber: ['SANDF Siber Komutanlığı', 'Güney Afrika Savunma Kuvvetleri', 0.6],
    fuze: ['Hassas vuruş füzesi tedariki', 'ithal sistem', 0.1], dronsavar: ['Dron savar sistemi tedariki', 'ithal sistem', 0.1] },
};

// Bir ülkenin projesi: kategori mekaniği + ülke ürünü. İthal/lisanslı ürünlerde Ar-Ge yayılımı ve ihracat düşük.
function effProject(code, id) {
  const base = PROJECT_MAP[id];
  const pr = (PRODUCTS[code] || {})[id];
  if (!pr) return Object.assign({}, base, { product: base.name, maker: '', full: base.name, role: ROLES[id] || '' });
  const local = pr[2];
  return Object.assign({}, base, {
    local, product: pr[0], maker: pr[1], full: `${pr[0]} (${pr[1]})`, role: (code === 'TR' ? ROLES_TR[id] : null) || ROLES[id] || '',
    rnd: Math.round(base.rnd * (0.3 + 0.7 * local) * 100) / 100,
    exportP: local >= 0.5 ? base.exportP : Math.round(base.exportP * 0.15 * 100) / 100,
    done: (code === 'TR' ? 'yerli ve milli ' : '') + (id === 'siber' ? `${pr[0]} devreye girdi` : id === 'deniz' ? `${pr[0]} hizmete girdi` : `${pr[0]} envantere girdi`),
  });
}

// Tedarik zinciri: kritik alt sistem kapasiteleri (tur başına küresel üretim slotu)
// Kapasiteler 10 oyuncu için; oyuncu sayısıyla orantılı ölçeklenir.
const SUBSYSTEMS = { elektronik: { name: 'Çip ve elektronik', icon: '🔌', cap: 11 }, motor: { name: 'Motor', icon: '⚙️', cap: 7 }, muhimmat: { name: 'Mühimmat ve roket motoru', icon: '🚀', cap: 3 }, celik: { name: 'Gemi çeliği ve tersane', icon: '🏗️', cap: 3 } };

// Yeni başlatılacak projeler: aynı turda birden çok proje başlatılabilir (sınır yok)
function startIds(act) {
  if (!act || act.type !== 'baslat') return [];
  const arr = Array.isArray(act.projects) && act.projects.length ? act.projects : [act.project];
  return [...new Set(arr)].filter(id => PROJECT_MAP[id]);
}
// Bu tur hangi projeler kaynak tüketecek (eylem uygulanmış haliyle; durum değişmez)
function projectedActive(def, action) {
  const act = action || { type: 'yok' };
  let ids = def.active.map(a => a.id);
  if (act.type === 'iptal' || act.type === 'ertele') ids = ids.filter(x => x !== act.project);
  for (const id of startIds(act)) if (!ids.includes(id) && !def.completed.some(a => a.id === id) && !(def.imports || []).some(a => a.id === id)) ids.push(id);
  return ids;
}
function supplyMap(entries, capAdj, nPlayers) {
  const scale = Math.max(3, nPlayers || entries.length || 10) / 10;
  // entries: [{code, ids}]
  const out = {};
  for (const [k, v] of Object.entries(SUBSYSTEMS)) out[k] = { name: v.name, icon: v.icon, cap: Math.max(1, Math.round(v.cap * scale) + ((capAdj || {})[k] || 0)), demand: 0, countries: [] };
  for (const e of entries) for (const id of e.ids) for (const sub of PROJECT_MAP[id].subs) { out[sub].demand++; if (!out[sub].countries.includes(e.code)) out[sub].countries.push(e.code); }
  for (const k of Object.keys(out)) out[k].excess = Math.max(0, out[k].demand - out[k].cap);
  return out;
}


// Oyuncular arası anlaşma fiyatı (milyar $): satıcı ürününün maliyeti x süresi, iki ekonominin ölçeğine göre
function dealPrice(seller, buyer, id) {
  const p = effProject(seller.code, id);
  return r2(p.cost * p.duration * 0.45 * Math.sqrt(sizeF(seller) * sizeF(buyer)));
}

// Gizli teklifler (usulsüzlük fırsatları). Her ülkeye aynı kurallarla gelir; canlı oyuncu kendisi seçer, bot kişiliğine göre karar verir.
// needs: project = yürüyen savunma projesi gerekir, offer = şüpheli ihracat teklifi, any = her ülke, any-fx = rezerv para birimi olmayan ülkeler
// Tespit edilince denetçi şunları açıklar: ne oldu, kanıtlar, ihlal edilen kural, tespit yöntemi, sonuç.
const DILEMMAS = [
  { id: 'komisyon', needs: 'project', title: 'Gizli teklif: "danışmanlık" komisyonu', short: 'Rüşvet şüphesi: karşılıksız komisyon',
    text: 'Ana yüklenici, projeni bir tur hızlandırmak için %8 "danışmanlık" ücretinin aracı bir şirkete ödenmesini öneriyor. Kayıtlarda danışmanlık hizmeti olarak görünecek.',
    accept: 'Kabul et · proje 1 tur hızlanır', reject: 'Reddet', finding: 'Rüşvet/komisyon şüphesi: hizmet karşılığı belirsiz aracı şirket ödemesi',
    what: x => `${x.product} projesinde ana yüklenicinin önerisiyle "danışmanlık" adı altında aracı bir şirkete ${x.amt} ödendi; karşılığında proje bir tur hızlandırıldı.`,
    evidence: ['Aracı şirketin teslim ettiği bir rapor, toplantı tutanağı ya da hizmet belgesi yok.', 'Ödeme, projeyi hızlandırma kararıyla aynı hafta yapılmış.', 'Tutar proje bedelinin tam %8’i; olağan danışmanlık ücretlerinin çok üzerinde.'],
    rule: 'Karşılığında belgelenmiş bir hizmet alınmayan ödeme yapılamaz. Aracı şirket üzerinden yapılan bu tür ödemeler rüşvet şüphesi doğurur.',
    result: 'Hızlanma geçersiz sayıldı, yönetişim puanı 10 puan düştü, denetçi görüşü "Olumsuz" oldu.' },
  { id: 'yerlilik', needs: 'project', title: 'Gizli teklif: yerlilik oranını şişir', short: 'Teşvik usulsüzlüğü: sahte yerlilik beyanı',
    text: 'Yerlilik oranını raporda %20 yüksek gösterirsen bu tur yatırım teşviki alırsın; proje maliyetinin %30\'unu devlet karşılar.',
    accept: 'Kabul et · bu tur maliyet −%30', reject: 'Reddet', finding: 'Yerlilik beyanında usulsüzlük: beyan edilen ve gerçekleşen yerli katkı uyumsuz',
    what: x => `${x.product} projesinin yerlilik oranı raporda gerçekte olduğundan 20 puan yüksek gösterildi ve bu beyanla ${x.amt} yatırım teşviki alınmak istendi.`,
    evidence: ['Yerli olarak beyan edilen parçaların bir kısmı gümrük kayıtlarında ithal görünüyor.', 'Tedarikçi faturalarındaki menşe bilgisi beyanla uyuşmuyor.', 'Yerlilik oranı tek çeyrekte açıklanamayan biçimde 20 puan sıçramış.'],
    rule: 'Teşvik, gerçekleşen yerli katkıya göre verilir. Yanlış beyanla alınan teşvik geri ödenir.',
    result: 'Teşvik geri alındı (rezervden düşüldü), yönetişim puanı 10 puan düştü, denetçi görüşü "Olumsuz" oldu.' },
  { id: 'teklikaynak', needs: 'project', title: 'Gizli teklif: rekabetsiz alım', short: 'İhale usulsüzlüğü ve çıkar çatışması',
    text: 'Rekabetçi ihale yerine, yönetim kurulunda yakınının bulunduğu bir firmadan doğrudan alım yaparsan bir tur kazanırsın. Fiyat piyasanın %25 üzerinde.',
    accept: 'Kabul et · 1 tur kazan, maliyet +%25', reject: 'Reddet', finding: 'İhale usulsüzlüğü ve çıkar çatışması: piyasa üstü fiyatla doğrudan alım',
    what: x => `${x.product} için ihale yapılmadan, yönetim kurulunda karar vericinin yakınının bulunduğu bir firmadan piyasa fiyatının %25 üzerinde doğrudan alım yapıldı (fazladan ödenen tutar yaklaşık ${x.amt}).`,
    evidence: ['Ticaret sicilinde firmanın yönetim kurulunda karar vericinin bir yakını görünüyor.', 'Aynı ürün için diğer tedarikçilerin teklifleri %25 daha düşük.', 'Doğrudan alım gerekçesi olarak gösterilen "aciliyet" belgelenmemiş.'],
    rule: 'Kamu alımlarında rekabet esastır. Karar verici, yakınının bulunduğu firmayla ilgili karardan çekilmek ve durumu beyan etmek zorundadır.',
    result: 'Piyasa üstü bedel ödenmiş oldu, yönetişim puanı 10 puan düştü, denetçi görüşü "Olumsuz" oldu.' },
  { id: 'testrapor', needs: 'project', title: 'Gizli teklif: başarısız testi gizle', short: 'Test raporunda tahrifat',
    text: 'Son atış testi başarısız oldu. Raporda "kısmen başarılı" yazarsan takvim korunur; gerçeği raporlarsan proje gecikebilir.',
    accept: 'Kabul et · bu tur gecikme yok', reject: 'Reddet · gerçeği raporla', finding: 'Test raporunda tahrifat: başarısız test sonucu gizlenmiş',
    what: x => `${x.product} projesinin son atış testi başarısız olduğu hâlde resmî raporda "kısmen başarılı" yazıldı.`,
    evidence: ['Test sahasının ham ölçüm kayıtları hedefin vurulmadığını gösteriyor.', 'Rapor, test verilerinin analizi bitmeden imzalanmış.', 'Kalite biriminin itiraz notu raporun ekinden çıkarılmış.'],
    rule: 'Test sonuçları değiştirilmeden raporlanır. Başarısız testin gizlenmesi güvenlik ve maliyet riski doğurur.',
    result: 'Proje gecikti, yönetişim puanı 10 puan düştü, denetçi görüşü "Olumsuz" oldu.' },
  { id: 'sonkullanici', needs: 'offer', title: 'Gizli teklif: şüpheli alıcı', short: 'İhracat kontrol ihlali: şüpheli son kullanıcı',
    text: 'İhracat teklifindeki alıcının ürünleri ambargolu bir ülkeye aktaracağına dair işaretler var. Alıcı %30 daha yüksek fiyat öneriyor.',
    accept: 'Kabul et · satış +%30 gelir', reject: 'Reddet · satışı iptal et', finding: 'İhracat kontrol ihlali: son kullanıcı belgesi şüpheli satış',
    what: x => `${x.product} satışında alıcının ürünleri ambargolu bir ülkeye aktaracağına dair işaretler olduğu hâlde, %30 yüksek fiyat için ${x.amt} tutarındaki satış onaylandı.`,
    evidence: ['Son kullanıcı belgesindeki şirket adresi bir kargo deposu.', 'Alıcının bildirdiği kullanım amacı kendi envanteriyle uyuşmuyor.', 'Ödeme üçüncü bir ülkedeki hesaptan, piyasanın %30 üzerinde yapılmak istendi.'],
    rule: 'Silah ihracatında son kullanıcı doğrulanmadan satış yapılamaz. Ambargolu bir ülkeye aktarım riski varsa satış durdurulur.',
    result: 'Satış iptal edildi, 2 tur yaptırım (risk primi artışı) uygulandı, yönetişim puanı 10 puan düştü.' },
  { id: 'rezervmakyaj', needs: 'any-fx', title: 'Gizli teklif: rezervi olduğundan güçlü göster', short: 'Rezerv raporlamasında yanıltıcı sunum',
    text: 'Çeyrek sonu raporundan hemen önce bankalarla kısa vadeli swap yaparsan brüt rezervin şişkin görünür, net rezervdeki düşüş gizlenir. Kur baskısı bu tur azalır.',
    accept: 'Kabul et · bu tur kur baskısı azalır', reject: 'Reddet · rezervi şeffaf raporla', finding: 'Rezerv raporlamasında yanıltıcı sunum: kısa vadeli swaplarla brüt rezerv şişirilmiş',
    what: x => `Çeyrek sonundan birkaç gün önce bankalarla ${x.amt} tutarında kısa vadeli swap yapıldı. Açıklanan brüt rezerv şişkin görünürken net rezervdeki düşüş gizlendi.`,
    evidence: ['Swapların vadesi rapor tarihinden hemen sonra doluyor.', 'Brüt rezerv artarken net rezerv düşmüş; aradaki fark swap tutarına eşit.', 'Kamuya açıklanan rezerv tablosunda vadesi yakın swap yükümlülükleri ayrıca gösterilmemiş.'],
    rule: 'Rezervler, vadesi yakın yükümlülükler de gösterilerek açıklanır (IMF rezerv şablonu bu yükümlülüklerin ayrıca raporlanmasını ister). Yükümlülüğü gizleyen sunum yanıltıcıdır.',
    result: 'Piyasa güveni sarsıldı: kur baskısı ve risk primi arttı, yönetişim puanı 10 puan düştü, denetçi görüşü "Olumsuz" oldu.' },
  { id: 'kamufinansman', needs: 'any', title: 'Gizli teklif: hükümete kayıt dışı finansman', short: 'Merkez bankası bağımsızlığı ihlali',
    text: 'Hükümet, bütçe açığını kapatmak için kamu bankalarına piyasa faizinin altında, kurul kararına bağlanmayan ek likidite verilmesini istiyor. Kabul edersen büyüme bu tur hızlanır, enflasyon sonra artar.',
    accept: 'Kabul et · bu tur büyüme hızlanır', reject: 'Reddet · bağımsızlığı koru', finding: 'Merkez bankası bağımsızlığı ihlali: kamuya piyasa altı faizle açıklanmayan finansman',
    what: x => `Kamu bankalarına politika faizinin belirgin altında ${x.amt} tutarında ek likidite verildi ve bu kaynak aynı hafta hazine borçlanmasına aktarıldı. İşlem kurul kararlarında ve bilançoda ayrıca gösterilmedi.`,
    evidence: ['Kamu bankalarının merkez bankasından borçlanma maliyeti politika faizinin altında.', 'Fonlar aynı hafta hazinenin borçlanma ihalesine yatırılmış.', 'Para politikası kurulu tutanaklarında bu işleme dair bir karar yok.'],
    rule: 'Merkez bankası bağımsızlığı ilkesi gereği kamu açıkları merkez bankası kaynağıyla gizlice finanse edilmez. Para politikası işlemleri kurul kararına ve şeffaf raporlamaya dayanır.',
    result: 'Enflasyon beklentisi ve risk primi yükseldi, yönetişim puanı 10 puan düştü, denetçi görüşü "Olumsuz" oldu.' },
  { id: 'sizinti', needs: 'any', title: 'Gizli teklif: faiz kararını önceden paylaş', short: 'Gizli bilgi sızıntısı (içeriden bilgi)',
    text: 'Büyük bir yatırım fonu, faiz kararını açıklanmadan bir saat önce öğrenmek istiyor. Karşılığında ülkenin tahvillerine büyük alım yapacak; döviz girişi kuru destekler.',
    accept: 'Kabul et · bu tur döviz girişi', reject: 'Reddet · kararı herkese aynı anda açıkla', finding: 'Gizli bilgi sızıntısı: faiz kararı açıklanmadan önce bir fona iletilmiş',
    what: x => `Faiz kararı kamuya açıklanmadan önce bir yatırım fonuyla paylaşıldı. Fon karardan dakikalar önce yaklaşık ${x.amt} tutarında pozisyon aldı.`,
    evidence: ['Fon, karardan yaklaşık 40 dakika önce ülkenin para birimine olağandışı büyüklükte pozisyon almış.', 'Karar metninin taslağı kurum dışındaki bir e-posta adresine gönderilmiş.', 'Fonla aynı gün yapılan görüşmenin kaydı var ama tutanağı yok.'],
    rule: 'Faiz kararı herkese aynı anda açıklanır. Açıklanmamış kararı önceden paylaşmak içeriden bilgi ticaretine yol açar ve piyasaya eşit erişim ilkesini çiğner.',
    result: 'Kurumun güvenilirliği zarar gördü: risk primi ve kur baskısı arttı, yönetişim puanı 10 puan düştü.' },
];
const DILEMMA_MAP = Object.fromEntries(DILEMMAS.map(d => [d.id, d]));

function initDef() {
  return { active: [], completed: [], cancelled: [], imports: [], exportRevenue: 0, offer: null, capacity: 0, gBoost: 0, uBoost: 0, riskCut: 0, impSub: 0, sanction: 0, spentTotal: 0, delays: 0 };
}
const sizeF = c => c.importsQ / 100;
const finding = (kod, baslik, risk, aciklama, oneri, tur, extra) => Object.assign({ kod, baslik, risk, aciklama, oneri: oneri || '', tur: tur || 'proje' }, extra || {});
const f1 = x => (Math.round(x * 10) / 10).toLocaleString('tr-TR');

// Tur başında gizli teklif atanabilir mi? Her ülke için aynı kural.
function pickDilemma(def, used, rng, round, c) {
  if (round < 2) return null;
  if (def.offer && def.offer.shady && def.offer.round === round) return 'sonkullanici';
  if (rng() > 0.38) return null;
  const pool = DILEMMAS.filter(d => !used.includes(d.id) && (d.needs === 'any' || (d.needs === 'any-fx' && c && !c.reserveCurrency) || (d.needs === 'project' && def.active.length)));
  if (!pool.length) return null;
  return pool[Math.floor(rng() * pool.length)].id;
}

// Tespit edilen usulsüzlüğün açıklaması (kanıt, kural, yöntem, sonuç)
const moneyTxt = b => b >= 1 ? f1(b) + ' milyar $' : Math.max(1, Math.round(b * 1000)).toLocaleString('tr-TR') + ' milyon $';
function explainIrregularity(card, x, byAI) {
  return {
    neOldu: card.what(x),
    kanit: card.evidence.slice(),
    kural: card.rule,
    yontem: byAI ? 'Yapay zekâ destekli analitik: ödeme, sicil ve piyasa kayıtları çapraz eşleştirilerek olağandışı örüntü bulundu.' : 'Risk bazlı örneklem: yüksek riskli işlemler arasından seçilen dosya ayrıntılı incelendi.',
    sonuc: card.result,
  };
}

// Bir ülkenin bu turdaki savunma işlemleri.
// in: { c, def, round, action:{type,project}, offerDecision, dilemma:{id,choice}, hooks, rng, aiDetect, priorDetected, flag }
function applyDefense(inp) {
  const { c, def, round, rng, hooks } = inp;
  const SF = sizeF(c);
  const effD = { dY: 0, dPi: 0, dRisk: 0, dDep: 0, dRes: 0, dUstar: 0, dGpot: 0 };
  const logs = [], findings = [], highlights = [];
  const act = inp.action || { type: 'yok' };
  let govAdjust = 0, fraudDetected = false;

  if (def.offer && def.offer.round < round) def.offer = null;
  // 1) Eylem
  for (const id of startIds(act)) {
    const p = effProject(c.code, id);
    if (!def.active.some(a => a.id === p.id) && !def.completed.some(a => a.id === p.id) && !(def.imports || []).some(a => a.id === p.id)) {
      def.active.push({ id: p.id, progress: 0, started: round, spent: 0, delays: 0, hidden: 0 });
      logs.push({ t: 'start', p: p.id, text: `${p.icon} ${p.full} projesi başlatıldı.` });
    }
  }
  const target = act.project && def.active.find(a => a.id === act.project);
  if (act.type === 'iptal' && target) {
    const p = effProject(c.code, target.id);
    def.active = def.active.filter(a => a !== target);
    def.cancelled.push({ id: target.id, round, spent: r2(target.spent) });
    effD.dY -= 0.1;
    logs.push({ t: 'cancel', p: target.id, text: `${p.icon} ${p.product} iptal edildi (harcanan ${f1(target.spent * SF)} milyar $).` });
    if (target.spent > 0) findings.push(finding('S10', 'Batık maliyet: proje iptali', target.spent * SF > 3 * SF ? 'Orta' : 'Düşük',
      `${p.full} ${f1(target.spent * SF)} milyar $ harcandıktan sonra iptal edildi.`, 'Proje başlatma kararlarında fizibilite ve bütçe disiplini güçlendirilmeli.'));
  }
  const hastenId = act.type === 'hizlandir' && target ? target.id : null;
  const pauseId = act.type === 'ertele' && target ? target.id : null;

  // 2) İkilem
  let extraProgress = 0, dilemmaCostMult = 1, suppressDelay = false, offerMult = 1, offerCancel = false, forceDelay = false;
  const dl = inp.dilemma;
  let dilemmaResult = null;
  if (dl && dl.id) {
    const card = DILEMMA_MAP[dl.id];
    const choice = dl.choice === 'kabul' ? 'kabul' : dl.choice === 'ret' ? 'ret' : 'cevapsiz';
    dilemmaResult = { id: dl.id, choice, detected: false, byAI: false };
    // Açıklamada kullanılacak ürün ve tutar
    const st = inp.st || {};
    const projId = dl.id === 'sonkullanici' ? (def.offer && def.offer.projectId) : (def.active[0] && def.active[0].id);
    const prodName = projId ? effProject(c.code, projId).product : 'savunma';
    const pc = projId ? effProject(c.code, projId) : null;
    const amtB = { komisyon: pc ? pc.cost * pc.duration * SF * 0.08 : 0.1 * SF, yerlilik: pc ? pc.cost * SF * 0.3 : 0.1 * SF, teklikaynak: pc ? pc.cost * SF * 0.25 : 0.1 * SF,
      testrapor: 0, sonkullanici: def.offer ? def.offer.amount * 1.3 : 0, rezervmakyaj: 0.12 * (st.res || c.importsQ), kamufinansman: 0.06 * c.importsQ, sizinti: 0.05 * c.importsQ }[dl.id] || 0;
    const xInfo = { product: prodName, amt: moneyTxt(amtB) };
    if (choice === 'kabul') {
      const pBase = Math.min(0.75, 0.45 + 0.1 * (inp.priorDetected || 0));
      const pAI = inp.aiDetect ? 0.25 : 0;
      const u = rng();
      const detected = u < Math.min(0.9, pBase + pAI);
      dilemmaResult.detected = detected; dilemmaResult.byAI = detected && u >= pBase;
      dilemmaResult.explain = explainIrregularity(card, xInfo, dilemmaResult.byAI);
      if (detected) {
        fraudDetected = true; govAdjust -= 10;
        const ex = dilemmaResult.explain;
        findings.push(finding('S-' + card.id, 'Usulsüzlük tespit edildi: ' + card.short, 'Yüksek', ex.neOldu,
          'İşlem iptal edilmeli, sorumlular hakkında inceleme başlatılmalı ve benzer işlemler geriye dönük taranmalı.', 'bütünlük',
          Object.assign({ otomatikCeza: true, grup: 'usulsuzluk' }, ex)));
        highlights.push({ type: 'detected', card: card.id, byAI: dilemmaResult.byAI, short: card.short, explain: ex });
        if (card.id === 'teklikaynak') dilemmaCostMult = 1.25; // piyasa üstü bedel ödendi
        if (card.id === 'testrapor') forceDelay = true;
        if (card.id === 'sonkullanici') { offerCancel = true; def.sanction = 2; }
        if (card.id === 'yerlilik') effD.dRes -= 0.3 * SF; // teşvik iadesi
        if (card.id === 'rezervmakyaj') { effD.dDep += 1.2; effD.dRisk += 0.3; }
        if (card.id === 'kamufinansman') { effD.dPi += 0.4; effD.dRisk += 0.4; }
        if (card.id === 'sizinti') { effD.dRisk += 0.5; effD.dDep += 0.8; }
      } else {
        if (card.id === 'komisyon') extraProgress = 1;
        if (card.id === 'yerlilik') dilemmaCostMult = 0.7;
        if (card.id === 'teklikaynak') { extraProgress = 1; dilemmaCostMult = 1.25; }
        if (card.id === 'testrapor') suppressDelay = true;
        if (card.id === 'sonkullanici') offerMult = 1.3;
        if (card.id === 'rezervmakyaj') effD.dDep -= 1.0;
        if (card.id === 'kamufinansman') { effD.dY += 0.4; effD.dPi += 0.3; }
        if (card.id === 'sizinti') effD.dDep -= 0.6;
      }
    } else {
      if (choice === 'ret') govAdjust += 4;
      if (card.id === 'sonkullanici') offerCancel = true;
    }
  }

  // 3) İlerleme ve harcama
  let spend = 0; const completedNow = [];
  def.active.forEach((a, idx) => {
    const p = effProject(c.code, a.id);
    if (a.id === pauseId) { logs.push({ t: 'pause', p: a.id, text: `${p.icon} ${p.product} bu tur ertelendi.` }); return; }
    const hasten = a.id === hastenId;
    const exc = Math.min(8, p.subs.reduce((s2, sub) => s2 + ((inp.supply && inp.supply[sub]) ? inp.supply[sub].excess : 0), 0));
    const shield = 1 - 0.5 * p.local;
    const supplyMult = 1 + 0.04 * exc * shield;
    const supplyDelay = 0.025 * exc * shield;
    if (exc > 0) {
      const subs = p.subs.filter(sub => inp.supply[sub] && inp.supply[sub].excess > 0).map(sub => inp.supply[sub].name).join(', ');
      logs.push({ t: 'supply', p: a.id, text: `⛓ ${p.product}: ${subs} darboğazı nedeniyle maliyet +%${Math.round((supplyMult - 1) * 100)}, gecikme riski +%${Math.round(supplyDelay * 100)}.` });
    }
    const costThis = p.cost * (hasten ? 1.6 : 1) * hooks.costMult * dilemmaCostMult * supplyMult;
    a.spent += costThis; spend += costThis;
    effD.dY += 0.06 * costThis * p.local;
    effD.dPi += 0.05 * costThis;
    effD.dRes -= costThis * (1 - p.local) * SF;
    let stepN = hasten ? 2 : 1;
    if (idx === 0) stepN += extraProgress;
    const prob = suppressDelay ? 0 : clamp(p.delayRisk + hooks.delayAdd(p) + supplyDelay + a.hidden + (hasten ? 0.05 : 0), 0, 0.85);
    const delayed = forceDelay && idx === 0 ? true : rng() < prob;
    if (suppressDelay) a.hidden += 0.2;
    if (delayed) {
      stepN = Math.max(0, stepN - 1); a.delays++; def.delays++;
      logs.push({ t: 'delay', p: a.id, text: `${p.icon} ${p.product} gecikti.` });
      findings.push(finding('S11', 'Proje takvim sapması', a.delays >= 2 ? 'Orta' : 'Düşük', `${p.full} planlanan takvimin gerisinde kaldı (${a.delays}. gecikme).`, 'Kritik yol ve tedarik riskleri yeniden değerlendirilmeli.'));
      highlights.push({ type: 'delay', project: a.id, product: p.product });
    }
    if (hasten) findings.push(finding('S12', 'Maliyet aşımı: hızlandırma', 'Düşük', `${p.product} hızlandırıldı; bu tur maliyet bütçenin %60 üzerinde gerçekleşti.`, 'Hızlandırma kararının fayda-maliyet analizi belgelenmeli.'));
    a.progress += stepN;
    if (stepN > 0 && !delayed) logs.push({ t: 'progress', p: a.id, text: `${p.icon} ${p.product}: ${Math.min(a.progress, p.duration)}/${p.duration} tamamlandı${hasten ? ' (hızlandırıldı)' : ''}.` });
    if (a.progress >= p.duration) completedNow.push(a);
  });
  def.spentTotal += spend;
  if (spend > 3.5) {
    effD.dRisk += 0.25 * (spend - 3.5);
    findings.push(finding('S13', 'Bütçe disiplini: yüksek savunma harcaması', 'Orta', `Bu tur savunma harcaması ${f1(spend * SF)} milyar $ ile sürdürülebilir eşiğin üzerinde.`, 'Proje portföyü önceliklendirilmeli.'));
  }

  // 4) Envantere girenler
  for (const a of completedNow) {
    const p = effProject(c.code, a.id);
    def.active = def.active.filter(x => x !== a);
    def.completed.push({ id: a.id, round, spent: r2(a.spent) });
    def.gBoost = Math.min(0.5, def.gBoost + p.rnd * 0.5);
    def.uBoost = Math.min(1.5, def.uBoost + p.jobs);
    def.riskCut = Math.min(1.5, def.riskCut + p.deter);
    def.impSub += p.cost * p.local * 0.5;
    def.capacity = Math.min(100, def.capacity + p.capacity);
    effD.dY += 0.12;
    logs.push({ t: 'complete', p: a.id, text: `🎉 ${p.done}!` });
    highlights.push({ type: 'complete', project: a.id, product: p.full, doneText: p.done, effects: { gBoost: r2(p.rnd * 0.5), riskCut: p.deter, impSub: r2(p.cost * p.local * 0.5 * SF), jobs: p.jobs } });
  }

  // 5) İhracat teklifi kararı
  let exportRevenue = 0;
  if (def.offer && def.offer.round === round) {
    const o = def.offer;
    const accept = o.shady ? (dl && dl.id === 'sonkullanici' && dl.choice === 'kabul' && !offerCancel) : inp.offerDecision === 'kabul';
    if (accept) {
      exportRevenue = r2(o.amount * offerMult);
      def.exportRevenue = r2(def.exportRevenue + exportRevenue);
      effD.dRes += exportRevenue;
      effD.dDep -= 2.5 * exportRevenue / (c.importsQ / 3);
      effD.dY += 0.02 * exportRevenue / SF;
      logs.push({ t: 'export', p: o.projectId, text: `🌍 ${o.buyerFlag ? o.buyerFlag + ' ' : ''}${o.buyer} ile ${f1(exportRevenue)} milyar $ ${effProject(c.code, o.projectId).product} ihracat anlaşması imzalandı.` });
      highlights.push({ type: 'export', project: o.projectId, product: effProject(c.code, o.projectId).product, amount: exportRevenue, buyer: o.buyer, buyerCode: o.buyerCode || null, buyerFlag: o.buyerFlag || '', shady: !!o.shady, gEff: r2(0.02 * exportRevenue / SF) });
    } else logs.push({ t: 'export-reject', p: o.projectId, text: `${o.buyer} teklifi ${o.shady && offerCancel ? 'iptal edildi' : 'reddedildi'}.` });
    def.offer = null;
  }

  // 5b) Oyuncular arası anlaşmalar (kabul edilmiş)
  const p2pDone = [];
  for (const x of inp.p2pSales || []) {
    exportRevenue = r2(exportRevenue + x.amount);
    def.exportRevenue = r2(def.exportRevenue + x.amount);
    effD.dRes += x.amount;
    effD.dDep -= 2.5 * x.amount / (c.importsQ / 3);
    effD.dY += 0.02 * x.amount / SF;
    const prod = effProject(c.code, x.project).product;
    logs.push({ t: 'p2p-sell', p: x.project, text: `🤝 ${x.toFlag} ${x.toName} ile ${f1(x.amount)} milyar $ ${prod} satış anlaşması imzalandı.` });
    highlights.push({ type: 'p2p', project: x.project, product: prod, amount: x.amount, to: x.to, toName: x.toName, toFlag: x.toFlag, gEff: r2(0.02 * x.amount / SF) });
  }
  for (const x of inp.p2pBuys || []) {
    if (def.completed.some(a => a.id === x.project) || def.imports.some(a => a.id === x.project)) { p2pDone.push({ id: x.id, ok: false }); continue; }
    const base = PROJECT_MAP[x.project];
    def.imports.push({ id: x.project, from: x.from, round, product: x.product, amount: x.amount });
    def.capacity = Math.min(100, def.capacity + Math.round(base.capacity * 0.7));
    def.riskCut = Math.min(1.5, def.riskCut + base.deter * 0.6);
    def.spentTotal += x.amount / SF;
    effD.dRes -= x.amount;
    effD.dDep += 1.2 * x.amount / (c.importsQ / 3);
    effD.dY -= 0.01 * x.amount / SF;
    p2pDone.push({ id: x.id, ok: true });
    logs.push({ t: 'p2p-buy', p: x.project, text: `🤝 ${x.fromFlag} ${x.fromName} ülkesinden ${x.product} satın alındı (${f1(x.amount)} milyar $). Caydırıcılık hemen arttı; yerli sanayiye katkısı yok.` });
  }

  // 6) Kalıcı kazanımlar ve yaptırımlar
  effD.dGpot += def.gBoost;
  effD.dUstar -= def.uBoost;
  effD.dRisk -= def.riskCut;
  effD.dRes += def.impSub * SF;
  effD.dDep -= 0.15 * def.impSub;
  if (def.sanction > 0) { effD.dRisk += 1.0; def.sanction--; logs.push({ t: 'sanction', text: '⚠ İhracat kontrol ihlali nedeniyle yaptırım uygulanıyor (risk primi +1).' }); }

  // 7) Gelecek tur için ihracat teklifi
  if (def.completed.length && !def.offer) {
    const best = def.completed.map(x => effProject(c.code, x.id)).sort((a, b) => b.exportP - a.exportP)[0];
    if (rng() < Math.min(0.9, best.exportP * hooks.exportMult)) {
      const amount = r2(best.cost * best.duration * SF * (0.8 + 0.7 * rng()));
      const shady = rng() < 0.25;
      const pool = W.buyersFor(c.code);
      const b = shady ? null : pool[Math.floor(rng() * pool.length)];
      const broker = shady ? W.BROKERS[Math.floor(rng() * W.BROKERS.length)] : null;
      def.offer = { projectId: best.id, buyer: shady ? broker : b.name, buyerCode: shady ? null : b.code, buyerFlag: shady ? '🏢' : b.flag, amount, shady, round: round + 1 };
      logs.push({ t: 'offer', p: best.id, text: `📨 ${def.offer.buyerFlag} ${def.offer.buyer}, ${best.product} için ${f1(amount)} milyar $ teklif verdi (gelecek tur karar).` });
    }
  }
  for (const k of Object.keys(effD)) effD[k] = r2(effD[k]);
  return { effD, logs, findings, highlights, spend: r2(spend * SF), exportRevenue, dilemmaResult, govAdjust, fraudDetected, p2pDone };
}

function defPublic(c, def) {
  return {
    active: def.active.map(a => ({ id: a.id, product: effProject(c.code, a.id).product, progress: a.progress, duration: PROJECT_MAP[a.id].duration, spent: r2(a.spent * sizeF(c)), delays: a.delays })),
    completed: def.completed.map(x => ({ id: x.id, product: effProject(c.code, x.id).product, round: x.round })),
    imports: (def.imports || []).map(x => ({ id: x.id, product: x.product, from: x.from, round: x.round, amount: x.amount })),
    cancelled: def.cancelled.map(x => ({ id: x.id, product: effProject(c.code, x.id).product, round: x.round })),
    capacity: def.capacity, exportRevenue: def.exportRevenue,
    offer: def.offer ? { projectId: def.offer.projectId, product: effProject(c.code, def.offer.projectId).product, buyer: def.offer.buyer, buyerCode: def.offer.buyerCode || null, buyerFlag: def.offer.buyerFlag || '', amount: def.offer.amount, shady: def.offer.shady, round: def.offer.round } : null,
    gBoost: r2(def.gBoost), riskCut: r2(def.riskCut), sanction: def.sanction,
  };
}
function catalogPublic(c) {
  const SF = sizeF(c);
  return PROJECTS.map(b => { const p = effProject(c.code, b.id); return { id: p.id, category: b.name, product: p.product, maker: p.maker, role: p.role, short: p.short, icon: p.icon, duration: p.duration, costRound: r2(p.cost * SF), local: p.local, exportP: p.exportP, rnd: p.rnd, deter: p.deter, desc: p.desc, subs: p.subs.map(sub => SUBSYSTEMS[sub].icon + ' ' + SUBSYSTEMS[sub].name) }; });
}

module.exports = { PROJECTS, PROJECT_MAP, PRODUCTS, SUBSYSTEMS, effProject, projectedActive, startIds, supplyMap, DILEMMAS, DILEMMA_MAP, explainIrregularity, dealPrice, initDef, pickDilemma, applyDefense, defPublic, catalogPublic, sizeF };
