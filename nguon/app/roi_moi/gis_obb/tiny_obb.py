"""Phát hiện máy bay, xe (khung xoay) bằng ONNX. Tệp sinh tự động: lọc khung theo mã gốc, phần giữa hai file ONNX viết bằng numpy."""
from __future__ import annotations

import math
import time
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import cv2
import numpy as np
import onnxruntime as ort
import rasterio
from rasterio.windows import Window
from shapely.geometry import Polygon

DOTA15_CLASSES = [
    "plane",
    "baseball-diamond",
    "bridge",
    "ground-track-field",
    "small-vehicle",
    "large-vehicle",
    "ship",
    "tennis-court",
    "basketball-court",
    "storage-tank",
    "soccer-ball-field",
    "roundabout",
    "harbor",
    "swimming-pool",
    "helicopter",
    "container-crane",
]


DOTA_TO_TARGET_4 = {
    0: "MayBay",
    14: "MayBayTrucThang",
    4: "XeCon",
    5: "XeTai",
}


TARGET_4_TO_DOTA = {v: k for k, v in DOTA_TO_TARGET_4.items()}


CLASS_NAMES_4 = ["MayBay", "MayBayTrucThang", "XeCon", "XeTai"]


METER_RULES_4 = {
    "MayBay": {"l_min": 8.0, "l_max": 90.0, "w_min": 8.0, "w_max": 85.0, "ar_max": 2.50, "thr_hi": 0.75, "thr_lo": 0.65, "thr_sat": 0.45, "nms_iou": 0.20},
    "MayBayTrucThang": {"l_min": 6.0, "l_max": 32.0, "w_min": 2.5, "w_max": 25.0, "ar_max": 4.50, "thr_hi": 0.38, "thr_lo": 0.35, "thr_sat": 0.35, "nms_iou": 0.20},
    "XeTai": {"l_min": 6.0, "l_max": 26.0, "w_min": 2.0, "w_max": 5.5, "ar_max": 6.50, "thr_hi": 0.60, "thr_lo": 0.45, "thr_sat": 0.45, "nms_iou": 0.15},
    "XeCon": {"l_min": 2.5, "l_max": 7.5, "w_min": 1.4, "w_max": 3.5, "ar_max": 3.50, "thr_hi": 0.50, "thr_lo": 0.45, "thr_sat": 0.45, "nms_iou": 0.15},
}


def active_classes_for_gsd(gsd_m_per_px: float, is_fake_gsd: bool = False) -> List[str]:
    if is_fake_gsd:
        return ["MayBay", "MayBayTrucThang", "XeTai"]
    if gsd_m_per_px <= 0.60:
        return ["MayBay", "MayBayTrucThang", "XeCon", "XeTai"]
    if gsd_m_per_px <= 1.20:
        return ["MayBay", "MayBayTrucThang", "XeTai"]
    return ["MayBay", "MayBayTrucThang"]


def canonicalize_le90(cx: float, cy: float, w: float, h: float, theta: float) -> Tuple[float, float, float, float, float]:
    if h > w:
        w, h = h, w
        theta += math.pi * 0.5
    theta = ((theta + math.pi * 0.5) % math.pi) - math.pi * 0.5
    return float(cx), float(cy), float(w), float(h), float(theta)


def obb_to_corners(det: Dict) -> List[Tuple[float, float]]:
    cx, cy, w, h, th = det["cx"], det["cy"], det["w"], det["h"], det["theta"]
    ct, st = math.cos(th), math.sin(th)
    hw, hh = w * 0.5, h * 0.5
    pts = []
    for sx, sy in ((-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)):
        dx, dy = sx * hw, sy * hh
        pts.append((cx + dx * ct - dy * st, cy + dx * st + dy * ct))
    return pts


def _obb_aabb(det: Dict) -> Tuple[float, float, float, float]:
    cx, cy, w, h, th = det["cx"], det["cy"], det["w"], det["h"], det["theta"]
    ct, st = abs(math.cos(th)), abs(math.sin(th))
    ew = 0.5 * (w * ct + h * st)
    eh = 0.5 * (w * st + h * ct)
    return cx - ew, cy - eh, cx + ew, cy + eh


