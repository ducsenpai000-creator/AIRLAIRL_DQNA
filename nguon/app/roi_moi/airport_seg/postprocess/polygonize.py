from __future__ import annotations

import math
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import cv2
import geopandas as gpd
import numpy as np
import rasterio
from rasterio.features import shapes
from scipy.ndimage import binary_fill_holes, distance_transform_edt
from shapely.geometry import MultiPolygon, Point, Polygon, shape
from shapely.ops import nearest_points
from shapely.ops import snap as shp_snap
from shapely.ops import unary_union

CLASS_PRIORITY_LUT = np.array([0, 4, 3, 1, 2], dtype=np.uint8)


def _snap_orthogonal_ring(
    coords: List[Tuple[float, float]],
    angle_tol_deg: float = 10.0,
) -> List[Tuple[float, float]]:
    if len(coords) < 5:
        return coords
    pts = list(coords[:-1])
    if len(pts) < 4:
        return coords

    max_len = -1.0
    dom_angle = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        ln = math.hypot(dx, dy)
        if ln > max_len:
            max_len = ln
            dom_angle = math.atan2(dy, dx)

    tol = math.radians(angle_tol_deg)
    c, s = math.cos(-dom_angle), math.sin(-dom_angle)
    rc, rs = math.cos(dom_angle), math.sin(dom_angle)

    rot = [(x * c - y * s, x * s + y * c) for x, y in pts]
    out_rot = list(rot)
    for i in range(n):
        x1, y1 = out_rot[i]
        x2, y2 = out_rot[(i + 1) % n]
        dx, dy = x2 - x1, y2 - y1
        if math.hypot(dx, dy) < 1e-3:
            continue
        ang = math.atan2(dy, dx)
        if abs(ang) < tol or abs(abs(ang) - math.pi) < tol:
            ym = 0.5 * (y1 + y2)
            out_rot[i] = (x1, ym)
            out_rot[(i + 1) % n] = (x2, ym)
        elif abs(abs(ang) - math.pi / 2) < tol:
            xm = 0.5 * (x1 + x2)
            out_rot[i] = (xm, y1)
            out_rot[(i + 1) % n] = (xm, y2)

    out_pts = [(x * rc - y * rs, x * rs + y * rc) for x, y in out_rot]
    out_pts.append(out_pts[0])
    return out_pts


def _prune_collinear_ring(
    coords: List[Tuple[float, float]],
    min_turn_deg: float = 12.0,
) -> List[Tuple[float, float]]:
    if len(coords) < 5:
        return coords
    pts = list(coords[:-1])
    if len(pts) < 4:
        return coords

    changed = True
    while changed and len(pts) > 4:
        changed = False
        n = len(pts)
        min_ang = float("inf")
        drop_idx = -1
        for i in range(n):
            px, py = pts[(i - 1) % n]
            cx, cy = pts[i]
            nx, ny = pts[(i + 1) % n]
            v1x, v1y = cx - px, cy - py
            v2x, v2y = nx - cx, ny - cy
            l1 = math.hypot(v1x, v1y)
            l2 = math.hypot(v2x, v2y)
            if l1 < 1e-6 or l2 < 1e-6:
                drop_idx = i
                min_ang = 0.0
                break
            cos_a = max(-1.0, min(1.0, (v1x * v2x + v1y * v2y) / (l1 * l2)))
            turn_deg = math.degrees(math.acos(cos_a))
            if turn_deg < min_ang:
                min_ang = turn_deg
                drop_idx = i
        if drop_idx >= 0 and min_ang < min_turn_deg:
            pts.pop(drop_idx)
            changed = True

    pts.append(pts[0])
    return pts


def _cap_ring_vertices_vw(
    coords: List[Tuple[float, float]],
    max_verts: int = 28,
) -> List[Tuple[float, float]]:
    target = max(4, int(max_verts))
    pts = list(coords[:-1]) if len(coords) >= 2 and coords[0] == coords[-1] else list(coords)
    if len(pts) <= target:
        if pts:
            pts.append(pts[0])
        return pts

    while len(pts) > target and len(pts) > 4:
        n = len(pts)
        min_area = float("inf")
        drop_idx = 0
        for i in range(n):
            x0, y0 = pts[(i - 1) % n]
            x1, y1 = pts[i]
            x2, y2 = pts[(i + 1) % n]
            area = 0.5 * abs((x0 - x2) * (y1 - y0) - (x0 - x1) * (y2 - y0))
            if area < min_area:
                min_area = area
                drop_idx = i
        pts.pop(drop_idx)

    pts.append(pts[0])
    return pts


def _extract_largest_polygon(geom) -> Optional[Polygon]:
    if geom is None or geom.is_empty:
        return None
    if isinstance(geom, Polygon):
        return geom
    if isinstance(geom, MultiPolygon) or hasattr(geom, "geoms"):
        polys = [p for p in geom.geoms if isinstance(p, Polygon) and not p.is_empty]
        return max(polys, key=lambda p: p.area) if polys else None
    return None


def _polygon_iou(a: Polygon, b: Polygon) -> float:
    try:
        inter = a.intersection(b).area
        union = a.union(b).area
        return float(inter / max(1e-6, union))
    except Exception:
        return 0.0


def _ring_vertex_count(geom: Polygon) -> int:
    return max(0, len(geom.exterior.coords) - 1)


def _try_regularize(
    geom: Polygon,
    tol: float,
    min_turn_deg: float,
    angle_tol_deg: float,
) -> Optional[Polygon]:
    simp = _extract_largest_polygon(geom.simplify(tol, preserve_topology=True))
    if simp is None or simp.is_empty:
        return None
    ext = list(simp.exterior.coords)
    if min_turn_deg > 0:
        ext = _prune_collinear_ring(ext, min_turn_deg=min_turn_deg)
    if angle_tol_deg > 0:
        ext = _snap_orthogonal_ring(ext, angle_tol_deg=angle_tol_deg)
    if len(ext) < 4:
        return simp
    cand = Polygon(ext)
    if not cand.is_valid:
        cand = cand.buffer(0)
    return _extract_largest_polygon(cand)


