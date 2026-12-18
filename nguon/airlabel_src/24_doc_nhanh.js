/* ============================== Đọc TIFF nhanh + nguồn ảnh theo ô ==============================
   geotiff.js giải nén bằng JS thuần và ghép từng ô qua đường chung nên đọc ảnh 15.000×15.000 px mất khoảng 18 giây. Với TIFF 8 bit
   không nén / nén Deflate (có hoặc không Predictor 2), dạng ô hoặc dải, các kênh xen kẽ (PlanarConfiguration 1) thì ở đây:
   giải nén bằng DecompressionStream của trình duyệt (zlib gốc, song song theo từng hàng ô), cộng dồn Predictor và ghép thẳng vào ImageData.
   Ảnh khác dạng (LZW, 16 bit, kênh tách rời…) hoặc trình duyệt thiếu DecompressionStream: decodeImage vẫn dùng đường geotiff.js như cũ.

   Ảnh rất lớn (từ ANH_O trở lên, TIFF dạng ô): không dựng canvas cả ảnh (15.000² px = 900 MB canvas + bản sao trên GPU, tổng hơn 3,5 GB RAM).
   Thay vào đó nguồn ảnh theo ô (moO): đọc một lượt để dựng các lớp thu nhỏ 1/2 và 1/4, còn ảnh ở độ phóng đại từ 1/2 trở lên thì giải nén từng ô
   của file khi cần, giữ một bộ nhớ đệm các ô gần dùng. */
