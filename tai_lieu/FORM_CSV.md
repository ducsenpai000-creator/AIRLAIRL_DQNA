# Form CSV của AirLabel DQNA (`dqna_anh.csv`)

Một dòng cho mỗi ảnh nhận vào (kể cả ảnh không đọc được). Mã hóa UTF-8 có BOM, ngăn cách bằng dấu phẩy, ô có dấu phẩy hoặc ngoặc kép được đặt trong ngoặc kép. **9 cột đầu trùng `anh_gsd_duoi_1m.csv`** của bộ ảnh mở để nối chung hai bảng. Từ bản 1.1.0 có **48 cột**; cột `ghi_chu` luôn ở cuối.

| # | Cột | Ý nghĩa | Giá trị / định dạng |
|---|---|---|---|
| 1 | `image_id` | Mã ảnh, cũng là tên file `.tif` | Chữ, số, `_`, `-` (mặc định lấy từ tên file; hoặc `TIỀN_TỐ_0001`) |
| 2 | `loai` | Loại sân bay | 1, 2, 3 hoặc trống |
| 3 | `ma_icao` | Mã ICAO sân bay gần tâm ảnh (tra ngoại tuyến từ OurAirports) | VD `LFAB`, trống nếu sân bay không có mã |
| 4 | `ten_goc` | Tên file gốc khi nhận | |
| 5 | `x_px` | Chiều rộng ảnh | pixel |
| 6 | `y_px` | Chiều cao ảnh | pixel |
| 7 | `bands` | Số kênh của file `.tif` cuối | |
| 8 | `gsd_m` | Độ phân giải mặt đất trung bình | m/pixel (4 chữ số thập phân) |
| 9 | `epsg` | Mã hệ tọa độ | số EPSG, hoặc `TUY:…` nếu hệ tự định nghĩa trong file |
| 10 | `dinh_dang_goc` | Đuôi file gốc | `tif`, `jpg`, `png`, `jp2`… |
| 11 | `kich_thuoc_goc_byte` | Kích thước file gốc | byte |
| 12 | `sha256_goc` | Mã băm SHA-256 của file gốc (bỏ qua nếu file lớn hơn 256 MB) | dùng phát hiện trùng |
| 13 | `chuyen_doi` | Cách xử lý file | `giu_nguyen` · `chuyen_sang_tif` · `khong_chuyen_duoc` |
| 14 | `trang_thai_metadata` | Tình trạng metadata | `day_du` · `da_bo_sung` (lấy thêm từ file đi kèm, EXIF, nhập tay, sân bay hoặc định vị tay) · `thieu_toa_do` · `khong_doc_duoc` |
| 15 | `nguon_metadata` | Nơi lấy tọa độ | `tif` · `world_file` · `aux_xml` · `prj` · `exif_gps` · `san_bay` · `nhap_tay` · `georef` |
| 16 | `bit` | Số bit mỗi kênh của `.tif` cuối | 8 khi đã chuyển |
| 17 | `he_toa_do` | Tên hệ tọa độ | VD `WGS 84 / UTM 31N` |
| 18–19 | `goc_trai_tren_x`, `goc_trai_tren_y` | Tọa độ góc trên-trái | đơn vị của hệ |
| 20–21 | `tam_lat`, `tam_lon` | Tâm ảnh theo WGS84 | độ thập phân |
| 22 | `ten_san_bay` | Sân bay gần tâm ảnh nhất | |
| 23 | `quoc_gia` | Mã quốc gia ISO | VD `FR` |
| 24 | `nha_cung_cap` | Nguồn ảnh | nhập ở thông tin lô; khớp bảng `nguon_anh.csv` thì tự điền giấy phép |
| 25 | `ngay_chup` | Ngày chụp | `YYYY`, `YYYY-MM` hoặc `YYYY-MM-DD` (lấy từ EXIF nếu có) |
| 26 | `cam_bien` | Cảm biến / máy chụp | nhập hoặc lấy từ EXIF (hãng + model) |
| 27 | `giay_phep` | Giấy phép sử dụng | |
| 28 | `nguoi_nhan` | Người kiểm duyệt nhận ảnh | |
| 29 | `ngay_nhan` | Ngày nhận (giờ máy) | `YYYY-MM-DD` |
| 30 | `tep_tif` | Tên file `.tif` cuối | `<image_id>.tif` |
| 31 | `trang_thai_gan` | Trạng thái gán nhãn **tại lúc xuất** | `Đang gán`, `Đã chốt`, `Cần sửa`, `AI gán` |
| 32 | `so_nhan` | Số vùng nhãn **tại lúc xuất** | |
| 33 | `muc_toa_do` | **Mức tin cậy của tọa độ** (bảng dưới) | `A` `B` `C` `D` `E`; trống nếu không đọc được |
| 34 | `sai_so_m` | Sai số tọa độ, mét | B: RMSE đo được; `san_bay`: 500 (hiệu chuẩn, xem `thi_nghiem/KET_QUA_THI_NGHIEM.md`); C: 100 (ước lượng, không đo); A và D nhập tay: trống |
| 35 | `nguon_gsd` | Nơi lấy GSD | `file` · `georef` · `nhap_tay` |
| 36 | `hang_gsd` | **Hạng GSD**, tính từ `gsd_m` lúc xuất (cận dưới tính vào hạng) | `sieu_net` 0,2–1 m · `net` 1–1,5 m · `trung_binh` 1,5–2,5 m · `out_net` từ 2,5 m; trống nếu chưa có GSD |
| 37 | `gsd_uoc_luong_m` | **GSD ước lượng** bằng mô hình (tối đa 5 mảnh ở độ phân giải gốc), m/pixel. **Chỉ tham khảo, không thay `gsd_m`**; trống nếu ảnh quá nhỏ, gần như phẳng hoặc không đọc được |
| 38 | `gsd_uoc_mo_hinh` | Mô hình đã đưa ra con số ở cột trước | `lai` = mô hình lớn (sai số trung vị khoảng 13%, ảnh gốc khoảng 22%) · `nhe` = mô hình nhẹ (khoảng 40%) |
| 39 | `bat_thuong` | **Mã bất thường**, ngăn cách bằng `;` (bảng dưới) | VD `T01;T08`; trống nếu không có |
| 40 | `do_lech_chuan` | Độ lệch chuẩn mức xám (bản thu nhỏ 512 px) | 0–255; trống nếu không tính được |
| 41 | `do_net` | Độ nét = phương sai Laplacian (bản thu nhỏ 512 px) | số càng thấp càng mờ |
| 42 | `khoang_cach_san_bay_km` | Khoảng cách từ tâm ảnh tới sân bay gần nhất | km; trống nếu tọa độ giả hoặc chưa có |
| 43 | `phash` | Băm cảm nhận dHash 64 bit (16 ký tự hex) để tìm ảnh gần giống | tiền tố `v` = tính trên vùng giữa ảnh (ảnh trên 64 triệu pixel) |
| 44 | `gsd_duong_bang_m` | GSD đo bằng đường băng (kiểm tra chéo) | m/pixel; trống nếu chưa đo |
| 45 | `lech_gsd_pct` | Lệch của số đo trên so với `gsd_m`, % | tính lại khi `gsd_m` đổi |
| 46 | `nhay_cam` | Khu vực nhạy cảm do người duyệt đánh dấu | `quan_su` · `han_che` · trống |
| 47 | `thieu` | Các trường còn thiếu, ngăn cách bằng `;` | `toa_do`, `ngay_chup`, `cam_bien`, `nha_cung_cap`, `giay_phep`. **Tính lại lúc xuất** |
| 48 | `ghi_chu` | Ghi chú / lỗi | nguồn tọa độ, lý do không đọc được, ảnh gần giống ảnh nào, đo GSD đường băng nào… |

