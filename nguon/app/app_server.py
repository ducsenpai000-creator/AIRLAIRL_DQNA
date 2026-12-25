"""Máy chủ của app desktop AirLabel (chỉ thư viện chuẩn Python, chạy bằng runtime đi kèm).
Khởi động bởi AirLabel.pyw:  python app_server.py --port <cổng>
Cấu trúc cài đặt (thư mục gốc = 2 cấp trên file này):
    runtime\\                  Python đi kèm
    app\\<phiên bản>\\         file này, airlabel.html, vendor\\, mau\\, phien_ban.json, cau_hinh_capnhat.json
    app\\hien_tai.txt          phiên bản đang dùng
    DuLieu\\kho\\{blob,lab}\\   ảnh và nhãn (thay cho bộ nhớ trình duyệt) — cập nhật KHÔNG đụng tới
    ai\\<model>.onnx          model AI vẽ sẵn, dùng chung mọi phiên bản; mô tả trong app\\<ver>\\vendor\\ai\\sanbay5.json.
                              Thiếu (vd vừa cập nhật lên bản dùng model mới) thì tự tải nền từ phat_hanh/ai/ lúc mở app.
Gói xuất lưu vào Tài liệu\\AirLabel_DQNA_XuatRa. Cập nhật đọc thư mục phat_hanh/ của kho GitHub riêng (mã chỉ đọc).
"""
import hashlib, io, json, os, re, shutil, subprocess, sys, threading, time, urllib.error, urllib.request, zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

APP_DIR = Path(__file__).resolve().parent
ROOT = APP_DIR.parent.parent
DATA = ROOT / "DuLieu"
KHO = DATA / "kho"
XUAT = Path.home() / "Documents" / "AirLabel_DQNA_XuatRa"


def thu_muc_tai_lieu():
    """Thư mục Documents thật của người dùng (Windows có thể đã chuyển sang OneDrive)."""
    if sys.platform == "win32":
        import ctypes
        buf = ctypes.create_unicode_buffer(520)
        if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf) == 0 and buf.value:
            return Path(buf.value)
    return Path.home() / "Documents"


CSV_MAC_DINH = Path(os.environ.get("AIRLABEL_CSV_DIR") or thu_muc_tai_lieu() / "AirLabel DQNA")
CSV_CAU_HINH = DATA / "dqna_csv.json"                             # thư mục lưu CSV người dùng chọn trong hộp Nhận ảnh


def csv_thu_muc():
    try:
        d = Path(json.loads(CSV_CAU_HINH.read_text(encoding="utf-8"))["thu_muc"])
        if d.is_absolute():
            return d
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return CSV_MAC_DINH


def dat_csv_thu_muc(duong):
    d = Path(str(duong or "").strip().strip('"'))
    if not d.is_absolute():
        raise ValueError("cần đường dẫn đầy đủ, ví dụ D:\\DuLieuAnh")
    d.mkdir(parents=True, exist_ok=True)
    thu = d / ".dqna_thu_ghi"                                     # thư mục chỉ đọc thì báo ngay
    thu.write_bytes(b"")
    thu.unlink()
    DATA.mkdir(parents=True, exist_ok=True)
    CSV_CAU_HINH.write_text(json.dumps({"thu_muc": str(d)}, ensure_ascii=False), encoding="utf-8")
    return d


def cua_tool(tep_meta):
    """Thư mục ảnh do tool tạo: có file <mã>.json mang dấu airlabel_dqna. Chỉ ghi đè và xóa trong thư mục như vậy."""
    try:
        return bool(json.loads(tep_meta.read_text(encoding="utf-8")).get("airlabel_dqna"))
    except (OSError, ValueError, AttributeError):
        return False


def dong_bo_thu_muc(hang, xoa):
    """Cạnh dqna_anh.csv, mỗi ảnh một thư mục <mã>/ chứa <mã>.tif và <mã>.json. Chỉ xóa đúng các mã được yêu cầu và đúng hai file tool đã ghi."""
    goc, bo_qua = csv_thu_muc(), []
    hop_le = lambda i: isinstance(i, str) and re.fullmatch(r"[A-Za-z0-9_\-]{1,120}", i)
    for i in filter(hop_le, xoa):
        d = goc / i
        if cua_tool(d / (i + ".json")):
            (d / (i + ".tif")).unlink(missing_ok=True)
            (d / (i + ".json")).unlink(missing_ok=True)
            try:
                d.rmdir()                                            # người dùng bỏ thêm file vào thì giữ lại thư mục
            except OSError:
                pass
    for h in hang:
        i = h.get("id")
        if not hop_le(i):
            continue
        d = goc / i
        tep = d / (i + ".json")
        if d.exists() and not cua_tool(tep) and (not d.is_dir() or any(d.iterdir())):
            bo_qua.append(i)
            continue
        d.mkdir(parents=True, exist_ok=True)
        noi = json.dumps({"airlabel_dqna": True, **(h.get("meta") or {})}, ensure_ascii=False, indent=1).encode("utf-8")
        if not tep.is_file() or tep.read_bytes() != noi:
            tep.write_bytes(noi)
        nguon = kho_path("blob", i)
        if nguon and nguon.is_file():
            dich, st = d / (i + ".tif"), nguon.stat()
            if not dich.is_file() or dich.stat().st_size != st.st_size or int(dich.stat().st_mtime) != int(st.st_mtime):
                shutil.copy2(nguon, dich)
    if not hang and xoa:                                             # bỏ hết ảnh thì bỏ luôn file CSV
        (goc / "dqna_anh.csv").unlink(missing_ok=True)
    return bo_qua


MA_CHON_THU_MUC = r"""
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class DqnaChon {
  [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")] class FOD {}
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    void GetAttributes(uint mask, out uint attr);
    void Compare(IShellItem psi, uint hint, out int order);
  }
  [ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFD {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint n, IntPtr p); void SetFileTypeIndex(uint i); void GetFileTypeIndex(out uint i);
    void Advise(IntPtr p, out uint c); void Unadvise(uint c);
    void SetOptions(uint o); void GetOptions(out uint o);
    void SetDefaultFolder(IShellItem s); void SetFolder(IShellItem s); void GetFolder(out IShellItem s);
    void GetCurrentSelection(out IShellItem s);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string n); void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string n);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string t);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string t);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string t);
    void GetResult(out IShellItem s);
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, out IShellItem item);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  public static string Chon(string dau, string tieuDe) {
    var d = (IFD)new FOD(); uint o; d.GetOptions(out o); d.SetOptions(o | 0x20 | 0x40 | 0x800);   // chọn thư mục, chỉ hệ thống tệp, đường dẫn phải tồn tại
    d.SetTitle(tieuDe); d.SetOkButtonLabel("Chọn thư mục");
    try { var g = new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"); IShellItem it; SHCreateItemFromParsingName(dau, IntPtr.Zero, ref g, out it); d.SetFolder(it); } catch {}
    if (d.Show(GetForegroundWindow()) != 0) return "";
    IShellItem kq; d.GetResult(out kq); string p; kq.GetDisplayName(0x80058000, out p); return p;
  }
}
"@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Console]::Write([DqnaChon]::Chon($env:DQNA_DAU, 'Chọn thư mục lưu dữ liệu AirLabel DQNA'))
"""


def chon_thu_muc(dau):
    """Mở hộp chọn thư mục của hệ điều hành; trả về '' nếu người dùng bấm Hủy."""
    gia = os.environ.get("AIRLABEL_CHON_THU_MUC_THU")                # chỉ để thử tự động: coi như người dùng đã chọn thư mục này
    if gia:
        return str(dau) if gia == "=" else gia
    env = dict(os.environ, DQNA_DAU=str(dau))
    if sys.platform == "win32":
        import tempfile
        with tempfile.NamedTemporaryFile("w", suffix=".ps1", delete=False, encoding="utf-8-sig") as f:       # BOM để PowerShell đọc đúng chữ tiếng Việt
            f.write(MA_CHON_THU_MUC)
        lenh, them = ["powershell.exe", "-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", f.name], {"creationflags": 0x08000000}
    else:
        lenh, them = ["osascript", "-e", 'POSIX path of (choose folder with prompt "Chọn thư mục lưu dữ liệu")'], {}
    try:
        r = subprocess.run(lenh, env=env, capture_output=True, timeout=900, **them)
    finally:
        if sys.platform == "win32":
            Path(f.name).unlink(missing_ok=True)
    return r.stdout.decode("utf-8", "replace").strip()

