"""Đóng gói app desktop AirLabel. Chạy bằng Python OSGeo4W (cần PIL để vẽ biểu tượng):
    D:\\LABEL\\bin\\python-qgis-ltr.bat D:\\LABEL\\BanGanNhan\\app\\dong_goi_app.py [thư_mục_ra]
Kết quả trong <thư_mục_ra> (mặc định D:\\LABEL\\BanGanNhan\\app\\dist):
    AirLabel_Windows.exe        (tên cố định) bộ cài đầy đủ (cửa sổ app AirLabel.exe + runtime Python + app), bấm đúp để cài
    AirLabel_app_<ver>.zip      chỉ phần app — dùng cho tự cập nhật
    latest.json                 phiên bản, ghi chú, mã băm (đặt vào phat_hanh/ của kho GitHub)
Kho GitHub công khai: bộ cài và gói cập nhật KHÔNG chứa mã đăng nhập nào; app đọc phat_hanh/ qua raw.githubusercontent.com.
"""
import hashlib, json, os, re, shutil, subprocess, sys, zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent                     # BanGanNhan\app
TOOL = HERE.parent                                         # BanGanNhan
PY_SRC = Path(os.environ.get("DQNA_PYTHON312", r"D:\LABEL\apps\Python312"))      # runtime Python 3.12 (thư mục có python.exe, DLLs, Lib)
VCRT = [Path(os.environ.get("DQNA_BIN", r"D:\LABEL\bin")) / n for n in ("vcruntime140.dll", "vcruntime140_1.dll")]
SSL = [Path(os.environ.get("DQNA_BIN", r"D:\LABEL\bin")) / n for n in ("libssl-3-x64.dll", "libcrypto-3-x64.dll")]
REPO = "ducsenpai000-creator/AIRLABEL"
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
KHONG_MODEL = "--khong_model" in sys.argv      # bộ cài nhẹ cho GitHub (giới hạn 100 MB/tệp): app tự tải model ở lần mở đầu
OUT = Path(ARGS[0]) if ARGS else HERE / "dist"
NOTES = HERE / "ghi_chu_phien_ban.json"
LIB_SKIP = re.compile(r"(^|[\\/])(site-packages|test|tests|idlelib|tkinter|turtledemo|ensurepip|lib2to3|pydoc_data|__pycache__|venv)([\\/]|$)")
DLL_SKIP = re.compile(r"(_d\.(pyd|dll)$|^_test|^_tkinter|^tcl|^tk|^python312\.dll$|\.ico$|^pyshellext|^_msi|^winsound)", re.I)


def version():
    m = re.search(r"const APP_VERSION = '([0-9.]+)'", (TOOL / "airlabel_src" / "1_core.js").read_text(encoding="utf-8"))
    return m.group(1)


def copy_runtime(dst):
    dst.mkdir(parents=True)
    for n in ("python.exe", "pythonw.exe", "python3.dll", "python312.dll", "LICENSE.txt"):
        shutil.copy2(PY_SRC / n, dst / n)
    for f in VCRT + SSL:
        if f.is_file():
            shutil.copy2(f, dst / f.name)
    (dst / "DLLs").mkdir()
    for f in (PY_SRC / "DLLs").iterdir():
        if f.is_file() and not DLL_SKIP.search(f.name):
            shutil.copy2(f, dst / "DLLs" / f.name)
    for f in (PY_SRC / "Lib").rglob("*"):
        rel = f.relative_to(PY_SRC / "Lib")
        if f.is_file() and not LIB_SKIP.search(str(rel)) and f.suffix != ".pyc":
            (dst / "Lib" / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, dst / "Lib" / rel)


