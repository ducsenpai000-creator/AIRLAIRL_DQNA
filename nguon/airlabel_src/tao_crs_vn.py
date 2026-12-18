"""Sinh bảng hệ tọa độ Việt Nam cho AirLabel (0_crs_vn.js) từ cơ sở dữ liệu PROJ của QGIS/GDAL:
.prj dạng ESRI WKT (đúng như QGIS/ArcGIS xuất), tham số phép chiếu Transverse Mercator, ellipsoid và 7 tham số về WGS 84.
    D:\\LABEL\\bin\\python-qgis-ltr.bat tao_crs_vn.py
VN-2000 dùng 7 tham số chính thức (QĐ 05/2007/QĐ-BTNMT), giống VN2000_TOWGS84 trong 9_geo.js."""
import json
from pathlib import Path
from osgeo import osr

VN2000_TOWGS84 = [-191.90441429, -39.30318279, -111.45032835, 0.00928836, -0.01975479, 0.00427372, 0.252906278]
MA = [4756, 3405, 3406, 5896, 5897, 5898, 5899] + list(range(9205, 9219)) + [4147, 2044, 2045, 2093, 4131, 3148, 3149, 3176]
TEN_VN = {4756: "VN-2000 (độ)", 4147: "Hà Nội 1972 (độ)", 4131: "Indian 1960 (độ)"}
out = {}
for c in MA:
    s = osr.SpatialReference(); s.ImportFromEPSG(c)
    e = s.Clone(); e.MorphToESRI(); wkt = e.ExportToWkt()
    d = {"ten": TEN_VN.get(c) or s.GetName().replace("Hanoi 1972", "Hà Nội 1972").replace("zone", "múi"), "wkt": wkt,
         "ell": [s.GetSemiMajor(), s.GetInvFlattening()], "geog": bool(s.IsGeographic())}
    datum = s.GetAttrValue("DATUM")
    if c in (4756, 3405, 3406) or (5896 <= c <= 5899) or 9205 <= c <= 9218:
        d["towgs84"] = VN2000_TOWGS84
    elif c in (4147, 2044, 2045, 2093):
        d["towgs84"] = [-17.51, -108.32, -62.39, 0, 0, 0, 0]; d["sai_so_m"] = 5          # EPSG:1544 Hanoi 1972 to WGS 84 (1)
    elif c in (4131, 3148, 3149, 3176):
        d["towgs84"] = [198.0, 881.0, 317.0, 0, 0, 0, 0]; d["sai_so_m"] = 44            # EPSG:1542 Indian 1960 to WGS 84 (2)
    if not s.IsGeographic():
        pj = s.GetAttrValue("PROJECTION")
        assert pj == "Transverse_Mercator", (c, pj)
        d["tm"] = {"cm": s.GetProjParm(osr.SRS_PP_CENTRAL_MERIDIAN), "lat0": s.GetProjParm(osr.SRS_PP_LATITUDE_OF_ORIGIN),
                   "k0": s.GetProjParm(osr.SRS_PP_SCALE_FACTOR, 1.0), "fe": s.GetProjParm(osr.SRS_PP_FALSE_EASTING), "fn": s.GetProjParm(osr.SRS_PP_FALSE_NORTHING)}
        assert abs(s.GetLinearUnits() - 1) < 1e-12, (c, "đơn vị không phải mét")
    out[c] = d
    print(c, d["ten"], d.get("tm"), d["ell"], "towgs84" if "towgs84" in d else "KHÔNG có towgs84")
js = ("/* Bảng hệ tọa độ Việt Nam sinh tự động từ cơ sở dữ liệu PROJ (tao_crs_vn.py): đừng sửa tay.\n"
      "   ten, wkt (.prj ESRI), ell [a, 1/f], geog, tm {cm, lat0, k0, fe, fn}, towgs84 (7 tham số về WGS 84, quy ước position vector). */\n"
      f"const CRS_VN = {json.dumps(out, ensure_ascii=False, indent=0)};\n")
Path(__file__).with_name("0_crs_vn.js").write_text(js, encoding="utf-8")
print("ghi", len(out), "hệ")
