from __future__ import annotations

import math
import random
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt


def sample_noisy_gsd(
    true_gsd: float,
    noise_std: float = 0.20,
    noise_clip: float = 0.30,
    rng: Optional[random.Random | np.random.Generator] = None,
) -> float:

    if noise_std <= 0:
        return float(true_gsd)
    if isinstance(rng, np.random.Generator):
        eps = float(rng.normal(0.0, noise_std))
    elif isinstance(rng, random.Random):
        eps = float(rng.gauss(0.0, noise_std))
    else:
        eps = float(np.random.normal(0.0, noise_std))
    eps = max(-noise_clip, min(noise_clip, eps))
    return float(true_gsd) * (1.0 + eps)


def resample_to_gsd(
    image: np.ndarray,
    assumed_gsd: float,
    target_gsd: float,
    masks: Optional[Dict[str, np.ndarray]] = None,
    min_dim: int = 128,
    max_dim: int = 4096,
) -> Tuple[np.ndarray, Dict[str, np.ndarray], float]:

    h, w = image.shape[:2]
    scale = float(assumed_gsd) / max(1e-6, float(target_gsd))
    new_h = int(round(h * scale))
    new_w = int(round(w * scale))


    max_side = max(new_h, new_w)
    min_side = min(new_h, new_w)
    if max_side > max_dim:
        factor = max_dim / max_side
        new_h = max(min_dim, int(round(new_h * factor)))
        new_w = max(min_dim, int(round(new_w * factor)))
        scale *= factor
    if min_side < min_dim:
        factor = min_dim / max(1, min_side)
        new_h = min(max_dim, int(round(new_h * factor)))
        new_w = min(max_dim, int(round(new_w * factor)))
        scale *= factor

    interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_LINEAR
    img_out = cv2.resize(image, (new_w, new_h), interpolation=interp)

    masks_out: Dict[str, np.ndarray] = {}
    if masks:
        for k, m in masks.items():
            masks_out[k] = cv2.resize(m, (new_w, new_h), interpolation=cv2.INTER_NEAREST)

    return img_out, masks_out, scale


def resample_image_and_masks(
    image: np.ndarray,
    masks: Dict[str, np.ndarray],
    true_gsd: float,
    target_gsd: float,
    noise_std: float = 0.20,
    noise_clip: float = 0.30,
    rng: Optional[random.Random] = None,
) -> Tuple[np.ndarray, Dict[str, np.ndarray], float]:

    noisy_gsd = sample_noisy_gsd(true_gsd, noise_std=noise_std, noise_clip=noise_clip, rng=rng)
    return resample_to_gsd(image, noisy_gsd, target_gsd, masks=masks)