def make_icon(path):
    """Biểu tượng app: app/airlabel_icon.png (hình vuông bo góc, nền trong suốt) -> .ico nhiều cỡ."""
    from PIL import Image
    im = Image.open(HERE / "airlabel_icon.png").convert("RGBA").resize((256, 256), Image.LANCZOS)
    im.save(path, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


CSC = Path(r"C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe")
VO = HERE / "vo"
WV2_LIBS = ("Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll")


def csc(out, srcs, refs, icon, resources=()):
    args = [str(CSC), "/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/codepage:65001", f"/out:{out}", f"/win32icon:{icon}"]
    args += [f"/r:{r}" for r in refs] + [f"/resource:{r},{Path(r).name}" for r in resources] + [str(s) for s in srcs]
    r = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        print(r.stdout, r.stderr); raise SystemExit(f"Biên dịch {out.name} lỗi")


def version_cs(path, ver):
    n = [int(x) for x in re.findall(r"\d+", ver)] + [0, 0, 0, 0]
    path.write_text("using System.Reflection;\n"
                    '[assembly: AssemblyTitle("AirLabel")] [assembly: AssemblyProduct("AirLabel")] [assembly: AssemblyCompany("AirLabel")]\n'
                    f'[assembly: AssemblyFileVersion("{n[0]}.{n[1]}.{n[2]}.0")] [assembly: AssemblyVersion("{n[0]}.{n[1]}.{n[2]}.0")]\n'
                    f'[assembly: AssemblyInformationalVersion("{ver}")]\n'
                    f'static class PB {{ public const string V = "{ver}"; }}\n', encoding="utf-8")


def build_shell(dst, ver, icon, tmp):
    """AirLabelDQNA.exe (cửa sổ app) + thư viện WebView2 vào dst."""
    dst.mkdir(parents=True, exist_ok=True)
    version_cs(tmp / "PhienBan.cs", ver)
    for n in WV2_LIBS:
        shutil.copy2(VO / "lib" / n, dst / n)
    csc(dst / "AirLabelDQNA.exe", [VO / "AirLabel.cs", tmp / "PhienBan.cs"],
        ["System.Windows.Forms.dll", "System.Drawing.dll", dst / "Microsoft.Web.WebView2.Core.dll", dst / "Microsoft.Web.WebView2.WinForms.dll"], icon)


def build_setup(out, payload_zip, icon, tmp):
    """AirLabel_CaiDat_<ver>.exe: bộ cài có giao diện, gói app nằm trong exe."""
    goi = tmp / "goi.zip"; shutil.copy2(payload_zip, goi)
    csc(out, [VO / "CaiDat.cs", tmp / "PhienBan.cs"],
        ["System.Windows.Forms.dll", "System.Drawing.dll", "System.IO.Compression.dll", "System.IO.Compression.FileSystem.dll",
         "Microsoft.CSharp.dll", "System.Core.dll"], icon, [goi])


def app_files(dst, ver):
    dst.mkdir(parents=True)
    subprocess.run([sys.executable, str(TOOL / "airlabel_src" / "build.py")], check=True)
    shutil.copy2(TOOL / "airlabel.html", dst / "airlabel.html")
    shutil.copy2(HERE / "app_server.py", dst / "app_server.py")
    shutil.copy2(HERE / "AirLabel.pyw", dst / "AirLabel.pyw")          # bản cập nhật mang theo trình khởi động mới
    for f in ("roi_model.py", "roi_chay.py"):                           # model ROI sân bay: mã chạy + thư viện airport_roi (model tải riêng từ phat_hanh/roi/)
        shutil.copy2(HERE / f, dst / f)
    shutil.copytree(HERE / "airport_roi", dst / "airport_roi", ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(TOOL / "vendor", dst / "vendor", ignore=shutil.ignore_patterns("*.onnx"))   # model AI đi riêng (thư mục ai\\)
    shutil.copytree(TOOL / "mau", dst / "mau")
    (dst / "phien_ban.json").write_text(json.dumps({"phien_ban": ver}), encoding="utf-8")
    cfg = {"repo": REPO}                                   # kho công khai: không nhúng mã đăng nhập vào bộ cài (mã trong kho công khai bị GitHub thu hồi)
    if (HERE / "cap_nhat.json").is_file():                  # chỉ cây công khai có file này: bản đó tự báo khi có bản mới
        cfg["cap_nhat"] = json.loads((HERE / "cap_nhat.json").read_text(encoding="utf-8"))
    (dst / "cau_hinh_capnhat.json").write_text(json.dumps(cfg), encoding="utf-8")


def zipdir(src, zpath, prefix=""):
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for f in sorted(src.rglob("*")):
            if f.is_file():
                z.write(f, prefix + f.relative_to(src).as_posix())


def don_zip_cu(thu_muc, mau, giu=1):
    """Giữ lại `giu` gói cập nhật mới nhất (theo số phiên bản trong tên file), xóa các gói cũ hơn. Mặc định chỉ giữ bản mới nhất.
    Lưu ý: máy đang cập nhật đúng lúc GitHub còn giữ latest.json cũ trong bộ nhớ đệm (tối đa vài phút) sẽ tải gói cũ đã xóa và gặp 404; mở lại app là hết."""
    vt = lambda p: tuple(int(x) for x in re.findall(r"\d+", p.stem.split("_")[-1])) or (0,)
    ds = sorted(thu_muc.glob(mau), key=vt, reverse=True)
    for old in ds[giu:]:
        old.unlink()


def main_chi_cap_nhat():
    """--chi_cap_nhat: chỉ tạo gói cập nhật app (AirLabel_app_<ver>.zip) và latest.json, KHÔNG dựng bộ cài .exe (không cần Python 3.12 và
    DLL của OSGeo4W). Bộ cài cũ trong phat_hanh/ giữ nguyên (tự cập nhật lên bản mới khi mở); vỏ .exe không đổi nên không đi kèm."""
    ver = version(); stage = OUT / f"_stage_{ver}"
    shutil.rmtree(stage, ignore_errors=True); OUT.mkdir(parents=True, exist_ok=True)
    app_files(stage / ver, ver)
    upd = OUT / f"AirLabel_app_{ver}.zip"; zipdir(stage / ver, upd); don_zip_cu(OUT, "AirLabel_app_*.zip")
    cu = TOOL / "phat_hanh" / "latest.json"; prev = json.loads(cu.read_text(encoding="utf-8")) if cu.is_file() else {}
    allv = json.loads(NOTES.read_text(encoding="utf-8")) if NOTES.is_file() else {}
    vt = lambda v: tuple(int(x) for x in v.split("."))
    pv = prev.get("phien_ban", "0")
    moi = sorted((v for v in allv if vt(pv) < vt(v) <= vt(ver)), key=vt, reverse=True)
    notes = [t if v == ver else f"(Từ bản {v}) {t}" for v in moi for t in allv[v]] or allv.get(ver, [])
    data = upd.read_bytes()
    latest = {"phien_ban": ver, "ghi_chu": notes, "tep": f"phat_hanh/{upd.name}", "sha256": hashlib.sha256(data).hexdigest(),
              "kich_thuoc": len(data), "bo_cai": prev.get("bo_cai")}
    (OUT / "latest.json").write_text(json.dumps(latest, ensure_ascii=False, indent=1), encoding="utf-8")
    shutil.rmtree(stage, ignore_errors=True)
    print(f"Phiên bản {ver} (chỉ gói cập nhật)"); print(f"  {upd}  {upd.stat().st_size / 1e6:.1f} MB"); print(f"  {OUT / 'latest.json'}")


def main():
    if "--chi_cap_nhat" in sys.argv:
        return main_chi_cap_nhat()
    ver = version()
    stage = OUT / f"_stage_{ver}"
    shutil.rmtree(stage, ignore_errors=True); OUT.mkdir(parents=True, exist_ok=True)
    root = stage / "AirLabel"; tmp = stage / "_bien_dich"; tmp.mkdir(parents=True)
    copy_runtime(root / "runtime")
    app_files(root / "app" / ver, ver)
    (root / "app" / "hien_tai.txt").write_text(ver, encoding="utf-8")
    shutil.copy2(HERE / "AirLabel.pyw", root / "AirLabel.pyw")             # để máy đang dùng 1.0 chuyển sang exe
    shutil.copy2(HERE / "HUONG_DAN.txt", root / "HUONG_DAN.txt")
    make_icon(root / "airlabel.ico")
    vo = root / "app" / ver / "vo"                                          # vỏ exe đi theo gói cập nhật
    build_shell(vo, ver, root / "airlabel.ico", tmp)
    for f in vo.iterdir():
        shutil.copy2(f, root / f.name)
    # Model AI: bộ cài kèm sẵn ở ai\\; gói cập nhật KHÔNG kèm (app tự tải phat_hanh/ai/<file> khi bản mới cần model khác)
    (root / "ai").mkdir()
    for meta_f in sorted((TOOL / "vendor" / "ai").glob("*.json")):
        meta = json.loads(meta_f.read_text(encoding="utf-8"))
        tep = list(meta["files"].values()) if isinstance(meta.get("files"), dict) else [meta]
        for t in tep:
            model = TOOL / "phat_hanh" / "ai" / t["file"]
            if not model.is_file() or hashlib.sha256(model.read_bytes()).hexdigest() != t["sha256"]:
                sys.exit(f"Thiếu hoặc sai mã băm model {model} (phải khớp {meta_f.name})")
            if not KHONG_MODEL: shutil.copy2(model, root / "ai" / model.name)
    for old in list(OUT.glob("AirLabel_DQNA_CaiDat_*.exe")) + [OUT / "AirLabel_DQNA_Windows.exe"]:
        old.unlink(missing_ok=True)                          # chỉ thay bộ cài; gói cập nhật cũ giữ lại (don_zip_cu)
    full = OUT / "AirLabel_DQNA_Windows.exe"; upd = OUT / f"AirLabel_DQNA_app_{ver}.zip"      # tên bộ cài CỐ ĐỊNH (không kèm số phiên bản) để link tải không bao giờ hỏng
    zipdir(root, tmp / "goi_cai.zip")                        # nội dung thư mục cài, nhúng vào bộ cài exe
    build_setup(full, tmp / "goi_cai.zip", root / "airlabel.ico", tmp)
    zipdir(root / "app" / ver, upd)                          # gói cập nhật: nội dung thư mục app\<ver>\
    don_zip_cu(OUT, "AirLabel_DQNA_app_*.zip")
    # ghi chú: gộp mọi bản mới hơn bản đang phát hành trên GitHub (phat_hanh/latest.json), bản cũ hơn ghi kèm số bản
    allv = json.loads(NOTES.read_text(encoding="utf-8")) if NOTES.is_file() else {}
    vt = lambda v: tuple(int(x) for x in v.split("."))
    cu = TOOL / "phat_hanh" / "latest.json"; pv = json.loads(cu.read_text(encoding="utf-8"))["phien_ban"] if cu.is_file() else "0"
    moi = sorted((v for v in allv if vt(pv) < vt(v) <= vt(ver)), key=vt, reverse=True)
    notes = [t if v == ver else f"(Từ bản {v}) {t}" for v in moi for t in allv[v]] or allv.get(ver, [])
    data = upd.read_bytes()
    latest = {"phien_ban": ver, "ghi_chu": notes, "tep": f"phat_hanh/{upd.name}", "sha256": hashlib.sha256(data).hexdigest(),
              "kich_thuoc": len(data), "bo_cai": f"phat_hanh/{full.name}"}
    (OUT / "latest.json").write_text(json.dumps(latest, ensure_ascii=False, indent=1), encoding="utf-8")
    shutil.rmtree(stage, ignore_errors=True)
    print(f"Phiên bản {ver}")
    print(f"  {full}  {full.stat().st_size / 1e6:.1f} MB")
    print(f"  {upd}  {upd.stat().st_size / 1e6:.1f} MB")
    print(f"  {OUT / 'latest.json'}")


if __name__ == "__main__":
    main()
