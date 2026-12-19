'use strict';
// Harita bölgeleri ve gerçek alıcı ülkeler. ISO 3166 sayısal kodlar (Natural Earth / world-atlas ile uyumlu).
// Not: Alıcı ülke havuzu oyun içindir; satıcı-alıcı eşleşmelerinde yalnızca belirgin biçimde gerçekdışı olanlar dışlanır.

// Oyun ülkelerinin haritadaki karşılıkları
const REGIONS = {
  TR: ['792'], US: ['840'], JP: ['392'], UK: ['826'], CN: ['156'], IN: ['356'], BR: ['076'], CA: ['124'], KR: ['410'], MX: ['484'], ZA: ['710'],
  DE: ['276'], FR: ['250'], IT: ['380'],
};
// Etiket/ok çapa noktaları [boylam, enlem]
const ANCHORS = {
  TR: [35, 39.2], US: [-98, 39], DE: [10.4, 51.2], FR: [2.4, 46.8], IT: [12.6, 42.8], JP: [138.5, 36.5], UK: [-1.8, 53], CN: [104, 34], IN: [79, 22], BR: [-52, -10], CA: [-100, 57], KR: [127.9, 36.4], MX: [-102, 23.5], ZA: [24, -29.5],
};

// Durum kartlarının yerleşimi [boylam, enlem]: okyanuslarda/boş alanlarda, ülkeye çizgiyle bağlı
const CARDS = {
  CA: [-150, 61], US: [-152, 36], MX: [-127, 9], BR: [-20, -15], ZA: [6, -41], UK: [-44, 66], FR: [-41, 44], DE: [8, 75], IT: [2, 21], TR: [72, 44], IN: [72, -15], CN: [112, 61], KR: [165, 47], JP: [165, 21],
};

// Meşru ihracat alıcıları (gerçek ülkeler)
const BUYERS = [
  { code: 'PL', iso: '616', name: 'Polonya', flag: '🇵🇱', at: [19.5, 52] },
  { code: 'RO', iso: '642', name: 'Romanya', flag: '🇷🇴', at: [25, 45.8] },
  { code: 'NO', iso: '578', name: 'Norveç', flag: '🇳🇴', at: [9, 61] },
  { code: 'AU', iso: '036', name: 'Avustralya', flag: '🇦🇺', at: [134, -25] },
  { code: 'ID', iso: '360', name: 'Endonezya', flag: '🇮🇩', at: [117, -2] },
  { code: 'MY', iso: '458', name: 'Malezya', flag: '🇲🇾', at: [102, 4] },
  { code: 'PH', iso: '608', name: 'Filipinler', flag: '🇵🇭', at: [122, 12] },
  { code: 'TH', iso: '764', name: 'Tayland', flag: '🇹🇭', at: [101, 15.5] },
  { code: 'VN', iso: '704', name: 'Vietnam', flag: '🇻🇳', at: [106, 15] },
  { code: 'QA', iso: '634', name: 'Katar', flag: '🇶🇦', at: [51.2, 25.3] },
  { code: 'AE', iso: '784', name: 'Birleşik Arap Emirlikleri', flag: '🇦🇪', at: [54, 24] },
  { code: 'SA', iso: '682', name: 'Suudi Arabistan', flag: '🇸🇦', at: [44, 24] },
  { code: 'EG', iso: '818', name: 'Mısır', flag: '🇪🇬', at: [30, 27] },
  { code: 'MA', iso: '504', name: 'Fas', flag: '🇲🇦', at: [-6.5, 32] },
  { code: 'AZ', iso: '031', name: 'Azerbaycan', flag: '🇦🇿', at: [48, 40.3] },
  { code: 'PK', iso: '586', name: 'Pakistan', flag: '🇵🇰', at: [69, 30] },
  { code: 'NG', iso: '566', name: 'Nijerya', flag: '🇳🇬', at: [8, 9.5] },
  { code: 'KE', iso: '404', name: 'Kenya', flag: '🇰🇪', at: [38, 0.5] },
  { code: 'CO', iso: '170', name: 'Kolombiya', flag: '🇨🇴', at: [-73.5, 4] },
  { code: 'CL', iso: '152', name: 'Şili', flag: '🇨🇱', at: [-71, -33] },
  { code: 'AR', iso: '032', name: 'Arjantin', flag: '🇦🇷', at: [-64, -35] },
];
const BUYER_MAP = Object.fromEntries(BUYERS.map(b => [b.code, b]));
// Belirgin biçimde gerçekdışı satıcı → alıcı eşleşmeleri dışlanır
const EXCLUDE = { CN: ['PL', 'RO', 'NO', 'AU', 'PH', 'VN', 'CO', 'CL'], IN: ['PK'] };
// Şüpheli teklifler kimliği belirsiz aracılardan gelir (haritada konumu yoktur)
// Gerçek bir şirketi itham etmemek için aracılara isim verilmez
const BROKERS = ['Kimliği belirsiz aracı firma', 'Üçüncü ülkede kayıtlı paravan şirket', 'Kimliği belirsiz komisyoncu'];

function buyersFor(seller) {
  const ex = EXCLUDE[seller] || [];
  return BUYERS.filter(b => !ex.includes(b.code));
}

module.exports = { REGIONS, ANCHORS, CARDS, BUYERS, BUYER_MAP, BROKERS, buyersFor };
