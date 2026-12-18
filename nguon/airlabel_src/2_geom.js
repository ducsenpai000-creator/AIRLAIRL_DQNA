/* ============================== Hình học (tọa độ pixel, y hướng xuống) ============================== */
function ringArea(r){
  let s = 0;
  for (let i = 0, n = r.length; i < n; i++) { const a = r[i], b = r[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}
const polyArea = p => p.length ? Math.abs(ringArea(p[0])) - p.slice(1).reduce((s, h) => s + Math.abs(ringArea(h)), 0) : 0;
const geomArea = g => polysOf(g).reduce((s, p) => s + polyArea(p), 0);
function geomBBox(g){
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  polysOf(g).forEach(p => p[0].forEach(([x, y]) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }));
  return [x0, y0, x1, y1];
}
const bboxHit = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
function convexHull(pts){
  const p = [...new Map(pts.map(q => [q[0] + ',' + q[1], q])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}
/* Hình chữ nhật xoay có diện tích nhỏ nhất ôm các điểm (dò theo từng cạnh của bao lồi). */
function minAreaRect(pts){
  const h = convexHull(pts);
  if (h.length < 3) return null;
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!len) continue;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const q of h) { const u = q[0] * ux + q[1] * uy, v = -q[0] * uy + q[1] * ux; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = {area, ux, uy, u0, u1, v0, v1};
  }
  const {ux, uy, u0, u1, v0, v1} = best;
  const P = (u, v) => [Math.round((u * ux - v * uy) * 100) / 100, Math.round((u * uy + v * ux) * 100) / 100];
  return {area: best.area, corners: [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)]};
}
function bboxRatio(g){
  const pts = polysOf(g).flatMap(p => p[0]);
  const m = minAreaRect(pts);
  return m && m.area > 0 ? geomArea(g) / m.area : 0;
}
const clipSafe = (fn, ...a) => { try { return polygonClipping[fn](...a); } catch { return null; } };

/* Tô polygon vào lưới pixel theo tâm pixel, quy tắc chẵn-lẻ (lỗ được chừa ra). */
function fillPolys(buf, W, H, polys, val){
  for (const poly of polys) {
    const edges = []; let minY = Infinity, maxY = -Infinity;
    for (const ring of poly) {
      for (let i = 0, n = ring.length; i < n; i++) {
        const a = ring[i], b = ring[(i + 1) % n];
        if (a[1] < minY) minY = a[1]; if (a[1] > maxY) maxY = a[1];
        if (a[1] === b[1]) continue;
        edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1]] : [b[0], b[1], a[0], a[1]]);
      }
    }
    const y0 = Math.max(0, Math.floor(minY - 0.5)), y1 = Math.min(H - 1, Math.ceil(maxY));
    const xs = [];
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5; xs.length = 0;
      for (const e of edges) if (yc >= e[1] && yc < e[3]) xs.push(e[0] + (yc - e[1]) * (e[2] - e[0]) / (e[3] - e[1]));
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        let xa = Math.ceil(xs[k] - 0.5), xb = Math.ceil(xs[k + 1] - 0.5) - 1;
        if (xa < 0) xa = 0; if (xb > W - 1) xb = W - 1;
        for (let x = xa, o = y * W + xa; x <= xb; x++, o++) buf[o] = val;
      }
    }
  }
}

/* ============================== Vùng sân bay (ZONE) ============================== */
const zoneRecs = recs => recs.filter(r => r.cls === ZONE_CLS);
const classRecs = recs => recs.filter(r => r.cls !== ZONE_CLS);
function zoneFor(img, geom, zp){
  if (!cfg.zone) return '';
  if (img.zone === 'all_inside') return 'TRONG';
  if (img.zone === 'all_outside') return 'NGOAI';
  if (!zp.length) return '';
  const a = geomArea(geom); if (!a) return 'NGOAI';
  const inter = clipSafe('intersection', polysOf(geom), zp);
  const f = inter ? inter.reduce((s, p) => s + polyArea(p), 0) / a : 0;
  return f >= 0.95 ? 'TRONG' : f <= 0.05 ? 'NGOAI' : 'BIEN';
}
const zonePolysOf = recs => zoneRecs(recs).flatMap(r => polysOf(r.geom));

/* ============================== Mask và vùng nền ============================== */
function buildMasks(img, recs){
  const W = img.w, H = img.h, nen = nenNum();
  const mask = new Uint8Array(W * H).fill(nen);
  const order = classRecs(recs).map(r => ({r, c: clsByNum(r.cls)})).filter(x => x.c).sort((a, b) => burnRank(a.c) - burnRank(b.c));
  order.forEach(({r, c}) => fillPolys(mask, W, H, polysOf(r.geom), c.num));
  let zone = null;
  if (cfg.zone) {
    zone = new Uint8Array(W * H).fill(img.zone === 'all_inside' ? 1 : 2);
    if (img.zone === 'polygon') fillPolys(zone, W, H, zonePolysOf(recs), 1);
  }
  return {mask, zone};
}
function backgroundPolys(img, recs){
  const frame = [[[0, 0], [img.w, 0], [img.w, img.h], [0, img.h], [0, 0]]];
  const all = classRecs(recs).filter(r => clsByNum(r.cls)).map(r => polysOf(r.geom));
  if (!all.length) return [frame];
  return clipSafe('difference', frame, ...all);
}

