"""Kiến trúc lai: (a) ghép vector đặc trưng của nhiều mô hình đóng băng (+ 20 đặc trưng FFT/biên thủ công) rồi khớp một đầu Ridge;
(b) trung bình kết quả dự đoán (late fusion) của nhiều mô hình. Cùng quy ước đánh giá chéo theo nhóm ảnh nguồn, trung vị theo bộ 5 mảnh."""
import sys, numpy as np
from sklearn.linear_model import RidgeCV
from sklearn.neural_network import MLPRegressor
from sklearn.model_selection import GroupKFold
from sklearn.preprocessing import StandardScaler
from scipy.stats import spearmanr
SC = '<thu_muc_du_lieu>'
HANG = [1.0, 1.5, 2.5]; Hg = lambda g: np.searchsorted(HANG, g, side='right')
base = np.load(SC + 'emb_dinov2-small.npz', allow_pickle=True); gsd, nhom, ids = base['gsd'], base['nhom'], base['id']; y = np.log10(gsd)
ap = np.array([n.split(':')[0] + ':' + n.split(':')[1][:4] if n.split(':')[0] != 'GanThu' else 'GanThu' for n in nhom]); bo = np.array([i.rsplit('_', 1)[0] for i in ids])
EMB = {}; INFO = {}
def nap(ten):
    D = np.load(SC + f'emb_{ten}.npz', allow_pickle=True); assert (D['id'] == ids).all(); EMB[ten] = D['E']; INFO[ten] = (float(D['par']), float(D['ms']))
for t in ['dinov2-small', 'dinov2-base', 'dinov2-large', 'clip-vit-b16', 'vit-base-in21k', 'swin-tiny', 'resnet-50', 'convnext-tiny', 'efficientnet-b0', 'mobilenet-v2', 'convnext-base', 'dinov2-with-registers-base']:
    try: nap(t)
    except Exception: pass
F = np.load(SC + 'feat224.npz', allow_pickle=True)['F']; EMB['tay'] = F; INFO['tay'] = (0.0003, 3.0)
def cv(blocks, mk, w=None):
    P = np.zeros(len(y)); w = w or [1.0] * len(blocks)
    for tr, te in GroupKFold(n_splits=5).split(y, y, ap):
        A, B = [], []
        for t, wi in zip(blocks, w):
            sc = StandardScaler().fit(EMB[t][tr]); s = wi / np.sqrt(EMB[t].shape[1]); A.append(sc.transform(EMB[t][tr]) * s); B.append(sc.transform(EMB[t][te]) * s)
        P[te] = mk().fit(np.hstack(A), y[tr]).predict(np.hstack(B))
    return P
ridge = lambda: RidgeCV(alphas=np.logspace(-4, 2, 13))
mlp = lambda: MLPRegressor(hidden_layer_sizes=(16,), alpha=1e-2, max_iter=3000, random_state=0)
def tom(ten, P, par, ms):
    ub = np.unique(bo); gp = np.array([np.median(P[bo == b]) for b in ub]); gt = np.array([y[bo == b][0] for b in ub]); kk = np.array([float(b.split('_')[1]) for b in ub]); nat = kk == 1
    e = np.abs(10 ** gp / 10 ** gt - 1); en = e[nat]
    print(f'{ten:52} | {par:6.1f}M | {ms:5.0f}ms | toàn bộ: sai số {np.median(e) * 100:5.1f}% ±30% {np.mean(e < .3) * 100:3.0f}% ±50% {np.mean(e < .5) * 100:3.0f}% ρ {spearmanr(gt, gp)[0]:.2f} | gốc k=1: sai số {np.median(en) * 100:5.1f}% ±30% {np.mean(en < .3) * 100:3.0f}% ±50% {np.mean(en < .5) * 100:3.0f}% ρ {spearmanr(gt[nat], gp[nat])[0]:.2f}')
    return np.median(e), np.median(en)
if __name__ == '__main__':
    OOF = {}
    print('== ĐƠN LẺ (đóng băng + đầu Ridge); "tay" = 20 đặc trưng thủ công + MLP 16 nút')
    for t in ['tay'] + [x for x in EMB if x != 'tay']:
        OOF[t] = cv([t], mlp if t == 'tay' else ridge); tom(t, OOF[t], *INFO[t])
    top = sorted([t for t in EMB if t != 'tay'], key=lambda t: np.median(np.abs(10 ** np.array([np.median(OOF[t][bo == b]) for b in np.unique(bo)]) / 10 ** np.array([y[bo == b][0] for b in np.unique(bo)]) - 1)))[:4]
    print('top 4 theo sai số trung vị toàn bộ:', top)
    print('== LAI A: GHÉP vector đặc trưng (mỗi khối chuẩn hóa, chia căn bậc hai số chiều) + Ridge')
    combos = [[top[0], top[1]], [top[0], top[1], top[2]], [top[0], 'tay'], [top[0], top[1], 'tay'], [top[0], top[1], top[2], top[3], 'tay'], ['clip-vit-b16', 'dinov2-base'], ['clip-vit-b16', 'dinov2-large'], ['clip-vit-b16', 'dinov2-large', 'tay']]
    seen = set()
    for c in combos:
        if any(t not in EMB for t in c) or tuple(c) in seen: continue
        seen.add(tuple(c)); P = cv(c, ridge); OOF['+'.join(c)] = P; tom('+'.join(c), P, sum(INFO[t][0] for t in c), sum(INFO[t][1] for t in c))
    print('== LAI B: TRUNG BÌNH dự đoán (late fusion) của các mô hình đơn lẻ')
    for c in [[top[0], top[1]], [top[0], top[1], top[2]], [top[0], top[1], top[2], top[3]], [top[0], top[1], 'tay'], [top[0], top[1], top[2], top[3], 'tay'], ['clip-vit-b16', 'dinov2-base', 'dinov2-large']]:
        if any(t not in OOF for t in c): continue
        tom('TB(' + ','.join(c) + ')', np.mean([OOF[t] for t in c], axis=0), sum(INFO[t][0] for t in c), sum(INFO[t][1] for t in c))