def _obb_iou(a: Dict, b: Dict, a_poly: Polygon, b_poly: Polygon) -> float:
    aa, ba = a["aabb"], b["aabb"]
    if aa[2] <= ba[0] or ba[2] <= aa[0] or aa[3] <= ba[1] or ba[3] <= aa[1]:
        return 0.0
    inter = a_poly.intersection(b_poly).area
    if inter <= 0.0:
        return 0.0
    union = a_poly.area + b_poly.area - inter
    return float(inter / max(union, 1e-6))


def _rotated_nms_class(dets: List[Dict], iou_thr: float) -> List[Dict]:
    if len(dets) <= 1:
        return dets
    dets = sorted(dets, key=lambda d: d["score"], reverse=True)
    polys = [Polygon(obb_to_corners(d)) for d in dets]
    n = len(dets)
    x0 = np.array([d["aabb"][0] for d in dets], dtype=np.float32)
    y0 = np.array([d["aabb"][1] for d in dets], dtype=np.float32)
    x1 = np.array([d["aabb"][2] for d in dets], dtype=np.float32)
    y1 = np.array([d["aabb"][3] for d in dets], dtype=np.float32)
    suppressed = np.zeros(n, dtype=bool)
    kept: List[Dict] = []
    for i in range(n):
        if suppressed[i]:
            continue
        di = dets[i]
        pi = polys[i]
        kept.append(di)
        if i + 1 >= n:
            continue
        cand_mask = (~suppressed[i + 1 :]) & (x1[i + 1 :] > x0[i]) & (x0[i + 1 :] < x1[i]) & (y1[i + 1 :] > y0[i]) & (y0[i + 1 :] < y1[i])
        cand_idx = np.nonzero(cand_mask)[0] + (i + 1)
        for j in cand_idx:
            if _obb_iou(di, dets[j], pi, polys[j]) > iou_thr:
                suppressed[j] = True
    return kept


def _tile_starts(n: int, tile_size: int = 1024, stride: int = 824) -> List[int]:
    if n <= tile_size:
        return [0]
    out = list(range(0, n - tile_size, stride))
    out.append(n - tile_size)
    return sorted(set(out))


def _apply_scale_consensus_plane(raw_planes: List[Dict]) -> List[Dict]:
    if not raw_planes:
        return []
    polys = [Polygon(obb_to_corners(d)) for d in raw_planes]
    n = len(raw_planes)
    boosted: List[Dict] = []
    for i in range(n):
        di = dict(raw_planes[i])
        scales_hit = {di["scale"]}
        pi = polys[i]
        for j in range(n):
            if i == j or raw_planes[j]["scale"] == di["scale"]:
                continue
            if _obb_iou(di, raw_planes[j], pi, polys[j]) >= 0.25:
                scales_hit.add(raw_planes[j]["scale"])
        if len(scales_hit) >= 3:
            di["score"] = min(0.999, di["score"] + 0.09)
        elif len(scales_hit) == 2:
            di["score"] = min(0.999, di["score"] + 0.07)
        di["scales_hit"] = len(scales_hit)
        boosted.append(di)
    return boosted


def _resolve_sv_lv_overlap(dets_sv: List[Dict], dets_lv: List[Dict]) -> Tuple[List[Dict], List[Dict]]:
    if not dets_sv or not dets_lv:
        return dets_sv, dets_lv
    polys_sv = [Polygon(obb_to_corners(d)) for d in dets_sv]
    polys_lv = [Polygon(obb_to_corners(d)) for d in dets_lv]
    drop_sv = set()
    drop_lv = set()
    for i, dv in enumerate(dets_sv):
        pv = polys_sv[i]
        for j, dl in enumerate(dets_lv):
            if j in drop_lv:
                continue
            if _obb_iou(dv, dl, pv, polys_lv[j]) >= 0.35:
                if abs(dv["score"] - dl["score"]) < 0.15:
                    if dl["len_m"] >= 6.2 or dv["len_m"] >= 6.2:
                        drop_sv.add(i)
                        break
                    else:
                        drop_lv.add(j)
                elif dv["score"] > dl["score"]:
                    drop_lv.add(j)
                else:
                    drop_sv.add(i)
                    break
    return [d for i, d in enumerate(dets_sv) if i not in drop_sv], [d for j, d in enumerate(dets_lv) if j not in drop_lv]


