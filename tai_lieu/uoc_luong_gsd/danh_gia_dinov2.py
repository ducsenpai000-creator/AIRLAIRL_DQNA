"""Đánh giá vector đặc trưng đóng băng của DINOv2 (small/base/large) cho ước lượng GSD: chỉ khớp đầu hồi quy Ridge, KHÔNG huấn luyện lại mô hình lớn.
Cùng quy ước với huan_luyen.py: đánh giá chéo 5 phần theo nhóm ảnh nguồn, trung vị theo bộ 5 mảnh."""
import sys, numpy as np
from sklearn.linear_model import RidgeCV
from sklearn.model_selection import GroupKFold
from sklearn.preprocessing import StandardScaler
from scipy.stats import spearmanr
HANG = [1.0, 1.5, 2.5]; H = lambda g: np.searchsorted(HANG, g, side='right')
for ten in sys.argv[1:]:
    D = np.load(f'emb_{ten}.npz', allow_pickle=True); E, gsd, nhom, ids = D['E'], D['gsd'], D['nhom'], D['id']; y = np.log10(gsd)
    ap = np.array([n.split(':')[0] + ':' + n.split(':')[1][:4] if n.split(':')[0] != 'GanThu' else 'GanThu' for n in nhom]); bo = np.array([i.rsplit('_', 1)[0] for i in ids])
    P = np.zeros(len(E))
    for tr, te in GroupKFold(n_splits=5).split(E, y, ap):
        sc = StandardScaler().fit(E[tr]); m = RidgeCV(alphas=np.logspace(0, 5, 11)).fit(sc.transform(E[tr]), y[tr]); P[te] = m.predict(sc.transform(E[te]))
    ub = np.unique(bo); gp = np.array([np.median(P[bo == b]) for b in ub]); gt = np.array([y[bo == b][0] for b in ub]); kk = np.array([float(b.split('_')[1]) for b in ub])
    def tom(et, m):
        e = np.abs(10 ** gp[m] / 10 ** gt[m] - 1)
        return f'{et:18} n={m.sum():3} | sai số trung vị {np.median(e) * 100:5.1f}% | ±30%: {np.mean(e < .3) * 100:3.0f}% | ±50%: {np.mean(e < .5) * 100:3.0f}% | đúng hạng {np.mean(H(10 ** gp[m]) == H(10 ** gt[m])) * 100:3.0f}% | Spearman {spearmanr(gt[m], gp[m])[0]:.2f}'
    print(f'== {ten}: {float(D["par"]):.0f} triệu tham số, {float(D["ms"]):.0f} ms/mảnh (CPU 8 luồng), vector {E.shape[1]} chiều')
    print('  ' + tom('toàn bộ', np.ones(len(ub), bool))); print('  ' + tom('ảnh gốc (k=1)', kk == 1))
    nat = kk == 1
    for g0 in [0.2, 0.3, 0.6]:
        s = nat & np.isclose(10 ** gt, g0, atol=.011)
        if s.sum(): print(f'     gốc {g0} m: n={s.sum():2} dự đoán p10/p50/p90 = {np.percentile(10 ** gp[s], [10, 50, 90]).round(2)}')