CSV_KHOA = threading.Lock()
NEN_TANG = os.environ.get("AIRLABEL_NEN_TANG") or ("mac" if sys.platform == "darwin" else "win")      # kho phát hành tách hai lựa chọn: phat_hanh/ (Windows) và phat_hanh/mac/ (macOS)
LATEST = "phat_hanh/mac/latest.json" if NEN_TANG == "mac" else "phat_hanh/latest.json"
CAI_DAT = DATA / "cai_dat_app.json"
PHIEN_BAN = json.loads((APP_DIR / "phien_ban.json").read_text(encoding="utf-8"))["phien_ban"]
KEY_RE = re.compile(r"^[A-Za-z0-9_\-]{1,120}$")
AI_DIR = ROOT / "ai"
AI_FILE_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,80}\.onnx$")
CDN_TO_VENDOR = {
    "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js": "vendor/leaflet.js",
    "https://cdn.jsdelivr.net/npm/@geoman-io/leaflet-geoman-free@2.17.0/dist/leaflet-geoman.min.js": "vendor/leaflet-geoman.min.js",
    "https://cdn.jsdelivr.net/npm/polygon-clipping@0.15.7/dist/polygon-clipping.umd.min.js": "vendor/polygon-clipping.umd.min.js",
    "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/dist-browser/geotiff.js": "vendor/geotiff.js",
    "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js": "vendor/jszip.min.js",
    "https://cdn.jsdelivr.net/npm/d3-array@3.2.4/dist/d3-array.min.js": "vendor/d3-array.min.js",
    "https://cdn.jsdelivr.net/npm/d3-contour@4.0.2/dist/d3-contour.min.js": "vendor/d3-contour.min.js",
    "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.js": "vendor/ort.webgpu.min.js",
}


# Hộp thoại chọn thư mục gốc của hệ điều hành (vỏ macOS đăng ký hàm vào CHON_THU_MUC["cb"]; trình duyệt Chromium không cần vì có showDirectoryPicker).
# Trang gọi /api/app/thu_muc/*: chọn một thư mục, rồi đọc/ghi tệp BÊN TRONG thư mục đó qua máy chủ (đường dẫn được kiểm tra, không thoát ra ngoài).
THU_MUC = {}                                                  # mã tạm -> thư mục gốc người dùng đã chọn
CHON_THU_MUC = {"cb": None}
CHON_THU_MUC_THU = os.environ.get("AIRLABEL_THU_CHON_THU_MUC")      # chỉ để thử tự động: coi như người dùng đã chọn thư mục này


def chon_thu_muc_co():
    return bool(CHON_THU_MUC["cb"] or CHON_THU_MUC_THU)


def thu_muc_duong(token, duong):
    """(thư mục gốc, đường dẫn đầy đủ) cho đường dẫn tương đối a/b/c; đường dẫn thứ hai là None nếu không hợp lệ hoặc thoát ra ngoài."""
    goc = THU_MUC.get(token or "")
    if goc is None:
        return None, None
    parts = [x for x in (duong or "").split("/") if x]
    if any(x in (".", "..") or "\\" in x or ":" in x or "\x00" in x for x in parts):
        return goc, None
    t = goc.joinpath(*parts)
    try:
        t.resolve().relative_to(goc.resolve())
    except ValueError:
        return goc, None
    return goc, t


def log(*a):
    DATA.mkdir(parents=True, exist_ok=True)
    with open(DATA / "nhat_ky.txt", "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a) + "\n")


def ghi_nguyen_tu(f, data):
    """Ghi file qua tệp tạm RIÊNG của từng lần ghi rồi đổi tên. Hai lần lưu cùng một ảnh đến sát nhau không còn dùng chung một tệp tạm (trước đây
    đụng nhau thì lần sau bị PermissionError và không lưu được); Windows đang giữ file (quét virus...) thì thử lại vài lần."""
    tmp = f.with_name(f.name + "." + os.urandom(4).hex() + ".tmp")
    tmp.write_bytes(data)
    try:
        for k in range(10):
            try:
                os.replace(tmp, f); return
            except PermissionError:
                time.sleep(0.05 * (k + 1))
        os.replace(tmp, f)
    finally:
        try: tmp.unlink()
        except OSError: pass


def settings():
    try:
        return json.loads(CAI_DAT.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_settings(s):
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = CAI_DAT.with_suffix(".tmp"); tmp.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf-8"); os.replace(tmp, CAI_DAT)


GIAO_DIEN = DATA / "giao_dien.json"           # cấu hình lớp, màu, tùy chọn của giao diện (thay cho localStorage)
GD_KEY_RE = re.compile(r"^[A-Za-z0-9_.\-]{1,80}$")
GD_LOCK = threading.Lock()


def giao_dien():
    try:
        d = json.loads(GIAO_DIEN.read_text(encoding="utf-8"))
        return {k: v for k, v in d.items() if isinstance(v, str)}
    except Exception:
        return {}


def set_giao_dien(key, value):
    with GD_LOCK:
        d = giao_dien()
        if value is None:
            d.pop(key, None)
        else:
            d[key] = value
        DATA.mkdir(parents=True, exist_ok=True)
        ghi_nguyen_tu(GIAO_DIEN, json.dumps(d, ensure_ascii=False).encode("utf-8"))


def page():
    html = (APP_DIR / "airlabel.html").read_text(encoding="utf-8")
    for cdn, local in CDN_TO_VENDOR.items():
        if (APP_DIR / local).is_file():
            html = html.replace(f'src="{cdn}"', f'src="{local}"')
    boot_data = json.dumps({"phien_ban": PHIEN_BAN, "giao_dien": giao_dien(), "chon_thu_muc": chon_thu_muc_co(), "khong_tu_tai_roi": bool(os.environ.get("AIRLABEL_KHONG_TU_TAI_ROI"))}, ensure_ascii=False).replace("<", "\\u003c")
    boot = f'<script>window.AIRLABEL_APP={boot_data};</script>'
    return ('<!doctype html><html lang="vi"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
            '<style>[hidden]{display:none!important}body{margin:0}</style>' + boot + '</head><body>' + html + '</body></html>').encode("utf-8")


# ============================== Kho dữ liệu trên ổ đĩa ==============================
def kho_path(store, key=None):
    if store not in ("blob", "lab"):
        return None
    d = KHO / store
    if key is None:
        return d
    if not KEY_RE.match(key):
        return None
    return d / (key + (".json" if store == "lab" else ".bin"))


# ============================== Cập nhật qua GitHub ==============================
def ver_tuple(v):
    return tuple(int(x) for x in re.findall(r"\d+", str(v))) or (0,)


def cap_nhat_vo(src):
    """Chép vỏ app mới (AirLabel.exe + thư viện WebView2) ra thư mục gốc. File đang chạy không ghi đè được nhưng
    đổi tên được: đổi file cũ sang .cu rồi chép file mới vào; AirLabel.exe xóa các file .cu ở lần mở sau."""
    if not src.is_dir():
        return
    for f in src.iterdir():
        if not f.is_file():
            continue
        t = ROOT / f.name
        try:
            if t.is_file() and t.read_bytes() == f.read_bytes():
                continue
            if t.exists():
                old = t.with_name(t.name + ".cu")
                try:
                    old.unlink(missing_ok=True)
                except OSError:
                    old = t.with_name(t.name + f".{int(time.time())}.cu")
                os.replace(t, old)
            shutil.copy2(f, t)
        except OSError as e:
            log("khong thay duoc", f.name, repr(e))


class Updater:
    def __init__(self):
        self.info = {"phien_ban": PHIEN_BAN, "moi": None, "loi": None, "dang_kiem": False, "dang_tai": False, "phan_tram": 0, "xong": None}
        try:
            self.cfg = json.loads((APP_DIR / "cau_hinh_capnhat.json").read_text(encoding="utf-8"))
        except Exception:
            self.cfg = {}

    def _open(self, path, raw=True, timeout=10):
        """Mở một file trong kho phát hành. Kho công khai nên đọc thẳng raw.githubusercontent.com, KHÔNG cần mã đăng nhập
        (bản đóng gói không còn nhúng mã nào: mã nằm trong kho công khai sẽ bị GitHub tự thu hồi). Nếu cấu hình có "token"
        (kho riêng) thì thử kèm mã trước, bị từ chối thì thử lại không mã."""
        local = os.environ.get("AIRLABEL_NGUON_CAPNHAT")           # chỉ dùng để thử: thư mục giả lập kho
        if local:
            return open(Path(local) / path, "rb")
        repo, token = self.cfg.get("repo"), self.cfg.get("token")
        if not repo:
            raise RuntimeError("bản này không có cấu hình cập nhật")
        url = f"https://raw.githubusercontent.com/{repo}/main/{path}"
        hd = {"User-Agent": "AirLabel-capnhat"}
        for kem in ([True, False] if token else [False]):
            try:
                return urllib.request.urlopen(urllib.request.Request(url, headers={**hd, **({"Authorization": f"Bearer {token}"} if kem else {})}), timeout=timeout)
            except urllib.error.HTTPError as e:
                if kem and e.code in (401, 403, 404): continue
                raise

    def _get(self, path, raw=True, timeout=10):
        """Đọc file phát hành của AirLabel DQNA (latest.json, gói cập nhật)."""
        local = os.environ.get("AIRLABEL_NGUON_CAPNHAT")
        if local:
            return (Path(local) / path).read_bytes()
        k = self.cfg["cap_nhat"]
        url = f"https://raw.githubusercontent.com/{k['repo']}/{k['nhanh']}/{path}"
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "AirLabelDQNA-capnhat"}), timeout=timeout) as r:
            return r.read()

    def check(self):
        # Chỉ bản công khai (có cấu hình "cap_nhat") mới hỏi bản mới. Bản dựng riêng trên máy không hỏi, để không bị bản công khai ghi đè.
        if not self.cfg.get("cap_nhat"):
            self.info.update(dang_kiem=False, loi=None, moi=None); return self.info
        self.info.update(dang_kiem=True, loi=None)
        try:
            latest = json.loads(self._get(LATEST, timeout=4).decode("utf-8-sig"))   # chịu được file có BOM
            moi = latest if ver_tuple(latest.get("phien_ban")) > ver_tuple(PHIEN_BAN) else None
            self.info["moi"] = moi
            log("kiem tra cap nhat:", "co ban " + moi["phien_ban"] if moi else "dang moi nhat")
        except Exception as e:                                        # mất mạng: dùng tiếp bản hiện tại, không báo lỗi to
            self.info["loi"] = f"Không kiểm tra được cập nhật ({type(e).__name__})"
            log("kiem tra cap nhat loi:", repr(e))
        finally:
            self.info["dang_kiem"] = False
        return self.info

    def install(self):
        moi = self.info.get("moi")
        if not moi or self.info["dang_tai"]:
            return
        self.info.update(dang_tai=True, phan_tram=5, loi=None)
        try:
            data = self._get(moi["tep"], timeout=600)
            self.info["phan_tram"] = 60
            if hashlib.sha256(data).hexdigest() != moi.get("sha256"):
                raise RuntimeError("mã băm không khớp, file tải về bị hỏng")
            ver = moi["phien_ban"]
            if not re.match(r"^[0-9][0-9.]*$", ver):
                raise RuntimeError("số phiên bản không hợp lệ")
            apps = ROOT / "app"; tmp = apps / f"_{ver}_dang_cai"; dst = apps / ver
            shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True)
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                for m in z.infolist():
                    t = (tmp / m.filename).resolve()
                    if m.filename.startswith(("/", "\\")) or ".." in Path(m.filename).parts or tmp.resolve() not in t.parents:
                        raise RuntimeError(f"đường dẫn lạ trong gói: {m.filename}")
                z.extractall(tmp)
            if not (tmp / "app_server.py").is_file() or not (tmp / "airlabel.html").is_file():
                raise RuntimeError("gói cập nhật thiếu file chính")
            self.info["phan_tram"] = 90
            shutil.rmtree(dst, ignore_errors=True); tmp.rename(dst)
            (apps / "hien_tai.txt").write_text(ver, encoding="utf-8")
            for kd in ("AirLabel.pyw", "chay_mac.py"):               # trình khởi động mới (dùng từ lần mở app sau): Windows AirLabel.pyw, macOS chay_mac.py
                if (dst / kd).is_file():
                    try:
                        shutil.copy2(dst / kd, ROOT / (kd + ".moi")); os.replace(ROOT / (kd + ".moi"), ROOT / kd)
                    except OSError as e:
                        log("khong thay duoc trinh khoi dong:", repr(e))
            cap_nhat_vo(dst / "vo")
            # giữ bản mới và bản ngay trước (để quay lại khi cần), xóa bản cũ hơn
            vers = sorted([p for p in apps.iterdir() if p.is_dir() and re.match(r"^[0-9][0-9.]*$", p.name)], key=lambda p: ver_tuple(p.name))
            for p in vers[:-2]:
                shutil.rmtree(p, ignore_errors=True)
            self.info.update(phan_tram=100, xong=ver)
            log("da cai ban", ver)
        except Exception as e:
            self.info["loi"] = f"Cập nhật không thành công: {e}"
            log("cai cap nhat loi:", repr(e))
        finally:
            self.info["dang_tai"] = False