def _read_scaled_tile(src, img_rgb: Optional[np.ndarray], x0: int, y0: int, tile_size: int, scale: float, orig_h: int, orig_w: int) -> np.ndarray:
    if abs(scale - 1.0) < 1e-4:
        if img_rgb is not None:
            crop = img_rgb[y0 : min(orig_h, y0 + tile_size), x0 : min(orig_w, x0 + tile_size)]
        else:
            win = Window(x0, y0, min(tile_size, orig_w - x0), min(tile_size, orig_h - y0))
            arr = src.read(indexes=[1, 2, 3], window=win)
            crop = np.transpose(arr, (1, 2, 0))
    else:
        ox0 = int(round(x0 / scale))
        oy0 = int(round(y0 / scale))
        ow = min(orig_w - ox0, max(1, int(round(tile_size / scale))))
        oh = min(orig_h - oy0, max(1, int(round(tile_size / scale))))
        if img_rgb is not None:
            raw = img_rgb[oy0 : oy0 + oh, ox0 : ox0 + ow]
        else:
            win = Window(ox0, oy0, ow, oh)
            raw = np.transpose(src.read(indexes=[1, 2, 3], window=win), (1, 2, 0))
        nw = min(tile_size, max(1, int(round(ow * scale))))
        nh = min(tile_size, max(1, int(round(oh * scale))))
        crop = cv2.resize(raw, (nw, nh), interpolation=cv2.INTER_AREA if scale < 1.0 else cv2.INTER_CUBIC)
    if crop.dtype != np.uint8:
        crop = np.clip(crop, 0, 255).astype(np.uint8)
    if crop.shape[0] < tile_size or crop.shape[1] < tile_size:
        crop = cv2.copyMakeBorder(
            crop,
            0,
            tile_size - crop.shape[0],
            0,
            tile_size - crop.shape[1],
            cv2.BORDER_CONSTANT,
            value=(0, 0, 0),
        )
    return crop


