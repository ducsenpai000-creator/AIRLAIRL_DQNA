"""Đổi phan_tich_dqna.py (các ô tách bằng '# %%') thành notebook phan_tich_dqna.ipynb. Chạy: python tao_notebook.py
Sửa phan_tich_dqna.py rồi chạy lại file này để notebook luôn khớp với script."""
import re
from pathlib import Path
import nbformat as nbf

nguon = Path(__file__).with_name('phan_tich_dqna.py').read_text(encoding='utf-8')
nb = nbf.v4.new_notebook()
for khoi in re.split(r'^# %%', nguon, flags=re.M)[1:]:
    if khoi.startswith(' [markdown]'):
        dong = khoi.split('\n')[1:]
        nb.cells.append(nbf.v4.new_markdown_cell('\n'.join(re.sub(r'^# ?', '', d) for d in dong).strip()))
    else:
        nb.cells.append(nbf.v4.new_code_cell(khoi.strip('\n')))
nb.metadata['kernelspec'] = {'display_name': 'Python 3', 'language': 'python', 'name': 'python3'}
nbf.write(nb, Path(__file__).with_name('phan_tich_dqna.ipynb'))
print('Đã tạo phan_tich_dqna.ipynb với', len(nb.cells), 'ô')
