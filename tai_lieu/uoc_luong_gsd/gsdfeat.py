"""Đặc trưng ước lượng GSD (FFT + biên) cho mảnh ảnh 256x256. Phiên bản JS tương ứng nằm trong nguon/airlabel_src/25_dqna_nhan_anh.js (hàm gsdDacTrung);
hai bản phải cho cùng kết quả (kiểm tra bằng so_khop_js.mjs). Chỉ dùng numpy."""
import numpy as np
N = 256
TEN = [f'fft{j}' for j in range(12)] + ['e_mean', 'e_p50', 'e_p90', 'e_p99', 'e_mean2', 'e_mean4', 'lap1', 'lap2']
_hann = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(N) / N)
_w2 = _hann[:, None] * _hann[None, :]
_fu = np.where(np.arange(N) < N // 2, np.arange(N), np.arange(N) - N).astype(np.float64)
_r = np.sqrt(_fu[:, None] ** 2 + _fu[None, :] ** 2) / N                          # chu kỳ trên mỗi pixel
_edges = (2.0 / N) * 2.0 ** (np.arange(13) / 2.0)                                # 12 dải nửa quãng tám từ 2/256 đến 0,5
_bin = np.full((N, N), -1, dtype=np.int64)
for j in range(12): _bin[(_r >= _edges[j]) & (_r < _edges[j + 1])] = j

def xam(rgb):                                                                    # rgb: (...,3) giá trị 0–255
    return 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]

def _sobel(g):
    gx = (g[:-2, 2:] + 2 * g[1:-1, 2:] + g[2:, 2:]) - (g[:-2, :-2] + 2 * g[1:-1, :-2] + g[2:, :-2])
    gy = (g[2:, :-2] + 2 * g[2:, 1:-1] + g[2:, 2:]) - (g[:-2, :-2] + 2 * g[:-2, 1:-1] + g[:-2, 2:])
    return np.sqrt(gx * gx + gy * gy)

def _lapvar(g):
    l = 4 * g[1:-1, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:] - g[:-2, 1:-1] - g[2:, 1:-1]
    return float(np.mean(l * l) - np.mean(l) ** 2)

def _ha(g):                                                                      # hạ mẫu 2×2 bằng trung bình
    return (g[0::2, 0::2] + g[1::2, 0::2] + g[0::2, 1::2] + g[1::2, 1::2]) / 4.0

def dac_trung(g):
    g = np.asarray(g, dtype=np.float64); s = float(g.std()); out = []
    P = np.abs(np.fft.fft2((g - g.mean()) * _w2)) ** 2
    m = _bin >= 0; tot = np.log10(P[m].mean() + 1e-9)
    for j in range(12): out.append(np.log10(P[_bin == j].mean() + 1e-9) - tot)
    gn = _sobel(g) / (s + 1e-6); a = np.sort(gn.ravel()); n = a.size
    out += [np.log10(a.mean() + 1e-6)] + [np.log10(a[int(p * (n - 1))] + 1e-6) for p in (0.5, 0.9, 0.99)]
    g2 = _ha(g); s2 = float(g2.std()); g4 = _ha(g2); s4 = float(g4.std())
    out.append(np.log10((_sobel(g2) / (s2 + 1e-6)).mean() + 1e-6)); out.append(np.log10((_sobel(g4) / (s4 + 1e-6)).mean() + 1e-6))
    out.append(np.log10(_lapvar(g) / (s * s + 1e-6) + 1e-6)); out.append(np.log10(_lapvar(g2) / (s2 * s2 + 1e-6) + 1e-6))
    return np.array(out, dtype=np.float64)
