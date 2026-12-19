"""Huấn luyện mô hình nhẹ ước lượng log10(GSD) từ 20 đặc trưng FFT + biên; đánh giá chéo theo nhóm ảnh nguồn; xuất trọng số JSON cho tool."""
import sys, json, numpy as np
from sklearn.linear_model import Ridge
from sklearn.neural_network import MLPRegressor
from sklearn.model_selection import GroupKFold
from sklearn.preprocessing import StandardScaler
sys.path.insert(0, '.'); import gsdfeat
D = np.load(sys.argv[1], allow_pickle=True); OUT = sys.argv[2]
F, gsd, nhom, k, ids = D['F'], D['gsd'], D['nhom'], D['k'], D['id']
y = np.log10(gsd); print('mảnh', len(F), '| nhóm nguồn', len(set(nhom)), '| GSD', gsd.min().round(3), '→', gsd.max().round(2))
ap = np.array([n.split(':')[0] + ':' + n.split(':')[1][:4] if n.split(':')[0] != 'GanThu' else 'GanThu' for n in nhom])   # nhóm theo sân bay/loạt ảnh
bo = np.array([i.rsplit('_', 1)[0] for i in ids])                                  # một bộ = 5 mảnh cùng ảnh nguồn và cùng k
HANG = [1.0, 1.5, 2.5]
hang = lambda g: np.searchsorted(HANG, g, side='right')                            # 0 siêu nét, 1 nét, 2 trung bình, 3 out nét
def danh_gia(ten, mk):
    P = np.zeros(len(F))
    for tr, te in GroupKFold(n_splits=5).split(F, y, ap):
        sc = StandardScaler().fit(F[tr]); m = mk().fit(sc.transform(F[tr]), y[tr]); P[te] = m.predict(sc.transform(F[te]))
    # trung vị theo bộ 5 mảnh
    ub = np.unique(bo); gp = np.array([np.median(P[bo == b]) for b in ub]); gt = np.array([y[bo == b][0] for b in ub])
    sai = np.abs(10 ** gp / 10 ** gt - 1)
    print(f'{ten:28} sai số tương đối trung vị {np.median(sai) * 100:5.1f}% | trong ±30%: {np.mean(sai < .3) * 100:5.1f}% | ±50%: {np.mean(sai < .5) * 100:5.1f}% | đúng hạng GSD: {np.mean(hang(10 ** gp) == hang(10 ** gt)) * 100:5.1f}% | n={len(ub)}')
    return gp, gt, ub
from sklearn.dummy import DummyRegressor
danh_gia('Mốc: đoán hằng số', lambda: DummyRegressor())
for a in [0.1, 1, 10]: danh_gia(f'Ridge alpha={a}', lambda a=a: Ridge(alpha=a))
from sklearn.ensemble import GradientBoostingRegressor
danh_gia('Mốc: GBM 150 cây (không xuất)', lambda: GradientBoostingRegressor(n_estimators=150, max_depth=3, random_state=0))
for h in [(8,), (16,), (16, 8)]: danh_gia(f'MLP {h}', lambda h=h: MLPRegressor(hidden_layer_sizes=h, alpha=1e-2, max_iter=3000, random_state=0))
if len(sys.argv) > 3:
    kind = sys.argv[3]; sc = StandardScaler().fit(F)
    if kind == 'ridge':
        m = Ridge(alpha=1).fit(sc.transform(F), y); mo = {'loai': 'ridge', 'w': m.coef_.tolist(), 'b': float(m.intercept_)}
    else:
        h = tuple(int(x) for x in kind.split('-')); m = MLPRegressor(hidden_layer_sizes=h, alpha=1e-2, max_iter=3000, random_state=0).fit(sc.transform(F), y)
        mo = {'loai': 'mlp', 'lop': [{'w': W.T.tolist(), 'b': b.tolist()} for W, b in zip(m.coefs_, m.intercepts_)]}
    mo.update({'ten': gsdfeat.TEN, 'mean': sc.mean_.tolist(), 'std': sc.scale_.tolist(), 'mau': 256,
               'ghi_chu': 'Mô hình nhẹ ước lượng log10(GSD m/pixel) từ đặc trưng FFT + biên của mảnh 256x256; huấn luyện trên GeoTIFF thật hạ mẫu (IGN, PNOA, NAIP, AIR); chỉ để ước lượng thô.'})
    json.dump(mo, open(OUT, 'w'), separators=(',', ':'))
    import os; print('đã xuất', OUT, os.path.getsize(OUT), 'byte')
