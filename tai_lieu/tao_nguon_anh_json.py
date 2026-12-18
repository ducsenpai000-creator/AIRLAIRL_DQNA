"""Đổi tai_lieu/nguon_anh.csv (bảng nguồn ảnh và giấy phép, sửa bằng Excel hoặc trình soạn thảo) thành nguon/vendor/nguon_anh.json cho app.
Chạy: python tao_nguon_anh_json.py   (sửa CSV rồi chạy lại để app nhận bản mới; dựng lại airlabel.html bằng nguon/airlabel_src/build.py không cần thiết vì app đọc JSON lúc chạy)"""
import csv, json
from pathlib import Path

AQUI = Path(__file__).resolve().parent
CSV = AQUI / 'nguon_anh.csv'
RA = AQUI.parent / 'nguon' / 'vendor' / 'nguon_anh.json'
ds = []
with open(CSV, encoding='utf-8-sig', newline='') as f:
    for r in csv.DictReader(f):
        r['ten_goi_khac'] = [x.strip() for x in r['ten_goi_khac'].split(';') if x.strip()]
        ds.append(r)
RA.write_text(json.dumps({'nguon': 'tai_lieu/nguon_anh.csv', 'ds': ds}, ensure_ascii=False, indent=1), encoding='utf-8')
print(len(ds), 'nguồn ->', RA)
