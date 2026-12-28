// Các hàm thuần (không gọi mạng), dùng chung cho trang và cho kiểm thử.

const PREFIXES = [
  'đường phố', 'đại lộ', 'phố', 'đường', 'street', 'avenue',
];

// Tên không mang tên người hay sự kiện: ngõ, hẻm, quốc lộ, đường số...
const SKIP_START = /^(ngõ|ngách|hẻm|kiệt|kiet|hem|ngo|quốc lộ|tỉnh lộ|hương lộ|liên tỉnh lộ|cao tốc|đường tỉnh|đường huyện|đường số|đường dẫn|đường gom|cầu|nút giao|vòng xoay|vành đai|khu|tổ|xóm|thôn|ấp|lối)(?=\s|$)/iu;

export function norm(s) {
  return String(s || '').normalize('NFC').trim().replace(/\s+/g, ' ');
}

export function fold(s) {
  return norm(s).toLocaleLowerCase('vi');
}

// "Phố Lê Lợi" -> "Lê Lợi"; trả về null nếu tên không mang tên người/sự kiện.
export function honoreeFromName(name) {
  let n = norm(name);
  if (!n) return null;
  if (SKIP_START.test(n)) return null;
  const low = fold(n);
  for (const p of PREFIXES) {
    if (low.startsWith(p + ' ')) {
      n = n.slice(p.length).trim();
      break;
    }
  }
  if (!n) return null;
  // "3 Tháng 2", "30 Tháng 4": giữ lại vì là ngày lịch sử.
  if (/^\d{1,2}\s*tháng\s*\d{1,2}$/iu.test(n)) return n;
  // Chỉ có số hoặc mã như "D2", "N1", "số 7", "1A".
  if (/^(số\s*)?[a-z]?\d+[a-z]?(\s*[a-z]?\d*)?$/iu.test(n)) return null;
  if (!/\p{L}/u.test(n)) return null;
  return n;
}

