/* ============================== AirLabel DQNA: nhận ảnh mọi định dạng + sổ nhận ảnh (CSV) ==============================
   Dành cho bên kiểm duyệt. Mọi ảnh đi vào qua addFiles (nút Thêm ảnh, Thư mục, thả file/thư mục) đều qua đây trước:
     1. Đọc metadata: TIF có tọa độ -> giữ nguyên file; ảnh khác (JPG, PNG, BMP, GIF, WebP, AVIF) hoặc TIF thiếu tọa độ -> tìm trong file đi kèm
        (.tfw/.wld/.jgw/.pgw…, .prj, .aux.xml) và EXIF GPS; còn thiếu thì hỏi để bổ sung (tâm ảnh + GSD, hoặc góc trên-trái + EPSG).
     2. Chuyển ảnh chưa phải GeoTIFF sang .tif (8 bit RGB, có tọa độ), đặt mã ảnh, tính hash, tra sân bay gần nhất (ICAO).
     3. Ghi 1 dòng vào sổ nhận ảnh theo form CSV của DQNA (DQNA_COT); xuất bằng nút "Sổ nhận ảnh". 9 cột đầu trùng anh_gsd_duoi_1m.csv.
   Định dạng trình duyệt không giải mã được (JPEG 2000, ECW, MrSID, HEIC…) được ghi vào sổ với trạng thái khong_doc_duoc kèm hướng dẫn chuyển.
   1.1.0: sổ có mức tin cậy tọa độ A–E (muc_toa_do, sai_so_m, nguon_gsd, thieu); chọn sân bay khi thiếu tọa độ; giữ file gốc của ảnh phải chuyển;
   Định vị ảnh (9_geo.js) gọi capNhatTuGeo để cập nhật dòng sổ; lưu ra thư mục mỗi ảnh một thư mục <mã>/{goc,image,label,meta}. */
const DQNA_RASTER = new Set(['jpg', 'jpeg', 'jpe', 'png', 'bmp', 'gif', 'webp', 'avif']);
const DQNA_WORLD = new Set(['tfw', 'tifw', 'wld', 'jgw', 'jpw', 'jpgw', 'pgw', 'pngw', 'bpw', 'bmpw', 'gfw', 'gifw', 'sdw']);
const DQNA_KHONG = {jp2: 'JPEG 2000', j2k: 'JPEG 2000', jpf: 'JPEG 2000', jpx: 'JPEG 2000', ecw: 'ECW', sid: 'MrSID', heic: 'HEIC', heif: 'HEIF', img: 'ERDAS IMG', nitf: 'NITF', ntf: 'NITF', jxl: 'JPEG XL', vrt: 'VRT', hdf: 'HDF', nc: 'NetCDF'};
const DQNA_RE = new RegExp('\\.(' + ['tiff?', 'zip', ...DQNA_RASTER, ...Object.keys(DQNA_KHONG), ...DQNA_WORLD, 'prj', 'xml'].join('|') + ')$', 'i');
/* Form CSV của DQNA. 9 cột đầu giống anh_gsd_duoi_1m.csv của bộ ảnh mở để nối chung được hai bảng. */
const DQNA_COT = ['image_id', 'loai', 'ma_icao', 'ten_goc', 'x_px', 'y_px', 'bands', 'gsd_m', 'epsg',
  'dinh_dang_goc', 'kich_thuoc_goc_byte', 'sha256_goc', 'chuyen_doi', 'trang_thai_metadata', 'nguon_metadata', 'bit', 'he_toa_do',
  'goc_trai_tren_x', 'goc_trai_tren_y', 'tam_lat', 'tam_lon', 'ten_san_bay', 'quoc_gia', 'nha_cung_cap', 'ngay_chup', 'cam_bien',
  'giay_phep', 'nguoi_nhan', 'ngay_nhan', 'tep_tif', 'trang_thai_gan', 'so_nhan',
  'muc_toa_do', 'sai_so_m', 'nguon_gsd', 'hang_gsd', 'gsd_uoc_luong_m', 'gsd_uoc_mo_hinh',
  'bat_thuong', 'do_lech_chuan', 'do_net', 'khoang_cach_san_bay_km', 'phash',
  'gsd_duong_bang_m', 'lech_gsd_pct', 'nhay_cam', 'thieu', 'ghi_chu'];
/* Mức tin cậy của tọa độ (cột muc_toa_do), từ cột nguon_metadata:
   A: có sẵn trong file hoặc file đi kèm (tif, world file, aux.xml, prj) · B: định vị tay bằng điểm đối chiếu (có RMSE) ·
   C: EXIF GPS (vị trí máy chụp) · D: nhập tay hoặc chọn sân bay · E: chưa có tọa độ.
   sai_so_m chỉ là ước lượng thô theo nguồn (B: RMSE thật; sân bay: 500 m theo thí nghiệm hiệu chuẩn; C: 100 m không đo; A, D nhập tay: để trống). */
const DQNA_MUC = {tif: 'A', world_file: 'A', aux_xml: 'A', prj: 'A', georef: 'B', exif_gps: 'C', san_bay: 'D', nhap_tay: 'D'};
const DQNA_SAI_SO = {exif_gps: 100, san_bay: 500};      // san_bay: đo trên 6.215 sân bay OurAirports (tai_lieu/thi_nghiem): 90% dưới 287 m, 95% dưới 439 m, 99% dưới 980 m, với giả định ảnh căn theo hệ đường băng; 500 m là mức làm tròn từ p95; exif_gps là giá trị ước lượng không đo
const DQNA_GSD_CANH_BAO = 'GSD từ 1 m trở lên (ngoài chuẩn bộ ảnh)';
/* Các cột thuộc về tọa độ: lưu lại bản cũ khi định vị tay để bỏ định vị thì trả về đúng như lúc nhận */
const DQNA_COT_XOA = ['epsg', 'he_toa_do', 'gsd_m', 'goc_trai_tren_x', 'goc_trai_tren_y', 'tam_lat', 'tam_lon', 'ma_icao', 'ten_san_bay', 'quoc_gia', 'khoang_cach_san_bay_km'];   // dienGeo xóa rồi tính lại
const DQNA_COT_GEO = [...DQNA_COT_XOA, 'trang_thai_metadata', 'nguon_metadata', 'muc_toa_do', 'sai_so_m', 'nguon_gsd', 'bat_thuong', 'ghi_chu'];
/* Mã bất thường (cột bat_thuong, ngăn cách bằng ;) và ngưỡng. Ảnh có mã vẫn được nhận, chỉ đánh dấu để người duyệt xem.
   T01 ảnh trống/đồng nhất (độ lệch chuẩn mức xám < 4) · T02 ảnh mờ (phương sai Laplacian < 30) · T03 GSD từ 1 m trở lên · T04 tâm ảnh cách sân bay gần nhất
   hơn (bán kính ảnh + 5 km) · T05 tọa độ giả (UTM 48N, đúng 1000 m × 1000 m) · T06 định dạng nén mất dữ liệu (jpg, webp, avif) · T07 gần giống ảnh đã nhận
   (băm cảm nhận dHash 64 bit, khoảng cách Hamming ≤ 8: hiệu chuẩn trên 1.770 cặp ảnh sân bay khác cảnh, nhỏ nhất 18, không cặp nào bị nhầm; bắt được ảnh nén lại, thu nhỏ, làm mờ, đổi sáng và cắt tới 3% viền). Chỉ số tính trên bản thu nhỏ cạnh dài tối đa 512 px; ảnh TIF trên 64 triệu pixel chỉ đọc cửa sổ giữa ảnh 4096×4096 px (nhanh, chỉ giải nén các ô cần thiết)
   rồi thu nhỏ; băm của ảnh dạng này có tiền tố v và chỉ so với băm cùng dạng. */
/* Hạng GSD (do người dùng chốt, mốc lần 2): siêu nét 0,2–1 m · nét 1–1,5 m · trung bình 1,5–2,5 m · out nét từ 2,5 m trở lên.
   Mỗi hạng gồm cận dưới, không gồm cận trên ([a, b)): 1 m là nét, 1,5 m là trung bình, 2,5 m là out nét. GSD nhỏ hơn 0,2 m (mịn hơn) vẫn tính siêu nét. Không có GSD: để trống. */
const DQNA_HANG_GSD = [['sieu_net', 'Siêu nét', 1, '0,2–1 m'], ['net', 'Nét', 1.5, '1–1,5 m'], ['trung_binh', 'Trung bình', 2.5, '1,5–2,5 m'], ['out_net', 'Out nét', Infinity, 'từ 2,5 m']];
const hangGsd = g => { g = +g; return g > 0 ? DQNA_HANG_GSD.find(h => g < h[2]) : null; };
const DQNA_NGUONG = {tron_std: 4, mo_lap: 30, tam_xa_km: 5, trung_gan: 8, tif_mp: 64e6, thu_nho: 512, cua_so: 4096};
const DQNA_NEN_MAT = new Set(['jpg', 'jpeg', 'jpe', 'webp', 'avif']);
const DQNA_MA_TEN = {T01: 'ảnh trống hoặc đồng nhất', T02: 'ảnh mờ, rất ít chi tiết', T03: 'GSD từ 1 m trở lên (ngoài chuẩn bộ ảnh)', T04: 'tâm ảnh cách sân bay gần nhất quá xa',
  T05: 'tọa độ giả (không phải vị trí thật)', T06: 'định dạng nén mất dữ liệu', T07: 'gần giống một ảnh đã nhận',
  T08: 'tên sân bay gợi ý khu vực quân sự: cần xem và có thể đánh dấu nhạy cảm'};
