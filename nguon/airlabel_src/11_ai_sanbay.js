/* ============================== AI có sẵn trong app: vẽ sẵn 5 lớp cơ bản ==============================
   Model ONNX đi kèm app (mô tả trong vendor/ai/sanbay5*.json, có thể nhiều model để chọn), chạy bằng GPU (WebGPU) hoặc CPU qua onnxruntime-web.
   Model cho 5 kênh xác suất: nền, đường băng, đường lăn, đường giao thông, bãi đỗ máy bay. Ảnh chia ô chồng nhau, cộng xác suất có trọng số
   (giữa ô nặng hơn mép ô) rồi lấy lớp cao nhất.
   Ranh giới sân bay (AOI): nếu app kèm model riêng (vendor/ai/sanbayaoi*.json) thì model đó nhìn CẢ ẢNH thu về 512 px, cho xác suất
   "thuộc sân bay", lấy vùng lớn nhất rồi đổi thành polygon ít nút. Không có model AOI thì tính từ đường băng + đường lăn + bãi đỗ
   (gom cụm quanh đường băng, bao lồi, nới ra một khoảng). */
const AICS = {meta: null, key: null, metas: {}, metaTried: false, session: null, busy: false, tai: null, timer: null, aoiKey: null, aoiSess: null};
/* Model ranh giới sân bay đi kèm (có thể nhiều để so); chọn theo prefs.aicsAoi, không có thì model "mac_dinh" */
const aicsAoiMetas = () => Object.entries(AICS.metas).filter(([k]) => k.startsWith('sanbayaoi')).sort((a, b) => (a[1].thu_tu ?? 99) - (b[1].thu_tu ?? 99));
function aicsAoi(){
  const list = aicsAoiMetas(), hit = list.find(([k]) => k === prefs.aicsAoi) || list.find(([, m]) => m.mac_dinh) || list[0];
  return hit ? {key: hit[0], m: hit[1]} : null;
}
const AICS_CODES = ['DuongBang', 'DuongLan', 'DuongGiaoThong', 'BaiDoMayBay'];
/* Có thể đi kèm nhiều model vẽ sẵn (vendor/ai/sanbay5*.json) để người gán chạy thử và so bằng mắt; model "mac_dinh" chọn sẵn */
const aicsSegMetas = () => Object.entries(AICS.metas).filter(([k]) => k.startsWith('sanbay5')).sort((a, b) => (a[1].thu_tu ?? 99) - (b[1].thu_tu ?? 99));
function aicsPick(key){
  const list = aicsSegMetas();
  const hit = list.find(([k]) => k === key) || list.find(([, m]) => m.mac_dinh) || list[0];
  const k = hit ? hit[0] : null;
  if (k !== AICS.key) { try { AICS.session?.release?.(); } catch {} AICS.session = null; }
  AICS.key = k; AICS.meta = hit ? hit[1] : null;
}
async function aicsLoadMeta(){
  if (AICS.metaTried) return AICS.meta;
  AICS.metaTried = true;
  if (IN_APP) try { AICS.tai = await (await fetch('/api/app/ai', {cache: 'no-store'})).json(); Object.assign(AICS.metas, AICS.tai.metas || {}); } catch {}
  if (!aicsSegMetas().length) try { const r = await fetch('vendor/ai/sanbay5.json', {cache: 'no-store'}); if (r.ok) AICS.metas.sanbay5 = await r.json(); } catch {}
  if (!aicsAoiMetas().length) try { const r = await fetch('vendor/ai/sanbayaoi.json', {cache: 'no-store'}); if (r.ok) AICS.metas.sanbayaoi = await r.json(); } catch {}
  aicsPick(prefs.aicsModel);
  if ((AICS.meta || aicsAoi()) && IN_APP) aicsPoll();
  renderAics();
  return AICS.meta;
}
/* App desktop: model nằm ở thư mục chung, có thể đang tải nền (vừa cập nhật lên bản dùng model mới) */
async function aicsPoll(){
  clearTimeout(AICS.timer);
  try { AICS.tai = await (await fetch('/api/app/ai', {cache: 'no-store'})).json(); Object.assign(AICS.metas, AICS.tai.metas || {}); } catch { AICS.tai = null; }
  renderAics();
  if (AICS.tai && (AICS.tai.trang_thai === 'dang_tai' || AICS.tai.trang_thai === 'khong_co' && AICS.tai.meta)) AICS.timer = setTimeout(aicsPoll, 1500);
}
const aicsReady = () => !!(AICS.meta || aicsAoi()) && (!IN_APP || AICS.tai?.trang_thai === 'co');
function renderAics(){
  const box = $('#aicsBox'); if (!box) return;
  const m = AICS.meta || {}, aoi = aicsAoi(), any = !!(AICS.meta || aoi);
  $('#aicsNo').hidden = any; box.hidden = !any;
  const sb = document.querySelector('#tools [data-tool="sam"]'); if (sb && samLocalOk()) sb.hidden = false;      // SAM không phụ thuộc model vẽ sẵn: hiện nút ngay khi model SAM sẵn sàng
  if (!any) return;
  const t = AICS.tai, st = $('#aicsTai');
  st.hidden = !IN_APP || !t || t.trang_thai === 'co';
  if (!st.hidden) st.innerHTML = t.trang_thai === 'loi' ? `${esc(t.loi)} <button class="btn sm" type="button" id="btnAicsTai">Thử lại</button>`
    : `Đang tải model AI (${t.phan_tram || 0}%)`;
  const list = aicsSegMetas(), msel = $('#aicsModel');
  $('#aicsModelRow').hidden = list.length < 2;
  const opts = list.map(([k, x]) => `<option value="${esc(k)}">${esc(x.ten)}</option>`).join('');
  if (msel.dataset.opts !== opts) { msel.innerHTML = opts; msel.dataset.opts = opts; }
  msel.value = AICS.key || ''; msel.disabled = AICS.busy;
  const alist = aicsAoiMetas(), asel = $('#aicsAoi');
  $('#aicsAoiRow').hidden = alist.length < 2;
  const aopts = alist.map(([k, x]) => `<option value="${esc(k)}">${esc(x.ten)}</option>`).join('');
  if (asel.dataset.opts !== aopts) { asel.innerHTML = aopts; asel.dataset.opts = aopts; }
  asel.value = aoi?.key || ''; asel.disabled = AICS.busy;
  const pct = v => v != null ? nf1.format(v * 100) + '%' : '?', cs = m.chi_so || {};
  const segInfo = AICS.meta ? `${m.ten} · ${m.kien_truc} · bản ${m.phien_ban} · học từ ${m.so_anh_hoc} ảnh · kiểm định: F1 nới mép ${pct(cs.f1_noi)}, mIoU ${pct(cs.miou)}${m.ghi_chu ? ' · ' + m.ghi_chu : ''}` : '';
  const aoiInfo = aoi ? `Ranh giới sân bay: ${aoi.m.ten} · ${aoi.m.kien_truc} · học từ ${aoi.m.so_anh_hoc} ảnh${aoi.m.chi_so?.iou != null ? ` · IoU kiểm định ${pct(aoi.m.chi_so.iou)}` : ''}` : '';
  $('#aicsInfo').textContent = [segInfo, aoiInfo].filter(Boolean).join(' — ');
  const zh = $('#aicsZoneHint'); if (zh) zh.textContent = '';
  const sel = new Set(prefs.aicsLop?.length ? prefs.aicsLop : ['SanBay', ...AICS_CODES]);
  $$('#aicsLop input[data-code]').forEach(i => {
    const c = i.dataset.code, has = c === 'SanBay' ? cfg.zone && !!(aoi || AICS.meta) : !!AICS.meta && !!cfg.classes.find(k => k.code === c);
    i.disabled = !has; i.checked = has && sel.has(c);
    i.closest('label').title = has ? '' : (c === 'SanBay' ? 'Bộ lớp đang dùng tắt ranh giới sân bay' : `Bộ lớp đang dùng không có lớp ${c}`);
  });
  $('#btnAics').disabled = !cur || AICS.busy || !LIBS.ort || !aicsReady();
}
async function aicsSession(){
  if (!AICS.session) [AICS.session, AICS.ep] = await aicsOrtSession(AICS.meta.file);
  return AICS.session;
}
function aicsTile(canvas, x0, y0, S){
  const t = document.createElement('canvas'); t.width = S; t.height = S;
  const g = t.getContext('2d', {willReadFrequently: true}); g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.drawImage(canvas, x0, y0, S, S, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data, N = S * S, out = new Float32Array(3 * N);
  for (let i = 0, j = 0; i < N; i++, j += 4) for (let k = 0; k < 3; k++) out[k * N + i] = (d[j + k] / 255 - MEAN[k]) / STD[k];
  return new ort.Tensor('float32', out, [1, 3, S, S]);
}
async function aicsOrtSession(file){
  const url = new URL('vendor/ai/' + file, location.href).href;
  try { return [await ort.InferenceSession.create(url, {executionProviders: ['webgpu'], graphOptimizationLevel: 'all'}), 'GPU (WebGPU)']; }
  catch { return [await ort.InferenceSession.create(url, {executionProviders: ['wasm'], graphOptimizationLevel: 'all'}), 'CPU']; }
}
/* Cả ảnh thu về S×S (lật ngang nếu flip) -> tensor chuẩn hóa ImageNet */
function aicsWhole(canvas, W, H, S, flip){
  const t = document.createElement('canvas'); t.width = S; t.height = S;
  const g = t.getContext('2d', {willReadFrequently: true}); g.imageSmoothingQuality = 'high';
  if (flip) { g.translate(S, 0); g.scale(-1, 1); }
  g.drawImage(canvas, 0, 0, W, H, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data, N = S * S, out = new Float32Array(3 * N);
  for (let i = 0, j = 0; i < N; i++, j += 4) for (let k = 0; k < 3; k++) out[k * N + i] = (d[j + k] / 255 - MEAN[k]) / STD[k];
  return new ort.Tensor('float32', out, [1, 3, S, S]);
}
/* Ranh giới sân bay bằng model AOI: xác suất trung bình ảnh thường + ảnh lật; vùng lớn nhất trên ngưỡng -> polygon (bỏ lỗ) theo toạ độ ảnh gốc.
   Có bản đồ lớp của model 5 lớp (cls) thì hợp thêm dải quanh đường băng/đường lăn/bãi đỗ: sân bay nhỏ, đường băng hẹp
   model AOI hay bỏ sót, model 5 lớp lại bắt được đường băng. */
async function aicsAoiRing(a, W, H, cls, chAir, noiPx){
  const m = a.m, S = m.o || 512;
  if (!AICS.aoiSess || AICS.aoiKey !== a.key) {
    try { AICS.aoiSess?.release?.(); } catch {}
    [AICS.aoiSess, AICS.aoiEp] = await aicsOrtSession(m.file); AICS.aoiKey = a.key;
  }
  const s = AICS.aoiSess, inp = s.inputNames[0], outn = s.outputNames[0];
  const cvAnh = await anhDayDu(curPixels);
  const p1 = (await s.run({[inp]: aicsWhole(cvAnh, W, H, S, false)}))[outn].data;
  const p2 = (await s.run({[inp]: aicsWhole(cvAnh, W, H, S, true)}))[outn].data;
  const prob = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) prob[y * S + x] = (p1[y * S + x] + p2[y * S + S - 1 - x]) / 2;
  if (cls && chAir?.size) {
    const air = new Uint8Array(S * S);
    for (let y = 0; y < H; y++) { const gy = Math.min(S - 1, (y * S / H) | 0); for (let x = 0; x < W; x++) if (chAir.has(cls[y * W + x])) air[gy * S + Math.min(S - 1, (x * S / W) | 0)]++; }
    const r = Math.max(1, Math.round((noiPx || 40) * S / Math.max(W, H))), r2 = r * r, ln = (W / S) * (H / S) * 0.15;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (air[y * S + x] < ln) continue;                               // ô lưới có đủ điểm đường băng/lăn/bãi đỗ
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= S || ny >= S || dx * dx + dy * dy > r2) continue;
        prob[ny * S + nx] = Math.max(prob[ny * S + nx], 1);
      }
    }
  }
  const mp = d3.contours().size([S, S]).thresholds([m.nguong ?? 0.5])(prob)[0];
  const ringArea = r => Math.abs(r.reduce((s2, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s2 + x * y2 - x2 * y; }, 0)) / 2;
  let best = null, ba = 0;
  (mp?.coordinates || []).forEach(poly => { const ar = ringArea(poly[0]); if (ar > ba) { ba = ar; best = poly[0]; } });
  if (!best || ba < S * S * (m.dien_tich_min ?? 0.004)) return null;      // vùng quá nhỏ: coi như không thấy sân bay
  const sx = W / S, sy = H / S;
  const pts = best.map(([x, y]) => L.point(Math.max(0, Math.min(W, x * sx)), Math.max(0, Math.min(H, y * sy))));
  const ring = L.LineUtil.simplify(pts, (m.gian_px ?? 1.2) * Math.max(sx, sy)).map(p => [Math.round(p.x), Math.round(p.y)]);
  return aicsCapNodes(ring, AICS_ZONE_MAX_NUT);
}
/* Ranh giới sân bay không giới hạn số nút (trước đây tối đa 20); AICS_ZONE_MAX_NUT hữu hạn thì AI mới bỏ bớt nút. Bỏ dần nút có "tam giác" với hai nút kề nhỏ nhất
   (Visvalingam): giữ dáng chính, bỏ răng cưa. Nút lõm được bỏ trước một chút (bỏ nút lõm làm vùng nới ra, khó cắt mất nhà ga, sân đỗ). */
