from __future__ import annotations

import math
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import cv2
import geopandas as gpd
import numpy as np
import rasterio
from rasterio.windows import Window
from scipy.ndimage import binary_fill_holes
from shapely.geometry import Polygon

from .tiny_obb import CLASS_NAMES_4, obb_to_corners

ICAO_RUNWAY_WIDTHS = (18.0, 23.0, 30.0, 45.0, 60.0)


def _measure_runway_width_m(infra_mask: np.ndarray, gsd_m_per_px: float) -> Optional[float]:
    rw = (infra_mask == 1).astype(np.uint8)
    if int(rw.sum()) < 200:
        return None
    dist = cv2.distanceTransform(rw, cv2.DIST_L2, 5)
    num, labels, stats, _ = cv2.connectedComponentsWithStats(rw, connectivity=8)
    best_area = 0
    best_w = None
    for cid in range(1, num):
        area = int(stats[cid, cv2.CC_STAT_AREA])
        if area < 200:
            continue
        x, y, bw, bh = stats[cid, cv2.CC_STAT_LEFT], stats[cid, cv2.CC_STAT_TOP], stats[cid, cv2.CC_STAT_WIDTH], stats[cid, cv2.CC_STAT_HEIGHT]
        sub_m = labels[y : y + bh, x : x + bw] == cid
        vals = dist[y : y + bh, x : x + bw][sub_m]
        if vals.size == 0:
            continue
        w_px = 2.0 * float(np.percentile(vals, 90))
        if area > best_area:
            best_area = area
            best_w = w_px * gsd_m_per_px
    return best_w


def estimate_refined_gsd(
    dets: Sequence[Dict],
    infra_mask: np.ndarray,
    assumed_gsd: float,
    is_fake_gsd: bool = False,
) -> Dict:
    out: Dict = {
        "assumed_gsd": round(float(assumed_gsd), 4),
        "g_from_xecon": None,
        "g_from_runway": None,
        "g_refined": round(float(assumed_gsd), 4),
        "n_xecon_used": 0,
        "icao_runway_width_m": None,
    }
    if is_fake_gsd:
        return out
    sv_lens_px = [d["w"] for d in dets if d["class"] == "XeCon"]
    cands = []
    weights = []
    if len(sv_lens_px) >= 10:
        med_px = float(np.median(sv_lens_px))
        if med_px > 2.0:
            g_car = 4.50 / med_px
            out["g_from_xecon"] = round(g_car, 4)
            out["n_xecon_used"] = len(sv_lens_px)
            cands.append(g_car)
            weights.append(0.60)
    rw_w_m = _measure_runway_width_m(infra_mask, assumed_gsd)
    if rw_w_m is not None and 12.0 <= rw_w_m <= 85.0:
        rw_px = rw_w_m / max(assumed_gsd, 1e-6)
        best_icao = min(ICAO_RUNWAY_WIDTHS, key=lambda w: abs(w - rw_w_m))
        g_rw = best_icao / max(rw_px, 1e-6)
        out["g_from_runway"] = round(g_rw, 4)
        out["icao_runway_width_m"] = best_icao
        cands.append(g_rw)
        weights.append(0.40)
    if cands:
        out["g_refined"] = round(float(np.average(cands, weights=weights)), 4)
    return out


