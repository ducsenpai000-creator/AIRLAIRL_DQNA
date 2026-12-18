/* ============================== Mở file .zip nhanh ==============================
   JSZip nạp cả file zip vào RAM rồi mới đọc (zip vài GB thì chậm hoặc hết bộ nhớ). Bộ đọc này chỉ đọc danh mục cuối file (vài chục KB),
   rồi giải nén riêng từng ảnh khi cần bằng DecompressionStream của trình duyệt (đọc theo dòng, không nạp cả zip). Hỗ trợ zip thường và zip64,
   kiểu nén "lưu" (0) và "deflate" (8). Gặp zip có mật khẩu, kiểu nén khác hoặc trình duyệt thiếu DecompressionStream thì ném lỗi để app quay về JSZip.
   Trả về {files: {tên: {name, dir, size, async(kiểu)}}}, cùng dạng với JSZip phần app dùng (kiểu: blob, arraybuffer, string, uint8array). */
const ZipNhanh = (() => {
  const loi = m => { const e = new Error(m); e.zipNhanh = true; return e; };
  const u64 = (d, o) => Number(d.getBigUint64(o, true));
  async function mo(file){
    if (typeof DecompressionStream === 'undefined') throw loi('trình duyệt thiếu DecompressionStream');
    const n = file.size, doc = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer());
    const dauT = Math.max(0, n - 65557), tail = await doc(dauT, n);
    let e = -1; for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw loi('không thấy danh mục cuối file zip');
    let total = tail.getUint16(e + 10, true), cdSize = tail.getUint32(e + 12, true), cdOff = tail.getUint32(e + 16, true);
    if (total === 0xFFFF || cdSize === 0xFFFFFFFF || cdOff === 0xFFFFFFFF) {                // zip64
      if (e < 20 || tail.getUint32(e - 20, true) !== 0x07064b50) throw loi('zip64 thiếu bản ghi định vị');
      const z = await doc(u64(tail, e - 12), u64(tail, e - 12) + 56);
      if (z.getUint32(0, true) !== 0x06064b50) throw loi('zip64 hỏng');
      total = u64(z, 32); cdSize = u64(z, 40); cdOff = u64(z, 48);
    }
    const cd = await doc(cdOff, cdOff + cdSize), u8 = new Uint8Array(cd.buffer), files = {};
    for (let o = 0, k = 0; k < total; k++) {
      if (cd.getUint32(o, true) !== 0x02014b50) throw loi('danh mục zip hỏng');
      const fl = cd.getUint16(o + 8, true), kieu = cd.getUint16(o + 10, true), nl = cd.getUint16(o + 28, true), el = cd.getUint16(o + 30, true), cl = cd.getUint16(o + 32, true);
      let cs = cd.getUint32(o + 20, true), us = cd.getUint32(o + 24, true), lo = cd.getUint32(o + 42, true);
      const ten = new TextDecoder('utf-8').decode(u8.subarray(o + 46, o + 46 + nl));
      for (let x = o + 46 + nl, fin = x + el; x + 4 <= fin;) {                              // trường mở rộng zip64 (0x0001): chỉ có giá trị nào bị đặt 0xFFFFFFFF
        const id = cd.getUint16(x, true), len = cd.getUint16(x + 2, true);
        if (id === 1) { let p = x + 4; if (us === 0xFFFFFFFF) { us = u64(cd, p); p += 8; } if (cs === 0xFFFFFFFF) { cs = u64(cd, p); p += 8; } if (lo === 0xFFFFFFFF) lo = u64(cd, p); }
        x += 4 + len;
      }
      o += 46 + nl + el + cl;
      const dir = ten.endsWith('/');
      if (!dir && (fl & 1)) throw loi('zip có mật khẩu');
      if (!dir && kieu !== 0 && kieu !== 8) throw loi('kiểu nén zip ' + kieu + ' chưa hỗ trợ');
      files[ten] = {name: ten, dir, size: us, async: async loai => {
        const h = await doc(lo, lo + 30);
        if (h.getUint32(0, true) !== 0x04034b50) throw loi('tiêu đề tệp trong zip hỏng');
        const a = lo + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = file.slice(a, a + cs);
        const blob = kieu === 0 ? raw.slice(0, raw.size, 'application/octet-stream') : await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        return loai === 'blob' ? blob : loai === 'arraybuffer' ? blob.arrayBuffer() : loai === 'uint8array' ? new Uint8Array(await blob.arrayBuffer()) : blob.text();
      }};
    }
    return {files};
  }
  return {mo};
})();
