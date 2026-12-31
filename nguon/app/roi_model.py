"""Model ROI sân bay hai pha bản v3.1: khoanh ranh giới sân bay, rồi vẽ đường băng, đường lăn, sân đỗ, đường giao thông trong ranh giới đó. Cần biết m/px của ảnh.
- Hai model ONNX (phase1_v3_1.onnx ~186 MB, phase2_v3_1.onnx ~65 MB) và gói thư viện scipy, shapely chia mảnh dưới 100 MB ở phat_hanh/roi/ trong kho (GitHub giới hạn 100 MB/tệp); bấm "Tải model ROI" thì tải, ghép, kiểm mã băm.
  Mô tả ở vendor/roi.json. Đặt tại <gốc>\\roi\\, dùng chung mọi phiên bản app. Model bench_v1 cũ (roi\\model.onnx) không dùng nữa nhưng không bị xóa.
- Chạy bằng Python có onnxruntime: <gốc>\\roi\\runtime (gói tải kèm model, onnxruntime-directml) hoặc <gốc>\\roi\\py. Thử GPU trước, lỗi thì chạy lại bằng CPU.
Các hàm nhận g = globals() của app_server (tránh import vòng khi app_server chạy với -I)."""
import hashlib, json, os, shutil, subprocess, sys, threading, time, urllib.request
from pathlib import Path

LOCK = threading.Lock()
TAI_LOCK = threading.Lock()
TT = {"trang_thai": "", "phan_tram": 0, "loi": None}


class _M:
    def __init__(self, g): self.__dict__.update(g)


def _meta(S):
    try:
        return json.loads((S.APP_DIR / "vendor" / "roi.json").read_text(encoding="utf-8-sig"))
    except Exception:
        return None


def _py(S):
    for p in (S.ROOT / "roi" / "runtime" / "python.exe", S.ROOT / "roi" / "py" / "Scripts" / "python.exe"):      # runtime: gói Python tải kèm model; py: bản tự dựng
        if p.is_file():
            return str(p)
    d = S.aero_dir()
    return S.aero_py(d) if d else None


def _thu_muc(S):
    return S.ROOT / "roi"


def _co_tep(S, mo):
    f = _thu_muc(S) / mo["file"]
    return f.is_file() and f.stat().st_size == mo["kich_thuoc"]


def _thieu(S, m):
    return [mo for mo in m["models"] if not _co_tep(S, mo)]


def _co_model(S, m):
    return not _thieu(S, m)


def _co_thu_vien(S, m):
    """Gói thư viện cho bước xử lý (roi\\thu_vien), đánh dấu bằng mã băm của gói đã giải nén."""
    t = m.get("thu_vien")
    if not t:
        return True
    try:
        return (S.ROOT / "roi" / "thu_vien" / ".sha").read_text(encoding="ascii") == t["sha256"]
    except OSError:
        return False


def _tai_thu_vien(S, t, tien):
    import zipfile
    goc = S.ROOT / "roi"; tam = goc / "thu_vien.zip.tai"; mp = goc / "thu_vien.manh"
    goc.mkdir(parents=True, exist_ok=True)
    try:
        with open(tam, "wb") as out:
            for p in t["parts"]:
                _tai_tep(S, p["file"], p["sha256"], p["kich_thuoc"], mp, tien)
                out.write(mp.read_bytes())
        if hashlib.sha256(tam.read_bytes()).hexdigest() != t["sha256"]:
            raise RuntimeError("gói thư viện ghép xong có mã băm không khớp")
        gt = goc / "thu_vien.tai"
        if gt.exists():
            shutil.rmtree(gt)
        with zipfile.ZipFile(tam) as z:
            z.extractall(gt)
        (gt / ".sha").write_text(t["sha256"], encoding="ascii")
        dich = goc / "thu_vien"
        if dich.exists():                                           # không xóa bản cũ: đổi tên sang một bên
            os.replace(dich, goc / ("thu_vien.cu_" + time.strftime("%Y%m%d_%H%M%S")))
        os.replace(gt, dich)
    finally:
        for x in (tam, mp):
            try: x.unlink()
            except Exception: pass


