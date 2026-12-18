/* ============================== Ảnh lớn: ảnh nền vẽ theo ô từ kim tự tháp thu nhỏ trong RAM ==============================
   Từ ANH_LON.mp trở lên (xem 1_core.js) app không mã hóa cả ảnh thành PNG nữa: mỗi ô 256 px của bản đồ được vẽ trực tiếp từ canvas
   của ảnh, lấy từ lớp thu nhỏ phù hợp với mức phóng (1/2, 1/4, 1/8… dựng một lần khi cần bằng cách thu nửa lớp trước), nên zoom ra xa
   vẫn mượt và không tốn thêm RAM đáng kể. Giá trị pixel của file TIF gốc không bị đụng tới: gói xuất vẫn chép đúng file gốc.
   Tọa độ nhãn vẫn là pixel của ảnh đầy đủ; hệ CRS.Simple của Leaflet: ô (x, y, z) phủ pixel ảnh [x·256/2^z, (x+1)·256/2^z). */
const TileImg = window.L ? L.GridLayer.extend({
  options: {tileSize: 256, noWrap: true, updateWhenIdle: false, updateInterval: 60, keepBuffer: 2, minZoom: -12, maxZoom: 12, maxNativeZoom: 2, interactive: false},
  initialize(canvas, w, h, opts, ts){
    L.GridLayer.prototype.initialize.call(this, Object.assign({bounds: L.latLngBounds([[-h, 0], [0, w]])}, opts));
    this._ts = ts || null;                                // nguồn ảnh theo ô (24_doc_nhanh.js): chỉ có lớp thu nhỏ 1/2, 1/4; mức 1:1 đọc ô của file khi cần
    this._lv = ts ? [null, ts.lv[0], ts.lv[1]] : [canvas]; this._w = w; this._h = h; this._luts = null; this._esTile = true;
  },
  maxLevel(){ return Math.max(0, Math.floor(Math.log2(Math.max(this._w, this._h) / 256))); },
  level(k){                                              // lớp thu nhỏ 1/2^k, dựng từ lớp k-1 khi lần đầu cần
    k = Math.min(Math.max(this._ts ? 1 : 0, k), this.maxLevel());
    for (let i = this._lv.length; i <= k; i++) {
      const p = this._lv[i - 1], c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(p.width / 2)); c.height = Math.max(1, Math.ceil(p.height / 2));
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(p, 0, 0, c.width, c.height); this._lv.push(c);
    }
    return this._lv[k];
  },
  thumb(){ let k = 0; while (k < this.maxLevel() && Math.max(this._w, this._h) / Math.pow(2, k) > 1024) k++; return this.level(k); },
  setLuts(l){ this._luts = l; this.redraw(); if (this._nen) this._nenVe(); },
  /* Nền thu nhỏ cả ảnh (cạnh dài ≤ 2048 px, lấy luôn lớp thu nhỏ sẵn có) nằm dưới các ô: lúc thu nhỏ bản đồ, phần mới lộ ra
     có ảnh ngay thay vì nền trống chờ ô mới vẽ xong. */
  _nenVe(){
    let k = 0; while (k < this.maxLevel() && Math.max(this._w, this._h) / Math.pow(2, k) > 2048) k++;
    let c = this.level(k);
    if (this._luts) {
      const d = document.createElement('canvas'); d.width = c.width; d.height = c.height;
      const g = d.getContext('2d', {willReadFrequently: true}); g.drawImage(c, 0, 0);
      const id = g.getImageData(0, 0, d.width, d.height), p = id.data, [a, b, e] = this._luts;
      for (let i = 0; i < p.length; i += 4) { if (!p[i + 3]) continue; p[i] = a[p[i]]; p[i + 1] = b[p[i + 1]]; p[i + 2] = e[p[i + 2]]; }
      g.putImageData(id, 0, 0); c = d;
    }
    const map = this._map;
    if (this._nen) { if (this._nen._image === c) return; if (this._nen._map) this._nen._map.removeLayer(this._nen); }
    this._nen = new LopCanvas(c, [[-this._h, 0], [0, this._w]], {pane: 'imgNenPane', interactive: false});
    if (map) this._nen.addTo(map);
  },
  onAdd(map){
    if (!map.getPane('imgNenPane')) { const p = map.createPane('imgNenPane'); p.style.zIndex = 240; p.style.pointerEvents = 'none'; }
    L.GridLayer.prototype.onAdd.call(this, map);
    if (this._nen) this._nen.addTo(map); else this._nenVe();
  },
  onRemove(map){ if (this._nen?._map) map.removeLayer(this._nen); L.GridLayer.prototype.onRemove.call(this, map); },
  getElement(){ return this.getContainer(); },
  // Không dùng hiệu ứng mờ dần của Leaflet (cần khung hình liên tục): ô nào vẽ xong hiện ngay, cửa sổ bị che hay thu nhỏ cũng không bị trống.
  _updateOpacity(){
    if (!this._map) return;
    L.DomUtil.setOpacity(this._container, this.options.opacity);
    let prune = false;
    for (const k in this._tiles) { const t = this._tiles[k]; if (!t.current || !t.loaded) continue; t.el.style.opacity = 1; if (!t.active) prune = true; t.active = true; }
    if (prune && !this._noPrune) this._pruneTiles();
  },
  createTile(coords, done){
    const t = document.createElement('canvas'); t.width = t.height = 256; t.className = 'tile-anh';
    const kt = (err) => { if (done) done(err || null, t); };            // Leaflet cần done() được gọi SAU khi ô đã được thêm: gọi ở khung hình kế
    const z = coords.z, lv = z < 0 ? Math.min(Math.floor(-z), this.maxLevel()) : 0, ts = this._ts, tuOLop = !(ts && lv === 0);
    const src = tuOLop ? this.level(lv) : null;
    const size = 256 / Math.pow(2, z) / Math.pow(2, lv);                  // cạnh ô tính theo pixel của lớp nguồn
    const sx = coords.x * size, sy = coords.y * size;
    const sw = tuOLop ? src.width : this._w, sh = tuOLop ? src.height : this._h;
    const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(sw, sx + size), y1 = Math.min(sh, sy + size);
    if (x1 <= x0 || y1 <= y0) { requestAnimationFrame(() => kt()); return t; }
    const g = t.getContext('2d', this._luts ? {willReadFrequently: true} : undefined);
    g.imageSmoothingEnabled = !document.getElementById('map')?.classList.contains('px-sharp'); g.imageSmoothingQuality = 'high';
    const dx = (x0 - sx) / size * 256, dy = (y0 - sy) / size * 256, dw = (x1 - x0) / size * 256, dh = (y1 - y0) / size * 256;
    const xong = () => {
      if (this._luts) {
        const id = g.getImageData(0, 0, 256, 256), d = id.data, [a, b, c] = this._luts;
        for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; d[i] = a[d[i]]; d[i + 1] = b[d[i + 1]]; d[i + 2] = c[d[i + 2]]; }
        g.putImageData(id, 0, 0);
      }
    };
    if (!tuOLop) {                                                        // ảnh theo ô, mức 1:1 trở lên: giải nén các ô của file rồi vẽ (bất đồng bộ)
      ts.ve(g, x0, y0, x1 - x0, y1 - y0, dx, dy, dw, dh).then(() => { xong(); kt(); }, e => kt(e));
      return t;
    }
    g.drawImage(src, x0, y0, x1 - x0, y1 - y0, dx, dy, dw, dh);
    xong();
    requestAnimationFrame(() => kt());
    return t;
  },
}) : null;
if (TileImg) window.TileImg = TileImg;

/* Bản xem trước nhẹ của ảnh (cạnh dài tối đa maxSide) cho hộp thoại định vị; ảnh nhỏ thì trả đúng ảnh đầy đủ. */
async function blobXemTruoc(canvas, maxSide = 4096){
  const m = Math.max(canvas.width, canvas.height);
  if (m <= maxSide || canvas.width * canvas.height < ANH_LON.mp) return canvasBlob(canvas);
  const s = maxSide / m, c = document.createElement('canvas'); c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, c.width, c.height);
  return canvasBlob(c);
}
