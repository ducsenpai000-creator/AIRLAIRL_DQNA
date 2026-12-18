/* ============================== Khóa nhãn, ẩn nhãn nhanh, chọn lớp cho khoét lỗ ==============================
   Bấm chọn nhãn thì giữa phía trên bản đồ hiện thanh "tên nhãn + khóa + ẩn". Nhãn đã khóa (r.khoa) không bị sửa nút, xóa, gộp, tách, khoét lỗ, đổi lớp,
   không bị AI vẽ sẵn thay thế và không bị tự khoét theo nhãn khác; vẫn chọn, xem, ghi XACMINH/ghi chú được. Trạng thái lưu cùng nhãn (serialize).
   Nhãn đã ẩn (r.an) không vẽ trên bản đồ (thấy được nhãn nằm dưới, bấm xuyên qua được) nhưng vẫn nguyên dữ liệu và vẫn được xuất; chọn nó từ danh sách đối tượng
   thì hiện nét chấm mờ cùng thanh này để hiện lại. Ranh giới sân bay có khóa riêng (datKhoaZone): chọn được ranh giới thì thanh hiện nút "Khóa ranh giới". */
var knTimer = null;
const KN_SVG = d => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const KN_ICON = {
  on: KN_SVG('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  off: KN_SVG('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.6"/>'),
  an: KN_SVG('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><path d="M4 4l16 16"/>'),
  hien: KN_SVG('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
};
function capNhatKhoaNhan(){ clearTimeout(knTimer); knTimer = setTimeout(veKhoaNhan, 30); }
function veKhoaNhan(){
  const el = document.getElementById('nhanBar'); if (!el) return;
  const ids = [...selected].filter(i => feats.has(i));
  if (!cur || tool !== 'select' || !ids.length) { el.hidden = true; el.innerHTML = ''; return; }
  if (ids.length === 1) {
    const r = feats.get(ids[0]), zone = r.cls === ZONE_CLS, c = clsByNum(r.cls);
    const col = zone ? '#f97316' : c ? c.color : '#94a3b8', ten = zone ? 'Ranh giới sân bay' : c ? c.name : 'Chưa gán lớp', khoa = zone ? false : !!r.khoa;
    el.innerHTML = `<span class="dot" style="--c:${col}"></span><b title="${esc(ten)}">${esc(ten)}</b><span class="mono hint">#${r.fid}</span>`
      + (khoa ? '<span class="kn-khoa">đã khóa</span>' : '') + (r.an ? '<span class="kn-khoa">đang ẩn</span>' : '')
      + `<button type="button" class="btn" data-kn="${zone ? 'zone' : 'doi'}" aria-pressed="${khoa}" title="${zone ? 'Khóa ranh giới sân bay (Z)' : khoa ? 'Mở khóa để sửa nhãn này' : 'Khóa nhãn này: không sửa, xóa, gộp hay đổi lớp được'}">${khoa ? KN_ICON.off + 'Mở khóa nhãn' : KN_ICON.on + (zone ? 'Khóa ranh giới' : 'Khóa nhãn')}</button>`
      + (zone ? '' : `<button type="button" class="btn" data-kn="an" aria-pressed="${!!r.an}" title="${r.an ? 'Hiện lại nhãn này trên bản đồ' : 'Ẩn nhãn này khỏi bản đồ để thấy và bấm được nhãn nằm dưới (dữ liệu vẫn giữ nguyên)'}">${r.an ? KN_ICON.hien + 'Hiện nhãn' : KN_ICON.an + 'Ẩn nhãn'}</button>`);
  } else {
    const rs = ids.map(i => feats.get(i)).filter(r => r.cls !== ZONE_CLS), tatCa = rs.length && rs.every(r => r.khoa), anHet = rs.length && rs.every(r => r.an);
    if (!rs.length) { el.hidden = true; return; }
    el.innerHTML = `<b>Đang chọn ${ids.length} nhãn</b>${rs.some(r => r.khoa) ? `<span class="kn-khoa">${rs.filter(r => r.khoa).length} đã khóa</span>` : ''}${rs.some(r => r.an) ? `<span class="kn-khoa">${rs.filter(r => r.an).length} đang ẩn</span>` : ''}`
      + `<button type="button" class="btn" data-kn="doi">${tatCa ? KN_ICON.off + 'Mở khóa tất cả' : KN_ICON.on + 'Khóa tất cả'}</button>`
      + `<button type="button" class="btn" data-kn="an">${anHet ? KN_ICON.hien + 'Hiện tất cả' : KN_ICON.an + 'Ẩn tất cả'}</button>`;
  }
  el.hidden = false;
}
function doiKhoaNhan(ids, on){
  const rs = ids.map(i => feats.get(i)).filter(r => r && r.cls !== ZONE_CLS && !!r.khoa !== on);
  if (!rs.length) return;
  pushUndo(on ? 'khóa nhãn' : 'mở khóa nhãn', snap(rs.map(r => r.fid)));
  rs.forEach(r => { r.khoa = on; if (on && editingId === r.fid) stopEdit(); restyle(r); });
  if (typeof markDirty === 'function') markDirty();
  if (!on && rs.length === 1 && selected.size === 1 && prefs.nodes && tool === 'select') startEdit(rs[0].fid);
  renderMode(); renderObj(); scheduleList(); scheduleNames(); capNhatKhoaNhan();
  toast(on ? `Đã khóa ${rs.length} nhãn.` : `Đã mở khóa ${rs.length} nhãn.`, 'ok');
}
/* Ẩn / hiện từng nhãn. Ẩn xong nhãn còn đang chọn (nét chấm mờ), bỏ chọn thì biến mất khỏi bản đồ. */
function doiAnNhan(ids, on){
  const rs = ids.map(i => feats.get(i)).filter(r => r && r.cls !== ZONE_CLS && !!r.an !== on);
  if (!rs.length) return;
  pushUndo(on ? 'ẩn nhãn' : 'hiện nhãn', snap(rs.map(r => r.fid)));
  rs.forEach(r => { r.an = on; if (on && editingId === r.fid) stopEdit(); restyle(r); if (!on && !hiddenCls.has(r.cls) && !group.hasLayer(r.layer)) group.addLayer(r.layer); });
  if (typeof markDirty === 'function') markDirty();
  snapInvalidate(); renderMode(); renderObj(); scheduleList(); scheduleNames(); scheduleMergeHints(); capNhatKhoaNhan(); renderLayers();
  toast(on ? `Đã ẩn ${rs.length} nhãn: bỏ chọn là biến mất khỏi bản đồ. Hiện lại bằng chọn nhãn từ tab Danh sách, hoặc nút "Hiện nhãn đã ẩn" ở bảng Lớp hiển thị.` : `Đã hiện ${rs.length} nhãn.`, 'ok', on ? 6500 : 3000);
}
/* Hiện lại mọi nhãn đã ẩn trong ảnh đang mở (nút ở bảng Lớp hiển thị). */
function hienMoiNhan(){
  const ids = [...feats.values()].filter(r => r.an).map(r => r.fid);
  if (!ids.length) return;
  doiAnNhan(ids, false);
}
document.getElementById('nhanBar')?.addEventListener('click', e => {
  const b = e.target.closest('button[data-kn]'); if (!b) return;
  if (b.dataset.kn === 'thoat') { setTool('select'); return; }
  const ids = [...selected];
  if (b.dataset.kn === 'zone') { datKhoaZone(true); return; }
  const rs = ids.map(i => feats.get(i)).filter(r => r && r.cls !== ZONE_CLS);
  if (b.dataset.kn === 'an') { doiAnNhan(rs.map(r => r.fid), !(rs.length && rs.every(r => r.an))); return; }
  doiKhoaNhan(rs.map(r => r.fid), !(rs.length && rs.every(r => r.khoa)));
});
