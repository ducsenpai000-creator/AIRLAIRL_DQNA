'use strict';
/* Phiên bản AirLabel: tăng số này mỗi lần phát hành (1.0 -> 1.1 -> ...). Hiện cạnh tên và ghi vào meta của gói xuất. */
const APP_VERSION = '1.33.3';      // AirLabel DQNA (nhánh riêng từ AirLabel 2.0.3)
const IN_APP = !!window.AIRLABEL_APP;                   // đang chạy trong app desktop (máy chủ app_server.py)
/* ============================== Tiện ích ============================== */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const nf0 = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 0});
const nf1 = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 1});
const nowISO = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const tick = () => new Promise(r => setTimeout(r, 0));
/* Thông báo góc dưới phải: tối đa 3 cái, mỗi cái tự tắt sau 2 giây */
const TOAST_MAX = 3, TOAST_MS = 2000;
function themToast(d, ms = TOAST_MS){
  const t = $('#toast'); t.appendChild(d);
  while (t.children.length > TOAST_MAX) t.firstElementChild.remove();
  setTimeout(() => d.remove(), ms);
}
function toast(msg, kind = ''){
  const d = document.createElement('div');
  if (kind) d.className = kind;
  d.textContent = msg;
  themToast(d);
}
function toastAction(msg, label, fn, ms){    // thông báo kèm một nút (vd Hoàn tác); có nút thì để lâu hơn cho kịp bấm
  const d = document.createElement('div'); d.className = 'act';
  const t = document.createElement('span'); t.textContent = msg;
  const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
  b.addEventListener('click', () => { d.remove(); fn(); }, {once: true});
  d.append(t, b); themToast(d, ms || TOAST_MS);
  return d;
}
function busy(title, frac = 0, sub = ''){
  if (title == null) { $('#busy').hidden = true; return; }
  $('#busy').hidden = false;
  $('#busyT').textContent = title;
  $('#busyM').style.width = Math.round(Math.max(0, Math.min(1, frac)) * 100) + '%';
  $('#busyS').textContent = sub;
}
/* Cài đặt nhỏ (cấu hình lớp, màu, tùy chọn). App desktop: lưu xuống ổ đĩa (DuLieu\giao_dien.json), máy chủ nạp sẵn vào trang
   nên đọc vẫn đồng bộ; trình duyệt: localStorage. */
const store = window.AIRLABEL_APP ? (() => {
  const m = Object.assign({}, window.AIRLABEL_APP.giao_dien || {});
  const send = (k, v) => fetch('/api/app/giao_dien/' + encodeURIComponent(k), {method: v == null ? 'DELETE' : 'PUT',
    headers: {'X-Ban-Gan-Nhan': '1', 'Content-Type': 'text/plain;charset=utf-8'}, body: v == null ? undefined : v, keepalive: v != null && v.length < 60000}).catch(() => {});
  return {
    get: k => Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null,
    set(k, v){ v = String(v); if (m[k] === v) return; m[k] = v; send(k, v); },
    del(k){ delete m[k]; send(k, null); },
  };
})() : {
  get(k){ try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v){ try { localStorage.setItem(k, v); } catch {} },
  del(k){ try { localStorage.removeItem(k); } catch {} },
};
/* IndexedDB: ảnh (blob) và nhãn của từng ảnh, để mở lại sau khi tải lại trang. Lỗi thì bỏ qua (trang vẫn chạy). */
/* App desktop: ảnh và nhãn lưu thẳng xuống ổ đĩa (DuLieu\kho) qua máy chủ của app, cùng giao diện put/get/del/keys/clear. */
const DISK = window.AIRLABEL_APP ? (() => {
  const H = {'X-Ban-Gan-Nhan': '1'}, url = (st, k) => `/api/app/kho/${st}${k != null ? '/' + encodeURIComponent(k) : ''}`;
  return {
    put: (st, k, v) => fetch(url(st, k), {method: 'PUT', headers: {...H, 'Content-Type': st === 'lab' ? 'application/json' : (v?.type || 'application/octet-stream')},
      body: st === 'lab' ? JSON.stringify(v) : v}).then(r => r.ok, () => false),
    get: (st, k) => fetch(url(st, k), {cache: 'no-store'}).then(r => !r.ok ? undefined : st === 'lab' ? r.json() : r.blob()).catch(() => undefined),
    del: (st, k) => fetch(url(st, k), {method: 'DELETE', headers: H}).then(r => r.ok, () => false),
    keys: st => fetch(url(st), {cache: 'no-store'}).then(r => r.ok ? r.json() : []).catch(() => []),
    clear: st => fetch(url(st), {method: 'DELETE', headers: H}).then(r => r.ok, () => false),
  };
})() : null;
const IDB = DISK || (() => {
  let dbp = null;
  function open(){
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      let r;
      try { r = indexedDB.open('airlabel', 1); } catch (e) { rej(e); return; }
      r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('blob')) db.createObjectStore('blob'); if (!db.objectStoreNames.contains('lab')) db.createObjectStore('lab'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    dbp.catch(() => {});
    return dbp;
  }
  async function run(st, mode, fn){
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction(st, mode), req = fn(t.objectStore(st));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
  return {
    put: (st, k, v) => run(st, 'readwrite', s => s.put(v, k)).then(() => true, () => false),
    get: (st, k) => run(st, 'readonly', s => s.get(k)).catch(() => undefined),
    del: (st, k) => run(st, 'readwrite', s => s.delete(k)).catch(() => false),
    keys: st => run(st, 'readonly', s => s.getAllKeys()).catch(() => []),
    clear: st => run(st, 'readwrite', s => s.clear()).catch(() => false),
  };
})();

/* ============================== Bộ lớp nhãn ============================== */
const EV_NAME = {khong: 'Không', neu_co: 'Nếu có', bat_buoc: 'Bắt buộc'};
const TIER_NAME = {1: 'Lớp phủ', 2: 'Bề mặt', 3: 'Công trình', 4: 'Đối tượng', 9: 'Đặc biệt'};
const TIER_ORD = {1: '10–14', 2: '20–24', 3: '30–35', 4: '40–49', 9: ''};     // dải draw_order mỗi tầng (Quy trình V2, Hình 1)
const Cl = (num, code, name, group, geom, ev, tier, color, air, min, ord) => ({num, code, name, group, geom, ev, tier, color, air: !!air, min, ...(ord != null ? {ord} : {})});
const PRESETS = {
  v2: {name: 'Sân bay V2 – 16 đối tượng', ver: 7, zone: true, ignore: 27, nen: 28, classes: [
    // Quy trình V2.1: diện tích tối thiểu tính bằng m² (min_area_m2 trong 0_Config/classes.csv). Màu theo ô STT trong Hướng dẫn nhanh cho người gán nhãn V2 (trùng màu lớp trong QGIS và ảnh xem trước)
    Cl(1, 'DuongBang', 'Đường băng', 'A', 'polygon', 'khong', 2, '#e41a1c', 1, 20, 24),
    Cl(2, 'DuongLan', 'Đường lăn', 'A', 'polygon', 'khong', 2, '#4daf4a', 1, 10, 23),
    Cl(3, 'DuongGiaoThong', 'Đường giao thông', 'A', 'polygon', 'khong', 2, '#377eb8', 0, 10, 20),
    Cl(4, 'BaiDoMayBay', 'Bãi đỗ máy bay', 'A', 'polygon', 'khong', 2, '#ff7f00', 1, 30, 22),
    Cl(5, 'NhaChuaMayBay', 'Nhà chứa máy bay có mái che', 'A', 'polygon', 'khong', 3, '#984ea3', 1, 30, 35),
    Cl(6, 'NhaKhoXuong', 'Nhà kho, xưởng', 'A', 'polygon', 'neu_co', 3, '#a65628', 0, 20, 31),
    Cl(7, 'NhaKhac', 'Nhà khác', 'A', 'polygon', 'khong', 3, '#f781bf', 0, 10, 30),
    Cl(8, 'KhuCayRam', 'Khu cây rậm', 'A', 'polygon', 'khong', 1, '#006d2c', 0, 30, 12),
    Cl(9, 'KhuThamCo', 'Khu thảm cỏ', 'A', 'polygon', 'khong', 1, '#a1d99b', 0, 30, 11),
    Cl(10, 'DatTrong', 'Đất trống', 'A', 'polygon', 'khong', 1, '#d9b38c', 0, 30, 10),
    Cl(11, 'BaiDoXe', 'Bãi đỗ xe', 'B', 'polygon', 'khong', 2, '#999999', 0, 20, 21),
    Cl(12, 'NhaOCaoTang', 'Nhà ở cao tầng', 'B', 'polygon', 'bat_buoc', 3, '#6a3d9a', 0, 20, 32),
    Cl(13, 'KhoVuKhi', 'Kho vũ khí', 'B', 'polygon', 'bat_buoc', 3, '#b15928', 1, 10, 34),
    Cl(14, 'KhoNhienLieu', 'Kho nhiên liệu', 'B', 'polygon', 'bat_buoc', 3, '#fb9a99', 1, 10, 33),
    Cl(15, 'MatNuoc', 'Mặt nước', 'B', 'polygon', 'khong', 1, '#1f78b4', 0, 30, 13),
    Cl(16, 'KhuDangXayDung', 'Khu vực đang xây dựng', 'B', 'polygon', 'khong', 1, '#fdbf6f', 0, 30, 14),
    Cl(27, 'Ignore', 'Vùng chưa xác định (ignore)', 'Đặc biệt', 'polygon', 'khong', 9, '#000000', 0, 5, 1),      // Quy trình V2.1.1: lớp 27 tên Ignore (classes.csv của nhóm vẫn ghi tên cũ VungChuaXacDinh), draw_order 1, thấp nhất
  ]},
  custom: {name: 'Tự tạo', zone: false, ignore: null, nen: null, classes: [
    Cl(1, 'Lop1', 'Lớp 1', 'A', 'polygon', 'khong', 2, '#0d9488', 0, 20),
  ]},
};
/* Chỉ máy bay và xe là khung bbox (tầng đối tượng); mọi lớp khác là polygon, không đổi sang khung được. Nhận theo mã lớp. */
const laPhuongTien = code => /^(MayBay|TrucThang|UAV|Xe)/.test(code || '');
function chuanHinh(c){ if (laPhuongTien(c.code)) { c.geom = 'bbox'; c.tier = 4; } else c.geom = 'polygon'; return c; }
const ZONE_CLS = -1;                                   // mã nội bộ của polygon ranh giới sân bay (lớp SanBay)
let cfg = (() => {
  try {
    const c = JSON.parse(store.get('airlabel.cfg') || 'null');
    if (c && c.preset === 'v2' && c.ver !== PRESETS.v2.ver) return {preset: 'v2', ...structuredClone(PRESETS.v2), zone: c.zone ?? true};
    if (c && (c.preset === 'old5' || c.base === 'old5')) return {preset: 'v2', ...structuredClone(PRESETS.v2)};   // bộ 5 lớp cũ đã bỏ (1.2)
    if (c && Array.isArray(c.classes)) return c;
  } catch {}
  return {preset: 'v2', ...structuredClone(PRESETS.v2)};
})();
cfg.classes.forEach(c => {                              // cấu hình đã lưu từ bản cũ: lớp 27 về mã Ignore như Quy trình V2.1.1
  if (c.num === 27 && (c.code === 'normal' || c.code === 'VungChuaXacDinh')) { c.code = 'Ignore'; c.name = 'Vùng chưa xác định (ignore)'; }
  chuanHinh(c);
});
const saveCfg = () => store.set('airlabel.cfg', JSON.stringify(cfg));
const clsByNum = n => cfg.classes.find(c => c.num === n) || null;
const nenNum = () => cfg.nen ?? (Math.max(0, ...cfg.classes.map(c => c.num)) + 1);
const burnRank = c => c.tier === 9 ? (c.ord ?? 1) : c.tier * 1000 + (c.ord != null ? c.ord : 1000 - c.num);  // tầng cao vẽ sau; cùng tầng: draw_order lớn thắng; Ignore (lớp 27) thấp nhất, nhãn thật đè lên
const aiForbidden = c => c.ev === 'bat_buoc';

/* ============================== Tùy chọn ============================== */
const prefs = Object.assign({nodes: true, snap: 4, fill: 0.35, theme: 'auto', anim: true, coord: 'fake', tab: 'obj', nv: '', lo: '',
  scope: 'final', dest: 'zip'},
  (() => { try { return JSON.parse(store.get('airlabel.prefs') || '{}'); } catch { return {}; } })());
const savePrefs = () => store.set('airlabel.prefs', JSON.stringify(prefs));
if (prefs.coord !== 'fake') prefs.coord = 'fake';      // tọa độ pixel kiểu mẫu AIR_0042 (quy trình cũ) đã bỏ ở 1.2

/* ============================== Trạng thái ảnh ============================== */
const images = new Map();          // id -> img
let cur = null;                    // ảnh đang mở
let curSan = false;                // true khi ảnh đang mở đã nạp XONG (nhãn đã lên bản đồ). Chỉ lúc đó mới được lưu nhãn từ bản đồ xuống ảnh: đang nạp dở hoặc nạp lỗi thì bản đồ trống, lưu lúc đó sẽ ghi đè nhãn thật bằng danh sách rỗng
let openSeq = 0;                   // số thứ tự lần mở ảnh: lần mở cũ bị lần mở mới đè thì tự dừng
let curPixels = null;              // {canvas, w, h} của ảnh đang mở
const feats = new Map();           // fid -> {fid, cls, layer, xacminh, note, src}
const selected = new Set();
let activeCls = cfg.classes[0]?.num ?? 0;
const hiddenCls = new Set();
let tool = 'select';
let editingId = null, editPrev = null;
const undoStack = [];
let dirty = false, saveTimer = null;
let server = null;                 // thông tin máy chủ khi chạy qua Mo-AirLabel.bat

const safeId = s => (String(s).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_\-]+/g, '_').replace(/^_+|_+$/g, '') || 'anh');
function newImageRecord(id, name, kind){
  return {id, name, kind, w: 0, h: 0, geo: null, status: 'Dang_gan', nguoi_sua: false, zone: null, reviewed: [], feats: [], nextFid: 1,
    minutes: 0, created: nowISO(), finalized: null, history: [{t: nowISO(), su_kien: 'khoi_tao'}], qc: null, prelabel: null, added: Date.now()};
}
const persistState = img => {
  const {blob, url, prelabelMap, srvKey, ...rest} = img;
  return IDB.put('lab', img.id, rest);
};

/* ============================== Đọc ảnh ============================== */
/* Ảnh lớn (Quy trình xử lý GeoTIFF mục 1): từ ANH_LON.mp trở lên app vẽ ảnh nền theo ô từ một kim tự tháp thu nhỏ trong RAM
   (15_anh_lon.js) thay vì mã hóa cả ảnh thành PNG; vượt ANH_LON.toiDa thì từ chối kèm lời nhắn rõ ràng. */