def _force_cap_polygon(geom: Polygon, max_verts: int) -> Polygon:
    cap = max(4, int(max_verts))
    if _ring_vertex_count(geom) <= cap:
        return geom
    ext = _cap_ring_vertices_vw(list(geom.exterior.coords), max_verts=cap)
    cand = Polygon(ext)
    if not cand.is_valid:
        cand = cand.buffer(0)
    repaired = _extract_largest_polygon(cand)
    if repaired is not None and not repaired.is_empty and _ring_vertex_count(repaired) <= cap:
        return repaired
    if repaired is not None and not repaired.is_empty:
        ext2 = _cap_ring_vertices_vw(list(repaired.exterior.coords), max_verts=cap)
        c2 = Polygon(ext2)
        if c2.is_valid and not c2.is_empty and _ring_vertex_count(c2) <= cap:
            return c2
    hull = _extract_largest_polygon(geom.convex_hull)
    if hull is not None and not hull.is_empty:
        if _ring_vertex_count(hull) <= cap:
            return hull
        ext_h = _cap_ring_vertices_vw(list(hull.exterior.coords), max_verts=cap)
        ch = Polygon(ext_h)
        if not ch.is_valid:
            ch = ch.buffer(0)
        rep_h = _extract_largest_polygon(ch)
        if rep_h is not None and not rep_h.is_empty:
            return rep_h
    return geom


def regularize_polygon(
    geom: Polygon,
    simplify_px: float = 3.5,
    angle_tol_deg: float = 10.0,
    adaptive_perim_frac: float = 0.008,
    min_turn_deg: float = 12.0,
    min_iou: float = 0.90,
    max_verts: Optional[int] = 28,
    min_iou_relaxed: float = 0.85,
) -> Polygon:
    base_tol = float(simplify_px)
    tol = max(base_tol, float(adaptive_perim_frac) * float(geom.length)) if adaptive_perim_frac > 0 else base_tol
    cap = int(max_verts) if max_verts is not None and max_verts >= 4 else None

    def _ok_verts(p: Optional[Polygon]) -> bool:
        if p is None or p.is_empty:
            return False
        return True if cap is None else (4 <= _ring_vertex_count(p) <= cap)

    tier_attempts = [
        (tol, min_turn_deg, angle_tol_deg),
        (tol, min_turn_deg, 0.0),
        (max(base_tol, 0.6 * tol), min(float(min_turn_deg), 10.0), 0.0),
    ]
    for t_val, turn_val, ang_val in tier_attempts:
        cand = _try_regularize(geom, tol=t_val, min_turn_deg=turn_val, angle_tol_deg=ang_val)
        if _ok_verts(cand) and _polygon_iou(cand, geom) >= min_iou:
            return cand

    if cap is not None:
        max_sweep_tol = max(tol * 1.5, 0.045 * float(geom.length))
        tol_grid = np.linspace(tol, max_sweep_tol, 8)
        turn_grid = (12.0, 16.0, 20.0, 24.0)
        best_cand: Optional[Polygon] = None
        best_iou = -1.0
        for t_val in tol_grid:
            for turn_val in turn_grid:
                cand = _try_regularize(geom, tol=float(t_val), min_turn_deg=turn_val, angle_tol_deg=0.0)
                if _ok_verts(cand):
                    sc = _polygon_iou(cand, geom)
                    if sc > best_iou:
                        best_iou = sc
                        best_cand = cand
        if best_cand is not None and best_iou >= min_iou_relaxed:
            return best_cand
        if best_cand is not None and best_iou >= 0.78:
            return best_cand

        seed = _extract_largest_polygon(geom.simplify(tol, preserve_topology=True)) or geom
        if best_cand is not None:
            vw_seed = _force_cap_polygon(seed, cap)
            if _ok_verts(vw_seed) and _polygon_iou(vw_seed, geom) > best_iou:
                return vw_seed
            return best_cand
        return _force_cap_polygon(seed, cap)

    cand_gentle = _try_regularize(geom, tol=base_tol, min_turn_deg=min(float(min_turn_deg), 8.0), angle_tol_deg=angle_tol_deg)
    if cand_gentle is not None and _polygon_iou(cand_gentle, geom) >= min_iou:
        return cand_gentle
    fallback = _extract_largest_polygon(geom.simplify(base_tol, preserve_topology=True))
    return fallback if fallback is not None else geom


def _protected_component_opening(
    binary_mask: np.ndarray,
    effective_gsd: float,
    opening_radius_m: float,
    min_px: int,
    keep_ratio_min: float = 0.70,
) -> np.ndarray:
    r_px = min(12, int(round(float(opening_radius_m) / max(1e-6, float(effective_gsd)))))
    if r_px < 2 or not binary_mask.any():
        return binary_mask

    h, w = binary_mask.shape
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(binary_mask, connectivity=8)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r_px + 1, 2 * r_px + 1))
    out = np.zeros_like(binary_mask, dtype=np.uint8)
    pad = r_px + 2

    for lbl in range(1, num_labels):
        orig_area = int(stats[lbl, cv2.CC_STAT_AREA])
        if orig_area < min_px:
            continue
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        x0, y0 = max(0, x - pad), max(0, y - pad)
        x1, y1 = min(w, x + bw + pad), min(h, y + bh + pad)
        comp = (labels[y0:y1, x0:x1] == lbl).astype(np.uint8)
        opened = cv2.morphologyEx(comp, cv2.MORPH_OPEN, kernel)

        n2, l2, s2, _ = cv2.connectedComponentsWithStats(opened, connectivity=8)
        kept = np.zeros_like(opened, dtype=np.uint8)
        for lbl2 in range(1, n2):
            if int(s2[lbl2, cv2.CC_STAT_AREA]) >= min_px:
                kept[l2 == lbl2] = 1
        kept = binary_fill_holes(kept).astype(np.uint8)

        if int(kept.sum()) >= keep_ratio_min * orig_area:
            out[y0:y1, x0:x1][kept > 0] = 1
        else:
            out[y0:y1, x0:x1][comp > 0] = 1

    return out


def rasterize_polygons_mask(
    polys: List[Polygon],
    out_shape: Tuple[int, int],
) -> np.ndarray:
    h, w = int(out_shape[0]), int(out_shape[1])
    mask = np.zeros((h, w), dtype=np.uint8)
    for p in polys:
        if not isinstance(p, Polygon) or p.is_empty:
            continue
        ext_pts = np.round(np.asarray(p.exterior.coords, dtype=np.float64)).astype(np.int32)
        ext_pts[:, 0] = np.clip(ext_pts[:, 0], 0, w - 1)
        ext_pts[:, 1] = np.clip(ext_pts[:, 1], 0, h - 1)
        cv2.fillPoly(mask, [ext_pts], 1)
        for hole in p.interiors:
            hole_pts = np.round(np.asarray(hole.coords, dtype=np.float64)).astype(np.int32)
            hole_pts[:, 0] = np.clip(hole_pts[:, 0], 0, w - 1)
            hole_pts[:, 1] = np.clip(hole_pts[:, 1], 0, h - 1)
            cv2.fillPoly(mask, [hole_pts], 0)
    return mask


