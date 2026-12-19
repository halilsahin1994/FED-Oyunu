'use strict';
// Ortak yardımcılar: güvenli DOM, biçimlendirme, yoklama, grafik
(function (g) {
  const SVGNS = 'http://www.w3.org/2000/svg';

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'html') { /* bilinçli olarak desteklenmez */ }
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
    for (const kid of kids.flat()) { if (kid == null) continue; el.appendChild(kid instanceof Node ? kid : document.createTextNode(String(kid))); }
    return el;
  }
  const $ = (sel, root) => (root || document).querySelector(sel);
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  function fmt(x, d = 1) {
    if (x == null || !isFinite(x)) return '–';
    const k = Math.pow(10, d); let v = Math.round(Number(x) * k) / k; if (v === 0) v = 0;
    return v.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  const pct = (x, d = 1) => (x == null ? '–' : '%' + fmt(x, d));
  const signed = (x, d = 2) => (x > 0 ? '+' : x < 0 ? '−' : '±') + fmt(Math.abs(x), d);

  // Sunucu saati ile senkron geri sayım
  const clock = { offset: 0 };
  function serverNow() { return Date.now() + clock.offset; }

  // Basit yoklama döngüsü
  function poller(buildUrl, onData, onError, intervalMs = 1000) {
    let v = 0, timer = null, stopped = false, busy = false;
    async function tick() {
      if (stopped || busy) return;
      busy = true;
      try {
        const t0 = Date.now();
        const r = await fetch(buildUrl(v), { cache: 'no-store' });
        const j = await r.json();
        const t1 = Date.now();
        if (j.serverNow) clock.offset = j.serverNow - (t0 + t1) / 2;
        if (j.same) { /* değişiklik yok */ }
        else { v = j.v || 0; onData(j); }
        if (onError) onError(null);
      } catch (e) { if (onError) onError(e); }
      busy = false;
      if (!stopped) timer = setTimeout(tick, intervalMs);
    }
    tick();
    return { stop() { stopped = true; clearTimeout(timer); }, force() { v = 0; clearTimeout(timer); busy = false; tick(); } };
  }

  async function post(url, body, headers) {
    const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: JSON.stringify(body || {}) });
    return r.json();
  }

  const RISK = {
    'Yüksek': { cls: 'risk-high', icon: '▲', label: 'Yüksek' },
    'Orta': { cls: 'risk-med', icon: '●', label: 'Orta' },
    'Düşük': { cls: 'risk-low', icon: '▽', label: 'Düşük' },
  };
  const OPINION = {
    'Olumlu': { cls: 'op-good', icon: '✓' },
    'Şartlı': { cls: 'op-warn', icon: '!' },
    'Olumsuz': { cls: 'op-bad', icon: '✕' },
  };
  function riskBadge(r) { const x = RISK[r] || RISK['Düşük']; return h('span', { class: 'badge ' + x.cls }, x.icon + ' ' + x.label); }
  function opinionBadge(o) { const x = OPINION[o]; if (!x) return null; return h('span', { class: 'badge ' + x.cls }, x.icon + ' ' + o); }

  function findingsList(findings, opts = {}) {
    if (!findings || !findings.length) return h('p', { class: 'muted' }, '✓ Bu turda bulgu yok.');
    const irr = f => f.grup === 'usulsuzluk' || String(f.kod || '').startsWith('S-');
    return h('ul', { class: 'findings' }, findings.map(f => h('li', { class: irr(f) ? 'irr' : f.tur === 'bütünlük' ? 'integ' : '' },
      h('div', { class: 'f-head' }, riskBadge(f.risk), h('strong', null, f.baslik), irr(f) ? h('span', { class: 'tag red' }, 'Usulsüzlük') : f.tur === 'bütünlük' ? h('span', { class: 'tag' }, 'Oyuncu davranışı') : null, opts.round ? h('span', { class: 'tag' }, 'T' + f.round) : null),
      f.kanit ? explainBlock(f) : h('div', { class: 'f-body' }, f.aciklama),
      !f.kanit && f.neden ? h('div', { class: 'f-why' }, h('b', null, 'Neden önemli? '), f.neden) : null,
      f.oneri && !opts.noAdvice ? h('div', { class: 'f-advice' }, '→ ' + f.oneri) : null)));
  }
  // Usulsüzlük açıklaması: ne oldu, kanıtlar, kural, yöntem, sonuç
  function explainBlock(x) {
    return h('div', { class: 'explain' },
      h('div', null, h('b', null, 'Ne oldu? '), x.neOldu || x.aciklama || ''),
      x.kanit && x.kanit.length ? h('div', null, h('b', null, 'Kanıtlar:'), h('ul', null, x.kanit.map(k => h('li', null, k)))) : null,
      x.kural ? h('div', null, h('b', null, 'İhlal edilen kural: '), x.kural) : null,
      x.yontem ? h('div', { class: 'small muted' }, h('b', null, 'Tespit yöntemi: '), x.yontem) : null,
      x.sonuc ? h('div', null, h('b', null, 'Sonuç: '), x.sonuc) : null);
  }

  // Spiker sesi seçici (sesler cihaza/tarayıcıya göre değişir; erkek ses öncelikli)
  function voicePicker() {
    const box = h('div', { class: 'vpick' });
    const draw = () => {
      const S = g.SES; if (!S || !S.voiceInfo) return;
      const vi = S.voiceInfo();
      let cur = ''; try { cur = localStorage.getItem('fo_voice') || ''; } catch (_) { /* yok */ }
      clear(box).append(...[
        h('div', null, '🎙️ Spiker sesi: ', h('b', null, vi.name || 'bulunamadı'), vi.male ? ' · erkek ✓' : vi.approx ? ' · erkek ses yok, kalın okuma' : ''),
        vi.list.length > 1 ? h('select', { onchange: e => { S.setVoiceName(e.target.value); draw(); } },
          h('option', { value: '' }, 'Otomatik (erkek ses öncelikli)'),
          vi.list.map(v => h('option', { value: v.name, selected: v.name === cur ? true : null }, v.name + (v.male ? ' · erkek' : '') + (v.online ? ' · çevrim içi' : '')))) : null,
        h('button', { class: 'btn small', onclick: () => { S.unlock(); S.stopSpeech(); S.test(); } }, '▶ Sesi dene'),
        !vi.male ? h('div', { class: 'small muted', style: { maxWidth: '520px', textAlign: 'center' } }, 'Bu tarayıcıda Türkçe erkek ses bulunamadı. Doğal erkek spiker için bu sayfayı Microsoft Edge ile açın (Microsoft Ahmet sesi) ya da Windows Ayarlar › Saat ve dil › Konuşma bölümünden Türkçe ses paketini (Microsoft Tolga) yükleyin.') : null].filter(Boolean));
    };
    draw();
    try { speechSynthesis.addEventListener('voiceschanged', draw); } catch (_) { /* yok */ }
    setTimeout(draw, 800);
    return box;
  }

  // ------------- Çizgi grafik (tek seri, isteğe bağlı hedef çizgisi) -------------
  const animSeen = new Map();
  function lineChart(container, o) {
    // o: {key, title, points:[{x,y}], xMax, target, targetLabel, step, unit, d, ghost:{x,y}, height, moves:[{x,label}]}
    const W = Math.max(220, container.clientWidth || 300);
    const H = o.height || 150;
    const m = { l: 40, r: 46, t: 10, b: o.moves ? 36 : 22 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const pts = (o.points || []).filter(p => p.y != null && isFinite(p.y));
    const ys = pts.map(p => p.y);
    if (o.target != null) ys.push(o.target);
    if (o.ghost && o.ghost.y != null) ys.push(o.ghost.y);
    for (const q of (o.points2 || [])) if (q.y != null && isFinite(q.y)) ys.push(q.y);
    let lo = Math.min(...ys), hi = Math.max(...ys);
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    if (hi - lo < (o.minSpan || 1)) { const mid = (hi + lo) / 2; lo = mid - (o.minSpan || 1) / 2; hi = mid + (o.minSpan || 1) / 2; }
    const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
    if (o.zeroFloor && lo < 0 && Math.min(...pts.map(p => p.y)) >= 0) lo = 0;
    const xMax = Math.max(1, o.xMax || 1);
    const X = x => m.l + (x / xMax) * pw;
    const Y = y => m.t + (1 - (y - lo) / (hi - lo)) * ph;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img', 'aria-label': (o.title || '') + ' grafiği' });

    // ızgara + y ekseni
    const ticks = niceTicks(lo, hi, 4);
    for (const t of ticks) {
      svg.appendChild(s('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), class: 'grid' }));
      svg.appendChild(s('text', { x: m.l - 6, y: Y(t) + 4, class: 'ax', 'text-anchor': 'end' }, fmt(t, Math.abs(hi - lo) < 4 ? 1 : 0)));
    }
    // x etiketleri
    const per = pw / xMax;
    const step = per >= 26 ? 1 : per >= 13 ? 2 : 5;
    for (let x = 0; x <= xMax; x += step) svg.appendChild(s('text', { x: X(x), y: H - (o.moves ? 22 : 6), class: 'ax', 'text-anchor': 'middle' }, x === 0 ? 'B' : 'T' + x));
    // hedef çizgisi
    if (o.target != null) {
      svg.appendChild(s('line', { x1: m.l, x2: W - m.r, y1: Y(o.target), y2: Y(o.target), class: 'target' }));
      svg.appendChild(s('text', { x: W - m.r + 4, y: Y(o.target) + 4, class: 'ax target-label' }, o.targetLabel || 'Hedef'));
    }
    // seri
    const pathFor = arr => arr.map((p, k) => (k === 0 ? `M${X(p.x)},${Y(p.y)}` : o.step ? `H${X(p.x)}V${Y(p.y)}` : `L${X(p.x)},${Y(p.y)}`)).join('');
    if (pts.length) {
      const seen = animSeen.get(o.key);
      const animate = o.key && seen != null && pts.length > seen && pts.length > 1;
      animSeen.set(o.key, pts.length);
      if (animate) {
        svg.appendChild(s('path', { d: pathFor(pts.slice(0, -1)), class: 'series' }));
        svg.appendChild(s('path', { d: pathFor(pts.slice(-2)), class: 'series draw', pathLength: 1 }));
      } else svg.appendChild(s('path', { d: pathFor(pts), class: 'series' }));
      pts.forEach((p, k) => {
        const last = k === pts.length - 1;
        svg.appendChild(s('circle', { cx: X(p.x), cy: Y(p.y), r: last ? 5 : 3.5, class: 'dot' + (last ? ' last' : '') + (animate && last ? ' pop' : '') }));
      });
      const lp = pts[pts.length - 1];
      if (!o.ghost) svg.appendChild(s('text', { x: X(lp.x) + 8, y: Y(lp.y) - 7, class: 'val' + (animate ? ' pop' : '') }, (o.prefix || '') + fmt(lp.y, o.d ?? 1)));
    }
    // karşı-olgusal seri (kesikli)
    if (o.points2 && o.points2.length) {
      const p2 = o.points2.filter(q => q.y != null && isFinite(q.y));
      svg.appendChild(s('path', { d: pathFor(p2), class: 'series cf' }));
      const lq = p2[p2.length - 1];
      if (lq) svg.appendChild(s('text', { x: X(lq.x) + 8, y: Y(lq.y) + 14, class: 'val cf-val' }, (o.prefix || '') + fmt(lq.y, o.d ?? 1)));
    }
    // bekleyen karar (hayalet nokta)
    if (o.ghost && pts.length && o.ghost.y != null) {
      const lp = pts[pts.length - 1];
      const dg = o.step ? `M${X(lp.x)},${Y(lp.y)}H${X(o.ghost.x)}V${Y(o.ghost.y)}` : `M${X(lp.x)},${Y(lp.y)}L${X(o.ghost.x)},${Y(o.ghost.y)}`;
      svg.appendChild(s('path', { d: dg, class: 'ghost' }));
      svg.appendChild(s('circle', { cx: X(o.ghost.x), cy: Y(o.ghost.y), r: 5, class: 'ghost-dot' }));
      svg.appendChild(s('text', { x: X(o.ghost.x) + 8, y: Y(o.ghost.y) + 4, class: 'val ghost-val' }, (o.prefix || '') + fmt(o.ghost.y, o.d ?? 2)));
    }
    // hamle şeridi
    if (o.moves) for (const [k, mv] of o.moves.entries()) {
      if (!mv.label) continue;
      if (per < 34 && k !== o.moves.length - 1) continue;
      svg.appendChild(s('text', { x: X(mv.x), y: H - 5, class: 'move ' + (mv.cls || ''), 'text-anchor': 'middle' }, mv.label));
    }
    // üzerine gelme: dikey çizgi + ipucu
    const hover = s('g', { class: 'hover', style: 'display:none' });
    const vline = s('line', { y1: m.t, y2: m.t + ph, class: 'crosshair' });
    const tipBg = s('rect', { rx: 6, class: 'tip-bg', height: 22 });
    const tipTx = s('text', { class: 'tip-tx' });
    hover.append(vline, tipBg, tipTx);
    svg.appendChild(hover);
    const hit = s('rect', { x: m.l - 10, y: 0, width: pw + 20, height: H, fill: 'transparent' });
    svg.appendChild(hit);
    function show(evt) {
      if (!pts.length) return;
      const rect = svg.getBoundingClientRect();
      const px = (evt.clientX - rect.left) * (W / rect.width);
      let best = pts[0];
      for (const p of pts) if (Math.abs(X(p.x) - px) < Math.abs(X(best.x) - px)) best = p;
      vline.setAttribute('x1', X(best.x)); vline.setAttribute('x2', X(best.x));
      const label = `${best.x === 0 ? 'Başlangıç' : 'Tur ' + best.x}: ${(o.prefix || '')}${fmt(best.y, o.d ?? 1)}${o.unitSuffix || ''}`;
      tipTx.textContent = label;
      const tw = label.length * 6.6 + 14;
      let tx = X(best.x) + 8; if (tx + tw > W) tx = X(best.x) - tw - 8;
      tipBg.setAttribute('x', tx); tipBg.setAttribute('y', m.t); tipBg.setAttribute('width', tw);
      tipTx.setAttribute('x', tx + 7); tipTx.setAttribute('y', m.t + 15);
      hover.style.display = '';
    }
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', () => { hover.style.display = 'none'; });

    clear(container);
    if (o.title) container.appendChild(h('div', { class: 'chart-title' }, h('span', null, o.title), o.subtitle ? h('span', { class: 'muted small' }, o.subtitle) : null));
    container.appendChild(svg);
  }

  // Katkı çubukları (yatay, sıfırdan iki yöne)
  function contribChart(container, items, opts = {}) {
    clear(container);
    const max = Math.max(0.5, ...items.map(it => Math.abs(it.v)));
    if (opts.title) container.appendChild(h('div', { class: 'chart-title' }, h('span', null, opts.title), opts.subtitle ? h('span', { class: 'muted small' }, opts.subtitle) : null));
    const wrap = h('div', { class: 'contrib' });
    for (const it of items) {
      const w = Math.abs(it.v) / max * 50;
      const pos = it.v >= 0;
      wrap.appendChild(h('div', { class: 'crow' + (it.k === opts.highlight ? ' hl' : '') },
        h('div', { class: 'clabel' }, it.label),
        h('div', { class: 'cbar' }, h('i', { class: pos ? 'pos' : 'neg', style: { width: w + '%', left: pos ? '50%' : (50 - w) + '%' } }), h('b', { class: 'zero' })),
        h('div', { class: 'cval' }, (it.v > 0 ? '+' : it.v < 0 ? '−' : '') + fmt(Math.abs(it.v), 2))));
    }
    container.appendChild(wrap);
    if (opts.total != null) container.appendChild(h('div', { class: 'small muted', style: { textAlign: 'right', marginTop: '4px' } }, opts.totalLabel + ': ', h('strong', null, fmt(opts.total, 1))));
  }

  const BADGES = [['istikrar', '📈', 'İstikrar'], ['caydiricilik', '🛡️', 'Caydırıcılık'], ['ihracat', '🌍', 'İhracat'], ['denetim', '🧾', 'Denetim']];
  function badgesRow(b, opts = {}) {
    if (!b) return null;
    return h('div', { class: 'badges4' + (opts.compact ? ' compact' : '') }, BADGES.map(([k, ic, lb]) =>
      h('div', { class: 'b4', title: lb }, h('span', { class: 'ic' }, ic), opts.compact ? null : h('span', { class: 'lb' }, lb), h('strong', null, b[k] ?? 0), h('div', { class: 'bar' }, h('i', { style: { width: Math.max(0, Math.min(100, b[k] || 0)) + '%' } })))));
  }

  function markSeen(key, n) { if (key && !animSeen.has(key)) animSeen.set(key, n); }
  function niceTicks(lo, hi, n) {
    const span = hi - lo; if (span <= 0) return [lo];
    const raw = span / n; const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const st = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => span / k <= n + 0.5) || 10 * mag;
    const out = []; for (let t = Math.ceil(lo / st) * st; t <= hi + 1e-9; t += st) out.push(Math.round(t * 1000) / 1000);
    return out;
  }

  // Bir ülkenin seri noktalarından grafik tanımları
  function chartDefs(series, xMax, opts = {}) {
    const P = series.points;
    const pick = k => P.map(p => ({ x: p.n, y: p[k] }));
    const moves = P.slice(1).map((p, k) => {
      const prev = P[k];
      const d = Math.round((p.i - prev.i) * 100) / 100;
      return { x: p.n, label: Math.abs(d) < 0.01 ? '=' : (d > 0 ? '▲' : '▼') + fmt(Math.abs(d), Math.abs(d) % 1 ? 2 : 0), cls: d > 0 ? 'up' : d < 0 ? 'down' : '' };
    });
    const defs = {
      pi: { key: series.code + '-pi', title: 'Enflasyon', subtitle: 'yıllık %', points: pick('pi'), target: series.target, targetLabel: 'Hedef ' + fmt(series.target, 0), prefix: '%' },
      i: { key: series.code + '-i', title: 'Politika faizi', subtitle: '%, hamleler altta', points: pick('i'), step: true, prefix: '%', d: 2, moves: opts.noMoves ? null : moves, minSpan: 1 },
      g: { key: series.code + '-g', title: 'Büyüme', subtitle: 'yıllık %', points: pick('g'), target: 0, targetLabel: '0', prefix: '%' },
      u: { key: series.code + '-u', title: 'İşsizlik', subtitle: '%', points: pick('u'), prefix: '%' },
      fx: { key: series.code + '-fx', title: 'Kur endeksi', subtitle: '↑ değer kaybı', points: pick('fx'), target: 100, targetLabel: '100', d: 0, minSpan: 4 },
      res: series.reserveCurrency
        ? { key: series.code + '-res', title: 'Döviz rezervi', subtitle: 'milyar $', points: pick('res'), d: 0, minSpan: 10 }
        : { key: series.code + '-res', title: 'Rezerv', subtitle: 'ay ithalat', points: pick('months'), target: 3, targetLabel: 'Eşik 3', d: 1 },
    };
    for (const k of Object.keys(defs)) { defs[k].xMax = xMax; if (opts.prefixKey) defs[k].key = opts.prefixKey + defs[k].key; }
    return defs;
  }

  function fmtClock(ms) {
    const sec = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
  }

  g.FO = { h, s, $, clear, fmt, pct, signed, poller, post, clock, serverNow, riskBadge, opinionBadge, findingsList, explainBlock, voicePicker, lineChart, chartDefs, fmtClock, markSeen, contribChart, badgesRow, BADGES, RISK, OPINION };
})(window);
