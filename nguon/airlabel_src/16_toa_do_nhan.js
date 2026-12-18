/* ============================== Tọa độ vị trí của nhãn ==============================
   Bấm chọn một nhãn thì hiện tọa độ tâm nhãn: panel Đối tượng (toaDoNhanHTML) và chip nhỏ ngay trên bản đồ (capNhatToaDo).
   Tọa độ tính từ pixel qua geotransform đúng như khi xuất gói (exportGeo), nên khớp với shapefile trong QGIS.
   Ảnh có tọa độ giả (xem coordGia trong 5_ui.js) chỉ hiện X, Y của hệ ảnh, không hiện kinh vĩ độ vì không phải vị trí thật. */
var tdChip = null;
function nhanTam(geom){                                  // tâm theo diện tích của mảnh lớn nhất (pixel ảnh)
  const polys = polysOf(geom); if (!polys.length) return null;
  const p = polys.reduce((a, b) => polyArea(b) > polyArea(a) ? b : a), r = p[0];
  let A = 0, cx = 0, cy = 0;
  for (let i = 0, n = r.length - 1; i < n; i++) { const [x0, y0] = r[i], [x1, y1] = r[i + 1], c = x0 * y1 - x1 * y0; A += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; }
  if (Math.abs(A) < 1e-9) { const b = geomBBox(geom); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
  return [cx / (3 * A), cy / (3 * A)];
}
function nhanToaDo(r){
  if (!cur || !r) return null;
  const g = serialize(r).geom, c = nhanTam(g); if (!c) return null;
  const geo = exportGeo(cur), gt = gtOf(geo), xy = gtApply(gt, c), bb = geomBBox(g);
  const gia = coordGia(cur);
  let ll = null; try { if (!gia && geo.epsg && heDoiDuoc(geo.epsg)) ll = toWgs(geo.epsg, xy); } catch {}
  const t = geoThongSo(geo, cur.w, cur.h);
  return {px: c, xy, ll: ll && isFinite(ll[0]) && isFinite(ll[1]) ? ll : null, epsg: geo.epsg || null, gia,
    kich: t ? [(bb[2] - bb[0]) * t.mx, (bb[3] - bb[1]) * t.my] : null, bb};
}
const tdLL = ll => `${soVN(Math.abs(ll[1]), 5)}° ${ll[1] >= 0 ? 'B' : 'N'}, ${soVN(Math.abs(ll[0]), 5)}° ${ll[0] >= 0 ? 'Đ' : 'T'}`;
const tdXY = (t, d = 2) => `X ${soVN(t.xy[0], d)} · Y ${soVN(t.xy[1], d)}`;
function toaDoNhanHTML(r){
  const t = nhanToaDo(r); if (!t) return '';
  const g = geoThongSo(exportGeo(cur), cur.w, cur.h), geog = g?.geog;
  return `<dl class="kv" id="tdNhan"><dt>Tâm nhãn</dt><dd class="mono">${t.ll ? tdLL(t.ll) : t.gia ? '<span class="chip warn">tọa độ giả, không phải vị trí thật</span>' : 'ảnh chưa có tọa độ'}</dd>
    ${t.epsg ? `<dt>EPSG:${t.epsg}</dt><dd class="mono">${geog ? `${soVN(t.xy[0], 6)}° · ${soVN(t.xy[1], 6)}°` : tdXY(t)}</dd>` : ''}
    <dt>Pixel</dt><dd class="mono">x ${soVN(t.px[0], 1)} · y ${soVN(t.px[1], 1)}</dd>
    ${t.kich ? `<dt>Khung bao</dt><dd>${doDaiVN(t.kich[0])} × ${doDaiVN(t.kich[1])}</dd>` : ''}</dl>
    <div class="row"><button class="btn ghost" type="button" data-do="copyll" title="Chép tọa độ tâm nhãn vào bộ nhớ tạm">Sao chép tọa độ</button></div>`;
}
function saoChepToaDo(){
  const r = selected.size === 1 ? feats.get([...selected][0]) : null, t = r && nhanToaDo(r); if (!t) return;
  const txt = t.ll ? `${t.ll[1].toFixed(6)}, ${t.ll[0].toFixed(6)}` : `${t.xy[0].toFixed(2)}, ${t.xy[1].toFixed(2)}`;
  const xong = () => toast(`Đã chép ${t.ll ? 'vĩ độ, kinh độ' : 'X, Y'}: ${txt}`, 'ok');
  (navigator.clipboard?.writeText ? navigator.clipboard.writeText(txt) : Promise.reject()).then(xong).catch(() => {
    const a = document.createElement('textarea'); a.value = txt; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select();
    try { document.execCommand('copy'); xong(); } catch { toast(txt, 'warn', 8000); } a.remove();
  });
}
/* Chip tọa độ trên bản đồ: chỉ khi đúng một nhãn đang chọn */
var tdTimer = null;
function capNhatToaDo(){ clearTimeout(tdTimer); tdTimer = setTimeout(veChipToaDo, 40); }
function xoaChipToaDo(){ clearTimeout(tdTimer); if (tdChip) { try { map.removeLayer(tdChip); } catch {} tdChip = null; } }
function veChipToaDo(){
  xoaChipToaDo();
  if (!cur || tool !== 'select' || selected.size !== 1) return;
  const r = feats.get([...selected][0]), t = r ? nhanToaDo(r) : null; if (!r || !t) return;
  const txt = t.ll ? tdLL(t.ll) : t.gia ? `x ${soVN(t.px[0], 0)} · y ${soVN(t.px[1], 0)} px (tọa độ giả)` : `x ${soVN(t.px[0], 0)} · y ${soVN(t.px[1], 0)} px`;
  tdChip = L.marker(toLL(t.px), {pane: 'namePane', interactive: false, keyboard: false,
    icon: L.divIcon({className: 'lbl-td', iconSize: null, html: `<span>${esc(txt)}</span>`})}).addTo(map);
}
map.on('pm:drawstart', () => capNhatToaDo());
