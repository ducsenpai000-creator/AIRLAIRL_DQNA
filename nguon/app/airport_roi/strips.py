"""Turn a runway / taxiway probability mask into clean straight strips (rectangles), instead of a traced outline.

    mask -> skeleton (morphological) -> straight segments (Hough) -> merge collinear pieces
         -> one rectangle per segment, width = median strip width along it -> union -> polygons

Everything is done at a working size (longest side WORK px) and scaled back. No training involved:
it only re-draws what the model already predicted, so it cannot recover a strip the model missed.
"""

from __future__ import annotations

import math

import cv2
import numpy as np

WORK = 1024


def _skeleton(m: np.ndarray) -> np.ndarray:
    k = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    sk = np.zeros_like(m)
    e = m.copy()
    while e.any():
        o = cv2.morphologyEx(e, cv2.MORPH_OPEN, k)
        sk |= e & ~o
        e = cv2.erode(e, k)
    return sk


def _merge(segs: list, ang_tol: float, off_tol: float, gap: float) -> list:
    """segs: [x1,y1,x2,y2]. Greedily merge pairs that are near-parallel, near-collinear and close end to end."""
    segs = [np.array(s, float) for s in segs]
    changed = True
    while changed:
        changed = False
        for i in range(len(segs)):
            for j in range(i + 1, len(segs)):
                a, b = segs[i], segs[j]
                da, db = a[2:] - a[:2], b[2:] - b[:2]
                la, lb = np.linalg.norm(da), np.linalg.norm(db)
                if la < 1e-6 or lb < 1e-6:
                    continue
                ang = math.degrees(math.acos(min(1.0, abs(da @ db) / (la * lb))))
                if ang > ang_tol:
                    continue
                u = da / la if la >= lb else db / lb
                n = np.array([-u[1], u[0]])
                p0 = a[:2] if la >= lb else b[:2]
                pts = np.array([a[:2], a[2:], b[:2], b[2:]])
                if np.abs((pts - p0) @ n).max() > off_tol:
                    continue
                t = (pts - p0) @ u
                ta, tb = sorted(t[:2]), sorted(t[2:])
                if max(ta[0], tb[0]) - min(ta[1], tb[1]) > gap:  # gap between the two pieces
                    continue
                c = p0 + n * (((pts - p0) @ n).mean())
                segs[i] = np.r_[c + u * t.min(), c + u * t.max()]
                segs.pop(j)
                changed = True
                break
            if changed:
                break
    return segs


def strips(mask: np.ndarray, min_len_w: float = 2.5, gap_w: float = 6.0, work: int = WORK) -> tuple[np.ndarray, list]:
    """mask (H, W) bool -> (clean mask, polygons in original pixel coords)."""
    H, W = mask.shape
    s = min(1.0, work / max(H, W))
    m = cv2.resize(mask.astype(np.uint8), (round(W * s), round(H * s)), interpolation=cv2.INTER_AREA) > 0
    m = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    if m.sum() < 10:
        return np.zeros_like(mask), []
    dist = cv2.distanceTransform(m, cv2.DIST_L2, 3)
    sk = _skeleton(m)
    wmed = max(2.0, 2 * float(np.median(dist[sk > 0]))) if sk.any() else 2.0
    lines = cv2.HoughLinesP(sk * 255, 1, np.pi / 360, threshold=max(5, int(wmed)),
                            minLineLength=max(4, int(wmed)), maxLineGap=max(2, int(wmed)))
    if lines is None:
        return np.zeros_like(mask), []
    segs = _merge(list(np.asarray(lines).reshape(-1, 4)), ang_tol=4.0, off_tol=0.6 * wmed, gap=gap_w * wmed)
    out = np.zeros_like(m)
    for sg in segs:
        p, q = sg[:2], sg[2:]
        L = np.linalg.norm(q - p)
        u = (q - p) / max(L, 1e-6)
        n = np.array([-u[1], u[0]])
        ts = np.linspace(0, 1, max(2, int(L)))
        xy = (p[None] + ts[:, None] * (q - p)[None]).round().astype(int)
        xy[:, 0] = xy[:, 0].clip(0, m.shape[1] - 1)
        xy[:, 1] = xy[:, 1].clip(0, m.shape[0] - 1)
        d = dist[xy[:, 1], xy[:, 0]]
        d = d[d > 0]
        if len(d) < 2:
            continue
        w = max(2.0, 2 * float(np.median(d)))
        if L < min_len_w * w:
            continue
        p2, q2 = p - u * w / 4, q + u * w / 4  # skeleton stops short of the strip ends
        box = np.array([p2 + n * w / 2, q2 + n * w / 2, q2 - n * w / 2, p2 - n * w / 2])
        cv2.fillPoly(out, [box.round().astype(np.int32)], 1)
    full = cv2.resize(out, (W, H), interpolation=cv2.INTER_NEAREST).astype(bool)
    cs, _ = cv2.findContours(out, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    polys = [(cv2.approxPolyDP(c, 1.5, True).reshape(-1, 2) / s).round().astype(int).tolist() for c in cs if len(c) >= 3]
    return full, polys