def postprocess_roi(
    prob_map: np.ndarray,
    threshold: float = 0.35,
    min_area_ratio: float = 0.01,
    simplify_px: float = 3.5,
    ortho_angle_deg: float = 10.0,
    adaptive_perim_frac: float = 0.008,
    min_turn_deg: float = 12.0,
    rasterize_polys: bool = True,
    effective_gsd: Optional[float] = None,
    min_area_m2: Optional[float] = 30000.0,
    opening_radius_m: float = 10.0,
    max_verts: Optional[int] = 28,
) -> Tuple[np.ndarray, List[Polygon]]:
    mask = (prob_map >= float(threshold)).astype(np.uint8)
    if mask.sum() == 0:
        return mask, []

    mask = binary_fill_holes(mask).astype(np.uint8)

    if effective_gsd is not None and effective_gsd > 0 and min_area_m2 is not None and min_area_m2 > 0:
        min_px = max(25, int(round(float(min_area_m2) / (float(effective_gsd) ** 2))))
    else:
        min_px = max(25, int(round(prob_map.size * min_area_ratio)))

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    cleaned = np.zeros_like(mask, dtype=np.uint8)
    for lbl in range(1, num_labels):
        if int(stats[lbl, cv2.CC_STAT_AREA]) >= min_px:
            cleaned[labels == lbl] = 1

    if cleaned.any() and effective_gsd is not None and effective_gsd > 0 and opening_radius_m > 0:
        cleaned = _protected_component_opening(
            cleaned,
            effective_gsd=float(effective_gsd),
            opening_radius_m=float(opening_radius_m),
            min_px=min_px,
            keep_ratio_min=0.70,
        )

    if cleaned.any():
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        cleaned = cv2.morphologyEx(cleaned, cv2.MORPH_CLOSE, k)
        cleaned = binary_fill_holes(cleaned).astype(np.uint8)

    polys: List[Polygon] = []
    for geom_dict, val in shapes(cleaned, mask=cleaned.astype(bool)):
        if val != 1:
            continue
        poly = shape(geom_dict)
        items = [poly] if isinstance(poly, Polygon) else (list(poly.geoms) if isinstance(poly, MultiPolygon) else [])
        for p in items:
            if isinstance(p, Polygon) and p.area >= min_px:
                polys.append(
                    regularize_polygon(
                        p,
                        simplify_px=simplify_px,
                        angle_tol_deg=ortho_angle_deg,
                        adaptive_perim_frac=adaptive_perim_frac,
                        min_turn_deg=min_turn_deg,
                        max_verts=max_verts,
                    )
                )

    if rasterize_polys and polys:
        straight_mask = rasterize_polygons_mask(polys, cleaned.shape)
        inter = int((straight_mask & cleaned).sum())
        union = int((straight_mask | cleaned).sum())
        if union > 0 and (inter / union) >= 0.80:
            return straight_mask, polys

    return cleaned, polys


def filter_rois_by_phase2(
    roi_polys: List[Polygon],
    infra_masks_per_roi: List[np.ndarray],
    roi_local_masks: List[np.ndarray],
    gsd_per_roi: List[float],
    is_fake_gsd: bool = False,
) -> List[int]:
    n = len(roi_polys)
    if n == 0:
        return []
    rw_px_list: List[int] = []
    tx_px_list: List[int] = []
    ap_px_list: List[int] = []
    px_area_list: List[float] = []

    for i in range(n):
        infra = infra_masks_per_roi[i]
        roi_m = roi_local_masks[i] > 0
        gsd = max(1e-6, float(gsd_per_roi[i]))
        px_area_list.append(gsd * gsd)
        rw_px_list.append(int(((infra == 1) & roi_m).sum()))
        tx_px_list.append(int(((infra == 2) & roi_m).sum()))
        ap_px_list.append(int(((infra == 4) & roi_m).sum()))

    primary_idx = max(range(n), key=lambda k: 4 * rw_px_list[k] + 2 * tx_px_list[k] + ap_px_list[k])
    keep: List[int] = []

    for i in range(n):
        rw_px = rw_px_list[i]
        tx_px = tx_px_list[i]
        ap_px = ap_px_list[i]
        px_area = px_area_list[i]
        rw_m2 = rw_px * px_area
        tx_m2 = tx_px * px_area
        ap_m2 = ap_px * px_area

        if i == primary_idx:
            if is_fake_gsd:
                drop = rw_px < 300 and (tx_px + ap_px) < 900
            else:
                drop = rw_m2 < 1000.0 and (tx_m2 + ap_m2) < 3000.0
        else:
            if is_fake_gsd:
                keep_sec = (rw_px >= 800) or (rw_px >= 250 and tx_px >= 1500)
            else:
                keep_sec = (rw_m2 >= 3000.0) or (rw_m2 >= 1000.0 and tx_m2 >= 6000.0)
            drop = not keep_sec

        if not drop:
            keep.append(i)
    return keep


def _component_pca_stats(comp_mask: np.ndarray) -> Optional[dict]:
    ys, xs = np.where(comp_mask > 0)
    if len(xs) < 20:
        return None
    pts = np.column_stack([xs.astype(np.float64), ys.astype(np.float64)])
    mean = pts.mean(axis=0)
    centered = pts - mean
    cov = np.cov(centered.T)
    eigvals, eigvecs = np.linalg.eigh(cov)
    u = eigvecs[:, 1]
    u = u / max(1e-12, float(np.linalg.norm(u)))
    v = np.array([-u[1], u[0]], dtype=np.float64)
    proj_u = centered @ u
    proj_v = centered @ v
    u_min, u_max = float(proj_u.min()), float(proj_u.max())
    v_min, v_max = float(proj_v.min()), float(proj_v.max())
    length = max(1e-3, u_max - u_min)
    width = max(1e-3, v_max - v_min)
    return {
        "mean": mean,
        "u": u,
        "v": v,
        "u_min": u_min,
        "u_max": u_max,
        "length": length,
        "width": width,
        "aspect": length / width,
        "area_px": int(len(xs)),
    }


