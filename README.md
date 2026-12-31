# AirLabel DQNA

Công cụ chuẩn bị và gán nhãn bộ ảnh sân bay (viễn thám): nhận ảnh nhiều định dạng, chuyển về `.tif`, bổ sung metadata, ước lượng GSD, gán nhãn và xuất dữ liệu. Phát triển từ AirLabel 2.0.3.

## Tải nhanh (Windows 10/11, 64 bit)

### ➜ [Tải bộ cài AirLabel_DQNA_Windows.exe](https://raw.githubusercontent.com/ducsenpai000-creator/AIRLAIRL_DQNA/tai-ve/AirLabel_DQNA_Windows.exe) (khoảng 100 MB)

1. Chạy file vừa tải, không cần quyền quản trị. Bộ cài chưa được ký số nên Windows SmartScreen có thể cảnh báo: chọn **More info → Run anyway**.
2. Mở app. Nếu máy có GPU chạy được mô hình ước lượng GSD, app **yêu cầu tải mô hình** (khoảng 490 MB, tải một lần, cần Internet) rồi mới dùng được. Máy không chạy được thì app dùng mô hình nhẹ.

Từ bản 1.26.0, mỗi khi có bản mới, app hiện thông báo lúc mở: bấm **Cập nhật ngay** là xong, dữ liệu giữ nguyên. Ai đang dùng bản cũ hơn 1.26.0 cần tải bộ cài và cài đè **một lần**.

Mã băm SHA-256 của các file tải về: [SHA256.txt](https://github.com/ducsenpai000-creator/AIRLAIRL_DQNA/blob/tai-ve/SHA256.txt).

## Hai tab

- **Chuẩn bị dữ liệu:** nhận tif, jpg, png, bmp, gif, webp, avif (kèm .tfw, .prj) và chuyển về `.tif`; mã ảnh là số thứ tự; mọi ảnh thêm vào đều sang ngay tab Gán nhãn. Màn hình chính là bảng số CSV: bấm thẻ số liệu trên cùng để lọc, tích chọn nhiều ảnh để xóa, bấm một dòng để mở ảnh (xem đúng pixel) và bổ sung thông tin. Trong thư mục bạn chọn (mặc định `Documents\AirLabel DQNA`) có `dqna_anh.csv` và mỗi ảnh một thư mục gồm ảnh `.tif` cùng metadata; xóa ảnh thì xóa luôn thư mục của ảnh. Ảnh chưa rõ ngày chụp, cảm biến, nhà cung cấp, EPSG, ICAO ghi `NaN`. GSD ước lượng hiện kèm sai số dự kiến (±).
- **Gán nhãn:** 16 lớp (và Ignore, ranh giới sân bay), vẽ vùng và khung xoay, hỗ trợ bằng SAM 2.1; tab Kiểm tra QC để kiểm tra chồng lấn, QC và xuất gói V2. Khoanh ranh giới, đường băng, đường lăn, sân đỗ, đường giao thông (và tùy chọn máy bay, xe) bằng model ROI hai pha v3.1 (SatlasPretrain Swin-B và HRNet-W32, ONNX) chạy GPU (DirectML) hoặc CPU; model, thư viện (SciPy, Shapely, GEOS) và Python chạy model tải một lần (khoảng 480 MB) từ kho này khi mở app.

## Lưu ý: tọa độ giả

Ảnh chưa có tọa độ (và không có GPS trong EXIF) được tool **tự điền vĩ độ, kinh độ ngẫu nhiên**, có chữ `(giả)` ngay sau số và `nguon_metadata` = `ngau_nhien` trong CSV. Đây không phải vị trí thật: hãy lọc bỏ các dòng này trước khi phân tích theo vị trí.

## Ước lượng GSD

| Mô hình | Thành phần | Sai số tương đối trung vị (đánh giá chéo) |
|---|---|---|
| Lớn (WebGPU, shader-f16) | CLIP ViT-B/16 + DINOv2-base + DINOv2-base-registers + đầu Ridge | 12,6% (ảnh gốc 21,8%) |
| Nhẹ (mọi máy) | đặc trưng FFT + biên, mạng nhỏ | khoảng 40% |

Chỉ chạy khi ảnh không có GSD thật, hiển thị là **GSD (ước lượng)**. Kết quả **chỉ để tham khảo**. Chi tiết và hạn chế: `tai_lieu/uoc_luong_gsd/`.

## Giấy phép thành phần

- Mô hình ước lượng GSD dùng trọng số CLIP (OpenAI, MIT) và DINOv2 (Meta, Apache 2.0): xem `LICENSES.md` ở nhánh `tai-ve`.
- Phần nhận máy bay, xe là bộ phát hiện khung xoay theo bộ lớp của DOTA; bộ ảnh DOTA chỉ cho dùng vào mục đích học thuật.
- SAM 2.1 (Meta, Apache 2.0); font Manrope, Space Grotesk, IBM Plex (SIL OFL 1.1); bảng sân bay OurAirports (phạm vi công cộng).
- Ảnh bạn đưa vào theo giấy phép của nguồn ảnh: xem `tai_lieu/DAO_DUC_DU_LIEU.md`.

## Hạn chế

- Bản macOS chưa được kiểm tra.
- Đầu hồi quy của mô hình ước lượng được khớp trên ảnh trực giao; ảnh chụp xiên cho số không có ý nghĩa.

## Dựng từ mã nguồn

`python nguon/airlabel_src/build.py` dựng trang; `python nguon/app/dong_goi_app.py <thư_mục_ra>` đóng gói bộ cài (cần Python 3.12 đóng gói và `csc.exe`, đặt biến `DQNA_PYTHON312`, `DQNA_BIN`).
