import test from 'node:test';
import assert from 'node:assert/strict';
import { groupStreets, parseNameCounts, categorize, personRecord, centuryOf, romanCentury } from '../lib.js';
import { nearestStreet, cityAt } from '../data.js';

const claim = (id) => ({ mainsnak: { datavalue: { value: { id } } } });
const time = (t) => [{ mainsnak: { datavalue: { value: { time: t } } } }];

test('groupStreets gom theo tên, bỏ ngõ, giữ thẻ OSM', () => {
  const g = [{ lat: 21.0, lon: 105.8 }, { lat: 21.00001, lon: 105.80001 }, { lat: 21.001, lon: 105.801 }];
  const s = groupStreets([
    { type: 'way', id: 1, tags: { name: 'Phố Lê Lợi' }, geometry: g },
    { type: 'way', id: 2, tags: { name: 'Phố Lê Lợi', 'name:etymology:wikidata': 'Q36014' }, geometry: g },
    { type: 'way', id: 3, tags: { name: 'Ngõ 5' }, geometry: g },
  ]);
  assert.equal(s.length, 1);
  assert.equal(s[0].c, 'Lê Lợi');
  assert.equal(s[0].q, 'Q36014');
  assert.equal(s[0].g.length, 2);
  assert.ok(s[0].g[0].length <= 6);
});

test('parseNameCounts cộng số đoạn theo tỉnh và theo lõi tên', () => {
  const m = parseNameCounts({ elements: [
    { type: 'prov', tags: { name: 'Hà Nội' } },
    { type: 'n', tags: { name: 'Phố Lê Lợi', c: '3' } },
    { type: 'n', tags: { name: 'Đường Lê Lợi', c: '2' } },
    { type: 'n', tags: { name: 'Ngõ 4', c: '9' } },
    { type: 'prov', tags: { name: 'Huế' } },
    { type: 'n', tags: { name: 'Lê Lợi', c: '7' } },
  ] });
  assert.deepEqual([...m.get('lê lợi')], [['Hà Nội', 5], ['Huế', 7]]);
  assert.equal(m.size, 1);
});

test('categorize và personRecord', () => {
  const vua = { id: 'Q1', labels: { vi: { value: 'Lê Lợi' } }, descriptions: { vi: { value: 'hoàng đế sáng lập nhà Hậu Lê' } },
    claims: { P31: [claim('Q5')], P569: time('+1385-09-10T00:00:00Z'), P570: time('+1433-10-05T00:00:00Z'), P18: [{ mainsnak: { datavalue: { value: 'Le Loi.jpg' } } }] },
    sitelinks: { viwiki: { title: 'Lê Lợi' } } };
  const r = personRecord(vua, 'auto');
  assert.deepEqual([r.cat, r.cen, r.img, r.wp, r.s], ['vua', 14, 'Le Loi.jpg', 'Lê Lợi', 'auto']);
  assert.equal(r.f, undefined);
  const nu = { claims: { P31: [claim('Q5')], P21: [claim('Q6581072')], P106: [claim('Q36180')] }, descriptions: {} };
  assert.equal(categorize(nu), 'van');
  assert.equal(personRecord({ ...nu, labels: {} }, 'osm').f, 1);
  assert.equal(categorize({ claims: { P31: [claim('Q178561')] } }), 'sukien');
  assert.equal(categorize({ claims: { P31: [claim('Q5')] }, descriptions: { vi: { value: 'đại tướng Quân đội nhân dân Việt Nam' } } }), 'tuong');
});

test('thế kỷ', () => {
  assert.equal(centuryOf(1890, 1969), 19);
  assert.equal(centuryOf(null, 1969), 20);
  assert.equal(centuryOf(-40, 43), -1);
  assert.equal(centuryOf(null, null, 1954), 20);
  assert.equal(centuryOf(null, null, null), null);
  assert.equal(romanCentury(14), 'Thế kỷ XIV');
});

test('nearestStreet và cityAt', () => {
  const st = [
    { n: 'A', g: [[21, 105.8, 21, 105.81]], box: [21, 105.8, 21, 105.81] },
    { n: 'B', g: [[21.001, 105.8, 21.001, 105.81]], box: [21.001, 105.8, 21.001, 105.81] },
  ];
  assert.equal(nearestStreet(st, 21.0008, 105.805, 40).n, 'B');
  assert.equal(nearestStreet(st, 21.0002, 105.805, 40).n, 'A');
  assert.equal(nearestStreet(st, 21.01, 105.805, 40), null);
  assert.equal(cityAt(21.03, 105.85), 'hn');
  assert.equal(cityAt(10.78, 106.7), 'hcm');
  assert.equal(cityAt(16.46, 107.59), null);
});

