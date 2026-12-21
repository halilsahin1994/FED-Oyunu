'use strict';
// Rehber: "Nasıl oynanır?" slaytları ve karar ekranında adım adım tanıtım turu
(function (g) {
  const { h, clear } = g.FO;

  // ---------------- Slaytlar ----------------
  // Her zincir kendi kutusunda; ok bir sonraki adımla birlikte satır atlar, zincirler birbirine karışmaz
  const flow = (...xs) => h('div', { class: 'tflow' }, xs.map((x, k) => h('span', { class: 'tstep' }, k ? h('span', { class: 'tarr' }, '→') : null, h('span', { class: 'tbox' }, x))));
  const row = (icon, name, what, when) => h('tr', null, h('td', null, icon + ' ', h('b', null, name)), h('td', null, what), h('td', { class: 'muted' }, when));
  const SLIDES = [
    { t: '🎯 Amacın', b: () => [
      h('p', null, 'Bir ülkenin merkez bankası başkanısın. Oyun 10 tur sürer; her tur bir çeyrektir (3 ay). Her turda kararını verirsin, ekonomi bir çeyrek ilerler ve sonucu haritada izlersin.'),
      h('div', { class: 'tgoals' },
        h('div', null, '📉', h('b', null, 'Enflasyonu hedefe indir'), h('span', null, 'Her ülkenin bir enflasyon hedefi var.')),
        h('div', null, '📈', h('b', null, 'Ekonomiyi dengede büyüt'), h('span', null, 'Ne durgunluk ne aşırı ısınma.')),
        h('div', null, '💱', h('b', null, 'Paranı ve rezervini koru'), h('span', null, 'Ani değer kaybı ve rezerv erimesi risklidir.')),
        h('div', null, '🔎', h('b', null, 'Denetimden temiz çık'), h('span', null, 'Gerekçeli, kurallara uygun kararlar.'))),
    ] },
    { t: '🏆 Puan nasıl kazanılır?', b: () => [
      h('p', null, 'Her tur 100 üzerinden puan alırsın; toplam puanı en yüksek ülke kazanır.'),
      h('div', { class: 'tscore' },
        h('div', null, h('b', null, '%30 Makro istikrar'), h('span', null, 'Enflasyon hedefe ne kadar yakın, büyüme dengede mi, kur sakin mi, rezerv yeterli mi? Zor başlangıçlı ülkelerde (ör. Türkiye) daha hoşgörülü ölçülür.')),
        h('div', null, h('b', null, '%40 Ölçüte göre başarı'), h('span', null, 'Aynı koşullarda "kural bazlı" bir merkez bankasından daha iyi sonuç alırsan 50\'nin üstü, daha kötü alırsan altı.')),
        h('div', null, h('b', null, '%30 Denetim'), h('span', null, 'Gerekçe yazdın mı, kurallara uydun mu, usulsüzlük var mı?'))),
      h('p', { class: 'tnote' }, '💡 Danışmanın önerdiği faiz aralığında kalırsan "ölçüte göre başarı" puanın 50\'nin üstüne çıkar.'),
    ] },
    { t: '🏦 Politika faizi: en güçlü aracın', b: () => [
      h('p', null, 'Faizi artırınca:'),
      flow('Krediler pahalanır', 'Harcama azalır', 'Enflasyon düşer (1–2 çeyrekte)'),
      flow('Yatırımcı paranı tercih eder', 'Paran değerlenir', 'İthalat ucuzlar'),
      flow('Talep yavaşlar', 'Büyüme düşer', 'İşsizlik artabilir'),
      h('p', null, 'Faizi indirmek bunların tersini yapar: büyümeyi destekler ama enflasyonu ve kuru zorlar.'),
      h('p', { class: 'tnote' }, '💡 Pratik kural: enflasyon hedefin üzerindeyse faiz, beklenen enflasyonun üzerinde olmalı (pozitif reel faiz). Bir turda çok büyük adım atma; denetçi "ani değişiklik" bulgusu verir.'),
    ] },
    { t: '🧰 Diğer araçlar', b: () => [
      h('table', { class: 'ttable' }, h('tbody', null,
        row('💱', 'Kur müdahalesi', 'Döviz satmak paranı destekler, rezervi azaltır. Döviz almak rezerv biriktirir, parayı zayıflatır.', 'Kur sert düşerken ve rezerv yeterliyken'),
        row('🏛️', 'Zorunlu karşılık', 'Bankaların kredi verebileceği parayı azaltır: kredi ve talep yavaşlar.', 'Kredi büyümesi aşırıysa'),
        row('📣', 'İleriye dönük yönlendirme', '"Sıkı" mesaj beklentileri aşağı çeker, parayı destekler. Söylediğini yapmazsan güven kaybedersin.', 'Faiz kararınla aynı yönde'),
        row('📄', 'Tahvil alım-satımı', 'Alım (genişleme) büyümeyi destekler ama enflasyonu ve kuru zorlar; satış tersini yapar.', 'Alım: enflasyon düşük, ekonomi zayıfken'),
        row('🧮', 'Kredi büyüme sınırı', 'Sıkı sınır kredi ve enflasyonu yavaşlatır, finansal riski azaltır; gevşek sınır tersini yapar.', 'Sıkı: enflasyon yüksekken'))),
      h('p', { class: 'tnote' }, '💡 Bu araçlar "Ek araçlar" bölümünde. Kullanmak zorunda değilsin; danışmanın önerisini tek dokunuşla uygulayabilirsin.'),
    ] },
    { t: '🛡️ Savunma sanayii', b: () => [
      h('p', null, 'Her ülke kendi gerçek savunma ürünlerini geliştirir. İstediğin kadar projeyi aynı anda başlatabilirsin.'),
      flow('Proje sürerken: bütçe harcar', 'Talep ve enflasyon biraz artar', 'İthal parçalar rezervi azaltır'),
      flow('Proje bitince: envantere girer', 'Caydırıcılık ve potansiyel büyüme artar', 'İhracat teklifleri gelir'),
      h('p', null, 'Yerlilik oranı yüksek ürünler ekonomiye daha çok katkı yapar. "Hızlandır" maliyeti artırır, "Ertele" harcamayı durdurur, "İptal" harcanan parayı batık maliyete çevirir.'),
      h('p', { class: 'tnote' }, '💡 Çok proje = yüksek bütçe yükü. Aynı parçaya (çip, motor…) çok ülke yüklenirse tedarik darboğazı ve gecikme olur.'),
    ] },
    { t: '🔎 Denetçi', b: () => [
      h('p', null, 'Yapay zekâ destekli denetçi her turda tüm ülkeleri aynı kurallarla tarar.'),
      h('ul', null,
        h('li', null, h('b', null, 'Gerekçe yaz: '), 'kararını 1–2 cümleyle, kararınla uyumlu biçimde açıkla.'),
        h('li', null, h('b', null, 'Gizli teklifler: '), 'kabul etmek kısa vadede kazandırır; yakalanırsan yönetişim puanın ve güvenilirliğin düşer. Reddetmek puan kazandırır.'),
        h('li', null, h('b', null, 'Adil oyun: '), 'karar süresinde başka uygulamaya geçmek ve dışarıdan metin yapıştırmak kayda geçer.')),
    ] },
    { t: '🧭 Danışman ve ilk turun', b: () => [
      h('p', null, 'Karar ekranında seni bir danışman yönlendirir:'),
      h('ul', null,
        h('li', null, h('b', null, 'Öneri: '), 'durumunu özetler, önerilen faiz aralığını ve araç ayarlarını verir.'),
        h('li', null, h('b', null, '✨ Önerilen ayarları uygula: '), 'tek dokunuşla danışmanın önerisini seçer.'),
        h('li', null, h('b', null, '🔮 Tahmini sonuç: '), 'kararını değiştirdikçe gelecek çeyreğin tahmini, tahmini puanın ve denetçinin olası uyarıları anında güncellenir.')),
      h('p', { class: 'tnote' }, '🚀 İlk turda önerileri uygula ve gerekçeni yaz. Sonraki turlarda faizi biraz değiştirip tahmini sonucun nasıl değiştiğini izle: en hızlı öğrenme yolu bu!'),
    ] },
  ];
  function slides(onDone) {
    let k = 0;
    const box = h('div', { class: 'modal-box card tut' });
    const ov = h('div', { class: 'modal', onclick: e => { if (e.target === ov) close(); } }, box);
    function close() { ov.remove(); if (onDone) onDone(); }
    function draw() {
      const s = SLIDES[k];
      clear(box).append(
        h('div', { class: 'tdots' }, SLIDES.map((_, j) => h('i', { class: j === k ? 'on' : '' }))),
        h('h2', null, s.t), h('div', { class: 'tbody' }, s.b()),
        h('div', { class: 'spread', style: { marginTop: '12px' } },
          h('button', { class: 'btn ghost', onclick: close }, 'Kapat'),
          h('div', { class: 'row' }, k ? h('button', { class: 'btn', onclick: () => { k--; draw(); } }, '← Geri') : null,
            h('button', { class: 'btn primary', onclick: () => { if (k < SLIDES.length - 1) { k++; draw(); } else close(); } }, k < SLIDES.length - 1 ? 'İleri →' : 'Başlayalım! 🚀'))));
    }
    draw();
    document.body.appendChild(ov);
  }

  // ---------------- Karar ekranı turu ----------------
  const TOUR = [
    ['durum', '📊 Ülkenin durumu', 'Enflasyon, büyüme, işsizlik, kur ve rezervin. Kararlarını bu tabloya bakarak ver.'],
    ['danisman', '🧭 Danışman', 'Durumunu özetler, önerilen faiz aralığını ve ipuçlarını verir. "✨ Önerilen ayarları uygula" ile tek dokunuşla başlayabilirsin.'],
    ['oncelik', '1 · Öncelik', 'Bu turdaki önceliğini seç. Denetçi kararlarının önceliğinle uyumuna bakar.'],
    ['faiz', '2 · Politika faizi', '±¼ ve ±1 düğmeleriyle ayarla. Değer yeşilse önerilen aralıktasın. Altındaki yazı, faiz değişikliğinin neyi tetiklediğini anlatır.'],
    ['kur', '3 · Kur müdahalesi', 'Döviz satmak paranı destekler ama rezervi azaltır; döviz almak rezerv biriktirir.'],
    ['ekaraclar', '4 · Ek araçlar', 'Zorunlu karşılık, ileriye dönük yönlendirme, tahvil ve kredi sınırı. ★ işareti danışmanın önerisi.'],
    ['savunma', '5 · Savunma sanayii', 'İstediğin kadar projeyi başlat, hızlandır ya da ertele. Her proje bütçe harcar, bitince caydırıcılık ve ihracat getirir.'],
    ['tahmin', '🔮 Tahmini sonuç', 'Kararını değiştirdikçe gelecek çeyreğin tahmini, tahmini puanın ve denetçinin olası uyarıları burada güncellenir.'],
    ['gerekce', '📝 Gerekçe', 'Kararını 1–2 cümleyle açıkla. "Gerekçe taslağı" düğmesi sana başlangıç metni yazar; istediğin gibi düzenle.'],
    ['kilitle', '🔒 Kilitle', 'Hazır olunca kararını kilitle. Herkes kilitleyince tur sonuçlanır ve sonuçları haritada izlersin.'],
  ];
  let tourOv = null;
  function tour(onDone) {
    const steps = TOUR.filter(s => document.querySelector('[data-tour="' + s[0] + '"]'));
    if (!steps.length) return;
    endTour();
    let k = 0;
    const hole = h('div', { class: 'spot-hole' }), tip = h('div', { class: 'spot-tip card' });
    tourOv = h('div', { class: 'spot' }, hole, tip);
    document.body.appendChild(tourOv);
    const finish = () => { endTour(); if (onDone) onDone(); };
    function place() {
      const el = document.querySelector('[data-tour="' + steps[k][0] + '"]');
      if (!el) return;
      const r = el.getBoundingClientRect(), pad = 6;
      Object.assign(hole.style, { left: (r.left - pad) + 'px', top: (r.top - pad) + 'px', width: (r.width + 2 * pad) + 'px', height: Math.min(r.height + 2 * pad, window.innerHeight - 20) + 'px' });
      const tw = Math.min(380, window.innerWidth - 20);
      const below = r.bottom + 12 + 190 < window.innerHeight;
      Object.assign(tip.style, { width: tw + 'px', left: Math.max(10, Math.min(window.innerWidth - tw - 10, r.left)) + 'px', top: (below ? r.bottom + 12 : Math.max(10, r.top - 12 - tip.offsetHeight)) + 'px' });
    }
    function draw() {
      const [key, title, text] = steps[k];
      const el = document.querySelector('[data-tour="' + key + '"]');
      clear(tip).append(h('div', { class: 'small muted' }, (k + 1) + ' / ' + steps.length), h('h3', { style: { margin: '2px 0 6px' } }, title), h('p', { style: { margin: '0 0 10px' } }, text),
        h('div', { class: 'spread' }, h('button', { class: 'btn ghost small', onclick: finish }, 'Turu atla'),
          h('div', { class: 'row' }, k ? h('button', { class: 'btn small', onclick: () => { k--; draw(); } }, '← Geri') : null,
            h('button', { class: 'btn primary small', onclick: () => { if (k < steps.length - 1) { k++; draw(); } else finish(); } }, k < steps.length - 1 ? 'İleri →' : 'Anladım ✓'))));
      if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' });
      requestAnimationFrame(() => { place(); requestAnimationFrame(place); });
    }
    tourOv._onResize = () => place();
    window.addEventListener('resize', tourOv._onResize);
    window.addEventListener('scroll', tourOv._onResize, true);
    draw();
  }
  function endTour() {
    if (!tourOv) return;
    window.removeEventListener('resize', tourOv._onResize);
    window.removeEventListener('scroll', tourOv._onResize, true);
    tourOv.remove(); tourOv = null;
  }
  g.REHBER = { slides, tour, endTour };
})(window);
