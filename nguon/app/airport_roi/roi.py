"""ROI from the zone probability map (same rules as baseline/bench_eval.py, zone-only ROI, no margin)."""

from __future__ import annotations

import cv2
import numpy as np

THR = 0.5


def fill_holes(mask: np.ndarray) -> np.ndarray:
    m = mask.astype(np.uint8)
    h, w = m.shape
    pad = np.zeros((h + 2, w + 2), np.uint8)
    pad[1:-1, 1:-1] = m
    ff = pad.copy()
    cv2.floodFill(ff, np.zeros((h + 4, w + 4), np.uint8), (0, 0), 1)
    return (m > 0) | (ff[1:-1, 1:-1] == 0)


def postprocess_zone(prob: np.ndarray, thr: float = THR, keep_ratio: float = 0.2) -> np.ndarray:
    """Threshold, keep components >= keep_ratio x the largest, fill holes."""
    m = (prob >= thr).astype(np.uint8)
    n, lbl, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    if n <= 1:
        return m.astype(bool)
    areas = st[1:, cv2.CC_STAT_AREA]
    keep = np.zeros(n, bool)
    keep[1:] = areas >= keep_ratio * areas.max()
    return fill_holes(keep[lbl])


def eq_diam(m: np.ndarray) -> float:
    return 2.0 * np.sqrt(max(float(m.sum()), 1.0) / np.pi)


def straighten(m: np.ndarray, eps_frac: float = 0.04, blur_frac: float = 0.03) -> np.ndarray:
    """Smooth the outline (Gaussian, blur_frac x diameter), then Douglas-Peucker (eps_frac x diameter)."""
    if not m.any():
        return m
    d = eq_diam(m)
    if blur_frac > 0:
        m = cv2.GaussianBlur(m.astype(np.float32), (0, 0), max(1.0, blur_frac * d)) >= 0.5
    out = np.zeros(m.shape, np.uint8)
    cs, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    for c in cs:
        if cv2.contourArea(c) >= 0.001 * d * d:
            cv2.fillPoly(out, [cv2.approxPolyDP(c, eps_frac * d, True)], 1)
    return out > 0


def mask_polygons(mask: np.ndarray, eps_px: float = 1.0) -> list:
    cs, _ = cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return [cv2.approxPolyDP(c, eps_px, True).reshape(-1, 2).tolist() for c in cs if len(c) >= 3]