def _runtime(m):
    r = m.get("runtime")
    return r if r and r.get("may") == sys.platform else None


def info(g):
    S = _M(g); m = _meta(S)
    if not m or (m.get("thu_vien") and m["thu_vien"].get("may") != sys.platform):
        return {"co": False, "trang_thai": "khong_ho_tro"}
    tv = _co_thu_vien(S, m)
    co_model, py = _co_model(S, m) and tv, _py(S); rt = _runtime(m)
    du = bool(co_model and py)
    tt = "co" if du else (TT["trang_thai"] if TT["trang_thai"] in ("dang_tai", "loi") else "chua_tai")
    con = sum(mo["kich_thuoc"] for mo in _thieu(S, m)) + (rt["kich_thuoc"] if rt and not py else 0) + (0 if tv else m["thu_vien"]["kich_thuoc"])
    co_vat = any(mo["file"].startswith("obb_") for mo in m["models"])
    return {"co_vat": co_vat, "co": du, "co_model": bool(co_model), "co_python": bool(py), "co_the_tai": bool(py or rt), "trang_thai": tt, "phan_tram": TT["phan_tram"],
            "loi": TT["loi"] if tt == "loi" else None, "dung_luong_mb": round(con / 1048576)}


def _mo(S, ten):
    """Mở một tệp ROI trong phat_hanh/roi/ của kho phát hành (nhánh cap_nhat.nhanh, mặc định tai-ve); AIRLABEL_NGUON_CAPNHAT chỉ để thử: thư mục giả lập kho."""
    local = os.environ.get("AIRLABEL_NGUON_CAPNHAT")
    if local:
        return open(Path(local) / "phat_hanh" / "roi" / ten, "rb")
    cfg = S.UPD.cfg; k = cfg.get("cap_nhat") or {}
    repo = k.get("repo") or cfg.get("repo")
    if not repo:
        raise RuntimeError("bản này không có cấu hình cập nhật")
    url = f"https://raw.githubusercontent.com/{repo}/{k.get('nhanh') or 'tai-ve'}/phat_hanh/roi/{ten}"
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "AirLabelDQNA-roi"}), timeout=60)


def _keo(S, ten, out, tien, size=None):
    """Tải một tệp trong phat_hanh/roi/ ghi vào out, cập nhật tiến độ chung; trả mã băm sha256 của tệp. Kết nối đứt giữa chừng (luồng đọc kết thúc sớm) thì báo lỗi, không coi là hết tệp."""
    hp = hashlib.sha256(); n = 0
    with _mo(S, ten) as r:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            out.write(b); hp.update(b); n += len(b); tien[0] += len(b)
            TT["phan_tram"] = min(99, int(tien[0] * 100 / tien[1]))
    if size and n != size:
        raise OSError(f"tải thiếu {ten}: nhận {n} / {size} byte")
    return hp.hexdigest()


def _tai_tep(S, ten, sha, size, dich, tien, lan=4):
    """Tải một tệp vào đường dẫn dich, kiểm dung lượng và mã băm; lỗi mạng hoặc sai mã băm thì thử lại tối đa `lan` lần (mạng yếu hay đứt giữa chừng)."""
    loi = None
    for i in range(lan):
        t0 = tien[0]
        try:
            with open(dich, "wb") as out:
                if _keo(S, ten, out, tien, size) == sha:
                    return
            loi = RuntimeError("tệp " + ten + " có mã băm không khớp")
        except Exception as e:
            loi = e
        tien[0] = t0                                                # tính lại tiến độ cho lần thử sau
        S.log("tai", ten, "lan", i + 1, "loi:", repr(loi))
        time.sleep(2 * (i + 1))
    raise loi


def _tai_runtime(S, rt, tien):
    import zipfile
    goc = S.ROOT / "roi"; tam = goc / "runtime.zip.tai"
    goc.mkdir(parents=True, exist_ok=True)
    try:
        _tai_tep(S, rt["file"], rt["sha256"], rt["kich_thuoc"], tam, tien)
        gt = goc / "runtime.tai"
        if gt.exists():
            shutil.rmtree(gt)
        with zipfile.ZipFile(tam) as z:
            z.extractall(gt)
        dich = goc / "runtime"
        if dich.exists():                                           # không xóa bản cũ (nếu có): đổi tên sang một bên
            os.replace(dich, goc / ("runtime.cu_" + time.strftime("%Y%m%d_%H%M%S")))
        os.replace(gt, dich)
    finally:
        try: tam.unlink()
        except Exception: pass