def _bridge_collinear_runways(
    runway_mask: np.ndarray,
    gsd_m_per_px: float = 1.0,
    max_gap_m: float = 120.0,
    angle_tol_deg: float = 10.0,
    paved_mask: Optional[np.ndarray] = None,
    max_paved_gap_m: float = 350.0,
) -> np.ndarray:
    if not runway_mask.any():
        return runway_mask
    h, w = runway_mask.shape
    gsd = max(1e-6, float(gsd_m_per_px))
    px_area = gsd * gsd
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(runway_mask, connectivity=8)
    if num_labels <= 1:
        return runway_mask

    comps = []
    small_speckles = []
    for lbl in range(1, num_labels):
        area_px = int(stats[lbl, cv2.CC_STAT_AREA])
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        if area_px < 20:
            small_speckles.append((lbl, x, y, bw, bh, area_px))
            continue
        comp_sub = (labels[y : y + bh, x : x + bw] == lbl).astype(np.uint8)
        st = _component_pca_stats(comp_sub)
        if st is None:
            small_speckles.append((lbl, x, y, bw, bh, area_px))
            continue
        st["mean"] = st["mean"] + np.array([float(x), float(y)], dtype=np.float64)
        st["lbl"] = lbl
        st["bbox"] = (x, y, bw, bh)
        comps.append(st)

    elongated = [c for c in comps if c["aspect"] >= 2.2]
    out = runway_mask.copy()
    if elongated:
        for lbl, x, y, bw, bh, area_px in small_speckles:
            if (area_px * px_area) < 2500.0:
                out[y : y + bh, x : x + bw][labels[y : y + bh, x : x + bw] == lbl] = 0
        for c in comps:
            if c["aspect"] < 2.2 and (c["area_px"] * px_area) < 2500.0:
                x, y, bw, bh = c["bbox"]
                out[y : y + bh, x : x + bw][labels[y : y + bh, x : x + bw] == c["lbl"]] = 0

    cos_tol = math.cos(math.radians(angle_tol_deg))
    unpaved_gap_px = float(max_gap_m) / gsd
    hard_gap_px = float(max(max_gap_m, max_paved_gap_m if paved_mask is not None else max_gap_m)) / gsd

    for i in range(len(elongated)):
        ci = elongated[i]
        for j in range(i + 1, len(elongated)):
            cj = elongated[j]
            dot_u = float(abs(np.dot(ci["u"], cj["u"])))
            if dot_u < cos_tol:
                continue
            u = ci["u"] + (cj["u"] if np.dot(ci["u"], cj["u"]) >= 0 else -cj["u"])
            u = u / max(1e-12, float(np.linalg.norm(u)))
            v = np.array([-u[1], u[0]], dtype=np.float64)

            delta = cj["mean"] - ci["mean"]
            lat_off = abs(float(np.dot(delta, v)))
            if lat_off > 1.5 * max(ci["width"], cj["width"]):
                continue

            i_pts_u = np.array([ci["u_min"], ci["u_max"]]) * float(np.dot(ci["u"], u))
            j_pts_u = np.array([cj["u_min"], cj["u_max"]]) * float(np.dot(cj["u"], u)) + float(np.dot(delta, u))
            ia, ib = float(i_pts_u.min()), float(i_pts_u.max())
            ja, jb = float(j_pts_u.min()), float(j_pts_u.max())

            if ib < ja:
                gap = ja - ib
                p_start = ci["mean"] + u * ib
                p_end = ci["mean"] + u * ja
            elif jb < ia:
                gap = ia - jb
                p_start = ci["mean"] + u * jb
                p_end = ci["mean"] + u * ia
            else:
                continue

            if gap <= 0.0 or gap > hard_gap_px:
                continue

            half_w = 0.425 * min(ci["width"], cj["width"])
            p_start = p_start - u * 1.5
            p_end = p_end + u * 1.5
            quad = np.array(
                [
                    p_start + v * half_w,
                    p_end + v * half_w,
                    p_end - v * half_w,
                    p_start - v * half_w,
                ],
                dtype=np.float64,
            )
            quad_i32 = np.round(quad).astype(np.int32)
            if gap > unpaved_gap_px:
                if paved_mask is None:
                    continue
                qx0 = max(0, int(quad_i32[:, 0].min()))
                qy0 = max(0, int(quad_i32[:, 1].min()))
                qx1 = min(w, int(quad_i32[:, 0].max()) + 1)
                qy1 = min(h, int(quad_i32[:, 1].max()) + 1)
                if qx1 <= qx0 or qy1 <= qy0:
                    continue
                q_mask = np.zeros((qy1 - qy0, qx1 - qx0), dtype=np.uint8)
                q_shifted = quad_i32 - np.array([[qx0, qy0]], dtype=np.int32)
                cv2.fillConvexPoly(q_mask, q_shifted, 1)
                q_area = int((q_mask > 0).sum())
                if q_area == 0:
                    continue
                paved_frac = float(((paved_mask[qy0:qy1, qx0:qx1] > 0) & (q_mask > 0)).sum()) / float(q_area)
                if paved_frac < 0.50:
                    continue
            cv2.fillConvexPoly(out, quad_i32, 1)

    return out


def _snap_runway_rect(
    runway_mask: np.ndarray,
    iou_min: float = 0.90,
    min_aspect: float = 4.5,
) -> np.ndarray:
    h, w = runway_mask.shape
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(runway_mask, connectivity=8)
    out = np.zeros_like(runway_mask, dtype=np.uint8)
    for lbl in range(1, num_labels):
        area_px = int(stats[lbl, cv2.CC_STAT_AREA])
        if area_px < 40:
            continue
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        x0 = max(0, x - 2)
        y0 = max(0, y - 2)
        x1 = min(w, x + bw + 2)
        y1 = min(h, y + bh + 2)
        comp_sub = (labels[y0:y1, x0:x1] == lbl).astype(np.uint8)
        pts = np.column_stack(np.where(comp_sub > 0))[:, ::-1].astype(np.float32)
        rect = cv2.minAreaRect(pts)
        rw, rh = rect[1]
        aspect = max(float(rw), float(rh)) / max(1e-3, min(float(rw), float(rh)))
        if aspect < min_aspect:
            out[y0:y1, x0:x1][comp_sub > 0] = 1
            continue
        box = np.int32(cv2.boxPoints(rect))
        rect_sub = np.zeros_like(comp_sub, dtype=np.uint8)
        cv2.fillConvexPoly(rect_sub, box, 1)
        inter = int((rect_sub & comp_sub).sum())
        union = int((rect_sub | comp_sub).sum())
        if union > 0 and (inter / union) >= iou_min:
            out[y0:y1, x0:x1][rect_sub > 0] = 1
        else:
            out[y0:y1, x0:x1][comp_sub > 0] = 1
    return out


