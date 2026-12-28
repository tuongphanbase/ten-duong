// Mở đường từ địa chỉ trang (?w=) và hiện nơi liên quan trên Bản đồ chữ Nôm.
import test from 'node:test';
import assert from 'node:assert/strict';

const els = {};
function el(id) {
  if (!els[id]) els[id] = { id, innerHTML: '', listeners: {}, value: '', dataset: {}, checked: true,
    addEventListener(t, f) { this.listeners[t] = f; }, querySelector(sel) { return el(sel.replace('#', '')); }, querySelectorAll() { return []; } };
  return els[id];
}
globalThis.document = { getElementById: el, querySelectorAll: () => [] };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.location = { search: '?w=7&ll=21.0307,105.8523' };
const views = [];
const layer = () => ({ addTo() { return this; }, clearLayers() {}, bindTooltip() { return this; }, setStyle() { return this; }, on() { return this; } });
globalThis.L = {
  map: () => ({ setView(c, z) { views.push([c, z]); return this; }, on() {}, getZoom: () => 16, getCenter: () => ({ lat: 21.03, lng: 105.85 }),
    getBounds: () => ({ pad: () => ({ getSouth: () => 21, getWest: () => 105.8, getNorth: () => 21.1, getEast: () => 105.9 }) }) }),
  tileLayer: layer, layerGroup: layer, polyline: layer, circleMarker: layer, canvas: () => ({}), control: () => ({ addTo() {} }),
};
const files = {
  'data/meta.json': { built: '2026-12-27T19:30:00Z', cities: { hn: { name: 'Hà Nội', streets: 1, matched: 1 } }, people: 1 },
  'data/people.json': { Q1: { l: 'Nguyễn Văn Siêu', d: 'nhà thơ', y: '1799 – 1872', cat: 'van', cen: 18, s: 'osm', wp: 'Nguyễn Văn Siêu' } },
  'data/same.json': {},
  'data/streets-hn.json': { city: 'hn', streets: [{ n: 'Phố Nguyễn Siêu', c: 'Nguyễn Siêu', w: 7, q: 'Q1', s: 'osm', g: [[20.9, 105.7, 20.91, 105.71], [21.036, 105.852, 21.037, 105.853]] }] },
  'https://tuongphanbase.github.io/ban-do-chu-nom/lien-ket.json': { noi: [
    { id: 'ngoc-son', ten: 'Đền Ngọc Sơn và Tháp Bút', lat: 21.0307, lon: 105.8523, duong: [{ w: 999, q: 'Q1', c: 'Nguyễn Siêu', loai: 'trang', vi_sao: 'Trang ghi: “Tháp dựng năm 1865, do Nguyễn Văn Siêu đứng ra xây.”' }] },
    { id: 'chua-xa', ten: 'Chùa Xa', lat: 21.2, lon: 105.6, duong: [] },
  ] },
};
const calls = [];
globalThis.fetch = async (url) => {
  const u = String(url); calls.push(u);
  const key = Object.keys(files).find((k) => u.startsWith(k));
  if (key) return { ok: true, json: async () => files[key] };
  if (u.includes('rest_v1')) return { ok: true, status: 200, json: async () => ({ extract: 'Nhà thơ thế kỷ 19.' }) };
  throw new Error('unexpected ' + u);
};

test('?w= mở thẳng con đường và hiện nơi liên quan trên Bản đồ chữ Nôm', async () => {
  await import('../app.js');
  for (let i = 0; i < 20 && !el('nom').innerHTML; i++) await new Promise((r) => setTimeout(r, 10));
  assert.match(el('panel-body').innerHTML, /Phố Nguyễn Siêu/);
  assert.deepEqual(views.at(-1), [[21.036, 105.852], 17], 'tới đoạn gần nơi được chỉ, không phải đoạn đầu');
  const nom = el('nom').innerHTML;
  assert.match(nom, /Bản đồ chữ Nôm/);
  assert.match(nom, /ban-do-chu-nom\/#ngoc-son/);
  assert.match(nom, /Nguyễn Văn Siêu đứng ra xây/);
  assert.match(nom, /chưa kiểm/);
  assert.doesNotMatch(nom, /Chùa Xa/);
  assert.ok(!calls.some((c) => c.includes('interpreter') || c.includes('wikidata')), 'không gọi Overpass, Wikidata');
});
