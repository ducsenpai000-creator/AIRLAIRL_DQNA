# Ước lượng GSD thô bằng mô hình nhẹ

**Mục đích:** gợi ý nhanh GSD khi ảnh chưa có (JPG, PNG…) hoặc để đối chiếu với GSD ghi trong file. **Chỉ tham khảo, không thay `gsd_m`**, không dùng để phân hạng chính thức.

## Mô hình
- Không tìm được weight GSD công khai nào để tải, nên mô hình được **tự huấn luyện** ở đây.
- **Đầu vào:** tối đa 5 mảnh 256×256 pixel ở độ phân giải gốc (giữa ảnh và bốn góc phần tư). Ảnh có cạnh nhỏ hơn 256 px thì bỏ qua.
- **20 đặc trưng mỗi mảnh** (`gsdfeat.py`, bản JS trong `25_dqna_nhan_anh.js`, hàm `gsdDacTrung`):
  - 12 đặc trưng phổ tần số FFT: năng lượng theo 12 dải nửa quãng tám (cửa sổ Hann), đã chia cho năng lượng tổng.
  - 8 đặc trưng biên: gradient Sobel chuẩn hóa theo độ tương phản (trung bình và phân vị 50/90/99 ở thang gốc, trung bình ở thang ½ và ¼) và phương sai Laplacian ở hai thang.
- **Mạng:** MLP một lớp ẩn 16 nút (ReLU), **353 tham số**, file `nguon/vendor/gsd_nhe.json` (8,5 KB), dự đoán log10(GSD m/pixel) từng mảnh rồi lấy trung vị 5 mảnh.
- **Chi phí:** khoảng 80 ms mỗi ảnh trong trình duyệt, không cần GPU, không cần mạng.

## Dữ liệu huấn luyện
- 2.807 mảnh từ 36 ảnh nguồn (nhóm theo sân bay/loạt): GeoTIFF thật IGN, PNOA, NAIP và AIR ở GSD gốc 0,2 / 0,3 / 0,6 / 0,66 / 1,0 m (`tao_du_lieu.py`).
- Hạ mẫu trung bình ô theo hệ số k = 1, 1,5, 2, 3, 4, 6, 8, 12, 16 để có GSD đến 12 m. Mỗi (ảnh, k) lấy 5 mảnh ngẫu nhiên.

## Độ chính xác (đánh giá chéo 5 phần, nhóm theo ảnh nguồn, 568 bộ 5 mảnh)
| | Sai số tương đối trung vị | Trong ±50% | Đúng hạng GSD |
|---|---|---|---|
| Đoán hằng số (mốc so sánh) | 56,8% | 40,8% | 27,1% |
| Ridge tuyến tính | 50,0% | 50,0% | 44,2% |
| **MLP 16 nút (bản đang dùng)** | **40,6%** | **57,2%** | **48,4%** |
| GBM 150 cây (chỉ để so, không dùng) | 41,9% | 57,9% | 49,5% |

**Trên ảnh gốc thật (chưa hạ mẫu)** mô hình yếu hơn: sai số trung vị 52–58%. Dự đoán (p10 / p50 / p90):
- ảnh gốc 0,2 m → 0,16 / 0,44 / 0,74
- ảnh gốc 0,3 m → 0,32 / 0,47 / 1,12
- ảnh gốc 0,6 m → 0,55 / 0,87 / 1,18

Nghĩa là mô hình chỉ phân biệt thô "mịn (0,2–0,3 m)" với "thô hơn (0,6 m)". **Không phân biệt được 0,2 với 0,3 m.** Thu hẹp dải huấn luyện hay thêm mô hình không cải thiện đáng kể.

