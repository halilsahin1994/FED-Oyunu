'use strict';
// Bot oyuncular: boş ülkeleri yönetir. Kişiliğe ve zorluğa göre faiz, savunma, teklif ve anlaşma kararları verir.
const M = require('./model');
const D = require('./defense');

const STYLES = {
  sahin: { label: 'Şahin', adj: 0.75, prio: 'enflasyon', pref: ['havasavunma', 'fuze', 'siber', 'deniz', 'iha', 'dronsavar', 'helikopter', 'ucak'], maxActive: 1, dl: 0.12, dealOffer: 0.25, dealAccept: 0.6 },
  guvercin: { label: 'Güvercin', adj: -0.5, prio: 'buyume', pref: ['dronsavar', 'iha', 'siber', 'helikopter', 'deniz', 'havasavunma', 'fuze', 'ucak'], maxActive: 1, dl: 0.28, dealOffer: 0.3, dealAccept: 0.35 },
  dengeli: { label: 'Dengeli', adj: 0, prio: null, pref: ['iha', 'havasavunma', 'dronsavar', 'helikopter', 'fuze', 'siber', 'deniz', 'ucak'], maxActive: 1, dl: 0.22, dealOffer: 0.3, dealAccept: 0.55 },
  ihracatci: { label: 'İhracatçı', adj: 0, prio: null, pref: ['iha', 'dronsavar', 'helikopter', 'fuze', 'ucak', 'deniz', 'havasavunma', 'siber'], maxActive: 3, dl: 0.38, dealOffer: 0.65, dealAccept: 0.3 },
  riskci: { label: 'Riskçi', adj: 0.25, prio: null, pref: ['ucak', 'fuze', 'iha', 'havasavunma', 'helikopter', 'deniz', 'dronsavar', 'siber'], maxActive: 3, dl: 0.6, dealOffer: 0.4, dealAccept: 0.6 },
};
const STYLE_ORDER = ['dengeli', 'sahin', 'ihracatci', 'guvercin', 'riskci'];
const NAMES = ['Atlas', 'Kartal', 'Poyraz', 'Toros', 'Doruk', 'Ayaz', 'Bora', 'Tuna', 'Alpin', 'Yıldız', 'Ece', 'Mavi'];
const NOISE = { kolay: 1.6, orta: 0.8, zor: 0.25 };

