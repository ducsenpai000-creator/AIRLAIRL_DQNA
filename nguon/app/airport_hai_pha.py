"""Model ROI hai pha (phase1_roi.onnx tìm ranh giới sân bay ở 4 m/px, phase2_classes.onnx vẽ đường băng, đường lăn, sân đỗ, đường giao thông ở 2 m/px).
Mã xử lý trước/sau model lấy từ gói airport_onnx; chỉ đổi read_image để không cần rasterio."""
import json
import math
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

TILE = 1024
STRIDE = 768
ROI_GSD = 4.0
CLASS_GSD = 2.0
FRAME_MAX = 1280
MARGIN_M = 150.0
MIN_AREA_M2 = 200.0
MAX_COS = 0.26
CLASSES = ("runway", "taxiway", "apron", "road")
COLORS = ((255, 60, 60), (255, 210, 0), (0, 200, 255), (190, 90, 255))


def read_image(path):
    """Đọc ảnh RGB uint8 bằng OpenCV (tool luôn gửi ảnh 8 bit, GSD do tool truyền vào nên không đọc tọa độ ở đây)."""
    b = cv2.imdecode(np.fromfile(str(path), np.uint8), cv2.IMREAD_COLOR)
    if b is None:
        raise ValueError(f"cannot read {path}")
    return np.ascontiguousarray(b[:, :, ::-1]), None


def geo_gsd(src):
    if src.crs is None:
        return None
    t = src.transform
    sx, sy = abs(t.a), abs(t.e)
    yc = t.f + src.width / 2 * t.d + src.height / 2 * t.e
    if src.crs.is_geographic:
        s = math.sin(math.radians(yc))
        d = math.sqrt(1 - 0.0066943799901413165 * s * s)
        k = math.pi / 180 * 6378137.0
        mx = k * math.cos(math.radians(yc)) / d
        my = k * (1 - 0.0066943799901413165) / d ** 3
        g = math.sqrt(sx * mx * sy * my)
    elif src.crs.to_epsg() in (3857, 3785, 900913) or "pseudo-mercator" in src.crs.to_wkt().lower():
        g = math.sqrt(sx * sy) * math.cos(2 * math.atan(math.exp(yc / 6378137.0)) - math.pi / 2)
    else:
        g = math.sqrt(sx * sy) * float(src.crs.linear_units_factor[1])
    return g if 0 < g <= 1000 else None


def fill_nodata(img):
    h, w = img.shape[:2]
    dark = (img.max(2) <= 5).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(dark, connectivity=8)
    bad = np.zeros(n, bool)
    for i in range(1, n):
        x, y, cw, ch, a = st[i]
        if x == 0 or y == 0 or x + cw >= w or y + ch >= h:
            bad[i] = True
        elif a >= 256:
            p = img[y:y + ch, x:x + cw][lab[y:y + ch, x:x + cw] == i].astype(np.float32)
            bad[i] = p.mean() <= 2.0 and p.std() < 1.5
    m = bad[lab]
    if not m.any() or m.all():
        return img
    _, near = cv2.distanceTransformWithLabels(m.astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    table = np.zeros((near.max() + 1, 3), np.uint8)
    table[near[~m]] = img[~m]
    out = img.copy()
    out[m] = table[near[m]]
    return out


def starts(size):
    s = list(range(0, size - TILE + 1, STRIDE))
    if s[-1] + TILE < size:
        s.append(size - TILE)
    return s


def run_tiles(session, img, scale, out_hw):
    h0, w0 = img.shape[:2]
    size = (max(32, round(w0 * scale)), max(32, round(h0 * scale)))
    im = cv2.resize(img, size, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR)
    h, w = im.shape[:2]
    H, W = max(h, TILE), max(w, TILE)
    canvas = np.zeros((H, W, 3), np.uint8)
    canvas[:h, :w] = im
    k = np.hanning(TILE).astype(np.float32) + 1e-3
    win = np.outer(k, k)
    acc, weight = None, np.zeros((H, W), np.float32)
    for y in starts(H):
        for x in starts(W):
            t = canvas[y:y + TILE, x:x + TILE].astype(np.float32).transpose(2, 0, 1)[None]
            p = session.run(None, {"image": t})[0][0]
            if acc is None:
                acc = np.zeros((p.shape[0], H, W), np.float32)
            acc[:, y:y + TILE, x:x + TILE] += p * win
            weight[y:y + TILE, x:x + TILE] += win
    prob = (acc / np.maximum(weight, 1e-6))[:, :h, :w]
    return np.stack([cv2.resize(c, (out_hw[1], out_hw[0]), interpolation=cv2.INTER_LINEAR) for c in prob])


def to_byte(p):
    return np.round(np.clip(p, 0, 1) * 255).astype(np.uint8)


def fill_holes(m):
    cs, _ = cv2.findContours(m.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return cv2.drawContours(np.zeros(m.shape, np.uint8), cs, -1, 1, -1)


def main_parts(prob):
    m = (prob >= 128).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    if n <= 1:
        return m
    keep = np.zeros(n, bool)
    keep[1:] = st[1:, cv2.CC_STAT_AREA] >= 0.2 * st[1:, cv2.CC_STAT_AREA].max()
    return fill_holes(keep[lab])


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def area(p):
    x, y = p[:, 0], p[:, 1]
    return 0.5 * float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))