/* m² mặt đất của một pixel: theo tọa độ thật của ảnh, ảnh chưa có tọa độ thật thì theo độ phân giải ảnh dự án (0,665 m/px). */
const GSD_CHUAN = 0.665;
function m2px(img){ const ts = img && realGeo(img.geo) ? geoThongSo(img.geo, img.w, img.h) : null; return ts ? ts.mx * ts.my : GSD_CHUAN * GSD_CHUAN; }
const minPxOf = (c, img) => c && c.min ? c.min / m2px(img) : 0;          // diện tích tối thiểu (m², classes.csv) đổi sang pixel²
/* ============================== QC khi chốt ảnh (Quy trình V2.1: mã lỗi Q, mã cảnh báo C như công cụ của nhóm) ============================== */
function runQC(img, recs){
  const errors = [], warnings = [];
  const E = (m, fid) => errors.push({m, fid}), Wn = (m, fid) => warnings.push({m, fid});
  const cls = classRecs(recs);
  if (cfg.zone) {
    if (!img.zone) E('Q05 Chưa khai báo vùng sân bay: chọn Có ranh giới, Toàn trong hoặc Toàn ngoài.');
    else if (img.zone === 'polygon' && !zoneRecs(recs).length) E('Q05 Đã chọn “Có ranh giới” nhưng chưa vẽ ranh giới sân bay (công cụ S).');
    else if (img.zone !== 'polygon' && zoneRecs(recs).length) E('Q05 Đã khai báo toàn trong hoặc toàn ngoài nhưng vẫn có ranh giới sân bay: chọn một.');
  }
  if (!img.geo) E('Ảnh chưa có tọa độ: Quy trình V2 dùng ảnh TIF có tọa độ. Mở file TIF có tọa độ, hoặc bấm Định vị ảnh (tab Thông tin).');
  else if (img.geo && !img.geo.epsg) E('GeoTIFF không ghi hệ tọa độ nên không tạo được file .prj đúng hệ tọa độ ảnh.');
  else if (img.geo?.epsg && !prjFor(exportGeo(img).epsg)) E(`App chưa có định nghĩa ${nhanHe(img.geo.epsg)} nên gói xuất sẽ thiếu file .prj (Quy trình V2 mục 8.4). Báo người phụ trách để bổ sung hệ này.`);
  const m2 = m2px(img);                                 // diện tích tối thiểu của lớp tính bằng m² (Quy trình V2.1)
  const present = new Set(cls.map(r => r.cls));
  const notRev = cfg.classes.filter(c => !present.has(c.num) && !img.reviewed.includes(c.num));
  if (notRev.length) E(`Q06 Chưa xác nhận đã rà ${notRev.length} lớp: ${notRev.slice(0, 6).map(c => c.code).join(', ')}${notRev.length > 6 ? '…' : ''} (tab Lớp).`);
  const zp = zonePolysOf(recs);
  const info = [], igs = [];
  cls.forEach(r => {
    const c = clsByNum(r.cls);
    if (!c) { E(`Vùng #${r.fid} chưa gán lớp.`, r.fid); return; }
    if (c.num === cfg.ignore) igs.push(r);
    const polys = polysOf(r.geom);
    const bad = !polys.length || polys.some(p => !p[0] || new Set(p[0].map(q => q.join(','))).size < 3);
    const area = geomArea(r.geom);
    if (bad || area <= 0) { E(`Vùng #${r.fid} (${c.code}) không phải polygon hợp lệ.`, r.fid); return; }
    if (c.geom === 'bbox') { const q = bboxRatio(r.geom); if (q < 0.85) E(`Q03 #${r.fid} ${c.code}: khung không phải hình chữ nhật xoay (tỷ lệ ${nf1.format(q)} < 0,85). Dùng nút “Ép khung xoay”.`, r.fid); }
    if (c.ev === 'bat_buoc' && !String(r.xacminh || '').trim()) E(`Q04 #${r.fid} ${c.code}: lớp bắt buộc bằng chứng nhưng XACMINH đang trống.`, r.fid);
    if (c.num === cfg.ignore && !String(r.note || '').trim()) Wn(`C05 #${r.fid} ${c.code}: chưa ghi LY_DO (ô Ghi chú / Lý do).`, r.fid);
    if (c.geom !== 'bbox' && polys.length > 1) Wn(`C08 #${r.fid} ${c.code}: ${polys.length} khối rời trong một đối tượng (nên tách thành nhiều đối tượng).`, r.fid);
    if (c.min) {                                          // C01: khung cả hình; polygon từng mảnh (m²)
      const manh = c.geom === 'bbox' ? [area] : polys.map(p => polyArea(p));
      manh.forEach(s => { if (s * m2 < c.min) Wn(`C01 #${r.fid} ${c.code}: ${c.geom === 'bbox' ? 'khung' : 'mảnh'} ${nf1.format(s * m2)} m² (< ${c.min} m²).`, r.fid); });
    }
    const bb = geomBBox(r.geom);
    if (bb[0] < -0.5 || bb[1] < -0.5 || bb[2] > img.w + 0.5 || bb[3] > img.h + 0.5) Wn(`C03 #${r.fid} ${c.code}: có phần nằm ngoài khung ảnh.`, r.fid);
    const z = zoneFor(img, r.geom, zp);
    if (c.air && (z === 'NGOAI' || z === 'BIEN')) Wn(`C04 #${r.fid} ${c.code}: lớp chỉ có ở sân bay nhưng ZONE ${z}.`, r.fid);
    info.push({r, c, area, bb});
  });
  for (let i = 0; i < info.length; i++) for (let j = i + 1; j < info.length; j++) {
    const a = info[i], b = info[j];
    if (a.c.tier !== b.c.tier || a.c.tier === 9 || !bboxHit(a.bb, b.bb)) continue;
    const inter = clipSafe('intersection', polysOf(a.r.geom), polysOf(b.r.geom));
    const ia = inter ? inter.reduce((s, p) => s + polyArea(p), 0) : 0;
    if (ia > 0.05 * Math.min(a.area, b.area)) Wn(`C02 #${a.r.fid} ${a.c.code} và #${b.r.fid} ${b.c.code} cùng tầng chồng nhau ${nf0.format(ia / Math.min(a.area, b.area) * 100)}%.`, a.r.fid);
  }
  if (igs.length) {                                      // C09: vùng chưa xác định quá 5% vùng sân bay (phần ngoài ranh giới không tính)
    const hop = clipSafe('union', ...igs.map(r => polysOf(r.geom))) || [];
    const coRanh = cfg.zone && img.zone === 'polygon' && zp.length;
    const trong = coRanh ? clipSafe('intersection', hop, clipSafe('union', ...zp.map(p => [p])) || zp) || [] : hop;
    const nenA = coRanh ? zp.reduce((s, p) => s + polyArea(p), 0) : img.w * img.h, igA = trong.reduce((s, p) => s + polyArea(p), 0);
    if (nenA && igA / nenA > 0.05) Wn(`C09 ${cfg.classes.find(k => k.num === cfg.ignore)?.code || 'Ignore'} chiếm ${nf1.format(igA / nenA * 100)}% vùng sân bay.`);
  }
  return {at: nowISO(), errors, warnings, ok: !errors.length};
}

