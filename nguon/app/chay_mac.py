"""Trình khởi động AirLabel cho macOS (tương đương AirLabel.pyw của Windows). Chạy bởi AirLabel.command:  python3 chay_mac.py
- Lần đầu: chép app (và model AI nếu gói có kèm) từ thư mục giải nén sang ~/Library/Application Support/AirLabel, nên xóa
  thư mục tải về cũng không mất dữ liệu. Dữ liệu ảnh và nhãn nằm trong DuLieu của thư mục này, cập nhật KHÔNG đụng tới.
- Chọn phiên bản cao nhất đã cài (app/hien_tai.txt), bật app_server.py ở một cổng trống trên 127.0.0.1.
- Mở cửa sổ app bằng Chrome / Edge / Brave (chế độ --app, hồ sơ riêng trong DuLieu/trinh_duyet). Cần Chrome hoặc Edge vì
  hộp thoại chọn thư mục (xuất và nhập ảnh đã xuất) chỉ có ở trình duyệt nền Chromium.
- Máy chủ thoát với mã 75 (vừa cập nhật) -> đóng cửa sổ cũ, mở lại bằng phiên bản mới. Đóng cửa sổ -> tắt máy chủ.
Chỉ dùng thư viện chuẩn của Python 3.8 trở lên."""
import json, os, re, shutil, socket, subprocess, sys, time, urllib.request, webbrowser
from pathlib import Path

SRC = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("AIRLABEL_THU_MUC_CAI") or (Path.home() / "Library" / "Application Support" / "AirLabel"))
DATA = ROOT / "DuLieu"
VER_RE = re.compile(r"^[0-9][0-9.]*$")