def cross_refine_gis_and_obb(
    roi_mask: np.ndarray,
    infra_mask: np.ndarray,
    dets: Sequence[Dict],
    gsd_m_per_px: float,
    is_fake_gsd: bool = False,
) -> Tuple[np.ndarray, np.ndarray, List[Dict], Dict]:
    h, w = roi_mask.shape[:2]
    px_area_m2 = 1.0 if is_fake_gsd else float(gsd_m_per_px * gsd_m_per_px)
    roi_bin = (roi_mask > 0).astype(np.uint8)
    infra_out = infra_mask.copy().astype(np.uint8)

    dets_in_roi: List[Dict] = []
    dropped_outside = 0
    for d in dets:
        ix = int(round(d["cx"]))
        iy = int(round(d["cy"]))
        if 0 <= ix < w and 0 <= iy < h and roi_bin[iy, ix] > 0:
            dets_in_roi.append(d)
        else:
            dropped_outside += 1

    num, labels, stats, _ = cv2.connectedComponentsWithStats(roi_bin, connectivity=8)
    roi_decisions = []
    kept_comp_ids = set()
    highway_dropped = 0
    rescued_by_aircraft = 0

    for cid in range(1, num):
        area_px = int(stats[cid, cv2.CC_STAT_AREA])
        if area_px < 10:
            continue
        x0, y0 = int(stats[cid, cv2.CC_STAT_LEFT]), int(stats[cid, cv2.CC_STAT_TOP])
        bw, bh = int(stats[cid, cv2.CC_STAT_WIDTH]), int(stats[cid, cv2.CC_STAT_HEIGHT])
        comp_m = labels[y0 : y0 + bh, x0 : x0 + bw] == cid
        inf_m = infra_out[y0 : y0 + bh, x0 : x0 + bw]
        rw_m2 = float((comp_m & (inf_m == 1)).sum()) * px_area_m2
        tx_m2 = float((comp_m & (inf_m == 2)).sum()) * px_area_m2
        ap_m2 = float((comp_m & (inf_m == 4)).sum()) * px_area_m2

        n_pl = 0
        n_hc = 0
        n_pl_hi = 0
        n_hc_hi = 0
        n_veh = 0
        n_veh_on_rw = 0
        for d in dets_in_roi:
            ix, iy = int(round(d["cx"])), int(round(d["cy"]))
            if not (x0 <= ix < x0 + bw and y0 <= iy < y0 + bh and comp_m[iy - y0, ix - x0]):
                continue
            cname = d["class"]
            if cname == "MayBay":
                n_pl += 1
                if d["score"] >= 0.78:
                    n_pl_hi += 1
            elif cname == "MayBayTrucThang":
                n_hc += 1
                if d["score"] >= 0.55:
                    n_hc_hi += 1
            else:
                n_veh += 1
                if inf_m[iy - y0, ix - x0] == 1:
                    n_veh_on_rw += 1

        min_rw = 300.0 if is_fake_gsd else 3000.0
        min_txap = 900.0 if is_fake_gsd else 4000.0
        max_ap_hw = 250.0 if is_fake_gsd else 2500.0

        has_infra = (rw_m2 >= min_rw) and ((tx_m2 + ap_m2) >= min_txap)
        has_air_rescue = (n_pl_hi > 0) or (n_hc_hi > 0)
        is_highway_fp = (n_pl == 0) and (n_hc == 0) and (ap_m2 < max_ap_hw) and (n_veh >= 8) and (n_veh_on_rw >= 0.60 * n_veh)

        if is_highway_fp:
            decision = "drop_highway_fp"
            highway_dropped += 1
        elif has_infra:
            decision = "keep_infra_with_aircraft" if (n_pl + n_hc) > 0 else "keep_infra_empty_airport"
            kept_comp_ids.add(cid)
        elif has_air_rescue:
            decision = "rescue_by_aircraft"
            kept_comp_ids.add(cid)
            rescued_by_aircraft += 1
        else:
            decision = "keep_default"
            kept_comp_ids.add(cid)

        roi_decisions.append({
            "comp_id": cid,
            "decision": decision,
            "rw_m2": round(rw_m2, 1),
            "tx_m2": round(tx_m2, 1),
            "ap_m2": round(ap_m2, 1),
            "n_maybay": n_pl,
            "n_tructhang": n_hc,
            "n_veh": n_veh,
            "n_veh_on_rw": n_veh_on_rw,
        })

    new_roi = np.isin(labels, list(kept_comp_ids)).astype(np.uint8) if kept_comp_ids else np.zeros_like(roi_bin)
    infra_out[new_roi == 0] = 0

    final_dets: List[Dict] = []
    for d in dets_in_roi:
        ix, iy = int(round(d["cx"])), int(round(d["cy"]))
        if 0 <= ix < w and 0 <= iy < h and new_roi[iy, ix] > 0:
            final_dets.append(d)

    apron_patched_px = 0
    dil_r = max(1, min(40, int(round(6.0 / max(gsd_m_per_px, 0.05))))) if not is_fake_gsd else 6
    k_dil = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * dil_r + 1, 2 * dil_r + 1))

    for d in final_dets:
        if d["class"] not in ("MayBay", "XeTai"):
            continue
        corners = np.array(obb_to_corners(d), dtype=np.float32)
        bx0 = max(0, int(math.floor(corners[:, 0].min())))
        by0 = max(0, int(math.floor(corners[:, 1].min())))
        bx1 = min(w, int(math.ceil(corners[:, 0].max())) + 1)
        by1 = min(h, int(math.ceil(corners[:, 1].max())) + 1)
        if bx1 <= bx0 or by1 <= by0:
            continue
        px0 = max(0, bx0 - dil_r)
        py0 = max(0, by0 - dil_r)
        px1 = min(w, bx1 + dil_r)
        py1 = min(h, by1 + dil_r)
        ap_local = (infra_out[py0:py1, px0:px1] == 4).astype(np.uint8)
        if not ap_local.any():
            continue
        ap_dil = cv2.dilate(ap_local, k_dil)[by0 - py0 : by1 - py0, bx0 - px0 : bx1 - px0]
        box_m = np.zeros((by1 - by0, bx1 - bx0), dtype=np.uint8)
        pts_loc = np.round(corners - np.array([bx0, by0], dtype=np.float32)).astype(np.int32)
        cv2.fillConvexPoly(box_m, pts_loc, 1)
        box_area = int(box_m.sum())
        if box_area == 0:
            continue
        if float((box_m & ap_dil).sum()) / float(box_area) >= 0.25:
            inf_loc = infra_out[by0:by1, bx0:bx1]
            roi_loc = new_roi[by0:by1, bx0:bx1]
            fill_m = (box_m == 1) & (inf_loc == 0) & (roi_loc > 0)
            n_fill = int(fill_m.sum())
            if n_fill > 0:
                inf_loc[fill_m] = 4
                apron_patched_px += n_fill

    max_hole_px = 600 if is_fake_gsd else int(round(600.0 / max(px_area_m2, 1e-4)))
    ap_all = (infra_out == 4)
    if ap_all.any():
        filled = binary_fill_holes(ap_all)
        holes = filled & (~ap_all) & (infra_out == 0) & (new_roi > 0)
        if holes.any():
            nh, hlab, hstats, _ = cv2.connectedComponentsWithStats(holes.astype(np.uint8), connectivity=8)
            for hid in range(1, nh):
                if int(hstats[hid, cv2.CC_STAT_AREA]) <= max_hole_px:
                    infra_out[hlab == hid] = 4
                    apron_patched_px += int(hstats[hid, cv2.CC_STAT_AREA])

    gsd_ref = estimate_refined_gsd(final_dets, infra_out, gsd_m_per_px, is_fake_gsd=is_fake_gsd)

    report = {
        "obb_before_roi_filter": len(dets),
        "obb_dropped_outside_roi": dropped_outside,
        "obb_final_count": len(final_dets),
        "counts_final": {c: sum(1 for d in final_dets if d["class"] == c) for c in CLASS_NAMES_4},
        "roi_highway_dropped": highway_dropped,
        "roi_rescued_by_aircraft": rescued_by_aircraft,
        "roi_decisions": roi_decisions,
        "apron_patched_px": apron_patched_px,
        "gsd_refinement": gsd_ref,
    }
    return new_roi, infra_out, final_dets, report


