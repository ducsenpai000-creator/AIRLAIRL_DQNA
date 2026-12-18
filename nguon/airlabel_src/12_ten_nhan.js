/* ============================== Hiện tên nhãn trên từng vùng (nút Aa trên thanh công cụ, phím N) ==============================
   Mỗi vùng đủ lớn trên màn hình (≥ 50 px) có một nhãn chữ tên lớp đặt ở điểm nằm trong vùng; vẽ lại khi phóng, kéo, sửa. */
let namesLayer = null, namesTimer = null;
map.createPane('namePane').style.zIndex = 640;
map.getPane('namePane').style.pointerEvents = 'none';
function renderNamesBtn(){ const b = document.querySelector('[data-act="names"]'); if (b) b.setAttribute('aria-pressed', String(!!prefs.lyNames)); }
function toggleNames(on = !prefs.lyNames){
  prefs.lyNames = on; savePrefs(); renderNamesBtn(); refreshNames();
  toast(`Tên nhãn trên vùng: ${on ? 'hiện' : 'ẩn'} (phím N)`);
}
function scheduleNames(){ clearTimeout(namesTimer); namesTimer = setTimeout(refreshNames, 120); }
/* Điểm nằm trong vòng ngoài: tâm khung nếu nằm trong, không thì giữa đoạn cắt dài nhất của đường ngang qua tâm */
function interiorLatLng(ring, b){
  const c = b.getCenter(), y = c.lat, xs = [];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], p = ring[j];
    if ((a.lat > y) !== (p.lat > y)) {
      const x = a.lng + (y - a.lat) / (p.lat - a.lat) * (p.lng - a.lng); xs.push(x);
      if (x > c.lng) inside = !inside;
    }
  }
  if (inside) return c;
  xs.sort((m, n) => m - n);
  let best = null;
  for (let k = 0; k + 1 < xs.length; k += 2) if (!best || xs[k + 1] - xs[k] > best[1] - best[0]) best = [xs[k], xs[k + 1]];
  return best ? L.latLng(y, (best[0] + best[1]) / 2) : ring[0];
}
function refreshNames(){
  if (!namesLayer) namesLayer = L.layerGroup().addTo(map);
  namesLayer.clearLayers();
  if (!prefs.lyNames || !cur || !prefs.lyLab) return;
  const view = map.getBounds().pad(0.1); let n = 0;
  feats.forEach(r => {
    if (n >= 400 || hiddenCls.has(r.cls) || (r.an && !selected.has(r.fid)) || !r.layer.getBounds) return;
    const b = r.layer.getBounds(); if (!b.isValid() || !view.intersects(b)) return;
    const p1 = map.latLngToContainerPoint(b.getNorthWest()), p2 = map.latLngToContainerPoint(b.getSouthEast());
    if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 50) return;
    let lls = r.layer.getLatLngs(); while (Array.isArray(lls[0]) && Array.isArray(lls[0][0])) lls = lls[0];
    const ring = Array.isArray(lls[0]) ? lls[0] : lls; if (ring.length < 3) return;
    const c = clsByNum(r.cls), col = r.cls === ZONE_CLS ? '#f97316' : c ? c.color : '#94a3b8';
    const name = r.cls === ZONE_CLS ? 'Ranh giới sân bay' : c ? c.name : 'Chưa gán lớp';
    L.marker(interiorLatLng(ring, b), {pane: 'namePane', interactive: false, keyboard: false,
      icon: L.divIcon({className: 'lbl-name', iconSize: null, html: `<span style="--c:${col}">${r.khoa ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-1px;margin-right:4px" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>' : ''}${esc(name)}${r.src === 'ai' ? ' <i>AI</i>' : ''}</span>`})}).addTo(namesLayer);
    n++;
  });
}
map.on('zoomend moveend', () => { if (prefs.lyNames) scheduleNames(); });
document.querySelector('#tools').addEventListener('click', e => { if (e.target.closest('[data-act="names"]')) toggleNames(); });
renderNamesBtn();
