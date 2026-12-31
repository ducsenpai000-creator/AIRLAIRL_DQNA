/* ============================== AirLabel DQNA: nhận ảnh mọi định dạng + sổ nhận ảnh (CSV) ==============================
   Dành cho bên kiểm duyệt. Mọi ảnh đi vào qua addFiles (nút Thêm ảnh, Thư mục, thả file/thư mục) đều qua đây trước:
     1. Đọc metadata: TIF có tọa độ -> giữ nguyên file; ảnh khác (JPG, PNG, BMP, GIF, WebP, AVIF) hoặc TIF thiếu tọa độ -> tìm trong file đi kèm
        (.tfw/.wld/.jgw/.pgw…, .prj, .aux.xml) và EXIF GPS; còn thiếu thì hỏi để bổ sung (tâm ảnh + GSD, hoặc góc trên-trái + EPSG).
     2. Chuyển ảnh chưa phải GeoTIFF sang .tif (8 bit RGB, có tọa độ), đặt mã ảnh, tính hash, tra sân bay gần nhất (ICAO).
     3. Ghi 1 dòng vào sổ nhận ảnh theo form CSV của DQNA (DQNA_COT); tự ghi đè vào Documents\AirLabel DQNA\dqna_anh.csv. 9 cột đầu trùng anh_gsd_duoi_1m.csv.
   Định dạng trình duyệt không giải mã được (JPEG 2000, ECW, MrSID, HEIC…) được ghi vào sổ với trạng thái khong_doc_duoc kèm hướng dẫn chuyển.
   1.1.0: sổ có mức tin cậy tọa độ A–E (muc_toa_do, sai_so_m, nguon_gsd, thieu); chọn sân bay khi thiếu tọa độ; giữ file gốc của ảnh phải chuyển;
   Định vị ảnh (9_geo.js) gọi capNhatTuGeo để cập nhật dòng sổ.
   1.19.0: bỏ mức tin cậy và cảnh báo bất thường; bỏ nút xuất CSV và lưu thư mục; tab Chuẩn bị dữ liệu là bảng số CSV, bấm một dòng để mở ảnh. */
const DQNA_RASTER = new Set(['jpg', 'jpeg', 'jpe', 'png', 'bmp', 'gif', 'webp', 'avif']);
const DQNA_WORLD = new Set(['tfw', 'tifw', 'wld', 'jgw', 'jpw', 'jpgw', 'pgw', 'pngw', 'bpw', 'bmpw', 'gfw', 'gifw', 'sdw']);
const DQNA_KHONG = {jp2: 'JPEG 2000', j2k: 'JPEG 2000', jpf: 'JPEG 2000', jpx: 'JPEG 2000', ecw: 'ECW', sid: 'MrSID', heic: 'HEIC', heif: 'HEIF', img: 'ERDAS IMG', nitf: 'NITF', ntf: 'NITF', jxl: 'JPEG XL', vrt: 'VRT', hdf: 'HDF', nc: 'NetCDF'};
const DQNA_RE = new RegExp('\\.(' + ['tiff?', 'zip', ...DQNA_RASTER, ...Object.keys(DQNA_KHONG), ...DQNA_WORLD, 'prj', 'xml'].join('|') + ')$', 'i');
/* Form CSV của DQNA. 9 cột đầu giống anh_gsd_duoi_1m.csv của bộ ảnh mở để nối chung được hai bảng. */
const DQNA_COT = ['image_id', 'loai', 'ma_icao', 'ten_goc', 'x_px', 'y_px', 'bands', 'gsd_m', 'epsg',
  'dinh_dang_goc', 'kich_thuoc_goc_byte', 'sha256_goc', 'chuyen_doi', 'trang_thai_metadata', 'nguon_metadata', 'bit', 'he_toa_do',
  'goc_trai_tren_x', 'goc_trai_tren_y', 'tam_lat', 'tam_lon', 'ten_san_bay', 'quoc_gia', 'nha_cung_cap', 'ngay_chup', 'cam_bien',
  'giay_phep', 'nguoi_nhan', 'ngay_nhan', 'tep_tif', 'trang_thai_gan', 'so_nhan',
  'nguon_gsd', 'hang_gsd', 'gsd_uoc_luong_m', 'gsd_uoc_mo_hinh', 'gsd_uoc_sai_so_m',
  'khoang_cach_san_bay_km',
  'gsd_duong_bang_m', 'lech_gsd_pct', 'nhay_cam', 'thieu', 'ghi_chu'];
/* Nguồn tọa độ nằm sẵn trong file hoặc file đi kèm (để ghi cột nguon_gsd) */
const DQNA_NGUON_FILE = new Set(['tif', 'world_file', 'aux_xml', 'prj']);
/* Cột của bản cũ (mức tin cậy, bất thường) đã bỏ từ 1.19.0: xóa khỏi sổ khi mở, kèm các ghi chú cảnh báo cũ */
const DQNA_COT_BO = ['muc_toa_do', 'sai_so_m', 'bat_thuong', 'do_lech_chuan', 'do_net', 'phash'];
/* Nhà cung cấp, ngày chụp, cảm biến mặc định khi ảnh chưa rõ; chỉ thay khi có nguồn chính thức */
const DQNA_MAC_DINH = 'NaN', DQNA_COT_MAC_DINH = ['nha_cung_cap', 'ngay_chup', 'cam_bien'];
const chuaRo = v => { v = String(v ?? '').trim(); return !v || v === DQNA_MAC_DINH; };
/* Cột nhay_cam: ba loại, mặc định dân sự */
const DQNA_NHAY = {NaN: 'NaN', dan_su: 'Dân sự', quan_su: 'Quân sự'}, DQNA_NHAY_MAC_DINH = 'dan_su';
const laQuanSu = r => r.nhay_cam === 'quan_su';
const DQNA_GHI_CHU_BO = /^(GSD từ 1 m trở lên|gần giống ảnh |chỉ số chất lượng tính|dòng từ sổ bản 1\.0\.0)/;
/* Các cột thuộc về tọa độ: lưu lại bản cũ khi định vị tay để bỏ định vị thì trả về đúng như lúc nhận */
const DQNA_COT_XOA = ['epsg', 'he_toa_do', 'gsd_m', 'goc_trai_tren_x', 'goc_trai_tren_y', 'tam_lat', 'tam_lon', 'ma_icao', 'ten_san_bay', 'quoc_gia', 'khoang_cach_san_bay_km'];   // dienGeo xóa rồi tính lại
const DQNA_COT_GEO = [...DQNA_COT_XOA, 'trang_thai_metadata', 'nguon_metadata', 'nguon_gsd', 'ghi_chu'];
/* Hạng GSD (do người dùng chốt, mốc lần 3): siêu nét dưới 0,6 m · nét 0,6–1,5 m · trung bình 1,5–5 m · ngoài phạm vi trên 5 m.
   Siêu nét và nét gồm cận dưới, không gồm cận trên ([a, b)): 0,6 m là nét, 1,5 m là trung bình. Trung bình gồm cả 5 m; chỉ trên 5 m mới ngoài phạm vi (model ROI chạy ở 2–4 m/px nên ảnh thô hơn 5 m ngoài vùng tool hỗ trợ).
   Ảnh ngoài phạm vi vẫn được nhận và gán nhãn bình thường. Không có GSD: để trống. */
const DQNA_HANG_GSD = [['sieu_net', 'Siêu nét', 0.6, 'dưới 0,6 m'], ['net', 'Nét', 1.5, '0,6–1,5 m'], ['trung_binh', 'Trung bình', 5, '1,5–5 m'], ['ngoai_pham_vi', 'Ngoài phạm vi', Infinity, 'trên 5 m']];
const hangGsd = g => { g = +g; return g > 0 ? DQNA_HANG_GSD.find(h => g === 5 ? h[0] === 'trung_binh' : g < h[2]) : null; };
/* Sai số dự kiến của GSD ước lượng (±m/px): lấy mức lớn hơn giữa sai số trung vị của mô hình khi đánh giá trên ảnh gốc (lai 22%, nhẹ 55%) và độ lệch giữa các mảnh của chính ảnh đó.
   Không phải sai số đo được so với GSD thật (ảnh không có GSD thật để so). */