## Lỗi đã sửa ở bản 1.7.1
Bản 1.7.0 có thể cho giá trị vô lý (tới hàng triệu m/pixel) khi một mảnh ảnh gần như phẳng (đồng ruộng, mặt nước): một đặc trưng lệch hơn 30 độ lệch chuẩn, mạng ngoại suy không giới hạn. Phát hiện khi thử trên 118 ảnh khác (7 ảnh bị ảnh hưởng nặng). Từ 1.7.1: mảnh có đặc trưng lệch hơn 8 độ lệch chuẩn bị loại; không còn mảnh nào thì để trống; kết quả chặn trong 0,1–20 m. Trên bộ 118 ảnh: không còn giá trị vô lý (lớn nhất 2,07 m), 7 ảnh để trống, sai số tương đối trung vị 42,9%. Cách chặn bằng cách kẹp giá trị đầu vào đã bị loại vì làm đổi kết quả cả ảnh bình thường.

## Hạn chế cần nhớ
- **Dữ liệu huấn luyện là ảnh trực giao thẳng đứng.** Ảnh chụp xiên, ảnh đời thường, ảnh chụp màn hình bản đồ cho kết quả không có ý nghĩa.
- **Hạ mẫu giả lập** khác ảnh thô thật (khác bộ lọc của cảm biến), nên kết quả ở GSD lớn chưa kiểm chứng trên ảnh thô thật.
- **Đặc trưng phụ thuộc nội dung:** mặt nước, sa mạc, rừng đồng nhất làm GSD bị ước lượng thô hơn thật.
- **Ảnh bị nén hoặc phóng to** cũng cho kết quả thô hơn GSD ghi, nên chỉ số này gần với "độ chi tiết thực" hơn là GSD.
- Bộ ảnh của dự án chỉ có GSD 0,2 / 0,3 / 0,6 m nên chưa kiểm được các hạng trung bình và ngoài phạm vi bằng ảnh thật.

## Tái huấn luyện
1. `tao_du_lieu.py` (chạy bằng Python của QGIS có `osgeo`): `python-qgis-ltr.bat tao_du_lieu.py gsd_du_lieu.npz`.
2. `huan_luyen.py gsd_du_lieu.npz nguon/vendor/gsd_nhe.json 16` (cần numpy, scikit-learn).
3. Kiểm tra bản JS khớp bản Python: so sánh đặc trưng trên cùng mảnh (đã đạt: 1e-14 khi cùng đầu vào; ~1e-4 sau giải mã PNG của trình duyệt).

## Mô hình lớn (từ bản 1.8.0, mặc định khi chạy được)
- **Kiến trúc:** lai CLIP ViT-B/16 + DINOv2-base + DINOv2-base-registers (đóng băng, khoảng 259 triệu tham số) + đầu Ridge khớp trên 2.848 mảnh; xuất bằng `xuat_onnx.py`, nén fp16 (515 MB, lệch so với fp32 trung vị 0,06% GSD). Bản int8 bị loại vì lệch trung vị 53%.
- **File:** `gsd_lai_fp16_v1.onnx` đặt ở `%LOCALAPPDATA%\AirLabel_DQNA\ai\`. **Không nằm trong bộ cài**; bản sao ở `mo_hinh_thu/gsd_lai/`.
- **Chạy:** trong cửa sổ app bằng WebGPU (cần shader-f16). Trên RTX 3050 khoảng 0,4 giây mỗi ảnh, lần đầu thêm khoảng 3 giây nạp. Thiếu file hoặc GPU thì tự dùng mô hình nhẹ; cột `gsd_uoc_mo_hinh` ghi mô hình nào đã chạy.
- **Độ chính xác (đánh giá chéo theo ảnh nguồn):** sai số trung vị 12,6% toàn bộ, 21,8% trên ảnh gốc. Trên 118 ảnh thử qua trình duyệt đạt 8,3%, nhưng **lạc quan** vì đầu hồi quy được khớp trên mảnh từ cùng ảnh nguồn.
- **Giới hạn:** dữ liệu khớp chỉ gồm ảnh trực giao; phần GSD lớn là hạ mẫu giả lập. Ảnh chụp xiên cho số không có ý nghĩa.
- **Giấy phép:** DINOv2 Apache 2.0 (theo trang Hugging Face). Trang CLIP trên Hugging Face không khai báo giấy phép, cần kiểm tra trước khi phân phối.
