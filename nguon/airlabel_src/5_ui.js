/* ============================== Thêm và mở ảnh ============================== */
const IMG_RE = /\.tiff?$/i;                           // chỉ ảnh TIF (có tọa độ) theo Quy trình V2
/* Danh sách ảnh luôn theo thứ tự mã ảnh (chữ cái, số theo giá trị: B_2 trước B_10), không theo thời điểm thêm. Gọi sau mỗi lần thêm, nhập, khôi phục. */
const soSanhMa = (a, b) => String(a).localeCompare(String(b), 'vi', {numeric: true, sensitivity: 'base'}) || (a < b ? -1 : a > b ? 1 : 0);
function sapXepAnh(){
  const ds = [...images.entries()].sort((a, b) => soSanhMa(a[0], b[0]));
  const ks = [...images.keys()]; if (ds.every(([k], i) => k === ks[i])) return;
  images.clear(); ds.forEach(([k, v]) => images.set(k, v));
}
async function addFiles(fileList){
  const all = [...fileList];
  // Thư mục gói đã xuất (…/<mã ảnh>/label/<mã ảnh>_label.shp): mở lại cả ảnh lẫn nhãn
  const duongTD = f => (f.webkitRelativePath || f.name).replace(/\\/g, '/');
  if (all.some(f => /(^|\/)([^/]+)\/label\/\2_label\.shp$/i.test(duongTD(f)))) {
    const goc = (all[0].webkitRelativePath || '').split('/')[0] || 'thư mục đã xuất';
    const files = {}; all.forEach(f => { files[duongTD(f)] = {name: duongTD(f), dir: false, async: k => k === 'string' ? f.text() : k === 'blob' ? Promise.resolve(f) : f.arrayBuffer()}; });
    await importV2Package({files}, {name: goc}); return;
  }
  for (const z of all.filter(f => /\.zip$/i.test(f.name))) await importPackage(z);
  let files = all.filter(f => IMG_RE.test(f.name));
  if (typeof DQNA !== 'undefined') { const kq = await DQNA.nhan(all, files); if (kq === null) return; files = kq; }      // AirLabel DQNA: nhận mọi định dạng, chuyển sang .tif, ghi sổ CSV
  if (!files.length && files.dqnaXong) return;                 // DQNA đã xử lý và báo kết quả (trùng, đang chờ bổ sung, không đọc được): không hiện cảnh báo của bản gốc
  if (!files.length) { if (!all.some(f => /\.zip$/i.test(f.name))) toast('Chỉ nhận ảnh TIF có tọa độ (.tif, .tiff) hoặc gói nộp V2 (.zip). PNG, JPG và các định dạng khác không dùng trong Quy trình V2.', 'warn', 8000); return; }
  let first = null, n = 0;
  for (let k = 0; k < files.length; k++) {
    let f = files[k];
    busy('Đang đọc ảnh', k / files.length, f.name); await tick();
    let id = safeId(f.name);
    if (images.has(id) && images.get(id).name === f.name && images.get(id).size === f.size) { first ||= id; continue; }
    let base = id, i = 2; while (images.has(id)) id = `${base}_${i++}`;
    try {
      if (f.lay) f = await f.lay();                                // ảnh trong zip: giải nén lúc này
      const d = await decodeImage(f, f.name, undefined, k > 0);    // từ ảnh thứ 2 chỉ đọc kích thước + tọa độ (mở ảnh nào mới đọc điểm ảnh ảnh đó)
      const img = newImageRecord(id, f.name, d.kind);
      Object.assign(img, {w: d.w, h: d.h, geo: d.geo, blob: f, size: f.size});
      images.set(id, img);
      if (await IDB.put('blob', id, f)) img.blob = undefined;     // đã nằm trên ổ: không giữ cả loạt ảnh trong RAM, mở ảnh nào đọc lại ảnh đó
      await persistState(img);
      first ||= id; n++;
      if (k === 0) curPixels = {...d, id};
    } catch (err) { toast(`Không đọc được ${f.name}: ${err.message || err}`, 'bad', 7000); }
  }
  busy(null);
  sapXepAnh(); renderImages();
  if (n) toast(`Đã thêm ${n} ảnh.`, 'ok');
  if (n && typeof DQNA !== 'undefined') DQNA.sauKhiThemAnh();                     // AirLabel DQNA: ảnh đã vào tab Gán nhãn thì CSV có trạng thái gán, bảng có ảnh nhỏ
  if (first && (!cur || n)) openImage(first);
}
/* Nhập lại gói nộp V2 (.zip có <mã ảnh>/label/<mã ảnh>_label.shp), ví dụ gói trả về cần sửa (trạng thái Can_sua). */
/* Mở thẳng file .zip, không cần giải nén: gói nộp V2 (một hoặc nhiều ảnh, ở thư mục con nào cũng được, kể cả cả thư mục 1_NopBai nén lại),
   zip nằm trong zip (tối đa 3 lớp), hoặc zip chỉ chứa ảnh .tif thường. */
async function importPackage(file, sau = 0){
  let zip;
  try { zip = await ZipNhanh.mo(file); }                                // đọc nhanh: chỉ danh mục cuối file, giải nén từng ảnh khi cần
  catch (e0) {
    if (!LIBS.zip) { toast('Thiếu thư viện JSZip, không mở được gói .zip.', 'bad'); return; }
    try { zip = await JSZip.loadAsync(file); } catch (err) { toast(`Không đọc được gói ${file.name}: ${err.message || err}`, 'bad', 7000); return; }
  }
  const ten = Object.values(zip.files).filter(f => !f.dir).map(f => f.name.replace(/\\/g, '/')).filter(p => !/(^|\/)(__MACOSX\/|\._|\.DS_Store$)/.test(p));
  if (ten.some(p => /(^|\/)([^/]+)\/label\/\2_label\.shp$/i.test(p))) { await importV2Package(zip, file); return; }
  const byName = new Map(Object.values(zip.files).filter(f => !f.dir).map(f => [f.name.replace(/\\/g, '/'), f]));
  const zips = ten.filter(p => /\.zip$/i.test(p)), tifs = ten.filter(p => IMG_RE.test(p) || (typeof DQNA_RE !== 'undefined' && DQNA_RE.test(p) && !/\.zip$/i.test(p)));      // DQNA: ảnh mọi định dạng và file tọa độ đi kèm trong zip
  if (zips.length && sau < 3) {
    for (const p of zips) { busy('Đang mở zip trong zip', 0.3, p); await tick(); await importPackage(new File([await byName.get(p).async('blob')], p.split('/').pop()), sau + 1); }
  }
  if (tifs.length) {
    // giải nén từng ảnh lúc nhập (không giải nén hết một lượt): trùng ảnh đã có thì bỏ qua, không tốn thời gian
    await addFiles(tifs.map(p => { const e = byName.get(p), ten = p.split('/').pop(); return {name: ten, size: e.size, lay: async () => new File([await e.async('blob')], ten, {type: 'image/tiff'})}; }));
  } else if (!zips.length) toast(`${file.name}: không có gói nộp V2 hay ảnh TIF nào bên trong.`, 'warn', 8000);
}
/* Nhập gói V2 (xuất từ AirLabel, kể cả link cũ, hoặc gói nộp 1_NopBai/...): mỗi ảnh là thư mục <ID>/ có
   image/<ID>.tif, label/<ID>_label.shp (+.dbf), meta/<ID>.json, layers/SanBay.shp. Tọa độ bản đồ đổi về pixel
   bằng nghịch đảo geotransform của chính file tif trong gói. Vùng nền (VungNen) tự tính lại nên bỏ qua. */