## Mức tin cậy của tọa độ (`muc_toa_do`)

| Mức | Nguồn (`nguon_metadata`) | Ý nghĩa | Làm tiếp để nâng mức |
|---|---|---|---|
| A | `tif`, `world_file`, `aux_xml`, `prj` | Tọa độ có sẵn trong file hoặc file đi kèm (cũng tính A khi file đã có tọa độ, người nhận chỉ nhập thêm EPSG) | — |
| B | `georef` | Định vị tay bằng điểm đối chiếu với bản đồ nền (nút Định vị ảnh); `sai_so_m` là RMSE | Thêm điểm ở các góc ảnh để RMSE có ý nghĩa (2 điểm thì RMSE luôn bằng 0) |
| C | `exif_gps` | EXIF GPS của máy chụp: biết vị trí máy, không biết hướng và phạm vi ảnh | Định vị tay (B) |
| D | `san_bay`, `nhap_tay` | Chọn sân bay (tâm ảnh lấy theo tâm sân bay) hoặc nhập tay | Định vị tay (B) |
| E | (trống) | Nhận không có tọa độ (`thieu_toa_do`) | Định vị tay (B) |

Thống kê không gian chỉ nên dùng ảnh mức A–B; thống kê về nhãn dùng được mọi mức.

## Mã bất thường (`bat_thuong`)

Ảnh có mã **vẫn được nhận**, mã chỉ để người duyệt xem. Ngưỡng và căn cứ hiệu chuẩn: `thi_nghiem/KET_QUA_THI_NGHIEM.md`.

