from __future__ import annotations

import gc
import json
import math
import os
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import cv2
import numpy as np
import rasterio
import torch
from rasterio.enums import Resampling
from rasterio.features import shapes
from rasterio.transform import Affine
from rasterio.windows import Window
from rasterio.windows import transform as window_transform
from shapely.affinity import scale as shp_scale
from shapely.geometry import MultiPolygon, Polygon, shape

from .data.catalog import compute_true_ground_gsd
from .data.gsd_augment import compute_roi_distance_channel, normalize_rgb, resample_to_gsd, to_float_rgb
from .models.phase1_satlas import Phase1SatlasROINet
from .models.phase2_hrnet import Phase2HRNetDetailNet
from .postprocess.polygonize import (
    export_geo_polygons_shapefile,
    export_polygons_shapefile,
    filter_rois_by_phase2,
    merge_infra_priority,
    postprocess_phase2,
    postprocess_roi,
    rasterize_polygons_mask,
    regularize_polygon,
    render_overlay,
    snap_infra_polygons_topology,
)

PER_CLASS_SHP_SPEC = {
    1: {"simplify_px": 2.0, "ortho_angle_deg": 10.0, "adaptive_perim_frac": 0.003, "max_verts": 24},
    2: {"simplify_px": 1.5, "ortho_angle_deg": 8.0, "adaptive_perim_frac": 0.0, "max_verts": None},
    3: {"simplify_px": 1.5, "ortho_angle_deg": 8.0, "adaptive_perim_frac": 0.0, "max_verts": None},
    4: {"simplify_px": 2.0, "ortho_angle_deg": 10.0, "adaptive_perim_frac": 0.001, "max_verts": None},
}


def compute_adaptive_p1_threshold(
    assumed_gsd: float,
    is_fake_gsd: bool,
    thr_low_gsd: float = 0.45,
    thr_high_gsd: float = 0.35,
    gsd_low: float = 0.80,
    gsd_high: float = 1.80,
) -> float:
    if is_fake_gsd:
        return float(thr_high_gsd)
    g = float(assumed_gsd)
    if g <= float(gsd_low):
        return float(thr_low_gsd)
    if g >= float(gsd_high):
        return float(thr_high_gsd)
    t = (g - float(gsd_low)) / max(1e-6, float(gsd_high) - float(gsd_low))
    return float(thr_low_gsd + t * (thr_high_gsd - thr_low_gsd))


def _np_softmax_c(logits: np.ndarray) -> np.ndarray:
    m = np.max(logits, axis=1, keepdims=True)
    e = np.exp(logits - m)
    return e / np.maximum(np.sum(e, axis=1, keepdims=True), 1e-12)


def has_cuda_onnx_provider() -> bool:
    try:
        import onnxruntime as ort

        return "CUDAExecutionProvider" in ort.get_available_providers()
    except Exception:
        return False


@dataclass
class PipelineOutput:
    roi_prob: Optional[np.ndarray]
    roi_mask: np.ndarray
    roi_polygons: List[Polygon]
    infra_mask: np.ndarray
    timing_ms: Dict[str, float]


def _make_gaussian_window(size: int, sigma_frac: float = 0.25) -> np.ndarray:
    coords = np.linspace(-1.0, 1.0, size, dtype=np.float32)
    g1d = np.exp(-(coords ** 2) / (2.0 * (sigma_frac * 2.0) ** 2))
    w = np.outer(g1d, g1d)
    return np.clip(w, 1e-3, 1.0).astype(np.float32)


def _pad_to_multiple(x: torch.Tensor, mult: int = 32) -> Tuple[torch.Tensor, int, int]:
    h, w = x.shape[-2:]
    ph = (mult - h % mult) % mult
    pw = (mult - w % mult) % mult
    if ph > 0 or pw > 0:
        x = torch.nn.functional.pad(x, (0, pw, 0, ph), mode="reflect")
    return x, h, w


def _poly_shift_and_rasterize(
    poly: Polygon,
    x0: int,
    y0: int,
    win_h: int,
    win_w: int,
    scale_x: float = 1.0,
    scale_y: float = 1.0,
) -> np.ndarray:
    local = Polygon(
        [((px - x0) * scale_x, (py - y0) * scale_y) for px, py in poly.exterior.coords],
        [[((px - x0) * scale_x, (py - y0) * scale_y) for px, py in ring.coords] for ring in poly.interiors],
    )
    return rasterize_polygons_mask([local], (win_h, win_w))


def _ensure_rgb_u8(arr: np.ndarray) -> np.ndarray:
    if arr.shape[0] == 1:
        arr = np.repeat(arr, 3, axis=0)
    elif arr.shape[0] > 3:
        arr = arr[:3]
    hwc = np.transpose(arr, (1, 2, 0))
    if hwc.dtype != np.uint8:
        mx = float(np.nanmax(hwc)) if hwc.size else 0.0
        if mx > 255.0:
            hwc = np.clip(hwc / mx * 255.0, 0, 255)
        else:
            hwc = np.clip(hwc, 0, 255)
        hwc = hwc.astype(np.uint8)
    return np.ascontiguousarray(hwc)


def _connected_polygons_from_mask(mask: np.ndarray) -> List[Polygon]:
    m = (mask > 0).astype(np.uint8)
    if not m.any():
        return []
    polys: List[Polygon] = []
    for geom_dict, val in shapes(m, mask=m.astype(bool)):
        if val != 1:
            continue
        g = shape(geom_dict)
        if isinstance(g, Polygon) and not g.is_empty:
            polys.append(g)
        elif isinstance(g, MultiPolygon):
            for sub in g.geoms:
                if isinstance(sub, Polygon) and not sub.is_empty:
                    polys.append(sub)
    return polys