def run_tiny_obb_inference(
    model,
    device,
    geotiff_path: Optional[str | Path],
    img_rgb: Optional[np.ndarray],
    orig_h: int,
    orig_w: int,
    gsd_m_per_px: float,
    gate_mask: Optional[np.ndarray] = None,
    sigma_g: float = 0.0,
    is_fake_gsd: bool = False,
    tile_size: int = 1024,
    overlap: int = 200,
    batch_size: int = 4,
    edge_margin_px: int = 12,
) -> Tuple[List[Dict], Dict]:
    t0 = time.perf_counter()
    active_cls = active_classes_for_gsd(gsd_m_per_px, is_fake_gsd=is_fake_gsd)
    if is_fake_gsd:
        scale_specs = [(1.0, active_cls)]
    elif gsd_m_per_px <= 0.35:
        scale_specs = [
            (1.0, active_cls),
            (0.5, [c for c in ["MayBay", "MayBayTrucThang", "XeTai"] if c in active_cls]),
            (0.35, ["MayBay"] if "MayBay" in active_cls else []),
        ]
    elif gsd_m_per_px <= 0.80:
        scale_specs = [
            (1.0, active_cls),
            (0.5, [c for c in ["MayBay", "MayBayTrucThang", "XeTai"] if c in active_cls]),
        ]
    elif gsd_m_per_px <= 1.35:
        scale_specs = [
            (1.0, active_cls),
            (1.8, [c for c in ["MayBay", "MayBayTrucThang", "XeTai"] if c in active_cls]),
        ]
    else:
        scale_specs = [(1.0, active_cls)]

    stride = tile_size - overlap
    mean = np.array([0.485, 0.456, 0.406], np.float32)
    std = np.array([0.229, 0.224, 0.225], np.float32)

    lo_fac = max(0.35, 1.0 - 1.5 * float(sigma_g))
    hi_fac = 1.0 + 1.5 * float(sigma_g)

    raw_by_cls: Dict[str, List[Dict]] = {c: [] for c in CLASS_NAMES_4}
    stats = {
        "active_classes": active_cls,
        "sigma_g": float(sigma_g),
        "scales": [],
        "tiles_total": 0,
        "tiles_scanned": 0,
        "tiles_skipped": 0,
        "raw_hits": 0,
        "edge_dropped": 0,
        "meter_dropped": 0,
    }

    src = rasterio.open(str(geotiff_path)) if (geotiff_path is not None and img_rgb is None) else None
    try:
        for sc, allowed_names in scale_specs:
            if not allowed_names:
                continue
            hs = max(1, int(round(orig_h * sc)))
            ws = max(1, int(round(orig_w * sc)))
            ys = _tile_starts(hs, tile_size=tile_size, stride=stride)
            xs = _tile_starts(ws, tile_size=tile_size, stride=stride)
            all_coords = [(x, y) for y in ys for x in xs]
            kept_coords = []
            for x, y in all_coords:
                if gate_mask is None:
                    kept_coords.append((x, y))
                else:
                    ox0 = max(0, int(math.floor(x / sc)))
                    oy0 = max(0, int(math.floor(y / sc)))
                    ox1 = min(orig_w, int(math.ceil((x + tile_size) / sc)))
                    oy1 = min(orig_h, int(math.ceil((y + tile_size) / sc)))
                    if ox1 > ox0 and oy1 > oy0 and gate_mask[oy0:oy1, ox0:ox1].any():
                        kept_coords.append((x, y))

            stats["tiles_total"] += len(all_coords)
            stats["tiles_scanned"] += len(kept_coords)
            stats["tiles_skipped"] += len(all_coords) - len(kept_coords)
            stats["scales"].append({"scale": sc, "total": len(all_coords), "scanned": len(kept_coords)})

            allow_dota_ids = {TARGET_4_TO_DOTA[c] for c in allowed_names}
            pre_thr_map = {}
            for cname in allowed_names:
                r = METER_RULES_4[cname]
                base_thr = r["thr_hi"] if gsd_m_per_px <= 0.50 else (r["thr_lo"] if gsd_m_per_px <= 0.80 else r["thr_sat"])
                pre_thr_map[TARGET_4_TO_DOTA[cname]] = max(0.20, base_thr - 0.18) if cname == "MayBay" else base_thr

            for i in range(0, len(kept_coords), 1):
                batch = kept_coords[i : i + 1]
                tx0, ty0 = batch[0]
                crop = _read_scaled_tile(src, img_rgb, tx0, ty0, tile_size, sc, orig_h, orig_w)
                xt = ((crop.astype(np.float32) / 255.0 - mean) / std).transpose(2, 0, 1)[None]
                c_one, o_one = model.mot_anh(np.ascontiguousarray(xt))
                cls_list, obb_list = [c_one], [o_one]

                for (tx, ty), c_b, o_b in zip(batch, cls_list, obb_list):
                    probs = 1.0 / (1.0 + np.exp(-c_b.astype(np.float32)))
                    labels = probs.argmax(axis=-1)
                    sc_np = probs.max(axis=-1)
                    lb_np = labels
                    bx_np = o_b
                    for k in range(len(sc_np)):
                        cid = int(lb_np[k])
                        if cid not in allow_dota_ids:
                            continue
                        score = float(sc_np[k])
                        if score < pre_thr_map[cid]:
                            continue
                        stats["raw_hits"] += 1
                        lx, ly, lw, lh, lth = bx_np[k]
                        if (
                            (tx > 0 and lx < edge_margin_px)
                            or (ty > 0 and ly < edge_margin_px)
                            or (tx + tile_size < ws and lx > tile_size - edge_margin_px)
                            or (ty + tile_size < hs and ly > tile_size - edge_margin_px)
                        ):
                            stats["edge_dropped"] += 1
                            continue
                        gx = (float(tx) + float(lx)) / sc
                        gy = (float(ty) + float(ly)) / sc
                        gw = float(lw) / sc
                        gh = float(lh) / sc
                        if gx < 0 or gx >= orig_w or gy < 0 or gy >= orig_h:
                            continue
                        gx, gy, gw, gh, gth = canonicalize_le90(gx, gy, gw, gh, float(lth))
                        cname = DOTA_TO_TARGET_4[cid]
                        det = {
                            "class": cname,
                            "score": score,
                            "cx": gx,
                            "cy": gy,
                            "w": gw,
                            "h": gh,
                            "theta": gth,
                            "scale": sc,
                            "len_m": gw * gsd_m_per_px,
                            "wid_m": gh * gsd_m_per_px,
                        }
                        det["aabb"] = _obb_aabb(det)
                        raw_by_cls[cname].append(det)
    finally:
        if src is not None:
            src.close()

    t_gpu = time.perf_counter() - t0
    t1 = time.perf_counter()

    if len(scale_specs) >= 2 and raw_by_cls["MayBay"]:
        raw_by_cls["MayBay"] = _apply_scale_consensus_plane(raw_by_cls["MayBay"])

    nms_by_cls: Dict[str, List[Dict]] = {}
    for cname in CLASS_NAMES_4:
        r = METER_RULES_4[cname]
        thr_final = r["thr_hi"] if gsd_m_per_px <= 0.50 else (r["thr_lo"] if gsd_m_per_px <= 0.80 else r["thr_sat"])
        filtered = []
        for d in raw_by_cls[cname]:
            if d["score"] < thr_final:
                continue
            if not is_fake_gsd:
                lm, wm = d["len_m"], d["wid_m"]
                ar = lm / max(wm, 1e-4)
                if not (r["l_min"] * lo_fac <= lm <= r["l_max"] * hi_fac and r["w_min"] * lo_fac <= wm <= r["w_max"] * hi_fac and ar <= r["ar_max"]):
                    stats["meter_dropped"] += 1
                    continue
            filtered.append(d)
        nms_by_cls[cname] = _rotated_nms_class(filtered, r["nms_iou"])

    nms_by_cls["XeCon"], nms_by_cls["XeTai"] = _resolve_sv_lv_overlap(nms_by_cls["XeCon"], nms_by_cls["XeTai"])

    all_dets: List[Dict] = []
    for cname in CLASS_NAMES_4:
        all_dets.extend(nms_by_cls[cname])

    stats["tile_saved_ratio"] = round(float(stats["tiles_skipped"]) / max(1, stats["tiles_total"]), 4)
    stats["infer_ms"] = round(t_gpu * 1000.0, 1)
    stats["nms_ms"] = round((time.perf_counter() - t1) * 1000.0, 1)
    stats["counts_before_roi_filter"] = {c: len(nms_by_cls[c]) for c in CLASS_NAMES_4}
    return all_dets, stats


