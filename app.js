import {
  norm, honoreeFromName, nearbyQuery, streetQuery, searchQuery, sameNameQuery,
  parseSameName, nearestWay, wayByIdQuery, etymologyIds, rankCandidates, entityLabel,
  entityDescription, isHuman, lifeYears, wikiUrl,
  commonsThumb, CATEGORIES, romanCentury,
} from './lib.js?v=11';
import { loadBase, loadCity, cityAt, nearestStreet, sameNameList, toLatLngs, data, nomPlaces, findStreet, nearestPoint } from './data.js?v=11';

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const WD = 'https://www.wikidata.org/w/api.php';
const NOM = 'https://tuongphanbase.github.io/ban-do-chu-nom/';
const CITIES = {
  hn: { c: [21.0285, 105.8542], z: 15 },
  hcm: { c: [10.7769, 106.7009], z: 15 },
};
const MIN_ZOOM = 14;
const CACHE_DAYS = 7;

const map = L.map('map', { zoomControl: true }).setView(CITIES.hn.c, CITIES.hn.z);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);

const streetLayer = L.layerGroup().addTo(map);
const otherLayer = L.layerGroup().addTo(map);
const panel = document.getElementById('panel-body');
let requestId = 0;

// ---------- tiện ích ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function cacheGet(key) {
  try {
    const v = JSON.parse(localStorage.getItem('td:' + key));
    if (v && Date.now() - v.t < CACHE_DAYS * 864e5) return v.d;
  } catch { /* bỏ qua */ }
  return undefined;
}
function cacheSet(key, d) {
  try { localStorage.setItem('td:' + key, JSON.stringify({ t: Date.now(), d })); } catch { /* đầy bộ nhớ thì thôi */ }
}

// Mỗi lần bấm mới thì huỷ các lời gọi cũ còn đang chờ, để không gọi máy chủ thừa.
let ctrl = new AbortController();
function newRequest() {
  ctrl.abort();
  ctrl = new AbortController();
  return ++requestId;
}

class Superseded extends Error {}

// fetch có thời hạn chờ; quá hạn thì báo lỗi rõ ràng thay vì quay mãi.
async function timedFetch(url, opts, ms, label) {
  const local = new AbortController();
  const outer = ctrl.signal;
  if (outer.aborted) throw new Superseded();
  const onAbort = () => local.abort();
  outer.addEventListener('abort', onAbort, { once: true });
  const t = setTimeout(() => local.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: local.signal });
  } catch (e) {
    if (outer.aborted) throw new Superseded();
    if (local.signal.aborted) throw new Error(`${label} quá ${Math.round(ms / 1000)} giây không trả lời`);
    throw new Error(`${label}: ${e.message}`);
  } finally {
    clearTimeout(t);
    outer.removeEventListener('abort', onAbort);
  }
}

// Gọi tối đa hai máy chủ Overpass; máy chủ vừa lỗi thì để xuống cuối lần sau.
async function overpass(q, ms = 30000) {
  const errs = [];
  const order = [...OVERPASS].sort((a, b) => (badServer.get(a) || 0) - (badServer.get(b) || 0)).slice(0, 2);
  for (const url of order) {
    const host = new URL(url).host;
    try {
      const r = await timedFetch(url, { method: 'POST', body: new URLSearchParams({ data: q }) }, ms, host);
      if (!r.ok) throw new Error(`${host} trả lỗi ${r.status}`);
      const j = await r.json();
      badServer.delete(url);
      return j;
    } catch (e) {
      if (e instanceof Superseded) throw e;
      badServer.set(url, Date.now());
      errs.push(e.message);
    }
  }
  throw new Error('máy chủ OpenStreetMap không trả lời: ' + errs.join('; '));
}
const badServer = new Map();

