"""Chạy model ROI hai pha (bản v3.1, ONNX) cho một ảnh (gọi bởi roi_model.py bằng Python có onnxruntime). Ghi kết quả JSON ra tệp.
Dùng: roi_chay.py <thư mục app> <thư mục chứa model, kèm thu_vien> <ảnh> <kết quả.json> <m/px> <gpu|cpu> [sigma của m/px]"""
import json, os, sys, time
from pathlib import Path

app, mo, anh, ra = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], Path(sys.argv[4])
gsd = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0
gpu = len(sys.argv) > 6 and sys.argv[6] == "gpu"
if not gsd > 0:
    raise SystemExit("model ROI cần biết m/px của ảnh")
goi = app / "roi_moi"
sys.path[:0] = [str(goi / "gia"), str(goi), str(mo / "thu_vien")]
if os.name == "nt" and (mo / "thu_vien" / "dll").is_dir():
    os.add_dll_directory(str(mo / "thu_vien" / "dll"))                  # thư viện GEOS của shapely

import cv2
import numpy as np
import onnxruntime as ort
from airport_seg.data.gsd_augment import to_float_rgb
from airport_seg.pipeline import TwoPhaseAirportPipeline
from gis_obb.cross_refine import cross_refine_gis_and_obb

t = time.time()
ort.set_default_logger_severity(3)
CANH = 1024                                                     # phase1 xuất ở đúng cỡ này (FP16 chỉ cho kết quả đúng ở cỡ này)


class Ong(TwoPhaseAirportPipeline):
    def _predict_p1_tiles_batch(self, imgs_u8, use_flips):
        """Giữ tỉ lệ ảnh: ô nhỏ hơn thì đệm phản chiếu cho đủ 1024×1024, lớn hơn thì thu lại cho vừa."""
        out = []
        for im in imgs_u8:
            h, w = im.shape[:2]
            f = min(1.0, CANH / max(h, w))
            nh, nw = max(1, round(h * f)), max(1, round(w * f))
            nho = cv2.resize(im, (nw, nh), interpolation=cv2.INTER_AREA) if f < 1 else im
            day = cv2.copyMakeBorder(nho, 0, CANH - nh, 0, CANH - nw, cv2.BORDER_REFLECT_101)
            x = to_float_rgb(day)[None].astype(np.float32)
            if use_flips:
                x = np.concatenate([x, x[:, :, :, ::-1]], axis=0)
            y = self.p1_sess.run(None, {self.p1_input_name: np.ascontiguousarray(x)})[0][:, 0]
            if not np.isfinite(y).all():
                raise RuntimeError("phase1 trả về giá trị lỗi trên bộ xử lý này")
            p = 1.0 / (1.0 + np.exp(-y))
            p = (0.5 * (p[0] + p[1, :, ::-1]) if use_flips else p[0])[:nh, :nw].astype(np.float32)
            out.append(cv2.resize(p, (w, h), interpolation=cv2.INTER_LINEAR) if f < 1 else p)
        return out


class Rong:                                                     # pipeline đòi hai mô hình PyTorch; phiên ONNX được gắn ngay sau đó
    def to(self, *a):
        return self

    def eval(self):
        return self


def phien(ten):
    so = ort.SessionOptions()
    ep = ["CPUExecutionProvider"]
    if gpu and "DmlExecutionProvider" in ort.get_available_providers():
        so.enable_mem_pattern = False
        ep = [("DmlExecutionProvider", {"performance_preference": "high_performance", "device_filter": "gpu"}), "CPUExecutionProvider"]
    return ort.InferenceSession(str(mo / ten), sess_options=so, providers=ep)