UPD = Updater()


class AiModel:
    """Các model AI (file .onnx lớn) để ở ROOT\\ai\\, dùng chung mọi phiên bản: cập nhật app không phải tải lại.
    Mỗi model có một file mô tả app\\<ver>\\vendor\\ai\\<tên>.json: "file" (một file) hoặc "files" {vai_tro: {file, sha256, kich_thuoc}}.
    Mở app mà thiếu file nào thì tải nền từ GitHub (phat_hanh/ai/<file>), kiểm mã băm rồi mới đặt vào."""
    def __init__(self):
        self.info = {"trang_thai": "khong_co", "phan_tram": 0, "loi": None, "file": None}
        self.lock = threading.Lock()

    def metas(self):
        out = {}
        for f in sorted((APP_DIR / "vendor" / "ai").glob("*.json")):
            try:
                m = json.loads(f.read_text(encoding="utf-8-sig"))
            except Exception:
                continue
            if all(AI_FILE_RE.match(t.get("file", "")) for t in self.files(m)) and self.files(m):
                out[f.stem] = m
        return out

    @staticmethod
    def files(m):
        if isinstance(m.get("files"), dict):
            return list(m["files"].values())
        return [{"file": m.get("file", ""), "sha256": m.get("sha256"), "kich_thuoc": m.get("kich_thuoc")}] if m.get("file") else []

    def meta(self):
        """Model vẽ sẵn mặc định (có thể kèm nhiều model sanbay5*.json để chạy thử)."""
        seg = sorted(((k, m) for k, m in self.metas().items() if k.startswith("sanbay5")), key=lambda x: (not x[1].get("mac_dinh"), x[1].get("thu_tu", 99)))
        return seg[0][1] if seg else None

    def path(self, name):
        if not name or not AI_FILE_RE.match(name):
            return None
        for d in (AI_DIR, APP_DIR / "vendor" / "ai"):               # thư mục chung, hoặc đi kèm bản app (máy dev)
            if (d / name).is_file():
                return d / name
        return None

    def missing(self):
        need = []
        for m in self.metas().values():
            for t in self.files(m):
                f = self.path(t["file"])
                if not f or (t.get("kich_thuoc") and f.stat().st_size != t["kich_thuoc"]):
                    need.append(t)
        return need

    def ensure(self):
        if not self.lock.acquire(blocking=False):
            return
        try:
            if not self.metas():
                self.info.update(trang_thai="khong_co"); return
            need = self.missing()
            if not need:
                self.info.update(trang_thai="co", phan_tram=100, loi=None); return
            self.info.update(trang_thai="dang_tai", phan_tram=0, loi=None)
            AI_DIR.mkdir(parents=True, exist_ok=True)
            total = sum(t.get("kich_thuoc") or 0 for t in need); done = 0
            for t in need:
                self.info["file"] = t["file"]
                tmp = AI_DIR / (t["file"] + ".tai"); h = hashlib.sha256()
                with UPD._open("phat_hanh/ai/" + t["file"], timeout=60) as r, open(tmp, "wb") as f:
                    while True:
                        b = r.read(1 << 20)
                        if not b:
                            break
                        f.write(b); h.update(b); done += len(b)
                        if total:
                            self.info["phan_tram"] = min(99, int(done * 100 / total))
                if t.get("sha256") and h.hexdigest() != t["sha256"]:
                    tmp.unlink(missing_ok=True)
                    raise RuntimeError("mã băm không khớp, file tải về bị hỏng")
                os.replace(tmp, AI_DIR / t["file"])
                log("da tai model AI", t["file"])
            self.info.update(trang_thai="co", phan_tram=100)
        except Exception as e:
            self.info.update(trang_thai="loi", loi=f"Chưa tải được model AI ({type(e).__name__}). Cần Internet; bấm Thử lại hoặc mở lại app.")
            log("tai model AI loi:", repr(e))
        finally:
            self.lock.release()


AI = AiModel()