test('buildQuiz: mỗi người một câu, bỏ sự kiện và người không có ảnh lẫn mô tả', async () => {
  const { buildQuiz } = await import('../lib.js');
  const people = { Q1: { cat: 'vua', d: 'hoàng đế', y: '1385 – 1433', img: 'a.jpg' }, Q2: { cat: 'sukien', d: 'x' }, Q3: { cat: 'nguoi' } };
  const cities = {
    hn: { name: 'Hà Nội', streets: [{ n: 'Phố Lê Lợi', c: 'Lê Lợi', q: 'Q1' }, { n: 'Đường 30 Tháng 4', c: '30 Tháng 4', q: 'Q2' }, { n: 'Phố X', c: 'X', q: 'Q3' }] },
    hcm: { name: 'TP.HCM', streets: [{ n: 'Đường Lê Lợi', c: 'Lê Lợi', q: 'Q1' }] },
  };
  const q = buildQuiz(cities, people);
  assert.equal(q.length, 1);
  assert.deepEqual(q[0].c, ['Hà Nội', 'TP.HCM']);
  assert.equal(q[0].img, 'a.jpg');
});

test('loại truyện tranh, trò chơi, loạt phim dù Wikidata thiếu loại', async () => {
  const { rankCandidates, looksLikeWork } = await import('../lib.js');
  const manga = { id: 'Q8', labels: { vi: { value: 'Điện Biên Phủ' } }, descriptions: { en: { value: 'Japanese manga series' } }, claims: { P31: [claim('Q99999999')] } };
  const battle = { id: 'Q7', labels: { vi: { value: 'Điện Biên Phủ' } }, descriptions: { vi: { value: 'trận đánh năm 1954' } }, claims: { P31: [claim('Q178561')] }, sitelinks: { viwiki: {} } };
  assert.deepEqual(rankCandidates([manga, battle], 'Điện Biên Phủ', ['Q8', 'Q7']).map((e) => e.id), ['Q7']);
  assert.equal(looksLikeWork('2021 video game'), true);
  assert.equal(looksLikeWork('war film series'), true);
  assert.equal(looksLikeWork('filmmaker'), false);
  assert.equal(looksLikeWork('Song dynasty person'), false);
  assert.equal(looksLikeWork('chính sách Đổi Mới'), false);
});

test('loại phim, sách khỏi ứng viên; nhóm người (Hai Bà Trưng) là nhân vật', async () => {
  const { rankCandidates } = await import('../lib.js');
  const film = { id: 'Q9', labels: { vi: { value: 'Điện Biên Phủ' } }, descriptions: { en: { value: '1992 French film' } }, claims: { P31: [claim('Q11424')] } };
  assert.deepEqual(rankCandidates([film], 'Điện Biên Phủ', ['Q9']), []);
  assert.equal(categorize({ claims: { P31: [claim('Q16334295')] }, descriptions: { vi: { value: 'lãnh tụ khởi nghĩa' } } }), 'nguoi');
});

test('nomPlaces ghép theo mã đường, người, tên gần, và nơi ở gần', async () => {
  const { nomPlaces, findStreet } = await import('../data.js');
  const st = { w: 5, c: 'Quán Thánh', q: null, g: [[21.043, 105.836, 21.0432, 105.8365]] };
  const links = { noi: [
    { id: 'a', ten: 'Đền A', lat: 21.0431, lon: 105.8367, duong: [{ w: 99, c: 'Quán Thánh', loai: 'trang', vi_sao: 'trùng tên' }] },
    { id: 'b', ten: 'Chùa B', lat: 21.044, lon: 105.837, duong: [] },
    { id: 'c', ten: 'Đình C', lat: 20.9, lon: 105.9, duong: [{ w: 98, c: 'Quán Thánh', loai: 'trang', vi_sao: 'trùng tên ở xa' }] },
    { id: 'd', ten: 'Đình D', lat: 20.9, lon: 105.9, duong: [{ w: 5, c: 'Khác', loai: 'chung', vi_sao: 'ghi tay' }] },
  ] };
  const r = nomPlaces(links, st);
  assert.deepEqual(r.map((x) => [x.id, x.loai]), [['a', 'trang'], ['d', 'chung'], ['b', 'gan']]);
  assert.deepEqual(nomPlaces(null, st), []);
  assert.equal(findStreet([st], 5), st);
  assert.equal(findStreet([st], 6), null);
});
