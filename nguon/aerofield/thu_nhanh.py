"""Kiểm tra nhanh AeroField đã cài đủ chưa: chạy tiến trình nền đúng như app (JSON từng dòng) trên một ảnh tổng hợp, mong nhận được kết quả.
    python thu_nhanh.py <thư_mục_AeroFieldNet_v3_Embed> [--cpu]
--cpu: ép chạy CPU (máy dựng của GitHub không có card đồ họa nên không thử GPU được).
Chạy bằng chính Python đóng gói sẵn (py/python.exe hoặc py/bin/python3)."""
import json, os, subprocess, sys, tempfile, time
from pathlib import Path

d = Path(sys.argv[1]).resolve()
tmp = Path(tempfile.mkdtemp())
import numpy as np
from PIL import Image
rng = np.random.default_rng(7); H = W = 1024
img = np.zeros((H, W, 3), np.uint8); img[:] = (70, 100, 60)
img = np.clip(img + rng.normal(0, 9, img.shape), 0, 255).astype(np.uint8)
img[480:540, 60:960] = (150, 150, 155)                      # "đường băng"
img[470:550, 60:960:40] = (230, 230, 230)
img[540:700, 480:540] = (140, 140, 145)                     # "đường lăn"
Image.fromarray(img).save(tmp / "thu.png")
env = {**os.environ, "PYTHONPATH": str(d), "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1"}; env.pop("PYTHONHOME", None)
if "--cpu" in sys.argv:
    env["AIRLABEL_AERO_CPU"] = "1"
t0 = time.time()
lanh = Path(__file__).resolve().parent / "aero_lanh.py"       # cùng trình khởi động mà app dùng
p = subprocess.Popen([sys.executable, "-u", str(lanh), str(d), "--worker", "--bundle-dir", str(d / "models"), "--r6-refine"], cwd=str(d), env=env,
                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8")
def doc():
    return json.loads(p.stdout.readline() or "{}")
m = doc(); print("ready:", m.get("type"), "| thiet bi:", m.get("provider"))
if m.get("type") != "ready":
    print(p.stderr.read()[-1500:]); sys.exit(1)
(tmp / "ra").mkdir()
p.stdin.write(json.dumps({"id": "t", "image": str(tmp / "thu.png"), "out_dir": str(tmp / "ra"), "include_geojson": True}) + "\n"); p.stdin.flush()
kq = None
while True:
    m = doc()
    if m.get("type") in ("result", "error") or not m:
        kq = m; break
print("ket qua:", kq.get("type"), "|", round(time.time() - t0), "s")
p.stdin.write(json.dumps({"cmd": "quit"}) + "\n"); p.stdin.flush()
try: p.wait(timeout=20)
except Exception: p.kill()
if kq.get("type") != "result":
    print(str(kq.get("error"))[:800]); print(p.stderr.read()[-800:]); sys.exit(1)
print("geojson:", len((kq.get("geojson_pixel") or {}).get("features", [])), "vung; tep ra:", sorted(os.listdir(tmp / "ra"))[:4])
print("THANH CONG")
