/* ============================== AeroField v3 ==============================
   Gói suy luận Python + ONNX Runtime ở <thư mục cài>\aerofield, tải một lần từ Releases khi bấm "Tải AeroField" (xem app_server.py, lớp Aero).
   Gửi ảnh TIF đang mở lên máy chủ trên máy, nhận GeoJSON theo pixel: ranh giới SanBay + DuongBang, DuongLan, DuongGiaoThong, BaiDoMayBay.
   Kết quả vào như AI vẽ sẵn (src 'ai', ghi chú "[AeroField v3] cần rà", một bước hoàn tác); lần chạy sau thay vùng AeroField cũ chưa sửa tay.
   Chỉ gán trong ranh giới sân bay (aiGioiHan), không vẽ đè ranh giới đã có. */
const AERO = {co: false, busy: false, info: null, timer: null};
/* Trạng thái: co (chạy được) | chua_tai (bấm Tải AeroField, khoảng 385 MB, một lần) | dang_tai | loi (thử lại) | khong_ho_tro (máy không hợp) */
async function aeroTai(){
  clearTimeout(AERO.timer);
  if (!(typeof IN_APP !== 'undefined' && IN_APP)) return;
  try { AERO.info = await (await fetch('/api/app/aerofield', {cache: 'no-store'})).json(); AERO.co = !!AERO.info.co; } catch { AERO.info = null; AERO.co = false; }
  renderAero();
  if (AERO.info?.trang_thai === 'dang_tai') AERO.timer = setTimeout(aeroTai, 1500);
}
function renderAero(){
  const s = document.getElementById('aeroSec'); if (!s) return;
  const i = AERO.info, tt = i?.trang_thai;
  s.hidden = !i || tt === 'khong_ho_tro';
  const msg = document.getElementById('aeroTai'), bt = document.getElementById('btnAeroTai'), b = document.getElementById('btnAero');
  if (!msg || !bt || !b) return;
  b.hidden = tt !== 'co'; bt.hidden = !(tt === 'chua_tai' || tt === 'loi' || (tt === 'co' && i.nang_cap));
  msg.hidden = (tt === 'co' && !i.nang_cap) || !i;
  if (tt === 'co' && i.nang_cap) { msg.textContent = 'Có bản GPU (~90 MB)'; bt.textContent = 'Nâng cấp'; }
  const gr = document.getElementById('aeroGpuRow'), gc = document.getElementById('aeroGpu');
  if (gr && gc) {
    gr.hidden = !(tt === 'co' && i.gpu_ho_tro);
    gc.checked = !!i.gpu_bat; gc.disabled = AERO.busy;
    const mac = (i.nen_tang || '').startsWith('mac');
    document.getElementById('aeroGpuInfo').textContent = i.gpu_hong ? ' · GPU lỗi, đang dùng CPU' : i.bo_xu_ly ? ` · ${i.bo_xu_ly}` : '';
  }
  if (tt === 'chua_tai') { msg.textContent = `~${i.dung_luong_mb || 385} MB`; bt.textContent = 'Tải AeroField'; }
  else if (tt === 'dang_tai') { msg.textContent = `Đang tải (${i.phan_tram || 0}%)`; bt.hidden = true; }
  else if (tt === 'loi') { msg.textContent = i.loi || 'Chưa tải được AeroField.'; bt.textContent = 'Thử lại'; }
  b.disabled = !cur || AERO.busy;
}
async function aeroBatDauTai(){
  try { await fetch('/api/app/aerofield/tai', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}}); } catch {}
  setTimeout(aeroTai, 500);
}
async function runAero(){
  if (!cur || AERO.busy) return;
  const img = cur, blob = img.blob || await IDB.get('blob', img.id);
  if (!blob) { toast('Không còn ảnh gốc của ảnh này, hãy thêm lại file.', 'warn'); return; }
  AERO.busy = true; renderAero();
  const poll = setInterval(async () => {
    try { const t = (await (await fetch('/api/app/aerofield', {cache: 'no-store'})).json()).tien_do || {}; if (t.dang) busy('AeroField đang chạy', Math.max(0.05, t.pct || 0), t.msg || ''); } catch {}
  }, 1200);
  const t0 = performance.now();
  try {
    busy('AeroField đang gửi ảnh', 0.03, img.id);
    const r = await fetch('/api/al/aerofield?id=' + encodeURIComponent(img.id), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}, body: blob});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.loi || `máy chủ trả lỗi ${r.status}`);
    if (cur !== img) { toast('Đã chuyển sang ảnh khác khi AeroField chạy xong, kết quả không được áp dụng.', 'warn', 7000); return; }
    const fs = (j.geojson_pixel?.features || []).filter(f => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'));
    const old = [...feats.values()].filter(r2 => r2.src === 'ai' && !r2.khoa && (r2.note || '').startsWith('[AeroField')).map(r2 => r2.fid);
    const before = snap(old); old.forEach(removeRec);
    let zoneMade = false;
    const zf = fs.find(f => f.properties?.class_name === 'SanBay');
    if (zf && cfg.zone && ![...feats.values()].some(r2 => r2.cls === ZONE_CLS)) {
      const fid = nextFid(); before.push({fid, rec: null});
      register({fid, cls: ZONE_CLS, geom: zf.geometry, src: 'ai', note: '[AeroField v3] cần rà'});
      if (cur.zone !== 'polygon') cur.zone = 'polygon';
      zoneMade = true;
    }
    const gh = aiGioiHan(); let n = 0, ngoai = 0, boQua = 0; const dem = {};
    fs.forEach(f => {
      const code = f.properties?.class_name; if (code === 'SanBay') return;
      const c = cfg.classes.find(k => k.code === code);
      if (!c || c.geom === 'bbox' || aiForbidden(c)) { boQua++; return; }
      const geom = aiCatTrongRanh(f.geometry, gh); if (!geom) { ngoai++; return; }
      const fid = nextFid(); before.push({fid, rec: null});
      if (register({fid, cls: c.num, geom, src: 'ai', note: '[AeroField v3] cần rà'})) { n++; dem[code] = (dem[code] || 0) + 1; }
    });
    if (before.length) pushUndo('AeroField', before);
    img.prelabel = {model: 'AeroField v3', luc: nowISO(), lop: Object.keys(dem)};
    img.history.push({t: nowISO(), su_kien: 'ai_ve_san', model: 'AeroField v3', so_vung: n + (zoneMade ? 1 : 0), bo_xu_ly: j.bo_xu_ly || null});
    changedByAI(); renderAll();
    const sec = Math.round((performance.now() - t0) / 1000), rp = j.report || {};
    toast(`AeroField vẽ sẵn ${n} vùng${zoneMade ? ' và ranh giới sân bay' : ''} trong ${sec} giây (${j.bo_xu_ly || 'CPU'}${rp.effective_gsd_m ? `, ${nf1.format(rp.effective_gsd_m)} m/px` : ''}).${j.ghi_chu ? ' ' + j.ghi_chu + '.' : ''}`
      + (old.length ? ` Thay ${old.length} vùng AeroField cũ.` : '') + (ngoai ? ` Bỏ ${ngoai} vùng ngoài ranh giới.` : '') + (boQua ? ` Bỏ ${boQua} vùng không khớp bộ lớp.` : '') + ' Rà và sửa từng vùng trước khi chốt.', n || zoneMade ? 'ok' : 'warn', 9000);
  } catch (err) {
    toast('AeroField lỗi: ' + (err.message || err), 'bad', 10000);
  } finally { clearInterval(poll); busy(null); AERO.busy = false; renderAero(); }
}
document.getElementById('btnAero')?.addEventListener('click', runAero);
document.getElementById('btnAeroTai')?.addEventListener('click', aeroBatDauTai);
document.getElementById('aeroGpu')?.addEventListener('change', async e => {
  try { AERO.info = await (await fetch('/api/app/aerofield/gpu?bat=' + (e.target.checked ? 1 : 0), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}})).json(); } catch {}
  renderAero(); toast(e.target.checked ? 'Đã bật GPU cho AeroField (nếu máy có).' : 'AeroField sẽ chạy bằng CPU.', 'ok');
});
setTimeout(aeroTai, 1500);
