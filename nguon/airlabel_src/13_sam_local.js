/* ============================== SAM 2.1 chạy ngay trong app (phím A) ==============================
   Model SAM 2.1-S của Meta (Apache 2.0) xuất ONNX: encoder (ảnh 1024×1024 → đặc trưng) + decoder (điểm/khung → mask).
   Chạy bằng GPU của máy qua WebGPU, máy không có WebGPU thì CPU. Cách dùng:
     bấm góc thứ nhất rồi góc thứ hai của khung quanh đối tượng (như vẽ polygon) → SAM tự tạo polygon lớp đang vẽ, mỗi khung một vùng.
     Giữa hai lần bấm vẫn kéo, cuộn bản đồ bình thường. Ảnh được mã hóa theo ô quanh khung (giữ độ phân giải gốc, tối đa 1024 px). */
const SAML = {auto: false, meta: null, enc: null, dec: null, ep: '', busy: false, crop: null, feats: null, pts: [], box: null, mask: null, overlay: null, marks: null, boxDraw: null, seq: 0};
const samLocalOk = () => !!(IN_APP && AICS.tai?.trang_thai === 'co' && AICS.tai?.metas?.sam2s && LIBS.ort);
async function samSessions(){
  if (SAML.enc) return;
  const m = SAML.meta = AICS.tai.metas.sam2s;
  const make = async (file, eps) => ort.InferenceSession.create(new URL('vendor/ai/' + file, location.href).href, {executionProviders: eps, graphOptimizationLevel: 'disabled'});
  busy('Đang nạp SAM', 0.2, 'lần đầu mất vài giây'); await tick();
  try { SAML.enc = await make(m.files.encoder.file, ['webgpu']); SAML.ep = 'GPU (WebGPU)'; }
  catch { SAML.enc = await make(m.files.encoder.file, ['wasm']); SAML.ep = 'CPU'; }
  SAML.dec = await make(m.files.decoder.file, ['wasm']);            // decoder nhỏ, CPU đủ nhanh và đọc mask ra ngay
  busy(null);
}
function samNha(){
  if (SAML.busy) return henNha(SAML, samNha);
  SAML.enc = nhaPhien(SAML.enc); SAML.dec = nhaPhien(SAML.dec); SAML.crop = SAML.feats = null;
}
function samClear(all = true){
  SAML.pts = []; SAML.box = null; SAML.mask = null; SAML.seq++; samGoc = null;
  if (SAML.overlay) { map.removeLayer(SAML.overlay); SAML.overlay = null; }
  if (SAML.marks) SAML.marks.clearLayers();
  if (SAML.boxDraw) { map.removeLayer(SAML.boxDraw); SAML.boxDraw = null; }
  if (all) SAML.crop = SAML.feats = null;
  samHint();
}
function samHint(){
  if (tool !== 'sam' || !samLocalOk()) return;
  $('#modeText').innerHTML = `SAM ${esc(SAML.ep || '')}: ${samGoc ? "bấm góc thứ hai của khung · Esc bỏ" : "bấm góc thứ nhất của khung quanh đối tượng"}` +
    (clsByNum(activeCls) ? ` · lớp <b>${esc(clsByNum(activeCls).name)}</b>` : '');
}
/* Ô cần mã hóa: chứa mọi điểm/khung + lề 96 px, cạnh 512–1024 px (lớn hơn thì co lại, đường hẹp sẽ kém rõ) */
function samCropFor(pts, box){
  const xs = pts.map(p => p[0]).concat(box ? [box[0], box[2]] : []), ys = pts.map(p => p[1]).concat(box ? [box[1], box[3]] : []);
  const W = cur.w, H = cur.h, cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 192;
  const s = Math.min(Math.max(W, H), Math.max(512, Math.min(span, Math.max(1024, span))));
  const w = Math.min(W, s), h = Math.min(H, s);
  const x0 = Math.round(Math.max(0, Math.min(W - w, cx - w / 2))), y0 = Math.round(Math.max(0, Math.min(H - h, cy - h / 2)));
  return {x0, y0, w: Math.round(w), h: Math.round(h)};
}
const inCrop = (c, p) => c && p[0] >= c.x0 + 8 && p[1] >= c.y0 + 8 && p[0] <= c.x0 + c.w - 8 && p[1] <= c.y0 + c.h - 8;
async function samEncode(c){
  const t = document.createElement('canvas'); t.width = t.height = 1024;
  const g = t.getContext('2d', {willReadFrequently: true}); g.imageSmoothingQuality = 'high';
  await anhVeVung(curPixels, g, c.x0, c.y0, c.w, c.h, 0, 0, 1024, 1024);
  const d = g.getImageData(0, 0, 1024, 1024).data, N = 1024 * 1024, x = new Float32Array(3 * N);
  for (let i = 0, j = 0; i < N; i++, j += 4) for (let k = 0; k < 3; k++) x[k * N + i] = (d[j + k] / 255 - MEAN[k]) / STD[k];
  const r = await SAML.enc.run({image: new ort.Tensor('float32', x, [1, 3, 1024, 1024])});
  SAML.feats = {f0: r.image_features_0, f1: r.image_features_1, emb: r.image_embeddings}; SAML.crop = c;
}
async function samRun(){
  if (!cur || !curPixels || (!SAML.pts.length && !SAML.box)) return;
  const my = ++SAML.seq;
  if (SAML.busy) return;                                           // lượt đang chạy sẽ tự chạy lại với điểm mới nhất
  SAML.busy = true;
  try {
    await samSessions();
    const all = SAML.pts.map(p => p.slice(0, 2)), need = SAML.box ? [[SAML.box[0], SAML.box[1]], [SAML.box[2], SAML.box[3]]] : [];
    if (!SAML.crop || ![...all, ...need].every(p => inCrop(SAML.crop, p))) {
      $('#modeText').textContent = `SAM đang đọc vùng ảnh (${SAML.ep})…`;
      await samEncode(samCropFor(all, SAML.box));
    }
    const c = SAML.crop, sx = 1024 / c.w, sy = 1024 / c.h, pc = [], pl = [];
    SAML.pts.forEach(([x, y, l]) => { pc.push((x - c.x0) * sx, (y - c.y0) * sy); pl.push(l); });
    if (SAML.box) { pc.push((SAML.box[0] - c.x0) * sx, (SAML.box[1] - c.y0) * sy, (SAML.box[2] - c.x0) * sx, (SAML.box[3] - c.y0) * sy); pl.push(2, 3); }
    const n = pl.length;
    const r = await SAML.dec.run({image_features_0: SAML.feats.f0, image_features_1: SAML.feats.f1, image_embeddings: SAML.feats.emb,
      point_coords: new ort.Tensor('float32', Float32Array.from(pc), [1, n, 2]), point_labels: new ort.Tensor('int32', Int32Array.from(pl), [1, n]),
      input_masks: new ort.Tensor('float32', new Float32Array(256 * 256), [1, 1, 256, 256]), has_input_masks: new ort.Tensor('float32', new Float32Array(1), [1]),
      original_image_size: new ort.Tensor('int32', Int32Array.from([c.h, c.w]), [2])});
    const m = r.masks.data;                                       // [1,1,h,w] bool
    SAML.mask = {c, data: Uint8Array.from(m, v => v ? 1 : 0)};
    samShowMask();
    if (SAML.auto && my === SAML.seq) { SAML.auto = false; samAccept(); }
  } catch (err) { toast('SAM lỗi: ' + (err.message || err), 'bad', 8000); }
  finally { SAML.busy = false; samHint(); henNha(SAML, samNha); }
  if (my !== SAML.seq && (SAML.pts.length || SAML.box)) samRun();
}
function samShowMask(){
  const {c, data} = SAML.mask, col = clsByNum(activeCls)?.color || '#f97316';
  const cv = document.createElement('canvas'); cv.width = c.w; cv.height = c.h;
  const g = cv.getContext('2d'), id = g.createImageData(c.w, c.h), [R, G, B] = [1, 3, 5].map(i => parseInt(col.slice(i, i + 2), 16));
  for (let i = 0; i < data.length; i++) if (data[i]) { id.data[i * 4] = R; id.data[i * 4 + 1] = G; id.data[i * 4 + 2] = B; id.data[i * 4 + 3] = 140; }
  g.putImageData(id, 0, 0);
  const b = [[-(c.y0 + c.h), c.x0], [-c.y0, c.x0 + c.w]];
  if (SAML.overlay) SAML.overlay.setUrl(cv.toDataURL()).setBounds(b);
  else SAML.overlay = L.imageOverlay(cv.toDataURL(), b, {interactive: false, pane: 'namePane'}).addTo(map);
}
function samAccept(){
  if (!SAML.mask) { toast('Bấm lên đối tượng trước, SAM vẽ xong mới nhận được.'); return; }
  const {c, data} = SAML.mask, cl = clsByNum(activeCls), vals = new Float32Array(data.length), bx = SAML.box;
  for (let i = 0; i < data.length; i++) {
    if (!data[i]) continue;
    if (bx) { const x = (i % c.w) + c.x0, y = Math.floor(i / c.w) + c.y0; if (x < bx[0] - 2 || x > bx[2] + 2 || y < bx[1] - 2 || y > bx[3] + 2) continue; }   // bỏ phần tràn ra ngoài khung
    vals[i] = 1;
  }
  const mp = d3.contours().size([c.w, c.h]).smooth(false).thresholds([0.5])(vals)[0], before = [], ids = [];
  const cac = (mp?.coordinates || []).slice().sort((p, q) => polyArea(q) - polyArea(p));
  (bx ? cac.slice(0, 1) : cac).forEach(poly => {                  // khung: mỗi khung một đối tượng (mảnh lớn nhất)
    const rings = poly.map(r => closeRing(L.LineUtil.simplify(r.map(([x, y]) => L.point(x + c.x0, y + c.y0)), 1.0).map(p => [p.x, p.y]))).filter(r => r.length >= 4);
    if (!rings.length || polyArea(rings) < Math.max(minPxOf(cl, cur), 20)) return;
    let geom = {type: 'Polygon', coordinates: rings}, shape = null;
    if (cl && cl.geom === 'bbox') { const mr = minAreaRect(rings[0]); if (mr) { geom = {type: 'Polygon', coordinates: [[...mr.corners, mr.corners[0]]]}; shape = 'rbox'; } }
    const fid = nextFid(); before.push({fid, rec: null});
    register({fid, cls: cl ? cl.num : 0, geom, src: 'sam', note: '[SAM 2.1-S trong app]', ...(shape ? {shape} : {})}); ids.push(fid);
  });
  if (!ids.length) { toast('SAM không tách được đối tượng trong khung', 'warn'); samClear(false); return; }
  pushUndo('SAM', before); changed();
  samClear(false);                                               // giữ đặc trưng ô vừa đọc: khung kế bên sẽ nhanh
  toast(`SAM: thêm ${cl ? cl.name : 'vùng'}`, 'ok');
}
function samMarks(){
  if (!SAML.marks) SAML.marks = L.layerGroup().addTo(map);
  SAML.marks.clearLayers();
  SAML.pts.forEach(([x, y, l]) => L.circleMarker([-y, x], {radius: 5, weight: 2, color: '#fff', fillColor: l ? '#16a34a' : '#dc2626', fillOpacity: 1, interactive: false, pmIgnore: true, snapIgnore: true, pane: 'namePane'}).addTo(SAML.marks));
}
/* Vẽ khung SAM như vẽ polygon: bấm góc thứ nhất, rê chuột thấy khung, bấm góc thứ hai là SAM chạy. Giữa hai lần bấm vẫn kéo
   bản đồ và cuộn phóng to/thu nhỏ bình thường để xem chỗ khác (kéo bản đồ không tính là bấm). Esc bỏ khung đang vẽ dở. */
