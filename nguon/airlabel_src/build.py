"""Ghép mã nguồn AirLabel thành một file airlabel.html (dạng trang Artifact: không có <!doctype>/<html>/<head>/<body>).
Máy chủ may_chu.py tự bọc khung HTML và đổi đường dẫn thư viện sang thư mục vendor/ để chạy không cần Internet.
Chạy: D:\\LABEL\\bin\\python-qgis-ltr.bat D:\\LABEL\\BanGanNhan\\airlabel_src\\build.py
"""
from pathlib import Path

SRC = Path(__file__).resolve().parent
TOOL = SRC.parent
VENDOR = TOOL / "vendor"
CDN = [
    "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js",
    "https://cdn.jsdelivr.net/npm/@geoman-io/leaflet-geoman-free@2.17.0/dist/leaflet-geoman.min.js",
    "https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/dist/polygon-clipping.umd.min.js",
    "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js",
    "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
    "https://cdn.jsdelivr.net/npm/d3-array@3.2.4/dist/d3-array.min.js",
    "https://cdn.jsdelivr.net/npm/d3-contour@4.0.2/dist/d3-contour.min.js",
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.js",
]
def nhung_font():
    """Nhúng IBM Plex (SIL OFL) dạng base64 vào trang: chạy được khi offline, mở file trực tiếp cũng hiện đúng chữ."""
    import base64, re
    fd = VENDOR / "fonts"
    css_f = (fd / "fonts.css").read_text(encoding="utf-8")
    def thay(m):
        return 'url("data:font/woff2;base64,' + base64.b64encode((fd / m.group(1)).read_bytes()).decode() + '")'
    return re.sub(r'url\("fonts/([^"]+)"\)', thay, css_f)
css = "\n".join([nhung_font(),(VENDOR / "leaflet.css").read_text(encoding="utf-8"),
                 (VENDOR / "leaflet-geoman.css").read_text(encoding="utf-8"),
                 (SRC / "style.css").read_text(encoding="utf-8")])
MODULES = ["0_crs_vn.js", "1_core.js", "2_geom.js", "3_export.js", "9_geo.js", "4_model.js", "11_ai_sanbay.js", "8_guide.js", "10_app.js", "12_ten_nhan.js", "13_sam_local.js", "14_goi_y_gop.js", "16_toa_do_nhan.js", "15_anh_lon.js", "17_khoa_nhan.js", "18_thu_muc_goc.js", "5_ui.js", "19_aerofield.js", "20_kenh_anh.js", "23_roi.js", "24_doc_nhanh.js", "22_zip_nhanh.js", "25_dqna_nhan_anh.js"]
js = "\n".join((SRC / f).read_text(encoding="utf-8") for f in MODULES)
body = (SRC / "body.html").read_text(encoding="utf-8")
# CSS của Geoman có SVG chứa thẻ </style>: thoát để thẻ <style> của trang không bị đóng sớm (CSS hiểu "\/" là "/").
css = css.replace("</style", "<\\/style")
js = js.replace("</script", "<\\/script")
assert "</style" not in css and "</script" not in js
html = f"""<title>AirLabel DQNA</title>
<meta name="description" content="Bàn gán nhãn ảnh viễn thám theo Quy trình V2: vẽ polygon và khung xoay, QC khi chốt ảnh, xuất gói V2, COCO, YOLO.">
<style>
{css}
</style>
{body}
{chr(10).join(f'<script src="{u}"></script>' for u in CDN)}
<script>
(() => {{
{js}
}})();
</script>
"""
out = TOOL / "airlabel.html"
out.write_text(html, encoding="utf-8")
print(f"{out}  {len(html.encode('utf-8')) / 1024:.0f} KB")
