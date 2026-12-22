"""Chạy model ROI hai pha cho một ảnh (gọi bởi roi_model.py bằng Python có onnxruntime). Ghi kết quả JSON ra tệp.
Dùng: roi_chay.py <thư mục app> <thư mục chứa phase1_roi.onnx và phase2_classes.onnx> <ảnh> <kết quả.json> <m/px> <gpu|cpu>"""
import json, sys, time
from pathlib import Path
ma, mo, anh, ra = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
gsd = float(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5] != "0" else None
gpu = len(sys.argv) > 6 and sys.argv[6] == "gpu"
sys.path.insert(0, str(ma))
from airport_hai_pha import AirportDetector, read_image
if not gsd:
    raise SystemExit("model ROI cần biết m/px của ảnh")
t = time.time()
net = AirportDetector(mo, None if gpu else ["CPUExecutionProvider"])       # None = mọi bộ xử lý có sẵn (CUDA, DirectML), cuối cùng là CPU
img, _ = read_image(anh)
r = net.run(img, gsd)
bx = net.class_net.get_providers()[0]
ra_kq = {"model": "ROI hai pha", "width": img.shape[1], "height": img.shape[0], "gsd_m": gsd,
         "polygons": [p["outer"] for p in r["roi"]], **{k: v for k, v in r["classes"].items()},
         "giay": round(time.time() - t, 1),
         "bo_xu_ly": {"DmlExecutionProvider": "GPU (DirectML)", "CUDAExecutionProvider": "GPU (CUDA)"}.get(bx, "CPU")}
Path(ra).write_text(json.dumps(ra_kq), encoding="utf-8")
