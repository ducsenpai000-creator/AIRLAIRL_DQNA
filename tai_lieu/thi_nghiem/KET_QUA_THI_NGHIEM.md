# Kết quả thí nghiệm hiệu chuẩn (AirLabel DQNA 1.1.0)

Mỗi con số cố định trong công cụ (sai số mức D, ngưỡng các mã bất thường) đều có thí nghiệm đo tương ứng ở đây. Script nằm cùng thư mục, chạy lại được hoàn toàn; dữ liệu công khai (OurAirports) tự tải khi chạy. Ảnh sân bay dùng cho thí nghiệm C và D là 134 ảnh trong bộ ảnh mẫu của dự án (1,5–2 m/pixel).

## A. Sai số của mức D ("chọn sân bay") — `thi_nghiem_sai_so.py`

Khi chọn sân bay, app lấy tâm ảnh = tọa độ sân bay (ARP) trong OurAirports. Nếu ảnh thật được căn theo hệ đường băng thì sai số = khoảng cách từ ARP tới tâm hệ đường băng (trung bình các đường băng, trọng số theo chiều dài).

| | n | trung vị | p75 | p90 | p95 | p99 |
|---|---|---|---|---|---|---|
| Mọi sân bay có tọa độ hai đầu đường băng | 6.215 | **39 m** | 137 m | **287 m** | **439 m** | 980 m |
| Các sân bay (ICAO) trong bộ ảnh mở | 960 | 46 m | 158 m | 295 m | 408 m | 775 m |
| Sân bay loại 3 trong bảng của app | 1.094 | 90 m | 240 m | 473 m | 690 m | 1.294 m |

**Giá trị dùng trong công cụ:** `sai_so_m = 500` cho nguồn `san_bay` (làm tròn từ p95). Trước thí nghiệm giá trị này là 2000 m do tôi tự đặt, quá thô.

**Giả định và hạn chế:** ảnh được căn theo hệ đường băng. Ảnh căn theo nhà ga hoặc lệch tâm thì sai số lớn hơn. **Không đo trên bộ 998 ảnh mở**: bộ đó được tải căn tâm đúng tại ARP (`tai_chau_au.py`, `tai_naip.py`), nên sẽ cho sai số gần 0 một cách giả tạo.

## B. Sai số của chiều dài tham chiếu khi đo GSD bằng đường băng — `thi_nghiem_sai_so.py`

GSD = chiều dài thật ÷ chiều dài đo trên ảnh. Chiều dài thật lấy từ `length_ft` (OurAirports). So với khoảng cách trắc địa giữa hai đầu đường băng:

| Nhóm | n | lệch tương đối trung vị | p90 | p95 |
|---|---|---|---|---|
| Mọi đường băng có tọa độ hai đầu | 17.901 | **0,26%** | 2,55% | 7,58% |
| Đường băng từ 1.000 m | 11.871 | **0,26%** | **1,63%** | 4,91% |

Độ lệch có dấu trung vị chỉ +0,03%, tức không có thiên lệch hệ thống. Chỉ 36,9% đường băng có tọa độ hai đầu, nhưng công cụ chỉ cần chiều dài nên không bị ảnh hưởng. Đây mới là sai số của **dữ liệu tham chiếu**; sai số bấm chuột của người đo cộng thêm (đã thử trong app: bấm đúng thì lệch +0,2%, bấm ngắn 10% thì lệch +11,4%, khớp lý thuyết 11,1%).

**Hạn chế:** `length_ft` có thể gồm cả ngưỡng dịch chuyển hoặc dải dừng nên dài hơn phần mặt đường băng nhìn thấy; vì vậy nên đo các đường băng dài (từ 1 km) và so cả hai đường băng khi có.

## C. Ngưỡng T01 (ảnh trống) và T02 (ảnh mờ)

Chỉ số tính trên bản thu nhỏ cạnh dài 512 px: độ lệch chuẩn mức xám (T01 nếu < 4) và phương sai Laplacian (T02 nếu < 30).

| Tập | độ lệch chuẩn | độ nét (Laplacian) |
|---|---|---|
| 32 ảnh sân bay thật | 18,3 – 41,2 (trung vị 28,3) | 215 – 1.549 (trung vị 660) |
| Ảnh một màu (T01 thử) | 0 | 0 |
| Ảnh thật làm mờ Gaussian 14 px (T02 thử) | 28,8 | 1,3 |

Ngưỡng cách xa cả hai phía (ảnh thật thấp nhất 215, ảnh mờ 1,3, ngưỡng 30; ảnh thật thấp nhất 18, ngưỡng T01 là 4). 0/32 ảnh thật bị báo oan.

**Hạn chế:** chỉ có ảnh mờ và ảnh trống do chính tôi tạo làm mẫu dương, không có ảnh mờ thật có nhãn. Ảnh mặt nước, đồng ruộng, sa mạc vốn ít chi tiết có thể bị T02 báo (chưa thử); T02 là cảnh báo để người duyệt xem, không loại ảnh.

## D. Ngưỡng T07 (ảnh gần giống) — `thi_nghiem_t07.py`

Băm cảm nhận dHash 64 bit trên 60 ảnh sân bay thật. Cài đặt Python cho kết quả **trùng 0/64 bit** với băm do app tính trên cùng ảnh (ba ảnh kiểm tra), nên kết quả áp dụng đúng cho app.

- **Khác cảnh:** 1.770 cặp ảnh khác nhau, khoảng cách nhỏ nhất **18**, p1 = 22, trung vị 31.
- **Cùng cảnh sau biến đổi** (tỉ lệ còn trong ngưỡng):

| Ngưỡng | cặp khác cảnh bị nhầm | JPEG q50 | thu nhỏ 50% | cắt 1% viền | cắt 3% viền | cắt 6% viền |
|---|---|---|---|---|---|---|
| 4 (cũ) | 0 | 100% | 100% | 86,7% | 21,7% | 0% |
| **8 (đang dùng)** | **0** | 100% | 100% | 100% | **80,0%** | 6,7% |
| 12 | 0 | 100% | 100% | 100% | 96,7% | 40,0% |

JPEG q50–q95, thu nhỏ, làm mờ nhẹ, đổi sáng ±15% đều có khoảng cách ≤ 2. Chọn **ngưỡng 8**: cách cặp khác cảnh gần nhất 10 bit, bắt được phần lớn ảnh bị cắt viền nhẹ.

**Hạn chế:** không bắt được ảnh bị cắt nhiều (từ 6% viền), xoay hoặc lật. Hai ảnh cùng sân bay chụp khác ngày có thể khác băm nhiều (cảnh đổi). Mẫu chỉ gồm ảnh sân bay nên không nói được về ảnh miền khác.

## E. Ảnh rất lớn

Ảnh TIF trên 64 triệu pixel không thu nhỏ cả ảnh (tốn bộ nhớ và thời gian) mà đọc cửa sổ giữa ảnh 4096×4096 px rồi thu nhỏ; băm có tiền tố `v` và chỉ so với băm cùng dạng. Thử trên `NAIP_0127.tif` (13.834×13.779 px, 190 triệu pixel, 4 kênh, 430 MB): tính chỉ số, tra sân bay và nhận ảnh xong trong khoảng 10–13 giây. Chỉ số của ảnh lớn không so sánh trực tiếp được với ảnh nhỏ (khác tỉ lệ thu nhỏ), nên ghi chú trong sổ nêu rõ ảnh được tính theo vùng giữa.
