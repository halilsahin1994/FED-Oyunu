'use strict';
// Fed Oyunu - ekonomik model, ülkeler, şoklar, puanlama
// Değerler TEMSİLİDİR: oyun amaçlı sadeleştirilmiştir, güncel resmi veri değildir.

const COUNTRIES = [
  { code: 'US', name: 'ABD', flag: '🇺🇸', bank: 'Fed', weight: 0.25, target: 2, rStar: 0.8, gPot: 2.0, uStar: 4.2, pt: 0.05, phi: 0.4, riskBase: 0, importsQ: 800, energy: 0.3, em: false, safeHaven: true, reserveCurrency: true,
    start: { pi: 3.0, y: 0.5, u: 4.1, i: 4.0, rr: 0, res: 240, cred: 0.75 },
    scenario: 'Enflasyon hedefin biraz üzerinde, ekonomi güçlü. Faiz kararların tüm dünyadaki sermaye akımlarını etkiler.' },
  { code: 'DE', name: 'Almanya', flag: '🇩🇪', bank: 'Bundesbank (ECB)', weight: 0.055, target: 2, rStar: 0.3, gPot: 0.8, uStar: 3.4, pt: 0.1, phi: 0.5, riskBase: 0, importsQ: 400, energy: -1, em: false, safeHaven: true, reserveCurrency: true,
    start: { pi: 2.1, y: -1.0, u: 3.6, i: 2.25, rr: 1, res: 290, cred: 0.82 },
    scenario: 'Sanayi durgunluğu ve zayıf büyüme. Enerji maliyetleri ve ihracat talebi senin için kritik. (Gerçekte para politikası Avrupa Merkez Bankası’nca ortak belirlenir; oyunda kendi faizini sen belirliyorsun.)' },
  { code: 'FR', name: 'Fransa', flag: '🇫🇷', bank: 'Banque de France (ECB)', weight: 0.04, target: 2, rStar: 0.3, gPot: 1.0, uStar: 7.3, pt: 0.1, phi: 0.5, riskBase: 0.6, importsQ: 210, energy: -0.5, em: false, safeHaven: false, reserveCurrency: true,
    start: { pi: 1.5, y: -0.5, u: 7.5, i: 2.25, rr: 1, res: 250, cred: 0.78 },
    scenario: 'Ilımlı büyüme; kamu borcu ve bütçe açığı tartışmaları risk primini etkiliyor. (Gerçekte para politikası Avrupa Merkez Bankası’nca ortak belirlenir; oyunda kendi faizini sen belirliyorsun.)' },
  { code: 'IT', name: 'İtalya', flag: '🇮🇹', bank: "Banca d'Italia (ECB)", weight: 0.03, target: 2, rStar: 0.3, gPot: 0.6, uStar: 6.8, pt: 0.1, phi: 0.5, riskBase: 1.5, importsQ: 160, energy: -1, em: false, safeHaven: false, reserveCurrency: true,
    start: { pi: 1.8, y: -0.4, u: 6.3, i: 2.25, rr: 1, res: 230, cred: 0.72 },
    scenario: 'Yüksek kamu borcu nedeniyle risk primi hassas, büyüme düşük. Enerji fiyatlarına karşı kırılgansın. (Gerçekte para politikası Avrupa Merkez Bankası’nca ortak belirlenir; oyunda kendi faizini sen belirliyorsun.)' },
  { code: 'TR', name: 'Türkiye', flag: '🇹🇷', bank: 'TCMB', weight: 0.02, target: 5, rStar: 2.0, gPot: 3.5, uStar: 9.0, pt: 0.35, phi: 1.0, riskBase: 4, importsQ: 85, energy: -1, em: true, safeHaven: false, reserveCurrency: false,
    start: { pi: 32, y: 0.5, u: 8.6, i: 40, rr: 12, res: 150, cred: 0.35 },
    scenario: 'Yüksek enflasyonla mücadele: dezenflasyon programı sürüyor. Güven inşa etmek ve kuru dengede tutmak kritik.' },
  { code: 'JP', name: 'Japonya', flag: '🇯🇵', bank: 'BoJ', weight: 0.05, target: 2, rStar: -0.5, gPot: 0.6, uStar: 2.6, pt: 0.1, phi: 0.4, riskBase: 0, importsQ: 200, energy: -1, em: false, safeHaven: true, reserveCurrency: false,
    start: { pi: 2.8, y: 0.2, u: 2.5, i: 0.75, rr: 0.5, res: 1200, cred: 0.7 },
    scenario: 'Uzun deflasyon döneminden çıkış: faizi ne kadar ve ne hızla normalleştireceksin?' },
  { code: 'UK', name: 'Birleşik Krallık', flag: '🇬🇧', bank: 'BoE', weight: 0.04, target: 2, rStar: 0.5, gPot: 1.2, uStar: 4.5, pt: 0.15, phi: 0.5, riskBase: 0.5, importsQ: 230, energy: -0.5, em: false, safeHaven: false, reserveCurrency: false,
    start: { pi: 3.5, y: -0.3, u: 4.8, i: 4.0, rr: 0, res: 180, cred: 0.7 },
    scenario: 'Yapışkan hizmet enflasyonu ile zayıf büyüme arasında sıkıştın.' },
  { code: 'CN', name: 'Çin', flag: '🇨🇳', bank: 'PBoC', weight: 0.16, target: 3, rStar: 1.0, gPot: 4.5, uStar: 5.2, pt: 0.05, phi: 0.3, riskBase: 1, importsQ: 650, energy: -1, em: true, safeHaven: false, reserveCurrency: false,
    start: { pi: 0.2, y: -1.5, u: 5.3, i: 2.0, rr: 7, res: 3200, cred: 0.6 },
    scenario: 'Deflasyon riski ve zayıf iç talep var. Çok büyük döviz rezervlerin var.' },
  { code: 'IN', name: 'Hindistan', flag: '🇮🇳', bank: 'RBI', weight: 0.04, target: 4, rStar: 1.5, gPot: 6.5, uStar: 7.5, pt: 0.2, phi: 0.6, riskBase: 2, importsQ: 180, energy: -1, em: true, safeHaven: false, reserveCurrency: false,
    start: { pi: 4.8, y: 0.3, u: 7.8, i: 6.0, rr: 4, res: 650, cred: 0.6 },
    scenario: 'Hızlı büyüyen ekonomi. Gıda ve enerji fiyatları enflasyonu oynatıyor.' },
  { code: 'BR', name: 'Brezilya', flag: '🇧🇷', bank: 'BCB', weight: 0.025, target: 3, rStar: 4.5, gPot: 2.2, uStar: 7.5, pt: 0.2, phi: 0.8, riskBase: 3, importsQ: 70, energy: 1, em: true, safeHaven: false, reserveCurrency: false,
    start: { pi: 5.2, y: 1.0, u: 6.5, i: 14.5, rr: 20, res: 340, cred: 0.55 },
    scenario: 'Yüksek reel faiz, emtia ihracatçısı. Mali endişeler kuru baskılıyor.' },
  { code: 'CA', name: 'Kanada', flag: '🇨🇦', bank: 'BoC', weight: 0.025, target: 2, rStar: 0.7, gPot: 1.6, uStar: 6.0, pt: 0.15, phi: 0.5, riskBase: 0.3, importsQ: 140, energy: 1, em: false, safeHaven: false, reserveCurrency: false,
    start: { pi: 2.0, y: -1.0, u: 6.8, i: 2.5, rr: 0, res: 115, cred: 0.8 },
    scenario: 'Ticaret gerilimleri büyümeyi frenliyor. Enerji ihracatçısısın.' },
  { code: 'KR', name: 'Güney Kore', flag: '🇰🇷', bank: 'BoK', weight: 0.02, target: 2, rStar: 0.5, gPot: 2.0, uStar: 3.2, pt: 0.2, phi: 0.6, riskBase: 0.8, importsQ: 160, energy: -1, em: false, safeHaven: false, reserveCurrency: false,
    start: { pi: 2.2, y: -0.7, u: 3.0, i: 2.5, rr: 3.5, res: 410, cred: 0.75 },
    scenario: 'İhracata bağımlı ekonomi. Küresel talep ve kur senin için kritik.' },
  { code: 'MX', name: 'Meksika', flag: '🇲🇽', bank: 'Banxico', weight: 0.02, target: 3, rStar: 2.5, gPot: 1.8, uStar: 3.5, pt: 0.2, phi: 0.8, riskBase: 2.5, importsQ: 160, energy: 0, em: true, safeHaven: false, reserveCurrency: false,
    start: { pi: 3.9, y: -0.5, u: 2.8, i: 8.0, rr: 2, res: 240, cred: 0.6 },
    scenario: 'ABD ekonomisine sıkı bağlı. Fed kararları ve ticaret politikaları kurunu sallıyor.' },
  { code: 'ZA', name: 'Güney Afrika', flag: '🇿🇦', bank: 'SARB', weight: 0.01, target: 3, rStar: 2.5, gPot: 1.2, uStar: 31, pt: 0.25, phi: 0.9, riskBase: 3, importsQ: 30, energy: 0, em: true, safeHaven: false, reserveCurrency: false,
    start: { pi: 3.5, y: -1.0, u: 32, i: 7.0, rr: 2.5, res: 65, cred: 0.55 },
    scenario: 'Düşük büyüme ve yüksek yapısal işsizlik. Kur dalgalanmalarına açıksın.' },
];

