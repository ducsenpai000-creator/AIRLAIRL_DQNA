"""Image reading + GSD (m/px) from a GeoTIFF georeference (copied from aerofieldnet/geo/crs_guard.py).
rasterio + pyproj are optional: without them GeoTIFFs are read with OpenCV and the GSD counts as unknown."""

from __future__ import annotations

import math
from typing import Any

import cv2
import numpy as np

EARTH_RADIUS_M = 6378137.0
WGS84_A = 6378137.0
WGS84_E2 = 0.0066943799901413165

try:
    import rasterio
    from pyproj import CRS, Transformer
    HAS_GEO = True
except ImportError:  # pragma: no cover
    HAS_GEO = False


def _is_web_mercator(crs_obj: CRS) -> bool:
    epsg = crs_obj.to_epsg()
    if epsg in (3857, 900913, 3785):
        return True
    name = (crs_obj.name or "").lower()
    if "web mercator" in name or "mercator_auxiliary_sphere" in name or "pseudo-mercator" in name:
        return True
    wkt = crs_obj.to_wkt().lower()
    return "mercator_auxiliary_sphere" in wkt or "popular visualisation" in wkt


def _meters_per_degree(lat_deg: float) -> tuple[float, float]:
    """Return (meters_per_deg_lon, meters_per_deg_lat) on WGS84 at latitude."""
    phi = math.radians(lat_deg)
    sin_phi = math.sin(phi)
    cos_phi = math.cos(phi)
    denom = math.sqrt(1.0 - WGS84_E2 * sin_phi * sin_phi)
    m_lat = (math.pi / 180.0) * (WGS84_A * (1.0 - WGS84_E2)) / (denom**3)
    m_lon = (math.pi / 180.0) * (WGS84_A * cos_phi) / denom
    return m_lon, m_lat


def _on_grid(val: float, step: float = 100.0, eps: float = 1e-3) -> bool:
    rem = abs(val) % step
    return min(rem, step - rem) < eps


def _is_rounded_001(val: float, eps: float = 1e-6) -> bool:
    return abs(val - round(val, 2)) < eps


def compute_crs_gsd(
    crs_obj: CRS,
    transform: Any,
    width: int,
    height: int,
    round_001_eps: float = 1e-6,
    grid_100m_eps: float = 1e-3,
) -> tuple[float | None, float | None, str, bool, list[str]]:
    """Compute true physical GSD (m/px) and evaluate L0 file_suspect heuristics."""
    reasons: list[str] = []
    sx = abs(float(transform.a))
    sy = abs(float(transform.e))
    x0 = float(transform.c)
    y0 = float(transform.f)

    if sx <= 0.0 or sy <= 0.0:
        return None, None, "none", True, ["non_positive_pixel_scale"]

    # Identity / pixel-space transform check
    if abs(sx - 1.0) < 1e-7 and abs(sy - 1.0) < 1e-7 and abs(x0) < 1e-6 and abs(y0) < 1e-6:
        reasons.append("identity_origin_transform")

    xc = x0 + (width / 2.0) * float(transform.a) + (height / 2.0) * float(transform.b)
    yc = y0 + (width / 2.0) * float(transform.d) + (height / 2.0) * float(transform.e)

    if crs_obj.is_geographic:
        crs_group = "geographic"
        center_lat_deg = float(yc)
        m_lon, m_lat = _meters_per_degree(center_lat_deg)
        gsd_x = sx * m_lon
        gsd_y = sy * m_lat
        raw_gsd = math.sqrt(max(gsd_x * gsd_y, 0.0))
        return raw_gsd, center_lat_deg, crs_group, bool(reasons), reasons

    if _is_web_mercator(crs_obj):
        crs_group = "web_mercator"
        phi = 2.0 * math.atan(math.exp(yc / EARTH_RADIUS_M)) - math.pi / 2.0
        center_lat_deg = math.degrees(phi)
        s_px = math.sqrt(sx * sy)
        raw_gsd = s_px * math.cos(phi)
        return raw_gsd, center_lat_deg, crs_group, bool(reasons), reasons

    # Projected (UTM / VN-2000 / local metric)
    crs_group = "projected"
    unit_factor = 1.0
    try:
        if hasattr(crs_obj, "axis_info") and crs_obj.axis_info:
            unit_factor = float(crs_obj.axis_info[0].unit_conversion_factor or 1.0)
    except Exception:
        unit_factor = 1.0

    sx_m = sx * unit_factor
    sy_m = sy * unit_factor
    raw_gsd = math.sqrt(sx_m * sy_m)

    center_lat_deg = None
    try:
        transformer = Transformer.from_crs(crs_obj, CRS.from_epsg(4326), always_xy=True)
        _, lat = transformer.transform(xc, yc)
        if math.isfinite(lat):
            center_lat_deg = float(lat)
    except Exception:
        center_lat_deg = None

    # L0 CRS Guard (b): pixel scale rounded to 0.01 AND origin on 100m grid
    scale_rounded = _is_rounded_001(sx_m, round_001_eps) and _is_rounded_001(sy_m, round_001_eps)
    origin_on_100m = _on_grid(x0 * unit_factor, 100.0, grid_100m_eps) and _on_grid(
        y0 * unit_factor, 100.0, grid_100m_eps
    )
    if scale_rounded and origin_on_100m:
        reasons.append("projected_rounded_001_and_100m_grid_origin")

    # Synthetic fixed-extent box on 100m grid (e.g., 1000m x 1000m synthetic frame)
    extent_x = width * sx_m
    extent_y = height * sy_m
    if origin_on_100m and _on_grid(extent_x, 500.0, 1e-2) and _on_grid(extent_y, 500.0, 1e-2):
        if "projected_rounded_001_and_100m_grid_origin" not in reasons:
            reasons.append("projected_synthetic_grid_extent")

    if raw_gsd <= 0.0 or raw_gsd > 1000.0:
        reasons.append("unrealistic_gsd")

    return raw_gsd, center_lat_deg, crs_group, bool(reasons), reasons


def read_image(path: str) -> tuple[np.ndarray, float | None]:
    """-> (RGB uint8 image, trusted GSD in m/px or None)."""
    if path.lower().endswith((".tif", ".tiff")) and HAS_GEO:
        with rasterio.open(path) as src:
            arr = src.read()
            crs, tr = src.crs, src.transform
        if arr.shape[0] == 1:
            arr = np.repeat(arr, 3, 0)
        img = np.clip(np.transpose(arr[:3], (1, 2, 0)), 0, 255).astype(np.uint8)
        gsd = None
        if crs is not None:
            g, _, _, suspect, _ = compute_crs_gsd(CRS.from_user_input(crs), tr, img.shape[1], img.shape[0])
            gsd = None if suspect else g
        return img, gsd
    data = np.fromfile(path, np.uint8)  # handles non-ASCII Windows paths
    img = cv2.imdecode(data, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError(f"cannot read image: {path}")
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB), None
