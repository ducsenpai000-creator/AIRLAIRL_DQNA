/* ============================== Gợi ý gộp ngay tại chỗ nối ==============================
   Khi chọn một vùng (hoặc vừa vẽ xong một vùng), mỗi vùng CÙNG LỚP đang chạm, chồng lên hoặc chỉ cách nó một khe rất nhỏ
   có một nút "Gộp" đặt ngay chỗ nối. Bấm nút là gộp hai vùng, không cần Shift + bấm hay sang tab Đối tượng.
   Tọa độ: pixel ảnh, y hướng xuống. */
var mhLayer = null, mhTimer = null, mhFocus = null, mhList = [];
map.createPane('mergePane').style.zIndex = 660;
function scheduleMergeHints(){ clearTimeout(mhTimer); mhTimer = setTimeout(refreshMergeHints, 90); }
function mhTarget(){
  if (!cur || !prefs.lyLab) return null;
  const moi = mhFocus != null && feats.has(mhFocus) ? mhFocus : null;
  if (tool === 'select') return selected.size === 1 ? [...selected][0] : selected.size ? null : moi;
  // vừa vẽ xong mà vẫn ở công cụ vẽ liên tục (D): gợi ý cho vùng vừa vẽ, ẩn khi bắt đầu đặt đỉnh vùng tiếp theo
  if (tool === 'poly' && !drawInProgress()) return moi;
  return null;
}
const mhTol = () => 0.5;                                 // chỉ vùng chạm hoặc đè nhau (khe hở không tính), gộp thuần, không tô thêm
const mhRings = g => polysOf(g).flat();
function mhBox(rings){
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  rings.forEach(r => r.forEach(([x, y]) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }));
  return [x0, y0, x1, y1];
}
const mhHit = (a, b, t) => a[0] <= b[2] + t && b[0] <= a[2] + t && a[1] <= b[3] + t && b[1] <= a[3] + t;
function mhClosest(p, rings, t){                          // điểm gần nhất trên biên các vòng (chỉ xét cạnh trong tầm t)
  let best = null, bd = t * t;
  for (const r of rings) for (let i = 0; i + 1 < r.length; i++) {
    const a = r[i], b = r[i + 1];
    if (p[0] < Math.min(a[0], b[0]) - t || p[0] > Math.max(a[0], b[0]) + t || p[1] < Math.min(a[1], b[1]) - t || p[1] > Math.max(a[1], b[1]) + t) continue;
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
    const k = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
    const q = [a[0] + k * dx, a[1] + k * dy], d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    if (d <= bd) { bd = d; best = q; }
  }
  return best && {q: best, d: Math.sqrt(bd)};
}
/* Các đỉnh của vùng A nằm sát biên vùng B; với hai đỉnh liền nhau cùng sát thì dựng tứ giác lấp khe giữa hai biên. */
function mhContacts(ringsA, ringsB, boxB, t, pts, bridges){
  for (const r of ringsA) {
    const n = r.length - 1; if (n < 3) continue;          // vòng khép kín: đỉnh cuối trùng đỉnh đầu
    const c = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      const p = r[i];
      if (p[0] < boxB[0] - t || p[0] > boxB[2] + t || p[1] < boxB[1] - t || p[1] > boxB[3] + t) continue;
      const h = mhClosest(p, ringsB, t); if (h) { c[i] = h; pts.push([(p[0] + h.q[0]) / 2, (p[1] + h.q[1]) / 2]); }
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; if (!c[i]) continue;
      if (c[j]) { if (c[i].d > 0.01 || c[j].d > 0.01) bridges.push([r[i], r[j], c[j].q, c[i].q, r[i]]); }
      else if (!c[(i + n - 1) % n]) {                     // đỉnh chạm đơn lẻ: cầu nối mảnh rộng 2 px
        const p = r[i], q = c[i].q, d = c[i].d;
        if (d < 0.5) bridges.push([[p[0] - 1, p[1] - 1], [p[0] + 1, p[1] - 1], [p[0] + 1, p[1] + 1], [p[0] - 1, p[1] + 1], [p[0] - 1, p[1] - 1]]);
        else { const nx = -(q[1] - p[1]) / d, ny = (q[0] - p[0]) / d;
          bridges.push([[p[0] + nx, p[1] + ny], [q[0] + nx, q[1] + ny], [q[0] - nx, q[1] - ny], [p[0] - nx, p[1] - ny], [p[0] + nx, p[1] + ny]]); }
      }
    }
  }
}
/* Chỗ nối của hai vùng: điểm đặt nút + các vòng lấp khe. null nếu không chạm. */
function mhJoin(ga, gb, t){
  const ra = mhRings(ga), rb = mhRings(gb), ba = mhBox(ra), bb = mhBox(rb);
  if (!mhHit(ba, bb, t)) return null;
  const pts = [], bridges = [];
  mhContacts(ra, rb, bb, t, pts, bridges);
  mhContacts(rb, ra, ba, t, pts, bridges);
  if (!pts.length && mhHit(ba, bb, 0)) {                  // chồng lên nhau mà không đỉnh nào sát biên (vùng này nằm gọn trong vùng kia)
    let inter = [];
    try { inter = polygonClipping.intersection(polysOf(ga), polysOf(gb)); } catch {}
    const big = inter.sort((a, b) => polyArea(b) - polyArea(a))[0];
    if (big && polyArea(big) > 0.5) pts.push(...big[0]);
  }
  if (!pts.length) return null;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  // giữa đoạn nối nếu tâm cụm nằm sát biên cả hai vùng (cạnh chung thẳng); không thì điểm nối gần tâm cụm nhất
  const at = mhClosest([mx, my], ra, t) && mhClosest([mx, my], rb, t) ? [mx, my]
    : pts.reduce((a, p) => (p[0] - mx) ** 2 + (p[1] - my) ** 2 < (a[0] - mx) ** 2 + (a[1] - my) ** 2 ? p : a);
  return {at, bridges};
}
function refreshMergeHints(){
  if (!mhLayer) mhLayer = L.layerGroup().addTo(map);
  mhLayer.clearLayers(); mhList = [];
  const fid = mhTarget(), r = fid != null && feats.get(fid);
  if (!r || r.khoa || r.an || isBox(r) || hiddenCls.has(r.cls) || !LIBS.clip) return;
  const t = mhTol(), ga = serialize(r).geom, b0 = r.layer.getBounds();
  const bA = L.latLngBounds([b0.getSouth() - t, b0.getWest() - t], [b0.getNorth() + t, b0.getEast() + t]);   // nới đúng bằng khe cho phép
  feats.forEach(o => {
    if (o.fid === fid || o.cls !== r.cls || o.khoa || o.an || isBox(o) || hiddenCls.has(o.cls) || !bA.intersects(o.layer.getBounds())) return;
    const j = mhJoin(ga, serialize(o).geom, t); if (!j) return;
    mhList.push({a: fid, b: o.fid, ...j});
  });
  const c = clsByNum(r.cls), name = r.cls === ZONE_CLS ? 'ranh giới sân bay' : c ? c.name : 'chưa gán lớp';
  mhList.forEach(m => {
    const mk = L.marker(toLL(m.at), {pane: 'mergePane', keyboard: false, riseOnHover: true,
      icon: L.divIcon({className: 'mh-chip', iconSize: null,
        html: `<button type="button" title="Gộp với vùng #${m.b} (cùng lớp ${esc(name)})${mhList.length === 1 ? '. Phím J' : ''}"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 3h5v4h2V3h5M2 13h5V9h2v4h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>Gộp</button>`})});
    mk.on('click', e => { L.DomEvent.stopPropagation(e); mhHover(m, false); mergeSelected([m.a, m.b]); });
    mk.on('mouseover', () => mhHover(m, true));
    mk.on('mouseout', () => mhHover(m, false));
    mk.addTo(mhLayer);
  });
}
/* Rê chuột lên nút: tô đậm vùng sẽ được gộp vào. */
function mhHover(m, on){
  const o = feats.get(m.b); if (!o) return;
  if (on) o.layer.setStyle({weight: 3, dashArray: '6 4', fillOpacity: Math.min(0.6, (prefs.fill || 0.3) + 0.25)}); else restyle(o);
}
map.on('zoomend', scheduleMergeHints);
map.on('pm:drawstart', e => e.workingLayer?.on('pm:vertexadded', () => { if (mhLayer) mhLayer.clearLayers(); mhList = []; }));
