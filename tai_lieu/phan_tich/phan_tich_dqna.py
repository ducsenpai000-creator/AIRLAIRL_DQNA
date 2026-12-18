# %% [markdown]
# # Phân tích bộ dữ liệu ảnh sân bay (AirLabel DQNA)
#
# Đọc sổ nhận ảnh `dqna_anh.csv` do AirLabel DQNA xuất (37+ cột, xem `tai_lieu/FORM_CSV.md`) và trả lời các câu hỏi của dự án:
# bộ dữ liệu gồm những gì, chất lượng ra sao, ảnh nào bất thường, nguồn nào khác nguồn nào, vị trí phân bố thế nào.
#
# Chạy dạng script: `python phan_tich_dqna.py` (biểu đồ lưu vào thư mục `bieu_do/`). Chạy dạng notebook: mở `phan_tich_dqna.ipynb`.
# Đường dẫn đổi bằng biến môi trường: `DQNA_CSV` (sổ nhận ảnh), `DQNA_ANH_MO` (tùy chọn, bảng `anh_gsd_duoi_1m.csv` để đối chiếu), `DQNA_RA` (thư mục biểu đồ).

# %%
import os, sys
from pathlib import Path
import numpy as np
import pandas as pd
import matplotlib
if 'ipykernel' not in sys.modules:
    matplotlib.use('Agg')
import matplotlib.pyplot as plt

CSV = Path(os.environ.get('DQNA_CSV', 'dqna_anh.csv'))
ANH_MO = Path(os.environ.get('DQNA_ANH_MO', r'D:\LABEL\DuLieu\AnhMo\anh_gsd_duoi_1m.csv'))
RA = Path(os.environ.get('DQNA_RA', 'bieu_do')); RA.mkdir(parents=True, exist_ok=True)
plt.rcParams.update({'figure.dpi': 110, 'axes.grid': True, 'grid.alpha': .25, 'axes.spines.top': False, 'axes.spines.right': False})

def luu(fig, ten):
    fig.tight_layout(); fig.savefig(RA / f'{ten}.png', dpi=130)
    if 'ipykernel' not in sys.modules:
        plt.close(fig)

df = pd.read_csv(CSV, encoding='utf-8-sig', dtype=str, keep_default_na=False)
COT_CAN = ['image_id', 'trang_thai_metadata', 'muc_toa_do', 'bat_thuong', 'nha_cung_cap', 'ngay_chup', 'cam_bien', 'giay_phep', 'epsg', 'ma_icao', 'nhay_cam']
for c in COT_CAN:                                                                # bảng thiếu cột (vd bảng ảnh mở 9 cột) vẫn chạy được
    if c not in df:
        df[c] = ''
SO = ['x_px', 'y_px', 'bands', 'gsd_m', 'sai_so_m', 'do_lech_chuan', 'do_net', 'khoang_cach_san_bay_km', 'tam_lat', 'tam_lon', 'kich_thuoc_goc_byte', 'so_nhan', 'gsd_duong_bang_m', 'lech_gsd_pct']
for c in SO:
    df[c] = pd.to_numeric(df[c], errors='coerce') if c in df else np.nan          # cột vắng mặt thành NaN
doc = df[df['trang_thai_metadata'] != 'khong_doc_duoc'].copy()          # ảnh đọc được
doc['mp'] = doc['x_px'] * doc['y_px'] / 1e6
doc['nguon'] = doc['nha_cung_cap'].where(doc['nha_cung_cap'] != '', doc['image_id'].str.split('_').str[0])   # chưa ghi nguồn: lấy tiền tố mã ảnh (IGN_0001 -> IGN)
ma = doc['bat_thuong'].str.split(';')
doc['co_bat_thuong'] = ma.apply(lambda l: any(m and m != 'T06' for m in l))     # T06 (nén mất dữ liệu) chỉ là thông tin
print(f'{len(df)} dòng trong sổ, {len(doc)} ảnh đọc được, {df.shape[1]} cột')

# %% [markdown]
# ## 1. Chất lượng metadata: cột nào hay thiếu
# Tỉ lệ ô trống từng cột. Các cột `ngay_chup`, `cam_bien`, `giay_phep` trống nghĩa là nhà cung cấp không ghi và công cụ **không tự suy ra được** (khác với tọa độ).

# %%
thieu = ((doc.eq('') | doc.isna()).mean() * 100).round(1) if len(doc) else pd.Series(dtype=float)
quan_trong = ['epsg', 'gsd_m', 'ma_icao', 'ngay_chup', 'cam_bien', 'nha_cung_cap', 'giay_phep', 'tam_lat', 'do_net']
bang = thieu.reindex([c for c in quan_trong if c in thieu.index]).rename('% trống')
print(bang.to_string())
fig, ax = plt.subplots(figsize=(7, 3.2)); bang.sort_values().plot.barh(ax=ax, color='#d97706'); ax.set_xlabel('% ô trống'); ax.set_title('Metadata còn thiếu'); luu(fig, '01_metadata_thieu')