class GsdLon:
    """Mô hình ước lượng GSD (vendor\\gsd_lai.json): tải theo phần từ nhánh tải về của kho GitHub, ghép lại vào thư mục ai\\ dùng chung, kiểm mã băm."""
    def __init__(self):
        self.lock = threading.Lock()
        self.info = {"dang_tai": False, "phan_tram": 0, "loi": None}

    def meta(self):
        try:
            return json.loads((APP_DIR / "vendor" / "gsd_lai.json").read_text(encoding="utf-8-sig"))
        except Exception:
            return None

    def trang_thai(self):
        m = self.meta()
        if not m:
            return {"ho_tro": False}
        f = AI.path(m["file"])
        files_co = set()
        for d in (AI_DIR, APP_DIR / "vendor" / "ai"):
            if d.is_dir():
                for p in d.glob("*.onnx"):
                    if AI_FILE_RE.match(p.name):
                        files_co.add(p.name)
        return {"ho_tro": True, "co": bool(f and f.stat().st_size == m["kich_thuoc"]), "kich_thuoc": m["kich_thuoc"], "files_co": sorted(files_co), **self.info}

    def tai(self):
        if not self.lock.acquire(blocking=False):
            return
        tmp = None
        try:
            m = self.meta()
            if not m or not AI_FILE_RE.match(m["file"]):
                raise RuntimeError("thiếu file mô tả mô hình")
            self.info.update(dang_tai=True, phan_tram=0, loi=None)
            AI_DIR.mkdir(parents=True, exist_ok=True)
            tmp = AI_DIR / (m["file"] + ".tai"); h = hashlib.sha256(); xong = 0
            nguon = os.environ.get("AIRLABEL_GSD_NGUON")                # chỉ dùng để thử: thư mục giả lập kho
            with open(tmp, "wb") as f:
                for p in m["phan"]:
                    for lan in range(3):
                        try:
                            if nguon:
                                b = (Path(nguon) / p["ten"]).read_bytes()
                            else:
                                url = f"https://raw.githubusercontent.com/{m['repo']}/{m['nhanh']}/{p['ten']}"
                                khoi = []; da = 0
                                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "AirLabel-DQNA"}), timeout=60) as r:
                                    while True:
                                        c = r.read(1 << 20)
                                        if not c:
                                            break
                                        khoi.append(c); da += len(c)
                                        self.info["phan_tram"] = min(99, int((xong + da) * 100 / m["kich_thuoc"]))
                                b = b"".join(khoi)
                            if hashlib.sha256(b).hexdigest() != p["sha256"]:
                                raise RuntimeError("mã băm của một phần không khớp")
                            break
                        except Exception:
                            if lan == 2:
                                raise
                            time.sleep(3)
                    f.write(b); h.update(b); xong += len(b)
                    self.info["phan_tram"] = min(99, int(xong * 100 / m["kich_thuoc"]))
            if h.hexdigest() != m["sha256"]:
                raise RuntimeError("mã băm không khớp, file tải về bị hỏng")
            os.replace(tmp, AI_DIR / m["file"])
            self.info.update(phan_tram=100)
            log("da tai mo hinh GSD", m["file"])
        except Exception as e:
            self.info.update(loi=f"Chưa tải được mô hình ({type(e).__name__}). Kiểm tra Internet và dung lượng ổ đĩa rồi bấm Thử lại.")
            log("tai mo hinh GSD loi:", repr(e))
            try:
                tmp and tmp.unlink(missing_ok=True)
            except Exception:
                pass
        finally:
            self.info["dang_tai"] = False
            self.lock.release()


GSD = GsdLon()
EXIT_CODE = {"code": 0}


"""AeroField v3: model AI phân đoạn đường băng, đường lăn, đường giao thông, bãi đỗ máy bay và khoanh ranh giới sân bay.
Chạy bằng Python riêng (ONNX Runtime) trong tiến trình nền JSON-từng-dòng (src/infer_v3_offline.py --worker), không dùng PyTorch.
Thành phần (không nằm trong bộ cài, tải một lần từ Release "aerofield-v3" của kho khi người dùng bấm "Tải AeroField", khoảng 380 MB):
    <gốc>\\aerofield\\py\\                         Python 3.12 đóng gói sẵn kèm numpy, scipy, opencv, shapely, onnxruntime (khác nhau theo Windows / Mac Apple Silicon / Mac Intel)
    <gốc>\\aerofield\\AeroFieldNet_v3_Embed\\       mã suy luận (src\\) và models\\*.onnx
    <gốc>\\aerofield\\da_cai.json                  mã băm từng file đã cài (để không tải lại)
Biến môi trường chỉ để thử: AIRLABEL_AEROFIELD_DIR, AIRLABEL_AEROFIELD_PY (dùng gói/Python có sẵn thay vì thư mục trên)."""
import platform
import queue

AERO_TAG = "aerofield-v3"
AERO_ROOT = ROOT / "aerofield"
AERO_MB = 385                                             # dung lượng tải ước tính, chỉ để hiển thị trước khi biết danh sách file
AERO_PHIEN_GOI = 4                                        # phiên bản gói thành phần: 4 = Windows có onnxruntime-directml (GPU). Bản cài cũ hơn thì hiện nút Nâng cấp
AERO_GPU_TEN = {"DmlExecutionProvider": "GPU (DirectML)", "CUDAExecutionProvider": "GPU (CUDA)", "CoreMLExecutionProvider": "GPU (Apple)", "CPUExecutionProvider": "CPU"}


def aero_nen_tang():
    m = platform.machine().lower()
    if sys.platform == "win32":
        return "win_x64" if m in ("amd64", "x86_64") else None
    if sys.platform == "darwin":
        return "mac_arm64" if m in ("arm64", "aarch64") else ("mac_x64" if m in ("x86_64", "amd64") else None)
    return None


def aero_dir():
    cands = ([Path(os.environ["AIRLABEL_AEROFIELD_DIR"])] if os.environ.get("AIRLABEL_AEROFIELD_DIR") else []) + [AERO_ROOT / "AeroFieldNet_v3_Embed", AERO_ROOT]
    for d in cands:
        if (d / "src" / "infer_v3_offline.py").is_file() and (d / "models" / "stage2_16g_fp16.onnx").is_file():
            return d
    return None


def aero_py(d):
    cands = ([Path(os.environ["AIRLABEL_AEROFIELD_PY"])] if os.environ.get("AIRLABEL_AEROFIELD_PY") else []) + [
        d.parent / "py" / "python.exe", d.parent / "py" / "bin" / "python3", d.parent / "py" / "Scripts" / "python.exe", d / ".venv" / "Scripts" / "python.exe", d / ".venv" / "bin" / "python"]
    return next((str(c) for c in cands if c.is_file()), None)


def _giai_nen_tar(tep, dich):
    import tarfile
    with tarfile.open(tep, "r:gz") as t:
        try:
            t.extractall(dich, filter="data")                 # Python 3.12+: chặn đường dẫn thoát ra ngoài, liên kết nguy hiểm
        except TypeError:
            for mm in t.getmembers():                          # Python cũ không có filter: tự kiểm đường dẫn
                tg = (Path(dich) / mm.name).resolve()
                if mm.name.startswith(("/", "\\")) or ".." in Path(mm.name).parts or Path(dich).resolve() not in (tg, *tg.parents):
                    raise RuntimeError(f"Đường dẫn không hợp lệ trong gói: {mm.name}")
            t.extractall(dich)