const ANH_LON = {mp: 16e6, toiDa: 250e6};
const ANH_O = 40e6;                  // từ cỡ này, TIFF dạng ô 8 bit đọc theo ô (24_doc_nhanh.js) thay vì dựng canvas cả ảnh: ảnh 15.000² nhẹ hơn khoảng 3,5 GB RAM
async function decodeImage(blob, name, img, chiDau, dayDu, yen){      // chiDau: chỉ đọc kích thước + tọa độ (nhập loạt ảnh), không đọc điểm ảnh; dayDu: bắt buộc dựng canvas cả ảnh
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'tif' || ext === 'tiff') {
    const tiff = await GeoTIFF.fromBlob(blob);
    const im = await tiff.getImage();
    const w = im.getWidth(), h = im.getHeight(), spp = im.getSamplesPerPixel();
    const mp = w * h;
    const docGeo = () => {
      let geo = null;
    try {
      const fd = im.fileDirectory;
      if (fd.ModelTiepoint || fd.ModelTransformation) {
        // mã EPSG chuẩn, hoặc hệ tự định nghĩa trong file (đọc tham số, giữ khóa GeoKey gốc để mask xuất cùng hệ)
        const he = heTuGeoTiff(fd), epsg = he.epsg ?? null, them = {...(he.tuy ? {tuy: he.tuy} : {}), ...(he.gk_raw ? {gk_raw: he.gk_raw} : {})};
        if (fd.ModelTransformation) {                    // ảnh có xoay: đọc thẳng ma trận 4×4
          const m = fd.ModelTransformation;
          geo = {epsg, ox: m[3], oy: m[7], rx: m[0], ry: m[5], gt: [m[3], m[0], m[1], m[7], m[4], m[5]], src: 'tif', ...them};
        } else {
          const [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution();
          geo = {epsg, ox, oy, rx, ry, src: 'tif', ...them};
        }
      }
    } catch { geo = null; }
      return geo;
    };
    if (mp > ANH_LON.toiDa || Math.max(w, h) > 32767) throw new Error(`ảnh ${w}×${h} (${Math.round(mp / 1e6)} triệu pixel) vượt giới hạn ${Math.round(ANH_LON.toiDa / 1e6)} triệu pixel của app. Hãy cắt ảnh nhỏ hơn hoặc dùng bản có mức thu phóng.`);
    if (chiDau) return {canvas: null, w, h, geo: docGeo(), kind: 'tif', kenh: null};
    const lon = mp >= ANH_LON.mp;                                    // ảnh lớn: canvas nằm trong RAM, không giữ thêm bản sao nào
    const is8 = (im.getBitsPerSample ? im.getBitsPerSample(0) : 8) === 8 && (im.getSampleFormat ? im.getSampleFormat(0) : 1) === 1;
    const gray = spp < 3;
    // kênh 4 chỉ là độ trong suốt khi file ghi ExtraSamples = alpha (1, 2); ảnh 4 kênh R-G-B-NIR (NAIP…) thì kênh 4 là hồng ngoại
    const alpha4 = spp === 4 && is8 && [].concat(im.fileDirectory?.ExtraSamples ?? []).some(v => v === 1 || v === 2);
    let smp = gray ? [0] : (alpha4 ? [0, 1, 2, 3] : [0, 1, 2]), coAlpha = smp.length === 4, idx = gray ? [0, 0, 0] : [0, 1, 2], kenh = null;
    if (typeof KenhAnh !== 'undefined') ({smp, idx, coAlpha, kenh} = KenhAnh.chon(im, spp, is8, img, {smp, idx, coAlpha}));   // idx: vị trí trong smp của kênh hiện thành R, G, B
    let rng = [[0, 1], [0, 1], [0, 1]];
    if (!is8) {                                                       // ảnh trên 8 bit: ước lượng dải giá trị từ bản thu nhỏ, không đọc cả ảnh
      const sm = await im.readRasters({samples: coAlpha ? smp.slice(0, 3) : smp, width: Math.min(w, 1024), height: Math.min(h, 1024), resampleMethod: 'nearest', interleave: false});
      rng = typeof KenhAnh !== 'undefined' ? KenhAnh.gian(im, sm, idx) : [0, 1, 2].map(k => { const a = sm[idx[k]]; let lo = Infinity, hi = -Infinity; for (let i = 0; i < a.length; i++) { const v = a[i]; if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi > lo ? 255 / (hi - lo) : 1]; });
    }
    // ảnh rất lớn dạng ô: nguồn ảnh theo ô, không dựng canvas cả ảnh. Lỗi thì rơi về đường dựng canvas như trước.
    if (!dayDu && is8 && mp >= ANH_O && typeof DocNhanh !== 'undefined' && DocNhanh.coTheO(im)) {
      const ts = DocNhanh.moO(blob, im, spp, smp, idx, coAlpha);
      try {
        await ts.xayThap(async p => { if (!yen && typeof busy === 'function') busy('Đang đọc ảnh lớn', p, `${Math.round(p * 100)}% · ${w}×${h}`); await new Promise(r => setTimeout(r, 0)); });
        return {canvas: null, ts, w, h, geo: docGeo(), kind: 'tif', kenh};
      } catch (e) { ts.huy(); console.warn('Đọc ảnh theo ô lỗi, dùng canvas cả ảnh:', e); }
    }
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    const g = canvas.getContext('2d', lon ? {willReadFrequently: true} : undefined);
    // TIFF 8 bit dạng thường (Deflate/không nén, ô hoặc dải): đọc nhanh bằng giải nén gốc của trình duyệt (24_doc_nhanh.js); lỗi hay dạng khác thì dùng geotiff.js
    let xong = false;
    if (is8 && typeof DocNhanh !== 'undefined' && DocNhanh.coThe(im)) {
      try {
        await DocNhanh.doc(blob, im, spp, smp, idx, coAlpha, g, lon && !yen && typeof busy === 'function' ? async p => { busy('Đang đọc ảnh lớn', p, `${Math.round(p * 100)}% · ${w}×${h}`); await new Promise(r => setTimeout(r, 0)); } : null);
        xong = true;
      } catch (e) { console.warn('Đọc nhanh lỗi, dùng đường geotiff.js:', e); }
    }
    if (!xong) {
      // đọc từng dải hàng (khoảng 4 triệu pixel, căn theo ô/dải của file) rồi ghi thẳng vào canvas
      const th = Math.max(1, im.getTileHeight ? im.getTileHeight() : 1), rows = Math.max(th, Math.floor(4e6 / w / th) * th);
      for (let y0 = 0; y0 < h; y0 += rows) {
        const y1 = Math.min(h, y0 + rows), n = y1 - y0, N = w * n;
        const bands = await im.readRasters({window: [0, y0, w, y1], samples: smp, interleave: false});
        const id = new ImageData(w, n), d = id.data;
        for (let k = 0; k < 3; k++) { const a = bands[idx[k]], [lo, sc] = rng[k]; for (let i = 0, j = k; i < N; i++, j += 4) d[j] = (a[i] - lo) * sc; }
        if (coAlpha) { const a = bands[3]; for (let i = 0, j = 3; i < N; i++, j += 4) d[j] = a[i] || 255; } else for (let j = 3; j < d.length; j += 4) d[j] = 255;
        g.putImageData(id, 0, y0);
        if (lon) { if (!yen && typeof busy === 'function') busy('Đang đọc ảnh lớn', y1 / h, `${Math.round(y1 / h * 100)}% · ${w}×${h}`); await new Promise(r => setTimeout(r, 0)); }
      }
    }
    const geo = docGeo();
    return {canvas, w, h, geo, kind: 'tif', kenh};
  }
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement('canvas'); canvas.width = bmp.width; canvas.height = bmp.height;
  canvas.getContext('2d').drawImage(bmp, 0, 0);
  bmp.close?.();
  return {canvas, w: canvas.width, h: canvas.height, geo: null, kind: 'img'};
}
const canvasBlob = (canvas, type = 'image/png', q) => new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('Không tạo được ảnh')), type, q));

/* Tọa độ xuất: GeoTIFF giữ nguyên; PNG/JPG gán theo tùy chọn (V2: UTM 48N giả, duy nhất theo mã ảnh). */
function exportGeo(img){
  if (img.geo && img.geo.epsg) {
    // Đổi hệ tọa độ khi xuất (Cài đặt → Hệ tọa độ xuất): giữ lưới pixel, chỉ tính lại geotransform trong hệ mới.
    const to = +prefs.outCrs || 0, from = img.geo.epsg;
    if (to && String(to) !== String(from) && heDoiDuoc(from) && heDoiDuoc(to)) {
      const r = reprojectGT(gtOf(img.geo), img.w, img.h, from, to);
      if (r) return {epsg: to, gt: r.gt, src: 'reproj', from, srcKind: img.geo.src, maxErrM: r.maxErrM};
    }
    return img.geo;
  }
  if (img.geo && !img.geo.epsg) return {...img.geo, epsg: null};
  const digits = (img.id.match(/\d+/g) || []).join('');
  let n = digits ? parseInt(digits.slice(-6), 10) : 0;
  if (!digits) for (const ch of img.id) n = (n * 31 + ch.charCodeAt(0)) % 90000;
  const ps = 0.5;
  const ox = 200000 + (n % 300) * 2000, oy = 1000000 + Math.floor(n / 300) % 1000 * 2000 + img.h * ps;
  return {epsg: 32648, ox, oy, rx: ps, ry: -ps, src: 'fake'};
}

/* ============================== Bản đồ (hệ pixel) ============================== */
const LIBS = {pm: !!(window.L && L.PM), clip: !!window.polygonClipping, tiff: !!window.GeoTIFF, zip: !!window.JSZip, ort: !!window.ort, contour: !!(window.d3 && d3.contours)};
const map = L.map('map', {crs: L.CRS.Simple, minZoom: -6, maxZoom: 7, zoomSnap: 0.25, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
  attributionControl: false, zoomControl: false, preferCanvas: true, renderer: L.canvas({tolerance: 6, padding: 0.5}), doubleClickZoom: false, boxZoom: false});
/* Nhãn luôn hiện khi kéo/phóng to: canvas vẽ dư nửa màn hình mỗi phía (padding 0.5); khi đang kéo thì vẽ lại
   tối đa ~12 lần/giây để phần mới lộ ra có nhãn ngay, không chờ thả chuột. Lúc phóng to/thu nhỏ Leaflet co giãn canvas sẵn có. */
let panRaf = 0, panLast = 0;
map.on('move', () => {
  if (panRaf || map._animatingZoom) return;
  panRaf = requestAnimationFrame(t => {
    panRaf = 0;
    if (t - panLast < 80 || map._animatingZoom) return;
    panLast = t;
    for (const id in map._layers) {                     // mọi renderer canvas/SVG đang có trên bản đồ
      const l = map._layers[id];
      if (l instanceof L.Renderer && l._map) l._update();
    }
  });
});
/* Canvas dùng như một ảnh phủ (ImageOverlay nhận thẳng phần tử canvas), dùng cho nền thu nhỏ của ảnh lớn (15_anh_lon.js). */
const LopCanvas = L.ImageOverlay.extend({
  _initImage(){
    const el = this._image = this._url;
    L.DomUtil.addClass(el, 'leaflet-image-layer');
    if (this._zoomAnimated) L.DomUtil.addClass(el, 'leaflet-zoom-animated');
    el.onselectstart = el.onmousemove = L.Util.falseFn;
  }
});
L.control.zoom({position: 'bottomright', zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ'}).addTo(map);
map.setView([0, 0], 0);
const group = L.featureGroup().addTo(map);
let overlay = null;
const toLL = p => L.latLng(-p[1], p[0]);
// 6 chữ số thập phân (phần triệu px): làm tròn 0,01 px từng làm nút tự dính lệch khỏi cạnh nhãn kia, sinh chồng/hở cỡ phần nghìn px²
const mapPt = c => typeof c[0] === 'number' ? [Math.round(c[0] * 1e6) / 1e6, Math.round(-c[1] * 1e6) / 1e6 + 0] : c.map(mapPt);
function pixGeom(layer){
  const g = layer.toGeoJSON().geometry;
  return {type: g.type, coordinates: mapPt(g.coordinates)};
}
function layerFromPix(geom){
  if (!geom || !/Polygon$/.test(geom.type)) return null;
  try {
    const l = L.GeoJSON.geometryToLayer({type: 'Feature', geometry: geom, properties: {}}, {coordsToLatLng: c => L.latLng(-c[1], c[0])});
    return l instanceof L.Polygon ? l : null;
  } catch { return null; }
}
if (LIBS.pm) {
  map.pm.setLang('al', {
    tooltips: {placeMarker: 'Bấm để đặt', firstVertex: 'Bấm để đặt đỉnh đầu', continueLine: 'Bấm để đặt đỉnh tiếp',
      finishLine: 'Bấm đỉnh cuối hoặc Enter', finishPoly: 'Bấm đỉnh đầu hoặc Enter để khép vùng', finishRect: 'Bấm để đặt góc đối diện'},
    actions: {finish: 'Xong', cancel: 'Hủy', removeLastVertex: 'Xóa đỉnh cuối'},
  }, 'en');
  map.pm.setGlobalOptions({layerGroup: group, snappable: prefs.snap > 0, snapDistance: prefs.snap || 1, allowSelfIntersection: false, tooltips: false});
}
/* Tự dính nút nhanh hơn: Geoman mỗi lần rê chuột tính điểm gần nhất trên MỌI đỉnh của MỌI lớp trên bản đồ
   (đổi tọa độ từng đỉnh, sinh rất nhiều đối tượng tạm -> trình duyệt dọn rác, khựng ~100 ms). Lọc trước theo khung bao:
   chỉ đưa cho Geoman các lớp có khung bao nằm trong tầm dính quanh con trỏ. */
if (LIBS.pm) {
  const seen = new Set(), protos = [];
  const walk = ns => Object.values(ns || {}).forEach(C => { if (typeof C === 'function' && C.prototype && !seen.has(C.prototype)) { seen.add(C.prototype); protos.push(C.prototype); } });
  walk(L.PM.Draw); walk(L.PM.Edit); [L.PM.Draw, L.PM.Edit].forEach(C => C?.prototype && protos.push(C.prototype));
  protos.forEach(P => {
    if (!Object.prototype.hasOwnProperty.call(P, '_calcClosestLayer') || P._calcClosestLayer._al) return;
    const many = P._calcClosestLayers;
    P._calcClosestLayer = function(latlng, layers){
      const m = this._map; if (!m || !layers?.length) return {};
      const p = m.latLngToLayerPoint(latlng), pad = (this.options?.snapDistance || 20) + 2;
      const near = layers.filter(l => {
        if (l._latlng) return m.latLngToLayerPoint(l._latlng).distanceTo(p) <= pad;
        const b = l._bounds || (l.getBounds && l.getBounds()); if (!b || !b.isValid?.()) return true;
        const a = m.latLngToLayerPoint(b.getNorthWest()), c = m.latLngToLayerPoint(b.getSouthEast());
        return p.x >= Math.min(a.x, c.x) - pad && p.x <= Math.max(a.x, c.x) + pad && p.y >= Math.min(a.y, c.y) - pad && p.y <= Math.max(a.y, c.y) + pad;
      });
      return near.length ? (many.call(this, latlng, near, 1)[0] || {}) : {};
    };
    P._calcClosestLayer._al = true;
  });
}
/* Dính nút khi VẼ: tự làm, thay cho Geoman. Mạng đường phủ gần cả ảnh nên lọc theo khung bao vẫn phải dò hàng trăm đỉnh
   mỗi lần rê chuột. Ở đây dựng một lưới chỉ mục (ô 32 px ảnh) một lần cho mỗi lượt vẽ; mỗi lần rê chỉ xét vài đoạn trong
   các ô quanh con trỏ. Ưu tiên dính vào đỉnh, rồi tới cạnh. Đỉnh mới được Geoman đặt đúng vào chỗ dot đã dính. */
const SNAP_CELL = 32;
let snapIdx = null;
const snapInvalidate = () => { snapIdx = null; };
function buildSnapIndex(){
  const cells = new Map(), segs = [];
  const add = (k, i) => { let a = cells.get(k); if (!a) cells.set(k, a = []); a.push(i); };
  feats.forEach(r => {
    if (hiddenCls.has(r.cls)) return;
    polysOf(pixGeom(r.layer)).forEach(poly => poly.forEach(ring => {
      for (let k = 1; k < ring.length; k++) {
        const [x1, y1] = ring[k - 1], [x2, y2] = ring[k], i = segs.length;
        segs.push([x1, y1, x2, y2]);
        const cx0 = Math.floor(Math.min(x1, x2) / SNAP_CELL), cx1 = Math.floor(Math.max(x1, x2) / SNAP_CELL);
        const cy0 = Math.floor(Math.min(y1, y2) / SNAP_CELL), cy1 = Math.floor(Math.max(y1, y2) / SNAP_CELL);
        for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) add(cx + ',' + cy, i);
      }
    }));
  });
  return {cells, segs};
}
function snapPoint(p, tol){
  if (!snapIdx) snapIdx = buildSnapIndex();
  const {cells, segs} = snapIdx, seen = new Set();
  let bv = null, bvd = tol, be = null, bed = tol;
  const cx0 = Math.floor((p[0] - tol) / SNAP_CELL), cx1 = Math.floor((p[0] + tol) / SNAP_CELL);
  const cy0 = Math.floor((p[1] - tol) / SNAP_CELL), cy1 = Math.floor((p[1] + tol) / SNAP_CELL);
  for (let cx = cx0; cx <= cx1; cx++) for (let cy = cy0; cy <= cy1; cy++) {
    const a = cells.get(cx + ',' + cy); if (!a) continue;
    for (const i of a) {
      if (seen.has(i)) continue; seen.add(i);
      const [x1, y1, x2, y2] = segs[i];
      for (const [vx, vy] of [[x1, y1], [x2, y2]]) { const d = Math.hypot(vx - p[0], vy - p[1]); if (d <= bvd) { bvd = d; bv = [vx, vy]; } }
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy; if (!L2) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - x1) * dx + (p[1] - y1) * dy) / L2)), qx = x1 + t * dx, qy = y1 + t * dy;
      const d = Math.hypot(qx - p[0], qy - p[1]); if (d <= bed) { bed = d; be = [qx, qy]; }
    }
  }
  return bv || be;                                       // đỉnh trước, cạnh sau
}
if (LIBS.pm) {
  [L.PM.Draw.Polygon, L.PM.Draw.Line, L.PM.Draw.Rectangle].forEach(C => {
    if (!C?.prototype) return;
    C.prototype._handleSnapping = function(e){
      const mk = e.target, m = this._map; if (!mk || !m) return false;
      const ll = mk.getLatLng(), tol = (this.options.snapDistance || 4) / Math.pow(2, m.getZoom());
      const s = e?.originalEvent?.altKey ? null : snapPoint([ll.lng, -ll.lat], tol);
      if (!s) { mk._snapped = false; return false; }
      mk.setLatLng(L.latLng(-s[1], s[0])); mk._snapped = true;
      return true;
    };
  });
  map.on('pm:drawstart', snapInvalidate);
}
/* Rê chuột trên canvas nhãn: Leaflet không đưa sự kiện thẳng cho bản đồ mà để canvas dò "con trỏ trên vùng nào" rồi mới
   chuyển tiếp, và chỉ làm vậy tối đa mỗi 32 ms (~30 lần/giây) -> dot theo chuột khựng. Khi đang dùng công cụ vẽ: chuyển
   tiếp NGAY mỗi lần rê, bỏ bước dò vùng (không cần đổi kiểu con trỏ khi vẽ). Công cụ chọn giữ nguyên như cũ. */
(() => {
  const R = map.options.renderer;
  if (!R || typeof R._handleMouseHover !== 'function') return;
  const orig = R._handleMouseHover;
  R._handleMouseHover = function(e, point){
    if (tool === 'select' && !this._mouseHoverThrottled) return orig.call(this, e, point);   // dò vùng dưới con trỏ ~30 lần/giây
    this._map._fireDOMEvent(e, e.type || 'mousemove');           // còn lại: chuyển ngay cho bản đồ (dot, kéo khung, chổi xóa)
  };
})();
/* Lớp vẽ riêng (SVG) cho hình tạm khi đang vẽ: đường nối tới con trỏ cập nhật mỗi lần rê chuột chỉ vẽ lại chính nó,
   không bắt canvas chứa toàn bộ nhãn vẽ lại mọi polygon (nguyên nhân giật, fps thấp). */