# %% [markdown]
# ## 2. Mức tin cậy của tọa độ và các mã bất thường
# A: có sẵn trong file · B: định vị tay (có RMSE) · C: EXIF GPS · D: nhập tay hoặc theo sân bay · E: chưa có tọa độ.
# Thống kê không gian nên dùng mức A–B; thống kê về nhãn dùng được mọi mức.

# %%
muc = doc['muc_toa_do'].replace('', 'không rõ').value_counts().reindex(['A', 'B', 'C', 'D', 'E', 'không rõ']).dropna().astype(int)
print('Mức tọa độ:\n', muc.to_string())
codes = ma.explode().dropna().loc[lambda x: x != ''].value_counts().sort_index()
print('\nMã bất thường:\n', codes.to_string() if len(codes) else '(không có)')
fig, ax = plt.subplots(1, 2, figsize=(9, 3.2))
muc.plot.bar(ax=ax[0], color='#0d9488', rot=0); ax[0].set_title('Mức tin cậy tọa độ')
(codes if len(codes) else pd.Series({'không có': 0})).plot.bar(ax=ax[1], color='#e11d48', rot=0); ax[1].set_title('Mã bất thường')
luu(fig, '02_muc_va_bat_thuong')

# %% [markdown]
# ## 3. Độ phân giải (GSD) và kích thước theo nguồn
# Chuẩn của bộ ảnh siêu cao độ phân giải: GSD dưới 1 m.

# %%
ab = doc[doc['muc_toa_do'].isin(['A', 'B']) & doc['gsd_m'].notna()]
if not len(ab):
    ab = doc[doc['gsd_m'].notna()]
    print('Không có ảnh mức A–B (hoặc bảng không có cột muc_toa_do): dùng mọi ảnh có GSD.')
print(f'Ảnh dùng cho thống kê GSD: {len(ab)}/{len(doc)}')
if len(ab):
    print(ab.groupby('nguon')['gsd_m'].describe().round(3).to_string())
    fig, ax = plt.subplots(1, 2, figsize=(10, 3.4))
    ab['gsd_m'].plot.hist(bins=20, ax=ax[0], color='#2563eb'); ax[0].axvline(1, color='r', ls='--'); ax[0].set_xlabel('GSD (m/pixel), đường đỏ = 1 m'); ax[0].set_title('Phân bố GSD (mức A–B)')
    nhom = [g['gsd_m'].values for _, g in ab.groupby('nguon')]
    ax[1].boxplot(nhom, tick_labels=[str(k)[:14] for k, _ in ab.groupby('nguon')]); ax[1].set_title('GSD theo nguồn'); ax[1].tick_params(axis='x', rotation=20)
    luu(fig, '03_gsd')
print('\nKích thước (triệu pixel):\n', doc['mp'].describe().round(2).to_string())

# %% [markdown]
# ## 4. Ngoại lai: quy tắc so với học máy
# Công cụ gắn mã bất thường bằng **quy tắc** có ngưỡng cố định (T01 trống, T02 mờ…). Ở đây kiểm tra chéo bằng một phương pháp **không giám sát** (Isolation Forest)
# trên các chỉ số `do_lech_chuan`, `do_net`, `gsd_m`, kích thước: ảnh nào cả hai cùng nghi ngờ thì đáng xem nhất.