class Aero:
    def __init__(self):
        self.proc = None; self.q = None; self.lock = threading.Lock(); self.bo_xu_ly = None; self.lan_cuoi = 0.0
        self.tien = {"dang": False, "pct": 0, "msg": "", "id": None}
        self.tai_lock = threading.Lock()
        self.tai_info = {"trang_thai": "chua_tai", "phan_tram": 0, "msg": "", "loi": None}
        self.co_mac_da_lay = False
        self.gpu_hong = False; self.ep_cpu_hien_tai = None     # gpu_hong: GPU đã lỗi trong lần mở app này nên chạy CPU cho tới khi mở lại

    # ---------- trạng thái và tải về ----------
    def da_cai(self):
        try:
            return json.loads((AERO_ROOT / "da_cai.json").read_text(encoding="utf-8"))
        except Exception:
            return {}

    def mac_gpu_da_kiem(self):
        """Mac: file mac_gpu.json trên Release (do quy trình aerofield-macgpu.yml ghi sau khi so kết quả GPU với CPU trên máy Mac thật) cho biết GPU của dòng máy này đã khớp CPU chưa."""
        return bool((self.da_cai().get("_mac_gpu") or {}).get(aero_nen_tang() or "", {}).get("ok"))

    def _lay_co_mac_gpu(self):
        try:
            base, _ = self._manifest()
            with urllib.request.urlopen(urllib.request.Request(base + "mac_gpu.json", headers={"User-Agent": "AirLabel-aerofield"}), timeout=20) as r:
                kq = json.loads(r.read().decode("utf-8"))
            da = self.da_cai(); da["_mac_gpu"] = kq
            AERO_ROOT.mkdir(parents=True, exist_ok=True); (AERO_ROOT / "da_cai.json").write_text(json.dumps(da, indent=1), encoding="utf-8")
        except Exception:
            pass                                               # không có mạng / chưa có file: giữ giá trị cũ (mặc định Mac chạy CPU)

    def dung_gpu(self):
        if self.gpu_hong:
            return False
        s = settings().get("aero_gpu")                         # None = người dùng chưa chọn
        if s is None:
            return True if sys.platform == "win32" else self.mac_gpu_da_kiem()      # Windows: mặc định bật; Mac: chỉ bật khi đã kiểm khớp CPU
        return bool(s)

    def info(self):
        d = aero_dir(); py = aero_py(d) if d else None
        co = bool(d and py)
        nt = aero_nen_tang()
        dev = bool(os.environ.get("AIRLABEL_AEROFIELD_DIR"))
        if co:
            tt = "co"
        elif not nt and not dev:
            tt = "khong_ho_tro"
        else:
            tt = self.tai_info["trang_thai"] if self.tai_info["trang_thai"] in ("dang_tai", "loi") else "chua_tai"
        if co and nt and nt.startswith("mac") and not self.co_mac_da_lay:                 # lấy kết quả kiểm GPU Mac một lần mỗi lần mở app (chạy nền)
            self.co_mac_da_lay = True; threading.Thread(target=self._lay_co_mac_gpu, daemon=True).start()
        nang_cap = bool(co and not dev and nt and nt.startswith("win") and int(self.da_cai().get("_phien_goi", 0)) < AERO_PHIEN_GOI and self.tai_info["trang_thai"] != "dang_tai")
        return {"co": co, "trang_thai": tt, "phan_tram": self.tai_info["phan_tram"], "msg": self.tai_info["msg"], "loi": self.tai_info["loi"] if tt == "loi" else None,
                "dung_luong_mb": AERO_MB, "nen_tang": nt, "bo_xu_ly": AERO_GPU_TEN.get(self.bo_xu_ly, self.bo_xu_ly), "gpu_bat": self.dung_gpu(), "gpu_ho_tro": bool(nt),
                "gpu_mac_chua_kiem": bool(nt and nt.startswith("mac") and not self.mac_gpu_da_kiem()), "gpu_hong": self.gpu_hong, "nang_cap": nang_cap, "tien_do": dict(self.tien)}

    def _manifest(self):
        base = os.environ.get("AIRLABEL_AEROFIELD_NGUON")
        if not base:
            repo = UPD.cfg.get("repo")
            if not repo:
                raise RuntimeError("bản này không có cấu hình kho phát hành")
            base = f"https://github.com/{repo}/releases/download/{AERO_TAG}/"
        if not base.endswith("/"):
            base += "/"
        with urllib.request.urlopen(urllib.request.Request(base + "aerofield.json", headers={"User-Agent": "AirLabel-aerofield"}), timeout=30) as r:
            return base, json.loads(r.read().decode("utf-8"))

    def tai(self):
        """Tải và cài các thành phần còn thiếu hoặc khác mã băm. Chạy nền; tiến độ ở info()."""
        if not self.tai_lock.acquire(blocking=False):
            return
        tmp = AERO_ROOT / "_tai"
        try:
            if self.lock.locked():
                raise RuntimeError("AeroField đang chạy một ảnh, đợi xong rồi nâng cấp")
            nt = aero_nen_tang()
            if not nt:
                raise RuntimeError("Máy này chưa được hỗ trợ (cần Windows 64 bit, hoặc Mac Apple Silicon / Intel)")
            self.tai_info.update(trang_thai="dang_tai", phan_tram=0, msg="Đang lấy danh sách file", loi=None)
            base, m = self._manifest()
            if nt not in m.get("python", {}):
                raise RuntimeError(f"Chưa có gói Python cho {nt}")
            gom = [("ma_nguon", m["ma_nguon"])] + [("model", t) for t in m["model"]] + [("python", m["python"][nt])]
            AERO_ROOT.mkdir(parents=True, exist_ok=True)
            fda = AERO_ROOT / "da_cai.json"
            try:
                da = json.loads(fda.read_text(encoding="utf-8"))
            except Exception:
                da = {}
            ed0 = AERO_ROOT / "AeroFieldNet_v3_Embed"
            for v, t in gom:                                   # model đã có sẵn đúng mã băm (cài tay hoặc bản cũ): ghi nhận, không tải lại
                f = ed0 / "models" / t["file"]
                if v == "model" and da.get(t["file"]) != t["sha256"] and f.is_file() and f.stat().st_size == t.get("kich_thuoc"):
                    hh = hashlib.sha256()
                    with open(f, "rb") as fh:
                        for b in iter(lambda: fh.read(1 << 20), b""):
                            hh.update(b)
                    if hh.hexdigest() == t["sha256"]:
                        da[t["file"]] = t["sha256"]
            can = [(v, t) for v, t in gom if da.get(t["file"]) != t["sha256"]
                   or (v == "python" and not (aero_py(ed0))) or (v == "model" and not (ed0 / "models" / t["file"]).is_file())]
            if not can:
                da["_phien_goi"] = int(m.get("phien_ban") or 0); fda.write_text(json.dumps(da, indent=1), encoding="utf-8")
                self.tai_info.update(trang_thai="co", phan_tram=100, msg=""); return
            tong = sum(t.get("kich_thuoc") or 0 for _, t in can)
            if shutil.disk_usage(AERO_ROOT).free < tong * 3 + (200 << 20):
                raise RuntimeError(f"Ổ đĩa không đủ chỗ trống (cần khoảng {int(tong * 3 / 1e6) + 200} MB)")
            shutil.rmtree(tmp, ignore_errors=True); tmp.mkdir(parents=True)
            xong = 0
            for vai, t in can:
                ten = t["file"]; dst = tmp / (ten + ".tai"); h = hashlib.sha256()
                self.tai_info.update(msg=f"Đang tải {ten}")
                with urllib.request.urlopen(urllib.request.Request(base + ten, headers={"User-Agent": "AirLabel-aerofield"}), timeout=60) as r, open(dst, "wb") as f:
                    while True:
                        b = r.read(1 << 20)
                        if not b:
                            break
                        f.write(b); h.update(b); xong += len(b)
                        if tong:
                            self.tai_info["phan_tram"] = min(97, int(xong * 97 / tong))
                if h.hexdigest() != t["sha256"]:
                    raise RuntimeError(f"Mã băm của {ten} không khớp, file tải về bị hỏng. Bấm Thử lại.")
                self.tai_info.update(msg=f"Đang cài {ten}")
                ed = AERO_ROOT / "AeroFieldNet_v3_Embed"
                if vai == "ma_nguon":
                    shutil.rmtree(ed / "src", ignore_errors=True); ed.mkdir(parents=True, exist_ok=True); _giai_nen_tar(dst, ed)
                elif vai == "model":
                    (ed / "models").mkdir(parents=True, exist_ok=True); os.replace(dst, ed / "models" / ten)
                else:
                    moi = AERO_ROOT / "_py_moi"; shutil.rmtree(moi, ignore_errors=True); moi.mkdir(parents=True); _giai_nen_tar(dst, moi)
                    self.dung(); shutil.rmtree(AERO_ROOT / "py", ignore_errors=True); os.replace(moi, AERO_ROOT / "py")
                    if sys.platform != "win32":
                        for p in ((AERO_ROOT / "py" / "bin").glob("python*") if (AERO_ROOT / "py" / "bin").is_dir() else []):
                            try: os.chmod(p, 0o755)
                            except Exception: pass
                dst.unlink(missing_ok=True)
                da[ten] = t["sha256"]; fda.write_text(json.dumps(da, indent=1), encoding="utf-8")
                log("da cai AeroField", ten)
            if not (aero_dir() and aero_py(aero_dir())):
                raise RuntimeError("Cài xong nhưng chưa thấy đủ file (xem DuLieu\\nhat_ky.txt)")
            da["_phien_goi"] = int(m.get("phien_ban") or 0); fda.write_text(json.dumps(da, indent=1), encoding="utf-8")
            self.gpu_hong = False
            self.tai_info.update(trang_thai="co", phan_tram=100, msg="")
        except Exception as e:
            msg = str(e) if isinstance(e, RuntimeError) else f"{type(e).__name__}: {e}"
            self.tai_info.update(trang_thai="loi", loi=f"Chưa tải được AeroField: {msg}. Cần Internet; bấm Thử lại.")
            log("tai AeroField loi:", repr(e))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
            self.tai_lock.release()

    # ---------- tiến trình nền ----------
    def dung(self):
        p, self.proc = self.proc, None
        if p and p.poll() is None:
            try:
                p.stdin.write(json.dumps({"cmd": "quit"}) + "\n"); p.stdin.flush(); p.wait(timeout=5)
            except Exception:
                try: p.kill()
                except Exception: pass

    def giet(self):
        """Tắt ngay tiến trình nền AeroField (không đợi nó thoát êm): dùng khi tắt app."""
        p, self.proc = self.proc, None
        if p and p.poll() is None:
            giet_cay(p)

    def _tat_ruoi(self):
        """Sau 10 phút không dùng thì tắt tiến trình nền để nhả khoảng 1 GB bộ nhớ (lần chạy sau nạp lại mất vài giây)."""
        if self.proc and not self.lock.locked() and time.time() - self.lan_cuoi >= 590:
            self.dung(); log("tat tien trinh AeroField do khong dung")

    def _doc(self, proc, q):
        for line in proc.stdout:
            try:
                q.put(json.loads(line))
            except Exception:
                pass
        q.put({"type": "het"})

    def _khoi_dong(self, d, py):
        if self.proc and self.proc.poll() is None:
            if self.ep_cpu_hien_tai == (not self.dung_gpu()):
                return
            self.dung()                                         # người dùng vừa đổi GPU <-> CPU: khởi động lại tiến trình nền
        DATA.mkdir(parents=True, exist_ok=True)
        env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONPATH": str(d), "PYTHONUNBUFFERED": "1"}
        for k in ("PYTHONHOME", "PYTHONSTARTUP"):
            env.pop(k, None)
        gpu = self.dung_gpu()
        if gpu:
            env.pop("AIRLABEL_AERO_CPU", None)
        else:
            env["AIRLABEL_AERO_CPU"] = "1"
        env["AIRLABEL_AERO_CACHE"] = str(DATA / "aerofield_cache")                 # nơi CoreML (Mac) lưu bản model đã biên dịch
        cf = (self.da_cai().get("_mac_gpu") or {}).get(aero_nen_tang() or "", {})
        if cf.get("dinh_dang"):
            env["AIRLABEL_AERO_COREML"] = f"{cf['dinh_dang']},{cf.get('don_vi') or 'CPUAndGPU'}"     # cấu hình CoreML đã kiểm khớp CPU
        self.ep_cpu_hien_tai = not gpu
        kw = {"creationflags": 0x08000000} if sys.platform == "win32" else {}
        lanh = APP_DIR / "aero_lanh.py"                         # trình khởi động: chọn card GPU hiệu năng cao, GPU lỗi thì tự chạy CPU
        cmd = [py, "-u", str(lanh), str(d)] if lanh.is_file() else [py, "-u", str(d / "src" / "infer_v3_offline.py")]
        self.proc = subprocess.Popen(cmd + ["--worker", "--bundle-dir", str(d / "models"), "--r6-refine"], cwd=str(d), env=env,
                                     stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=open(DATA / "aerofield_log.txt", "ab"), text=True, encoding="utf-8", bufsize=1, **kw)
        self.q = queue.Queue(); threading.Thread(target=self._doc, args=(self.proc, self.q), daemon=True).start()
        t0 = time.time()
        while time.time() - t0 < 180:
            try:
                m = self.q.get(timeout=1)
            except queue.Empty:
                continue
            if m.get("type") == "ready":
                self.bo_xu_ly = m.get("provider"); return
            if m.get("type") == "het":
                break
        self.proc = None
        raise RuntimeError("Không khởi động được AeroField (xem DuLieu\\aerofield_log.txt)")

    def chay(self, tif, ten):
        """Chạy một ảnh. Trả về {report, geojson_pixel, bo_xu_ly}. Mỗi lần một ảnh (ảnh thứ hai phải đợi): ném RuntimeError('ban') nếu đang bận."""
        d = aero_dir(); py = aero_py(d) if d else None
        if not (d and py):
            raise RuntimeError("Chưa có AeroField: bấm Tải AeroField ở tab Model")
        if not self.lock.acquire(blocking=False):
            raise RuntimeError("ban")
        tmp = DATA / "aerofield_tmp" / hashlib.sha256(os.urandom(8)).hexdigest()[:12]
        try:
            self.tien.update(dang=True, pct=0.0, msg="Đang nạp model AeroField", id=ten)
            tmp.mkdir(parents=True); (tmp / "anh.tif").write_bytes(tif)
            try:
                kq = self._chay_mot(d, py, tmp)
            except RuntimeError as e:
                if self.ep_cpu_hien_tai is False:                       # chạy GPU mà lỗi (kể cả tiến trình GPU không khởi động nổi): chạy lại bằng CPU
                    # GPU lỗi giữa chừng (hết bộ nhớ video, driver...): chạy lại ảnh này bằng CPU, các lần sau cũng CPU cho tới khi mở lại app hoặc bật lại GPU
                    log("AeroField GPU loi, chay lai bang CPU:", str(e)[:200])
                    self.gpu_hong = True; self.dung()
                    self.tien.update(pct=0.0, msg="GPU lỗi, chạy lại bằng CPU")
                    kq = self._chay_mot(d, py, tmp)
                    kq["ghi_chu"] = "GPU gặp lỗi nên đã chạy bằng CPU"
                else:
                    raise
            return kq
        finally:
            self.tien.update(dang=False)
            self.lan_cuoi = time.time()
            tm = threading.Timer(600, self._tat_ruoi); tm.daemon = True; tm.start()      # luồng nền: không giữ app lại khi thoát
            shutil.rmtree(tmp, ignore_errors=True)
            self.lock.release()


    def _chay_mot(self, d, py, tmp):
        self._khoi_dong(d, py)
        shutil.rmtree(tmp / "ra", ignore_errors=True); (tmp / "ra").mkdir()
        jid = hashlib.sha256(os.urandom(8)).hexdigest()[:8]
        self.proc.stdin.write(json.dumps({"id": jid, "image": str(tmp / "anh.tif"), "out_dir": str(tmp / "ra")}) + "\n"); self.proc.stdin.flush()
        t0 = time.time()
        while time.time() - t0 < 3600:
            try:
                m = self.q.get(timeout=2)
            except queue.Empty:
                if self.proc.poll() is not None:
                    raise RuntimeError("AeroField đã dừng giữa chừng (xem DuLieu\\aerofield_log.txt)")
                continue
            t = m.get("type")
            if t == "progress" and m.get("id") == jid:
                self.tien.update(pct=float(m.get("pct", 0)), msg=str(m.get("message", "")))
            elif t == "error" and m.get("id") == jid:
                raise RuntimeError("AeroField lỗi: " + str(m.get("error")))
            elif t == "het":
                raise RuntimeError("AeroField đã dừng giữa chừng (xem DuLieu\\aerofield_log.txt)")
            elif t == "result" and m.get("id") == jid:
                return {"report": m.get("report"), "geojson_pixel": m.get("geojson_pixel"), "bo_xu_ly": AERO_GPU_TEN.get(self.bo_xu_ly, self.bo_xu_ly)}
        raise RuntimeError("AeroField chạy quá 60 phút")