def log(*a):
    DATA.mkdir(parents=True, exist_ok=True)
    with open(DATA / "nhat_ky.txt", "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a) + "\n")


def thong_bao(msg):
    print(msg)
    if sys.platform == "darwin":
        try:
            subprocess.run(["osascript", "-e", f'display dialog {json.dumps(msg, ensure_ascii=False)} with title "AirLabel" buttons {{"OK"}} default button 1'], timeout=300)
        except Exception:
            pass


def ver_tuple(v):
    return tuple(int(x) for x in re.findall(r"\d+", v)) or (0,)


def cai_dat():
    """Chép các bản app mới hơn trong thư mục giải nén sang thư mục cài. Không ghi đè bản đã có."""
    if SRC.resolve() == ROOT.resolve():
        return
    (ROOT / "app").mkdir(parents=True, exist_ok=True)
    for d in sorted((SRC / "app").glob("*")):
        if d.is_dir() and VER_RE.match(d.name) and not (ROOT / "app" / d.name / "app_server.py").is_file():
            tmp = ROOT / "app" / f"_{d.name}_dang_cai"
            shutil.rmtree(tmp, ignore_errors=True); shutil.copytree(d, tmp)
            shutil.rmtree(ROOT / "app" / d.name, ignore_errors=True); tmp.rename(ROOT / "app" / d.name)
            log("da chep ban", d.name, "tu", SRC)
    if (SRC / "ai").is_dir():
        (ROOT / "ai").mkdir(exist_ok=True)
        for f in (SRC / "ai").iterdir():
            if f.is_file() and not (ROOT / "ai" / f.name).is_file():
                shutil.copy2(f, ROOT / "ai" / f.name)
    try:                                                     # trình khởi động mới nhất đi cùng gói
        if (SRC / "chay_mac.py").is_file() and not (ROOT / "chay_mac.py").is_file():
            shutil.copy2(SRC / "chay_mac.py", ROOT / "chay_mac.py")
    except OSError:
        pass


def app_dir():
    apps = ROOT / "app"
    cur = (apps / "hien_tai.txt").read_text(encoding="utf-8").strip() if (apps / "hien_tai.txt").is_file() else ""
    vers = sorted([p for p in apps.iterdir() if p.is_dir() and VER_RE.match(p.name) and (p / "app_server.py").is_file()], key=lambda p: ver_tuple(p.name))
    if not vers:
        raise SystemExit("Không tìm thấy bản app nào trong " + str(apps))
    if cur and (apps / cur / "app_server.py").is_file() and ver_tuple(cur) >= ver_tuple(vers[-1].name):
        return apps / cur
    return vers[-1]


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def find_browser():
    env = os.environ.get("AIRLABEL_TRINH_DUYET")
    if env and Path(env).is_file():
        return env
    cands = []
    for base in (Path("/Applications"), Path.home() / "Applications"):
        cands += [base / "Google Chrome.app/Contents/MacOS/Google Chrome", base / "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
                  base / "Brave Browser.app/Contents/MacOS/Brave Browser", base / "Chromium.app/Contents/MacOS/Chromium"]
    return next((str(c) for c in cands if c.is_file()), None)


def start_server(adir, port):
    env = {k: v for k, v in os.environ.items() if k.upper() not in ("PYTHONHOME", "PYTHONPATH")}
    return subprocess.Popen([sys.executable, "-I", str(adir / "app_server.py"), "--port", str(port), "--cha", str(os.getpid())], cwd=str(adir), env=env,
                            stdout=subprocess.DEVNULL, stderr=open(DATA / "may_chu_loi.txt", "a", encoding="utf-8"))


def wait_ready(port, proc, secs=20):
    for _ in range(secs * 10):
        if proc.poll() is not None:
            return False
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/al/info", timeout=1) as r:
                return json.load(r).get("airlabel", False)
        except Exception:
            time.sleep(0.1)
    return False


def running_instance():
    """App đang mở sẵn: trả cổng của nó (chỉ mở thêm cửa sổ), không bật máy chủ thứ hai."""
    try:
        st = json.loads((DATA / "dang_chay.json").read_text(encoding="utf-8"))
        with urllib.request.urlopen(f"http://127.0.0.1:{st['port']}/api/al/info", timeout=1) as r:
            return st["port"] if json.load(r).get("app") else None
    except Exception:
        return None


def cua_so(browser, url, an=False):
    return subprocess.Popen([browser, *(["--headless=new"] if an else []), f"--app={url}", f"--user-data-dir={DATA / 'trinh_duyet'}", "--no-first-run",
                             "--no-default-browser-check", "--window-size=1440,900", "--disable-features=Translate"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    if sys.version_info < (3, 8):
        thong_bao("AirLabel cần Python 3.8 trở lên. Cài Python 3 từ python.org rồi mở lại.")
        return
    cai_dat()
    DATA.mkdir(parents=True, exist_ok=True)
    browser = find_browser()
    if not browser:
        thong_bao("Chưa thấy Google Chrome hoặc Microsoft Edge. AirLabel cần một trong hai (hộp thoại chọn thư mục để xuất ảnh chỉ có ở các trình duyệt này). Cài Chrome rồi mở lại AirLabel.")
    port0 = running_instance()
    if port0:
        if browser:
            cua_so(browser, f"http://127.0.0.1:{port0}/")
        else:
            webbrowser.open(f"http://127.0.0.1:{port0}/")
        return
    while True:
        adir = app_dir(); port = free_port()
        srv = start_server(adir, port)
        (DATA / "dang_chay.json").write_text(json.dumps({"port": port, "pid": srv.pid}), encoding="utf-8")
        if not wait_ready(port, srv):
            log("khong bat duoc may chu", adir)
            thong_bao("Không khởi động được AirLabel. Xem " + str(DATA / "may_chu_loi.txt"))
            return
        url = f"http://127.0.0.1:{port}/"
        log("mo app", adir.name, url, browser or "trinh duyet mac dinh")
        win = cua_so(browser, url, an=os.environ.get("AIRLABEL_THU_AN") == "1") if browser else None
        if not browser:
            webbrowser.open(url)
        while True:
            time.sleep(0.5)
            code = srv.poll()
            if code is not None:
                if code == 75:
                    log("khoi dong lai sau cap nhat")
                    if win and win.poll() is None:
                        win.terminate(); time.sleep(1.0)
                    break
                return
            if win is not None and win.poll() is not None:
                srv.terminate()
                return


if __name__ == "__main__":
    main()