# %%
dac_trung = [c for c in ['do_lech_chuan', 'do_net', 'gsd_m', 'mp'] if c in doc and doc[c].notna().sum() > 0]
X = doc[dac_trung].dropna() if dac_trung else pd.DataFrame()
if len(X) >= 20:
    from sklearn.ensemble import IsolationForest
    Xl = np.log1p(X.clip(lower=0))
    doc.loc[X.index, 'diem_la'] = -IsolationForest(n_estimators=300, contamination='auto', random_state=0).fit(Xl).score_samples(Xl)
    top = doc.dropna(subset=['diem_la']).sort_values('diem_la', ascending=False).head(10)
    print('10 ảnh lạ nhất theo Isolation Forest (điểm càng cao càng lạ):')
    print(top[['image_id', 'bat_thuong', 'diem_la'] + dac_trung].round(2).to_string(index=False))
    nghi = set(doc.dropna(subset=['diem_la']).sort_values('diem_la', ascending=False).head(max(1, len(X) // 10)).index)
    quy_tac = set(doc.index[doc['co_bat_thuong']])
    print(f'\nTop 10% lạ nhất: {len(nghi)} ảnh; trong đó {len(nghi & quy_tac)} ảnh cũng bị quy tắc gắn mã. Quy tắc gắn mã {len(quy_tac)} ảnh.')
else:
    print(f'Chỉ có {len(X)} ảnh đủ chỉ số (cần từ 20 ảnh) nên bỏ qua Isolation Forest.')
if 'do_net' in doc and doc['do_net'].notna().sum() >= 4:
    q1, q3 = doc['do_net'].quantile([.25, .75]); iqr = q3 - q1
    ngoai = doc[(doc['do_net'] < q1 - 1.5 * iqr) | (doc['do_net'] > q3 + 1.5 * iqr)]
    print(f'\nNgoại lai độ nét theo IQR: {len(ngoai)} ảnh', list(ngoai['image_id'].head(8)))

# %% [markdown]
# ## 5. Nguồn ảnh: có khác nhau về chất lượng không?
# Kiểm định chi bình phương: tỉ lệ ảnh có bất thường có phụ thuộc nguồn không (chỉ có ý nghĩa khi mỗi nguồn có đủ ảnh).

# %%
tk = doc.groupby('nguon').agg(so_anh=('image_id', 'count'), bat_thuong=('co_bat_thuong', 'sum'),
                              gsd_trung_vi=('gsd_m', 'median'), net_trung_vi=('do_net', 'median'))
tk['ti_le_bat_thuong_%'] = (tk['bat_thuong'] / tk['so_anh'] * 100).round(1)
print(tk.round(3).to_string())
if len(tk) >= 2 and tk['so_anh'].min() >= 5:
    from scipy.stats import chi2_contingency
    p = chi2_contingency(pd.crosstab(doc['nguon'], doc['co_bat_thuong']))[1]
    print(f'\nChi bình phương độc lập nguồn × bất thường: p = {p:.4f} ->', 'khác nhau có ý nghĩa (p < 0,05)' if p < .05 else 'chưa thấy khác biệt có ý nghĩa')
else:
    print('\nChưa đủ nguồn hoặc mỗi nguồn dưới 5 ảnh: không chạy kiểm định.')
fig, ax = plt.subplots(figsize=(7, 3.2)); tk['ti_le_bat_thuong_%'].plot.bar(ax=ax, color='#e11d48', rot=15); ax.set_ylabel('% ảnh có bất thường'); ax.set_title('Bất thường theo nguồn'); luu(fig, '05_nguon')

# %% [markdown]
# ## 6. Phân bố vị trí
# Chỉ vẽ ảnh có tọa độ thật (bỏ T05 tọa độ giả). Màu theo mức tin cậy.

# %%
vt = doc[doc['tam_lat'].notna() & doc['tam_lon'].notna() & ~ma.apply(lambda l: 'T05' in l)]
print(f'{len(vt)} ảnh có vị trí thật')
if len(vt):
    mau = {'A': '#16a34a', 'B': '#0891b2', 'C': '#d97706', 'D': '#ea580c'}
    fig, ax = plt.subplots(figsize=(8, 4.2))
    for m, g in vt.groupby('muc_toa_do'):
        ax.scatter(g['tam_lon'], g['tam_lat'], s=18, c=mau.get(m, '#64748b'), label=f'mức {m} ({len(g)})', alpha=.8)
    ax.set_xlabel('kinh độ'); ax.set_ylabel('vĩ độ'); ax.legend(); ax.set_title('Vị trí tâm ảnh'); luu(fig, '06_vi_tri')

# %% [markdown]
# ## 7. Đối chiếu với bảng bộ ảnh mở `anh_gsd_duoi_1m.csv` (tùy chọn)
# Chín cột đầu của sổ trùng với bảng này nên nối bằng `image_id`. Ảnh nào cùng mã mà GSD lệch nhau là dấu hiệu sai metadata.

# %%
if ANH_MO.is_file():
    mo = pd.read_csv(ANH_MO, encoding='utf-8-sig')
    j = doc.merge(mo[['image_id', 'gsd_m', 'epsg']], on='image_id', suffixes=('', '_mo'))
    print(f'Nối được {len(j)} ảnh với bảng ảnh mở ({len(mo)} dòng).')
    if len(j):
        j['lech_gsd_%'] = ((j['gsd_m'] - j['gsd_m_mo']).abs() / j['gsd_m_mo'] * 100).round(2)
        lech = j.loc[j['lech_gsd_%'] > 1, ['image_id', 'gsd_m', 'gsd_m_mo', 'lech_gsd_%']]
        print(lech.to_string(index=False) if len(lech) else 'GSD khớp trong 1% với bảng ảnh mở')
else:
    print('Không thấy', ANH_MO, '(bỏ qua phần này).')

# %% [markdown]
# ## 8. Tóm tắt
# %%
print('TÓM TẮT')
print(f'- {len(doc)} ảnh đọc được; mức tọa độ A–B: {int(doc["muc_toa_do"].isin(["A", "B"]).sum())}')
print(f'- Ảnh có bất thường (không tính T06): {int(doc["co_bat_thuong"].sum())} ({doc["co_bat_thuong"].mean() * 100:.1f}%)' if len(doc) else '- chưa có ảnh')
if 'gsd_m' in doc and doc['gsd_m'].notna().any():
    print(f'- GSD trung vị {doc["gsd_m"].median():.3f} m; {int((doc["gsd_m"] >= 1).sum())} ảnh từ 1 m trở lên (ngoài chuẩn)')
print(f'- Đánh dấu nhạy cảm: {int((doc["nhay_cam"] != "").sum())} ảnh (bản chia sẻ dùng dqna_anh_cong_khai.csv, không dùng dqna_anh.csv)')
print(f'- Biểu đồ lưu trong: {RA.resolve()}')
