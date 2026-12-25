import {
  norm, honoreeFromName, nearbyQuery, streetQuery, searchQuery, sameNameQuery,
  parseSameName, nearestWay, wayByIdQuery, etymologyIds, rankCandidates, entityLabel,
  entityDescription, isHuman, lifeYears, wikiUrl,
} from './lib.js?v=3';

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const WD = 'https://www.wikidata.org/w/api.php';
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

// Thử lần lượt các máy chủ Overpass; máy chủ nào vừa trả lỗi thì để xuống cuối.
async function overpass(q) {
  const errs = [];
  const order = [...OVERPASS].sort((a, b) => (badServer.get(a) || 0) - (badServer.get(b) || 0));
  for (const url of order) {
    const host = new URL(url).host;
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }) });
      if (!r.ok) throw new Error(`${host} trả lỗi ${r.status}`);
      badServer.delete(url);
      return await r.json();
    } catch (e) {
      badServer.set(url, Date.now());
      errs.push(e.message.includes(host) ? e.message : `${host}: ${e.message}`);
    }
  }
  throw new Error('các máy chủ Overpass đều bận: ' + errs.join('; '));
}
const badServer = new Map();

async function wd(params) {
  const u = new URL(WD);
  for (const [k, v] of Object.entries({ format: 'json', origin: '*', ...params })) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error('Wikidata trả lỗi ' + r.status);
  return r.json();
}

async function wikiSummary(title) {
  const key = 'wp:' + title;
  const c = cacheGet(key);
  if (c !== undefined) return c;
  const r = await fetch('https://vi.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')));
  const d = r.ok ? await r.json() : null;
  const out = d ? { extract: d.extract, thumb: d.thumbnail?.source || null } : null;
  cacheSet(key, out);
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
  const img = sum?.thumb ? `<img src="${esc(sum.thumb)}" alt="">` : '';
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

  // vẽ cả con đường (mọi đoạn cùng tên quanh vùng đang xem)
  overpass(streetQuery(name, viewBbox(1.5))).then((j) => { if (myId === requestId) drawStreet(j.elements || [way]); }).catch(() => {});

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
    if (myId === requestId) whoEl.innerHTML = `<p class="err">Không tải được thông tin từ Wikidata (${esc(e.message)}). Thử lại sau.</p>`;
  }

  showSameName(core, sameEl, myId);
}

async function showSameName(core, el, myId) {
  el.innerHTML = `<h3>Đường cùng tên ở nơi khác</h3><p class="small"><span class="spin"></span>Đang tìm trên cả nước, có thể mất tới một phút…</p>`;
  const key = 'same:' + core;
  let list = cacheGet(key);
  try {
    if (list === undefined) {
      list = parseSameName(await overpass(sameNameQuery(core)));
      cacheSet(key, list);
    }
  } catch (e) {
    if (myId === requestId) el.innerHTML = `<h3>Đường cùng tên ở nơi khác</h3><p class="err">Máy chủ Overpass đang bận hoặc lỗi (${esc(e.message)}). Bấm lại con đường sau ít phút.</p>`;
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

// ---------- sự kiện ----------
map.on('click', async (ev) => {
  const myId = ++requestId;
  if (map.getZoom() < MIN_ZOOM) {
    panel.innerHTML = '<p class="hint">Phóng to thêm để chọn một con đường.</p>';
    return;
  }
  panel.innerHTML = '<p><span class="spin"></span>Đang tìm con đường ở chỗ bạn bấm…</p>';
  try {
    const radius = map.getZoom() >= 17 ? 20 : map.getZoom() >= 16 ? 35 : 60;
    const j = await overpass(nearbyQuery(ev.latlng.lat, ev.latlng.lng, radius));
    if (myId !== requestId) return;
    const way = nearestWay(j.elements, ev.latlng.lat, ev.latlng.lng);
    if (!way) {
      panel.innerHTML = '<p class="hint">Không thấy con đường có tên ở chỗ này. Thử bấm sát vào đường hơn.</p>';
      return;
    }
    drawStreet([way]);
    showStreet(way, myId);
  } catch (e) {
    if (myId === requestId) panel.innerHTML = `<p class="err">Không tải được dữ liệu OpenStreetMap (${esc(e.message)}). Thử lại sau ít phút.</p>`;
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
  const myId = ++requestId;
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
      const id2 = ++requestId;
      try {
        const jj = await overpass(wayByIdQuery(el.id));
        const way = (jj.elements || []).find((w) => w.type === 'way');
        if (way && id2 === requestId) { drawStreet([way]); showStreet(way, id2); }
      } catch (e) {
        if (id2 === requestId) panel.innerHTML = `<p class="err">Không tải được con đường (${esc(e.message)}).</p>`;
      }
    }));
  } catch (e) {
    if (myId === requestId) panel.innerHTML = `<p class="err">Tìm không được (${esc(e.message)}).</p>`;
  }
});