function readDbf(u8){
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), n = dv.getUint32(4, true), hl = dv.getUint16(8, true), rl = dv.getUint16(10, true);
  const dec = new TextDecoder('utf-8'), fields = [];
  for (let o = 32; o < hl - 1 && u8[o] !== 0x0d; o += 32) fields.push({name: dec.decode(u8.subarray(o, o + 11)).replace(/\0.*$/s, '').trim(), type: String.fromCharCode(u8[o + 11]), len: u8[o + 16]});
  const rows = [];
  for (let r = 0; r < n; r++) {
    let o = hl + r * rl + 1; const row = {};
    fields.forEach(f => { const s = dec.decode(u8.subarray(o, o + f.len)).trim(); row[f.name] = f.type === 'N' || f.type === 'F' ? (s === '' ? null : +s) : s; o += f.len; });
    rows.push(row);
  }
  return rows;
}
function readShpPolys(u8){                                 // trả mỗi bản ghi một danh sách vòng (tọa độ bản đồ)
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = [];
  let o = 100;
  while (o + 8 <= u8.byteLength) {
    const len = dv.getInt32(o + 4, false) * 2; o += 8;
    const type = dv.getInt32(o, true);
    if (type === 5 || type === 15 || type === 25) {
      const np = dv.getInt32(o + 36, true), npt = dv.getInt32(o + 40, true), parts = [];
      for (let k = 0; k < np; k++) parts.push(dv.getInt32(o + 44 + k * 4, true));
      const p0 = o + 44 + np * 4, rings = [];
      parts.forEach((s, k) => { const e = k + 1 < np ? parts[k + 1] : npt, ring = []; for (let i = s; i < e; i++) ring.push([dv.getFloat64(p0 + i * 16, true), dv.getFloat64(p0 + i * 16 + 8, true)]); rings.push(ring); });
      out.push(rings);
    } else out.push([]);
    o += len;
  }
  return out;
}
function ringsToPolys(rings){                              // nhóm vòng: vòng nằm trong số lẻ vòng khác là lỗ
  const inside = (pt, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const info = rings.filter(r => r.length >= 4).map(r => ({r, a: polyArea([r])}));
  const outers = [], holes = [];
  info.forEach(x => { const cont = info.filter(y => y !== x && y.a > x.a && inside(x.r[0], y.r)); (cont.length % 2 ? holes : outers).push({...x, cont}); });
  const polys = outers.map(o => ({o, p: [o.r]}));
  holes.forEach(h => { const host = polys.filter(q => inside(h.r[0], q.o.r)).sort((a, b) => a.o.a - b.o.a)[0]; if (host) host.p.push(h.r); });
  return polys.map(q => q.p);
}
async function importV2Package(zip0, file){
  // zip nén bằng PowerShell 5 (Compress-Archive) ghi đường dẫn bằng "\": chuẩn hóa về "/"
  const F = {}; Object.values(zip0.files).forEach(f => { if (!f.dir) F[f.name.replace(/\\/g, '/')] = f; });
  const zip = {file: p => F[p] || null};
  let labels = Object.keys(F).filter(p => /(^|\/)([^/]+)\/label\/\2_label\.shp$/i.test(p));
  { const moiNhat = new Map();                           // một ảnh nộp nhiều lô (B01, B01_v02…): chỉ lấy lô mới nhất
    labels.forEach(p => { const id = /([^/]+)\/label\/[^/]+$/.exec(p)[1].toLowerCase(), c = moiNhat.get(id);
      const phienBan = q => { const lo = /([^/]+)\/[^/]+\/label\/[^/]+$/.exec(q)?.[1] || '', v = /_v(\d+)$/i.exec(lo); return [lo.replace(/_v\d+$/i, ''), v ? +v[1] : 1]; };
      const moi = !c || (a => { const b = phienBan(c); return a[0] === b[0] ? (a[1] !== b[1] ? a[1] > b[1] : p.localeCompare(c, undefined, {numeric: true}) > 0) : a[0].localeCompare(b[0], undefined, {numeric: true}) > 0; })(phienBan(p));
      if (moi) moiNhat.set(id, p); });
    labels = [...moiNhat.values()]; }
  if (!labels.length) { toast(`${file.name}: không phải gói nộp V2 (thiếu <mã ảnh>/label/<mã ảnh>_label.shp).`, 'warn', 9000); return; }
  let n = 0, nf = 0, first = null; const skipped = [], unknown = new Set();
  for (let k = 0; k < labels.length; k++) {
    const m = /(^|.*\/)([^/]+)\/label\/\2_label\.shp$/i.exec(labels[k]), base = m[1] + m[2] + '/', id = safeId(m[2]);
    busy('Đang nhập gói V2', k / labels.length, id); await tick();
    if (images.has(id)) { skipped.push(id); continue; }
    try {
      const tifF = zip.file(`${base}image/${m[2]}.tif`); if (!tifF) throw new Error('gói thiếu image/' + m[2] + '.tif');
      const blob = new File([await tifF.async('blob')], m[2] + '.tif', {type: 'image/tiff'});
      const d = await decodeImage(blob, blob.name);
      if (!d.geo) throw new Error('ảnh trong gói không có tọa độ nên không đặt lại được nhãn');
      const g = gtOf(d.geo), det = g[1] * g[5] - g[2] * g[4];
      const toPix = ([x, y]) => { const dx = x - g[0], dy = y - g[3]; return [Math.round((g[5] * dx - g[2] * dy) / det * 100) / 100, Math.round((-g[4] * dx + g[1] * dy) / det * 100) / 100]; };
      const shp = readShpPolys(new Uint8Array(await zip.file(labels[k]).async('arraybuffer')));
      const dbfF = zip.file(labels[k].replace(/\.shp$/i, '.dbf')), rows = dbfF ? readDbf(new Uint8Array(await dbfF.async('arraybuffer'))) : [];
      const img = newImageRecord(id, blob.name, d.kind);
      Object.assign(img, {w: d.w, h: d.h, geo: d.geo, blob, size: blob.size});
      const feats = [];
      shp.forEach((rings, i) => {
        const a = rows[i] || {}, code = a.CLASS_NAME || '';
        if (!rings.length || /^VungNen$/i.test(code)) return;
        let c = cfg.classes.find(x => x.code === (code === 'VungChuaXacDinh' || code === 'normal' ? 'Ignore' : code)) || (ROI_VAT[code] ? roiLopVat(code) : code ? null : clsByNum(a.CLASS_NUM));   // mã lớp 27 theo V2.1.1 là Ignore; VungChuaXacDinh (V2.1) và normal là tên cũ
        let note = '';
        if (!c) { unknown.add(code || a.CLASS_NUM); note = `[lớp gốc: ${code || a.CLASS_NUM}]`; }
        ringsToPolys(rings.map(r => r.map(toPix))).forEach(p => feats.push({fid: feats.length + 1, cls: c ? c.num : 0, geom: {type: 'Polygon', coordinates: p},
          xacminh: a.XACMINH || '', note: a.LY_DO || note, src: 'tay', ...(c?.geom === 'bbox' ? {shape: 'rbox'} : {})}));
      });
      const sbF = zip.file(`${base}layers/SanBay.shp`);
      if (sbF) readShpPolys(new Uint8Array(await sbF.async('arraybuffer'))).forEach(rings => ringsToPolys(rings.map(r => r.map(toPix)))
        .forEach(p => feats.push({fid: feats.length + 1, cls: ZONE_CLS, geom: {type: 'Polygon', coordinates: p}, src: 'tay'})));
      img.feats = feats; img.nextFid = feats.length + 1;
      const metaF = zip.file(`${base}meta/${m[2]}.json`);
      if (metaF) {
        try {
          const meta = JSON.parse(await metaF.async('string'));
          // meta theo mẫu nhóm (V2.1, khóa tiếng Anh) hoặc gói cũ của AirLabel (khóa tiếng Việt)
          const st = meta.status || meta.trang_thai, vg = meta.zone_status || meta.vung;
          if (st && STATUS_NAME[st]) img.status = st;              // trạng thái lạ (vd LOCAL_QC_COMPLETE_NOT_SUBMITTED của công cụ khác): giữ 'Đang gán', không chép nguyên văn
          if (vg) img.zone = vg;
          if (Array.isArray(meta.classes_checked)) img.reviewed = meta.classes_checked.map(k => cfg.classes.find(x => x.code === k || ((k === 'VungChuaXacDinh' || k === 'normal') && x.num === 27))?.num).filter(n => n != null);
          else if (Array.isArray(meta.lop_da_ra)) img.reviewed = meta.lop_da_ra;
          if (meta.minutes || meta.phut_gan) img.minutes = meta.minutes || meta.phut_gan;
          if (Array.isArray(meta.history)) img.history = meta.history.map(({event, ...h}) => ({...h, su_kien: h.su_kien ?? event}));
          else if (Array.isArray(meta.lich_su)) img.history = meta.lich_su;
          if (meta.created || meta.tao_luc) img.created = meta.created || meta.tao_luc;
          if (meta.chot_luc) img.finalized = meta.chot_luc;
          if (meta.ai_ve_san) img.prelabel = meta.ai_ve_san;
          const lanNop = (img.history || []).filter(h => h.su_kien === 'nop').at(-1);   // nhớ lô đã nộp: nhãn đổi rồi xuất lại sẽ sang lô _v02
          const tuDuong = /(?:^|\/)\d*_?NopBai\/([^/]+)\/([^/]+)\/$/i.exec(m[1]);
          if (tuDuong) img.nop = [{lo: tuDuong[2], nv: tuDuong[1], sha: meta.content_sha256 || null, t: lanNop?.t || nowISO()}];
          else if (lanNop) img.nop = [{lo: lanNop.lo, nv: lanNop.nguoi_gan, sha: meta.content_sha256 || null, t: lanNop.t}];
        } catch {}
      }
      const preF = zip.file(`${base}meta/${m[2]}_prelabel.tif`);
      if (preF && window.GeoTIFF) {                      // bản AI vẽ sẵn đi kèm gói: giữ lại để xuất lại vẫn có prelabel.tif
        try {
          const im = await (await GeoTIFF.fromArrayBuffer(await preF.async('arraybuffer'))).getImage(), r = await im.readRasters();
          if (r[0].length === img.w * img.h) { img.prelabelMap = new Uint8Array(r[0]); await luuPrelabel(img); }
        } catch {}
      }
      img.history.push({t: nowISO(), su_kien: 'nhap_goi_v2', nguon: file.name});
      images.set(id, img);
      if (await IDB.put('blob', id, blob)) img.blob = undefined;
      await persistState(img);
      first ||= id; n++; nf += feats.length;
    } catch (err) { toast(`Không nhập được ${id}: ${err.message || err}`, 'bad', 8000); }
  }
  busy(null); sapXepAnh(); renderImages();
  if (n) toast(`Đã nhập ${n} ảnh, ${nf} đối tượng từ gói V2 ${file.name}.`, 'ok', 7000);
  if (skipped.length) toast(`${skipped.length} ảnh đã có sẵn trong danh sách (${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''}), giữ nguyên bản đang có. Muốn nhập lại từ gói thì xóa ảnh đó trước.`, 'warn', 9000);
  if (!n && skipped.length && images.has(skipped[0])) { openImage(skipped[0]); return; }
  if (unknown.size) toast(`Bộ lớp đang dùng không có ${[...unknown].join(', ')}: các vùng đó để “chưa gán lớp”.`, 'warn', 9000);
  if (first && (!cur || n)) openImage(first);
}
/* ===== Xóa ảnh nhanh: bấm ✕ là xóa ngay (có Hoàn tác trong 12 giây); tick chọn nhiều ảnh rồi xóa một lần; phím Delete khi đang ở danh sách.
   Xóa khỏi kho của app (ảnh gốc và nhãn); file gốc trên máy không bị đụng tới. Bản sao để hoàn tác giữ trong bộ nhớ, tối đa ~1,5 GB. ===== */
const imgSel = new Set(); let selAnchor = null, lastTrash = null;
const UNDO_MAX_BYTES = 1.5 * 1024 ** 3;
function dropImageLocal(id){
  const img = images.get(id); if (!img) return;
  if (cur && cur.id === id) {
    clearTimeout(saveTimer); saveTimer = null; dirty = false; dirtySince = 0;
    stopEdit(); selected.clear(); clearHistory(); group.clearLayers(); feats.clear();
    if (typeof xoaChipToaDo === 'function') xoaChipToaDo();
    if (overlay) { map.removeLayer(overlay); URL.revokeObjectURL(overlay._baseUrl || overlay._url); if (overlay._adjUrl) URL.revokeObjectURL(overlay._adjUrl); overlay = null; }
    cur = null; curSan = false; clearMasks();
  }
  if (curPixels && curPixels.id === id) curPixels = null;
  images.delete(id); imgSel.delete(id);
  if (prefs.last === id) { prefs.last = null; savePrefs(); }
}
async function deleteImages(ids){
  ids = [...new Set(ids)].filter(id => images.has(id)); if (!ids.length) return;
  const wasCur = cur && ids.includes(cur.id), order = [...images.keys()], pos = cur ? order.indexOf(cur.id) : -1;
  if (wasCur) snapshotCur();                                   // giữ nhãn đang vẽ (kể cả chưa lưu) để hoàn tác được
  const trash = []; let bytes = 0, keep = true;
  for (let k = 0; k < ids.length; k++) {
    if (ids.length > 3) busy('Đang chuẩn bị xóa', k / ids.length, ids[k]);
    const img = images.get(ids[k]);
    const blob = keep ? (img.blob || await IDB.get('blob', ids[k])) : null;
    bytes += blob?.size || 0; if (bytes > UNDO_MAX_BYTES) keep = false;
    trash.push({img, blob});
  }
  busy(null);
  if (!keep && !confirm(`Xóa ${ids.length} ảnh và nhãn của chúng? Số ảnh lớn nên không hoàn tác được.`)) return;
  if (keep && ids.length > 1 && !confirm(`Xóa ${ids.length} ảnh và toàn bộ nhãn của chúng?`)) return;   // Ctrl+A rồi Delete trong danh sách ảnh
  if (keep && ids.length === 1) {                              // một ảnh cũng hỏi lại: tránh lỡ tay bấm nút xóa / phím Delete
    const n = (trash[0].img.feats || []).filter(f => f.cls !== ZONE_CLS).length;
    if (!confirm(`Xóa ảnh ${trash[0].img.name || ids[0]}${n ? ` cùng ${n} nhãn đã gán` : ''}?\n\nSau khi xóa vẫn bấm "Hoàn tác" được trong 12 giây.`)) return;
  }
  ids.forEach(dropImageLocal);
  await Promise.all(ids.map(id => Promise.all([IDB.del('blob', id), IDB.del('lab', id), IDB.del('blob', preKey(id))])));
  // AirLabel DQNA: bỏ ảnh thì xóa luôn metadata của ảnh đó trong sổ; còn hoàn tác được thì giữ file gốc thêm 13 giây
  let meta = [];
  try { if (typeof DQNA !== 'undefined') { meta = await DQNA.boDong(ids); if (keep) setTimeout(() => DQNA.donGoc(meta), 13000); else await DQNA.donGoc(meta); } } catch (e) { console.warn('Không xóa được metadata của ảnh đã bỏ', e); }
  lastTrash = keep ? {trash, order, meta} : null;
  renderAll();
  try { if (typeof DQNA !== 'undefined') DQNA.veSoInline(); } catch {}
  const name = ids.length === 1 ? `ảnh ${ids[0]}` : `${ids.length} ảnh`;
  if (keep) toastAction(`Đã xóa ${name} và nhãn.`, 'Hoàn tác', undoDelete, 12000);
  else toast(`Đã xóa ${name} và nhãn.`, 'ok');
  if (wasCur && images.size) { const left = order.filter(id => images.has(id)); openImage(order.slice(pos).find(id => images.has(id)) || left[left.length - 1]); }
}
async function undoDelete(){
  const t = lastTrash; lastTrash = null; if (!t) return;
  busy('Đang khôi phục ảnh', 0.3);
  let ok = 0;
  for (const {img, blob} of t.trash) {
    if (images.has(img.id) || !blob) continue;
    if (await IDB.put('blob', img.id, blob) && await persistState(img) !== false) { img.blob = undefined; images.set(img.id, img); ok++; }
  }
  try { if (typeof DQNA !== 'undefined') await DQNA.khoiPhucDong(t.meta); } catch (e) { console.warn('Không khôi phục được metadata', e); }
  sapXepAnh();                                                 // ảnh khôi phục về đúng vị trí theo mã ảnh
  busy(null); renderAll();
  toast(ok === t.trash.length ? `Đã khôi phục ${ok} ảnh.` : `Khôi phục ${ok}/${t.trash.length} ảnh (số còn lại không ghi được vào kho).`, ok === t.trash.length ? 'ok' : 'warn');
  if (!cur && images.size) openImage(t.trash[0].img.id);
}
const deleteImage = id => deleteImages([id]);
const BLOB_KHO = new WeakSet();                         // ảnh có bản trên ổ (đọc lại được), nhả blob khi chuyển ảnh
async function openImage(id){
  const img = images.get(id); if (!img) return;
  if (cur && cur.id === id && overlay && curSan) return;
  const tok = ++openSeq;
  if (cur) { snapshotCur(); await saveCurrent(); }       // chỉ lưu thật khi ảnh hiện tại đã nạp xong (curSan); nạp dở thì bỏ qua, nhãn đã lưu giữ nguyên
  if (tok !== openSeq) return;                           // trong lúc lưu có lệnh mở ảnh khác mới hơn
  curSan = false;
  stopEdit(); setTool('select'); selected.clear(); clearHistory();
  if (typeof SAML !== 'undefined') SAML.crop = SAML.feats = null;       // đặc trưng SAM là của ảnh trước
  if (typeof xoaChipToaDo === 'function') xoaChipToaDo();      // chip tọa độ của nhãn ảnh trước không được nằm lại trên ảnh mới
  group.clearLayers(); feats.clear(); mhFocus = null; capSig = '';
  if (overlay) { map.removeLayer(overlay); URL.revokeObjectURL(overlay._baseUrl || overlay._url); if (overlay._adjUrl) URL.revokeObjectURL(overlay._adjUrl); overlay = null; }
  if (cur && cur !== img && BLOB_KHO.has(cur)) cur.blob = undefined;   // ảnh trước đọc từ ổ: nhả khỏi RAM, mở lại thì đọc lại
  cur = img;
  busy('Đang mở ảnh', 0.3, img.name);
  try {
    if (!img.blob && (img.blob = await IDB.get('blob', id))) BLOB_KHO.add(img);
    if (!img.blob) throw new Error('ảnh gốc không còn trong trình duyệt, hãy thêm lại file');
    if (!curPixels || curPixels.w !== img.w || curPixels.id !== id) { if (curPixels?.ts) curPixels.ts.huy(); curPixels = null; curPixels = await decodeImage(img.blob, img.name, img); }
    curPixels.id = id;
    if (cur !== img || tok !== openSeq) { if (tok === openSeq) busy(null); return; }            // ảnh bị xóa hoặc đã chuyển sang ảnh khác trong lúc đang đọc
    const lon = img.kind === 'tif' && img.w * img.h >= ANH_LON.mp && !!window.TileImg;     // ảnh lớn: vẽ theo ô, không mã hóa PNG cả ảnh
    const url = lon ? null : img.kind === 'tif' ? URL.createObjectURL(await canvasBlob(curPixels.canvas)) : URL.createObjectURL(img.blob);
    if (cur !== img || tok !== openSeq) { if (url) URL.revokeObjectURL(url); if (tok === openSeq) busy(null); return; }
    if (lon) overlay = new TileImg(curPixels.canvas, img.w, img.h, {pane: 'imgPane', opacity: prefs.lyImgOp}, curPixels.ts);
    else {
      overlay = L.imageOverlay(url, [[-img.h, 0], [0, img.w]], {snapIgnore: true, pmIgnore: true, interactive: false, pane: 'imgPane', opacity: prefs.lyImgOp});
      overlay._url = url; overlay._baseUrl = url;          // _baseUrl: ảnh gốc (Leaflet đổi _url khi setUrl)
    }
    if (prefs.lyImg) overlay.addTo(map);
    applyImgAdjust(true);
    if (typeof KenhAnh !== 'undefined') KenhAnh.hien();
    (img.feats || []).forEach(rec => register(rec));
    fitImage();
    curSan = true;                                       // từ đây mới được lưu nhãn từ bản đồ
  } catch (err) {
    toast(`Không mở được ${img.id}: ${err.message || err}. Nhãn đã lưu của ảnh này vẫn giữ nguyên, chưa bị đổi.`, 'bad', 9000);
    if (tok === openSeq) {                               // nạp lỗi: bỏ ảnh đang mở, không để lại trạng thái "đang mở nhưng trống"
      if (overlay) { try { map.removeLayer(overlay); } catch {} overlay = null; }
      group.clearLayers(); feats.clear(); cur = null; curPixels = null; curSan = false;
    }
  }
  if (tok !== openSeq) return;                           // đã có lần mở ảnh khác mới hơn: để lần đó hoàn tất giao diện
  busy(null);
  if (cur) { prefs.last = id; savePrefs(); }
  renderAll(); baoAnNhan();
  clearMasks(); scheduleMask(0);
}
const fitImage = () => { if (cur) map.fitBounds([[-cur.h, 0], [0, cur.w]], {padding: [30, 30]}); };
/* Lọc ảnh ở cột trái: AI gán / Người gán (đang gán, cần sửa) / Đã chốt */
const LOC_ANH = {ai: s => s === 'AI_gan', nguoi: s => s === 'Dang_gan' || s === 'Can_sua', chot: s => s === 'Cho_KD1'};
/* AirLabel DQNA: lọc thêm theo hạng GSD (ô #imgGsd do module DQNA tạo); kết hợp với bộ lọc trạng thái ở trên */
const hopGsd = img => { if (!prefs.imgGsd) return true; try { return DQNA.hangAnh(img) === prefs.imgGsd; } catch { return true; } };
const hopLoc = img => (!LOC_ANH[prefs.imgLoc] || LOC_ANH[prefs.imgLoc](statusShown(img))) && hopGsd(img);
function stepImage(d){
  const ids = [...images.values()].filter(hopLoc).map(i => i.id); if (!ids.length) return;
  const i = cur ? ids.indexOf(cur.id) : -1;
  openImage(ids[(i + d + ids.length) % ids.length]);
}
async function restore(){
  const keys = await IDB.keys('lab');
  for (const k of keys) {
    const st = await IDB.get('lab', k);
    if (st && st.id) images.set(st.id, {...st, status: STATUS_NAME[st.status] ? st.status : 'Dang_gan', blob: null});   // ảnh nhập từ gói có trạng thái lạ: đưa về 'Đang gán'
  }
  sapXepAnh(); const sorted = [...images.values()];
  renderImages();
  if (images.size) {
    const id = images.has(prefs.last) ? prefs.last : sorted[0].id;
    await openImage(id);
    toast(`Đã mở lại ${images.size} ảnh và nhãn từ lần trước.`);
  }
}

/* ============================== Hiển thị ============================== */
const STATUS_NAME = {AI_gan: 'AI gán', Dang_gan: 'Đang gán', Cho_KD1: 'Đã chốt', Can_sua: 'Cần sửa'};
/* Trạng thái để hiện: "AI gán" khi ảnh đang gán mà mọi vùng đều do AI vẽ sẵn và người chưa sửa gì (xem changed() trong 1_core.js). */
function statusShown(img){
  if (img.status !== 'Dang_gan' || img.nguoi_sua !== false) return img.status;
  const list = img === cur ? [...feats.values()] : img.feats || [];
  return list.length && list.every(r => r.src === 'ai') ? 'AI_gan' : 'Dang_gan';
}
function renderHeader(){
  $('#curName').textContent = cur ? cur.id : 'Chưa mở ảnh';
  const st = $('#curStatus');
  st.hidden = !cur;
  if (cur) { const s = statusShown(cur); st.textContent = STATUS_NAME[s] || s; st.className = 'chip ' + (s === 'Cho_KD1' ? 'acc' : s === 'AI_gan' ? 'ai' : ''); }
  $('#emptyMap').hidden = !!cur;
}
function renderImages(){
  const ul = $('#imgList'), dem = {ai: 0, nguoi: 0, chot: 0};
  ul.innerHTML = [...images.values()].map(img => {
    const s = statusShown(img); for (const k in LOC_ANH) if (LOC_ANH[k](s)) dem[k]++;
    if (!hopLoc(img)) return '';
    const on = imgSel.has(img.id);
    return `<li data-id="${esc(img.id)}" class="${img === cur ? 'cur' : ''}${on ? ' sel' : ''}"><input type="checkbox" class="pick" data-pick="${esc(img.id)}" ${on ? 'checked' : ''} aria-label="Chọn ảnh ${esc(img.id)}"><span class="nm" title="${esc(img.name)}">${esc(img.id)}</span>
      <span class="st ${esc(s)}">${esc(STATUS_NAME[s] || s)}</span>
      <button class="del" type="button" data-del="${esc(img.id)}" title="${on && imgSel.size > 1 ? `Xóa ${imgSel.size} ảnh` : 'Xóa ảnh'}" aria-label="Xóa ảnh ${esc(img.id)}">✕</button></li>`;
  }).join('');
  const loc = $('#imgLoc');
  if (loc) { loc.hidden = !images.size; loc.value = prefs.imgLoc || '';
    [...loc.options].forEach(o => { o.textContent = (o.dataset.t ||= o.textContent) + ` (${o.value ? dem[o.value] : images.size})`; }); }
  try { DQNA.capNhatLocGsd(); } catch {}
  const fin = [...images.values()].filter(i => i.status === 'Cho_KD1').length;
  $('#imgStats').textContent = `${images.size} ảnh · ${fin} đã chốt`;
  ul.classList.toggle('picking', imgSel.size > 0);
  $('#imgSelBar').hidden = !images.size;
  $('#imgSelN').textContent = imgSel.size ? `Đã chọn ${imgSel.size}` : 'Chọn tất cả';
  $('#imgSelAll').checked = images.size > 0 && imgSel.size === images.size;
  $('#imgSelAll').indeterminate = imgSel.size > 0 && imgSel.size < images.size;
  $('#btnSelDel').hidden = !imgSel.size; $('#btnSelNone').hidden = !imgSel.size;
  $('#btnSelDel').textContent = `Xóa ${imgSel.size} ảnh`;
}
function classCounts(){
  const m = new Map(); feats.forEach(r => m.set(r.cls, (m.get(r.cls) || 0) + 1)); return m;
}
function renderClasses(){
  const q = ($('#clsFilter').value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const counts = classCounts(), theoTang = true;                                  // một danh sách theo số lớp từ trên xuống; thứ tự vẽ vẫn theo tầng
  const groups = {ds: [...cfg.classes].sort((a, b) => a.num - b.num)};
  const rev = cur ? new Set(cur.reviewed) : new Set();
  let done = 0;
  cfg.classes.forEach(c => { if (counts.get(c.num) || rev.has(c.num)) done++; });
  $('#revCount').textContent = `${done}/${cfg.classes.length}`;
  $('#revMeter').style.width = (cfg.classes.length ? done / cfg.classes.length * 100 : 0) + '%';
  const gh = $('#clsGroupHint'); if (gh) gh.textContent = '';
  const GN = {A: 'Nhóm A · đối tượng phổ biến (mức thường gặp)', B: 'Nhóm B · đối tượng có thể xuất hiện (mức thường gặp)', C: 'Nhóm C · đối tượng đặc thù (mức thường gặp)', 'Đặc biệt': 'Lớp đặc biệt · 27 Ignore (vùng bỏ qua)',
    t1: `Tầng 1 · ${TIER_NAME[1]} · vẽ ${TIER_ORD[1]} (dưới cùng)`, t2: `Tầng 2 · ${TIER_NAME[2]} · vẽ ${TIER_ORD[2]}`, t3: `Tầng 3 · ${TIER_NAME[3]} · vẽ ${TIER_ORD[3]}`,
    t4: `Tầng 4 · ${TIER_NAME[4]} · vẽ ${TIER_ORD[4]} (trên cùng)`, t9: 'Lớp đặc biệt · luôn nằm trên cùng khi tạo mask'};
  const nz = [...feats.values()].filter(r => r.cls === ZONE_CLS).length, zAn = hiddenCls.has(ZONE_CLS), zKhoa = zoneKhoa();
  const zoneHTML = cfg.zone && (!q || 'ranh gioi san bay sanbay'.includes(q)) ? `<div class="cls-grp">Tầng riêng · Ranh giới sân bay · dưới cùng, không vào mask lớp</div>
    <div class="cls cls-zone" data-zonerow title="${nz ? 'Bấm để phóng tới ranh giới' : 'Chưa có ranh giới: bấm để vẽ (S)'}">
      <span class="n">S</span><span class="swatch" style="--c:#f97316;cursor:default"></span>
      <span class="nm">Ranh giới sân bay <span class="tag">SanBay</span></span><span class="ord"></span><span class="cnt">${nz || ''}</span>
      <button class="eye" type="button" data-zlock aria-pressed="${zKhoa}" title="${zKhoa ? 'Mở khóa' : 'Khóa'}" aria-label="Khóa ranh giới sân bay">${zKhoa ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>' : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.6"/></svg>'}</button>
      <button class="eye" type="button" data-zeye aria-pressed="${!zAn}" title="Ẩn/hiện ranh giới sân bay" aria-label="Ẩn hoặc hiện ranh giới sân bay">◉</button><span></span></div>` : '';
  $('#clsList').innerHTML = zoneHTML + (Object.entries(groups).map(([g, list]) => {
    const rows = list.filter(c => !q || (c.name + ' ' + c.code).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q)).map(c => {
      const n = counts.get(c.num) || 0, idx = cfg.classes.indexOf(c);
      return `<div class="cls ${c.num === activeCls ? 'act' : ''}" data-cls="${c.num}" title="${esc(c.code)} · ${NHOM_TEN[c.group] ? 'nhóm ' + NHOM_TEN[c.group] + ' · ' : ''}${c.geom === 'bbox' ? 'khung xoay' : 'polygon'} · bằng chứng: ${EV_NAME[c.ev]}">
        <span class="n">${idx < 10 ? `<span class="kb">${(idx + 1) % 10}</span> ` : ''}${c.num}</span><label class="swatch ${stdColor(c) && stdColor(c) !== c.color.toLowerCase() ? 'khac' : ''}" style="--c:${c.color}" title="Bấm để đổi màu${stdColor(c) && stdColor(c) !== c.color.toLowerCase() ? ` (khác màu chuẩn ${stdColor(c)})` : ''}"><input type="color" value="${c.color}" data-color="${c.num}" aria-label="Màu lớp ${esc(c.name)}"></label>
        <span class="nm">${esc(c.name)} ${c.geom === 'bbox' ? '<span class="tag box">bbox</span>' : ''} ${c.ev === 'bat_buoc' ? '<span class="tag ev">XM</span>' : ''}</span>
        <span class="ord" title="Thứ tự vẽ (draw_order): số lớn hơn đè lên số nhỏ cùng tầng">${c.ord != null && theoTang ? c.ord : ''}</span><span class="cnt">${n || ''}</span>
        <button class="eye" type="button" data-editcls="${c.num}" title="Sửa hoặc xóa lớp" aria-label="Sửa lớp ${esc(c.name)}">✎</button>
        <button class="eye" type="button" data-eye="${c.num}" aria-pressed="${!hiddenCls.has(c.num)}" title="Ẩn/hiện lớp" aria-label="Ẩn hoặc hiện ${esc(c.name)}">◉</button>
        <input type="checkbox" data-rev="${c.num}" ${n || rev.has(c.num) ? 'checked' : ''} ${n ? 'disabled' : ''} ${cur ? '' : 'disabled'} title="Đã rà lớp này" aria-label="Đã rà ${esc(c.name)}"></div>`;
    }).join('');
    return rows;
  }).join('') || (zoneHTML ? '' : '<p class="hint">Không có lớp nào khớp.</p>'));
}
/* Mục "Ảnh này": hệ tọa độ và thông số đọc từ file (hoặc từ lần định vị tay). */
function thongSoAnhHTML(img){
  const geo = img.geo, t = geoThongSo(geo, img.w, img.h);
  if (!t) return `<dt>Hệ tọa độ</dt><dd>không có</dd>`;
  const nguon = geo.src === 'georef' ? `định vị tay (${geo.gcp.length} điểm, ±${nf1.format(geo.rmse_m)} m)` : 'theo file';
  const def = t.epsg ? crsDef(t.epsg) : null, tuy = t.epsg && !laMaEpsg(t.epsg);
  const he = !t.epsg ? nguon : tuy ? `${esc(def?.name || 'Tự định nghĩa')} · ${nguon}`
    : `EPSG:${t.epsg}${t.ten ? ' · ' + esc(t.ten) : ''} · ${nguon}`;
  const canh = !t.epsg ? 'Thiếu hệ tọa độ' : !def?.wkt && !t.ho_tro ? `Chưa hỗ trợ EPSG:${t.epsg}`
    : !heDoiDuoc(t.epsg) ? 'Không đổi hệ được' : def?.sai_so_m ? `Lệch bản đồ nền ~${def.sai_so_m} m` : '';
  const dv = t.geog ? '°' : ' m';
  const co = t.geog ? `${soVN(t.sx, 7)}° × ${soVN(t.sy, 7)}° ≈ ${mPxVN(t.mx)} × ${mPxVN(t.my)} m/pixel`
    : `${mPxVN(t.mx)} × ${mPxVN(t.my)} m/pixel`;
  const goc = t.goc.map(v => soVN(v, t.geog ? 6 : 2));
  return `<dt>Hệ tọa độ</dt><dd>${he}${canh ? `<br><span class="chip warn">${canh}</span>` : ''}</dd>
        <dt>Độ phân giải</dt><dd>${co}</dd>
        <dt>Phạm vi</dt><dd>${doDaiVN(t.rongM)} × ${doDaiVN(t.caoM)}</dd>
        <dt>Góc trên trái</dt><dd class="mono">${t.geog ? `${goc[0]}${dv} · ${goc[1]}${dv}` : `X ${goc[0]} · Y ${goc[1]}`}</dd>
        ${t.xoay ? `<dt>Xoay</dt><dd>${soVN(t.xoay, 1)}°</dd>` : ''}
        ${t.ll ? `<dt>Tâm ảnh</dt><dd class="mono">${soVN(Math.abs(t.ll[1]), 5)}° ${t.ll[1] >= 0 ? 'B' : 'N'}, ${soVN(Math.abs(t.ll[0]), 5)}° ${t.ll[0] >= 0 ? 'Đ' : 'T'}${coordGia(img) ? ' <span class="chip warn">giả</span>' : ''}</dd>` : ''}`;
}
function renderObj(){
  const el = $('#pObj'), ids = [...selected];
  const is = $('#imgInfoSec'); if (is) is.hidden = !!(cur && ids.length);
  const duoi = $('#pTrangThai'); if (duoi) duoi.innerHTML = '';
  if (!cur) { el.innerHTML = ''; return; }
  const clsOpts = sel => (cfg.zone ? `<option value="${ZONE_CLS}" ${sel === ZONE_CLS ? 'selected' : ''}>Ranh giới sân bay</option>` : '') + cfg.classes.map(c => `<option value="${c.num}" ${c.num === sel ? 'selected' : ''}>${c.num} · ${esc(c.name)}</option>`).join('');
  const khungOpts = sel => cfg.classes.filter(c => c.geom === 'bbox').map(c => `<option value="${c.num}" ${c.num === sel ? 'selected' : ''}>${c.num} · ${esc(c.name)}</option>`).join('');
  if (!ids.length) {
    const c = clsByNum(activeCls), counts = classCounts();
    el.innerHTML = `<div class="sec">
      <select id="objActive" aria-label="Lớp đang vẽ">${clsOpts(activeCls)}</select>
      ${c?.ev === 'bat_buoc' ? '<p class="hint"><span class="req">Bắt buộc XACMINH</span></p>' : ''}</div>`;
    if (duoi) duoi.innerHTML = `<div class="sec">
      <dl class="kv"><dt>Trạng thái</dt><dd>${esc(STATUS_NAME[statusShown(cur)] || cur.status)}</dd>
        <dt>Đối tượng</dt><dd>${[...feats.values()].filter(r => r.cls !== ZONE_CLS).length}</dd>
        <dt>Chưa gán lớp</dt><dd>${counts.get(0) || 0}</dd>
        <dt>Phút gán</dt><dd>${nf1.format(cur.minutes)}</dd></dl></div>`;
    return;
  }
  if (ids.length > 1) {
    el.innerHTML = `<div class="sec"><h3>Đang chọn ${ids.length} vùng</h3>
      <label class="f"><span>Gán lớp cho tất cả</span><select id="objCls">${'<option value="">— giữ nguyên —</option>' + (ids.every(i => isBox(feats.get(i))) ? khungOpts(null) : clsOpts(null))}</select></label>
      <div class="row"><button class="btn pri" type="button" data-do="merge">Gộp <kbd>J</kbd></button><button class="btn" type="button" data-do="split">Tách <kbd>T</kbd></button><button class="btn" type="button" data-do="sach" >Dọn nét thừa</button><button class="btn danger" type="button" data-do="del">Xóa <kbd>Del</kbd></button></div></div>`;
    return;
  }
  const r = feats.get(ids[0]); if (!r) return;
  const s = serialize(r), area = geomArea(s.geom), polys = polysOf(s.geom);
  const holes = polys.reduce((a, p) => a + p.length - 1, 0), parts = polys.length;
  if (r.cls === ZONE_CLS) {
    el.innerHTML = `<div class="sec"><h3>Ranh giới sân bay #${r.fid}</h3><dl class="kv"><dt>Diện tích</dt><dd>${nf0.format(area)} px²</dd><dt>Số nút</dt><dd>${nodeCount(r)}</dd></dl>
      ${toaDoNhanHTML(r)}
      <label class="f"><span>Loại nhãn</span><select id="objCls">${clsOpts(ZONE_CLS)}</select></label>
      <div class="row"><button class="btn" type="button" data-do="zoom">Phóng tới</button><button class="btn pri" type="button" data-do="khoazone">Khóa ranh giới</button><button class="btn danger" type="button" data-do="del">Xóa</button></div></div>`;
    return;
  }
  const c = clsByNum(r.cls), ratio = c?.geom === 'bbox' ? bboxRatio(s.geom) : null;
  const zp = zonePolysOf([...feats.values()].filter(x => x.cls === ZONE_CLS).map(serialize));
  const z = zoneFor(cur, s.geom, zp);
  el.innerHTML = `<div class="sec"><div class="row"><h3 class="grow">Vùng #${r.fid}</h3>${r.src !== 'tay' ? `<span class="chip warn">${r.src === 'ai' ? 'AI vẽ sẵn' : 'SAM'}</span>` : ''}</div>
    <label class="f"><span>Lớp</span><select id="objCls">${c ? '' : '<option value="0" selected>— chưa gán —</option>'}${isBox(r) ? khungOpts(r.cls) : clsOpts(r.cls)}</select></label>
    ${c ? classCardHTML(c, {small: true}) : ''}
    <label class="f"><span>XACMINH ${c?.ev === 'bat_buoc' ? '<span class="req">bắt buộc</span>' : ''}</span>
      <textarea id="objXm" >${esc(r.xacminh)}</textarea></label>
    <label class="f"><span>${r.cls === cfg.ignore ? 'Lý do (LY_DO)' : 'Ghi chú'}</span><input type="text" id="objNote" value="${esc(r.note)}" ></label>
    <dl class="kv"><dt>Diện tích</dt><dd>${nf0.format(area)} px² (≈ ${nf1.format(area * m2px(cur))} m²)${c && c.min && area < minPxOf(c, cur) ? ` <span class="req">nhỏ hơn tối thiểu ${c.min} m²</span>` : ''}</dd>
      <dt>Số nút</dt><dd>${nodeCount(r)}${holes ? ` · ${holes} lỗ` : ''}${parts > 1 ? ` · ${parts} phần rời` : ''}</dd>
      ${ratio != null ? `<dt>Tỷ lệ khung</dt><dd>${nf1.format(ratio * 100)}% ${ratio < 0.85 ? '<span class="req">&lt; 85%</span>' : '✓'}</dd>` : ''}
      ${cfg.zone ? `<dt>ZONE</dt><dd>${z || '—'}</dd>` : ''}</dl>
    ${toaDoNhanHTML(r)}
    <div class="row"><button class="btn" type="button" data-do="zoom">Phóng tới</button><button class="btn" type="button" data-do="nodes">${prefs.nodes ? 'Ẩn nút' : 'Hiện nút'} <kbd>E</kbd></button><button class="btn danger" type="button" data-do="del">Xóa <kbd>Del</kbd></button></div>
    <div class="row"><button class="btn" type="button" data-do="hole">Khoét lỗ <kbd>K</kbd></button>${holes ? `<button class="btn" type="button" data-do="fill">Lấp ${holes} lỗ <kbd>H</kbd></button>` : ''}${parts > 1 ? `<button class="btn pri" type="button" data-do="split">Tách ${parts} phần <kbd>T</kbd></button>` : ''}${!isBox(r) && coNetThua(s.geom) ? '<button class="btn pri" type="button" data-do="sach" >Dọn nét thừa</button>' : ''}
      ${c?.geom === 'bbox' ? '<button class="btn" type="button" data-do="rbox">Ép khung xoay</button>' : ''}</div></div>`;
}
function renderMode(){
  let t = TOOL_TEXT[tool] || '';
  if (!cur) t = 'Thêm ảnh để bắt đầu';
  else if (tool === 'select' && editingId != null) t = 'Sửa nút';
  const c = clsByNum(activeCls);
  $('#modeText').innerHTML = esc(t) + (cur && ['poly', 'rect', 'rbox', 'sam'].includes(tool) && c ? ` · lớp <b>${esc(c.name)}</b>` : '');
  $$('#tools [data-tool]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  const zl = $('#tools [data-act="zonelock"]'); if (zl) { zl.hidden = !cfg.zone; zl.setAttribute('data-khoa', String(zoneKhoa())); }
}
function renderQCBadge(){
  const b = $('#qcBadge'), q = cur?.qc;
  b.hidden = !q || q.cu || !q.errors.length;
  if (q) b.textContent = q.errors.length;
}
function renderQC(){
  $('#zoneSec').hidden = !cfg.zone;
  $$('#zoneSeg button').forEach(b => b.setAttribute('aria-pressed', String(!!cur && cur.zone === b.dataset.zone)));
  const nz = [...feats.values()].filter(r => r.cls === ZONE_CLS).length;
  $('#zoneInfo').textContent = cur ? (nz ? `${nz} polygon ranh giới` : 'chưa vẽ ranh giới') : '';
  const ra = $('#revAll'); if (ra) { const cn = classCounts(), rv = cur ? new Set(cur.reviewed) : new Set(); ra.disabled = !cur; ra.checked = !!cur && cfg.classes.length > 0 && cfg.classes.every(c => cn.get(c.num) || rv.has(c.num)); }
  const kv = $('#qcKv');
  if (!cur) { kv.innerHTML = '<dt>Ảnh</dt><dd>chưa mở</dd>'; $('#qcList').innerHTML = ''; return; }
  const q = cur.qc;
  kv.innerHTML = `<dt>Trạng thái</dt><dd>${esc(STATUS_NAME[statusShown(cur)] || cur.status)}</dd><dt>Kiểm lần cuối</dt><dd>${q ? new Date(q.at).toLocaleTimeString('vi-VN') + (q.cu ? ' (đã sửa sau đó)' : '') : 'chưa kiểm'}</dd>
    ${q ? `<dt>Kết quả</dt><dd>${q.errors.length} lỗi · ${q.warnings.length} cảnh báo</dd>` : ''}`;
  $('#qcList').innerHTML = q ? [...q.errors.map(e => ['err', 'LỖI', e]), ...q.warnings.map(e => ['wrn', 'CẢNH BÁO', e])]
    .map(([k, lv, e]) => `<li class="${k}" ${e.fid ? `data-fid="${e.fid}"` : ''}><span class="lv">${lv}</span><span>${esc(e.m)}</span></li>`).join('')
    || '<li class="hint">Không có lỗi hay cảnh báo nào.</li>' : '';
  renderQCBadge();
}
/* ===== Tab Model: thông tin ảnh (vị trí trên bản đồ thế giới) =====
   Bản đồ thế giới cố định 4 ô mức 1 (không phụ thuộc ảnh nên không lộ vị trí ảnh ra máy chủ bản đồ); chấm ghim đặt bằng tọa độ tâm ảnh. */
/* ===== Tra cứu vị trí ngoại tuyến: quốc gia (đa giác Natural Earth 1:50m) và sân bay (OurAirports) gần tâm ảnh =====
   Dữ liệu nằm trong app (vendor/dia_ly), nạp một lần khi cần; tâm ảnh không bao giờ rời khỏi máy. */
let diaLy = null, diaLyP = null;
function napDiaLy(){
  if (!diaLyP) diaLyP = Promise.all(['san_bay', 'quoc_gia'].map(n => fetch(`/vendor/dia_ly/${n}.json`).then(r => r.ok ? r.json() : null)))
    .then(([a, q]) => { diaLy = a && q ? {ap: a.ds, qg: q.ds, ten: q.ten_qg} : false; renderModelInfo(); }).catch(() => { diaLy = false; });
  return diaLyP;
}
const kmGiua = (la1, lo1, la2, lo2) => { const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(a))); };
function trongVong(x, y, r){ let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function quocGiaTai(lon, lat){
  for (const q of diaLy.qg) for (const p of q.p) if (trongVong(lon, lat, p[0]) && !p.slice(1).some(h => trongVong(lon, lat, h))) return q;
  return null;
}
/* Tọa độ giả theo quy ước của nhóm: UTM 48N, ảnh đúng 1000 m × 1000 m (xem Quy trình V2). Không cho biết vị trí thật của ảnh. */
function coordGia(img){
  const t = img?.geo && geoThongSo(img.geo, img.w, img.h);
  return !!t && +t.epsg === 32648 && Math.abs(t.rongM - 1000) < 1 && Math.abs(t.caoM - 1000) < 1;
}
const boDau = x => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/* Tìm sân bay theo tên, mã ICAO/IATA hoặc thành phố; xếp mã khớp đúng trước, rồi tên bắt đầu bằng từ khóa, rồi tên có chứa */
function timSanBay(q){
  q = boDau(q).trim(); if (q.length < 2 || !diaLy) return [];
  if (!diaLy.tim) diaLy.tim = diaLy.ap.map(a => [boDau(a[2]), boDau(a[3]), boDau(a[7]), boDau(a[5])]);
  const kq = [];
  diaLy.ap.forEach((a, i) => {
    const [ten, ma, iata, tp] = diaLy.tim[i];
    const d = ma === q || iata === q ? 0 : ten.startsWith(q) ? 1 : ten.includes(' ' + q) ? 2 : ten.includes(q) ? 3 : tp.startsWith(q) ? 4 : 99;
    if (d < 99) kq.push([d * 10 - a[6], a]);
  });
  return kq.sort((x, y) => x[0] - y[0]).slice(0, 8).map(x => x[1]);
}
/* Vị trí do người gán chọn: {qg, sb, cap} */
function diaLyViTri(vt){
  const q = quocGiaTai(vt.lon, vt.lat) || diaLy.qg.find(x => x.iso === vt.qg) || null;
  const qg = q ? `${esc(q.vi)} (${esc(q.iso)})` : esc(vt.qg || '');
  const sb = `<b>${esc(vt.ten)}${vt.ma ? ` (${esc(vt.ma)})` : ''}</b>${vt.tp || vt.vung ? `<br>${esc([vt.tp, vt.vung].filter(Boolean).join(', '))}` : ''}<br><span class="muted">do bạn chọn</span>`;
  return {qg, sb, cap: `${vt.ten} · ${q ? q.vi : vt.qg || ''}`};
}
/* {qg: tên quốc gia, sb: HTML sân bay, cap: dòng ngắn ghi trên bản đồ}; null khi chưa có dữ liệu */
function diaLyDong(ll, t){
  if (diaLy === null) { napDiaLy(); return {qg: 'đang tra cứu…'}; }
  if (!diaLy) return null;
  const [lon, lat] = ll, rKm = t ? Math.hypot(t.rongM, t.caoM) / 2000 : 0;
  const gan = diaLy.ap.map(a => [kmGiua(lat, lon, a[0], a[1]), a]).filter(x => x[0] <= 150).sort((p, q) => p[0] - q[0]);
  const trong = gan.filter(x => x[0] <= rKm + 2);                                   // sân bay nằm trong hoặc sát khung ảnh
  const chinh = (trong.length ? trong : gan.slice(0, 1))[0];
  let q = quocGiaTai(lon, lat); const isoQ = q?.iso || chinh?.[1][4];
  if (!q && isoQ) q = diaLy.qg.find(x => x.iso === isoQ) || null;                  // tâm ảnh ngoài biển/sát bờ: lấy theo sân bay gần nhất
  const qg = q ? `${esc(q.vi)} (${esc(q.iso)})` : isoQ ? esc(diaLy.ten[isoQ] || isoQ) : 'ngoài lãnh thổ các nước (biển)';
  const ten = a => `${esc(a[2])}${a[3] ? ` (${esc(a[3])})` : ''}`;
  let sb;
  if (chinh && chinh[0] <= rKm + 2) {
    sb = `<b>${ten(chinh[1])}</b>${chinh[1][5] ? `<br>${esc(chinh[1][5])}` : ''}<br><span class="muted">${chinh[0] <= rKm ? 'trong khung ảnh' : 'sát khung ảnh'} · cách tâm ${nf1.format(chinh[0])} km</span>`;
    const khac = trong.slice(1, 3); if (khac.length) sb += `<br><span class="muted">cũng gần: ${khac.map(x => `${ten(x[1])} ${nf1.format(x[0])} km`).join('; ')}</span>`;
  } else if (chinh) sb = `<span class="muted">gần nhất: ${ten(chinh[1])}, ${nf1.format(chinh[0])} km</span>`;
  else sb = '<span class="muted">không có trong 150 km</span>';
  const cap = chinh && chinh[0] <= rKm + 2 ? `${chinh[1][2]} · ${q ? q.vi : isoQ || ''}` : (q ? q.vi : '');
  return {qg, sb, cap};
}
/* Ô chọn sân bay thật: chỉ hiện khi ảnh có tọa độ giả hoặc đã có vị trí do người gán chọn; nằm ngoài #imgInfo để không bị vẽ lại khi đang gõ */
function vtBox(gia, vt){
  const b = $('#vtBox'); if (!b) return;
  b.hidden = !(cur && (gia || vt));
  $('#vtXoa').hidden = !vt;
  $('#vtTim').placeholder = vt ? 'Đổi sân bay…' : 'Tìm sân bay';
  if (!cur || b.hidden) { $('#vtKq').innerHTML = ''; $('#vtTim').value = ''; }
}
function vtGoiY(){
  const q = $('#vtTim').value, ul = $('#vtKq');
  if (diaLy === null) napDiaLy();
  const ds = timSanBay(q);
  ul.innerHTML = ds.length ? ds.map((a, i) => `<li data-i="${i}" tabindex="0"><b>${esc(a[2])}</b>${a[3] ? ` <span class="mono">${esc(a[3])}</span>` : ''}<br><span class="muted">${esc([a[5], a[8], a[4]].filter(Boolean).join(', '))}</span></li>`).join('')
    : (q.trim().length >= 2 ? '<li class="vt-khong">Không thấy sân bay nào khớp</li>' : '');
  ul._ds = ds;
}
function vtChon(i){
  const a = $('#vtKq')._ds?.[i]; if (!a || !cur) return;
  cur.viTri = {lat: a[0], lon: a[1], ten: a[2], ma: a[3], qg: a[4], tp: a[5], vung: a[8], nguon: 'nhap_tay'};
  persistState(cur); $('#vtTim').value = ''; $('#vtKq').innerHTML = ''; renderModelInfo();
  toast(`Đã ghi vị trí ảnh ${cur.id}: ${a[2]}.`, 'ok');
}
$('#vtTim')?.addEventListener('input', vtGoiY);
$('#vtKq')?.addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) vtChon(+li.dataset.i); });
$('#vtKq')?.addEventListener('keydown', e => { if (e.key === 'Enter') { const li = e.target.closest('li[data-i]'); if (li) vtChon(+li.dataset.i); } });
$('#vtXoa')?.addEventListener('click', () => { if (cur) { cur.viTri = null; persistState(cur); renderModelInfo(); } });
function renderModelInfo(){
  const el = $('#imgInfo'); if (!el) return;
  $('#btnGeoref') && ($('#btnGeoref').hidden = !cur);
  if (!cur) { el.innerHTML = '<p class="hint">Chưa mở ảnh</p>'; return; }
  const t = cur.geo && geoThongSo(cur.geo, cur.w, cur.h), gia = coordGia(cur), vt = cur.viTri || null;
  let ll = t && t.ll;
  if (gia) ll = null;                                                       // tọa độ giả: không dùng làm vị trí
  if (vt) ll = [vt.lon, vt.lat];
  vtBox(gia, vt);
  const bm = BASEMAPS[prefs.basemap && BASEMAPS[prefs.basemap]?.url ? prefs.basemap : 'esri'];
  let ban = '';
  if (ll && isFinite(ll[0]) && isFinite(ll[1])) {
    const lon = ll[0], lat = Math.max(-85, Math.min(85, ll[1])), x = (lon + 180) / 360;
    const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI);
    const off = Math.max(0, Math.min(0.38, y - 0.31));                     // cắt dải giữa của bản đồ vuông, dịch sao cho ghim luôn nằm trong
    const tiles = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([tx, ty]) => bm?.url ? `<img alt="" src="${esc(bm.url.replace('{z}', 1).replace('{x}', tx).replace('{y}', ty))}" onerror="this.style.visibility='hidden'">` : '<i></i>').join('');
    ban = `<div class="wm" role="img" aria-label="Vị trí ảnh trên bản đồ thế giới"><div class="wm-in" style="transform:translateY(-${(off * 100).toFixed(2)}%)">${tiles}
      <span class="wm-pin" style="left:${(x * 100).toFixed(2)}%;top:${(y * 100).toFixed(2)}%"></span></div></div>`;
  }
  const dl = !ll ? null : vt ? (diaLy ? diaLyViTri(vt) : diaLy === null ? (napDiaLy(), {qg: 'đang tra cứu…'}) : {qg: '', sb: `<b>${esc(vt.ten)}</b>`}) : diaLyDong(ll, t);
  if (dl?.cap) ban = ban.replace('</div></div>', `</div><span class="wm-cap">${esc(dl.cap)}</span></div>`);
  const fmt = (v, p, n) => `${soVN(Math.abs(v), 4)}° ${v >= 0 ? p : n}`;
  const utm = ll ? utmFor(ll[0], ll[1]) : null;
  const dong = [
    ['Mã ảnh', `<span class="mono">${esc(cur.id)}</span>`],
    ll ? ['Vị trí', `<span class="mono">${[fmt(ll[1], 'B', 'N'), fmt(ll[0], 'Đ', 'T')].map(x => x + (typeof DQNA !== 'undefined' && DQNA.laToaDoGia(cur.id) ? ' (giả)' : '')).join(', ')}</span>`] : gia ? ['Vị trí', '<span class="chip warn">Tọa độ giả</span>'] : null,
    dl?.qg ? ['Quốc gia', dl.qg] : null,
    dl?.sb ? ['Sân bay', dl.sb] : null,
    utm && !gia ? ['Múi UTM', `${utm % 100}${utm < 32700 ? 'N' : 'S'} (EPSG:${utm})`] : null,
    ['Kích thước', `${cur.w} × ${cur.h} px`],
    cur.prelabel ? ['AI vẽ sẵn', esc(cur.prelabel.model || '')] : null,
  ].filter(Boolean);
  let hoSo = ''; try { if (typeof DQNA !== 'undefined') hoSo = DQNA.thongTinAnh(cur.id); } catch {}
  // AirLabel DQNA: ảnh có hồ sơ thì khối này chỉ giữ phần hồ sơ không có (mã ảnh, kích thước, kênh, hệ tọa độ, phạm vi), khỏi lặp
  const hien = hoSo ? dong.filter(([k]) => !['Vị trí', 'Quốc gia', 'Sân bay', 'Múi UTM'].includes(k)) : dong;
  let so = thongSoAnhHTML(cur);
  if (hoSo) so = t ? so.replace(/<dt>(Độ phân giải|Tâm ảnh)<\/dt><dd[^>]*>[\s\S]*?<\/dd>/g, '') : '';
  el.innerHTML = ban + `<dl class="kv">${hien.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}${so}</dl>` + hoSo;   // AirLabel DQNA: hồ sơ dữ liệu (có sẵn / chưa có)
}
function renderModel(){
  renderModelInfo();
  $('#tools [data-tool="sam"]').hidden = !samLocalOk();
}
function renderSettings(){
  $('#presetSel').value = cfg.preset;
  $('#optZone').checked = !!cfg.zone;
  $('#optNodes').checked = !!prefs.nodes; $('#optSnap').value = String(prefs.snap);
  $('#optFill').value = prefs.fill; $('#optFillVal').textContent = Math.round(prefs.fill * 100) + '%';
  $('#optTheme').value = prefs.theme; $('#optAnim').checked = !!prefs.anim;
  $('#clsTbl').innerHTML = cfg.classes.map(c => `<tr><td><i class="dot" style="--c:${c.color}"></i></td><td class="mono">${c.num}</td><td>${esc(c.code)}</td>
    <td><button class="btn ghost" type="button" data-edit="${c.num}">Sửa</button><button class="btn ghost danger" type="button" data-delcls="${c.num}">Xóa</button></td></tr>`).join('');
}
function renderAll(){ renderAics(); scheduleNames(); renderHeader(); renderImages(); renderClasses(); renderObj(); renderMode(); renderQC(); renderModel(); renderSettings(); renderLayers(); updateUndoButtons(); renderSaveChip(); updateCursorMode(); renderList(); }
function applyTheme(){
  const r = document.documentElement;
  if (prefs.theme === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', prefs.theme);
  document.body.classList.toggle('anim', !!prefs.anim);
}

/* ============================== Kiểm tra QC (không còn bước chốt ảnh: xuất tự kiểm tra từng ảnh) ============================== */
function doQC(){
  if (!cur) return null;
  snapshotCur();
  cur.qc = runQC(cur, cur.feats);
  renderQC(); persistState(cur);
  return cur.qc;
}
/* ============================== Lớp: thêm, sửa, đổi bộ lớp ============================== */
let editingCls = null;
/* Màu chuẩn của lớp theo bộ lớp gốc (V2: đúng màu ô STT trong Hướng dẫn nhanh cho người gán nhãn). */
function stdColor(c){
  const p = PRESETS[cfg.preset === 'custom' ? cfg.base : cfg.preset]; if (!p) return null;
  const k = p.classes.find(x => x.num === c.num && x.code === c.code);
  return k ? k.color.toLowerCase() : null;
}
function setClsColor(num, color, save){
  const c = clsByNum(num); if (!c) return;
  c.color = color;
  restyleAll();
  if (save) { saveCfg(); renderClasses(); renderList(); scheduleMask(); }
}
function restoreStdColors(){
  let n = 0;
  cfg.classes.forEach(c => { const s = stdColor(c); if (s && s !== c.color.toLowerCase()) { c.color = s; n++; } });
  saveCfg(); restyleAll(); renderAll(); scheduleMask();
  toast(n ? `Đã đưa ${n} lớp về màu chuẩn.` : 'Mọi lớp đang đúng màu chuẩn.', 'ok');
}
function openClsDialog(num){
  editingCls = num ?? null;
  const c = num != null ? clsByNum(num) : null;
  $('#dlgClsT').textContent = c ? `Sửa lớp ${c.code}` : 'Thêm lớp mới';
  $('#cSubmit').textContent = c ? 'Lưu lớp' : 'Thêm lớp';
  $('#cName').value = c?.name || ''; $('#cCode').value = c?.code || '';
  $('#cNum').value = c?.num ?? (Math.max(0, ...cfg.classes.map(k => k.num)) + 1);
  $('#cColor').value = c?.color || '#0d9488'; $('#cGeom').value = laPhuongTien(c?.code) ? 'bbox' : 'polygon'; $('#cEv').value = c?.ev || 'khong';
  $('#cTier').value = String(c?.tier && c.tier !== 9 ? c.tier : 2); $('#cMin').value = c?.min ?? 20; $('#cAir').checked = !!c?.air;
  $('#cErr').textContent = '';
  $('#cDelete').hidden = !c; $('#cStd').textContent = c && stdColor(c) ? `Màu chuẩn: ${stdColor(c)}` : '';
  $('#dlgCls').showModal(); $('#cName').focus();
}
const hinhTheoMa = () => { $('#cGeom').value = laPhuongTien($('#cCode').value.trim()) ? 'bbox' : 'polygon'; };
$('#cCode').addEventListener('input', hinhTheoMa);
$('#cName').addEventListener('input', () => {
  if (editingCls != null) return;
  const s = $('#cName').value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
  $('#cCode').value = s.split(/[^A-Za-z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join('').replace(/^\d+/, '');
  hinhTheoMa();
});
$('#formCls').addEventListener('submit', e => {
  e.preventDefault();
  const num = +$('#cNum').value, code = $('#cCode').value.trim(), name = $('#cName').value.trim();
  const clash = cfg.classes.find(c => c.num !== editingCls && (c.num === num || c.code.toLowerCase() === code.toLowerCase()));
  if (!name || !/^[A-Za-z][A-Za-z0-9_]*$/.test(code)) { $('#cErr').textContent = 'Cần tên hiển thị và mã lớp không dấu, bắt đầu bằng chữ cái.'; return; }
  if (!(num >= 1 && num <= 254)) { $('#cErr').textContent = 'Số lớp phải từ 1 đến 254.'; return; }
  if (clash) { $('#cErr').textContent = `Trùng với lớp ${clash.num} ${clash.code}.`; return; }
  if (['VungNen', 'SanBay', 'BOX'].includes(code) || num === cfg.nen) { $('#cErr').textContent = 'Mã hoặc số này dành cho lớp tự tính (vùng nền, ranh giới, khung ảnh).'; return; }
  const old = editingCls != null ? clsByNum(editingCls) : null;
  const c = {num, code, name, group: old?.group || 'B', geom: 'polygon', ev: $('#cEv').value, tier: old?.tier === 9 ? 9 : +$('#cTier').value,
    color: $('#cColor').value, air: $('#cAir').checked, min: +$('#cMin').value || 0};
  chuanHinh(c);
  if (old?.geom === 'bbox' && c.geom !== 'bbox') { $('#cErr').textContent = 'Lớp khung không đổi thành vùng được: mã lớp phải vẫn bắt đầu bằng MayBay, TrucThang, UAV hoặc Xe.'; return; }
  if (old) {
    if (old.tier !== c.tier) delete old.ord;                       // đổi tầng: thứ tự vẽ chuẩn không còn đúng
    Object.assign(old, c);
    if (old.num !== editingCls) feats.forEach(r => { if (r.cls === editingCls) r.cls = old.num; });
  } else cfg.classes.push(c);
  cfg.classes.sort((a, b) => a.num - b.num);
  if (cfg.preset !== 'custom') { cfg.base = cfg.preset; cfg.preset = 'custom'; }   // nhớ bộ gốc để còn so màu chuẩn
  saveCfg(); $('#dlgCls').close();
  restyleAll(); renderAll(); if (cur) changed();
  toast(old ? `Đã lưu lớp ${code}.` : `Đã thêm lớp ${num} · ${name}.`, 'ok');
});
let pendingDel = null;
function deleteClass(num){
  const c = clsByNum(num); if (!c) return;
  const used = [...images.values()].reduce((s, i) => s + (i === cur ? [...feats.values()] : i.feats || []).filter(r => r.cls === num).length, 0);
  if (used && c.geom === 'bbox') { toast(`Lớp ${c.code} đang có ${used} khung nên không xóa được. Đổi các khung sang lớp máy bay, xe khác hoặc xóa khung trước.`, 'warn', 7000); return; }
  if (used && pendingDel !== num) { pendingDel = num; toast(`Lớp ${c.code} đang có ${used} vùng. Bấm Xóa lần nữa để xóa lớp (các vùng thành “chưa gán”).`, 'warn', 6000); return; }
  pendingDel = null;
  cfg.classes = cfg.classes.filter(k => k.num !== num);
  feats.forEach(r => { if (r.cls === num) { r.cls = 0; restyle(r); } });
  if (cfg.preset !== 'custom') cfg.base = cfg.preset;
  cfg.preset = 'custom'; saveCfg(); renderAll(); if (cur) changed();
  toast(`Đã xóa lớp ${c.code}.`);
}
function setPreset(p){
  if (!PRESETS[p] || p === cfg.preset) return;
  const khungCu = cfg.classes.filter(c => c.geom === 'bbox');
  cfg = {preset: p, ...structuredClone(PRESETS[p])};
  cfg.classes.push(...khungCu.filter(k => !cfg.classes.some(c => c.code === k.code || c.num === k.num)));   // giữ lớp máy bay, xe để khung đã gán không mất lớp
  cfg.classes.sort((a, b) => a.num - b.num);
  saveCfg();
  activeCls = cfg.classes[0]?.num ?? 0;
  restyleAll(); renderAll();
  const orphan = [...feats.values()].filter(r => r.cls > 0 && !clsByNum(r.cls)).length;
  toast(`Đang dùng bộ lớp: ${cfg.name || PRESETS[p].name}.${orphan ? ` ${orphan} vùng có số lớp không thuộc bộ mới, hiện thành “chưa gán”.` : ''}`, orphan ? 'warn' : 'ok', 6000);
}

/* ============================== Sự kiện ============================== */
$('#btnAddImg').addEventListener('click', () => $('#inImg').click());
/* Duyệt cây thư mục (FileSystemDirectoryHandle): trả {duong tương đối: handle tệp}. Không đọc nội dung, chỉ liệt kê. */
async function liietKeThuMuc(goc){
  const ds = {};
  const duyet = async (d, pre) => { for await (const h of d.values()) { if (h.kind === 'directory') await duyet(h, pre + h.name + '/'); else ds[pre + h.name] = h; } };
  await duyet(goc, goc.name + '/');
  return ds;
}
/* Nhập các gói V2 trong thư mục đã xuất: đọc từng tệp khi cần (không nạp cả cây vào bộ nhớ). */
async function nhapGoiTuThuMuc(ds, ten){
  const files = {};
  Object.entries(ds).forEach(([p, h]) => { files[p] = {name: p, dir: false, async: async k => { const f = await h.getFile(); return k === 'string' ? f.text() : k === 'blob' ? f : f.arrayBuffer(); }}; });
  await importV2Package({files}, {name: ten});
}
async function chonThuMucDoc(mode){
  if (typeof window.showDirectoryPicker !== 'function') { toast('Trình duyệt này không có hộp thoại chọn thư mục. Hãy dùng app AirLabel.', 'bad'); return null; }
  try { return await window.showDirectoryPicker({id: 'airlabel-nop-bai', mode: mode || 'read', startIn: 'documents'}); }
  catch (e) { if (!e || e.name !== 'AbortError') toast('Không mở được hộp thoại chọn thư mục: ' + (e.message || e), 'bad', 8000); return null; }
}
/* Nút Thư mục: trình duyệt Chromium dùng ô chọn thư mục có sẵn; app macOS (không có ô đó) dùng hộp thoại thư mục của hệ điều hành. */
$('#btnAddDir').addEventListener('click', async () => {
  if (!(window.AIRLABEL_APP && window.AIRLABEL_APP.chon_thu_muc)) { $('#inDir').click(); return; }
  const goc = await chonThuMucDoc(); if (!goc) return;
  busy('Đang đọc thư mục', 0, goc.name); await tick();
  let ds; try { ds = await liietKeThuMuc(goc); } catch (e) { busy(null); toast('Không đọc được thư mục: ' + (e.message || e), 'bad', 8000); return; }
  if (Object.keys(ds).some(p => /(^|\/)([^/]+)\/label\/\2_label\.shp$/i.test(p))) { await nhapGoiTuThuMuc(ds, goc.name); return; }
  const tifs = Object.entries(ds).filter(([p]) => /\.(tiff?|zip)$/i.test(p));
  busy(null);
  if (!tifs.length) { toast('Thư mục không có ảnh TIF có tọa độ hoặc gói V2.', 'warn', 6000); return; }
  for (const [, h] of tifs) await addFiles([await h.getFile()]);      // từng ảnh một, tránh nạp cả thư mục vào bộ nhớ
});
$$('[data-click]').forEach(b => b.addEventListener('click', () => $('#' + b.dataset.click).click()));
$('#inImg').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
$('#inDir').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); $('#dropHint').classList.add('on'); } }));
['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { if (ev === 'dragleave' && e.relatedTarget) return; $('#dropHint').classList.remove('on'); }));
/* Thả cả THƯ MỤC (gói đã giải nén, thư mục ảnh): duyệt cây bằng webkitGetAsEntry, giữ đường dẫn tương đối như ô chọn thư mục để addFiles nhận ra gói V2 */
async function docThuMucTha(entries){
  const out = [], DUOI = new RegExp(DQNA_RE.source.replace(/\)\$$/, '|shp|dbf|shx|cpg|json)$'), 'i');
  const docHet = r => new Promise((ok, no) => { const all = []; const lap = () => r.readEntries(l => l.length ? (all.push(...l), lap()) : ok(all), no); lap(); });
  const duyet = async en => {
    if (en.isDirectory) { for (const c of await docHet(en.createReader())) await duyet(c); return; }
    if (!DUOI.test(en.name)) return;
    const f = await new Promise((ok, no) => en.file(ok, no));
    Object.defineProperty(f, 'webkitRelativePath', {value: en.fullPath.replace(/^\//, '')});
    out.push(f);
  };
  for (const en of entries) await duyet(en);
  return out;
}
document.addEventListener('drop', e => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault();
  const entries = [...(e.dataTransfer.items || [])].map(i => i.kind === 'file' && i.webkitGetAsEntry ? i.webkitGetAsEntry() : null).filter(Boolean);   // phải lấy ngay trong sự kiện thả
  if (entries.some(en => en.isDirectory)) {
    busy('Đang đọc thư mục', 0, entries.map(en => en.name).join(', ')); 
    docThuMucTha(entries).then(ds => { busy(null); if (ds.length) return addFiles(ds); toast('Thư mục không có ảnh TIF có tọa độ, gói .zip hay gói V2.', 'warn', 6000); })
      .catch(err => { busy(null); toast('Không đọc được thư mục: ' + (err.message || err), 'bad', 8000); });
    return;
  }
  const fs = [...e.dataTransfer.files];
  if (fs.some(f => DQNA_RE.test(f.name))) addFiles(fs);
});
function pickImages(id, e){
  const ids = [...images.keys()];
  if (e.shiftKey && selAnchor && images.has(selAnchor)) {
    const [i, j] = [ids.indexOf(selAnchor), ids.indexOf(id)].sort((x, y) => x - y);
    ids.slice(i, j + 1).forEach(x => imgSel.add(x));
  } else { imgSel.has(id) ? imgSel.delete(id) : imgSel.add(id); selAnchor = id; }
  renderImages();
}
$('#imgList').addEventListener('click', e => {
  const del = e.target.closest('[data-del]');
  if (del) {
    e.stopPropagation();
    const id = del.dataset.del;
    deleteImages(imgSel.has(id) && imgSel.size > 1 ? [...imgSel] : [id]);
    return;
  }
  const pick = e.target.closest('[data-pick]');
  if (pick) { e.preventDefault(); e.stopPropagation(); pickImages(pick.dataset.pick, e); return; }
  const li = e.target.closest('li[data-id]'); if (!li) return;
  if (e.ctrlKey || e.metaKey || e.shiftKey) { pickImages(li.dataset.id, e); return; }
  openImage(li.dataset.id);
});
$('#imgList').addEventListener('keydown', e => {
  if (e.key === 'Delete' && imgSel.size) { e.preventDefault(); e.stopPropagation(); deleteImages([...imgSel]); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation(); images.forEach((_, id) => imgSel.add(id)); renderImages(); }
  else if (e.key === 'Escape' && imgSel.size) { e.stopPropagation(); imgSel.clear(); renderImages(); }
});
$('#imgSelAll').addEventListener('change', e => { imgSel.clear(); if (e.target.checked) images.forEach((_, id) => imgSel.add(id)); renderImages(); });
$('#imgSelQuick').addEventListener('change', e => {
  const v = e.target.value; e.target.value = ''; if (!v) return;
  const nObj = img => (img === cur ? [...feats.values()] : img.feats || []).filter(r => r.cls !== ZONE_CLS).length;
  images.forEach((img, id) => { if (v === 'empty' ? !nObj(img) : v === 'final' ? img.status === 'Cho_KD1' : img.status !== 'Cho_KD1') imgSel.add(id); });
  renderImages();
});
$('#btnSelDel').addEventListener('click', () => deleteImages([...imgSel]));
$('#btnSelNone').addEventListener('click', () => { imgSel.clear(); renderImages(); });
$('#btnPrev').addEventListener('click', () => stepImage(-1));
$('#btnNext').addEventListener('click', () => stepImage(1));
$('#tools').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tool) setTool(b.dataset.tool);
  if (b.dataset.act === 'undo') undo();
  if (b.dataset.act === 'redo') redo();
  if (b.dataset.act === 'fit') fitImage();
  if (b.dataset.act === 'zonelock') doiKhoaZone();
});
function toggleNodes(){
  prefs.nodes = !prefs.nodes; savePrefs();
  if (prefs.nodes && selected.size === 1 && tool === 'select') startEdit([...selected][0]); else if (!prefs.nodes) stopEdit();
  renderMode(); renderObj(); renderSettings();
  toast(prefs.nodes ? 'Hiện nút khi chọn một vùng.' : 'Không hiện nút. Bấm E để bật lại.');
}
$$('.tabs [data-tab]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
// Thanh tab một hàng, cuộn ngang: lăn chuột để kéo qua lại
$('#right .tabs').addEventListener('wheel', e => { const t = e.currentTarget; if (t.scrollWidth > t.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { t.scrollLeft += e.deltaY; e.preventDefault(); } }, {passive: false});
function apThanhBen(){
  const bd = $('.body'); bd.classList.toggle('an-trai', !!prefs.anTrai); bd.classList.toggle('an-phai', !!prefs.anPhai);
  $('#tgLeft').setAttribute('aria-pressed', String(!prefs.anTrai)); $('#tgRight').setAttribute('aria-pressed', String(!prefs.anPhai));
  if (typeof map !== 'undefined') { setTimeout(() => map.invalidateSize(), 0); setTimeout(() => map.invalidateSize(), 320); }
}
$('#tgLeft').addEventListener('click', () => { prefs.anTrai = !prefs.anTrai; savePrefs(); apThanhBen(); });
$('#tgRight').addEventListener('click', () => { prefs.anPhai = !prefs.anPhai; savePrefs(); apThanhBen(); });
$('#imgLoc').addEventListener('change', e => { prefs.imgLoc = e.target.value; savePrefs(); renderImages(); });
apThanhBen();
function showTab(t){
  if (t === 'model') t = 'cls';                                   // tab Model cũ đã gộp vào tab Lớp
  $$('.tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
  $$('.panel').forEach(p => p.classList.toggle('on', p.dataset.panel === t));
  prefs.tab = t; savePrefs();
  { const nav = $('#right .tabs'), b = $(`.tabs [data-tab="${t}"]`);              // chỉ cuộn thanh tab, không đụng bảng
    if (nav && b) { const l = b.offsetLeft - nav.offsetLeft, r = l + b.offsetWidth;
      if (l < nav.scrollLeft) nav.scrollLeft = l - 8; else if (r > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = r - nav.clientWidth + 8; } }
  if (t === 'qc') renderQC();
  if (t === 'list') renderList();
}
$('#pObj').addEventListener('click', e => {
  const d = e.target.closest('[data-do]')?.dataset.do; if (!d) return;
  if (d === 'del') deleteSelected();
  if (d === 'merge') mergeSelected();
  if (d === 'split') splitSelected();
  if (d === 'fill') fillHoles();
  if (d === 'hole') setTool('hole');
  if (d === 'sach') doSach();
  if (d === 'rbox') toRotatedBox();
  if (d === 'nodes') toggleNodes();
  if (d === 'khoazone') { datKhoaZone(true); return; }
  if (d === 'copyll') { saoChepToaDo(); return; }
  if (d === 'zoom') { const b = L.latLngBounds([]); selected.forEach(id => b.extend(feats.get(id).layer.getBounds())); if (b.isValid()) map.fitBounds(b, {padding: [60, 60], maxZoom: 3}); }
});
$('#pObj').addEventListener('change', e => {
  if (e.target.id === 'objCls' && e.target.value) assignClass(+e.target.value, true);
  if (e.target.id === 'objActive') { activeCls = +e.target.value; renderClasses(); renderObj(); renderMode(); }
});
$('#pObj').addEventListener('input', e => {
  if (selected.size !== 1) return;
  const r = feats.get([...selected][0]); if (!r) return;
  if (e.target.id === 'objXm') { r.xacminh = e.target.value; changed(); }
  if (e.target.id === 'objNote') { r.note = e.target.value; changed(); }
});
$('#clsFilter').addEventListener('input', renderClasses);
$('#clsGroupBy')?.addEventListener('change', e => { prefs.clsGroup = e.target.value; savePrefs(); renderClasses(); });
$('#clsList').addEventListener('click', e => {
  if (e.target.closest('[data-zlock]')) { datKhoaZone(!zoneKhoa()); return; }
  if (e.target.closest('[data-zeye]')) { setClsVisible(ZONE_CLS, hiddenCls.has(ZONE_CLS)); renderClasses(); return; }
  if (e.target.closest('[data-zonerow]')) { moVungSanBay(); return; }
  const eye = e.target.closest('[data-eye]');
  if (eye) {
    const n = +eye.dataset.eye;
    setClsVisible(n, hiddenCls.has(n));
    renderClasses(); return;
  }
  if (e.target.matches('input[data-rev]') || e.target.closest('.swatch')) return;
  const ed = e.target.closest('[data-editcls]'); if (ed) { openClsDialog(+ed.dataset.editcls); return; }
  const row = e.target.closest('[data-cls]');
  if (row) {
    const chuaChon = !selected.size;
    assignClass(+row.dataset.cls);
  }
});
// Đổi màu lớp: kéo trong bảng màu là nhãn đổi màu ngay, thả ra thì lưu
$('#clsList').addEventListener('input', e => { if (e.target.matches('input[data-color]')) setClsColor(+e.target.dataset.color, e.target.value, false); });
$('#clsList').addEventListener('change', e => {
  if (e.target.matches('input[data-color]')) { setClsColor(+e.target.dataset.color, e.target.value, true); return; }
  if (!e.target.matches('input[data-rev]') || !cur) return;
  const n = +e.target.dataset.rev, s = new Set(cur.reviewed);
  if (e.target.checked) s.add(n); else s.delete(n);
  cur.reviewed = [...s]; renderClasses(); persistState(cur);
});
$('#revAll')?.addEventListener('change', e => {
  if (!cur) return;
  const cn = classCounts();
  cur.reviewed = e.target.checked ? cfg.classes.map(c => c.num) : cfg.classes.filter(c => cn.get(c.num) && (cur.reviewed || []).includes(c.num)).map(c => c.num);
  cur.qc = cur.qc ? {...cur.qc, cu: true} : null;
  renderClasses(); renderQC(); persistState(cur);
  toast(e.target.checked ? 'Đã đánh dấu rà soát tất cả các lớp.' : 'Đã bỏ đánh dấu rà soát; chỉ lớp đã có đối tượng được tính là đã rà.', e.target.checked ? 'ok' : '');
});
$('#btnRevEmpty').addEventListener('click', () => {
  if (!cur) return;
  const counts = classCounts();
  cur.reviewed = [...new Set([...cur.reviewed, ...cfg.classes.filter(c => !counts.get(c.num)).map(c => c.num)])];
  renderClasses(); persistState(cur);
  toast('Đã đánh dấu đã rà mọi lớp không có đối tượng. Chỉ làm vậy khi bạn đã thật sự xem hết ảnh.');
});
$('#zoneSeg').addEventListener('click', e => {
  const b = e.target.closest('[data-zone]'); if (!b || !cur) return;
  cur.zone = b.dataset.zone; cur.qc = cur.qc ? {...cur.qc, cu: true} : null;
  renderQC(); persistState(cur); scheduleMask();
  if (cur.zone === 'polygon' && ![...feats.values()].some(r => r.cls === ZONE_CLS)) setTool('sanbay');
});
$('#btnDrawZone').addEventListener('click', () => setTool('sanbay'));
$('#btnQC').addEventListener('click', () => { if (typeof chanChot === 'function' && chanChot()) return; const q = doQC(); if (q) toast(q.ok ? `QC đạt: ${q.warnings.length} cảnh báo.` : `QC: ${q.errors.length} lỗi, ${q.warnings.length} cảnh báo.`, q.ok ? 'ok' : 'warn'); });
$('#qcList').addEventListener('click', e => {
  const li = e.target.closest('[data-fid]'); if (!li) return;
  const r = feats.get(+li.dataset.fid); if (!r) return;
  select([r.fid]); map.fitBounds(r.layer.getBounds(), {padding: [80, 80], maxZoom: 3}); showTab('obj');
});
$('#btnAics').addEventListener('click', runAics);
$('#aicsTai').addEventListener('click', async e => { if (!e.target.closest('#btnAicsTai')) return; await fetch('/api/app/ai/tai', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}}).catch(() => {}); setTimeout(aicsPoll, 500); });
$('#aicsModel').addEventListener('change', e => { prefs.aicsModel = e.target.value; savePrefs(); aicsPick(e.target.value); renderAics(); });
$('#aicsAoi').addEventListener('change', e => { prefs.aicsAoi = e.target.value; savePrefs(); renderAics(); });
$('#aicsLop').addEventListener('change', e => { if (!e.isTrusted) return; const v = $$('#aicsLop input[data-code]').filter(i => i.checked).map(i => i.dataset.code); if (v.length) { prefs.aicsLop = v; savePrefs(); } });
$('#btnExport').addEventListener('click', doExport);
$('#outScope').value = prefs.scope; $('#outScope').addEventListener('change', e => { prefs.scope = e.target.value; savePrefs(); });
$('#outNV').value = prefs.nv; $('#outNV').addEventListener('input', e => { prefs.nv = e.target.value.trim(); savePrefs(); });
$('#presetSel').addEventListener('change', e => setPreset(e.target.value));
$('#optZone').addEventListener('change', e => { cfg.zone = e.target.checked; saveCfg(); renderQC(); });
$('#btnAddCls').addEventListener('click', () => openClsDialog(null));
$('#btnAddCls2').addEventListener('click', () => openClsDialog(null));
$('#btnStdColors').addEventListener('click', restoreStdColors);
$('#cDelete').addEventListener('click', () => {
  const num = editingCls; if (num == null) return;
  const before = cfg.classes.length;
  deleteClass(num);
  if (cfg.classes.length < before) $('#dlgCls').close();         // lớp đang có vùng: lần đầu chỉ cảnh báo, bấm lần nữa mới xóa
});
$('#clsTbl').addEventListener('click', e => {
  const ed = e.target.closest('[data-edit]'), dl = e.target.closest('[data-delcls]');
  if (ed) openClsDialog(+ed.dataset.edit);
  if (dl) deleteClass(+dl.dataset.delcls);
});
/* Cài đặt lưu */
const SAVE_PRESETS = [10, 30, 60, 120, 300, 600];
function renderSaveOpts(){
  const every = Math.min(3600, Math.max(5, +prefs.saveEvery || 60)), custom = !SAVE_PRESETS.includes(every);
  $('#optSaveMode').value = saveMode();
  // giá trị tự nhập không nằm trong danh sách: thêm tạm một dòng đúng giá trị đó (vd "45 giây")
  const sel = $('#optSaveEvery'); sel.querySelector('option[data-tu-nhap]')?.remove();
  if (custom) { const o = new Option(fmtDur(every), String(every)); o.dataset.tuNhap = '1'; sel.add(o); }
  sel.value = String(every);
  $('#optSaveCustom').value = every;
  $('#optSaveEveryWrap').hidden = saveMode() !== 'auto';
  $('#optSaveCustomWrap').hidden = saveMode() !== 'auto';
  $('#saveChip').title = saveMode() === 'auto' ? `Tự lưu vào trình duyệt sau mỗi ${fmtDur(every)} kể từ thay đổi đầu tiên chưa lưu` : 'Lưu thủ công: bấm Lưu hoặc Ctrl+S';
}
$('#optSaveMode').addEventListener('change', e => {
  prefs.saveMode = e.target.value; savePrefs(); renderSaveOpts(); armAutoSave(); renderSaveChip();
  toast(saveMode() === 'auto' ? `Tự lưu sau mỗi ${fmtDur(saveEveryMs() / 1000)}.` : 'Lưu thủ công: nhớ bấm Lưu hoặc Ctrl+S. Chuyển ảnh, chốt, xuất vẫn tự lưu trước.');
});
$('#optSaveEvery').addEventListener('change', e => {
  prefs.saveEvery = +e.target.value; savePrefs();
  renderSaveOpts(); armAutoSave(); renderSaveChip();
});
$('#optSaveCustom').addEventListener('change', e => {
  const v = Math.round(+e.target.value);
  if (!(v >= 5 && v <= 3600)) { toast('Nhập từ 5 đến 3600 giây.', 'warn'); renderSaveOpts(); return; }
  prefs.saveEvery = v; savePrefs(); renderSaveOpts(); armAutoSave(); renderSaveChip();
  toast(`Tự lưu sau mỗi ${fmtDur(v)}.`);
});
$('#btnSave').addEventListener('click', manualSave);
renderSaveOpts();
$('#optOutCrs').innerHTML = '<option value="">Giữ như ảnh (không đổi)</option>' + OUT_CRS.map(e => `<option value="${e}">EPSG:${e} · ${esc(crsDef(e).name)}</option>`).join('');
$('#optOutCrs').value = prefs.outCrs || '';
$('#optOutCrs').addEventListener('change', e => { prefs.outCrs = e.target.value; savePrefs(); });
$('#btnGeoref').addEventListener('click', () => openGeoref());
$('#optNodes').addEventListener('change', e => { if (!!prefs.nodes !== e.target.checked) toggleNodes(); });
$('#optSnap').addEventListener('change', e => {
  prefs.snap = +e.target.value; savePrefs();
  if (LIBS.pm) map.pm.setGlobalOptions({snappable: prefs.snap > 0, snapDistance: prefs.snap || 1});
  const id = editingId; if (id != null) { stopEdit(); startEdit(id); }
});
$('#optFill').addEventListener('input', e => { prefs.fill = +e.target.value; $('#optFillVal').textContent = Math.round(prefs.fill * 100) + '%'; restyleAll(); });
$('#optFill').addEventListener('change', savePrefs);
$('#optTheme').addEventListener('change', e => { prefs.theme = e.target.value; savePrefs(); applyTheme(); });
$('#optAnim').addEventListener('change', e => { prefs.anim = e.target.checked; savePrefs(); applyTheme(); });
$('#btnTheme').addEventListener('click', () => {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  prefs.theme = dark ? 'light' : 'dark'; savePrefs(); applyTheme(); renderSettings();
});
let wipeArmed = false;
$('#btnWipe').addEventListener('click', async () => {
  if (!wipeArmed) { wipeArmed = true; $('#btnWipe').textContent = 'Bấm lần nữa để xóa hẳn'; setTimeout(() => { wipeArmed = false; $('#btnWipe').textContent = 'Xóa mọi ảnh và nhãn đã lưu'; }, 5000); return; }
  await IDB.clear('blob'); await IDB.clear('lab');
  try { if (typeof DQNA !== 'undefined') await DQNA.xoaSach(); } catch {}                  // AirLabel DQNA: xóa cả sổ metadata
  images.clear(); cur = null; curSan = false; curPixels = null; feats.clear(); group.clearLayers();
  if (overlay) { map.removeLayer(overlay); overlay = null; }
  clearMasks();
  wipeArmed = false; $('#btnWipe').textContent = 'Xóa mọi ảnh và nhãn đã lưu';
  renderAll(); toast('Đã xóa dữ liệu trong trình duyệt.');
});
$('#btnHelp').addEventListener('click', () => $('#dlgHelp').showModal());
$$('dialog [data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

document.addEventListener('keydown', e => {
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable) return;
  if (document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  // giữ phím thì bàn phím tự lặp: bỏ lặp, mỗi lần nhấn chỉ một bước (giữ Ctrl+Z lâu từng hoàn tác liền mấy chục bước)
  if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); if (!e.repeat) redo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (!e.repeat) undo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === 'escape') { if (tool !== 'select') setTool('select'); else select([]); return; }
  if (k === 'enter' && tool === 'rbox') return;
  if (e.repeat && k !== '[' && k !== ']') { if (k.length === 1 || k === 'delete' || k === 'backspace') e.preventDefault(); return; }   // giữ phím không lặp lệnh (giữ Delete từng tự xác nhận xóa cả loạt)
  if (/^[0-9]$/.test(k)) { const c = cfg.classes[(+k + 9) % 10]; if (c) assignClass(c.num); return; }
  const act = {v: () => setTool('select'), d: () => setTool('poly'), r: () => setTool('rect'), b: () => setTool('rbox'), s: () => setTool('sanbay'),
    l: () => setLayer('lyLab', !prefs.lyLab), m: () => setLayer('lyMask', !prefs.lyMask),
    k: () => setTool('hole'), n: () => toggleNames(), a: () => setTool('sam'), e: toggleNodes, z: doiKhoaZone, j: mergeSelected, t: splitSelected, h: fillHoles, f: fitImage,
    delete: deleteSelected, backspace: () => tool === 'select' && deleteSelected(), '[': () => stepImage(-1), ']': () => stepImage(1), '?': () => $('#dlgHelp').showModal()}[k];
  if (act) { e.preventDefault(); act(); }
});

/* ============================== Lớp hiển thị: ảnh, nhãn, ranh giới, mask ============================== */
// Ảnh gốc nằm dưới cùng, mask lớp và mask vùng sân bay ở giữa, polygon nhãn (overlayPane 400) trên cùng.
map.createPane('imgPane').style.zIndex = 250;
map.createPane('maskPane').style.zIndex = 300;
map.createPane('zoneMaskPane').style.zIndex = 310;
['imgPane', 'maskPane', 'zoneMaskPane'].forEach(p => { map.getPane(p).style.pointerEvents = 'none'; });
let maskLayer = null, zoneMaskLayer = null, maskTimer = null;
function setClsVisible(n, show){
  snapInvalidate();
  if (show) hiddenCls.delete(n); else hiddenCls.add(n);
  feats.forEach(r => {
    if (r.cls !== n) return;
    if (!show) { if (editingId === r.fid) stopEdit(); group.removeLayer(r.layer); selected.delete(r.fid); }
    else if (hienTrenBan(r)) group.addLayer(r.layer);
  });
  scheduleMask(); renderLayers(); scheduleMergeHints(); baoAnNhan();
}
function dropLayer(l){ if (l) { map.removeLayer(l); URL.revokeObjectURL(l._url); } return null; }
function clearMasks(){ clearTimeout(maskTimer); maskLayer = dropLayer(maskLayer); zoneMaskLayer = dropLayer(zoneMaskLayer); dropVec(); }
function scheduleMask(delay = 500){
  clearTimeout(maskTimer);
  if (!cur || !(prefs.lyMask || prefs.lyZoneMask)) { clearMasks(); return; }
  maskTimer = setTimeout(drawMasks, delay);
}
async function maskToLayer(arr, W, H, lut, pane, opacity){
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0, j = 0; i < arr.length; i++, j += 4) {
    const c = lut[arr[i]]; if (!c) continue;
    rgba[j] = c[0]; rgba[j + 1] = c[1]; rgba[j + 2] = c[2]; rgba[j + 3] = c[3];
  }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  cv.getContext('2d').putImageData(new ImageData(rgba, W, H), 0, 0);
  const url = URL.createObjectURL(await canvasBlob(cv));
  const l = L.imageOverlay(url, [[-H, 0], [0, W]], {snapIgnore: true, pmIgnore: true, interactive: false, pane, opacity});
  l._url = url;
  return l;
}
/* Mask "mượt": các polygon tô đặc (đúng thứ tự ưu tiên lớp như khi đốt mask) trên canvas riêng của Leaflet.
   Leaflet tự co giãn canvas khi phóng to/thu nhỏ và vẽ dư nửa màn hình mỗi phía, nên mask luôn bám theo khi zoom và kéo.
   Mask xuất ra vẫn là raster từng pixel. */