def _model_co_san(S, m):
    """Duyệt các thư mục cũ tìm tệp model ROI đã có (cùng dung lượng rồi kiểm mã băm); thấy thì chép sang roi/, khỏi tải lại."""
    for mo in _thieu(S, m):
        dst = _thu_muc(S) / mo["file"]
        cands = []
        for g in (S.ROOT, S.ROOT.parent):
            cands += [g / "airport_onnx" / mo["file"], g / "airport_onnx" / "airport_onnx" / mo["file"], g / "roi" / mo["file"]]
        d = S.aero_dir()
        if d:
            cands += [d / "models" / mo["file"], d.parent / "roi" / mo["file"]]
        for c in cands:
            try:
                if c.is_file() and c != dst and c.stat().st_size == mo["kich_thuoc"]:
                    hh = hashlib.sha256()
                    with open(c, "rb") as f:
                        for b in iter(lambda: f.read(1 << 22), b""):
                            hh.update(b)
                    if hh.hexdigest() == mo["sha256"]:
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        tmp = dst.with_name(mo["file"] + ".tai"); shutil.copy2(c, tmp); os.replace(tmp, dst)
                        S.log("model ROI co san, chep tu", str(c)); break
            except Exception as e:
                S.log("duyet model ROI loi:", repr(e))


def tai(g):
    S = _M(g); m = _meta(S)
    if not m or not TAI_LOCK.acquire(blocking=False):
        return
    try:
        TT.update(trang_thai="dang_tai", phan_tram=0, loi=None)
        if not _co_model(S, m):
            _model_co_san(S, m)
        thieu = _thieu(S, m)
        rt = _runtime(m); can_py = bool(rt) and not _py(S)
        tvm = None if _co_thu_vien(S, m) else m["thu_vien"]
        tien = [0, max(1, (rt["kich_thuoc"] if can_py else 0) + sum(p["kich_thuoc"] for mo in thieu + ([tvm] if tvm else []) for p in mo["parts"]))]
        if can_py:
            _tai_runtime(S, rt, tien)
        if tvm:
            _tai_thu_vien(S, tvm, tien)
        for mo in thieu:
            dst = _thu_muc(S) / mo["file"]; dst.parent.mkdir(parents=True, exist_ok=True)
            tmp = dst.with_name(mo["file"] + ".tai"); mp = dst.with_name(mo["file"] + ".manh"); hh = hashlib.sha256()
            try:
                with open(tmp, "wb") as out:
                    for p in mo["parts"]:                                   # mỗi mảnh tải riêng, kiểm mã băm, thử lại nếu hỏng rồi mới ghép vào model
                        _tai_tep(S, p["file"], p["sha256"], p["kich_thuoc"], mp, tien)
                        with open(mp, "rb") as f:
                            for b in iter(lambda: f.read(1 << 22), b""):
                                out.write(b); hh.update(b)
                        mp.unlink()
                if hh.hexdigest() != mo["sha256"]:
                    raise RuntimeError("model ghép xong có mã băm không khớp")
                os.replace(tmp, dst)
            except BaseException:
                for x in (tmp, mp):
                    try: x.unlink()
                    except Exception: pass
                raise
        TT.update(trang_thai="co", phan_tram=100)
        S.log("da tai model ROI")
    except Exception as e:
        TT.update(trang_thai="loi", loi=f"Chưa tải được model ROI ({type(e).__name__}: {e}). Cần Internet; bấm Thử lại.")
        S.log("tai model ROI loi:", repr(e))
    finally:
        TAI_LOCK.release()


DA_HUY = False                                                 # đặt khi huy() dừng lượt đang chạy: vòng thử GPU rồi CPU không được tự chạy lại sau khi bị dừng
PROC = None                                                    # tiến trình model ROI đang chạy (để tắt app là dừng ngay, không để chạy ngầm làm máy lag)