let samGoc = null;
const samKhungStyle = {pmIgnore: true, snapIgnore: true, color: '#f97316', weight: 1.5, dashArray: '5 4', fillOpacity: 0.05, interactive: false};
const samKhungLL = (a, p) => [[-Math.min(a[1], p[1]), Math.min(a[0], p[0])], [-Math.max(a[1], p[1]), Math.max(a[0], p[0])]];
map.on('click', e => {
  if (tool !== 'sam' || !samLocalOk() || SAML.busy || e.originalEvent?.button) return;
  const p = llPix(e.latlng);
  if (!samGoc) {                                                  // góc thứ nhất
    if (SAML.boxDraw) { map.removeLayer(SAML.boxDraw); SAML.boxDraw = null; }
    samGoc = p; SAML.boxDraw = L.rectangle(samKhungLL(p, p), samKhungStyle).addTo(map); samHint(); return;
  }
  const a = samGoc; samGoc = null;                                // góc thứ hai
  if (SAML.boxDraw) { map.removeLayer(SAML.boxDraw); SAML.boxDraw = null; }
  if (Math.abs(a[0] - p[0]) < 4 || Math.abs(a[1] - p[1]) < 4) { toast('Khung quá nhỏ, bấm lại góc thứ nhất.', 'warn'); samHint(); return; }
  const cl = v => Math.max(0, v);
  SAML.pts = []; SAML.auto = true;
  SAML.box = [cl(Math.min(a[0], p[0])), cl(Math.min(a[1], p[1])), Math.min(cur.w, Math.max(a[0], p[0])), Math.min(cur.h, Math.max(a[1], p[1]))].map(Math.round);
  SAML.boxDraw = L.rectangle([[-SAML.box[1], SAML.box[0]], [-SAML.box[3], SAML.box[2]]], samKhungStyle).addTo(map);
  samRun();
});
map.on('mousemove', e => { if (samGoc && SAML.boxDraw) SAML.boxDraw.setBounds(samKhungLL(samGoc, llPix(e.latlng))); });
document.addEventListener('keydown', e => {
  if (tool !== 'sam' || !samLocalOk() || document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.key === 'Escape' && samGoc) { e.preventDefault(); e.stopImmediatePropagation(); samClear(false); return; }
  if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); samAccept(); }
  else if (e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); SAML.pts.pop(); samMarks(); if (SAML.pts.length || SAML.box) samRun(); else samClear(false); }
  else if (e.key === 'Escape' && (SAML.pts.length || SAML.box)) { e.preventDefault(); e.stopImmediatePropagation(); samClear(false); }
}, true);