const AICS_ZONE_MAX_NUT = Infinity;
function aicsCapNodes(ring, maxN){
  let p = ring.slice(); if (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop();
  if (p.length < 3) return null;
  const sgn = (() => { let s = 0; for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; s += x1 * y2 - x2 * y1; } return Math.sign(s) || 1; })();
  while (p.length > maxN) {
    let bi = -1, bv = Infinity;
    for (let i = 0; i < p.length; i++) {
      const [ax, ay] = p[(i - 1 + p.length) % p.length], [bx, by] = p[i], [cx, cy] = p[(i + 1) % p.length];
      const cr = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), v = Math.abs(cr) * (Math.sign(cr) === sgn ? 1 : 0.6);
      if (v < bv) { bv = v; bi = i; }
    }
    p.splice(bi, 1);
  }
  return p.length >= 3 ? closeRing(p) : null;
}
const aicsStarts = (L, S, st) => { if (L <= S) return [0]; const a = []; for (let v = 0; v < L - S; v += st) a.push(v); a.push(L - S); return [...new Set(a)]; };
/* Ranh giới sân bay từ bản đồ lớp: lưới thô 8 px; cụm chứa nhiều đường băng nhất (nối các ô cách nhau ≤ gap px); bao lồi; nới buf px. */
function aicsZone(cls, W, H, chRunway, chAir, gap, buf){
  const f = 8, gw = Math.ceil(W / f), gh = Math.ceil(H / f), cell = new Uint8Array(gw * gh), rw = new Uint32Array(gw * gh);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = cls[y * W + x]; if (!chAir.has(c)) continue;
    const k = ((y / f) | 0) * gw + ((x / f) | 0); cell[k] = 1; if (c === chRunway) rw[k]++;
  }
  // nhãn cụm: hai ô cùng cụm khi cách nhau ≤ gap px (BFS trong cửa sổ r ô)
  const r = Math.max(1, Math.round(gap / f)), lab = new Int32Array(gw * gh).fill(-1), comps = [];
  for (let s = 0; s < gw * gh; s++) {
    if (!cell[s] || lab[s] >= 0) continue;
    const id = comps.length, q = [s]; lab[s] = id; let runway = 0; const members = [];
    while (q.length) {
      const k = q.pop(); members.push(k); runway += rw[k];
      const cx = k % gw, cy = (k / gw) | 0;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= gw || ny >= gh || dx * dx + dy * dy > r * r) continue;
        const n = ny * gw + nx; if (cell[n] && lab[n] < 0) { lab[n] = id; q.push(n); }
      }
    }
    comps.push({runway, members});
  }
  const best = comps.sort((a, b) => b.runway - a.runway)[0];
  if (!best || best.runway < 400) return null;                         // không thấy đường băng rõ: không đoán ranh giới
  const pts = [];
  best.members.forEach(k => { const x = (k % gw) * f, y = ((k / gw) | 0) * f; pts.push([x, y], [x + f, y], [x, y + f], [x + f, y + f]); });
  const hull = convexHull(convexHull(pts).flatMap(([x, y]) => Array.from({length: 12}, (_, i) => [x + buf * Math.cos(i * Math.PI / 6), y + buf * Math.sin(i * Math.PI / 6)])))
    .map(([x, y]) => [Math.max(0, Math.min(W, Math.round(x))), Math.max(0, Math.min(H, Math.round(y)))]);
  const ring = L.LineUtil.simplify(hull.map(([x, y]) => L.point(x, y)), 6).map(p => [p.x, p.y]);
  return aicsCapNodes(ring, AICS_ZONE_MAX_NUT);
}
/* Bãi đỗ máy bay luôn nối với đường băng/đường lăn: bỏ mảng "bãi đỗ" nào cách chúng xa hơn r px (ruộng, sân bê tông ngoài sân bay).
   Vùng gần = giãn ô vuông bán kính r quanh điểm đường băng/đường lăn (2 lượt hàng/cột). Trả số mảng đã bỏ. */
