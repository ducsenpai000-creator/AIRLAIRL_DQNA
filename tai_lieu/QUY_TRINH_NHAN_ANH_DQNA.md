# Quy trình nhận ảnh của bên kiểm duyệt: đã làm và còn thiếu

Nguyên văn yêu cầu (áp dụng riêng cho bên kiểm duyệt):
- Nhận ảnh: nhận tất cả loại định dạng ảnh -> tự chuyển về `.tif` -> nếu ảnh có đầy đủ metadata thì giữ, không đủ thì tự bổ sung.
- Sau khi nhận đủ ảnh -> lấy metadata ảnh đó và lưu vào CSV -> tự tạo 1 folder riêng (trong đó chứa ảnh, nhãn, …).

## Đã làm trong AirLabel DQNA 1.0.0

| Bước | Trạng thái | Ghi chú |
|---|---|---|
| Nhận mọi định dạng ảnh | Một phần | Nhận được: TIF/TIFF, JPG, PNG, BMP, GIF, WebP, AVIF (trình duyệt giải mã). Thả file, thư mục (kể cả cây thư mục con) hoặc zip. **Chưa**: JPEG 2000, ECW, MrSID, HEIC, ERDAS IMG, NITF (chỉ ghi sổ `khong_doc_duoc` kèm hướng dẫn chuyển bằng QGIS/GDAL) |
| Tự chuyển về `.tif` | Đã làm | GeoTIFF 8 bit RGB không nén; GeoTIFF đủ tọa độ giữ nguyên file |
| Kiểm tra metadata đủ hay thiếu | Đã làm | Đủ = có tọa độ góc/tỉ lệ pixel và hệ tọa độ |
| Tự bổ sung metadata | Đã làm | Tự lấy từ `.tfw/.wld/.jgw/.pgw…`, `.prj`, `.aux.xml`, EXIF GPS; còn thiếu thì hỏi (tâm + GSD, hoặc góc + EPSG), hoặc nhận không tọa độ để Định vị ảnh sau |
| Mã ảnh | Đã làm | Giữ tên file, hoặc tiền tố + số tăng dần; tự tránh trùng mã |
| Phát hiện trùng | Đã làm | SHA-256 file gốc (file ≤ 256 MB) |
| Lấy metadata lưu CSV | Đã làm | `dqna_anh.csv`, 45 cột (xem `FORM_CSV.md`); tự tra ICAO, tên sân bay, quốc gia, GSD, tâm ảnh |
| Mức tin cậy tọa độ | Đã làm (1.1.0) | Cột `muc_toa_do` A–E, `sai_so_m`, `nguon_gsd`, `thieu` (xem `FORM_CSV.md`) |
| Chọn sân bay khi thiếu tọa độ | Đã làm (1.1.0) | Ô tìm ICAO/IATA/tên trong hộp thoại nhận ảnh, mức D |
| Định vị tay cập nhật sổ | Đã làm (1.1.0) | Định vị ảnh xong dòng lên mức B kèm RMSE; bỏ định vị thì về như lúc nhận |
| Giữ file gốc | Đã làm (1.1.0) | Ảnh phải chuyển sang `.tif`: file gốc và file tọa độ đi kèm được giữ trong kho |
| Thư mục riêng cho mỗi ảnh | Đã làm (1.1.0) | "Lưu thư mục từng ảnh + CSV…": `<ID>/goc, image, label, meta` + `dqna_anh.csv` |
| Kiểm tra chất lượng khi nhận | Đã làm (1.1.0) | Mã T01–T08 (trống, mờ, GSD, xa sân bay, tọa độ giả, nén mất dữ liệu, gần giống, gợi ý quân sự); ngưỡng hiệu chuẩn ở `thi_nghiem/KET_QUA_THI_NGHIEM.md` |
| Thống kê và trực quan | Đã làm (1.1.0) | Hộp thoại Thống kê + `dqna_thong_ke.csv`; notebook `phan_tich/phan_tich_dqna.ipynb` |
| Kiểm tra chéo GSD | Đã làm (1.1.0) | Đo GSD bằng đường băng; cột `gsd_duong_bang_m`, `lech_gsd_pct` |
| Giấy phép và khu vực nhạy cảm | Đã làm (1.1.0) | `nguon_anh.csv` (chưa xác minh lại), cột `nhay_cam`, `han_che/`, CSV công khai; xem `DAO_DUC_DU_LIEU.md` |

## Còn thiếu (làm đợt sau)

1. `layers/` và nhãn dạng shapefile trong thư mục từng ảnh (hiện `label/` chỉ có GeoJSON pixel; gói nhãn V2 đầy đủ xuất ở tab Xuất sau khi chốt).
2. **Luồng duyệt**: nhận về → đang duyệt → đạt / trả lại (`Can_sua`), nhận xét theo từng lỗi, lịch sử phiên bản của gói.
3. **Nhật ký ai làm gì, khi nào** (audit log) và kiểm toàn vẹn bằng mã băm cho cả gói nhãn.
4. **Gộp gói nhãn** từ nhiều người gán, xử lý xung đột cùng một ảnh.
5. **Chuẩn hóa chuyển đổi**: TIFF nén (Deflate/LZW) và BigTIFF/ô cho ảnh rất lớn; giữ 16 bit và nhiều kênh khi bổ sung tọa độ.
6. **Định dạng còn lại**: bộ giải mã JPEG 2000 (JavaScript) hoặc gọi GDAL nếu máy có; HEIC.
7. **Chốt dữ liệu cuối**: xuất mặt nạ theo quy ước (0 = NoData, 27 = Ignore, 28 = VungNen), chia tập huấn luyện / kiểm định / thử.
8. **Xác minh lại giấy phép** từng nguồn trong `nguon_anh.csv`; nhật ký đánh dấu nhạy cảm; phân quyền thư mục `han_che/`.
9. **Chất lượng ảnh**: T02 chưa thử trên ảnh nước, đồng ruộng, sa mạc (ít chi tiết tự nhiên); T07 không bắt ảnh cắt nhiều, xoay, lật.
10. **Bản macOS** của AirLabel DQNA; **dựng lại bộ cài** 1.1.0.
