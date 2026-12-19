'use strict';
// Dünya haritası: ülke durum kartları, anlaşma okları, uçan ürün ikonları, damgalar ve tur yayını oynatıcı.
// Harita verisi: Natural Earth (kamu malı), public/harita.json içinde, internet gerektirmez.
(function (g) {
  const { h, s, clear, fmt } = FO;
  let DATA = null, loading = null;
  function load() {
    if (DATA) return Promise.resolve(DATA);
    if (!loading) loading = fetch('/harita.json').then(r => r.json()).then(j => (DATA = j));
    return loading;
  }

  // ---------- Ürün ikonları (64x64; üstten görünüşler kuzeye bakar, yandan görünüşler sağa) ----------
  const ICONS = {
    iha: { top: true, d: 'M32 3C35 3 36.5 6 36.5 10L36.5 22L61 27L61 31L36.5 31L35.5 48L42 55L41 58L33 54L32 57L31 54L23 58L22 55L28.5 48L27.5 31L3 31L3 27L27.5 22L27.5 10C27.5 6 29 3 32 3Z' },
    ucak: { top: true, d: 'M32 2C34 6 35.5 12 35.5 18L35.5 24L59 40L59 45.5L35.5 38.5L35.5 50L43 56L43 60.5L33.2 57.5L32 61L30.8 57.5L21 60.5L21 56L28.5 50L28.5 38.5L5 45.5L5 40L28.5 24L28.5 18C28.5 12 30 6 32 2Z' },
    helikopter: { top: false, d: 'M6 13L58 13L58 16L6 16ZM30.5 16L33.5 16L33.5 22L30.5 22ZM18 22C26 20 40 21 46 26C50.5 29 50.5 35 44 37.5L22 37.5C16 37.5 13.5 33.5 13.5 30C13.5 26 15 23 18 22ZM16 27.5L2 25.5L2 29L16 32.5ZM1.5 20.5L5 20.5L6.5 30L1.5 30ZM17 41L47 41L47 43.5L17 43.5ZM22 37L24.5 37L24.5 41.5L22 41.5ZM39.5 37L42 37L42 41.5L39.5 41.5Z' },
    havasavunma: { top: false, d: 'M3 41L59 41L59 47.5L3 47.5ZM45 29L55.5 29L60.5 37.5L60.5 41.5L45 41.5ZM5.5 35L33 14.5L39.5 23L12 43.5ZM9.5 50.5A4.5 4.5 0 1 0 18.5 50.5A4.5 4.5 0 1 0 9.5 50.5ZM21.5 50.5A4.5 4.5 0 1 0 30.5 50.5A4.5 4.5 0 1 0 21.5 50.5ZM45.5 50.5A4.5 4.5 0 1 0 54.5 50.5A4.5 4.5 0 1 0 45.5 50.5Z' },
    deniz: { top: false, d: 'M1 39L63 39L56.5 50L7.5 50ZM15.5 30L42 30L44.5 39.5L13.5 39.5ZM29.5 21.5L40.5 21.5L40.5 30.5L29.5 30.5ZM34 7L36 7L36 22L34 22ZM28.5 11L41.5 11L41.5 13.5L28.5 13.5ZM47 35.5L61 33L61 35.5L47.5 38Z' },
    fuze: { top: true, d: 'M32 2C35 6 36 10 36 14L36 47L43 55.5L43 60L36 56L35 62L29 62L28 56L21 60L21 55.5L28 47L28 14C28 10 29 6 32 2ZM28 27L21.5 35L21.5 38.5L28 35ZM36 27L42.5 35L42.5 38.5L36 35Z' },
    dronsavar: { top: false, d: 'M3 42L61 42L61 48L3 48ZM30.5 20L33.5 20L33.5 42L30.5 42ZM18 8L46 8L46 19L18 19ZM21 10L43 10L43 17L21 17ZM40 25L56 20L56 27L40 29.5ZM9.5 51A4.5 4.5 0 1 0 18.5 51A4.5 4.5 0 1 0 9.5 51ZM45.5 51A4.5 4.5 0 1 0 54.5 51A4.5 4.5 0 1 0 45.5 51Z', evenodd: true },
    siber: { top: false, evenodd: true, d: 'M32 3L57 11.5L57 30C57 44.5 46.5 54.5 32 61C17.5 54.5 7 44.5 7 30L7 11.5ZM32 20A6.5 6.5 0 1 0 32.01 20ZM28.5 29.5L35.5 29.5L37 43L27 43Z' },
  };
  function iconSvg(id, size, fill) {
    const ic = ICONS[id] || ICONS.iha;
    return s('svg', { viewBox: '0 0 64 64', width: size || 18, height: size || 18, class: 'picon' }, s('path', { d: ic.d, fill: fill || 'currentColor', 'fill-rule': ic.evenodd ? 'evenodd' : null }));
  }
  function iconG(id, x, y, size, angle, flip, cls) {
    const ic = ICONS[id] || ICONS.iha; const k = size / 64;
    const gr = s('g', { class: 'ficon ' + (cls || ''), transform: `translate(${x} ${y}) rotate(${ic.top ? angle || 0 : 0}) scale(${flip && !ic.top ? -k : k} ${k}) translate(-32 -32)` });
    gr.appendChild(s('path', { d: ic.d, 'fill-rule': ic.evenodd ? 'evenodd' : null }));
    return gr;
  }

  // ---------- Durum: altın bölge, yüksek enflasyon, durgunluk, dengede ----------
  const STATUS = {
    altin: { label: 'Altın bölge', icon: '★', color: '#f5b83d' },
    enf: { label: 'Enflasyon yüksek', icon: '▲', color: '#ff6b6b' },
    durg: { label: 'Durgunluk', icon: '▼', color: '#6aa8ff' },
    denge: { label: 'Dengede', icon: '●', color: '#3fbf8f' },
  };
  function statusOf(pi, target, gr) {
    if (Math.abs(pi - target) <= 1 && gr >= 1) return 'altin';
    if (pi - target > 3) return 'enf';
    if (gr < 0.5) return 'durg';
    return 'denge';
  }

  // ---------- Animasyon yardımcıları ----------
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function tween(ms, fn) {
    return new Promise(res => {
      const t0 = performance.now();
      const step = t => { const k = Math.min(1, (t - t0) / ms); fn(k); if (k < 1) requestAnimationFrame(step); else res(); };
      requestAnimationFrame(step);
    });
  }
  const ease = k => 1 - Math.pow(1 - k, 3);

  // ---------- Harita nesnesi ----------
  async function create(box, opts) {
    opts = opts || {};
    const M = await load();
    const [vx, vy, vw, vh] = M.viewBox.split(' ').map(Number);
    const svg = s('svg', { viewBox: M.viewBox, class: 'wmap ' + (opts.mini ? 'mini' : 'full'), preserveAspectRatio: 'xMidYMid meet' });
    const defs = s('defs');
    defs.innerHTML = '<filter id="wglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
      '<radialGradient id="wocean" cx="50%" cy="45%" r="75%"><stop offset="0%" stop-color="#10204a"/><stop offset="100%" stop-color="#070f26"/></radialGradient>';
    svg.appendChild(defs);
    svg.appendChild(s('rect', { x: vx, y: vy, width: vw, height: vh, fill: 'url(#wocean)' }));
    svg.appendChild(s('path', { d: M.grat, class: 'grat' }));
    svg.appendChild(s('path', { d: M.land, class: 'land' }));
    const gBuy = s('g'), gZone = s('g'), gReg = s('g'), gFx = s('g'), gCards = s('g'), gOv = s('g');
    const buyEl = {}, regEl = {};
    for (const [code, b] of Object.entries(M.buyers)) if (b.d) { buyEl[code] = s('path', { d: b.d, class: 'buyer' }); gBuy.appendChild(buyEl[code]); }
    for (const [code, d] of Object.entries(M.regions)) { regEl[code] = s('path', { d, class: 'reg auto' }); gReg.appendChild(regEl[code]); }
    svg.append(gBuy, gZone, gReg, s('path', { d: M.borders, class: 'bord' }), gFx, gCards, gOv);
    clear(box).appendChild(svg);

    const anchor = code => { if (String(code).startsWith('zone:')) { const Z = M.zones[code.slice(5)]; return Z ? { x: Z.at[0], y: Z.at[1] } : { x: vx + vw / 2, y: vy + vh / 2 }; } const a = M.anchors[code]; return a ? { x: a[0], y: a[1] } : (M.buyers[code] ? { x: M.buyers[code].at[0], y: M.buyers[code].at[1] } : { x: vx + vw / 2, y: vy + vh / 2 }); };
    let players = [], mode = opts.mode || 'results';

    // Bölge boyama ve kartlar
    function update(list, md) {
      players = list || players; mode = md || mode;
      const byCode = Object.fromEntries(players.map(p => [p.code, p]));
      for (const [code, el] of Object.entries(regEl)) {
        const p = byCode[code];
        let cls = 'reg ';
        if (!p) cls += 'auto';
        else if (mode === 'results' || mode === 'final') cls += 'st-' + statusOf(p.pi, p.target, p.g);
        else cls += 'pl' + (p.locked ? ' locked' : '') + (p.me ? ' me' : '');
        if (p && p.me) cls += ' me';
        el.setAttribute('class', cls);
      }
      clear(gCards);
      if (opts.mini) { for (const p of players) { const a = anchor(p.code); gCards.appendChild(s('text', { x: a.x, y: a.y + 18, class: 'mflag', 'text-anchor': 'middle' }, p.flag)); } return; }
      const big = players.length <= 6 ? 1.18 : 1;
      const W = 290 * big, H = (mode === 'results' || mode === 'final' ? 96 : 64) * big;
      // Kart konumları: önce önerilen yer, sonra çakışanları dikeyde birbirinden uzaklaştır
      const rects = players.map(p => { const a = anchor(p.code); const c = M.cards[p.code] || [a.x, a.y - 120]; return { p, x: Math.max(vx + 6, Math.min(vx + vw - W - 6, c[0] - W / 2)), y: c[1] - H / 2 }; });
      for (let it = 0; it < 40; it++) {
        let moved = false;
        for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
          const A = rects[i], Bq = rects[j];
          if (A.x < Bq.x + W + 8 && Bq.x < A.x + W + 8 && A.y < Bq.y + H + 8 && Bq.y < A.y + H + 8) {
            const ov = Math.min(A.y + H + 8 - Bq.y, Bq.y + H + 8 - A.y) / 2 + 1;
            if (A.y <= Bq.y) { A.y -= ov; Bq.y += ov; } else { A.y += ov; Bq.y -= ov; }
            moved = true;
          }
        }
        for (const r of rects) r.y = Math.max(vy + 6, Math.min(vy + vh - H - 6, r.y));
        if (!moved) break;
      }
      for (const r of rects) drawCard(r.p, big, r.x, r.y, W, H);
    }
    function drawCard(p, k, x, y, W, H) {
      const a = anchor(p.code);
      const gr = s('g', { class: 'card' + (p.me ? ' me' : ''), 'data-code': p.code });
      const cx = Math.max(x, Math.min(x + W, a.x)), cy = Math.max(y, Math.min(y + H, a.y));
      gr.appendChild(s('line', { x1: cx, y1: cy, x2: a.x, y2: a.y, class: 'lead' }));
      gr.appendChild(s('circle', { cx: a.x, cy: a.y, r: 6, class: 'dot' }));
      const st = statusOf(p.pi, p.target, p.g); const S = STATUS[st];
      const res = mode === 'results' || mode === 'final';
      gr.appendChild(s('rect', { x, y, width: W, height: H, rx: 14, class: 'cbg', stroke: res ? S.color : p.locked ? '#5ee0a0' : '#3a5590' }));
      if (res) gr.appendChild(s('rect', { x, y, width: 8 * k, height: H, rx: 4, fill: S.color }));
      const fs = v => v * k;
      gr.appendChild(s('text', { x: x + fs(16), y: y + fs(30), class: 'cfl', 'font-size': fs(27) }, p.flag));
      gr.appendChild(s('text', { x: x + fs(52), y: y + fs(28), class: 'cnm', 'font-size': fs(21) }, (p.bot ? '🤖 ' : '') + p.country));
      if (res) {
        gr.appendChild(s('text', { x: x + W - fs(12), y: y + fs(29), class: 'ctot', 'text-anchor': 'end', 'font-size': fs(25) }, String(p.total)));
        const gd = p.prevG != null ? p.g - p.prevG : 0, pd = p.prevPi != null ? p.pi - p.prevPi : 0;
        const ar = d => (d > 0.05 ? '▲' : d < -0.05 ? '▼' : '•');
        gr.appendChild(s('text', { x: x + fs(16), y: y + fs(56), class: 'cln', 'font-size': fs(17) }, `Enf %${fmt(p.pi)} ${ar(pd)}  (h ${fmt(p.target, 0)})   Büy %${fmt(p.g)} ${ar(gd)}`));
        gr.appendChild(s('text', { x: x + fs(16), y: y + fs(84), class: 'cst', fill: S.color, 'font-size': fs(16) }, S.icon + ' ' + S.label + (p.last != null ? '   +' + p.last : '')));
        const icons = (p.inv || []).concat((p.imp || []).map(x => x + '*')).slice(0, 6);
        icons.forEach((id, j) => { const imp = id.endsWith('*'); gr.appendChild(iconG(id.replace('*', ''), x + W - fs(18) - j * fs(26), y + fs(78), fs(22), 0, false, imp ? 'imp' : 'own')); });
      } else {
        const sub = mode === 'lobby' ? (p.name || '') : p.locked ? '🔒 Kararını verdi' : '⏳ Düşünüyor…';
        gr.appendChild(s('text', { x: x + fs(52), y: y + fs(52), class: 'cln', 'font-size': fs(16) }, sub));
      }
      gCards.appendChild(gr);
    }

    // ---------- Efektler ----------
    function pulse(code, color, times) {
      const a = anchor(code);
      return (async () => {
        for (let t = 0; t < (times || 2); t++) {
          const c = s('circle', { cx: a.x, cy: a.y, r: 10, fill: 'none', stroke: color || '#fff', 'stroke-width': 6, class: 'pulse' });
          gFx.appendChild(c);
          tween(1100, k => { c.setAttribute('r', 10 + 130 * ease(k)); c.setAttribute('opacity', 1 - k); }).then(() => c.remove());
          await sleep(380);
        }
      })();
    }
    function glow(code, cls, ms) {
      const el = regEl[code] || buyEl[code]; if (!el) return;
      el.classList.add(cls); setTimeout(() => el.classList.remove(cls), ms || 2600);
    }
    function stamp(code, emoji, label, opt) {
      const a = anchor(code); opt = opt || {};
      const gr = s('g', { class: 'stamp' });
      const t = s('text', { x: 0, y: 0, 'text-anchor': 'middle', 'font-size': opt.size || 64 }, emoji);
      gr.appendChild(t);
      if (label) gr.appendChild(s('text', { x: 0, y: 34, 'text-anchor': 'middle', class: 'slbl', 'font-size': 22 }, label));
      gOv.appendChild(gr);
      const ox = opt.dx || 0, oy = (opt.dy != null ? opt.dy : -40);
      tween(500, k => { const sc = 0.2 + 0.95 * ease(k) + (k > 0.8 ? -0.15 * (k - 0.8) / 0.2 : 0); gr.setAttribute('transform', `translate(${a.x + ox} ${a.y + oy}) scale(${sc})`); });
      setTimeout(() => tween(500, k => gr.setAttribute('opacity', 1 - k)).then(() => gr.remove()), opt.ms || 2600);
    }
    function floatText(code, text, color, opt) {
      const a = typeof code === 'string' ? anchor(code) : code; opt = opt || {};
      const t = s('text', { x: a.x + (opt.dx || 0), y: a.y, 'text-anchor': 'middle', class: 'flt', fill: color || '#fff', 'font-size': opt.size || 30 }, text);
      gOv.appendChild(t);
      tween(opt.ms || 2400, k => { t.setAttribute('y', a.y - 20 - 70 * ease(k) + (opt.dy || 0)); t.setAttribute('opacity', k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3); }).then(() => t.remove());
    }
    function iconPop(code, project, opt) {
      const a = anchor(code); opt = opt || {};
      const gr = iconG(project, 0, 0, 1, 0, false, 'popicon');
      const wrap = s('g'); wrap.appendChild(gr); gOv.appendChild(wrap);
      const size = opt.size || 120;
      tween(650, k => { const sc = size * (0.2 + 0.9 * ease(k) - (k > 0.85 ? 0.1 * (k - 0.85) / 0.15 : 0)); wrap.setAttribute('transform', `translate(${a.x} ${a.y - 70}) scale(${sc / 64})`); gr.setAttribute('transform', 'translate(-32 -32)'); });
      setTimeout(() => tween(600, k => wrap.setAttribute('opacity', 1 - k)).then(() => wrap.remove()), opt.ms || 3200);
    }
    function arc(from, to, opt) {
      opt = opt || {};
      const A = anchor(from), Bp = anchor(to);
      const dx = Bp.x - A.x, dy = Bp.y - A.y, dist = Math.hypot(dx, dy) || 1;
      const mx = (A.x + Bp.x) / 2, my = (A.y + Bp.y) / 2;
      const nx = -dy / dist, ny = dx / dist; const side = ny < 0 ? 1 : -1; // tepeyi kuzeye doğru büküyoruz
      const cxp = mx + nx * side * dist * 0.32, cyp = my + ny * side * dist * 0.32;
      const path = s('path', { d: `M${A.x} ${A.y} Q${cxp} ${cyp} ${Bp.x} ${Bp.y}`, class: 'arc ' + (opt.cls || 'gold') });
      gFx.appendChild(path);
      const L = path.getTotalLength();
      path.style.strokeDasharray = L; path.style.strokeDashoffset = L;
      const ic = s('g'); gOv.appendChild(ic);
      const icon = iconG(opt.icon || 'iha', 0, 0, 64, 0, false, 'fly ' + (opt.cls || 'gold'));
      ic.appendChild(icon);
      const dur = opt.ms || 2000;
      const flip = dx < 0;
      return tween(dur, k => {
        const e = ease(k); path.style.strokeDashoffset = L * (1 - e);
        const p = path.getPointAtLength(L * e), p2 = path.getPointAtLength(Math.min(L, L * e + 2));
        const ang = Math.atan2(p2.y - p.y, p2.x - p.x) * 180 / Math.PI + 90;
        const k2 = (opt.size || 70) / 64;
        icon.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${ICONS[opt.icon] && ICONS[opt.icon].top ? ang : 0}) scale(${flip && !(ICONS[opt.icon] || {}).top ? -k2 : k2} ${k2}) translate(-32 -32)`);
      }).then(() => {
        burst(Bp, opt.cls === 'cyan' ? '#5ee0f0' : '#f5b83d');
        setTimeout(() => { tween(700, k => { path.setAttribute('opacity', 1 - k); ic.setAttribute('opacity', 1 - k); }).then(() => { path.remove(); ic.remove(); }); }, opt.hold || 1400);
      });
    }
    function burst(p, color, rad, n) {
      rad = rad || 60; n = n || 10;
      for (let i = 0; i < n; i++) {
        const ang = i / n * Math.PI * 2;
        const c = s('circle', { cx: p.x, cy: p.y, r: rad > 40 ? 6 : 4, fill: color });
        gFx.appendChild(c);
        tween(700, k => { c.setAttribute('cx', p.x + Math.cos(ang) * rad * ease(k)); c.setAttribute('cy', p.y + Math.sin(ang) * rad * ease(k)); c.setAttribute('opacity', 1 - k); }).then(() => c.remove());
      }
    }
    // Savaş / ticaret yolu bölgeleri (süren durumlar haritada kalıcı görünür)
    const zones = {}; let zoneTimer = null;
    function drawZone(z) {
      const Z = M.zones[z]; const gr = s('g', { class: 'zone z-' + z });
      if (z === 'ukrayna') {
        gr.append(s('path', { d: Z.paths[0], class: 'zru' }), s('path', { d: Z.paths[1], class: 'zua' }), s('path', { d: Z.front, class: 'front' }),
          s('text', { x: Z.label[0], y: Z.label[1], class: 'zlbl', 'text-anchor': 'middle' }, '⚔️ Savaş bölgesi'));
      } else if (z === 'kizildeniz') {
        gr.append(s('path', { d: Z.route, class: 'reroute' }), s('path', { d: Z.blocked, class: 'blocked' }), iconG('deniz', Z.at[0], Z.at[1], 46, 0, false, 'zship'),
          s('text', { x: Z.at[0] + 26, y: Z.at[1] - 16, class: 'zx' }, '✖'));
      }
      gZone.appendChild(gr); return gr;
    }
    function boom() {
      const Z = M.zones.ukrayna; const p = Z.pts[Math.floor(Math.random() * Z.pts.length)];
      const q = { x: p[0] + (Math.random() - 0.5) * 14, y: p[1] + (Math.random() - 0.5) * 8 };
      burst(q, '#ff8a3c', 22, 8);
      const t = s('text', { x: q.x, y: q.y + 8, 'text-anchor': 'middle', 'font-size': 24 }, '💥'); gOv.appendChild(t);
      tween(900, k => t.setAttribute('opacity', 1 - k)).then(() => t.remove());
    }
    function setZones(list) {
      const want = new Set((list || []).filter(z => M.zones && M.zones[z]));
      for (const z of Object.keys(zones)) if (!want.has(z)) { zones[z].remove(); delete zones[z]; }
      for (const z of want) if (!zones[z]) zones[z] = drawZone(z);
      if (want.has('ukrayna') && !zoneTimer) zoneTimer = setInterval(() => { if (!svg.isConnected) { clearInterval(zoneTimer); zoneTimer = null; return; } if (zones.ukrayna && !document.hidden) boom(); }, 1300);
      if (!want.has('ukrayna') && zoneTimer) { clearInterval(zoneTimer); zoneTimer = null; }
    }
    function flash(color) {
      const r = s('rect', { x: vx, y: vy, width: vw, height: vh, fill: color || '#fff', opacity: 0 });
      gFx.appendChild(r);
      tween(900, k => r.setAttribute('opacity', 0.22 * Math.sin(Math.PI * k))).then(() => r.remove());
    }
    function shake() { svg.classList.remove('shake'); void svg.getBoundingClientRect(); svg.classList.add('shake'); setTimeout(() => svg.classList.remove('shake'), 700); }
    function buyerOn(code, on) { if (buyEl[code]) buyEl[code].classList.toggle('on', !!on); }

    return { svg, update, anchor, pulse, glow, stamp, floatText, iconPop, arc, burst, flash, shake, buyerOn, setZones, boom, get players() { return players; } };
  }

  // ---------- Tur yayını oynatıcı ----------
  // beats: sunucunun ürettiği anlar. opts: { voice, onBeat(b, i), token:{stop} }
  async function playBeats(map, beats, opts) {
    opts = opts || {}; const tok = opts.token || {};
    for (let i = 0; i < beats.length; i++) {
      if (tok.stop) return;
      const b = beats[i];
      if (opts.onBeat) opts.onBeat(b, i);
      let spoken = Promise.resolve();
      if (opts.voice && b.v && g.SES) spoken = new Promise(res => { g.SES.say(b.v, { onend: res, tr: !!b.tr, alarm: b.k === 'denetim' }); setTimeout(res, (b.dur + 8) * 1000); });
      try { animate(map, b); } catch (e) { console.warn('yayın', e); }
      await Promise.all([sleep(b.dur * 1000), spoken]);
    }
    if (opts.onEnd && !tok.stop) opts.onEnd();
  }
  function sfx(n) { if (g.SES) g.SES.play(n); }
  function animate(map, b) {
    const each = (arr, fn, gap) => arr.forEach((x, k) => setTimeout(() => fn(x, k), k * (gap || 260)));
    switch (b.k) {
      case 'olay': {
        const good = b.tone === 'olumlu';
        if (b.zone) {
          const zc = 'zone:' + b.zone;
          if (b.ev === 'ceasefire_eu') { map.stamp(zc, '🕊️', 'ATEŞKES', { size: 90, ms: 3600 }); map.pulse(zc, '#3fdf9f', 3); map.flash('#3fdf9f'); setTimeout(() => map.setZones([]), 2600); sfx('success'); }
          else { map.setZones([b.zone]); map.stamp(zc, b.icon || '⚔️', null, { size: 80 }); map.pulse(zc, '#ff5d6c', 3); if (b.zone === 'ukrayna') { for (let k = 0; k < 6; k++) setTimeout(() => map.boom(), k * 300); map.shake(); } sfx(b.zone === 'ukrayna' ? 'alarm' : 'breaking'); }
          break;
        }
        if (b.code) { map.glow(b.code, good ? 'hl-good' : 'hl-bad', 3200); map.pulse(b.code, good ? '#3fdf9f' : '#ff5d6c', 3); map.stamp(b.code, b.icon || (good ? '✨' : '⚡'), null, { size: 80 }); if (!good) map.shake(); sfx(good ? 'success' : 'alarm'); }
        else { map.flash(good ? '#3fdf9f' : '#ff9d3c'); each(map.players, p => map.pulse(p.code, good ? '#3fdf9f' : '#ffb15c', 1), 120); sfx(good ? 'success' : 'breaking'); }
        break;
      }
      case 'faiz':
        each(b.items || [], it => map.floatText(it.code, (it.d > 0.001 ? '▲ ' : it.d < -0.001 ? '▼ ' : '= ') + '%' + fmt(it.i, 2), it.d > 0.001 ? '#ffb3b3' : it.d < -0.001 ? '#a9d4ff' : '#d8e1f5', { size: 34 }), 180);
        sfx('whoosh'); break;
      case 'basla':
        each(b.items || [], it => { map.stamp(it.code, '🏗️', (b.items || []).length <= 3 ? it.product : null, { size: 52 }); }, 300); sfx('build'); break;
      case 'envanter':
        if (b.items) each(b.items, it => { map.iconPop(it.code, it.project, { size: 96 }); map.glow(it.code, 'hl-good', 3000); }, 350);
        else { map.iconPop(b.code, b.project, { size: 140 }); map.glow(b.code, 'hl-good', 3600); map.pulse(b.code, '#3fdf9f', 3); }
        sfx('fanfare'); break;
      case 'ihracat': {
        const list = b.items || [b];
        each(list, it => { map.buyerOn(it.to, true); map.arc(it.code, it.to, { icon: it.project, cls: 'gold', ms: 2000 }).then(() => { map.floatText(it.code, '+' + fmt(it.amount, 1) + ' mlr $', '#ffd36b', { size: 30 }); sfx('deal'); setTimeout(() => map.buyerOn(it.to, false), 2500); }); }, 450);
        sfx('jet'); break;
      }
      case 'anlasma': {
        const list = b.items || [b];
        each(list, it => { map.arc(it.code, it.to, { icon: it.project, cls: 'cyan', ms: 2100 }).then(() => { map.stamp(it.code, '🤝', null, { size: 54 }); map.stamp(it.to, '🤝', null, { size: 54 }); map.floatText(it.code, '+' + fmt(it.amount, 1) + ' mlr $', '#7ff0ff', { size: 30 }); sfx('deal'); }); }, 500);
        sfx('jet'); break;
      }
      case 'denetim':
        for (const it of (b.items || [b])) { map.glow(it.code, 'hl-bad', 4200); map.pulse(it.code, '#ff4d5e', 4); map.stamp(it.code, '🚨', 'USULSÜZLÜK', { size: 74, ms: 4200 }); }
        map.shake(); sfx('siren'); break;
      case 'tarama':
        each(b.all || [], code => map.pulse(code, '#7ff0ff', 1), 90);
        setTimeout(() => each(b.items || [], it => { map.stamp(it.code, '⚠️', null, { size: 50 }); map.glow(it.code, 'hl-bad', 2200); }, 220), 1000);
        sfx('whoosh'); break;
      case 'yakalandi':
        for (const it of (b.items || [b])) { map.glow(it.code, 'hl-bad', 3400); map.pulse(it.code, '#ff4d5e', 3); map.stamp(it.code, '🚨', 'DENETÇİ', { size: 70 }); }
        sfx('alarm'); break;
      case 'gecikme':
        each(b.items || [], it => map.stamp(it.code, '⏱', null, { size: 46 }), 200); sfx('tick'); break;
      case 'ekonomi':
        each(b.items || [], it => { map.floatText(it.code, `Büy %${fmt(it.g)} ${it.gd > 0.05 ? '▲' : it.gd < -0.05 ? '▼' : ''}`, it.gd >= 0 ? '#8ff0c0' : '#ffb3b3', { size: 30 }); if (it.st === 'altin') map.pulse(it.code, '#f5b83d', 2); }, 160);
        sfx('success'); break;
      case 'lider':
        each(b.items || [], it => map.floatText(it.code, '+' + it.pts, '#ffffff', { size: 34 }), 120);
        if (b.code) setTimeout(() => { map.stamp(b.code, '👑', null, { size: 84, dy: -80, ms: 3600 }); map.pulse(b.code, '#f5b83d', 2); sfx('crown'); }, 700);
        break;
      default: break;
    }
  }

  // Ürün vitrini: envantere giren ürün haritanın üstünde büyük kartla gösterilir.
  // Türkiye: "YERLİ VE MİLLİ" şeridi ve görev tanımı; diğer ülkeler: yalnızca ürün ve üretici.
  function showcase(holder, b, flag, ms) {
    let el = holder.querySelector(':scope > .showcase');
    if (!el) { el = h('div', { class: 'showcase hidden' }); holder.appendChild(el); }
    clear(el).append(
      h('div', { class: 'sc-rib' + (b.tr ? '' : ' plain') }, b.tr ? '🇹🇷 YERLİ VE MİLLİ' : (b.k === 'envanter' ? 'ÜRETİLDİ' : 'ANLAŞMA')),
      h('div', { class: 'sc-row' }, h('div', { class: 'sc-fl' }, flag || ''), iconSvg(b.project, 104, b.tr ? '#ffd36b' : '#e8eefc'),
        h('div', null, h('div', { class: 'sc-name' }, b.product || ''), b.maker ? h('div', { class: 'sc-maker' }, b.maker) : null, b.tr && b.role ? h('div', { class: 'sc-role' }, b.role) : null)));
    el.className = 'showcase' + (b.tr ? ' tr' : '');
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = 'showcase hidden'; }, ms || 4000);
    return el;
  }
  // Denetim kartı: yakalanan usulsüzlük açıklamasıyla haritanın üstünde gösterilir (ülke ayrımı yok)
  function auditCard(holder, b, flag, ms) {
    const x = b.item; if (!x) return null;
    let el = holder.querySelector(':scope > .auditcard');
    if (!el) { el = h('div', { class: 'auditcard hidden' }); holder.appendChild(el); }
    clear(el).append(...[
      h('div', { class: 'ac-rib' }, '🚨 DENETÇİ USULSÜZLÜK YAKALADI'),
      h('div', { class: 'ac-hd' }, h('span', { class: 'ac-fl' }, flag || x.flag || ''), h('div', null, h('div', { class: 'ac-c' }, x.name), h('div', { class: 'ac-t' }, x.short))),
      h('div', { class: 'ac-sec' }, h('b', null, 'Ne oldu? '), x.neOldu),
      x.kanit && x.kanit.length ? h('div', { class: 'ac-sec' }, h('b', null, 'Kanıtlar'), h('ul', null, x.kanit.map(k => h('li', null, k)))) : null,
      x.kural ? h('div', { class: 'ac-sec' }, h('b', null, 'İhlal edilen kural: '), x.kural) : null,
      x.sonuc ? h('div', { class: 'ac-sec ac-res' }, h('b', null, 'Sonuç: '), x.sonuc) : null,
      x.yontem ? h('div', { class: 'ac-m' }, x.yontem) : null].filter(Boolean));
    el.className = 'auditcard';
    clearTimeout(el._t); el._t = setTimeout(() => { el.className = 'auditcard hidden'; }, ms || 8000);
    return el;
  }
  // Bir anın harita üstü kartı (ürün vitrini ya da denetim kartı)
  function beatOverlay(holder, b, players, ms) {
    const fp = (players || []).find(p => p.code === b.code);
    if ((b.k === 'envanter' && b.code) || (b.k === 'olay' && b.product)) return showcase(holder, b, fp ? fp.flag : '', ms);
    if (b.k === 'denetim' && b.item) return auditCard(holder, b, fp ? fp.flag : '', ms);
    return null;
  }
  // Olaylardan haritada kalıcı gösterilecek bölgeler (ateşkes bölgeyi kaldırır)
  function zonesOf(events) { const z = new Set(); for (const e of events || []) { if (!e.zone) continue; if (e.id === 'ceasefire_eu') z.delete(e.zone); else z.add(e.zone); } return [...z]; }
  g.Harita = { load, create, playBeats, iconSvg, ICONS, STATUS, statusOf, zonesOf, showcase, auditCard, beatOverlay };
})(window);