const maskRenderer = L.canvas({pane: 'maskPane', padding: 0.5}), zoneRenderer = L.canvas({pane: 'zoneMaskPane', padding: 0.5});
let vecMask = null;
function dropVec(){ if (vecMask) { map.removeLayer(vecMask); vecMask = null; } }
const toLLs = polys => polys.map(poly => poly.map(ring => ring.map(toLL)));
function buildVecMask(d){
  const g = L.layerGroup(), base = {snapIgnore: true, pmIgnore: true, stroke: false, fillOpacity: 1, interactive: false, fillRule: 'evenodd'};
  const frame = [[0, 0], [d.w, 0], [d.w, d.h], [0, d.h]].map(toLL);
  if (d.mask) {
    if (d.nen) g.addLayer(L.polygon([frame], {...base, renderer: maskRenderer, fillColor: d.nen}));
    d.items.forEach(it => g.addLayer(L.polygon(toLLs(it.polys), {...base, renderer: maskRenderer, fillColor: it.color})));
  }
  if (d.zone) {                                       // trong sân bay: cam nhạt; ngoài: phủ tối
    const z = {...base, renderer: zoneRenderer};
    if (d.zone === 'all_inside') g.addLayer(L.polygon([frame], {...z, fillColor: '#f97316', fillOpacity: 0.27}));
    else {
      const zp = d.zonePolys || [];
      if (zp.length) g.addLayer(L.polygon(toLLs(zp), {...z, fillColor: '#f97316', fillOpacity: 0.27}));
      g.addLayer(L.polygon([frame, ...zp.flat(1).map(r => r.map(toLL))], {...z, fillColor: '#0a0c10', fillOpacity: 0.59}));
    }
  }
  return g;
}
async function drawMasks(){
  const img = cur; if (!img || !img.w) return;
  const recs = [...feats.values()].filter(r => !hiddenCls.has(r.cls)).map(serialize);
  if ((prefs.lyMaskEdge || 'smooth') === 'smooth') {
    maskLayer = dropLayer(maskLayer); zoneMaskLayer = dropLayer(zoneMaskLayer);
    if (!prefs.lyMask && !(prefs.lyZoneMask && cfg.zone)) { dropVec(); return; }
    const items = classRecs(recs).map(r => ({r, c: clsByNum(r.cls)})).filter(x => x.c).sort((a, b) => burnRank(a.c) - burnRank(b.c))
      .map(({r, c}) => ({color: c.color, polys: polysOf(r.geom)}));
    const data = {w: img.w, h: img.h, mask: !!prefs.lyMask, items, nen: prefs.lyMaskNen ? '#5c685c' : null,
      zone: prefs.lyZoneMask && cfg.zone ? (img.zone === 'all_inside' || img.zone === 'all_outside' ? img.zone : 'polygon') : null,
      zonePolys: zonePolysOf(recs)};
    const g = buildVecMask(data);
    dropVec(); vecMask = g.addTo(map);
    map.getPane('maskPane').style.opacity = prefs.lyMaskOp;   // độ đậm áp cho cả lớp, chỗ chồng nhau không bị pha màu
    $('#lyMaskInfo').textContent = 'Mask cập nhật ' + new Date().toLocaleTimeString('vi-VN');
    return;
  }
  dropVec(); map.getPane('maskPane').style.opacity = '';
  const {mask, zone} = buildMasks(img, recs);
  if (cur !== img) return;
  if (prefs.lyMask) {
    const lut = new Array(256).fill(null);
    cfg.classes.forEach(c => { if (!hiddenCls.has(c.num)) lut[c.num] = [...hexRgb(c.color), 255]; });
    if (prefs.lyMaskNen) lut[nenNum()] = [92, 104, 92, 255];
    const l = await maskToLayer(mask, img.w, img.h, lut, 'maskPane', prefs.lyMaskOp);
    if (cur !== img || !prefs.lyMask) { dropLayer(l); return; }
    dropLayer(maskLayer); maskLayer = l.addTo(map);
  } else maskLayer = dropLayer(maskLayer);
  if (prefs.lyZoneMask && zone) {
    // trong sân bay: viền cam nhạt; ngoài sân bay: phủ tối để thấy rõ phạm vi
    const lut = new Array(256).fill(null); lut[1] = [249, 115, 22, 70]; lut[2] = [10, 12, 16, 150];
    const l = await maskToLayer(zone, img.w, img.h, lut, 'zoneMaskPane', 1);
    if (cur !== img || !prefs.lyZoneMask) { dropLayer(l); return; }
    dropLayer(zoneMaskLayer); zoneMaskLayer = l.addTo(map);
  } else zoneMaskLayer = dropLayer(zoneMaskLayer);
  $('#lyMaskInfo').textContent = prefs.lyMask || prefs.lyZoneMask ? 'Mask cập nhật ' + new Date().toLocaleTimeString('vi-VN') : '';
}
/* Nhãn bị ẩn (phím L, hoặc ẩn lớp) trông y như mất nhãn, và trạng thái ẩn được nhớ cả khi mở lại app:
   luôn hiện một thanh báo trên bản đồ cho tới khi hiện lại. */