/* ===== Dọn nét thừa của polygon =====
   Sau khi khoét, cắt, hợp, vùng có thể còn sót một "đường thẳng" không có diện tích: đỉnh nhọn quay ngược 180° (đi tới một nút rồi quay lại đúng đường cũ),
   hoặc mảnh sliver mỏng gần bằng 0 chạy dọc mép khoét. lamSachPolys bỏ đỉnh trùng, cắt các đỉnh nhọn đó và bỏ mảnh/lỗ có bề dày dưới 0,75 px. */
const SACH_DAY = 0.75;
function vongDienTich(r){ let a = 0; for (let i = 0; i + 1 < r.length; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return Math.abs(a) / 2; }
function vongChuVi(r){ let p = 0; for (let i = 0; i + 1 < r.length; i++) p += Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); return p; }
function lamSachVong(ring){
  let pts = ring.slice(0, -1).map(p => [p[0], p[1]]), changed = true, guard = 0;
  const eq = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
  while (changed && pts.length >= 3 && guard++ < 20000) {
    changed = false;
    for (let i = 0; i < pts.length; i++) { const j = (i + 1) % pts.length; if (eq(pts[i], pts[j])) { pts.splice(j, 1); changed = true; break; } }
    if (changed) continue;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1], lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu > 0 && lv > 0 && Math.abs(ux * vy - uy * vx) / (lu * lv) < 1e-4 && ux * vx + uy * vy < 0) { pts.splice(i, 1); changed = true; break; }   // đỉnh nhọn: quay ngược lại đúng đường cũ
    }
  }
  if (pts.length < 3) return null;
  pts.push([pts[0][0], pts[0][1]]); return pts;
}
const vongMong = r => { const p = vongChuVi(r); return !p || 2 * vongDienTich(r) / p < SACH_DAY; };       // bề dày trung bình 2A/P
function lamSachPolys(polys){
  const out = [];
  for (const p of polys) {
    const o = lamSachVong(p[0]); if (!o || vongMong(o)) continue;
    const holes = p.slice(1).map(lamSachVong).filter(h => h && !vongMong(h));
    out.push([o, ...holes]);
  }
  return out;
}
/* Trả geom đã dọn, hoặc null nếu dọn xong không còn gì */
function lamSachGeom(geom){ const r = lamSachPolys(polysOf(geom)); return r.length ? geomFromPolys(r) : null; }
/* Vùng này có nét thừa cần dọn không (để hiện nút Dọn nét thừa) */
function coNetThua(geom){
  const a = polysOf(geom), b = lamSachPolys(a);
  const nv = ps => ps.reduce((s, p) => s + p.reduce((t, r) => t + r.length, 0), 0);
  return b.length !== a.length || nv(b) !== nv(a);
}