async function wd(params) {
  const u = new URL(WD);
  for (const [k, v] of Object.entries({ format: 'json', origin: '*', ...params })) u.searchParams.set(k, v);
  const r = await timedFetch(u, {}, 15000, 'Wikidata');
  if (!r.ok) throw new Error('Wikidata trả lỗi ' + r.status);
  return r.json();
}

async function wikiSummary(title) {
  const key = 'wp:' + title;
  const c = cacheGet(key);
  if (c !== undefined) return c;
  const r = await timedFetch('https://vi.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')), {}, 15000, 'Wikipedia');
  const d = r.ok ? await r.json() : null;
  const out = d ? { extract: d.extract, thumb: d.thumbnail?.source || null } : null;
  if (r.ok || r.status === 404) cacheSet(key, out);
  return out;
}

// Tìm nhân vật/sự kiện cho một tên đường.
async function findHonoree(core, tags) {
  const tagged = etymologyIds(tags);
  const key = 'who:' + (tagged.join(',') || core);
  const c = cacheGet(key);
  if (c !== undefined) return c;

  let ids = tagged;
  let source = 'osm';
  let order = [];
  if (!ids.length) {
    source = 'auto';
    const s = await wd({ action: 'wbsearchentities', search: core, language: 'vi', uselang: 'vi', type: 'item', limit: '12' });
    order = (s.search || []).map((x) => x.id);
    ids = order;
  }
  if (!ids.length) { cacheSet(key, null); return null; }
  const g = await wd({ action: 'wbgetentities', ids: ids.join('|'), props: 'labels|aliases|descriptions|claims|sitelinks', languages: 'vi|en', sitefilter: 'viwiki' });
  const ents = ids.map((id) => g.entities?.[id]).filter(Boolean);
  const ranked = source === 'osm' ? ents : rankCandidates(ents, core, order);
  if (!ranked.length) { cacheSet(key, null); return null; }
  const pack = (e) => ({
    id: e.id, label: entityLabel(e), desc: entityDescription(e), human: isHuman(e),
    years: lifeYears(e), viwiki: e.sitelinks?.viwiki?.title || null,
  });
  const out = { source, main: ranked.slice(0, source === 'osm' ? ranked.length : 1).map(pack), others: source === 'osm' ? [] : ranked.slice(1, 4).map(pack) };
  cacheSet(key, out);
  return out;
}

