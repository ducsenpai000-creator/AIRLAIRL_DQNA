/* ============================== Băm SHA-256 (dùng được cả khi không có crypto.subtle, ví dụ mở qua LAN bằng http) ============================== */
const SHA_K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
function sha256js(bytes){
  const n = bytes.length, total = ((n + 9 + 63) >> 6) << 6, m = new Uint8Array(total);
  m.set(bytes); m[n] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 8, Math.floor(n / 0x20000000), false); dv.setUint32(total - 4, (n << 3) >>> 0, false);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x, k) => (x >>> k) | (x << (32 - k));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map(x => x.toString(16).padStart(8, '0')).join('');
}
async function sha256Hex(data){
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data instanceof Blob ? await data.arrayBuffer() : data);
  if (window.crypto?.subtle) {
    try { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join(''); } catch {}
  }
  return sha256js(bytes);
}

/* ============================== Hệ tọa độ (.prj dạng ESRI WKT) ============================== */
const GCS_WGS84 = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
function prjFor(epsg){
  if (epsg === 4326) return GCS_WGS84;
  if (epsg === 3857) return `PROJCS["WGS_1984_Web_Mercator_Auxiliary_Sphere",${GCS_WGS84},PROJECTION["Mercator_Auxiliary_Sphere"],PARAMETER["False_Easting",0.0],PARAMETER["False_Northing",0.0],PARAMETER["Central_Meridian",0.0],PARAMETER["Standard_Parallel_1",0.0],PARAMETER["Auxiliary_Sphere_Type",0.0],UNIT["Meter",1.0]]`;
  const m = /^32([67])(\d{2})$/.exec(String(epsg));
  if (m) {
    const z = +m[2], north = m[1] === '6';
    return `PROJCS["WGS_1984_UTM_Zone_${z}${north ? 'N' : 'S'}",${GCS_WGS84},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",${north ? '0.0' : '10000000.0'}],PARAMETER["Central_Meridian",${-183 + 6 * z}.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;
  }
  return crsDef(epsg)?.wkt || null;                    // VN-2000 (4756, 3405, 3406)
}
const isGeographic = epsg => { const d = crsDef(epsg); return d ? !!d.geog : (+epsg === 4326 || (+epsg >= 4000 && +epsg < 5000)); };

/* ============================== Shapefile (polygon) ============================== */
const closeRing = r => (r.length && (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1])) ? [...r, r[0]] : r;
// Quy ước shapefile: vòng ngoài theo chiều kim đồng hồ, lỗ ngược chiều (trục y hướng lên).
function shpRings(polys){
  const out = [];
  polys.forEach(p => p.forEach((ring, i) => {
    let rr = closeRing(ring);
    const a = ringArea(rr);
    if ((i === 0 && a > 0) || (i > 0 && a < 0)) rr = rr.slice().reverse();
    out.push(rr);
  }));
  return out;
}
function writeShapefile(records, fields){
  // records: [{polys (tọa độ bản đồ), attrs}]
  const rings = records.map(r => shpRings(r.polys));
  const contentLen = rs => 44 + 4 * rs.length + 16 * rs.reduce((s, r) => s + r.length, 0);
  const shpLen = 100 + rings.reduce((s, rs) => s + 8 + contentLen(rs), 0);
  const shp = new DataView(new ArrayBuffer(shpLen)), shx = new DataView(new ArrayBuffer(100 + 8 * rings.length));
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity;
  const bb = rs => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; rs.forEach(r => r.forEach(([x, y]) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; })); return [x0, y0, x1, y1]; };
  const boxes = rings.map(bb);
  boxes.forEach(b => { if (b[0] < X0) X0 = b[0]; if (b[1] < Y0) Y0 = b[1]; if (b[2] > X1) X1 = b[2]; if (b[3] > Y1) Y1 = b[3]; });
  if (!rings.length) X0 = Y0 = X1 = Y1 = 0;
  const header = (dv, len) => {
    dv.setInt32(0, 9994, false); dv.setInt32(24, len / 2, false); dv.setInt32(28, 1000, true); dv.setInt32(32, 5, true);
    [X0, Y0, X1, Y1].forEach((v, i) => dv.setFloat64(36 + i * 8, v, true));
  };
  header(shp, shpLen); header(shx, 100 + 8 * rings.length);
  let o = 100;
  rings.forEach((rs, i) => {
    const cl = contentLen(rs);
    shx.setInt32(100 + i * 8, o / 2, false); shx.setInt32(104 + i * 8, cl / 2, false);
    shp.setInt32(o, i + 1, false); shp.setInt32(o + 4, cl / 2, false); o += 8;
    shp.setInt32(o, 5, true); boxes[i].forEach((v, k) => shp.setFloat64(o + 4 + k * 8, v, true));
    const np = rs.reduce((s, r) => s + r.length, 0);
    shp.setInt32(o + 36, rs.length, true); shp.setInt32(o + 40, np, true);
    let p = o + 44, start = 0;
    rs.forEach(r => { shp.setInt32(p, start, true); p += 4; start += r.length; });
    rs.forEach(r => r.forEach(([x, y]) => { shp.setFloat64(p, x, true); shp.setFloat64(p + 8, y, true); p += 16; }));
    o += cl;
  });
  return {shp: new Uint8Array(shp.buffer), shx: new Uint8Array(shx.buffer), dbf: writeDbf(records.map(r => r.attrs), fields)};
}
const enc = new TextEncoder();
function fitBytes(s, len){
  let b = enc.encode(String(s ?? ''));
  if (b.length <= len) return b;
  let str = String(s);
  while (enc.encode(str).length > len) str = str.slice(0, -1);
  return enc.encode(str);
}
function writeDbf(rows, fields){
  const hl = 32 + 32 * fields.length + 1, rl = 1 + fields.reduce((s, f) => s + f.len, 0);
  const buf = new Uint8Array(hl + rl * rows.length + 1), dv = new DataView(buf.buffer), d = new Date();
  buf[0] = 3; buf[1] = d.getFullYear() - 1900; buf[2] = d.getMonth() + 1; buf[3] = d.getDate();
  dv.setUint32(4, rows.length, true); dv.setUint16(8, hl, true); dv.setUint16(10, rl, true);
  fields.forEach((f, i) => {
    const o = 32 + 32 * i;
    buf.set(enc.encode(f.name.slice(0, 10)), o);
    buf[o + 11] = f.type.charCodeAt(0); buf[o + 16] = f.len; buf[o + 17] = f.dec || 0;
  });
  buf[hl - 1] = 0x0d;
  rows.forEach((row, r) => {
    let o = hl + r * rl;
    buf[o++] = 0x20;
    fields.forEach(f => {
      buf.fill(0x20, o, o + f.len);
      const v = row[f.name];
      if (f.type === 'N') { const s = v == null || v === '' ? '' : String(Math.round(+v)); const b = enc.encode(s.slice(-f.len)); buf.set(b, o + f.len - b.length); }
      else buf.set(fitBytes(v, f.len), o);
      o += f.len;
    });
  });
  buf[buf.length - 1] = 0x1a;
  return buf;
}

/* ============================== GeoTIFF (uint8, không nén) ============================== */
function writeGeoTiff({w, h, spp, data, geo, nodata, canhO}){          // canhO: cạnh ô; có canhO thì data rỗng, chỉ trả phần đầu file, các ô (đủ canhO×canhO) nối phía sau
  const tags = [];
  const T = (tag, type, vals) => tags.push({tag, type, vals});
  const epsg = geo?.epsg || null;
  T(256, 4, [w]); T(257, 4, [h]); T(258, 3, Array(spp).fill(8)); T(259, 3, [1]); T(262, 3, [spp >= 3 ? 2 : 1]);
  const soO = canhO ? Math.ceil(w / canhO) * Math.ceil(h / canhO) : 0;
  T(277, 3, [spp]); T(284, 3, [1]); T(339, 3, Array(spp).fill(1));
  if (canhO) { T(322, 4, [canhO]); T(323, 4, [canhO]); T(324, 4, Array(soO).fill(0)); T(325, 4, Array(soO).fill(canhO * canhO * spp)); }
  else { T(273, 4, [0]); T(278, 4, [h]); T(279, 4, [w * h * spp]); }
  if (geo) {
    const g = gtOf(geo);
    if (g[2] || g[4]) T(34264, 12, [g[1], g[2], 0, g[0], g[4], g[5], 0, g[3], 0, 0, 0, 0, 0, 0, 0, 1]);   // có xoay: ModelTransformation
    else { T(33550, 12, [g[1], -g[5], 0]); T(33922, 12, [0, 0, 0, g[0], g[3], 0]); }
    if (geo.gk_raw) {                                  // ảnh gốc tự định nghĩa hệ: chép nguyên khóa GeoKey để mask cùng hệ y hệt ảnh
      T(34735, 3, geo.gk_raw.dir);
      if (geo.gk_raw.dbl?.length) T(34736, 12, geo.gk_raw.dbl);
      if (geo.gk_raw.asc) T(34737, 2, [...enc.encode(geo.gk_raw.asc), 0]);
    } else {
      const keys = [[1024, 0, 1, epsg && isGeographic(epsg) ? 2 : 1], [1025, 0, 1, 1]];
      if (epsg && laMaEpsg(epsg)) keys.push([isGeographic(epsg) ? 2048 : 3072, 0, 1, +epsg]);
      T(34735, 3, [1, 1, 0, keys.length, ...keys.flat()]);
    }
  }
  if (nodata != null) T(42113, 2, [...enc.encode(String(nodata)), 0]);
  tags.sort((a, b) => a.tag - b.tag);
  const SZ = {2: 1, 3: 2, 4: 4, 12: 8};
  const ifdLen = 2 + tags.length * 12 + 4;
  let extra = 8 + ifdLen;
  const extOff = tags.map(t => { const n = t.vals.length * SZ[t.type]; if (n <= 4) return 0; const off = extra; extra += n + (n & 1); return off; });
  const dataOff = extra, total = dataOff + data.length;
  const buf = new ArrayBuffer(total), dv = new DataView(buf), u8 = new Uint8Array(buf);
  dv.setUint16(0, 0x4949, true); dv.setUint16(2, 42, true); dv.setUint32(4, 8, true);
  dv.setUint16(8, tags.length, true);
  const put = (off, type, v) => { if (type === 3) dv.setUint16(off, v, true); else if (type === 4) dv.setUint32(off, v, true); else if (type === 12) dv.setFloat64(off, v, true); else dv.setUint8(off, v); };
  tags.forEach((t, i) => {
    const o = 10 + i * 12, vals = t.tag === 273 ? [dataOff] : t.tag === 324 ? t.vals.map((_, k) => dataOff + k * canhO * canhO * spp) : t.vals;
    dv.setUint16(o, t.tag, true); dv.setUint16(o + 2, t.type, true); dv.setUint32(o + 4, vals.length, true);
    const base = extOff[i] || o + 8;
    if (extOff[i]) dv.setUint32(o + 8, extOff[i], true);
    vals.forEach((v, k) => put(base + k * SZ[t.type], t.type, v));
  });
  dv.setUint32(10 + tags.length * 12, 0, true);
  u8.set(data, dataOff);
  return u8;
}
function canvasRGB(canvas){
  const {width: w, height: h} = canvas, src = canvas.getContext('2d').getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < src.length; i += 4, j += 3) { out[j] = src[i]; out[j + 1] = src[i + 1]; out[j + 2] = src[i + 2]; }
  return out;
}

/* ============================== Ảnh xem trước (ảnh gốc chồng nhãn + chú giải) ============================== */
const hexRgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
async function overlayPng(img, recs, canvas, mask){
  // Ảnh lớn: ảnh xem trước thu nhỏ (cạnh dài tối đa 4096 px) để không tốn vài trăm MB; ảnh nhỏ giữ nguyên kích thước như trước.
  const W0 = img.w, H0 = img.h, k = W0 * H0 >= ANH_LON.mp ? Math.min(1, 4096 / Math.max(W0, H0)) : 1;
  const W = k === 1 ? W0 : Math.round(W0 * k), H = k === 1 ? H0 : Math.round(H0 * k), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); if (k === 1 && canvas instanceof HTMLCanvasElement) g.drawImage(canvas, 0, 0); else anhVeCoGian(canvas, g, W, H);   // canvas: canvas cả ảnh, hoặc curPixels của ảnh theo ô (lấy từ lớp thu nhỏ)
  const id = g.getImageData(0, 0, W, H), d = id.data, nen = nenNum();
  const lut = new Map(cfg.classes.map(k => [k.num, hexRgb(k.color)]));
  const mAt = k === 1 ? i => mask[i] : i => mask[Math.min(H0 - 1, Math.floor((i / W | 0) / k)) * W0 + Math.min(W0 - 1, Math.floor((i % W) / k))];
  for (let i = 0, j = 0; i < W * H; i++, j += 4) {
    const v = mAt(i); if (v === nen || v === 0) continue;
    const col = lut.get(v); if (!col) continue;
    const a = v === cfg.ignore ? 0.65 : 0.55;
    d[j] = d[j] * (1 - a) + col[0] * a; d[j + 1] = d[j + 1] * (1 - a) + col[1] * a; d[j + 2] = d[j + 2] * (1 - a) + col[2] * a;
  }
  g.putImageData(id, 0, 0);
  g.lineWidth = Math.max(2, W / 500); g.setLineDash([12, 8]); g.strokeStyle = '#f97316';
  // Vòng chuẩn (cùng chiều, bắt đầu ở đỉnh nhỏ nhất) để nét đứt luôn trùng nhịp: cùng ranh giới thì cùng ảnh xem trước trên mọi máy.
  const vongChuan = ring => {
    let r = ring.slice(0, ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? -1 : undefined);
    if (ringArea(r) < 0) r = r.reverse();
    const k = r.reduce((b, q, i) => q[0] < r[b][0] || (q[0] === r[b][0] && q[1] < r[b][1]) ? i : b, 0);
    return r.slice(k).concat(r.slice(0, k));
  };
  zoneRecs(recs).forEach(r => polysOf(r.geom).forEach(p => { g.beginPath(); vongChuan(p[0]).forEach(([x, y], i) => i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k)); g.closePath(); g.stroke(); }));
  g.setLineDash([]);
  const present = cfg.classes.filter(k => mask.includes(k.num));
  if (present.length) {
    const fs = Math.max(12, Math.round(W / 95)), pad = fs * 0.6, lh = fs * 1.45;
    g.font = `${fs}px sans-serif`;
    const tw = Math.max(...present.map(k => g.measureText(`${k.num} ${k.code}`).width));
    g.fillStyle = 'rgba(12,20,18,.78)'; g.fillRect(pad, pad, tw + fs * 2.6, present.length * lh + pad);
    present.forEach((k, i) => {
      const y = pad + pad / 2 + i * lh;
      g.fillStyle = k.color; g.fillRect(pad * 2, y + lh * 0.18, fs, fs);
      g.fillStyle = '#fff'; g.fillText(`${k.num} ${k.code}`, pad * 2 + fs * 1.5, y + fs);
    });
  }
  return new Uint8Array(await (await canvasBlob(c)).arrayBuffer());
}

/* ============================== Dự án QGIS (qgis/<ID>.qgz) ==============================
   Gọn hơn file PyQGIS tạo nhưng QGIS mở được: ảnh, nhãn tô màu theo CLASS_NAME, các lớp có đối tượng, ranh giới sân bay,
   mask và khung ảnh (tắt sẵn). Đường dẫn tương đối "../" tính từ thư mục qgis/ nên chép cả gói đi đâu cũng mở được. */
const NGAY_CO_DINH = new Date(Date.UTC(2026, 0, 1));
const xmlEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'}[c]));
function qgsSrs(epsg){
  if (!epsg) return '<spatialrefsys><wkt></wkt><authid></authid></spatialrefsys>';
  // QGIS chỉ nhận hệ tọa độ dự án khi có WKT (authid một mình không đủ): dùng đúng WKT của file .prj
  const wkt = prjFor(epsg);
  const ma = laMaEpsg(epsg);
  return `<spatialrefsys nativeFormat="Wkt"><wkt>${xmlEsc(wkt || '')}</wkt><authid>${ma ? 'EPSG:' + epsg : ''}</authid><srid>${ma ? epsg : ''}</srid><description>${xmlEsc(crsDef(epsg)?.name || nhanHe(epsg))}</description><geographicflag>${isGeographic(epsg) ? 'true' : 'false'}</geographicflag></spatialrefsys>`;
}
function qgsFill(rgb, fillA, line){
  const opt = (n, v) => `<Option type="QString" name="${n}" value="${v}"/>`;
  return `<symbol type="fill" name="NAME" alpha="1" clip_to_extent="1" force_rhr="0"><layer class="SimpleFill" pass="0" enabled="1" locked="0"><Option type="Map">`
    + opt('color', `${rgb.join(',')},${fillA}`) + opt('outline_color', `${rgb.join(',')},255`) + opt('outline_width', line) + opt('outline_width_unit', 'MM')
    + opt('style', fillA ? 'solid' : 'no') + opt('outline_style', 'solid') + opt('joinstyle', 'bevel') + `</Option></layer></symbol>`;
}
/* Khung nhìn bản đồ ghi sẵn trong dự án (ext = [xmin, ymin, xmax, ymax] của toàn ảnh, theo hệ tọa độ dự án). Thiếu khung nhìn thì QGIS mở ra ở vùng trống:
   ảnh nằm ở tọa độ hàng triệu mét nên không thấy gì cho tới khi bấm "Phóng tới lớp". Ghi cả hai nơi QGIS đọc: <mapcanvas> và ProjectViewSettings. */
function qgsKhungNhin(epsg, ext){
  if (!ext) return '';
  const dx = ext[2] - ext[0], dy = ext[3] - ext[1], pad = Math.max(dx, dy) * 0.04, f = v => Number(v).toFixed(isGeographic(epsg) ? 9 : 3);
  const [x0, y0, x1, y1] = [ext[0] - pad, ext[1] - pad, ext[2] + pad, ext[3] + pad];
  return `<mapcanvas name="theMapCanvas" annotationsVisible="1"><units>${isGeographic(epsg) ? 'degrees' : 'meters'}</units><extent><xmin>${f(x0)}</xmin><ymin>${f(y0)}</ymin><xmax>${f(x1)}</xmax><ymax>${f(y1)}</ymax></extent><rotation>0</rotation>`
    + `<destinationsrs>${qgsSrs(epsg)}</destinationsrs><rendermaptile>0</rendermaptile><expressionContextScope/></mapcanvas>`
    + `<ProjectViewSettings UseProjectScales="0"><DefaultViewExtent xmin="${f(x0)}" ymin="${f(y0)}" xmax="${f(x1)}" ymax="${f(y1)}">${qgsSrs(epsg)}</DefaultViewExtent></ProjectViewSettings>`;
}
async function qgzFor(id, epsg, present, hasZone, ext){
  const srs = `<srs>${qgsSrs(epsg)}</srs>`, layers = [];   // [id, tên, nguồn, loại, bật, renderer]
  const rgbOf = hex => hexRgb(hex || '#94a3b8');
  const cats = cfg.classes.filter(c => present.has(c.code));
  const catR = `<renderer-v2 type="categorizedSymbol" attr="CLASS_NAME" symbollevels="0" enableorderby="0" forceraster="0" referencescale="-1"><categories>`
    + cats.map((c, i) => `<category symbol="${i}" value="${xmlEsc(c.code)}" label="${c.num} · ${xmlEsc(c.name)}" render="true"/>`).join('')
    + `</categories><symbols>` + cats.map((c, i) => qgsFill(rgbOf(c.color), 110, '0.3').replace('name="NAME"', `name="${i}"`)).join('') + `</symbols></renderer-v2>`;
  const single = (hex, fillA, w) => `<renderer-v2 type="singleSymbol" symbollevels="0" enableorderby="0" forceraster="0" referencescale="-1"><symbols>${qgsFill(rgbOf(hex), fillA, w).replace('name="NAME"', 'name="0"')}</symbols></renderer-v2>`;
  layers.push(['nhan', `${id}_label`, `../label/${id}_label.shp`, 'vector', true, catR]);
  if (hasZone) layers.push(['sanbay', 'SanBay', '../layers/SanBay.shp', 'vector', true, single('#f97316', 0, '0.6')]);
  cats.forEach(c => layers.push(['lop_' + c.code, `${c.num} ${c.code}`, `../layers/${c.code}.shp`, 'vector', false, single(c.color, 90, '0.3')]));
  layers.push(['box', 'BOX', '../layers/BOX.shp', 'vector', false, single('#000000', 0, '0.4')]);
  layers.push(['mask', `${id}_mask`, `../mask/${id}_mask.tif`, 'raster', false, '']);
  layers.push(['anh', id, `../image/${id}.tif`, 'raster', true, '']);
  // Mã lớp dạng <tên>_<uuid> như QGIS tự sinh. Mã ngắn kiểu "nhan", "mask", "anh" bị QGIS 3.44 tự đổi lúc mở (cây lớp không gắn được với lớp nên dự án mở ra không hiện lớp nào).
  // uuid suy từ mã ảnh để cùng nhãn thì cùng nội dung trên mọi máy.
  for (const L of layers) { const h = await sha256Hex(new TextEncoder().encode(`${id}|${L[0]}`)); L[0] = `${L[0]}_${h.slice(0, 8)}_${h.slice(8, 12)}_${h.slice(12, 16)}_${h.slice(16, 20)}_${h.slice(20, 32)}`; }
  const tree =layers.map(([lid, nm, src, type, on]) => `<layer-tree-layer id="${lid}" name="${xmlEsc(nm)}" source="${xmlEsc(src)}" providerKey="${type === 'raster' ? 'gdal' : 'ogr'}" checked="${on ? 'Qt::Checked' : 'Qt::Unchecked'}" expanded="0"><customproperties/></layer-tree-layer>`).join('');
  const maps = layers.map(([lid, nm, src, type, , rend]) => type === 'raster'
    ? `<maplayer type="raster"><id>${lid}</id><datasource>${xmlEsc(src)}</datasource><layername>${xmlEsc(nm)}</layername>${srs}<provider>gdal</provider></maplayer>`
    : `<maplayer type="vector" geometry="Polygon" wkbType="MultiPolygon"><id>${lid}</id><datasource>${xmlEsc(src)}</datasource><layername>${xmlEsc(nm)}</layername>${srs}<provider encoding="UTF-8">ogr</provider>${rend}</maplayer>`).join('');
  const qgs = `<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>\n<qgis projectname="${xmlEsc(id)}" version="3.34.0-Prizren">`
    + `<homePath path=""/><title>${xmlEsc(id)}</title><projectCrs>${qgsSrs(epsg)}</projectCrs>`
    + `<layer-tree-group><customproperties/>${tree}</layer-tree-group><projectlayers>${maps}</projectlayers>` + qgsKhungNhin(epsg, ext)
    + `<properties><Paths><Absolute type="bool">false</Absolute></Paths>`
    + (epsg ? `<SpatialRefSys><ProjectionsEnabled type="int">1</ProjectionsEnabled></SpatialRefSys>` : '')   // thiếu cờ này QGIS bỏ qua projectCrs
    + `</properties></qgis>\n`;
  const z = new JSZip(); z.file(`${id}.qgs`, qgs, {date: NGAY_CO_DINH});   // ngày cố định: cùng nội dung thì cùng mã băm trên mọi máy
  return z.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
}

/* Bản AI vẽ sẵn (mỗi pixel một mã lớp) lưu kèm ảnh trong kho, để gói xuất lúc nào cũng có meta/<ID>_prelabel.tif
   (Quy trình V2, Hình 6) chứ không chỉ khi xuất ngay trong lần mở app có chạy AI. Nén zip cho nhẹ. */
const preKey = id => id + '__prelabel';
async function luuPrelabel(img){
  if (!img.prelabelMap || !LIBS.zip) return;
  try {
    const z = new JSZip(); z.file('m', img.prelabelMap, {date: NGAY_CO_DINH});
    await IDB.put('blob', preKey(img.id), await z.generateAsync({type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE'}));
  } catch {}
}
async function docPrelabel(img){
  try {
    const b = await IDB.get('blob', preKey(img.id)); if (!b || !LIBS.zip) return null;
    const u = await (await JSZip.loadAsync(b)).file('m')?.async('uint8array');
    return u && u.length === img.w * img.h ? u : null;
  } catch { return null; }
}

/* ============================== Gói một ảnh theo Quy trình V2 (mục 8.1) ============================== */
async function buildImagePackage(img, recs, canvas, who){
  recs = capNormalRecs(recs);                          // (từ 1.6.3 không khoét normal nữa)
  const id = img.id, geo = exportGeo(img), prj = prjFor(geo.epsg);
  const G = gtOf(geo), T = p => gtApply(G, p);
  const tf = polys => polys.map(p => p.map(r => r.map(T)));
  const files = {};
  const addShp = (base, records, fields) => {
    const s = writeShapefile(records, fields);
    files[base + '.shp'] = s.shp; files[base + '.shx'] = s.shx; files[base + '.dbf'] = s.dbf; files[base + '.cpg'] = enc.encode('UTF-8');
    if (prj) files[base + '.prj'] = enc.encode(prj);
  };
  // 1) ảnh gốc
  const goc = img.kind === 'tif' && geo.src === 'tif' && geo.epsg ? img.blob || await IDB.get('blob', id) : null;
  if (goc) files[`image/${id}.tif`] = goc;   // file gốc, tọa độ không đổi
  else files[`image/${id}.tif`] = writeGeoTiff({w: img.w, h: img.h, spp: 3, data: canvasRGB(await anhDayDu(canvas.ts ? canvas : {canvas})), geo});
  // 2) các lớp vẽ
  const zp = zonePolysOf(recs);
  // trường thuộc tính như công cụ của nhóm (Quy trình V2.1): lớp nhãn ID, ID_IMAGE, CLASS_NUM, CLASS_NAME, XACMINH; Ignore thêm LY_DO
  const F_LAYER = [{name: 'ID', type: 'N', len: 10}, {name: 'ID_IMAGE', type: 'C', len: 50}, {name: 'CLASS_NUM', type: 'N', len: 10},
    {name: 'CLASS_NAME', type: 'C', len: 50}, {name: 'XACMINH', type: 'C', len: 254}];
  const F_IGNORE = [...F_LAYER, {name: 'LY_DO', type: 'C', len: 254}];
  if (cfg.zone) addShp('layers/SanBay', zoneRecs(recs).map((r, i) => ({polys: tf(polysOf(r.geom)), attrs: {id: i + 1, GHI_CHU: ''}})),
    [{name: 'id', type: 'N', len: 10}, {name: 'GHI_CHU', type: 'C', len: 254}]);
  addShp('layers/BOX', [{polys: tf([[[[0, 0], [img.w, 0], [img.w, img.h], [0, img.h], [0, 0]]]]), attrs: {id: 1}}], [{name: 'id', type: 'N', len: 10}]);
  const cls = classRecs(recs).filter(r => clsByNum(r.cls));
  cfg.classes.forEach(c => {
    const mine = cls.filter(r => r.cls === c.num);
    const ig = c.num === cfg.ignore;
    addShp('layers/' + c.code, mine.map((r, i) => ({polys: tf(polysOf(r.geom)), attrs: {ID: i + 1, ID_IMAGE: id, CLASS_NUM: c.num, CLASS_NAME: c.code, XACMINH: r.xacminh, ...(ig ? {LY_DO: r.note || ''} : {})}})), ig ? F_IGNORE : F_LAYER);
  });
  const bg = (backgroundPolys(img, recs) || []).filter(p => polyArea(p) >= 1);   // bỏ mảnh nền < 1 pixel (khe sợi tóc giữa hai polygon)
  addShp('layers/VungNen', bg.map((p, i) => ({polys: tf([p]), attrs: {id: i + 1}})), [{name: 'id', type: 'N', len: 10}]);
  // 3) nhãn gộp
  const F_LABEL = [{name: 'ID', type: 'N', len: 10}, {name: 'ID_IMAGE', type: 'C', len: 80}, {name: 'CLASS_NUM', type: 'N', len: 10},
    {name: 'CLASS_NAME', type: 'C', len: 40}, {name: 'ZONE', type: 'C', len: 6}, {name: 'XACMINH', type: 'C', len: 254}];
  // Nhãn gộp không chồng nhau (Quy trình V2.1): cắt theo ưu tiên, tầng cao / draw_order lớn giữ phần chồng, Ignore thấp nhất;
  // trong một lớp, đối tượng vẽ trước giữ phần chồng. ZONE tính trên hình gốc (trong khung ảnh). Bỏ mảnh < 1 pixel.
  const khungPx = [[[0, 0], [img.w, 0], [img.w, img.h], [0, img.h], [0, 0]]];
  const rows = cls.map(r => ({r, c: clsByNum(r.cls)})).sort((a, b) => burnRank(b.c) - burnRank(a.c) || a.r.fid - b.r.fid);
  const nen = nenNum(), label = [];
  let daCo = [];
  rows.forEach(({r, c}) => {
    const goc = clipSafe('intersection', polysOf(r.geom), khungPx); if (!goc || !goc.length) return;
    const z = zoneFor(img, geomFromPolys(goc), zp);
    const phan = daCo.length ? clipSafe('difference', goc, daCo) || goc : goc;
    daCo = daCo.length ? clipSafe('union', daCo, goc) || daCo.concat(goc) : goc;
    phan.forEach(p => { if (polyArea(p) >= 1) label.push({polys: tf([p]), attrs: {ID: label.length + 1, ID_IMAGE: id, CLASS_NUM: c.num, CLASS_NAME: c.code, ZONE: z, XACMINH: r.xacminh}}); });
  });
  bg.forEach(p => label.push({polys: tf([p]), attrs: {ID: label.length + 1, ID_IMAGE: id, CLASS_NUM: nen, CLASS_NAME: 'VungNen', ZONE: zoneFor(img, {type: 'Polygon', coordinates: p}, zp), XACMINH: ''}}));
  addShp(`label/${id}_label`, label, F_LABEL);
  // 4) mask
  const {mask, zone} = buildMasks(img, recs);
  files[`mask/${id}_mask.tif`] = writeGeoTiff({w: img.w, h: img.h, spp: 1, data: mask, geo, nodata: 0});
  if (zone) files[`mask/${id}_zone.tif`] = writeGeoTiff({w: img.w, h: img.h, spp: 1, data: zone, geo, nodata: 0});
  // 5) siêu dữ liệu và QC
  const qc = img.qc && !img.qc.cu ? img.qc : runQC(img, recs);
  const counts = {}; cls.forEach(r => { const c = clsByNum(r.cls); counts[c.code] = (counts[c.code] || 0) + 1; });
  const canon = JSON.stringify(classRecs(recs).concat(zoneRecs(recs)).map(r => [r.cls, r.geom.coordinates, r.xacminh || '']).sort((a, b) => a[0] - b[0] || JSON.stringify(a[1]).localeCompare(JSON.stringify(b[1]))));
  // content_sha256 tính từ chính file nhãn trong gói (label.shp, label.dbf, SanBay) nên cùng nhãn thì cùng mã trên mọi máy,
  // kể cả sau khi nhập gói sang máy khác. Bỏ 3 byte ngày ghi trong đầu file .dbf. Cách cũ (shaCu) chỉ để so với lần nộp trước 1.3.3.
  const boNgay = b => { const c = b.slice(); c[1] = c[2] = c[3] = 0; return c; };
  const phan = [files[`label/${id}_label.shp`], boNgay(files[`label/${id}_label.dbf`])];
  if (files['layers/SanBay.shp']) phan.push(files['layers/SanBay.shp'], boNgay(files['layers/SanBay.dbf']));
  phan.push(enc.encode('vung=' + (cfg.zone ? img.zone || '' : '')));
  const gop = new Uint8Array(phan.reduce((s, b) => s + b.length, 0)); phan.reduce((o, b) => (gop.set(b, o), o + b.length), 0);
  // meta/<ID>.json theo mẫu TeamAirlabel của nhóm (Quy trình V2.1): khóa chuẩn trước, khóa riêng của AirLabel sau.
  // content_hash đúng cách của nhóm: băm tên + sha256 của label .shp, .dbf, mask và mask vùng (thiếu tệp ghi '-').
  let chuoiHash = '';
  for (const t of [`label/${id}_label.shp`, `label/${id}_label.dbf`, `mask/${id}_mask.tif`, `mask/${id}_zone.tif`])
    chuoiHash += t.split('/')[1] + (files[t] ? await sha256Hex(files[t]) : '-');
  const daRa = [...new Set([...img.reviewed, ...cls.map(r => r.cls)])].sort((a, b) => a - b);
  const meta = {id_image: id, annotator: who.nv || '', batch: who.lo || '', site_id: id, status: img.status,
    zone_status: cfg.zone ? img.zone || null : null, classes_checked: daRa.map(n => clsByNum(n)?.code).filter(Boolean), minutes: img.minutes || 0,
    ai_assist: {used: !!img.prelabel, model_version: img.prelabel?.model || null, prelabel_agreement: null}, split: null,
    tool_version: `AirLabel ${APP_VERSION}`, created: img.created, history: (img.history || []).map(({su_kien, ...h}) => ({...h, event: su_kien ?? h.event})),
    mask_version: 2, content_hash: await sha256Hex(enc.encode(chuoiHash)),
    // riêng của AirLabel
    file_goc: img.name, bo_lop: cfg.preset, kich_thuoc: [img.w, img.h],
    he_toa_do: geo.epsg ? (laMaEpsg(geo.epsg) ? `EPSG:${geo.epsg}` : `Tự định nghĩa: ${crsDef(geo.epsg)?.name || ''}`) : null,
    he_toa_do_wkt: prj || null,
    toa_do: {fake: 'gia_theo_ma_anh', georef: 'dinh_vi_tay', reproj: 'doi_he'}[geo.src] || 'goc',
    dinh_vi: img.geo?.src === 'georef' ? {he: `EPSG:${img.geo.epsg}`, kieu: img.geo.kieu, so_diem: img.geo.gcp.length, rmse_m: img.geo.rmse_m, diem: img.geo.gcp} : null,
    doi_he_toa_do: geo.src === 'reproj' ? {tu: `EPSG:${geo.from}`, sang: `EPSG:${geo.epsg}`, sai_so_toi_da_m: Math.round(geo.maxErrM * 1000) / 1000} : null,
    so_doi_tuong: counts, ai_ve_san: img.prelabel || null, content_sha256: await sha256Hex(gop), chot_luc: img.finalized, cong_cu: 'AirLabel', quy_trinh: '2.1'};
  files[`meta/${id}.json`] = enc.encode(JSON.stringify(meta, null, 2));
  // Số đối tượng trong QC của app (#fid) đổi sang cột ID của label/<ID>_label.shp (ranh giới: id trong layers/SanBay) để KD1 tra được trong QGIS
  // và để máy nào xuất cũng ra cùng nội dung.
  const idOf = new Map(rows.map(({r}, i) => [r.fid, i + 1])), sbOf = new Map(zoneRecs(recs).map((r, i) => [r.fid, i + 1]));
  const doiSo = m => m.replace(/#(\d+)/g, (s, n) => idOf.has(+n) ? `ID ${idOf.get(+n)}` : sbOf.has(+n) ? `SanBay id ${sbOf.get(+n)}` : s);
  const xep = list => list.map(e => ({m: doiSo(e.m), k: idOf.get(e.fid) ?? (sbOf.has(e.fid) ? 0 : -1)})).sort((a, b) => a.k - b.k || a.m.localeCompare(b.m)).map(e => e.m);
  // meta/<ID>_qc.json theo mẫu nhóm: errors, warnings (chuỗi, mở đầu bằng mã Q/C), stats {mã lớp: {n, area_m2}}, pass
  const m2 = m2px(img), stats = {};
  cfg.classes.forEach(c => { const ds = cls.filter(r => r.cls === c.num); stats[c.code] = {n: ds.length, area_m2: ds.length ? Math.round(ds.reduce((s, r) => s + geomArea(r.geom), 0) * m2 * 10) / 10 : 0}; });
  files[`meta/${id}_qc.json`] = enc.encode(JSON.stringify({errors: xep(qc.errors), warnings: xep(qc.warnings), stats, pass: !qc.errors.length,
    id_image: id, luc: qc.at, so_loi: qc.errors.length, so_canh_bao: qc.warnings.length, ghi_chu: `Số sau "ID" là cột ID trong label/${id}_label.shp`}, null, 1));
  // 6) ảnh xem trước
  files[`preview/${id}_overlay.png`] = await overlayPng(img, recs, canvas, mask);
  // 7) dự án QGIS mở sẵn ảnh và các lớp (Hình 8, thư mục qgis/)
  const khung = geo.epsg ? (() => { const cs = [[0, 0], [img.w, 0], [img.w, img.h], [0, img.h]].map(T), xs = cs.map(p => p[0]), ys = cs.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; })() : null;
  files[`qgis/${id}.qgz`] = await qgzFor(id, geo.epsg, new Set(cls.map(r => clsByNum(r.cls).code)), cfg.zone && zoneRecs(recs).length > 0, khung);
  return {files, qc, meta, shaCu: await sha256Hex(enc.encode(canon))};
}
/* manifest.json theo mẫu nhóm (Quy trình V2.1): files = {đường dẫn tương đối: {bytes, sha256}}. */
async function manifestFor(files, {id, nv, lo, status} = {}){
  const ds = {};
  for (const [p, data] of Object.entries(files).sort()) {
    const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
    ds[p] = {bytes: bytes.length, sha256: await sha256Hex(bytes)};
  }
  return enc.encode(JSON.stringify({id, annotator: nv, batch: lo, t: nowISO(), files: ds, cong_cu: 'AirLabel', quy_trinh: '2.1', status}, null, 2));
}

/* ============================== Lưu file cho người dùng ============================== */
const downloadsP = window.claude?.use ? window.claude.use('downloads').catch(() => null) : Promise.resolve(null);
async function offerFile(name, blob){
  const dl = await downloadsP;
  if (dl) {
    try { await dl.save({filename: name, data: blob}); return 'saved'; }
    catch (e) { if (e?.code === 'declined') return 'declined'; throw new Error(e?.message || e?.code || 'không lưu được'); }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return 'saved';
}

/* ============================== Xuất ============================== */
function snapshotCur(){ if (cur && curSan) cur.feats = [...feats.values()].map(serialize); }       // chỉ khi ảnh đã nạp xong (xem curSan trong 1_core.js)
async function pixelsOf(img){
  if (img === cur && curPixels) return curPixels.canvas || curPixels;      // ảnh theo ô: trả cả curPixels, nơi dùng lấy điểm ảnh qua anhVeCoGian / anhDayDu
  const b = img.blob || await IDB.get('blob', img.id);        // không gắn vào img: xuất nhiều ảnh không giữ hết ảnh gốc trong RAM
  if (!b) throw new Error(`Không còn ảnh gốc của ${img.id} trong trình duyệt, hãy thêm lại ảnh.`);
  return (await decodeImage(b, img.name, img, false, true)).canvas;
}
/* Gói V2 và gói nộp phải giống nhau trên mọi máy: so cấu hình lớp đang dùng với chuẩn Quy trình V2 (PRESETS.v2).
   Trả về {chan: [...] những điểm làm sai cấu trúc gói/mask/QC, luu_y: [...] chỉ khác màu hoặc tên hiển thị}. */
function lechChuanV2(){
  const P = PRESETS.v2, chan = [], luu_y = [];
  if (!cfg.zone) chan.push('đang tắt ranh giới sân bay (gói sẽ thiếu SanBay và mask vùng)');
  if (cfg.ignore !== P.ignore || nenNum() !== P.nen) chan.push(`mã Ignore/VungNen là ${cfg.ignore}/${nenNum()}, chuẩn là ${P.ignore}/${P.nen}`);
  const k = c => [c.num, c.code, c.geom, c.ev, c.tier, c.ord, !!c.air, c.min].join('|');
  const mine = new Map(cfg.classes.map(c => [c.num, c])), std = new Set(P.classes.map(c => c.num));
  P.classes.forEach(c => {
    const m = mine.get(c.num);
    if (!m) chan.push(`thiếu lớp ${c.num} ${c.code}`);
    else if (k(m) !== k(c)) chan.push(m.code !== c.code ? `lớp ${c.num} đổi mã ${c.code} → ${m.code}` : `lớp ${c.num} ${c.code} đổi thuộc tính (hình học, bằng chứng, tầng vẽ hoặc diện tích tối thiểu)`);
    else if (m.color.toLowerCase() !== c.color.toLowerCase() || m.name !== c.name) luu_y.push(`${c.num} ${c.code}`);
  });
  cfg.classes.forEach(c => { if (!std.has(c.num)) chan.push(`thêm lớp ${c.num} ${c.code}`); });
  return {chan, luu_y};
}
/* Lô do app tự đặt: B01; ảnh đã nộp mà nhãn đổi sau đó thì nộp lại với B01_v02, B01_v03… (Quy trình V2 mục 8.4, quy tắc 10). */
const loKeTiep = lo => { const m = /^(.*?)(?:_v(\d+))?$/.exec(lo || 'B01'); return `${m[1] || 'B01'}_v${String((+m[2] || 1) + 1).padStart(2, '0')}`; };
/* Hộp thoại "Chọn thư mục" của Windows: người dùng tự chọn nơi lưu. Phải gọi ngay khi bấm nút (còn thao tác người dùng).
   Trả về null nếu người dùng đóng hộp thoại. Gói được ghi thẳng thành thư mục và tệp, không nén zip. */
async function chonThuMucLuu(){
  if (typeof window.showDirectoryPicker !== 'function') throw new Error('Trình duyệt này không có hộp thoại chọn thư mục. Hãy dùng app AirLabel trên Windows.');
  try { return await window.showDirectoryPicker({id: 'airlabel-nop-bai', mode: 'readwrite', startIn: 'documents'}); }
  catch (e) { if (e && e.name === 'AbortError') return null; throw e; }
}
/* Ghi một tệp vào thư mục đã chọn theo đường dẫn tương đối a/b/c.ext (tự tạo thư mục con; ghi đè nếu đã có). */
async function ghiTep(goc, duong, data){
  const p = duong.split('/'), ten = p.pop(); let d = goc;
  for (const x of p) d = await d.getDirectoryHandle(x, {create: true});
  const w = await (await d.getFileHandle(ten, {create: true})).createWritable();
  await w.write(data instanceof Blob ? data : new Blob([data])); await w.close();
}
/* Xuất: chỉ một dạng duy nhất, gói nộp kiểm duyệt theo Quy trình V2 mục 8.3 (Hình 8, Bảng 14):
   1_NopBai/<người gán>/<lô>/<mã ảnh>/ gồm manifest.json, image/, layers/, label/, mask/, meta/, preview/, qgis/. Chỉ ảnh đã chốt.
   Người gán mặc định là mã ảnh (có thể ghi đè bằng một mã chung); lô tự đặt. Nơi lưu: thư mục do người dùng chọn qua hộp thoại Windows, không nén zip. */
async function doExport(){
  if (!LIBS.zip) { toast('Thiếu thư viện nén zip (cần Internet khi mở trang).', 'bad'); return; }
  const nvChung = $('#outNV').value.trim(), scope = $('#outScope').value;
  if (nvChung && !/^[A-Za-z0-9_]+$/.test(nvChung)) { toast('Mã người gán: chữ, số và dấu gạch dưới, không dấu, không khoảng trắng; hoặc để trống để dùng mã ảnh.', 'warn'); $('#outNV').focus(); return; }
  const lech = lechChuanV2();
  if (lech.chan.length) {
    const el = $('#outLog'); el.hidden = false;
    el.textContent = 'Không xuất gói nộp: bộ lớp trên máy này khác chuẩn Quy trình V2, gói sẽ không giống máy khác.\n- ' + lech.chan.join('\n- ')
      + '\nCách sửa: Danh mục lớp → chọn bộ "Sân bay V2 – 16 đối tượng" (trả cả bộ lớp và ranh giới sân bay về chuẩn), hoặc Cài đặt → bật "Dùng ranh giới sân bay và cột ZONE" nếu chỉ tắt mục đó. Rồi xuất lại.';
    toast('Bộ lớp khác chuẩn Quy trình V2 nên không xuất gói nộp. Xem chi tiết ở khung kết quả.', 'bad', 9000); return;
  }
  snapshotCur();
  if (cur && typeof chanChot === 'function' && chanChot()) return;     // ảnh đang mở còn nhãn khác lớp chồng nhau: hỏi khoét trước, rồi xuất lại
  let list = scope === 'cur' ? (cur ? [cur] : []) : [...images.values()];
  const boQua = [];                                                      // không còn bước chốt ảnh: mỗi ảnh tự qua kiểm tra QC, ảnh còn lỗi thì không đóng gói
  list = list.filter(i => { const q = runQC(i, i === cur ? [...feats.values()] : i.feats || []); i.qc = q; if (q.ok) return true; boQua.push(`${i.id}: còn ${q.errors.length} lỗi QC (${q.errors[0].m.slice(0, 80)})`); return false; });
  if (!list.length) { toast(boQua.length ? 'Chưa xuất được: ảnh còn lỗi QC. Xem tab Kiểm tra QC.' : (scope === 'cur' ? 'Chưa có ảnh đang mở để xuất.' : 'Chưa có ảnh nào để xuất.'), 'warn', 7000); if (boQua.length) { const el = $('#outLog'); el.hidden = false; el.textContent = 'Không xuất:\n- ' + boQua.join('\n- '); } return; }
  let dich;
  try { dich = await chonThuMucLuu(); } catch (err) { toast('Không mở được hộp thoại chọn thư mục: ' + (err.message || err), 'bad', 8000); return; }
  if (!dich) { toast('Đã hủy, chưa xuất gì.'); return; }
  if (cur) await saveCurrent();
  const log = []; let soTep = 0;
  if (boQua.length) log.push('Bỏ qua ' + boQua.length + ' ảnh còn lỗi QC:\n  - ' + boQua.join('\n  - '));
  if (lech.luu_y.length) log.push(`Lưu ý: màu hoặc tên hiển thị của ${lech.luu_y.length} lớp khác chuẩn V2 (${lech.luu_y.slice(0, 4).join(', ')}${lech.luu_y.length > 4 ? '…' : ''}): dữ liệu nhãn và mask vẫn đúng chuẩn, chỉ ảnh xem trước và màu trong QGIS khác.`);
  if (+prefs.outCrs) log.push(`Lưu ý: đang bật đổi hệ tọa độ khi xuất sang EPSG:${prefs.outCrs} (Cài đặt). Mọi người trong nhóm cần cùng cài đặt này thì gói mới giống nhau.`);
  let nop = 0;
  try {
    for (let k = 0; k < list.length; k++) {
      const img = list[k], nv = nvChung || img.id;
      if (img.status !== 'Cho_KD1') { img.status = 'Cho_KD1'; img.finalized = nowISO(); }      // đã qua QC và được đóng gói thì coi là hoàn tất
      busy(`Đang đóng gói ${img.id}`, k / list.length, `${k + 1}/${list.length}`); await tick();
      const recs = img.feats || [];
      const canvas = await pixelsOf(img);
      const truoc = (img.nop || []).at(-1);
      let lo = truoc ? truoc.lo : 'B01', pkg = await buildImagePackage(img, recs, canvas, {nv, lo});
      const sha = pkg.meta.content_sha256;
      if (truoc && truoc.sha === pkg.shaCu) truoc.sha = sha;              // lần nộp ghi bằng mã cũ (trước 1.3.3): đổi sang mã mới
      const doi = !!truoc && truoc.sha !== sha;                           // nhãn đã đổi sau lần nộp trước: nộp lại với lô mới
      if (doi) { lo = loKeTiep(truoc.lo); pkg = await buildImagePackage(img, recs, canvas, {nv, lo}); log.push(`${img.id}: nhãn đã sửa sau lần nộp trước nên nộp lại với lô ${lo}.`); }
      const base = `1_NopBai/${nv}/${lo}/${img.id}/`;
      const tep = Object.entries(pkg.files); tep.push(['manifest.json', await manifestFor(pkg.files, {id: img.id, nv, lo, status: img.status})]);
      for (let i = 0; i < tep.length; i++) {
        if (i % 8 === 0) { busy(`Đang ghi ${img.id}`, (k + i / tep.length) / list.length, `${k + 1}/${list.length} · ${i}/${tep.length} tệp`); await tick(); }
        await ghiTep(dich, base + tep[i][0], tep[i][1]); soTep++;
      }
      if (!truoc || doi) { (img.nop ||= []).push({lo, nv, sha, t: nowISO()}); img.history.push({t: nowISO(), su_kien: 'nop', lo, nguoi_gan: nv}); persistState(img); }
      nop++;
      log.push(`${img.id}: ${classRecs(recs).length} đối tượng, lô ${lo}, QC ${pkg.qc.errors.length} lỗi, ${pkg.qc.warnings.length} cảnh báo.`);
    }
    busy(null);
    log.push(`Đã lưu ${nop} ảnh (${soTep} tệp) vào thư mục "${dich.name}", trong 1_NopBai.`);
    toast(`Đã lưu ${nop} ảnh vào thư mục "${dich.name}".`, 'ok', 7000);
  } catch (err) {
    busy(null);
    log.push('Lỗi: ' + (err.message || err));
    toast('Xuất không thành công: ' + (err.message || err), 'bad', 8000);
  }
  const el = $('#outLog'); el.hidden = false; el.textContent = log.join('\n');
}