const drawRenderer = window.L ? L.svg({padding: 0.5}) : null;

/* ============================== Đối tượng ============================== */
/* Màu tương phản với màu lớp: lớp sáng -> đen, lớp tối -> trắng. Dùng cho nét đứt khi chọn và nút sửa, để không trùng màu nhãn. */
function contrastFor(col){
  const s = String(col || '#94a3b8').replace('#', ''), n = parseInt(s.length === 3 ? s.replace(/./g, '$&$&') : s, 16);
  const lum = (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#0b0f14' : '#ffffff';
}
function setNodeColors(col){
  const c = contrastFor(col), m = document.getElementById('map');
  m.style.setProperty('--node-fill', c);
  m.style.setProperty('--node-line', c === '#ffffff' ? '#0b0f14' : '#ffffff');
}
function styleOf(r){
  const sel = selected.has(r.fid);
  if (r.cls === ZONE_CLS) return {color: sel ? '#ffffff' : '#f97316', weight: sel ? 1.5 : 2, dashArray: sel ? '5 4' : '8 6', fillColor: '#f97316', fillOpacity: 0.04};
  const c = clsByNum(r.cls), col = c ? c.color : '#94a3b8';
  if (r.an) return {color: col, weight: 1.2, opacity: 0.8, dashArray: '2 5', fillColor: col, fillOpacity: 0};      // nhãn ẩn đang được chọn: chỉ còn nét chấm mờ
  // vùng đang chọn: nét đứt mảnh, màu tương phản với màu lớp (không trùng màu nhãn, kể cả lớp trắng Xe con)
  return {color: sel ? contrastFor(col) : col, weight: sel ? 1.5 : r.khoa ? 2.4 : 1.6, opacity: 1, dashArray: sel ? '5 4' : r.khoa ? '1 5' : c ? null : '4 4',
    fillColor: col, fillOpacity: c ? prefs.fill : 0.15};
}
function restyle(r){
  r.layer.setStyle(styleOf(r));
  if (selected.has(r.fid) && r.layer.bringToFront) { r.layer.bringToFront(); if (!isBox(r)) noiKhung(); }
}
const restyleAll = () => feats.forEach(restyle);
/* Khung bbox (máy bay, xe) luôn nằm trên polygon: sau khi có lớp mới hay vùng được đưa lên trên, đưa lại các khung lên trên cùng (gộp một lần). */
let henNoiKhung = 0;
function noiKhung(){
  if (henNoiKhung) return;
  henNoiKhung = setTimeout(() => { henNoiKhung = 0; feats.forEach(r => { if (isBox(r) && r.layer._map) r.layer.bringToFront(); }); }, 0);
}
group.on('layeradd', noiKhung);
/* ===== Khóa ranh giới sân bay: khóa thì ranh giới vẫn hiện nhưng không bắt chuột (không chọn, không sửa nút, không che nhãn bên dưới)
   và nằm dưới cùng; mở khóa thì nổi lên trên để chọn và sửa. Mặc định khóa. ===== */
const zoneKhoa = () => prefs.zoneLock !== false;
function ganKhoaZone(r){
  if (!r || r.cls !== ZONE_CLS) return;
  r.layer.options.interactive = !zoneKhoa();
  try { if (r.layer._map) zoneKhoa() ? r.layer.bringToBack() : r.layer.bringToFront(); noiKhung(); } catch {}
}
function datKhoaZone(on, im){
  prefs.zoneLock = !!on; savePrefs();
  if (on) {
    if (editingId != null && feats.get(editingId)?.cls === ZONE_CLS) stopEdit();
    if ([...selected].some(id => feats.get(id)?.cls === ZONE_CLS)) select([...selected].filter(id => feats.get(id)?.cls !== ZONE_CLS));
  }
  feats.forEach(ganKhoaZone);
  if (typeof renderLayers === 'function') renderLayers();
  if (typeof renderMode === 'function') renderMode();
  if (typeof renderClasses === 'function') renderClasses();
  renderObj();
  if (!im) toast(on ? 'Đã khóa ranh giới sân bay: vẫn hiện để làm mốc, không còn chắn khi chọn hoặc vẽ nhãn khác.' : 'Đã mở khóa ranh giới sân bay: bấm lên ranh giới để chọn và sửa nút.', 'ok');
}
/* Nút khóa trên thanh công cụ / phím Z. Khóa -> mở khóa: chọn luôn ranh giới (nếu chỉ có một) và hiện nút để kéo chỉnh. */
function doiKhoaZone(){
  if (!cur || !cfg.zone) return;
  if (!zoneKhoa()) { datKhoaZone(true); return; }
  const zs = [...feats.values()].filter(r => r.cls === ZONE_CLS);
  if (!zs.length) { toast('Ảnh chưa có ranh giới sân bay. Bấm S để vẽ.', 'warn'); return; }
  if (tool !== 'select') setTool('select');
  if (hiddenCls.has(ZONE_CLS)) setClsVisible(ZONE_CLS, true);
  datKhoaZone(false, true);
  if (zs.length === 1) {
    select([zs[0].fid]); startEdit(zs[0].fid);
    toast('Đã mở khóa ranh giới sân bay: kéo nút để chỉnh, Alt + bấm cạnh để thêm nút. Bấm Z hoặc nút khóa để khóa lại.', 'ok', 7000);
  } else toast('Đã mở khóa: bấm lên ranh giới muốn chỉnh để chọn. Bấm Z để khóa lại.', 'ok', 6000);
}
/* Bấm dòng "Ranh giới sân bay" ở tab Lớp: chưa có ranh giới thì bật công cụ vẽ S, có rồi thì phóng tới. */
function moVungSanBay(){
  if (!cur || !cfg.zone) return;
  const zs = [...feats.values()].filter(r => r.cls === ZONE_CLS);
  if (!zs.length) { setTool('sanbay'); return; }
  if (hiddenCls.has(ZONE_CLS)) setClsVisible(ZONE_CLS, true);
  const b = L.latLngBounds([]); zs.forEach(r => b.extend(r.layer.getBounds()));
  if (b.isValid()) map.fitBounds(b, {padding: [60, 60]});
}
function register(rec){
  const layer = layerFromPix(rec.geom);
  if (!layer) return null;
  const r = {fid: rec.fid, cls: rec.cls ?? 0, layer, xacminh: rec.xacminh || '', note: rec.note || '', src: rec.src || 'tay', shape: {polygon: null, bbox: rec.shape || 'rbox'}[clsByNum(rec.cls ?? 0)?.geom] ?? (rec.shape || null), khoa: !!rec.khoa, an: !!rec.an};
  layer._fid = r.fid;
  layer.on('click', onLayerClick);
  feats.set(r.fid, r);
  if (hienTrenBan(r)) group.addLayer(layer);
  restyle(r);
  ganKhoaZone(r);
  if (cur && r.fid >= cur.nextFid) cur.nextFid = r.fid + 1;
  return r;
}
function removeRec(fid){
  const r = feats.get(fid); if (!r) return;
  if (editingId === fid) stopEdit();
  group.removeLayer(r.layer);
  feats.delete(fid); selected.delete(fid);
}
// shape: 'box' = khung chữ nhật (vẽ bằng R/B, hoặc lớp bbox): luôn giữ hình chữ nhật, chỉ đổi cỡ/di chuyển/xoay
const serialize = r => ({fid: r.fid, cls: r.cls, geom: pixGeom(r.layer), xacminh: r.xacminh, note: r.note, src: r.src, ...(r.shape ? {shape: r.shape} : {}), ...(r.khoa ? {khoa: true} : {}), ...(r.an ? {an: true} : {})});
/* Ẩn từng nhãn (r.an): chỉ che trên bản đồ để thấy nhãn nằm dưới và bấm xuyên qua được, dữ liệu vẫn nguyên và vẫn xuất ra. Nhãn ẩn đang được chọn thì hiện nét mờ để tìm và hiện lại. */
const hienTrenBan = r => !hiddenCls.has(r.cls) && (!r.an || selected.has(r.fid));
function replaceGeom(r, geom){
  const layer = layerFromPix(geom); if (!layer) return false;
  const editing = editingId === r.fid;
  if (editing) stopEdit();
  group.removeLayer(r.layer);
  r.layer = layer; layer._fid = r.fid; layer.on('click', onLayerClick);
  if (hienTrenBan(r)) group.addLayer(layer);
  restyle(r);
  ganKhoaZone(r);
  return true;
}
const nextFid = () => cur.nextFid++;
function createFeature(geom, cls, extra = {}){
  const fid = nextFid();
  return register({fid, cls, geom, ...extra});
}

/* ============================== Hoàn tác ============================== */
// Mỗi bước lưu ảnh chụp các đối tượng bị ảnh hưởng trước khi đổi (null = trước đó chưa có).
function snap(fids){ return fids.map(fid => { const r = feats.get(fid); return {fid, rec: r ? serialize(r) : null}; }); }
// Làm lại (redo): mỗi lần hoàn tác, chụp trạng thái hiện tại của đúng các đối tượng đó để có thể trả về. Thao tác mới thì xóa ngăn làm lại.
const redoStack = [];
function pushUndo(label, before){ if (!before.length) return; undoStack.push({label, before}); if (undoStack.length > 300) undoStack.shift(); redoStack.length = 0; updateUndoButtons(); }
/* Nút Hoàn tác / Làm lại chỉ bấm được khi có bước tương ứng (kể cả đang vẽ dở: hoàn tác = bỏ điểm vừa đặt). */
function updateUndoButtons(){
  const u = document.querySelector('[data-act="undo"]'), r = document.querySelector('[data-act="redo"]'); if (!u || !r) return;
  const drawing = !!(rbox.pts.length || drawInProgress());
  u.disabled = !cur || !(undoStack.length || drawing);
  r.disabled = !cur || drawing || !redoStack.length;
  u.title = drawing ? 'Bỏ điểm vừa đặt (Ctrl+Z)' : undoStack.length ? `Hoàn tác: ${undoStack.at(-1).label} (Ctrl+Z)` : 'Chưa có thao tác để hoàn tác';
  r.title = redoStack.length && !drawing ? `Làm lại: ${redoStack.at(-1).label} (Ctrl+Y)` : 'Chưa có thao tác để làm lại';
}
let capKhongUndo = false;
function applySnap(snaps){
  const ids = [];
  snaps.forEach(({fid, rec}) => {
    removeRec(fid);
    if (rec) { register(rec); ids.push(fid); }
  });
  // chọn lại vùng vừa khôi phục để dễ thấy; cả loạt lớn thì không chọn (lỡ tay Delete/phím số là mất hoặc đổi lớp cả loạt)
  const con = ids.filter(id => feats.has(id));
  select(con.length < UNDO_HOI ? con : []);
  capKhongUndo = true; try { changed(); } finally { capKhongUndo = false; }
}
/* Bước hoàn tác lớn (xóa/đổi từ UNDO_HOI nhãn trở lên, vd AI vẽ sẵn, AeroField, gộp nhiều vùng) phải bấm Ctrl+Z lần nữa
   trong UNDO_HOI_MS (hoặc bấm nút trên thông báo) mới làm, tránh lỡ tay mất cả loạt nhãn. */
const UNDO_HOI = 10, UNDO_HOI_MS = 5000;
let undoHoi = null;            // {u, luc, toast}: bước lớn đang chờ xác nhận
function undo(xacNhan = false){
  if (rbox.pts.length) { rbox.pts.pop(); drawRbox(); updateUndoButtons(); return; }
  const d = drawInProgress(); if (d && d._removeLastVertex) { d._removeLastVertex(); setTimeout(updateUndoButtons, 0); return; }
  const u = undoStack.at(-1);
  if (!u) { toast('Không còn thao tác nào để hoàn tác.'); return; }
  const n = u.before.filter(b => feats.has(b.fid)).length;
  const daHoi = undoHoi && undoHoi.u === u && Date.now() - undoHoi.luc < UNDO_HOI_MS;
  if (n >= UNDO_HOI && !xacNhan && !daHoi) {
    undoHoi?.toast?.remove();
    undoHoi = {u, luc: Date.now(), toast: toastAction(`Hoàn tác "${u.label}" sẽ bỏ/đổi ${n} nhãn. Bấm Ctrl+Z lần nữa để làm.`, 'Hoàn tác', () => undo(true), UNDO_HOI_MS)};
    return;
  }
  undoHoi?.toast?.remove(); undoHoi = null;
  undoStack.pop();
  stopEdit();
  redoStack.push({label: u.label, after: snap(u.before.map(b => b.fid))});
  applySnap(u.before);
  updateUndoButtons();
  toastAction(`Đã hoàn tác: ${u.label}.`, 'Làm lại (Ctrl+Y)', redo, 4000);
}
function redo(){
  if (drawInProgress() || rbox.pts.length) { toast('Đang vẽ dở: xong hoặc Esc trước khi làm lại.'); return; }
  const r = redoStack.pop();
  if (!r) { toast('Không còn thao tác nào để làm lại.'); return; }
  stopEdit();
  undoStack.push({label: r.label, before: snap(r.after.map(a => a.fid))});   // không xóa ngăn làm lại ở đây
  applySnap(r.after);
  updateUndoButtons();
  toast(`Đã làm lại: ${r.label}.`);
}
const clearHistory = () => { undoStack.length = 0; redoStack.length = 0; updateUndoButtons(); };
function drawInProgress(){
  if (!LIBS.pm) return null;
  const d = map.pm.Draw.Polygon;
  try { return map.pm.Draw.Polygon.enabled() && d._layer?.getLatLngs?.().length ? d : null; } catch { return null; }
}

/* ============================== Chọn và sửa nút ============================== */
function onLayerClick(e){
  if (tool !== 'select' || erase) return;
  L.DomEvent.stopPropagation(e);
  const fid = e.target._fid;
  if (feats.get(fid)?.cls === ZONE_CLS && zoneKhoa()) return;                // ranh giới đang khóa: bỏ qua
  if (e.originalEvent.shiftKey) {
    if (selected.has(fid)) selected.delete(fid); else selected.add(fid);
    select([...selected]);
    if (selected.size > 1 && prefs.tab !== 'obj') showTab('obj');   // chọn nhiều để gộp/tách: tự về tab Đối tượng
  } else { select([fid]); if (prefs.tab !== 'obj') showTab('obj'); }   // bấm vào một nhãn: tự sang tab Đối tượng để đổi lớp nhanh nếu gán nhầm
}
function select(ids){
  if (zoneKhoa() && ids.some(i => feats.get(i)?.cls === ZONE_CLS)) {         // ranh giới khóa thì không chọn được
    const con = ids.filter(i => feats.get(i)?.cls !== ZONE_CLS);
    if (!con.length) toastAction('Ranh giới sân bay đang khóa nên không chọn được.', 'Mở khóa', () => { datKhoaZone(false, true); toast('Đã mở khóa ranh giới sân bay.', 'ok'); }, 6000);
    ids = con;
  }
  const prev = [...selected];
  selected.clear(); ids.forEach(i => { if (feats.has(i)) selected.add(i); });
  prev.forEach(i => { const r = feats.get(i); if (r) { if (r.an && !selected.has(i)) group.removeLayer(r.layer); restyle(r); } });
  selected.forEach(i => { const r = feats.get(i); if (r.an && !hiddenCls.has(r.cls) && !group.hasLayer(r.layer)) group.addLayer(r.layer); restyle(r); });
  if (editingId != null && !(selected.size === 1 && selected.has(editingId))) stopEdit();
  if (selected.size === 1 && prefs.nodes && tool === 'select') startEdit([...selected][0]);
  mhFocus = null;
  renderObj(); renderMode(); scheduleList(); scheduleMergeHints(); if (typeof capNhatToaDo === 'function') capNhatToaDo(); if (typeof capNhatKhoaNhan === 'function') capNhatKhoaNhan();
}
function pmOptions(r){
  const n = nodeCount(r);
  return {allowSelfIntersection: LIBS.clip, snappable: prefs.snap > 0, snapDistance: prefs.snap || 1, draggable: false,
    removeVertexOn: 'none-airlabel', hideMiddleMarkers: n > 120};
}
/* Nhãn nhiều nút (AI vẽ, ranh giới dài): ẩn bớt nút cho đỡ rối. Nút ngoài khung nhìn ẩn; trong khung chỉ hiện nút
   cách các nút đã hiện ít nhất NUT_CACH px trên màn hình, nên thu nhỏ thì thưa, phóng to thì hiện dần đủ.
   Chỉ đổi cách hiện, hình nhãn giữ nguyên từng nút (nút bị ẩn vẫn còn, phóng to là thấy để kéo). */
const NUT_CACH = 28;
function locNut(){
  const r = editingId != null ? feats.get(editingId) : null, g = r?.layer?.pm?._markerGroup;
  if (!g || (boxEd && boxEd.fid === editingId)) return;
  const v = map.getBounds().pad(0.05), o = new Map(), D = NUT_CACH, D2 = D * D;
  const gan = p => {                                   // đã có nút hiện trong vòng D px quanh p chưa (lưới ô D px, xét 9 ô quanh)
    const cx = Math.floor(p.x / D), cy = Math.floor(p.y / D);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
      for (const q of o.get((cx + i) + ',' + (cy + j)) || []) if ((q.x - p.x) ** 2 + (q.y - p.y) ** 2 < D2) return true;
    return false;
  };
  g.getLayers().forEach(m => {
    const el = m.getElement?.(); if (!el || !m.getLatLng) return;
    const ll = m.getLatLng(); let hien = v.contains(ll);
    if (hien) {
      const p = map.latLngToContainerPoint(ll); hien = !gan(p);
      if (hien) { const k = Math.floor(p.x / D) + ',' + Math.floor(p.y / D); (o.get(k) || o.set(k, []).get(k)).push(p); }
    }
    el.style.display = hien ? '' : 'none';
  });
}
let locNutHen = 0;
const henLocNut = () => { cancelAnimationFrame(locNutHen); locNutHen = requestAnimationFrame(locNut); };
map.on('moveend zoomend', henLocNut);
function startEdit(fid){
  const r = feats.get(fid);
  if (r && r.khoa) return;                              // nhãn đang khóa: không hiện nút sửa
  if (r && isBox(r)) { startBoxEdit(fid); return; }   // lớp bbox: chỉ đổi cỡ/di chuyển/xoay, không sửa nút
  if (!r || !LIBS.pm || !r.layer.pm || editingId === fid || hiddenCls.has(r.cls)) return;
  if (editingId != null) stopEdit();
  try {
    editPrev = serialize(r); editingId = fid;
    setNodeColors(r.cls === ZONE_CLS ? '#f97316' : clsByNum(r.cls)?.color);
    liftLayer(r, true);
    r.layer.pm.enable(pmOptions(r));
    r.layer.on('pm:edit', onEditLive);
    r.layer.on('pm:edit pm:vertexadded pm:vertexremoved', henLocNut);
    locNut();
  } catch (err) {
    try { r.layer.pm.disable(); } catch {}
    r.layer.off('pm:edit', onEditLive);
    editingId = null;
    toast(`Không hiện được nút cho vùng #${fid}: ${err.message || err}`, 'warn');
  }
}
function stopEdit(){
  if (editingId == null) return;
  if (boxEd && boxEd.fid === editingId) { stopBoxEdit(); editingId = null; return; }
  const r = feats.get(editingId);
  editingId = null;
  if (r) { try { r.layer.pm.disable(); } catch {} r.layer.off('pm:edit', onEditLive); r.layer.off('pm:edit pm:vertexadded pm:vertexremoved', henLocNut); liftLayer(r, false); }
  locNut();
}
function onEditLive(){
  const r = feats.get(editingId); if (!r) return;
  pushUndo('sửa nút', [{fid: r.fid, rec: editPrev}]);
  if (selfJoin(r)) return;
  editPrev = serialize(r);
  capCungTang(r.fid);                                    // kéo nút làm nhãn đè lên nhãn khác: xử lý chỗ chồng
  changed();
}
/* ===== Khung bbox (các lớp hình khung, ví dụ máy bay, xe): luôn là hình chữ nhật/vuông.
   Kéo góc hoặc cạnh để đổi cỡ (Shift + góc: hình vuông), kéo thân để di chuyển, kéo núm tròn phía trên để xoay (Shift: nấc 15°). ===== */
// Khung đã là bbox thì cố định: lớp không còn trong bộ (đổi bộ lớp) vẫn coi là khung theo shape đã lưu
const isBox = r => { if (!r) return false; const c = clsByNum(r.cls); return c ? c.geom === 'bbox' : r.shape === 'box' || r.shape === 'rbox'; };
/* Vùng đang sửa chuyển sang lớp vẽ SVG riêng: kéo nút/khung chỉ vẽ lại đúng vùng đó, không bắt canvas vẽ lại mọi nhãn mỗi lần rê chuột. */
function liftLayer(r, on){
  if (!r || !drawRenderer) return;
  const want = on ? drawRenderer : map.options.renderer;
  if (r.layer.options.renderer === want) return;
  const vis = group.hasLayer(r.layer);
  if (vis) group.removeLayer(r.layer);
  r.layer.options.renderer = want;
  if (vis) group.addLayer(r.layer);
  restyle(r);
  if (!isBox(r)) { const vung = r.layer.getBounds(); feats.forEach(k => { if (isBox(k) && (!on || vung.intersects(k.layer.getBounds()))) liftLayer(k, on); }); }
}
let boxEd = null;
/* shape 'box' = bbox thường (vẽ bằng R): luôn thẳng hàng, không xoay. 'rbox' (vẽ bằng B, lớp khung V2, SAM) = bbox xoay.
   Khung 'box' cũ mà đang bị nghiêng thì coi như bbox xoay để không méo hình. */
function boxRotatable(r){
  if (r.shape === 'rbox' || (!r.shape && isBox(r))) return true;
  const b = boxOf(serialize(r).geom);
  return !!b && Math.abs(b.a) > 0.005;
}
function boxOf(geom, upright){
  const pts = polysOf(geom).flatMap(p => p[0]);
  if (upright) {                                        // bbox thường: hình chữ nhật thẳng theo khung ảnh
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return x1 > x0 && y1 > y0 ? {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, a: 0} : null;
  }
  const m = minAreaRect(pts); if (!m) return null;
  const [c0, c1, c2, c3] = m.corners;
  let w = Math.hypot(c1[0] - c0[0], c1[1] - c0[1]), h = Math.hypot(c3[0] - c0[0], c3[1] - c0[1]), a = Math.atan2(c1[1] - c0[1], c1[0] - c0[0]);
  while (a > Math.PI / 4) { a -= Math.PI / 2; [w, h] = [h, w]; }          // giữ góc trong ±45° để núm xoay luôn ở cạnh "trên"
  while (a < -Math.PI / 4) { a += Math.PI / 2; [w, h] = [h, w]; }
  return {cx: (c0[0] + c2[0]) / 2, cy: (c0[1] + c2[1]) / 2, w, h, a};
}
const boxAxes = b => ({u: [Math.cos(b.a), Math.sin(b.a)], v: [-Math.sin(b.a), Math.cos(b.a)]});
function boxPt(b, s, t){ const {u, v} = boxAxes(b); return [b.cx + s * u[0] + t * v[0], b.cy + s * u[1] + t * v[1]]; }
const boxCorners = b => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) => boxPt(b, s * b.w / 2, t * b.h / 2).map(x => Math.round(x * 100) / 100));
const boxGeom = b => { const c = boxCorners(b); return {type: 'Polygon', coordinates: [[...c, c[0]]]}; };
function boxLocal(b, p){ const {u, v} = boxAxes(b), dx = p[0] - b.cx, dy = p[1] - b.cy; return [dx * u[0] + dy * u[1], dx * v[0] + dy * v[1]]; }
const BOX_HANDLES = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]];
function startBoxEdit(fid){
  const r = feats.get(fid);
  if (!r || hiddenCls.has(r.cls) || (boxEd && boxEd.fid === fid)) return;
  if (editingId != null) stopEdit();
  const rot = boxRotatable(r);
  const b = boxOf(serialize(r).geom, !rot); if (!b) return;
  editingId = fid;
  const col = clsByNum(r.cls)?.color; setNodeColors(col);
  liftLayer(r, true);
  boxEd = {fid, b, rot, prev: serialize(r), hs: [], move: null, drag: null, rotLine: null};
  const mk = (cls, h) => {
    const m = L.marker([0, 0], {snapIgnore: true, pmIgnore: true, icon: L.divIcon({className: 'marker-icon ' + cls, iconSize: [11, 11]}), draggable: true, keyboard: false, zIndexOffset: 1000}).addTo(map);
    m._h = h;
    m.on('dragstart', () => { boxEd.drag = {b0: {...boxEd.b}}; }).on('drag', onBoxDrag).on('dragend', () => { boxEd.drag = null; commitBox(); });
    boxEd.hs.push(m);
  };
  BOX_HANDLES.forEach(([s, t]) => mk(s && t ? 'bh-c' : 'bh-e', {s, t}));
  if (rot) {                                             // chỉ bbox xoay mới có núm xoay
    mk('bh-rot', {rot: true});
    boxEd.rotLine = L.polyline([[0, 0], [0, 0]], {snapIgnore: true, pmIgnore: true, color: contrastFor(col), weight: 1.2, interactive: false, ...(drawRenderer ? {renderer: drawRenderer} : {})}).addTo(map);
  }
  map.on('zoomend', placeBoxHandles);
  placeBoxHandles();
}
function stopBoxEdit(){
  if (!boxEd) return;
  boxEd.hs.forEach(m => map.removeLayer(m)); if (boxEd.rotLine) map.removeLayer(boxEd.rotLine);
  map.off('zoomend', placeBoxHandles);
  if (boxEd.move) map.dragging.enable();
  map.getContainer().classList.remove('box-move');
  liftLayer(feats.get(boxEd.fid), false);
  boxEd = null;
}
function placeBoxHandles(skip){
  if (!boxEd) return;
  const b = boxEd.b, off = 24 / Math.pow(2, map.getZoom());   // núm xoay cách cạnh trên 24 px màn hình
  boxEd.hs.forEach(m => {
    if (m === skip) return;
    const h = m._h, p = h.rot ? boxPt(b, 0, -b.h / 2 - off) : boxPt(b, h.s * b.w / 2, h.t * b.h / 2);
    m.setLatLng(toLL(p));
  });
  boxEd.rotLine?.setLatLngs([toLL(boxPt(b, 0, -b.h / 2)), toLL(boxPt(b, 0, -b.h / 2 - off))]);
}
function setBoxLive(nb, skip){
  const r = feats.get(boxEd.fid); if (!r) return;
  boxEd.b = nb;
  r.layer.setLatLngs(boxCorners(nb).map(toLL));
  placeBoxHandles(skip);
}
function onBoxDrag(e){
  if (!boxEd) return;
  const h = e.target._h, p = llPix(e.target.getLatLng()), shift = !!e.originalEvent?.shiftKey;
  // Mọi phép tính lấy theo khung lúc BẮT ĐẦU kéo: góc/cạnh đối diện cố định suốt lần kéo, nên kéo vượt qua
  // cạnh đối diện thì khung lật ngược đúng kích thước (trước đây điểm neo trôi theo khung mới nên khung bị dẹt).
  const b = boxEd.drag?.b0 || boxEd.b;
  let nb;
  if (h.rot) {
    if (!boxEd.rot) return;
    let a = Math.atan2(p[0] - b.cx, -(p[1] - b.cy));                 // núm nằm theo hướng -v của khung
    if (shift) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
    nb = {...b, a};
  } else {
    const [s, t] = boxLocal(b, p), s0 = -h.s * b.w / 2, t0 = -h.t * b.h / 2;   // cạnh/góc đối diện đứng yên
    let w = b.w, hh = b.h, cs = 0, ct = 0;
    if (h.s) { w = Math.max(1, Math.abs(s - s0)); cs = (s + s0) / 2; }
    if (h.t) { hh = Math.max(1, Math.abs(t - t0)); ct = (t + t0) / 2; }
    if (shift && h.s && h.t) { const m = Math.max(w, hh); w = hh = m; cs = s0 + Math.sign(s - s0 || 1) * m / 2; ct = t0 + Math.sign(t - t0 || 1) * m / 2; }
    const c = boxPt(b, cs, ct);
    nb = {cx: c[0], cy: c[1], w, h: hh, a: b.a};
  }
  setBoxLive(nb, e.target);
}
function commitBox(){
  if (!boxEd) return;
  const r = feats.get(boxEd.fid); if (!r) return;
  const now = serialize(r);
  if (JSON.stringify(now.geom) === JSON.stringify(boxEd.prev.geom)) { placeBoxHandles(); return; }
  pushUndo('sửa khung', [{fid: r.fid, rec: boxEd.prev}]);
  boxEd.prev = now;
  placeBoxHandles();
  changed(); renderObj();
}
// kéo thân khung để di chuyển
map.on('mousedown', e => {
  if (!boxEd || tool !== 'select' || e.originalEvent.button !== 0 || e.originalEvent.shiftKey) return;
  if (e.originalEvent.target?.closest?.('.leaflet-marker-icon')) return;   // đang bấm vào núm góc/cạnh/xoay: không phải kéo thân
  const [s, t] = boxLocal(boxEd.b, llPix(e.latlng));
  if (Math.abs(s) > boxEd.b.w / 2 || Math.abs(t) > boxEd.b.h / 2) return;
  boxEd.move = {p0: llPix(e.latlng), b0: {...boxEd.b}, moved: false};
  map.dragging.disable();
});
map.on('mousemove', e => {
  if (!boxEd) return;
  const p = llPix(e.latlng);
  if (boxEd.move) {
    const {p0, b0} = boxEd.move, dx = p[0] - p0[0], dy = p[1] - p0[1];
    if (Math.hypot(dx, dy) > 0) boxEd.move.moved = true;
    setBoxLive({...b0, cx: b0.cx + dx, cy: b0.cy + dy});
    return;
  }
  const [s, t] = boxLocal(boxEd.b, p);
  map.getContainer().classList.toggle('box-move', tool === 'select' && Math.abs(s) <= boxEd.b.w / 2 && Math.abs(t) <= boxEd.b.h / 2);
});
document.addEventListener('mouseup', ev => {
  if (!boxEd?.move) return;
  const {p0, b0} = boxEd.move, p = llPix(map.mouseEventToLatLng(ev));   // lấy đúng vị trí lúc thả chuột
  if (p[0] !== p0[0] || p[1] !== p0[1]) { boxEd.move.moved = true; setBoxLive({...b0, cx: b0.cx + p[0] - p0[0], cy: b0.cy + p[1] - p0[1]}); }
  const moved = boxEd.move.moved;
  boxEd.move = null; map.dragging.enable();
  if (moved) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 0); commitBox(); }
});
function nodeCount(r){
  const cnt = a => L.LineUtil.isFlat(a) ? a.length : a.reduce((s, x) => s + cnt(x), 0);
  return cnt(r.layer.getLatLngs());
}
/* Vùng tự cắt (kéo hai đầu đè nhau): hợp lại thành vùng hợp lệ, khoảng bị bao thành lỗ. */
function selfJoin(r){
  if (!LIBS.clip) return false;
  let kinks = false;
  try { kinks = r.layer.pm.hasSelfIntersection ? r.layer.pm.hasSelfIntersection() : false; } catch {}
  if (!kinks) return false;
  let res;
  try { res = lamSachPolys(polygonClipping.union(pixGeom(r.layer).coordinates)); }
  catch (err) { toast('Không nối được chỗ tự chồng: ' + (err.message || err), 'warn'); return false; }
  if (!res || !res.length) return false;
  const fid = r.fid, truoc = editPrev ? polysOf(editPrev.geom).length : 1;
  if (res.length > 1 && res.length > truoc) {                    // sửa nút làm nhãn đứt thành nhiều mảnh rời: tự tách thành các nhãn riêng, không cần bấm T
    res.sort((a, b) => polyArea(b) - polyArea(a));
    const moi = [];
    replaceGeom(r, {type: 'Polygon', coordinates: res[0]});
    res.slice(1).forEach(p => { const nf = nextFid(); moi.push(nf); register({fid: nf, cls: r.cls, geom: {type: 'Polygon', coordinates: p}, xacminh: r.xacminh, note: r.note, src: r.src}); });
    const last = undoStack.at(-1); if (last) last.before.push(...moi.map(id => ({fid: id, rec: null})));     // một lần Ctrl+Z trả cả nhãn về như cũ
    editPrev = serialize(feats.get(fid));
    changed();
    [fid, ...moi].forEach(id => { if (feats.has(id)) capCungTang(id); });    // nối/tách xong vẫn phải chừa khoảng cách với nhãn khác (trước đây bước này bị bỏ qua)
    if (selected.has(fid) && prefs.nodes) startEdit(fid);
    toast(`Nhãn đã đứt rời nên tự tách thành ${res.length} vùng riêng (cùng lớp). Ctrl+Z để quay lại.`, 'ok', 5000);
    return true;
  }
  replaceGeom(r, res.length === 1 ? {type: 'Polygon', coordinates: res[0]} : {type: 'MultiPolygon', coordinates: res});
  editPrev = serialize(feats.get(fid));
  changed();
  capCungTang(fid);                                              // nối xong vẫn phải chừa khoảng cách với nhãn khác (trước đây bước này bị bỏ qua)
  if (selected.has(fid) && prefs.nodes) startEdit(fid);
  toast('Đã nối liền phần tự chồng. Ctrl+Z để quay lại.', 'ok');
  return true;
}

