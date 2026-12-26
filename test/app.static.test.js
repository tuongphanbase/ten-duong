// Luồng bấm với dữ liệu dựng sẵn: không gọi Overpass.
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
const handlers = {};
const layer = () => ({ addTo() { return this; }, clearLayers() {}, bindTooltip() { return this; }, setStyle() { return this; }, on() { return this; } });
globalThis.L = {
  map: () => ({ setView() { return this; }, on(t, f) { handlers[t] = f; }, getZoom: () => 16, getCenter: () => ({ lat: 21.03, lng: 105.85 }),
    getBounds: () => ({ pad: () => ({ getSouth: () => 21, getWest: () => 105.8, getNorth: () => 21.1, getEast: () => 105.9 }) }) }),
  tileLayer: layer, layerGroup: layer, polyline: layer, circleMarker: layer, canvas: () => ({}), control: () => ({ addTo() {} }),
};
const files = {
  'data/meta.json': { built: '2026-12-27T19:30:00Z', cities: { hn: { name: 'Hà Nội', streets: 1, matched: 1 } }, people: 1 },
  'data/people.json': { Q36014: { l: 'Lê Lợi', d: 'hoàng đế', y: '1385 – 1433', cat: 'vua', cen: 14, s: 'auto', wp: 'Lê Lợi' } },
  'data/same.json': { 'lê lợi': [['Hà Nội', 4], ['Huế', 2]] },
  'data/streets-hn.json': { city: 'hn', streets: [{ n: 'Phố Lê Lợi', c: 'Lê Lợi', w: 5, q: 'Q36014', s: 'auto', g: [[21.03, 105.85, 21.031, 105.851]] }] },
};
const calls = [];
globalThis.fetch = async (url) => {
  const u = String(url); calls.push(u);
  const key = Object.keys(files).find((k) => u.startsWith(k));
  if (key) return { ok: true, json: async () => files[key] };
  if (u.includes('rest_v1')) return { ok: true, status: 200, json: async () => ({ extract: 'Vị hoàng đế sáng lập nhà Hậu Lê.' }) };
  throw new Error('unexpected ' + u);
};

test('bấm đường có trong dữ liệu dựng sẵn', async () => {
  await import('../app.js');
  await handlers.click({ latlng: { lat: 21.0301, lng: 105.8501 } });
  const html = el('panel-body').innerHTML + el('who').innerHTML + el('same').innerHTML;
  assert.match(html, /Phố Lê Lợi/);
  assert.match(el('who').innerHTML, /Lê Lợi/);
  assert.match(el('who').innerHTML, /Hậu Lê/);
  assert.match(el('who').innerHTML, /chưa kiểm/);
  assert.match(html, /Huế/);
  assert.ok(!calls.some((c) => c.includes('interpreter')), 'không gọi Overpass');
});

test('bấm chỗ không có đường trong thành phố thì không gọi Overpass', async () => {
  await handlers.click({ latlng: { lat: 21.2, lng: 105.6 } });
  assert.match(el('panel-body').innerHTML, /không có đường mang tên/);
  assert.ok(!calls.some((c) => c.includes('interpreter')));
});

test('tổng quan có thống kê và chú thích màu', async () => {
  await el('back').listeners.click();
  const html = el('panel-body').innerHTML;
  assert.match(html, /Hà Nội/);
  assert.match(html, /Vua chúa/);
  assert.match(html, /phụ nữ: <b>0<\/b> trên 1/);
});

test('dòng thời gian có cột thế kỷ XIV', async () => {
  await new Promise((r) => setTimeout(r, 20));
  await el('back').listeners.click();
  assert.match(el('timeline').innerHTML, /Thế kỷ XIV: 1 nhân vật/);
});

test('khớp tự động có nút góp sửa trên OpenStreetMap', async () => {
  await handlers.click({ latlng: { lat: 21.0301, lng: 105.8501 } });
  await new Promise((r) => setTimeout(r, 20));
  assert.match(el('extra').innerHTML, /openstreetmap\.org\/edit\?way=5/);
  assert.match(el('extra').innerHTML, /name:etymology:wikidata=Q36014/);
  assert.match(el('extra').innerHTML, /Thế kỷ XIV/);
});
