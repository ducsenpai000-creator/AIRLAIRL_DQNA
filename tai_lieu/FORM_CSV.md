# Form CSV của AirLabel DQNA (`dqna_anh.csv`)

Từ bản 1.19.0: app tự ghi đè một file duy nhất `Documents\AirLabel DQNA\dqna_anh.csv` mỗi khi dữ liệu đổi (dòng theo thứ tự nhận ảnh). Đã bỏ các cột mức tin cậy tọa độ và mã bất thường, bỏ nút xuất CSV và lưu thư mục.

Một dòng cho mỗi ảnh nhận vào (kể cả ảnh không đọc được). Mã hóa UTF-8 có BOM, ngăn cách bằng dấu phẩy, ô có dấu phẩy hoặc ngoặc kép được đặt trong ngoặc kép. **9 cột đầu trùng `anh_gsd_duoi_1m.csv`** của bộ ảnh mở để nối chung hai bảng. Từ bản 1.1.0 có **42 cột**; cột `ghi_chu` luôn ở cuối.

| # | Cột | Ý nghĩa | Giá trị / định dạng |
|---|---|---|---|
| 1 | `image_id` | Mã ảnh, cũng là tên file `.tif` | Chữ, số, `_`, `-` (mặc định lấy từ tên file; hoặc `TIỀN_TỐ_0001`) |
| 2 | `loai` | Loại sân bay | 1, 2, 3 hoặc trống |
| 3 | `ma_icao` | Mã ICAO sân bay gần tâm ảnh (tra ngoại tuyến từ OurAirports) | VD `LFAB`, trống nếu sân bay không có mã · `NaN` khi chưa có |
| 4 | `ten_goc` | Tên file gốc khi nhận | |
| 5 | `x_px` | Chiều rộng ảnh | pixel |
| 6 | `y_px` | Chiều cao ảnh | pixel |
| 7 | `bands` | Số kênh của file `.tif` cuối | |
| 8 | `gsd_m` | Độ phân giải mặt đất trung bình | m/pixel (4 chữ số thập phân) |
| 9 | `epsg` | Mã hệ tọa độ | số EPSG, hoặc `TUY:…` nếu hệ tự định nghĩa trong file · `NaN` khi chưa có |
| 10 | `dinh_dang_goc` | Đuôi file gốc | `tif`, `jpg`, `png`, `jp2`… |
| 11 | `kich_thuoc_goc_byte` | Kích thước file gốc | byte |
| 12 | `sha256_goc` | Mã băm SHA-256 của file gốc (bỏ qua nếu file lớn hơn 256 MB) | dùng phát hiện trùng |
| 13 | `chuyen_doi` | Cách xử lý file | `giu_nguyen` · `chuyen_sang_tif` · `khong_chuyen_duoc` |
| 14 | `trang_thai_metadata` | Tình trạng metadata | `day_du` · `da_bo_sung` (lấy thêm từ file đi kèm, EXIF, nhập tay, sân bay hoặc định vị tay) · `thieu_toa_do` · `khong_doc_duoc` |
| 15 | `nguon_metadata` | Nơi lấy tọa độ | `tif` · `world_file` · `aux_xml` · `prj` · `exif_gps` · `san_bay` · `nhap_tay` · `georef` |
| 16 | `bit` | Số bit mỗi kênh của `.tif` cuối | 8 khi đã chuyển |
| 17 | `he_toa_do` | Tên hệ tọa độ | VD `WGS 84 / UTM 31N` |
| 18–19 | `goc_trai_tren_x`, `goc_trai_tren_y` | Tọa độ góc trên-trái | đơn vị của hệ |
| 20–21 | `tam_lat`, `tam_lon` | Tâm ảnh theo WGS84 | độ thập phân; ảnh chưa có tọa độ: số ngẫu nhiên kèm chữ `(giả)` ngay sau số, `nguon_metadata` = `ngau_nhien` |
| 22 | `ten_san_bay` | Sân bay gần tâm ảnh nhất | · `NaN` khi chưa có |
| 23 | `quoc_gia` | Mã quốc gia ISO | VD `FR` |
| 24 | `nha_cung_cap` | Nguồn ảnh | mặc định `NaN`; chỉ ghi tên khi có nguồn |
| 25 | `ngay_chup` | Ngày chụp | `YYYY`, `YYYY-MM` hoặc `YYYY-MM-DD` (lấy từ EXIF nếu có); mặc định `NaN` khi chưa rõ |
| 26 | `cam_bien` | Cảm biến / máy chụp | nhập hoặc lấy từ EXIF (hãng + model); mặc định `NaN` khi chưa rõ |
| 27 | `giay_phep` | Giấy phép sử dụng | |
| 28 | `nguoi_nhan` | Người kiểm duyệt nhận ảnh | |
| 29 | `ngay_nhan` | Ngày nhận (giờ máy) | `YYYY-MM-DD` |
| 30 | `tep_tif` | Tên file `.tif` cuối | `<image_id>.tif` |
| 31 | `trang_thai_gan` | Trạng thái gán nhãn **tại lúc xuất** | `Đang gán`, `Đã chốt`, `Cần sửa`, `AI gán` |
| 32 | `so_nhan` | Số vùng nhãn **tại lúc xuất** | |
| 33 | `nguon_gsd` | Nơi lấy GSD | `file` · `georef` · `nhap_tay` |
| 34 | `hang_gsd` | **Hạng GSD**, tính từ `gsd_m` lúc xuất (cận dưới tính vào hạng) | `sieu_net` dưới 0,6 m · `net` 0,6–1,5 m · `trung_binh` 1,5–5 m · `ngoai_pham_vi` trên 5 m; trống nếu chưa có GSD |
| 35 | `gsd_uoc_luong_m` | **GSD ước lượng** bằng mô hình (tối đa 5 mảnh ở độ phân giải gốc), m/pixel. **Chỉ tham khảo, không thay `gsd_m`**; trống nếu ảnh quá nhỏ, gần như phẳng hoặc không đọc được |
| 36 | `gsd_uoc_mo_hinh` | Mô hình đã đưa ra con số ở cột trước | `lai` = mô hình lớn (sai số trung vị khoảng 13%, ảnh gốc khoảng 22%) · `nhe` = mô hình nhẹ (khoảng 40%) |
| 37 | `gsd_uoc_sai_so_m` | Sai số dự kiến của GSD ước lượng (± m/pixel) | Mức lớn hơn giữa sai số trung vị của mô hình trên ảnh gốc (22% với `lai`, 55% với `nhe`) và độ lệch giữa các mảnh của ảnh; không phải sai số đo được so với GSD thật |
| 38 | `khoang_cach_san_bay_km` | Khoảng cách từ tâm ảnh tới sân bay gần nhất | km; trống nếu tọa độ giả hoặc chưa có |
| 39 | `gsd_duong_bang_m` | GSD đo bằng đường băng (kiểm tra chéo) | m/pixel; trống nếu chưa đo |
| 40 | `lech_gsd_pct` | Lệch của số đo trên so với `gsd_m`, % | tính lại khi `gsd_m` đổi |
| 41 | `khu_vuc` | Loại khu vực | `dan_su` (mặc định) · `quan_su` · `NaN` |
| 42 | `thieu` | Các trường còn thiếu, ngăn cách bằng `;` | `toa_do`, `ngay_chup`, `cam_bien`, `nha_cung_cap`, `giay_phep`. **Tính lại lúc xuất** |
| 43 | `ghi_chu` | Ghi chú / lỗi | nguồn tọa độ, lý do không đọc được, ảnh gần giống ảnh nào, đo GSD đường băng nào… |