/* Thêm nút: Alt + bấm lên cạnh vùng đang hiện nút. */
const INSERT_R = 12;
let swallowClick = false;
map.getContainer().addEventListener('mousedown', e => {
  if (!e.altKey || e.button !== 0 || editingId == null) return;
  const r = feats.get(editingId); if (!r) return;
  e.preventDefault(); e.stopPropagation(); swallowClick = true;
  const pt = map.mouseEventToContainerPoint(e), ll = r.layer.getLatLngs();
  let best = {d: Infinity};
  const visit = ring => { for (let i = 0; i < ring.length; i++) {
    const a = map.latLngToContainerPoint(ring[i]), b = map.latLngToContainerPoint(ring[(i + 1) % ring.length]);
    const d = L.LineUtil.pointToSegmentDistance(pt, a, b); if (d < best.d) best = {d, ring, i, a, b}; } };
  const walk = a => L.LineUtil.isFlat(a) ? visit(a) : a.forEach(walk);
  walk(ll);
  if (best.d > INSERT_R) { toast('Bấm gần cạnh hơn (trong khoảng 12 px) để thêm nút.'); return; }
  const prev = serialize(r);
  best.ring.splice(best.i + 1, 0, map.containerPointToLatLng(L.LineUtil.closestPointOnSegment(pt, best.a, best.b)));
  r.layer.setLatLngs(ll);
  try { r.layer.pm.disable(); r.layer.pm.enable(pmOptions(r)); } catch {}
  pushUndo('thêm nút', [{fid: r.fid, rec: prev}]); editPrev = serialize(r); changed();
}, true);
map.getContainer().addEventListener('click', e => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); } }, true);