function baoAnNhan(){
  const b = $('#baoAnNhan'); if (!b) return;
  const nLop = [...hiddenCls].filter(n => clsByNum(n) || n === ZONE_CLS).length;
  b.hidden = !cur || (prefs.lyLab && !nLop);
  b.textContent = !prefs.lyLab ? 'Đang ẩn toàn bộ nhãn (phím L) · bấm để hiện lại' : `Đang ẩn ${nLop} lớp nhãn · bấm để hiện lại`;
}
$('#baoAnNhan').addEventListener('click', () => {
  if (!prefs.lyLab) setLayer('lyLab', true);
  [...hiddenCls].forEach(n => setClsVisible(n, true));
  baoAnNhan();
});
function setLayer(key, on){
  prefs[key] = on; savePrefs();
  if (key === 'lyImg' && overlay) { if (on) { overlay.addTo(map); applyImgAdjust(); } else map.removeLayer(overlay); }
  if (key === 'lyLab') {
    if (on) group.addTo(map);
    else { stopEdit(); select([]); map.removeLayer(group); }
  }
  if (key === 'lyZone') setClsVisible(ZONE_CLS, on);
  scheduleNames(); scheduleMergeHints();
  if (key === 'lyMask' || key === 'lyZoneMask' || key === 'lyMaskNen') {
    if (key === 'lyMask' && !on) maskLayer = dropLayer(maskLayer);
    if (key === 'lyZoneMask' && !on) zoneMaskLayer = dropLayer(zoneMaskLayer);
    scheduleMask(0);
  }
  renderLayers(); baoAnNhan();
  if (['lyImg', 'lyLab', 'lyMask'].includes(key)) toast(`${{lyImg: 'Ảnh gốc', lyLab: 'Nhãn', lyMask: 'Mask lớp'}[key]}: ${on ? 'hiện' : 'ẩn'}`);
}
function renderLayers(){
  $('#lyLab').checked = !!prefs.lyLab; $('#lyZone').checked = !hiddenCls.has(ZONE_CLS);
  $('#lyMask').checked = !!prefs.lyMask; $('#lyMaskNen').checked = !!prefs.lyMaskNen; $('#lyZoneMask').checked = !!prefs.lyZoneMask;
  $('#lyMaskOp').value = prefs.lyMaskOp;
  $('#lyMaskSub').hidden = !prefs.lyMask;                       // thanh độ đậm, cạnh, tô nền chỉ hiện khi bật Mask lớp
  $('#lyZoneRow').hidden = !cfg.zone; $('#lyZoneMaskRow').hidden = !cfg.zone;
  const nAn = [...feats.values()].filter(r => r.an).length;
  $('#lyAnRow').hidden = !nAn; $('#lyAnReset').textContent = `Hiện ${nAn} nhãn đã ẩn`;
  $('#lyTuKhoet').checked = prefs.tuKhoetTang !== false;
  $('#lyBoGoc').checked = prefs.tuBoGoc !== false;
  const lk = $('#lyZoneLock'); if (lk) { lk.hidden = !cfg.zone; lk.setAttribute('aria-pressed', String(zoneKhoa())); lk.textContent = zoneKhoa() ? 'Đã khóa' : 'Đang mở khóa'; lk.title = 'Khóa: ranh giới vẫn hiện làm mốc nhưng không chắn khi chọn hoặc vẽ nhãn khác'; }
  $('#layers').classList.toggle('open', !!prefs.lyOpen);
  $('#lyHead').setAttribute('aria-expanded', String(!!prefs.lyOpen));
  const hid = cfg.classes.filter(c => hiddenCls.has(c.num)).length;
  if (!prefs.lyMask && !prefs.lyZoneMask) $('#lyMaskInfo').textContent = '';
  $('#lyClsInfo').textContent = hid ? `Ẩn ${hid}/${cfg.classes.length} lớp` : '';
}
for (const [k, v] of Object.entries({lyImg: true, lyLab: true, lyMask: false, lyMaskNen: false, lyZoneMask: false, lyMaskOp: 0.6, lyOpen: true})) if (prefs[k] === undefined) prefs[k] = v;
prefs.lyImgOp = 1; prefs.lyImg = true;                  // bỏ ô Ảnh gốc: ảnh luôn hiện
if (!prefs.lyLab) map.removeLayer(group);
$('#lyHead').addEventListener('click', () => { prefs.lyOpen = !prefs.lyOpen; savePrefs(); renderLayers(); });
/* Bảng Lớp hiển thị đang mở: bấm ra ngoài là thu gọn. Bấm lên bản đồ thì chỉ thu gọn, không thành thao tác vẽ/chọn
   (nuốt nốt mousedown/mouseup/click của lần bấm đó); bấm chỗ khác (thanh công cụ, bảng phải) vẫn thực hiện như thường. */