const DocNhanh = {
  coThe(im){
    try {
      const fd = im.fileDirectory || {}, bps = Array.from(fd.BitsPerSample ?? [8]), sf = Array.from(fd.SampleFormat ?? [1]);   // typed array: [].concat không trải ra được
      return typeof DecompressionStream === 'function' && bps.every(b => b === 8) && sf.every(v => v === 1)
        && (fd.PlanarConfiguration ?? 1) === 1 && [1, 8, 32946].includes(fd.Compression ?? 1) && [1, 2].includes(fd.Predictor ?? 1)
        && !!(fd.TileOffsets && fd.TileWidth || fd.StripOffsets);
    } catch { return false; }
  },
  /* Dạng ô, cạnh ô chia hết cho 4 (để dựng lớp thu nhỏ theo từng hàng ô mà không lệch dòng) */
  coTheO(im){
    if (!this.coThe(im)) return false;
    const fd = im.fileDirectory;
    return !!(fd.TileOffsets && fd.TileWidth && fd.TileLength) && fd.TileWidth % 4 === 0 && fd.TileLength % 4 === 0;
  },
  /* Ngữ cảnh đọc chung: đọc/giải nén ô, ghi điểm ảnh RGBA. smp: các kênh của file được lấy; idx: vị trí trong smp của kênh hiện thành R, G, B;
     coAlpha: smp[3] là độ trong suốt. */
  mo(blob, im, spp, smp, idx, coAlpha){
    const fd = im.fileDirectory, w = im.getWidth(), h = im.getHeight(), comp = fd.Compression ?? 1, pred = fd.Predictor ?? 1;
    const tiled = !!(fd.TileOffsets && fd.TileWidth);
    const offs = tiled ? fd.TileOffsets : fd.StripOffsets, cnts = tiled ? fd.TileByteCounts : fd.StripByteCounts;
    const tw = tiled ? fd.TileWidth : w, th = tiled ? fd.TileLength : Math.min(h, fd.RowsPerStrip || h);
    const across = Math.ceil(w / tw), down = Math.ceil(h / th), row = tw * spp;
    const sR = smp[idx[0]], sG = smp[idx[1]], sB = smp[idx[2]], sA = coAlpha ? smp[3] : -1;
    const infl = async u8 => {
      if (comp === 1) return u8;
      const ds = new DecompressionStream('deflate'), wr = ds.writable.getWriter(); wr.write(u8).catch(() => {}); wr.close().catch(() => {});
      return new Uint8Array(await new Response(ds.readable).arrayBuffer());
    };
    return {
      w, h, tw, th, across, down, spp,
      /* các ô của hàng ô j, đọc một khối liền rồi giải nén song song */
      async layHang(j){
        const a = j * across, b = a + across; let lo = Infinity, hi = 0, tong = 0;
        for (let k = a; k < b; k++) if (cnts[k]) { lo = Math.min(lo, offs[k]); hi = Math.max(hi, offs[k] + cnts[k]); tong += cnts[k]; }
        const gop = tong && hi - lo <= tong * 2 + (1 << 20) ? new Uint8Array(await blob.slice(lo, hi).arrayBuffer()) : null;
        return Promise.all(Array.from({length: across}, async (_, i) => {
          const k = a + i; if (!cnts[k]) return null;
          const raw = gop ? gop.subarray(offs[k] - lo, offs[k] - lo + cnts[k]) : new Uint8Array(await blob.slice(offs[k], offs[k] + cnts[k]).arrayBuffer());
          return infl(raw);
        }));
      },
      /* một ô (i, j) đã giải nén */
      async layO(i, j){
        const k = j * across + i; if (!cnts[k]) return null;
        return infl(new Uint8Array(await blob.slice(offs[k], offs[k] + cnts[k]).arrayBuffer()));
      },
      /* ghi ô t (nr hàng, nc cột dùng được) vào d (RGBA, dw điểm ảnh mỗi hàng) từ cột x0; t bị sửa tại chỗ (Predictor) */
      ghi(t, nr, nc, d, dw, x0){
        if (t.length < (nr - 1) * row + nc * spp) throw new Error('ô ảnh giải nén thiếu dữ liệu');
        for (let r = 0; r < nr; r++) {
          const ro = r * row;
          if (pred === 2) for (let x = spp, e = nc * spp; x < e; x++) t[ro + x] += t[ro + x - spp];
          for (let c = 0, s = ro, p = (r * dw + x0) * 4; c < nc; c++, s += spp, p += 4) {
            d[p] = t[s + sR]; d[p + 1] = t[s + sG]; d[p + 2] = t[s + sB]; d[p + 3] = sA < 0 ? 255 : (t[s + sA] || 255);
          }
        }
      },
      /* ImageData cả hàng ô j (rộng w) */
      hangAnh(j, o){
        const y0 = j * th, nr = Math.min(th, h - y0), id = new ImageData(w, nr), d = id.data;
        for (let i = 0; i < across; i++) {
          const x0 = i * tw, nc = Math.min(tw, w - x0), t = o[i];
          if (!t) { for (let r = 0; r < nr; r++) for (let c = 0, p = (r * w + x0) * 4 + 3; c < nc; c++, p += 4) d[p] = 255; continue; }
          this.ghi(t, nr, nc, d, w, x0);
        }
        return id;
      },
    };
  },
  /* Vẽ toàn bộ ảnh vào ngữ cảnh g của canvas w×h. onDai(tỉ lệ): gọi sau mỗi hàng ô. Lỗi bất kỳ thì ném ra để nơi gọi dùng đường cũ. */
  async doc(blob, im, spp, smp, idx, coAlpha, g, onDai){
    const x = this.mo(blob, im, spp, smp, idx, coAlpha), h = x.h;
    let cho = x.layHang(0);
    for (let j = 0; j < x.down; j++) {
      const o = await cho; if (j + 1 < x.down) cho = x.layHang(j + 1);          // giải nén trước hàng ô kế trong lúc ghép hàng này
      const id = x.hangAnh(j, o);
      g.putImageData(id, 0, j * x.th);
      if (onDai) await onDai((j * x.th + id.height) / h);
    }
  },
  /* Nguồn ảnh theo ô cho ảnh rất lớn. Gọi xayThap() một lần (đọc cả ảnh một lượt, không giữ lại điểm ảnh gốc) rồi dùng ve(). */
  moO(blob, im, spp, smp, idx, coAlpha){
    const x = this.mo(blob, im, spp, smp, idx, coAlpha), {w, h, tw, th, across, down} = x;
    const cache = new Map(), dang = new Map(), CAP = 384;           // 384 ô 256² RGBA ≈ 100 MB
    const mkC = (cw, ch) => { const c = document.createElement('canvas'); c.width = Math.max(1, cw); c.height = Math.max(1, ch); return c; };
    const ts = {
      w, h, tw, th, lv: null, daHuy: false,
      /* canvas của ô (i, j) (đúng phần nằm trong ảnh); null nếu ô trống */
      async o(i, j){
        const key = j * across + i, c = cache.get(key);
        if (c) { cache.delete(key); cache.set(key, c); return c; }
        if (dang.has(key)) return dang.get(key);
        const p = (async () => {
          const t = await x.layO(i, j); if (!t) return null;
          const x0 = i * tw, y0 = j * th, nc = Math.min(tw, w - x0), nr = Math.min(th, h - y0), id = new ImageData(nc, nr);
          x.ghi(t, nr, nc, id.data, nc, 0);
          const cv = mkC(nc, nr); cv.getContext('2d').putImageData(id, 0, 0);
          return cv;
        })().then(cv => { dang.delete(key); if (!this.daHuy && cv) { cache.set(key, cv); while (cache.size > CAP) cache.delete(cache.keys().next().value); } return cv; },
                  e => { dang.delete(key); throw e; });
        dang.set(key, p); return p;
      },
      /* Vẽ vùng (sx, sy, sw, sh) của ảnh đầy đủ (trong khung ảnh) vào g, co giãn thành (dx, dy, dw, dh). Ghép các ô vào một canvas tạm đúng pixel
         rồi co giãn một lần, như khi vẽ từ canvas cả ảnh: không có vệt hở ở mép giữa các ô. */
      async ve(g, sx, sy, sw, sh, dx, dy, dw, dh){
        const X0 = Math.max(0, Math.floor(sx)), Y0 = Math.max(0, Math.floor(sy)), X1 = Math.min(w, Math.ceil(sx + sw)), Y1 = Math.min(h, Math.ceil(sy + sh));
        if (X1 <= X0 || Y1 <= Y0) return;
        const i0 = Math.floor(X0 / tw), i1 = Math.floor((X1 - 1) / tw), j0 = Math.floor(Y0 / th), j1 = Math.floor((Y1 - 1) / th), job = [];
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) job.push(this.o(i, j).then(cv => ({cv, i, j})));
        const kq = await Promise.all(job), tmp = mkC(X1 - X0, Y1 - Y0), tg = tmp.getContext('2d');
        kq.forEach(({cv, i, j}) => { if (cv) tg.drawImage(cv, i * tw - X0, j * th - Y0); });
        g.drawImage(tmp, sx - X0, sy - Y0, sw, sh, dx, dy, dw, dh);
      },
      /* Đọc cả ảnh một lượt, dựng lớp thu nhỏ 1/2 và 1/4 từng hàng ô một (mỗi hàng ô chỉ giữ tạm trong RAM).
         Thu nhỏ bằng trung bình 2×2 chính xác (lớp 1/4 từ lớp 1/2), đúng kết quả của việc thu nửa ảnh bằng drawImage, và không để lại vệt ở mép các hàng ô. */
      async xayThap(onDai){
        const L1 = mkC(Math.ceil(w / 2), Math.ceil(h / 2)), L2 = mkC(Math.ceil(w / 4), Math.ceil(h / 4));
        const g1 = L1.getContext('2d'), g2 = L2.getContext('2d');
        const gian = (s, sw, sh) => {                          // trung bình 2×2 (cạnh lẻ: lặp lại điểm ảnh cuối)
          const dw = Math.ceil(sw / 2), dh = Math.ceil(sh / 2), id = new ImageData(dw, dh), d = id.data;
          for (let y = 0; y < dh; y++) {
            const ya = y * 2 * sw, yb = Math.min(sh - 1, y * 2 + 1) * sw;
            for (let x = 0, p = y * dw * 4; x < dw; x++, p += 4) {
              const xa = x * 2, xb = Math.min(sw - 1, xa + 1), a = (ya + xa) * 4, b = (ya + xb) * 4, c = (yb + xa) * 4, e = (yb + xb) * 4;
              d[p] = (s[a] + s[b] + s[c] + s[e] + 2) >> 2; d[p + 1] = (s[a + 1] + s[b + 1] + s[c + 1] + s[e + 1] + 2) >> 2;
              d[p + 2] = (s[a + 2] + s[b + 2] + s[c + 2] + s[e + 2] + 2) >> 2; d[p + 3] = (s[a + 3] + s[b + 3] + s[c + 3] + s[e + 3] + 2) >> 2;
            }
          }
          return id;
        };
        let cho = x.layHang(0);
        for (let j = 0; j < down; j++) {
          const o = await cho; if (this.daHuy) throw new Error('đã hủy'); if (j + 1 < down) cho = x.layHang(j + 1);
          const id = x.hangAnh(j, o), y0 = j * th, nr = id.height;
          const a1 = gian(id.data, w, nr); g1.putImageData(a1, 0, y0 / 2);
          const a2 = gian(a1.data, a1.width, a1.height); g2.putImageData(a2, 0, y0 / 4);
          if (onDai) await onDai((y0 + nr) / h);
        }
        this.lv = [L1, L2];
      },
      /* Canvas cả ảnh (dựng lúc cần: xuất gói khi không có file gốc…). Tốn RAM bằng ảnh đầy đủ, dùng xong thì bỏ. */
      async canvasDayDu(onDai){
        const c = mkC(w, h), g = c.getContext('2d', {willReadFrequently: true});
        await DocNhanh.doc(blob, im, spp, smp, idx, coAlpha, g, onDai); return c;
      },
      huy(){ this.daHuy = true; cache.clear(); dang.clear(); this.lv = null; },
    };
    return ts;
  },
};