PI = math.pi


def nms(boxes, scores, thr):
    order = np.argsort(-scores, kind="stable")
    x0, y0, x1, y1 = boxes.T
    area = (x1 - x0) * (y1 - y0)
    keep = []
    while order.size:
        i, rest = order[0], order[1:]
        keep.append(i)
        w = np.clip(np.minimum(x1[i], x1[rest]) - np.maximum(x0[i], x0[rest]), 0, None)
        h = np.clip(np.minimum(y1[i], y1[rest]) - np.maximum(y0[i], y0[rest]), 0, None)
        inter = w * h
        order = rest[inter / (area[i] + area[rest] - inter) <= thr]
    return np.array(keep, dtype=np.int64)


def loc_vung(diem, khung, counts, k_keep=500, caps=(1200, 600, 300), thr=0.75):
    ss, bb, off = [], [], 0
    for lvl, n in enumerate(counts):
        s = diem[off:off + n]
        ti = np.argsort(-s, kind="stable")[:min(caps[lvl], n)]
        ss.append(s[ti]); bb.append(khung[off:off + n][ti])
        off += n
    s, b = np.concatenate(ss), np.concatenate(bb)
    cx, cy, w, h, th = b.T
    c, sn = np.abs(np.cos(th)), np.abs(np.sin(th))
    ew = 0.5 * np.maximum(w * c + h * sn, 2.0); eh = 0.5 * np.maximum(w * sn + h * c, 2.0)
    return b[nms(np.stack([cx - ew, cy - eh, cx + ew, cy + eh], 1), s, thr)[:k_keep]]