def _filter_isolated_aprons(
    apron_mask: np.ndarray,
    runway_mask: np.ndarray,
    taxi_mask: np.ndarray,
    gsd_m_per_px: float = 1.0,
    max_dist_m: float = 45.0,
    max_drop_area_m2: float = 40000.0,
    max_drop_frac: float = 0.35,
    min_anchor_px: int = 500,
) -> np.ndarray:
    if not apron_mask.any():
        return apron_mask
    anchor = (runway_mask > 0) | (taxi_mask > 0)
    if int(anchor.sum()) < int(min_anchor_px):
        return apron_mask

    total_apron_px = int(apron_mask.sum())
    if total_apron_px == 0:
        return apron_mask

    h, w = apron_mask.shape
    gsd = max(1e-6, float(gsd_m_per_px))
    px_area = gsd * gsd
    if max(h, w) > 1600:
        sw = max(64, w // 2)
        sh = max(64, h // 2)
        anchor_s = cv2.resize(anchor.astype(np.uint8), (sw, sh), interpolation=cv2.INTER_AREA) > 0
        if anchor_s.any():
            dist_s = distance_transform_edt(~anchor_s) * (gsd * (float(w) / float(sw)))
            dist_m = cv2.resize(dist_s.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)
        else:
            dist_m = distance_transform_edt(~anchor) * gsd
    else:
        dist_m = distance_transform_edt(~anchor) * gsd

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(apron_mask, connectivity=8)
    out = np.zeros_like(apron_mask, dtype=np.uint8)
    for lbl in range(1, num_labels):
        comp_area_px = int(stats[lbl, cv2.CC_STAT_AREA])
        comp_area_m2 = comp_area_px * px_area
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        comp_sub = labels[y : y + bh, x : x + bw] == lbl
        min_d = float(dist_m[y : y + bh, x : x + bw][comp_sub].min())
        drop = (
            min_d > float(max_dist_m)
            and comp_area_m2 < float(max_drop_area_m2)
            and comp_area_px < float(max_drop_frac) * total_apron_px
        )
        if not drop:
            out[y : y + bh, x : x + bw][comp_sub] = 1
    return out


def merge_infra_priority(
    dst: np.ndarray,
    src: np.ndarray,
    valid_mask: Optional[np.ndarray] = None,
) -> np.ndarray:
    dst_prio = CLASS_PRIORITY_LUT[np.clip(dst, 0, 4)]
    src_prio = CLASS_PRIORITY_LUT[np.clip(src, 0, 4)]
    take = (src > 0) & (src_prio >= dst_prio)
    if valid_mask is not None:
        take = take & (valid_mask > 0)
    dst[take] = src[take]
    return dst


def _estimate_radon_axes(
    comp_mask: np.ndarray,
    gsd_m_per_px: float,
    max_axes: int = 4,
    min_sep_deg: float = 18.0,
    score_ratio_min: float = 0.20,
) -> List[float]:
    h, w = comp_mask.shape[:2]
    target_gsd = 2.5
    sc = min(1.0, float(gsd_m_per_px) / target_gsd)
    if max(h, w) * sc > 512.0:
        sc = 512.0 / float(max(h, w))
    if sc < 0.999:
        sw = max(16, int(round(w * sc)))
        sh = max(16, int(round(h * sc)))
        work = (cv2.resize(comp_mask.astype(np.uint8), (sw, sh), interpolation=cv2.INTER_AREA) > 0).astype(np.float32)
    else:
        work = (comp_mask > 0).astype(np.float32)
    sh, sw = work.shape[:2]
    diag = int(math.ceil(math.hypot(sh, sw))) + 4
    canvas = np.zeros((diag, diag), dtype=np.float32)
    oy = (diag - sh) // 2
    ox = (diag - sw) // 2
    canvas[oy : oy + sh, ox : ox + sw] = work
    center = (diag * 0.5, diag * 0.5)

    def _score_deg(d: float) -> float:
        mat = cv2.getRotationMatrix2D(center, float(d % 180.0), 1.0)
        rot = cv2.warpAffine(canvas, mat, (diag, diag), flags=cv2.INTER_NEAREST, borderValue=0.0)
        row_sum = rot.sum(axis=1)
        return float(np.max(row_sum * row_sum))

    scores: List[Tuple[float, float]] = [(_score_deg(float(deg)), float(deg)) for deg in range(0, 180, 4)]
    scores.sort(key=lambda t: t[0], reverse=True)
    if not scores or scores[0][0] <= 0.0:
        return []
    best_e = scores[0][0]
    chosen: List[float] = []
    for energy, deg in scores:
        if energy < score_ratio_min * best_e:
            break
        ok = True
        for prev in chosen:
            diff = abs(deg - prev) % 180.0
            diff = min(diff, 180.0 - diff)
            if diff < min_sep_deg:
                ok = False
                break
        if ok:
            best_d = deg
            best_loc = energy
            for delta in (-3.0, -2.0, -1.0, 1.0, 2.0, 3.0):
                cand_d = (deg + delta) % 180.0
                sc_d = _score_deg(cand_d)
                if sc_d > best_loc:
                    best_loc = sc_d
                    best_d = cand_d
            chosen.append(best_d)
            if len(chosen) >= max_axes:
                break
    return chosen


def _directional_line_kernel(length_px: int, angle_deg: float, thickness: int = 3) -> np.ndarray:
    ln = max(5, int(length_px))
    if ln % 2 == 0:
        ln += 1
    half = ln // 2
    rad = math.radians(float(angle_deg))
    dx = math.cos(rad) * half
    dy = math.sin(rad) * half
    k = np.zeros((ln, ln), dtype=np.uint8)
    cx, cy = half, half
    p1 = (int(round(cx - dx)), int(round(cy - dy)))
    p2 = (int(round(cx + dx)), int(round(cy + dy)))
    cv2.line(k, p1, p2, 1, thickness=max(1, int(thickness)))
    return k


def _decouple_runway_taxiway_graph(
    runway_mask: np.ndarray,
    taxi_mask: np.ndarray,
    apron_mask: Optional[np.ndarray],
    gsd_m_per_px: float = 1.0,
) -> Tuple[np.ndarray, np.ndarray]:
    if not runway_mask.any() or apron_mask is None or not apron_mask.any():
        return runway_mask, taxi_mask
    gsd = max(1e-6, float(gsd_m_per_px))
    px_area = gsd * gsd
    rw_out = (runway_mask > 0).astype(np.uint8).copy()
    tx_out = (taxi_mask > 0).astype(np.uint8).copy()

    ap_r = max(1, min(25, int(round(15.0 / gsd))))
    k_ap = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * ap_r + 1, 2 * ap_r + 1))
    ap_dil = cv2.dilate((apron_mask > 0).astype(np.uint8), k_ap, iterations=1) > 0

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(rw_out, connectivity=8)
    for lbl in range(1, num_labels):
        area_px = int(stats[lbl, cv2.CC_STAT_AREA])
        area_m2 = area_px * px_area
        if area_m2 < 20000.0:
            continue
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        bw = int(stats[lbl, cv2.CC_STAT_WIDTH])
        bh = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        comp_sub = (labels[y : y + bh, x : x + bw] == lbl).astype(np.uint8)
        ap_cnt_m2 = float(((comp_sub > 0) & ap_dil[y : y + bh, x : x + bw]).sum()) * px_area
        if ap_cnt_m2 < 400.0:
            continue
        pts = np.column_stack(np.where(comp_sub > 0))[:, ::-1].astype(np.float32)
        if len(pts) < 20:
            continue
        rect = cv2.minAreaRect(pts)
        rw_l = float(max(rect[1][0], rect[1][1]))
        rw_w = float(max(1e-3, min(rect[1][0], rect[1][1])))
        fill = float(area_px) / max(1.0, rw_l * rw_w)
        if (rw_w * gsd) < 140.0 or fill >= 0.32:
            continue

        axes = _estimate_radon_axes(comp_sub, gsd_m_per_px=gsd, max_axes=4, min_sep_deg=18.0, score_ratio_min=0.20)
        if not axes:
            continue
        pad_c = cv2.copyMakeBorder(comp_sub, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0)
        edt = distance_transform_edt(pad_c)[1:-1, 1:-1]
        p80_r = float(np.percentile(edt[comp_sub > 0], 80)) if comp_sub.any() else 3.0
        l_open_m = min(180.0, max(90.0, 0.35 * rw_l * gsd))
        l_open_px = max(7, int(round(l_open_m / gsd)))
        if max(bh, bw) < l_open_px:
            continue
        corr = np.zeros_like(comp_sub, dtype=np.uint8)
        for deg in axes:
            kern = _directional_line_kernel(l_open_px, deg, thickness=3)
            opened = cv2.morphologyEx(comp_sub, cv2.MORPH_OPEN, kern)
            if opened.any():
                corr |= opened
        if corr.any():
            dil_r = max(2, min(14, int(round(0.45 * p80_r))))
            kd = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * dil_r + 1, 2 * dil_r + 1))
            corr = cv2.dilate(corr, kd, iterations=1) & comp_sub
        if int(corr.sum()) >= int(0.22 * area_px):
            stripped = (comp_sub > 0) & (corr == 0)
            rw_sub = rw_out[y : y + bh, x : x + bw]
            tx_sub = tx_out[y : y + bh, x : x + bw]
            rw_sub[stripped] = 0
            tx_sub[stripped] = 1

    if not rw_out.any():
        return rw_out, tx_out

    num2, lab2, st2, _ = cv2.connectedComponentsWithStats(rw_out, connectivity=8)
    comps = []
    for lbl in range(1, num2):
        area_px = int(st2[lbl, cv2.CC_STAT_AREA])
        area_m2 = area_px * px_area
        if area_px < 20 or area_m2 < 5000.0:
            continue
        x = int(st2[lbl, cv2.CC_STAT_LEFT])
        y = int(st2[lbl, cv2.CC_STAT_TOP])
        bw = int(st2[lbl, cv2.CC_STAT_WIDTH])
        bh = int(st2[lbl, cv2.CC_STAT_HEIGHT])
        comp_sub = (lab2[y : y + bh, x : x + bw] == lbl).astype(np.uint8)
        pca = _component_pca_stats(comp_sub)
        if pca is None or pca["aspect"] < 1.8:
            continue
        pad_c = cv2.copyMakeBorder(comp_sub, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0)
        edt = distance_transform_edt(pad_c)[1:-1, 1:-1]
        edt_vals = edt[comp_sub > 0]
        w_m = float(2.0 * np.median(edt_vals) * gsd) if edt_vals.size > 0 else float(pca["width"] * gsd)
        ap_contact_m2 = float(((comp_sub > 0) & ap_dil[y : y + bh, x : x + bw]).sum()) * px_area
        comps.append(
            {
                "lbl": lbl,
                "bbox": (x, y, bw, bh),
                "mean": pca["mean"] + np.array([float(x), float(y)], dtype=np.float64),
                "u": pca["u"],
                "l_m": float(pca["length"] * gsd),
                "w_m": w_m,
                "ap_contact_m2": ap_contact_m2,
            }
        )

    if not comps:
        return rw_out, tx_out

    main_comp = max(comps, key=lambda c: c["l_m"])
    l_max = main_comp["l_m"]
    w_main = main_comp["w_m"]
    demote: set[int] = set()
    if l_max >= 1100.0:
        for c in comps:
            if c["l_m"] < 0.50 * l_max and c["ap_contact_m2"] >= 250.0 and c["w_m"] <= 0.90 * w_main:
                demote.add(c["lbl"])
        cos_par = math.cos(math.radians(12.0))
        for i in range(len(comps)):
            ci = comps[i]
            if ci["l_m"] < 1100.0 or ci["lbl"] in demote:
                continue
            ui = ci["u"]
            vi = np.array([-ui[1], ui[0]], dtype=np.float64)
            for j in range(len(comps)):
                if i == j:
                    continue
                cj = comps[j]
                if cj["lbl"] in demote:
                    continue
                if abs(float(np.dot(ui, cj["u"]))) < cos_par:
                    continue
                lat_sep_m = abs(float(np.dot(cj["mean"] - ci["mean"], vi))) * gsd
                if not (40.0 <= lat_sep_m <= 300.0):
                    continue
                if cj["l_m"] <= 0.90 * ci["l_m"] and cj["ap_contact_m2"] >= max(250.0, 2.5 * ci["ap_contact_m2"]) and cj["w_m"] <= 0.95 * ci["w_m"]:
                    demote.add(cj["lbl"])
                elif cj["ap_contact_m2"] >= max(250.0, 2.5 * ci["ap_contact_m2"]) and cj["w_m"] <= 0.95 * ci["w_m"]:
                    demote.add(cj["lbl"])

    for c in comps:
        if c["lbl"] in demote:
            x, y, bw, bh = c["bbox"]
            sub_m = lab2[y : y + bh, x : x + bw] == c["lbl"]
            rw_out[y : y + bh, x : x + bw][sub_m] = 0
            tx_out[y : y + bh, x : x + bw][sub_m] = 1

    return rw_out, tx_out


