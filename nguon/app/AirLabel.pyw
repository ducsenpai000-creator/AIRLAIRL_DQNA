"""Trình khởi động cũ của AirLabel 1.0 (lối tắt gọi: runtime\\pythonw.exe AirLabel.pyw).
Từ 1.1: chuyển sang cửa sổ riêng AirLabel.exe (xem chuyen_sang_exe); phần dưới chỉ còn là đường lui khi thiếu exe.
- Chọn phiên bản trong app\\hien_tai.txt, bật app_server.py ở một cổng trống trên 127.0.0.1.
- Mở cửa sổ app bằng Edge / Chrome / Brave (chế độ --app, hồ sơ riêng trong DuLieu\\trinh_duyet).
- Máy chủ thoát với mã 75 (vừa cập nhật) -> đóng cửa sổ cũ, mở lại bằng phiên bản mới.
- Người dùng đóng cửa sổ -> tắt máy chủ.
"""
import json, os, re, socket, subprocess, sys, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "DuLieu"
PY = ROOT / "runtime" / "python.exe"
NO_WINDOW = 0x08000000


def log(*a):
    DATA.mkdir(parents=True, exist_ok=True)
    with open(DATA / "nhat_ky.txt", "a", encoding="utf-8") as f:
        f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + " ".join(str(x) for x in a) + "\n")


def ver_tuple(v):
    return tuple(int(x) for x in re.findall(r"\d+", v)) or (0,)


def app_dir():
    apps = ROOT / "app"
    cur = (apps / "hien_tai.txt").read_text(encoding="utf-8").strip() if (apps / "hien_tai.txt").is_file() else ""
    vers = sorted([p for p in apps.iterdir() if p.is_dir() and re.match(r"^[0-9][0-9.]*$", p.name) and (p / "app_server.py").is_file()],
                  key=lambda p: ver_tuple(p.name))
    if not vers:
        raise SystemExit("Không tìm thấy bản app nào trong thư mục app")
    # cài lại bằng bộ cài cũ hơn không được kéo app về bản cũ: lấy bản cao nhất đã cài xong
    if cur and (apps / cur / "app_server.py").is_file() and ver_tuple(cur) >= ver_tuple(vers[-1].name):
        return apps / cur
    return vers[-1]


def free_port():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); p = s.getsockname()[1]; s.close(); return p


def find_browser():
    cands = []
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles"), os.environ.get("LOCALAPPDATA")):
        if base:
            cands += [Path(base) / "Microsoft/Edge/Application/msedge.exe", Path(base) / "Google/Chrome/Application/chrome.exe",
                      Path(base) / "BraveSoftware/Brave-Browser/Application/brave.exe"]
    return next((str(c) for c in cands if c.is_file()), None)


def start_server(adir, port):
    env = {k: v for k, v in os.environ.items() if k.upper() not in ("PYTHONHOME", "PYTHONPATH")}
    return subprocess.Popen([str(PY), "-I", str(adir / "app_server.py"), "--port", str(port)], cwd=str(adir), env=env,
                            creationflags=NO_WINDOW, stdout=subprocess.DEVNULL, stderr=open(DATA / "may_chu_loi.txt", "a", encoding="utf-8"))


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
    """App đang mở sẵn: trả cổng của nó (để chỉ mở thêm cửa sổ), không bật máy chủ thứ hai."""
    try:
        st = json.loads((DATA / "dang_chay.json").read_text(encoding="utf-8"))
        with urllib.request.urlopen(f"http://127.0.0.1:{st['port']}/api/al/info", timeout=1) as r:
            return st["port"] if json.load(r).get("app") else None
    except Exception:
        return None


