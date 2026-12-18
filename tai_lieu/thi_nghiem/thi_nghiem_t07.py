"""Thí nghiệm hiệu chuẩn ngưỡng T07 (ảnh gần giống): băm cảm nhận dHash 64 bit, ngưỡng khoảng cách Hamming <= 8 (DQNA_NGUONG.trung_gan trong 25_dqna_nhan_anh.js).
- Cài đặt Python dưới đây làm lại đúng thuật toán của app (thu nhỏ cạnh dài 512 px, mức xám 0.299/0.587/0.114, lưới 9x8 trung bình ô, bit = ô trái sáng hơn ô phải).
- Khác cảnh: khoảng cách giữa MỌI cặp ảnh khác nhau của thư mục ảnh thật. Ngưỡng tốt khi các cặp khác cảnh gần như luôn lớn hơn ngưỡng.
- Cùng cảnh: mỗi ảnh qua các biến đổi thường gặp (JPEG chất lượng 50/70/85/95, thu nhỏ còn 50%, làm mờ nhẹ, cắt bỏ 3% viền, tăng/giảm sáng). Ngưỡng tốt khi các bản biến đổi vẫn <= ngưỡng.
Chạy: python thi_nghiem_t07.py <thư mục ảnh png/jpg> [số ảnh tối đa]      Ghi kết quả ra ket_qua_t07.json"""
import io, itertools, json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

THU_MUC = Path(sys.argv[1]); TOI_DA = int(sys.argv[2]) if len(sys.argv) > 2 else 60
NGUONG = 8


def dhash(im):
    im = im.convert('RGB'); W, H = im.size; s = min(1, 512 / max(W, H)); w, h = max(3, round(W * s)), max(3, round(H * s))
    a = np.asarray(im.resize((w, h), Image.LANCZOS), dtype=np.float64)
    g = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
    c = np.zeros((8, 9))
    for y in range(8):
        for x in range(9):
            x0, x1 = int(x * w / 9), max(int(x * w / 9) + 1, int((x + 1) * w / 9)); y0, y1 = int(y * h / 8), max(int(y * h / 8) + 1, int((y + 1) * h / 8))
            c[y, x] = g[y0:y1, x0:x1].mean()
    return int(''.join('1' if c[y, x] > c[y, x + 1] else '0' for y in range(8) for x in range(8)), 2)


ham = lambda a, b: bin(a ^ b).count('1')
dsf = sorted(p for p in THU_MUC.iterdir() if p.suffix.lower() in ('.png', '.jpg', '.jpeg', '.tif', '.tiff'))
dsf = dsf[::max(1, len(dsf) // TOI_DA)][:TOI_DA]
anh = {p.stem: Image.open(p).convert('RGB') for p in dsf}
H = {k: dhash(v) for k, v in anh.items()}

kc = [(ham(H[a], H[b]), a, b) for a, b in itertools.combinations(H, 2)]
d_khac = np.array([k[0] for k in kc])
gan = sorted(kc)[:5]

def jpeg(q):
    def f(im): b = io.BytesIO(); im.save(b, 'JPEG', quality=q); return Image.open(b)
    return f
BIEN_DOI = {'jpeg_q95': jpeg(95), 'jpeg_q85': jpeg(85), 'jpeg_q70': jpeg(70), 'jpeg_q50': jpeg(50),
            'thu_nho_50%': lambda im: im.resize((im.width // 2, im.height // 2), Image.BILINEAR),
            'lam_mo_nhe': lambda im: im.filter(ImageFilter.GaussianBlur(2)),
            'cat_3%_vien': lambda im: im.crop((int(im.width * .03), int(im.height * .03), int(im.width * .97), int(im.height * .97))),
            'sang_+15%': lambda im: ImageEnhance.Brightness(im).enhance(1.15), 'sang_-15%': lambda im: ImageEnhance.Brightness(im).enhance(0.85)}
BIEN_DOI['cat_1%_vien'] = lambda im: im.crop((int(im.width * .01), int(im.height * .01), int(im.width * .99), int(im.height * .99)))
BIEN_DOI['cat_6%_vien'] = lambda im: im.crop((int(im.width * .06), int(im.height * .06), int(im.width * .94), int(im.height * .94)))
kq_bd, tat_ca_cung = {}, {}
for ten, f in BIEN_DOI.items():
    d = np.array([ham(H[k], dhash(f(v))) for k, v in anh.items()]); tat_ca_cung[ten] = d
    kq_bd[ten] = {'trung_vi': float(np.median(d)), 'max': int(d.max()), 'ty_le_<=nguong_%': round(float((d <= NGUONG).mean() * 100), 1)}
quet = {str(n): {'cap_khac_canh_bi_nham': int((d_khac <= n).sum()), 'ty_le_nham_%': round(float((d_khac <= n).mean() * 100), 3),
                 **{t: round(float((d <= n).mean() * 100), 1) for t, d in tat_ca_cung.items() if t.startswith('cat_') or t in ('jpeg_q50', 'thu_nho_50%')}} for n in (4, 6, 8, 10, 12, 14, 16)}

kq = {'so_anh': len(H), 'so_cap_khac_canh': len(kc), 'khac_canh': {'min': int(d_khac.min()), 'p1': float(np.percentile(d_khac, 1)), 'p5': float(np.percentile(d_khac, 5)), 'trung_vi': float(np.median(d_khac)),
      'so_cap_<=4': int((d_khac <= NGUONG).sum()), 'ty_le_nham_%': round(float((d_khac <= NGUONG).mean() * 100), 4)},
      '5_cap_gan_nhat': [[a, b, k] for k, a, b in gan], 'cung_canh_sau_bien_doi': kq_bd, 'quet_nguong': quet}
print(json.dumps(kq, ensure_ascii=False, indent=1))
Path(__file__).with_name('ket_qua_t07.json').write_text(json.dumps(kq, ensure_ascii=False, indent=1), encoding='utf-8')
# đối chiếu với giá trị băm do app tính (nếu truyền: python thi_nghiem_t07.py <thư mục> 60 that_1=595818cfcb0b2ea2)
for kv in sys.argv[3:]:
    k, v = kv.split('=')
    f = next((p for p in THU_MUC.iterdir() if p.stem == k), None)
    if f:
        h = dhash(Image.open(f))
        print(f'đối chiếu {k}: Python {h:016x} · app {v} · khoảng cách {ham(h, int(v, 16))}/64')