function aicsDropFarApron(cls, W, H, chApron, chSeed, r){
  const seed = new Uint8Array(W * H); for (let p = 0; p < W * H; p++) if (chSeed.includes(cls[p])) seed[p] = 1;
  const row = new Uint8Array(W * H), near = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) { let last = -1e9; const o = y * W;
    for (let x = 0; x < W; x++) { if (seed[o + x]) last = x; if (x - last <= r) row[o + x] = 1; }
    last = 1e9; for (let x = W - 1; x >= 0; x--) { if (seed[o + x]) last = x; if (last - x <= r) row[o + x] = 1; } }
  for (let x = 0; x < W; x++) { let last = -1e9;
    for (let y = 0; y < H; y++) { if (row[y * W + x]) last = y; if (y - last <= r) near[y * W + x] = 1; }
    last = 1e9; for (let y = H - 1; y >= 0; y--) { if (row[y * W + x]) last = y; if (last - y <= r) near[y * W + x] = 1; } }
  const seen = new Uint8Array(W * H), stack = new Int32Array(W * H); let dropped = 0;
  for (let s = 0; s < W * H; s++) {
    if (cls[s] !== chApron || seen[s]) continue;
    let top = 0, keep = false; const comp = []; stack[top++] = s; seen[s] = 1;
    while (top) {
      const p = stack[--top]; comp.push(p); if (near[p]) keep = true;
      const x = p % W, y = (p / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const q = ny * W + nx; if (!seen[q] && cls[q] === chApron) { seen[q] = 1; stack[top++] = q; }
      }
    }
    if (!keep) { comp.forEach(p => { cls[p] = 0; }); dropped++; }
  }
  return dropped;
}
/* Model 5 lớp trên một canvas (đã đổi tỉ lệ hoặc không): cắt ô S chồng ov, cộng dồn xác suất có trọng số, trả bản đồ lớp W×H. */
async function aicsSegMap(m, sess, canvas, W, H, nhan, p0, p1, img){
  const S = m.o || 512, ov = m.chong || 128, C = m.lop.length;
  const xs = aicsStarts(W, S, S - ov), ys = aicsStarts(H, S, S - ov), tiles = ys.flatMap(y => xs.map(x => [x, y]));
  const acc = new Float32Array(C * W * H), wsum = new Float32Array(W * H);
  const ramp = new Float32Array(S); for (let i = 0; i < S; i++) ramp[i] = Math.max(0.05, Math.min(i, S - 1 - i) / (S / 2));
  const tk = performance.now();
  for (let k = 0; k < tiles.length; k++) {
    const left = k ? Math.round((performance.now() - tk) / k * (tiles.length - k) / 1000) : null;
    busy(nhan, p0 + k / tiles.length * (p1 - p0), `ô ${k + 1}/${tiles.length}${left != null ? ` · còn khoảng ${left} giây` : ''}`); await tick();
    if (cur !== img) throw new Error('đã chuyển sang ảnh khác');
    const [x0, y0] = tiles[k];
    const out = (await sess.run({[sess.inputNames[0]]: aicsTile(canvas, x0, y0, S)}))[sess.outputNames[0]].data;
    const N = S * S;
    for (let y = 0; y < S && y0 + y < H; y++) for (let x = 0; x < S && x0 + x < W; x++) {
      const w = Math.min(ramp[y], ramp[x]), p = (y0 + y) * W + x0 + x, i = y * S + x;
      wsum[p] += w; for (let c = 0; c < C; c++) acc[c * W * H + p] += out[c * N + i] * w;
    }
  }
  const WH = W * H, cls = new Uint8Array(WH);
  for (let p = 0; p < WH; p++) { let b = 0, bv = -1; for (let c = 0; c < C; c++) { const v = acc[c * WH + p]; if (v > bv) { bv = v; b = c; } } cls[p] = b; }
  return cls;
}
/* Bề rộng đường băng (px) ước từ bản đồ lớp: 2·diện tích / số điểm biên (đúng với dải dài, hẹp). null nếu quá ít điểm để tin. */
function aicsBeRongDuongBang(cls, W, H, ch){
  if (ch < 0) return null;
  let A = 0, P = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x; if (cls[p] !== ch) continue; A++;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1 || cls[p - 1] !== ch || cls[p + 1] !== ch || cls[p - W] !== ch || cls[p + W] !== ch) P++;
  }
  return A >= 1500 && P ? 2 * A / P : null;
}
function aicsCanvasCo(src, W, H){
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, W, H);
  return c;
}
/* Tỉ lệ đưa ảnh về độ phân giải model đã học (khi học, đường băng rộng ~13–36 px, trung vị 21 px):
   ưu tiên đo bề rộng đường băng ở lượt đầu (số m/px ghi trong file có thể sai), không thấy đường băng thì dùng m/px theo file. s = 1: giữ nguyên. */