/* ===== Lấy điểm ảnh từ curPixels dù ảnh dựng bằng canvas cả ảnh (px.canvas) hay nguồn theo ô (px.ts) ===== */
async function anhDayDu(px){                           // canvas cả ảnh (ảnh theo ô: dựng riêng, nặng RAM)
  if (!px) throw new Error('chưa có ảnh');
  if (px.canvas) return px.canvas;
  return px.ts.canvasDayDu();
}
/* Vẽ vùng (sx, sy, sw, sh) của ảnh vào g, co thành (dx, dy, dw, dh) */
async function anhVeVung(px, g, sx, sy, sw, sh, dx, dy, dw, dh){
  if (px.canvas) { g.drawImage(px.canvas, sx, sy, sw, sh, dx, dy, dw, dh); return; }
  await px.ts.ve(g, sx, sy, sw, sh, dx, dy, dw, dh);
}
/* Vẽ cả ảnh thu nhỏ vào g (0, 0, W, H); ảnh theo ô lấy từ lớp thu nhỏ vừa đủ lớn nên không cần dựng cả ảnh */
function anhVeCoGian(px, g, W, H){
  const src = px.canvas || px;                          // px có thể là canvas thật hoặc curPixels
  if (src instanceof HTMLCanvasElement) { g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, W, H); return; }
  const lv = px.ts?.lv; if (!lv) throw new Error('chưa có lớp thu nhỏ của ảnh');
  const c = lv[1].width >= W ? lv[1] : lv[0];            // lớp 1/4 nếu còn đủ rộng cho cỡ cần vẽ, không thì lớp 1/2
  g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, c.width, c.height, 0, 0, W, H);
}
/* Bản xem trước cạnh dài tối đa maxSide (canvas thật, không phải bản sao) */
function anhXemTruoc(px, maxSide = 4096){
  if (px.canvas) return px.canvas;
  const lv = px.ts?.lv; if (!lv) throw new Error('chưa có lớp thu nhỏ của ảnh');
  return Math.max(px.w, px.h) / 2 <= maxSide ? lv[0] : lv[1];
}