def meet(p, d, q, e):
    k = cross(d, e)
    if abs(k) < 1e-9:
        return None
    t = cross(q - p, e) / k
    return p + t * d, t


def moves(p):
    n = len(p)
    for i in range(n):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        s = cross(b - a, c - b)
        if s <= 0:
            yield -0.5 * s, "drop", i, None
        else:
            j = (i + 1) % n
            d, e = p[j], p[(i + 2) % n]
            if cross(d - b, e - d) <= 0:
                continue
            r = meet(b, b - a, d, d - e)
            if r is None or r[1] <= 0:
                continue
            x = r[0]
            if np.dot(x - d, d - e) <= 0:
                continue
            u, v = a - x, e - x
            if np.dot(u, v) > MAX_COS * np.linalg.norm(u) * np.linalg.norm(v):
                continue
            yield 0.5 * abs(cross(d - b, x - b)), "extend", i, x


def hits(p, skip, a, b):
    q = np.roll(p, -1, 0)
    k = np.ones(len(p), bool)
    k[[i % len(p) for i in skip]] = False
    u, v = p[k], q[k]
    f = lambda o, d, z: d[..., 0] * (z[..., 1] - o[..., 1]) - d[..., 1] * (z[..., 0] - o[..., 0])
    s1, s2 = f(a, b - a, u), f(a, b - a, v)
    s3, s4 = f(u, v - u, a), f(u, v - u, b)
    return bool(((s1 * s2 < 0) & (s3 * s4 < 0)).any())


def valid(p, k, i, x):
    n = len(p)
    if k == "drop":
        return not hits(p, (i - 2, i - 1, i, i + 1), p[i - 1], p[(i + 1) % n])
    s = (i - 2, i - 1, i, i + 1, i + 2)
    return not (hits(p, s, p[i], x) or hits(p, s, x, p[(i + 1) % n]))


def outward(c, tol_area, max_cost):
    p = c.reshape(-1, 2).astype(np.float64)
    if area(p) < 0:
        p = p[::-1]
    while len(p) > 4:
        for z in sorted(moves(p), key=lambda z: z[0]):
            if z[0] > max_cost * tol_area:
                return p
            if valid(p, *z[1:]):
                break
        else:
            return p
        _, k, i, x = z
        if k == "drop":
            p = np.delete(p, i, 0)
        else:
            p[i] = x
            p = np.delete(p, (i + 1) % len(p), 0)
    return p


def blunt(p, tol_area, cap, ang):
    lim = np.cos(np.radians(ang))
    while len(p) > 4:
        best = None
        for i in range(len(p)):
            u, v = p[i - 1] - p[i], p[(i + 1) % len(p)] - p[i]
            if np.dot(u, v) <= lim * np.linalg.norm(u) * np.linalg.norm(v):
                continue
            g = 0.5 * abs(cross(u, v))
            if g <= cap * tol_area and (best is None or g < best[0]) and valid(p, "drop", i, None):
                best = g, i
        if best is None:
            return p
        p = np.delete(p, best[1], 0)
    return p