// ---------- hiển thị ----------
function viewBbox(pad = 0) {
  const b = map.getBounds().pad(pad);
  return [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
}

function drawStreet(ways) {
  streetLayer.clearLayers();
  for (const w of ways) {
    if (!w.geometry) continue;
    L.polyline(w.geometry.map((p) => [p.lat, p.lon]), { color: '#d2401f', weight: 7, opacity: 0.85 }).addTo(streetLayer);
  }
}

async function personHtml(p) {
  let sum = null;
  if (p.viwiki) { try { sum = await wikiSummary(p.viwiki); } catch { sum = null; } }
  const thumb = sum?.thumb || (p.img ? commonsThumb(p.img) : null);
  const img = thumb ? `<img src="${esc(thumb)}" alt="">` : '';
  const links = [
    p.viwiki ? `<a href="${esc(wikiUrl(p.viwiki))}" target="_blank" rel="noopener">Đọc trên Wikipedia</a>` : '',
    `<a href="https://www.wikidata.org/wiki/${esc(p.id)}" target="_blank" rel="noopener">Wikidata</a>`,
  ].filter(Boolean).join(' · ');
  return `<div class="who">${img}<div>
      <div class="name">${esc(p.label)}</div>
      ${p.years ? `<div class="years">${esc(p.years)}</div>` : ''}
      ${p.desc ? `<div class="desc">${esc(p.desc)}</div>` : ''}
    </div></div>
    ${sum?.extract ? `<p class="extract">${esc(sum.extract)}</p>` : ''}
    <div class="small">${links}</div>`;
}

async function showStreet(way, myId) {
  const name = way.tags.name;
  const core = honoreeFromName(name);
  panel.innerHTML = `<h2>${esc(name)}</h2><div id="who"><span class="spin"></span>Đang tìm tên đường mang tên ai…</div><div id="same"></div>`;
  const whoEl = panel.querySelector('#who');
  const sameEl = panel.querySelector('#same');

  if (!core) {
    whoEl.innerHTML = '<p class="hint">Tên đường này không mang tên người hay sự kiện (ví dụ đường số, ngõ, quốc lộ).</p>';
    return;
  }

  try {
    const who = await findHonoree(core, way.tags);
    if (myId !== requestId) return;
    if (!who) {
      whoEl.innerHTML = `<p class="hint">Chưa tìm thấy "${esc(core)}" trên Wikidata. Có thể tên đường đặt theo địa danh, hoặc Wikidata chưa có mục này.</p>`;
    } else {
      const badge = who.source === 'osm'
        ? '<span class="badge osm">Gắn sẵn trong OpenStreetMap</span>'
        : '<span class="badge auto">Khớp tự động theo tên, chưa kiểm, có thể sai</span>';
      const mains = await Promise.all(who.main.map(personHtml));
      if (myId !== requestId) return;
      let html = `<h3>Tên đường mang</h3>${badge}${mains.join('<hr>')}`;
      if (who.others.length) {
        html += `<h3>Có thể là người khác</h3><ul class="list">${who.others.map((o) => `<li><a href="https://www.wikidata.org/wiki/${esc(o.id)}" target="_blank" rel="noopener">${esc(o.label)}</a>${o.desc ? ` <span class="small">${esc(o.desc)}</span>` : ''}</li>`).join('')}</ul>`;
      }
      whoEl.innerHTML = html;
    }
  } catch (e) {
    if (e instanceof Superseded) return;
    console.error(e);
    if (myId === requestId) whoEl.innerHTML = `<p class="err">Không tải được thông tin nhân vật (${esc(e.message)}). Bấm lại con đường sau ít phút.</p>`;
  }

  if (myId !== requestId) return;
  const cached = cacheGet('same:' + core);
  if (cached !== undefined) { showSameName(core, sameEl, myId); return; }
  sameEl.innerHTML = `<h3>Đường cùng tên ở nơi khác</h3><button id="find-same">Tìm đường "${esc(core)}" trên cả nước</button> <span class="small">có thể mất tới một phút</span>`;
  sameEl.querySelector('#find-same').addEventListener('click', () => showSameName(core, sameEl, requestId));
}

async function showSameName(core, el, myId) {
  el.innerHTML = `<h3>Đường cùng tên ở nơi khác</h3><p class="small"><span class="spin"></span>Đang tìm trên cả nước, có thể mất tới một phút…</p>`;
  const key = 'same:' + core;
  let list = cacheGet(key);
  try {
    if (list === undefined) {
      list = parseSameName(await overpass(sameNameQuery(core), 130000));
      cacheSet(key, list);
    }
  } catch (e) {
    if (e instanceof Superseded) return;
    console.error(e);
    if (myId === requestId) el.innerHTML = `<h3>Đường cùng tên ở nơi khác</h3><p class="err">Máy chủ đang bận hoặc lỗi (${esc(e.message)}). Bấm lại con đường sau ít phút.</p>`;
    return;
  }
  if (myId !== requestId) return;
  otherLayer.clearLayers();
  if (!list.length) {
    el.innerHTML = `<h3>Đường cùng tên ở nơi khác</h3><p class="hint">Không thấy đường nào khác tên "${esc(core)}" trong dữ liệu OpenStreetMap.</p>`;
    return;
  }
  for (const p of list) {
    L.circleMarker([p.lat, p.lon], { radius: 6, color: '#7a2e1d', fillColor: '#f2a65a', fillOpacity: 0.9 })
      .bindTooltip(`${p.province}: ${p.segments} đoạn`).addTo(otherLayer);
  }
  el.innerHTML = `<h3>Đường cùng tên ở nơi khác</h3>
    <p class="small">${list.length} tỉnh, thành có đường tên "${esc(core)}" trong OpenStreetMap. Số đoạn là số mảnh đường trong dữ liệu, không phải số con đường.</p>
    <ul class="list">${list.map((p, i) => `<li><button data-i="${i}">${esc(p.province)}</button> <span class="small">${p.segments} đoạn</span></li>`).join('')}</ul>`;
  el.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', () => {
    const p = list[Number(b.dataset.i)];
    map.setView([p.lat, p.lon], 15);
  }));
}

