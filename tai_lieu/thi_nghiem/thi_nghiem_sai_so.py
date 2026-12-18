"""Thí nghiệm hiệu chuẩn sai số của hai cách khôi phục metadata (đợt 4). Chỉ dùng dữ liệu công khai OurAirports, chạy lại được hoàn toàn.

A. Sai số mức D ("chọn sân bay"): app lấy TÂM ẢNH = tọa độ sân bay (ARP) trong OurAirports. Nếu ảnh thật được căn theo hệ đường băng thì
   tâm ảnh thật khác ARP một khoảng = khoảng cách từ ARP tới tâm hệ đường băng. Đo khoảng này trên mọi sân bay có tọa độ hai đầu đường băng.
   LƯU Ý: không đo trên bộ 998 ảnh mở vì bộ đó được tải CĂN TÂM ĐÚNG TẠI ARP (xem tai_anh_mo/tai_chau_au.py), nên sẽ ra sai số ≈ 0 một cách giả tạo.
B. Sai số tham chiếu của phép "đo GSD bằng đường băng": GSD = chiều dài thật / chiều dài đo trên ảnh. Chiều dài thật lấy từ cột length_ft, có thể
   gồm cả đoạn ngưỡng dịch chuyển/dải dừng. So length_ft với khoảng cách trắc địa giữa hai đầu (khi có tọa độ cả hai đầu) để biết sai số do dữ liệu tham chiếu,
   chưa kể sai số bấm chuột của người đo.
Chạy: python thi_nghiem_sai_so.py [runways.csv] [san_bay.json] [anh_gsd_duoi_1m.csv]   (ghi kết quả ra KET_QUA_THI_NGHIEM.md cạnh script)"""
import csv, json, math, sys
from pathlib import Path
import numpy as np

AQUI = Path(__file__).resolve().parent
RUNWAYS = Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI / 'runways.csv'
SAN_BAY = Path(sys.argv[2]) if len(sys.argv) > 2 else AQUI.parents[1] / 'nguon' / 'vendor' / 'dia_ly' / 'san_bay.json'
ANH_MO = Path(sys.argv[3]) if len(sys.argv) > 3 else Path(r'D:\LABEL\DuLieu\AnhMo\anh_gsd_duoi_1m.csv')
R = 6371008.8


def hav(la1, lo1, la2, lo2):
    p1, p2 = math.radians(la1), math.radians(la2); dl = math.radians(lo2 - lo1); dp = p2 - p1
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(min(1, math.sqrt(a)))


def f(v):
    try: return float(v)
    except (TypeError, ValueError): return None


def pc(a, ps=(50, 75, 90, 95, 99)):
    a = np.asarray(a, float)
    return {f'p{p}': float(np.percentile(a, p)) for p in ps} | {'n': int(len(a))}


sb = json.loads(SAN_BAY.read_text(encoding='utf-8'))
cot = sb['cot']; arp = {r[cot.index('ma')]: (r[0], r[1], r[cot.index('loai')], r[cot.index('quoc_gia')]) for r in sb['ds'] if r[cot.index('ma')]}
rw = {}
with open(RUNWAYS, encoding='utf-8', newline='') as fh:
    for r in csv.DictReader(fh):
        if r['closed'] == '1': continue
        rw.setdefault(r['airport_ident'], []).append(r)

# ---- A: ARP so với tâm hệ đường băng ----
dA, dA_lon, theo_loai = [], [], {}
tat_ca = {}
for ident, rs in rw.items():
    if ident not in arp: continue
    pts, w = [], []
    for r in rs:
        la1, lo1, la2, lo2 = f(r['le_latitude_deg']), f(r['le_longitude_deg']), f(r['he_latitude_deg']), f(r['he_longitude_deg'])
        if None in (la1, lo1, la2, lo2): continue
        L = hav(la1, lo1, la2, lo2)
        if L < 100: continue
        pts.append(((la1 + la2) / 2, (lo1 + lo2) / 2)); w.append(L)
    if not pts: continue
    w = np.array(w); cla = float(np.average([p[0] for p in pts], weights=w)); clo = float(np.average([p[1] for p in pts], weights=w))
    d = hav(arp[ident][0], arp[ident][1], cla, clo)
    dA.append(d); tat_ca[ident] = d; theo_loai.setdefault(arp[ident][2], []).append(d)

# phân theo "loại" sân bay trong bảng của app (1 = lớn … theo cách app mã hóa; in ra để người đọc đối chiếu)
rA = {'tat_ca': pc(dA)} | {f'loai_{k}': pc(v) for k, v in sorted(theo_loai.items()) if len(v) >= 30}
bo_anh_mo = None
if ANH_MO.is_file():
    ma_mo = {r['ma_icao'] for r in csv.DictReader(open(ANH_MO, encoding='utf-8-sig')) if r['ma_icao']}
    d_mo = [tat_ca[m] for m in ma_mo if m in tat_ca]
    if d_mo: bo_anh_mo = pc(d_mo) | {'so_icao_trong_bo': len(ma_mo)}

# ---- B: chiều dài tham chiếu ----
dB, dai_lon = [], []
co_toa_do = tong = 0
for ident, rs in rw.items():
    for r in rs:
        L_ft = f(r['length_ft'])
        if not L_ft or L_ft <= 0: continue
        tong += 1
        la1, lo1, la2, lo2 = f(r['le_latitude_deg']), f(r['le_longitude_deg']), f(r['he_latitude_deg']), f(r['he_longitude_deg'])
        if None in (la1, lo1, la2, lo2): continue
        co_toa_do += 1
        g = hav(la1, lo1, la2, lo2); L = L_ft * 0.3048
        if g < 100: continue
        dB.append((L - g) / g * 100)
        if L >= 1000: dai_lon.append((L - g) / g * 100)
dB = np.array(dB); dl = np.array(dai_lon)
rB = {'so_duong_bang': tong, 'co_toa_do_hai_dau': co_toa_do, 'ty_le_co_toa_do_%': round(co_toa_do / tong * 100, 1),
      'lech_tuong_doi_%_tat_ca': {k: round(v, 2) for k, v in pc(np.abs(dB)).items() if k != 'n'} | {'n': int(len(dB))},
      'lech_tuong_doi_%_duong_bang_tren_1000m': {k: round(v, 2) for k, v in pc(np.abs(dl)).items() if k != 'n'} | {'n': int(len(dl))},
      'lech_co_dau_trung_vi_%': round(float(np.median(dB)), 2)}

kq = {'A_sai_so_muc_D_m': rA, 'A_rieng_cho_ICAO_trong_bo_anh_mo_m': bo_anh_mo, 'B_tham_chieu_duong_bang': rB}
print(json.dumps(kq, ensure_ascii=False, indent=1))
(AQUI / 'ket_qua_thi_nghiem.json').write_text(json.dumps(kq, ensure_ascii=False, indent=1), encoding='utf-8')
