"""Đóng gói phần APP của AirLabel cho macOS (Windows dùng dong_goi_app.py). Chạy bằng Python 3:
    python app\\dong_goi_mac.py <thư_mục_ra>
Kết quả trong <thư_mục_ra> (đặt vào phat_hanh/mac/ của kho GitHub, tách biệt với bản Windows ở phat_hanh/):
    AirLabel_app_mac_<ver>.zip   gói app (airlabel.html, app_server.py, vendor, mau): app macOS tự cập nhật bằng gói này
    latest.json                  phiên bản, ghi chú, mã băm (app macOS đọc phat_hanh/mac/latest.json)
Bản cài macOS (AirLabel.app trong .dmg) được dựng tự động bởi GitHub Actions (.github/workflows/dung-mac.yml, mac/build_app.sh)
mỗi khi phat_hanh/mac/latest.json đổi: lấy gói app này, đóng cùng vỏ mac/mac_shell.py và Python vào .app, đưa .dmg lên Releases (thẻ mac)."""
import hashlib, json, shutil, sys, zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import dong_goi_app as dga                               # dùng lại app_files(), version(); OUT đọc từ tham số dòng lệnh

HERE, TOOL, OUT = dga.HERE, dga.TOOL, dga.OUT
REPO = dga.REPO


def zip_mac(src, zpath):
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for f in sorted(src.rglob("*")):
            if not f.is_file():
                continue
            data = f.read_bytes()
            if f.suffix in (".py", ".txt"):
                data = data.replace(b"\r\n", b"\n")
            zi = zipfile.ZipInfo(f.relative_to(src).as_posix(), date_time=(2026, 1, 1, 0, 0, 0)); zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = (0o644 | 0o100000) << 16
            z.writestr(zi, data)


def main():
    ver = dga.version()
    stage = OUT / f"_stage_mac_{ver}"
    shutil.rmtree(stage, ignore_errors=True); OUT.mkdir(parents=True, exist_ok=True)
    appd = stage / ver
    dga.app_files(appd, ver)
    (appd / "AirLabel.pyw").unlink()                                       # trình khởi động Windows: không đi theo gói Mac
    upd = OUT / f"AirLabel_app_mac_{ver}.zip"
    zip_mac(appd, upd)
    dga.don_zip_cu(OUT, "AirLabel_app_mac_*.zip")                          # giữ 3 gói mới nhất, không xóa hết gói cũ
    allv = json.loads(dga.NOTES.read_text(encoding="utf-8")) if dga.NOTES.is_file() else {}
    vt = lambda v: tuple(int(x) for x in v.split("."))
    cu = TOOL / "phat_hanh" / "mac" / "latest.json"; pv = json.loads(cu.read_text(encoding="utf-8"))["phien_ban"] if cu.is_file() else "0"
    moi = sorted((v for v in allv if vt(pv) < vt(v) <= vt(ver)), key=vt, reverse=True)
    notes = [t if v == ver else f"(Từ bản {v}) {t}" for v in moi for t in allv[v]] if cu.is_file() else allv.get(ver, [])
    notes = notes or allv.get(ver, [])
    data = upd.read_bytes()
    latest = {"phien_ban": ver, "ghi_chu": notes, "tep": f"phat_hanh/mac/{upd.name}", "sha256": hashlib.sha256(data).hexdigest(),
              "kich_thuoc": len(data), "bo_cai": f"https://github.com/{REPO}/releases/latest"}
    (OUT / "latest.json").write_text(json.dumps(latest, ensure_ascii=False, indent=1), encoding="utf-8")
    shutil.rmtree(stage, ignore_errors=True)
    print(f"Phiên bản {ver} (macOS)")
    print(f"  {upd}  {upd.stat().st_size / 1e6:.1f} MB")
    print(f"  {OUT / 'latest.json'}")


if __name__ == "__main__":
    main()
