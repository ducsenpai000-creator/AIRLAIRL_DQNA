# Thử bộ dự đoán GSD của LEVIRDet (không huấn luyện lại)

**Nguồn:** [yangqinzhe/LEVIRDetNet](https://huggingface.co/yangqinzhe/LEVIRDetNet) trên Hugging Face, file `gsd_fft/best.pt` (291,6 MB, SHA256 đã đối chiếu khớp). Bài báo: [LEVIRDet, arXiv 2606.25312](https://arxiv.org/html/2606.25312v1). Kho này **không khai báo giấy phép** trên trang, nên chỉ dùng để thử nội bộ, không phân phối lại.

**Mô hình:** ResNet-50 + nhánh phổ tần số FFT + nhánh thống kê biên, hòa trộn có cổng, tổng hợp các mảnh bằng attention; **24,26 triệu tham số**, dự đoán log(GSD) từ 4 mảnh 224×224 ở độ phân giải gốc. Bài báo ghi RMSE GSD 0,1728 m/pixel trên tập kiểm tra của họ; checkpoint ghi `best_rmse` 0,104 (nhiều khả năng ở thang log). Nạp khớp hoàn toàn (0 khóa thiếu hoặc thừa); chạy khoảng 225 ms/ảnh trên CPU 4 luồng.

**Cách thử:** `python mo_hinh_thu/levirdet_gsd/thu_levir.py <thư mục ảnh> [kết_quả.csv]` (cần torch, torchvision, pillow, matplotlib, tqdm).

## Bộ kiểm tra
118 ảnh cắt 1024×1024 từ 28 GeoTIFF thật có GSD biết trước (IGN 0,2 m; PNOA 0,2 m; NAIP 0,3 / 0,6 / 1,0 m; AIR 0,66 m), gồm 56 ảnh gốc (k=1) và 62 ảnh hạ mẫu trung bình ô 2× và 4× (GSD thật 0,4 đến 2,4 m). Kết quả từng ảnh: `mo_hinh_thu/levirdet_gsd/ket_qua_118_anh.csv`.

| | Sai số tương đối trung vị | Trong ±30% | Tương quan Spearman với GSD thật |
|---|---|---|---|
| LEVIRDet, toàn bộ | 50,6% | 30% | 0,14 |
| LEVIRDet, ảnh gốc (k=1) | 65,3% | 25% | 0,27 |
| Mô hình nhẹ của dự án, toàn bộ (đã chặn giá trị vô lý) | 42,9% | 37% | 0,58 |
| Đoán hằng số bằng trung vị | 50,0% | 39% | không tính được |

Lưu ý: mô hình nhẹ **đã thấy các nguồn ảnh này** lúc huấn luyện (cùng các sân bay, khác mảnh cắt), còn LEVIRDet thì không. So sánh này nghiêng về mô hình nhẹ.

**Ảnh gốc, GSD thật → trung vị dự đoán của LEVIRDet (p10 đến p90):**
- IGN 0,2 m → 0,29 (0,22–0,38)
- PNOA 0,2 m → 0,32 (0,18–0,57)
- NAIP 0,3 m → **1,00** (0,82–1,17)
- NAIP 0,6 m → 0,43 (0,31–0,71)
- NAIP 1,0 m → 0,49 (0,32–0,75)
- AIR 0,66 m → 0,56 (0,32–1,00)

**Khi hạ mẫu cùng nguồn 0,2 m (GSD thật 0,2 / 0,4 / 0,8):** LEVIRDet cho 0,31 / 0,38 / 0,39, gần như phẳng (mô hình nhẹ: 0,29 / 0,57 / 0,75).

## Nhận xét
1. **Không tái hiện được độ chính xác của bài báo trên ảnh của dự án.** Trên bộ này nó không tốt hơn việc đoán hằng số (sai số tương đối 50,6% so với 50,0%), và RMSE log (0,86) còn cao hơn đoán hằng số (0,67).
2. **Nhạy GSD kém:** dự đoán hầu như không tăng khi ảnh bị hạ mẫu, và ảnh NAIP ghi 0,3 m bị đoán khoảng 1 m. Có hai cách giải thích mà tôi chưa kiểm chứng: ảnh NAIP 0,3 m có thể thực chất thô hơn GSD danh nghĩa (nội suy từ ảnh thô hơn), hoặc mô hình khác miền dữ liệu (huấn luyện trên fMoW và các bộ khác, không phải ảnh trực giao IGN/NAIP).
3. **Hạ mẫu giả lập khác ảnh thô thật:** nên cả hai mô hình chưa được kiểm chứng ở GSD lớn trên ảnh thô thật.
4. **Chưa nhúng vào tool.** Chạy trong trình duyệt cần chuyển sang ONNX (khoảng 100 MB), tự cài đặt FFT 224×224 và thống kê biên bằng JS, trong khi kết quả hiện chưa tốt hơn mô hình nhẹ đang dùng.
