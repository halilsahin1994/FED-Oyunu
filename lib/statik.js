'use strict';
// Sunucunun dağıttığı statik dosyalar (ana sunucu ve bulut ana süreci ortak kullanır)
const STATIC = { '/': 'oyuncu.html', '/yonetici': 'yonetici.html', '/rapor': 'rapor.html', '/ekran': 'ekran.html', '/ekran.js': 'ekran.js', '/stil.css': 'stil.css', '/ortak.js': 'ortak.js', '/oyuncu.js': 'oyuncu.js', '/yonetici.js': 'yonetici.js', '/rapor.js': 'rapor.js', '/favicon.svg': 'favicon.svg', '/bayraklar.woff2': 'bayraklar.woff2', '/ses.js': 'ses.js', '/harita.js': 'harita.js', '/harita.json': 'harita.json', '/rehber.js': 'rehber.js' };
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' };
module.exports = { STATIC, MIME };