/* Chổi xóa nút: giữ chuột phải rê qua các nút của vùng đang sửa. */
const ERASE_R = 10;
let erase = null;
const eraseRing = document.createElement('div');
eraseRing.className = 'erase-ring'; eraseRing.hidden = true;
map.getContainer().appendChild(eraseRing);
/* Dot con trỏ: khi đang dùng công cụ vẽ hoặc thao tác (khung xoay B, SAM, xóa nút), một dot giống nút nằm đúng tọa độ chuột
   thay cho con trỏ. Các công cụ của Geoman (polygon, chữ nhật, ranh giới, khoét lỗ) dùng dot riêng của Geoman cùng kiểu,
   dot đó còn nhảy tới điểm dính nút khi bật tự dính. */
const cursorDot = document.createElement('div');
cursorDot.className = 'cursor-dot'; cursorDot.hidden = true;
map.getContainer().appendChild(cursorDot);
const ownDotTool = () => tool === 'rbox' || tool === 'sam' || !!erase;
function updateCursorMode(){ map.getContainer().classList.toggle('dot-cursor', !!cur && (tool !== 'select' || !!erase)); if (!ownDotTool()) cursorDot.hidden = true; }
function moveCursorDot(cp){
  if (!cur || !ownDotTool() || !cp) { cursorDot.hidden = true; return; }
  cursorDot.hidden = false;
  cursorDot.style.transform = `translate(${cp.x}px, ${cp.y}px)`;
}
map.on('mouseout', () => { cursorDot.hidden = true; });
/* Kéo bản đồ: dot bám theo tọa độ ảnh (trôi cùng ảnh) như dot của Geoman ở polygon/chữ nhật, không đứng yên trên màn hình. */
map.on('move', () => {
  if (cursorDot.hidden || !mmLast || map._animatingZoom || !ownDotTool()) return;
  const cp = map.latLngToContainerPoint(mmLast);
  cursorDot.style.transform = `translate(${cp.x}px, ${cp.y}px)`;
});
/* Đang phóng to/thu nhỏ: Leaflet chạy hiệu ứng zoom, tọa độ bản đồ của chuột chưa ổn định nên dot của công cụ vẽ đứng yên
   tới khi hết zoom (lăn chuột liên tục thì đứng suốt). Trong lúc zoom, dot riêng bám thẳng theo tọa độ màn hình của chuột;
   zoom xong thì trả lại dot của công cụ vẽ và phát lại vị trí chuột cuối để đường vẽ tạm / điểm dính cập nhật ngay. */
(() => {
  const mc = map.getContainer();
  let zooming = false, last = null, raf = 0;
  const place = () => { raf = 0; if (zooming && last) { cursorDot.hidden = false; cursorDot.style.transform = `translate(${last.x}px, ${last.y}px)`; } };
  mc.addEventListener('mousemove', e => {
    const r = mc.getBoundingClientRect();
    last = {x: e.clientX - r.left, y: e.clientY - r.top, ev: e};
    if (zooming && !raf) raf = requestAnimationFrame(place);
  }, {passive: true});
  mc.addEventListener('mouseleave', () => { last = null; if (zooming) cursorDot.hidden = true; });
  map.on('zoomstart', () => {
    if (!cur || tool === 'select' && !erase) return;
    zooming = true; mc.classList.add('al-zooming'); place();
  });
  map.on('zoomend', () => {
    if (!zooming) return;
    zooming = false; mc.classList.remove('al-zooming');
    if (!ownDotTool()) cursorDot.hidden = true;
    if (!last) return;
    const cp = L.point(last.x, last.y);
    map.fire('mousemove', {containerPoint: cp, layerPoint: map.containerPointToLayerPoint(cp), latlng: map.containerPointToLatLng(cp), originalEvent: last.ev});
  });
})();
function eraseAt(pt){
  const r = feats.get(erase.id); if (!r) return 0;
  let removed = 0, blocked = false;
  const far = ll => map.latLngToContainerPoint(ll).distanceTo(pt) > ERASE_R;
  const prunePoly = rings => {
    const out = [];
    rings.forEach((ring, i) => {
      const keep = ring.filter(far);
      if (keep.length === ring.length) { out.push(ring); return; }
      if (keep.length >= 3) { removed += ring.length - keep.length; out.push(keep); return; }
      if (i > 0) { removed += ring.length; return; }
      blocked = true; out.push(ring);
    });
    return out;
  };
  const ll0 = r.layer.getLatLngs();
  const next = L.LineUtil.isFlat(ll0[0]) ? prunePoly(ll0) : ll0.map(prunePoly);
  if (removed) { r.layer.setLatLngs(next); try { r.layer.pm.disable(); r.layer.pm.enable(pmOptions(r)); } catch {} }
  if (blocked && !erase.warned) { erase.warned = true; toast('Vùng cần giữ ít nhất 3 nút. Muốn bỏ cả vùng thì bấm Delete.'); }
  return removed;
}
const moveRing = pt => { eraseRing.style.left = pt.x + 'px'; eraseRing.style.top = pt.y + 'px'; };
const batDauXoa = e => {
  const r = feats.get(editingId); if (!r) return;
  if (boxEd || isBox(r)) { e.preventDefault(); e.stopPropagation(); toast('Khung chữ nhật không xóa nút được; kéo góc/cạnh để đổi cỡ.'); return; }
  e.preventDefault(); e.stopPropagation();
  const pt = map.mouseEventToContainerPoint(e);
  erase = {id: editingId, prev: serialize(r), removed: 0, pt: null, raf: 0, warned: false};
  map.getContainer().classList.add('erasing'); updateCursorMode();
  eraseRing.style.width = eraseRing.style.height = ERASE_R * 2 + 'px';
  eraseRing.hidden = false; moveRing(pt);
  erase.removed += eraseAt(pt);
};
map.getContainer().addEventListener('mousedown', e => {
  if (e.button !== 2 || editingId == null || tool !== 'select') return;
  batDauXoa(e);
}, true);
document.addEventListener('mousemove', e => {
  if (!erase) return;
  e.preventDefault();
  erase.pt = map.mouseEventToContainerPoint(e); moveRing(erase.pt);
  if (erase.raf) return;
  erase.raf = requestAnimationFrame(() => { if (!erase) return; erase.raf = 0; if (erase.pt) erase.removed += eraseAt(erase.pt); });
}, true);
document.addEventListener('mouseup', e => {
  if (!erase) return;
  e.preventDefault(); e.stopPropagation();
  if (erase.raf) cancelAnimationFrame(erase.raf);
  const r = feats.get(erase.id), n = erase.removed;
  if (r && n) {
    pushUndo('xóa nút', [{fid: r.fid, rec: erase.prev}]);
    if (!selfJoin(r)) { editPrev = serialize(r); changed(); toast(`Đã xóa ${n} nút. Ctrl+Z để lấy lại.`); }
  }
  erase = null; eraseRing.hidden = true; map.getContainer().classList.remove('erasing'); updateCursorMode();
}, true);
map.getContainer().addEventListener('contextmenu', e => { if (editingId != null || erase) { e.preventDefault(); e.stopPropagation(); } }, true);

/* ============================== Chọn nhiều nhãn bằng khung ==============================
   Công cụ V: giữ Shift + nhấn trái rồi kéo = khung chọn (khối tô màu), nhãn chạm khung được thêm vào vùng chọn; Esc hủy.
   Shift + bấm trái không kéo = thêm / bỏ chọn một nhãn. Giữ Shift cũng chặn kéo bản đồ và hộp phóng to. */
function nhanDangRe(){                                // nhãn mà Leaflet đang coi là con trỏ rê trúng (chính cái làm con trỏ thành bàn tay)
  for (const rd of [map.options.renderer, map._renderer, drawRenderer]) {
    const h = rd && rd._hoveredLayer;
    if (h && h._fid != null && feats.has(h._fid) && feats.get(h._fid).cls !== ZONE_CLS && group.hasLayer(h)) return h._fid;
  }
  return null;
}
function nhanDuoiChuot(e, dungRe){                    // nhãn nhỏ nhất đang hiện dưới con trỏ (không tính ranh giới sân bay); không dò ra thì (dungRe) lấy nhãn Leaflet đang rê trúng
  const lp = map.mouseEventToLayerPoint(e);
  let best = null, ba = Infinity;
  feats.forEach((r, fid) => {
    if (!r.layer || !group.hasLayer(r.layer) || r.cls === ZONE_CLS) return;
    let hit = false;
    try { hit = r.layer._containsPoint(lp); } catch {}
    if (!hit) return;
    const b = r.layer.getBounds(), a = Math.abs((b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth()));
    if (a < ba) { ba = a; best = fid; }
  });
  return best != null || !dungRe ? best : nhanDangRe();
}
(function(){
const mc = map.getContainer();
/* Công cụ V: giữ Shift + nhấn trái rồi kéo = khung chọn (như Roboflow): vẽ khối tô màu, thả chuột thì mọi nhãn chạm vào khối được thêm vào vùng chọn.
   Shift + bấm trái không kéo = thêm / bỏ chọn nhãn dưới con trỏ. Giữ Shift cũng chặn kéo bản đồ và hộp zoom. */
const choShift = e => tool === 'select' && e.button === 0 && e.shiftKey && !erase && !(e.target.closest && e.target.closest('.leaflet-marker-pane, .leaflet-popup-pane, .leaflet-control, .leaflet-tooltip-pane'));
const chamKhung = (r, kb) => {                            // nhãn r có chạm khung kb (L.LatLngBounds) không: đỉnh trong khung, góc khung trong nhãn, hoặc cạnh cắt nhau
  const L_ = r.layer; if (!L_ || !L_.getLatLngs || !L_.getBounds().intersects(kb)) return false;
  const rings = []; (function gom(a){ if (!a.length) return; if (a[0] && a[0].lat !== undefined) rings.push(a); else a.forEach(gom); })(L_.getLatLngs());
  const x0 = kb.getWest(), x1 = kb.getEast(), y0 = kb.getSouth(), y1 = kb.getNorth();
  for (const ring of rings) for (const q of ring) if (q.lng >= x0 && q.lng <= x1 && q.lat >= y0 && q.lat <= y1) return true;
  const trong = (px, py) => { let in_ = false; for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.lat > py) !== (b.lat > py) && px < (b.lng - a.lng) * (py - a.lat) / (b.lat - a.lat) + a.lng) in_ = !in_; } return in_; };
  if (trong(x0, y0) || trong(x1, y0) || trong(x0, y1) || trong(x1, y1)) return true;
  const ct = (ax, ay, bx, by, cx, cy, dx, dy) => { const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx); if (!d) return false;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d; return t >= 0 && t <= 1 && u >= 0 && u <= 1; };
  const canh = [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    for (const c of canh) if (ct(a.lng, a.lat, b.lng, b.lat, c[0], c[1], c[2], c[3])) return true; }
  return false;
};
let khung = null, vuaKeo = false;
const dongKhung = () => { if (khung) { khung.el.remove(); khung = null; document.removeEventListener('mousemove', khungDi, true); document.removeEventListener('mouseup', khungTha, true); document.removeEventListener('keydown', khungEsc, true); } };
const khungDi = e => {
  if (!khung) return;
  const r = mc.getBoundingClientRect(), x = Math.min(Math.max(e.clientX - r.left, 0), r.width), y = Math.min(Math.max(e.clientY - r.top, 0), r.height);
  khung.x = x; khung.y = y;
  if (!khung.keo && Math.hypot(x - khung.x0, y - khung.y0) < 5) return;         // dưới 5 px vẫn là một cú bấm
  khung.keo = true; khung.el.style.display = 'block';
  Object.assign(khung.el.style, {left: Math.min(x, khung.x0) + 'px', top: Math.min(y, khung.y0) + 'px', width: Math.abs(x - khung.x0) + 'px', height: Math.abs(y - khung.y0) + 'px'});
};
const khungTha = e => {
  if (!khung) return;
  khungDi(e);
  const k = khung; dongKhung();
  if (!k.keo) return;                                                           // không kéo: để cú click xử lý (bấm chọn / bỏ chọn một nhãn)
  vuaKeo = true; setTimeout(() => { vuaKeo = false; }, 0);
  const kb = L.latLngBounds(map.containerPointToLatLng([k.x0, k.y0]), map.containerPointToLatLng([k.x, k.y]));
  const ds = new Set(selected); let them = 0;
  feats.forEach((r, fid) => {
    if (r.cls === ZONE_CLS || !r.layer || !group.hasLayer(r.layer) || hiddenCls.has(r.cls) || ds.has(fid)) return;
    let ok = false; try { ok = chamKhung(r, kb); } catch {}
    if (ok) { ds.add(fid); them++; }
  });
  select([...ds]);
  if (selected.size > 1 && prefs.tab !== 'obj') showTab('obj');
  toast(them ? `Đã chọn thêm ${them} nhãn trong khung, đang chọn ${selected.size}.` : 'Không có nhãn nào chạm vào khung.', them ? 'ok' : 'warn', 2500);
};
const khungEsc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dongKhung(); vuaKeo = true; setTimeout(() => { vuaKeo = false; }, 0); } };
mc.addEventListener('mousedown', e => {
  if (!choShift(e)) return;
  e.preventDefault(); e.stopPropagation();
  const r = mc.getBoundingClientRect(), x0 = e.clientX - r.left, y0 = e.clientY - r.top, el = document.createElement('div');
  el.style.cssText = 'position:absolute;display:none;z-index:900;pointer-events:none;box-sizing:border-box;border:1.5px dashed var(--accent,#3b82f6);background:color-mix(in srgb, var(--accent,#3b82f6) 28%, transparent)';
  mc.appendChild(el);
  dongKhung(); khung = {x0, y0, x: x0, y: y0, el, keo: false};
  document.addEventListener('mousemove', khungDi, true); document.addEventListener('mouseup', khungTha, true); document.addEventListener('keydown', khungEsc, true);
}, true);
mc.addEventListener('click', e => {
  if (vuaKeo) { e.preventDefault(); e.stopPropagation(); return; }                // cú click sinh ra sau khi thả khung kéo
  if (!choShift(e)) return;
  e.preventDefault(); e.stopPropagation();
  const best = nhanDuoiChuot(e, true);
  if (best == null) return;
  const ds = new Set(selected); if (ds.has(best)) ds.delete(best); else ds.add(best);
  select([...ds]);
  if (selected.size > 1 && prefs.tab !== 'obj') showTab('obj');
}, true);
  map.boxZoom.disable();
})();