def giet(p):
    """Tắt hẳn một tiến trình cùng mọi tiến trình con của nó."""
    try:
        if p.poll() is not None:
            return
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True, creationflags=0x08000000, timeout=15)
        else:
            try:
                import signal
                os.killpg(p.pid, signal.SIGKILL)
            except Exception:
                p.kill()
        try: p.kill()
        except Exception: pass
    except Exception:
        pass


def _chay(cmd, timeout, kw):
    global PROC
    if os.name != "nt":
        kw = {**kw, "start_new_session": True}                 # tiến trình riêng để giết cả nhóm khi cần
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", **kw)
    PROC = p
    try:
        out, err = p.communicate(timeout=timeout)
    except BaseException:
        giet(p); raise
    finally:
        PROC = None
    return type("KQ", (), {"returncode": p.returncode, "stdout": out, "stderr": err})()


def huy():
    """Dừng ngay lượt ROI đang chạy (gọi khi tắt app hoặc tải lại trang). True nếu có tiến trình bị dừng."""
    global DA_HUY
    p = PROC
    if p is not None and p.poll() is None:
        DA_HUY = True; giet(p); return True
    return False


def xu_ly(h, q, g):
    """POST /api/al/roi?gsd=<m/px hoặc 0>: thân là ảnh; trả JSON như airport_roi (toạ độ pixel ảnh)."""
    S = _M(g)
    data = h.read_body(1024 * 1024 * 1024)                      # luôn đọc hết thân yêu cầu trước khi trả lời, không thì trình duyệt thấy kết nối bị ngắt
    if not data:
        return h.send_json(413, {"loi": "Ảnh rỗng hoặc quá 1 GB"})
    i = info(g); py = _py(S)
    if not i.get("co_model"):
        return h.send_json(500, {"loi": "Chưa có model ROI: bấm Tải model ROI trước"})
    if not py:
        return h.send_json(500, {"loi": "Chưa có Python để chạy model ROI: bấm Tải model ROI trước"})
    if not LOCK.acquire(blocking=False):
        return h.send_json(409, {"loi": "Đang chạy một ảnh ROI khác, đợi xong rồi bấm lại"})
    tmp = S.DATA / "roi_tmp" / hashlib.sha256(os.urandom(8)).hexdigest()[:12]
    try:
        tmp.mkdir(parents=True); (tmp / "anh.tif").write_bytes(data)
        try: gsd = float(q.get("gsd", ["0"])[0])
        except ValueError: gsd = 0.0
        if not (gsd > 0):
            return h.send_json(400, {"loi": "Model ROI cần biết m/px của ảnh: nhập GSD cho ảnh rồi chạy lại"})
        kw = {"creationflags": 0x08000000} if os.name == "nt" else {}
        loi = ""
        global DA_HUY
        DA_HUY = False
        sigma = "0.18" if q.get("uoc", ["0"])[0] == "1" else "0"          # độ bất định của m/px: 0 khi là GSD thật
        vat = ["vat"] if q.get("vat", ["0"])[0] == "1" else []
        for che in ("gpu", "cpu"):
            r = _chay([py, str(S.APP_DIR / "roi_chay.py"), str(S.APP_DIR), str(_thu_muc(S)), str(tmp / "anh.tif"), str(tmp / "kq.json"), str(gsd), che, sigma] + vat, 3600, kw)
            if DA_HUY:
                return h.send_json(499, {"loi": "Đã dừng model ROI (tắt app hoặc tải lại trang)"})
            if not r.returncode and (tmp / "kq.json").is_file():
                break
            loi = (r.stderr or r.stdout or "")[-400:]
            (tmp / "kq.json").unlink(missing_ok=True)
        else:
            return h.send_json(500, {"loi": "Model ROI lỗi: " + loi})
        return h.send_json(200, json.loads((tmp / "kq.json").read_text(encoding="utf-8")))
    except Exception as e:
        return h.send_json(500, {"loi": f"{type(e).__name__}: {e}"})
    finally:
        shutil.rmtree(tmp, ignore_errors=True); LOCK.release()
