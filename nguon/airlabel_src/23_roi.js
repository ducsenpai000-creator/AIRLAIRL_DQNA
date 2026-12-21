/* ============================== Model ROI sân bay (airport_roi_onnx, bench_v1) ==============================
   Khoanh ranh giới sân bay + đường băng + đường lăn. Model ~460 MB tải một lần (nút "Tải model ROI", app_server.py/roi_model.py), chạy bằng Python
   riêng tải kèm model (GPU DirectML nếu có, không thì CPU). Gửi ảnh đang mở lên máy chủ cục bộ (/api/al/roi), nhận toạ độ pixel, vào như AI vẽ sẵn
   (src 'ai', ghi chú "[ROI model] cần rà"), một bước hoàn tác; lần chạy sau thay vùng ROI cũ chưa sửa tay. */
const ROI = {busy: false, info: null, timer: null, daTuTai: false, truoc: ''};
async function roiTai(){
  clearTimeout(ROI.timer);
  if (!(typeof IN_APP !== 'undefined' && IN_APP)) return;
  try { ROI.info = await (await fetch('/api/app/roi', {cache: 'no-store'})).json(); } catch { ROI.info = null; }
  renderRoi();
  const i = ROI.info;
  if (i?.trang_thai === 'dang_tai') ROI.timer = setTimeout(roiTai, 1500);
  /* Máy chưa có model/Python ROI thì tự tải một lần khi mở app (duyệt thư mục cũ trước, có sẵn thì khỏi tải); tải xong thì tự chạy ROI cho ảnh đang mở, không hỏi. */
  else if (i && i.co_the_tai && !i.co && i.trang_thai === 'chua_tai' && !ROI.daTuTai && !(window.AIRLABEL_APP && window.AIRLABEL_APP.khong_tu_tai_roi)) { ROI.daTuTai = true; roiBatDauTai(); }
  if (ROI.truoc === 'dang_tai' && i?.trang_thai === 'co') {
    toast('Model ROI đã sẵn sàng.', 'good', 5000);
    if (cur && !ROI.busy) runRoi();
  }
  ROI.truoc = i?.trang_thai || '';
}
function renderRoi(){
  const s = document.getElementById('roiSec'), i = ROI.info; if (!s) return;
  if (!i || i.trang_thai === 'khong_ho_tro' || !i.co_the_tai) { s.hidden = true; return; }      // máy không có Python và cũng không có gói Python để tải thì không hiện khung ROI
  s.hidden = false;
  const msg = document.getElementById('roiMsg'), bt = document.getElementById('btnRoi'), tai = document.getElementById('btnRoiTai');
  const co = !!i.co;
  tai.hidden = co || i.trang_thai === 'dang_tai'; bt.hidden = !co;
  bt.disabled = !cur || ROI.busy || !i.co_python;
  if (i.trang_thai === 'dang_tai') msg.textContent = `Đang tải model ROI… ${i.phan_tram || 0}%`;
  else if (i.trang_thai === 'loi') { msg.textContent = i.loi || 'Chưa tải được model ROI.'; tai.textContent = 'Thử lại'; }
  else if (!co) { msg.textContent = `Cần tải model ROI một lần (~${i.dung_luong_mb || 560} MB, gồm cả Python chạy model).`; tai.textContent = 'Tải model ROI'; }
  else msg.textContent = 'Khoanh ranh giới sân bay, đường băng, đường lăn. Chạy GPU nếu có, không thì CPU.';
}
async function roiBatDauTai(){
  try { await fetch('/api/app/roi/tai', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}}); } catch {}
  setTimeout(roiTai, 500);
}
async function runRoi(){
  if (!cur || ROI.busy) return;
  const img = cur, blob = img.blob || await IDB.get('blob', img.id);
  if (!blob) { toast('Không còn ảnh gốc của ảnh này, hãy thêm lại file.', 'warn'); return; }
  ROI.busy = true; renderRoi();
  let gsd = 0;
  try { const ts = realGeo(img.geo) ? geoThongSo(img.geo, img.w, img.h) : null; if (ts && ts.mx > 0 && ts.my > 0) gsd = Math.sqrt(ts.mx * ts.my); } catch {}
  const t0 = performance.now();
  try {
    busy('Model ROI đang chạy', 0.1, img.id);
    const r = await fetch('/api/al/roi?gsd=' + gsd + '&id=' + encodeURIComponent(img.id), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}, body: blob});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.loi || `máy chủ trả lỗi ${r.status}`);
    if (cur !== img) { toast('Đã chuyển sang ảnh khác khi model ROI chạy xong, kết quả không được áp dụng.', 'warn', 7000); return; }
    const NOTE = '[ROI model] cần rà', ring = p => [...p, p[0]];
    const old = [...feats.values()].filter(r2 => r2.src === 'ai' && !r2.khoa && (r2.note || '').startsWith('[ROI model')).map(r2 => r2.fid);
    const before = snap(old); old.forEach(removeRec);
    let zoneMade = false, n = 0;
    const zp = (j.polygons || []).filter(p => p.length >= 3);
    if (zp.length && cfg.zone && ![...feats.values()].some(r2 => r2.cls === ZONE_CLS)) {
      const fid = nextFid(); before.push({fid, rec: null});
      const geom = zp.length === 1 ? {type: 'Polygon', coordinates: [ring(zp[0])]} : {type: 'MultiPolygon', coordinates: zp.map(p => [ring(p)])};
      register({fid, cls: ZONE_CLS, geom, src: 'ai', note: NOTE});
      if (cur.zone !== 'polygon') cur.zone = 'polygon';
      zoneMade = true;
    }
    for (const [key, code] of [['runway', 'DuongBang'], ['taxiway', 'DuongLan']]) {
      const c = cfg.classes.find(k => k.code === code); if (!c) continue;
      for (const p of (j[key] || [])) {
        if (p.length < 3) continue;
        const fid = nextFid(); before.push({fid, rec: null});
        if (register({fid, cls: c.num, geom: {type: 'Polygon', coordinates: [ring(p)]}, src: 'ai', note: NOTE})) n++;
      }
    }
    if (before.length) pushUndo('Model ROI', before);
    img.prelabel = {model: 'ROI bench_v1', luc: nowISO(), lop: ['DuongBang', 'DuongLan']};
    img.history.push({t: nowISO(), su_kien: 'ai_ve_san', model: 'ROI bench_v1', so_vung: n + (zoneMade ? 1 : 0), bo_xu_ly: j.bo_xu_ly || null});
    changedByAI(); renderAll();
    toast(`Model ROI: ${zoneMade ? 'có ranh giới sân bay, ' : (zp.length ? 'ảnh đã có ranh giới nên không vẽ thêm, ' : 'không tìm thấy sân bay, ')}${n} dải đường băng/đường lăn, `
      + `${Math.round((performance.now() - t0) / 1000)} giây bằng ${j.bo_xu_ly || 'CPU'}${gsd ? '' : ' (chưa biết m/px nên chạy 4 mức)'}. Độ lưỡng lự ${j.uncertain_pct ?? '?'}%. Rà và sửa trước khi xuất.`, n || zoneMade ? 'ok' : 'warn', 10000);
  } catch (err) {
    toast('Model ROI lỗi: ' + (err.message || err), 'bad', 10000);
  } finally { busy(null); ROI.busy = false; renderRoi(); }
}
document.getElementById('btnRoi')?.addEventListener('click', runRoi);
document.getElementById('btnRoiTai')?.addEventListener('click', roiBatDauTai);
setTimeout(roiTai, 1500);