c = json.loads((goi / "config.json").read_text(encoding="utf-8"))
p1, p2, chung = c["phase1"], c["phase2"], c["gsd"]
ten_lop = c["classes"]["names"]
tta = gpu
net = Ong(
    phase1_model=Rong(), phase2_model=Rong(), device="cpu",
    p1_target_gsd=p1["target_gsd"], p1_scan_gsd_large=p1["scan_gsd_large"], p1_max_upscale=p1["max_upscale"], p1_eval_size=p1["eval_size"],
    p1_tile_size=p1["tile_size"], p1_tile_overlap=p1["tile_overlap"], p1_tile_batch_size=1, p1_hybrid_max_dim=p1["hybrid_max_dim"],
    p1_threshold=p1["default_threshold"], p1_adaptive_threshold=p1["adaptive_threshold"], p1_thr_low_gsd=p1["thr_low_gsd"],
    p1_thr_high_gsd=p1["thr_high_gsd"], p1_gsd_low=p1["gsd_low"], p1_gsd_high=p1["gsd_high"], p1_min_area_ratio=p1["min_area_ratio"],
    p1_min_area_m2=p1["min_area_m2"], p1_opening_radius_m=p1["opening_radius_m"], p1_max_verts=p1["max_verts"],
    p1_simplify_px=p1["simplify_px"], p1_ortho_deg=p1["ortho_angle_deg"], p1_adaptive_perim_frac=p1["adaptive_perim_frac"],
    p1_min_turn_deg=p1["min_turn_deg"],
    p2_target_gsd=p2["target_gsd"], p2_adaptive_large_roi_gsd=p2["adaptive_large_roi_gsd"], p2_large_roi_span_m=p2["large_roi_span_m"],
    p2_max_work_gsd=p2["max_work_gsd"], p2_max_upscale=p2["max_upscale"], p2_tile_size=p2["tile_size"], p2_tile_overlap=p2["tile_overlap"],
    p2_tile_batch_size=1, p2_roi_buffer_px=p2["roi_buffer_px"], p2_dist_scale_px=p2["dist_scale_px"], p2_closing_px=p2["closing_kernel_px"],
    p2_runway_rect_iou=p2["runway_rect_iou_min"], p2_runway_min_aspect=p2["runway_min_aspect"],
    p1_tta_scales=p1["tta_scales"] if tta else [1.0], p1_tta_flips=tta, p2_tta_scales=[1.0], p2_tta_flips=False,
    enable_p2_to_p1_filter=p2["enable_p2_to_p1_filter"], enable_topo_rules=p2["enable_topo_rules"],
    avoid_fake_gsd_downscale=chung["avoid_fake_gsd_downscale"],
)
net.use_onnx = True
net.p1_sess, net.p2_sess = phien("phase1_v3_1.onnx"), phien("phase2_v3_1.onnx")
net.p1_input_name, net.p2_input_name = net.p1_sess.get_inputs()[0].name, net.p2_sess.get_inputs()[0].name

img = cv2.imdecode(np.fromfile(anh, np.uint8), cv2.IMREAD_COLOR)
if img is None:
    raise SystemExit("không đọc được ảnh")
img = np.ascontiguousarray(img[:, :, ::-1])
r = net.run(img, assumed_gsd=gsd)
roi = (r.roi_mask > 0).astype(np.uint8)
lop = r.infra_mask.astype(np.uint8)
if roi.any():
    roi, lop, _, _ = cross_refine_gis_and_obb(roi_mask=roi, infra_mask=lop, dets=[], gsd_m_per_px=gsd, is_fake_gsd=False)


def vung(m, eps=2.0):
    cs, cay = cv2.findContours(m.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if cay is None:
        return []
    vong = [cv2.approxPolyDP(k, eps, True)[:, 0].tolist() for k in cs]
    out = {i: {"outer": vong[i], "holes": []} for i, n in enumerate(cay[0]) if n[3] < 0 and len(vong[i]) >= 3}
    for i, n in enumerate(cay[0]):
        if n[3] in out and len(vong[i]) >= 3:
            out[n[3]]["holes"].append(vong[i])
    return list(out.values())


dung_gpu = net.p1_sess.get_providers()[0] == "DmlExecutionProvider"
kq = {"model": "ROI hai pha v3.1", "width": img.shape[1], "height": img.shape[0], "gsd_m": gsd,
      "polygons": [p["outer"] for p in vung(roi > 0)],
      "runway": vung(lop == 1), "taxiway": vung(lop == 2), "road": vung(lop == 3), "apron": vung(lop == 4),
      "giay": round(time.time() - t, 1), "bo_xu_ly": "GPU (DirectML)" if dung_gpu else "CPU"}
ra.write_text(json.dumps(kq), encoding="utf-8")
