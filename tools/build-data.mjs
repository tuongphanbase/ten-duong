// Dựng sẵn dữ liệu cho trang: chạy mỗi tuần trên GitHub Actions.
// Gọi máy chủ ít và có nghỉ: 2 truy vấn Overpass cho hai thành phố, 1 truy vấn gom tên cả nước,
// rồi Wikipedia/Wikidata theo lô 50 tên một lần.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import {
  HW, groupStreets, parseNameCounts, personRecord, scoreCandidate, rankCandidates, fold,
} from '../lib.js';

const UA = 'ten-duong-data/1.0 (https://github.com/tuongphanbase/ten-duong)';
const OVERPASS = 'https://overpass-api.de/api/interpreter';
const CITIES = {
  hn: { name: 'Hà Nội', area: '(area["ISO3166-2"="VN-HN"];area[boundary=administrative][admin_level=4]["name"~"^(Thành phố )?Hà Nội$"];)->.a;' },
  hcm: { name: 'TP.HCM', area: '(area["ISO3166-2"="VN-SG"];area[boundary=administrative][admin_level=4]["name"~"^(Thành phố )?Hồ Chí Minh$"];)->.a;' },
};
const OUT = new URL('../data/', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function get(url, opts = {}, tries = 2) {
  for (let i = 0; i < tries; i++) {
    const r = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
    if (r.ok) return r.json();
    log('lỗi', r.status, String(url).slice(0, 80));
    if (i + 1 < tries && (r.status === 429 || r.status >= 500)) await sleep(90000);
    else throw new Error(`HTTP ${r.status} ${String(url).slice(0, 80)}`);
  }
}

const overpass = (q) => get(OVERPASS, { method: 'POST', body: new URLSearchParams({ data: q }) });

async function wikiPages(titles) {
  const u = new URL('https://vi.wikipedia.org/w/api.php');
  Object.entries({ action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'pageprops', ppprop: 'wikibase_item|disambiguation', titles: titles.join('|') })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  const j = await get(u);
  const map = (list) => new Map((list || []).map((x) => [x.from, x.to]));
  const norm = map(j.query?.normalized), redir = map(j.query?.redirects);
  const pages = new Map((j.query?.pages || []).map((p) => [p.title, p]));
  const out = new Map();
  for (const t of titles) {
    let f = norm.get(t) || t;
    f = redir.get(f) || f;
    const p = pages.get(f);
    if (p && !p.missing && p.pageprops?.wikibase_item && p.pageprops.disambiguation === undefined) out.set(t, p.pageprops.wikibase_item);
  }
  return out;
}

async function entities(ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const u = new URL('https://www.wikidata.org/w/api.php');
    Object.entries({ action: 'wbgetentities', format: 'json', ids: ids.slice(i, i + 50).join('|'), props: 'labels|aliases|descriptions|claims|sitelinks', languages: 'vi|en', sitefilter: 'viwiki' })
      .forEach(([k, v]) => u.searchParams.set(k, v));
    const j = await get(u);
    for (const [id, e] of Object.entries(j.entities || {})) if (!e.missing) out.set(id, e);
    await sleep(1000);
  }
  return out;
}

async function search(core) {
  const u = new URL('https://www.wikidata.org/w/api.php');
  Object.entries({ action: 'wbsearchentities', format: 'json', search: core, language: 'vi', uselang: 'vi', type: 'item', limit: '8' })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  const j = await get(u);
  return (j.search || []).map((x) => x.id);
}