AERO = Aero()


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".wasm": "application/wasm", ".js": "text/javascript", ".mjs": "text/javascript"}

    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(APP_DIR), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        # Cách ly trang (crossOriginIsolated) để onnxruntime-web chạy AI bằng nhiều luồng CPU (cần SharedArrayBuffer).
        # credentialless: ảnh nền bản đồ, font từ máy chủ khác vẫn tải được (gửi không kèm cookie).
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        super().end_headers()

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code); self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store"); self.end_headers()
        self.wfile.write(body)

    def read_body(self, limit):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if 0 < n <= limit else None

    def guard(self):
        # chỉ nhận yêu cầu từ chính trang app (chặn trang web khác gửi lệnh vào máy chủ cục bộ)
        if self.headers.get("X-Ban-Gan-Nhan") != "1":
            self.send_json(403, {"loi": "Thiếu header X-Ban-Gan-Nhan"}); return False
        return True

    def do_HEAD(self):
        u = urlparse(self.path); p = unquote(u.path)
        m = re.match(r"^/vendor/ai/([^/]+\.onnx)$", p)
        if m:
            f = AI.path(m.group(1))
            if not f:
                self.send_response(404); self.send_header("Content-Length", "0"); self.end_headers(); return
            self.send_response(200); self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(f.stat().st_size)); self.send_header("Cache-Control", "no-store"); self.end_headers(); return
        if p.startswith(("/vendor/", "/mau/")):
            return super().do_HEAD()
        self.send_error(404)

    def do_GET(self):
        u = urlparse(self.path); p = unquote(u.path)
        if p in ("/", "/index.html"):
            body = page()
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store"); self.end_headers()
            self.wfile.write(body); return
        if p == "/api/al/info":
            return self.send_json(200, {"airlabel": True, "app": True, "local": True, "phien_ban": PHIEN_BAN, "models": [],
                                        "sam_ok": False, "train_ok": False, "bases": [], "thu_muc_xuat": str(XUAT), "thu_muc_du_lieu": str(DATA)})
        if p == "/api/app/capnhat":
            return self.send_json(200, {**UPD.info, "bo_qua": settings().get("bo_qua", [])})
        m = re.match(r"^/api/app/kho/(blob|lab)(?:/([^/]+))?$", p)
        if m:
            store, key = m.group(1), m.group(2)
            if key is None:
                d = kho_path(store)
                keys = sorted(f.stem for f in d.glob("*.json" if store == "lab" else "*.bin")) if d.is_dir() else []
                return self.send_json(200, keys)
            f = kho_path(store, key)
            if not f or not f.is_file():
                return self.send_json(404, {"loi": "không có"})
            data = f.read_bytes()
            ctype = "application/json; charset=utf-8" if store == "lab" else ((f.with_suffix(".type").read_text() if f.with_suffix(".type").is_file() else "") or "application/octet-stream")
            self.send_response(200); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store"); self.end_headers(); self.wfile.write(data); return
        if p in ("/api/app/thu_muc/ls", "/api/app/thu_muc/doc"):
            return self.thu_muc_doc(p, parse_qs(u.query))
        if p == "/api/app/ai":
            return self.send_json(200, {**AI.info, "meta": AI.meta(), "metas": AI.metas()})
        if "aerofield" in p:                                         # AirLabel DQNA: đã gỡ AeroField
            return self.send_json(404, {"loi": "AirLabel DQNA không có AeroField"})
        if p == "/api/dqna/csv/thu_muc":
            return self.send_json(200, {"duong": str(csv_thu_muc()), "chon": sys.platform in ("win32", "darwin")})
        if p == "/api/dqna/gsd":
            return self.send_json(200, GSD.trang_thai())
        if p == "/api/app/roi":
            sys.path.insert(0, str(APP_DIR)) if str(APP_DIR) not in sys.path else None
            import roi_model
            return self.send_json(200, roi_model.info(globals()))
        m = re.match(r"^/vendor/ai/([^/]+\.onnx)$", p)
        if m:
            f = AI.path(m.group(1))
            if not f:
                return self.send_json(404, {"loi": "chưa có model"})
            size = f.stat().st_size
            self.send_response(200); self.send_header("Content-Type", "application/octet-stream"); self.send_header("Content-Length", str(size))
            self.send_header("Cache-Control", "no-store"); self.end_headers()
            with open(f, "rb") as fh:
                shutil.copyfileobj(fh, self.wfile, 1 << 20)
            return None
        if p.startswith(("/vendor/", "/mau/")):
            return super().do_GET()
        self.send_error(404)

    def thu_muc_doc(self, p, q):
        if not self.guard():
            return None
        _, t = thu_muc_duong(q.get("token", [""])[0], q.get("duong", [""])[0])
        if t is None:
            return self.send_json(404, {"loi": "thư mục không hợp lệ"})
        if p.endswith("/ls"):
            if not t.is_dir():
                return self.send_json(404, {"loi": "không có"})
            ds = []
            for f in sorted(t.iterdir(), key=lambda x: x.name):
                if not f.name.startswith("."):
                    ds.append({"name": f.name, "kind": "directory" if f.is_dir() else "file"})
            return self.send_json(200, ds)
        if not t.is_file():
            return self.send_json(404, {"loi": "không có"})
        self.send_response(200); self.send_header("Content-Type", "application/octet-stream"); self.send_header("Content-Length", str(t.stat().st_size))
        self.send_header("Cache-Control", "no-store"); self.end_headers()
        with open(t, "rb") as fh:
            shutil.copyfileobj(fh, self.wfile, 1 << 20)
        return None

    def thu_muc_ghi(self, p, q):
        token, duong = q.get("token", [""])[0], q.get("duong", [""])[0]
        goc, t = thu_muc_duong(token, duong)
        if t is None or t == goc.resolve() or t == goc:
            return self.send_json(400, {"loi": "đường dẫn không hợp lệ"})
        if p.endswith("/tao"):
            t.mkdir(parents=True, exist_ok=True)
            return self.send_json(200, {"ok": True})
        n = int(self.headers.get("Content-Length") or 0)
        t.parent.mkdir(parents=True, exist_ok=True)
        tmp = t.with_name(t.name + ".dang_ghi")
        with open(tmp, "wb") as f:
            while n > 0:
                b = self.rfile.read(min(n, 1 << 20))
                if not b:
                    break
                f.write(b); n -= len(b)
        if n > 0:
            tmp.unlink(missing_ok=True)
            return self.send_json(400, {"loi": "gói gửi thiếu dữ liệu"})
        os.replace(tmp, t)
        return self.send_json(200, {"ok": True})

    def giao_dien_req(self, p, put):
        key = p[len("/api/app/giao_dien/"):]
        if not GD_KEY_RE.match(key):
            return self.send_json(400, {"loi": "khóa không hợp lệ"})
        if not self.guard():
            return None
        if put:
            data = self.read_body(8 * 1024 * 1024)
            if data is None:
                return self.send_json(413, {"loi": "rỗng hoặc quá lớn"})
            set_giao_dien(key, data.decode("utf-8"))
        else:
            set_giao_dien(key, None)
        return self.send_json(200, {"ok": True})

    def do_PUT(self):
        p = unquote(urlparse(self.path).path)
        if p.startswith("/api/app/giao_dien/"):
            return self.giao_dien_req(p, True)
        m = re.match(r"^/api/app/kho/(blob|lab)/([^/]+)$", p)
        if not m or not self.guard():
            return None if m else self.send_error(404)
        f = kho_path(m.group(1), m.group(2))
        if not f:
            return self.send_json(400, {"loi": "khóa không hợp lệ"})
        data = self.read_body(2 * 1024 * 1024 * 1024)
        if data is None:
            return self.send_json(413, {"loi": "rỗng hoặc quá lớn"})
        f.parent.mkdir(parents=True, exist_ok=True)
        ghi_nguyen_tu(f, data)
        if m.group(1) == "blob":
            f.with_suffix(".type").write_text(self.headers.get("Content-Type") or "", encoding="utf-8")
        return self.send_json(200, {"ok": True})

    def do_DELETE(self):
        p = unquote(urlparse(self.path).path)
        if p.startswith("/api/app/giao_dien/"):
            return self.giao_dien_req(p, False)
        m = re.match(r"^/api/app/kho/(blob|lab)(?:/([^/]+))?$", p)
        if not m or not self.guard():
            return None if m else self.send_error(404)
        store, key = m.group(1), m.group(2)
        if key is None:
            d = kho_path(store)
            if d.is_dir():
                for f in d.iterdir():
                    f.unlink(missing_ok=True)
        else:
            f = kho_path(store, key)
            if f:
                f.unlink(missing_ok=True); f.with_suffix(".type").unlink(missing_ok=True)
        return self.send_json(200, {"ok": True})

    def do_POST(self):
        u = urlparse(self.path); p = unquote(u.path); q = parse_qs(u.query)
        if not self.guard():
            return
        if p == "/api/dqna/csv":                                     # ghi đè đúng một file CSV; ghi ra file tạm rồi đổi tên để không bao giờ dở dang
            data = self.read_body(64 * 1024 * 1024)
            if not data:
                return self.send_json(413, {"loi": "Nội dung CSV rỗng hoặc quá lớn"})
            tep = csv_thu_muc() / "dqna_anh.csv"
            tam = tep.with_suffix(".csv.tmp")
            try:
                with CSV_KHOA:
                    tep.parent.mkdir(parents=True, exist_ok=True)
                    tam.write_bytes(data)
                    os.replace(tam, tep)
            except PermissionError:
                return self.send_json(423, {"loi": f"{tep.name} đang mở ở chương trình khác (vd Excel). Đóng file đó, app sẽ tự ghi lại."})
            except OSError as e:
                return self.send_json(500, {"loi": str(e)})
            return self.send_json(200, {"duong": str(tep)})
        if p == "/api/dqna/thu_muc_anh":
            try:
                d = json.loads(self.read_body(64 * 1024 * 1024) or b"")
                with CSV_KHOA:
                    bo_qua = dong_bo_thu_muc(d.get("hang") or [], d.get("xoa") or [])
            except PermissionError:
                return self.send_json(423, {"loi": "Có file trong thư mục dữ liệu đang mở ở chương trình khác. Đóng file đó, app sẽ tự ghi lại."})
            except (OSError, ValueError, AttributeError, TypeError) as e:
                return self.send_json(500, {"loi": str(e)})
            return self.send_json(200, {"bo_qua": bo_qua})
        if p in ("/api/dqna/csv/thu_muc", "/api/dqna/csv/chon"):
            try:
                duong = json.loads(self.read_body(8192) or b"{}").get("duong", "")
                if p.endswith("chon"):
                    return self.send_json(200, {"duong": chon_thu_muc(duong or csv_thu_muc())})
                return self.send_json(200, {"duong": str(dat_csv_thu_muc(duong))})
            except (OSError, ValueError, AttributeError, subprocess.SubprocessError) as e:
                return self.send_json(400, {"loi": str(e)})
        if p == "/api/dqna/csv/mo":
            self.read_body(1024)
            thu_muc = csv_thu_muc()
            thu_muc.mkdir(parents=True, exist_ok=True)
            if sys.platform == "win32":
                subprocess.Popen(["explorer.exe", str(thu_muc)])
            else:
                subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(thu_muc)])
            return self.send_json(200, {"ok": True})
        if p == "/api/dqna/gsd/tai":
            self.read_body(1024)
            threading.Thread(target=GSD.tai, daemon=True).start()
            return self.send_json(200, {"ok": True})
        if p == "/api/al/huy_viec":                                  # trang sắp đóng hoặc tải lại: dừng việc nền (model ROI, AeroField), không để chạy ngầm
            self.read_body(1024 * 1024)
            return self.send_json(200, {"da_dung": giet_viec_nen()})
        if p == "/api/al/luu":
            name = os.path.basename(q.get("ten", [""])[0])
            if not re.match(r"^[A-Za-z0-9_\-]+\.zip$", name):
                return self.send_json(400, {"loi": "Tên gói không hợp lệ"})
            data = self.read_body(1536 * 1024 * 1024)
            if not data:
                return self.send_json(413, {"loi": "Gói rỗng hoặc quá 1,5 GB"})
            dest, k = XUAT / name[:-4], 2
            while dest.exists():
                dest = XUAT / f"{name[:-4]}_{k}"; k += 1
            try:
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    base = dest.resolve()
                    for mm in z.infolist():
                        t = (dest / mm.filename).resolve()
                        if mm.filename.startswith(("/", "\\")) or ".." in Path(mm.filename).parts or (base not in t.parents and t != base):
                            return self.send_json(400, {"loi": f"Đường dẫn không hợp lệ trong gói: {mm.filename}"})
                    dest.mkdir(parents=True)
                    z.extractall(dest)
            except zipfile.BadZipFile:
                return self.send_json(400, {"loi": "File không phải zip"})
            return self.send_json(200, {"thu_muc": str(dest)})
        if p == "/api/app/mo_thu_muc":
            target = Path(q.get("duong", [str(XUAT)])[0]).resolve()
            if not (target == XUAT.resolve() or XUAT.resolve() in target.parents or target == DATA.resolve()):
                return self.send_json(400, {"loi": "Chỉ mở được thư mục xuất hoặc dữ liệu của AirLabel"})
            target.mkdir(parents=True, exist_ok=True)
            if sys.platform == "win32":
                subprocess.Popen(["explorer.exe", str(target)])
            else:
                subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(target)])
            return self.send_json(200, {"ok": True})
        if p == "/api/app/thu_muc/chon":
            d = CHON_THU_MUC_THU or (CHON_THU_MUC["cb"]() if CHON_THU_MUC["cb"] else None)
            if not d:
                return self.send_json(200, {"huy": True})
            gp = Path(d); token = hashlib.sha256(os.urandom(16)).hexdigest()[:24]; THU_MUC[token] = gp
            return self.send_json(200, {"token": token, "ten": gp.name})
        if p in ("/api/app/thu_muc/ghi", "/api/app/thu_muc/tao"):
            return self.thu_muc_ghi(p, q)
        if p == "/api/app/ai/tai":
            threading.Thread(target=AI.ensure, daemon=True).start()
            return self.send_json(200, {"ok": True})
        if "aerofield" in p:                                         # AirLabel DQNA: đã gỡ AeroField
            return self.send_json(404, {"loi": "AirLabel DQNA không có AeroField"})
        if p == "/api/app/aerofield/tai":
            threading.Thread(target=AERO.tai, daemon=True).start()
            return self.send_json(200, {"ok": True})
        if p == "/api/app/aerofield/gpu":
            bat = q.get("bat", ["1"])[0] == "1"
            s = settings(); s["aero_gpu"] = bat; save_settings(s); AERO.gpu_hong = False
            return self.send_json(200, AERO.info())
        if p == "/api/al/aerofield":
            data = self.read_body(1024 * 1024 * 1024)
            if not data:
                return self.send_json(413, {"loi": "Ảnh rỗng hoặc quá 1 GB"})
            try:
                return self.send_json(200, AERO.chay(data, os.path.basename(q.get("id", [""])[0])[:80]))
            except RuntimeError as e:
                return self.send_json(409 if str(e) == "ban" else 500, {"loi": "AeroField đang chạy ảnh khác, đợi xong rồi bấm lại" if str(e) == "ban" else str(e)})
            except Exception as e:
                return self.send_json(500, {"loi": f"{type(e).__name__}: {e}"})
        if p in ("/api/al/roi", "/api/app/roi/tai"):
            sys.path.insert(0, str(APP_DIR)) if str(APP_DIR) not in sys.path else None          # app chạy với -I: tự thêm thư mục app
            import roi_model
            if p == "/api/app/roi/tai":
                threading.Thread(target=roi_model.tai, args=(globals(),), daemon=True).start()
                return self.send_json(200, {"ok": True})
            return roi_model.xu_ly(self, q, globals())
        if p == "/api/app/capnhat/kiem_tra":
            return self.send_json(200, {**UPD.check(), "bo_qua": settings().get("bo_qua", [])})
        if p == "/api/app/capnhat/tai":
            threading.Thread(target=UPD.install, daemon=True).start()
            return self.send_json(200, {"ok": True})
        if p == "/api/app/capnhat/bo_qua":
            v = q.get("phien_ban", [""])[0]
            s = settings(); s["bo_qua"] = sorted(set(s.get("bo_qua", [])) | ({v} if v else set())); save_settings(s)
            return self.send_json(200, {"ok": True})
        if p == "/api/app/khoi_dong_lai":
            EXIT_CODE["code"] = 75                     # AirLabel.pyw thấy mã 75 thì mở lại app bằng bản mới
            self.send_json(200, {"ok": True})
            threading.Thread(target=lambda: (time.sleep(0.3), SERVER.shutdown()), daemon=True).start()
            return
        self.send_error(404)