/* ===== Hợp nhiều vùng chạm mép =====
   polygon-clipping chỉ nối hai vùng khi cạnh chung trùng KHÍT từng toạ độ. Hai vùng vẽ gần sát nhau (chạm mép nhưng lệch vài phần nghìn đến vài phần mười px,
   hoặc đỉnh của vùng này nằm sát giữa cạnh vùng kia) thì kết quả vẫn là hai mảnh rời. unionGan thử hợp thuần trước; nếu còn nhiều mảnh thì kéo các đỉnh
   sát cạnh bên kia về đúng cạnh đó (chèn đỉnh chung, tăng dần dung sai 0,5 → 1,5 → 3 px), cuối cùng mới lấp khe/chạm đỉnh bằng cầu nối mảnh (mhJoin). */
function segGanNhat(p, a, b){
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const k = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return [a[0] + k * dx, a[1] + k * dy, k];
}
function snapVongVaoVong(ra, rb, tol){                       // kéo đỉnh của vòng ra về cạnh vòng rb nếu cách ≤ tol; chèn đỉnh đó vào rb
  for (let k = 0; k < ra.length - 1; k++) {
    const p = ra[k]; let best = null;
    for (let m = 0; m < rb.length - 1; m++) {
      const a = rb[m], b = rb[m + 1];
      if (p[0] < Math.min(a[0], b[0]) - tol || p[0] > Math.max(a[0], b[0]) + tol || p[1] < Math.min(a[1], b[1]) - tol || p[1] > Math.max(a[1], b[1]) + tol) continue;
      const q = segGanNhat(p, a, b), d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d <= tol && (!best || d < best.d)) best = {d, m, q, k0: q[2]};
    }
    if (!best || best.d === 0) continue;
    let q = [best.q[0], best.q[1]];
    const a = rb[best.m], b = rb[best.m + 1];
    if (Math.hypot(q[0] - a[0], q[1] - a[1]) < 1e-6) q = [a[0], a[1]];                        // sát đỉnh sẵn có: lấy đúng đỉnh đó
    else if (Math.hypot(q[0] - b[0], q[1] - b[1]) < 1e-6) q = [b[0], b[1]];
    else rb.splice(best.m + 1, 0, [q[0], q[1]]);                                              // giữa cạnh: chèn đỉnh chung
    p[0] = q[0]; p[1] = q[1];
    if (k === 0) { ra[ra.length - 1][0] = q[0]; ra[ra.length - 1][1] = q[1]; }              // đỉnh đầu trùng đỉnh cuối của vòng khép kín
  }
}
function snapGanList(lists, tol){                            // lists: mỗi phần tử là danh sách polygon của một vùng; trả bản sao đã kéo sát
  const P = lists.map(ps => ps.map(p => p.map(r => r.map(q => [q[0], q[1]]))));
  const rings = [];
  P.forEach((ps, i) => ps.forEach(p => p.forEach(r => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; r.forEach(([x, y]) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; });
    rings.push({i, r, bb: [x0, y0, x1, y1]});
  })));
  for (const A of rings) for (const B of rings) {
    if (A.i === B.i || A.bb[0] > B.bb[2] + tol || B.bb[0] > A.bb[2] + tol || A.bb[1] > B.bb[3] + tol || B.bb[1] > A.bb[3] + tol) continue;
    snapVongVaoVong(A.r, B.r, tol);
  }
  return P;
}
function unionGan(geoms){
  const lists = geoms.map(polysOf);
  let res = polygonClipping.union(...lists), tolDung = 0, cau = false;
  if (res.length <= 1) return {res, tol: 0, cau};
  for (const tol of [0.5, 1.5, 3]) {
    let r2; try { r2 = polygonClipping.union(...snapGanList(lists, tol)); } catch { continue; }
    if (r2.length < res.length) { res = r2; tolDung = tol; if (res.length === 1) return {res, tol: tolDung, cau}; }
  }
  if (typeof mhJoin === 'function') {                          // còn rời: lấp khe nhỏ hoặc chỗ chỉ chạm một đỉnh bằng cầu nối mảnh
    const cacCau = [];
    for (let i = 0; i < geoms.length; i++) for (let j = i + 1; j < geoms.length; j++) { const jn = mhJoin(geoms[i], geoms[j], 3); if (jn) jn.bridges.forEach(b => cacCau.push([b])); }
    if (cacCau.length) { let r3; try { r3 = polygonClipping.union(...snapGanList(lists, tolDung || 0.5), ...cacCau); } catch { r3 = null; } if (r3 && r3.length < res.length) { res = r3; cau = true; } }
  }
  return {res, tol: tolDung, cau};
}