/* ============================== Công cụ vẽ ============================== */
const TOOL_TEXT = {
  select: 'Chọn',
  poly: 'Vẽ vùng',
  rect: 'Chữ nhật',
  rbox: 'Khung xoay',
  sanbay: 'Ranh giới sân bay',
  hole: 'Khoét lỗ',
  sam: 'SAM',
};
let holeTarget = null;
function setTool(t, opt = {}){
  if (!cur && t !== 'select') { toast('Thêm và mở một ảnh trước.'); return; }
  if (t !== 'select' && t !== 'rbox' && t !== 'sam' && !LIBS.pm) { toast('Thư viện vẽ chưa tải được (cần Internet khi mở trang).', 'bad'); return; }
  if (t === 'hole') {
    const ids = [...selected].filter(id => feats.get(id)?.cls !== undefined);
    if (ids.length !== 1) { toast('Chọn đúng một vùng rồi bấm K để khoét lỗ.'); return; }
    if (isBox(feats.get(ids[0]))) { toast('Khung bbox luôn là hình chữ nhật, không khoét lỗ được.', 'warn'); return; }
    if (feats.get(ids[0]).khoa) { toast('Nhãn đang khóa nên không khoét lỗ được. Mở khóa trước.', 'warn'); return; }
    if (!LIBS.clip) { toast('Thiếu thư viện cắt vùng.', 'bad'); return; }
    holeTarget = ids[0];
  } else holeTarget = null;
  if (t === 'sam' && !samLocalOk() && !server?.models?.length) { toast(IN_APP ? 'SAM chưa sẵn sàng: model đang tải hoặc chưa có (xem tab Model).' : 'Cần mở trang qua máy chủ và có model SAM (.pt).', 'warn'); return; }
  if (tool === 'sam' && t !== 'sam') samClear(false);
  stopEdit();
  if (LIBS.pm) map.pm.disableDraw();
  rboxReset();
  tool = t;
  const col = t === 'sanbay' ? '#f97316' : t === 'hole' ? '#e5484d' : (clsByNum(activeCls)?.color || '#94a3b8');
  const R = drawRenderer ? {renderer: drawRenderer} : {};
  const style = {color: col, fillColor: col, fillOpacity: 0.15, weight: 1.5, ...R};
  const line = contrastFor(col);                       // đường nối giữa các nút khi đang vẽ: mảnh, khác màu lớp
  setNodeColors(col);
  if (t === 'poly' || t === 'sanbay' || t === 'hole')
    map.pm.enableDraw('Polygon', {continueDrawing: t === 'poly', snappable: prefs.snap > 0, snapDistance: prefs.snap || 1, tooltips: false, cursorMarker: true,
      pathOptions: style, templineStyle: {color: line, weight: 1.2, ...R}, hintlineStyle: {color: line, dashArray: [4, 4], weight: 1.2, ...R}});
  if (t === 'rect') map.pm.enableDraw('Rectangle', {continueDrawing: true, tooltips: false, cursorMarker: true, pathOptions: style});
  map.dragging[t === 'sam' && !samLocalOk() ? 'disable' : 'enable']();
  map.boxZoom[t === 'sam' ? 'disable' : 'enable']();   // máy riêng: tắt kéo hộp rồi tự zoom (Shift + kéo)
  if (t === 'select' && selected.size === 1 && prefs.nodes) startEdit([...selected][0]);
  updateCursorMode();
  renderMode(); if (t === 'sam') samHint(); scheduleMergeHints(); if (typeof capNhatKhoaNhan === 'function') capNhatKhoaNhan();
}
map.on('pm:create', e => {
  const layer = e.layer;
  group.removeLayer(layer);
  let geom = pixGeom(layer);
  if (tool === 'hole') { applyHoleCut(geom); return; }
  const fid = nextFid();
  pushUndo(tool === 'sanbay' ? 'vẽ ranh giới sân bay' : 'vẽ vùng', [{fid, rec: null}]);
  if (tool === 'sanbay') {
    register({fid, cls: ZONE_CLS, geom, src: 'tay'});
    if (cfg.zone && cur.zone !== 'polygon') { cur.zone = 'polygon'; toast('Đã khai báo ảnh có ranh giới sân bay.'); }
    datKhoaZone(true, true);                           // vẽ xong thì khóa: công cụ S thoát, vẽ nhãn khác ngay được
    toast('Đã vẽ ranh giới sân bay và khóa lại. Chọn lớp rồi vẽ nhãn trong vùng; mở khóa ở bảng Lớp hiển thị khi cần sửa ranh giới.', 'ok', 6000);
  } else {
    const c = clsByNum(activeCls);
    // vẽ bằng R: bbox thường (thẳng, không xoay); polygon của lớp khung: đổi thành bbox xoay ôm sát
    const shape = c?.geom !== 'bbox' ? null : e.shape === 'Rectangle' ? 'box' : 'rbox';
    const b = shape ? boxOf(geom, shape === 'box') : null;
    register({fid, cls: c ? c.num : 0, geom: b ? boxGeom(b) : geom, src: 'tay', ...(b ? {shape} : {})});
    if (b && e.shape === 'Polygon') toast(`${c.name} là lớp khung: đã đổi vùng vừa vẽ thành khung chữ nhật ôm sát. Lần sau dùng R (thẳng) hoặc B (xoay).`);
  }
  if (tool !== 'sanbay') capCungTang(fid);              // vẽ đè lên nhãn khác: xử lý chỗ chồng
  changed(); renderObj();
  mhFocus = fid;                                        // vừa vẽ xong: hiện nút Gộp với vùng cùng lớp chạm hoặc đè lên
  scheduleMergeHints();
});
map.on('pm:drawend', () => setTimeout(() => {
  if (['poly', 'rect', 'sanbay', 'hole'].includes(tool) && LIBS.pm && !map.pm.globalDrawModeEnabled()) setTool('select');
}, 0));

/* Enter: kết thúc polygon đang vẽ */
document.addEventListener('keydown', e => {                // Enter: kết thúc đường/polygon đang vẽ
  if (e.key !== 'Enter' || !LIBS.pm || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  for (const s of ['Polygon']) {
    const d = map.pm.Draw[s];
    try { if (d.enabled() && d._layer?.getLatLngs().length >= (s === 'Line' ? 2 : 3)) { e.preventDefault(); d._finishShape(); return; } } catch {}
  }
});

/* Khung xoay (bbox): điểm 1, điểm 2 là một cạnh; điểm 3 lấy bề rộng. */
const rbox = {pts: [], line: null, poly: null, mouse: null};
function rboxReset(){
  rbox.pts = []; rbox.mouse = null;
  if (rbox.line) { map.removeLayer(rbox.line); rbox.line = null; } if (rbox.poly) { map.removeLayer(rbox.poly); rbox.poly = null; }
  (rbox.dots || []).forEach(m => map.removeLayer(m)); rbox.dots = [];
}
function rboxCorners(p1, p2, p3){
  const ux = p2[0] - p1[0], uy = p2[1] - p1[1], L2 = Math.hypot(ux, uy) || 1;
  const nx = -uy / L2, ny = ux / L2, d = (p3[0] - p1[0]) * nx + (p3[1] - p1[1]) * ny;
  return [p1, p2, [p2[0] + nx * d, p2[1] + ny * d], [p1[0] + nx * d, p1[1] + ny * d]];
}
function drawRbox(){
  setTimeout(updateUndoButtons, 0);
  const col = clsByNum(activeCls)?.color || '#94a3b8';
  if (rbox.line) { map.removeLayer(rbox.line); rbox.line = null; }
  if (rbox.poly) { map.removeLayer(rbox.poly); rbox.poly = null; }
  const pts = rbox.mouse ? [...rbox.pts, rbox.mouse] : rbox.pts;
  // các điểm đã đặt của khung xoay hiện dot giống nút của polygon
  rbox.dots = rbox.dots || [];
  while (rbox.dots.length > rbox.pts.length) map.removeLayer(rbox.dots.pop());
  rbox.pts.forEach((p, i) => {
    if (!rbox.dots[i]) rbox.dots[i] = L.marker(toLL(p), {snapIgnore: true, pmIgnore: true, icon: L.divIcon({className: 'marker-icon', iconSize: [11, 11]}), interactive: false, keyboard: false}).addTo(map);
    else rbox.dots[i].setLatLng(toLL(p));
  });
  const R = drawRenderer ? {renderer: drawRenderer} : {};
  if (pts.length === 2) rbox.line = L.polyline(pts.map(toLL), {snapIgnore: true, pmIgnore: true, color: contrastFor(col), weight: 1.2, dashArray: '4 4', interactive: false, ...R}).addTo(map);
  if (pts.length === 3) rbox.poly = L.polygon(rboxCorners(...pts).map(toLL), {snapIgnore: true, pmIgnore: true, color: contrastFor(col), weight: 1.2, dashArray: '4 4', fillColor: col, fillOpacity: 0.15, interactive: false, ...R}).addTo(map);
}
const llPix = ll => [ll.lng, -ll.lat];
map.on('click', e => {
  if (tool === 'select' && !e.originalEvent.shiftKey && !swallowClick) { if (selected.size) select([]); return; }
  if (tool !== 'rbox') return;
  rbox.pts.push(llPix(e.latlng)); rbox.mouse = null;
  if (rbox.pts.length === 3) {
    const corners = rboxCorners(...rbox.pts).map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);
    rboxReset();
    const c = clsByNum(activeCls), fid = nextFid();
    pushUndo('vẽ khung xoay', [{fid, rec: null}]);
    register({fid, cls: c ? c.num : 0, geom: {type: 'Polygon', coordinates: [[...corners, corners[0]]]}, src: 'tay', ...(c?.geom === 'bbox' ? {shape: 'rbox'} : {})});
    if (c && c.geom !== 'bbox') toast(`${c.name} không phải máy bay, xe nên vùng vừa vẽ là polygon.`);
    capCungTang(fid);
    changed(); renderObj();
  } else drawRbox();
});
// Rê chuột: gom về tối đa một lần cập nhật mỗi khung hình (requestAnimationFrame) thay vì mỗi sự kiện chuột.
let mmLast = null, mmCp = null, mmQueued = false;
map.on('mousemove', e => {
  mmLast = e.latlng; mmCp = e.containerPoint;
  if (mmQueued) return;
  mmQueued = true;
  requestAnimationFrame(() => {
    mmQueued = false;
    moveCursorDot(mmCp);
    const p = llPix(mmLast);
    if (cur) { const el = $('#cursorPos'); el.hidden = false; el.textContent = `x ${Math.floor(p[0])} · y ${Math.floor(p[1])}${cursorGeoText(p)}`; }
    if (tool === 'rbox' && rbox.pts.length) { rbox.mouse = p; drawRbox(); }
  });
});

/* ============================== Khoét lỗ, gộp, tách, lấp ============================== */
function polysOf(geom){ return geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : []; }
function geomFromPolys(res){ return res.length === 1 ? {type: 'Polygon', coordinates: res[0]} : {type: 'MultiPolygon', coordinates: res}; }
const polyCls = () => cfg.classes.filter(k => k.geom !== 'bbox');
/* Khoét lỗ. */
function applyHoleCut(cutGeom){
  const fid = holeTarget, r = feats.get(fid);
  holeTarget = null; setTool('select');
  if (!r) return;
  const prev = serialize(r);
  let res;
  try { res = lamSachPolys(polygonClipping.difference(polysOf(prev.geom), polysOf(cutGeom))); }       // bỏ nét thừa/sliver sót dọc mép khoét
  catch (err) { toast('Không khoét được: ' + (err.message || err), 'warn'); return; }
  if (!res.length) { toast('Hình khoét phủ kín cả vùng nên không áp dụng. Muốn bỏ cả vùng thì bấm Delete.', 'warn'); select([fid]); return; }
  const before = [{fid, rec: prev}];
  res.sort((a, b) => polyArea(b) - polyArea(a));
  replaceGeom(r, {type: 'Polygon', coordinates: res[0]});
  const created = res.slice(1).map(p => { const nf = nextFid(); before.push({fid: nf, rec: null}); return register({fid: nf, cls: r.cls, geom: {type: 'Polygon', coordinates: p}, xacminh: r.xacminh, note: r.note, src: r.src})?.fid; }).filter(Boolean);
  pushUndo('khoét lỗ', before);
  select([fid]); changed();
  toast(created.length ? `Khoét đứt vùng: đã tách thành ${created.length + 1} vùng riêng. Bấm phần muốn bỏ rồi Delete.` : 'Đã khoét lỗ. Ctrl+Z để quay lại.', 'ok');
}
/* ===== Hai nhãn khác lớp chồng nhau: bắt buộc khoét, hỏi khoét nhãn nào =====
   Không phân biệt tầng: hai nhãn khác lớp (kể cả nằm trọn trong nhau, kể cả chồng rất ít) không được chồng lấn. Nhãn vừa vẽ, sửa hoặc đổi lớp đè lên nhãn khác lớp:
   - chồng thật (≥ 0,5 px² sau khi bỏ mảnh mỏng): hiện hộp hỏi cho từng cặp, chỉ chọn khoét nhãn vẽ sau hoặc nhãn vẽ trước (không còn "Giữ nguyên", Esc không đóng).
     Khác tầng chọn sẵn khoét nhãn tầng thấp, cùng tầng chọn sẵn nhãn vẽ sau. Nhãn bị phủ gần trọn mà được chọn khoét thì bị xóa. Nhiều cặp cùng hai lớp có ô "làm tương tự".
   - chồng mảnh mỏng hoặc chưa tới 0,5 px², chạm nhau, hay cách nhau chưa tới 0,03 px (CACH_MIN): tự cắt nhãn vừa vẽ chừa khoảng cách, không hỏi.
   - hai nhãn CÙNG lớp chồng/chạm nhau: cũng tự cắt nhãn vừa vẽ (muốn liền thì gộp bằng nút Gộp). Khoét xong luôn trừ nhãn kia nở thêm 0,0315 px.
   - nhãn Ignore (tầng 9) chồng/chạm nhãn khác: luôn khoét nhãn kia chừa chỗ cho Ignore, không hỏi (nhãn kia đang khóa thì cắt Ignore).
   Không áp dụng cho: khung bbox, ranh giới sân bay; hai nhãn cùng đang khóa thì bỏ qua.
   Phần khoét gộp chung vào bước hoàn tác của thao tác vừa làm. Chốt ảnh: còn cặp chồng thì không chốt, hỏi khoét hết trước (chanChot). */
const capDaGiu = new Set();
['#lyTuKhoet', '#lyBoGoc'].forEach(s => { const l = $(s)?.closest('label'); if (l) l.hidden = true; });   // luôn bật, không cho tắt
const khoaCap = (truoc, sau) => `${cur.id}:${truoc}:${sau}`;
function capCungTang(fid){ hoiKhoet(fid); }
const hangKhoet = [];                                      // các cặp đang chờ người dùng chọn: {truoc, sau, anh, buoc}
let khoetDangHoi = null;
function phanChong(a, b){
  const ag = serialize(a).geom, bg = serialize(b).geom;
  if (!bboxHit(geomBBox(ag), geomBBox(bg))) return null;
  const x = clipSafe('intersection', polysOf(ag), polysOf(bg)); if (!x) return null;
  const sach = lamSachPolys(x);                            // bỏ mảnh mỏng do hai mép sát nhau
  return sach.reduce((s, p) => s + polyArea(p), 0) >= 0.5 ? sach : null;
}
/* Xét một cặp (r là nhãn vừa vẽ/sửa): chồng mỏng/rất nhỏ thì gọt khỏi r (r khóa thì gọt nhãn kia), chồng thật thì đưa vào hàng hỏi. */
const nhanXetChong = r => !!r && r.cls !== ZONE_CLS && !isBox(r) && !!clsByNum(r.cls);
const laIgnore = r => clsByNum(r.cls)?.tier === 9;
/* Khoảng cách tối thiểu: mọi cặp nhãn (kể cả cùng lớp) phải cách nhau ≥ CACH_MIN px. Cắt x ra khỏi y nở CACH_CAT; còn chưa tới 2% thì xóa x.
   snaps: ảnh chụp trước khi cắt (cho hoàn tác). Trả về 'xoa' | 'cat' | null. Giữ x là một nhãn (MultiPolygon nếu bị đứt), bỏ mảnh vụn < 0,05 px². */