// ---------- dữ liệu dựng sẵn ----------
function drawStatic(street) {
  drawStreet(street.g.map((g) => ({ geometry: toLatLngs(g).map(([lat, lon]) => ({ lat, lon })) })));
}

function sameHtml(core) {
  const list = sameNameList(core);
  if (!list) return '';
  const total = list.reduce((s, [, c]) => s + c, 0);
  return `<h3>Đường cùng tên ở nơi khác</h3>
    <p class="small">${list.length} tỉnh, thành có đường tên "${esc(core)}" (${total} đoạn trong OpenStreetMap). Số đoạn là số mảnh đường trong dữ liệu, không phải số con đường.</p>
    <ul class="list">${list.map(([p, c]) => `<li>${esc(p)} <span class="small">${c} đoạn</span></li>`).join('')}</ul>
    <p><button id="same-map">Hiện các đường này trên bản đồ</button></p>`;
}

async function showStatic(street, myId) {
  showingOverview = false;
  drawStatic(street);
  const p = street.q ? data.people[street.q] : null;
  const built = data.meta?.built ? new Date(data.meta.built).toLocaleDateString('vi-VN') : '';
  panel.innerHTML = `<p class="small"><button id="back">← Tổng quan</button></p><h2>${esc(street.n)}</h2><div id="who"></div><div id="nom"></div><div id="same">${sameHtml(street.c)}</div>
    <p class="small">Dữ liệu dựng sẵn ngày ${esc(built)}, cập nhật mỗi tuần.</p>`;
  const whoEl = panel.querySelector('#who');
  showNom(street, panel.querySelector('#nom'), myId);
  panel.querySelector('#back').addEventListener('click', showOverview);
  const sameBtn = panel.querySelector('#same-map');
  if (sameBtn) sameBtn.addEventListener('click', () => showSameName(street.c, panel.querySelector('#same'), requestId));
  if (!sameHtml(street.c)) {
    const sameEl = panel.querySelector('#same');
    sameEl.innerHTML = `<h3>Đường cùng tên ở nơi khác</h3><button id="find-same">Tìm đường "${esc(street.c)}" trên cả nước</button>`;
    sameEl.querySelector('#find-same').addEventListener('click', () => showSameName(street.c, sameEl, requestId));
  }
  if (!p) {
    whoEl.innerHTML = `<p class="hint">Chưa tìm thấy "${esc(street.c)}" là người hay sự kiện nào trên Wikidata. Có thể tên đường đặt theo địa danh.</p>${osmEditHtml(street, null)}`;
    return;
  }
  const badge = p.s === 'osm'
    ? '<span class="badge osm">Gắn sẵn trong OpenStreetMap</span>'
    : '<span class="badge auto">Khớp tự động theo tên, chưa kiểm, có thể sai</span>';
  whoEl.innerHTML = `<h3>Tên đường mang</h3>${badge}<p class="small"><span class="spin"></span>Đang tải tóm tắt…</p>`;
  let html;
  try {
    html = await personHtml({ id: street.q, label: p.l, desc: p.d, years: p.y, viwiki: p.wp, img: p.img });
  } catch (e) {
    if (e instanceof Superseded) return;
    html = `<div class="who"><div><div class="name">${esc(p.l)}</div><div class="years">${esc(p.y)}</div><div class="desc">${esc(p.d)}</div></div></div>`;
  }
  if (myId !== requestId) return;
  whoEl.innerHTML = `<h3>Tên đường mang</h3>${badge}${html}<div id="extra"></div>`;
  afterPerson(street, p, whoEl.querySelector('#extra'));
}

