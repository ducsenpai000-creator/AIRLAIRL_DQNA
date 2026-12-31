"""Thay rasterio.features.shapes (chỉ dùng với toạ độ pixel): viền vùng kèm lỗ, dạng GeoJSON."""
import cv2
import numpy as np
def shapes(a, mask=None, transform=None):
    m = (np.asarray(a) > 0).astype(np.uint8)
    if mask is not None:
        m &= np.asarray(mask).astype(np.uint8)
    lon = cv2.resize(m, None, fx=2, fy=2, interpolation=cv2.INTER_NEAREST)          # phóng đôi để viền nằm sát mép điểm ảnh
    lon = cv2.dilate(lon, np.ones((2, 2), np.uint8), anchor=(1, 1))
    cs, cay = cv2.findContours(lon, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if cay is None:
        return
    def vong(c):
        p = (c[:, 0] / 2.0).tolist()
        return p + p[:1]
    for i, n in enumerate(cay[0]):
        if n[3] >= 0 or len(cs[i]) < 3:
            continue
        lo = [vong(cs[j]) for j, k in enumerate(cay[0]) if k[3] == i and len(cs[j]) >= 3]
        yield {"type": "Polygon", "coordinates": [vong(cs[i])] + lo}, 1