let lyNuot = false;
document.addEventListener('pointerdown', e => {
  lyNuot = false;
  if (!prefs.lyOpen || e.button !== 0 || e.target.closest('#layers')) return;
  prefs.lyOpen = false; savePrefs(); renderLayers();
  if (e.target.closest('#map')) { lyNuot = true; e.stopPropagation(); e.preventDefault(); }
}, true);
['mousedown', 'mouseup', 'click'].forEach(t => document.addEventListener(t, e => {
  if (!lyNuot) return;
  e.stopPropagation(); e.preventDefault(); if (t === 'click') lyNuot = false;
}, true));
['lyLab', 'lyZone', 'lyMask', 'lyMaskNen', 'lyZoneMask'].forEach(id => $('#' + id).addEventListener('change', e => setLayer(id, e.target.checked)));
$('#lyMaskOp').addEventListener('input', e => {
  prefs.lyMaskOp = +e.target.value;
  if (maskLayer) maskLayer.setOpacity(prefs.lyMaskOp);
  if (vecMask) map.getPane('maskPane').style.opacity = prefs.lyMaskOp;
});
$('#lyMaskEdge').value = prefs.lyMaskEdge || 'smooth';
$('#lyMaskEdge').addEventListener('change', e => { prefs.lyMaskEdge = e.target.value; savePrefs(); scheduleMask(0); });
$('#lyMaskOp').addEventListener('change', savePrefs);
$('#lyAnReset').addEventListener('click', hienMoiNhan);
$('#lyTuKhoet').addEventListener('change', e => { prefs.tuKhoetTang = e.target.checked; savePrefs(); toast(e.target.checked ? 'Đã bật hỏi khoét khi nhãn cùng tầng chồng nhau.' : 'Đã tắt hỏi khoét nhãn cùng tầng.', 'ok'); });
$('#lyBoGoc').addEventListener('change', e => { prefs.tuBoGoc = e.target.checked; savePrefs(); toast(e.target.checked ? 'Đã bật hỏi khoét khi nhãn khác tầng chồng nhau.' : 'Đã tắt hỏi khoét nhãn khác tầng.', 'ok'); });
$('#lyAllOn').addEventListener('click', () => { cfg.classes.forEach(c => { if (hiddenCls.has(c.num)) setClsVisible(c.num, true); }); renderClasses(); renderLayers(); });
$('#lyAllOff').addEventListener('click', () => { cfg.classes.forEach(c => { if (!hiddenCls.has(c.num)) setClsVisible(c.num, false); }); renderClasses(); renderLayers(); });
/* Chỉnh ảnh để dễ nhìn (chỉ hiển thị, ảnh và mask xuất ra giữ nguyên):
   độ sáng, tương phản = bộ lọc CSS chạy trên GPU, kéo là đổi ngay; gamma và tự giãn màu (cắt 2% tối nhất, 2% sáng nhất
   mỗi kênh) tính lại từng pixel một lần khi thả thanh trượt rồi thay ảnh hiển thị. */
