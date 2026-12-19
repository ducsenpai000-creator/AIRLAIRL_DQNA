"""Xuất kiến trúc lai tốt nhất (CLIP ViT-B/16 + DINOv2-base + DINOv2-base-registers, đóng băng, + đầu Ridge) thành MỘT file ONNX.
Vào: 'anh' (N,3,224,224) float32, RGB trong [0,1]. Ra: 'lg' (N,) = log10(GSD m/pixel) của từng mảnh.
Đầu Ridge được khớp trên toàn bộ 2.848 mảnh (mô hình lớn không huấn luyện lại). Cách dùng: python xuat_onnx.py <thư_mục_emb_và_manh224> <ra.onnx>"""
import sys, os, numpy as np, torch
from sklearn.linear_model import RidgeCV
from sklearn.preprocessing import StandardScaler
from transformers import AutoModel, CLIPVisionModel
SC, OUT = sys.argv[1], sys.argv[2]
TEN = ['clip-vit-b16', 'dinov2-base', 'dinov2-with-registers-base']
E = [np.load(f'{SC}/emb_{t}.npz', allow_pickle=True) for t in TEN]
assert all((e['id'] == E[0]['id']).all() for e in E); y = np.log10(E[0]['gsd'])
sc = [StandardScaler().fit(e['E']) for e in E]; he = [1 / np.sqrt(e['E'].shape[1]) for e in E]
X = np.hstack([s.transform(e['E']) * h for e, s, h in zip(E, sc, he)])
r = RidgeCV(alphas=np.logspace(-4, 2, 13)).fit(X, y); print('alpha', r.alpha_, '| số chiều', X.shape[1])
W = []; b = float(r.intercept_); o = 0
for s, h, e in zip(sc, he, E):                                                   # gộp chuẩn hóa vào đầu tuyến tính: lg = Σ w·vector + b
    n = e['E'].shape[1]; w = r.coef_[o:o + n] * h / s.scale_; b -= float(w @ s.mean_); W.append(w); o += n
class Lai(torch.nn.Module):
    def __init__(s):
        super().__init__()
        s.clip = CLIPVisionModel.from_pretrained('openai/clip-vit-base-patch16', attn_implementation='eager')
        s.dino = AutoModel.from_pretrained('facebook/dinov2-base', attn_implementation='eager')
        s.reg = AutoModel.from_pretrained('facebook/dinov2-with-registers-base', attn_implementation='eager')
        t = lambda v: torch.tensor(v, dtype=torch.float32)
        s.register_buffer('m1', t([0.4815, 0.4578, 0.4082]).view(1, 3, 1, 1)); s.register_buffer('s1', t([0.2686, 0.2613, 0.2758]).view(1, 3, 1, 1))
        s.register_buffer('m2', t([0.485, 0.456, 0.406]).view(1, 3, 1, 1)); s.register_buffer('s2', t([0.229, 0.224, 0.225]).view(1, 3, 1, 1))
        for i, w in enumerate(W): s.register_buffer(f'w{i}', t(w))
        s.b = b
    def forward(s, anh):
        x1 = (anh - s.m1) / s.s1; x2 = (anh - s.m2) / s.s2; lg = s.b
        for i, (m, x) in enumerate([(s.clip, x1), (s.dino, x2), (s.reg, x2)]):
            h = m(pixel_values=x).last_hidden_state
            v = torch.cat([h[:, 0], h[:, 1:].mean(1)], 1)                          # đúng như lúc nhúng: token đầu + trung bình các token còn lại
            lg = lg + v @ getattr(s, f'w{i}')
        return lg
M = Lai().eval()
for m in (M.dino, M.reg):                                                        # đầu vào cố định 224: nội suy vị trí một lần rồi đóng cứng (ONNX không có bicubic khử răng cưa)
    emb = m.embeddings; n = (224 // 14) ** 2 + 1
    with torch.no_grad(): pos = emb.interpolate_pos_encoding(torch.zeros(1, n, m.config.hidden_size), 224, 224).clone()
    emb.interpolate_pos_encoding = lambda e, h, w, _p=pos: _p
D = np.load(f'{SC}/manh224.npz', allow_pickle=True)['X']
thu = torch.from_numpy(D[::400]).permute(0, 3, 1, 2).float() / 255
with torch.no_grad(): a = M(thu).numpy()
ref = r.predict(X[::400]); print('torch so với vector đã lưu, lệch tối đa (log10):', float(np.abs(a - ref).max()))
with torch.no_grad():
    torch.onnx.export(M, thu[:2], OUT, input_names=['anh'], output_names=['lg'], dynamic_axes={'anh': {0: 'n'}, 'lg': {0: 'n'}}, opset_version=17, dynamo=False)
import onnxruntime as ort
o = ort.InferenceSession(OUT, providers=['CPUExecutionProvider']).run(None, {'anh': thu.numpy()})[0]
print('onnx so với torch, lệch tối đa:', float(np.abs(o - a).max()), '| dung lượng MB:', round(os.path.getsize(OUT) / 1e6))