def export_obb_shapefiles(
    dets: Sequence[Dict],
    ref_geotiff: str | Path,
    out_dir: str | Path,
) -> Dict[str, int]:
    out_p = Path(out_dir)
    out_p.mkdir(parents=True, exist_ok=True)
    with rasterio.open(str(ref_geotiff)) as src:
        crs = src.crs
        transform = src.transform
    counts: Dict[str, int] = {}
    for cname in CLASS_NAMES_4:
        cls_dets = [d for d in dets if d["class"] == cname]
        geoms, ids, scores, lens_m, wids_m, angs = [], [], [], [], [], []
        for idx, d in enumerate(cls_dets, start=1):
            pts_px = obb_to_corners(d)
            pts_geo = [transform * (float(x), float(y)) for x, y in pts_px]
            pts_geo.append(pts_geo[0])
            poly = Polygon(pts_geo)
            if not poly.is_valid:
                poly = poly.buffer(0)
            if isinstance(poly, Polygon) and not poly.is_empty:
                geoms.append(poly)
                ids.append(idx)
                scores.append(round(float(d["score"]), 4))
                lens_m.append(round(float(d["len_m"]), 2))
                wids_m.append(round(float(d["wid_m"]), 2))
                angs.append(round(math.degrees(float(d["theta"])), 2))
        if not geoms:
            gdf = gpd.GeoDataFrame(
                {"class": [], "id": [], "score": [], "len_m": [], "wid_m": [], "ang_deg": []},
                geometry=[],
                crs=crs,
            )
        else:
            gdf = gpd.GeoDataFrame(
                {
                    "class": [cname] * len(geoms),
                    "id": ids,
                    "score": scores,
                    "len_m": lens_m,
                    "wid_m": wids_m,
                    "ang_deg": angs,
                },
                geometry=geoms,
                crs=crs,
            )
        gdf.to_file(out_p / f"{cname}.shp", encoding="utf-8")
        counts[cname] = len(geoms)
    return counts