for (const [k, v] of Object.entries({imgB: 0, imgC: 0, imgG: 1, imgS: false})) if (prefs[k] === undefined) prefs[k] = v;
let adjTimer = null, adjKey = '';
function stretchRange(canvas){
  const W = canvas.width, H = canvas.height, d = canvas.getContext('2d').getImageData(0, 0, W, H).data;
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let n = 0;
  for (let i = 0; i < d.length; i += 4 * 7) { if (d[i + 3] === 0) continue; hist[0][d[i]]++; hist[1][d[i + 1]]++; hist[2][d[i + 2]]++; n++; }
  return hist.map(h => {
    let lo = 0, hi = 255, acc = 0;
    for (; lo < 255; lo++) { acc += h[lo]; if (acc > n * 0.02) break; }
    acc = 0; for (; hi > 0; hi--) { acc += h[hi]; if (acc > n * 0.02) break; }
    return hi > lo ? [lo, hi] : [0, 255];
  });
}
async function bakeImage(){
  if (!overlay || !curPixels || !cur) return;
  const key = `${cur.id}|${prefs.imgS}|${prefs.imgG}`;
  if (key === adjKey) return;
  adjKey = key;
  const neutral = !prefs.imgS && Math.abs(prefs.imgG - 1) < 0.001;
  if (overlay._esTile) {                                   // ảnh lớn: gamma và giãn màu áp lên từng ô khi vẽ, không tạo bản sao cả ảnh
    if (neutral) { overlay.setLuts(null); return; }
    const rg = prefs.imgS ? stretchRange(overlay.thumb()) : [[0, 255], [0, 255], [0, 255]], ig = 1 / prefs.imgG;
    overlay.setLuts(rg.map(([lo, hi]) => { const t = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) t[v] = 255 * Math.pow(Math.min(1, Math.max(0, (v - lo) / (hi - lo))), ig); return t; }));
    return;
  }
  if (overlay._adjUrl) { const old = overlay._adjUrl; overlay._adjUrl = null; setTimeout(() => URL.revokeObjectURL(old), 500); }
  if (neutral) { overlay.setUrl(overlay._baseUrl); return; }
  const src = curPixels.canvas, W = src.width, H = src.height;
  const ranges = prefs.imgS ? stretchRange(src) : [[0, 255], [0, 255], [0, 255]];
  const ig = 1 / prefs.imgG;
  const luts = ranges.map(([lo, hi]) => { const t = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) t[v] = 255 * Math.pow(Math.min(1, Math.max(0, (v - lo) / (hi - lo))), ig); return t; });
  const img = src.getContext('2d').getImageData(0, 0, W, H), d = img.data, [l0, l1, l2] = luts;
  for (let i = 0; i < d.length; i += 4) { d[i] = l0[d[i]]; d[i + 1] = l1[d[i + 1]]; d[i + 2] = l2[d[i + 2]]; }
  const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(img, 0, 0);
  const url = URL.createObjectURL(await canvasBlob(c));
  if (adjKey !== key || !overlay) { URL.revokeObjectURL(url); return; }
  overlay._adjUrl = url; overlay.setUrl(url);
}
function applyImgAdjust(rebake){
  const el = overlay?.getElement?.();
  const b = 1 + prefs.imgB / 100, c = 1 + prefs.imgC / 100;
  if (el) el.style.filter = Math.abs(b - 1) < 0.001 && Math.abs(c - 1) < 0.001 ? '' : `brightness(${b}) contrast(${c})`;
  if (rebake) { adjKey = ''; bakeImage(); }
  $('#imgB').value = prefs.imgB; $('#imgC').value = prefs.imgC; $('#imgG').value = prefs.imgG; $('#imgS').checked = !!prefs.imgS;
  $('#imgBv').textContent = (prefs.imgB > 0 ? '+' : '') + prefs.imgB; $('#imgCv').textContent = (prefs.imgC > 0 ? '+' : '') + prefs.imgC;
  $('#imgGv').textContent = (+prefs.imgG).toFixed(2);
}
$('#imgB').addEventListener('input', e => { prefs.imgB = +e.target.value; applyImgAdjust(); });
$('#imgC').addEventListener('input', e => { prefs.imgC = +e.target.value; applyImgAdjust(); });
$('#imgG').addEventListener('input', e => { prefs.imgG = +e.target.value; applyImgAdjust(); clearTimeout(adjTimer); adjTimer = setTimeout(bakeImage, 250); });
$('#imgS').addEventListener('change', e => { prefs.imgS = e.target.checked; savePrefs(); applyImgAdjust(); bakeImage(); });
['imgB', 'imgC', 'imgG'].forEach(id => $('#' + id).addEventListener('change', savePrefs));
$('#imgReset').addEventListener('click', () => { Object.assign(prefs, {imgB: 0, imgC: 0, imgG: 1, imgS: false}); savePrefs(); applyImgAdjust(); bakeImage(); });
applyImgAdjust();
// Cách vẽ ảnh. Mặc định luôn mượt (trình duyệt nội suy song tuyến) giống Bàn Gán Nhãn localhost;
// "tự động" chỉ chuyển sang rõ từng pixel khi zoom ≥ 1,5 (mỗi pixel ảnh ≈ 3 pixel màn hình).
function applySmooth(){
  const was = $('#map').classList.contains('px-sharp'), now = prefs.lySmooth === 'sharp';
  $('#map').classList.toggle('px-sharp', now);
  if (was !== now && overlay?._esTile) overlay.redraw();
}
if (prefs.lySmooth !== 'sharp') prefs.lySmooth = 'smooth';          // chế độ "Tự động" cũ đã bỏ: về Mượt
$('#lySmooth').value = prefs.lySmooth;
$('#lySmooth').addEventListener('change', e => { prefs.lySmooth = e.target.value; savePrefs(); applySmooth(); });
applySmooth();
// Đang tắt nhãn mà bắt đầu vẽ thì bật lại, để không vẽ vào lớp đang ẩn.
map.on('pm:drawstart', () => { if (!prefs.lyLab) setLayer('lyLab', true); });
// trạng thái nút Hoàn tác khi đang vẽ dở (mỗi điểm đặt thêm là một bước có thể bỏ)
map.on('pm:drawstart', e => { e.workingLayer?.on('pm:vertexadded pm:vertexremoved', updateUndoButtons); updateUndoButtons(); });
map.on('pm:drawend pm:create', () => setTimeout(updateUndoButtons, 0));
renderLayers();

