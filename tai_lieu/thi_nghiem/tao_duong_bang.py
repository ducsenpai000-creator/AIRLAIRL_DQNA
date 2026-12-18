"""Tạo nguon/vendor/dia_ly/duong_bang.json (bảng đường băng gọn cho công cụ "Đo GSD bằng đường băng" của AirLabel DQNA)
từ runways.csv của OurAirports (public domain: https://davidmegginson.github.io/ourairports-data/runways.csv).
Chạy: python tao_duong_bang.py [runways.csv] [san_bay.json] [duong_bang.json]
Chỉ giữ đường băng đang dùng (closed = 0), có chiều dài, thuộc sân bay có mã trong bảng sân bay của app.
Mỗi đường băng: [đầu_1, đầu_2, dài_m, rộng_m, vĩ_1, kinh_1, vĩ_2, kinh_2] (tọa độ hai đầu để trống nếu OurAirports không có)."""
import csv, json, sys, urllib.request
from pathlib import Path

AQUI = Path(__file__).resolve().parent
RUNWAYS = Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI / 'runways.csv'
SAN_BAY = Path(sys.argv[2]) if len(sys.argv) > 2 else AQUI.parents[1] / 'nguon' / 'vendor' / 'dia_ly' / 'san_bay.json'
RA = Path(sys.argv[3]) if len(sys.argv) > 3 else SAN_BAY.with_name('duong_bang.json')
URL = 'https://davidmegginson.github.io/ourairports-data/runways.csv'


def so(v, d=None):
    try:
        x = float(v)
        return round(x, d) if d is not None else x
    except (TypeError, ValueError):
        return None


def main():
    if not RUNWAYS.is_file():
        print('Tải', URL); urllib.request.urlretrieve(URL, RUNWAYS)
    ma = {r[3] for r in json.loads(SAN_BAY.read_text(encoding='utf-8'))['ds'] if r[3]}
    ds, n, bo = {}, 0, 0
    with open(RUNWAYS, encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f):
            ident = r['airport_ident']
            dai = so(r['length_ft'])
            if ident not in ma or r['closed'] == '1' or not dai or dai <= 0:
                bo += 1; continue
            rong = so(r['width_ft'])
            toa = [so(r[k], 5) for k in ('le_latitude_deg', 'le_longitude_deg', 'he_latitude_deg', 'he_longitude_deg')]
            if None in toa:
                toa = [None] * 4
            ds.setdefault(ident, []).append([r['le_ident'], r['he_ident'], round(dai * 0.3048, 1), round(rong * 0.3048, 1) if rong else None, *toa])
            n += 1
    out = {'nguon': 'OurAirports runways.csv (public domain)', 'cot': ['dau_1', 'dau_2', 'dai_m', 'rong_m', 'vi_1', 'kinh_1', 'vi_2', 'kinh_2'], 'ds': ds}
    RA.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{n} đường băng của {len(ds)} sân bay (bỏ {bo} dòng: đóng, thiếu chiều dài hoặc sân bay không có mã) -> {RA} ({RA.stat().st_size / 1e6:.2f} MB)')


if __name__ == '__main__':
    main()
