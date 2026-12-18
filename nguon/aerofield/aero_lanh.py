"""Trình khởi động tiến trình nền AeroField (dùng thay cho chạy thẳng src/infer_v3_offline.py):
    python aero_lanh.py <thư_mục_AeroFieldNet_v3_Embed> [các tham số của infer_v3_offline.py, ví dụ --worker --bundle-dir models --r6-refine]
Việc thêm so với chạy thẳng, không cần sửa mã AeroField:
  - GPU trên Windows (DirectML, mọi card DX12: NVIDIA, AMD, Intel): máy có hai card (tích hợp + rời) thì chọn card hiệu năng cao ("high_performance").
  - GPU trên Mac (CoreML): chạy trên GPU của máy, không có hoặc lỗi thì CPU.
  - Tạo phiên chạy bằng GPU thất bại (driver lỗi, thiếu bộ nhớ video...) thì tự quay về CPU thay vì dừng.
  - Biến AIRLABEL_AERO_CPU=1: ép chạy CPU (app đặt khi người dùng tắt GPU hoặc GPU đã lỗi).
macOS và Windows bản CPU: engine không có GPU để chọn nên chạy CPU như bình thường."""
import os
import runpy
import sys

import onnxruntime as ort

_BUON_CPU = os.environ.get("AIRLABEL_AERO_CPU") == "1"
_Goc = ort.InferenceSession
GPU_LOI = []          # các lần GPU thất bại (ghi ra stderr cho dễ tra)


def _ten(p):
    return p if isinstance(p, str) else p[0]


class _Phien(_Goc):
    def __init__(self, path_or_bytes, sess_options=None, providers=None, provider_options=None, **kw):
        ds = list(providers or [])
        if _BUON_CPU:
            ds = [p for p in ds if _ten(p) == "CPUExecutionProvider"] or ["CPUExecutionProvider"]
        elif any(_ten(p) == "DmlExecutionProvider" for p in ds):
            ds = [("DmlExecutionProvider", {"performance_preference": "high_performance"}) if _ten(p) == "DmlExecutionProvider" else p for p in ds]
        elif sys.platform == "darwin" and "CoreMLExecutionProvider" in ort.get_available_providers() and all(_ten(p) == "CPUExecutionProvider" for p in ds):
            # Mac: GPU của chip Apple / Intel qua CoreML (engine AeroField chỉ biết CUDA và DirectML nên ta thêm vào đây); lỗi thì chạy CPU ở phần except bên dưới
            dd, _, dv = (os.environ.get("AIRLABEL_AERO_COREML") or "MLProgram,CPUAndGPU").partition(",")      # cấu hình đã kiểm khớp CPU trên Mac cùng dòng (app lấy từ mac_gpu.json)
            op = {"ModelFormat": dd or "MLProgram", "MLComputeUnits": dv or "CPUAndGPU"}
            if os.environ.get("AIRLABEL_AERO_CACHE"):
                op["ModelCacheDirectory"] = os.environ["AIRLABEL_AERO_CACHE"]       # lưu bản đã biên dịch: các lần chạy sau nạp nhanh
            ds = [("CoreMLExecutionProvider", op), "CPUExecutionProvider"]
        try:
            super().__init__(path_or_bytes, sess_options=sess_options, providers=ds, **kw)
        except Exception as e:
            if all(_ten(p) == "CPUExecutionProvider" for p in ds):
                raise
            GPU_LOI.append(repr(e)[:300]); sys.stderr.write(f"[aero_lanh] GPU lỗi, chạy CPU: {e!r}\n"); sys.stderr.flush()
            super().__init__(path_or_bytes, sess_options=sess_options, providers=["CPUExecutionProvider"], **kw)


ort.InferenceSession = _Phien
d = sys.argv[1]
sys.argv = [os.path.join(d, "src", "infer_v3_offline.py")] + sys.argv[2:]
sys.path.insert(0, d)
runpy.run_path(sys.argv[0], run_name="__main__")