SERVER = None


def giet_cay(p):
    """Tắt hẳn một tiến trình con cùng mọi tiến trình do nó sinh ra."""
    try:
        if p.poll() is not None:
            return
        if sys.platform == "win32":
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True, creationflags=0x08000000, timeout=15)
        p.kill()
    except Exception:
        try: p.kill()
        except Exception: pass


def giet_viec_nen():
    """Dừng mọi tiến trình con đang chạy nền (model ROI, AeroField) để tắt app là hết tải CPU/GPU ngay."""
    dung = []
    try:
        rm = sys.modules.get("roi_model")                              # chưa từng chạy ROI thì không có gì để dừng
        if rm and rm.huy(): dung.append("roi")
    except Exception as e:
        log("huy ROI loi:", repr(e))
    try:
        if AERO.proc is not None and AERO.proc.poll() is None:
            AERO.giet(); dung.append("aerofield")
    except Exception as e:
        log("huy AeroField loi:", repr(e))
    if dung: log("da dung viec nen:", ", ".join(dung))
    return dung


_JOB = None


def bat_job_diet_con():
    """Windows: gắn máy chủ vào một Job có KILL_ON_JOB_CLOSE. Khi máy chủ thoát (kể cả bị kết thúc đột ngột), hệ điều hành tự giết mọi tiến trình con
    (model ROI, AeroField) nên không còn tiến trình mồ côi chạy ngầm ăn CPU/GPU làm máy lag."""
    global _JOB
    if sys.platform != "win32":
        return
    try:
        import ctypes
        from ctypes import wintypes
        k = ctypes.windll.kernel32
        k.CreateJobObjectW.restype = wintypes.HANDLE
        k.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        k.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        k.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        k.GetCurrentProcess.restype = wintypes.HANDLE
        class BASIC(ctypes.Structure):
            _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64), ("LimitFlags", wintypes.DWORD),
                        ("MinimumWorkingSetSize", ctypes.c_size_t), ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                        ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD), ("SchedulingClass", wintypes.DWORD)]
        class IOC(ctypes.Structure):
            _fields_ = [(n, ctypes.c_uint64) for n in ("ReadOps", "WriteOps", "OtherOps", "ReadBytes", "WriteBytes", "OtherBytes")]
        class EXT(ctypes.Structure):
            _fields_ = [("Basic", BASIC), ("Io", IOC), ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                        ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]
        job = k.CreateJobObjectW(None, None)
        if not job:
            return
        info = EXT(); info.Basic.LimitFlags = 0x2000                  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not k.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)):   # 9 = JobObjectExtendedLimitInformation
            return
        if k.AssignProcessToJobObject(job, k.GetCurrentProcess()):
            _JOB = job
            log("da gan may chu vao Job diet con")
        else:
            log("khong gan duoc Job (da nam trong Job khac?)")
    except Exception as e:
        log("Job diet con loi:", repr(e))