/* ===== AI chỉ gán trong ranh giới sân bay =====
   Đã khai báo xong vùng sân bay thì phần NGOÀI ranh giới coi như đã xác nhận (ZONE = ngoài sân bay, mask 2), AI không gán nhãn ở đó nữa.
   Có ranh giới polygon: chỉ giữ phần nằm trong ranh giới. Chọn "Toàn ngoài": AI không gán gì. "Toàn trong", hoặc chưa khai báo: không giới hạn. */
function aiGioiHan(){
  if (!cur || !cfg.zone) return null;
  if (cur.zone === 'all_outside') return {ngoai: true};
  if (cur.zone === 'polygon') { const zp = zonePolysOf([...feats.values()].filter(r => r.cls === ZONE_CLS).map(serialize)); if (zp.length) return {polys: zp}; }   // nhãn đang vẽ chưa có geom: phải serialize
  return null;
}
/* geom của AI -> phần nằm trong ranh giới (null nếu bỏ hẳn). gh = aiGioiHan(). */
function aiCatTrongRanh(geom, gh){
  if (!gh) return geom;
  if (gh.ngoai) return null;
  if (!window.polygonClipping) return geom;
  let res; try { res = clipSafe('intersection', polysOf(geom), gh.polys); } catch { return geom; }
  return res && res.length && res.reduce((a, p) => a + polyArea(p), 0) >= 1 ? geomFromPolys(res) : null;
}
/* Bản đồ lớp của AI (cmap, W×H): xóa mọi điểm nằm ngoài ranh giới (polys: các polygon ranh giới theo pixel ảnh). */
function aiXoaNgoaiRanh(cmap, W, H, polys){
  const trong = new Uint8Array(W * H); fillPolys(trong, W, H, polys, 1);
  for (let p = 0; p < W * H; p++) if (!trong[p]) cmap[p] = 0;
}

/* Bản "đã khoét" của danh sách nhãn (không đổi dữ liệu gốc): vùng normal bớt đi phần nằm trong ranh giới sân bay; dùng khi xuất gói. */
/* ===== Dải chồng mỏng giữa hai nhãn chạm mép =====
   Vẽ dính vào nhãn có sẵn, nút hai bên không trùng hẳn nên hai nhãn chồng nhau một dải rất mỏng dọc cạnh chung (bề dày < SACH_DAY):
   trên app gần như không thấy, mở QGIS phóng to thì thấy chồng nhãn. chongMong trả về các mảnh chồng nếu chỗ chồng chỉ toàn mảnh mỏng
   (chồng thật, có bề rộng, thì null: đó là việc của tự khoét/bo góc); truChongMong gọt các mảnh đó khỏi một nhãn, cạnh mới đi đúng theo nhãn kia. */
function chongMong(ag, bg){
  if (!window.polygonClipping || !bboxHit(geomBBox(ag), geomBBox(bg))) return null;
  const x = clipSafe('intersection', polysOf(ag), polysOf(bg));
  if (!x || !x.length || x.reduce((s, p) => s + polyArea(p), 0) < 1e-6) return null;            // tới cỡ phần triệu px² (sai số dấu phẩy động thì bỏ)
  return lamSachPolys(x).reduce((s, p) => s + polyArea(p), 0) < 0.5 ? x : null;           // chỉ toàn mảnh mỏng hoặc tổng chưa tới nửa px²
}
function truChongMong(g, x){
  const d = clipSafe('difference', polysOf(g), x);
  return d && d.length ? geomFromPolys(d) : null;
}
/* ===== Khoảng cách tối thiểu giữa hai nhãn =====
   Hai nhãn không được chạm nhau: phải cách nhau ít nhất CACH_MIN px (đo theo đường thẳng). ganNhau: hai hình chồng, chạm hoặc cách nhau dưới d.
   cachRa(A, B): A trừ đi B nở thêm CACH_CAT (tổng Minkowski B ⊕ hình vuông nửa cạnh CACH_CAT = B cùng hình quét hình vuông dọc mỗi cạnh B nằm gần A).
   Hình vuông chứa hình tròn cùng bán kính nên sau khi trừ, A cách B ít nhất CACH_CAT > CACH_MIN; lấy dư một chút để làm tròn 6 chữ số vẫn đủ 0,03. */
