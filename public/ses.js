'use strict';
// Ses efektleri (Web Audio ile sentez, dosya gerektirmez) ve seslendirme (tarayıcının konuşma motoru)
(function (g) {
  let ctx = null, master = null, musicGain = null, enabled = false, sfxOn = true, voiceOn = true, musicOn = false, voice = null, speaking = false;
  const badVoices = new Set();
  const queue = [];

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { ctx = new AC(); master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination); musicGain = ctx.createGain(); musicGain.gain.value = 0.0001; musicGain.connect(master); }
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    enabled = true;
    pickVoice();
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (_) { /* yok */ }
    if (musicMode !== 'off' && !musTimer) { const m = musicMode; musicMode = 'off'; music(m); }
  }
  // Erkek spiker sesi tercih edilir: Edge'de "Microsoft Ahmet (Natural)", Windows'ta "Microsoft Tolga".
  // Cihazda Türkçe erkek ses yoksa mevcut ses daha kalın (düşük perdeli) okutulur.
  const MALE = /ahmet|tolga|\bcem\b|erkek|\bmale\b/i;
  let gender = 'erkek', userVoice = null;
  try { userVoice = localStorage.getItem('fo_voice') || null; gender = localStorage.getItem('fo_gender') || 'erkek'; } catch (_) { /* yok */ }
  function trVoices() { try { return speechSynthesis.getVoices().filter(v => /^tr/i.test(v.lang) && !badVoices.has(v.name)); } catch (_) { return []; } }
  const isMale = v => !!(v && MALE.test(v.name) && !/female|kadın/i.test(v.name));
  function pickVoice() {
    try {
      // İnternet yoksa çevrim içi sesler çalışmaz; hata veren ses listeden çıkarılır, yerel (cihazda kurulu) sese geçilir
      const vs = trVoices();
      const online = v => /natural|online|neural/i.test(v.name);
      const pref = userVoice && vs.find(v => v.name === userVoice);
      if (pref) voice = pref;
      else if (gender === 'erkek') voice = vs.find(v => isMale(v) && online(v)) || vs.find(isMale) || vs.find(online) || vs.find(v => /google/i.test(v.name)) || vs.find(v => v.localService) || vs[0] || null;
      else voice = vs.find(v => !isMale(v) && online(v)) || vs.find(v => !isMale(v)) || vs[0] || null;
    } catch (_) { voice = null; }
    return voice;
  }
  if (g.speechSynthesis) speechSynthesis.onvoiceschanged = pickVoice;

  function tone(freq, start, dur, type, vol, glideTo) {
    if (!ctx || !enabled || !sfxOn) return;
    const o = ctx.createOscillator(), gn = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, ctx.currentTime + start);
    if (glideTo) o.frequency.linearRampToValueAtTime(glideTo, ctx.currentTime + start + dur);
    gn.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    gn.gain.exponentialRampToValueAtTime(vol || 0.3, ctx.currentTime + start + 0.02);
    gn.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.connect(gn); gn.connect(master);
    o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur + 0.05);
  }
  function noise(start, dur, vol, from, to) {
    if (!ctx || !enabled || !sfxOn) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
    f.frequency.setValueAtTime(from || 400, ctx.currentTime + start); f.frequency.exponentialRampToValueAtTime(to || 3000, ctx.currentTime + start + dur);
    const gn = ctx.createGain(); gn.gain.setValueAtTime(vol || 0.2, ctx.currentTime + start); gn.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    src.connect(f); f.connect(gn); gn.connect(master); src.start(ctx.currentTime + start);
  }
  const SFX = {
    siren() { for (let k = 0; k < 3; k++) { tone(660, k * 0.5, 0.25, 'sawtooth', 0.12, 880); tone(880, k * 0.5 + 0.25, 0.25, 'sawtooth', 0.12, 660); } },
    breaking() { tone(392, 0, 0.18, 'square', 0.12); tone(523, 0.18, 0.18, 'square', 0.12); tone(784, 0.36, 0.5, 'square', 0.14); noise(0, 0.6, 0.06, 300, 2500); },
    tick() { tone(1200, 0, 0.05, 'square', 0.08); },
    beep() { tone(660, 0, 0.18, 'sine', 0.3); },
    go() { tone(990, 0, 0.6, 'sine', 0.35); tone(1320, 0, 0.6, 'sine', 0.15); },
    whoosh() { noise(0, 0.7, 0.15, 200, 4000); },
    fanfare() { [523, 659, 784, 1047].forEach((f, k) => tone(f, k * 0.14, 0.5, 'triangle', 0.22)); tone(1047, 0.6, 0.9, 'triangle', 0.25); tone(784, 0.6, 0.9, 'triangle', 0.18); },
    alarm() { for (let k = 0; k < 4; k++) tone(k % 2 ? 520 : 440, k * 0.22, 0.2, 'square', 0.12); },
    success() { tone(660, 0, 0.15, 'triangle', 0.25); tone(880, 0.15, 0.35, 'triangle', 0.25); },
    deal() { tone(1318, 0, 0.08, 'square', 0.12); tone(1760, 0.08, 0.25, 'square', 0.12); noise(0.02, 0.18, 0.08, 3000, 8000); },
    jet() { noise(0, 1.6, 0.16, 180, 2600); tone(220, 0, 1.4, 'sawtooth', 0.04, 440); },
    build() { for (let k = 0; k < 3; k++) { noise(k * 0.18, 0.06, 0.25, 800, 1200); tone(180, k * 0.18, 0.08, 'square', 0.12); } },
    crown() { [523, 659, 784, 1047, 1319].forEach((f, k) => tone(f, k * 0.09, 0.4, 'triangle', 0.18)); },
    lock() { tone(300, 0, 0.06, 'square', 0.18); tone(150, 0.05, 0.12, 'square', 0.15); },
    pop() { tone(500, 0, 0.12, 'sine', 0.25, 900); },
    join() { tone(784, 0, 0.12, 'triangle', 0.2); tone(1175, 0.1, 0.25, 'triangle', 0.2); },
  };
  function play(name) { try { if (SFX[name]) SFX[name](); } catch (_) { /* yok */ } }

  // Seslendirme kuyruğu
  // Canlı spiker okuması: metin cümlelere bölünür; ünlemli cümleler daha yüksek perde ve tempoyla,
  // Türkiye vurgulu anlar (opts.tr) daha coşkulu ve güçlü okunur.
  function say(text, opts) {
    if (!text || !voiceOn || !enabled || !g.speechSynthesis) { if (opts && opts.onend) opts.onend(); return; }
    const clean = String(text).replace(/%\s?(\d)/g, 'yüzde $1').replace(/[•·]/g, ', ').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]/gu, '').replace(/\$/g, ' dolar').replace(/\s{2,}/g, ' ');
    const parts = clean.match(/[^.!?…]+[.!?…]*/g) || [clean];
    const o = opts || {};
    parts.map(t => t.trim()).filter(Boolean).forEach((t, k, arr) => queue.push({ text: t, opts: Object.assign({}, o, { onend: k === arr.length - 1 ? o.onend : null, first: k === 0 }) }));
    if (!speaking) next();
  }
  function prosody(it) {
    const ex = /!\s*$/.test(it.text), q = /\?\s*$/.test(it.text);
    let rate = it.opts.rate || 1.1, pitch = 1.0;
    if (ex) { rate += 0.05; pitch += 0.12; }
    if (q) pitch += 0.06;
    if (it.opts.tr) { rate = ex ? 1.06 : 1.02; pitch += ex ? 0.18 : 0.08; }
    if (it.opts.alarm) { rate = Math.max(rate, 1.12); pitch += 0.04; }
    // Erkek ses istenip cihazda yoksa perde düşürülür
    const approx = gender === 'erkek' && voice && !isMale(voice) && !userVoice;
    if (approx) pitch *= 0.68;
    return { rate: Math.min(1.35, rate), pitch: Math.max(0.1, Math.min(2, pitch)), pause: ex ? 140 : 230 };
  }
  function next() {
    const it = queue.shift();
    if (!it) { speaking = false; return; }
    speaking = true;
    const u = new SpeechSynthesisUtterance(it.text);
    u.lang = 'tr-TR'; if (voice || pickVoice()) u.voice = voice;
    const pr = prosody(it);
    u.rate = pr.rate; u.pitch = pr.pitch; u.volume = 1;
    duck(true);
    let fin = false;
    const done = () => { if (fin) return; fin = true; if (!queue.length) duck(false); if (it.opts.onend) it.opts.onend(); setTimeout(next, pr.pause); };
    u.onend = done;
    u.onerror = e => {
      // Çevrim içi ses (internet yok) hata verirse bir kez yerel sesle tekrar dene
      if (!fin && voice && !voice.localService && !it.retried && e && e.error !== 'interrupted' && e.error !== 'canceled') { badVoices.add(voice.name); voice = null; pickVoice(); it.retried = true; fin = true; duck(false); queue.unshift(it); setTimeout(next, 100); return; }
      done();
    };
    try { speechSynthesis.speak(u); } catch (_) { done(); }
  }
  // ---------- Arka plan müziği (sentezlenmiş döngü; dosya gerektirmez) ----------
  let musicMode = 'off', musTimer = null, nextNote = 0, step = 0;
  const BPM = { sakin: 84, gergin: 112, aksiyon: 124 };
  const BASS = [110, 110, 130.8, 98, 110, 146.8, 130.8, 98];
  function duck(on) { if (!musicGain || !ctx) return; const v = musicOn && musicMode !== 'off' ? (on ? 0.25 : 0.7) * 0.32 : 0.0001; musicGain.gain.setTargetAtTime(v, ctx.currentTime, 0.25); }
  function mTone(freq, t, dur, type, vol, filt) {
    const o = ctx.createOscillator(), gn = ctx.createGain(); o.type = type; o.frequency.value = freq;
    gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(vol, t + 0.01); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (filt) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filt; o.connect(f); f.connect(gn); } else o.connect(gn);
    gn.connect(musicGain); o.start(t); o.stop(t + dur + 0.05);
  }
  function mNoise(t, dur, vol, hp) {
    const len = Math.floor(ctx.sampleRate * dur); const buf = ctx.createBuffer(1, len, ctx.sampleRate); const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf; const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
    const gn = ctx.createGain(); gn.gain.value = vol; src.connect(f); f.connect(gn); gn.connect(musicGain); src.start(t);
  }
  function schedule() {
    if (!ctx || musicMode === 'off') return;
    const spb = 60 / BPM[musicMode] / 4; // 16'lık
    while (nextNote < ctx.currentTime + 0.15) {
      const t = nextNote, k = step % 16, bar = Math.floor(step / 16) % 8;
      if (musicMode === 'sakin') {
        if (k === 0) { mTone(BASS[bar] * 2, t, spb * 15, 'sine', 0.05); mTone(BASS[bar] * 3, t, spb * 15, 'sine', 0.03); }
        if (k % 4 === 2) mNoise(t, 0.03, 0.03, 7000);
      } else {
        if (k % 4 === 0) mTone(55, t, 0.18, 'sine', 0.5);
        if (musicMode === 'aksiyon' && (k === 4 || k === 12)) mNoise(t, 0.12, 0.18, 1500);
        if (k % 2 === 0) mNoise(t, 0.025, musicMode === 'gergin' ? 0.05 : 0.07, 8000);
        if (k % 2 === 0) mTone(BASS[bar], t, spb * 1.6, 'sawtooth', 0.07, 700);
        if (musicMode === 'gergin' && k === 0) mTone(BASS[bar] * 4, t, spb * 14, 'triangle', 0.025);
      }
      nextNote += spb; step++;
    }
  }
  function music(mode) {
    if (!ctx || !enabled) { musicMode = mode; return; }
    if (mode === musicMode && musTimer) return;
    musicMode = mode || 'off';
    clearInterval(musTimer); musTimer = null;
    if (musicMode !== 'off') { nextNote = ctx.currentTime + 0.05; step = 0; musTimer = setInterval(schedule, 40); }
    duck(speaking);
  }

  function stopSpeech() { queue.length = 0; try { speechSynthesis.cancel(); } catch (_) { /* yok */ } speaking = false; }

  // Telefon arka plandan dönünce ses bağlamı askıya alınmış olabilir: her dokunuşta sessizce devam ettir
  function resume() { try { if (ctx && ctx.state === 'suspended') ctx.resume(); } catch (_) { /* yok */ } }
  g.SES = {
    unlock, resume, play, say, stopSpeech, music,
    setMusic(v) { musicOn = !!v; duck(speaking); }, get musicOn() { return musicOn; },
    get hasVoice() { return !!(voice || pickVoice()); },
    get enabled() { return enabled; },
    setSfx(v) { sfxOn = !!v; }, setVoice(v) { voiceOn = !!v; if (!v) stopSpeech(); },
    get sfx() { return sfxOn; }, get voice() { return voiceOn; },
    voiceName() { const v = voice || pickVoice(); return v ? v.name : null; },
    voiceInfo() { const v = voice || pickVoice(); return { name: v ? v.name : null, male: isMale(v), approx: gender === 'erkek' && !!v && !isMale(v) && !userVoice, gender, list: trVoices().map(x => ({ name: x.name, male: isMale(x), online: !x.localService })) }; },
    setGender(gd) { gender = gd === 'kadın' ? 'kadın' : 'erkek'; try { localStorage.setItem('fo_gender', gender); } catch (_) { /* yok */ } voice = null; pickVoice(); },
    setVoiceName(n) { userVoice = n || null; try { if (n) localStorage.setItem('fo_voice', n); else localStorage.removeItem('fo_voice'); } catch (_) { /* yok */ } voice = null; pickVoice(); },
    test() { say('Merhaba! Ben Fed Oyunu spikeriyim. Müjde! Yerli ve milli savunma sanayimizden bir gurur daha!', { tr: true }); },
    vibrate(p) { try { if (navigator.vibrate) navigator.vibrate(p || [200, 100, 200]); } catch (_) { /* yok */ } },
  };
})(window);