/* T08 chỉ là gợi ý theo TÊN sân bay (OurAirports không ghi cờ quân sự); người duyệt quyết định đánh dấu cột nhay_cam */
const DQNA_QUAN_SU = /\b(air ?base|afb|naval|navy|military|army|marine corps|air force|base a[eé]rienne|base a[eé]rea|fliegerhorst|luftwaffe|militar)\b/i;
const DQNA_MA_GEO = ['T03', 'T04', 'T05', 'T08'];                     // các mã phụ thuộc tọa độ: tính lại mỗi khi tọa độ đổi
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
    if (v && Array.isArray(v.rows)) { REG.rows = v.rows; nangCapSo(); }
  }
  /* Sổ của bản 1.0.0 (33 cột) thiếu các cột mới: thêm cột trống, và suy mức tọa độ từ nguon_metadata (chỉ là suy đoán, ghi rõ trong ghi_chu) */
  function nangCapSo(){
    REG.rows.forEach(r => {
      const cu = r.muc_toa_do === undefined && r.trang_thai_metadata !== 'khong_doc_duoc';
      DQNA_COT.forEach(c => { if (r[c] === undefined) r[c] = ''; });
      if (!cu) return;
      r.muc_toa_do = r.trang_thai_metadata === 'thieu_toa_do' ? 'E' : DQNA_MUC[r.nguon_metadata] || '';
      r.sai_so_m = DQNA_SAI_SO[r.nguon_metadata] ?? ''; r.nguon_gsd = r.muc_toa_do === 'A' ? 'file' : r.muc_toa_do ? 'nhap_tay' : '';
      r.ghi_chu = (r.ghi_chu ? r.ghi_chu + '; ' : '') + 'dòng từ sổ bản 1.0.0: mức tọa độ suy từ nguồn, chưa kiểm tra bất thường';
    });
  }
  const luuSo = () => { capNhatMeta(); return IDB.put('lab', 'dqna_so', {dqna: true, rows: REG.rows}); };
  const dongCua = id => REG.rows.find(r => r.image_id === id);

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
          try { r.q = await qTuTif(im, d.w, d.h); } catch (err) { r.q_loi = err?.message || String(err); }
          try { r.gsdUoc = await uocGsdTif(im, d.w, d.h); } catch (err) { r.gsd_loi = err?.message || String(err); }
        } catch {}
      } else {
        const bm = await createImageBitmap(f); r.w = bm.width; r.h = bm.height;
        try { r.q = qTuBitmap(bm); } catch (err) { r.q_loi = err?.message || String(err); }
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
    dong.ghi_chu = String(dong.ghi_chu || '').split('; ').filter(x => x && x !== DQNA_GSD_CANH_BAO).join('; ');
    const ma = String(dong.bat_thuong || '').split(';').filter(x => x && !DQNA_MA_GEO.includes(x));       // giữ T01, T02, T06, T07; tính lại T03–T05 theo tọa độ mới
    if (day(geo)) {
      const t = geoThongSo(geo, w, h), gia = coordGia({geo, w, h});
      Object.assign(dong, {epsg: geo.epsg || '', he_toa_do: t?.ten || '', gsd_m: t ? so((t.mx + t.my) / 2, 4) : '', goc_trai_tren_x: so(gtOf(geo)[0], 4), goc_trai_tren_y: so(gtOf(geo)[3], 4)});
      if (t?.ll) {
        Object.assign(dong, {tam_lat: so(t.ll[1], 6), tam_lon: so(t.ll[0], 6)}, await traSanBay(t.ll, t.rongM, t.caoM));
        if (!gia) {                                                                // tọa độ giả không cho biết vị trí thật nên không so với sân bay
          const kc = await khoangCachSanBay(t.ll);
          if (kc != null) { dong.khoang_cach_san_bay_km = so(kc, 2); if (kc > Math.hypot(t.rongM, t.caoM) / 2000 + DQNA_NGUONG.tam_xa_km) ma.push('T04'); }
        }
      }
      if (DQNA_QUAN_SU.test(dong.ten_san_bay || '')) ma.push('T08');
      if (t && t.mx >= 1) { dong.ghi_chu = (dong.ghi_chu ? dong.ghi_chu + '; ' : '') + DQNA_GSD_CANH_BAO; ma.push('T03'); }
      if (gia) ma.push('T05');
    }
    dong.bat_thuong = [...new Set(ma)].sort().join(';');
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

  /* ---------- chỉ số chất lượng ảnh (T01, T02, T07): tính trên bản thu nhỏ mức xám ---------- */
  function qTinh(g, w, h){
    const n = w * h; let s = 0, s2 = 0;
    for (let i = 0; i < n; i++) { s += g[i]; s2 += g[i] * g[i]; }
    const mean = s / n, std = Math.sqrt(Math.max(0, s2 / n - mean * mean));
    let ls = 0, ls2 = 0, m = 0;                                                   // phương sai Laplacian 4 láng giềng: thấp = mờ
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const o = y * w + x, v = 4 * g[o] - g[o - 1] - g[o + 1] - g[o - w] - g[o + w]; ls += v; ls2 += v * v; m++; }
    const lap = m ? Math.max(0, ls2 / m - (ls / m) ** 2) : 0;
    const c = new Float32Array(72);                                               // dHash: lưới 9×8 trung bình ô, bit = ô trái sáng hơn ô phải
    for (let y = 0; y < 8; y++) for (let x = 0; x < 9; x++) {
      const x0 = Math.floor(x * w / 9), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / 9)), y0 = Math.floor(y * h / 8), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / 8));
      let t = 0, k = 0; for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { t += g[yy * w + xx]; k++; }
      c[y * 9 + x] = t / k;
    }
    let bits = 0n; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | (c[y * 9 + x] > c[y * 9 + x + 1] ? 1n : 0n);
    return {std, lap, phash: bits.toString(16).padStart(16, '0')};
  }
  function qTuBitmap(bm){
    const s = Math.min(1, DQNA_NGUONG.thu_nho / Math.max(bm.width, bm.height)), w = Math.max(3, Math.round(bm.width * s)), h = Math.max(3, Math.round(bm.height * s));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g2 = cv.getContext('2d', {willReadFrequently: true}); g2.imageSmoothingQuality = 'high'; g2.fillStyle = '#000'; g2.fillRect(0, 0, w, h); g2.drawImage(bm, 0, 0, w, h);
    const d = g2.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
    return qTinh(g, w, h);
  }
  async function qTuTif(im, W, H){
    const lon = W * H > DQNA_NGUONG.tif_mp, S = lon ? Math.min(W, H, DQNA_NGUONG.cua_so) : 0, sw = lon ? S : W, sh = lon ? S : H;
    const s = Math.min(1, DQNA_NGUONG.thu_nho / Math.max(sw, sh)), w = Math.max(3, Math.round(sw * s)), h = Math.max(3, Math.round(sh * s)), spp = im.getSamplesPerPixel();
    const opt = {width: w, height: h, samples: spp >= 3 ? [0, 1, 2] : [0], interleave: false, resampleMethod: 'bilinear'};
    if (lon) { const x0 = Math.floor((W - S) / 2), y0 = Math.floor((H - S) / 2); opt.window = [x0, y0, x0 + S, y0 + S]; }
    const bands = await im.readRasters(opt);
    const is8 = (im.getBitsPerSample ? im.getBitsPerSample(0) : 8) === 8 && (im.getSampleFormat ? im.getSampleFormat(0) : 1) === 1, n = w * h;
    const ch = bands.map(b => {                                                   // ảnh trên 8 bit: giãn về 0–255 theo 2–98% giá trị
      if (is8) return b;
      const v = Float32Array.from(b), q = v.slice().sort(), lo = q[Math.floor(n * 0.02)], hi = q[Math.min(n - 1, Math.floor(n * 0.98))], sc = hi > lo ? 255 / (hi - lo) : 0;
      return v.map(x => Math.min(255, Math.max(0, (x - lo) * sc)));
    });
    const g = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = ch.length >= 3 ? 0.299 * ch[0][i] + 0.587 * ch[1][i] + 0.114 * ch[2][i] : ch[0][i];
    const q = qTinh(g, w, h);
    if (lon) { q.phash = 'v' + q.phash; q.cua_so = true; }
    return q;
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
  async function gsdTuTif(im, W, H){
    const mh = await napGsdMh(); if (!mh || W < GSD_N || H < GSD_N) return null;
    const spp = im.getSamplesPerPixel(), is8 = (im.getBitsPerSample ? im.getBitsPerSample(0) : 8) === 8 && (im.getSampleFormat ? im.getSampleFormat(0) : 1) === 1, manh = [];
    for (const [x0, y0] of gsdToaDo(W, H)) {
      const ch = await im.readRasters({window: [x0, y0, x0 + GSD_N, y0 + GSD_N], samples: spp >= 3 ? [0, 1, 2] : [0], interleave: false}), n = GSD_N * GSD_N;
      const c = is8 ? ch : ch.map(b => { const v = Float32Array.from(b), q = v.slice().sort(), lo = q[Math.floor(n * 0.02)], hi = q[Math.min(n - 1, Math.floor(n * 0.98))], sc = hi > lo ? 255 / (hi - lo) : 0; return v.map(x => Math.min(255, Math.max(0, (x - lo) * sc))); });
      const g = new Float64Array(n); for (let i = 0; i < n; i++) g[i] = c.length >= 3 ? 0.299 * c[0][i] + 0.587 * c[1][i] + 0.114 * c[2][i] : c[0][i];
      manh.push(gsdDacTrung(g));
    }
    return gsdTongHop(mh, manh);
  }
  /* ---------- Ước lượng GSD bằng mô hình lớn: lai CLIP ViT-B/16 + DINOv2-base + DINOv2-base-registers (đóng băng) + đầu Ridge, một file ONNX fp16 (~515 MB) ----------
     File đặt ở thư mục ai\ dùng chung của app (không nằm trong bộ cài); cách xuất: tai_lieu/uoc_luong_gsd/xuat_onnx.py. Chỉ chạy bằng WebGPU (có shader-f16);
     thiếu file hoặc thiếu GPU thì dùng mô hình nhẹ. Đánh giá chéo: sai số trung vị khoảng 13% (toàn bộ), khoảng 22% trên ảnh gốc — vẫn chỉ để tham khảo, không thay gsd_m. */
  const GSD_LON_FILE = 'vendor/ai/gsd_lai_fp16_v1.onnx', GSD_LON_N = 224;
  let GSD_LON = null;                                                            // Promise<session | false>
  function napGsdLon(){
    return GSD_LON ||= (async () => {
      try {
        const a = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'});
        if (!a?.features.has('shader-f16') || typeof ort === 'undefined') return false;
        return await ort.InferenceSession.create(new URL(GSD_LON_FILE, location.href).href, {executionProviders: ['webgpu']});
      } catch (e) { console.warn('Không nạp được mô hình GSD lớn, dùng mô hình nhẹ:', e?.message || e); return false; }
    })();
  }
  async function gsdLon(W, H, docManh){                                          // docManh(x0, y0, n) → [R, G, B] giá trị 0–255
    const n = GSD_LON_N; if (W < n || H < n) return null;
    const ses = await napGsdLon(); if (!ses) return null;
    const ds = [];
    for (const [x0, y0] of gsdToaDo(W, H, n)) {
      const c = await docManh(x0, y0, n), g = new Float64Array(n * n);
      for (let i = 0; i < g.length; i++) g[i] = 0.299 * c[0][i] + 0.587 * c[1][i] + 0.114 * c[2][i];
      if (gsdStd(g).s >= 2) ds.push(c);                                          // mảnh gần như phẳng bị bỏ, đúng như lúc chuẩn bị dữ liệu
    }
    if (!ds.length) return {gsd: null};
    const x = new Float32Array(ds.length * 3 * n * n);
    ds.forEach((c, k) => { for (let b = 0; b < 3; b++) for (let i = 0; i < n * n; i++) x[(k * 3 + b) * n * n + i] = c[b][i] / 255; });
    const lg = Array.from((await ses.run({anh: new ort.Tensor('float32', x, [ds.length, 3, n, n])})).lg.data).sort((a, b) => a - b), m = lg.length;
    const med = m % 2 ? lg[m >> 1] : (lg[m / 2 - 1] + lg[m / 2]) / 2;
    return {gsd: Math.min(20, Math.max(0.1, Math.pow(10, med))), n: m, mh: 'lai'};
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
  function manhTif(im){
    const spp = im.getSamplesPerPixel(), is8 = (im.getBitsPerSample ? im.getBitsPerSample(0) : 8) === 8 && (im.getSampleFormat ? im.getSampleFormat(0) : 1) === 1;
    return async (x0, y0, n) => {
      let ch = Array.from(await im.readRasters({window: [x0, y0, x0 + n, y0 + n], samples: spp >= 3 ? [0, 1, 2] : [0], interleave: false}));
      if (!is8) ch = ch.map(b => { const v = Float32Array.from(b), q = v.slice().sort(), m = v.length, lo = q[Math.floor(m * 0.02)], hi = q[Math.min(m - 1, Math.floor(m * 0.98))], sc = hi > lo ? 255 / (hi - lo) : 0; return v.map(t => Math.min(255, Math.max(0, (t - lo) * sc))); });
      return ch.length >= 3 ? ch : [ch[0], ch[0], ch[0]];
    };
  }
  /* Mô hình lớn nếu chạy được, không thì mô hình nhẹ. gsd null của mô hình lớn (ảnh phẳng) thì để trống. */
  async function uocGsdBitmap(bm){
    try { const r = await gsdLon(bm.width, bm.height, manhBitmap(bm)); if (r) return r.gsd ? r : null; } catch (e) { console.warn('Mô hình GSD lớn lỗi:', e?.message || e); }
    const r = await gsdTuBitmap(bm); return r && {...r, mh: 'nhe'};
  }
  async function uocGsdTif(im, W, H){
    try { const r = await gsdLon(W, H, manhTif(im)); if (r) return r.gsd ? r : null; } catch (e) { console.warn('Mô hình GSD lớn lỗi:', e?.message || e); }
    const r = await gsdTuTif(im, W, H); return r && {...r, mh: 'nhe'};
  }
  const GSD_MH_TEN = {lai: 'mô hình lớn (lai CLIP + DINOv2), tham khảo, sai số trung vị khoảng 13–22%', nhe: 'mô hình nhẹ, tham khảo, sai số lớn'};
  /* Ước lượng lại cho ảnh đã nhận (đọc file .tif trong kho). Trả về {lai, nhe, bo} */
  async function uocLaiGsd(ids){
    await napSo();
    const ds = REG.rows.filter(r => r.tep_tif && (!ids || ids.includes(r.image_id))), dem = {lai: 0, nhe: 0, bo: 0};
    try {
      let k = 0;
      for (const r of ds) {
        busy('Đang ước lượng GSD', ++k / ds.length, r.image_id); await tick();
        const b = images.get(r.image_id)?.blob || await IDB.get('blob', r.image_id);
        if (!b) { dem.bo++; continue; }
        try {
          const im = await (await GeoTIFF.fromBlob(b)).getImage(), u = await uocGsdTif(im, im.getWidth(), im.getHeight());
          r.gsd_uoc_luong_m = u ? so(u.gsd, 2) : ''; r.gsd_uoc_mo_hinh = u ? u.mh : ''; dem[u ? u.mh : 'bo']++;
        } catch (e) { dem.bo++; console.warn('Không ước lượng được', r.image_id, e); }
      }
      await luuSo();
    } finally { busy(null); }
    return dem;
  }
  async function uocLaiVaBao(ids){
    const d = await uocLaiGsd(ids);
    tb(`Đã ước lượng GSD: ${d.lai} ảnh bằng mô hình lớn, ${d.nhe} bằng mô hình nhẹ${d.bo ? `, ${d.bo} ảnh để trống` : ''}.`, d.nhe ? 'warn' : 'ok', 8000);
    veSoInline().catch(() => {});
    const sec = document.querySelector('.ho-so'); if (sec && dongCua(sec.dataset.id)) sec.outerHTML = thongTinAnh(sec.dataset.id);
  }
  /* ---------- hỏi tải mô hình ước lượng GSD ngay khi mở app (chỉ khi máy chạy được mô hình và chưa có file) ---------- */
  const trangThaiMh = () => fetch('/api/dqna/gsd', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null);
  async function mayChayDuocMh(){ try { const a = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'}); return !!a?.features.has('shader-f16'); } catch { return false; } }
  function hopTaiMh(tt){
    if (document.querySelector('dialog.mh-tai')) return;
    const mb = Math.round(tt.kich_thuoc / 1048576), dlg = document.createElement('dialog'); dlg.className = 'mh-tai dqna-dlg';
    dlg.innerHTML = `<div class="hd"><h2>Tải mô hình ước lượng GSD?</h2></div><div class="bd">
      <p>Máy này chạy được <b>mô hình ước lượng GSD chính xác</b> nhưng chưa có file. Tải về một lần (<b>${mb} MB</b>, cần Internet) rồi dùng được cả khi không có mạng.</p>
      <p class="hint">Chưa tải thì app vẫn dùng được, chỉ ước lượng bằng mô hình nhẹ (sai số lớn hơn nhiều).</p>
      <div class="mh-thanh" hidden><i></i></div><p class="hint" id="mhTin"></p></div>
      <div class="ft"><button class="btn" type="button" id="mhSau">Để sau</button><button class="btn pri" type="button" id="mhTai">Tải ngay</button></div>`;
    document.body.appendChild(dlg); dlg.showModal();
    const q = s => dlg.querySelector(s), dong = () => { dlg.close(); dlg.remove(); };
    q('#mhSau').addEventListener('click', dong); dlg.addEventListener('cancel', dong);
    q('#mhTai').addEventListener('click', () => taiMh(dlg).catch(e => { q('#mhTin').textContent = 'Không tải được: ' + (e.message || e); q('#mhTai').disabled = false; }));
    if (tt.dang_tai) taiMh(dlg, true);
  }
  async function taiMh(dlg, dangChay){
    const q = s => dlg.querySelector(s), nut = q('#mhTai'); nut.disabled = true; nut.textContent = 'Đang tải…'; q('#mhSau').textContent = 'Ẩn (tải tiếp ở nền)'; q('.mh-thanh').hidden = false;
    if (!dangChay) { const r = await fetch('/api/dqna/gsd/tai', {method: 'POST', headers: {'X-Ban-Gan-Nhan': '1'}}); if (!r.ok) throw new Error('máy chủ từ chối yêu cầu tải'); }
    for (;;) {
      await new Promise(r => setTimeout(r, 700));
      const t = await trangThaiMh(); if (!t) continue;
      q('.mh-thanh i').style.width = t.phan_tram + '%'; q('#mhTin').textContent = `Đã tải ${t.phan_tram}%`;
      if (t.co && !t.dang_tai) break;
      if (t.loi && !t.dang_tai) { q('#mhTin').textContent = t.loi; nut.disabled = false; nut.textContent = 'Thử lại'; return; }
    }
    GSD_LON = null;                                                              // lần ước lượng sau nạp mô hình vừa tải
    if (dlg.isConnected) { dlg.close(); dlg.remove(); }
    tb('Đã tải xong mô hình ước lượng GSD. Ảnh đã nhận trước đó: bấm "Ước lượng GSD mọi ảnh" để tính lại.', 'ok', 9000);
    veNutMh();
  }
  async function veNutMh(){                                                      // nút "Tải mô hình" trong Công cụ dữ liệu, chỉ hiện khi còn thiếu
    const tt = await trangThaiMh(), nut = document.getElementById('vdTaiMh'); if (!nut) return tt;
    nut.hidden = !(tt?.ho_tro && !tt.co && await mayChayDuocMh());
    return tt;
  }
  async function hoiTaiMh(){
    document.getElementById('vdTaiMh')?.addEventListener('click', async () => { const t = await trangThaiMh(); if (t) hopTaiMh(t); });
    const tt = await veNutMh();
    if (tt?.ho_tro && !tt.co && await mayChayDuocMh()) hopTaiMh(tt);
  }
  const hamming = (a, b) => { let x = BigInt('0x' + a.replace(/^v/, '')) ^ BigInt('0x' + b.replace(/^v/, '')), n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };
  /* Mã bất thường biết được trước khi có tọa độ: T01, T02, T06 */
  function maTruocToaDo(it){
    const q = it.r?.q, ma = [];
    if (q) { if (q.std < DQNA_NGUONG.tron_std) ma.push('T01'); else if (q.lap < DQNA_NGUONG.mo_lap) ma.push('T02'); }
    if (DQNA_NEN_MAT.has(it.ext)) ma.push('T06');
    return ma;
  }
  /* Mức tin cậy từ nguồn tọa độ; coGeoGoc: file đã có tọa độ thật, người nhận chỉ bổ sung hệ (EPSG) nên vẫn tính mức A */
  function datMuc(dong, nguon, coGeoGoc, rmse){
    const muc = nguon === 'nhap_tay' && coGeoGoc ? 'A' : DQNA_MUC[nguon] || '';
    dong.muc_toa_do = muc;
    dong.sai_so_m = nguon === 'georef' ? so(rmse, 2) : DQNA_SAI_SO[nguon] ?? '';
    dong.nguon_gsd = !muc ? '' : nguon === 'georef' ? 'georef' : muc === 'A' ? 'file' : 'nhap_tay';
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
    return new Promise(done => {
      const cu = (() => { try { return JSON.parse(store.get('dqna_lo') || '{}'); } catch { return {}; } })();
      const thieu = ds.filter(x => x.can_bo_sung), loi = ds.filter(x => x.r.loi || x.khong), trungL = ds.filter(x => x.trung), ok = ds.filter(x => !x.can_bo_sung && !x.r.loi && !x.khong && !x.trung);
      const dlg = document.createElement('dialog'); dlg.className = 'wide dqna-dlg';
      const canhBao = ds.filter(x => !x.trung && !x.khong && !x.r.loi).map(x => ({x, ma: [...maTruocToaDo(x).filter(m => m !== 'T06'), ...(x.giong ? ['T07'] : [])]})).filter(o => o.ma.length);
      const g = (k, d = '') => esc(cu[k] ?? d);
      const hang = thieu.map((x, i) => `<tr data-i="${i}"><td class="mono">${esc(x.ten)}<br><span class="muted">${x.r.w}×${x.r.h}${x.r.geo ? ' · có tọa độ, thiếu hệ (EPSG)' : ''}</span></td>
        <td><input data-k="a" size="11" value="${x.r.gps ? so(x.r.gps.lat, 7) : ''}" ${x.r.geo ? 'disabled' : ''}></td><td><input data-k="b" size="11" value="${x.r.gps ? so(x.r.gps.lon, 7) : ''}" ${x.r.geo ? 'disabled' : ''}></td>
        <td><input data-k="gsd" size="7" value="${x.r.geo ? '1' : ''}" ${x.r.geo ? 'disabled' : ''}></td><td><input data-k="epsg" size="7" placeholder="${x.r.geo ? 'bắt buộc' : 'tự chọn UTM'}"></td></tr>`).join('');
      dlg.innerHTML = `<div class="hd"><h2>Nhận ảnh vào AirLabel DQNA</h2></div><div class="bd">
        <p class="hint">${ds.length} mục: <b>${ok.length}</b> đủ metadata ${thieu.length ? `· <b>${thieu.length}</b> thiếu tọa độ/hệ (điền bên dưới)` : ''} ${loi.length ? `· <b>${loi.length}</b> không đọc được (chỉ ghi vào sổ)` : ''} ${trungL.length ? `· <b>${trungL.length}</b> trùng ảnh đã nhận (bỏ qua: ${esc(trungL.slice(0, 4).map(x => x.ten + ' = ' + x.trung).join('; '))}${trungL.length > 4 ? '…' : ''})` : ''}.
        Ảnh không phải GeoTIFF được chuyển sang .tif 8 bit RGB; GeoTIFF đủ tọa độ giữ nguyên file.</p>
        ${loi.length ? `<ul class="hint dqna-loi">${loi.map(x => `<li><span class="mono">${esc(x.ten)}</span>: ${esc(x.khong ? `định dạng ${x.khong} trình duyệt không giải mã được. Chuyển sang GeoTIFF bằng QGIS (Export → Save as) hoặc GDAL (gdal_translate) rồi nhận lại` : x.r.loi)}</li>`).join('')}</ul>` : ''}
        ${canhBao.length ? `<p class="hint"><b>Cảnh báo chất lượng</b> (vẫn nhận ảnh, chỉ ghi mã vào cột bat_thuong để người duyệt xem):</p><ul class="hint dqna-loi">${canhBao.map(o => `<li><span class="mono">${esc(o.x.ten)}</span>: ${o.ma.map(m => `${m} ${DQNA_MA_TEN[m]}${m === 'T07' ? ` (${esc(o.x.giong.voi)})` : ''}`).join('; ')}</li>`).join('')}</ul>` : ''}
        <div hidden aria-hidden="true">${/* Bản 1.2.3: bỏ 8 ô "Thông tin lô" khỏi hộp thoại; các ô giữ lại ở dạng ẩn (để trống) cho phần xử lý phía sau; mã ảnh luôn lấy theo tên file */''}
          <input id="dqNcc"><input id="dqNgay"><input id="dqCb"><input id="dqGp"><input id="dqLoai"><input id="dqNguoi" value="${esc(prefs.nv ?? '')}">
          <select id="dqNhay"><option value="">Không</option></select><p id="dqNguonTin"></p>
          <input type="checkbox" id="dqGiuTen" checked><input id="dqTienTo" value="DQNA"></div>
        ${thieu.length ? `<h3>Bổ sung tọa độ</h3>
        <div class="dqna-grid"><label>Cách nhập
          <select id="dqChe"><option value="tam">Tâm ảnh: vĩ độ, kinh độ + GSD (m/px)</option><option value="goc">Góc trên-trái: X, Y + GSD + EPSG</option></select></label>
          <label class="ly-chk"><input type="checkbox" id="dqBoQua"> <span>Bỏ qua: nhận ảnh chưa có tọa độ (định vị sau bằng nút Định vị ảnh)</span></label></div>
        <div class="dqna-sb"><label>Biết ảnh chụp sân bay nào? Tìm theo mã ICAO, IATA hoặc tên rồi chọn: tâm ảnh lấy theo sân bay (độ tin cậy thấp, mức D)<input id="dqSb" autocomplete="off" spellcheck="false" placeholder="ví dụ LFAB, HAN, Noi Bai"></label><ul class="vt-kq" id="dqSbKq"></ul><span class="hint" id="dqSbChon"></span></div>
        <div class="dqna-fill"><span class="hint">Điền cho tất cả ảnh còn trống:</span> <input id="fA" size="9" placeholder="vĩ độ / X"><input id="fB" size="9" placeholder="kinh độ / Y"><input id="fG" size="6" placeholder="GSD"><input id="fE" size="7" placeholder="EPSG"><button class="btn sm" type="button" id="fOk">Điền</button></div>
        <table class="dqna-bang"><thead><tr><th>Ảnh</th><th id="thA">Vĩ độ</th><th id="thB">Kinh độ</th><th>GSD (m/px)</th><th>EPSG</th></tr></thead><tbody>${hang}</tbody></table>
        <p class="hint">Kinh độ/vĩ độ lấy sẵn từ EXIF GPS nếu có. Nếu không nhập EPSG, app dùng múi UTM WGS84 theo kinh độ. GSD là độ phân giải mặt đất của ảnh (m/pixel).</p>` : ''}
        <p class="hint" id="dqLoi" style="color:var(--bad,#c0392b)"></p></div>
        <div class="ft"><button class="btn ghost" type="button" id="dqHuy">Hủy</button><button class="btn pri" type="button" id="dqOk">Nhận ảnh</button></div>`;
      document.body.appendChild(dlg); dlg.showModal();
      dlg.querySelectorAll('tr[data-i]').forEach(tr => { const x = thieu[+tr.dataset.i], im = document.createElement('img'); im.className = 'xt'; im.alt = 'Xem trước ' + x.ten; im.title = 'Bấm để xem lớn'; tr.children[0].prepend(im); ganXt(im, {khoa: 'nhan:' + x.ten + ':' + x.f.size + ':' + x.f.lastModified, lay: async () => x.f, ten: x.ten}); });
      const q = s => dlg.querySelector(s);
      const doiChe = () => { const c = q('#dqChe')?.value === 'goc'; if (q('#thA')) { q('#thA').textContent = c ? 'X góc trên-trái' : 'Vĩ độ'; q('#thB').textContent = c ? 'Y góc trên-trái' : 'Kinh độ'; } };
      q('#dqChe')?.addEventListener('change', doiChe);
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
      /* chọn sân bay: điền sẵn tâm ảnh (vĩ độ, kinh độ) vào ô "Điền cho tất cả"; dòng nào được điền từ sân bay thì ghi nhận nguồn san_bay */
      let sbChon = null;
      const sbIn = q('#dqSb'), sbKq = q('#dqSbKq');
      sbIn?.addEventListener('input', async () => {
        await napDiaLy();
        const ds = timSanBay(sbIn.value); sbKq._ds = ds;
        sbKq.innerHTML = ds.length ? ds.map((a, i) => `<li data-i="${i}" tabindex="0"><b>${esc(a[2])}</b>${a[3] ? ` <span class="mono">${esc(a[3])}</span>` : ''}<br><span class="muted">${esc([a[5], a[8], a[4]].filter(Boolean).join(', '))}</span></li>`).join('')
          : (sbIn.value.trim().length >= 2 ? `<li class="vt-khong">${diaLy ? 'Không thấy sân bay nào khớp' : 'Chưa nạp được bảng sân bay'}</li>` : '');
      });
      const chonSb = li => {
        const a = li && sbKq._ds?.[+li.dataset.i]; if (!a) return;
        sbChon = {ma: a[3] || a[2], lat: a[0], lon: a[1]};
        q('#fA').value = so(a[0], 6); q('#fB').value = so(a[1], 6); q('#dqChe').value = 'tam'; doiChe();
        sbIn.value = ''; sbKq.innerHTML = '';
        q('#dqSbChon').textContent = `Đã chọn ${a[2]}${a[3] ? ' (' + a[3] + ')' : ''}. Nhập GSD (m/px) ở ô GSD bên dưới rồi bấm "Điền".`;
        q('#fG').focus();
      };
      sbKq?.addEventListener('click', e => chonSb(e.target.closest('li[data-i]')));
      sbKq?.addEventListener('keydown', e => { if (e.key === 'Enter') chonSb(e.target.closest('li[data-i]')); });
      q('#fOk')?.addEventListener('click', () => dlg.querySelectorAll('tbody tr').forEach(tr => {
        [['a', '#fA'], ['b', '#fB'], ['gsd', '#fG'], ['epsg', '#fE']].forEach(([k, s]) => {
          const i = tr.querySelector(`[data-k="${k}"]`);
          if (i && !i.disabled && !i.value && q(s).value) { i.value = q(s).value; if (k === 'a' && sbChon && q('#fA').value === so(sbChon.lat, 6)) tr.dataset.sb = sbChon.ma; }
        });
      }));
      dlg.querySelector('tbody')?.addEventListener('input', e => { if (e.target.dataset.k === 'a' || e.target.dataset.k === 'b') delete e.target.closest('tr').dataset.sb; });   // sửa tay thì không còn là tọa độ sân bay
      const dong = v => { dlg.close(); dlg.remove(); done(v); };
      q('#dqHuy').addEventListener('click', () => dong(null));
      dlg.addEventListener('cancel', e => { e.preventDefault(); dong(null); });
      q('#dqOk').addEventListener('click', () => {
        const lo = {nha_cung_cap: q('#dqNcc').value.trim(), ngay_chup: q('#dqNgay').value.trim(), cam_bien: q('#dqCb').value.trim(), giay_phep: q('#dqGp').value.trim(),
          loai: q('#dqLoai').value.trim(), nguoi_nhan: q('#dqNguoi').value.trim(), nhay_cam: q('#dqNhay').value};
        if (lo.ngay_chup && !/^\d{4}(-\d\d(-\d\d)?)?$/.test(lo.ngay_chup)) { q('#dqLoi').textContent = 'Ngày chụp phải dạng YYYY, YYYY-MM hoặc YYYY-MM-DD.'; return; }
        if (lo.loai && !/^[123]$/.test(lo.loai)) { q('#dqLoi').textContent = 'Loại sân bay chỉ nhận 1, 2 hoặc 3.'; return; }
        const giu = q('#dqGiuTen').checked, tt = (q('#dqTienTo').value.trim() || 'DQNA').replace(/[^A-Za-z0-9_\-]+/g, '_');
        const boQua = !!q('#dqBoQua')?.checked, che = q('#dqChe')?.value || 'tam', nhap = [];
        if (thieu.length && !boQua) {
          for (const [i, tr] of [...dlg.querySelectorAll('tbody tr')].entries()) {
            const v = {che_do: che, sb: tr.dataset.sb || ''}; tr.querySelectorAll('input').forEach(inp => { v[inp.dataset.k] = inp.value.trim(); });
            if (thieu[i].r.geo) { if (!/^\d+$/.test(v.epsg || '') || !crsDef(+v.epsg)) { q('#dqLoi').textContent = `${thieu[i].ten}: nhập EPSG hợp lệ cho ảnh này.`; return; } nhap.push({epsg: +v.epsg}); continue; }
            try { geoNhapTay(v, thieu[i].r.w, thieu[i].r.h); } catch (err) { q('#dqLoi').textContent = `${thieu[i].ten}: ${err.message}`; return; }
            nhap.push(v);
          }
        }
        store.set('dqna_lo', JSON.stringify({...lo, nhay_cam: undefined, giu_ten: giu, tien_to: tt}));      // nhạy cảm không nhớ sang lô sau: mỗi lô phải chọn lại
        dong({lo, giu, tt, boQua, che, nhap, thieu: thieu.map(x => x.ten)});
      });
    });
  }

  /* ---------- chuyển sang GeoTIFF ---------- */
  async function chuyenSangTif(it, geo, id){
    const {w, h} = it.r;
    if (w * h > 150e6) throw new Error(`ảnh ${w}×${h} quá lớn để chuyển trong app (tối đa 150 triệu pixel); hãy chuyển bằng QGIS/GDAL`);
    let canvas;
    if (it.ext === 'tif' || it.ext === 'tiff') canvas = (await decodeImage(it.f, it.f.name, undefined, false, true)).canvas;
    else {
      const bm = await createImageBitmap(it.f);
      canvas = document.createElement('canvas'); canvas.width = bm.width; canvas.height = bm.height;
      const c = canvas.getContext('2d', {willReadFrequently: true}); c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.drawImage(bm, 0, 0); bm.close?.();
    }
    if (!canvas) throw new Error('không dựng được ảnh để chuyển');
    const data = canvasRGB(canvas); canvas.width = canvas.height = 1;
    return new File([writeGeoTiff({w, h, spp: 3, data, geo: geo || null})], id + '.tif', {type: 'image/tiff'});
  }

  /* ---------- luồng chính: gọi từ addFiles ---------- */
  /* ===== Ảnh thêm ở tab "Chuẩn bị dữ liệu" ở lại đó cho đến khi đủ thông tin (tọa độ, ngày chụp, cảm biến, nhà cung cấp, giấy phép) mới sang tab Gán nhãn =====
     Ảnh đang chờ: dòng sổ có _cho, file .tif nằm trong kho (IDB blob) nhưng chưa vào danh sách ảnh. BO_QUA: file đã qua nhận ảnh, nạp thẳng vào danh sách. */
  const BO_QUA = new WeakSet();
  async function nhan(all, tifs){
    if (all.length && all.every(f => BO_QUA.has(f))) return tifs;
    const tuTabData = CHE_DO === 'data'; let soCho = 0, choDau = '';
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
      /* T07: gần giống một ảnh đã có trong sổ hoặc ảnh trước đó trong lượt này (băm cảm nhận); ảnh đồng nhất (T01) có băm trùng nhau nên bỏ qua */
      const q = it.r?.q;
      if (q && !it.trung && q.std >= DQNA_NGUONG.tron_std) {
        let tot = null;
        const xet = (ph, ten) => { if (!ph || (ph[0] === 'v') !== (q.phash[0] === 'v')) return; const kc = hamming(q.phash, ph); if (kc <= DQNA_NGUONG.trung_gan && (!tot || kc < tot.kc)) tot = {voi: ten, kc}; };
        REG.rows.forEach(x => { if (+x.do_lech_chuan >= DQNA_NGUONG.tron_std && !(it.hash && x.sha256_goc === it.hash)) xet(x.phash, x.image_id); });
        ds.forEach(x => { if (!x.trung && x.r?.q && x.r.q.std >= DQNA_NGUONG.tron_std) xet(x.r.q.phash, x.ten); });
        if (tot) it.giong = tot;
      }
      ds.push(it);
    }
    busy(null);
    const kq = await hoiLo(ds);
    if (!kq) return null;
    const nhanLai = new Set(ds.filter(x => !x.trung && !x.khong && !x.r.loi && x.hash).map(x => x.hash));
    REG.rows = REG.rows.filter(r => !(r.sha256_goc && nhanLai.has(r.sha256_goc) && !conDung(r)));
    ds.filter(x => x.can_bo_sung).forEach((x, i) => { x.nhap = kq.nhap[i]; });
    const dungId = new Set([...images.keys(), ...REG.rows.map(r => r.image_id)]);
    const so_tt = REG.rows.reduce((m, r) => { const x = new RegExp('^' + kq.tt + '_(\\d+)$').exec(r.image_id); return x ? Math.max(m, +x[1]) : m; }, 0);
    let n = so_tt, ra = [], daBoSung = 0, loi = 0, trung = 0;
    for (let k = 0; k < ds.length; k++) {
      const it = ds[k], r = it.r; busy('Đang nhận ảnh', k / ds.length, it.ten); await tick();
      const dong = Object.fromEntries(DQNA_COT.map(c => [c, '']));
      Object.assign(dong, {ten_goc: it.ten, dinh_dang_goc: it.ext, kich_thuoc_goc_byte: it.f.size, nguoi_nhan: kq.lo.nguoi_nhan, ngay_nhan: new Date().toLocaleDateString('sv'),
        nha_cung_cap: kq.lo.nha_cung_cap, giay_phep: kq.lo.giay_phep, loai: kq.lo.loai, cam_bien: kq.lo.cam_bien || [r.exif?.hang, r.exif?.may].filter(Boolean).join(' '),
        ngay_chup: kq.lo.ngay_chup || r.exif?.ngay || '', nhay_cam: kq.lo.nhay_cam || ''});
      const hong = !!(it.khong || r.loi), hash = it.hash;
      if (!hong && (it.trung || (hash && hashDa.has(hash)))) { trung++; continue; }                // ảnh y hệt đã nhận: bỏ qua, không tốn số thứ tự mã ảnh
      /* ảnh không đọc được nhận lại lần nữa: dùng lại đúng dòng cũ (cùng tên và cỡ file) thay vì thêm dòng mới */
      const dongCu = hong ? REG.rows.find(x => x.trang_thai_metadata === 'khong_doc_duoc' && x.ten_goc === it.ten && +x.kich_thuoc_goc_byte === it.f.size) : null;
      let id = dongCu ? dongCu.image_id : kq.giu ? safeId(it.ten) : `${kq.tt}_${pad(++n)}`;
      if (hong) {
        dong.image_id = id; dong.trang_thai_metadata = 'khong_doc_duoc'; dong.chuyen_doi = 'khong_chuyen_duoc';
        dong.ghi_chu = it.khong ? `định dạng ${it.khong}: chuyển sang GeoTIFF bằng QGIS/GDAL rồi nhận lại` : r.loi; loi++;
        REG.rows = REG.rows.filter(x => !(x.image_id === id && x.trang_thai_metadata === 'khong_doc_duoc')); REG.rows.push(dong); continue;
      }
      let base = id, i = 2; while (dungId.has(id)) id = `${base}_${i++}`; dungId.add(id);
      const laTif = it.ext === 'tif' || it.ext === 'tiff';
      let geo = r.geo, nguon = r.nguon, tt = day(geo) ? (nguon === 'tif' ? 'day_du' : 'da_bo_sung') : 'thieu_toa_do', ghi = '';
      if (it.can_bo_sung && it.nhap && !kq.boQua) {
        try {
          geo = r.geo ? {...r.geo, epsg: it.nhap.epsg} : geoNhapTay(it.nhap, r.w, r.h);
          nguon = !r.geo && r.gps && String(it.nhap.a) === so(r.gps.lat, 7) ? 'exif_gps' : it.nhap.sb && !r.geo ? 'san_bay' : 'nhap_tay'; tt = 'da_bo_sung'; daBoSung++;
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
      const maSom = maTruocToaDo(it);                                 // T01, T02, T06, T07 (T03–T05 do dienGeo thêm khi biết tọa độ)
      if (r.q) Object.assign(dong, {do_lech_chuan: so(r.q.std, 1), do_net: so(r.q.lap, 1), phash: r.q.phash});
      if (r.gsdUoc) Object.assign(dong, {gsd_uoc_luong_m: so(r.gsdUoc.gsd, 2), gsd_uoc_mo_hinh: r.gsdUoc.mh});   // ước lượng của mô hình, chỉ tham khảo, không thay gsd_m
      if (r.q?.cua_so) dong.ghi_chu = (dong.ghi_chu ? dong.ghi_chu + '; ' : '') + `chỉ số chất lượng tính trên vùng giữa ảnh ${DQNA_NGUONG.cua_so}×${DQNA_NGUONG.cua_so} px (ảnh trên ${DQNA_NGUONG.tif_mp / 1e6} triệu pixel)`;
      if (it.giong) { maSom.push('T07'); dong.ghi_chu = (dong.ghi_chu ? dong.ghi_chu + '; ' : '') + `gần giống ảnh ${it.giong.voi} (khoảng cách băm ${it.giong.kc}/64)`; }
      dong.bat_thuong = maSom.join(';');
      await dienGeo(dong, geo, r.w, r.h);
      if (tt === 'thieu_toa_do') dong.muc_toa_do = 'E'; else datMuc(dong, nguon, !!r.geo);
      if (cd === 'chuyen_sang_tif') {                                // giữ file gốc (và file tọa độ đi kèm) để đối chiếu về sau; GeoTIFF giữ nguyên thì chính nó là bản gốc
        dong._goc = await luuGoc(id, it, side);
        if (!dong._goc.length) dong.ghi_chu = (dong.ghi_chu ? dong.ghi_chu + '; ' : '') + 'không lưu được file gốc vào kho';
      } else dong._goc = [];
      // tab Gán nhãn chỉ nhận thẳng ảnh TIF; ảnh định dạng khác (và mọi ảnh thêm ở tab Chuẩn bị dữ liệu) chưa đủ thông tin thì chờ ở tab Chuẩn bị dữ liệu
      if ((tuTabData || !laTif) && thieuCua(dong) && await IDB.put('blob', id, file)) { dong._cho = true; soCho++; choDau ||= id; }
      REG.rows = REG.rows.filter(x => x.image_id !== id); REG.rows.push(dong); if (hash) hashDa.set(hash, id);
      if (!dong._cho) ra.push(file);
    }
    busy(null);
    await luuSo(); if (CHE_DO === 'data') CHO_FIT = true; capNhatNut();
    const tom = [`${ra.length + soCho} ảnh được nhận`, soCho ? `${soCho} ảnh chờ bổ sung thông tin ở tab Chuẩn bị dữ liệu` : '', daBoSung ? `${daBoSung} đã bổ sung tọa độ` : '', trung ? `${trung} trùng` : '', loi ? `${loi} không đọc được` : ''].filter(Boolean).join(' · ');
    const daCo = ds.filter(x => x.trung).map(x => { const r = dongCua(x.trung); return `${x.ten} (${r?._cho ? 'đang chờ bổ sung' : 'đang ở tab Gán nhãn'}: ${x.trung})`; });
    if (!ra.length && !soCho && !loi && daCo.length) tb(`Không thêm ảnh nào: ${daCo.length} ảnh đã có sẵn. ${daCo.slice(0, 3).join('; ')}${daCo.length > 3 ? '…' : ''}`, 'warn', 9000);
    else tb(tom + '. Mở "Sổ nhận ảnh" để xuất CSV.', loi ? 'warn' : 'ok', 8000);
    if (soCho && !tuTabData) { WS_CHON = choDau; chonCheDo('data'); }             // đang ở tab Gán nhãn mà thêm ảnh chưa dùng được ở đó: chuyển sang tab Chuẩn bị dữ liệu
    const out = [...ra, ...passthrough]; out.dqnaXong = true;
    return out;
  }

  /* ---------- sổ nhận ảnh: xem, xuất CSV, lưu ra thư mục ---------- */
  const cell = v => { v = v == null ? '' : String(v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function dongHienTai(r){
    const img = images.get(r.image_id), out = {...r};
    out.thieu = thieuCua(out); out.hang_gsd = hangGsd(out.gsd_m)?.[0] || '';
    if (out._cho) out.trang_thai_gan = 'Chờ bổ sung thông tin';
    if (img) { out.trang_thai_gan = STATUS_NAME[statusShown(img)] || img.status; out.so_nhan = (img === cur ? feats.size : (img.feats || []).length); }
    return out;
  }
  const dongSach = r => Object.fromEntries(DQNA_COT.map(c => [c, c === 'hang_gsd' ? (hangGsd(r.gsd_m)?.[0] || '') : r[c] ?? '']));          // bỏ các trường nội bộ (bắt đầu bằng _)
  const csvTu = ds => '﻿' + [DQNA_COT.join(','), ...ds.map(r => DQNA_COT.map(c => cell(r[c])).join(','))].join('\r\n') + '\r\n';
  const csvText = () => csvTu(REG.rows.map(dongHienTai));
  /* Bản CSV để chia sẻ: bỏ ảnh đánh dấu nhạy cảm; ảnh tọa độ mức C (EXIF GPS = vị trí máy chụp, có thể lộ nơi người bay ở) bị xóa tọa độ */
  const lamCongKhai = r => r.muc_toa_do === 'C' ? {...r, tam_lat: '', tam_lon: '', goc_trai_tren_x: '', goc_trai_tren_y: ''} : r;
  const csvCongKhai = () => csvTu(REG.rows.filter(r => !r.nhay_cam).map(dongHienTai).map(lamCongKhai));
  /* Nguồn ảnh đã dùng (khớp bảng nguon_anh.csv) kèm số ảnh, để ghi nguồn khi công bố; nguồn chưa khớp được liệt kê riêng */
  async function csvNguonDaDung(){
    const ds = await napNguon(), dem = new Map(), la = new Map();
    REG.rows.forEach(r => { const n = nguonKhop(ds, r.nha_cung_cap), k = n ? n.ma : '(chưa khớp) ' + (r.nha_cung_cap || '(trống)'); dem.set(k, (dem.get(k) || 0) + 1); if (n) la.set(k, n); });
    const L = [['ma', 'ten', 'giay_phep', 'yeu_cau_ghi_nguon', 'cau_ghi_nguon', 'so_anh', 'han_che', 'da_xac_minh']];
    [...dem.entries()].sort((a, b) => b[1] - a[1]).forEach(([k, so_anh]) => { const n = la.get(k); L.push(n ? [n.ma, n.ten, n.giay_phep, n.yeu_cau_ghi_nguon, n.cau_ghi_nguon, so_anh, n.han_che, n.da_xac_minh] : [k, '', '', '', '', so_anh, 'chưa có trong bảng nguồn ảnh: bổ sung giấy phép', '']); });
    return '﻿' + L.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  async function xuatCsv(){ await offerFile('dqna_anh.csv', new Blob([csvText()], {type: 'text/csv;charset=utf-8'})); }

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
      datMuc(r, 'georef', false, geo.rmse_m);
      const n = geo.gcp?.length || 0, toiThieu = n <= (geo.kieu === 'affine' ? 3 : 2);
      r.ghi_chu = String(r.ghi_chu || '').split('; ').filter(x => x && !/^(tâm ảnh lấy theo sân bay|hệ tọa độ \(EPSG\) do người nhận nhập)/.test(x))     // ghi chú về nguồn tọa độ cũ không còn đúng
        .concat(`định vị tay ${n || '?'} điểm${toiThieu ? ' (đúng số điểm tối thiểu nên RMSE luôn bằng 0, chưa kiểm được sai số: thêm điểm ở các góc ảnh)' : ''}`).join('; ');
    } else delete r._truoc;
    tinhLechGsd(r);
    await luuSo();
  }

  /* ---------- lưu ra thư mục: mỗi ảnh một thư mục <mã ảnh>/ gồm goc/, image/, label/, meta/ ---------- */
  async function tifVoiGeo(img){                                                  // ảnh đã định vị tay: ghi lại GeoTIFF mang tọa độ mới
    const cv = await pixelsOf(img);
    const data = canvasRGB(await anhDayDu(cv.ts ? cv : {canvas: cv}));
    return new Blob([writeGeoTiff({w: img.w, h: img.h, spp: 3, data, geo: img.geo})], {type: 'image/tiff'});
  }
  async function luuThuMuc(){
    const goc = await chonThuMucDoc('readwrite'); if (!goc) return;
    busy('Đang lưu', 0, goc.name); await tick();
    try {
      let k = 0, n = 0, nGoc = 0, mat = 0, nHan = 0;
      for (const r0 of REG.rows) {
        k++; busy('Đang lưu', k / REG.rows.length, r0.image_id); await tick();
        if (!r0.tep_tif) continue;                                              // dòng không đọc được: chỉ có trong CSV
        const id = r0.image_id, img = images.get(id), base = (r0.nhay_cam ? 'han_che/' : '') + id + '/', r = dongHienTai(r0);
        let b = img?.blob || await IDB.get('blob', id); if (!b) { mat++; continue; }
        if (img?.geo?.src === 'georef') { try { b = await tifVoiGeo(img); } catch (e) { console.warn('Ghi lại GeoTIFF đã định vị lỗi, dùng file đã nhận:', e); } }
        await ghiTep(goc, base + 'image/' + id + '.tif', b);
        for (const g of r0._goc || []) { const gb = await IDB.get('blob', g.key); if (gb) { await ghiTep(goc, base + 'goc/' + g.ten, gb); nGoc++; } }
        { let d = goc; for (const x of (base + 'label').split('/')) d = await d.getDirectoryHandle(x, {create: true}); }
        const fs = img ? (img === cur ? [...feats.values()].map(serialize) : img.feats || []) : [];
        if (fs.length) {                                                         // nhãn hiện có, tọa độ pixel ảnh (x sang phải, y xuống dưới); gói nhãn đầy đủ xuất ở tab Xuất sau khi chốt
          const gj = {type: 'FeatureCollection', crs_ghi_chu: 'pixel', features: fs.map(f => ({type: 'Feature', geometry: f.geom,
            properties: {fid: f.fid, class_num: f.cls, class_code: f.cls === ZONE_CLS ? 'SanBay' : clsByNum(f.cls)?.code || '', xacminh: f.xacminh || '', note: f.note || '', src: f.src || ''}}))};
          await ghiTep(goc, base + `label/${id}_nhan_pixel.geojson`, JSON.stringify(gj));
        }
        await ghiTep(goc, base + `meta/${id}.json`, JSON.stringify({...dongSach(r), file_goc: (r0._goc || []).map(g => 'goc/' + g.ten), ghi_chu_goc: (r0._goc || []).length ? '' : 'file nhận vào đã là GeoTIFF nên được giữ nguyên: image/' + id + '.tif'}, null, 2));
        n++; if (r0.nhay_cam) nHan++;
      }
      await ghiTep(goc, 'dqna_anh.csv', new Blob([csvText()], {type: 'text/csv;charset=utf-8'}));
      await ghiTep(goc, 'dqna_anh_cong_khai.csv', new Blob([csvCongKhai()], {type: 'text/csv;charset=utf-8'}));
      await ghiTep(goc, 'nguon_anh_su_dung.csv', new Blob([await csvNguonDaDung()], {type: 'text/csv;charset=utf-8'}));
      busy(null); tb(`Đã lưu ${n} thư mục ảnh (${nGoc} file gốc) và dqna_anh.csv vào ${goc.name}.${nHan ? ` ${nHan} ảnh nhạy cảm nằm trong han_che/ và không có trong dqna_anh_cong_khai.csv.` : ''}${mat ? ` ${mat} ảnh không còn trong kho nên bỏ qua.` : ''}`, mat ? 'warn' : 'ok', 9000);
    } catch (e) { busy(null); tb('Không lưu được: ' + (e.message || e), 'bad', 8000); }
  }
  function moSo(inline){                                                     // inline: vẽ thẳng vào tab Chuẩn bị dữ liệu thay vì mở hộp thoại
    const dlg = inline || document.createElement('dialog'); if (!inline) dlg.className = 'wide dqna-dlg';
    const dem = t => REG.rows.filter(r => r.trang_thai_metadata === t).length, demMuc = m => REG.rows.filter(r => r.muc_toa_do === m).length;
    const coMa = (r, m) => String(r.bat_thuong || '').split(';').includes(m), demMa = m => REG.rows.filter(r => coMa(r, m)).length;
    dlg.innerHTML = `${inline ? '' : '<div class="hd"><h2>Sổ nhận ảnh (CSV)</h2></div>'}<div class="bd">
      <div class="hint so-the" aria-label="Tóm tắt sổ nhận ảnh">
        <div class="so-nhom"><h4>Tình trạng metadata</h4><div class="so-hang">
          <div class="so-the-o to" title="Tổng số dòng trong sổ"><b>${REG.rows.length}</b><span>Ảnh trong sổ</span></div>
          <div class="so-the-o ok${dem('day_du') ? '' : ' zero'}" title="GeoTIFF đã đủ tọa độ, giữ nguyên file"><b>${dem('day_du')}</b><span>Đủ metadata</span></div>
          <div class="so-the-o acc${dem('da_bo_sung') ? '' : ' zero'}" title="Thiếu tọa độ nhưng đã bổ sung từ file kèm, EXIF GPS hoặc nhập tay"><b>${dem('da_bo_sung')}</b><span>Đã bổ sung</span></div>
          <div class="so-the-o warn${dem('thieu_toa_do') ? '' : ' zero'}" title="Chưa có tọa độ"><b>${dem('thieu_toa_do')}</b><span>Thiếu tọa độ</span></div>
          <div class="so-the-o bad${dem('khong_doc_duoc') ? '' : ' zero'}" title="Định dạng app chưa mở được, chỉ ghi vào sổ"><b>${dem('khong_doc_duoc')}</b><span>Không đọc được</span></div>
          <div class="so-the-o nhay${REG.rows.some(r => r.nhay_cam) ? '' : ' zero'}" title="Ảnh được đánh dấu khu vực nhạy cảm"><b>${REG.rows.filter(r => r.nhay_cam).length}</b><span>Nhạy cảm</span></div>
        </div></div>
        <div class="so-nhom"><h4>Mức tin cậy tọa độ</h4><div class="so-hang">${[['A', 'có sẵn trong file'], ['B', 'định vị tay, có RMSE'], ['C', 'EXIF GPS'], ['D', 'nhập tay hoặc theo sân bay'], ['E', 'chưa có tọa độ']].map(([m, t]) => `<div class="so-the-o muc${demMuc(m) ? '' : ' zero'}" title="${m}: ${t}"><i>${m}</i><b>${demMuc(m)}</b></div>`).join('')}</div></div>
        <div class="so-nhom"><h4>Bất thường khi nhận ảnh</h4><div class="so-hang">${Object.keys(DQNA_MA_TEN).map(m => `<div class="so-the-o ma${demMa(m) ? ' co' : ' zero'}" title="${m}: ${esc(DQNA_MA_TEN[m] || '')}"><i>${m}</i><b>${demMa(m)}</b></div>`).join('')}</div></div>
        <details class="so-giai"><summary>Giải thích mức tọa độ, mã bất thường và form CSV</summary>
          <p><b>Mức:</b> A có sẵn trong file · B định vị tay có RMSE · C EXIF GPS · D nhập tay hoặc theo sân bay · E chưa có tọa độ.</p>
          <p><b>Bất thường:</b> T01 trống · T02 mờ · T03 GSD ≥ 1 m · T04 xa sân bay · T05 tọa độ giả · T06 nén mất dữ liệu · T07 gần giống ảnh đã nhận · T08 tên sân bay gợi ý quân sự.</p>
          <p><b>Form CSV:</b> ${DQNA_COT.length} cột (9 cột đầu trùng anh_gsd_duoi_1m.csv). Cột trạng thái gán, số nhãn và thiếu lấy theo lúc xuất.</p></details>
      </div>
      <label class="ly-chk" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="soChiLoi"> <span>Chỉ hiện ảnh có bất thường (không tính T06)</span></label>
      <div class="dqna-bang-cuon"><table class="dqna-bang"><thead><tr><th>Mã ảnh</th><th>Tên gốc</th><th>Trạng thái metadata</th><th>Mức</th><th>Sai số (m)</th><th>GSD</th><th>Hạng GSD</th><th>GSD ước lượng</th><th>EPSG</th><th>ICAO</th><th>Bất thường</th><th>Nhạy cảm</th></tr></thead><tbody id="soThan"></tbody></table></div>
      <p class="hint" id="soGhiChu"></p></div>
      ${inline ? '' : `      <div class="ft" style="flex-wrap:wrap"><button class="btn" type="button" id="soDir" title="Mỗi ảnh một thư mục: goc/, image/, label/, meta/; kèm dqna_anh.csv">Lưu thư mục từng ảnh + CSV…</button><button class="btn pri" type="button" id="soCsv">Xuất CSV</button><button class="btn" type="button" id="soDong">Đóng</button></div>`}`;
    if (!inline) { document.body.appendChild(dlg); dlg.showModal(); }
    const dong = () => { dlg.close(); dlg.remove(); };
    const veBang = () => {                                                      // bảng 200 dòng gần nhất, có thể lọc ảnh bất thường
      const loc = dlg.querySelector('#soChiLoi').checked;
      const ds = REG.rows.filter(r => !loc || String(r.bat_thuong || '').split(';').some(m => m && m !== 'T06'));
      dlg.querySelector('#soThan').innerHTML = ds.slice(-200).reverse().map(r => `<tr><td class="mono"><span class="xt-o">${r.tep_tif ? theXt(r.image_id) : ''}${esc(r.image_id)}</span></td><td>${esc(r.ten_goc)}</td><td>${esc(r.trang_thai_metadata)}</td><td>${esc(r.muc_toa_do)}</td><td>${esc(r.sai_so_m)}</td><td>${esc(r.gsd_m)}</td><td>${esc(hangGsd(r.gsd_m)?.[1] || '')}</td><td title="${esc(GSD_MH_TEN[r.gsd_uoc_mo_hinh] || GSD_MH_TEN.nhe)}">${esc(r.gsd_uoc_luong_m)}${r.gsd_uoc_mo_hinh === 'lai' ? ' <span class="muted">(lớn)</span>' : ''}</td><td>${esc(r.epsg)}</td><td>${esc(r.ma_icao)}</td><td title="${esc(String(r.bat_thuong || '').split(';').filter(Boolean).map(m => m + ' ' + (DQNA_MA_TEN[m] || '')).join('; '))}">${esc(r.bat_thuong)}</td>
        <td><select class="soNhay" data-id="${esc(r.image_id)}" aria-label="Nhạy cảm của ${esc(r.image_id)}"><option value="">—</option><option value="quan_su"${r.nhay_cam === 'quan_su' ? ' selected' : ''}>Quân sự</option><option value="han_che"${r.nhay_cam === 'han_che' ? ' selected' : ''}>Hạn chế</option></select></td></tr>`).join('')
        || `<tr><td colspan="12" class="hint">${REG.rows.length ? 'Không có ảnh nào khớp bộ lọc.' : 'Chưa nhận ảnh nào.'}</td></tr>`;
      napXt(dlg.querySelector('#soThan'));
      dlg.querySelector('#soGhiChu').textContent = ds.length > 200 ? 'Hiện 200 dòng gần nhất; CSV xuất ra có đủ tất cả.' : '';
    };
    dlg.querySelector('#soChiLoi').addEventListener('change', veBang); veBang();
    dlg.querySelector('#soThan').addEventListener('change', async e => {         // người duyệt đánh dấu hoặc bỏ đánh dấu khu vực nhạy cảm cho từng ảnh
      const sl = e.target.closest('.soNhay'); if (!sl) return;
      const r = dongCua(sl.dataset.id); if (!r) return;
      r.nhay_cam = sl.value; await luuSo();
      tb(sl.value ? `Đã đánh dấu ${r.image_id} là nhạy cảm (${sl.value === 'quan_su' ? 'quân sự' : 'hạn chế'}): khi lưu ra thư mục, ảnh vào han_che/ và không có trong dqna_anh_cong_khai.csv.` : `Đã bỏ đánh dấu nhạy cảm của ${r.image_id}.`, sl.value ? 'warn' : 'ok', 6000);
    });
    if (!inline) {
      dlg.querySelector('#soDong').addEventListener('click', dong); dlg.addEventListener('cancel', dong);
      dlg.querySelector('#soCsv').addEventListener('click', () => xuatCsv().catch(e => tb('Không xuất được CSV: ' + (e.message || e), 'bad', 7000)));
      dlg.querySelector('#soDir').addEventListener('click', async () => { dong(); await luuThuMuc(); });
    }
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
  const laAB = r => r.muc_toa_do === 'A' || r.muc_toa_do === 'B';
  const maCua = (r, m) => String(r.bat_thuong || '').split(';').includes(m);
  const batThuong = r => String(r.bat_thuong || '').split(';').some(m => m && m !== 'T06');
  const nhanCua = img => img === cur ? [...feats.values()].map(serialize) : img.feats || [];
  function tinhThongKe(chiAB){
    const tat = REG.rows, ok = tat.filter(r => r.trang_thai_metadata !== 'khong_doc_duoc'), kg = chiAB ? ok.filter(laAB) : ok.filter(r => r.muc_toa_do);
    const T = {chiAB: !!chiAB};
    T.tong = [['Ảnh trong sổ', tat.length], ['Đọc được', ok.length], ['Không đọc được', tat.length - ok.length], ['Có bất thường (không tính T06)', ok.filter(batThuong).length], ['Đánh dấu nhạy cảm', ok.filter(r => r.nhay_cam).length]];
    T.muc = ['A', 'B', 'C', 'D', 'E'].map(m => [m, ok.filter(r => r.muc_toa_do === m).length]);
    T.bat_thuong = Object.keys(DQNA_MA_TEN).map(m => [`${m} ${DQNA_MA_TEN[m]}`, ok.filter(r => maCua(r, m)).length]);
    T.gsd = DQNA_HANG_GSD.map(h => [`${h[1]} (${h[3]})`, ok.filter(r => hangGsd(r.gsd_m)?.[0] === h[0]).length]);
    const nam = new Map(); ok.forEach(r => { const k = /^\d{4}/.test(r.ngay_chup) ? r.ngay_chup.slice(0, 4) : 'chưa rõ'; nam.set(k, (nam.get(k) || 0) + 1); });
    T.nam = [...nam.entries()].sort((a, b) => a[0] === 'chưa rõ' ? 1 : b[0] === 'chưa rõ' ? -1 : a[0].localeCompare(b[0]));
    T.mp = MP_BIN.map(([a, b, t]) => [t, ok.filter(r => { const mp = +r.x_px * +r.y_px / 1e6; return mp >= a && mp < b; }).length]);
    const ng = new Map(); ok.forEach(r => { const k = r.nha_cung_cap || '(chưa ghi)'; (ng.get(k) || ng.set(k, []).get(k)).push(r); });
    T.nguon = [...ng.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, ds]) => ({ten: k, n: ds.length, bat_thuong: ds.filter(batThuong).length, ab: ds.filter(laAB).length, gsd: trungVi(ds.map(r => +r.gsd_m).filter(v => v > 0)), nhay_cam: ds.filter(r => r.nhay_cam).length}));
    T.diem = ok.filter(r => r.tam_lat !== '' && r.tam_lon !== '' && !maCua(r, 'T05') && (!chiAB || laAB(r))).map(r => ({id: r.image_id, lat: +r.tam_lat, lon: +r.tam_lon, muc: r.muc_toa_do}));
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
    pts.forEach(p => { g.beginPath(); g.arc(X(p.lon), Y(p.lat), 3.5, 0, 7); g.fillStyle = MAU[p.muc] || '#fff'; g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1; g.strokeStyle = '#0b0f14'; g.lineWidth = 0.8; g.stroke(); });
  }
  function csvThongKe(T, khop){
    const L = [['nhom', 'muc', 'gia_tri', 'ghi_chu']], them = (nhom, ds, gc = '') => ds.forEach(([k, v]) => L.push([nhom, k, v, gc]));
    them('tong_quan', T.tong); them('muc_toa_do', T.muc); them('bat_thuong', T.bat_thuong); them('hang_gsd', T.gsd, 'mọi ảnh đọc được có GSD'); them('nam_chup', T.nam); them('kich_thuoc', T.mp);
    T.nguon.forEach(n => { L.push(['nguon_so_anh', n.ten, n.n, '']); L.push(['nguon_bat_thuong', n.ten, n.bat_thuong, '']); L.push(['nguon_toa_do_AB', n.ten, n.ab, '']); L.push(['nguon_gsd_trung_vi_m', n.ten, n.gsd == null ? '' : +n.gsd.toFixed(4), '']); L.push(['nguon_nhay_cam', n.ten, n.nhay_cam, '']); });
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
      <label class="ly-chk" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="tkAB" ${T.chiAB ? 'checked' : ''}> <span>Thống kê không gian (GSD, bản đồ) chỉ lấy ảnh có tọa độ mức A–B (đáng tin cậy)</span></label>
      <div class="tk-luoi">
        <section><h3>Tổng quan</h3>${barHTML(T.tong)}</section>
        <section><h3>Mức tin cậy tọa độ</h3>${barHTML(T.muc)}<p class="hint">A có sẵn trong file · B định vị tay · C EXIF GPS · D nhập tay/theo sân bay · E chưa có tọa độ.</p></section>
        <section><h3>Bất thường khi nhận ảnh</h3>${barHTML(T.bat_thuong)}</section>
        <section><h3>Hạng GSD</h3>${barHTML(T.gsd)}<p class="hint">Siêu nét 0,2–1 m · nét 1–1,5 m · trung bình 1,5–2,5 m · out nét từ 2,5 m (cận dưới tính vào hạng). Chuẩn bộ ảnh: dưới 1 m. Đếm mọi ảnh đọc được có GSD, không phụ thuộc mức tọa độ.</p></section>
        <section><h3>Năm chụp</h3>${barHTML(T.nam)}</section>
        <section><h3>Kích thước ảnh</h3>${barHTML(T.mp)}</section>
        <section class="tk-rong"><h3>Theo nguồn ảnh</h3><table class="dqna-bang"><thead><tr><th>Nguồn</th><th>Số ảnh</th><th>Có bất thường</th><th>Tọa độ A–B</th><th>GSD trung vị (m)</th><th>Nhạy cảm</th></tr></thead><tbody>${
          T.nguon.map(n => `<tr><td>${esc(n.ten)}</td><td>${n.n}</td><td>${n.bat_thuong} (${nf0.format(n.bat_thuong / n.n * 100)}%)</td><td>${n.ab} (${nf0.format(n.ab / n.n * 100)}%)</td><td>${n.gsd == null ? '—' : soVN(n.gsd, 3)}</td><td>${n.nhay_cam}</td></tr>`).join('') || '<tr><td colspan="6" class="hint">Chưa có ảnh.</td></tr>'}</tbody></table></section>
        <section class="tk-rong"><h3>Vị trí ảnh (${T.diem.length} ảnh)</h3><canvas id="tkBanDo" width="900" height="380" style="width:100%;border-radius:8px"></canvas><p class="hint">Chấm: <b style="color:#34d399">A</b> <b style="color:#22d3ee">B</b> <b style="color:#fbbf24">C</b> <b style="color:#fb923c">D</b>. Ảnh tọa độ giả (T05) và ảnh chưa có tọa độ không có trên bản đồ.</p></section>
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
      dlg.querySelector('#tkAB').addEventListener('change', e => { T = tinhThongKe(e.target.checked); ve(); });
      dlg.querySelector('#tkKhop')?.addEventListener('click', async () => { try { khop = await tinhKhopAI(); } catch (err) { busy(null); tb('Không tính được độ khớp: ' + (err.message || err), 'bad', 7000); return; } ve(); });
    };
    T = tinhThongKe(true);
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
    const b = document.createElement('button'); b.className = 'btn ghost'; b.type = 'button'; b.id = 'btnDqnaSo'; b.title = 'Danh sách ảnh đã nhận kèm metadata; xuất CSV';
    b.textContent = 'Sổ nhận ảnh'; b.style.gridColumn = '1 / -1'; b.addEventListener('click', async () => { await napSo(); moSo(); });
    const t = document.createElement('button'); t.className = 'btn ghost'; t.type = 'button'; t.id = 'btnDqnaTk'; t.title = 'Thống kê bộ dữ liệu: mức tọa độ, bất thường, GSD, nguồn, bản đồ, nhãn, tiến độ';
    t.textContent = 'Thống kê bộ dữ liệu'; t.style.gridColumn = '1 / -1'; t.addEventListener('click', () => moThongKe().catch(e => tb('Không mở được thống kê: ' + (e.message || e), 'bad', 7000)));
    dir.parentElement.insertAdjacentElement('afterend', b); b.insertAdjacentElement('afterend', t);
    const gb = document.getElementById('btnGeoref');                             // tab Thông tin: cạnh nút Định vị ảnh
    if (gb && !document.getElementById('btnDqnaGsd')) {
      const d = document.createElement('button'); d.className = 'btn'; d.type = 'button'; d.id = 'btnDqnaGsd'; d.textContent = 'Đo GSD (đường băng)';
      d.title = 'Kiểm tra chéo GSD của ảnh bằng chiều dài thật của một đường băng'; d.addEventListener('click', () => moDoGsd().catch(e => tb('Không mở được công cụ đo: ' + (e.message || e), 'bad', 7000)));
      gb.insertAdjacentElement('afterend', d);
    }
    napSo().then(capNhatNut);
  }
  /* ===== Hồ sơ dữ liệu của ảnh đang mở (tab Thông tin, bên phải): thông tin ĐÃ CÓ và thông tin CHƯA CÓ ===== */
  const NGUON_MD = {tif: 'có sẵn trong file', world_file: 'file .tfw/.wld đi kèm', aux_xml: 'file .aux.xml đi kèm', prj: 'file .prj đi kèm', georef: 'định vị tay', exif_gps: 'EXIF GPS', san_bay: 'tâm ảnh theo sân bay', nhap_tay: 'nhập tay'};
  const NHAP_THIEU = [['ngay_chup', 'Ngày chụp', 'YYYY-MM-DD'], ['cam_bien', 'Cảm biến / máy chụp', 'vd: DJI FC7503'], ['nha_cung_cap', 'Nhà cung cấp / nguồn', 'vd: IGN, NAIP, tự chụp']];
  function thongTinAnh(id){
    const r = dongCua(id); if (!r) return '';
    const co = [], v = k => String(r[k] ?? '').trim();
    const dong = (k, val) => co.push(`<dt>${k}</dt><dd>${val}</dd>`);
    if (v('dinh_dang_goc')) dong('Định dạng gốc', `<span class="mono">${esc(v('dinh_dang_goc'))}</span>${r.chuyen_doi === 'chuyen_sang_tif' ? ' → đã chuyển .tif' : r.chuyen_doi === 'giu_nguyen' ? ' · giữ nguyên' : r.chuyen_doi === 'khong_chuyen_duoc' ? ' · <span class="chip bad">không đọc được</span>' : ''}`);
    if (v('bands')) dong('Màu', `${esc(v('bands'))} kênh${v('bit') ? ' · ' + esc(v('bit')) + ' bit' : ''}`);
    if (v('muc_toa_do')) dong('Tọa độ', [`<b>mức ${esc(v('muc_toa_do'))}</b>`, NGUON_MD[v('nguon_metadata')] || v('nguon_metadata') ? esc(NGUON_MD[v('nguon_metadata')] || v('nguon_metadata')) : '', v('sai_so_m') ? `±${esc(v('sai_so_m'))} m` : ''].filter(Boolean).join(' · '));
    if (v('gsd_m')) dong('GSD', `<span class="mono">${esc(v('gsd_m'))}</span> m/pixel${hangGsd(v('gsd_m')) ? ` · <b>${hangGsd(v('gsd_m'))[1]}</b>` : ''}${v('nguon_gsd') ? ` <span class="muted">(${v('nguon_gsd') === 'file' ? 'theo file' : v('nguon_gsd') === 'nhap_tay' ? 'nhập tay' : esc(v('nguon_gsd'))})</span>` : ''}`);
    if (v('epsg')) dong('Hệ tọa độ', `EPSG:${esc(v('epsg'))}`);
    if (v('ma_icao') || v('ten_san_bay')) dong('Sân bay gần nhất', `<b>${esc(v('ma_icao'))}</b> ${esc(v('ten_san_bay'))}${v('khoang_cach_san_bay_km') ? ` · ${esc(v('khoang_cach_san_bay_km'))} km` : ''}`);
    if (v('quoc_gia')) dong('Quốc gia', esc(v('quoc_gia')));
    NHAP_THIEU.forEach(([k, ten]) => { if (v(k)) dong(ten, esc(v(k))); });
    if (v('do_lech_chuan') || v('do_net')) dong('Chất lượng', `độ lệch chuẩn ${esc(v('do_lech_chuan') || '—')} · độ nét ${esc(v('do_net') || '—')}`);
    if (v('ngay_nhan')) dong('Nhận ngày', `${esc(v('ngay_nhan'))}${v('nguoi_nhan') ? ' · ' + esc(v('nguoi_nhan')) : ''}`);
    const ma = v('bat_thuong').split(';').filter(Boolean);
    return `<section class="ho-so" data-id="${esc(id)}"><h4>Thông tin ảnh</h4>
      <div class="hs-nhom"><h5>Sẵn có <span class="hs-dem">${co.length}</span></h5>${co.length ? `<dl class="kv hs-kv">${co.join('')}</dl>` : '<p class="hint">Chưa đọc được thông tin nào.</p>'}</div>
      ${ma.length ? `<div class="hs-nhom"><h5>Cảnh báo khi nhận ảnh</h5><div class="hs-ma">${ma.map(m => `<span class="chip warn" title="${esc(DQNA_MA_TEN[m] || '')}">${m} ${esc(DQNA_MA_TEN[m] || '')}</span>`).join('')}</div></div>` : ''}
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
    document.addEventListener('click', e => { const b = e.target.closest?.('.hs-uoc'); if (b) uocLaiVaBao([b.closest('.ho-so').dataset.id]).catch(err => tb('Không ước lượng được: ' + (err.message || err), 'bad', 7000)); });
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
    if (/\.tiff?$/i.test(ten)) nguon = (await decodeImage(blob, ten, undefined, false, true)).canvas;
    else nguon = await createImageBitmap(blob);
    const s = Math.min(1, max / Math.max(nguon.width, nguon.height)), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(nguon.width * s)); cv.height = Math.max(1, Math.round(nguon.height * s));
    const c = cv.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(nguon, 0, 0, cv.width, cv.height);
    nguon.close?.(); if (nguon.getContext) nguon.width = nguon.height = 1;
    return cv.toDataURL('image/jpeg', 0.85);
  }
  function xemTruoc(khoa, layBlob, ten, max){
    const k = khoa + '|' + max;
    if (!XT_CACHE.has(k)) XT_CACHE.set(k, XT_HANG = XT_HANG.then(async () => { const b = await layBlob(); return b ? dungXt(b, ten, max) : ''; }).catch(e => { console.warn('Không dựng được ảnh xem trước', ten, e); return ''; }));
    return XT_CACHE.get(k);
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
    const u = await xemTruoc(n.khoa, n.lay, n.ten, 1600);
    if (u) { dlg.querySelector('img').src = u; dlg.querySelector('p').remove(); } else dlg.querySelector('p').textContent = 'Không xem trước được ảnh này.';
  }
  document.addEventListener('click', e => { const i = e.target.closest?.('img.xt'); if (i && i._nguon && !i.closest('#vdCho')) { e.preventDefault(); xemLon(i._nguon); } });
  /* ---------- danh sách ảnh đang chờ + hộp bổ sung thông tin ---------- */
  const TEN_THIEU = {toa_do: 'tọa độ', ngay_chup: 'ngày chụp', cam_bien: 'cảm biến', nha_cung_cap: 'nhà cung cấp'};
  const dsCho = () => REG.rows.filter(r => r._cho);
  /* Không gian làm việc của tab Chuẩn bị dữ liệu: ảnh lớn bên trái (lăn để phóng, kéo để dời, bấm đúp để vừa khung), bên phải là danh sách ảnh, ô bổ sung thông tin và công cụ */
  let WS_CHON = '', WS_ANH = '';
  const Z = {k: 1, x: 0, y: 0};
  const dsWs = () => [...dsCho(), ...REG.rows.filter(r => !r._cho && r.tep_tif && images.has(r.image_id)).reverse(), ...REG.rows.filter(r => !r.tep_tif)];
  function apZ(){ const i = document.getElementById('wsImg'); if (i) i.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.k})`; const t = document.getElementById('wsPt'); if (t) t.textContent = Math.round(Z.k * 100) + '%'; }
  /* ---------- bỏ ảnh: xóa luôn metadata (dòng sổ), file gốc đi kèm và ảnh xem trước; hoàn tác xóa thì khôi phục dòng sổ ---------- */
  async function boDong(ids){
    await napSo();
    const bo = REG.rows.filter(r => ids.includes(r.image_id)); if (!bo.length) return [];
    REG.rows = REG.rows.filter(r => !bo.includes(r)); await luuSo();
    for (const k of [...XT_CACHE.keys()]) if (ids.some(id => k.startsWith(id + '|'))) XT_CACHE.delete(k);
    return bo;
  }
  async function khoiPhucDong(ds){
    if (!ds?.length) return;
    ds.forEach(r => { if (!dongCua(r.image_id)) REG.rows.push(r); }); await luuSo(); capNhatNut();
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
    const dem = t => REG.rows.filter(r => r.trang_thai_metadata === t).length;
    g.innerHTML = [['to', 'Ảnh trong sổ', REG.rows.length], ['ok', 'Đủ metadata', dem('day_du')], ['acc', 'Đã bổ sung', dem('da_bo_sung')], ['warn', 'Thiếu tọa độ', dem('thieu_toa_do')], ['bad', 'Không đọc được', dem('khong_doc_duoc')], ['nhay', 'Nhạy cảm', REG.rows.filter(r => r.nhay_cam).length]]
      .map(([c, t, n]) => `<span class="meta-o ${c}${n ? '' : ' zero'}"><b>${n}</b>${t}</span>`).join('');
  }
  function veCho(){
    const g = document.getElementById('vdCho'), ws = document.getElementById('vdWs'); if (!g || !ws) return;
    const ds = dsWs(), co = ds.length > 0; ws.classList.toggle('co-anh', co); capNhatMeta();
    if (!co) {
      g.innerHTML = '<div class="cho-dau"><h3>Ảnh đã thêm <span class="hs-dem">0</span></h3><p class="hint">Chưa có ảnh nào.</p></div>';
      document.getElementById('wsForm').innerHTML = ''; document.getElementById('wsImg').removeAttribute('src'); document.getElementById('wsTen').textContent = ''; WS_CHON = WS_ANH = ''; return;
    }
    if (!ds.some(r => r.image_id === WS_CHON)) WS_CHON = ds[0].image_id;
    const n = dsCho().length;
    g.innerHTML = `<div class="cho-dau"><h3>Ảnh đã thêm <span class="hs-dem">${ds.length}</span></h3><p class="hint">${n ? `${n} ảnh chờ bổ sung. Đủ thông tin thì tự chuyển sang tab Gán nhãn.` : 'Mọi ảnh đã đủ thông tin.'}</p></div>
      <ul>${ds.map(r => { const t = r._cho ? thieuCua(r).split(';').filter(Boolean) : []; return `<li data-id="${esc(r.image_id)}" tabindex="0" class="${r.image_id === WS_CHON ? 'chon' : ''}">${r.tep_tif ? theXt(r.image_id) : '<span class="xt-khong"></span>'}<span class="mono">${esc(r.image_id)}</span><button class="ws-xoa" type="button" title="Bỏ ảnh này (xóa luôn thông tin)" aria-label="Bỏ ảnh ${esc(r.image_id)}">✕</button>${!r.tep_tif ? '<span class="chip bad">không đọc được</span>' : r._cho ? `<span class="chip warn" title="Còn thiếu: ${t.map(x => TEN_THIEU[x] || x).join(', ')}">thiếu ${t.length}</span>` : '<span class="chip ok">đã sang Gán nhãn</span>'}</li>`; }).join('')}</ul>`;
    napXt(g); veAnh(); veForm();
  }
  function chonWs(id){ document.getElementById('vdWs').classList.remove('xem-so'); WS_CHON = id; document.querySelectorAll('#vdCho li').forEach(li => li.classList.toggle('chon', li.dataset.id === id)); veAnh(); veForm(); }
  async function veAnh(){
    const id = WS_CHON, ten = document.getElementById('wsTen'), img = document.getElementById('wsImg'), r = dongCua(id); if (!img || !r) return;
    ten.textContent = `${id} · ${r.x_px}×${r.y_px} px`;
    if (WS_ANH === id && img.getAttribute('src')) return;
    WS_ANH = id; Object.assign(Z, {k: 1, x: 0, y: 0}); apZ(); img.removeAttribute('src'); document.getElementById('wsCho').textContent = 'Đang dựng ảnh…';
    const u = await xemTruoc(id, blobCua(id), id + '.tif', 2400);
    if (WS_CHON !== id) return;
    if (u) { img.src = u; document.getElementById('wsCho').textContent = ''; } else { document.getElementById('wsCho').textContent = 'Không xem trước được ảnh này.'; WS_ANH = ''; }
  }
  function khoiTaoWs(){
    const khung = document.getElementById('wsKhung'); if (!khung) return;
    const phong = (he, cx, cy) => { const r = khung.getBoundingClientRect(), k = Math.max(1, Math.min(12, Z.k * he)), px = (cx ?? r.left + r.width / 2) - r.left - r.width / 2, py = (cy ?? r.top + r.height / 2) - r.top - r.height / 2;
      Z.x = px - (px - Z.x) * k / Z.k; Z.y = py - (py - Z.y) * k / Z.k; Z.k = k; if (k === 1) Z.x = Z.y = 0; apZ(); };
    khung.addEventListener('wheel', e => { e.preventDefault(); phong(e.deltaY < 0 ? 1.25 : 0.8, e.clientX, e.clientY); }, {passive: false});
    let p = null;
    khung.addEventListener('pointerdown', e => { p = [e.clientX - Z.x, e.clientY - Z.y]; khung.setPointerCapture(e.pointerId); });
    khung.addEventListener('pointermove', e => { if (p && Z.k > 1) { Z.x = e.clientX - p[0]; Z.y = e.clientY - p[1]; apZ(); } });
    khung.addEventListener('pointerup', () => { p = null; });
    khung.addEventListener('dblclick', () => { Object.assign(Z, {k: 1, x: 0, y: 0}); apZ(); });
    const bam = (i, f) => document.getElementById(i)?.addEventListener('click', f);
    bam('wsTo', () => phong(1.4)); bam('wsNho', () => phong(1 / 1.4)); bam('wsVua', () => { Object.assign(Z, {k: 1, x: 0, y: 0}); apZ(); });
    const di = d => { const ds = dsWs(), i = ds.findIndex(r => r.image_id === WS_CHON); if (ds.length) { chonWs(ds[(i + d + ds.length) % ds.length].image_id); document.querySelector('#vdCho li.chon')?.scrollIntoView({block: 'nearest'}); } };
    bam('wsTruoc', () => di(-1)); bam('wsSau', () => di(1));
    bam('wsSoBtn', () => { const x = document.getElementById('vdWs').classList.toggle('xem-so'); document.getElementById('wsSoBtn').setAttribute('aria-pressed', String(x)); });
    const g = document.getElementById('vdCho');
    g.addEventListener('click', e => { const li = e.target.closest('li[data-id]'); if (!li) return; if (e.target.closest('.ws-xoa')) boTuDanhSach(li.dataset.id).catch(err => tb('Không bỏ được ảnh: ' + (err.message || err), 'bad', 7000)); else chonWs(li.dataset.id); });
    g.addEventListener('keydown', e => { const li = e.target.closest('li[data-id]'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); chonWs(li.dataset.id); } });
  }
  async function chuyenSangNhan(ids){                                            // chỉ chuyển dòng đang chờ đã đủ thông tin
    const ds = dsCho().filter(r => ids.includes(r.image_id) && !thieuCua(r)); if (!ds.length) return 0;
    const files = [];
    for (const r of ds) { const b = await IDB.get('blob', r.image_id); if (!b) continue; const f = new File([b], r.image_id + '.tif', {type: 'image/tiff'}); BO_QUA.add(f); delete r._cho; files.push(f); }
    await luuSo(); if (files.length) { CHO_FIT = true; await addFiles(files); }
    return files.length;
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
    them('Hệ tọa độ', v('epsg') ? `EPSG:${esc(v('epsg'))}${v('he_toa_do') ? ' · ' + esc(v('he_toa_do')) : ''}` : '');
    them('Tâm ảnh', v('tam_lat') ? `${esc(v('tam_lat'))}, ${esc(v('tam_lon'))}` : '');
    them('Sân bay', v('ma_icao') || v('ten_san_bay') ? `${esc(v('ma_icao'))} ${esc(v('ten_san_bay'))}` : ''); them('Quốc gia', esc(v('quoc_gia')));
    them('GSD', v('gsd_m') ? `${esc(v('gsd_m'))} m/px${h ? ' · ' + h[1] : ''}` : '');
    them('GSD ước lượng', v('gsd_uoc_luong_m') ? `${esc(v('gsd_uoc_luong_m'))} m/px${u ? ' · ' + u[1] : ''} <span class="muted">(${v('gsd_uoc_mo_hinh') === 'lai' ? 'mô hình lớn' : 'mô hình nhẹ'}, tham khảo)</span>` : '');
    them('Độ tin cậy tọa độ', v('muc_toa_do') ? 'mức ' + esc(v('muc_toa_do')) : '');
    them('Chất lượng', v('do_net') ? `độ nét ${esc(v('do_net'))} · tương phản ${esc(v('do_lech_chuan'))}` : '');
    them('Cảnh báo', v('bat_thuong').split(';').filter(Boolean).map(m => `${m} ${esc(DQNA_MA_TEN[m] || '')}`).join('<br>'));
    them('Ngày nhận', esc(v('ngay_nhan'))); them('Mã băm', v('sha256_goc') ? `<span title="${esc(v('sha256_goc'))}">${esc(v('sha256_goc').slice(0, 12))}…</span>` : '');
    return `<div class="ws-co"><h3>Thông tin sẵn có <span class="hs-dem">${L.length}</span></h3><dl class="kv">${L.join('')}</dl></div>`;
  }
  function veForm(){
    const id = WS_CHON, r = dongCua(id), dlg = document.getElementById('wsForm'); if (!r || !dlg) return;
    if (!r.tep_tif) { dlg.innerHTML = `<p class="hint">${esc(r.ghi_chu || 'Không đọc được ảnh này.')}</p>`; return; }
    const o = (k, ten, goi) => `<label>${ten}<input data-k="${k}" value="${esc(r[k] || '')}" placeholder="${goi}" autocomplete="off"></label>`;
    dlg.innerHTML = `${coSanHtml(r)}<div class="ws-tt"><h3>${r._cho ? 'Bổ sung thông tin còn thiếu' : 'Sửa thông tin'}</h3></div>
      <div class="dqna-grid">${o('ngay_chup', 'Ngày chụp', 'YYYY-MM-DD')}${o('cam_bien', 'Cảm biến / máy chụp', 'vd: DJI FC7503')}${o('nha_cung_cap', 'Nhà cung cấp / nguồn', 'vd: IGN, NAIP, tự chụp')}</div>
      ${dsCho().length > 1 ? '<label class="ly-chk"><input type="checkbox" id="bsAll"> <span>Điền 3 mục trên cho mọi ảnh đang chờ (chỉ ô còn trống)</span></label>' : ''}
      ${r.epsg ? '' : `<h3>Tọa độ</h3><div class="dqna-grid"><label>Mã ICAO (tự điền tâm ảnh)<input id="bsIcao" placeholder="vd: LFAB" autocomplete="off"></label><label>Vĩ độ tâm ảnh<input id="bsLat"></label><label>Kinh độ tâm ảnh<input id="bsLon"></label><label>GSD (m/px)<input id="bsGsd"></label></div>
      <p class="hint" id="bsTin">${r.gsd_uoc_luong_m ? `Mô hình ước lượng GSD khoảng ${esc(r.gsd_uoc_luong_m)} m/px (chỉ tham khảo, hãy nhập GSD thật nếu biết).` : ''}</p>`}
      <p class="hint" id="bsLoi"></p>
      <button class="btn pri" type="button" id="bsLuu">Lưu</button>`;
    const q = s => dlg.querySelector(s);
    let sb = '';
    q('#bsIcao')?.addEventListener('change', async e => {
      const ma = e.target.value.trim().toUpperCase(); sb = ''; if (!ma) return;
      await napDiaLy(); const a = diaLy?.ap.find(x => x[3] === ma);
      if (!a) { q('#bsTin').textContent = `Không tìm thấy sân bay ${ma}.`; return; }
      sb = ma; q('#bsLat').value = a[0]; q('#bsLon').value = a[1]; q('#bsTin').textContent = `Tâm ảnh lấy theo ${a[2]} (độ tin cậy thấp, mức D).`;
    });
    q('#bsLuu').addEventListener('click', async () => {
      try {
        const v = {}; dlg.querySelectorAll('input[data-k]').forEach(i => { v[i.dataset.k] = i.value.trim(); });
        if (v.ngay_chup && !/^\d{4}-\d{2}-\d{2}$/.test(v.ngay_chup)) throw new Error('Ngày chụp theo dạng YYYY-MM-DD.');
        const ds = q('#bsAll')?.checked ? dsCho() : [r], nguon = await napNguon();
        ds.forEach(x => {
          Object.entries(v).forEach(([k, val]) => { if (val && (x === r || !String(x[k] || '').trim())) x[k] = val; });
          if (!String(x.giay_phep || '').trim()) { const n = nguonKhop(nguon, x.nha_cung_cap); if (n?.giay_phep) x.giay_phep = n.giay_phep; }
        });
        const lat = q('#bsLat')?.value.trim(), lon = q('#bsLon')?.value.trim(), gsd = q('#bsGsd')?.value.trim();
        if (!r.epsg && (lat || lon || gsd)) {
          const w = +r.x_px, h = +r.y_px, geo = geoNhapTay({a: lat || '', b: lon || '', gsd, che_do: 'tam'}, w, h);
          const b = await IDB.get('blob', id); if (!b) throw new Error('Không còn file ảnh trong kho.');
          busy('Đang ghi tọa độ vào .tif', 0.5, id); await tick();
          try {
            const f = await chuyenSangTif({f: new File([b], id + '.tif', {type: 'image/tiff'}), ext: 'tif', r: {w, h}}, geo, id);
            if (!await IDB.put('blob', id, f)) throw new Error('Không lưu được file vào kho.');
          } finally { busy(null); }
          await dienGeo(r, geo, w, h); datMuc(r, sb ? 'san_bay' : 'nhap_tay', false);
          r.nguon_metadata = sb ? 'san_bay' : 'nhap_tay'; r.trang_thai_metadata = 'da_bo_sung'; r.chuyen_doi = 'chuyen_sang_tif';
          const dang = images.get(id);                                             // ảnh đã ở tab Gán nhãn (TIF chưa có tọa độ): cập nhật tọa độ cho ảnh đó luôn
          if (dang) { if (dang === cur) snapshotCur(); dang.geo = geo; dang.blob = undefined; await persistState(dang); if (dang === cur) renderAll(); }
        }
        ds.concat(r).forEach(x => { x.thieu = thieuCua(x); });
        await luuSo();
        const n = await chuyenSangNhan(ds.concat(r).map(x => x.image_id));
        if (!thieuCua(r) && dsCho().length) WS_CHON = dsCho()[0].image_id;        // xong ảnh này thì sang ảnh chờ tiếp theo
        const con = thieuCua(r).split(';').filter(Boolean).map(t => TEN_THIEU[t] || t).join(', ');
        tb(n ? `Đã chuyển ${n} ảnh đủ thông tin sang tab Gán nhãn.` : `Đã lưu. Còn thiếu: ${con}.`, n ? 'ok' : 'warn', 7000);
        veSoInline().catch(() => {});
      } catch (e) { const l = q('#bsLoi'); if (l) l.textContent = e.message || String(e); else tb('Không lưu được: ' + (e.message || e), 'bad', 8000); }
    });
  }
  async function veSoInline(){
    const g = document.getElementById('vdSo'); if (!g || CHE_DO !== 'data') return;
    await napSo(); if (CHE_DO !== 'data') return;
    const xong = dsCho().filter(r => !thieuCua(r)); if (xong.length) await chuyenSangNhan(xong.map(r => r.image_id));
    g.innerHTML = ''; moSo(g); veCho();
  }
  function chonCheDo(m){
    CHE_DO = m === 'data' ? 'data' : 'nhan';
    document.body.classList.toggle('vm-data', CHE_DO === 'data'); document.body.classList.toggle('vm-nhan', CHE_DO !== 'data');
    const vd = document.getElementById('viewData'), bd = document.querySelector('.body'); if (vd) vd.hidden = CHE_DO !== 'data'; if (bd) bd.hidden = CHE_DO === 'data';
    document.querySelectorAll('#modeTabs [data-mode]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mode === CHE_DO)));
    store.set('dqna_che_do', CHE_DO);
    if (CHE_DO === 'data') veSoInline().catch(() => {});
    else {
      const g = document.getElementById('vdSo'); if (g) g.innerHTML = '';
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
    bam('vdDir', () => luuThuMuc());
    bam('vdCsv', () => xuatCsv().catch(e => tb('Không xuất được CSV: ' + (e.message || e), 'bad', 7000)));
    bam('vdUoc', () => uocLaiVaBao().catch(e => tb('Không ước lượng được: ' + (e.message || e), 'bad', 7000)));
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
  return {hoiTaiMh, boDong, khoiPhucDong, donGoc, donGocMoCoi, xoaSach, veSoInline, uocGsdBitmap, gsdDacTrung, gsdTuBitmap, napGsdMh, gsdDuDoan, nhan, khoiTao, khoiTaoTab, khoiTaoHoSo, khoiTaoLocGsd, hangAnh, capNhatLocGsd, thongTinAnh, chonCheDo, xuatCsv, moSo, moThongKe, moDoGsd, capNhatTuGeo, get so(){ return REG.rows; }, csvText, geoNhapTay, epsgTuWkt, docWorld, docExif};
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
