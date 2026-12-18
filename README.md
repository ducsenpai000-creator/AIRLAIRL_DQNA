# AirLabel DQNA

Bản sao riêng của **AirLabel 2.0.3** dành cho **bên kiểm duyệt** và **dự án giải đấu (bảng C – Khoa học Dữ liệu)**.
Mọi chức năng công khai của AirLabel được giữ nguyên. Thêm mới (bản 1.1.0):
**nhận ảnh mọi định dạng**, **sổ nhận ảnh (CSV 45 cột)** với mức tin cậy tọa độ và mã bất thường, **thống kê bộ dữ liệu**, **đo GSD bằng đường băng**,
**bảng nguồn ảnh – giấy phép** và **đánh dấu khu vực nhạy cảm**; kèm notebook phân tích và các thí nghiệm hiệu chuẩn.

## Trong thư mục này

| Mục | Nội dung |
|---|---|
| Bộ cài Windows | **Không nằm trong kho** (khoảng 104 MB mỗi bộ). Dựng bằng `dong_goi_app.py` (mục "Dựng lại bộ cài") hoặc tải ở mục Releases nếu có |
| `airlabel_dqna.html` | Trang giao diện đã dựng (chỉ để xem/đối chiếu; chạy app bằng bộ cài) |
| `nguon/` | Mã nguồn đủ để dựng lại: `airlabel_src/` (JS, CSS, HTML), `app/` (máy chủ Python, vỏ C#, bộ cài), `vendor/`, `mau/`, `aerofield/`, `phat_hanh/ai/` (model SAM) |
| `tai_lieu/` | `FORM_CSV.md` (từ điển 45 cột, mức tọa độ A–E, mã bất thường T01–T08), `dqna_anh_mau.csv`, `QUY_TRINH_NHAN_ANH_DQNA.md` (đã làm / còn thiếu), `HUONG_DI_BANG_C.md`, `DAO_DUC_DU_LIEU.md`, `nguon_anh.csv` (nguồn ảnh và giấy phép), `phan_tich/` (notebook + script phân tích), `thi_nghiem/` (thí nghiệm hiệu chuẩn và `KET_QUA_THI_NGHIEM.md`) |

## Khác với AirLabel gốc (để không nhầm)

- Tên **AirLabel DQNA**, file `AirLabelDQNA.exe`, **icon riêng** (nền ô-liu, máy bay vàng, huy hiệu tích xanh, nhãn DQNA).
- Phiên bản hiện tại **1.1.0**. Cài bản mới lên máy đang có bản cũ giữ nguyên dữ liệu (thư mục `DuLieu` không bị ghi đè); nên sao lưu `%LOCALAPPDATA%\AirLabel_DQNA\DuLieu` trước.
- Cài vào `%LOCALAPPDATA%\AirLabel_DQNA`, lối tắt "AirLabel DQNA", mục gỡ cài riêng. Dữ liệu riêng, có thể chạy song song với AirLabel gốc (cổng 47915–47919; gốc dùng 47815–47819).
- Thư mục xuất: `Documents\AirLabel_DQNA_XuatRa`.
- **Không tự cập nhật** (để không bị bản AirLabel gốc ghi đè). Muốn bản mới thì cài lại từ bộ cài mới. Phiên bản riêng bắt đầu từ 1.0.0.
- Model ROI vẫn tải khi bấm "Tải model ROI" (cần Internet, lấy từ kho công khai); model SAM đã nằm sẵn trong bộ cài.

## Cách dùng phần nhận ảnh

1. Thêm ảnh bằng **Thêm ảnh**, **Thư mục**, hoặc **thả** file, thư mục, zip vào ô bên trái. Có thể chọn kèm file tọa độ (`.tfw`, `.wld`, `.jgw`, `.pgw`…, `.prj`, `.aux.xml`) cùng tên với ảnh.
2. Hộp thoại **Nhận ảnh vào AirLabel DQNA** hiện số ảnh đủ metadata, thiếu tọa độ, không đọc được, trùng. Điền **thông tin lô** (nguồn, ngày chụp, cảm biến, giấy phép, loại 1/2/3, người nhận) và, nếu cần, **tọa độ** cho ảnh thiếu: tâm ảnh (vĩ độ, kinh độ) + GSD m/px, hoặc góc trên-trái X, Y + GSD + EPSG. EXIF GPS được điền sẵn. Biết ảnh chụp sân bay nào thì gõ mã ICAO, IATA hoặc tên vào ô **chọn sân bay**: tâm ảnh lấy theo sân bay (mức D). Có thể chọn "Bỏ qua" để nhận ảnh chưa có tọa độ rồi dùng **Định vị ảnh** sau; định vị xong, dòng trong sổ tự lên mức B kèm RMSE.
3. Ảnh không phải GeoTIFF (JPG, PNG, BMP, GIF, WebP, AVIF) hoặc TIF thiếu tọa độ được **chuyển sang `.tif`** (8 bit, 3 kênh RGB, có GeoTIFF). GeoTIFF đã đủ tọa độ **giữ nguyên file**.
4. Mỗi ảnh nhận vào sinh 1 dòng trong **Sổ nhận ảnh** (nút dưới "Thư mục"): `Xuất CSV` (file `dqna_anh.csv`), `Lưu thư mục từng ảnh + CSV…`, `Tải mẫu CSV`. Ảnh y hệt đã nhận (cùng SHA-256) bị bỏ qua. Mỗi dòng có **mức tin cậy tọa độ** A–E, sai số và các trường còn thiếu (xem `tai_lieu/FORM_CSV.md`).
5. Ảnh phải chuyển sang `.tif` thì **file gốc được giữ nguyên** trong kho của app. Khi lưu ra thư mục, mỗi ảnh có thư mục riêng `<mã ảnh>/` gồm `goc/`, `image/`, `label/`, `meta/`; ảnh đánh dấu nhạy cảm nằm trong `han_che/`; kèm `dqna_anh_cong_khai.csv` (để chia sẻ) và `nguon_anh_su_dung.csv`.
6. Khi nhận ảnh, mỗi ảnh được kiểm tra và gắn **mã bất thường** (ảnh trống, mờ, GSD ≥ 1 m, xa sân bay, tọa độ giả, nén mất dữ liệu, gần giống ảnh đã nhận, tên sân bay gợi ý quân sự). Ảnh có mã vẫn được nhận; lọc "Chỉ hiện ảnh có bất thường" trong Sổ.
7. **Thống kê bộ dữ liệu** (nút dưới Sổ nhận ảnh): mức tọa độ, bất thường, GSD, năm chụp, kích thước, theo nguồn, bản đồ vị trí, nhãn theo lớp (số đối tượng, số ảnh, m², lớp hiếm), tiến độ, thời gian gán có/không AI, độ khớp AI–người (IoU); xuất `dqna_thong_ke.csv`. Phân tích sâu bằng `tai_lieu/phan_tich/phan_tich_dqna.ipynb`.
8. **Đo GSD (đường băng)** ở tab Thông tin: chọn sân bay và đường băng, bấm hai đầu đường băng trên ảnh để kiểm tra chéo GSD (không đổi ảnh).
9. Nhận ảnh có **nguồn** khớp `tai_lieu/nguon_anh.csv` thì tự điền giấy phép và nhắc ghi nguồn; chọn **khu vực nhạy cảm** cho cả lô hoặc sửa từng ảnh trong Sổ. Xem `tai_lieu/DAO_DUC_DU_LIEU.md`.

Giới hạn hiện tại: định dạng trình duyệt không giải mã được (JPEG 2000, ECW, MrSID, HEIC, ERDAS IMG, NITF…) chỉ được **ghi vào sổ** với trạng thái `khong_doc_duoc` kèm hướng dẫn chuyển bằng QGIS/GDAL; ảnh chuyển đổi tối đa 150 triệu pixel; TIF 16 bit hoặc nhiều kênh thiếu tọa độ khi bổ sung sẽ bị rút về 8 bit RGB (TIF đã đủ tọa độ thì giữ nguyên); ảnh trên 64 triệu pixel chỉ được kiểm chất lượng trên vùng giữa ảnh; mã T07 không bắt được ảnh bị cắt trên 6% viền, xoay hoặc lật; giấy phép trong `nguon_anh.csv` chưa được xác minh lại; chỉ có bản Windows.

## Dựng lại bộ cài

Cần Windows, Python 3.12 (có Pillow để vẽ icon), .NET Framework 4 (`csc.exe`), và các biến môi trường:

```
set DQNA_PYTHON312=<thư mục Python 3.12 có python.exe, DLLs, Lib>
set DQNA_BIN=<thư mục chứa vcruntime140.dll, vcruntime140_1.dll, libssl-3-x64.dll, libcrypto-3-x64.dll>
python nguon\app\dong_goi_app.py <thư_mục_ra>
```
Kết quả: `AirLabel_DQNA_Windows.exe` (dùng cờ `--khong_model` để bộ cài nhẹ, không kèm SAM). Chỉ dựng lại trang giao diện: `python nguon\airlabel_src\build.py` (ra `nguon\airlabel.html`).
Các file đáng sửa: `nguon/airlabel_src/25_dqna_nhan_anh.js` (nhận ảnh, CSV, thống kê, đo GSD), `nguon/app/vo/*.cs` (vỏ và bộ cài), `nguon/app/app_server.py`.
Sửa `tai_lieu/nguon_anh.csv` rồi chạy `python tai_lieu/tao_nguon_anh_json.py`; làm mới bảng đường băng bằng `python tai_lieu/thi_nghiem/tao_duong_bang.py`.

## Lưu ý

- Bản trong kho này **chưa kiểm trên macOS**; chưa mở thử cửa sổ app thật (WebView2) cho bản 1.1.0, mới kiểm bằng trình duyệt headless và máy chủ đóng gói.
- Giấy phép các nguồn ảnh trong `tai_lieu/nguon_anh.csv` **chưa được xác minh lại**: đọc lại điều khoản từng nguồn trước khi công bố dữ liệu.
- Kho này không chứa dữ liệu ảnh, nhãn hay nhật ký làm việc của người dùng.