class TwoPhaseAirportPipeline:
    def __init__(
        self,
        phase1_model: Optional[Phase1SatlasROINet] = None,
        phase2_model: Optional[Phase2HRNetDetailNet] = None,
        device: str = "cuda",
        p1_target_gsd: float = 2.0,
        p1_scan_gsd_large: float = 3.5,
        p1_max_upscale: float = 1.25,
        p1_eval_size: int = 768,
        p1_max_side: int = 1024,
        p1_tile_size: int = 1024,
        p1_tile_overlap: float = 0.35,
        p1_tile_batch_size: int = 4,
        p1_hybrid_max_dim: int = 4096,
        p1_threshold: float = 0.35,
        p1_adaptive_threshold: bool = False,
        p1_thr_low_gsd: float = 0.45,
        p1_thr_high_gsd: float = 0.35,
        p1_gsd_low: float = 0.80,
        p1_gsd_high: float = 1.80,
        p1_min_area_ratio: float = 0.01,
        p1_min_area_m2: float = 30000.0,
        p1_opening_radius_m: float = 10.0,
        p1_max_verts: int = 28,
        p1_simplify_px: float = 3.5,
        p1_ortho_deg: float = 10.0,
        p1_adaptive_perim_frac: float = 0.008,
        p1_min_turn_deg: float = 12.0,
        p2_target_gsd: float = 1.0,
        p2_adaptive_large_roi_gsd: bool = True,
        p2_large_roi_span_m: float = 1800.0,
        p2_max_work_gsd: float = 1.50,
        p2_max_upscale: float = 2.0,
        p2_tile_size: int = 640,
        p2_tile_overlap: float = 0.25,
        p2_tile_batch_size: int = 8,
        p2_roi_buffer_px: int = 40,
        p2_dist_scale_px: float = 80.0,
        p2_closing_px: int = 3,
        p2_runway_rect_iou: float = 0.90,
        p2_runway_min_aspect: float = 4.5,
        tta_scales: Sequence[float] = (0.85, 1.0, 1.15),
        p1_tta_scales: Optional[Sequence[float]] = None,
        p2_tta_scales: Optional[Sequence[float]] = None,
        tta_flips: bool = True,
        p1_tta_flips: Optional[bool] = None,
        p2_tta_flips: Optional[bool] = None,
        enable_p2_to_p1_filter: bool = True,
        enable_topo_rules: bool = True,
        avoid_fake_gsd_downscale: bool = True,
        amp_dtype: torch.dtype = torch.bfloat16,
        onnx_dir: Optional[str | Path] = None,
    ) -> None:
        self.device = torch.device(device if (str(device) != "cpu" and torch.cuda.is_available()) else "cpu")
        self.use_onnx = onnx_dir is not None
        self.p1_sess = None
        self.p2_sess = None
        self.p1_input_name = ""
        self.p2_input_name = ""
        self.p1_onnx_hw = (int(p1_tile_size), int(p1_tile_size))
        self.p1 = None
        self.p2 = None

        if self.use_onnx:
            import onnxruntime as ort

            odir = Path(str(onnx_dir))
            p1_path = odir / "phase1_v3_1.onnx"
            p2_path = odir / "phase2_v3_1.onnx"
            if not p1_path.exists() or not p2_path.exists():
                raise FileNotFoundError(f"ONNX files not found in {odir}")
            so = ort.SessionOptions()
            so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            so.intra_op_num_threads = int(os.cpu_count() or 6)
            so.inter_op_num_threads = 1
            use_cuda_ep = self.device.type == "cuda" and has_cuda_onnx_provider()
            providers = ["CUDAExecutionProvider", "CPUExecutionProvider"] if use_cuda_ep else ["CPUExecutionProvider"]
            self.p1_sess = ort.InferenceSession(str(p1_path), sess_options=so, providers=providers)
            self.p2_sess = ort.InferenceSession(str(p2_path), sess_options=so, providers=providers)
            p1_inp = self.p1_sess.get_inputs()[0]
            p2_inp = self.p2_sess.get_inputs()[0]
            self.p1_input_name = str(p1_inp.name)
            self.p2_input_name = str(p2_inp.name)
            sh = p1_inp.shape
            if len(sh) == 4 and isinstance(sh[2], int) and isinstance(sh[3], int):
                self.p1_onnx_hw = (int(sh[2]), int(sh[3]))
            self.backend_runtime = "onnxruntime_cuda" if use_cuda_ep else "onnxruntime_cpu"
        else:
            if phase1_model is None or phase2_model is None:
                raise ValueError("phase1_model and phase2_model are required when onnx_dir is None")
            self.p1 = phase1_model.to(self.device).eval()
            self.p2 = phase2_model.to(self.device).eval()
            self.backend_runtime = "pytorch_bf16" if (self.device.type == "cuda" and amp_dtype == torch.bfloat16) else f"pytorch_{self.device.type}"

        self.p1_target_gsd = float(p1_target_gsd)
        self.p1_scan_gsd_large = float(p1_scan_gsd_large)
        self.p1_max_upscale = max(0.5, float(p1_max_upscale))
        self.p1_eval_size = int(p1_eval_size)
        self.p1_max_side = int(p1_max_side)
        self.p1_tile_size = int(p1_tile_size)
        self.p1_tile_overlap = float(p1_tile_overlap)
        self.p1_tile_batch_size = max(1, int(p1_tile_batch_size))
        self.p1_hybrid_max_dim = int(p1_hybrid_max_dim)
        self.p1_threshold = float(p1_threshold)
        self.p1_adaptive_threshold = bool(p1_adaptive_threshold)
        self.p1_thr_low_gsd = float(p1_thr_low_gsd)
        self.p1_thr_high_gsd = float(p1_thr_high_gsd)
        self.p1_gsd_low = float(p1_gsd_low)
        self.p1_gsd_high = float(p1_gsd_high)
        self.p1_last_thr = float(p1_threshold)
        self.p1_min_area_ratio = float(p1_min_area_ratio)
        self.p1_min_area_m2 = float(p1_min_area_m2)
        self.p1_opening_radius_m = float(p1_opening_radius_m)
        self.p1_max_verts = int(p1_max_verts)
        self.p1_simplify_px = float(p1_simplify_px)
        self.p1_ortho_deg = float(p1_ortho_deg)
        self.p1_adaptive_perim_frac = float(p1_adaptive_perim_frac)
        self.p1_min_turn_deg = float(p1_min_turn_deg)

        self.p2_target_gsd = float(p2_target_gsd)
        self.p2_adaptive_large_roi_gsd = bool(p2_adaptive_large_roi_gsd)
        self.p2_large_roi_span_m = float(p2_large_roi_span_m)
        self.p2_max_work_gsd = float(p2_max_work_gsd)
        self.p2_max_upscale = float(p2_max_upscale)
        self.p2_tile_size = int(p2_tile_size)
        self.p2_tile_overlap = float(p2_tile_overlap)
        self.p2_tile_batch_size = max(1, int(p2_tile_batch_size))
        self.p2_roi_buffer_px = int(p2_roi_buffer_px)
        self.p2_dist_scale_px = float(p2_dist_scale_px)
        self.p2_closing_px = int(p2_closing_px)
        self.p2_runway_rect_iou = float(p2_runway_rect_iou)
        self.p2_runway_min_aspect = float(p2_runway_min_aspect)

        default_scales = list(tta_scales) if tta_scales else [1.0]
        self.tta_scales = default_scales
        self.p1_tta_scales = list(p1_tta_scales) if p1_tta_scales else default_scales
        self.p2_tta_scales = list(p2_tta_scales) if p2_tta_scales else default_scales
        self.tta_flips = bool(tta_flips)
        self.p1_tta_flips = bool(tta_flips if p1_tta_flips is None else p1_tta_flips)
        self.p2_tta_flips = bool(tta_flips if p2_tta_flips is None else p2_tta_flips)

        self.enable_p2_to_p1_filter = bool(enable_p2_to_p1_filter)
        self.enable_topo_rules = bool(enable_topo_rules)
        self.avoid_fake_gsd_downscale = bool(avoid_fake_gsd_downscale)
        self.amp_dtype = amp_dtype

    def _active_p1_threshold(self, assumed_gsd: float) -> float:
        if self.p1_adaptive_threshold:
            thr = compute_adaptive_p1_threshold(
                assumed_gsd=assumed_gsd,
                is_fake_gsd=self._is_fake_gsd(assumed_gsd),
                thr_low_gsd=self.p1_thr_low_gsd,
                thr_high_gsd=self.p1_thr_high_gsd,
                gsd_low=self.p1_gsd_low,
                gsd_high=self.p1_gsd_high,
            )
        else:
            thr = self.p1_threshold
        self.p1_last_thr = float(thr)
        return float(thr)

    def _effective_p2_target_gsd(self, box_h: int, box_w: int, assumed_gsd: float) -> float:
        if self._is_fake_gsd(assumed_gsd) or not self.p2_adaptive_large_roi_gsd:
            return self.p2_target_gsd
        span_m = float(max(box_h, box_w)) * float(assumed_gsd)
        if span_m <= self.p2_large_roi_span_m:
            return self.p2_target_gsd
        scaled = self.p2_target_gsd * (span_m / max(1.0, self.p2_large_roi_span_m))
        return float(min(self.p2_max_work_gsd, max(self.p2_target_gsd, scaled)))

    def _is_fake_gsd(self, assumed_gsd: float) -> bool:
        return self.avoid_fake_gsd_downscale and abs(float(assumed_gsd) - 0.6649) < 0.005

    def _compute_p1_plan(self, orig_h: int, orig_w: int, assumed_gsd: float) -> Tuple[int, int, int, int, bool, float]:
        if self._is_fake_gsd(assumed_gsd):
            sc_base = self.p1_eval_size / float(max(1, max(orig_h, orig_w)))
            bh = max(32, int(round(orig_h * sc_base)))
            bw = max(32, int(round(orig_w * sc_base)))
            return bh, bw, bh, bw, False, -1.0

        sc_target = min(float(assumed_gsd) / max(1e-6, self.p1_target_gsd), self.p1_max_upscale)
        bh = max(64, int(round(orig_h * sc_target)))
        bw = max(64, int(round(orig_w * sc_target)))
        use_hybrid = False
        if max(bh, bw) > 1280:
            use_hybrid = True
            if max(bh, bw) > self.p1_hybrid_max_dim:
                scan_gsd = max(self.p1_target_gsd, self.p1_scan_gsd_large)
                sc_large = float(assumed_gsd) / max(1e-6, scan_gsd)
                bh = max(64, int(round(orig_h * sc_large)))
                bw = max(64, int(round(orig_w * sc_large)))
                if max(bh, bw) > self.p1_hybrid_max_dim:
                    cap = float(self.p1_hybrid_max_dim) / float(max(bh, bw))
                    bh = max(64, int(round(bh * cap)))
                    bw = max(64, int(round(bw * cap)))
            sc_g = self.p1_max_side / float(max(bh, bw))
            gh = max(64, int(round(bh * sc_g)))
            gw = max(64, int(round(bw * sc_g)))
        elif max(bh, bw) > self.p1_max_side:
            sc_cap = self.p1_max_side / float(max(bh, bw))
            bh = max(32, int(round(bh * sc_cap)))
            bw = max(32, int(round(bw * sc_cap)))
            gh, gw = bh, bw
        else:
            gh, gw = bh, bw

        effective_gsd = float(assumed_gsd) * (float(max(orig_h, orig_w)) / float(max(1, max(bh, bw))))
        return bh, bw, gh, gw, use_hybrid, effective_gsd

    @torch.inference_mode()
    def _predict_p1_tiles_batch(self, imgs_u8: List[np.ndarray], use_flips: bool) -> List[np.ndarray]:
        if not imgs_u8:
            return []
        b = len(imgs_u8)
        if self.use_onnx and self.p1_sess is not None:
            oh, ow = self.p1_onnx_hw
            orig_shapes = [(im.shape[0], im.shape[1]) for im in imgs_u8]
            resized = [
                im if (im.shape[0] == oh and im.shape[1] == ow) else cv2.resize(im, (ow, oh), interpolation=cv2.INTER_LINEAR)
                for im in imgs_u8
            ]
            arr = np.stack([to_float_rgb(im) for im in resized], axis=0).astype(np.float32)
            xb = np.concatenate([arr, arr[:, :, :, ::-1].copy()], axis=0) if use_flips else arr
            probs = self.p1_sess.run(None, {self.p1_input_name: xb})[0][:, 0, :, :]
            acc = 0.5 * (probs[:b] + probs[b : 2 * b, :, ::-1]) if use_flips else probs[:b]
            out_list: List[np.ndarray] = []
            for i in range(b):
                th, tw = orig_shapes[i]
                pi = acc[i].astype(np.float32)
                if pi.shape != (th, tw):
                    pi = cv2.resize(pi, (tw, th), interpolation=cv2.INTER_LINEAR)
                out_list.append(pi)
            return out_list

        arr = np.stack([to_float_rgb(im) for im in imgs_u8], axis=0)
        x = torch.from_numpy(arr).to(self.device)
        flip_modes = [0, 1] if use_flips else [0]
        xb = torch.cat([x, torch.flip(x, dims=[3])], dim=0) if len(flip_modes) > 1 else x
        xp, ph, pw = _pad_to_multiple(xb, 32)
        with torch.amp.autocast(device_type=self.device.type, dtype=self.amp_dtype, enabled=self.device.type == "cuda"):
            logits = self.p1(xp, return_aux=False)
        probs = torch.sigmoid(logits[:, :, :ph, :pw].float()).squeeze(1)
        acc = probs[:b]
        if len(flip_modes) > 1:
            acc = 0.5 * (acc + torch.flip(probs[b : 2 * b], dims=[2]))
        out = acc.cpu().numpy()
        return [out[i] for i in range(b)]

    @torch.inference_mode()
    def _predict_p1_prob_base(
        self,
        base_img: np.ndarray,
        global_img: np.ndarray,
        use_hybrid: bool,
    ) -> np.ndarray:
        bh, bw = base_img.shape[:2]
        gh, gw = global_img.shape[:2]
        g_scales = [1.0] if (use_hybrid and max(bh, bw) > 3072) else self.p1_tta_scales
        g_sum = np.zeros((gh, gw), dtype=np.float32)
        n_views = 0
        for sc in g_scales:
            sh = max(256, int(round(gh * sc / 32.0)) * 32)
            sw = max(256, int(round(gw * sc / 32.0)) * 32)
            img_s = cv2.resize(global_img, (sw, sh), interpolation=cv2.INTER_LINEAR)
            p_np = self._predict_p1_tiles_batch([img_s], use_flips=self.p1_tta_flips)[0]
            g_sum += cv2.resize(p_np, (gw, gh), interpolation=cv2.INTER_LINEAR)
            n_views += 1
        prob_global = g_sum / max(1, n_views)

        if not use_hybrid:
            return prob_global

        ts = min(self.p1_tile_size, max(bh, bw))
        pad_h = max(0, ts - bh)
        pad_w = max(0, ts - bw)
        hi_pad = (
            cv2.copyMakeBorder(base_img, 0, pad_h, 0, pad_w, cv2.BORDER_REFLECT_101)
            if (pad_h > 0 or pad_w > 0)
            else base_img
        )
        ph, pw = hi_pad.shape[:2]
        stride = max(128, int(round(ts * (1.0 - self.p1_tile_overlap))))
        gauss = _make_gaussian_window(ts)
        acc = np.zeros((ph, pw), dtype=np.float32)
        wsum = np.zeros((ph, pw), dtype=np.float32)

        y_starts = list(range(0, max(1, ph - ts + 1), stride))
        x_starts = list(range(0, max(1, pw - ts + 1), stride))
        if y_starts[-1] != ph - ts:
            y_starts.append(max(0, ph - ts))
        if x_starts[-1] != pw - ts:
            x_starts.append(max(0, pw - ts))

        coords = [(ys_i, xs_i) for ys_i in y_starts for xs_i in x_starts]
        chunk_size = self.p1_tile_batch_size if self.device.type == "cuda" else 1
        tile_flips = self.p1_tta_flips if max(bh, bw) <= 4096 else False

        for start in range(0, len(coords), chunk_size):
            batch_coords = coords[start : start + chunk_size]
            tiles = [hi_pad[ys_i : ys_i + ts, xs_i : xs_i + ts] for ys_i, xs_i in batch_coords]
            preds = self._predict_p1_tiles_batch(tiles, use_flips=tile_flips)
            for (ys_i, xs_i), p_tile in zip(batch_coords, preds):
                acc[ys_i : ys_i + ts, xs_i : xs_i + ts] += p_tile * gauss
                wsum[ys_i : ys_i + ts, xs_i : xs_i + ts] += gauss

        acc_crop = acc[:bh, :bw]
        acc_crop /= np.maximum(wsum[:bh, :bw], np.float32(1e-6))
        del wsum
        prob_g_up = cv2.resize(prob_global, (bw, bh), interpolation=cv2.INTER_LINEAR)
        cv2.addWeighted(prob_g_up, 0.45, acc_crop, 0.55, 0.0, dst=acc_crop)
        del prob_g_up
        return acc_crop

    def _vectorize_p1_prob_base(
        self,
        prob_base: np.ndarray,
        orig_h: int,
        orig_w: int,
        effective_gsd: float,
        assumed_gsd: Optional[float] = None,
    ) -> Tuple[np.ndarray, List[Polygon]]:
        bh, bw = prob_base.shape[:2]
        eff_gsd_arg = effective_gsd if effective_gsd > 0 else None
        min_area_arg = self.p1_min_area_m2 if eff_gsd_arg is not None else None
        thr = self._active_p1_threshold(assumed_gsd if assumed_gsd is not None else effective_gsd)
        _, polys_base = postprocess_roi(
            prob_base,
            threshold=thr,
            min_area_ratio=self.p1_min_area_ratio,
            simplify_px=self.p1_simplify_px,
            ortho_angle_deg=self.p1_ortho_deg,
            adaptive_perim_frac=self.p1_adaptive_perim_frac,
            min_turn_deg=self.p1_min_turn_deg,
            rasterize_polys=False,
            effective_gsd=eff_gsd_arg,
            min_area_m2=min_area_arg,
            opening_radius_m=self.p1_opening_radius_m,
            max_verts=self.p1_max_verts,
        )
        sx = float(orig_w) / float(max(1, bw))
        sy = float(orig_h) / float(max(1, bh))
        polys_orig = [shp_scale(p, xfact=sx, yfact=sy, origin=(0.0, 0.0)) for p in polys_base]
        return np.zeros((0, 0), dtype=np.uint8), polys_orig

    @torch.inference_mode()
    def predict_phase1(
        self,
        image_rgb: np.ndarray,
        assumed_gsd: float,
        return_prob_orig: bool = True,
        return_full_mask: bool = True,
    ) -> Tuple[Optional[np.ndarray], np.ndarray, List[Polygon]]:
        orig_h, orig_w = image_rgb.shape[:2]
        bh, bw, gh, gw, use_hybrid, effective_gsd = self._compute_p1_plan(orig_h, orig_w, assumed_gsd)
        interp_b = cv2.INTER_AREA if max(bh, bw) < max(orig_h, orig_w) else cv2.INTER_LINEAR
        base_img = image_rgb if (bh == orig_h and bw == orig_w) else cv2.resize(image_rgb, (bw, bh), interpolation=interp_b)
        global_img = base_img if (gh == bh and gw == bw) else cv2.resize(base_img, (gw, gh), interpolation=cv2.INTER_AREA)

        prob_base = self._predict_p1_prob_base(base_img, global_img, use_hybrid)
        _, roi_polys = self._vectorize_p1_prob_base(prob_base, orig_h, orig_w, effective_gsd, assumed_gsd=assumed_gsd)

        roi_mask = rasterize_polygons_mask(roi_polys, (orig_h, orig_w)) if (return_full_mask and orig_h * orig_w <= 64_000_000) else np.zeros((0, 0), dtype=np.uint8)
        prob_orig = cv2.resize(prob_base, (orig_w, orig_h), interpolation=cv2.INTER_LINEAR) if (return_prob_orig and orig_h * orig_w <= 64_000_000) else None
        return prob_orig, roi_mask, roi_polys

    @torch.inference_mode()
    def _predict_tiles_batch_p2(self, x4_list: List[np.ndarray]) -> List[np.ndarray]:
        if not x4_list:
            return []
        b = len(x4_list)
        if self.use_onnx and self.p2_sess is not None:
            x_np = np.stack(x4_list, axis=0).astype(np.float32)
            flip_modes = [0, 1, 2] if self.p2_tta_flips else [0]
            if len(flip_modes) > 1:
                views = []
                for fm in flip_modes:
                    if fm == 1:
                        views.append(x_np[:, :, :, ::-1].copy())
                    elif fm == 2:
                        views.append(x_np[:, :, ::-1, :].copy())
                    else:
                        views.append(x_np)
                xb_np = np.concatenate(views, axis=0)
            else:
                xb_np = x_np
            h0, w0 = xb_np.shape[-2:]
            ph = (32 - h0 % 32) % 32
            pw = (32 - w0 % 32) % 32
            if ph > 0 or pw > 0:
                xb_np = np.pad(xb_np, ((0, 0), (0, 0), (0, ph), (0, pw)), mode="reflect")
            logits = self.p2_sess.run(None, {self.p2_input_name: xb_np})[0][:, :, :h0, :w0].astype(np.float32)
            pr_all = _np_softmax_c(logits)
            probs_acc = pr_all[:b].copy()
            for idx, fm in enumerate(flip_modes[1:], start=1):
                pr = pr_all[idx * b : (idx + 1) * b]
                if fm == 1:
                    pr = pr[:, :, :, ::-1]
                elif fm == 2:
                    pr = pr[:, :, ::-1, :]
                probs_acc += pr
            probs_np = probs_acc / float(len(flip_modes))
            return [probs_np[i] for i in range(b)]

        x = torch.from_numpy(np.stack(x4_list, axis=0)).to(self.device)
        flip_modes = [0, 1, 2] if self.p2_tta_flips else [0]
        if len(flip_modes) > 1:
            views = []
            for fm in flip_modes:
                if fm == 1:
                    views.append(torch.flip(x, dims=[3]))
                elif fm == 2:
                    views.append(torch.flip(x, dims=[2]))
                else:
                    views.append(x)
            xb = torch.cat(views, dim=0)
        else:
            xb = x

        xp, ph, pw = _pad_to_multiple(xb, 32)
        with torch.amp.autocast(device_type=self.device.type, dtype=self.amp_dtype, enabled=self.device.type == "cuda"):
            logits = self.p2(xp)
        pr_all = torch.softmax(logits[:, :, :ph, :pw].float(), dim=1)

        probs_acc = pr_all[:b]
        for idx, fm in enumerate(flip_modes[1:], start=1):
            pr = pr_all[idx * b : (idx + 1) * b]
            if fm == 1:
                pr = torch.flip(pr, dims=[3])
            elif fm == 2:
                pr = torch.flip(pr, dims=[2])
            probs_acc = probs_acc + pr
        probs_np = (probs_acc / float(len(flip_modes))).cpu().numpy()
        return [probs_np[i] for i in range(b)]

    @torch.inference_mode()
    def _predict_crop_tiled(self, img_crop: np.ndarray, dist_crop: np.ndarray) -> np.ndarray:
        ch, cw = img_crop.shape[:2]
        ts = self.p2_tile_size
        stride = max(64, int(round(ts * (1.0 - self.p2_tile_overlap))))

        pad_h = max(0, ts - ch)
        pad_w = max(0, ts - cw)
        if pad_h > 0 or pad_w > 0:
            img_pad = cv2.copyMakeBorder(img_crop, 0, pad_h, 0, pad_w, cv2.BORDER_REFLECT_101)
            dist_pad = cv2.copyMakeBorder(dist_crop, 0, pad_h, 0, pad_w, cv2.BORDER_CONSTANT, value=-1.0)
        else:
            img_pad, dist_pad = img_crop, dist_crop

        ph, pw = img_pad.shape[:2]
        gauss = _make_gaussian_window(ts)
        acc = np.zeros((5, ph, pw), dtype=np.float32)
        wsum = np.zeros((ph, pw), dtype=np.float32)

        y_starts = list(range(0, max(1, ph - ts + 1), stride))
        x_starts = list(range(0, max(1, pw - ts + 1), stride))
        if y_starts[-1] != ph - ts:
            y_starts.append(max(0, ph - ts))
        if x_starts[-1] != pw - ts:
            x_starts.append(max(0, pw - ts))

        coords = [(ys_i, xs_i) for ys_i in y_starts for xs_i in x_starts]
        if self.device.type != "cuda":
            chunk_size = 1
        elif self.p2_tta_flips:
            chunk_size = max(1, min(self.p2_tile_batch_size, 3))
        else:
            chunk_size = self.p2_tile_batch_size

        for start in range(0, len(coords), chunk_size):
            batch_coords = coords[start : start + chunk_size]
            x4_list = []
            for ys_i, xs_i in batch_coords:
                rgb_t = normalize_rgb(img_pad[ys_i : ys_i + ts, xs_i : xs_i + ts])
                d_t = dist_pad[ys_i : ys_i + ts, xs_i : xs_i + ts][None, :, :]
                x4_list.append(np.concatenate([rgb_t, d_t], axis=0).astype(np.float32))
            probs_list = self._predict_tiles_batch_p2(x4_list)
            for (ys_i, xs_i), probs in zip(batch_coords, probs_list):
                acc[:, ys_i : ys_i + ts, xs_i : xs_i + ts] += probs * gauss[None, :, :]
                wsum[ys_i : ys_i + ts, xs_i : xs_i + ts] += gauss

        return acc[:, :ch, :cw] / np.maximum(wsum[:ch, :cw][None, :, :], 1e-6)

    @torch.inference_mode()
    def _predict_single_roi_box(
        self,
        img_box: np.ndarray,
        roi_box: np.ndarray,
        assumed_gsd: float,
        target_gsd_override: Optional[float] = None,
    ) -> Tuple[np.ndarray, float]:
        box_h, box_w = img_box.shape[:2]
        roi_bin = (roi_box > 0).astype(np.uint8)
        if not roi_bin.any():
            return np.zeros((box_h, box_w), dtype=np.uint8), 1.0

        is_fake = self._is_fake_gsd(assumed_gsd)
        tgt_gsd = float(target_gsd_override) if target_gsd_override is not None else self._effective_p2_target_gsd(box_h, box_w, assumed_gsd)
        scale_est = 1.0 if is_fake else float(np.clip(float(assumed_gsd) / max(1e-6, tgt_gsd), 0.05, self.p2_max_upscale))

        if abs(scale_est - 1.0) < 1e-3:
            img_crop = img_box
            roi_crop = roi_bin
            eff_gsd_box = 1.0 if is_fake else float(assumed_gsd)
        else:
            ch_t = max(64, int(round(box_h * scale_est)))
            cw_t = max(64, int(round(box_w * scale_est)))
            max_side = max(ch_t, cw_t)
            if max_side > 4096:
                cap = 4096.0 / max_side
                ch_t = max(64, int(round(ch_t * cap)))
                cw_t = max(64, int(round(cw_t * cap)))
            interp = cv2.INTER_AREA if ch_t < box_h else cv2.INTER_LINEAR
            img_crop = cv2.resize(img_box, (cw_t, ch_t), interpolation=interp)
            roi_crop = cv2.resize(roi_bin, (cw_t, ch_t), interpolation=cv2.INTER_NEAREST)
            eff_gsd_box = float(assumed_gsd)

        ch, cw = img_crop.shape[:2]
        prob_sum = np.zeros((5, ch, cw), dtype=np.float32)
        n_scales = 0
        for sc in self.p2_tta_scales:
            sc = float(sc)
            if abs(sc - 1.0) < 1e-3:
                dist_sc = compute_roi_distance_channel(roi_crop, dist_scale_px=self.p2_dist_scale_px)
                prob_sc = self._predict_crop_tiled(img_crop, dist_sc)
            else:
                nh = max(64, int(round(ch * sc)))
                nw = max(64, int(round(cw * sc)))
                interp = cv2.INTER_AREA if sc < 1.0 else cv2.INTER_LINEAR
                img_sc = cv2.resize(img_crop, (nw, nh), interpolation=interp)
                roi_sc = cv2.resize(roi_crop, (nw, nh), interpolation=cv2.INTER_NEAREST)
                dist_sc = compute_roi_distance_channel(roi_sc, dist_scale_px=self.p2_dist_scale_px * sc)
                prob_raw = self._predict_crop_tiled(img_sc, dist_sc)
                prob_sc = np.stack(
                    [cv2.resize(prob_raw[c], (cw, ch), interpolation=cv2.INTER_LINEAR) for c in range(5)],
                    axis=0,
                )
            prob_sum += prob_sc
            n_scales += 1

        prob_crop = prob_sum / max(1, n_scales)
        pred_crop = np.argmax(prob_crop, axis=0).astype(np.uint8)
        if ch < box_h or cw < box_w:
            eff_gsd_crop = 1.0 if is_fake else float(assumed_gsd) * (float(box_w) / float(max(1, cw)))
            cleaned_crop = postprocess_phase2(
                pred_crop,
                roi_mask=roi_crop,
                closing_kernel_px=self.p2_closing_px,
                runway_rect_iou_min=self.p2_runway_rect_iou,
                runway_min_aspect=self.p2_runway_min_aspect,
                gsd_m_per_px=eff_gsd_crop,
                enable_topo_rules=self.enable_topo_rules,
            )
            cleaned_box = cv2.resize(cleaned_crop, (box_w, box_h), interpolation=cv2.INTER_NEAREST)
            cleaned_box[roi_bin == 0] = 0
            return cleaned_box, eff_gsd_box

        pred_box = pred_crop if pred_crop.shape == (box_h, box_w) else cv2.resize(pred_crop, (box_w, box_h), interpolation=cv2.INTER_NEAREST)
        cleaned_box = postprocess_phase2(
            pred_box,
            roi_mask=roi_bin,
            closing_kernel_px=self.p2_closing_px,
            runway_rect_iou_min=self.p2_runway_rect_iou,
            runway_min_aspect=self.p2_runway_min_aspect,
            gsd_m_per_px=eff_gsd_box,
            enable_topo_rules=self.enable_topo_rules,
        )
        return cleaned_box, eff_gsd_box

    def _roi_window_bounds(
        self,
        poly: Polygon,
        orig_h: int,
        orig_w: int,
        assumed_gsd: float,
    ) -> Tuple[int, int, int, int]:
        is_fake = self._is_fake_gsd(assumed_gsd)
        scale_est = 1.0 if is_fake else float(np.clip(float(assumed_gsd) / max(1e-6, self.p2_target_gsd), 0.05, self.p2_max_upscale))
        b_orig = max(16, int(round(self.p2_roi_buffer_px / max(0.05, scale_est))))
        minx, miny, maxx, maxy = poly.bounds
        x0 = max(0, int(math.floor(minx)) - b_orig)
        y0 = max(0, int(math.floor(miny)) - b_orig)
        x1 = min(orig_w, int(math.ceil(maxx)) + b_orig + 1)
        y1 = min(orig_h, int(math.ceil(maxy)) + b_orig + 1)
        return x0, y0, x1, y1

    @torch.inference_mode()
    def predict_phase2(
        self,
        image_rgb: np.ndarray,
        roi_mask: np.ndarray,
        assumed_gsd: float,
        roi_polys: Optional[List[Polygon]] = None,
        allow_p2_to_p1_filter: bool = False,
    ) -> Tuple[np.ndarray, np.ndarray, List[Polygon]]:
        orig_h, orig_w = image_rgb.shape[:2]
        polys = roi_polys if roi_polys is not None else _connected_polygons_from_mask(roi_mask)
        if not polys:
            return np.zeros((orig_h, orig_w), dtype=np.uint8), np.zeros((orig_h, orig_w), dtype=np.uint8), []

        windows = []
        infra_list = []
        roi_local_list = []
        gsd_list = []
        for p in polys:
            x0, y0, x1, y1 = self._roi_window_bounds(p, orig_h, orig_w, assumed_gsd)
            if x1 <= x0 or y1 <= y0:
                continue
            img_box = image_rgb[y0:y1, x0:x1]
            roi_box = _poly_shift_and_rasterize(p, x0, y0, y1 - y0, x1 - x0)
            infra_box, eff_gsd_box = self._predict_single_roi_box(img_box, roi_box, assumed_gsd)
            windows.append((x0, y0, x1, y1, p))
            infra_list.append(infra_box)
            roi_local_list.append(roi_box)
            gsd_list.append(eff_gsd_box)

        if not windows:
            return np.zeros((orig_h, orig_w), dtype=np.uint8), np.zeros((orig_h, orig_w), dtype=np.uint8), []

        kept_polys_in = [w[4] for w in windows]
        if allow_p2_to_p1_filter and self.enable_p2_to_p1_filter:
            keep_idx = filter_rois_by_phase2(
                kept_polys_in,
                infra_list,
                roi_local_list,
                gsd_list,
                is_fake_gsd=self._is_fake_gsd(assumed_gsd),
            )
        else:
            keep_idx = list(range(len(windows)))

        merged_infra = np.zeros((orig_h, orig_w), dtype=np.uint8)
        merged_roi = np.zeros((orig_h, orig_w), dtype=np.uint8)
        kept_polys: List[Polygon] = []

        for idx in keep_idx:
            x0, y0, x1, y1, p = windows[idx]
            roi_box = roi_local_list[idx]
            infra_box = infra_list[idx]
            merged_roi[y0:y1, x0:x1][roi_box > 0] = 1
            merge_infra_priority(merged_infra[y0:y1, x0:x1], infra_box, valid_mask=roi_box)
            kept_polys.append(p)

        return merged_infra, merged_roi, kept_polys

    def run(
        self,
        image_rgb: np.ndarray,
        assumed_gsd: float,
        override_roi_mask: Optional[np.ndarray] = None,
    ) -> PipelineOutput:
        t0 = time.perf_counter()
        if override_roi_mask is not None:
            roi_mask = (override_roi_mask > 0).astype(np.uint8)
            roi_prob = roi_mask.astype(np.float32)
            roi_polys = _connected_polygons_from_mask(roi_mask)
            is_oracle = True
            t1 = time.perf_counter()
        else:
            roi_prob, roi_mask, roi_polys = self.predict_phase1(
                image_rgb,
                assumed_gsd,
                return_prob_orig=False,
                return_full_mask=True,
            )
            is_oracle = False
            t1 = time.perf_counter()

        infra_mask, kept_roi_mask, kept_polys = self.predict_phase2(
            image_rgb,
            roi_mask,
            assumed_gsd,
            roi_polys=roi_polys,
            allow_p2_to_p1_filter=not is_oracle,
        )
        t2 = time.perf_counter()

        return PipelineOutput(
            roi_prob=roi_prob,
            roi_mask=kept_roi_mask,
            roi_polygons=kept_polys,
            infra_mask=infra_mask,
            timing_ms={
                "phase1_ms": round((t1 - t0) * 1000.0, 1),
                "phase2_ms": round((t2 - t1) * 1000.0, 1),
                "total_ms": round((t2 - t0) * 1000.0, 1),
            },
        )

    def run_geotiff(
        self,
        tif_path: str | Path,
        out_dir: str | Path,
        assumed_gsd: Optional[float] = None,
        layer_names: Optional[Dict[int, str]] = None,
        max_preview_side: int = 4096,
    ) -> Dict:
        tif_p = Path(tif_path)
        out_p = Path(out_dir)
        out_p.mkdir(parents=True, exist_ok=True)
        layers = layer_names or {1: "DuongBang", 2: "DuongLan", 3: "DuongGiaoThong", 4: "BaiDoMayBay"}

        if assumed_gsd is None:
            true_gsd, _, _ = compute_true_ground_gsd(tif_p)
            gsd = float(true_gsd)
        else:
            gsd = float(assumed_gsd)

        with rasterio.Env(GDAL_CACHEMAX=256, GDAL_NUM_THREADS="ALL_CPUS"):
            return self._run_geotiff_body(tif_p, out_p, gsd, layers, max_preview_side)

    def _run_geotiff_body(
        self,
        tif_p: Path,
        out_p: Path,
        gsd: float,
        layers: Dict[int, str],
        max_preview_side: int,
    ) -> Dict:
        t0 = time.perf_counter()
        with rasterio.open(tif_p) as src:
            orig_h, orig_w = src.height, src.width
            crs = src.crs
            transform = src.transform
            profile = src.profile.copy()

            sc_prev = min(1.0, float(max_preview_side) / float(max(1, max(orig_h, orig_w))))
            ph = max(1, int(round(orig_h * sc_prev)))
            pw = max(1, int(round(orig_w * sc_prev)))

            bh, bw, gh, gw, use_hybrid, effective_gsd = self._compute_p1_plan(orig_h, orig_w, gsd)
            raw_base = src.read(list(range(1, min(3, src.count) + 1)), out_shape=(min(3, src.count), bh, bw), resampling=Resampling.bilinear)
            base_img = _ensure_rgb_u8(raw_base)
            del raw_base
            prev_rgb = base_img.copy() if (bh == ph and bw == pw) else cv2.resize(
                base_img,
                (pw, ph),
                interpolation=(cv2.INTER_AREA if max(ph, pw) < max(bh, bw) else cv2.INTER_LINEAR),
            )
            global_img = base_img if (gh == bh and gw == bw) else cv2.resize(base_img, (gw, gh), interpolation=cv2.INTER_AREA)

            prob_base = self._predict_p1_prob_base(base_img, global_img, use_hybrid)
            _, roi_polys = self._vectorize_p1_prob_base(prob_base, orig_h, orig_w, effective_gsd, assumed_gsd=gsd)
            del prob_base, base_img, global_img
            gc.collect()
            t1 = time.perf_counter()

            windows = []
            infra_list = []
            roi_local_list = []
            gsd_list = []
            is_fake = self._is_fake_gsd(gsd)
            for p in roi_polys:
                x0, y0, x1, y1 = self._roi_window_bounds(p, orig_h, orig_w, gsd)
                if x1 <= x0 or y1 <= y0:
                    continue
                win_w = x1 - x0
                win_h = y1 - y0
                win = Window(x0, y0, win_w, win_h)
                tgt_gsd_box = self._effective_p2_target_gsd(win_h, win_w, gsd)
                scale_read = 1.0 if is_fake else min(1.0, float(gsd) / max(1e-6, tgt_gsd_box))
                work_h = max(64, int(round(win_h * scale_read))) if scale_read < 0.999 else win_h
                work_w = max(64, int(round(win_w * scale_read))) if scale_read < 0.999 else win_w
                if max(work_h, work_w) > 4096:
                    cap_w = 4096.0 / float(max(work_h, work_w))
                    work_h = max(64, int(round(work_h * cap_w)))
                    work_w = max(64, int(round(work_w * cap_w)))
                bands = list(range(1, min(3, src.count) + 1))
                if work_h != win_h or work_w != win_w:
                    raw_box = src.read(bands, window=win, out_shape=(len(bands), work_h, work_w), resampling=Resampling.bilinear)
                else:
                    raw_box = src.read(bands, window=win)
                img_work = _ensure_rgb_u8(raw_box)
                sx_w = float(work_w) / float(max(1, win_w))
                sy_w = float(work_h) / float(max(1, win_h))
                roi_work = _poly_shift_and_rasterize(p, x0, y0, work_h, work_w, scale_x=sx_w, scale_y=sy_w)
                work_gsd = 1.0 if is_fake else float(gsd) * (float(win_w) / float(max(1, work_w)))
                infra_work, eff_gsd_work = self._predict_single_roi_box(
                    img_work,
                    roi_work,
                    work_gsd,
                    target_gsd_override=max(tgt_gsd_box, work_gsd) if not is_fake else None,
                )
                del raw_box, img_work
                windows.append((x0, y0, x1, y1, p))
                infra_list.append(infra_work)
                roi_local_list.append(roi_work)
                gsd_list.append(eff_gsd_work)

            if self.enable_p2_to_p1_filter and windows:
                keep_idx = filter_rois_by_phase2(
                    [w[4] for w in windows],
                    infra_list,
                    roi_local_list,
                    gsd_list,
                    is_fake_gsd=is_fake,
                )
            else:
                keep_idx = list(range(len(windows)))

            kept_polys = [windows[i][4] for i in keep_idx]
            zone_path = out_p / "zone.tif"
            mask_path = out_p / "mask_4cls.tif"

            out_profile = profile.copy()
            out_profile.update(
                driver="GTiff",
                count=1,
                dtype=rasterio.uint8,
                compress="lzw",
                nodata=0,
                tiled=True,
                blockxsize=512,
                blockysize=512,
                NUM_THREADS="ALL_CPUS",
                BIGTIFF="IF_SAFER",
            )

            strip_h = 512
            counts_total = np.zeros(5, dtype=np.int64)
            prev_zone = np.zeros((ph, pw), dtype=np.uint8)
            prev_mask = np.zeros((ph, pw), dtype=np.uint8)
            prev_row_src = np.clip((np.arange(ph, dtype=np.int64) * orig_h) // max(1, ph), 0, orig_h - 1)
            prev_col_src = np.clip((np.arange(pw, dtype=np.int64) * orig_w) // max(1, pw), 0, orig_w - 1)

            keep_entries = []
            for i in keep_idx:
                x0, y0, x1, y1, _ = windows[i]
                win_w = x1 - x0
                win_h = y1 - y0
                roi_work = roi_local_list[i]
                infra_work = infra_list[i]
                work_h, work_w = roi_work.shape[:2]
                ix = np.clip(((np.arange(win_w, dtype=np.int64) * work_w) // max(1, win_w)).astype(np.intp), 0, work_w - 1)
                keep_entries.append((x0, y0, x1, y1, win_w, win_h, roi_work, infra_work, work_h, work_w, ix))

            with rasterio.open(zone_path, "w", **out_profile) as z_dst, rasterio.open(mask_path, "w", **out_profile) as m_dst:
                for ys in range(0, orig_h, strip_h):
                    ye = min(orig_h, ys + strip_h)
                    sh = ye - ys
                    w_strip = Window(0, ys, orig_w, sh)
                    z_strip = np.full((sh, orig_w), 2, dtype=np.uint8)
                    m_strip = np.zeros((sh, orig_w), dtype=np.uint8)
                    touched = False
                    for x0, y0, x1, y1, win_w, win_h, roi_work, infra_work, work_h, work_w, ix in keep_entries:
                        oy0 = max(ys, y0)
                        oy1 = min(ye, y1)
                        if oy1 <= oy0:
                            continue
                        touched = True
                        if work_h == win_h and work_w == win_w:
                            roi_sub = roi_work[oy0 - y0 : oy1 - y0]
                            infra_sub = infra_work[oy0 - y0 : oy1 - y0]
                        else:
                            iy = np.clip(((np.arange(oy0 - y0, oy1 - y0, dtype=np.int64) * work_h) // max(1, win_h)).astype(np.intp), 0, work_h - 1)
                            roi_sub = roi_work[iy][:, ix]
                            infra_sub = infra_work[iy][:, ix]
                        sz = z_strip[oy0 - ys : oy1 - ys, x0:x1]
                        sz[roi_sub > 0] = 1
                        sm = m_strip[oy0 - ys : oy1 - ys, x0:x1]
                        merge_infra_priority(sm, infra_sub, valid_mask=roi_sub)
                    if touched:
                        bc = np.bincount(m_strip.ravel(), minlength=5)
                        counts_total += bc[:5]
                    z_dst.write(z_strip, 1, window=w_strip)
                    m_dst.write(m_strip, 1, window=w_strip)
                    p_sel = (prev_row_src >= ys) & (prev_row_src < ye)
                    if p_sel.any():
                        lr = prev_row_src[p_sel] - ys
                        prev_zone[p_sel] = (z_strip[lr][:, prev_col_src] == 1).astype(np.uint8)
                        prev_mask[p_sel] = m_strip[lr][:, prev_col_src]

            _, roi_vert_counts = export_polygons_shapefile(
                kept_polys,
                tif_p,
                out_p / "SanBay.shp",
                class_name="SanBay",
                src_shape=(orig_h, orig_w),
            )

            class_pixels = {cname: int(counts_total[cid]) for cid, cname in layers.items()}
            class_geoms: Dict[int, List[Polygon]] = {cid: [] for cid in layers}
            for i in keep_idx:
                x0, y0, x1, y1, _ = windows[i]
                win_w = x1 - x0
                win_h = y1 - y0
                win = Window(x0, y0, win_w, win_h)
                infra_work = infra_list[i]
                work_h, work_w = infra_work.shape[:2]
                w_tr_work = window_transform(win, transform) @ Affine.scale(
                    float(win_w) / float(max(1, work_w)),
                    float(win_h) / float(max(1, work_h)),
                )
                for cid, cname in layers.items():
                    c_mask = (infra_work == cid).astype(np.uint8)
                    if not c_mask.any():
                        continue
                    spec = PER_CLASS_SHP_SPEC.get(cid, {"simplify_px": 2.0, "ortho_angle_deg": 8.0, "adaptive_perim_frac": 0.004, "max_verts": None})
                    tol_geo = float(spec["simplify_px"]) * abs(w_tr_work.a)
                    min_area_geo = 20.0 * abs(w_tr_work.a * w_tr_work.e)
                    mv = None if spec["max_verts"] is None else int(spec["max_verts"])
                    for geom_dict, val in shapes(c_mask, mask=c_mask.astype(bool), transform=w_tr_work):
                        if val != 1:
                            continue
                        g = shape(geom_dict)
                        items = [g] if isinstance(g, Polygon) else (list(g.geoms) if isinstance(g, MultiPolygon) else [])
                        for sub in items:
                            if sub.is_empty:
                                continue
                            p_clean = regularize_polygon(
                                sub,
                                simplify_px=tol_geo,
                                angle_tol_deg=float(spec["ortho_angle_deg"]),
                                adaptive_perim_frac=float(spec["adaptive_perim_frac"]),
                                max_verts=mv,
                            )
                            if p_clean.area >= min_area_geo:
                                class_geoms[cid].append(p_clean)

            if self.enable_topo_rules and not is_fake:
                snap_tol_geo = 4.0 * (abs(float(transform.a)) / max(1e-6, float(gsd)))
                class_geoms = snap_infra_polygons_topology(class_geoms, snap_tol_geo=snap_tol_geo)

            layers_dir = out_p / "layers"
            n_polys = {"SanBay": len(kept_polys)}
            for cid, cname in layers.items():
                n_polys[cname] = export_geo_polygons_shapefile(
                    class_geoms[cid],
                    crs,
                    layers_dir / f"{cname}.shp",
                    class_name=cname,
                )

        render_overlay(prev_rgb, prev_zone, prev_mask, out_p / "overlay.png", max_preview_side=max_preview_side)
        t2 = time.perf_counter()

        roi_area_px = sum(float(p.area) for p in kept_polys)
        summary = {
            "image": str(tif_p),
            "mode": "windowed_geotiff",
            "backend_runtime": self.backend_runtime,
            "assumed_gsd": gsd,
            "threshold": self.p1_last_thr,
            "image_hw": [orig_h, orig_w],
            "roi_area_ratio": round(roi_area_px / float(max(1, orig_h * orig_w)), 5),
            "roi_candidates": len(windows),
            "roi_kept": len(kept_polys),
            "roi_vertices": roi_vert_counts,
            "class_pixels": class_pixels,
            "shapefile_polygons": n_polys,
            "timing_ms": {
                "phase1_ms": round((t1 - t0) * 1000.0, 1),
                "phase2_ms": round((t2 - t1) * 1000.0, 1),
                "total_ms": round((t2 - t0) * 1000.0, 1),
            },
        }
        with open(out_p / "summary.json", "w", encoding="utf-8") as f:
            json.dump(summary, f, indent=2, ensure_ascii=False)
        return summary