def lay_mau(feat, px, py):
    """Nội suy hai chiều, ngoài ảnh bằng 0 (giống grid_sample align_corners=False). feat [C,H*W] kèm (H, W); trả [C, số điểm]."""
    f, H, W = feat
    x, y = px - 0.5, py - 0.5
    x0, y0 = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    ax, ay = (x - x0).astype(np.float32), (y - y0).astype(np.float32)
    ra = np.zeros((f.shape[0], x.size), np.float32)
    for dy, wy in ((0, 1 - ay), (1, ay)):
        for dx, wx in ((0, 1 - ax), (1, ax)):
            xi, yi = x0 + dx, y0 + dy
            trong = (xi >= 0) & (xi < W) & (yi >= 0) & (yi < H)
            v = f.take(np.clip(yi, 0, H - 1) * W + np.clip(xi, 0, W - 1), axis=1)     # đọc lần lượt từng kênh: nhanh hơn nhiều
            v *= (wx * wy * trong).astype(np.float32)
            ra += v
    return ra


def cat_vung(feats, rois, sc=1.0, n=5, strides=(4, 8, 16, 32), nguong=(24.0, 56.0, 128.0)):
    lin = np.linspace(-0.5 + 0.5 / n, 0.5 - 0.5 / n, n, dtype=np.float32)
    gy, gx = np.meshgrid(lin, lin, indexing="ij")
    sa = np.sqrt(np.maximum(rois[:, 2] * rois[:, 3], 1.0))
    lvl = sum((sa >= t).astype(np.int64) for t in nguong).clip(0, len(feats) - 1)
    ra = np.zeros((len(rois), feats[0].shape[1], n, n), np.float32)
    for l, (f, s) in enumerate(zip(feats, strides)):
        ids = np.nonzero(lvl == l)[0]
        if not ids.size:
            continue
        cx, cy, w, h, th = (rois[ids, i][:, None, None] for i in range(5))
        dx, dy = gx[None] * w * sc, gy[None] * h * sc
        px = cx + dx * np.cos(th) - dy * np.sin(th)
        py = cy + dx * np.sin(th) + dy * np.cos(th)
        C, H, W = f[0].shape
        v = lay_mau((f[0].reshape(C, H * W), H, W), px.reshape(-1) / s, py.reshape(-1) / s)
        ra[ids] = v.reshape(C, len(ids), n, n).transpose(1, 0, 2, 3)
    return ra


def ap_lech(p, d, size=1024.0):
    cx = np.clip(p[:, 0] + np.tanh(d[:, 0]) * p[:, 2], 0, size)
    cy = np.clip(p[:, 1] + np.tanh(d[:, 1]) * p[:, 3], 0, size)
    w = np.clip(p[:, 2] * np.exp(np.clip(d[:, 2], -2, 2)), 2, size)
    h = np.clip(p[:, 3] * np.exp(np.clip(d[:, 3], -2, 2)), 2, size)
    th = p[:, 4] + np.tanh(d[:, 4]) * (PI / 4)
    th = np.mod(th + PI / 2, PI) - PI / 2
    return np.stack([cx, cy, w, h, th], 1).astype(np.float32)


class BoNhan:
    def __init__(self, thu_muc, providers=("CPUExecutionProvider",), opts=None):
        o = opts or ort.SessionOptions()
        self.than = ort.InferenceSession(str(thu_muc / "obb_than_v31.onnx"), o, providers=list(providers))
        self.dau = ort.InferenceSession(str(thu_muc / "obb_dau_v31.onnx"), o, providers=list(providers))

    def mot_anh(self, x):
        """x [1,3,1024,1024] float32 đã chuẩn hóa -> (lớp [n,16], khung [n,5])."""
        p2, p3, p4, p5, diem, khung = self.than.run(None, {"anh": x})
        feats = [p2, p3, p4, p5]
        rois = loc_vung(diem[0], khung[0], [f.shape[2] * f.shape[3] for f in feats[1:]])
        n = len(rois)
        base = np.zeros((500, p2.shape[1], 5, 5), np.float32); ctx = base.copy(); nho = np.zeros(500, np.float32)
        base[:n] = cat_vung(feats, rois)
        sm = np.nonzero(np.sqrt(np.maximum(rois[:, 2] * rois[:, 3], 1.0)) < 32.0)[0]
        if sm.size:
            ctx[sm] = cat_vung(feats, rois[sm], sc=1.6); nho[sm] = 1
        lop, lech = self.dau.run(None, {"roi": base, "ctx": ctx, "nho": nho})
        return lop[:n], ap_lech(rois, lech[:n])