const CACH_MIN = 0.03, CACH_CAT = 0.0315;
function diemTrongVong(pt, ring){
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}
const trongPolys = (pt, polys) => polys.some(p => diemTrongVong(pt, p[0]) && !p.slice(1).some(h => diemTrongVong(pt, h)));
function dsCanh(polys, bb){                                  // các cạnh [x0,y0,x1,y1] có hộp bao chạm bb
  const out = [];
  polys.forEach(p => p.forEach(r => { for (let i = 0; i + 1 < r.length; i++) { const a = r[i], b = r[i + 1];
    if (Math.max(a[0], b[0]) >= bb[0] && Math.min(a[0], b[0]) <= bb[2] && Math.max(a[1], b[1]) >= bb[1] && Math.min(a[1], b[1]) <= bb[3]) out.push([a[0], a[1], b[0], b[1]]); } }));
  return out;
}
const noBB = (b, d) => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];
const canhBB = (e, d) => [Math.min(e[0], e[2]) - d, Math.min(e[1], e[3]) - d, Math.max(e[0], e[2]) + d, Math.max(e[1], e[3]) + d];
/* Chỉ mục lưới cho danh sách cạnh [x0,y0,x1,y1]: tìm các cạnh có hộp bao chạm một hộp cho trước mà không duyệt hết (các phép kiểm khoảng cách giữa hai nhãn
   nhiều đỉnh trước đây so từng cặp cạnh, hàng triệu phép so). Chỉ lọc bớt cạnh chắc chắn không chạm hộp: bước kiểm chính xác phía sau giữ nguyên nên kết quả như cũ. */
function luoiCanh(es, o = 128){
  const g = new Map(), dai = [], hb = es.map(e => canhBB(e, 0));
  const OK = v => Math.abs(v) < 1e6;
  es.forEach((e, k) => {
    const b = hb[k];
    if (!(OK(b[0]) && OK(b[1]) && OK(b[2]) && OK(b[3]))) { dai.push(k); return; }
    const i0 = Math.floor(b[0] / o), i1 = Math.floor(b[2] / o), j0 = Math.floor(b[1] / o), j1 = Math.floor(b[3] / o);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 64) { dai.push(k); return; }       // cạnh rất dài: không đưa vào lưới, luôn xét
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const key = i * 1048576 + j; let a = g.get(key); if (!a) g.set(key, a = []); a.push(k); }
  });
  const dau = new Int32Array(es.length); let dem = 0;
  return {
    hb,
    /* gọi fn(k) cho từng cạnh k có hộp bao chạm bb; fn trả true thì dừng và trả true */
    thay(bb, fn){
      dem++;
      for (const k of dai) { if (bboxHit(bb, hb[k]) && fn(k)) return true; }
      if (!(OK(bb[0]) && OK(bb[1]) && OK(bb[2]) && OK(bb[3]))) { for (let k = 0; k < es.length; k++) if (bboxHit(bb, hb[k]) && fn(k)) return true; return false; }
      const i0 = Math.floor(bb[0] / o), i1 = Math.floor(bb[2] / o), j0 = Math.floor(bb[1] / o), j1 = Math.floor(bb[3] / o);
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > 4096) { for (let k = 0; k < es.length; k++) if (bboxHit(bb, hb[k]) && fn(k)) return true; return false; }
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const a = g.get(i * 1048576 + j); if (!a) continue;
        for (let m = 0; m < a.length; m++) { const k = a[m]; if (dau[k] === dem) continue; dau[k] = dem; if (bboxHit(bb, hb[k]) && fn(k)) return true; }
      }
      return false;
    },
  };
}
function kcDiemCanh(px, py, e){ const [a, b, k] = segGanNhat([px, py], [e[0], e[1]], [e[2], e[3]]); return Math.hypot(px - a, py - b); }
function kcCanh(e, f){
  const o = (ax, ay, bx, by, cx, cy) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  const d1 = o(e[0], e[1], e[2], e[3], f[0], f[1]), d2 = o(e[0], e[1], e[2], e[3], f[2], f[3]), d3 = o(f[0], f[1], f[2], f[3], e[0], e[1]), d4 = o(f[0], f[1], f[2], f[3], e[2], e[3]);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(kcDiemCanh(f[0], f[1], e), kcDiemCanh(f[2], f[3], e), kcDiemCanh(e[0], e[1], f), kcDiemCanh(e[2], e[3], f));
}
function ganNhau(ag, bg, d = CACH_MIN){
  const ab = geomBBox(ag), bb = geomBBox(bg);
  if (!bboxHit(noBB(ab, d), bb)) return false;
  const ap = polysOf(ag), bp = polysOf(bg);
  const ea = dsCanh(ap, noBB(bb, d)), eb = dsCanh(bp, noBB(ab, d));
  const ib = luoiCanh(eb);
  for (const e of ea) if (ib.thay(canhBB(e, d), k => kcCanh(e, eb[k]) < d)) return true;
  return ap.some(p => trongPolys(p[0][0], bp)) || bp.some(p => trongPolys(p[0][0], ap));   // không cạnh nào gần: chỉ còn trường hợp hình này nằm trọn trong hình kia
}
function cachRa(ag, bg, d = CACH_CAT, fidA){
  if (!window.polygonClipping) return null;
  const ap = polysOf(ag), bp = polysOf(bg), ab = geomBBox(ag);
  const ea = dsCanh(ap, noBB(geomBBox(bg), d)), luc = [], ia = luoiCanh(ea);
  dsCanh(bp, noBB(ab, d)).forEach(f => {
    const be = canhBB(f, d);
    if (!ia.thay(be, () => true) && !trongPolys([(f[0] + f[2]) / 2, (f[1] + f[3]) / 2], ap)) return;   // cạnh xa A và nằm ngoài A: không cần
    const h = convexHull([[f[0] - d, f[1] - d], [f[0] + d, f[1] - d], [f[0] + d, f[1] + d], [f[0] - d, f[1] + d], [f[2] - d, f[3] - d], [f[2] + d, f[3] - d], [f[2] + d, f[3] + d], [f[2] - d, f[3] + d]]);
    luc.push([[...h, h[0]]]);
  });
  const kq = clipSafe('difference', ap, bp, ...luc);
  return kq ? gonNutGan(kq, fidA, dsCanh(bp, noBB(ab, 0.5))) : kq;      // cắt bằng hình vuông để lại cụm 2–3 nút sát nhau ở mỗi góc: gỡ bớt
}
/* ===== Gỡ nút sát nhau =====
   Cạnh nhãn kia nở bằng hình vuông nên chỗ cắt ở mỗi góc sinh thêm 2–3 nút cách nhau 0,01–0,05 px ("nhân đôi nút"). gonNutGan bỏ bớt nút khi hai nút liền kề
   cách nhau dưới NUT_GAN, nhưng chỉ khi cạnh nối mới vẫn cách mọi nhãn khác (và nhãn đang cắt) từ CACH_MIN trở lên, nên không phá khoảng cách 0,03 px.
   fidBo: nhãn đang xử lý (không tính là vật cản của chính nó); canhThem: các cạnh vật cản thêm (nhãn kia khi chưa nằm trong feats). Trả về polys mới. */