const DQNA_SAI_CHUAN = {lai: 0.25, nhe: 0.55};
const lamTron1 = v => Math.max(0.1, +v).toFixed(1);                             // sai số hiện một chữ số thập phân, không để 0.0
/* σ của v2 đo ngoài mẫu thấp hơn sai số thật khoảng 2,6 lần: sai số hiển thị không nhỏ hơn 18% GSD (sai số trung vị v2 đo được). */
const saiSoGsd = (gsd, mh, tan, saiSoModel) => lamTron1(saiSoModel > 0 ? Math.max(saiSoModel, gsd * 0.18) : gsd * Math.max(DQNA_SAI_CHUAN[mh] || 0.55, tan > 1 ? Math.sqrt(tan) - 1 : 0));
const hoacNaN = v => String(v ?? '').trim() || 'NaN';                             // EPSG, ICAO, tên sân bay chưa có thì hiện và ghi CSV là NaN
const DQNA_NGUONG = {tif_mp: 64e6, thu_nho: 512, cua_so: 4096};
const DQNA = (() => {
  const REG = {rows: [], tai: false};
  const ext = n => (String(n).split('.').pop() || '').toLowerCase();
  const stemOf = n => String(n).replace(/\.[^.]+$/, '');
  const so = (v, d = 6) => v == null || v === '' || !isFinite(v) ? '' : String(+(+v).toFixed(d));
  const pad = (n, k = 4) => String(n).padStart(k, '0');
  const SHA_MAX = 256 << 20;
  /* Thông báo của DQNA có thời gian hiện riêng (toast gốc luôn tắt sau 2 giây) */
  function tb(msg, kind = '', ms = 4000){
    const d = document.createElement('div'); if (kind) d.className = kind; d.textContent = msg; themToast(d, ms);
  }

  /* ---------- sổ nhận ảnh (lưu cùng kho nhãn, khóa dqna_so; không có trường id nên restore() bỏ qua) ---------- */
  async function napSo(){
    if (REG.tai) return;
    REG.tai = true;
    const v = await IDB.get('lab', 'dqna_so').catch(() => null);
    if (v && Array.isArray(v.rows)) { REG.rows = v.rows; if (nangCapSo()) await luuSo(); }
  }
  /* Ảnh chưa có tọa độ: điền sẵn vĩ độ, kinh độ. Có EXIF GPS thì dùng GPS; không thì số NGẪU NHIÊN, ghi rõ nguồn 'ngau_nhien' để không nhầm với vị trí thật. */
  function toaDoSan(dong, gps, gia){
    const lat = gps?.lat ?? gia?.lat ?? Math.random() * 160 - 80, lon = gps?.lon ?? gia?.lon ?? Math.random() * 360 - 180;
    Object.assign(dong, {tam_lat: so(lat, 6), tam_lon: so(lon, 6), nguon_metadata: gps ? 'exif_gps' : 'ngau_nhien'});
  }
  const TD_SAN = ['ngau_nhien', 'exif_gps'];
  const duoiGia = r => r?.nguon_metadata === 'ngau_nhien' && r.tam_lat !== '' ? ' (giả)' : '';      // gắn ngay sau số tọa độ
  const laToaDoGia = id => !!duoiGia(dongCua(id));
  const boUocKhiCoGsd = r => { if (r.gsd_m) r.gsd_uoc_luong_m = r.gsd_uoc_mo_hinh = r.gsd_uoc_sai_so_m = ''; };   // đã có GSD thật thì không giữ số ước lượng
  /* Sổ của bản cũ: thêm cột còn thiếu, bỏ cột mức tin cậy và bất thường */
  function nangCapSo(){
    let them = false;
    REG.rows.forEach(r => {
      DQNA_COT_BO.forEach(c => { delete r[c]; delete r._truoc?.[c]; });
      DQNA_COT.forEach(c => { if (r[c] === undefined) r[c] = ''; });
      r.ghi_chu = String(r.ghi_chu || '').split('; ').filter(x => x && !DQNA_GHI_CHU_BO.test(x)).join('; ');
      if (!r.nguon_gsd && r.gsd_m && r.nguon_metadata) datNguonGsd(r, r.nguon_metadata, false);
      boUocKhiCoGsd(r);
      if (r.gsd_uoc_luong_m && !r.gsd_uoc_sai_so_m) r.gsd_uoc_sai_so_m = saiSoGsd(+r.gsd_uoc_luong_m, r.gsd_uoc_mo_hinh);
      if (r.gsd_uoc_sai_so_m) r.gsd_uoc_sai_so_m = lamTron1(r.gsd_uoc_sai_so_m);
      if (!r.nhay_cam) r.nhay_cam = DQNA_NHAY_MAC_DINH; else if (!DQNA_NHAY[r.nhay_cam]) r.nhay_cam = 'NaN';
      DQNA_COT_MAC_DINH.forEach(c => { const v = String(r[c]).trim(); if (!v || v === 'NAH') r[c] = DQNA_MAC_DINH; });
      if (r.tep_tif && r.trang_thai_metadata === 'thieu_toa_do' && !r.epsg && !String(r.tam_lat).trim()) { toaDoSan(r); them = true; }
    });
    return them;
  }
  const luuSo = () => { capNhatMeta(); ghiCsvSau(); return IDB.put('lab', 'dqna_so', {dqna: true, rows: REG.rows}); };
  const dongCua = id => REG.rows.find(r => r.image_id === id);
  window.dqnaGsdAnh = id => { const r = dongCua(id); const g = +(r && r.gsd_m) || +(r && r.gsd_uoc_luong_m) || 0; return {gsd: g > 0 ? g : 0, uoc: !!r && !(+r.gsd_m) && g > 0}; };     // cho model ROI: GSD thật, không có thì GSD ước lượng

  /* ---------- EXIF (JPEG): hãng, máy, ngày chụp, GPS ---------- */
  async function docExif(file){
    try {
      const b = new DataView(await file.slice(0, 262144).arrayBuffer());
      if (b.getUint16(0) !== 0xFFD8) return null;
      let p = 2;
      while (p + 4 < b.byteLength) {
        const m = b.getUint16(p), len = b.getUint16(p + 2);
        if (m === 0xFFE1 && b.getUint32(p + 4) === 0x45786966) { p += 10; break; }       // "Exif"
        if ((m & 0xFF00) !== 0xFF00 || m === 0xFFDA) return null;
        p += 2 + len;
      }
      if (p + 8 > b.byteLength) return null;
      const le = b.getUint16(p) === 0x4949, u16 = o => b.getUint16(p + o, le), u32 = o => b.getUint32(p + o, le);
      const TS = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8};
      const val = (e, o) => {                                         // giá trị của một mục IFD: {tag, type, n, off}
        const sz = TS[e.type] * e.n, a = sz <= 4 ? e.at : u32(e.at);
        if (e.type === 2) { let s = ''; for (let i = 0; i < e.n; i++) { const c = b.getUint8(p + a + i); if (!c) break; s += String.fromCharCode(c); } return s.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim(); }   // dừng ở NUL (máy chụp như DJI đệm chuỗi bằng NUL và dấu cách), gộp khoảng trắng
        const out = [];
        for (let i = 0; i < e.n; i++) {
          const q = a + i * TS[e.type];
          out.push(e.type === 3 ? u16(q) : e.type === 4 ? u32(q) : e.type === 5 ? u32(q) / (u32(q + 4) || 1) : b.getUint8(p + q));
        }
        return out;
      };
      const ifd = o => { const n = u16(o), r = {}; for (let i = 0; i < n; i++) { const q = o + 2 + i * 12; r[u16(q)] = {type: u16(q + 2), n: u32(q + 4), at: q + 8}; } return r; };
      const i0 = ifd(u32(4)), out = {};
      if (i0[0x010F]) out.hang = val(i0[0x010F]).trim();
      if (i0[0x0110]) out.may = val(i0[0x0110]).trim();
      if (i0[0x0132]) out.ngay = val(i0[0x0132]);
      if (i0[0x8769]) { const ex = ifd(u32(i0[0x8769].at)); if (ex[0x9003]) out.ngay = val(ex[0x9003]); }
      if (i0[0x8825]) {
        const g = ifd(u32(i0[0x8825].at)), dms = e => { const v = val(e); return v[0] + v[1] / 60 + v[2] / 3600; };
        if (g[2] && g[4] && g[1] && g[3]) {
          let la = dms(g[2]), lo = dms(g[4]);
          if (/S/i.test(val(g[1]))) la = -la; if (/W/i.test(val(g[3]))) lo = -lo;
          if (isFinite(la) && isFinite(lo) && (la || lo)) out.gps = {lat: la, lon: lo};
        }
      }
      const ng = out.ngay && /^(\d{4}):(\d\d):(\d\d)/.exec(out.ngay); if (ng) out.ngay = `${ng[1]}-${ng[2]}-${ng[3]}`; else delete out.ngay;
      return Object.keys(out).length ? out : null;
    } catch { return null; }
  }

  /* ---------- hệ tọa độ từ .prj / .aux.xml ---------- */
  function epsgTuWkt(t){
    t = String(t || '');
    let m, last = null; const re = /(?:AUTHORITY\s*\[\s*"EPSG"\s*,\s*"?(\d+)"?\s*\]|ID\s*\[\s*"EPSG"\s*,\s*(\d+)\s*\])/gi;
    while ((m = re.exec(t))) last = +(m[1] || m[2]);
    if (last && crsDef(last)) return last;
    if ((m = /UTM[_ ]?zone[_ ]?(\d+)\s*([NS])?/i.exec(t))) {
      const z = +m[1], s = /S/i.test(m[2] || '') ? 1 : 0;
      if (/WGS[_ ]?(19)?84/i.test(t)) return (s ? 32700 : 32600) + z;
      if (/NAD[_ ]?(19)?83/i.test(t) && !s) return 26900 + z;
      if (/ETRS[_ ]?(19)?89/i.test(t) && !s) return 25800 + z;
    }
    if (/Web_Mercator|Pseudo[-_ ]Mercator|Popular_Visualisation/i.test(t)) return 3857;
    if (/Lambert[-_ ]?93|RGF93/i.test(t) && /Lambert|Conformal/i.test(t)) return 2154;
    if (/RD[_ ]New|Amersfoort/i.test(t) && /Stereographic|RD/i.test(t)) return 28992;
    if (/^GEOGCS|^GEOGCRS/i.test(t.trim()) && /WGS[_ ]?(19)?84/i.test(t)) return 4326;
    return null;
  }
  const docWorld = txt => {                                       // 6 dòng: A D B E C F (tâm pixel trái-trên) -> GDAL [x0, rx, xoayX, y0, xoayY, ry]
    const v = String(txt).trim().split(/\s+/).map(Number);
    if (v.length < 6 || v.slice(0, 6).some(x => !isFinite(x)) || !v[0]) return null;
    const [A, D, B, E, C, F] = v;
    return [C - A / 2 - B / 2, A, B, F - D / 2 - E / 2, D, E];
  };
  const docAux = txt => {
    try {
      const x = new DOMParser().parseFromString(txt, 'text/xml'), srs = x.querySelector('SRS')?.textContent, gtx = x.querySelector('GeoTransform')?.textContent;
      const gt = gtx ? gtx.split(',').map(Number) : null;
      return {epsg: srs ? epsgTuWkt(srs) : null, gt: gt && gt.length === 6 && gt.every(isFinite) ? gt : null};
    } catch { return {epsg: null, gt: null}; }
  };
  const geoTuGt = (gt, epsg) => ({epsg: epsg || null, ox: gt[0], oy: gt[3], rx: gt[1], ry: gt[5], ...(gt[2] || gt[4] ? {gt} : {}), src: 'dqna'});
  const day = geo => !!(geo && (geo.epsg || geo.gk_raw));

  /* ---------- phân tích một ảnh ---------- */
  async function phanTich(it, side){
    const f = it.f, e = it.ext, r = {w: 0, h: 0, bands: 3, bit: 8, geo: null, nguon: '', exif: null, loi: ''};
    if (!f.size) { r.loi = 'file rỗng (0 byte), có thể chưa tải xong hoặc bị hỏng'; return r; }
    try {
      if (e === 'tif' || e === 'tiff') {
        const d = await decodeImage(f, f.name, undefined, true);
        r.w = d.w; r.h = d.h; r.geo = d.geo; if (d.geo) r.nguon = 'tif';
        try {
          const im = await (await GeoTIFF.fromBlob(f)).getImage(); r.bands = im.getSamplesPerPixel(); r.bit = im.getBitsPerSample ? im.getBitsPerSample(0) : 8;
          if (!day(d.geo)) try { r.gsdUoc = await uocGsdTif(im, d.w, d.h); } catch (err) { r.gsd_loi = err?.message || String(err); }
        } catch {}
      } else {
        const bm = await createImageBitmap(f); r.w = bm.width; r.h = bm.height;
        try { r.gsdUoc = await uocGsdBitmap(bm); } catch (err) { r.gsd_loi = err?.message || String(err); }
        bm.close?.();
        if (/^jpe?g?$/.test(e)) r.exif = await docExif(f);
      }
    } catch (err) { r.loi = err?.message || String(err); }
    if (r.loi) return r;
    if (!day(r.geo)) {                                            // thiếu tọa độ hoặc hệ: tìm trong file đi kèm
      const s = side.get(stemOf(it.ten).toLowerCase()) || side.get(it.ten.toLowerCase()) || {};
      let gt = null, epsg = r.geo?.epsg || null, ng = '';
      if (s.aux) { const a = docAux(await s.aux.text()); if (a.gt) { gt = a.gt; ng = 'aux_xml'; } if (a.epsg) epsg = a.epsg; }
      if (!gt && s.world) { gt = docWorld(await s.world.text()); if (gt) ng = 'world_file'; }
      if (s.prj) { const p = epsgTuWkt(await s.prj.text()); if (p) { epsg = p; if (!ng && r.geo) ng = 'prj'; } }
      if (gt) { r.geo = geoTuGt(gt, epsg); r.nguon = ng; }
      else if (r.geo && epsg) { r.geo = {...r.geo, epsg}; r.nguon = 'prj'; }
      if (!day(r.geo) && r.exif?.gps) r.gps = r.exif.gps;
    }
    return r;
  }

  /* ---------- tra sân bay gần tâm ảnh ---------- */
  async function traSanBay(ll, rongM, caoM){
    try {
      await napDiaLy(); if (!diaLy) return {};
      const [lon, lat] = ll, rKm = Math.hypot(rongM, caoM) / 2000;
      const gan = diaLy.ap.map(a => [kmGiua(lat, lon, a[0], a[1]), a]).filter(x => x[0] <= rKm + 2).sort((p, q) => p[0] - q[0]);
      const q = quocGiaTai(lon, lat), a = gan[0]?.[1];
      return {ma_icao: a?.[3] || '', ten_san_bay: a?.[2] || '', quoc_gia: q?.iso || a?.[4] || ''};
    } catch { return {}; }
  }

  /* Điền các cột tọa độ của một dòng sổ từ geo (dùng lúc nhận ảnh và khi định vị tay): xóa cột cũ rồi tính lại */
  async function dienGeo(dong, geo, w, h){
    DQNA_COT_XOA.forEach(c => { dong[c] = ''; });
    if (day(geo)) {
      const t = geoThongSo(geo, w, h), gia = coordGia({geo, w, h});
      Object.assign(dong, {epsg: geo.epsg || '', he_toa_do: t?.ten || '', gsd_m: t ? so((t.mx + t.my) / 2, 4) : '', goc_trai_tren_x: so(gtOf(geo)[0], 4), goc_trai_tren_y: so(gtOf(geo)[3], 4)});
      if (t?.ll) {
        Object.assign(dong, {tam_lat: so(t.ll[1], 6), tam_lon: so(t.ll[0], 6)}, await traSanBay(t.ll, t.rongM, t.caoM));
        if (!gia) {                                                                // tọa độ giả không cho biết vị trí thật nên không so với sân bay
          const kc = await khoangCachSanBay(t.ll);
          if (kc != null) dong.khoang_cach_san_bay_km = so(kc, 2);
        }
      }
    }
    boUocKhiCoGsd(dong);
  }
  /* Khoảng cách (km) từ tâm ảnh tới sân bay gần nhất trong bảng OurAirports; null nếu chưa nạp được bảng */
  async function khoangCachSanBay(ll){
    try {
      await napDiaLy(); if (!diaLy) return null;
      const [lon, lat] = ll; let best = Infinity;
      for (const a of diaLy.ap) { const k = kmGiua(lat, lon, a[0], a[1]); if (k < best) best = k; }
      return isFinite(best) ? best : null;
    } catch { return null; }
  }

  /* ---------- Ước lượng GSD thô bằng mô hình nhẹ (đặc trưng FFT + biên, MLP 353 tham số, vendor/gsd_nhe.json) ----------
     CHỈ ĐỂ THAM KHẢO, không thay gsd_m: sai số trung vị khoảng 40% khi đánh giá chéo theo ảnh nguồn (tai_lieu/uoc_luong_gsd). Lấy tối đa 5 mảnh 256×256 ở độ phân giải gốc
     (giữa ảnh và bốn góc phần tư), dự đoán log10(GSD) từng mảnh rồi lấy trung vị. Hàm gsdDacTrung phải cho kết quả trùng tai_lieu/uoc_luong_gsd/gsdfeat.py. */
  const GSD_N = 256;
  const GSD_HANN = Float64Array.from({length: GSD_N}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / GSD_N));
  const GSD_COS = Float64Array.from({length: GSD_N / 2}, (_, i) => Math.cos(2 * Math.PI * i / GSD_N)), GSD_SIN = Float64Array.from({length: GSD_N / 2}, (_, i) => -Math.sin(2 * Math.PI * i / GSD_N));
  const GSD_REV = (() => { const r = new Uint16Array(GSD_N); for (let i = 0; i < GSD_N; i++) { let x = i, y = 0; for (let b = 0; b < 8; b++) { y = (y << 1) | (x & 1); x >>= 1; } r[i] = y; } return r; })();
  const GSD_BIN = (() => {                                                      // dải tần số: 12 dải nửa quãng tám, cạnh (2/256)·2^(j/2), chu kỳ trên pixel
    const e = Array.from({length: 13}, (_, j) => (2 / GSD_N) * Math.pow(2, j / 2)), b = new Int8Array(GSD_N * GSD_N).fill(-1);
    for (let u = 0; u < GSD_N; u++) for (let v = 0; v < GSD_N; v++) {
      const fu = u < GSD_N / 2 ? u : u - GSD_N, fv = v < GSD_N / 2 ? v : v - GSD_N, r = Math.sqrt(fu * fu + fv * fv) / GSD_N;
      for (let j = 0; j < 12; j++) if (r >= e[j] && r < e[j + 1]) { b[u * GSD_N + v] = j; break; }
    }
    return b;
  })();
  function gsdFft(re, im, o, st){                                                // FFT radix-2 tại chỗ trên N phần tử cách nhau st, bắt đầu từ o
    const R = new Float64Array(GSD_N), I = new Float64Array(GSD_N);
    for (let i = 0; i < GSD_N; i++) { R[GSD_REV[i]] = re[o + i * st]; I[GSD_REV[i]] = im[o + i * st]; }
    for (let len = 2; len <= GSD_N; len <<= 1) {
      const half = len >> 1, step = GSD_N / len;
      for (let i = 0; i < GSD_N; i += len) for (let k = 0; k < half; k++) {
        const wr = GSD_COS[k * step], wi = GSD_SIN[k * step], a = i + k, b = a + half, tr = R[b] * wr - I[b] * wi, ti = R[b] * wi + I[b] * wr;
        R[b] = R[a] - tr; I[b] = I[a] - ti; R[a] += tr; I[a] += ti;
      }
    }
    for (let i = 0; i < GSD_N; i++) { re[o + i * st] = R[i]; im[o + i * st] = I[i]; }
  }
  const gsdSobel = (g, w, h) => {                                                // độ lớn gradient Sobel vùng trong (w-2)×(h-2)
    const W = w - 2, o = new Float64Array(W * (h - 2));
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const a = (y - 1) * w + x, b = y * w + x, c = (y + 1) * w + x;
      const gx = (g[a + 1] + 2 * g[b + 1] + g[c + 1]) - (g[a - 1] + 2 * g[b - 1] + g[c - 1]), gy = (g[c - 1] + 2 * g[c] + g[c + 1]) - (g[a - 1] + 2 * g[a] + g[a + 1]);
      o[(y - 1) * W + (x - 1)] = Math.sqrt(gx * gx + gy * gy);
    }
    return o;
  };
  const gsdStd = g => { let m = 0; for (let i = 0; i < g.length; i++) m += g[i]; m /= g.length; let v = 0; for (let i = 0; i < g.length; i++) v += (g[i] - m) * (g[i] - m); return {m, s: Math.sqrt(v / g.length)}; };
  const gsdLapVar = (g, w, h) => { let s1 = 0, s2 = 0, n = 0; for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const o = y * w + x, l = 4 * g[o] - g[o - 1] - g[o + 1] - g[o - w] - g[o + w]; s1 += l; s2 += l * l; n++; } return s2 / n - (s1 / n) ** 2; };
  const gsdHa = (g, w, h) => { const W = w >> 1, H = h >> 1, o = new Float64Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) o[y * W + x] = (g[2 * y * w + 2 * x] + g[(2 * y + 1) * w + 2 * x] + g[2 * y * w + 2 * x + 1] + g[(2 * y + 1) * w + 2 * x + 1]) / 4; return o; };
  const gsdMeanSobel = (g, w, h, s) => { const a = gsdSobel(g, w, h); let t = 0; for (let i = 0; i < a.length; i++) t += a[i]; return t / a.length / (s + 1e-6); };
  function gsdDacTrung(g){                                                       // g: Float64Array 256×256 mức xám 0–255 → 20 đặc trưng
    const N = GSD_N, out = [], st = gsdStd(g), s = st.s, re = new Float64Array(N * N), im = new Float64Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) re[y * N + x] = (g[y * N + x] - st.m) * GSD_HANN[y] * GSD_HANN[x];
    for (let y = 0; y < N; y++) gsdFft(re, im, y * N, 1);
    for (let x = 0; x < N; x++) gsdFft(re, im, x, N);
    const sum = new Float64Array(12), cnt = new Float64Array(12); let tot = 0, nt = 0;
    for (let i = 0; i < N * N; i++) { const b = GSD_BIN[i]; if (b < 0) continue; const P = re[i] * re[i] + im[i] * im[i]; sum[b] += P; cnt[b]++; tot += P; nt++; }
    const lt = Math.log10(tot / nt + 1e-9); for (let j = 0; j < 12; j++) out.push(Math.log10(sum[j] / cnt[j] + 1e-9) - lt);
    const sb = gsdSobel(g, N, N), a = Float64Array.from(sb, v => v / (s + 1e-6)).sort(), n = a.length; let ta = 0; for (let i = 0; i < n; i++) ta += a[i];
    out.push(Math.log10(ta / n + 1e-6)); for (const p of [0.5, 0.9, 0.99]) out.push(Math.log10(a[Math.floor(p * (n - 1))] + 1e-6));
    const g2 = gsdHa(g, N, N), s2 = gsdStd(g2).s, g4 = gsdHa(g2, N / 2, N / 2), s4 = gsdStd(g4).s;
    out.push(Math.log10(gsdMeanSobel(g2, N / 2, N / 2, s2) + 1e-6)); out.push(Math.log10(gsdMeanSobel(g4, N / 4, N / 4, s4) + 1e-6));
    out.push(Math.log10(gsdLapVar(g, N, N) / (s * s + 1e-6) + 1e-6)); out.push(Math.log10(gsdLapVar(g2, N / 2, N / 2) / (s2 * s2 + 1e-6) + 1e-6));
    return out;
  }
  let GSD_MH = null;
  async function napGsdMh(){ if (GSD_MH === null) GSD_MH = await fetch('/vendor/gsd_nhe.json').then(r => r.ok ? r.json() : false).catch(() => false); return GSD_MH; }
  function gsdDuDoan(mh, f){                                                     // log10(GSD) của một mảnh
    let x = f.map((v, i) => (v - mh.mean[i]) / mh.std[i]);
    mh.lop.forEach((L, li) => { const y = L.w.map((row, o) => row.reduce((t, w, i) => t + w * x[i], L.b[o])); x = li < mh.lop.length - 1 ? y.map(v => Math.max(0, v)) : y; });
    return x[0];
  }
  const GSD_VT = [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
  const gsdToaDo = (W, H, n = GSD_N) => GSD_VT.map(([fx, fy]) => [Math.max(0, Math.min(W - n, Math.round(fx * W - n / 2))), Math.max(0, Math.min(H - n, Math.round(fy * H - n / 2)))]);
  function gsdTongHop(mh, manh){                                                 // danh sách đặc trưng từng mảnh → ước lượng
    const tot = manh.filter(f => f.every((v, i) => Math.abs((v - mh.mean[i]) / mh.std[i]) <= 8));   // bỏ mảnh bất thường (gần như phẳng: đồng ruộng, mặt nước; hoặc ngoài vùng huấn luyện)
    const lg = tot.map(f => gsdDuDoan(mh, f)).sort((a, b) => a - b), n = lg.length; if (!n) return null;
    const med = n % 2 ? lg[n >> 1] : (lg[n / 2 - 1] + lg[n / 2]) / 2;
    return {gsd: Math.min(20, Math.max(0.1, Math.pow(10, med))), n, bo: manh.length - n, tan: Math.pow(10, lg[n - 1] - lg[0])};   // chặn 0,1–20 m; tan: tỉ số mảnh lớn nhất / nhỏ nhất
  }
  async function gsdTuBitmap(bm){
    const mh = await napGsdMh(); if (!mh || bm.width < GSD_N || bm.height < GSD_N) return null;
    const cv = document.createElement('canvas'); cv.width = cv.height = GSD_N; const c2 = cv.getContext('2d', {willReadFrequently: true}); c2.imageSmoothingEnabled = false;
    const manh = gsdToaDo(bm.width, bm.height).map(([x0, y0]) => {
      c2.fillStyle = '#000'; c2.fillRect(0, 0, GSD_N, GSD_N); c2.drawImage(bm, x0, y0, GSD_N, GSD_N, 0, 0, GSD_N, GSD_N);
      const d = c2.getImageData(0, 0, GSD_N, GSD_N).data, g = new Float64Array(GSD_N * GSD_N);
      for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
      return gsdDacTrung(g);
    });
    return gsdTongHop(mh, manh);
  }
  /* Tính ngưỡng 2%–98% TOÀN ẢNH (một lần cho cả ảnh TIFF > 8-bit) để tránh phóng đại nhiễu hạt ở từng mảnh phẳng. */
  async function tinhNguongTifToanAnh(im, W, H, spp){
    const step = 128, coords = gsdToaDo(W, H, Math.min(step, W, H));
    const vals = [];
    for (const [x0, y0] of coords) {
      const sz = Math.min(step, W, H);
      const ch = await im.readRasters({window: [x0, y0, x0 + sz, y0 + sz], samples: spp >= 3 ? [0, 1, 2] : [0], interleave: false});
      for (const b of ch) for (let i = 0; i < b.length; i += 4) vals.push(b[i]);
    }
    if (!vals.length) return {lo: 0, hi: 255};
    const q = Float32Array.from(vals).sort();
    const lo = q[Math.floor(q.length * 0.02)], hi = q[Math.min(q.length - 1, Math.floor(q.length * 0.98))];
    return {lo, hi: hi > lo ? hi : lo + 1};
  }
  const apNguongTif = (b, ng) => {
    const sc = 255 / (ng.hi - ng.lo), out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = Math.min(255, Math.max(0, Math.round((b[i] - ng.lo) * sc)));
    return out;
  };
  async function gsdTuTif(im, W, H){
    const mh = await napGsdMh(); if (!mh || W < GSD_N || H < GSD_N) return null;
    const spp = im.getSamplesPerPixel(), is8 = (im.getBitsPerSample ? im.getBitsPerSample(0) : 8) === 8 && (im.getSampleFormat ? im.getSampleFormat(0) : 1) === 1;
    const ng = is8 ? null : await tinhNguongTifToanAnh(im, W, H, spp), manh = [];
    for (const [x0, y0] of gsdToaDo(W, H)) {
      const ch = await im.readRasters({window: [x0, y0, x0 + GSD_N, y0 + GSD_N], samples: spp >= 3 ? [0, 1, 2] : [0], interleave: false}), n = GSD_N * GSD_N;
      const c = is8 ? ch : ch.map(b => apNguongTif(b, ng));
      const g = new Float64Array(n); for (let i = 0; i < n; i++) g[i] = c.length >= 3 ? 0.299 * c[0][i] + 0.587 * c[1][i] + 0.114 * c[2][i] : c[0][i];
      manh.push(gsdDacTrung(g));
    }
    return gsdTongHop(mh, manh);
  }
  /* ---------- Ước lượng GSD bằng mô hình lớn: ưu tiên v3 (= v2 + đầu riêng cho ảnh thô, ~350 MB FP16), rồi v2 (CLIP 2 thang đồng tâm + DINOv2-reg + đầu bất định),
     không có thì tự động dùng v1 (~515 MB FP16), thiếu GPU/file thì dùng mô hình nhẹ gsd_nhe.json. ---------- */
  const GSD_LON_FILES = ['gsd_lai_fp16_pa1.onnx', 'gsd_lai_fp16_v3.onnx', 'gsd_lai_fp16_v2.onnx', 'gsd_lai_fp16_v1.onnx'], GSD_LON_N = 224, GSD_WIDE_N = 672;
  /* File v3 = v2 + một đầu hồi quy riêng cho ảnh thô (cùng backbone, thêm ~23 KB). v2 chưa từng học dải thô nên đoán thấp (Sentinel-2 10 m bị đoán ~2,3 m);
     khi đầu riêng đoán từ 2,5 m trở lên thì lấy giá trị của nó. Sai số hiển thị 42% = phân vị 68% sai số tương đối trên ảnh giữ riêng (30 nhóm, nguồn NZ/Planet/Sentinel-2). */
  const GSD_THO_NGUONG = 2.5, GSD_THO_SAI = 0.42;
  let GSD_LON = null;                                                            // Promise<{ses, isV2, file} | false>
  function napGsdLon(){
    return GSD_LON ||= (async () => {
      try {
        const a = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'});
        if (!a?.features.has('shader-f16') || typeof ort === 'undefined') return false;
        const tt = await fetch('/api/dqna/gsd', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null);
        const co = Array.isArray(tt?.files_co) ? new Set(tt.files_co) : null;
        const cands = co ? GSD_LON_FILES.filter(f => co.has(f)) : GSD_LON_FILES;
        for (const fn of cands) {
          try {
            const url = new URL('vendor/ai/' + fn, location.href).href;
            const ses = await ort.InferenceSession.create(url, {executionProviders: ['webgpu']});
            console.info('[GSD] Đã nạp mô hình WebGPU:', fn);
            return {ses, file: fn, isV2: Array.isArray(ses.inputNames) && ses.inputNames.includes('anh_rong')};
          } catch (e) { console.warn('Thử nạp', fn, 'thất bại:', e?.message || e); }
        }
        return false;
      } catch (e) { console.warn('Không nạp được mô hình GSD lớn, dùng mô hình nhẹ:', e?.message || e); return false; }
    })();
  }
  function gsdSobelP90(c, n){
    let den = 0; const g = new Float64Array(n * n);
    for (let i = 0; i < g.length; i++) { const r = c[0][i], gr = c[1][i], b = c[2][i]; if (r + gr + b === 0) den++; g[i] = 0.299 * r + 0.587 * gr + 0.114 * b; }
    if (den / g.length > 0.05) return -1;
    if (gsdStd(g).s < 2) return -1;
    const sb = gsdSobel(g, n, n); sb.sort();
    return sb[Math.floor(sb.length * 0.9)];
  }
  function gsdLuoi16(W, H, n = GSD_LON_N){
    const fs = [0.16, 0.39, 0.61, 0.84], out = [], seen = new Set();
    for (const fy of fs) for (const fx of fs) {
      const cx = Math.max(Math.floor(n / 2), Math.min(W - Math.ceil(n / 2), Math.round(fx * W)));
      const cy = Math.max(Math.floor(n / 2), Math.min(H - Math.ceil(n / 2), Math.round(fy * H)));
      const k = cx + ':' + cy; if (seen.has(k)) continue; seen.add(k);
      out.push([cx, cy]);
    }
    return out;
  }
  const reflectIdx = (i, lim) => i < 0 ? Math.min(lim - 1, -i) : i >= lim ? Math.max(0, 2 * lim - 2 - i) : i;
  async function gsdLon(W, H, docManh, docRong){
    const n = GSD_LON_N; if (W < n || H < n) return null;
    const loaded = await napGsdLon(); if (!loaded) return null;
    const {ses, isV2, file} = loaded;
    const isPA1 = file === 'gsd_lai_fp16_pa1.onnx';
    if (!isV2) {
      const ds = [];
      for (const [x0, y0] of gsdToaDo(W, H, n)) {
        const c = await docManh(x0, y0, n), g = new Float64Array(n * n);
        for (let i = 0; i < g.length; i++) g[i] = 0.299 * c[0][i] + 0.587 * c[1][i] + 0.114 * c[2][i];
        if (gsdStd(g).s >= 2) ds.push(c);
      }
      if (!ds.length) return {gsd: null};
      const x = new Float32Array(ds.length * 3 * n * n);
      ds.forEach((c, k) => { for (let b = 0; b < 3; b++) for (let i = 0; i < n * n; i++) x[(k * 3 + b) * n * n + i] = c[b][i] / 255; });
      const lg = Array.from((await ses.run({anh: new ort.Tensor('float32', x, [ds.length, 3, n, n])})).lg.data).sort((a, b) => a - b), m = lg.length;
      const med = m % 2 ? lg[m >> 1] : (lg[m / 2 - 1] + lg[m / 2]) / 2;
      return {gsd: Math.min(20, Math.max(0.1, Math.pow(10, med))), n: m, mh: 'lai', tan: Math.pow(10, lg[m - 1] - lg[0])};
    }
    // v2: quét lưới 16 ô -> chọn Top-8 ô giàu cạnh Sobel -> cặp đồng tâm (224 gốc + 672 hạ 3x) -> gộp nghịch đảo phương sai 1/sigma^2
    const cands = [];
    for (const [cx, cy] of gsdLuoi16(W, H, n)) {
      const x0 = Math.max(0, Math.min(W - n, cx - (n >> 1))), y0 = Math.max(0, Math.min(H - n, cy - (n >> 1)));
      const c = await docManh(x0, y0, n), sc = gsdSobelP90(c, n);
      if (sc >= 0) cands.push({cx: x0 + (n >> 1), cy: y0 + (n >> 1), c, sc});
    }
    if (!cands.length) return {gsd: null};
    cands.sort((a, b) => b.sc - a.sc);
    const pick = cands.slice(0, 8), m0 = pick.length;
    const xF = new Float32Array(m0 * 3 * n * n), xW = new Float32Array(m0 * 3 * n * n);
    for (let k = 0; k < m0; k++) {
      const {cx, cy, c} = pick[k], cw = await docRong(cx, cy, GSD_WIDE_N, n);
      for (let b = 0; b < 3; b++) for (let i = 0; i < n * n; i++) {
        xF[(k * 3 + b) * n * n + i] = c[b][i] / 255;
        xW[(k * 3 + b) * n * n + i] = cw[b][i] / 255;
      }
    }
    const res = await ses.run({
      anh: new ort.Tensor('float32', xF, [m0, 3, n, n]),
      anh_rong: new ort.Tensor('float32', xW, [m0, 3, n, n]),
    });
    if (isPA1) {
      let lgArr = Array.from(res.lg.data).filter(Number.isFinite);
      let sgArr = Array.from(res.sigma.data).filter(Number.isFinite);
      if (!lgArr.length) return {gsd: null};
      if (lgArr.length >= 4) {
        const sr = lgArr.slice().sort((a, b) => a - b), med0 = sr[sr.length >> 1];
        const mad = sr.map(v => Math.abs(v - med0)).sort((a, b) => a - b)[sr.length >> 1];
        if (mad > 1e-4) {
          const thr = Math.max(0.22, 3 * 1.4826 * mad), nl = [], ns = [];
          for (let i = 0; i < lgArr.length; i++) if (Math.abs(lgArr[i] - med0) <= thr) { nl.push(lgArr[i]); if (sgArr[i] !== undefined) ns.push(sgArr[i]); }
          if (nl.length >= 3) { lgArr = nl; sgArr = ns; }
        }
      }
      lgArr.sort((a, b) => a - b); sgArr.sort((a, b) => a - b);
      const mp = lgArr.length, medLg = mp % 2 ? lgArr[mp >> 1] : (lgArr[mp / 2 - 1] + lgArr[mp / 2]) / 2;
      const medSg = sgArr.length ? (sgArr.length % 2 ? sgArr[sgArr.length >> 1] : (sgArr[sgArr.length / 2 - 1] + sgArr[sgArr.length / 2]) / 2) : 0.193;
      const gsd = Math.min(20, Math.max(0.06, Math.pow(10, medLg)));
      const sigC = Math.max(0.14, medSg);
      return {gsd, n: mp, mh: 'lai', tan: Math.pow(10, lgArr[mp - 1] - lgArr[0]), saiSo: gsd * (Math.pow(10, sigC) - 1), file};
    }
    if (res.lg_tho) {                                                              // chỉ file v3 có đầu ra này
      const th = Array.from(res.lg_tho.data).filter(Number.isFinite).sort((a, b) => a - b), mt = th.length;
      if (mt) {
        const mdt = mt % 2 ? th[mt >> 1] : (th[mt / 2 - 1] + th[mt / 2]) / 2, gT = Math.min(20, Math.max(0.1, Math.pow(10, mdt)));
        if (gT >= GSD_THO_NGUONG) return {gsd: gT, n: mt, mh: 'lai', tan: Math.pow(10, th[mt - 1] - th[0]), saiSo: gT * GSD_THO_SAI};
      }
    }
    let lg = Array.from(res.lg.data), sg = Array.from(res.sigma.data).map(s => Math.min(0.8, Math.max(0.04, s)));
    // Loại ngoại lai bằng MAD nếu có >= 4 mảnh
    if (lg.length >= 4) {
      const sr = lg.slice().sort((a, b) => a - b), med = sr[sr.length >> 1];
      const mad = sr.map(v => Math.abs(v - med)).sort((a, b) => a - b)[sr.length >> 1];
      if (mad > 1e-4) {
        const thr = Math.max(0.22, 3 * 1.4826 * mad), nl = [], ns = [];
        for (let i = 0; i < lg.length; i++) if (Math.abs(lg[i] - med) <= thr) { nl.push(lg[i]); ns.push(sg[i]); }
        if (nl.length >= 2) { lg = nl; sg = ns; }
      }
    }
    const w = sg.map(s => 1 / (s * s)), ws = w.reduce((a, b) => a + b, 0);
    const mu = lg.reduce((t, v, i) => t + w[i] * v, 0) / ws;
    const varA = 1 / ws, varE = lg.length > 1 ? lg.reduce((t, v, i) => t + w[i] * (v - mu) * (v - mu), 0) / (ws * (lg.length - 1)) : 0;
    const sigC = Math.sqrt(varA + varE), gsd = Math.min(20, Math.max(0.1, Math.pow(10, mu)));
    const sLg = lg.slice().sort((a, b) => a - b);
    return {gsd, n: lg.length, mh: 'lai', tan: Math.pow(10, sLg[sLg.length - 1] - sLg[0]), saiSo: gsd * (Math.pow(10, sigC) - 1)};
  }
  function manhBitmap(bm){
    let cv, c2;
    return (x0, y0, n) => {
      if (!cv) { cv = document.createElement('canvas'); cv.width = cv.height = n; c2 = cv.getContext('2d', {willReadFrequently: true}); c2.imageSmoothingEnabled = false; }
      c2.fillStyle = '#000'; c2.fillRect(0, 0, n, n); c2.drawImage(bm, x0, y0, n, n, 0, 0, n, n);
      const d = c2.getImageData(0, 0, n, n).data, c = [new Uint8Array(n * n), new Uint8Array(n * n), new Uint8Array(n * n)];
      for (let i = 0, j = 0; i < n * n; i++, j += 4) { c[0][i] = d[j]; c[1][i] = d[j + 1]; c[2][i] = d[j + 2]; }
      return c;
    };
  }
  function manhRongBitmap(bm){
    const W = bm.width, H = bm.height; let cvS, cS, cvM, cM, cvO, cO;
    return (cx, cy, wideN, outN) => {
      const midN = Math.max(outN, Math.round(wideN / 2));
      if (!cvS) {
        cvS = document.createElement('canvas'); cvS.width = cvS.height = wideN; cS = cvS.getContext('2d', {willReadFrequently: true});
        cvM = document.createElement('canvas'); cvM.width = cvM.height = midN; cM = cvM.getContext('2d', {willReadFrequently: true}); cM.imageSmoothingEnabled = true; cM.imageSmoothingQuality = 'high';
        cvO = document.createElement('canvas'); cvO.width = cvO.height = outN; cO = cvO.getContext('2d', {willReadFrequently: true}); cO.imageSmoothingEnabled = true; cO.imageSmoothingQuality = 'high';
      }
      const h = wideN >> 1, x0 = cx - h, y0 = cy - h;
      const sx0 = Math.max(0, x0), sy0 = Math.max(0, y0), sx1 = Math.min(W, x0 + wideN), sy1 = Math.min(H, y0 + wideN);
      const sw = sx1 - sx0, sh = sy1 - sy0, dx = sx0 - x0, dy = sy0 - y0;
      cS.clearRect(0, 0, wideN, wideN);
      if (sw > 0 && sh > 0) {
        // Vẽ vùng trong ảnh + kéo giãn biên 1 px ra ngoài (edge-repeat thay vì nền xám #808080)
        cS.drawImage(bm, sx0, sy0, sw, sh, dx, dy, sw, sh);
        if (dx > 0) cS.drawImage(bm, sx0, sy0, 1, sh, 0, dy, dx, sh);
        if (dx + sw < wideN) cS.drawImage(bm, sx1 - 1, sy0, 1, sh, dx + sw, dy, wideN - (dx + sw), sh);
        if (dy > 0) cS.drawImage(cvS, 0, dy, wideN, 1, 0, 0, wideN, dy);
        if (dy + sh < wideN) cS.drawImage(cvS, 0, dy + sh - 1, wideN, 1, 0, dy + sh, wideN, wideN - (dy + sh));
      }
      // Hạ mẫu 2 bước (672 -> 336 -> 224) mượt hơn bilinear 1 bước
      cM.clearRect(0, 0, midN, midN); cM.drawImage(cvS, 0, 0, wideN, wideN, 0, 0, midN, midN);
      cO.clearRect(0, 0, outN, outN); cO.drawImage(cvM, 0, 0, midN, midN, 0, 0, outN, outN);
      const d = cO.getImageData(0, 0, outN, outN).data, c = [new Uint8Array(outN * outN), new Uint8Array(outN * outN), new Uint8Array(outN * outN)];
      for (let i = 0, j = 0; i < outN * outN; i++, j += 4) { c[0][i] = d[j]; c[1][i] = d[j + 1]; c[2][i] = d[j + 2]; }
      return c;
    };
  }
  function manhTifHelpers(im, W, H){
    const spp = im.getSamplesPerPixel(), is8 = (im.getBitsPerSample ? im.getBitsPerSample(0) : 8) === 8 && (im.getSampleFormat ? im.getSampleFormat(0) : 1) === 1;
    let ngProm = null;
    const getNg = () => ngProm ||= (is8 ? Promise.resolve(null) : tinhNguongTifToanAnh(im, W, H, spp));
    const docManh = async (x0, y0, n) => {
      const ng = await getNg();
      let ch = Array.from(await im.readRasters({window: [x0, y0, x0 + n, y0 + n], samples: spp >= 3 ? [0, 1, 2] : [0], interleave: false}));
      if (!is8) ch = ch.map(b => apNguongTif(b, ng));
      return ch.length >= 3 ? ch : [ch[0], ch[0], ch[0]];
    };
    const docRong = async (cx, cy, wideN, outN) => {
      const ng = await getNg(), h = wideN >> 1, x0 = cx - h, y0 = cy - h;
      const sx0 = Math.max(0, x0), sy0 = Math.max(0, y0), sx1 = Math.min(W, x0 + wideN), sy1 = Math.min(H, y0 + wideN);
      const sw = sx1 - sx0, sh = sy1 - sy0;
      let ch = Array.from(await im.readRasters({window: [sx0, sy0, sx1, sy1], samples: spp >= 3 ? [0, 1, 2] : [0], interleave: false}));
      if (!is8) ch = ch.map(b => apNguongTif(b, ng));
      if (ch.length < 3) ch = [ch[0], ch[0], ch[0]];
      const out = [new Uint8Array(outN * outN), new Uint8Array(outN * outN), new Uint8Array(outN * outN)];
      const step = Math.round(wideN / outN);
      for (let oy = 0; oy < outN; oy++) for (let ox = 0; ox < outN; ox++) {
        let r = 0, g = 0, b = 0;
        for (let dy = 0; dy < step; dy++) {
          const gy = reflectIdx(y0 + oy * step + dy, H) - sy0;
          const ry = Math.max(0, Math.min(sh - 1, gy));
          for (let dx = 0; dx < step; dx++) {
            const gx = reflectIdx(x0 + ox * step + dx, W) - sx0;
            const rx = Math.max(0, Math.min(sw - 1, gx));
            const idx = ry * sw + rx;
            r += ch[0][idx]; g += ch[1][idx]; b += ch[2][idx];
          }
        }
        const inv = 1 / (step * step), oi = oy * outN + ox;
        out[0][oi] = Math.round(r * inv); out[1][oi] = Math.round(g * inv); out[2][oi] = Math.round(b * inv);
      }
      return out;
    };
    return {docManh, docRong};
  }
  /* Mô hình lớn nếu chạy được, không thì mô hình nhẹ. gsd null của mô hình lớn (ảnh phẳng) thì để trống. */
  async function uocGsdBitmap(bm){
    try { const r = await gsdLon(bm.width, bm.height, manhBitmap(bm), manhRongBitmap(bm)); if (r) return r.gsd ? r : null; } catch (e) { console.warn('Mô hình GSD lớn lỗi:', e?.message || e); }
    const r = await gsdTuBitmap(bm); return r && {...r, mh: 'nhe'};
  }
  async function uocGsdTif(im, W, H){
    try { const {docManh, docRong} = manhTifHelpers(im, W, H); const r = await gsdLon(W, H, docManh, docRong); if (r) return r.gsd ? r : null; } catch (e) { console.warn('Mô hình GSD lớn lỗi:', e?.message || e); }
    const r = await gsdTuTif(im, W, H); return r && {...r, mh: 'nhe'};
  }
  const GSD_MH_TEN = {lai: 'mô hình lớn (lai CLIP + DINOv2), chỉ tham khảo, sai số ngoài mẫu ~15–25% ở ảnh dưới ~3 m, ~40% ở ảnh vệ tinh thô (cao hơn ở rìa dải)', nhe: 'mô hình nhẹ, tham khảo, sai số lớn'};
  /* Ước lượng lại cho ảnh đã nhận (đọc file .tif trong kho). Trả về {lai, nhe, bo} */
  async function uocLaiGsd(ids){
    await napSo();
    const ds = REG.rows.filter(r => r.tep_tif && !r.gsd_m && (!ids || ids.includes(r.image_id))), dem = {lai: 0, nhe: 0, bo: 0};
    try {
      let k = 0;
      for (const r of ds) {
        busy('Đang ước lượng GSD', ++k / ds.length, r.image_id); await tick();
        const b = images.get(r.image_id)?.blob || await IDB.get('blob', r.image_id);
        if (!b) { dem.bo++; continue; }
        try {
          const im = await (await GeoTIFF.fromBlob(b)).getImage(), u = await uocGsdTif(im, im.getWidth(), im.getHeight());
          r.gsd_uoc_luong_m = u ? so(u.gsd, 2) : ''; r.gsd_uoc_mo_hinh = u ? u.mh : ''; r.gsd_uoc_sai_so_m = u ? saiSoGsd(u.gsd, u.mh, u.tan, u.saiSo) : ''; dem[u ? u.mh : 'bo']++;
        } catch (e) { dem.bo++; console.warn('Không ước lượng được', r.image_id, e); }
      }
      await luuSo();
    } finally { busy(null); }
    return dem;
  }
  /* Mở ảnh ở tab Chuẩn bị dữ liệu thì tự ước lượng: ảnh chưa có số, hoặc mới có số của mô hình nhẹ mà nay đã có mô hình lớn. Mỗi ảnh thử một lần mỗi phiên. */
  const DA_UOC = new Set();
  async function tuUoc(id){
    const r = dongCua(id); if (!r?.tep_tif || r.gsd_m || DA_UOC.has(id) || r.gsd_uoc_mo_hinh === 'lai') return;
    DA_UOC.add(id);
    if (r.gsd_uoc_mo_hinh === 'nhe') { const tt = await trangThaiMh(); if (!(tt?.co && await mayChayDuocMh())) return; }
    await uocLaiGsd([id]);
    const sec = document.querySelector('.ho-so'); if (sec && sec.dataset.id === id) sec.outerHTML = thongTinAnh(id);
    if (WS_CHON !== id) return;
    const cu = document.querySelector('#wsForm .ws-co'), moi = dongCua(id); if (!cu || !moi) return;       // chỉ vẽ lại phần thông tin, giữ nguyên ô đang gõ
    cu.outerHTML = coSanHtml(moi);
    const tin = document.getElementById('bsTin'); if (tin && !tin.textContent && moi.gsd_uoc_luong_m) tin.textContent = goiYGsd(moi);
    veBang();
  }
  const goiYGsd = r => `Mô hình ước lượng GSD khoảng ${r.gsd_uoc_luong_m} m/px (chỉ tham khảo, hãy nhập GSD thật nếu biết).`;
  /* ---------- hỏi tải mô hình ước lượng GSD ngay khi mở app (chỉ khi máy chạy được mô hình và chưa có file) ---------- */
  const trangThaiMh = () => fetch('/api/dqna/gsd', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null);
  async function mayChayDuocMh(){ try { const a = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'}); return !!a?.features.has('shader-f16'); } catch { return false; } }
  /* Mô hình là bắt buộc: hộp thoại không có nút bỏ qua, đóng bằng Esc thì mở lại cho tới khi tải xong */
  function hopTaiMh(tt){
    if (document.querySelector('dialog.mh-tai')) return;
    const mb = Math.round(tt.kich_thuoc / 1048576), dlg = document.createElement('dialog'); dlg.className = 'mh-tai dqna-dlg';
    dlg.innerHTML = `<div class="hd"><h2>Tải mô hình ước lượng GSD</h2></div><div class="bd">
      <p>AirLabel DQNA cần <b>mô hình ước lượng GSD</b> mới dùng được. Tải một lần (<b>${mb} MB</b>, cần Internet), sau đó dùng được cả khi không có mạng.</p>
      <div class="mh-thanh" hidden><i></i></div><p class="hint" id="mhTin"></p></div>
      <div class="ft"><button class="btn pri" type="button" id="mhTai">Tải mô hình</button></div>`;
    document.body.appendChild(dlg); dlg.showModal();
    const q = s => dlg.querySelector(s);
    const loi = e => { q('#mhTin').textContent = 'Không tải được: ' + (e.message || e); q('#mhTai').disabled = false; q('#mhTai').textContent = 'Thử lại'; };
    dlg.addEventListener('cancel', e => e.preventDefault()); dlg.addEventListener('close', () => { if (dlg.isConnected) dlg.showModal(); });
    q('#mhTai').addEventListener('click', () => taiMh(dlg).catch(loi));
    if (tt.dang_tai) taiMh(dlg, true).catch(loi);
  }
  async function taiMh(dlg, dangChay){
    const q = s => dlg.querySelector(s), nut = q('#mhTai'); nut.disabled = true; nut.textContent = 'Đang tải…'; q('.mh-thanh').hidden = false;
    if (!dangChay) { const r = await fetch('/api/dqna/gsd/tai', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}}); if (!r.ok) throw new Error('máy chủ từ chối yêu cầu tải'); }
    for (;;) {
      await new Promise(r => setTimeout(r, 700));
      const t = await trangThaiMh(); if (!t) continue;
      q('.mh-thanh i').style.width = t.phan_tram + '%'; q('#mhTin').textContent = `Đã tải ${t.phan_tram}%`;
      if (t.co && !t.dang_tai) break;
      if (t.loi && !t.dang_tai) { q('#mhTin').textContent = t.loi; nut.disabled = false; nut.textContent = 'Thử lại'; return; }
    }
    GSD_LON = null; DA_UOC.clear();                                              // lần ước lượng sau nạp mô hình vừa tải
    dlg.remove();
    tb('Đã tải xong mô hình ước lượng GSD. Ảnh đã nhận trước đó được ước lượng lại khi bạn mở ảnh.', 'ok', 9000);
    if (document.getElementById('vdWs')?.classList.contains('xem-anh')) tuUoc(WS_CHON).catch(e => console.warn(e));
  }
  async function hoiTaiMh(){
    const tt = await trangThaiMh();
    if (tt?.ho_tro && !tt.co && await mayChayDuocMh()) hopTaiMh(tt);
  }
  /* coGeoGoc: file đã có tọa độ thật, người nhận chỉ bổ sung hệ (EPSG) nên GSD vẫn là của file */
  function datNguonGsd(dong, nguon, coGeoGoc){
    dong.nguon_gsd = !nguon ? '' : nguon === 'georef' ? 'georef' : DQNA_NGUON_FILE.has(nguon) || (nguon === 'nhap_tay' && coGeoGoc) ? 'file' : 'nhap_tay';
  }
  /* Các trường thông tin còn thiếu của một dòng (tính lúc xuất, nên luôn khớp với dữ liệu hiện tại) */
  function thieuCua(r){
    const t = [];
    if (!r.epsg) t.push('toa_do');
    [['ngay_chup', 'ngay_chup'], ['cam_bien', 'cam_bien'], ['nha_cung_cap', 'nha_cung_cap']].forEach(([c, n]) => { if (!String(r[c] ?? '').trim()) t.push(n); });
    return t.join(';');
  }

  /* ---------- giữ bản gốc: ảnh phải chuyển sang .tif thì file gốc (và file tọa độ đi kèm) được lưu nguyên vẹn trong kho ---------- */
  async function luuGoc(id, it, side){
    const ds = [{f: it.f, ten: it.ten}], s = side.get(stemOf(it.ten).toLowerCase()) || side.get(it.ten.toLowerCase()) || {};
    ['aux', 'world', 'prj'].forEach(k => { if (s[k]) ds.push({f: s[k], ten: s[k].name}); });
    const out = [];
    for (let i = 0; i < ds.length; i++) {
      const key = `${id}__goc_${i}`;
      if (await IDB.put('blob', key, ds[i].f)) out.push({ten: ds[i].ten, key});
    }
    return out;
  }

  /* ---------- tọa độ từ dữ liệu nhập tay ---------- */
  function geoNhapTay(v, w, h){
    const gsd = +v.gsd;
    if (!(gsd > 0)) throw new Error('GSD phải lớn hơn 0');
    let epsg = v.epsg ? +v.epsg : null;
    if (epsg && !crsDef(epsg)) throw new Error(`EPSG ${epsg} chưa được hỗ trợ`);
    if (v.che_do === 'goc') {
      if (!epsg) throw new Error('Nhập EPSG của hệ tọa độ');
      const x = +v.a, y = +v.b; if (!isFinite(x) || !isFinite(y)) throw new Error('Nhập X và Y của góc trên-trái');
      return {epsg, ox: x, oy: y, rx: gsd, ry: -gsd, src: 'dqna'};
    }
    const lat = +v.a, lon = +v.b;
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || v.a === '' || v.b === '') throw new Error('Vĩ độ (−90…90) và kinh độ (−180…180) không hợp lệ');
    epsg = epsg || utmFor(lon, lat);
    if (isGeographic(epsg)) {
      const dy = gsd / 110574, dx = gsd / (111320 * Math.cos(lat * Math.PI / 180));
      return {epsg, ox: lon - w / 2 * dx, oy: lat + h / 2 * dy, rx: dx, ry: -dy, src: 'dqna'};
    }
    const [cx, cy] = fromWgs(epsg, [lon, lat]);
    return {epsg, ox: cx - w / 2 * gsd, oy: cy + h / 2 * gsd, rx: gsd, ry: -gsd, src: 'dqna'};
  }

  /* ---------- hộp thoại: thông tin lô + bổ sung metadata ---------- */
  /* Bảng nguồn ảnh và giấy phép (tai_lieu/nguon_anh.csv -> vendor/nguon_anh.json) */
  let NGUON = null;
  async function napNguon(){
    if (NGUON === null) NGUON = await fetch('/vendor/nguon_anh.json').then(r => r.ok ? r.json() : null).then(j => j?.ds || []).catch(() => []);
    return NGUON;
  }
  const chuanHoa = v => boDau(v).replace(/[^a-z0-9]+/g, ' ').trim();
  const nguonKhop = (ds, v) => { v = chuanHoa(v); return v ? ds.find(n => [n.ma, n.ten, ...(n.ten_goi_khac || [])].some(x => chuanHoa(x) === v)) : null; };
  const BAN_DO_TRUC_TUYEN = /\b(google|bing|baidu|mapbox|yandex|esri|arcgis|world imagery|screenshot|chup man hinh|ban do truc tuyen|web map)\b/;
  async function hoiLo(ds){
    const nguon = await napNguon();
    const noiLuu = await fetch('/api/dqna/csv/thu_muc', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null);
    return new Promise(done => {
      const cu = (() => { try { return JSON.parse(store.get('dqna_lo') || '{}'); } catch { return {}; } })();
      const thieu = ds.filter(x => x.can_bo_sung), loi = ds.filter(x => x.r.loi || x.khong), trungL = ds.filter(x => x.trung), ok = ds.filter(x => !x.can_bo_sung && !x.r.loi && !x.khong && !x.trung);
      const dlg = document.createElement('dialog'); dlg.className = 'wide dqna-dlg';
      const g = (k, d = '') => esc(cu[k] ?? d);
      /* ảnh không có tọa độ và không có EXIF GPS: điền sẵn vĩ độ, kinh độ giả ngay khi nhận */
      const gia = thieu.map(x => x.r.geo || x.r.gps ? null : {lat: so(Math.random() * 160 - 80, 6), lon: so(Math.random() * 360 - 180, 6)});
      const oTd = (i, k, x) => { const g = gia[i]?.[k === 'a' ? 'lat' : 'lon']; return `<input data-k="${k}" size="11" value="${g ?? (x.r.gps ? so(k === 'a' ? x.r.gps.lat : x.r.gps.lon, 7) : '')}" ${g ? `data-gia="${g}"` : ''} ${x.r.geo ? 'disabled' : ''}>${g ? ' <span class="muted td-gia">(giả)</span>' : ''}`; };
      const hang = thieu.map((x, i) => `<tr data-i="${i}"><td class="mono">${esc(x.ten)}<br><span class="muted">${x.r.w}×${x.r.h}${x.r.geo ? ' · có tọa độ, thiếu hệ (EPSG)' : ''}</span></td>
        <td>${oTd(i, 'a', x)}</td><td>${oTd(i, 'b', x)}</td>
        <td><input data-k="gsd" size="7" value="${x.r.geo ? '1' : ''}" ${x.r.geo ? 'disabled' : ''}></td><td><input data-k="epsg" size="7" placeholder="${x.r.geo ? 'bắt buộc' : 'tự chọn UTM'}"></td></tr>`).join('');
      dlg.innerHTML = `<div class="hd"><h2>Nhận ảnh vào AirLabel DQNA</h2></div><div class="bd">
        <p class="hint">${ds.length} mục: <b>${ok.length}</b> đủ metadata ${thieu.length ? `· <b>${thieu.length}</b> thiếu tọa độ/hệ (điền bên dưới)` : ''} ${loi.length ? `· <b>${loi.length}</b> không đọc được (chỉ ghi vào sổ)` : ''} ${trungL.length ? `· <b>${trungL.length}</b> trùng ảnh đã nhận (bỏ qua: ${esc(trungL.slice(0, 4).map(x => x.ten + ' = ' + x.trung).join('; '))}${trungL.length > 4 ? '…' : ''})` : ''}.
        Ảnh không phải GeoTIFF được chuyển sang .tif 8 bit RGB; GeoTIFF đủ tọa độ giữ nguyên file.</p>
        ${loi.length ? `<ul class="hint dqna-loi">${loi.map(x => `<li><span class="mono">${esc(x.ten)}</span>: ${esc(x.khong ? `định dạng ${x.khong} trình duyệt không giải mã được. Chuyển sang GeoTIFF bằng QGIS (Export → Save as) hoặc GDAL (gdal_translate) rồi nhận lại` : x.r.loi)}</li>`).join('')}</ul>` : ''}
        <div hidden aria-hidden="true">${/* Bản 1.2.3: bỏ 8 ô "Thông tin lô" khỏi hộp thoại; các ô giữ lại ở dạng ẩn (để trống) cho phần xử lý phía sau; mã ảnh luôn lấy theo tên file */''}
          <input id="dqNcc"><input id="dqNgay"><input id="dqCb"><input id="dqGp"><input id="dqLoai"><input id="dqNguoi" value="${esc(prefs.nv ?? '')}">
          <select id="dqNhay"><option value="">Không</option></select><p id="dqNguonTin"></p>
          <input type="checkbox" id="dqGiuTen" checked><input id="dqTienTo" value="DQNA"></div>
        ${noiLuu ? `<h3>Nơi lưu dữ liệu</h3>
        <div class="dqna-luu"><input id="dqDuong" value="${esc(noiLuu.duong)}" spellcheck="false" autocomplete="off" aria-label="Thư mục lưu dữ liệu"${noiLuu.chon ? ' readonly' : ''}>${noiLuu.chon ? '<button class="btn" type="button" id="dqChon">Chọn thư mục…</button>' : ''}</div>
        <p class="hint">Thư mục này chứa <b>dqna_anh.csv</b> và mỗi ảnh một thư mục riêng (ảnh .tif và metadata), tự cập nhật khi dữ liệu đổi.</p>` : ''}
        ${thieu.length ? `<h3>Bổ sung tọa độ</h3>
        <p class="hint">Vĩ độ, kinh độ có chữ <b>(giả)</b> là số tool tự điền. Biết vị trí thật thì gõ đè lên; để nguyên cũng được, không cần nhập GSD.</p>
        <table class="dqna-bang"><thead><tr><th>Ảnh</th><th id="thA">Vĩ độ</th><th id="thB">Kinh độ</th><th>GSD (m/px)</th><th>EPSG</th></tr></thead><tbody>${hang}</tbody></table>
        <p class="hint">Kinh độ/vĩ độ lấy sẵn từ EXIF GPS nếu có. Nếu không nhập EPSG, app dùng múi UTM WGS84 theo kinh độ. GSD là độ phân giải mặt đất của ảnh (m/pixel).</p>` : ''}
        <p class="hint" id="dqLoi" style="color:var(--bad,#c0392b)"></p></div>
        <div class="ft"><button class="btn ghost" type="button" id="dqHuy">Hủy</button><button class="btn pri" type="button" id="dqOk">Nhận ảnh</button></div>`;
      document.body.appendChild(dlg); dlg.showModal();
      dlg.querySelectorAll('tr[data-i]').forEach(tr => { const x = thieu[+tr.dataset.i], im = document.createElement('img'); im.className = 'xt'; im.alt = 'Xem trước ' + x.ten; im.title = 'Bấm để xem lớn'; tr.children[0].prepend(im); ganXt(im, {khoa: 'nhan:' + x.ten + ':' + x.f.size + ':' + x.f.lastModified, lay: async () => x.f, ten: x.ten}); });
      const q = s => dlg.querySelector(s);
      /* nguồn khớp bảng nguồn ảnh: điền sẵn giấy phép (nếu ô còn trống hoặc do lần trước tự điền) và nhắc yêu cầu ghi nguồn; nguồn là bản đồ trực tuyến thì cảnh báo */
      const capNguon = () => {
        const v = q('#dqNcc').value, n = nguonKhop(nguon, v), gp = q('#dqGp'); let tin = '';
        if (n) {
          if (!gp.value.trim() || gp.dataset.tu === '1') { gp.value = n.giay_phep; gp.dataset.tu = '1'; }
          tin = `${n.ten} · ${n.giay_phep} · ${n.yeu_cau_ghi_nguon === 'bat_buoc' ? 'BẮT BUỘC ghi nguồn: ' + n.cau_ghi_nguon : 'không bắt buộc ghi nguồn'}${n.han_che ? ' · Lưu ý: ' + n.han_che : ''}${n.da_xac_minh === 'co' ? '' : ' · giấy phép chưa được xác minh lại, đọc lại trang điều khoản trước khi công bố'}.`;
        } else if (BAN_DO_TRUC_TUYEN.test(chuanHoa(v))) tin = 'Cảnh báo: ảnh lấy từ bản đồ trực tuyến thường không được phép dùng lại hay công bố. Chỉ dùng khi có giấy phép rõ ràng và ghi đúng nguồn.';
        else if (v.trim()) tin = 'Nguồn này chưa có trong bảng nguồn ảnh (tai_lieu/nguon_anh.csv): nhớ ghi giấy phép.';
        q('#dqNguonTin').textContent = tin;
      };
      q('#dqNcc').addEventListener('input', capNguon); q('#dqGp').addEventListener('input', () => { q('#dqGp').dataset.tu = ''; }); capNguon();
      const boGia = i => { if (!i?.dataset.gia) return; delete i.dataset.gia; i.nextElementSibling?.remove(); };      // đã thay bằng số thật thì bỏ chữ (giả)
      dlg.querySelector('tbody')?.addEventListener('input', e => { if (e.target.dataset.k === 'a' || e.target.dataset.k === 'b') { delete e.target.closest('tr').dataset.sb; boGia(e.target); } });   // sửa tay thì không còn là tọa độ sân bay
      const dong = v => { dlg.close(); dlg.remove(); done(v); };
      /* Cửa sổ chọn thư mục của Windows chỉ mở khi người dùng bấm nút; Hủy thì giữ thư mục đang dùng. */
      let dangChon = false;
      const moChon = async () => {
        if (dangChon) return; dangChon = true; q('#dqOk').disabled = true; q('#dqChon').disabled = true; q('#dqLoi').textContent = '';
        try {
          const r = await fetch('/api/dqna/csv/chon', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1', 'Content-Type': 'application/json'}, body: JSON.stringify({duong: q('#dqDuong').value.trim()})});
          const j = await r.json(); if (!r.ok) throw new Error(j.loi); if (j.duong) q('#dqDuong').value = j.duong;
        } catch (e) { q('#dqDuong').readOnly = false; q('#dqLoi').textContent = 'Không mở được cửa sổ chọn thư mục, hãy gõ đường dẫn vào ô. ' + (e.message || ''); }
        dangChon = false; q('#dqOk').disabled = false; q('#dqChon').disabled = false;
      };
      q('#dqChon')?.addEventListener('click', moChon);
      q('#dqHuy').addEventListener('click', () => dong(null));
      dlg.addEventListener('cancel', e => { e.preventDefault(); dong(null); });
      q('#dqOk').addEventListener('click', async () => {
        const lo = {nha_cung_cap: q('#dqNcc').value.trim(), ngay_chup: q('#dqNgay').value.trim(), cam_bien: q('#dqCb').value.trim(), giay_phep: q('#dqGp').value.trim(),
          loai: q('#dqLoai').value.trim(), nguoi_nhan: q('#dqNguoi').value.trim(), nhay_cam: q('#dqNhay').value};
        if (lo.ngay_chup && !/^\d{4}(-\d\d(-\d\d)?)?$/.test(lo.ngay_chup)) { q('#dqLoi').textContent = 'Ngày chụp phải dạng YYYY, YYYY-MM hoặc YYYY-MM-DD.'; return; }
        if (lo.loai && !/^[123]$/.test(lo.loai)) { q('#dqLoi').textContent = 'Loại sân bay chỉ nhận 1, 2 hoặc 3.'; return; }
        const giu = q('#dqGiuTen').checked, tt = (q('#dqTienTo').value.trim() || 'DQNA').replace(/[^A-Za-z0-9_\-]+/g, '_');
        const che = 'tam', nhap = [];
        if (thieu.length) {
          for (const [i, tr] of [...dlg.querySelectorAll('tbody tr')].entries()) {
            const v = {che_do: che, sb: tr.dataset.sb || ''}; tr.querySelectorAll('input').forEach(inp => { v[inp.dataset.k] = inp.value.trim(); });
            v.gia = che === 'tam' && ['a', 'b'].every(k => tr.querySelector(`[data-k="${k}"]`).dataset.gia);
            // không nhập GSD và không tự gõ tọa độ (số giả, ô trống, hoặc số EXIF để nguyên): nhận ảnh, không định vị
            const goNguyen = ['a', 'b'].every(k => { const i = tr.querySelector(`[data-k="${k}"]`); return !i.value.trim() || i.value === i.defaultValue; });
            if (!v.gsd && (v.gia || goNguyen)) { nhap.push(null); continue; }
            if (thieu[i].r.geo) { if (!v.epsg) { nhap.push(null); continue; } if (!/^\d+$/.test(v.epsg || '') || !crsDef(+v.epsg)) { q('#dqLoi').textContent = `${thieu[i].ten}: nhập EPSG hợp lệ cho ảnh này.`; return; } nhap.push({epsg: +v.epsg}); continue; }
            try { geoNhapTay(v, thieu[i].r.w, thieu[i].r.h); } catch (err) { q('#dqLoi').textContent = `${thieu[i].ten}: ${err.message}`; return; }
            nhap.push(v);
          }
        }
        const duong = q('#dqDuong')?.value.trim();
        if (noiLuu && duong !== noiLuu.duong) {
          try {
            const r = await fetch('/api/dqna/csv/thu_muc', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1', 'Content-Type': 'application/json'}, body: JSON.stringify({duong})});
            const j = await r.json(); if (!r.ok) throw new Error(j.loi);
          } catch (e) { q('#dqLoi').textContent = 'Không dùng được thư mục này: ' + (e.message || e); return; }
        }
        store.set('dqna_lo', JSON.stringify({...lo, nhay_cam: undefined, giu_ten: giu, tien_to: tt}));      // nhạy cảm không nhớ sang lô sau: mỗi lô phải chọn lại
        const soGia = [...dlg.querySelectorAll('tbody tr')].map(tr => { const [a, b] = ['a', 'b'].map(k => tr.querySelector(`[data-k="${k}"]`)?.dataset.gia); return a && b ? {lat: +a, lon: +b} : null; });
        dong({lo, giu, tt, che, nhap, soGia, thieu: thieu.map(x => x.ten)});
      });
    });
  }

  /* ---------- chuyển sang GeoTIFF ---------- */
  async function chuyenSangTif(it, geo, id){
    const {w, h} = it.r;
    if (w * h > ANH_LON.toiDa || Math.max(w, h) > 32767) throw new Error(`ảnh ${w}×${h} quá lớn để chuyển trong app (tối đa ${Math.round(ANH_LON.toiDa / 1e6)} triệu pixel); hãy chuyển bằng QGIS/GDAL`);
    const lon = w * h >= ANH_O;
    let canvas;
    if (it.ext === 'tif' || it.ext === 'tiff') canvas = (await decodeImage(it.f, it.f.name, undefined, false, true)).canvas;
    else {
      const bm = await createImageBitmap(it.f);
      if (lon) { const file = await tifTheoO(bm, w, h, geo, id); bm.close?.(); return file; }
      canvas = document.createElement('canvas'); canvas.width = bm.width; canvas.height = bm.height;
      const c = canvas.getContext('2d', {willReadFrequently: true}); c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.drawImage(bm, 0, 0); bm.close?.();
    }
    if (!canvas) throw new Error('không dựng được ảnh để chuyển');
    if (lon) { const file = await tifTheoO(canvas, w, h, geo, id); canvas.width = canvas.height = 1; return file; }
    const data = canvasRGB(canvas); canvas.width = canvas.height = 1;
    return new File([writeGeoTiff({w, h, spp: 3, data, geo: geo || null})], id + '.tif', {type: 'image/tiff'});
  }

  /* Ảnh rất lớn: ghi GeoTIFF dạng ô 256, mỗi lần một hàng ô, nên không cần canvas hay mảng cỡ cả ảnh; app cũng mở lại được theo ô */
  async function tifTheoO(nguon, w, h, geo, id){
    const O = 256, ngang = Math.ceil(w / O), soHang = Math.ceil(h / O), o1 = O * O * 3;
    const c = document.createElement('canvas'); c.width = w; c.height = O;
    const g = c.getContext('2d', {willReadFrequently: true});
    const phan = [writeGeoTiff({w, h, spp: 3, data: new Uint8Array(0), geo: geo || null, canhO: O})];
    for (let j = 0; j < soHang; j++) {
      const cao = Math.min(O, h - j * O);
      g.fillStyle = '#000'; g.fillRect(0, 0, w, O); g.drawImage(nguon, 0, j * O, w, cao, 0, 0, w, cao);
      const d = g.getImageData(0, 0, w, O).data, hang = new Uint8Array(ngang * o1);
      for (let i = 0; i < ngang; i++) {
        const rong = Math.min(O, w - i * O);
        for (let y = 0; y < cao; y++)
          for (let x = 0, s = (y * w + i * O) * 4, p = i * o1 + y * O * 3; x < rong; x++, s += 4, p += 3) { hang[p] = d[s]; hang[p + 1] = d[s + 1]; hang[p + 2] = d[s + 2]; }
      }
      phan.push(new Blob([hang]));
      if (j % 4 === 3) { busy('Đang chuyển ảnh lớn sang GeoTIFF', j / soHang, `${w}×${h}`); await tick(); }
    }
    c.width = c.height = 1;
    return new File(phan, id + '.tif', {type: 'image/tiff'});
  }

  /* ---------- luồng chính: gọi từ addFiles ---------- */
  /* ===== Ảnh thêm ở tab "Chuẩn bị dữ liệu" ở lại đó cho đến khi đủ thông tin (tọa độ, ngày chụp, cảm biến, nhà cung cấp, giấy phép) mới sang tab Gán nhãn =====
     Ảnh đang chờ: dòng sổ có _cho, file .tif nằm trong kho (IDB blob) nhưng chưa vào danh sách ảnh. BO_QUA: file đã qua nhận ảnh, nạp thẳng vào danh sách. */
  const BO_QUA = new WeakSet();
  async function nhan(all, tifs){
    if (all.length && all.every(f => BO_QUA.has(f))) return tifs;
        await napSo();
    const files = [];
    for (const f of all) {                                         // ảnh nằm trong zip là đối tượng {name, lay}: mở ra thành File
      if (f instanceof File) files.push(f);
      else if (f && f.lay && DQNA_RE.test(f.name)) files.push(await f.lay());
    }
    const side = new Map(), cuaTif = new Set(tifs.filter(f => f instanceof File));
    const items = [], passthrough = [];
    for (const f of files) {
      const e = ext(f.name), ten = f.name;
      if (/\.aux\.xml$/i.test(ten)) { const k = ten.slice(0, -8).toLowerCase(); (side.get(k) || side.set(k, {}).get(k)).aux = f; side.set(stemOf(k), side.get(k)); continue; }
      if (e === 'prj' || DQNA_WORLD.has(e)) { const k = stemOf(ten).toLowerCase(), s = side.get(k) || side.set(k, {}).get(k); if (e === 'prj') s.prj = f; else s.world = f; continue; }
      if (cuaTif.has(f) || e === 'tif' || e === 'tiff') { if (/(^|\/)(image|layers|label|meta)\//i.test((f.webkitRelativePath || '').replace(/\\/g, '/'))) { passthrough.push(f); continue; } items.push({f, ten, ext: e}); }
      else if (DQNA_RASTER.has(e)) items.push({f, ten, ext: e});
      else if (DQNA_KHONG[e]) items.push({f, ten, ext: e, khong: DQNA_KHONG[e], r: {loi: '', w: 0, h: 0}});
    }
    if (!items.length) return tifs;                                // không có gì để DQNA xử lý (chỉ zip, ảnh trong gói V2…)
    /* chỉ coi là trùng khi ảnh còn trong tool (danh sách Gán nhãn hoặc đang chờ bổ sung); ảnh đã xóa thì nhận lại được, dòng sổ cũ được thay */
    const conDung = r => images.has(r.image_id) || r._cho;
    const hashDa = new Map(REG.rows.filter(r => r.sha256_goc && conDung(r)).map(r => [r.sha256_goc, r.image_id]));
    const ds = [];
    for (let k = 0; k < items.length; k++) {
      const it = items[k]; busy('Đang đọc metadata', k / items.length, it.ten); await tick();
      if (!it.khong) it.r = await phanTich(it, side);
      it.hash = '';
      if (!it.khong && !it.r.loi && it.f.size <= SHA_MAX) { try { it.hash = await sha256Hex(new Uint8Array(await it.f.arrayBuffer())); } catch {} }
      if (it.hash && hashDa.has(it.hash)) it.trung = hashDa.get(it.hash);                     // ảnh y hệt đã nhận trước đó: không hỏi, không nhận lại
      it.can_bo_sung = !it.khong && !it.trung && !it.r.loi && !day(it.r.geo);
      ds.push(it);
    }
    busy(null);
    const kq = await hoiLo(ds);
    if (!kq) return null;
    const nhanLai = new Set(ds.filter(x => !x.trung && !x.khong && !x.r.loi && x.hash).map(x => x.hash));
    REG.rows = REG.rows.filter(r => !(r.sha256_goc && nhanLai.has(r.sha256_goc) && !conDung(r)));
    ds.filter(x => x.can_bo_sung).forEach((x, i) => { x.nhap = kq.nhap[i]; x.soGia = kq.soGia?.[i]; });
    const dungId = new Set([...images.keys(), ...REG.rows.map(r => r.image_id)]);
    const so_tt = [...dungId].reduce((m, k) => /^\d+$/.test(k) ? Math.max(m, +k) : m, 0);                 // mã ảnh là số thứ tự, đánh tiếp số lớn nhất đang có
    const rong = String(so_tt + ds.filter(x => !x.trung).length).length;                                     // 1–9 ảnh: 1; từ 10: 01; từ 100: 001
    let n = so_tt, ra = [], daBoSung = 0, loi = 0, trung = 0;
    for (let k = 0; k < ds.length; k++) {
      const it = ds[k], r = it.r; busy('Đang nhận ảnh', k / ds.length, it.ten); await tick();
      const dong = Object.fromEntries(DQNA_COT.map(c => [c, '']));
      Object.assign(dong, {ten_goc: it.ten, dinh_dang_goc: it.ext, kich_thuoc_goc_byte: it.f.size, nguoi_nhan: kq.lo.nguoi_nhan, ngay_nhan: new Date().toLocaleDateString('sv'),
        nha_cung_cap: kq.lo.nha_cung_cap || DQNA_MAC_DINH, giay_phep: kq.lo.giay_phep, loai: kq.lo.loai, cam_bien: kq.lo.cam_bien || [r.exif?.hang, r.exif?.may].filter(Boolean).join(' ') || DQNA_MAC_DINH,
        ngay_chup: kq.lo.ngay_chup || r.exif?.ngay || DQNA_MAC_DINH, nhay_cam: kq.lo.nhay_cam || DQNA_NHAY_MAC_DINH});
      const hong = !!(it.khong || r.loi), hash = it.hash;
      if (!hong && (it.trung || (hash && hashDa.has(hash)))) { trung++; continue; }                // ảnh y hệt đã nhận: bỏ qua, không tốn số thứ tự mã ảnh
      /* ảnh không đọc được nhận lại lần nữa: dùng lại đúng dòng cũ (cùng tên và cỡ file) thay vì thêm dòng mới */
      const dongCu = hong ? REG.rows.find(x => x.trang_thai_metadata === 'khong_doc_duoc' && x.ten_goc === it.ten && +x.kich_thuoc_goc_byte === it.f.size) : null;
      let id = dongCu ? dongCu.image_id : pad(++n, rong);
      if (hong) {
        dong.image_id = id; dong.trang_thai_metadata = 'khong_doc_duoc'; dong.chuyen_doi = 'khong_chuyen_duoc';
        dong.ghi_chu = it.khong ? `định dạng ${it.khong}: chuyển sang GeoTIFF bằng QGIS/GDAL rồi nhận lại` : r.loi; loi++;
        REG.rows = REG.rows.filter(x => !(x.image_id === id && x.trang_thai_metadata === 'khong_doc_duoc')); REG.rows.push(dong); continue;
      }
      let base = id, i = 2; while (dungId.has(id)) id = `${base}_${i++}`; dungId.add(id);
      const laTif = it.ext === 'tif' || it.ext === 'tiff';
      let geo = r.geo, nguon = r.nguon, tt = day(geo) ? (nguon === 'tif' ? 'day_du' : 'da_bo_sung') : 'thieu_toa_do', ghi = '';
      if (it.can_bo_sung && it.nhap) {
        try {
          geo = r.geo ? {...r.geo, epsg: it.nhap.epsg} : geoNhapTay(it.nhap, r.w, r.h);
          nguon = it.nhap.gia && !r.geo ? 'ngau_nhien' : !r.geo && r.gps && String(it.nhap.a) === so(r.gps.lat, 7) ? 'exif_gps' : it.nhap.sb && !r.geo ? 'san_bay' : 'nhap_tay'; tt = 'da_bo_sung'; daBoSung++;
          if (nguon === 'san_bay') ghi = `tâm ảnh lấy theo sân bay ${it.nhap.sb}`;
          else if (r.geo) ghi = 'hệ tọa độ (EPSG) do người nhận nhập';
        } catch (err) { ghi = err.message; geo = r.geo; tt = 'thieu_toa_do'; }
      }
      let file = it.f, cd = 'giu_nguyen';
      if (!laTif || (day(geo) && (nguon !== 'tif' || geo !== r.geo))) {     // ảnh khác định dạng, hoặc TIF vừa có thêm tọa độ/hệ: ghi lại thành GeoTIFF
        try { file = await chuyenSangTif(it, day(geo) ? geo : null, id); cd = 'chuyen_sang_tif'; }
        catch (err) { dong.image_id = id; dong.trang_thai_metadata = 'khong_doc_duoc'; dong.chuyen_doi = 'khong_chuyen_duoc'; dong.ghi_chu = err.message || String(err); loi++; REG.rows = REG.rows.filter(x => x.image_id !== id); REG.rows.push(dong); continue; }
      } else if (id !== safeId(it.ten) || !/\.tiff?$/i.test(it.ten)) file = new File([it.f], id + '.tif', {type: 'image/tiff'});
      else if (it.ten !== id + '.tif') file = new File([it.f], id + '.tif', {type: 'image/tiff'});
      Object.assign(dong, {image_id: id, x_px: r.w, y_px: r.h, bands: cd === 'chuyen_sang_tif' ? 3 : r.bands, bit: cd === 'chuyen_sang_tif' ? 8 : r.bit, sha256_goc: hash,
        chuyen_doi: cd, trang_thai_metadata: tt, nguon_metadata: tt === 'thieu_toa_do' ? '' : nguon, tep_tif: id + '.tif', ghi_chu: ghi});
      await dienGeo(dong, geo, r.w, r.h);
      if (r.gsdUoc && !dong.gsd_m) Object.assign(dong, {gsd_uoc_luong_m: so(r.gsdUoc.gsd, 2), gsd_uoc_mo_hinh: r.gsdUoc.mh, gsd_uoc_sai_so_m: saiSoGsd(r.gsdUoc.gsd, r.gsdUoc.mh, r.gsdUoc.tan, r.gsdUoc.saiSo)});   // chỉ khi ảnh không có GSD thật
      if (tt !== 'thieu_toa_do') datNguonGsd(dong, nguon, !!r.geo); else if (!r.geo) toaDoSan(dong, r.gps, it.soGia);
      if (cd === 'chuyen_sang_tif') {                                // giữ file gốc (và file tọa độ đi kèm) để đối chiếu về sau; GeoTIFF giữ nguyên thì chính nó là bản gốc
        dong._goc = await luuGoc(id, it, side);
        if (!dong._goc.length) dong.ghi_chu = (dong.ghi_chu ? dong.ghi_chu + '; ' : '') + 'không lưu được file gốc vào kho';
      } else dong._goc = [];
      REG.rows = REG.rows.filter(x => x.image_id !== id && !(x.trang_thai_metadata === 'khong_doc_duoc' && x.ten_goc === it.ten && +x.kich_thuoc_goc_byte === it.f.size)); REG.rows.push(dong); if (hash) hashDa.set(hash, id);
      ra.push(file);
    }
    busy(null);
    LOC = ''; await luuSo(); if (CHE_DO === 'data') CHO_FIT = true; capNhatNut();
    const tom = [`${ra.length} ảnh được nhận`, daBoSung ? `${daBoSung} đã bổ sung tọa độ` : '', trung ? `${trung} trùng` : '', loi ? `${loi} không đọc được` : ''].filter(Boolean).join(' · ');
    const daCo = ds.filter(x => x.trung).map(x => { return `${x.ten} (đã có: ${x.trung})`; });
    if (!ra.length && !loi && daCo.length) tb(`Không thêm ảnh nào: ${daCo.length} ảnh đã có sẵn. ${daCo.slice(0, 3).join('; ')}${daCo.length > 3 ? '…' : ''}`, 'warn', 9000);
    else tb(tom + '. File CSV đã được ghi lại.', loi ? 'warn' : 'ok', 8000);
    dongChiTiet();
    const out = [...ra, ...passthrough]; out.dqnaXong = true;
    return out;
  }

  /* ---------- sổ nhận ảnh: xem, xuất CSV, lưu ra thư mục ---------- */
  const cell = v => { v = v == null ? '' : String(v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function dongHienTai(r){
    const img = images.get(r.image_id), out = {...r};
    out.thieu = thieuCua(out); out.hang_gsd = hangGsd(out.gsd_m)?.[0] || '';
    const gia = duoiGia(r); if (gia) { out.tam_lat += gia; out.tam_lon += gia; }
    ['epsg', 'ma_icao', 'ten_san_bay'].forEach(c => { out[c] = hoacNaN(out[c]); });
    if (img) { out.trang_thai_gan = STATUS_NAME[statusShown(img)] || img.status; out.so_nhan = (img === cur ? feats.size : (img.feats || []).length); }
    return out;
  }
  const dongSach = r => Object.fromEntries(DQNA_COT.map(c => [c, c === 'hang_gsd' ? (hangGsd(r.gsd_m)?.[0] || '') : r[c] ?? '']));          // bỏ các trường nội bộ (bắt đầu bằng _)
  const csvTu = ds => '﻿' + [DQNA_COT.map(c => c === 'nhay_cam' ? 'khu_vuc' : c).join(','), ...ds.map(r => DQNA_COT.map(c => cell(r[c])).join(','))].join('\r\n') + '\r\n';
  const csvText = () => csvTu(REG.rows.map(dongHienTai));
  /* File CSV cố định: mỗi lần sổ đổi thì ghi đè (thứ tự dòng = thứ tự nhận ảnh). Máy chủ cục bộ ghi file, không tạo file mới. */
  let CSV_HEN = 0, CSV_LOI = '', CSV_CHUOI = Promise.resolve();
  function sauKhiThemAnh(){ ghiCsvSau(); if (CHE_DO === 'data') veBang(); }                 // gọi khi ảnh đã vào kho và tab Gán nhãn
  function ghiCsvSau(){ clearTimeout(CSV_HEN); CSV_HEN = setTimeout(() => { CSV_CHUOI = CSV_CHUOI.then(ghiCsv); }, 250); }
  async function dongBoThuMuc(){                                                // thư mục riêng của từng ảnh, cạnh file CSV
    const ten = c => c === 'nhay_cam' ? 'khu_vuc' : c;
    const hang = REG.rows.map(r => { const d = dongSach(dongHienTai(r)); return {id: r.image_id, meta: Object.fromEntries(DQNA_COT.map(c => [ten(c), d[c]]))}; });
    const xoa = [...CHO_XOA].filter(id => !dongCua(id));
    if (!hang.length && !xoa.length) return '';
    const r = await fetch('/api/dqna/thu_muc_anh', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1', 'Content-Type': 'application/json'}, body: JSON.stringify({hang, xoa})});
    const j = await r.json().catch(() => ({})); if (!r.ok) return j.loi || 'máy chủ trả mã ' + r.status;
    xoa.forEach(id => CHO_XOA.delete(id));
    if (j.bo_qua?.length) tb(`Không ghi được thư mục cho ảnh ${j.bo_qua.slice(0, 5).join(', ')}: đã có thư mục cùng tên không do tool tạo.`, 'warn', 9000);
    return '';
  }
  async function ghiCsv(){
    let loi = '';
    try {
      if (REG.rows.length) {                                                       // sổ trống thì không tạo CSV rỗng
        const r = await fetch('/api/dqna/csv', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1', 'Content-Type': 'text/csv;charset=utf-8'}, body: csvText()});
        const j = await r.json().catch(() => ({})); if (!r.ok) loi = j.loi || 'máy chủ trả mã ' + r.status; else veCsvTt(j.duong);
      }
      if (!loi) loi = await dongBoThuMuc();
    } catch (e) { loi = e.message || String(e); }
    if (loi && loi !== CSV_LOI) tb('Chưa ghi được file CSV: ' + loi, 'bad', 9000);
    CSV_LOI = loi; const tt = document.getElementById('vdCsvTt');
    if (tt) { tt.classList.toggle('loi', !!loi); tt.textContent = loi ? 'Chưa ghi được file CSV' : ''; tt.title = loi; }
    if (loi) CSV_HEN = setTimeout(() => { CSV_CHUOI = CSV_CHUOI.then(ghiCsv); }, 5000);                 // vd file đang mở trong Excel: thử lại
  }
  function veCsvTt(duong){ const b = document.getElementById('vdMoCsv'); if (b && duong) b.title = 'File CSV tự ghi đè mỗi khi dữ liệu đổi:\n' + duong; }
  async function moThuMucCsv(){
    const r = await fetch('/api/dqna/csv/mo', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}});
    if (!r.ok) throw new Error('máy chủ từ chối');
  }

  /* ---------- cập nhật sổ khi người dùng định vị tay (Định vị ảnh) hoặc bỏ định vị: dòng lên mức B kèm RMSE, bỏ định vị thì trả về như lúc nhận ---------- */
  async function capNhatTuGeo(img){
    if (!img) return;
    await napSo();
    const r = dongCua(img.id); if (!r) return;
    if (r._truoc) Object.assign(r, r._truoc);                                       // luôn tính từ trạng thái lúc nhận, nên gọi nhiều lần không cộng dồn
    const geo = img.geo;
    if (geo?.src === 'georef' && day(geo)) {
      r._truoc = r._truoc || Object.fromEntries(DQNA_COT_GEO.map(c => [c, r[c]]));
      await dienGeo(r, geo, img.w, img.h);
      Object.assign(r, {trang_thai_metadata: 'da_bo_sung', nguon_metadata: 'georef'});
      datNguonGsd(r, 'georef', false);
      const n = geo.gcp?.length || 0, toiThieu = n <= (geo.kieu === 'affine' ? 3 : 2);
      r.ghi_chu = String(r.ghi_chu || '').split('; ').filter(x => x && !/^(tâm ảnh lấy theo sân bay|hệ tọa độ \(EPSG\) do người nhận nhập)/.test(x))     // ghi chú về nguồn tọa độ cũ không còn đúng
        .concat(`định vị tay ${n || '?'} điểm${toiThieu ? ' (đúng số điểm tối thiểu nên RMSE luôn bằng 0, chưa kiểm được sai số: thêm điểm ở các góc ảnh)' : ''}`).join('; ');
    } else delete r._truoc;
    tinhLechGsd(r);
    await luuSo();
  }

  /* Bảng số CSV: màn hình chính của tab Chuẩn bị dữ liệu, xếp theo GSD tăng dần (file CSV giữ thứ tự nhận ảnh). Bấm một dòng để mở ảnh. */
  const CHON = new Set();                                                       // mã các ảnh đang tích trong bảng
  function capNhatXoa(){
    const b = document.getElementById('vdXoa'); if (b) { b.disabled = !CHON.size; b.textContent = CHON.size ? `Xóa ảnh (${CHON.size})` : 'Xóa ảnh'; }
    const h = document.getElementById('chonHet'), n = dsWs().length; if (h) { h.checked = !!n && CHON.size === n; h.indeterminate = CHON.size > 0 && CHON.size < n; }
  }
  async function xoaDaChon(){
    const ids = dsWs().map(r => r.image_id).filter(id => CHON.has(id)); if (!ids.length) return;
    const trong = ids.filter(id => images.has(id)), ngoai = ids.filter(id => !images.has(id));
    if (trong.length) { await deleteImages(trong); if (trong.some(id => images.has(id))) return; }        // hỏi lại và Hoàn tác như khi xóa ở tab Gán nhãn
    else if (!confirm(`Xóa ${ngoai.length} ảnh đã chọn cùng thông tin của chúng? Không hoàn tác được.`)) return;
    if (ngoai.length) { for (const id of ngoai) await IDB.del('blob', id); await donGoc(await boDong(ngoai)); }
    CHON.clear(); capNhatNut(); veBang();
  }
  function veBang(){
    const g = document.getElementById('vdSo'), ws = document.getElementById('vdWs'); if (!g || !ws) return;
    ws.classList.toggle('co-anh', REG.rows.length > 0); capNhatMeta();
    const hien = new Set(dsWs().map(r => r.image_id)); CHON.forEach(id => { if (!hien.has(id)) CHON.delete(id); });
    if (!REG.rows.length) { g.innerHTML = ''; capNhatXoa(); return; }
    const cot = ['Mã ảnh', 'Tên gốc', 'GSD (m/px)', 'Hạng GSD', 'Vĩ độ', 'Kinh độ', 'EPSG', 'ICAO', 'Ngày chụp', 'Cảm biến', 'Nhà cung cấp', 'Khu vực', ''];
    const cuon = g.scrollTop;
    g.innerHTML = `<table class="dqna-bang"><thead><tr><th class="o-chon"><input type="checkbox" id="chonHet" aria-label="Chọn tất cả ảnh đang hiện"></th>${cot.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${dsWs().map(r => `<tr data-id="${esc(r.image_id)}" tabindex="0"><td class="o-chon"><input type="checkbox" class="chonAnh"${CHON.has(r.image_id) ? ' checked' : ''} aria-label="Chọn ảnh ${esc(r.image_id)}"></td><td class="mono"><span class="xt-o">${r.tep_tif ? theXt(r.image_id) : ''}${esc(r.image_id)}${r.tep_tif ? '' : ` <span class="chip bad" title="${esc(r.ghi_chu)}">không đọc được</span>`}</span></td><td>${esc(r.ten_goc)}</td><td>${r.gsd_m ? esc(r.gsd_m) : r.gsd_uoc_luong_m ? `${esc(r.gsd_uoc_luong_m)} <span class="muted" title="GSD do mô hình ước lượng và sai số dự kiến, chỉ tham khảo">(ước lượng ±${esc(r.gsd_uoc_sai_so_m)})</span>` : ''}</td><td>${esc(hangGsd(r.gsd_m || r.gsd_uoc_luong_m)?.[1] || '')}</td>${[r.tam_lat, r.tam_lon].map(x => r.nguon_metadata === 'ngau_nhien' ? `<td class="muted" title="Số ngẫu nhiên, không phải vị trí thật">${esc(x)} (giả)</td>` : `<td>${esc(x)}</td>`).join('')}<td>${esc(hoacNaN(r.epsg))}</td><td>${esc(hoacNaN(r.ma_icao))}</td><td>${esc(r.ngay_chup)}</td><td>${esc(r.cam_bien)}</td><td>${esc(r.nha_cung_cap)}</td>
      <td><select class="soNhay" data-id="${esc(r.image_id)}" aria-label="Khu vực của ${esc(r.image_id)}">${Object.entries(DQNA_NHAY).map(([k, t]) => `<option value="${k}"${r.nhay_cam === k ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
      <td><button class="ws-xoa" type="button" title="Bỏ ảnh này (xóa luôn thông tin)" aria-label="Bỏ ảnh ${esc(r.image_id)}">✕</button></td></tr>`).join('')}</tbody></table>${dsWs().length ? '' : '<p class="hint vd-khong">Không có ảnh nào thuộc nhóm này. Bấm "Ảnh trong sổ" để xem tất cả.</p>'}`;
    napXt(g); g.scrollTop = cuon; capNhatXoa();
  }
  async function datNhayCam(sl){                                               // người duyệt đánh dấu hoặc bỏ đánh dấu khu vực nhạy cảm cho từng ảnh
    const r = dongCua(sl.dataset.id); if (!r) return;
    r.nhay_cam = sl.value; await luuSo();
    tb(`Đã đặt ${r.image_id} là: ${DQNA_NHAY[sl.value]}.`, laQuanSu(r) ? 'warn' : 'ok', 4000);
  }
  /* ============================== Đo GSD bằng đường băng (đợt 4) ==============================
     Kiểm tra chéo GSD: chọn sân bay + đường băng (chiều dài thật lấy từ OurAirports, vendor/dia_ly/duong_bang.json), bấm hai đầu đường băng trên ảnh,
     GSD ước lượng = chiều dài thật / số pixel đo được. Kết quả ghi vào cột gsd_duong_bang_m và lech_gsd_pct của sổ, KHÔNG đổi ảnh hay tọa độ.
     Sai số của riêng chiều dài tham chiếu đã đo (tai_lieu/thi_nghiem): trung vị 0,3%, 90% dưới 1,6% với đường băng từ 1 km; chưa tính sai số bấm chuột. */
  let DBANG = null;
  async function napDuongBang(){
    if (DBANG === null) DBANG = await fetch('/vendor/dia_ly/duong_bang.json').then(r => r.ok ? r.json() : false).catch(() => false);
    return DBANG;
  }
  function tinhLechGsd(r){                                          // gsd_m có thể đổi sau khi định vị tay: tính lại độ lệch của số đo đường băng so với GSD hiện tại
    const g = +r.gsd_m, d = +r.gsd_duong_bang_m;
    r.lech_gsd_pct = r.gsd_duong_bang_m !== '' && g > 0 && d > 0 ? so((d - g) / g * 100, 1) : '';
  }
  /* Chờ người dùng bấm hai điểm trên bản đồ (bấm sau khi kéo bản đồ không tính). Esc hoặc nút hủy: trả null. */
  function doHaiDiem(){
    return new Promise(xong => {
      const mc = map.getContainer(), pts = [], lop = L.layerGroup().addTo(map);
      let nhan = null;                                                            // vị trí nhấn chuột: nhả cách xa hơn 5 px là kéo bản đồ, không tính là bấm
      const dong = kq => { mc.removeEventListener('click', onClick, true); mc.removeEventListener('mousedown', onDown, true); document.removeEventListener('keydown', onKey, true); mc.style.cursor = ''; map.removeLayer(lop); xong(kq); };
      const onDown = e => { nhan = [e.clientX, e.clientY]; };
      const kieu = {radius: 5, color: '#fff', weight: 2, fillColor: '#f97316', fillOpacity: 1, interactive: false, pane: 'namePane', pmIgnore: true, snapIgnore: true};
      const onClick = e => {
        if (e.button) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (nhan && Math.hypot(e.clientX - nhan[0], e.clientY - nhan[1]) > 5) return;
        const p = llPix(map.mouseEventToLatLng(e)); pts.push(p);
        L.circleMarker(toLL(p), kieu).addTo(lop);
        if (pts.length === 1) tb('Bấm đầu còn lại của đường băng. Esc để hủy.', '', 9000);
        else { L.polyline(pts.map(toLL), {color: '#f97316', weight: 2, interactive: false, pane: 'namePane', pmIgnore: true, snapIgnore: true}).addTo(lop); setTimeout(() => dong(pts.slice()), 400); }
      };
      const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); dong(null); } };
      mc.addEventListener('click', onClick, true); mc.addEventListener('mousedown', onDown, true); document.addEventListener('keydown', onKey, true); mc.style.cursor = 'crosshair';
      tb('Bấm đầu thứ nhất của đường băng. Kéo bản đồ hoặc cuộn để phóng to nếu cần; Esc để hủy.', '', 9000);
    });
  }
  const DO = {id: null, icao: '', chon: 0, px: null, gsd: null};
  async function moDoGsd(){
    if (!cur) { tb('Mở một ảnh trước.', 'warn'); return; }
    await napSo(); await napDiaLy();
    const db = await napDuongBang();
    if (!db) { tb('Chưa nạp được bảng đường băng (vendor/dia_ly/duong_bang.json).', 'bad', 7000); return; }
    const img = cur, r = dongCua(img.id);
    if (DO.id !== img.id) Object.assign(DO, {id: img.id, icao: String(r?.ma_icao || '').toUpperCase(), chon: 0, px: null, gsd: null});
    const gsdFile = (() => { if (r && +r.gsd_m > 0) return +r.gsd_m; const t = img.geo && geoThongSo(img.geo, img.w, img.h); return t ? (t.mx + t.my) / 2 : null; })();
    const dlg = document.createElement('dialog'); dlg.className = 'wide dqna-dlg';
    const dsRw = () => db.ds[DO.icao] || [];
    const veTin = () => {
      const a = diaLy && diaLy.ap.find(x => x[3] === DO.icao), n = dsRw().length;
      dlg.querySelector('#gdTin').textContent = !DO.icao ? 'Nhập mã ICAO của sân bay.' : !n ? `Không có đường băng của ${DO.icao} trong bảng OurAirports (hoặc mã sai).` : `${a ? a[2] : DO.icao}: ${n} đường băng.`;
      dlg.querySelector('#gdRw').innerHTML = dsRw().map((x, i) => `<option value="${i}" ${i === DO.chon ? 'selected' : ''}>${esc(x[0])}/${esc(x[1])} · ${nf0.format(x[2])} m${x[3] ? ' × ' + nf0.format(x[3]) + ' m' : ''}</option>`).join('');
    };
    const veKq = () => {
      const rw = dsRw()[DO.chon], el = dlg.querySelector('#gdKq');
      if (!DO.px) { el.innerHTML = '<p class="hint">Chưa đo. Bấm "Đo trên ảnh" rồi bấm hai đầu đường băng.</p>'; }
      else {
        const lech = gsdFile ? (DO.gsd - gsdFile) / gsdFile * 100 : null;
        el.innerHTML = `<dl class="kv"><dt>Đường băng</dt><dd>${esc(rw ? rw[0] + '/' + rw[1] + ' · ' + nf0.format(rw[2]) + ' m' : '')}</dd><dt>Đo trên ảnh</dt><dd>${nf1.format(DO.px)} px</dd>
          <dt>GSD ước lượng</dt><dd><b>${soVN(DO.gsd, 4)} m/px</b></dd><dt>GSD của ảnh</dt><dd>${gsdFile ? soVN(gsdFile, 4) + ' m/px' : 'chưa có'}</dd>
          <dt>Chênh lệch</dt><dd>${lech == null ? '—' : `<b>${lech > 0 ? '+' : ''}${nf1.format(lech)}%</b>`}</dd></dl>`;
      }
      dlg.querySelector('#gdGhi').disabled = !DO.px || !r;
      dlg.querySelector('#gdGhi').title = r ? '' : 'Ảnh chưa có trong sổ nhận ảnh nên không ghi được';
    };
    dlg.innerHTML = `<div class="hd"><h2>Đo GSD bằng đường băng · ${esc(img.id)}</h2></div><div class="bd">
      <p class="hint">GSD ước lượng = chiều dài thật của đường băng (OurAirports) ÷ chiều dài đo trên ảnh. Dùng để kiểm tra chéo GSD của ảnh, không đổi ảnh hay tọa độ. Chiều dài tham chiếu sai lệch trung vị 0,3% (90% dưới 1,6% với đường băng từ 1 km); chưa tính sai số bấm chuột, nên bấm vào đúng hai đầu mặt đường băng và phóng to ảnh.</p>
      <div class="dqna-grid"><label>Mã ICAO sân bay<input id="gdIcao" value="${esc(DO.icao)}" maxlength="8" autocomplete="off" spellcheck="false"></label><label>Đường băng<select id="gdRw"></select></label></div>
      <p class="hint" id="gdTin"></p><div id="gdKq"></div></div>
      <div class="ft" style="flex-wrap:wrap"><button class="btn pri" type="button" id="gdDo">Đo trên ảnh</button><button class="btn" type="button" id="gdGhi">Ghi vào sổ</button><button class="btn ghost" type="button" id="gdDong">Đóng</button></div>`;
    document.body.appendChild(dlg); dlg.showModal(); veTin(); veKq();
    const dong = () => { dlg.close(); dlg.remove(); };
    dlg.querySelector('#gdDong').addEventListener('click', dong); dlg.addEventListener('cancel', dong);
    dlg.querySelector('#gdIcao').addEventListener('input', e => { DO.icao = e.target.value.trim().toUpperCase(); DO.chon = 0; DO.px = DO.gsd = null; veTin(); veKq(); });
    dlg.querySelector('#gdRw').addEventListener('change', e => { DO.chon = +e.target.value; DO.px = DO.gsd = null; veKq(); });
    dlg.querySelector('#gdDo').addEventListener('click', async () => {
      const rw = dsRw()[DO.chon]; if (!rw) { tb('Chọn một đường băng trước.', 'warn'); return; }
      dong(); if (tool !== 'select') setTool('select');
      const p = await doHaiDiem();
      if (cur === img && p) { const px = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]); if (px >= 20) { DO.px = px; DO.gsd = rw[2] / px; } else tb('Hai điểm quá gần nhau (dưới 20 px), hãy đo lại.', 'warn', 6000); }
      moDoGsd();
    });
    dlg.querySelector('#gdGhi').addEventListener('click', async () => {
      const rw = dsRw()[DO.chon]; if (!r || !DO.px || !rw) return;
      r.gsd_duong_bang_m = so(DO.gsd, 4); tinhLechGsd(r);
      r.ghi_chu = String(r.ghi_chu || '').split('; ').filter(x => x && !x.startsWith('đo GSD theo đường băng')).concat(`đo GSD theo đường băng ${rw[0]}/${rw[1]} của ${DO.icao} (${nf0.format(rw[2])} m, ${nf1.format(DO.px)} px)`).join('; ');
      await luuSo(); tb(`Đã ghi vào sổ: GSD theo đường băng ${soVN(DO.gsd, 4)} m/px${r.lech_gsd_pct !== '' ? `, lệch ${r.lech_gsd_pct}% so với GSD của ảnh` : ''}.`, 'ok', 7000);
    });
  }

  /* ============================== Thống kê bộ dữ liệu (đợt 3) ==============================
     Tính từ sổ nhận ảnh (CSV) và nhãn của các ảnh trong app. Thống kê không gian (GSD, bản đồ) có thể chỉ lấy ảnh tọa độ mức A–B (đáng tin).
     Xuất được ra dqna_thong_ke.csv (dạng dọc: nhom, muc, gia_tri, ghi_chu) để vẽ lại trong notebook. */
  const MP_BIN = [[0, 1, '< 1 MP'], [1, 4, '1–4 MP'], [4, 16, '4–16 MP'], [16, 64, '16–64 MP'], [64, Infinity, '≥ 64 MP']];
  const trungVi = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const nhanCua = img => img === cur ? [...feats.values()].map(serialize) : img.feats || [];
  function tinhThongKe(){
    const tat = REG.rows, ok = tat.filter(r => r.trang_thai_metadata !== 'khong_doc_duoc');
    const T = {};
    T.tong = [['Ảnh trong sổ', tat.length], ['Đọc được', ok.length], ['Không đọc được', tat.length - ok.length], ['Ảnh quân sự', ok.filter(laQuanSu).length]];
    T.gsd = DQNA_HANG_GSD.map(h => [`${h[1]} (${h[3]})`, ok.filter(r => hangGsd(r.gsd_m)?.[0] === h[0]).length]);
    const nam = new Map(); ok.forEach(r => { const k = /^\d{4}/.test(r.ngay_chup) ? r.ngay_chup.slice(0, 4) : 'chưa rõ'; nam.set(k, (nam.get(k) || 0) + 1); });
    T.nam = [...nam.entries()].sort((a, b) => a[0] === 'chưa rõ' ? 1 : b[0] === 'chưa rõ' ? -1 : a[0].localeCompare(b[0]));
    T.mp = MP_BIN.map(([a, b, t]) => [t, ok.filter(r => { const mp = +r.x_px * +r.y_px / 1e6; return mp >= a && mp < b; }).length]);
    const ng = new Map(); ok.forEach(r => { const k = r.nha_cung_cap || '(chưa ghi)'; (ng.get(k) || ng.set(k, []).get(k)).push(r); });
    T.nguon = [...ng.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, ds]) => ({ten: k, n: ds.length, gsd: trungVi(ds.map(r => +r.gsd_m).filter(v => v > 0)), nhay_cam: ds.filter(laQuanSu).length}));
    T.diem = ok.filter(r => r.tam_lat !== '' && r.tam_lon !== '' && r.nguon_metadata !== 'ngau_nhien').map(r => ({id: r.image_id, lat: +r.tam_lat, lon: +r.tam_lon}));
    // nhãn theo lớp (lấy từ các ảnh đang có trong app)
    const lop = new Map(cfg.classes.map(c => [c.num, {c, n: 0, anh: new Set(), m2: 0}])); let anhCoNhan = 0;
    images.forEach(img => {
      const fs = nhanCua(img).filter(f => f.cls !== ZONE_CLS && lop.has(f.cls)); if (!fs.length) return;
      anhCoNhan++; const m2 = m2px(img);
      fs.forEach(f => { const e = lop.get(f.cls); e.n++; e.anh.add(img.id); e.m2 += geomArea(f.geom) * m2; });
    });
    const gd = ok.filter(r => +r.gsd_duong_bang_m > 0 && r.lech_gsd_pct !== '');
    T.gsd_db = {n: gd.length, tv: trungVi(gd.map(r => Math.abs(+r.lech_gsd_pct))), max: gd.length ? Math.max(...gd.map(r => Math.abs(+r.lech_gsd_pct))) : null,
      ds: gd.map(r => [r.image_id, +r.gsd_m, +r.gsd_duong_bang_m, +r.lech_gsd_pct])};
    T.anhCoNhan = anhCoNhan;
    T.lop = [...lop.values()].map(e => ({num: e.c.num, ten: e.c.name, n: e.n, anh: e.anh.size, m2: Math.round(e.m2), hiem: e.anh.size < Math.max(1, anhCoNhan * 0.1)}));
    // tiến độ và thời gian gán
    const tt = new Map(); images.forEach(img => { const k = STATUS_NAME[statusShown(img)] || img.status; tt.set(k, (tt.get(k) || 0) + 1); });
    T.tien_do = [...tt.entries()];
    const phut = [...images.values()].filter(img => (img.minutes || 0) > 0 && nhanCua(img).some(f => f.cls !== ZONE_CLS));
    const nhom = ds => ({n: ds.length, tb: ds.length ? ds.reduce((s, i) => s + i.minutes, 0) / ds.length : null, tv: trungVi(ds.map(i => i.minutes))});
    T.phut = {co_ai: nhom(phut.filter(i => i.prelabel)), khong_ai: nhom(phut.filter(i => !i.prelabel)), tong: [...images.values()].reduce((s, i) => s + (i.minutes || 0), 0)};
    return T;
  }
  /* Độ khớp giữa AI vẽ sẵn và nhãn người chốt: IoU theo lớp, gộp pixel mọi ảnh đã chốt có bản AI (prelabel) */
  async function tinhKhopAI(){
    const ds = [...images.values()].filter(i => i.status === 'Cho_KD1' && i.prelabel), acc = new Map(); let n = 0, aiGiu = 0, aiTong = 0;
    for (let k = 0; k < ds.length; k++) {
      const img = ds[k]; busy('Đang tính độ khớp AI – người', k / ds.length, img.id); await tick();
      const pre = await docPrelabel(img); if (!pre) continue;
      const recs = nhanCua(img), {mask} = buildMasks(img, recs); n++;
      recs.filter(f => f.cls !== ZONE_CLS).forEach(f => { aiTong += f.src === 'ai' ? 1 : 0; });
      const nums = new Set(); for (let i = 0; i < pre.length; i += 7) if (pre[i]) nums.add(pre[i]);
      nums.forEach(c => { if (!acc.has(c)) acc.set(c, {i: 0, u: 0, a: 0, b: 0}); });
      for (let i = 0; i < pre.length; i++) { const a = pre[i], b = mask[i]; if (a && acc.has(a)) { const e = acc.get(a); e.a++; if (a === b) e.i++; } if (b && acc.has(b)) acc.get(b).b++; }
      acc.forEach(e => { e.u = e.a + e.b - e.i; });
      aiGiu += recs.filter(f => f.cls !== ZONE_CLS && f.src === 'ai').length;
    }
    busy(null);
    return {anh: n, tong_anh: ds.length, ai_con_nguyen: aiGiu, lop: [...acc.entries()].map(([c, e]) => ({ten: clsByNum(c)?.name || String(c), iou: e.u ? e.i / e.u : null, pixel_ai: e.a, pixel_nguoi: e.b})).sort((a, b) => b.pixel_ai - a.pixel_ai)};
  }
  const barHTML = (ds, dv = '') => { const max = Math.max(1, ...ds.map(d => d[1])); return ds.map(([t, n]) => `<div class="tk-bar"><span title="${esc(t)}">${esc(t)}</span><em><i style="width:${(n / max * 100).toFixed(1)}%"></i></em><b>${nf0.format(n)}${dv}</b></div>`).join('') || '<p class="hint">Chưa có dữ liệu.</p>'; };
  const VN = v => v == null ? '—' : nf1.format(v);
  function veBanDo(cv, pts){
    const W = cv.width, H = cv.height, g = cv.getContext('2d');
    g.fillStyle = '#141414'; g.fillRect(0, 0, W, H);
    let x0 = -180, x1 = 180, y0 = -90, y1 = 90;
    if (pts.length) {                                                          // phóng tới khung bao các điểm, tối thiểu 24° mỗi chiều
      const ls = pts.map(p => p.lon), as = pts.map(p => p.lat), pad = 6;
      const cx = (Math.min(...ls) + Math.max(...ls)) / 2, cy = (Math.min(...as) + Math.max(...as)) / 2;
      let dx = Math.max(24, Math.max(...ls) - Math.min(...ls) + pad * 2), dy = Math.max(12, Math.max(...as) - Math.min(...as) + pad * 2);
      if (dx / dy > W / H) dy = dx * H / W; else dx = dy * W / H;
      x0 = cx - dx / 2; x1 = cx + dx / 2; y0 = cy - dy / 2; y1 = cy + dy / 2;
    }
    const X = lon => (lon - x0) / (x1 - x0) * W, Y = lat => (y1 - lat) / (y1 - y0) * H;
    if (diaLy) {
      g.fillStyle = '#2b2b2b'; g.strokeStyle = '#4a4a4a'; g.lineWidth = 0.6;
      diaLy.qg.forEach(q => q.p.forEach(p => { const r = p[0]; if (!r || r.length < 3) return; g.beginPath(); r.forEach(([lo, la], i) => i ? g.lineTo(X(lo), Y(la)) : g.moveTo(X(lo), Y(la))); g.closePath(); g.fill(); g.stroke(); }));
    }
    const MAU = {A: '#34d399', B: '#22d3ee', C: '#fbbf24', D: '#fb923c'};
    pts.forEach(p => { g.beginPath(); g.arc(X(p.lon), Y(p.lat), 3.5, 0, 7); g.fillStyle = '#e8e8e8'; g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1; g.strokeStyle = '#0b0f14'; g.lineWidth = 0.8; g.stroke(); });
  }
  function csvThongKe(T, khop){
    const L = [['nhom', 'muc', 'gia_tri', 'ghi_chu']], them = (nhom, ds, gc = '') => ds.forEach(([k, v]) => L.push([nhom, k, v, gc]));
    them('tong_quan', T.tong); them('hang_gsd', T.gsd, 'mọi ảnh đọc được có GSD'); them('nam_chup', T.nam); them('kich_thuoc', T.mp);
    T.nguon.forEach(n => { L.push(['nguon_so_anh', n.ten, n.n, '']); L.push(['nguon_gsd_trung_vi_m', n.ten, n.gsd == null ? '' : +n.gsd.toFixed(4), '']); L.push(['nguon_nhay_cam', n.ten, n.nhay_cam, '']); });
    T.lop.forEach(l => { L.push(['nhan_so_doi_tuong', `${l.num} ${l.ten}`, l.n, l.hiem ? 'lớp hiếm' : '']); L.push(['nhan_so_anh', `${l.num} ${l.ten}`, l.anh, '']); L.push(['nhan_dien_tich_m2', `${l.num} ${l.ten}`, l.m2, '']); });
    them('tien_do', T.tien_do);
    L.push(['gsd_duong_bang_so_anh', 'n', T.gsd_db.n, '']); if (T.gsd_db.n) { L.push(['gsd_duong_bang_lech_tuyet_doi_trung_vi_%', 'tv', +T.gsd_db.tv.toFixed(2), '']); T.gsd_db.ds.forEach(d => L.push(['gsd_duong_bang_lech_%', d[0], d[3], `GSD ảnh ${d[1]}; theo đường băng ${d[2]}`])); }
    [['co_ai', T.phut.co_ai], ['khong_ai', T.phut.khong_ai]].forEach(([k, o]) => { L.push(['phut_gan_' + k + '_so_anh', k, o.n, '']); L.push(['phut_gan_' + k + '_trung_binh', k, o.tb == null ? '' : +o.tb.toFixed(2), '']); L.push(['phut_gan_' + k + '_trung_vi', k, o.tv == null ? '' : +o.tv.toFixed(2), '']); });
    if (khop) khop.lop.forEach(l => L.push(['iou_ai_nguoi', l.ten, l.iou == null ? '' : +l.iou.toFixed(4), `pixel AI ${l.pixel_ai}; pixel người ${l.pixel_nguoi}`]));
    return '﻿' + L.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  async function moThongKe(){
    await napSo(); await napDiaLy();
    const dlg = document.createElement('dialog'); dlg.className = 'wide dqna-dlg dqna-tk';
    let T = null, khop = null;
    const ve = () => {
      const m = T.phut, ten = (o) => o.n ? `${VN(o.tb)} phút (trung vị ${VN(o.tv)}) · ${o.n} ảnh` : 'chưa có ảnh';
      dlg.querySelector('.bd').innerHTML = `
      <div class="tk-luoi">
        <section><h3>Tổng quan</h3>${barHTML(T.tong)}</section>
        <section><h3>Hạng GSD</h3>${barHTML(T.gsd)}<p class="hint">Siêu nét dưới 0,6 m · nét 0,6–1,5 m · trung bình 1,5–5 m · ngoài phạm vi trên 5 m (cận dưới tính vào hạng). Đếm mọi ảnh đọc được có GSD.</p></section>
        <section><h3>Năm chụp</h3>${barHTML(T.nam)}</section>
        <section><h3>Kích thước ảnh</h3>${barHTML(T.mp)}</section>
        <section class="tk-rong"><h3>Theo nguồn ảnh</h3><table class="dqna-bang"><thead><tr><th>Nguồn</th><th>Số ảnh</th><th>GSD trung vị (m)</th><th>Quân sự</th></tr></thead><tbody>${
          T.nguon.map(n => `<tr><td>${esc(n.ten)}</td><td>${n.n}</td><td>${n.gsd == null ? '—' : soVN(n.gsd, 3)}</td><td>${n.nhay_cam}</td></tr>`).join('') || '<tr><td colspan="4" class="hint">Chưa có ảnh.</td></tr>'}</tbody></table></section>
        <section class="tk-rong"><h3>Vị trí ảnh (${T.diem.length} ảnh)</h3><canvas id="tkBanDo" width="900" height="380" style="width:100%;border-radius:8px"></canvas></section>
        <section class="tk-rong"><h3>Nhãn theo lớp (${T.anhCoNhan} ảnh có nhãn)</h3><table class="dqna-bang"><thead><tr><th>Lớp</th><th>Đối tượng</th><th>Số ảnh chứa</th><th>Diện tích (m²)</th><th></th></tr></thead><tbody>${
          T.lop.map(l => `<tr><td>${l.num} · ${esc(l.ten)}</td><td>${l.n}</td><td>${l.anh}</td><td>${nf0.format(l.m2)}</td><td>${l.n === 0 ? '<span class="chip">chưa có</span>' : l.hiem ? '<span class="chip warn">hiếm</span>' : ''}</td></tr>`).join('')}</tbody></table>
          <p class="hint">Hiếm: có ở dưới 10% số ảnh đã gán. Diện tích tính theo GSD của ảnh (ảnh tọa độ giả dùng 0,665 m/px theo quy ước của nhóm).</p></section>
        <section><h3>Kiểm tra GSD bằng đường băng</h3>${T.gsd_db.n ? `<dl class="kv"><dt>Số ảnh đã đo</dt><dd>${T.gsd_db.n}</dd><dt>Lệch tuyệt đối trung vị</dt><dd>${VN(T.gsd_db.tv)}%</dd><dt>Lệch lớn nhất</dt><dd>${VN(T.gsd_db.max)}%</dd></dl>${T.gsd_db.ds.slice(0, 6).map(d => `<div class="hint">${esc(d[0])}: GSD ${soVN(d[1], 3)} → đường băng ${soVN(d[2], 3)} (${d[3] > 0 ? '+' : ''}${nf1.format(d[3])}%)</div>`).join('')}` : '<p class="hint">Chưa đo ảnh nào. Mở ảnh, bấm "Đo GSD (đường băng)" ở tab Thông tin.</p>'}</section>
        <section><h3>Tiến độ gán nhãn</h3>${barHTML(T.tien_do)}<p class="hint">Tổng thời gian gán đã ghi: ${VN(m.tong)} phút.</p></section>
        <section><h3>Thời gian gán: có AI so với không có AI</h3><dl class="kv"><dt>Có AI vẽ sẵn</dt><dd>${ten(m.co_ai)}</dd><dt>Không có AI</dt><dd>${ten(m.khong_ai)}</dd></dl>
          <p class="hint">Chỉ ảnh đã có nhãn và có ghi thời gian. So sánh có ý nghĩa khi mỗi nhóm có từ 10 ảnh trở lên và ảnh cùng độ khó.</p></section>
        <section class="tk-rong"><h3>Độ khớp giữa AI vẽ sẵn và nhãn người chốt</h3>${khop ? (khop.anh ? `<p class="hint">${khop.anh}/${khop.tong_anh} ảnh đã chốt có bản AI. Còn ${khop.ai_con_nguyen} đối tượng AI giữ nguyên (chưa sửa).</p>${barHTML(khop.lop.map(l => [`${l.ten} (IoU)`, l.iou == null ? 0 : Math.round(l.iou * 100)]), '%')}` : '<p class="hint">Chưa có ảnh đã chốt kèm bản AI vẽ sẵn.</p>') : '<button class="btn" type="button" id="tkKhop">Tính độ khớp AI – người</button> <span class="hint">IoU theo lớp trên mọi ảnh đã chốt có bản AI vẽ sẵn (có thể mất vài giây).</span>'}</section>
      </div>`;
      veBanDo(dlg.querySelector('#tkBanDo'), T.diem);
      dlg.querySelector('#tkKhop')?.addEventListener('click', async () => { try { khop = await tinhKhopAI(); } catch (err) { busy(null); tb('Không tính được độ khớp: ' + (err.message || err), 'bad', 7000); return; } ve(); });
    };
    T = tinhThongKe();
    dlg.innerHTML = `<div class="hd"><h2>Thống kê bộ dữ liệu</h2></div><div class="bd"></div>
      <div class="ft" style="flex-wrap:wrap"><button class="btn pri" type="button" id="tkCsv">Xuất thống kê (CSV)</button><button class="btn" type="button" id="tkDong">Đóng</button></div>`;
    document.body.appendChild(dlg); dlg.showModal(); ve();
    const dong = () => { dlg.close(); dlg.remove(); };
    dlg.querySelector('#tkDong').addEventListener('click', dong); dlg.addEventListener('cancel', dong);
    dlg.querySelector('#tkCsv').addEventListener('click', () => offerFile('dqna_thong_ke.csv', new Blob([csvThongKe(T, khop)], {type: 'text/csv;charset=utf-8'})).catch(e => tb('Không xuất được thống kê: ' + (e.message || e), 'bad', 7000)));
  }
  function capNhatNut(){ const b = document.getElementById('btnDqnaSo'); if (b) b.textContent = `Sổ nhận ảnh (${REG.rows.length})`; veSoInline().catch(() => {}); }
  function khoiTao(){
    const dir = document.getElementById('btnAddDir'); if (!dir || document.getElementById('btnDqnaSo')) return;
    const b = document.createElement('button'); b.className = 'btn ghost'; b.type = 'button'; b.id = 'btnDqnaSo'; b.title = 'Mở bảng số CSV ở tab Chuẩn bị dữ liệu';
    b.textContent = 'Sổ nhận ảnh'; b.style.gridColumn = '1 / -1'; b.addEventListener('click', () => { dongChiTiet(); chonCheDo('data'); });
    const t = document.createElement('button'); t.className = 'btn ghost'; t.type = 'button'; t.id = 'btnDqnaTk'; t.title = 'Thống kê bộ dữ liệu: GSD, nguồn, bản đồ, nhãn, tiến độ';
    t.textContent = 'Thống kê bộ dữ liệu'; t.style.gridColumn = '1 / -1'; t.addEventListener('click', () => moThongKe().catch(e => tb('Không mở được thống kê: ' + (e.message || e), 'bad', 7000)));
    dir.parentElement.insertAdjacentElement('afterend', b); b.insertAdjacentElement('afterend', t);
    const gb = document.getElementById('btnGeoref');                             // tab Thông tin: cạnh nút Định vị ảnh
    if (gb && !document.getElementById('btnDqnaGsd')) {
      const d = document.createElement('button'); d.className = 'btn'; d.type = 'button'; d.id = 'btnDqnaGsd'; d.textContent = 'Đo GSD (đường băng)';
      d.title = 'Kiểm tra chéo GSD của ảnh bằng chiều dài thật của một đường băng'; d.addEventListener('click', () => moDoGsd().catch(e => tb('Không mở được công cụ đo: ' + (e.message || e), 'bad', 7000)));
      gb.insertAdjacentElement('afterend', d);
    }
    napSo().then(() => { capNhatNut(); ghiCsvSau(); });
  }
  /* ===== Hồ sơ dữ liệu của ảnh đang mở (tab Thông tin, bên phải): thông tin ĐÃ CÓ và thông tin CHƯA CÓ ===== */
  const NGUON_MD = {tif: 'có sẵn trong file', world_file: 'file .tfw/.wld đi kèm', aux_xml: 'file .aux.xml đi kèm', prj: 'file .prj đi kèm', georef: 'định vị tay', exif_gps: 'EXIF GPS', san_bay: 'tâm ảnh theo sân bay', nhap_tay: 'nhập tay', ngau_nhien: 'số ngẫu nhiên (không phải vị trí thật)'};
  const NHAP_THIEU = [['ngay_chup', 'Ngày chụp', 'YYYY-MM-DD'], ['cam_bien', 'Cảm biến / máy chụp', 'vd: DJI FC7503'], ['nha_cung_cap', 'Nhà cung cấp / nguồn', 'vd: IGN, NAIP, tự chụp']];
  function thongTinAnh(id){
    const r = dongCua(id); if (!r) return '';
    const co = [], v = k => String(r[k] ?? '').trim();
    const img = images.get(id), coGeo = !!(img?.geo && geoThongSo(img.geo, img.w, img.h)), coKenh = curPixels?.id === id && !!curPixels.kenh;      // khối trên đã hiện thì không lặp lại
    const dong = (k, val) => co.push(`<dt>${k}</dt><dd>${val}</dd>`);
    if (v('dinh_dang_goc')) dong('Định dạng gốc', `<span class="mono">${esc(v('dinh_dang_goc'))}</span>${r.chuyen_doi === 'chuyen_sang_tif' ? ' → đã chuyển .tif' : r.chuyen_doi === 'giu_nguyen' ? ' · giữ nguyên' : r.chuyen_doi === 'khong_chuyen_duoc' ? ' · <span class="chip bad">không đọc được</span>' : ''}`);
    if (v('bands') && !coKenh) dong('Màu', `${esc(v('bands'))} kênh${v('bit') ? ' · ' + esc(v('bit')) + ' bit' : ''}`);
    if (v('nguon_metadata')) dong('Nguồn tọa độ', esc(NGUON_MD[v('nguon_metadata')] || v('nguon_metadata')));
    if (v('gsd_m')) dong('GSD', `<span class="mono">${esc(v('gsd_m'))}</span> m/pixel${hangGsd(v('gsd_m')) ? ` · <b>${hangGsd(v('gsd_m'))[1]}</b>` : ''}${v('nguon_gsd') ? ` <span class="muted">(${v('nguon_gsd') === 'file' ? 'theo file' : v('nguon_gsd') === 'nhap_tay' ? 'nhập tay' : esc(v('nguon_gsd'))})</span>` : ''}`);
    else if (v('gsd_uoc_luong_m')) dong('GSD (ước lượng)', `<span class="mono">${esc(v('gsd_uoc_luong_m'))}</span> m/pixel (±${esc(v('gsd_uoc_sai_so_m'))})${hangGsd(v('gsd_uoc_luong_m')) ? ` · <b>${hangGsd(v('gsd_uoc_luong_m'))[1]}</b>` : ''}`);
    if (!coGeo) dong('Hệ tọa độ', 'NaN');
    dong('Tên sân bay', `<b>${esc(hoacNaN(r.ten_san_bay))}</b>${v('khoang_cach_san_bay_km') ? ` · ${esc(v('khoang_cach_san_bay_km'))} km` : ''}`);
    if (v('tam_lat')) dong('Tâm ảnh', `${esc(v('tam_lat'))}${duoiGia(r)}, ${esc(v('tam_lon'))}${duoiGia(r)}`);
    if (v('quoc_gia')) dong('Quốc gia', esc(v('quoc_gia')));
    NHAP_THIEU.forEach(([k, ten]) => { if (v(k)) dong(ten, esc(v(k))); });
    if (v('ngay_nhan')) dong('Nhận ngày', `${esc(v('ngay_nhan'))}${v('nguoi_nhan') ? ' · ' + esc(v('nguoi_nhan')) : ''}`);
    return `<section class="ho-so" data-id="${esc(id)}"><h4>Thông tin ảnh</h4>
      <div class="hs-nhom"><h5>Sẵn có <span class="hs-dem">${co.length}</span></h5>${co.length ? `<dl class="kv hs-kv">${co.join('')}</dl>` : '<p class="hint">Chưa đọc được thông tin nào.</p>'}</div>
    </section>`;
  }
  async function luuTruongAnh(inp){
    const r = dongCua(inp.dataset.id), k = inp.dataset.k, val = inp.value.trim(); if (!r || !val) return;
    r[k] = val;
    if (k === 'nha_cung_cap' && !String(r.giay_phep || '').trim()) {                  // nguồn đã biết trong bảng nguồn: tự điền giấy phép
      const n = nguonKhop(await napNguon(), val); if (n?.giay_phep) { r.giay_phep = n.giay_phep;  }
    }
    r.thieu = thieuCua(r); await luuSo();
    const sec = document.querySelector(`.ho-so[data-id="${CSS.escape(r.image_id)}"]`); if (sec) sec.outerHTML = thongTinAnh(r.image_id);
    veSoInline().catch(() => {});
  }
  function khoiTaoHoSo(){
    document.addEventListener('change', e => { const i = e.target.closest?.('.hs-nhap'); if (i) luuTruongAnh(i).catch(err => tb('Không lưu được: ' + (err.message || err), 'bad', 6000)); });
    document.addEventListener('click', e => { if (e.target.closest?.('.hs-dinhvi')) document.getElementById('btnGeoref')?.click(); });
  }
  /* ===== Lọc danh sách ảnh theo hạng GSD (ô #imgGsd nằm cạnh bộ lọc trạng thái; kết hợp "và" với bộ lọc đó) ===== */
  function hangAnh(img){                                                       // GSD lấy từ sổ; ảnh chưa có dòng trong sổ thì lấy theo kích thước pixel của georeference
    const r = dongCua(img.id); let g = r && String(r.gsd_m ?? '') !== '' ? +r.gsd_m : NaN;
    if (!(g > 0)) { try { const t = img.geo && geoThongSo(img.geo, img.w, img.h); if (t && t.mx > 0) g = t.mx; } catch {} }
    return hangGsd(g)?.[0] || 'chua';
  }
  function capNhatLocGsd(){
    const sel = document.getElementById('imgGsd'); if (!sel) return;
    sel.hidden = !images.size;
    const dem = {}; images.forEach(img => { const k = hangAnh(img); dem[k] = (dem[k] || 0) + 1; });
    [...sel.options].forEach(o => { o.textContent = o.dataset.t + ` (${o.value ? dem[o.value] || 0 : images.size})`; });
    sel.value = prefs.imgGsd || '';
  }
  function khoiTaoLocGsd(){
    const loc = document.getElementById('imgLoc'); if (!loc || document.getElementById('imgGsd')) return;
    const sel = document.createElement('select'); sel.id = 'imgGsd'; sel.setAttribute('aria-label', 'Lọc ảnh theo hạng GSD'); sel.title = 'Lọc ảnh theo hạng GSD';
    [['', 'Mọi hạng GSD'], ...DQNA_HANG_GSD.map(h => [h[0], `${h[1]} ${h[3]}`]), ['chua', 'Chưa có GSD']].forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; o.dataset.t = t; sel.appendChild(o); });
    sel.addEventListener('change', () => { prefs.imgGsd = sel.value; savePrefs(); renderImages(); });
    loc.insertAdjacentElement('afterend', sel); capNhatLocGsd();
  }
  /* ===== Hai tab lớn trên thanh trên: "Chuẩn bị dữ liệu" (nhận ảnh, sổ CSV, thư mục từng ảnh, thống kê) và "Gán nhãn" (AirLabel gốc) =====
     Chỉ đổi cách hiển thị: hai chế độ dùng chung ảnh, kho và sổ. Chế độ nhớ qua lần mở sau (khóa dqna_che_do). */
  let CHE_DO = 'nhan', CHO_FIT = false;
  /* ---------- ảnh xem trước ---------- */
  const XT_CACHE = new Map(); let XT_HANG = Promise.resolve();                   // dựng lần lượt từng ảnh để không tốn RAM cùng lúc
  async function dungXt(blob, ten, max){
    let nguon;
    if (/\.tiff?$/i.test(ten)) nguon = (await decodeImage(blob, ten, undefined, false, true, true)).canvas;           // yen: dựng ngầm, không bật khung "Đang đọc ảnh lớn" (trước đây khung này kẹt lại trên màn hình)
    else nguon = await createImageBitmap(blob);
    const s = Math.min(1, max / Math.max(nguon.width, nguon.height)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(nguon.width * s)); cv.height = Math.max(1, Math.round(nguon.height * s));
    const c = cv.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(nguon, 0, 0, cv.width, cv.height);
    nguon.close?.(); if (nguon.getContext) nguon.width = nguon.height = 1;
    return cv.toDataURL('image/jpeg', 0.85);
  }
  function xemTruoc(khoa, layBlob, ten, max){
    const k = khoa + '|' + max;
    if (!XT_CACHE.has(k)) XT_CACHE.set(k, XT_HANG = XT_HANG.then(async () => { const b = await layBlob(); return b ? dungXt(b, ten, max) : ''; }).catch(e => { console.warn('Không dựng được ảnh xem trước', ten, e); return ''; }).then(u => { if (!u) XT_CACHE.delete(k); return u; }));      // chưa có file thì lần sau dựng lại
    return XT_CACHE.get(k);
  }
  /* Ảnh xem lớn ở tab Chuẩn bị dữ liệu: đúng từng pixel của ảnh (không thu nhỏ, không làm mượt, PNG không mất dữ liệu; cạnh trên 8192 px mới phải thu lại).
     Không đưa vào XT_CACHE cho đỡ tốn RAM: mỗi khung giữ một ảnh, dựng ảnh mới thì bỏ ảnh cũ. */
  const ANH_GOC = {};
  function anhGoc(khung, layBlob, ten){
    const cu = ANH_GOC[khung];
    const moi = ANH_GOC[khung] = XT_HANG = XT_HANG.then(async () => {
      const b = await layBlob(); if (!b) return '';
      const nguon = /\.tiff?$/i.test(ten) ? (await decodeImage(b, ten, undefined, false, true, true)).canvas : await createImageBitmap(b);
      const s = Math.min(1, 8192 / Math.max(nguon.width, nguon.height)), cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(nguon.width * s)); cv.height = Math.max(1, Math.round(nguon.height * s));
      const c = cv.getContext('2d'); c.imageSmoothingEnabled = false; c.drawImage(nguon, 0, 0, cv.width, cv.height);
      nguon.close?.(); if (nguon.getContext) nguon.width = nguon.height = 1;
      const png = await new Promise(r => cv.toBlob(r, 'image/png')); cv.width = cv.height = 1;
      return png ? URL.createObjectURL(png) : '';
    }).catch(e => { console.warn('Không dựng được ảnh', ten, e); return ''; });
    cu?.then(u => { if (u) URL.revokeObjectURL(u); });
    return moi;
  }
  const blobCua = id => async () => images.get(id)?.blob || await IDB.get('blob', id);
  function ganXt(img, nguon){                                                    // nguon: {khoa, lay, ten}
    img._nguon = nguon;
    xemTruoc(nguon.khoa, nguon.lay, nguon.ten, +img.dataset.max || 160).then(u => { if (u) img.src = u; else img.classList.add('xt-loi'); });
  }
  function napXt(goc){ goc.querySelectorAll('img.xt[data-id]').forEach(i => ganXt(i, {khoa: i.dataset.id, lay: blobCua(i.dataset.id), ten: i.dataset.id + '.tif'})); }
  const theXt = (id, max) => `<img class="xt" data-id="${esc(id)}"${max ? ` data-max="${max}"` : ''} alt="Xem trước ${esc(id)}" title="Bấm để xem lớn">`;
  async function xemLon(n){
    const dlg = document.createElement('dialog'); dlg.className = 'xt-lon';
    dlg.innerHTML = `<div class="xt-dau"><span class="mono">${esc(n.ten)}</span><button class="btn" type="button">Đóng</button></div><p class="hint">Đang dựng ảnh…</p><img alt="${esc(n.ten)}">`;
    document.body.appendChild(dlg); dlg.showModal();
    const dong = () => { dlg.close(); dlg.remove(); };
    dlg.querySelector('button').addEventListener('click', dong); dlg.addEventListener('cancel', dong); dlg.addEventListener('click', e => { if (e.target === dlg) dong(); });
    const u = await anhGoc('lon', n.lay, n.ten);
    if (u) { dlg.querySelector('img').src = u; dlg.querySelector('p').remove(); } else dlg.querySelector('p').textContent = 'Không xem trước được ảnh này.';
  }
  document.addEventListener('click', e => { const i = e.target.closest?.('img.xt'); if (i && i._nguon && !i.closest('#vdSo')) { e.preventDefault(); xemLon(i._nguon); } });
  /* ---------- danh sách ảnh đang chờ + hộp bổ sung thông tin ---------- */
  const TEN_THIEU = {toa_do: 'tọa độ', ngay_chup: 'ngày chụp', cam_bien: 'cảm biến', nha_cung_cap: 'nhà cung cấp'};
  const dsThieu = () => REG.rows.filter(r => r.tep_tif && thieuCua(r));
  /* Không gian làm việc của tab Chuẩn bị dữ liệu: bảng số CSV; bấm một dòng thì ảnh lớn bên trái (lăn để phóng, kéo để dời), thông tin và ô bổ sung bên phải */
  let WS_CHON = '', WS_ANH = '';
  const Z = {k: 1, x: 0, y: 0};
  /* Thẻ số liệu trên thanh trên cũng là bộ lọc của bảng: bấm để chỉ xem nhóm đó, bấm lại để xem tất cả */
  let LOC = '';
  const DQNA_NHOM = [['to', '', 'Ảnh trong sổ', () => true], ['ok', 'day_du', 'Đủ metadata', r => r.trang_thai_metadata === 'day_du'], ['acc', 'da_bo_sung', 'Đã bổ sung', r => r.trang_thai_metadata === 'da_bo_sung'],
    ['warn', 'thieu_toa_do', 'Thiếu tọa độ', r => r.trang_thai_metadata === 'thieu_toa_do'], ['bad', 'khong_doc_duoc', 'Không đọc được', r => r.trang_thai_metadata === 'khong_doc_duoc']];
  /* Bảng xếp theo GSD tăng dần nên cũng là theo hạng: siêu nét, nét, trung bình, ngoài phạm vi, cuối cùng là ảnh chưa có GSD (GSD thật, không có thì GSD ước lượng; bằng nhau thì theo thứ tự nhận). File CSV vẫn giữ thứ tự nhận ảnh. */
  const gsdXep = r => { const g = +r.gsd_m || +r.gsd_uoc_luong_m || 0; return g > 0 ? g : Infinity; };
  const dsWs = () => REG.rows.map((r, i) => [r, i]).filter(x => (DQNA_NHOM.find(n => n[1] === LOC) || DQNA_NHOM[0])[3](x[0])).sort((a, b) => { const x = gsdXep(a[0]), y = gsdXep(b[0]); return x === y ? a[1] - b[1] : x < y ? -1 : 1; }).map(x => x[0]);
  function apZ(){ const i = document.getElementById('wsImg'); if (i) i.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.k})`; const t = document.getElementById('wsPt'); if (t) t.textContent = Math.round(Z.k * 100) + '%'; }
  /* ---------- bỏ ảnh: xóa luôn metadata (dòng sổ), file gốc đi kèm và ảnh xem trước; hoàn tác xóa thì khôi phục dòng sổ ---------- */
  const CHO_XOA = new Set();                                                    // ảnh đã bỏ, chờ xóa thư mục trên đĩa
  const VI_TRI = new WeakMap();                                                  // vị trí của dòng trước khi bỏ
  async function boDong(ids){
    await napSo();
    const bo = REG.rows.filter(r => ids.includes(r.image_id)); if (!bo.length) return [];
    bo.forEach(r => { VI_TRI.set(r, REG.rows.indexOf(r)); CHO_XOA.add(r.image_id); });
    REG.rows = REG.rows.filter(r => !bo.includes(r)); await luuSo();
    for (const k of [...XT_CACHE.keys()]) if (ids.some(id => k.startsWith(id + '|'))) XT_CACHE.delete(k);
    return bo;
  }
  async function khoiPhucDong(ds){
    if (!ds?.length) return;
    [...ds].sort((a, b) => VI_TRI.get(a) - VI_TRI.get(b)).forEach(r => { if (!dongCua(r.image_id)) REG.rows.splice(VI_TRI.get(r) ?? REG.rows.length, 0, r); CHO_XOA.delete(r.image_id); }); await luuSo(); capNhatNut();
  }
  async function donGoc(ds){                                                     // file gốc của những dòng đã bỏ (không được khôi phục)
    for (const r of ds || []) if (!dongCua(r.image_id)) for (const g of r._goc || []) await IDB.del('blob', g.key);
  }
  async function donGocMoCoi(){                                                  // lúc mở app: file gốc không còn dòng sổ nào trỏ tới
    await napSo();
    const dung = new Set(REG.rows.flatMap(r => (r._goc || []).map(g => g.key)));
    for (const k of await IDB.keys('blob') || []) if (/__goc_\d+$/.test(k) && !dung.has(k)) await IDB.del('blob', k);
  }
  async function xoaSach(){ REG.rows = []; XT_CACHE.clear(); capNhatNut(); }
  async function boTuDanhSach(id){
    const r = dongCua(id); if (!r) return;
    if (images.has(id)) { await deleteImages([id]); return; }                    // đã ở tab Gán nhãn: dùng nút xóa của app (có hỏi lại và Hoàn tác)
    if (!confirm(`Bỏ ảnh ${id}?\n\nẢnh, thông tin đã nhập và dòng trong sổ CSV sẽ bị xóa, không hoàn tác được.`)) return;
    await IDB.del('blob', id);
    await donGoc(await boDong([id])); capNhatNut(); tb(`Đã bỏ ${id} cùng thông tin của nó.`, 'ok', 5000);
  }
  function capNhatMeta(){                                                       // "Tình trạng metadata" trên thanh trên (tab Chuẩn bị dữ liệu)
    const g = document.getElementById('vdMeta'); if (!g) return;
    g.innerHTML = DQNA_NHOM.map(([c, k, t, f]) => { const n = REG.rows.filter(f).length; return `<button type="button" class="meta-o ${c}${n ? '' : ' zero'}${LOC === k ? ' chon' : ''}" data-loc="${k}" aria-pressed="${LOC === k}" title="${k ? 'Chỉ xem nhóm này (bấm lại để xem tất cả)' : 'Xem tất cả'}"><b>${n}</b>${t}</button>`; }).join('');
  }
  function chonWs(id){
    WS_CHON = id; document.getElementById('vdWs').classList.add('xem-anh'); veAnh(); veForm();
    tuUoc(id).catch(e => console.warn('Không tự ước lượng được GSD', id, e));
  }
  function dongChiTiet(){ document.getElementById('vdWs')?.classList.remove('xem-anh'); WS_CHON = WS_ANH = ''; }
  async function veAnh(){
    const id = WS_CHON, ten = document.getElementById('wsTen'), img = document.getElementById('wsImg'), r = dongCua(id); if (!img || !r) return;
    ten.textContent = r.x_px ? `${id} · ${r.x_px}×${r.y_px} px` : id;
    if (!r.tep_tif) { WS_ANH = ''; img.removeAttribute('src'); document.getElementById('wsCho').textContent = 'Không xem trước được ảnh này.'; return; }
    if (WS_ANH === id && img.getAttribute('src')) return;
    WS_ANH = id; Object.assign(Z, {k: 1, x: 0, y: 0}); apZ(); img.removeAttribute('src'); document.getElementById('wsCho').textContent = 'Đang dựng ảnh…';
    const u = await anhGoc('ws', blobCua(id), id + '.tif');
    if (WS_CHON !== id) return;
    if (u) { img.src = u; document.getElementById('wsCho').textContent = ''; } else { document.getElementById('wsCho').textContent = 'Không xem trước được ảnh này.'; WS_ANH = ''; }
  }
  function khoiTaoWs(){
    const khung = document.getElementById('wsKhung'); if (!khung) return;
    const phong = (he, cx, cy) => { const r = khung.getBoundingClientRect(), anh = document.getElementById('wsImg'), toiDa = Math.max(12, 16 * (anh.naturalWidth || 0) / r.width), k = Math.max(1, Math.min(toiDa, Z.k * he)), px = (cx ?? r.left + r.width / 2) - r.left - r.width / 2, py = (cy ?? r.top + r.height / 2) - r.top - r.height / 2;
      Z.x = px - (px - Z.x) * k / Z.k; Z.y = py - (py - Z.y) * k / Z.k; Z.k = k; if (k === 1) Z.x = Z.y = 0; apZ(); };
    khung.addEventListener('wheel', e => { e.preventDefault(); phong(e.deltaY < 0 ? 1.25 : 0.8, e.clientX, e.clientY); }, {passive: false});
    let p = null;
    khung.addEventListener('pointerdown', e => { p = [e.clientX - Z.x, e.clientY - Z.y]; khung.setPointerCapture(e.pointerId); });
    khung.addEventListener('pointermove', e => { if (p && Z.k > 1) { Z.x = e.clientX - p[0]; Z.y = e.clientY - p[1]; apZ(); } });
    khung.addEventListener('pointerup', () => { p = null; });
    khung.addEventListener('dblclick', () => { Object.assign(Z, {k: 1, x: 0, y: 0}); apZ(); });
    const bam = (i, f) => document.getElementById(i)?.addEventListener('click', f);
    bam('vdXoa', () => xoaDaChon().catch(err => tb('Không xóa được: ' + (err.message || err), 'bad', 7000)));
    bam('wsTo', () => phong(1.4)); bam('wsNho', () => phong(1 / 1.4)); bam('wsVua', () => { Object.assign(Z, {k: 1, x: 0, y: 0}); apZ(); });
    const di = d => { const ds = dsWs(), i = ds.findIndex(r => r.image_id === WS_CHON); if (ds.length) chonWs(ds[(i + d + ds.length) % ds.length].image_id); };
    bam('wsTruoc', () => di(-1)); bam('wsSau', () => di(1));
    bam('wsVe', () => { dongChiTiet(); veBang(); });
    document.getElementById('vdMeta')?.addEventListener('click', e => { const b = e.target.closest('[data-loc]'); if (!b) return; LOC = LOC === b.dataset.loc ? '' : b.dataset.loc; CHON.clear(); dongChiTiet(); veBang(); });
    const g = document.getElementById('vdSo');
    g.addEventListener('click', e => {
      const tr = e.target.closest('tr[data-id]'); if (!tr || e.target.closest('select, .o-chon')) return;
      if (e.target.closest('.ws-xoa')) boTuDanhSach(tr.dataset.id).catch(err => tb('Không bỏ được ảnh: ' + (err.message || err), 'bad', 7000)); else chonWs(tr.dataset.id);
    });
    g.addEventListener('keydown', e => { const tr = e.target.closest('tr[data-id]'); if (tr && e.target === tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); chonWs(tr.dataset.id); } });
    g.addEventListener('change', e => {
      const o = e.target.closest('.chonAnh');
      if (o) { const id = o.closest('tr').dataset.id; if (o.checked) CHON.add(id); else CHON.delete(id); capNhatXoa(); return; }
      if (e.target.id === 'chonHet') { dsWs().forEach(r => { if (e.target.checked) CHON.add(r.image_id); else CHON.delete(r.image_id); }); g.querySelectorAll('.chonAnh').forEach(i => { i.checked = e.target.checked; }); capNhatXoa(); return; }
      const sl = e.target.closest('.soNhay'); if (sl) datNhayCam(sl).catch(err => tb('Không lưu được: ' + (err.message || err), 'bad', 7000)); });
  }
  async function dayHetSangNhan(){                                               // ảnh còn chờ từ bản cũ: sang tab Gán nhãn luôn (gọi sau khi app đã mở lại danh sách ảnh)
    await napSo();
    const files = [];
    for (const r of REG.rows.filter(x => x._cho && !images.has(x.image_id))) { const b = await IDB.get('blob', r.image_id); if (!b) continue; const f = new File([b], r.image_id + '.tif', {type: 'image/tiff'}); BO_QUA.add(f); files.push(f); }
    if (files.length) { CHO_FIT = true; await addFiles(files); }
    let doi = false;                                                              // chỉ bỏ dấu chờ khi ảnh đã vào danh sách: tắt app giữa chừng thì lần mở sau làm tiếp
    REG.rows.forEach(r => { if (r._cho && images.has(r.image_id)) { delete r._cho; doi = true; } });
    if (doi) await luuSo();
    if (CHE_DO === 'data') veBang();
  }
  /* Thông tin sẵn có của ảnh đang chọn: đọc từ file và tool tự tính (cột phải, trên ô bổ sung) */
  function coSanHtml(r){
    const v = k => String(r[k] ?? '').trim(), L = [], them = (t, x) => { if (x) L.push(`<dt>${t}</dt><dd>${x}</dd>`); };
    const co = +v('kich_thuoc_goc_byte'), mp = +r.x_px * +r.y_px / 1e6, h = hangGsd(v('gsd_m')), u = hangGsd(v('gsd_uoc_luong_m'));
    them('Tên file gốc', esc(v('ten_goc')));
    them('Định dạng', `${esc(v('dinh_dang_goc').toUpperCase())}${co ? ' · ' + (co >= 1048576 ? (co / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(co / 1024)) + ' KB') : ''}${r.chuyen_doi === 'chuyen_sang_tif' ? ' → .tif' : ''}`);
    them('Kích thước', `${esc(r.x_px)} × ${esc(r.y_px)} px (${mp.toFixed(1)} MP)`);
    them('Màu', v('bands') ? `${esc(v('bands'))} kênh · ${esc(v('bit'))} bit` : '');
    them('Ngày chụp', esc(v('ngay_chup'))); them('Cảm biến', esc(v('cam_bien'))); them('Nhà cung cấp', esc(v('nha_cung_cap'))); them('Giấy phép', esc(v('giay_phep')));
    them('Hệ tọa độ', v('epsg') ? `EPSG:${esc(v('epsg'))}${v('he_toa_do') ? ' · ' + esc(v('he_toa_do')) : ''}` : 'NaN');
    them('Tâm ảnh', v('tam_lat') ? `${esc(v('tam_lat'))}, ${esc(v('tam_lon'))}`.replace(', ', duoiGia(r) + ', ') + duoiGia(r) : '');
    them('Mã ICAO', esc(hoacNaN(r.ma_icao))); them('Tên sân bay', esc(hoacNaN(r.ten_san_bay))); them('Quốc gia', esc(v('quoc_gia')));
    them('GSD', v('gsd_m') ? `${esc(v('gsd_m'))} m/px${h ? ' · ' + h[1] : ''}` : '');
    if (!v('gsd_m')) them('GSD (ước lượng)', v('gsd_uoc_luong_m') ? `${esc(v('gsd_uoc_luong_m'))} m/px (±${esc(v('gsd_uoc_sai_so_m'))})${u ? ' · ' + u[1] : ''}` : '');
    them('Ngày nhận', esc(v('ngay_nhan'))); them('Mã băm', v('sha256_goc') ? `<span title="${esc(v('sha256_goc'))}">${esc(v('sha256_goc').slice(0, 12))}…</span>` : '');
    return `<div class="ws-co"><h3>Thông tin sẵn có <span class="hs-dem">${L.length}</span></h3><dl class="kv">${L.join('')}</dl></div>`;
  }
  function veForm(){
    const id = WS_CHON, r = dongCua(id), dlg = document.getElementById('wsForm'); if (!r || !dlg) return;
    if (!r.tep_tif) { dlg.innerHTML = `<p class="hint">${esc(r.ghi_chu || 'Không đọc được ảnh này.')}</p>`; return; }
    const o = (k, ten, goi) => `<label>${ten}<input data-k="${k}" value="${esc(r[k] || '')}" placeholder="${goi}" autocomplete="off"></label>`;
    dlg.innerHTML = `${coSanHtml(r)}<div class="ws-tt"><h3>${thieuCua(r) ? 'Bổ sung thông tin còn thiếu' : 'Sửa thông tin'}</h3></div>
      <div class="dqna-grid">${o('ngay_chup', 'Ngày chụp', 'YYYY-MM-DD')}${o('cam_bien', 'Cảm biến / máy chụp', 'vd: DJI FC7503')}${o('nha_cung_cap', 'Nhà cung cấp / nguồn', 'vd: IGN, NAIP, tự chụp')}</div>
      ${dsThieu().length > 1 ? '<label class="ly-chk"><input type="checkbox" id="bsAll"> <span>Điền 3 mục trên cho mọi ảnh còn thiếu tọa độ (chỉ ô còn trống)</span></label>' : ''}
      ${r.epsg ? '' : `<h3>Tọa độ</h3><div class="dqna-grid"><label>Mã ICAO (tự điền tâm ảnh)<input id="bsIcao" placeholder="vd: LFAB" autocomplete="off"></label><label>Vĩ độ tâm ảnh${duoiGia(r)}<input id="bsLat" value="${esc(r.tam_lat)}"></label><label>Kinh độ tâm ảnh${duoiGia(r)}<input id="bsLon" value="${esc(r.tam_lon)}"></label><label>GSD (m/px)<input id="bsGsd"></label></div>
      <p class="hint" id="bsTin">${r.gsd_uoc_luong_m ? esc(goiYGsd(r)) : ''}</p>`}
      <p class="hint" id="bsLoi"></p>
      <button class="btn pri" type="button" id="bsLuu">Lưu</button>`;
    const q = s => dlg.querySelector(s);
    let sb = '';
    q('#bsIcao')?.addEventListener('change', async e => {
      const ma = e.target.value.trim().toUpperCase(); sb = ''; if (!ma) return;
      await napDiaLy(); const a = diaLy?.ap.find(x => x[3] === ma);
      if (!a) { q('#bsTin').textContent = `Không tìm thấy sân bay ${ma}.`; return; }
      sb = ma; q('#bsLat').value = a[0]; q('#bsLon').value = a[1]; q('#bsTin').textContent = `Tâm ảnh lấy theo ${a[2]} (chỉ gần đúng).`;
    });
    q('#bsLuu').addEventListener('click', async () => {
      try {
        const v = {}; dlg.querySelectorAll('input[data-k]').forEach(i => { v[i.dataset.k] = i.value.trim(); });
        if (v.ngay_chup && v.ngay_chup !== DQNA_MAC_DINH && !/^\d{4}-\d{2}-\d{2}$/.test(v.ngay_chup)) throw new Error('Ngày chụp theo dạng YYYY-MM-DD.');
        const ds = q('#bsAll')?.checked ? dsThieu() : [r], nguon = await napNguon();
        ds.forEach(x => {
          Object.entries(v).forEach(([k, val]) => {
            const macDinh = DQNA_COT_MAC_DINH.includes(k), trong = macDinh ? chuaRo(x[k]) : !String(x[k] || '').trim();
            if (val && (x === r || (trong && !(macDinh && val === DQNA_MAC_DINH)))) x[k] = val;
          });
          if (x === r) DQNA_COT_MAC_DINH.forEach(c => { if (!v[c]) x[c] = DQNA_MAC_DINH; });   // xóa trống thì về mặc định
          if (!String(x.giay_phep || '').trim()) { const n = nguonKhop(nguon, x.nha_cung_cap); if (n?.giay_phep) x.giay_phep = n.giay_phep; }
        });
        const lat = q('#bsLat')?.value.trim(), lon = q('#bsLon')?.value.trim(), gsd = q('#bsGsd')?.value.trim();
        const san = TD_SAN.includes(r.nguon_metadata) && lat === String(r.tam_lat) && lon === String(r.tam_lon);
        if (!r.epsg && (gsd || (!san && (lat || lon)))) {
          const w = +r.x_px, h = +r.y_px, geo = geoNhapTay({a: lat || '', b: lon || '', gsd, che_do: 'tam'}, w, h);
          const b = await IDB.get('blob', id); if (!b) throw new Error('Không còn file ảnh trong kho.');
          busy('Đang ghi tọa độ vào .tif', 0.5, id); await tick();
          try {
            const f = await chuyenSangTif({f: new File([b], id + '.tif', {type: 'image/tiff'}), ext: 'tif', r: {w, h}}, geo, id);
            if (!await IDB.put('blob', id, f)) throw new Error('Không lưu được file vào kho.');
          } finally { busy(null); }
          r.nguon_metadata0 = r.nguon_metadata;
          await dienGeo(r, geo, w, h); const tu = sb ? 'san_bay' : san ? r.nguon_metadata0 : 'nhap_tay';
          datNguonGsd(r, tu, false);
          r.nguon_metadata = tu; delete r.nguon_metadata0; r.trang_thai_metadata = 'da_bo_sung'; r.chuyen_doi = 'chuyen_sang_tif';
          const dang = images.get(id);                                             // ảnh đã ở tab Gán nhãn (TIF chưa có tọa độ): cập nhật tọa độ cho ảnh đó luôn
          if (dang) { if (dang === cur) snapshotCur(); dang.geo = geo; dang.blob = undefined; await persistState(dang); if (dang === cur) renderAll(); }
        }
        ds.concat(r).forEach(x => { x.thieu = thieuCua(x); });
        await luuSo();
        if (!thieuCua(r) && dsThieu().length) chonWs(dsThieu()[0].image_id);       // xong ảnh này thì sang ảnh còn thiếu tiếp theo
        const con = thieuCua(r).split(';').filter(Boolean).map(t => TEN_THIEU[t] || t).join(', ');
        tb(con ? `Đã lưu. Còn thiếu: ${con}.` : 'Đã lưu.', con ? 'warn' : 'ok', 7000);
        veSoInline().catch(() => {});
      } catch (e) { const l = q('#bsLoi'); if (l) l.textContent = e.message || String(e); else tb('Không lưu được: ' + (e.message || e), 'bad', 8000); }
    });
  }
  async function veSoInline(){
    if (!document.getElementById('vdSo') || CHE_DO !== 'data') return;
    await napSo(); if (CHE_DO !== 'data') return;
    veBang();
    if (!document.getElementById('vdWs').classList.contains('xem-anh')) return;
    if (dongCua(WS_CHON)) { veAnh(); veForm(); } else dongChiTiet();
  }
  function chonCheDo(m){
    CHE_DO = m === 'data' ? 'data' : 'nhan';
    document.body.classList.toggle('vm-data', CHE_DO === 'data'); document.body.classList.toggle('vm-nhan', CHE_DO !== 'data');
    const vd = document.getElementById('viewData'), bd = document.querySelector('.body'); if (vd) vd.hidden = CHE_DO !== 'data'; if (bd) bd.hidden = CHE_DO === 'data';
    document.querySelectorAll('#modeTabs [data-mode]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === CHE_DO)));
    store.set('dqna_che_do', CHE_DO);
    if (CHE_DO === 'data') veSoInline().catch(() => {});
    else {
      const hs = document.querySelector('.ho-so'); if (hs && dongCua(hs.dataset.id)) hs.outerHTML = thongTinAnh(hs.dataset.id);      // thông tin vừa sửa ở tab kia
      if (typeof map !== 'undefined') {
        const lai = () => { map.invalidateSize(); if (CHO_FIT && typeof fitImage === 'function' && typeof cur !== 'undefined' && cur) { fitImage(); CHO_FIT = false; } };
        setTimeout(lai, 0); setTimeout(lai, 120); setTimeout(() => map.invalidateSize(), 400);
      }
    }
  }
  function khoiTaoTab(){
    document.querySelectorAll('#modeTabs [data-mode]').forEach(b => b.addEventListener('click', () => chonCheDo(b.dataset.mode)));
    const bam = (id, f) => { const e = document.getElementById(id); if (e) e.addEventListener('click', f); };
    bam('vdTk', () => moThongKe().catch(e => tb('Không mở được thống kê: ' + (e.message || e), 'bad', 7000)));
    bam('vdMoCsv', () => moThuMucCsv().catch(e => tb('Không mở được thư mục: ' + (e.message || e), 'bad', 7000)));
    khoiTaoWs();
    // tab dữ liệu: phím tắt vẽ của tab Gán nhãn không được chạy ngầm (trừ khi đang gõ vào ô hoặc bấm tổ hợp Ctrl)
    window.addEventListener('keydown', e => {
      if (CHE_DO !== 'data' || e.ctrlKey || e.metaKey) return;
      const t = e.target; if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      e.stopImmediatePropagation();
    }, true);
    const dz = document.getElementById('vdDrop');                                    // làm sáng vùng thả khi kéo tệp vào
    ['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => { if (dz && [...(e.dataTransfer?.types || [])].includes('Files')) dz.classList.add('on'); }));
    ['dragleave', 'drop'].forEach(ev => document.addEventListener(ev, e => { if (dz && !(ev === 'dragleave' && e.relatedTarget)) dz.classList.remove('on'); }));
    chonCheDo(store.get('dqna_che_do') || 'data');
  }
  return {sauKhiThemAnh, dayHetSangNhan, laToaDoGia, hoiTaiMh, boDong, khoiPhucDong, donGoc, donGocMoCoi, xoaSach, veSoInline, uocGsdBitmap, gsdDacTrung, gsdTuBitmap, napGsdMh, gsdDuDoan, nhan, khoiTao, khoiTaoTab, khoiTaoHoSo, khoiTaoLocGsd, hangAnh, capNhatLocGsd, thongTinAnh, chonCheDo, moThongKe, moDoGsd, capNhatTuGeo, get so(){ return REG.rows; }, csvText, geoNhapTay, epsgTuWkt, docWorld, docExif};
})();
DQNA.khoiTao(); DQNA.khoiTaoTab(); DQNA.khoiTaoHoSo(); DQNA.khoiTaoLocGsd();
setTimeout(() => DQNA.hoiTaiMh().catch(e => console.warn('Không hỏi tải mô hình', e)), 900);
setTimeout(() => DQNA.donGocMoCoi().catch(e => console.warn('Dọn file gốc mồ côi lỗi', e)), 4000);
/* Dải ảnh dưới: kéo mép trên để đổi chiều cao (nhớ lại, bấm đúp để về mặc định); ảnh đang mở luôn được cuộn vào tầm nhìn */
(() => {
  const trai = document.getElementById('left'), ul = document.getElementById('imgList'); if (!trai || !ul) return;
  const keo = document.createElement('span'); keo.className = 'dock-keo'; keo.title = 'Kéo để đổi chiều cao dải ảnh (bấm đúp: mặc định)'; trai.appendChild(keo);
  const dat = h => { document.querySelector('.body').style.setProperty('--dock', Math.round(Math.max(110, Math.min(window.innerHeight * 0.6, h))) + 'px'); };
  const cu = +store.get('dqna_dock'); if (cu) dat(cu);
  let y0 = null, h0 = 0;
  keo.addEventListener('pointerdown', e => { y0 = e.clientY; h0 = trai.getBoundingClientRect().height; keo.setPointerCapture(e.pointerId); keo.classList.add('dang'); });
  keo.addEventListener('pointermove', e => { if (y0 != null) dat(h0 + y0 - e.clientY); });
  keo.addEventListener('pointerup', () => { if (y0 == null) return; y0 = null; keo.classList.remove('dang'); store.set('dqna_dock', String(Math.round(trai.getBoundingClientRect().height))); if (typeof map !== 'undefined') map.invalidateSize(); });
  keo.addEventListener('dblclick', () => { document.querySelector('.body').style.removeProperty('--dock'); store.del('dqna_dock'); if (typeof map !== 'undefined') setTimeout(() => map.invalidateSize(), 0); });
  let truoc = '';
  new MutationObserver(() => { const li = ul.querySelector('li.cur'), id = li?.dataset.id || ''; if (li && id !== truoc) li.scrollIntoView({block: 'nearest'}); truoc = id; }).observe(ul, {childList: true, subtree: true, attributes: true, attributeFilter: ['class']});
})();
window.DQNA_GSD = {dacTrung: DQNA.gsdDacTrung, tuBitmap: DQNA.gsdTuBitmap, napMh: DQNA.napGsdMh, duDoan: DQNA.gsdDuDoan, lon: DQNA.uocGsdBitmap};   // đầu vào kiểm thử/so khớp với tai_lieu/uoc_luong_gsd