function catCach(x, y, snaps){
  const truoc = serialize(x), kq = cachRa(truoc.geom, serialize(y).geom, undefined, x.fid); if (!kq) return null;
  const con = kq.filter(p => polyArea(p) >= 0.05);
  if (!snaps.some(s => s.fid === x.fid)) snaps.push({fid: x.fid, rec: truoc});
  if (con.reduce((s, p) => s + polyArea(p), 0) < geomArea(truoc.geom) * 0.02) { removeRec(x.fid); return 'xoa'; }
  replaceGeom(x, geomFromPolys(con));
  return 'cat';
}
let catXoa = [];                                            // nhãn bị xóa vì nằm gần trọn trong nhãn cùng lớp (để báo)
function xetCapChong(r, o, gotSnaps, buoc){
  if (o.fid === r.fid || !feats.has(r.fid) || !feats.has(o.fid) || !nhanXetChong(o) || (o.khoa && r.khoa)) return false;
  if (!ganNhau(serialize(r).geom, serialize(o).geom)) return false;
  const ig = laIgnore(r) !== laIgnore(o);                   // một bên là Ignore: khoét bên kia, không hỏi
  if (!ig && o.cls !== r.cls && phanChong(r, o)) {         // khác lớp chồng thật: hỏi
    const truoc = Math.min(r.fid, o.fid), sau = Math.max(r.fid, o.fid);
    if (!hangKhoet.some(h => h.truoc === truoc && h.sau === sau)) hangKhoet.push({truoc, sau, anh: cur, buoc});
    return true;
  }
  let bi = ig ? (laIgnore(r) ? o : r) : r;                 // cùng lớp chồng nhau, chạm hoặc sát dưới 0,03 px: tự cắt nhãn vừa vẽ chừa khoảng cách
  if (bi.khoa) bi = bi === r ? o : r;
  const kia = bi === r ? o : r;
  if (catCach(bi, kia, gotSnaps) === 'xoa') catXoa.push(bi.fid);
  return false;
}
/* Trước khi chốt: quét mọi cặp nhãn khác lớp của ảnh. Gọt các chỗ chồng mỏng, còn chồng thật thì không cho chốt và hỏi khoét từng cặp. */
function chanChot(){
  if (!cur || !LIBS.clip) return false;
  const ds = [...feats.values()].filter(nhanXetChong).sort((a, b) => a.fid - b.fid), gotSnaps = [];
  let n = 0;
  catXoa = [];
  for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) if (xetCapChong(ds[j], ds[i], gotSnaps, null)) n++;
  if (gotSnaps.length) { pushUndo('chừa khoảng cách giữa các nhãn', gotSnaps); changed(); renderObj(); baoCatXoa(); }
  if (!n) return false;
  toast(`Còn ${n} cặp nhãn khác lớp chồng nhau. Chọn khoét từng cặp rồi bấm lại.`, 'bad', 6000);
  setTimeout(hienHoiKhoet, 0);
  return true;
}
function hoiKhoet(fid){
  if (!cur || !LIBS.clip) return;
  const r = feats.get(fid); if (!r || r.cls === ZONE_CLS || isBox(r)) return;
  if (!clsByNum(r.cls)) return;
  const gotSnaps = []; catXoa = [];
  [...feats.values()].forEach(o => xetCapChong(r, o, gotSnaps, undoStack.at(-1)));
  if (gotSnaps.length) {                                   // gộp vào bước hoàn tác của thao tác vừa làm
    const last = undoStack.at(-1);
    if (last) { const co = new Set(last.before.map(b => b.fid)); last.before.push(...gotSnaps.filter(s => !co.has(s.fid))); }
    else pushUndo('chừa khoảng cách giữa các nhãn', gotSnaps);
    const dangSua = editingId == null && feats.has(fid) && selected.has(fid) && prefs.nodes && tool === 'select';
    if (dangSua) startEdit(fid);
    baoCatXoa();
  }
  if (hangKhoet.length) setTimeout(hienHoiKhoet, 0);
}
function baoCatXoa(){
  if (catXoa.length) toast(`Đã xóa ${catXoa.length === 1 ? 'nhãn #' + catXoa[0] : catXoa.length + ' nhãn'} vì nằm gần trọn trong nhãn khác (Ctrl+Z để quay lại).`, 'warn', 5000);
  catXoa = [];
}
function hienHoiKhoet(){
  const dlg = $('#dlgKhoet');
  if (khoetDangHoi || dlg.open) return;
  let h, a, b, chong;
  while ((h = hangKhoet.shift())) {                        // bỏ qua cặp không còn chồng nhau (đã khoét ở bước trước, đã xóa, đã đổi ảnh)
    a = feats.get(h.truoc); b = feats.get(h.sau);
    if (h.anh === cur && a && b && a.cls !== b.cls && (chong = phanChong(a, b))) break;
  }
  if (!h) return;
  const vien = chong.map(p => layerFromPix({type: 'Polygon', coordinates: p})).filter(Boolean);
  vien.forEach(l => { l.options.pmIgnore = true; l.options.interactive = false; l.setStyle({color: '#facc15', weight: 3, dashArray: '6 4', fillColor: '#facc15', fillOpacity: 0.45}); l.addTo(map); });
  const khungChong = L.latLngBounds([]); vien.forEach(l => khungChong.extend(L.latLngBounds(l.getLatLngs().flat(2))));
  if (khungChong.isValid()) {                              // đang nhìn xa, chỗ chồng chỉ vài điểm trên màn hình: khoanh vòng vàng để tìm thấy mà không phải phóng to
    const p = map.latLngToContainerPoint(khungChong.getNorthWest()), q = map.latLngToContainerPoint(khungChong.getSouthEast());
    if (Math.max(q.x - p.x, q.y - p.y) < 30) {
      const v = L.circleMarker(khungChong.getCenter(), {radius: 22, color: '#facc15', weight: 3, fill: false, interactive: false, pmIgnore: true}).addTo(map);
      vien.push(v);
    }
  }
  const cungKieu = hangKhoet.filter(x => cungCapLop(x, a.cls, b.cls));   // các cặp còn chờ thuộc đúng hai lớp này
  $('#khoetHet').checked = false;
  $('#khoetHetDong').hidden = !cungKieu.length;
  $('#khoetHetChu').textContent = `Làm tương tự cho ${cungKieu.length} cặp còn lại cùng hai lớp này`;
  khoetDangHoi = {...h, vien, lopTruoc: a.cls, lopSau: b.cls};
  const dienTich = g => geomArea(serialize(g).geom), giao = chong.reduce((s, p) => s + polyArea(p), 0);
  const ten = r => `${clsByNum(r.cls)?.name || r.cls} #${r.fid}`;
  [['#khoetSau', b, 'vẽ sau'], ['#khoetTruoc', a, 'vẽ trước']].forEach(([id, r, khi]) => {
    const nut = $(id);
    nut.disabled = !!r.khoa;
    nut.textContent = `Khoét nhãn ${khi}: ${ten(r)}, tầng ${clsByNum(r.cls)?.tier}${r.khoa ? ' (đang khóa)' : giao > dienTich(r) * 0.98 ? ' (sẽ bị xóa)' : ''}`;
  });
  $('#khoetT').textContent = clsByNum(a.cls).tier === clsByNum(b.cls).tier ? 'Hai nhãn cùng tầng đang đè nhau' : 'Hai nhãn khác tầng đang đè nhau';
  $('#khoetMsg').textContent = `${ten(a)} (vẽ trước) và ${ten(b)} (vẽ sau) đang chồng nhau ở phần viền vàng.`;
  dlg.returnValue = '';
  dlg.show();                                             // không dùng showModal: bản đồ phía sau vẫn kéo và thu phóng được
  document.body.classList.add('hoi-khoet');               // phần còn lại bị khóa tới khi chọn xong
  setTimeout(toiChoChong, 0);                             // đưa tới chỗ chồng, giữ mức thu phóng
  const thapTruoc = clsByNum(a.cls).tier < clsByNum(b.cls).tier;           // khác tầng: chọn sẵn nhãn tầng thấp; cùng tầng: nhãn vẽ sau
  const chonSan = b.khoa || (thapTruoc && !a.khoa) ? $('#khoetTruoc') : $('#khoetSau');
  [$('#khoetTruoc'), $('#khoetSau')].forEach(n => n.classList.toggle('pri', n === chonSan));
  chonSan.focus();
}
const cungCapLop = (x, c1, c2) => {
  const p = feats.get(x.truoc), q = feats.get(x.sau);
  return !!p && !!q && x.anh === cur && ((p.cls === c1 && q.cls === c2) || (p.cls === c2 && q.cls === c1)) && !!phanChong(p, q);
};
function khoetCap(biKhoet, chua, buoc){
  const x = feats.get(biKhoet), y = feats.get(chua); if (!x || !y || x.khoa) return;
  const xg = serialize(x).geom, dangSua = editingId === x.fid;
  const tho = cachRa(xg, serialize(y).geom, undefined, x.fid); if (!tho) { toast('Không khoét được hai nhãn này (lỗi hình học).', 'warn'); return; }   // trừ nhãn kia nở thêm 0,03 px: khoét xong hai nhãn cũng không chạm nhau
  const kq = lamSachPolys(tho);
  const snaps = [{fid: x.fid, rec: serialize(x)}], xoa = kq.reduce((s, p) => s + polyArea(p), 0) < geomArea(xg) * 0.02;
  if (xoa) removeRec(x.fid);
  else {
    kq.sort((a, b) => polyArea(b) - polyArea(a));
    replaceGeom(x, {type: 'Polygon', coordinates: kq[0]});
    kq.slice(1).forEach(p => { const nf = nextFid(); snaps.push({fid: nf, rec: null}); register({fid: nf, cls: x.cls, geom: {type: 'Polygon', coordinates: p}, xacminh: x.xacminh, note: x.note, src: x.src}); });
    if (dangSua && selected.has(x.fid)) startEdit(x.fid);
  }
  if (buoc && undoStack.includes(buoc)) { const co = new Set(buoc.before.map(s => s.fid)); buoc.before.push(...snaps.filter(s => !co.has(s.fid))); redoStack.length = 0; }
  else pushUndo('khoét nhãn chồng nhau', snaps);
  snaps.forEach(sn => { if (feats.has(sn.fid)) hoiKhoet(sn.fid); });   // xét lại khoảng cách của nhãn vừa khoét và các phần bị đứt ra (có thể còn đè nhãn khác)
  changed(); renderObj(); scheduleMergeHints();
  toast(`${xoa ? 'Đã xóa' : 'Đã khoét'} nhãn #${biKhoet} (Ctrl+Z để quay lại).`, 'ok', 4000);
}
/* Các nhát khoét ứng với một lựa chọn: [{bi, chua, buoc, cap}], gồm cả các cặp "làm tương tự" nếu có tích. Dùng chung cho xem trước và khi bấm. */
function dsKhoet(h, chon){
  const ds = [h];
  if ($('#khoetHet').checked) ds.push(...hangKhoet.filter(x => cungCapLop(x, h.lopTruoc, h.lopSau)));
  const lopKhoet = chon === 'sau' ? h.lopSau : chon === 'truoc' ? h.lopTruoc : null;
  return ds.map((x, k) => {
    const khoetTruoc = k === 0 ? chon === 'truoc' : feats.get(x.truoc)?.cls === lopKhoet;
    return {bi: khoetTruoc ? x.truoc : x.sau, chua: khoetTruoc ? x.sau : x.truoc, buoc: x.buoc, cap: x};
  });
}
/* Rê chuột lên một lựa chọn: vẽ tạm hình của nhãn sau khi khoét (nhãn thật tạm ẩn), rời chuột thì trả lại. Chưa đổi dữ liệu. */
let xemTruoc = null;
function boXemTruoc(){
  if (!xemTruoc) return;
  xemTruoc.lop.forEach(l => l.remove());
  xemTruoc.an.forEach(r => { if (feats.get(r.fid) === r) restyle(r); });
  map.getContainer().classList.remove('xem-truoc');
  khoetDangHoi?.vien.forEach(l => l.addTo(map));
  xemTruoc = null;
}
function hienXemTruoc(chon){
  boXemTruoc();
  const h = khoetDangHoi; if (!h || h.anh !== cur) return;
  h.vien.forEach(l => l.remove());
  map.getContainer().classList.add('xem-truoc');           // giấu nút sửa node để thấy rõ hình mới
  xemTruoc = {lop: [], an: []};
  if (chon === 'giu') return;
  const moiHinh = new Map();                               // fid -> các mảnh còn lại
  dsKhoet(h, chon).forEach(({bi, chua}) => {
    const x = feats.get(bi), y = feats.get(chua); if (!x || !y || x.khoa) return;
    const xp = moiHinh.get(bi) || polysOf(serialize(x).geom); if (!xp.length) return;
    let kq; try { kq = lamSachPolys(cachRa(xp.length ? {type: 'MultiPolygon', coordinates: xp} : serialize(x).geom, moiHinh.has(chua) ? {type: 'MultiPolygon', coordinates: moiHinh.get(chua)} : serialize(y).geom, undefined, bi) || []); } catch { return; }
    moiHinh.set(bi, kq.reduce((t, p) => t + polyArea(p), 0) < geomArea(serialize(x).geom) * 0.02 ? [] : kq);
  });
  moiHinh.forEach((polys, fid) => {
    const r = feats.get(fid), mau = clsByNum(r.cls)?.color || '#94a3b8';
    r.layer.setStyle({opacity: 0, fillOpacity: 0}); xemTruoc.an.push(r);
    const them = (p, kieu) => { const l = layerFromPix({type: 'Polygon', coordinates: p}); if (!l) return; l.options.pmIgnore = true; l.options.interactive = false; l.setStyle(kieu); l.addTo(map); xemTruoc.lop.push(l); };
    if (!polys.length) polysOf(serialize(r).geom).forEach(p => them(p, {color: '#ef4444', weight: 2, dashArray: '4 4', fillOpacity: 0}));   // nhãn sẽ bị xóa: chỉ còn viền đỏ đứt
    else polys.forEach(p => them(p, {color: mau, weight: 2.5, fillColor: mau, fillOpacity: 0.45}));
  });
}
/* Tự đưa tới chỗ chồng khi hộp hỏi mở (mỗi cặp một lần): GIỮ mức thu phóng người dùng đang xem. Chỗ chồng đã nằm trong khung nhìn (không bị hộp che)
   thì đứng yên; nằm ngoài thì chỉ dịch tới, và chỉ thu nhỏ nếu nó không vừa khung. Không bao giờ tự phóng to. */
