# Thử các mô hình lớn có sẵn cho ước lượng GSD

**Cách làm:** đóng băng mô hình lớn (không huấn luyện lại), lấy vector đặc trưng của mảnh 224×224 ở độ phân giải gốc, chỉ khớp **một đầu Ridge tuyến tính** (vài nghìn tham số) dự đoán log10(GSD). Đánh giá chéo 5 phần theo nhóm ảnh nguồn (36 nhóm sân bay/loạt), trung vị theo bộ 5 mảnh (580 bộ; 82 bộ là ảnh gốc chưa hạ mẫu). Dữ liệu: `tao_manh224.py`, 2.848 mảnh từ GeoTIFF thật hạ mẫu k = 1 đến 16. Số liệu đầy đủ: `ket_qua_mo_hinh_lon_day_du.txt`; mã: `danh_gia_dinov2.py`, `danh_gia_lai.py`.

Cột: tham số (triệu) · thời gian mỗi mảnh trên CPU 8 luồng · sai số tương đối trung vị / tỉ lệ trong ±50% / tương quan Spearman ρ, cho toàn bộ và riêng ảnh gốc (k=1).

## Xếp theo số tham số, nhiều nhất trước
| Mô hình | Tham số | ms | Toàn bộ | Ảnh gốc k=1 |
|---|---|---|---|---|
| Lai ghép 5 khối: CLIP-B16 + DINOv2-B + DINOv2-B-reg + DINOv2-L + thủ công | 563 | 752 | 12,8% · 91% · 0,95 | 20,5% · 80% · 0,79 |
| Lai trung bình 4 mô hình (CLIP, DINOv2-B, B-reg, L) | 563 | 749 | 14,1% · 89% · 0,95 | 20,6% · 73% · 0,78 |
| Lai ghép CLIP-B16 + DINOv2-L + thủ công | 390 | 488 | 14,8% · 91% · 0,95 | 20,3% · 78% · 0,79 |
| DINOv2-large | 304 | 396 | 17,9% · 88% · 0,92 | 21,9% · 67% · 0,78 |
| **Lai ghép CLIP-B16 + DINOv2-B + DINOv2-B-reg** | 259 | 353 | **12,6% · 91% · 0,96** | 21,8% · 74% · 0,77 |
| Lai trung bình CLIP + DINOv2-B + B-reg | 259 | 353 | 14,0% · 88% · 0,95 | 20,0% · 71% · 0,75 |
| Lai ghép CLIP-B16 + DINOv2-B | 172 | 240 | 14,3% · 91% · 0,96 | 22,5% · 78% · 0,76 |
| ConvNeXt-base | 88 | 92 | 18,9% · 86% · 0,93 | 26,8% · 66% · 0,65 |
| DINOv2-base + registers | 87 | 113 | 16,9% · 87% · 0,93 | 26,0% · 66% · 0,72 |
| DINOv2-base | 87 | 151 | 16,3% · 85% · 0,90 | 25,0% · 65% · 0,68 |
| ViT-base (ImageNet-21k) | 86 | 84 | 22,3% · 81% · 0,89 | 29,0% · 65% · 0,69 |
| **CLIP ViT-B/16** | 86 | 89 | 15,8% · 89% · 0,95 | 30,3% · 73% · 0,73 |
| ConvNeXt-tiny | 28 | 30 | 25,1% · 77% · 0,86 | 44,7% · 52% · 0,52 |
| Swin-tiny | 28 | 35 | 20,2% · 79% · 0,88 | 44,9% · 50% · 0,45 |
| ResNet-50 | 24 | 25 | 24,9% · 76% · 0,86 | 46,9% · 50% · 0,51 |
| DINOv2-small | 22 | 49 | 20,7% · 81% · 0,88 | 33,0% · 61% · 0,62 |
| EfficientNet-B0 | 4,0 | 10 | 25,3% · 77% · 0,85 | 35,6% · 63% · 0,43 |
| MobileNetV2 | 2,2 | 10 | 26,8% · 72% · 0,78 | 40,5% · 55% · 0,48 |
| Đặc trưng thủ công (FFT + biên) + MLP 16 nút | 0,0003 | 3 | 47,5% · 51% · 0,39 | 53,7% · 44% · 0,29 |

Tham chiếu ngoài bảng (bộ kiểm tra khác, không so trực tiếp được): LEVIRDet GSD predictor chạy nguyên bản (24,3 triệu tham số, không khớp đầu hồi quy) cho sai số trung vị 50,6% trên 118 ảnh khác; mô hình nhẹ đang dùng trong tool (353 tham số) cho 40,6% khi đánh giá chéo.

## Lưu ý khi đọc
- Chênh lệch dưới khoảng 2 điểm phần trăm giữa các mô hình đứng đầu nằm trong nhiễu: 580 bộ nhưng chỉ từ 36 nhóm nguồn, và chạy lại với lưới siêu tham số khác đã làm số đổi 0,5 điểm.
- Ảnh gốc chỉ có 82 bộ, trong đó 49 là NAIP 0,3 m; các con số cột này kém chắc chắn hơn cột "toàn bộ".
- Phần lớn bộ kiểm tra là ảnh hạ mẫu giả lập, và đầu Ridge được khớp trên chính loại nhãn đó, nên kết quả "toàn bộ" lạc quan hơn so với ảnh thô thật.
- Mô hình lớn **không** dự đoán GSD sẵn; kết quả này chỉ cho biết vector đặc trưng của chúng có chứa thông tin về GSD.
