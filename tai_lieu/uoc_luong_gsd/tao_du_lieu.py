"""Chạy bằng Python của QGIS (có osgeo): cắt mảnh 256x256 từ GeoTIFF thật, hạ mẫu theo nhiều hệ số k để có GSD = GSD gốc × k, tính đặc trưng, lưu npz."""
import glob, os, sys, random, time
import numpy as np
from osgeo import gdal
gdal.UseExceptions()
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gsdfeat
random.seed(7); np.random.seed(7)
OUT = sys.argv[1]
K = [1, 1.5, 2, 3, 4, 6, 8, 12, 16]
NL = 5
src = []                                                                          # (nhóm, đường dẫn, danh sách k tối đa)
A = 'D:/LABEL/DuLieu/AnhMo/_loi'
for g in ['IGN_Phap', 'PNOA_TayBanNha']:
    for f in sorted(glob.glob(f'{A}/{g}/**/*.tif', recursive=True)): src.append((g + ':' + os.path.basename(f)[:4], f))
for f in sorted(glob.glob(f'{A}/NAIP_My/**/*.tif', recursive=True)):
    b = os.path.basename(f)
    if '_lan' in b or os.path.getsize(f) < 5e5: continue
    src.append(('NAIP:' + b[:4], f))
for t in ['AIR_0041', 'AIR_0115', 'AIR_0131', 'B_0053', 'B_0180']: src.append(('GanThu:' + t, f'D:/LABEL/DuLieu/GanThu_5anh/anh_goc/{t}.tif'))
for t in ['o_000000_000000', 'o_004096_004096', 'o_008192_008192', 'o_002048_006144', 'o_010240_002048', 'o_006144_010240']: src.append(('GanThu:' + t, f'D:/LABEL/DuLieu/GanThu_5anh/anh_goc/{t}.tif'))
print(len(src), 'ảnh nguồn', flush=True)
F, G, GR, KS, ID = [], [], [], [], []
t0 = time.time()
for si, (nhom, f) in enumerate(src):
    try: d = gdal.Open(f)
    except Exception as e: print('KHÔNG MỞ', f, e); continue
    W, H, nb = d.RasterXSize, d.RasterYSize, d.RasterCount; g0 = abs(d.GetGeoTransform()[1]); nb = min(nb, 3)
    for k in K:
        S = int(round(256 * k))
        if S > min(W, H): continue
        got = 0; tries = 0
        while got < NL and tries < 40:
            tries += 1
            x0 = random.randint(0, W - S); y0 = random.randint(0, H - S)
            a = d.ReadAsArray(x0, y0, S, S, buf_xsize=256, buf_ysize=256, resample_alg=gdal.GRIORA_Average)
            if nb == 1: a = np.stack([a, a, a])
            a = np.clip(np.rint(a[:3].astype(np.float64)), 0, 255)                      # 8 bit như ảnh thật
            rgb = np.moveaxis(a, 0, -1)
            if (rgb.sum(-1) == 0).mean() > 0.02: continue                              # viền đen/không dữ liệu
            g = gsdfeat.xam(rgb)
            if g.std() < 2: continue
            F.append(gsdfeat.dac_trung(g)); G.append(g0 * k); GR.append(nhom); KS.append(k); ID.append(f'{si}_{k}_{got}'); got += 1
    print(f'[{si + 1}/{len(src)}] {nhom} gsd0={g0:.3f} mảnh={len(F)} {time.time() - t0:.0f}s', flush=True)
np.savez_compressed(OUT, F=np.array(F), gsd=np.array(G), nhom=np.array(GR), k=np.array(KS), id=np.array(ID))
print('xong', len(F), 'mảnh', flush=True)
