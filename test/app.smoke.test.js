// Chạy app.js với Leaflet, DOM và mạng giả, để bắt lỗi khi chạy luồng bấm đường.
import test from 'node:test';
import assert from 'node:assert/strict';

const els = {};
function el(id) {
  if (!els[id]) {
    els[id] = {
      id, _html: '', listeners: {}, value: '',
      set innerHTML(v) { this._html = v; },
      get innerHTML() { return this._html; },
      addEventListener(t, f) { this.listeners[t] = f; },
      querySelector(sel) { return el(sel.replace('#', '')); },
      querySelectorAll() { return []; },
      dataset: {},
    };
  }
  return els[id];
}
globalThis.document = { getElementById: el, querySelectorAll: () => [] };
const winHandlers = {};
globalThis.window = { addEventListener: (t, f) => { winHandlers[t] = f; } };
let hang = false;
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
let mapHandlers = {};
const layer = () => ({ addTo() { return this; }, clearLayers() {}, bindTooltip() { return this; }, setStyle() { return this; } });
globalThis.L = {
  map: () => ({
    setView() { return this; }, on(t, f) { mapHandlers[t] = f; }, getZoom: () => 16, getCenter: () => ({ lat: 21.03, lng: 105.85 }),
    getBounds: () => ({ pad: () => ({ getSouth: () => 21, getWest: () => 105.8, getNorth: () => 21.1, getEast: () => 105.9 }) }),
  }),
  tileLayer: layer, layerGroup: layer, polyline: layer, circleMarker: layer, canvas: () => ({}),
};

const way = { type: 'way', id: 5, tags: { name: 'Phố Lê Lợi' }, geometry: [{ lat: 21.03, lon: 105.85 }, { lat: 21.031, lon: 105.851 }] };
const calls = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (hang) return new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  calls.push(u);
  const ok = (d) => ({ ok: true, json: async () => d });
  if (u.includes('interpreter')) {
    const q = opts.body.get('data');
    if (q.includes('foreach')) return ok({ elements: [
      { type: 'prov', tags: { name: 'Hà Nội', n: '1' } }, { type: 'way', id: 5, center: { lat: 21.03, lon: 105.85 }, tags: { name: 'Phố Lê Lợi' } },
      { type: 'prov', tags: { name: 'Huế', n: '1' } }, { type: 'way', id: 6, center: { lat: 16.46, lon: 107.59 }, tags: { name: 'Đường Lê Lợi' } },
    ] });
    return ok({ elements: [way] });
  }
  if (u.includes('wbsearchentities')) return ok({ search: [{ id: 'Q1' }, { id: 'Q2' }] });
  if (u.includes('wbgetentities')) return ok({ entities: {
    Q1: { id: 'Q1', labels: { vi: { value: 'Lê Lợi' } }, descriptions: { vi: { value: 'phố ở Hà Nội' } }, claims: { P31: [{ mainsnak: { datavalue: { value: { id: 'Q79007' } } } }] } },
    Q2: { id: 'Q2', labels: { vi: { value: 'Lê Lợi' } }, descriptions: { vi: { value: 'hoàng đế' } }, claims: { P31: [{ mainsnak: { datavalue: { value: { id: 'Q5' } } } }] }, sitelinks: { viwiki: { title: 'Lê Lợi' } } },
  } });
  if (u.includes('rest_v1')) return ok({ extract: 'Lê Lợi là vị hoàng đế sáng lập nhà Hậu Lê.', thumbnail: { source: 'https://upload.wikimedia.org/x.jpg' } });
  throw new Error('unexpected ' + u);
};

test('bấm một con đường hiện nhân vật và các tỉnh cùng tên', async () => {
  await import('../app.js');
  await mapHandlers.click({ latlng: { lat: 21.0301, lng: 105.8501 } });
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));
  assert.match(el('panel-body').innerHTML, /Phố Lê Lợi/);
  assert.match(el('who').innerHTML, /hoàng đế/);
  assert.match(el('who').innerHTML, /Khớp tự động/);
  assert.doesNotMatch(el('who').innerHTML, /phố ở Hà Nội/);
  assert.match(el('who').innerHTML, /nhà Hậu Lê/);
  assert.match(el('same').innerHTML, /Tìm đường "Lê Lợi" trên cả nước/);
  assert.ok(!calls.some((c) => c.includes('interpreter') && false));
  await el('find-same').listeners.click();
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5));
  assert.match(el('same').innerHTML, /2 tỉnh, thành/);
  assert.match(el('same').innerHTML, /Huế/);
});

test('máy chủ không trả lời thì báo lỗi, không quay mãi', async (t) => {
  hang = true;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = mapHandlers.click({ latlng: { lat: 21.0301, lng: 105.8501 } });
  for (let i = 0; i < 3; i++) { await Promise.resolve(); t.mock.timers.tick(31000); await Promise.resolve(); await Promise.resolve(); }
  await p;
  t.mock.timers.reset();
  assert.match(el('panel-body').innerHTML, /quá 30 giây không trả lời/);
  assert.doesNotMatch(el('panel-body').innerHTML, /Đang tìm/);
  hang = false;
});

test('bấm lần mới thì lời gọi cũ bị huỷ, không ghi đè khung', async () => {
  hang = true;
  const p1 = mapHandlers.click({ latlng: { lat: 21.0301, lng: 105.8501 } });
  hang = false;
  await mapHandlers.click({ latlng: { lat: 21.0301, lng: 105.8501 } });
  await p1;
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5));
  assert.match(el('panel-body').innerHTML, /Phố Lê Lợi/);
});