def snap_infra_polygons_topology(
    class_geoms: Dict[int, List[Polygon]],
    snap_tol_geo: float = 4.0,
) -> Dict[int, List[Polygon]]:
    tol = float(snap_tol_geo)
    if tol <= 0.0:
        return class_geoms
    anchors = [g for g in (class_geoms.get(1, []) + class_geoms.get(4, [])) if isinstance(g, Polygon) and not g.is_empty]
    taxis = class_geoms.get(2, [])
    if not anchors or not taxis:
        return class_geoms

    anchor_bounds = [a.bounds for a in anchors]
    snapped_taxis: List[Polygon] = []
    for tx in taxis:
        if not isinstance(tx, Polygon) or tx.is_empty:
            continue
        x0, y0, x1, y1 = tx.bounds
        near = []
        for a, (ax0, ay0, ax1, ay1) in zip(anchors, anchor_bounds):
            if ax1 >= x0 - tol and ax0 <= x1 + tol and ay1 >= y0 - tol and ay0 <= y1 + tol:
                near.append(a)
        if near:
            try:
                ref = unary_union(near)
                g_sn = shp_snap(tx, ref, tol)
                rep = _extract_largest_polygon(g_sn if g_sn.is_valid else g_sn.buffer(0))
                if rep is not None and not rep.is_empty:
                    ext = list(rep.exterior.coords)
                    moved = False
                    new_ext = []
                    for px, py in ext[:-1]:
                        pt = Point(px, py)
                        if pt.distance(ref) <= tol:
                            np_ref = nearest_points(pt, ref)[1]
                            if pt.distance(np_ref) > 1e-6:
                                new_ext.append((float(np_ref.x), float(np_ref.y)))
                                moved = True
                                continue
                        new_ext.append((float(px), float(py)))
                    if moved and len(new_ext) >= 3:
                        new_ext.append(new_ext[0])
                        cand = Polygon(new_ext, list(rep.interiors))
                        if not cand.is_valid:
                            cand = cand.buffer(0)
                        rep2 = _extract_largest_polygon(cand)
                        if rep2 is not None and not rep2.is_empty and rep2.area >= 0.5 * tx.area:
                            rep = rep2
                    if rep.area >= 0.5 * tx.area:
                        snapped_taxis.append(rep)
                        continue
            except Exception:
                pass
        snapped_taxis.append(tx)

    out = dict(class_geoms)
    out[2] = snapped_taxis
    return out