const COUNTRY_MAP = Object.fromEntries(COUNTRIES.map(c => [c.code, c]));
const totalW = COUNTRIES.reduce((s, c) => s + c.weight, 0);
COUNTRIES.forEach(c => { c.w = c.weight / totalW; });

const PRIORITIES = {
  enflasyon: { label: 'Enflasyonla mücadele', color: '#e21b3c' },
  buyume: { label: 'Büyümeyi destekle', color: '#1368ce' },
  kur: { label: 'Kur istikrarı', color: '#d89e00' },
  finansal: { label: 'Finansal istikrar', color: '#26890c' },
};

const SHOCKS = [
  { id: 'none', title: 'Sakin çeyrek', desc: 'Önemli bir küresel gelişme beklenmiyor. Piyasalar merkez bankalarının kararlarına odaklanmış durumda.' },
  { id: 'oil', title: 'Petrol fiyatlarında sert artış', desc: 'Jeopolitik gerilim nedeniyle petrol fiyatları %40 yükseldi. Enerji ithalatçıları enflasyon ve büyüme baskısıyla, ihracatçılar gelir artışıyla karşı karşıya.' },
  { id: 'recession', title: 'Küresel talep daralması', desc: 'Dünya ticareti yavaşlıyor, sipariş endeksleri sert düştü. İhracata bağımlı ekonomiler daha çok etkilenecek.' },
  { id: 'riskoff', title: 'Küresel risk iştahında çöküş', desc: 'Yatırımcılar güvenli limanlara kaçıyor. Gelişmekte olan ülke kurları ve risk primleri baskı altında.' },
  { id: 'supply', title: 'Tedarik zinciri krizi', desc: 'Kritik limanlardaki aksaklıklar ve navlun fiyatlarındaki artış küresel maliyetleri yukarı itiyor.' },
  { id: 'tech', title: 'Yapay zekâ kaynaklı verimlilik artışı', desc: 'Teknoloji yatırımları verimliliği artırıyor: büyüme destekleniyor, maliyet baskısı hafifliyor. Teknoloji merkezleri daha çok kazanıyor.' },
  { id: 'food', title: 'Gıda fiyatlarında sıçrama', desc: 'Kuraklık ve hasat kayıpları gıda fiyatlarını yükseltti. Gıdanın sepette ağırlığı yüksek ülkeler daha çok etkilenecek.' },
  { id: 'bank', title: 'Bankacılık krizi', desc: 'Bir ülkede büyük bir bankanın batma riski panik yarattı. Kriz ülkesinde kredi daralıyor, küresel risk primleri yükseliyor.' },
];
const SHOCK_MAP = Object.fromEntries(SHOCKS.map(s => [s.id, s]));