// ---------- nối với Bản đồ chữ Nôm (đình chùa có hoành phi, câu đối) ----------
let nomLinks = null;
function loadNom() {
  if (!nomLinks) nomLinks = fetch(NOM + 'lien-ket.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return nomLinks;
}
const meters = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

async function showNom(street, el, myId) {
  if (!el) return;
  const list = nomPlaces(await loadNom(), street);
  if (myId !== requestId || !list.length) return;
  el.innerHTML = `<h3>Trên Bản đồ chữ Nôm</h3><ul class="list">${list.map((p) => `<li><a href="${NOM}#${esc(p.id)}" target="_blank" rel="noopener">${esc(p.ten)}</a> <span class="small">cách ${meters(p.m)}</span><br>
    ${p.loai === 'gan' ? '<span class="small">Ở gần, chưa chắc liên quan.</span>'
    : `<span class="small">${esc(p.vi_sao)}</span> <span class="badge auto">${p.loai === 'chung' ? 'Theo hiểu biết chung, chưa đối chiếu nguồn' : 'Ghép tự động, chưa kiểm'}</span>`}</li>`).join('')}</ul>
    <p class="small">Xem hoành phi, câu đối chữ Hán, chữ Nôm ở nơi đó.</p>`;
}

// Mở thẳng một con đường từ địa chỉ trang, ví dụ ?w=136528937&ll=21.03,105.85
// (mã đường OpenStreetMap trong dữ liệu dựng sẵn; ll là điểm cần xem, để chọn đúng đoạn khi đường có nhiều đoạn).
async function openFromUrl() {
  const q = new URLSearchParams(globalThis.location?.search || '');
  const w = Number(q.get('w'));
  const ll = (q.get('ll') || '').split(',').map(Number);
  if (!w || !data.meta) return;
  for (const key of Object.keys(data.meta.cities || {})) {
    const st = findStreet(await loadCity(key), w);
    if (!st) continue;
    map.setView(ll.length === 2 && ll.every(Number.isFinite) ? nearestPoint(st, ll[0], ll[1]) : [st.g[0][0], st.g[0][1]], 17);
    await showStatic(st, newRequest());
    return;
  }
  panel.innerHTML = '<p class="hint">Không thấy con đường này trong dữ liệu dựng sẵn. Có thể dữ liệu vừa được dựng lại. Bấm vào con đường trên bản đồ để xem.</p><p class="small"><button id="back">← Tổng quan</button></p>';
  panel.querySelector('#back').addEventListener('click', showOverview);
}

// ---------- loại nhân vật và góp sửa trên OpenStreetMap ----------
function osmEditHtml(street, q) {
  const edit = `https://www.openstreetmap.org/edit?way=${Number(street.w)}`;
  const tag = q ? `<code>name:etymology:wikidata=${esc(q)}</code>` : '<code>name:etymology:wikidata=Q…</code> (mã của người đúng trên Wikidata)';
  return `<details class="fix"><summary>Góp sửa trên OpenStreetMap</summary>
    <p class="small">Nếu đúng người, bạn có thể thêm thẻ ${tag} cho con đường này trên OpenStreetMap. Nếu sai người, tìm đúng người trên <a href="https://www.wikidata.org/" target="_blank" rel="noopener">Wikidata</a> rồi ghi mã của họ. Cần tài khoản OpenStreetMap. Lần dựng dữ liệu sau sẽ dùng thẻ này và ghi nhãn "Gắn sẵn trong OpenStreetMap".</p>
    <p><a class="btn" href="${edit}" target="_blank" rel="noopener">Mở trình sửa OpenStreetMap</a></p></details>`;
}

function afterPerson(street, p, el) {
  if (!el) return;
  const cat = CAT[p.cat];
  let html = cat ? `<p class="small"><span class="sw" style="background:${cat.color}"></span>${esc(cat.name)}${p.cen != null ? ' · ' + esc(romanCentury(p.cen)) : ''}${p.f ? ' · phụ nữ' : ''}</p>` : '';
  if (p.s !== 'osm') html += osmEditHtml(street, street.q);
  el.innerHTML = html;
}

let baseReady = loadBase();

// ---------- tô màu theo loại nhân vật, thống kê ----------
const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
const renderer = L.canvas({ padding: 0.5 });
const colorLayer = L.layerGroup().addTo(map);
const colorLines = [];
const drawnCities = new Set();
const filter = { cats: new Set(CATEGORIES.map((c) => c.id)), women: false, cen: null };

function visible(p) {
  return filter.cats.has(p.cat) && (!filter.women || p.f) && (filter.cen == null || p.cen === filter.cen);
}

function applyFilter() {
  for (const x of colorLines) x.line.setStyle({ opacity: visible(x.p) ? 0.85 : 0 });
}

async function drawCity(key) {
  if (drawnCities.has(key)) return;
  drawnCities.add(key);
  const streets = await loadCity(key);
  if (!streets) return;
  for (const st of streets) {
    const p = st.q && data.people[st.q];
    if (!p) continue;
    for (const g of st.g) {
      const line = L.polyline(toLatLngs(g), { renderer, color: CAT[p.cat]?.color || '#999', weight: 4, opacity: visible(p) ? 0.85 : 0, interactive: false });
      line.addTo(colorLayer);
      colorLines.push({ line, p, city: key });
    }
  }
  if (showingOverview) showOverview();
}

function cityStats(key) {
  const streets = data.cities[key];
  if (!streets) return null;
  const by = Object.fromEntries(CATEGORIES.map((c) => [c.id, 0]));
  let withP = 0, women = 0, men = 0;
  for (const st of streets) {
    const p = st.q && data.people[st.q];
    if (!p) continue;
    withP++; by[p.cat]++;
    if (p.cat !== 'sukien') { if (p.f) women++; else men++; }
  }
  return { total: streets.length, withP, by, women, people: women + men };
}

let showingOverview = false;
function overviewHtml() {
  const parts = [];
  for (const [key, c] of Object.entries(data.meta?.cities || {})) {
    const st = cityStats(key);
    if (!st) continue;
    const pct = st.people ? Math.round((st.women / st.people) * 100) : 0;
    parts.push(`<h3>${esc(c.name)}</h3>
      <p class="small">${st.total} tên đường (đã bỏ ngõ, hẻm, đường số), trong đó ${st.withP} tìm được người hay sự kiện mang tên.
      Đường mang tên phụ nữ: <b>${st.women}</b> trên ${st.people} đường mang tên người (${pct}%).</p>
      <ul class="list">${CATEGORIES.map((k) => `<li><span class="sw" style="background:${k.color}"></span>${esc(k.name)}: ${st.by[k.id]}</li>`).join('')}</ul>`);
  }
  const built = data.meta?.built ? new Date(data.meta.built).toLocaleDateString('vi-VN') : '';
  return `<p class="hint">Bấm vào một con đường để xem tên đường mang tên ai. Màu cho biết loại nhân vật.</p>
    <div class="legend">${CATEGORIES.map((k) => `<label><input type="checkbox" class="cat" value="${k.id}" ${filter.cats.has(k.id) ? 'checked' : ''}><span class="sw" style="background:${k.color}"></span>${esc(k.name)}</label>`).join('')}
    <label><input type="checkbox" id="women" ${filter.women ? 'checked' : ''}> Chỉ đường mang tên phụ nữ</label></div>
    <div id="timeline"></div>
    ${parts.join('') || '<p class="small"><span class="spin"></span>Đang tải dữ liệu…</p>'}
    <p class="small">Loại nhân vật được đoán tự động từ mô tả và nghề nghiệp trên Wikidata, có thể sai. Dữ liệu dựng ngày ${esc(built)}.</p>`;
}

function showOverview() {
  if (!data.meta) return;
  showingOverview = true;
  streetLayer.clearLayers();
  panel.innerHTML = overviewHtml();
  panel.querySelectorAll('input.cat').forEach((cb) => cb.addEventListener('change', () => {
    if (cb.checked) filter.cats.add(cb.value); else filter.cats.delete(cb.value);
    applyFilter();
  }));
  const w = panel.querySelector('#women');
  if (w) w.addEventListener('change', () => { filter.women = w.checked; applyFilter(); });
  renderTimeline(panel.querySelector('#timeline'));
}

// ---------- dòng thời gian theo thế kỷ ----------
function renderTimeline(el) {
  if (!el) return;
  const count = new Map();
  const seen = new Set();
  for (const x of colorLines) {
    if (x.p.cen == null || x.p.cen > 21 || seen.has(x.p)) continue;
    seen.add(x.p);
    count.set(x.p.cen, (count.get(x.p.cen) || 0) + 1);
  }
  if (!count.size) { el.innerHTML = ''; return; }
  const cens = [...count.keys()].sort((a, b) => a - b);
  const max = Math.max(...count.values());
  el.innerHTML = `<h3>Dòng thời gian</h3>
    <p class="small">Mỗi cột là một thế kỷ (theo năm sinh nhân vật, hoặc năm xảy ra sự kiện). Bấm một cột để chỉ sáng các đường của thời kỳ đó.</p>
    <div class="tl">${cens.map((c) => `<button class="tlb${filter.cen === c ? ' on' : ''}" data-c="${c}" title="${esc(romanCentury(c))}: ${count.get(c)} nhân vật"><span style="height:${Math.max(4, Math.round((count.get(c) / max) * 60))}px"></span>${c < 0 ? -c + ' TCN' : c}</button>`).join('')}</div>
    <p class="small" id="tl-now">${filter.cen == null ? 'Đang hiện mọi thời kỳ.' : esc(romanCentury(filter.cen)) + `: ${count.get(filter.cen) || 0} nhân vật. <button id="tl-all">Hiện tất cả</button>`}</p>`;
  el.querySelectorAll('button.tlb').forEach((b) => b.addEventListener('click', () => {
    const c = Number(b.dataset.c);
    filter.cen = filter.cen === c ? null : c;
    applyFilter();
    renderTimeline(el);
  }));
  const all = el.querySelector('#tl-all');
  if (all) all.addEventListener('click', () => { filter.cen = null; applyFilter(); renderTimeline(el); });
}

baseReady.then((meta) => {
  if (!meta) return;
  showOverview();
  const c = map.getCenter();
  drawCity(cityAt(c.lat, c.lng) || 'hn');
  return openFromUrl();
});
map.on('moveend', () => {
  if (!data.meta) return;
  const c = map.getCenter();
  const k = cityAt(c.lat, c.lng);
  if (k) drawCity(k);
});

// ---------- sự kiện ----------
map.on('click', async (ev) => {
  const myId = newRequest();
  showingOverview = false;
  if (map.getZoom() < MIN_ZOOM) {
    panel.innerHTML = '<p class="hint">Phóng to thêm để chọn một con đường.</p>';
    return;
  }
  panel.innerHTML = '<p><span class="spin"></span>Đang tìm con đường ở chỗ bạn bấm…</p>';
  try {
    await baseReady;
    const city = data.meta ? cityAt(ev.latlng.lat, ev.latlng.lng) : null;
    if (city) {
      const streets = await loadCity(city);
      if (myId !== requestId) return;
      const r = map.getZoom() >= 17 ? 20 : map.getZoom() >= 16 ? 35 : 60;
      const st = streets && nearestStreet(streets, ev.latlng.lat, ev.latlng.lng, r);
      if (st) { await showStatic(st, myId); return; }
      if (streets) {
        streetLayer.clearLayers();
        panel.innerHTML = '<p class="hint">Chỗ này không có đường mang tên người hay sự kiện (ngõ, hẻm, đường số không có trong dữ liệu). Thử bấm sát vào một con đường khác.</p>';
        return;
      }
    }
    const radius = map.getZoom() >= 17 ? 20 : map.getZoom() >= 16 ? 35 : 60;
    const j = await overpass(nearbyQuery(ev.latlng.lat, ev.latlng.lng, radius));
    if (myId !== requestId) return;
    const way = nearestWay(j.elements, ev.latlng.lat, ev.latlng.lng);
    if (!way) {
      panel.innerHTML = '<p class="hint">Không thấy con đường có tên ở chỗ này. Thử bấm sát vào đường hơn.</p>';
      return;
    }
    drawStreet([way]);
    await showStreet(way, myId);
  } catch (e) {
    if (e instanceof Superseded) return;
    console.error(e);
    if (myId === requestId) panel.innerHTML = `<p class="err">Không tải được dữ liệu (${esc(e.message)}). Thử lại sau ít phút.</p>`;
  }
});

document.querySelectorAll('button.city').forEach((b) => b.addEventListener('click', () => {
  const c = CITIES[b.dataset.city];
  map.setView(c.c, c.z);
}));

document.getElementById('search').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const text = norm(document.getElementById('q').value);
  if (!text) return;
  const myId = newRequest();
  panel.innerHTML = '<p><span class="spin"></span>Đang tìm…</p>';
  try {
    const bbox = viewBbox(map.getZoom() < 13 ? 0 : 0.5);
    const j = await overpass(searchQuery(text, bbox));
    if (myId !== requestId) return;
    const byName = new Map();
    for (const el of j.elements || []) if (el.center && !byName.has(el.tags.name)) byName.set(el.tags.name, el);
    const items = [...byName.values()].slice(0, 30);
    if (!items.length) {
      panel.innerHTML = `<p class="hint">Không thấy đường nào có "${esc(text)}" quanh vùng đang xem. Thử kéo bản đồ tới thành phố khác.</p>`;
      return;
    }
    panel.innerHTML = `<h3>Kết quả</h3><ul class="list">${items.map((el, i) => `<li><button data-i="${i}">${esc(el.tags.name)}</button></li>`).join('')}</ul>`;
    panel.querySelectorAll('button[data-i]').forEach((b) => b.addEventListener('click', async () => {
      const el = items[Number(b.dataset.i)];
      map.setView([el.center.lat, el.center.lon], 16);
      const id2 = newRequest();
      try {
        const jj = await overpass(wayByIdQuery(el.id));
        const way = (jj.elements || []).find((w) => w.type === 'way');
        if (way && id2 === requestId) { drawStreet([way]); await showStreet(way, id2); }
      } catch (e) {
        if (e instanceof Superseded) return;
        if (id2 === requestId) panel.innerHTML = `<p class="err">Không tải được con đường (${esc(e.message)}).</p>`;
      }
    }));
  } catch (e) {
    if (e instanceof Superseded) return;
    if (myId === requestId) panel.innerHTML = `<p class="err">Tìm không được (${esc(e.message)}).</p>`;
  }
});

// Lỗi không ai bắt: hiện ra khung bên phải để không quay mãi.
window.addEventListener('unhandledrejection', (ev) => {
  if (ev.reason instanceof Superseded) return;
  panel.innerHTML = `<p class="err">Trang gặp lỗi: ${esc(ev.reason?.message || ev.reason)}. Tải lại trang rồi thử lại.</p>`;
});
window.addEventListener('error', (ev) => {
  panel.innerHTML = `<p class="err">Trang gặp lỗi: ${esc(ev.message)}. Tải lại trang rồi thử lại.</p>`;
});