def postprocess_phase2(
    pred_mask: np.ndarray,
    roi_mask: Optional[np.ndarray] = None,
    closing_kernel_px: int = 3,
    runway_rect_iou_min: float = 0.90,
    runway_min_aspect: float = 4.5,
    gsd_m_per_px: float = 1.0,
    enable_topo_rules: bool = True,
) -> np.ndarray:
    gsd = max(1e-6, float(gsd_m_per_px))
    out = np.zeros_like(pred_mask, dtype=np.uint8)

    road = (pred_mask == 3).astype(np.uint8)
    rd_k = max(int(closing_kernel_px), min(7, 2 * int(round(1.6 / gsd)) + 1)) if enable_topo_rules else int(closing_kernel_px)
    if rd_k >= 3 and road.any():
        k_rd = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (rd_k, rd_k))
        road = cv2.morphologyEx(road, cv2.MORPH_CLOSE, k_rd)
    out[road > 0] = 3

    taxi = (pred_mask == 2).astype(np.uint8)
    if closing_kernel_px >= 3 and taxi.any():
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (closing_kernel_px, closing_kernel_px))
        taxi = cv2.morphologyEx(taxi, cv2.MORPH_CLOSE, k)

    apron = (pred_mask == 4).astype(np.uint8)
    runway = (pred_mask == 1).astype(np.uint8)
    if runway.any():
        runway = binary_fill_holes(runway).astype(np.uint8)
        if enable_topo_rules:
            runway = _bridge_collinear_runways(
                runway,
                gsd_m_per_px=gsd,
                max_gap_m=120.0,
                angle_tol_deg=10.0,
                paved_mask=(pred_mask > 0),
                max_paved_gap_m=350.0,
            )
            runway, taxi = _decouple_runway_taxiway_graph(
                runway,
                taxi,
                apron,
                gsd_m_per_px=gsd,
            )
        runway = _snap_runway_rect(runway, iou_min=runway_rect_iou_min, min_aspect=runway_min_aspect)

    if apron.any():
        if enable_topo_rules:
            ap_r = max(1, min(9, int(round(6.0 / gsd))))
            ka = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * ap_r + 1, 2 * ap_r + 1))
            apron = cv2.morphologyEx(apron, cv2.MORPH_CLOSE, ka)
        apron = binary_fill_holes(apron).astype(np.uint8)
        if enable_topo_rules:
            apron = _filter_isolated_aprons(
                apron,
                runway_mask=runway,
                taxi_mask=taxi,
                gsd_m_per_px=gsd,
                max_dist_m=45.0,
                max_drop_area_m2=40000.0,
                max_drop_frac=0.35,
                min_anchor_px=500,
            )

    out[apron > 0] = 4
    out[taxi > 0] = 2
    out[runway > 0] = 1

    if roi_mask is not None:
        out[roi_mask == 0] = 0

    return out


def export_geotiff(array: np.ndarray, ref_geotiff: str | Path, out_path: str | Path) -> None:
    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(ref_geotiff) as src:
        profile = src.profile.copy()
        profile.update(
            driver="GTiff",
            count=1,
            dtype=rasterio.uint8,
            compress="lzw",
            nodata=0,
            tiled=True,
            blockxsize=512,
            blockysize=512,
            BIGTIFF="IF_SAFER",
        )
        arr = array.astype(np.uint8)
        if arr.shape != (src.height, src.width):
            arr = cv2.resize(arr, (src.width, src.height), interpolation=cv2.INTER_NEAREST)
        with rasterio.open(out_p, "w", **profile) as dst:
            dst.write(arr, 1)