def watch_parent(pid):
    if sys.platform == "win32":
        import ctypes
        k = ctypes.windll.kernel32
        h = k.OpenProcess(0x00100000, False, pid)                   # SYNCHRONIZE
        if not h:
            return
        k.WaitForSingleObject(h, 0xFFFFFFFF)
    else:                                                           # macOS / Linux: tiến trình cha biến mất thì thôi
        while True:
            try:
                os.kill(pid, 0)
            except OSError:
                break
            time.sleep(2)
    log("cua so app da tat, dung may chu")
    giet_viec_nen()                                                 # model ROI / AeroField đang chạy thì dừng ngay
    SERVER.shutdown()
    time.sleep(2)
    os._exit(0)                                                     # không để luồng nào còn giữ máy chủ sống


def main():
    global SERVER
    port = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 8790
    bat_job_diet_con()
    SERVER = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    log(f"app {PHIEN_BAN} chay o cong {port}")
    threading.Thread(target=UPD.check, daemon=True).start()       # kiểm tra cập nhật nền khi mở app
    threading.Thread(target=AI.ensure, daemon=True).start()        # thiếu model AI của bản này thì tải nền
    if "--cha" in sys.argv:                                         # cửa sổ app tắt bất thường -> máy chủ tự tắt theo
        threading.Thread(target=watch_parent, args=(int(sys.argv[sys.argv.index("--cha") + 1]),), daemon=True).start()
    try:
        SERVER.serve_forever()
    finally:
        SERVER.server_close()
    sys.exit(EXIT_CODE["code"])


if __name__ == "__main__":
    main()
