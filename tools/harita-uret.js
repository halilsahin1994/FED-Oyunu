// Harita varlığını yeniden üretmek için (isteğe bağlı): npm i world-atlas@2 topojson-client@3 d3-geo@3 && node tools/harita-uret.js
// Harita varlığı üretici: Natural Earth (world-atlas, kamu malı veri) -> public/harita.json
const topo = require('topojson-client');
const d3 = require('d3-geo');
const W = require('../lib/world.js');
const countries = require('world-atlas/countries-110m.json');
const land = require('world-atlas/land-110m.json');
const geoms = countries.objects.countries.geometries;
const byId = Object.fromEntries(geoms.map(g => [g.id, g]));
const landF = topo.feature(land, land.objects.land);
const W_ = 2000;
const proj = d3.geoNaturalEarth1().rotate([-10, 0]);
// Antarktika hariç ve kuzey kutbu kırpılmış sınırlara sığdır
const clipBox = { type: 'Polygon', coordinates: [[[-180 + 10.0001, -57], [180 + 9.999, -57], [180 + 9.999, 80], [-180 + 10.0001, 80], [-180 + 10.0001, -57]].map(p => [p[0] - 10, p[1]])] };
proj.fitWidth(W_, { type: 'Sphere' });
const path = d3.geoPath(proj).digits(1);
const top = proj([0, 80])[1], bot = proj([0, -57])[1];
const H = Math.round(bot - top);
const vb = [0, Math.round(top), W_, H];
const out = { viewBox: vb.join(' '), w: W_, h: H, land: path(landF), borders: path(topo.mesh(countries, countries.objects.countries, (a, b) => a !== b)), regions: {}, anchors: {}, buyers: {}, missing: [] };
for (const [code, ids] of Object.entries(W.REGIONS)) {
  const gs = ids.map(i => byId[i]).filter(Boolean);
  ids.filter(i => !byId[i]).forEach(i => out.missing.push(code + ':' + i));
  out.regions[code] = path(topo.merge(countries, gs));
  out.anchors[code] = proj(W.ANCHORS[code]).map(v => Math.round(v * 10) / 10);
  (out.cards = out.cards || {})[code] = proj(W.CARDS[code]).map(v => Math.round(v * 10) / 10);
}
for (const b of W.BUYERS) {
  const g = byId[b.iso];
  if (!g) out.missing.push(b.code + ':' + b.iso);
  out.buyers[b.code] = { d: g ? path(topo.feature(countries, g)) : null, at: proj(b.at).map(v => Math.round(v * 10) / 10), name: b.name, flag: b.flag };
}
// Savaş ve ticaret yolu bölgeleri
const feat = iso => topo.feature(countries, byId[iso]);
const line = pts => path({ type: 'LineString', coordinates: pts });
const P = ll => proj(ll).map(v => Math.round(v * 10) / 10);
out.zones = {
  ukrayna: { paths: [path(feat('643')), path(feat('804'))], front: line([[37.8, 50.4], [38.4, 49.3], [38.3, 48.3], [37.7, 47.4], [36.2, 47.0], [34.6, 46.8], [33.2, 46.6]]), at: P([37.5, 48.3]),
    pts: [[38.0, 49.8], [38.3, 48.8], [37.9, 47.8], [36.8, 47.2], [35.3, 46.9], [33.8, 46.7]].map(P), label: P([31, 53.5]) },
  kizildeniz: { at: P([43.3, 13.2]), route: line([[51, 11.5], [52, 0], [42, -20], [20, -37], [5, -22], [-15, 5], [-17, 25], [-9, 37]]), blocked: line([[43.4, 12.6], [41, 16], [38, 20.5], [34.5, 27], [32.6, 30]]) },
};
// okyanus etiketi için grid (graticule) - hafif
out.grat = path(d3.geoGraticule().step([30, 30])());
out.sphere = path({ type: 'Sphere' });
require('fs').writeFileSync(require('path').join(__dirname, '..', 'public', 'harita.json'), JSON.stringify(out));
console.log('viewBox', out.viewBox, 'missing', out.missing, 'size', JSON.stringify(out).length);