function toiChoChong(){
  const h = khoetDangHoi; if (!h || h.daToi || !h.vien.length) return;
  h.daToi = true;
  const b = L.latLngBounds([]); h.vien.forEach(l => b.extend(l.getLatLngs ? L.latLngBounds(l.getLatLngs().flat(2)) : l.getLatLng()));
  if (!b.isValid()) return;
  const day = $('#dlgKhoet').offsetHeight + 60, co = map.getSize();
  const p = map.latLngToContainerPoint(b.getNorthWest()), q = map.latLngToContainerPoint(b.getSouthEast());
  if (p.x >= 40 && p.y >= 40 && q.x <= co.x - 40 && q.y <= co.y - day) return;
  map.fitBounds(b, {paddingTopLeft: [40, 40], paddingBottomRight: [40, day], maxZoom: map.getZoom(), animate: true});
}
$$('#dlgKhoet button').forEach(n => { n.addEventListener('mouseenter', () => hienXemTruoc(n.value)); n.addEventListener('mouseleave', boXemTruoc); });
$('#khoetHet').addEventListener('change', boXemTruoc);
$('#dlgKhoet').addEventListener('close', () => {
  boXemTruoc();
  document.body.classList.remove('hoi-khoet');
  const h = khoetDangHoi, chon = $('#dlgKhoet').returnValue;
  if (!h) return;
  h.vien.forEach(l => l.remove());
  if (h.anh === cur) {
    if (chon === 'sau' || chon === 'truoc') {
      const ds = dsKhoet(h, chon);
      ds.slice(1).forEach(d => { const k = hangKhoet.indexOf(d.cap); if (k >= 0) hangKhoet.splice(k, 1); });
      ds.forEach(d => khoetCap(d.bi, d.chua, d.buoc));
    } else if (khoetEsc) {
      // Esc: không khoét, trả các nhãn về vị trí cũ = hoàn tác đúng bước (vẽ/kéo node) gây ra chỗ chồng này
      const k = h.buoc ? undoStack.indexOf(h.buoc) : -1;
      for (let i = hangKhoet.length - 1; i >= 0; i--) if (hangKhoet[i].buoc === h.buoc) hangKhoet.splice(i, 1);
      if (k >= 0) {
        undoStack.splice(k, 1); stopEdit();
        redoStack.push({label: h.buoc.label, after: snap(h.buoc.before.map(b => b.fid))});
        applySnap(h.buoc.before); updateUndoButtons();
        toast(`Đã trả nhãn về như cũ (hoàn tác: ${h.buoc.label}).`, 'ok', 4000);
      } else toast('Không trả lại được vị trí cũ (không còn bước hoàn tác). Hai nhãn vẫn chồng nhau, cần khoét hoặc sửa trước khi chốt ảnh.', 'warn', 6000);
    } else hangKhoet.unshift({truoc: h.truoc, sau: h.sau, anh: h.anh, buoc: h.buoc});   // bắt buộc khoét: chưa chọn thì hỏi lại
  }
  khoetEsc = false;
  khoetDangHoi = null;
  setTimeout(hienHoiKhoet, 0);
});
let khoetEsc = false;
/* Trong lúc hỏi: bản đồ chỉ cho kéo và thu phóng; không chọn, vẽ, sửa hay dùng phím tắt. Esc: không khoét, trả cặp nhãn về vị trí cũ (hoàn tác bước gây chồng). */
['click', 'dblclick', 'contextmenu', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'].forEach(ten => window.addEventListener(ten, e => {
  if (!khoetDangHoi || !map.getContainer().contains(e.target) || e.target.closest('.leaflet-control-zoom')) return;
  if (e.button === 0 && /down|up/.test(ten)) return;       // giữ chuột trái: kéo bản đồ
  e.preventDefault(); e.stopImmediatePropagation();
}, true));
window.addEventListener('keydown', e => {
  if (!khoetDangHoi) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); khoetEsc = true; $('#dlgKhoet').close(); return; }
  if (e.key === 'Tab' || /^Arrow|^[-+=]$/.test(e.key)) return;
  if ((e.key === 'Enter' || e.key === ' ') && $('#dlgKhoet').contains(e.target)) return;
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
function mergeSelected(ids = [...selected]){
  if (ids.length < 2) { toast('Chọn ít nhất 2 vùng (Shift + bấm) để gộp.'); return; }
  if (ids.some(id => isBox(feats.get(id)))) { toast('Khung bbox (máy bay, xe…) mỗi khung là một đối tượng, không gộp được.', 'warn'); return; }
  if (ids.some(id => feats.get(id)?.khoa)) { toast('Có nhãn đang khóa nên không gộp được. Mở khóa trước.', 'warn'); return; }
  if (!LIBS.clip) { toast('Thiếu thư viện gộp vùng.', 'bad'); return; }
  const recs = ids.map(id => serialize(feats.get(id)));
  let res, gan = {tol: 0, cau: false};
  try { gan = unionGan(recs.map(r => r.geom)); res = lamSachPolys(gan.res); }          // hợp thuần; vùng chạm mép lệch nhẹ thì kéo sát cạnh rồi hợp lại; bỏ nét thừa
  catch (err) { toast('Không gộp được: ' + (err.message || err), 'warn'); return; }
  if (!res.length) return;
  const main = recs.reduce((a, b) => geomArea(b.geom) > geomArea(a.geom) ? b : a);
  stopEdit();
  ids.forEach(removeRec);
  const fid = nextFid();
  register({fid, cls: main.cls, geom: geomFromPolys(res), xacminh: [...new Set(recs.map(r => r.xacminh).filter(Boolean))].join('; '),
    note: [...new Set(recs.map(r => r.note).filter(Boolean))].join('; '), src: 'tay'});
  pushUndo('gộp vùng', [...recs.map(r => ({fid: r.fid, rec: r})), {fid, rec: null}]);
  select([fid]); changed();
  const classes = new Set(recs.map(r => r.cls));
  toast(`Đã gộp ${recs.length} vùng.${gan.tol || gan.cau ? ' Mép hai vùng lệch nhẹ nên đã được nối sát lại.' : ''}${classes.size > 1 ? ' Các vùng khác lớp, đã lấy lớp của vùng lớn nhất.' : ''}${res.length > 1 ? ` Kết quả có ${res.length} phần rời thật sự (cách nhau xa, T để tách).` : ''}`, classes.size > 1 ? 'warn' : 'ok');
}
function splitSelected(){
  const before = [], out = [];
  [...selected].forEach(fid => {
    const r = feats.get(fid); if (r.khoa) return; const s = serialize(r);
    if (s.geom.type !== 'MultiPolygon' || s.geom.coordinates.length < 2) return;
    const parts = [...s.geom.coordinates].sort((a, b) => polyArea(b) - polyArea(a));
    before.push({fid, rec: s});
    replaceGeom(r, {type: 'Polygon', coordinates: parts[0]}); out.push(fid);
    parts.slice(1).forEach(p => { const nf = nextFid(); before.push({fid: nf, rec: null}); register({fid: nf, cls: r.cls, geom: {type: 'Polygon', coordinates: p}, xacminh: r.xacminh, note: r.note, src: r.src}); out.push(nf); });
  });
  if (!before.length) { toast('Vùng đang chọn chỉ có một phần liền, không có gì để tách.'); return; }
  pushUndo('tách vùng', before);
  select(out); changed();
  toast(`Đã tách thành ${out.length} vùng riêng.`, 'ok');
}
/* Dọn nét thừa (đường thẳng không diện tích, sliver mỏng) của các vùng đang chọn */
function doSach(){
  const before = []; let n = 0, mat = 0;
  [...selected].forEach(fid => {
    const r = feats.get(fid); if (!r || r.khoa || isBox(r)) return;
    const s = serialize(r), nut = demNutGan(s.geom); if (!coNetThua(s.geom) && !nut) return;
    let g = lamSachGeom(s.geom); if (!g) { mat++; return; }
    if (nut) { const t = gonNutGan(polysOf(g), fid); if (t) g = geomFromPolys(t); }          // gỡ nút sát nhau (cụm nút ở góc sau khi khoét chừa 0,03 px)
    before.push({fid, rec: s}); replaceGeom(r, g); n++;
  });
  if (!n) { toast(mat ? 'Vùng chỉ toàn nét thừa, không dọn được (xóa vùng nếu không cần).' : 'Vùng đang chọn không có nét thừa nào.'); return; }
  pushUndo('dọn nét thừa', before); select([...selected].filter(id => feats.has(id))); changed(); renderObj();
  toast(`Đã dọn nét thừa của ${n} vùng. Ctrl+Z để quay lại.`, 'ok');
}
function fillHoles(){
  const before = []; let n = 0;
  [...selected].forEach(fid => {
    const r = feats.get(fid); if (r.khoa) return; const s = serialize(r);
    const polys = polysOf(s.geom); const holes = polys.reduce((a, p) => a + p.length - 1, 0);
    if (!holes) return;
    before.push({fid, rec: s}); n += holes;
    replaceGeom(r, geomFromPolys(polys.map(p => [p[0]])));
  });
  if (!n) { toast('Vùng đang chọn không có lỗ nào.'); return; }
  pushUndo('lấp lỗ', before); changed(); renderObj();
  toast(`Đã lấp ${n} lỗ. Ctrl+Z để quay lại.`, 'ok');
}
function toRotatedBox(){
  const before = [];
  [...selected].forEach(fid => {
    const r = feats.get(fid); if (r.khoa || !isBox(r)) return; const s = serialize(r);
    const pts = polysOf(s.geom).flatMap(p => p[0]);
    const m = minAreaRect(pts); if (!m) return;
    before.push({fid, rec: s});
    replaceGeom(r, {type: 'Polygon', coordinates: [[...m.corners, m.corners[0]]]}); r.shape = 'rbox';
  });
  if (!before.length) return;
  pushUndo('ép khung xoay', before); changed(); renderObj();
  toast('Đã đổi thành khung xoay nhỏ nhất ôm vùng.', 'ok');
}
let xoaHoi = null;             // {sig, luc, toast}: xóa nhiều vùng đang chờ ấn lần nữa
function deleteSelected(xacNhan = false){
  if (!selected.size) { toast('Chưa chọn vùng nào để xóa.'); return; }
  const sig = [...selected].sort((a, b) => a - b).join(',');
  if (selected.size >= UNDO_HOI && !xacNhan && !(xoaHoi && xoaHoi.sig === sig && Date.now() - xoaHoi.luc < UNDO_HOI_MS)) {
    xoaHoi?.toast?.remove();
    xoaHoi = {sig, luc: Date.now(), toast: toastAction(`Sắp xóa ${selected.size} vùng đang chọn. Ấn Delete lần nữa để xóa.`, 'Xóa', () => deleteSelected(true), UNDO_HOI_MS)};
    return;
  }
  xoaHoi?.toast?.remove(); xoaHoi = null;
  const kd = [...selected].filter(id => feats.get(id)?.khoa).length;
  if (kd) { toast(kd === selected.size ? 'Nhãn đang khóa nên không xóa được. Bấm nút khóa ở thanh phía trên bản đồ để mở khóa.' : `${kd} nhãn đang khóa nên không xóa: bỏ chúng khỏi lựa chọn hoặc mở khóa trước.`, 'warn'); return; }
  const before = snap([...selected]);
  [...selected].forEach(removeRec);
  pushUndo('xóa vùng', before);
  changed(); renderObj();
  toast(`Đã xóa ${before.length} vùng. Ctrl+Z để lấy lại.`);
}
/* Đổi nhãn đang chọn thành RANH GIỚI SÂN BAY (vẽ nhầm lớp khác): giữ nguyên hình, chỉ đổi loại. Đang khóa ranh giới thì mở khóa để còn chỉnh nút. */
function doiSangZone(){
  const ids = [...selected].filter(id => { const r = feats.get(id); return r && r.cls !== ZONE_CLS && !r.khoa; });
  const bo = ids.filter(id => isBox(feats.get(id)));
  const ok = ids.filter(id => !isBox(feats.get(id)));
  if (bo.length) toast('Khung bbox (máy bay, xe…) không đổi thành ranh giới sân bay được.', 'warn');
  if (!ok.length) return;
  pushUndo('đổi thành ranh giới sân bay', snap(ok)); stopEdit();
  ok.forEach(id => {
    const r = feats.get(id); r.cls = ZONE_CLS; r.shape = null;
    group.removeLayer(r.layer); if (!hiddenCls.has(ZONE_CLS)) group.addLayer(r.layer);
    restyle(r);
  });
  if (cfg.zone && cur.zone !== 'polygon') cur.zone = 'polygon';
  if (zoneKhoa()) datKhoaZone(false, true);
  feats.forEach(ganKhoaZone);
  changed(); select(ok);
  renderClasses(); renderObj(); renderMode();
  toast(`Đã đổi ${ok.length} vùng thành ranh giới sân bay (đang mở khóa để bạn chỉnh nút). Ctrl+Z để quay lại.`, 'ok', 6000);
}
function assignClass(num, choPhepZone){
  if (num === ZONE_CLS) { if (choPhepZone && cfg.zone) doiSangZone(); return; }
  const c = clsByNum(num); if (!c) return;
  activeCls = num;
  if (selected.size) {
    const kd = [...selected].filter(id => feats.get(id).khoa).length;
    if (kd) toast(`${kd} nhãn đang khóa nên giữ nguyên lớp.`, 'warn');
    const giuKhung = c.geom === 'bbox' ? [] : [...selected].filter(id => isBox(feats.get(id)));
    if (giuKhung.length) toast(`${giuKhung.length === 1 ? 'Khung bbox' : giuKhung.length + ' khung bbox'} giữ nguyên lớp: chỉ đổi được sang lớp máy bay, xe.`, 'warn', 5000);
    const ids = [...selected].filter(id => (choPhepZone || feats.get(id).cls !== ZONE_CLS) && feats.get(id).cls !== num && !feats.get(id).khoa && !giuKhung.includes(id));
    const tuZone = ids.filter(id => feats.get(id).cls === ZONE_CLS);
    if (ids.length) {
      pushUndo('đổi lớp', snap(ids));
      stopEdit();
      let boxed = 0;
      ids.forEach(id => {
        const r = feats.get(id); const laZone = r.cls === ZONE_CLS; r.cls = num;
        if (laZone) { r.layer.options.interactive = true; group.removeLayer(r.layer); if (!hiddenCls.has(num)) group.addLayer(r.layer); }
        if (c.geom === 'bbox') {                         // lớp khung: đổi vùng thành hình chữ nhật nhỏ nhất ôm nó
          if (r.shape !== 'box') r.shape = 'rbox';      // bbox thường giữ thẳng; vùng khác thành bbox xoay ôm sát
          const g = serialize(r).geom, b = boxOf(g, r.shape === 'box');
          if (b && JSON.stringify(boxGeom(b)) !== JSON.stringify(g)) { replaceGeom(r, boxGeom(b)); boxed++; }
        }
        restyle(r);
      });
      ids.forEach(id => capCungTang(id));                // đổi sang lớp cùng tầng với nhãn đang bị đè: khoét nhãn đó chừa chỗ
      changed();
      if (selected.size === 1 && prefs.nodes && tool === 'select') startEdit([...selected][0]);
      toast(`Đã gán “${c.name}” cho ${ids.length} vùng.${tuZone.length ? ' Ranh giới sân bay đã đổi thành lớp thường.' : ''}${boxed ? ` ${boxed} vùng đã chuyển thành khung chữ nhật.` : ''}`);
    }
  }
  renderClasses(); renderObj(); renderMode();
}

/* ============================== Thay đổi và tự lưu ============================== */
/* Trạng thái hiển thị "AI gán": ảnh chỉ có vùng AI vẽ sẵn, người chưa sửa gì. Mọi thay đổi khác (vẽ, sửa nút, đổi lớp, xóa, hoàn tác…)
   đều tính là người sửa: cur.nguoi_sua = true, ảnh về "Đang gán". Các chỗ AI vẽ sẵn gọi changedByAI() thay cho changed(). */
let aiDangVe = false;
function changedByAI(){ aiDangVe = true; try { changed(); } finally { aiDangVe = false; } }
/* ===== Vùng normal (lớp 27) = vùng chưa xác định =====
   Từ bản 1.6.3: normal có thể nằm trong ranh giới sân bay và chồng lên nhãn khác (ví dụ lô cốt chưa rõ nằm trong đường lăn), không còn tự khoét.
   Trong mask, normal được vẽ sau cùng nên phủ lên mọi lớp bên dưới; huấn luyện bỏ qua pixel normal, phần đường lăn xung quanh vẫn là đường lăn.
   Hàm capNormal giữ lại nhưng không làm gì (capSig còn được chỗ khác đặt lại). */
let capSig = '';
function capNormal(khongUndo){
  return false;
  if (!cur || !LIBS.clip || cfg.ignore == null) return false;
  const zr = [], nr = [];
  feats.forEach(r => { if (r.cls === ZONE_CLS) zr.push(r); else if (r.cls === cfg.ignore && !r.khoa) nr.push(r); });
  if (!zr.length || !nr.length) { capSig = ''; return false; }
  const sigOf = () => [...zr, ...nr].filter(r => feats.has(r.fid)).map(r => r.fid + ':' + JSON.stringify(pixGeom(r.layer).coordinates)).join('|');
  const sig = sigOf(); if (sig === capSig) return false;
  const zones = zr.flatMap(r => polysOf(serialize(r).geom)), snaps = []; let bo = 0;
  nr.forEach(r => {
    const s0 = serialize(r); let res;
    try { res = polygonClipping.difference(polysOf(s0.geom), zones); } catch { return; }
    const dien = res.reduce((a, p) => a + polyArea(p), 0);
    if (s0 && geomArea(s0.geom) - dien < 0.5) return;                       // không có phần nào nằm trong ranh giới
    snaps.push({fid: r.fid, rec: s0});
    if (!res.length) { removeRec(r.fid); bo++; } else replaceGeom(r, geomFromPolys(res));
  });
  capSig = sigOf();
  if (!snaps.length) return false;
  if (!khongUndo) {
    const last = undoStack.at(-1), co = new Set((last?.before || []).map(b => b.fid)), them = snaps.filter(x => !co.has(x.fid));
    if (last) last.before.push(...them); else pushUndo('khoét vùng normal', snaps);
  }
  select([...selected].filter(id => feats.has(id)));
  toast(bo ? `Vùng normal nằm trọn trong ranh giới sân bay nên đã bỏ (${bo}); các vùng còn lại được khoét phần chồng lên ranh giới.` : 'Vùng normal không chồng lên ranh giới sân bay: đã tự khoét phần nằm trong ranh giới (Ctrl+Z để quay lại).', 'ok', 5000);
  return true;
}
function changed(){
  if (!cur) return;
  capNormal(capKhongUndo);
  dirty = true;
  if (!aiDangVe) cur.nguoi_sua = true;
  else if (cur.nguoi_sua == null) cur.nguoi_sua = [...feats.values()].some(r => r.src !== 'ai');   // ảnh tạo từ bản cũ: có vùng người vẽ thì coi là đã sửa
  if (cur.status !== 'Dang_gan') {
    cur.history.push({t: nowISO(), su_kien: 'sua_sau_chot', truoc: cur.status});
    cur.status = 'Dang_gan'; cur.qc = null;
    toast('Ảnh đã chốt vừa bị sửa: trạng thái về Đang gán, cần chốt lại.', 'warn');
  }
  cur.qc = cur.qc ? {...cur.qc, cu: true} : null;
  markDirty();
  renderClasses(); renderImages(); renderHeader(); renderQCBadge(); scheduleMask(); scheduleList(); snapInvalidate(); scheduleNames(); scheduleMergeHints(); if (typeof capNhatToaDo === 'function') capNhatToaDo(); if (typeof capNhatKhoaNhan === 'function') capNhatKhoaNhan();
}
/* ===== Lưu: tự lưu theo chu kỳ (mặc định 60 giây, người dùng chọn) hoặc lưu thủ công (Ctrl+S / nút Lưu).
   Chuyển ảnh, chốt ảnh, xuất gói luôn lưu trước. Đóng trang khi còn thay đổi chưa lưu thì trình duyệt hỏi lại. ===== */
let dirtySince = 0;
const saveMode = () => prefs.saveMode === 'manual' ? 'manual' : 'auto';
const saveEveryMs = () => Math.min(3600, Math.max(5, +prefs.saveEvery || 60)) * 1000;
const fmtDur = s => s >= 60 ? `${Math.floor(s / 60)} phút${s % 60 ? ` ${s % 60} giây` : ''}` : `${s} giây`;
function armAutoSave(){
  clearTimeout(saveTimer); saveTimer = null;
  if (!dirty || saveMode() !== 'auto') return;
  saveTimer = setTimeout(() => saveCurrent('tu_dong'), Math.max(0, dirtySince + saveEveryMs() - Date.now()));
}
function markDirty(){
  dirty = true;
  if (!dirtySince) { dirtySince = Date.now(); armAutoSave(); }
  renderSaveChip();
}
function renderSaveChip(){
  const chip = $('#saveChip'), btn = $('#btnSave');
  if (btn) btn.disabled = !cur || !dirty;
  if (!dirty) return;
  if (saveMode() === 'auto') {
    const left = Math.max(0, Math.ceil((dirtySince + saveEveryMs() - Date.now()) / 1000));
    chip.textContent = `Chưa lưu · tự lưu sau ${fmtDur(left)}`;
  } else chip.textContent = 'Chưa lưu · bấm Lưu hoặc Ctrl+S';
  chip.className = 'chip warn';
}
setInterval(() => { if (dirty) renderSaveChip(); }, 1000);
async function saveCurrent(how){
  clearTimeout(saveTimer); saveTimer = null;
  if (!cur) return;
  if (!curSan) return true;                              // ảnh chưa nạp xong hoặc nạp lỗi: không có gì trên bản đồ để lưu, không được ghi đè nhãn đã lưu
  cur.feats = [...feats.values()].map(serialize);
  const ok = await persistState(cur);
  if (ok) { dirty = false; dirtySince = 0; }
  const chip = $('#saveChip'), t = new Date().toLocaleTimeString('vi-VN', {hour: '2-digit', minute: '2-digit', second: '2-digit'});
  chip.textContent = ok ? `${how === 'tu_dong' ? 'Đã tự lưu' : 'Đã lưu'} ${t}` : 'Không lưu được vào trình duyệt';
  chip.className = 'chip ' + (ok ? 'ok' : 'bad');
  if (!ok) { dirty = true; armAutoSave(); }
  renderSaveChip();
  return ok;
}
async function manualSave(){
  if (!cur) { toast('Chưa mở ảnh nào.'); return; }
  if (!dirty) { toast('Không có thay đổi mới cần lưu.'); return; }
  const ok = await saveCurrent('tay');
  toast(ok ? `Đã lưu ${cur.id}.` : 'Không lưu được vào trình duyệt (bộ nhớ đầy hoặc chế độ ẩn danh?).', ok ? 'ok' : 'bad');
}
// Ctrl+S ở mọi nơi trên trang (kể cả khi đang gõ trong ô nhập): lưu nhãn thay vì lưu trang web
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); manualSave(); }
}, true);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && dirty && saveMode() === 'auto') saveCurrent('tu_dong'); });
/* Phút gán: cộng dồn khi trang đang hiện và có thao tác trong 90 giây gần nhất. */
let lastAct = Date.now();
['mousedown', 'keydown', 'wheel'].forEach(ev => document.addEventListener(ev, () => { lastAct = Date.now(); }, {passive: true, capture: true}));
setInterval(() => {
  if (cur && document.visibilityState === 'visible' && Date.now() - lastAct < 90000) { cur.minutes = Math.round((cur.minutes + 0.25) * 100) / 100; if (!dirty) persistState(cur); }
}, 15000);
window.addEventListener('beforeunload', e => {
  if (!dirty) return;
  if (saveMode() === 'auto') saveCurrent('tu_dong');   // cố lưu; vẫn hỏi lại vì trình duyệt có thể đóng trước khi lưu xong
  if (window.AIRLABEL_APP) return;                     // app desktop: cửa sổ app tự hỏi lưu trước khi thoát (window.__alDong)
  e.preventDefault(); e.returnValue = '';
});
