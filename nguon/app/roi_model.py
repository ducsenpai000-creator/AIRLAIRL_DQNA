"""Model ROI sân bay (airport_roi_onnx, bench_v1): khoanh ranh giới sân bay, đường băng, đường lăn.
- Model (ONNX fp32, ~460 MB) chia nhiều mảnh dưới 100 MB ở phat_hanh/roi/ trong kho (GitHub giới hạn 100 MB/tệp); bấm "Tải model ROI" thì tải, ghép, kiểm mã băm.
  Mô tả ở vendor/roi.json. Đặt tại <gốc>\\roi\\model.onnx, dùng chung mọi phiên bản app.
- Chạy bằng Python có onnxruntime: <gốc>\\roi\\py (nếu có) hoặc Python của AeroField. Thử GPU trước, lỗi thì chạy lại bằng CPU.
Các hàm nhận g = globals() của app_server (tránh import vòng khi app_server chạy với -I)."""
import hashlib, json, os, shutil, subprocess, threading, time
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
    p = S.ROOT / "roi" / "py" / "Scripts" / "python.exe"
    if p.is_file():
        return str(p)
    d = S.aero_dir()
    return S.aero_py(d) if d else None


def _model(S):
    return S.ROOT / "roi" / "model.onnx"


def info(g):
    S = _M(g); m = _meta(S)
    if not m:
        return {"co": False, "trang_thai": "khong_ho_tro"}
    f = _model(S)
    co_model = f.is_file() and f.stat().st_size == m.get("kich_thuoc")
    tt = "co" if co_model else (TT["trang_thai"] if TT["trang_thai"] in ("dang_tai", "loi") else "chua_tai")
    return {"co": bool(co_model and _py(S)), "co_model": bool(co_model), "co_python": bool(_py(S)), "trang_thai": tt, "phan_tram": TT["phan_tram"],
            "loi": TT["loi"] if tt == "loi" else None, "dung_luong_mb": round((m.get("kich_thuoc") or 0) / 1048576)}


def tai(g):
    S = _M(g); m = _meta(S)
    if not m or not TAI_LOCK.acquire(blocking=False):
        return
    try:
        TT.update(trang_thai="dang_tai", phan_tram=0, loi=None)
        dst = _model(S); dst.parent.mkdir(parents=True, exist_ok=True)
        tmp = dst.with_name("model.onnx.tai"); tong = sum(p["kich_thuoc"] for p in m["parts"]); xong = 0; hh = hashlib.sha256()
        with open(tmp, "wb") as out:
            for p in m["parts"]:
                hp = hashlib.sha256()
                with S.UPD._open("phat_hanh/roi/" + p["file"], timeout=60) as r:
                    while True:
                        b = r.read(1 << 20)
                        if not b:
                            break
                        out.write(b); hp.update(b); hh.update(b); xong += len(b)
                        TT["phan_tram"] = min(99, int(xong * 100 / tong))
                if hp.hexdigest() != p["sha256"]:
                    raise RuntimeError("mảnh " + p["file"] + " có mã băm không khớp")
        if hh.hexdigest() != m["sha256"]:
            raise RuntimeError("model ghép xong có mã băm không khớp")
        os.replace(tmp, dst)
        TT.update(trang_thai="co", phan_tram=100)
        S.log("da tai model ROI")
    except Exception as e:
        TT.update(trang_thai="loi", loi=f"Chưa tải được model ROI ({type(e).__name__}: {e}). Cần Internet; bấm Thử lại.")
        S.log("tai model ROI loi:", repr(e))
        try: tmp.unlink()
        except Exception: pass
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
        return h.send_json(500, {"loi": "Chưa có Python để chạy model ROI: tải AeroField ở tab Model trước (dùng chung Python)"})
    if not LOCK.acquire(blocking=False):
        return h.send_json(409, {"loi": "Đang chạy một ảnh ROI khác, đợi xong rồi bấm lại"})
    tmp = S.DATA / "roi_tmp" / hashlib.sha256(os.urandom(8)).hexdigest()[:12]
    try:
        tmp.mkdir(parents=True); (tmp / "anh.tif").write_bytes(data)
        try: gsd = float(q.get("gsd", ["0"])[0])
        except ValueError: gsd = 0.0
        kw = {"creationflags": 0x08000000} if os.name == "nt" else {}
        loi = ""
        global DA_HUY
        DA_HUY = False
        for che in ("gpu", "cpu"):
            r = _chay([py, str(S.APP_DIR / "roi_chay.py"), str(S.APP_DIR), str(_model(S)), str(tmp / "anh.tif"), str(tmp / "kq.json"), str(gsd), che], 3600, kw)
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