const NUT_GAN = 0.12;
function canhLangGieng(bb, fidBo){
  const out = [];
  if (typeof feats === 'undefined') return out;
  feats.forEach(r => {
    if (r.fid === fidBo || !r.layer || r.cls === ZONE_CLS || isBox(r)) return;
    let lb; try { lb = r.layer.getBounds(); } catch { return; }
    if (!lb || !bboxHit(bb, [lb.getWest(), -lb.getNorth(), lb.getEast(), -lb.getSouth()])) return;
    dsCanh(polysOf(serialize(r).geom), bb).forEach(e => out.push(e));
  });
  return out;
}
function gonNutGan(polys, fidBo, canhThem){
  const GIU = CACH_CAT - 0.0001;                              // giữ đúng khoảng cách quy ước sau khi cắt (0,0314), không chỉ vừa đủ 0,03
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, can = false;
  polys.forEach(p => p.forEach(r => { for (let i = 0; i + 1 < r.length; i++) {
    const L2 = (r[i + 1][0] - r[i][0]) ** 2 + (r[i + 1][1] - r[i][1]) ** 2; if (L2 < NUT_GAN * NUT_GAN) can = true;
    x0 = Math.min(x0, r[i][0]); y0 = Math.min(y0, r[i][1]); x1 = Math.max(x1, r[i][0]); y1 = Math.max(y1, r[i][1]); } }));
  if (!can) return polys;
  const canh = canhLangGieng([x0 - 0.5, y0 - 0.5, x1 + 0.5, y1 + 0.5], fidBo).concat(canhThem || []);
  const ic = luoiCanh(canh);
  const ok = (a, c) => {
    const e = [a[0], a[1], c[0], c[1]];
    return !ic.thay(canhBB(e, GIU), k => kcCanh(e, canh[k]) < GIU);
  };
  const thua = ring => {
    const pts = ring.slice(0, -1).map(q => [q[0], q[1]]); if (pts.length < 4) return ring;
    for (let luot = 0, doi = true; doi && luot < 6; luot++) {
      doi = false;
      for (let i = 0; i < pts.length && pts.length > 3; ) {
        const n = pts.length, j = (i + 1) % n, a = pts[i], b = pts[j];
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) >= NUT_GAN) { i++; continue; }
        const p = pts[(i + n - 1) % n], q = pts[(j + 1) % n];
        if (ok(p, b)) { pts.splice(i, 1); doi = true; }                 // bỏ nút a, nối p→b
        else if (ok(a, q)) { pts.splice(j, 1); if (j < i) i--; doi = true; }   // bỏ nút b, nối a→q
        else {                                                         // cả hai đều làm cạnh mới sát nhãn kia: thay cụm bằng một nút ở giao điểm hai cạnh dài kề nó
          const u = [a[0] - p[0], a[1] - p[1]], v = [q[0] - b[0], q[1] - b[1]], cr = u[0] * v[1] - u[1] * v[0], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
          let M = null;
          if (lu > 0 && lv > 0 && Math.abs(cr) / (lu * lv) > 0.02) {
            const t = ((b[0] - p[0]) * v[1] - (b[1] - p[1]) * v[0]) / cr; M = [p[0] + t * u[0], p[1] + t * u[1]];
            if (Math.hypot(M[0] - a[0], M[1] - a[1]) > 0.5 || Math.hypot(M[0] - b[0], M[1] - b[1]) > 0.5) M = null;
          }
          if (M && ok(p, M) && ok(M, q)) { if (j > i) { pts.splice(i, 2, M); } else { pts.splice(i, 1, M); pts.splice(0, 1); i--; } doi = true; }
          else i++;
        }
      }
    }
    pts.push([pts[0][0], pts[0][1]]); return pts;
  };
  return polys.map(p => p.map(r => { const t = thua(r); return t.length === r.length || !vongTuCat(t) || vongTuCat(r) ? t : r; }));   // gỡ nút mà làm vòng tự cắt/chạm thì giữ nguyên vòng cũ
}
/* Vòng có hai cạnh không kề nhau cắt hoặc chạm nhau không (quét theo x) */
function vongTuCat(r){
  const n = r.length - 1, es = [];
  for (let i = 0; i < n; i++) { const a = r[i], b = r[i + 1]; es.push({i, a, b, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1])}); }
  es.sort((u, w) => u.x0 - w.x0);
  const o = (A, B, C) => Math.sign((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]));
  const tren = (A, B, P) => Math.min(A[0], B[0]) <= P[0] && P[0] <= Math.max(A[0], B[0]) && Math.min(A[1], B[1]) <= P[1] && P[1] <= Math.max(A[1], B[1]);
  for (let s = 0; s < es.length; s++) for (let t = s + 1; t < es.length && es[t].x0 <= es[s].x1; t++) {
    const e = es[s], f = es[t], d = Math.abs(e.i - f.i); if (d === 1 || d === n - 1 || f.y0 > e.y1 || f.y1 < e.y0) continue;
    const o1 = o(e.a, e.b, f.a), o2 = o(e.a, e.b, f.b), o3 = o(f.a, f.b, e.a), o4 = o(f.a, f.b, e.b);
    if ((o1 * o2 < 0 && o3 * o4 < 0) || (!o1 && tren(e.a, e.b, f.a)) || (!o2 && tren(e.a, e.b, f.b)) || (!o3 && tren(f.a, f.b, e.a)) || (!o4 && tren(f.a, f.b, e.b))) return true;
  }
  return false;
}
/* Số cặp nút liền kề cách nhau dưới NUT_GAN (khác 0) của một hình: để báo và hiện nút dọn */
function demNutGan(geom){
  let n = 0;
  polysOf(geom).forEach(p => p.forEach(r => { for (let i = 0; i + 1 < r.length; i++) { const L = Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]); if (L > 0 && L < NUT_GAN) n++; } }));
  return n;
}
const nhanGotDuoc = r => r.geom && !isBox(r) && r.cls !== ZONE_CLS && clsByNum(r.cls) && clsByNum(r.cls).tier !== 9;
/* Khi xuất: gọt các dải chồng mỏng còn sót (nhãn vẽ từ bản cũ) khỏi nhãn tạo sau của mỗi cặp khác lớp. */
function gotChongMongRecs(recs){
  const ds = recs.filter(nhanGotDuoc).sort((a, b) => a.fid - b.fid), moi = new Map();
  const geomOf = r => moi.get(r) || r.geom;
  for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
    const a = ds[i], b = ds[j]; if (a.cls === b.cls) continue;
    const x = chongMong(geomOf(a), geomOf(b)); if (!x) continue;
    const g = truChongMong(geomOf(b), x); if (g) moi.set(b, g);
  }
  return moi.size ? recs.map(r => moi.has(r) ? {...r, geom: moi.get(r)} : r) : recs;
}
function capNormalRecs(recs){
  // từ 1.6.3 normal không còn bị khoét theo ranh giới sân bay; khi xuất chỉ dọn nét thừa (đỉnh nhọn, sliver) của polygon, khung bbox giữ nguyên
  recs = recs.map(r => { if (!r.geom || (r.shape === 'box' || r.shape === 'rbox')) return r; const g = coNetThua(r.geom) ? lamSachGeom(r.geom) : r.geom; return g ? (g === r.geom ? r : {...r, geom: g}) : r; });
  return gotChongMongRecs(recs);
  if (cfg.ignore == null || !window.polygonClipping) return recs;
  const zones = zoneRecs(recs).flatMap(r => polysOf(r.geom));
  if (!zones.length) return recs;
  const out = [];
  for (const r of recs) {
    if (r.cls !== cfg.ignore) { out.push(r); continue; }
    let res; try { res = polygonClipping.difference(polysOf(r.geom), zones); } catch { out.push(r); continue; }
    if (geomArea(r.geom) - res.reduce((a, p) => a + polyArea(p), 0) < 0.5) { out.push(r); continue; }
    if (res.length) out.push({...r, geom: geomFromPolys(res)});
  }
  return out;
}