function aicsTiLe(m, img, cls, W, H, chRunway){
  const RONG = m.rong_duong_bang_px || 21, GSD = m.gsd_hoc_m || 1.7;
  const rong = aicsBeRongDuongBang(cls, W, H, chRunway);
  if (rong) return rong < RONG * 0.55 || rong > RONG * 1.9 ? {s: RONG / rong, ly_do: `đường băng rộng ~${Math.round(rong)} px`} : {s: 1};
  const t = realGeo(img.geo) && geoThongSo(img.geo, W, H), g = t ? (t.mx + t.my) / 2 : null;
  return g && (g < GSD / 2 || g > GSD * 2) ? {s: g / GSD, ly_do: `ảnh ${mPxVN(g)} m/px theo file`} : {s: 1};
}
async function runAics(){
  if (!cur || !curPixels || AICS.busy) return;
  if (!LIBS.ort) { toast('Thiếu thư viện ONNX nên không chạy được AI.', 'bad'); return; }
  if (!AICS.meta && !aicsAoi()) await aicsLoadMeta();
  const m = AICS.meta, aoi = aicsAoi();
  if (!m && !aoi) { toast('Bản app này chưa có model AI đi kèm.', 'warn'); return; }
  const want = new Set($$('#aicsLop input[data-code]').filter(i => i.checked && !i.disabled).map(i => i.dataset.code));
  if (!want.size) { toast('Chọn ít nhất một lớp cho AI vẽ.', 'warn'); return; }
  prefs.aicsLop = [...want]; savePrefs();
  const img = cur, W = img.w, H = img.h;
  if (W * H > 60e6) { toast('Ảnh quá lớn cho AI chạy một lần (trên 60 triệu điểm ảnh). Cắt ảnh nhỏ hơn rồi chạy.', 'warn', 8000); return; }
  const wantZone = want.has('SanBay') && cfg.zone;
  // Model 5 lớp chạy khi cần vẽ đường/bãi đỗ, và cả khi chỉ cần ranh giới (đường băng nó tìm được giúp ranh giới không sót sân bay nhỏ)
  const segDraw = AICS_CODES.some(c => want.has(c)), runSeg = !!m && (segDraw || wantZone);
  AICS.busy = true; renderAics();
  const t0 = performance.now();
  try {
    let cls = null, cmap = null, chOf = () => -1;
    let tiLe = 1, lyDoTiLe = '';
    if (runSeg) {
      busy('Đang nạp model AI', 0.02, m.file); await tick();
      const sess = await aicsSession();
      chOf = code => m.lop.indexOf(code);
      const pEnd = aoi && wantZone ? 0.9 : 1;
      const cvAnh = await anhDayDu(curPixels);
      cls = await aicsSegMap(m, sess, cvAnh, W, H, 'AI đang vẽ sẵn', 0, pEnd, img);
      // ảnh khác độ phân giải model đã học: đưa về đúng tỉ lệ rồi chạy lại, kết quả trả về lưới pixel gốc (tọa độ nhãn không đổi)
      const tl = aicsTiLe(m, img, cls, W, H, chOf('DuongBang'));
      let s_ = Math.min(4, Math.max(0.12, tl.s));
      if (s_ > 1) s_ = Math.min(s_, Math.sqrt(30e6 / (W * H)));                  // phóng to ảnh nhỏ: giữ dưới ~30 triệu điểm ảnh
      if (Math.abs(s_ - 1) > 0.15) {
        tiLe = s_; lyDoTiLe = tl.ly_do;
        const Wb = Math.max(64, Math.round(W * s_)), Hb = Math.max(64, Math.round(H * s_));
        const clsB = await aicsSegMap(m, sess, aicsCanvasCo(cvAnh, Wb, Hb), Wb, Hb, `AI vẽ lại ở tỉ lệ model đã học (×${nf1.format(s_)}, ${tl.ly_do})`, 0, pEnd, img);
        aicsDropFarApron(clsB, Wb, Hb, chOf('BaiDoMayBay'), [chOf('DuongBang'), chOf('DuongLan')], m.bai_do_cach_px || 40);
        for (let y = 0; y < H; y++) {
          const yb = Math.min(Hb - 1, Math.floor((y + 0.5) * Hb / H)) * Wb;
          for (let x = 0; x < W; x++) cls[y * W + x] = clsB[yb + Math.min(Wb - 1, Math.floor((x + 0.5) * Wb / W))];
        }
      } else aicsDropFarApron(cls, W, H, chOf('BaiDoMayBay'), [chOf('DuongBang'), chOf('DuongLan')], m.bai_do_cach_px || 40);
      busy('Đang đổi thành polygon', 0.92); await tick();
      const WH = W * H;
      const numOf = new Map(); AICS_CODES.forEach(code => { const k = cfg.classes.find(c => c.code === code); if (k && want.has(code)) numOf.set(chOf(code), k.num); });
      cmap = new Uint8Array(WH); for (let p = 0; p < WH; p++) cmap[p] = numOf.get(cls[p]) || 0;
    }
    let zoneRing = null;
    if (wantZone && aoi) {
      busy('AI đang khoanh vùng sân bay', 0.95, aoi.m.file); await tick();
      if (cur !== img) throw new Error('đã chuyển sang ảnh khác');
      zoneRing = await aicsAoiRing(aoi, W, H, cls, cls ? new Set(['DuongBang', 'DuongLan', 'BaiDoMayBay'].map(chOf).filter(c => c >= 0)) : null, (m?.noi_px || 40) / tiLe);
    } else if (wantZone && cls) {
      zoneRing = aicsZone(cls, W, H, chOf('DuongBang'), new Set(['DuongBang', 'DuongLan', 'BaiDoMayBay'].map(chOf)), (m.gom_px || 250) / tiLe, (m.noi_px || 40) / tiLe);
    }
    const zoneModel = wantZone && aoi ? aoi.m : m, segTag = m ? `${m.ten} ${m.phien_ban}` : '';
    // Thay vùng AI có sẵn của lần chạy trước, chỉ những loại lần này vẽ lại (vùng người vẽ hoặc đã sửa tay vẫn giữ)
    const old = [...feats.values()].filter(r => r.src === 'ai' && !r.khoa && (r.note || '').startsWith('[AI có sẵn') && (r.cls === ZONE_CLS ? wantZone : segDraw)).map(r => r.fid);
    const before = snap(old); old.forEach(removeRec);
    // Vùng ngoài ranh giới sân bay coi như đã xác nhận: AI chỉ gán nhãn bên trong ranh giới (ranh giới có sẵn, hoặc ranh giới AI vừa khoanh)
    let ngoaiBo = false;
    if (cmap && segDraw) {
      const zp = zonePolysOf([...feats.values()].filter(r => r.cls === ZONE_CLS).map(serialize)), pol = zp.length ? zp : zoneRing && wantZone ? [[zoneRing]] : null;
      if (cur.zone === 'all_outside') { cmap.fill(0); ngoaiBo = true; }
      else if (pol) { aiXoaNgoaiRanh(cmap, W, H, pol); ngoaiBo = true; }
    }
    const made =segDraw && runSeg ? polygonizeInto(cmap, W, H, 'ai', `[AI có sẵn ${segTag}] cần rà`, (m.dien_tich_min || 150) / (tiLe * tiLe), 1.5 / Math.min(1, tiLe)) : 0;
    let zoneMade = false;
    if (zoneRing && ![...feats.values()].some(r => r.cls === ZONE_CLS)) {
      const fid = nextFid(); before.push({fid, rec: null});
      register({fid, cls: ZONE_CLS, geom: {type: 'Polygon', coordinates: [zoneRing]}, src: 'ai', note: `[AI có sẵn ${zoneModel.ten} ${zoneModel.phien_ban}] cần rà`});
      if (cur.zone !== 'polygon') cur.zone = 'polygon';
      zoneMade = true;
    }
    if (before.length) {                                              // gộp bước xóa vùng AI cũ + vùng mới thành một bước hoàn tác
      const last = undoStack[undoStack.length - 1];
      if (made && last && last.label === 'AI vẽ sẵn') { undoStack.pop(); before.push(...last.before); }
      pushUndo('AI vẽ sẵn', before);
    }
    const tag = [runSeg ? segTag : '', wantZone && aoi ? `${aoi.m.ten} ${aoi.m.phien_ban}` : ''].filter(Boolean).join(' + ');
    if (segDraw && runSeg) { img.prelabelMap = cmap; luuPrelabel(img); }
    img.prelabel = {model: tag, luc: nowISO(), lop: [...want]};
    img.history.push({t: nowISO(), su_kien: 'ai_ve_san', model: tag, so_vung: made + (zoneMade ? 1 : 0), ...(tiLe !== 1 ? {ti_le: Math.round(tiLe * 1000) / 1000, ly_do_ti_le: lyDoTiLe} : {})});
    busy(null); changedByAI(); renderAll();
    const sec = Math.round((performance.now() - t0) / 1000), ep = runSeg ? AICS.ep : AICS.aoiEp;
    const parts = [made ? `${made} vùng` : '', zoneMade ? 'ranh giới sân bay' : ''].filter(Boolean).join(' và ');
    toast(parts ? `AI đã vẽ sẵn ${parts} trong ${sec} giây (${ep})${old.length ? ` (thay ${old.length} vùng AI cũ)` : ''}${tiLe !== 1 ? `; ảnh khác độ phân giải model đã học (${lyDoTiLe}) nên AI tự đổi tỉ lệ ×${nf1.format(tiLe)} khi vẽ` : ''}. Rà và sửa từng vùng trước khi chốt.${ngoaiBo ? ' AI chỉ gán trong ranh giới sân bay, vùng ngoài ranh giới không gán nhãn.' : ''}`
      : (segDraw ? 'AI không tìm thấy đường băng, đường lăn, đường giao thông hay bãi đỗ nào.' : 'AI không thấy vùng sân bay rõ ràng trong ảnh này.'), parts ? 'ok' : 'warn', 9000);
    if (wantZone && !zoneMade && zoneRing && [...feats.values()].some(r => r.cls === ZONE_CLS && r.src !== 'ai')) toast('Ảnh đã có ranh giới sân bay nên AI không vẽ đè.', '', 6000);
  } catch (err) {
    busy(null);
    const msg = String(err.message || err);
    toast(/wasm|WebAssembly|CompileError/i.test(msg) ? 'Máy này không chạy được WebAssembly nên không chạy được AI.' : 'AI vẽ sẵn lỗi: ' + msg, 'bad', 9000);
  } finally { AICS.busy = false; renderAics(); henNha(AICS, aicsNha); }
}
function aicsNha(){
  if (AICS.busy) return henNha(AICS, aicsNha);
  AICS.session = nhaPhien(AICS.session); AICS.aoiSess = nhaPhien(AICS.aoiSess); AICS.aoiKey = null;
}
