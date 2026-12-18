"""Tiled full-scene inference with ONNX Runtime (same maths as baseline/bench_infer.py)."""

from __future__ import annotations

import cv2
import numpy as np

CLASSES = ("zone", "runway", "taxiway", "apron", "road", "building", "aircraft")  # model output channels
UNKNOWN_GSD_GRID = (0.8, 1.3, 2.0, 3.0)  # GSD unknown: run at these and average
TARGET_GSD_M = 4.0
TILE, STRIDE = 1024, 768
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


class OnnxModel:
    """Callable: (1, 3, 1024, 1024) float32 -> (1, 7, 1024, 1024) probabilities."""

    def __init__(self, path: str, providers: list[str] | None = None) -> None:
        import onnxruntime as ort
        if hasattr(ort, "preload_dlls"):  # load CUDA/cuDNN from the nvidia-* pip wheels if present
            try:
                ort.preload_dlls()
            except Exception:
                pass
        avail = ort.get_available_providers()
        want = providers or ["CUDAExecutionProvider", "DmlExecutionProvider", "CPUExecutionProvider"]
        self.sess = ort.InferenceSession(path, providers=[p for p in want if p in avail])
        self.inp = self.sess.get_inputs()[0]
        self.half = "float16" in self.inp.type

    @property
    def provider(self) -> str:
        return self.sess.get_providers()[0]

    def __call__(self, x: np.ndarray) -> np.ndarray:
        if self.half:
            x = x.astype(np.float16)
        return self.sess.run(None, {self.inp.name: x})[0].astype(np.float32)


def _window(tile: int) -> np.ndarray:
    w1 = np.hanning(tile).astype(np.float32) + 1e-3
    return np.outer(w1, w1)


def predict_maps(model, image: np.ndarray, gsd_m: float, out_hw: tuple[int, int]) -> np.ndarray:
    """image (H, W, 3) uint8 RGB -> (7, oh, ow) float32 probabilities."""
    h0, w0 = image.shape[:2]
    sc = gsd_m / TARGET_GSD_M
    img = cv2.resize(image[:, :, :3], (max(32, round(w0 * sc)), max(32, round(h0 * sc))),
                     interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_LINEAR)
    h, w = img.shape[:2]
    H, W = max(h, TILE), max(w, TILE)
    canvas = np.zeros((H, W, 3), np.uint8)
    canvas[:h, :w] = img
    ys = list(range(0, H - TILE + 1, STRIDE)) or [0]
    xs = list(range(0, W - TILE + 1, STRIDE)) or [0]
    if ys[-1] + TILE < H:
        ys.append(H - TILE)
    if xs[-1] + TILE < W:
        xs.append(W - TILE)
    acc = np.zeros((len(CLASSES), H, W), np.float32)
    wacc = np.zeros((H, W), np.float32)
    win = _window(TILE)
    for y in ys:
        for x in xs:
            t = (canvas[y: y + TILE, x: x + TILE].astype(np.float32) / 255.0 - MEAN) / STD
            p = model(np.ascontiguousarray(t.transpose(2, 0, 1))[None])[0]
            acc[:, y: y + TILE, x: x + TILE] += p * win
            wacc[y: y + TILE, x: x + TILE] += win
    prob = (acc / np.maximum(wacc, 1e-6))[:, :h, :w]
    oh, ow = out_hw
    return np.stack([cv2.resize(c, (ow, oh), interpolation=cv2.INTER_LINEAR) for c in prob])


def predict_scene(model, image: np.ndarray, gsd_m: float | None, frame_max: int = 1280) -> np.ndarray:
    """uint8 maps (7, fh, fw) on a frame with the native aspect ratio and longest side frame_max."""
    h0, w0 = image.shape[:2]
    f = min(1.0, frame_max / max(h0, w0))
    hw = (max(1, round(h0 * f)), max(1, round(w0 * f)))
    if gsd_m:
        p = predict_maps(model, image, gsd_m, hw)
    else:
        p = np.mean([predict_maps(model, image, g, hw) for g in UNKNOWN_GSD_GRID], 0)
    return np.round(np.clip(p, 0, 1) * 255).astype(np.uint8)