## Quy tắc đang áp dụng
- Ảnh trùng SHA-256 với ảnh đã nhận thì bỏ qua, không thêm dòng.
- Ảnh không đọc được (kể cả file rỗng) vẫn có dòng (`khong_doc_duoc`). Nhận lại đúng file đó (cùng tên và cỡ) thì dùng lại dòng cũ.
- Định vị tay hoặc bỏ định vị tự cập nhật dòng tương ứng (lên mức B, hoặc trở về đúng như lúc nhận); `lech_gsd_pct` được tính lại.
- `khu_vuc` chọn theo từng lô khi nhận ảnh (không nhớ sang lô sau) hoặc sửa từng ảnh trong Sổ nhận ảnh.
- Chưa có: cập nhật ngược từ file CSV chỉnh tay; lịch sử phiên bản của sổ.

## Hạng GSD (`hang_gsd`)
Tính từ `gsd_m` lúc xuất CSV (không lưu cố định trong sổ), nên đổi GSD (định vị tay, nhập lại) thì hạng đổi theo. Mốc do người dùng chốt (lần 3, thay mốc 1 / 1,5 / 2,5 m); cận dưới tính vào hạng, cận trên thì không, riêng 5 m vẫn là trung bình.

| Giá trị | Tên hiển thị | GSD (m/pixel) |
|---|---|---|
| `sieu_net` | Siêu nét | dưới 0,6 |
| `net` | Nét | từ 0,6 đến dưới 1,5 |
| `trung_binh` | Trung bình | từ 1,5 đến 5 (gồm 5) |
| `ngoai_pham_vi` | Ngoài phạm vi | trên 5 (vẫn được nhận và gán nhãn) |

Trống nếu ảnh chưa có GSD. Hạng đo độ phân giải mặt đất, không phải độ mờ do lấy nét.


Từ bản 1.12.0, `giay_phep` không còn là trường bắt buộc: không nằm trong `thieu`, không có ô nhập; chỉ tự điền khi nhà cung cấp khớp bảng nguồn.