async function readOld(name) {
  try { return JSON.parse(await readFile(new URL(name, OUT), 'utf8')); } catch { return null; }
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const cityStreets = {};
  for (const [key, c] of Object.entries(CITIES)) {
    log('Overpass', c.name);
    const j = await overpass(`[out:json][timeout:600];${c.area}way(area.a)${HW}[name];out tags geom;`);
    cityStreets[key] = groupStreets(j.elements);
    log(c.name, j.elements.length, 'đoạn,', cityStreets[key].length, 'tên đường');
    if (cityStreets[key].length < 200) throw new Error(`${c.name}: quá ít đường (${cityStreets[key].length}), không ghi đè dữ liệu cũ`);
    await sleep(60000);
  }

  // Nhân vật: thẻ OSM trước, rồi tên bài Wikipedia, cuối cùng tìm trên Wikidata.
  const all = Object.values(cityStreets).flat();
  const cores = [...new Set(all.filter((s) => !s.q).map((s) => s.c))];
  const tagged = [...new Set(all.filter((s) => s.q).map((s) => s.q))];
  log(cores.length, 'tên cần tìm,', tagged.length, 'mục có thẻ OSM');

  const coreToQ = new Map();
  for (let i = 0; i < cores.length; i += 50) {
    const m = await wikiPages(cores.slice(i, i + 50));
    for (const [t, q] of m) coreToQ.set(t, q);
    await sleep(1000);
  }
  const ents = await entities([...new Set([...coreToQ.values(), ...tagged])]);

  const people = {};
  const match = new Map();
  for (const q of tagged) if (ents.has(q)) people[q] = personRecord(ents.get(q), 'osm');
  const needSearch = [];
  for (const core of cores) {
    const q = coreToQ.get(core);
    const e = q && ents.get(q);
    if (e && scoreCandidate(e, core) > 0) match.set(core, q);
    else if (!q) needSearch.push(core);
  }
  log(match.size, 'khớp theo tên bài,', needSearch.length, 'tên tìm thêm');
  const MAX_SEARCH = 400;
  for (const core of needSearch.slice(0, MAX_SEARCH)) {
    const order = await search(core);
    await sleep(700);
    if (!order.length) continue;
    const es = await entities(order.filter((id) => !ents.has(id)));
    for (const [id, e] of es) ents.set(id, e);
    const best = rankCandidates(order.map((id) => ents.get(id)).filter(Boolean), core, order)[0];
    if (best) match.set(core, best.id);
  }
  for (const [, q] of match) if (!people[q] && ents.has(q)) people[q] = personRecord(ents.get(q), 'auto');

  for (const list of Object.values(cityStreets)) {
    for (const s of list) {
      if (s.q && people[s.q]) s.s = 'osm';
      else { delete s.q; const q = match.get(s.c); if (q) { s.q = q; s.s = 'auto'; } }
    }
  }

  // Đường cùng tên trên cả nước: một truy vấn gom tên theo tỉnh, lỗi thì giữ bản cũ.
  let same = await readOld('same.json');
  let sameOk = false;
  try {
    await sleep(60000);
    log('Overpass gom tên cả nước');
    const j = await overpass(`[out:json][timeout:1200];area["ISO3166-1"="VN"][admin_level=2]->.vn;rel(area.vn)[boundary=administrative][admin_level=4];map_to_area->.provs;foreach.provs->.p(make prov name=p.u(t["name"]);out;way(area.p)${HW}[name];for(t["name"])(make n name=_.val,c=count(ways);out;););`);
    const counts = parseNameCounts(j);
    const want = new Set(all.map((s) => fold(s.c)));
    same = {};
    for (const [k, m] of counts) if (want.has(k)) same[k] = [...m].sort((a, b) => b[1] - a[1]);
    sameOk = Object.keys(same).length > 0;
    if (!sameOk) same = (await readOld('same.json')) || {};
  } catch (e) {
    log('gom tên cả nước lỗi, giữ bản cũ:', e.message);
  }

  for (const [key, list] of Object.entries(cityStreets)) {
    await writeFile(new URL(`streets-${key}.json`, OUT), JSON.stringify({ city: key, streets: list }));
  }
  await writeFile(new URL('people.json', OUT), JSON.stringify(people));
  await writeFile(new URL('same.json', OUT), JSON.stringify(same || {}));
  const meta = {
    built: new Date().toISOString(),
    cities: Object.fromEntries(Object.entries(cityStreets).map(([k, l]) => [k, { name: CITIES[k].name, streets: l.length, matched: l.filter((s) => s.q).length }])),
    people: Object.keys(people).length,
    sameUpdated: sameOk,
  };
  await writeFile(new URL('meta.json', OUT), JSON.stringify(meta, null, 1));
  log('xong', JSON.stringify(meta));
}

main().catch((e) => { console.error(e); process.exit(1); });
