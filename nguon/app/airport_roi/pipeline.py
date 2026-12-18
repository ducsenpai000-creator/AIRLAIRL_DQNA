"""Image -> ROI polygon + runway / taxiway polygons (pixel coordinates of the input image)."""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

from airport_roi.geo import read_image
from airport_roi.infer import CLASSES, OnnxModel, predict_scene
from airport_roi.roi import THR, mask_polygons, postprocess_zone, straighten
from airport_roi.strips import strips

STRIP_CFG = {"runway": dict(work=2048, min_len_w=2.5), "taxiway": dict(work=1024, min_len_w=1.5)}
VERSION = "bench_v1"


class AirportLabeler:
    def __init__(self, model_path: str, providers: list[str] | None = None, model=None) -> None:
        self.model = model if model is not None else OnnxModel(model_path, providers)

    def label(self, image: np.ndarray, gsd_m: float | None = None, image_id: str = "") -> dict:
        """image: (H, W, 3) uint8 RGB. gsd_m: metres per pixel if known (else 4 scales are averaged)."""
        H, W = image.shape[:2]
        maps = predict_scene(self.model, image, gsd_m)
        P = {k: cv2.resize(maps[i].astype(np.float32) / 255.0, (W, H), interpolation=cv2.INTER_LINEAR)
             for i, k in enumerate(CLASSES)}
        roi = straighten(postprocess_zone(P["zone"]))
        out = {"id": image_id, "model": VERSION, "crs": "pixel", "width": W, "height": H,
               "gsd_m": gsd_m, "gsd_known": bool(gsd_m), "polygons": mask_polygons(roi)}
        for k in ("runway", "taxiway"):
            out[k] = strips((P[k] >= THR) & roi, **STRIP_CFG[k])[1]
        out["roi_frac_pct"] = round(float(roi.mean()) * 100, 1)
        out["uncertain_pct"] = round(float(((P["zone"] > 0.3) & (P["zone"] < 0.7)).mean()) * 100, 1)
        return out

    def label_file(self, path: str, gsd_m: float | None = None) -> dict:
        img, geo_gsd = read_image(path)
        return self.label(img, gsd_m or geo_gsd, Path(path).stem)
