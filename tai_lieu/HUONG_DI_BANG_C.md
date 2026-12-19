# Hướng trình bày dự án cho Bảng C (Khoa học Dữ liệu)

Đề bảng C nhấn vào khai phá dữ liệu lớn, làm sạch và tích hợp dữ liệu, phát hiện bất thường, trực quan hóa, hỗ trợ ra quyết định, với nguồn dữ liệu minh bạch và đạo đức dữ liệu.

**Ảnh sân bay là dữ liệu phi cấu trúc quy mô lớn**, nên hoàn toàn đi được bảng này nếu kể dự án là **xây dựng, làm sạch và kiểm định bộ dữ liệu ảnh sân bay siêu cao độ phân giải**, còn AirLabel / AirLabel DQNA là công cụ phục vụ một khâu (gán nhãn, nhận ảnh, kiểm duyệt). Nếu kể thành "công cụ gán nhãn" thì dễ bị xếp sang phần mềm hoặc thị giác máy tính.

Khung:
1. Thu thập và tích hợp: 6 nguồn ảnh ortho mở (NAIP, IGN, PNOA, PDOK, NRW, swisstopo), quy ước mã ảnh theo tổ chức, CSV siêu dữ liệu.
2. Làm sạch và phát hiện bất thường: tự loại ảnh trống / đồng nhất, GSD ≥ 1 m, độ phủ thiếu; ảnh lỗi vào `_loi` kèm lý do (**AirLabel DQNA ghi bằng sổ nhận ảnh CSV**).
3. Phân loại sân bay 1/2/3 và gán nhãn (AirLabel), kiểm tra hợp lệ hình học.
4. Mô hình: ROI sân bay, SAM; đánh giá bằng IoU / F1.
5. Đạo đức dữ liệu: giấy phép từng nguồn, xử lý khu vực nhạy cảm.

Đối chiếu từng ý với sản phẩm (bản 1.1.0):

| Ý của đề | Sản phẩm trong thư mục này |
|---|---|
| Làm sạch và tích hợp dữ liệu | Sổ CSV 48 cột nối được với `anh_gsd_duoi_1m.csv` (9 cột đầu trùng); khôi phục metadata có kiểm soát sai số (mức tọa độ A–E) |
| Phát hiện bất thường | Mã T01–T08 khi nhận ảnh; Isolation Forest đối chiếu chéo trong notebook; hiệu chuẩn ngưỡng ở `thi_nghiem/KET_QUA_THI_NGHIEM.md` |
| Trực quan hóa | Hộp thoại Thống kê (mức tọa độ, bất thường, GSD, nguồn, bản đồ, nhãn, tiến độ) và biểu đồ của notebook |
| Hỗ trợ ra quyết định | Danh sách ảnh cần xem (bộ lọc bất thường), so sánh thời gian gán có/không AI, độ khớp AI–người (IoU) |
| Nguồn minh bạch, đạo đức dữ liệu | `nguon_anh.csv`, `nguon_anh_su_dung.csv`, `nhay_cam`, `han_che/`, CSV công khai; xem `DAO_DUC_DU_LIEU.md` |

**Còn phải làm để nộp** (công cụ đã sẵn, cần dữ liệu thật): chạy công cụ trên bộ ảnh thật của dự án rồi xuất `dqna_anh.csv` và `dqna_thong_ke.csv`; chạy notebook trên file đó; đo thời gian gán có/không AI trên 10–20 ảnh cùng độ khó (cần từ 10 ảnh mỗi nhóm mới so sánh được); đo độ chính xác ROI/AI trên tập kiểm tra bằng IoU/F1; xác minh lại giấy phép từng nguồn.
`dqna_anh.csv` do AirLabel DQNA sinh ra là nguồn số liệu cho mọi phân tích trên.