def chuyen_sang_exe():
    """Từ bản 1.1 app có cửa sổ riêng AirLabel.exe. Máy cài 1.0 (lối tắt trỏ vào file này) được chuyển sang tự động:
    chép vỏ exe ra thư mục gốc, sửa lối tắt, đăng ký mục gỡ cài đặt, rồi mở AirLabel.exe. Trả False nếu chưa có exe."""
    exe = ROOT / "AirLabel.exe"
    try:
        vo = app_dir() / "vo"
        if vo.is_dir() and not exe.is_file():
            import shutil
            for f in vo.iterdir():
                if f.is_file():
                    shutil.copy2(f, ROOT / f.name)
        if not exe.is_file():
            return False
        if os.environ.get("AIRLABEL_THU_KHONG_LOI_TAT") == "1":            # chạy thử trên bản sao: không đụng lối tắt / registry thật
            subprocess.Popen([str(exe)], cwd=str(ROOT))
            return True
        ps = ("$s = New-Object -ComObject WScript.Shell; foreach ($p in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {"
              " $f = Join-Path $p 'AirLabel.lnk'; if (Test-Path $f) { $l = $s.CreateShortcut($f); $l.TargetPath = $env:AL_EXE; $l.Arguments = '';"
              " $l.WorkingDirectory = $env:AL_ROOT; $l.IconLocation = $env:AL_EXE + ',0'; $l.Save() } }")
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps], creationflags=NO_WINDOW,
                       env={**os.environ, "AL_EXE": str(exe), "AL_ROOT": str(ROOT)}, capture_output=True, timeout=60)
        import winreg
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\AirLabel") as k:
            for name, val in (("DisplayName", "AirLabel"), ("DisplayVersion", app_dir().name), ("Publisher", "AirLabel"),
                              ("DisplayIcon", f'"{exe}",0'), ("UninstallString", f'"{exe}" --go'), ("InstallLocation", str(ROOT))):
                winreg.SetValueEx(k, name, 0, winreg.REG_SZ, val)
            winreg.SetValueEx(k, "NoModify", 0, winreg.REG_DWORD, 1); winreg.SetValueEx(k, "NoRepair", 0, winreg.REG_DWORD, 1)
        log("chuyen sang AirLabel.exe")
        subprocess.Popen([str(exe)], cwd=str(ROOT))
        return True
    except Exception as e:
        log("chuyen sang exe loi:", repr(e))
        return exe.is_file() and subprocess.Popen([str(exe)], cwd=str(ROOT)) is not None


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    if os.environ.get("AIRLABEL_THU_AN") != "1" and chuyen_sang_exe():
        return
    browser = find_browser()
    port0 = running_instance()
    if port0:
        if browser:
            subprocess.Popen([browser, f"--app=http://127.0.0.1:{port0}/", f"--user-data-dir={DATA / 'trinh_duyet'}"])
        return
    while True:
        adir = app_dir(); port = free_port()
        srv = start_server(adir, port)
        (DATA / "dang_chay.json").write_text(json.dumps({"port": port, "pid": srv.pid}), encoding="utf-8")
        if not wait_ready(port, srv):
            log("khong bat duoc may chu", adir)
            import ctypes
            ctypes.windll.user32.MessageBoxW(0, "Không khởi động được AirLabel. Xem DuLieu\\may_chu_loi.txt.", "AirLabel", 0x10)
            return
        url = f"http://127.0.0.1:{port}/"
        log("mo app", adir.name, url, browser or "trinh duyet mac dinh")
        if browser:
            extra = ["--headless=new"] if os.environ.get("AIRLABEL_THU_AN") == "1" else []       # chỉ dùng khi chạy thử tự động
            win = subprocess.Popen([browser, *extra, f"--app={url}", f"--user-data-dir={DATA / 'trinh_duyet'}", "--no-first-run",
                                    "--no-default-browser-check", "--window-size=1440,900", "--disable-features=Translate"])
        else:
            import webbrowser
            webbrowser.open(url); win = None
        # chờ: đóng cửa sổ -> tắt máy chủ; máy chủ thoát mã 75 (đã cập nhật) -> mở lại bằng bản mới
        while True:
            time.sleep(0.5)
            code = srv.poll()
            if code is not None:
                if code == 75:
                    log("khoi dong lai sau cap nhat")
                    if win and win.poll() is None:
                        subprocess.run(["taskkill", "/PID", str(win.pid), "/T", "/F"], creationflags=NO_WINDOW, capture_output=True)
                        time.sleep(1.0)
                    break
                return
            if win is not None and win.poll() is not None:
                srv.terminate()
                return


if __name__ == "__main__":
    main()