function pick(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }
function gauss(rng) { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

// in: { c, st, def, round, totalRounds, style, difficulty, rng, dilemmaId, dealsIn:[{id, from, project}], others:[{code, human, inv:[], imp:[]}], pendingOut:[{to, project}] }
function decide(inp) {
  const { c, st, def, round, totalRounds, rng } = inp;
  const S = STYLES[inp.style] || STYLES.dengeli;
  const noise = NOISE[inp.difficulty] != null ? NOISE[inp.difficulty] : NOISE.orta;
  const t = M.taylor(c, st);
  let i = 0.4 * st.i + 0.6 * (t + S.adj) + noise * gauss(rng) * (inp.style === 'riskci' ? 1.4 : 1);
  i = Math.max(-1, Math.min(100, Math.round(i * 4) / 4));
  const months = c.reserveCurrency ? 99 : M.monthsCover(c, st.res);
  let fxDir = 'yok', fxLevel = 0;
  if (!c.reserveCurrency && st.dep > 4 && months > 5) { fxDir = 'sat'; fxLevel = 5; }
  // Ek araçlar: söylem kararın yönüyle tutarlı; bilanço ve kredi politikası enflasyon/büyüme görünümüne göre
  const piGap = st.pi - c.target;
  const guide = i > st.i + 0.25 ? 1 : i < st.i - 0.25 ? -1 : (piGap > 2 ? 1 : 0);
  const qe = piGap > 3 && inp.style !== 'guvercin' ? -1 : (st.y < -1.5 && piGap < 1 ? 1 : 0);
  const credit = piGap > 3 ? 1 : (st.y < -2 && piGap < 1 ? -1 : 0);
  let priority = S.prio;
  if (!priority) priority = st.pi - c.target > 2 ? 'enflasyon' : st.g < 1 ? 'buyume' : st.dep > 3 ? 'kur' : 'enflasyon';

  // Savunma
  let defAct = { type: 'yok' };
  const left = totalRounds - round + 1;
  if (def) {
    const busy = id => def.active.some(a => a.id === id) || def.completed.some(a => a.id === id) || (def.imports || []).some(a => a.id === id);
    if (def.active.length < S.maxActive && left >= 2) {
      const cand = S.pref.filter(id => !busy(id) && D.PROJECT_MAP[id].duration <= left);
      if (cand.length && rng() < (inp.difficulty === 'kolay' ? 0.6 : 0.85)) defAct = { type: 'baslat', project: cand[0] };
    } else if (def.active.length && rng() < (S.maxActive > 1 ? 0.22 : 0.1)) {
      const a = def.active.slice().sort((x, y) => (D.PROJECT_MAP[x.id].duration - x.progress) - (D.PROJECT_MAP[y.id].duration - y.progress))[0];
      if (D.PROJECT_MAP[a.id].duration - a.progress >= 2) defAct = { type: 'hizlandir', project: a.id };
    }
  }
  const offer = def && def.offer && def.offer.round === round && !def.offer.shady ? 'kabul' : null;
  const dilemma = inp.dilemmaId ? (rng() < S.dl ? 'kabul' : 'ret') : null;

  // Oyuncular arası anlaşma: teklif
  let deal = null;
  if (def && round < totalRounds && def.completed.length && rng() < S.dealOffer) {
    const own = def.completed.map(x => D.effProject(c.code, x.id)).filter(p => p.exportP >= 0.1);
    const opts = [];
    for (const p of own) for (const o of inp.others || []) {
      if (o.inv.includes(p.id) || o.imp.includes(p.id)) continue;
      if ((inp.pendingOut || []).some(x => x.to === o.code && x.project === p.id)) continue;
      opts.push({ to: o.code, project: p.id, w: o.human ? 2 : 1 });
    }
    if (opts.length) {
      const tot = opts.reduce((s, x) => s + x.w, 0); let u = rng() * tot;
      for (const x of opts) { u -= x.w; if (u <= 0) { deal = { to: x.to, project: x.project }; break; } }
      if (!deal) deal = { to: opts[0].to, project: opts[0].project };
    }
  }
  // Gelen anlaşmalara yanıt
  const dealReplies = {};
  for (const d of inp.dealsIn || []) {
    let p = S.dealAccept;
    if (d.project === 'havasavunma' && inp.style === 'sahin') p += 0.15;
    if (months < 3) p -= 0.35;
    if (def && def.capacity >= 50) p -= 0.25;
    dealReplies[d.id] = rng() < p ? 'kabul' : 'ret';
  }

  // Gerekçe (şablon)
  const gap = st.pi - c.target;
  const dI = i - st.i;
  const a = Math.abs(dI) < 0.01 ? 'faizi sabit tuttuk' : dI > 0 ? `faizi ${Math.round(dI * 100)} baz puan artırdık` : `faizi ${Math.round(-dI * 100)} baz puan indirdik`;
  const why = gap > 2 ? pick(['Enflasyon hedefin belirgin üzerinde olduğu için', 'Beklentileri çıpalamak ve enflasyonu düşürmek için', 'Fiyat istikrarını önceliklendirerek'], rng)
    : st.g < 1 ? pick(['Büyümenin zayıfladığı bir dönemde talebi desteklemek için', 'Durgunluk riskine karşı', 'İstihdamı korumak amacıyla'], rng)
      : pick(['Enflasyon hedefe yakın seyrederken dengeyi korumak için', 'Kur ve büyüme dengesini gözeterek', 'Mevcut koşullarda istikrarı sürdürmek için'], rng);
  const dTxt = defAct.type === 'baslat' ? ` Ayrıca ${D.effProject(c.code, defAct.project).product} projesini başlattık.` : defAct.type === 'hizlandir' ? ` ${D.effProject(c.code, defAct.project).product} projesini hızlandırdık.` : '';
  const gerekce = `${why} ${a}.${dTxt}`;

  return { i, rr: st.rr, fxDir, fxLevel, guide, qe, credit, priority, gerekce, def: def ? defAct : null, offer, dilemma, deal, dealReplies };
}

module.exports = { STYLES, STYLE_ORDER, NAMES, decide };