def _obb_color_bgr(cname: str) -> Tuple[int, int, int]:
    palette = {
        "MayBay": (255, 229, 0),
        "MayBayTrucThang": (240, 80, 200),
        "XeCon": (80, 255, 100),
        "XeTai": (0, 165, 255),
    }
    return palette.get(cname, (255, 255, 255))


def render_gis_obb_overlay(
    geotiff_path: Optional[str | Path],
    image_rgb: Optional[np.ndarray],
    roi_mask: np.ndarray,
    infra_mask: np.ndarray,
    dets: Sequence[Dict],
    out_path: str | Path,
    max_side: int = 3000,
) -> None:
    if image_rgb is not None:
        h, w = image_rgb.shape[:2]
        sc = 1.0 if max(h, w) <= max_side else float(max_side) / float(max(h, w))
        nw, nh = max(1, int(round(w * sc))), max(1, int(round(h * sc)))
        rgb_s = cv2.resize(image_rgb, (nw, nh), interpolation=cv2.INTER_AREA) if sc < 1.0 else image_rgb.copy()
    else:
        with rasterio.open(str(geotiff_path)) as src:
            h, w = src.height, src.width
            sc = 1.0 if max(h, w) <= max_side else float(max_side) / float(max(h, w))
            nw, nh = max(1, int(round(w * sc))), max(1, int(round(h * sc)))
            arr = src.read(indexes=[1, 2, 3], out_shape=(3, nh, nw), resampling=rasterio.enums.Resampling.bilinear)
            rgb_s = np.transpose(arr, (1, 2, 0)).astype(np.uint8)
    roi_s = cv2.resize(roi_mask.astype(np.uint8), (nw, nh), interpolation=cv2.INTER_NEAREST)
    inf_s = cv2.resize(infra_mask.astype(np.uint8), (nw, nh), interpolation=cv2.INTER_NEAREST)

    vis = rgb_s.astype(np.float32)
    vis[roi_s == 0] *= 0.42
    cls_cols = {
        1: np.array([220, 38, 38], dtype=np.float32),
        2: np.array([34, 197, 94], dtype=np.float32),
        3: np.array([37, 99, 235], dtype=np.float32),
        4: np.array([249, 115, 22], dtype=np.float32),
    }
    for cid, col in cls_cols.items():
        m = inf_s == cid
        if m.any():
            vis[m] = vis[m] * 0.55 + col * 0.45

    bgr = cv2.cvtColor(np.clip(vis, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
    contours, _ = cv2.findContours((roi_s > 0).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(bgr, contours, -1, (255, 229, 0), thickness=2)

    for d in dets:
        pts = np.round(np.array(obb_to_corners(d), dtype=np.float32) * sc).astype(np.int32)
        thick = 2 if d["class"] in ("MayBay", "MayBayTrucThang") else 1
        cv2.polylines(bgr, [pts], True, _obb_color_bgr(d["class"]), thickness=thick, lineType=cv2.LINE_AA)

    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_p), bgr, [int(cv2.IMWRITE_PNG_COMPRESSION), 1])


def render_zoom_apron_overlay(
    geotiff_path: Optional[str | Path],
    image_rgb: Optional[np.ndarray],
    infra_mask: np.ndarray,
    dets: Sequence[Dict],
    out_path: str | Path,
    crop_size: int = 1600,
) -> bool:
    h, w = infra_mask.shape[:2]
    planes = [d for d in dets if d["class"] == "MayBay"]
    if planes:
        best_c = (planes[0]["cx"], planes[0]["cy"])
        best_n = -1
        for p in planes:
            n_near = sum(1 for d in dets if abs(d["cx"] - p["cx"]) <= crop_size * 0.5 and abs(d["cy"] - p["cy"]) <= crop_size * 0.5)
            if n_near > best_n:
                best_n = n_near
                best_c = (p["cx"], p["cy"])
        cx0, cy0 = best_c
    else:
        ys, xs = np.nonzero(infra_mask == 4)
        if xs.size == 0:
            ys, xs = np.nonzero(infra_mask > 0)
        if xs.size == 0:
            return False
        cx0, cy0 = float(np.median(xs)), float(np.median(ys))

    half = crop_size // 2
    x0 = max(0, min(w - crop_size, int(round(cx0)) - half))
    y0 = max(0, min(h - crop_size, int(round(cy0)) - half))
    x1 = min(w, x0 + crop_size)
    y1 = min(h, y0 + crop_size)

    if image_rgb is not None:
        rgb = image_rgb[y0:y1, x0:x1].copy()
    else:
        with rasterio.open(str(geotiff_path)) as src:
            arr = src.read(indexes=[1, 2, 3], window=Window(x0, y0, x1 - x0, y1 - y0))
            rgb = np.transpose(arr, (1, 2, 0)).astype(np.uint8)
    inf_c = infra_mask[y0:y1, x0:x1]
    vis = rgb.astype(np.float32)
    cls_cols = {
        1: np.array([220, 38, 38], dtype=np.float32),
        2: np.array([34, 197, 94], dtype=np.float32),
        3: np.array([37, 99, 235], dtype=np.float32),
        4: np.array([249, 115, 22], dtype=np.float32),
    }
    for cid, col in cls_cols.items():
        m = inf_c == cid
        if m.any():
            vis[m] = vis[m] * 0.72 + col * 0.28
    bgr = cv2.cvtColor(np.clip(vis, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)

    for d in dets:
        if not (x0 - 300 <= d["cx"] <= x1 + 300 and y0 - 300 <= d["cy"] <= y1 + 300):
            continue
        pts = np.round(np.array(obb_to_corners(d), dtype=np.float32) - np.array([x0, y0], dtype=np.float32)).astype(np.int32)
        col = _obb_color_bgr(d["class"])
        thick = 3 if d["class"] in ("MayBay", "MayBayTrucThang") else 2
        cv2.polylines(bgr, [pts], True, col, thickness=thick, lineType=cv2.LINE_AA)
        if d["class"] in ("MayBay", "MayBayTrucThang"):
            tx = max(4, min(bgr.shape[1] - 120, int(round(d["cx"] - x0 - 40))))
            ty = max(20, min(bgr.shape[0] - 8, int(round(d["cy"] - y0))))
            cv2.putText(bgr, f"{d['class']} {d['score']:.2f}", (tx, ty), cv2.FONT_HERSHEY_SIMPLEX, 0.55, col, 2, cv2.LINE_AA)

    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_p), bgr, [int(cv2.IMWRITE_PNG_COMPRESSION), 1])
    return True