def jitter_roi_mask(
    zone_binary: np.ndarray,
    jitter_px: int = 25,
    rng: Optional[random.Random] = None,
) -> np.ndarray:

    r = rng if rng is not None else random
    out = (zone_binary > 0).astype(np.uint8)
    if jitter_px <= 0 or out.sum() == 0 or out.sum() == out.size:
        return out


    rad = r.randint(-jitter_px, jitter_px)
    if abs(rad) >= 2:
        ksize = 2 * abs(rad) + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ksize, ksize))
        if rad > 0:
            out = cv2.dilate(out, kernel, iterations=1)
        else:
            eroded = cv2.erode(out, kernel, iterations=1)
            if eroded.sum() > 200:
                out = eroded


    sx = r.randint(-jitter_px // 2, jitter_px // 2)
    sy = r.randint(-jitter_px // 2, jitter_px // 2)
    if sx != 0 or sy != 0:
        M = np.float32([[1, 0, sx], [0, 1, sy]])
        out = cv2.warpAffine(out, M, (out.shape[1], out.shape[0]), flags=cv2.INTER_NEAREST, borderValue=0)

    return (out > 0).astype(np.uint8)


def compute_roi_distance_channel(
    zone_binary: np.ndarray,
    dist_scale_px: float = 80.0,
) -> np.ndarray:
    mask = zone_binary > 0
    if mask.all():
        return np.ones(mask.shape, dtype=np.float32)
    if not mask.any():
        return -np.ones(mask.shape, dtype=np.float32)

    h, w = mask.shape
    if max(h, w) > 1600:
        sw = max(64, w // 2)
        sh = max(64, h // 2)
        mask_s = cv2.resize(mask.astype(np.uint8), (sw, sh), interpolation=cv2.INTER_AREA) > 0
        if mask_s.any() and not mask_s.all():
            dist_in = distance_transform_edt(mask_s)
            dist_out = distance_transform_edt(~mask_s)
            signed = dist_in - dist_out
            scale_s = max(1.0, float(dist_scale_px) * 0.5 * (float(sw) / float(w) + float(sh) / float(h)))
            out_s = np.tanh(signed / scale_s).astype(np.float32)
            return cv2.resize(out_s, (w, h), interpolation=cv2.INTER_LINEAR).astype(np.float32)

    dist_in = distance_transform_edt(mask)
    dist_out = distance_transform_edt(~mask)
    signed = dist_in - dist_out
    return np.tanh(signed / max(1.0, float(dist_scale_px))).astype(np.float32)


def compute_frame_field_targets(
    zone_binary: np.ndarray,
    band_px: int = 5,
    poly_epsilon: float = 2.0,
) -> Tuple[np.ndarray, np.ndarray]:
    mask = (zone_binary == 1).astype(np.uint8)
    h, w = mask.shape
    ux = np.zeros((h, w), dtype=np.float32)
    uy = np.zeros((h, w), dtype=np.float32)
    w_mask = np.zeros((h, w), dtype=np.float32)
    if not mask.any():
        return np.stack([ux, uy], axis=0), w_mask

    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    thickness = max(1, 2 * int(band_px) + 1)
    cnt = np.zeros((h, w), dtype=np.float32)
    for c_i in contours:
        if len(c_i) < 3:
            continue
        approx = cv2.approxPolyDP(c_i, epsilon=float(poly_epsilon), closed=True)
        pts = approx.reshape(-1, 2)
        n = len(pts)
        if n < 3:
            continue
        for i in range(n):
            p1 = (int(pts[i][0]), int(pts[i][1]))
            p2 = (int(pts[(i + 1) % n][0]), int(pts[(i + 1) % n][1]))
            dx = float(p2[0] - p1[0])
            dy = float(p2[1] - p1[1])
            if math.hypot(dx, dy) < 1e-3:
                continue
            theta = math.atan2(dy, dx)
            c2 = float(math.cos(2.0 * theta))
            s2 = float(math.sin(2.0 * theta))
            seg = np.zeros((h, w), dtype=np.uint8)
            cv2.line(seg, p1, p2, color=1, thickness=thickness)
            m_seg = seg > 0
            ux[m_seg] += c2
            uy[m_seg] += s2
            cnt[m_seg] += 1.0

    norm = np.sqrt(ux * ux + uy * uy)
    valid = (cnt > 0.5) & ((norm / np.maximum(cnt, 1.0)) > 0.5)
    ux = np.where(valid, ux / np.maximum(norm, 1e-6), 0.0).astype(np.float32)
    uy = np.where(valid, uy / np.maximum(norm, 1e-6), 0.0).astype(np.float32)
    w_mask = valid.astype(np.float32)
    return np.stack([ux, uy], axis=0), w_mask


def apply_zoom_degradation(
    image: np.ndarray,
    prob: float = 0.30,
    min_scale: float = 0.45,
    max_scale: float = 0.70,
    rng: Optional[random.Random] = None,
) -> np.ndarray:

    r = rng if rng is not None else random
    if prob <= 0 or r.random() >= prob:
        return image
    h, w = image.shape[:2]
    s = r.uniform(min_scale, max_scale)
    dw = max(32, int(round(w * s)))
    dh = max(32, int(round(h * s)))
    small = cv2.resize(image, (dw, dh), interpolation=cv2.INTER_AREA)
    return cv2.resize(small, (w, h), interpolation=cv2.INTER_LINEAR)


def apply_d4_and_color_aug(
    image: np.ndarray,
    masks: Dict[str, np.ndarray],
    float_channels: Optional[Dict[str, np.ndarray]] = None,
    rng: Optional[random.Random] = None,
    enable_color: bool = True,
    enable_small_rotate: bool = True,
    zoom_blur_prob: float = 0.30,
) -> Tuple[np.ndarray, Dict[str, np.ndarray], Dict[str, np.ndarray]]:

    r = rng if rng is not None else random
    fch = dict(float_channels or {})
    ms = dict(masks)


    k = r.randint(0, 3)
    if k > 0:
        image = np.ascontiguousarray(np.rot90(image, k))
        for key in ms:
            ms[key] = np.ascontiguousarray(np.rot90(ms[key], k))
        for key in fch:
            fch[key] = np.ascontiguousarray(np.rot90(fch[key], k))
        if (k % 2 == 1) and ("ff_ux" in fch) and ("ff_uy" in fch):
            fch["ff_ux"] = -fch["ff_ux"]
            fch["ff_uy"] = -fch["ff_uy"]

    if r.random() < 0.5:
        image = np.ascontiguousarray(np.fliplr(image))
        for key in ms:
            ms[key] = np.ascontiguousarray(np.fliplr(ms[key]))
        for key in fch:
            fch[key] = np.ascontiguousarray(np.fliplr(fch[key]))
        if "ff_uy" in fch:
            fch["ff_uy"] = -fch["ff_uy"]

    if r.random() < 0.5:
        image = np.ascontiguousarray(np.flipud(image))
        for key in ms:
            ms[key] = np.ascontiguousarray(np.flipud(ms[key]))
        for key in fch:
            fch[key] = np.ascontiguousarray(np.flipud(fch[key]))
        if "ff_uy" in fch:
            fch["ff_uy"] = -fch["ff_uy"]


    if enable_small_rotate and r.random() < 0.5:
        angle = r.uniform(-20.0, 20.0)
        h, w = image.shape[:2]
        M = cv2.getRotationMatrix2D((w * 0.5, h * 0.5), angle, 1.0)
        image = cv2.warpAffine(image, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
        for key in ms:
            ms[key] = cv2.warpAffine(ms[key], M, (w, h), flags=cv2.INTER_NEAREST, borderMode=cv2.BORDER_REFLECT_101)
        for key in fch:
            if key in ("ff_ux", "ff_uy", "ff_w"):
                fch[key] = cv2.warpAffine(fch[key], M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0.0)
            else:
                fch[key] = cv2.warpAffine(fch[key], M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT_101)
        if ("ff_ux" in fch) and ("ff_uy" in fch):
            rad2 = math.radians(-2.0 * angle)
            c2 = math.cos(rad2)
            s2 = math.sin(rad2)
            ux0 = fch["ff_ux"]
            uy0 = fch["ff_uy"]
            fch["ff_ux"] = (ux0 * c2 - uy0 * s2).astype(np.float32)
            fch["ff_uy"] = (ux0 * s2 + uy0 * c2).astype(np.float32)


    if enable_color and r.random() < 0.8:
        img_f = image.astype(np.float32)

        alpha = r.uniform(0.78, 1.22)
        beta = r.uniform(-22.0, 22.0)
        img_f = np.clip(img_f * alpha + beta, 0, 255)
        image = img_f.astype(np.uint8)


        if r.random() < 0.7:
            hsv = cv2.cvtColor(image, cv2.COLOR_RGB2HSV).astype(np.float32)
            hsv[:, :, 0] = (hsv[:, :, 0] + r.uniform(-12.0, 12.0)) % 180.0
            hsv[:, :, 1] = np.clip(hsv[:, :, 1] * r.uniform(0.70, 1.30), 0, 255)
            hsv[:, :, 2] = np.clip(hsv[:, :, 2] * r.uniform(0.85, 1.15), 0, 255)
            image = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB)


        if r.random() < 0.25:
            image = cv2.GaussianBlur(image, (3, 3), r.uniform(0.3, 1.0))

    image = apply_zoom_degradation(image, prob=zoom_blur_prob, min_scale=0.35, max_scale=0.70, rng=r)

    return image, ms, fch


def to_float_rgb(image: np.ndarray) -> np.ndarray:

    x = image.astype(np.float32) / 255.0
    return np.ascontiguousarray(np.transpose(x, (2, 0, 1)))


def normalize_rgb(image: np.ndarray) -> np.ndarray:

    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    x = (image.astype(np.float32) / 255.0 - mean) / std
    return np.ascontiguousarray(np.transpose(x, (2, 0, 1)))


def pad_or_crop_square(
    image: np.ndarray,
    masks: Dict[str, np.ndarray],
    size: int,
    fill_values: Optional[Dict[str, int]] = None,
    center: Optional[Tuple[int, int]] = None,
    rng: Optional[random.Random] = None,
) -> Tuple[np.ndarray, Dict[str, np.ndarray]]:

    r = rng if rng is not None else random
    h, w = image.shape[:2]
    fills = fill_values or {}

    if h < size or w < size:
        pad_h = max(0, size - h)
        pad_w = max(0, size - w)
        pt, pb = pad_h // 2, pad_h - pad_h // 2
        pl, pr = pad_w // 2, pad_w - pad_w // 2
        image = cv2.copyMakeBorder(image, pt, pb, pl, pr, cv2.BORDER_REFLECT_101)
        new_masks: Dict[str, np.ndarray] = {}
        for k, m in masks.items():
            fv = fills.get(k, 0)
            new_masks[k] = cv2.copyMakeBorder(m, pt, pb, pl, pr, cv2.BORDER_CONSTANT, value=fv)
        masks = new_masks
        if center is not None:
            center = (center[0] + pl, center[1] + pt)
        h, w = image.shape[:2]

    if center is None:
        y0 = r.randint(0, max(0, h - size))
        x0 = r.randint(0, max(0, w - size))
    else:
        cx, cy = center
        x0 = max(0, min(w - size, int(cx - size // 2)))
        y0 = max(0, min(h - size, int(cy - size // 2)))

    img_c = np.ascontiguousarray(image[y0 : y0 + size, x0 : x0 + size])
    ms_c = {k: np.ascontiguousarray(m[y0 : y0 + size, x0 : x0 + size]) for k, m in masks.items()}
    return img_c, ms_c