def disk(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def tidy(m, d, gap, spike):
    h, w = m.shape
    g, s = int(round(gap * d / 2)), int(round(spike * d / 2))
    o = max(g, s, 1) + 1
    if g > 0:
        q = cv2.copyMakeBorder(m, o, o, o, o, cv2.BORDER_CONSTANT)
        m = cv2.morphologyEx(q, cv2.MORPH_CLOSE, disk(g))[o:o + h, o:o + w]
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        m = cv2.drawContours(np.zeros_like(m), cs, -1, 1, -1)
    if s > 0:
        q = cv2.copyMakeBorder(m, o, o, o, o, cv2.BORDER_REPLICATE)
        t = cv2.morphologyEx(q, cv2.MORPH_OPEN, disk(s))
        t = cv2.dilate(t, disk(max(1, s // 2))) & q
        t = t[o:o + h, o:o + w]
        m = t if t.any() else m
    return m


def straighten(m, cost=0.004, seed_eps=0.003, gap=0.08, spike=0.06, ang=60, cap=0.01):
    m = m.astype(np.uint8)
    if not m.any():
        return m > 0
    a = float(m.sum())
    d = 2 * np.sqrt(a / np.pi)
    h, w = m.shape
    m = tidy(m, d, gap, spike)
    r = max(1, int(np.ceil(seed_eps * d)))
    b = cv2.dilate(cv2.copyMakeBorder(m, r, r, r, r, cv2.BORDER_CONSTANT), disk(r))
    out = np.zeros((h, w), np.uint8)
    cs, _ = cv2.findContours(b, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    for c in cs:
        if cv2.contourArea(c) < 0.001 * d * d:
            continue
        q = cv2.approxPolyDP(c, seed_eps * d, True)
        if len(q) < 4:
            continue
        p = blunt(outward(q, a, cost), a, cap, ang)
        t = np.zeros((h, w), np.uint8)
        cv2.fillPoly(t, [np.round(p - r).astype(np.int32)], 1)
        out |= t
    return out > 0


def clean(m, gsd):
    a = max(1, int(MIN_AREA_M2 / gsd ** 2))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    keep = np.zeros(n, bool)
    keep[1:] = st[1:, cv2.CC_STAT_AREA] >= a
    m = keep[lab]
    n, lab, st, _ = cv2.connectedComponentsWithStats((~m).astype(np.uint8), connectivity=4)
    small = np.zeros(n, bool)
    small[1:] = st[1:, cv2.CC_STAT_AREA] < a
    small[np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))] = False
    return m | small[lab]


def polygons(m, eps=1.0):
    cs, tree = cv2.findContours(m.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if tree is None:
        return []
    ring = [cv2.approxPolyDP(c, eps, True)[:, 0].tolist() for c in cs]
    out = {}
    for i, t in enumerate(tree[0]):
        if t[3] < 0 and len(ring[i]) >= 3:
            out[i] = {"outer": ring[i], "holes": []}
    for i, t in enumerate(tree[0]):
        if t[3] in out and len(ring[i]) >= 3:
            out[t[3]]["holes"].append(ring[i])
    return list(out.values())


class AirportDetector:
    def __init__(self, folder=None, providers=None):
        folder = Path(folder or Path(__file__).parent)
        if providers is None:
            have = ort.get_available_providers()
            providers = [p for p in ("CUDAExecutionProvider", "DmlExecutionProvider", "CPUExecutionProvider") if p in have]
        self.roi_net = ort.InferenceSession(str(folder / "phase1_roi.onnx"), providers=providers)
        self.class_net = ort.InferenceSession(str(folder / "phase2_classes.onnx"), providers=providers)

    def find_roi(self, img, gsd):
        h, w = img.shape[:2]
        f = min(1.0, FRAME_MAX / max(h, w))
        hw = (max(1, round(h * f)), max(1, round(w * f)))
        p = run_tiles(self.roi_net, img, gsd / ROI_GSD, hw)[0]
        roi = straighten(main_parts(to_byte(p))).astype(np.uint8)
        return cv2.resize(roi, (w, h), interpolation=cv2.INTER_NEAREST) > 0

    def find_classes(self, img, roi, gsd):
        out = np.zeros(roi.shape, np.uint8)
        if not roi.any():
            return out
        img = fill_nodata(img)
        ys, xs = np.where(roi)
        k = int(round(MARGIN_M / gsd))
        y0, x0 = max(0, ys.min() - k), max(0, xs.min() - k)
        y1, x1 = ys.max() + k + 1, xs.max() + k + 1
        crop = img[y0:y1, x0:x1]
        p = to_byte(run_tiles(self.class_net, crop, gsd / CLASS_GSD, crop.shape[:2]))
        best, on = p.argmax(0), p.max(0) >= 128
        for i in range(len(CLASSES)):
            out[y0:y1, x0:x1][clean((best == i) & on, gsd)] = i + 1
        out[~roi] = 0
        return out

    def run(self, img, gsd):
        if not gsd or not math.isfinite(gsd) or gsd <= 0:
            raise ValueError("gsd (metres per pixel) is required")
        roi = self.find_roi(img, gsd)
        cls = self.find_classes(img, roi, gsd)
        return {
            "roi_mask": roi,
            "class_mask": cls,
            "roi": polygons(roi, 2.0 * max(1.0, max(roi.shape) / FRAME_MAX)),
            "classes": {n: polygons(cls == i + 1) for i, n in enumerate(CLASSES)},
        }


def draw(img, result):
    v = img.astype(np.float32)
    for i, c in enumerate(COLORS):
        m = result["class_mask"] == i + 1
        v[m] = 0.45 * v[m] + 0.55 * np.array(c, np.float32)
    v = v.clip(0, 255).astype(np.uint8)[:, :, ::-1].copy()
    cs, _ = cv2.findContours(result["roi_mask"].astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return cv2.drawContours(v, cs, -1, (255, 0, 255), max(2, round(max(img.shape[:2]) / 400)))


def save(path, data, ext):
    cv2.imencode(ext, data)[1].tofile(str(path))


def save_result(out, name, img, gsd, result):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    save(out / f"{name}_class.png", result["class_mask"], ".png")
    save(out / f"{name}_view.jpg", draw(img, result), ".jpg")
    info = {"image": name, "width": img.shape[1], "height": img.shape[0], "gsd_m": gsd, "roi": result["roi"], "classes": result["classes"]}
    (out / f"{name}.json").write_text(json.dumps(info), encoding="utf-8")
