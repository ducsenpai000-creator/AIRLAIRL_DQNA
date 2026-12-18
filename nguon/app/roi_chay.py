"""Chạy mô hình ROI sân bay cho một ảnh (gọi bởi roi_model.py bằng Python có onnxruntime). Ghi kết quả JSON ra tệp.
Dùng: roi_chay.py <thư mục chứa airport_roi> <model.onnx> <ảnh> <kết quả.json> <m/px hoặc 0> <gpu|cpu>"""
import json, sys, time
from pathlib import Path
ma, model, anh, ra = Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]
gsd = float(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5] != "0" else None
gpu = len(sys.argv) > 6 and sys.argv[6] == "gpu"
sys.path.insert(0, str(ma))
from airport_roi import AirportLabeler
t = time.time()
lab = AirportLabeler(model, None if gpu else ["CPUExecutionProvider"])        # None = mọi bộ xử lý có sẵn (CUDA, DirectML), cuối cùng là CPU
res = lab.label_file(anh, gsd)
res["giay"] = round(time.time() - t, 1)
res["bo_xu_ly"] = {"DmlExecutionProvider": "GPU (DirectML)", "CUDAExecutionProvider": "GPU (CUDA)"}.get(lab.model.provider, "CPU")
Path(ra).write_text(json.dumps(res), encoding="utf-8")
