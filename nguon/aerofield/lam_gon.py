"""Thu gọn Python đóng gói sẵn rồi nén thành .tar.gz (chạy bằng chính Python đó, dùng cho cả Windows và macOS).
    python lam_gon.py <thư_mục_python> <ra.tar.gz>
Bỏ: thư mục test/tests, __pycache__, tkinter, idlelib, ensurepip, include, tcl/tk, Scripts, pip. Gốc của file nén là nội dung thư mục python
(python.exe ở gốc trên Windows, bin/python3 trên macOS). Liên kết mềm (macOS) được giữ nguyên."""
import os, shutil, sys, tarfile
from pathlib import Path

goc = Path(sys.argv[1]).resolve(); ra = Path(sys.argv[2]).resolve()
BO_TEN = {"__pycache__", "tests", "test", "testing_data"}
BO_STDLIB = {"test", "idlelib", "tkinter", "turtledemo", "ensurepip", "lib2to3", "turtle.py"}
BO_GOC = {"include", "tcl", "libs", "Scripts", "share"}
n = 0
for d in list(goc.iterdir()):
    if d.name in BO_GOC:
        shutil.rmtree(d, ignore_errors=True) if d.is_dir() else d.unlink(); n += 1
for root, dirs, files in os.walk(goc):
    for d in list(dirs):
        p = Path(root) / d
        if d == "__pycache__" or (d in BO_TEN and "site-packages" in p.parts):
            shutil.rmtree(p, ignore_errors=True); dirs.remove(d); n += 1
        elif d in BO_STDLIB and p.parent.name in ("Lib", "python3.12") and "site-packages" not in p.parts:
            shutil.rmtree(p, ignore_errors=True); dirs.remove(d); n += 1
        elif d.startswith(("tcl", "tk")) and p.parent.name == "lib":
            shutil.rmtree(p, ignore_errors=True); dirs.remove(d); n += 1
print("da bo", n, "muc")
ra.parent.mkdir(parents=True, exist_ok=True)
with tarfile.open(ra, "w:gz", compresslevel=9) as t:
    for p in sorted(goc.rglob("*")):
        t.add(p, arcname=p.relative_to(goc).as_posix(), recursive=False)
print("tao", ra, round(ra.stat().st_size / 1e6, 1), "MB")