def export_shapefile(
    binary_mask: np.ndarray,
    ref_geotiff: str | Path,
    out_path: str | Path,
    class_name: str,
    simplify_px: float = 2.0,
    ortho_angle_deg: float = 8.0,
    min_area_px: int = 20,
    max_verts: Optional[int] = 32,
    adaptive_perim_frac: float = 0.004,
) -> int:
    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)

    with rasterio.open(ref_geotiff) as src:
        arr = (binary_mask > 0).astype(np.uint8)
        if arr.shape != (src.height, src.width):
            arr = cv2.resize(arr, (src.width, src.height), interpolation=cv2.INTER_NEAREST)
        crs = src.crs
        transform = src.transform

    geoms = []
    for geom_dict, val in shapes(arr, mask=arr.astype(bool), transform=transform):
        if val != 1:
            continue
        poly = shape(geom_dict)
        if isinstance(poly, Polygon) and not poly.is_empty:
            tol = simplify_px * abs(transform.a)
            p_clean = regularize_polygon(
                poly,
                simplify_px=tol,
                angle_tol_deg=ortho_angle_deg,
                adaptive_perim_frac=adaptive_perim_frac,
                max_verts=max_verts,
            )
            if p_clean.area >= min_area_px * abs(transform.a * transform.e):
                geoms.append(p_clean)

    if not geoms:
        gdf = gpd.GeoDataFrame({"class": [], "id": []}, geometry=[], crs=crs)
    else:
        gdf = gpd.GeoDataFrame(
            {"class": [class_name] * len(geoms), "id": list(range(1, len(geoms) + 1))},
            geometry=geoms,
            crs=crs,
        )
    gdf.to_file(out_p, encoding="utf-8")
    return len(geoms)


def export_polygons_shapefile(
    polys_px: List[Polygon],
    ref_geotiff: str | Path,
    out_path: str | Path,
    class_name: str,
    src_shape: Optional[Tuple[int, int]] = None,
) -> Tuple[int, List[int]]:
    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)

    with rasterio.open(ref_geotiff) as src:
        crs = src.crs
        transform = src.transform
        ref_h, ref_w = src.height, src.width

    if src_shape is not None and (src_shape[0] != ref_h or src_shape[1] != ref_w):
        sx = ref_w / float(max(1, src_shape[1]))
        sy = ref_h / float(max(1, src_shape[0]))
    else:
        sx, sy = 1.0, 1.0

    def _to_geo(coords):
        return [transform * (float(x) * sx, float(y) * sy) for x, y in coords]

    geoms: List[Polygon] = []
    for p in polys_px:
        if not isinstance(p, Polygon) or p.is_empty:
            continue
        ext_geo = _to_geo(p.exterior.coords)
        holes_geo = [_to_geo(hole.coords) for hole in p.interiors if len(hole.coords) >= 4]
        gp = Polygon(ext_geo, holes_geo)
        if not gp.is_valid:
            gp = gp.buffer(0)
        if isinstance(gp, Polygon) and not gp.is_empty:
            geoms.append(gp)
        elif isinstance(gp, MultiPolygon):
            for sub in gp.geoms:
                if isinstance(sub, Polygon) and not sub.is_empty:
                    geoms.append(sub)

    if not geoms:
        gdf = gpd.GeoDataFrame({"class": [], "id": [], "n_verts": []}, geometry=[], crs=crs)
        vert_counts: List[int] = []
    else:
        vert_counts = [len(g.exterior.coords) - 1 for g in geoms]
        gdf = gpd.GeoDataFrame(
            {
                "class": [class_name] * len(geoms),
                "id": list(range(1, len(geoms) + 1)),
                "n_verts": vert_counts,
            },
            geometry=geoms,
            crs=crs,
        )
    gdf.to_file(out_p, encoding="utf-8")
    return len(geoms), vert_counts


def export_geo_polygons_shapefile(
    geoms: List[Polygon],
    crs,
    out_path: str | Path,
    class_name: str,
) -> int:
    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    valid_geoms = [g for g in geoms if isinstance(g, Polygon) and not g.is_empty]
    if not valid_geoms:
        gdf = gpd.GeoDataFrame({"class": [], "id": [], "n_verts": []}, geometry=[], crs=crs)
    else:
        gdf = gpd.GeoDataFrame(
            {
                "class": [class_name] * len(valid_geoms),
                "id": list(range(1, len(valid_geoms) + 1)),
                "n_verts": [len(g.exterior.coords) - 1 for g in valid_geoms],
            },
            geometry=valid_geoms,
            crs=crs,
        )
    gdf.to_file(out_p, encoding="utf-8")
    return len(valid_geoms)


def render_overlay(
    image_rgb: np.ndarray,
    roi_mask: np.ndarray,
    infra_mask: np.ndarray,
    out_path: str | Path,
    max_preview_side: int = 4096,
) -> None:
    h, w = image_rgb.shape[:2]
    if max_preview_side > 0 and max(h, w) > max_preview_side:
        sc = float(max_preview_side) / float(max(h, w))
        nw = max(1, int(round(w * sc)))
        nh = max(1, int(round(h * sc)))
        image_rgb = cv2.resize(image_rgb, (nw, nh), interpolation=cv2.INTER_AREA)
        roi_mask = cv2.resize(roi_mask.astype(np.uint8), (nw, nh), interpolation=cv2.INTER_NEAREST)
        infra_mask = cv2.resize(infra_mask.astype(np.uint8), (nw, nh), interpolation=cv2.INTER_NEAREST)

    colors = {
        1: np.array([220, 38, 38], dtype=np.float32),
        2: np.array([34, 197, 94], dtype=np.float32),
        3: np.array([37, 99, 235], dtype=np.float32),
        4: np.array([249, 115, 22], dtype=np.float32),
    }
    vis = image_rgb.astype(np.float32).copy()
    vis[roi_mask == 0] *= 0.45

    for cid, col in colors.items():
        m = infra_mask == cid
        if m.any():
            vis[m] = vis[m] * 0.42 + col * 0.58

    vis_u8 = np.clip(vis, 0, 255).astype(np.uint8)
    contours, _ = cv2.findContours((roi_mask > 0).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(vis_u8, contours, -1, (0, 229, 255), thickness=2)

    out_p = Path(out_path)
    out_p.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_p), cv2.cvtColor(vis_u8, cv2.COLOR_RGB2BGR), [int(cv2.IMWRITE_PNG_COMPRESSION), 1])