export function escapeOverpassRegex(s) {
  return norm(s).replace(/[\\^$.|?*+()[\]{}"]/g, (c) => '\\' + c);
}

export function sameNameRegex(core) {
  return '^(Phố|Đường|Đại lộ|Đường phố)? ?' + escapeOverpassRegex(core) + '$';
}

export const HW = '[highway~"^(primary|secondary|tertiary|residential|trunk|unclassified|living_street|pedestrian|service|primary_link|secondary_link|tertiary_link|trunk_link|road)$"]';

export function nearbyQuery(lat, lon, radius = 30) {
  return `[out:json][timeout:25];way(around:${radius},${lat.toFixed(6)},${lon.toFixed(6)})${HW}[name];out tags geom;`;
}

// bbox: [south, west, north, east]
export function streetQuery(name, bbox) {
  const b = bbox.map((x) => x.toFixed(5)).join(',');
  const n = norm(name).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `[out:json][timeout:25];way(${b})${HW}["name"="${n}"];out tags geom;`;
}

export function searchQuery(text, bbox) {
  const b = bbox.map((x) => x.toFixed(5)).join(',');
  return `[out:json][timeout:25];way(${b})${HW}[name~"${escapeOverpassRegex(text)}",i];out tags center;`;
}

export function wayByIdQuery(id) {
  return `[out:json][timeout:25];way(${Number(id)});out tags geom;`;
}

// Các đường cùng tên trên cả nước, chia theo tỉnh/thành (admin_level=4 trong OSM).
export function sameNameQuery(core) {
  const re = sameNameRegex(core);
  return `[out:json][timeout:120];
area["ISO3166-1"="VN"][admin_level=2]->.vn;
rel(area.vn)[boundary=administrative][admin_level=4];
map_to_area->.provs;
foreach.provs->.p(
  way(area.p)${HW}[name~"${re}",i]->.w;
  make prov name=p.u(t["name"]),n=w.count(ways);
  out;
  .w out tags center;
);`;
}

// Gom kết quả sameNameQuery thành danh sách tỉnh, mỗi tỉnh một điểm đại diện.
export function parseSameName(json) {
  const out = [];
  let cur = null;
  const seen = new Set();
  for (const el of json.elements || []) {
    if (el.type === 'prov') {
      const n = Number(el.tags?.n || 0);
      cur = n > 0 ? { province: el.tags?.name || '?', ways: [], names: new Set() } : null;
      if (cur) out.push(cur);
    } else if (el.type === 'way' && cur && el.center) {
      if (seen.has(el.id)) continue;
      seen.add(el.id);
      cur.ways.push({ id: el.id, lat: el.center.lat, lon: el.center.lon });
      if (el.tags?.name) cur.names.add(el.tags.name);
    }
  }
  return out
    .filter((p) => p.ways.length)
    .map((p) => {
      const lat = p.ways.reduce((s, w) => s + w.lat, 0) / p.ways.length;
      const lon = p.ways.reduce((s, w) => s + w.lon, 0) / p.ways.length;
      // điểm đại diện: đoạn gần tâm nhất, để không rơi ra ngoài con đường
      let best = p.ways[0];
      let bd = Infinity;
      for (const w of p.ways) {
        const d = (w.lat - lat) ** 2 + (w.lon - lon) ** 2;
        if (d < bd) { bd = d; best = w; }
      }
      return { province: p.province, segments: p.ways.length, lat: best.lat, lon: best.lon, names: [...p.names] };
    })
    .sort((a, b) => a.province.localeCompare(b.province, 'vi'));
}

// Khoảng cách (mét, xấp xỉ) từ điểm tới một đoạn thẳng.
function segDist(lat, lon, a, b) {
  const k = Math.cos((lat * Math.PI) / 180) * 111320;
  const px = lon * k, py = lat * 110540;
  const ax = a.lon * k, ay = a.lat * 110540;
  const bx = b.lon * k, by = b.lat * 110540;
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function wayDistance(way, lat, lon) {
  const g = way.geometry || [];
  if (g.length === 1) return segDist(lat, lon, g[0], g[0]);
  let best = Infinity;
  for (let i = 1; i < g.length; i++) best = Math.min(best, segDist(lat, lon, g[i - 1], g[i]));
  return best;
}

export function nearestWay(elements, lat, lon) {
  let best = null, bd = Infinity;
  for (const el of elements || []) {
    if (el.type !== 'way' || !el.tags?.name || !el.geometry) continue;
    const d = wayDistance(el, lat, lon);
    if (d < bd) { bd = d; best = el; }
  }
  return best;
}

// Mã Wikidata do người đóng góp OSM gắn: name:etymology:wikidata="Q123;Q456"
export function etymologyIds(tags) {
  const v = tags?.['name:etymology:wikidata'] || tags?.['subject:wikidata'] || '';
  return v.split(/[;,\s]+/).filter((x) => /^Q\d+$/.test(x));
}

const PLACE_TYPES = new Set([
  'Q79007', 'Q34442', 'Q83620', 'Q174782', 'Q2143825', 'Q1251403', 'Q515', 'Q486972',
  'Q1549591', 'Q15284', 'Q4022', 'Q8502', 'Q41176', 'Q3914', 'Q16917', 'Q23413',
  'Q12280', 'Q2319498', 'Q3957', 'Q532', 'Q5119', 'Q1637706', 'Q6256', 'Q7275',
  'Q1093829', 'Q2983893', 'Q62049',
]);
const BAD_TYPES = new Set([
  'Q4167410', 'Q13406463', 'Q101352', 'Q202444', 'Q11266439', 'Q4167836',
  // tác phẩm, tổ chức, loài: không phải thứ tên đường mang
  'Q11424', 'Q24862', 'Q7725634', 'Q571', 'Q47461344', 'Q7366', 'Q482994', 'Q134556', 'Q5398426', 'Q21191270',
  'Q13442814', 'Q4830453', 'Q43229', 'Q215380', 'Q41298', 'Q1002697', 'Q11032', 'Q16521', 'Q7187', 'Q8054', 'Q105543609',
  // truyện tranh, trò chơi, loạt phim
  'Q21198342', 'Q8274', 'Q1004', 'Q747381', 'Q7889', 'Q24856', 'Q63952888', 'Q202866', 'Q277759',
]);

// Mô tả cho thấy đây là một tác phẩm (phim, truyện, trò chơi...), dùng khi Wikidata thiếu loại.
const WORK_DESC = /(^|[^a-z])(manga|anime|film|films|movie|video game|novel|album|television|tv series|comic|comics|book|opera|painting|phim|truyen tranh|tieu thuyet|tro choi|bai hat)([^a-z]|$)/;
export function looksLikeWork(desc) {
  return WORK_DESC.test(fold(desc || ''));
}

function claimIds(entity, prop) {
  return (entity.claims?.[prop] || [])
    .map((c) => c.mainsnak?.datavalue?.value?.id)
    .filter(Boolean);
}

export function entityLabel(entity) {
  return entity.labels?.vi?.value || entity.labels?.en?.value || entity.id;
}

export function entityDescription(entity) {
  return entity.descriptions?.vi?.value || entity.descriptions?.en?.value || '';
}

export function isHuman(entity) {
  return claimIds(entity, 'P31').includes('Q5');
}

function year(entity, prop) {
  const t = entity.claims?.[prop]?.[0]?.mainsnak?.datavalue?.value?.time;
  if (!t) return null;
  const m = /^([+-])0*(\d+)-/.exec(t);
  if (!m) return null;
  return (m[1] === '-' ? '-' : '') + m[2];
}

export function lifeYears(entity) {
  const b = year(entity, 'P569');
  const d = year(entity, 'P570');
  if (!b && !d) return '';
  const f = (y) => (y && y.startsWith('-') ? y.slice(1) + ' TCN' : y || '?');
  return `${f(b)} – ${d ? f(d) : ''}`.trim();
}

// Chấm điểm một ứng viên Wikidata cho tên đường. Điểm <= 0 thì bỏ.
export function scoreCandidate(entity, core, rank = 0) {
  if (!entity || entity.missing !== undefined) return -100;
  const types = claimIds(entity, 'P31');
  if (types.some((t) => BAD_TYPES.has(t))) return -100;
  if (types.some((t) => PLACE_TYPES.has(t))) return -50;
  let s = 0;
  const human = types.includes('Q5');
  if (!human && looksLikeWork(entityDescription(entity))) return -100;
  if (human) s += 10;
  if (entity.sitelinks?.viwiki) s += 3;
  const want = fold(core);
  const names = [
    ...Object.values(entity.labels || {}).map((l) => l.value),
    ...Object.values(entity.aliases || {}).flat().map((a) => a.value),
  ].map(fold);
  if (names.includes(want)) s += 4;
  const desc = fold(entityDescription(entity));
  if (/(^|[\s,(])(đường|phố|street|road|avenue)(?=[\s,.)]|$)/u.test(desc)) s -= 6;
  if (!human && entity.claims?.P625 && !entity.claims?.P585 && !entity.claims?.P580) s -= 8;
  if (claimIds(entity, 'P27').includes('Q881')) s += 1;
  s -= rank * 0.5; // giữ thứ tự tìm kiếm của Wikidata khi ngang điểm
  return s;
}

export function rankCandidates(entities, core, searchOrder = []) {
  const order = new Map(searchOrder.map((id, i) => [id, i]));
  return entities
    .map((e) => ({ e, score: scoreCandidate(e, core, order.get(e.id) ?? 9) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.e);
}

export function wikiUrl(title, lang = 'vi') {
  return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

// ---------- dùng cho dữ liệu dựng sẵn ----------

export function yearOf(entity, prop) {
  const t = entity?.claims?.[prop]?.[0]?.mainsnak?.datavalue?.value?.time;
  const m = t && /^([+-])0*(\d+)-/.exec(t);
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * Number(m[2]);
}

export const CATEGORIES = [
  { id: 'vua', name: 'Vua chúa, hoàng tộc', color: '#b8860b' },
  { id: 'tuong', name: 'Tướng lĩnh, anh hùng', color: '#c0392b' },
  { id: 'van', name: 'Nhà văn, nhà thơ, nghệ sĩ', color: '#8e44ad' },
  { id: 'khoahoc', name: 'Nhà khoa học, thầy thuốc, nhà giáo', color: '#16a085' },
  { id: 'chinhtri', name: 'Nhà cách mạng, chính khách', color: '#2c6fbb' },
  { id: 'nguoi', name: 'Nhân vật khác', color: '#7f8c8d' },
  { id: 'sukien', name: 'Sự kiện, khái niệm', color: '#e67e22' },
];

const OCC = {
  vua: ['Q116', 'Q39018', 'Q2304859', 'Q12097'],
  tuong: ['Q189290', 'Q83460', 'Q47064', 'Q4991371', 'Q1402561', 'Q10669499'],
  van: ['Q36180', 'Q49757', 'Q482980', 'Q6625963', 'Q1028181', 'Q639669', 'Q36834', 'Q177220', 'Q33999'],
  khoahoc: ['Q901', 'Q170790', 'Q169470', 'Q39631', 'Q1622272', 'Q593644', 'Q37226', 'Q1650915', 'Q11063', 'Q2374149'],
  chinhtri: ['Q3242115', 'Q82955', 'Q193391', 'Q1734662', 'Q1930187'],
};
const DESC = [
  ['vua', /(^|\s)(vua|hoàng đế|hoàng hậu|thái hậu|chúa|công chúa|hoàng tử|thái tử|quốc vương|thái thượng hoàng|monarch|emperor|king|queen)(\s|,|$)/u],
  ['tuong', /(tướng|thống chế|anh hùng|liệt sĩ|nữ tướng|chỉ huy|quân sự|general|military)/u],
  ['van', /(nhà văn|nhà thơ|thi sĩ|văn sĩ|nhạc sĩ|họa sĩ|hoạ sĩ|nghệ sĩ|soạn giả|writer|poet|composer|painter)/u],
  ['khoahoc', /(nhà khoa học|nhà toán học|nhà vật lý|nhà hóa học|bác sĩ|thầy thuốc|danh y|nhà giáo|nhà sử học|học giả|nhà bác học|scientist|physician|mathematician)/u],
  ['chinhtri', /(cách mạng|chính trị|chính khách|bộ trưởng|thủ tướng|chủ tịch|tổng bí thư|politician|revolutionary)/u],
];

function ids(entity, prop) {
  return (entity?.claims?.[prop] || []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
}

const GROUPS = ['Q16334295', 'Q16979650', 'Q14073567'];
export function categorize(entity) {
  const types = ids(entity, 'P31');
  if (!types.includes('Q5') && !types.some((t) => GROUPS.includes(t))) return 'sukien';
  const occ = new Set(ids(entity, 'P106'));
  const desc = fold(entityDescription(entity));
  for (const [cat, re] of DESC) if (re.test(desc)) return cat;
  for (const cat of ['vua', 'tuong', 'van', 'khoahoc', 'chinhtri']) if (OCC[cat].some((q) => occ.has(q))) return cat;
  return 'nguoi';
}

export function isFemale(entity) {
  return ids(entity, 'P21').some((q) => q === 'Q6581072' || q === 'Q1052281');
}

// Thế kỷ: số âm là trước công nguyên. Người: theo năm sinh, không có thì năm mất trừ 50.
export function centuryOf(birth, death, when) {
  let y = birth ?? (death != null ? death - 50 : when);
  if (y == null) return null;
  if (y === 0) y = 1;
  return y > 0 ? Math.floor((y - 1) / 100) + 1 : -(Math.floor((-y - 1) / 100) + 1);
}

export function romanCentury(c) {
  if (c == null) return '?';
  const r = (n) => [['M', 1000], ['CM', 900], ['D', 500], ['CD', 400], ['C', 100], ['XC', 90], ['L', 50], ['XL', 40], ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]]
    .reduce((s, [k, v]) => { while (n >= v) { s += k; n -= v; } return s; }, '');
  return c > 0 ? 'Thế kỷ ' + r(c) : 'Thế kỷ ' + r(-c) + ' TCN';
}

// Rút gọn đường gấp khúc (Douglas–Peucker), toạ độ [[lat,lon],...]
export function simplify(pts, tol = 0.00004) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let md = 0, mi = -1;
    const [ay, ax] = pts[a], [by, bx] = pts[b];
    const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [py, px] = pts[i];
      let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
      t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// Gom kết quả Overpass (way có tags, geometry) thành danh sách đường theo tên.
export function groupStreets(elements) {
  const by = new Map();
  for (const el of elements || []) {
    if (el.type !== 'way' || !el.tags?.name || !el.geometry) continue;
    const name = norm(el.tags.name);
    const core = honoreeFromName(name);
    if (!core) continue;
    let s = by.get(name);
    if (!s) { s = { n: name, c: core, w: el.id, g: [] }; by.set(name, s); }
    const q = etymologyIds(el.tags)[0];
    if (q && !s.q) s.q = q;
    const pts = simplify(el.geometry.map((p) => [p.lat, p.lon]));
    s.g.push(pts.flatMap(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]));
  }
  return [...by.values()];
}

// Kết quả truy vấn gom tên theo tỉnh: phần tử "prov" rồi các phần tử "n" (name, c).
export function parseNameCounts(json) {
  const out = new Map();
  let prov = null;
  for (const el of json.elements || []) {
    if (el.type === 'prov') prov = el.tags?.name || '?';
    else if (el.type === 'n' && prov) {
      const core = honoreeFromName(el.tags?.name);
      if (!core) continue;
      const key = fold(core);
      const m = out.get(key) || new Map();
      m.set(prov, (m.get(prov) || 0) + Number(el.tags?.c || 0));
      out.set(key, m);
    }
  }
  return out;
}

export function personRecord(entity, source) {
  const birth = yearOf(entity, 'P569');
  const death = yearOf(entity, 'P570');
  const when = yearOf(entity, 'P585') ?? yearOf(entity, 'P580');
  const img = entity.claims?.P18?.[0]?.mainsnak?.datavalue?.value || null;
  const r = {
    l: entityLabel(entity), d: entityDescription(entity), y: lifeYears(entity),
    cat: categorize(entity), cen: centuryOf(birth, death, when), s: source,
  };
  if (isFemale(entity)) r.f = 1;
  if (img) r.img = img;
  if (entity.sitelinks?.viwiki?.title) r.wp = entity.sitelinks.viwiki.title;
  return r;
}

export function commonsThumb(file, width = 160) {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=${width}`;
}

// Câu đố: người có tên đường, có ảnh hoặc mô tả. Mỗi người một câu, ghi một tên đường mẫu.
export function buildQuiz(cities, people) {
  const out = new Map();
  for (const c of Object.values(cities)) {
    for (const st of c.streets) {
      const p = st.q && people[st.q];
      if (!p || p.cat === 'sukien' || (!p.img && !p.d)) continue;
      const e = out.get(st.q);
      if (e) { if (!e.c.includes(c.name)) e.c.push(c.name); continue; }
      const r = { a: st.c, n: st.n, c: [c.name], d: p.d, y: p.y };
      if (p.img) r.img = p.img;
      if (p.wp) r.wp = p.wp;
      out.set(st.q, r);
    }
  }
  return [...out.values()];
}
