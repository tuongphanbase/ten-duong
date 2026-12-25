import test from 'node:test';
import assert from 'node:assert/strict';
import {
  honoreeFromName, sameNameRegex, sameNameQuery, parseSameName, nearestWay,
  etymologyIds, rankCandidates, lifeYears, escapeOverpassRegex, wikiUrl, streetQuery,
} from '../lib.js';

test('honoreeFromName bỏ tiền tố và tên không mang tên người', () => {
  assert.equal(honoreeFromName('Phố Lê Lợi'), 'Lê Lợi');
  assert.equal(honoreeFromName('Đường Nguyễn Thị Minh Khai'), 'Nguyễn Thị Minh Khai');
  assert.equal(honoreeFromName('Đại lộ Thăng Long'), 'Thăng Long');
  assert.equal(honoreeFromName('Pasteur'), 'Pasteur');
  assert.equal(honoreeFromName('Đường 3 Tháng 2'), '3 Tháng 2');
  assert.equal(honoreeFromName('đường phố Hàng Bạc'), 'Hàng Bạc');
  for (const n of ['Ngõ 12 Láng Hạ', 'Hẻm 51', 'Quốc lộ 13', 'Đường số 7', 'Đường D2', 'Đường N1', '1A', '', null, 'Cầu Long Biên']) {
    assert.equal(honoreeFromName(n), null, String(n));
  }
});

test('regex Overpass thoát ký tự đặc biệt', () => {
  assert.equal(escapeOverpassRegex('A.B (C)"'), 'A\\.B \\(C\\)\\"');
  const re = new RegExp(sameNameRegex('Lê Lợi'), 'i');
  assert.ok(re.test('Phố Lê Lợi'));
  assert.ok(re.test('Đường Lê Lợi'));
  assert.ok(re.test('Lê Lợi'));
  assert.ok(!re.test('Đường Lê Lợi Mới'));
  assert.ok(!re.test('Ngõ Lê Lợi'));
  assert.match(sameNameQuery('Lê Lợi'), /foreach\.provs->\.p/);
  assert.match(streetQuery('Phố "X"', [1, 2, 3, 4]), /\["name"="Phố \\"X\\""\]/);
});

test('parseSameName gom theo tỉnh, bỏ tỉnh không có đường', () => {
  const json = { elements: [
    { type: 'prov', id: 1, tags: { name: 'Thành phố Hà Nội', n: '2' } },
    { type: 'way', id: 10, center: { lat: 21.03, lon: 105.85 }, tags: { name: 'Phố Lê Lợi' } },
    { type: 'way', id: 11, center: { lat: 21.04, lon: 105.86 }, tags: { name: 'Phố Lê Lợi' } },
    { type: 'prov', id: 2, tags: { name: 'Tỉnh Cao Bằng', n: '0' } },
    { type: 'prov', id: 3, tags: { name: 'An Giang', n: '1' } },
    { type: 'way', id: 12, center: { lat: 10.5, lon: 105.1 }, tags: { name: 'Đường Lê Lợi' } },
    { type: 'way', id: 12, center: { lat: 10.5, lon: 105.1 }, tags: { name: 'Đường Lê Lợi' } },
  ] };
  const r = parseSameName(json);
  assert.deepEqual(r.map((p) => [p.province, p.segments]), [['An Giang', 1], ['Thành phố Hà Nội', 2]]);
  assert.equal(r[1].lat, 21.03);
});

test('nearestWay chọn đường gần điểm bấm nhất', () => {
  const els = [
    { type: 'way', id: 1, tags: { name: 'A' }, geometry: [{ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 }] },
    { type: 'way', id: 2, tags: { name: 'B' }, geometry: [{ lat: 0.001, lon: 0 }, { lat: 0.001, lon: 0.01 }] },
    { type: 'way', id: 3, geometry: [{ lat: 0.0009, lon: 0 }, { lat: 0.0009, lon: 0.01 }] },
  ];
  assert.equal(nearestWay(els, 0.0008, 0.005).id, 2);
  assert.equal(nearestWay(els, 0.0001, 0.005).id, 1);
  assert.equal(nearestWay([], 0, 0), null);
});

test('etymologyIds đọc thẻ OSM', () => {
  assert.deepEqual(etymologyIds({ 'name:etymology:wikidata': 'Q1;Q22; bad' }), ['Q1', 'Q22']);
  assert.deepEqual(etymologyIds({}), []);
});

const claim = (id) => ({ mainsnak: { datavalue: { value: { id } } } });
const ent = (id, label, p31, extra = {}) => ({
  id,
  labels: { vi: { value: label } },
  descriptions: { vi: { value: extra.desc || '' } },
  claims: { P31: p31.map(claim), ...(extra.claims || {}) },
  sitelinks: extra.viwiki ? { viwiki: { title: label } } : {},
});

test('rankCandidates ưu tiên người, bỏ đường phố và trang định hướng', () => {
  const list = [
    ent('Q100', 'Lê Lợi', ['Q79007'], { desc: 'phố ở Hà Nội' }),
    ent('Q101', 'Lê Lợi', ['Q4167410']),
    ent('Q102', 'Lê Lợi', ['Q5'], { viwiki: true, desc: 'hoàng đế Việt Nam' }),
    ent('Q103', 'Lê Lợi', ['Q5']),
  ];
  const r = rankCandidates(list, 'Lê Lợi', ['Q100', 'Q101', 'Q103', 'Q102']);
  assert.deepEqual(r.map((e) => e.id), ['Q102', 'Q103']);
});

test('rankCandidates giữ sự kiện, loại địa danh', () => {
  const list = [
    ent('Q200', 'Điện Biên Phủ', ['Q515'], { viwiki: true }),
    ent('Q201', 'Chiến dịch Điện Biên Phủ', ['Q178561'], { viwiki: true, claims: { P580: [{}] } }),
  ];
  list[1].aliases = { vi: [{ value: 'Điện Biên Phủ' }] };
  assert.deepEqual(rankCandidates(list, 'Điện Biên Phủ', ['Q200', 'Q201']).map((e) => e.id), ['Q201']);
});

test('lifeYears hiển thị năm sinh mất, cả trước công nguyên', () => {
  const e = { claims: {
    P569: [{ mainsnak: { datavalue: { value: { time: '+1385-09-10T00:00:00Z' } } } }],
    P570: [{ mainsnak: { datavalue: { value: { time: '+1433-10-05T00:00:00Z' } } } }],
  } };
  assert.equal(lifeYears(e), '1385 – 1433');
  const t = { claims: { P569: [{ mainsnak: { datavalue: { value: { time: '-0040-00-00T00:00:00Z' } } } }] } };
  assert.equal(lifeYears(t), '40 TCN –');
  assert.equal(lifeYears({ claims: {} }), '');
});

test('wikiUrl', () => {
  assert.equal(wikiUrl('Lê Lợi'), 'https://vi.wikipedia.org/wiki/L%C3%AA_L%E1%BB%A3i');
});

test('rankCandidates loại địa danh có tọa độ dù không rõ loại', () => {
  const quan = ent('Q300', 'Cầu Giấy', ['Q99999'], { viwiki: true, claims: { P625: [{}] } });
  assert.deepEqual(rankCandidates([quan], 'Cầu Giấy', ['Q300']), []);
});