/* ============================== Danh sách đối tượng (giống bảng thuộc tính của QGIS) ============================== */
let listTimer = null;
const noAcc = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
function scheduleList(){ clearTimeout(listTimer); listTimer = setTimeout(renderList, 120); }
function m2PerPx(){                                     // diện tích 1 pixel (m²) nếu ảnh có tọa độ mét
  const g = cur ? exportGeo(cur) : null;
  if (!g || !g.epsg || crsDef(g.epsg)?.geog) return null;
  const s = gtPixSize(gtOf(g)); return s * s;
}
const clsLabel = num => num === ZONE_CLS ? 'Ranh giới sân bay' : num === 0 ? 'Chưa gán lớp' : `${num} · ${clsByNum(num)?.name || '?'}`;
function renderList(){
  const all = cur ? [...feats.values()] : [];
  $('#listBadge').textContent = cur ? String(all.filter(r => r.cls !== ZONE_CLS).length) : '';
  if (prefs.tab !== 'list') return;
  // bộ lọc lớp: chỉ các lớp đang có đối tượng
  const counts = new Map(); all.forEach(r => counts.set(r.cls, (counts.get(r.cls) || 0) + 1));
  const keep = $('#lsCls').value || 'all';
  $('#lsCls').innerHTML = `<option value="all">Tất cả lớp (${all.length})</option>` + [...counts.entries()].sort((a, b) => a[0] - b[0])
    .map(([num, k]) => `<option value="${num}">${esc(clsLabel(num))} (${k})</option>`).join('');
  $('#lsCls').value = [...$('#lsCls').options].some(o => o.value === keep) ? keep : 'all';
  $('#lsAssign').innerHTML = '<option value="">Gán lớp cho các đối tượng đã chọn…</option>' + cfg.classes.map(c => `<option value="${c.num}">${c.num} · ${esc(c.name)}</option>`).join('');
  if (!cur) { $('#lsRows').innerHTML = ''; $('#lsInfo').textContent = ''; $('#lsBulk').hidden = true; return; }
  const unit = m2PerPx(), q = noAcc($('#lsQ').value.trim()), f = $('#lsCls').value, sort = $('#lsSort').value;
  let qc = null;
  if ($('#lsQC').checked) {
    const res = runQC(cur, all.map(serialize)); qc = new Map();
    res.errors.forEach(e => e.fid != null && qc.set(e.fid, {...(qc.get(e.fid) || {}), e: (qc.get(e.fid)?.e || 0) + 1}));
    res.warnings.forEach(e => e.fid != null && qc.set(e.fid, {...(qc.get(e.fid) || {}), w: (qc.get(e.fid)?.w || 0) + 1}));
  }
  let rows = all.map(r => ({r, c: clsByNum(r.cls), area: geomArea(pixGeom(r.layer))}));
  if (f !== 'all') rows = rows.filter(x => String(x.r.cls) === f);
  if (q) rows = rows.filter(x => noAcc(`#${x.r.fid} ${x.r.fid} ${x.c?.name || ''} ${x.c?.code || ''} ${x.r.note} ${x.r.xacminh}`).includes(q));
  if (qc) rows = rows.filter(x => qc.has(x.r.fid));
  const by = {cls: (a, b) => (a.r.cls - b.r.cls) || (a.r.fid - b.r.fid), area: (a, b) => b.area - a.area, small: (a, b) => a.area - b.area, new: (a, b) => b.r.fid - a.r.fid}[sort];
  rows.sort(by);
  const shown = rows.slice(0, 1500);
  const fmtA = a => unit ? `${nf0.format(a * unit)} m²` : `${nf0.format(a)} px²`;
  $('#lsRows').innerHTML = shown.map(({r, c, area}) => {
    const col = r.cls === ZONE_CLS ? '#f97316' : c ? c.color : '#94a3b8';
    const shp = isBox(r) ? (boxRotatable(r) ? '◇' : '▭') : '';
    const flags = [];
    if (c?.ev === 'bat_buoc' && !String(r.xacminh || '').trim()) flags.push('<span class="flag bad" title="Lớp bắt buộc bằng chứng nhưng chưa ghi XACMINH">XM</span>');
    const k = qc?.get(r.fid);
    if (k?.e) flags.push(`<span class="flag bad" title="Lỗi QC">${k.e} lỗi</span>`);
    if (k?.w) flags.push(`<span class="flag warn" title="Cảnh báo QC">${k.w} cb</span>`);
    if (r.src === 'sam' || r.src === 'ai') flags.push(`<span class="flag ai">${r.src === 'sam' ? 'SAM' : 'AI'}</span>`);
    const nm = r.cls === ZONE_CLS ? 'Ranh giới sân bay' : c ? c.name : 'Chưa gán lớp';
    return `<li data-fid="${r.fid}" class="${selected.has(r.fid) ? 'sel' : ''} ${hiddenCls.has(r.cls) || r.an ? 'hid' : ''}" title="${esc([r.note, r.xacminh && 'XACMINH: ' + r.xacminh].filter(Boolean).join(' · '))}">${''}
      <i class="dot" style="--c:${col}"></i><span class="id">#${r.fid}</span><span class="nm">${esc(nm)}</span>
      <span class="meta">${flags.join('')}${shp ? `<span title="${shp === '▭' ? 'bbox thường' : 'bbox xoay'}">${shp}</span>` : ''}${fmtA(area)}</span></li>`;
  }).join('') || '<li class="hint" style="cursor:default">Không có đối tượng nào khớp bộ lọc.</li>';
  $('#lsInfo').textContent = `${shown.length}/${all.length}`;
  $('#lsBulk').hidden = !selected.size;
  $('#lsSel').textContent = `Đã chọn ${selected.size}`;
}
function zoomToFids(fids, keepZoom){
  let b = null;
  fids.forEach(id => { const r = feats.get(id); if (r) b = b ? b.extend(r.layer.getBounds()) : L.latLngBounds(r.layer.getBounds().getSouthWest(), r.layer.getBounds().getNorthEast()); });
  if (b) map.fitBounds(b, {padding: [70, 70], maxZoom: keepZoom ? map.getZoom() : 3});
}
$('#lsRows').addEventListener('click', e => {
  const li = e.target.closest('li[data-fid]'); if (!li) return;
  const fid = +li.dataset.fid, r = feats.get(fid); if (!r) return;
  if (tool !== 'select') setTool('select');
  if (!prefs.lyLab) setLayer('lyLab', true);
  if (hiddenCls.has(r.cls)) { setClsVisible(r.cls, true); renderClasses(); }
  if (e.shiftKey) { const s = new Set(selected); if (s.has(fid)) s.delete(fid); else s.add(fid); select([...s]); }
  else { select([fid]); zoomToFids([fid]); }
  renderList();
});
['lsCls', 'lsSort', 'lsQC'].forEach(id => $('#' + id).addEventListener('change', renderList));
$('#lsQ').addEventListener('input', scheduleList);
$('#lsZoom').addEventListener('click', () => zoomToFids([...selected]));
$('#lsDel').addEventListener('click', () => deleteSelected());
$('#lsAssign').addEventListener('change', e => { const v = +e.target.value; e.target.value = ''; if (v) assignClass(v); renderList(); });
$('#lsXmApply').addEventListener('click', () => {
  const ids = [...selected].filter(id => feats.get(id)?.cls !== ZONE_CLS), v = $('#lsXm').value.trim();
  if (!ids.length) { toast('Chưa chọn đối tượng.'); return; }
  pushUndo('ghi XACMINH', snap(ids));
  ids.forEach(id => { feats.get(id).xacminh = v; });
  changed(); renderObj(); renderList();
  toast(v ? `Đã ghi XACMINH cho ${ids.length} đối tượng.` : `Đã xóa XACMINH của ${ids.length} đối tượng.`, 'ok');
});

/* ============================== Khởi động ============================== */
(async function init(){
  $('#appVer').textContent = 'v' + APP_VERSION;
  applyTheme();
  renderAll(); showTab(document.querySelector(`.tabs [data-tab="${prefs.tab}"]`) ? prefs.tab : 'obj');
  const missing = Object.entries({vẽ: LIBS.pm, 'cắt vùng': LIBS.clip, GeoTIFF: LIBS.tiff, zip: LIBS.zip}).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) toast(`Chưa tải được thư viện: ${missing.join(', ')}. Kiểm tra kết nối Internet rồi tải lại trang.`, 'bad', 10000);
  await restore();
  if (typeof DQNA !== 'undefined') await DQNA.dayHetSangNhan().catch(e => console.warn('Không đẩy được ảnh chờ sang Gán nhãn', e));
  aicsLoadMeta();
  server = await detectServer();
  if (server) {
    $('#srvChip').hidden = false;
    $('#srvChip').textContent = server.local ? 'Máy chủ trên máy' : 'Máy chủ LAN';
    $('#srvChip').className = 'chip acc';
    renderModel();
    setupAppMode();
  }
})();

$('#lyZoneLock')?.addEventListener('click', () => datKhoaZone(!zoneKhoa()));
