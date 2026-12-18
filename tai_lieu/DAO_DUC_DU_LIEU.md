# Đạo đức dữ liệu và khu vực nhạy cảm

Tài liệu này mô tả **cơ chế công cụ cung cấp** và **quy tắc đề xuất** cho dự án. Quyết định cuối cùng (ảnh nào là nhạy cảm, nguồn nào dùng được, được công bố gì) thuộc người phụ trách dự án, không phải công cụ. Đây không phải tư vấn pháp lý: giấy phép nêu dưới đây chưa được xác minh lại (xem mục 2).

## 1. Nguyên tắc
1. **Nguồn minh bạch:** mọi ảnh phải ghi được nhà cung cấp và giấy phép (`nha_cung_cap`, `giay_phep`). Ảnh thiếu một trong hai được đánh dấu trong cột `thieu`.
2. **Chỉ dùng ảnh được phép dùng lại.** Ảnh chụp màn hình từ bản đồ trực tuyến (Google, Bing, Esri World Imagery…) thường không được phép dùng lại hay công bố. Hộp thoại nhận ảnh cảnh báo khi tên nguồn gợi ý điều này; cảnh báo không chặn, người nhận tự chịu trách nhiệm xác minh.
3. **Ghi nguồn đúng yêu cầu** khi công bố: `nguon_anh_su_dung.csv` (xuất cùng thư mục) liệt kê nguồn đã dùng, giấy phép, câu ghi nguồn, số ảnh.
4. **Tối thiểu hóa:** chỉ chia sẻ `dqna_anh_cong_khai.csv`, không chia sẻ `dqna_anh.csv`.
5. **Khu vực nhạy cảm** được đánh dấu và tách riêng (mục 4).

## 2. Nguồn ảnh và giấy phép
Bảng `nguon_anh.csv` (sửa được bằng Excel; chạy `tao_nguon_anh_json.py` để app nhận bản mới) ghi cho 6 nguồn của bộ ảnh mở: NAIP (Public domain), IGN (Licence Ouverte Etalab 2.0), PNOA (CC BY 4.0), PDOK (CC BY 4.0), NRW (dl-de/zero-2.0), swisstopo (OGD swisstopo, ghi nguồn © swisstopo).

**Mọi dòng đang ở trạng thái `da_xac_minh = chua`.** Thông tin lấy từ ghi chép lúc tải ảnh (`DOC_TRUOC.txt` ngày 2026-12-07 và các script tải), chưa đối chiếu lại với trang điều khoản của từng nhà cung cấp. Ghi chép đó cũng dặn: *"trước khi dùng cho sản phẩm hoặc công bố: đọc lại trang giấy phép của từng nguồn và ghi nguồn đúng yêu cầu"*. Đọc lại, sửa `cau_ghi_nguon` nếu cần, rồi đổi sang `co`.

Khi nhập `nha_cung_cap` khớp một nguồn trong bảng (mã, tên hoặc tên gọi khác), hộp thoại nhận ảnh tự điền giấy phép (nếu ô còn trống), nhắc yêu cầu ghi nguồn và các lưu ý.

## 3. Ảnh không rõ nguồn
Nguồn không có trong bảng vẫn nhận được; cột `giay_phep` do người nhận nhập, hộp thoại nhắc "chưa có trong bảng nguồn ảnh", và `nguon_anh_su_dung.csv` liệt kê riêng các nguồn "chưa khớp" kèm số ảnh để bổ sung giấy phép trước khi công bố.

## 4. Khu vực nhạy cảm (quân sự, hạn chế)
Bộ dữ liệu này gồm cả căn cứ không quân, nên cần quy tắc riêng.

**Công cụ cung cấp:**
- **Gợi ý T08:** khi tên sân bay gần tâm ảnh có dạng "Air Force Base", "Naval", "Army", "base aérienne"…, mã `T08` được ghi vào `bat_thuong`. Chỉ là gợi ý theo tên (OurAirports không có cờ quân sự): sân bay quân sự tên khác thì không bắt được, tên có chữ trên nhưng dân dụng thì báo thừa.
- **Đánh dấu `nhay_cam`** (`quan_su` hoặc `han_che`): chọn cho cả lô khi nhận ảnh, hoặc sửa từng ảnh trong Sổ nhận ảnh (cột "Nhạy cảm"). Không nhớ sang lô sau, mỗi lô phải chọn lại.
- **Tách riêng khi lưu:** ảnh đánh dấu nằm trong `han_che/<mã ảnh>/` (ảnh, nhãn, meta), không nằm cùng thư mục chia sẻ.
- **CSV công khai:** `dqna_anh_cong_khai.csv` không có ảnh nhạy cảm.
- **Thống kê:** số ảnh nhạy cảm theo nguồn trong tab Thống kê.

**Quy tắc đề xuất (người phụ trách xác nhận hoặc sửa):**
1. Người nhận ảnh xem T08 và quyết định đánh dấu; ảnh đã nghi ngờ thì đánh dấu trước, bỏ đánh dấu khi chắc chắn.
2. `han_che/` và `dqna_anh.csv` chỉ lưu và gửi trong nhóm có phân quyền; chỉ `dqna_anh_cong_khai.csv` và các thư mục ngoài `han_che/` được chia sẻ ra ngoài.
3. Nhãn và mask của ảnh nhạy cảm cũng thuộc `han_che/`.
4. Nguồn đã làm mờ căn cứ quân sự (IGN, PNOA) thì không cố nhận diện lại phần bị che.
5. Công bố hay nộp ra ngoài cần người phụ trách duyệt danh sách ảnh nhạy cảm trước.

## 5. Dữ liệu cá nhân
EXIF GPS của ảnh máy bay không người lái là vị trí **máy chụp**, có thể là nơi người bay ở. App chỉ dùng nó để đặt tâm ảnh (mức C) và không đọc thêm dữ liệu cá nhân nào khác trong EXIF ngoài hãng, model máy và ngày chụp. Bản `dqna_anh_cong_khai.csv` **xóa tọa độ của mọi ảnh mức C**; `dqna_anh.csv` và thư mục ảnh vẫn giữ nguyên.

## 6. Còn thiếu
- Chưa xác minh lại giấy phép từng nguồn (mục 2).
- Chưa có nhật ký ai đánh dấu nhạy cảm, khi nào (chỉ có trạng thái hiện tại).
- Chưa mã hóa hoặc phân quyền thư mục `han_che/`: việc này do cách bạn lưu và chia sẻ thư mục quyết định, công cụ chỉ tách riêng.
