"""Thay thế tối thiểu cho PyTorch: mã xử lý chỉ cần vài tên này khi mô hình chạy bằng ONNX."""
class _T:
    def __init__(self, *a, **k): self.type = "cpu"
Tensor = dtype = object
bfloat16 = float16 = float32 = None
device = _T
class cuda:
    is_available = staticmethod(lambda: False)
    empty_cache = staticmethod(lambda: None)
def inference_mode():
    return lambda f: f