| Mã | Ý nghĩa | Cách phát hiện | Mức |
|---|---|---|---|
| T01 | Ảnh trống hoặc đồng nhất | độ lệch chuẩn mức xám < 4 | cần xem |
| T02 | Ảnh mờ, rất ít chi tiết | phương sai Laplacian < 30 | cần xem |
| T03 | GSD từ 1 m trở lên (ngoài chuẩn bộ ảnh) | `gsd_m` ≥ 1 | cần xem |
| T04 | Tâm ảnh cách sân bay gần nhất quá xa | khoảng cách > bán kính ảnh + 5 km | cần xem |
| T05 | Tọa độ giả (không phải vị trí thật) | UTM 48N, đúng 1000 m × 1000 m | cần xem |
| T06 | Định dạng nén mất dữ liệu | jpg, webp, avif | chỉ thông tin |
| T07 | Gần giống một ảnh đã nhận | dHash, khoảng cách Hamming ≤ 8 | cần xem |
| T08 | Tên sân bay gợi ý khu vực quân sự | tên có "Air Force Base", "Naval", "Army", "base aérienne"… | cần xem, có thể đánh dấu `nhay_cam` |

Ảnh TIF trên 64 triệu pixel: chỉ số tính trên cửa sổ giữa ảnh 4096×4096 px (ghi trong `ghi_chu`).

## Quy tắc đang áp dụng
- Ảnh trùng SHA-256 với ảnh đã nhận thì bỏ qua, không thêm dòng.
- Ảnh không đọc được (kể cả file rỗng) vẫn có dòng (`khong_doc_duoc`). Nhận lại đúng file đó (cùng tên và cỡ) thì dùng lại dòng cũ.
- Định vị tay hoặc bỏ định vị tự cập nhật dòng tương ứng (lên mức B, hoặc trở về đúng như lúc nhận); `lech_gsd_pct` được tính lại.
- `nhay_cam` chọn theo từng lô khi nhận ảnh (không nhớ sang lô sau) hoặc sửa từng ảnh trong Sổ nhận ảnh.
- Chưa có: cập nhật ngược từ file CSV chỉnh tay; lịch sử phiên bản của sổ.

## Thư mục khi lưu ra (nút "Lưu thư mục từng ảnh + CSV…")

```
<thư mục đã chọn>/
├ dqna_anh.csv                đầy đủ, mọi ảnh
├ dqna_anh_cong_khai.csv      để chia sẻ: bỏ ảnh nhạy cảm; ảnh mức C (EXIF) bị xóa tọa độ
├ nguon_anh_su_dung.csv       nguồn đã dùng, giấy phép, câu ghi nguồn, số ảnh; nguồn chưa khớp được nêu riêng
├ <mã ảnh>/
│  ├ goc/      file gốc nguyên vẹn + file tọa độ đi kèm; trống nếu file nhận vào đã là GeoTIFF
│  ├ image/    <mã ảnh>.tif (ảnh đã định vị tay thì ghi lại GeoTIFF với tọa độ mới)
│  ├ label/    nhãn đang có ở dạng GeoJSON tọa độ pixel (gói nhãn V2 đầy đủ xuất ở tab Xuất sau khi chốt ảnh)
│  └ meta/     <mã ảnh>.json: đúng dòng CSV của ảnh, kèm danh sách file gốc
└ han_che/<mã ảnh>/…          cùng cấu trúc, dành riêng cho ảnh đánh dấu nhạy cảm
```
Ảnh không đọc được chỉ có trong CSV, không có thư mục riêng.

## Hạng GSD (`hang_gsd`)
Tính từ `gsd_m` lúc xuất CSV (không lưu cố định trong sổ), nên đổi GSD (định vị tay, nhập lại) thì hạng đổi theo. Mốc do người dùng chốt (lần 2, thay mốc 0,6 / 1 / 2 m); cận dưới tính vào hạng, cận trên thì không.

| Giá trị | Tên hiển thị | GSD (m/pixel) |
|---|---|---|
| `sieu_net` | Siêu nét | từ 0,2 đến dưới 1 (nhỏ hơn 0,2 vẫn là siêu nét) |
| `net` | Nét | từ 1 đến dưới 1,5 |
| `trung_binh` | Trung bình | từ 1,5 đến dưới 2,5 |
| `out_net` | Out nét | từ 2,5 trở lên |

Trống nếu ảnh chưa có GSD. Hạng đo độ phân giải mặt đất, không phải độ mờ do lấy nét (độ mờ xem mã T02 và cột `do_net`). Mã T03 (GSD từ 1 m trở lên, ngoài chuẩn bộ ảnh) vẫn tính riêng.


Từ bản 1.12.0, `giay_phep` không còn là trường bắt buộc: không nằm trong `thieu`, không có ô nhập; chỉ tự điền khi nhà cung cấp khớp bảng nguồn.
