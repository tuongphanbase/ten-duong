// Dữ liệu dựng sẵn (thư mục data/, cập nhật mỗi tuần bằng GitHub Actions).
import { fold } from './lib.js?v=10';

export const CITY_BOX = {
  hn: [20.53, 105.28, 21.39, 106.03],
  hcm: [10.32, 106.35, 11.17, 107.08],
};

const state = { meta: null, people: {}, same: {}, cities: {}, loading: {} };
export const data = state;

async function getJson(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(path + ' ' + r.status);
  return r.json();
}

export async function loadBase() {
  try {
    state.meta = await getJson('data/meta.json');
    [state.people, state.same] = await Promise.all([getJson('data/people.json'), getJson('data/same.json')]);
  } catch { state.meta = null; }
  return state.meta;
}

export function cityAt(lat, lon) {
  for (const [k, [s, w, n, e]] of Object.entries(CITY_BOX)) if (lat >= s && lat <= n && lon >= w && lon <= e) return k;
  return null;
}

export async function loadCity(key) {
  if (!state.meta?.cities?.[key]) return null;
  if (state.cities[key]) return state.cities[key];
  if (!state.loading[key]) {
    state.loading[key] = getJson(`data/streets-${key}.json?b=${encodeURIComponent(state.meta.built)}`).then((j) => {
      for (const s of j.streets) {
        let s0 = 90, w0 = 180, n0 = -90, e0 = -180;
        for (const g of s.g) for (let i = 0; i < g.length; i += 2) {
          if (g[i] < s0) s0 = g[i]; if (g[i] > n0) n0 = g[i];
          if (g[i + 1] < w0) w0 = g[i + 1]; if (g[i + 1] > e0) e0 = g[i + 1];
        }
        s.box = [s0, w0, n0, e0];
      }
      state.cities[key] = j.streets;
      return j.streets;
    });
  }
  return state.loading[key];
}

function segDist(lat, lon, ay, ax, by, bx) {
  const k = Math.cos((lat * Math.PI) / 180) * 111320;
  const px = lon * k, py = lat * 110540;
  ax *= k; bx *= k; ay *= 110540; by *= 110540;
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  let t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Đường gần điểm bấm nhất trong dữ liệu dựng sẵn, trong bán kính (mét).
export function nearestStreet(streets, lat, lon, radius) {
  const pad = radius / 100000;
  let best = null, bd = radius;
  for (const s of streets) {
    const b = s.box;
    if (lat < b[0] - pad || lat > b[2] + pad || lon < b[1] - pad * 1.1 || lon > b[3] + pad * 1.1) continue;
    for (const g of s.g) {
      if (g.length === 2) { const d = segDist(lat, lon, g[0], g[1], g[0], g[1]); if (d < bd) { bd = d; best = s; } }
      for (let i = 2; i < g.length; i += 2) {
        const d = segDist(lat, lon, g[i - 2], g[i - 1], g[i], g[i + 1]);
        if (d < bd) { bd = d; best = s; }
      }
    }
  }
  return best;
}

// Khoảng cách (mét) từ một điểm tới con đường gần nhất trong dữ liệu dựng sẵn.
export function streetDistance(street, lat, lon) {
  let bd = Infinity;
  for (const g of street.g) {
    if (g.length === 2) bd = Math.min(bd, segDist(lat, lon, g[0], g[1], g[0], g[1]));
    for (let i = 2; i < g.length; i += 2) bd = Math.min(bd, segDist(lat, lon, g[i - 2], g[i - 1], g[i], g[i + 1]));
  }
  return bd;
}

// Các nơi trên Bản đồ chữ Nôm có liên quan tới một con đường.
// links: tệp lien-ket.json của trang đó. Ghép theo mã đường, theo người mang tên (mã Wikidata),
// hoặc theo tên đường khi đường ở gần nơi đó; thêm các nơi chỉ ở gần (trong bán kính near mét).
export function nomPlaces(links, street, near = 500) {
  if (!links?.noi) return [];
  const out = [];
  for (const n of links.noi) {
    const m = streetDistance(street, n.lat, n.lon);
    const hit = (n.duong || []).find((d) => d.w === street.w || (d.q && d.q === street.q)
      || (fold(d.c) === fold(street.c) && m < 3000));
    if (hit) out.push({ id: n.id, ten: n.ten, m, loai: hit.loai, vi_sao: hit.vi_sao });
    else if (m <= near) out.push({ id: n.id, ten: n.ten, m, loai: 'gan', vi_sao: '' });
  }
  return out.sort((a, b) => (a.loai === 'gan') - (b.loai === 'gan') || a.m - b.m);
}

// Đỉnh của con đường gần một điểm nhất (một con đường có thể gồm nhiều đoạn ở xa nhau).
export function nearestPoint(street, lat, lon) {
  let best = [street.g[0][0], street.g[0][1]], bd = Infinity;
  for (const g of street.g) for (let i = 0; i < g.length; i += 2) {
    const d = (g[i] - lat) ** 2 + ((g[i + 1] - lon) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d < bd) { bd = d; best = [g[i], g[i + 1]]; }
  }
  return best;
}

export function findStreet(streets, w) {
  return streets?.find((s) => s.w === w) || null;
}

export function sameNameList(core) {
  return state.same[fold(core)] || null;
}

export function toLatLngs(g) {
  const out = [];
  for (let i = 0; i < g.length; i += 2) out.push([g[i], g[i + 1]]);
  return out;
}
