/* ============================== Chọn kênh ảnh nhiều kênh (Sentinel-2 …) ==============================
   Có trong bản công khai từ 1.9.6.
   Ảnh TIF từ 3 kênh trở lên (3 kênh: đảo hoặc xem riêng từng kênh): chọn 3 kênh hiện thành Đỏ-Lục-Lam (tổ hợp có sẵn cho Sentinel-2 theo tên kênh trong file,
   hoặc tự chọn). Ảnh trên 8 bit giãn màu theo 2–98% giá trị, bỏ giá trị 0/nodata. Chỉ đổi hình hiển thị (và ảnh AI/SAM nhìn);
   nhãn không đổi, gói xuất vẫn giữ nguyên file TIF gốc đủ kênh. Lựa chọn lưu theo từng ảnh (img.kenh). */
const KenhAnh = (() => {
  const TO_HOP = [
    {id: 'that', ten: 'Màu thật', b: ['4', '3', '2']},
    {id: 'hn', ten: 'Hồng ngoại', b: ['8', '4', '3']},
    {id: 'swir', ten: 'SWIR', b: ['12', '8A', '4']},
    {id: 'nn', ten: 'Nông nghiệp', b: ['11', '8', '2']},
  ];
  // Tên kênh GDAL ghi trong thẻ GDALMetadata: <Item name="DESCRIPTION" sample="3" role="description">B04_red_665nm</Item>
  function tenKenh(im, spp){
    const s = String(im.fileDirectory?.GDAL_METADATA || im.fileDirectory?.GDALMetadata || ''), ten = Array(spp).fill('');
    for (const m of s.matchAll(/<Item\b([^>]*)>([^<]*)<\/Item>/g)) {
      if (!/name="DESCRIPTION"/.test(m[1])) continue;
      const k = +(m[1].match(/sample="(\d+)"/) || [])[1];
      if (k >= 0 && k < spp) ten[k] = m[2].trim();
    }
    return ten;
  }
  const maS2 = t => { const m = /^B0?(\d{1,2}A?)(?![0-9])/i.exec(t || ''); return m ? m[1].toUpperCase() : null; };
  // Ảnh ghi tên kênh theo màu (NAIP, ảnh hàng không R-G-B-NIR): màu thật và hồng ngoại giả màu
  const VAI = [['r', /^(red|r|rot|rouge|rojo)\b|red/i], ['g', /^(green|g|grün|vert|verde)\b|green/i], ['b', /^(blue|b|blau|bleu|azul)\b|blue/i], ['n', /nir|near.?infra|infrarot|infrarouge|^n$/i]];
  const toHopMau = ten => {
    const v = Object.fromEntries(VAI.map(([k, re]) => [k, ten.findIndex(t => re.test(t))]));
    return [{id: 'that', ten: 'Màu thật', kenh: [v.r, v.g, v.b]}, {id: 'hn', ten: 'Hồng ngoại', kenh: [v.n, v.r, v.g]}].filter(t => t.kenh.every(i => i >= 0));
  };
  const toHopCo = ten => { const ma = ten.map(maS2); const s2 = TO_HOP.map(t => ({...t, kenh: t.b.map(x => ma.indexOf(x))})).filter(t => t.kenh.every(i => i >= 0)); return s2.length ? s2 : toHopMau(ten); };
  const hopLe = (c, spp) => Array.isArray(c) && c.length === 3 && c.every(i => Number.isInteger(i) && i >= 0 && i < spp);

  function chon(im, spp, is8, img, mac){
    if (spp < 3) return {...mac, kenh: null};
    const ten = tenKenh(im, spp), toHop = spp === 3 ? [] : toHopCo(ten);          // ảnh 3 kênh (R-G-B): chỉ có "Kênh 1-2-3" và tự chọn (đảo kênh, xem riêng từng kênh)
    const c = hopLe(img?.kenh, spp) ? img.kenh : (toHop[0]?.kenh || [0, 1, 2]);
    const kenh = {spp, ten, toHop, chon: c.slice()};
    if ((mac.coAlpha || spp === 3) && c.join() === '0,1,2') return {...mac, kenh};   // mặc định giữ nguyên cách vẽ ảnh như trước          // RGBA 8 bit thật (ExtraSamples = alpha): giữ kênh trong suốt
    const smp = [...new Set(c)];
    return {smp, idx: c.map(i => smp.indexOf(i)), coAlpha: false, kenh};
  }
  function gian(im, sm, idx){
    const nd = parseFloat(String(im.fileDirectory?.GDAL_NODATA ?? '').replace(/\0/g, ''));
    return idx.map(i => {
      const a = sm[i], v = new Float32Array(a.length); let n = 0;
      for (let j = 0; j < a.length; j++) { const x = a[j]; if (x !== 0 && x !== nd && Number.isFinite(x)) v[n++] = x; }
      if (!n) return [0, 1];
      const s = v.subarray(0, n).sort(), lo = s[Math.floor(n * 0.02)], hi = s[Math.min(n - 1, Math.floor(n * 0.98))];
      return [lo, hi > lo ? 255 / (hi - lo) : 1];
    });
  }

  // Giao diện: đầu bảng Lớp hiển thị, trên Sáng
  const hop = document.createElement('div');
  hop.innerHTML = `<label class="ly-sub" id="lyKenh" hidden>Kênh <select id="kenhToHop" aria-label="Tổ hợp kênh"></select></label>
    <div class="ly-sub" id="lyKenh3" hidden>${['R', 'G', 'B'].map((x, k) => `<span>${x}</span><select data-k="${k}" aria-label="Kênh hiện thành ${x}"></select>`).join('')}</div>`;
  $('#imgB').closest('label').before(...hop.children);
  const sel = $('#kenhToHop'), sel3 = $$('#lyKenh3 select');

  function hien(){
    const k = cur && curPixels?.id === cur.id ? curPixels.kenh : null;
    $('#lyKenh').hidden = $('#lyKenh3').hidden = !k;
    if (!k) return;
    const nhan = i => `${i + 1}${k.ten[i] ? ' · ' + k.ten[i] : ''}`;
    sel.innerHTML = k.toHop.map(t => `<option value="${t.id}">${esc(t.ten)}</option>`).join('') +
      `<option value="123">Kênh 1-2-3</option><option value="tu">Tự chọn</option>`;
    const khop = k.toHop.find(t => t.kenh.join() === k.chon.join());
    sel.value = khop ? khop.id : k.chon.join() === '0,1,2' ? '123' : 'tu';
    sel3.forEach((s, j) => { s.innerHTML = k.ten.map((_, i) => `<option value="${i}">${esc(nhan(i))}</option>`).join(''); s.value = k.chon[j]; s.title = nhan(k.chon[j]); });
  }

  let seq = 0;
  async function doi(c){
    const img = cur; if (!img || !curPixels?.kenh || c.join() === curPixels.kenh.chon.join()) return hien();
    img.kenh = c; persistState(img);
    const t = ++seq;
    busy('Đang đổi kênh ảnh', 0.3, img.name); await tick();
    try {
      if (!img.blob) img.blob = await IDB.get('blob', img.id);
      const d = await decodeImage(img.blob, img.name, img);
      if (cur !== img || t !== seq) return;
      const lon = img.w * img.h >= ANH_LON.mp && !!window.TileImg;
      const url = lon ? null : URL.createObjectURL(await canvasBlob(d.canvas));
      if (cur !== img || t !== seq) { if (url) URL.revokeObjectURL(url); return; }
      curPixels = {...d, id: img.id};
      const cu = overlay;
      if (lon) overlay = new TileImg(d.canvas, img.w, img.h, {pane: 'imgPane', opacity: prefs.lyImgOp});
      else {
        overlay = L.imageOverlay(url, [[-img.h, 0], [0, img.w]], {snapIgnore: true, pmIgnore: true, interactive: false, pane: 'imgPane', opacity: prefs.lyImgOp});
        overlay._url = url; overlay._baseUrl = url;
      }
      if (prefs.lyImg) overlay.addTo(map);
      if (cu) { map.removeLayer(cu); if (cu._baseUrl || cu._url) URL.revokeObjectURL(cu._baseUrl || cu._url); if (cu._adjUrl) URL.revokeObjectURL(cu._adjUrl); }
      applyImgAdjust(true); applySmooth();
      if (typeof samClear === 'function') samClear(true);                  // SAM phải mã hóa lại ảnh theo kênh mới
    } catch (err) { toast(`Không đổi được kênh ảnh: ${err.message || err}`, 'bad', 7000); }
    finally { if (t === seq) busy(null); hien(); }
  }
  sel.addEventListener('change', () => {
    const k = curPixels?.kenh; if (!k) return;
    const t = k.toHop.find(x => x.id === sel.value);
    if (t) doi(t.kenh); else if (sel.value === '123') doi([0, 1, 2]); else hien();
  });
  sel3.forEach(s => s.addEventListener('change', () => doi(sel3.map(x => +x.value))));
  return {chon, gian, hien};
})();