function shockEffect(shock, c) {
  const e = { dPi: 0, dY: 0, dRisk: 0, dDep: 0 };
  if (!shock) return e;
  switch (shock.id) {
    case 'oil':
      e.dPi = 0.8 - 0.6 * c.energy;
      e.dY = 0.55 * c.energy - 0.05;
      e.dDep = -1.5 * Math.max(0, c.energy) + Math.max(0, -c.energy) * (c.em ? 1.0 : 0.3);
      break;
    case 'recession': {
      const exp = ['KR', 'CN', 'MX', 'DE'].includes(c.code) ? 1.3 : 1;
      e.dY = -1.2 * exp; e.dPi = -0.3;
      if (c.em) e.dDep = 1.0;
      break;
    }
    case 'riskoff':
      if (c.em) { e.dRisk = 2.5; e.dDep = 3; }
      else if (c.safeHaven) { e.dDep = -2; }
      else e.dDep = 0.5;
      e.dY = c.em ? -0.4 : -0.1;
      break;
    case 'supply':
      e.dPi = 1.0 * (c.energy < 0 ? 1.2 : 1); e.dY = -0.4;
      break;
    case 'tech': {
      const k = ['US', 'KR', 'CN'].includes(c.code) ? 1.5 : 1;
      e.dY = 0.5 * k; e.dPi = -0.4 * k;
      break;
    }
    case 'food':
      e.dPi = c.em ? 1.2 : 0.4;
      if (c.code === 'BR') e.dPi = 0.6;
      e.dY = c.em ? -0.2 : 0;
      break;
    case 'bank':
      if (shock.target === c.code) { e.dY = -2.5; e.dRisk = 3; e.dDep = c.reserveCurrency ? 1 : 4; e.dPi = 0.3; }
      else { e.dRisk = c.em ? 0.6 : 0.1; e.dY = -0.3; }
      break;
    default: break;
  }
  return e;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r2 = x => Math.round(x * 100) / 100;

// Seeded PRNG so that player path and benchmark use identical noise
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function gauss(rng) {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function initialState(c) {
  const s = c.start;
  const piE = s.cred * c.target + (1 - s.cred) * s.pi;
  return { pi: s.pi, y: s.y, u: s.u, i: s.i, rr: s.rr, rr0: s.rr, dep: 0, fx: 100, res: s.res, cred: s.cred, piE, g: c.gPot + 0.3 * s.y };
}

function expectations(c, st) {
  return st.cred * c.target + (1 - st.cred) * st.pi;
}

function monthsCover(c, res) { return res / (c.importsQ / 3); }

function taylor(c, st) {
  const piE = expectations(c, st);
  let i = c.rStar + piE + 0.5 * (st.pi - c.target) + 0.5 * st.y;
  return clamp(Math.round(i * 4) / 4, -0.5, 90);
}

// One quarter for one country. effE = olay etkileri, effD = savunma etkileri (ikisi de dışsal).
function step(c, st, dec, world, effE, noise, effD) {
  effE = Object.assign({ dY: 0, dPi: 0, dRisk: 0, dDep: 0 }, effE || {});
  effD = Object.assign({ dY: 0, dPi: 0, dRisk: 0, dDep: 0, dRes: 0, dUstar: 0, dGpot: 0 }, effD || {});
  // Ek para politikası araçları: ileriye dönük yönlendirme (−1 gevşek, 0 nötr, +1 sıkı),
  // tahvil alım-satımı / bilanço (−2 güçlü satış … +2 güçlü alım), kredi büyüme sınırı (−1 gevşek, 0 normal, +1 sıkı)
  const guide = clamp(Math.round(dec.guide || 0), -1, 1);
  const qe = clamp(Math.round(dec.qe || 0), -2, 2);
  const credit = clamp(Math.round(dec.credit || 0), -1, 1);
  // Sıkı yönlendirme, kurum ne kadar güvenilirse beklentileri o kadar aşağı çeker
  const piE = expectations(c, st) - 0.2 * guide * st.cred;
  const realRate = dec.i - piE;
  const rGap = realRate - c.rStar;
  const rEff = 8 * Math.tanh(rGap / 8);
  const monthsPrev = monthsCover(c, st.res);
  let riskBase = c.riskBase + 3 * Math.max(0, 0.5 - st.cred);
  if (!c.reserveCurrency) riskBase += 2.5 * Math.max(0, 3 - monthsPrev) / 3;
  // Gelişmekte olan ülkede tahvil alımı risk primini artırır; kredi gevşemesi finansal riski büyütür
  riskBase += (c.reserveCurrency ? 0 : 0.15 * Math.max(0, qe)) - 0.12 * credit * (c.em ? 1 : 0.5);
  const riskPrem = Math.max(-1, riskBase + effE.dRisk + effD.dRisk);
  const d = realRate - world.realRate - riskPrem;

  // FX intervention (positive = sell FX / support currency)
  const fxiReq = dec.fxi || 0;
  const fxi = clamp(fxiReq, -c.importsQ * 1.5, st.res * 0.9);
  const fxiMonths = fxi / (c.importsQ / 3);
  const fxiEffect = (c.reserveCurrency ? 0.5 : 2.0) * fxiMonths;

  let dep = 0.5 * (piE - world.piE) / 4 - 0.2 * c.phi * d - fxiEffect + effE.dDep + effD.dDep + noise.dep * 0.8 * c.phi
    - 0.25 * guide + qe * (c.reserveCurrency ? 0.3 : 0.7);
  dep = clamp(dep, -15, 30);

  const riskTerm = x => -0.08 * Math.max(0, x - c.riskBase);
  const rT = riskTerm(riskPrem);
  const rNoE = riskTerm(Math.max(-1, riskPrem - effE.dRisk));
  const rNoD = riskTerm(Math.max(-1, riskPrem - effD.dRisk));
  const yT = {
    atalet: 0.5 * st.y,
    politika: -0.2 * rEff - 0.06 * (dec.rr - st.rr0) - 0.05 * guide + 0.12 * qe * (c.reserveCurrency ? 1 : 0.6) - 0.18 * credit,
    kur: 0.06 * dep * (c.em ? 0.5 : 1),
    dis: 0.15 * world.yPrev,
    olay: effE.dY + (rT - rNoE),
    savunma: effD.dY + (rT - rNoD),
    gurultu: noise.y * 0.3,
  };
  yT.risk = rT - (rT - rNoE) - (rT - rNoD);
  let y = Object.values(yT).reduce((a, b) => a + b, 0);
  y = clamp(y, -12, 8);

  const piT = {
    beklenti: 0.55 * st.pi + 0.45 * piE - st.pi,
    talep: 0.25 * y,
    kur: c.pt * dep,
    olay: effE.dPi,
    savunma: effD.dPi,
    politika: -0.04 * (dec.rr - st.rr0) + 0.04 * qe - 0.06 * credit,
    gurultu: noise.pi * (0.25 + 0.01 * Math.abs(st.pi)),
  };
  let pi = st.pi + Object.values(piT).reduce((a, b) => a + b, 0);
  pi = clamp(pi, -3, 150);

  const u = clamp(0.6 * st.u + 0.4 * (c.uStar + effD.dUstar - 0.5 * y), 0.5, 45);
  const gPot = c.gPot + effD.dGpot;
  const g = clamp(gPot + 1.2 * (y - st.y) + 0.2 * y, -12, 14);
  let res = st.res - fxi + c.importsQ * (0.015 * dep - 0.01 * y + 0.01 * d) + effD.dRes + (effE.dRes || 0);
  res = Math.max(0, res);
  const fx = st.fx * (1 + dep / 100);

  // Katkı ayrıştırması (yaklaşık): büyüme 0'dan, enflasyon önceki değerden
  const gy = 1.4; // g = gPot + 1.4*y - 1.2*y_prev
  const gC = [
    { k: 'potansiyel', label: 'Potansiyel büyüme', v: c.gPot },
    { k: 'politika', label: 'Para politikası', v: gy * yT.politika },
    { k: 'olay', label: 'Küresel olaylar', v: gy * (yT.olay + yT.dis) },
    { k: 'kur', label: 'Kur etkisi', v: gy * yT.kur },
    { k: 'savunma', label: 'Savunma sanayii', v: gy * yT.savunma + effD.dGpot },
  ];
  gC.push({ k: 'diger', label: 'Atalet ve diğer', v: g - gC.reduce((a, b) => a + b.v, 0) });
  const piC = [
    { k: 'beklenti', label: 'Beklentiler ve atalet', v: piT.beklenti },
    { k: 'politika', label: 'Para politikası', v: piT.politika + 0.25 * yT.politika },
    { k: 'olay', label: 'Küresel olaylar', v: piT.olay + 0.25 * (yT.olay + yT.dis) },
    { k: 'kur', label: 'Kur geçişi', v: piT.kur + 0.25 * yT.kur },
    { k: 'savunma', label: 'Savunma sanayii', v: piT.savunma + 0.25 * yT.savunma },
  ];
  piC.push({ k: 'diger', label: 'Diğer', v: (pi - st.pi) - piC.reduce((a, b) => a + b.v, 0) });
  const rnd = arr => arr.map(x => ({ k: x.k, label: x.label, v: r2(x.v) }));

  const next = { pi: r2(pi), y: r2(y), u: r2(u), i: dec.i, rr: dec.rr, rr0: st.rr0, dep: r2(dep), fx: r2(fx), res: r2(res), cred: st.cred, piE: r2(piE), g: r2(g) };
  const meta = { realRate: r2(realRate), riskPrem: r2(riskPrem), fxiApplied: r2(fxi), fxiRequested: r2(fxiReq), fxiCapped: Math.abs(fxi - fxiReq) > 0.01, monthsCover: r2(monthsCover(c, res)),
    contrib: { g: rnd(gC), pi: rnd(piC), piStart: st.pi } };
  return { next, meta };
}

function loss(c, prev, next, dec) {
  let L = Math.pow(next.pi - c.target, 2) + 0.5 * Math.pow(next.y, 2)
    + 0.2 * Math.pow(Math.max(0, Math.abs(next.dep) - 3), 2)
    + 0.1 * Math.pow(dec.i - prev.i, 2);
  if (!c.reserveCurrency) L += 2 * Math.pow(Math.max(0, 3 - monthsCover(c, next.res)), 2);
  return L;
}

// Zorluk ayarı: yüksek enflasyonla başlayan ülkede (ör. Türkiye) istikrar puanı başlangıç koşuluna göre daha hoşgörülü ölçülür;
// böylece doğru politikayı izleyen oyuncu, kolay senaryodaki ülkelere karşı baştan geride kalmaz.
function stabilityScale(c) { return 6 + (c && c.start ? 0.45 * Math.abs(c.start.pi - c.target) : 0); }
function econScores(L, Lb, c) {
  const stability = 100 * Math.exp(-Math.sqrt(L) / stabilityScale(c));
  const bench = 50 + 50 * Math.tanh((Lb - L) / (4 + 0.25 * Lb));
  return { stability: r2(stability), benchmark: r2(bench) };
}

function updateCredibility(c, prev, next, dec, ctx) {
  const gap = Math.abs(next.pi - c.target);
  let dc = gap < 1 ? 0.05 : gap < 2.5 ? 0.025 : -Math.min(0.05, 0.006 * (gap - 2.5));
  if (next.pi > c.target && next.pi < prev.pi - 0.5) dc += Math.min(0.05, 0.01 * (prev.pi - next.pi));
  if (prev.pi - c.target > 2 && dec.i - expectations(c, prev) > 0) dc += 0.02;
  if (prev.pi - c.target > 2 && dec.i < prev.i - 0.25 && dec.i - expectations(c, prev) < 1.5) dc -= 0.03;
  if (next.dep > 8) dc -= 0.03;
  // Söylem ile eylem tutarlı mı? (ileriye dönük yönlendirme)
  const g = Math.round(dec.guide || 0), dI = dec.i - prev.i;
  if (g > 0) dc += dI < -0.25 ? -0.03 : (dI >= 0 && dec.i - expectations(c, prev) > 0 ? 0.015 : 0);
  if (g < 0) dc += dI > 0.25 ? -0.025 : (prev.pi > c.target + 2 ? -0.02 : 0.005);
  if ((dec.qe || 0) > 0 && prev.pi > c.target + 2) dc -= 0.02 * dec.qe;
  if ((dec.credit || 0) < 0 && prev.pi > c.target + 2) dc -= 0.015;
  dc -= 0.03 * (ctx.highPolicyFindings || 0);
  if (ctx.fraudDetected) dc -= 0.08;
  dc += 0.015 * ((ctx.commQuality ?? 5) - 5) / 5;
  return r2(clamp(prev.cred + dc, 0.05, 0.95));
}

module.exports = {
  COUNTRIES, COUNTRY_MAP, PRIORITIES, SHOCKS, SHOCK_MAP,
  shockEffect, initialState, expectations, monthsCover, taylor, step, loss, econScores, stabilityScale, updateCredibility,
  mulberry32, gauss, clamp, r2,
};
