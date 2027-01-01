/* ============================== Model ROI sân bay (hai pha) ==============================
   Khoanh ranh giới sân bay, rồi vẽ đường băng, đường lăn, sân đỗ, đường giao thông trong ranh giới đó. Cần biết m/px của ảnh (GSD thật, không có thì GSD ước lượng; lệch khoảng 20% vẫn dùng được). Model ~450 MB tải một lần (nút "Tải model ROI", app_server.py/roi_model.py), chạy bằng Python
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
  else msg.textContent = 'Khoanh ranh giới sân bay, đường băng, đường lăn, sân đỗ, đường giao thông. Cần biết m/px của ảnh. Chạy GPU nếu có, không thì CPU.';
  let o = document.getElementById('roiVatO');
  if (i.co_vat && !o) {                                                   // model phát hiện thêm máy bay, xe: các lớp này nằm ngoài bộ 16 lớp
    o = document.createElement('label'); o.id = 'roiVatO'; o.style.cssText = 'display:flex;gap:6px;align-items:center;margin-top:6px';
    o.innerHTML = '<input type="checkbox" id="roiVat"> Gắn cả máy bay, xe (thêm lớp ngoài bộ 16)';
    msg.after(o);
    const c = o.querySelector('input'); c.checked = store.get('airlabel.roiVat') !== '0';
    c.addEventListener('change', () => store.set('airlabel.roiVat', c.checked ? '1' : '0'));
  }
}
const ROI_VAT = {MayBay: ['Máy bay', 17, '#00e5ff'], MayBayTrucThang: ['Máy bay trực thăng', 20, '#ffea00'], XeCon: ['Xe con', 22, '#ff4081'], XeTai: ['Xe tải', 23, '#76ff03']};
/* Lớp vật thể chỉ được thêm khi model thật sự phát hiện ra loại đó */
function roiLopVat(code){
  let c = cfg.classes.find(k => k.code === code);
  if (c) return c;
  const [name, muon, color] = ROI_VAT[code];
  let num = muon; while (cfg.classes.some(k => k.num === num) || num === cfg.nen) num++;
  c = Cl(num, code, name, 'B', 'bbox', 'khong', 4, color, 1, 0);
  cfg.classes.push(c); cfg.classes.sort((a, b) => a.num - b.num);
  if (cfg.preset !== 'custom') { cfg.base = cfg.preset; cfg.preset = 'custom'; }
  saveCfg();
  return c;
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
  let gsd = 0, gsdUoc = false;
  try { const ts = realGeo(img.geo) ? geoThongSo(img.geo, img.w, img.h) : null; if (ts && ts.mx > 0 && ts.my > 0) gsd = Math.sqrt(ts.mx * ts.my); } catch {}
  if (!(gsd > 0)) try { const u = window.dqnaGsdAnh ? window.dqnaGsdAnh(img.id) : null; if (u && u.gsd > 0) { gsd = u.gsd; gsdUoc = u.uoc; } } catch {}
  if (!(gsd > 0)) { toast('Model ROI cần biết m/px của ảnh. Ảnh này chưa có GSD: nhập GSD ở tab Chuẩn bị dữ liệu rồi bấm chạy lại.', 'warn', 9000); ROI.busy = false; renderRoi(); return; }
  const t0 = performance.now();
  try {
    busy('Model ROI đang chạy', 0.1, img.id);
    const r = await fetch('/api/al/roi?gsd=' + gsd + '&uoc=' + (gsdUoc ? 1 : 0) + '&vat=' + (document.getElementById('roiVat')?.checked ? 1 : 0) + '&id=' + encodeURIComponent(img.id), {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}, body: blob});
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
    const LOP = [['runway', 'DuongBang'], ['taxiway', 'DuongLan'], ['apron', 'BaiDoMayBay'], ['road', 'DuongGiaoThong']], dem = {};
    for (const [key, code] of LOP) {
      const c = cfg.classes.find(k => k.code === code); if (!c) continue;
      for (const p of (j[key] || [])) {
        if (!p.outer || p.outer.length < 3) continue;
        const fid = nextFid(); before.push({fid, rec: null});
        if (register({fid, cls: c.num, geom: {type: 'Polygon', coordinates: [ring(p.outer), ...(p.holes || []).filter(hh => hh.length >= 3).map(ring)]}, src: 'ai', note: NOTE})) { n++; dem[key] = (dem[key] || 0) + 1; }
      }
    }
    let nVat = 0;
    if (document.getElementById('roiVat')?.checked) for (const v of (j.vat || [])) {
      if (!ROI_VAT[v.lop]) continue;
      const c = roiLopVat(v.lop), fid = nextFid(); before.push({fid, rec: null});
      if (register({fid, cls: c.num, geom: {type: 'Polygon', coordinates: [ring(v.goc)]}, src: 'ai', note: NOTE, shape: 'rbox'})) nVat++;
    }
    if (before.length) pushUndo('Model ROI', before);
    img.prelabel = {model: 'ROI hai pha', luc: nowISO(), lop: LOP.map(x => x[1]), gsd_m: gsd};
    img.history.push({t: nowISO(), su_kien: 'ai_ve_san', model: 'ROI hai pha', so_vung: n + nVat + (zoneMade ? 1 : 0), gsd_m: gsd, bo_xu_ly: j.bo_xu_ly || null});
    changedByAI(); renderAll();
    toast(`Model ROI: ${zoneMade ? 'có ranh giới sân bay, ' : (zp.length ? 'ảnh đã có ranh giới nên không vẽ thêm, ' : 'không tìm thấy sân bay, ')}`
      + `${dem.runway || 0} đường băng, ${dem.taxiway || 0} đường lăn, ${dem.apron || 0} sân đỗ, ${dem.road || 0} đường giao thông, ${nVat ? nVat + ' máy bay/xe, ' : ''}`
      + `${Math.round((performance.now() - t0) / 1000)} giây bằng ${j.bo_xu_ly || 'CPU'}${gsdUoc ? ' (m/px là GSD ước lượng, có thể lệch)' : ''}. Rà và sửa trước khi xuất.`, n || nVat || zoneMade ? 'ok' : 'warn', 10000);
  } catch (err) {
    toast('Model ROI lỗi: ' + (err.message || err), 'bad', 10000);
  } finally { busy(null); ROI.busy = false; renderRoi(); }
}
document.getElementById('btnRoi')?.addEventListener('click', runRoi);
document.getElementById('btnRoiTai')?.addEventListener('click', roiBatDauTai);
setTimeout(roiTai, 1500);
