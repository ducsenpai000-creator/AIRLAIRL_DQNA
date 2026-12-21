/* ============================== Hướng dẫn nhanh V2: dấu hiệu nhận diện, ảnh mẫu, 10 quy tắc ============================== */
// Theo "Hướng dẫn nhanh cho người gán nhãn ảnh viễn thám căn cứ sân bay quân sự", phiên bản 2.0 (23/11/2026)
const GUIDE = {
  DuongBang: 'Dải bê tông dài và rộng nhất, có số hiệu đầu đường băng, vạch tim.',
  DuongLan: 'Dải hẹp hơn đường băng, nối đường băng với sân đỗ, có nhánh rẽ.',
  DuongGiaoThong: 'Đường vành đai, đường vào kho, nhà; phục vụ xe mặt đất.',
  BaiDoMayBay: 'Sân bê tông rộng cạnh đường lăn, nơi máy bay đỗ.',
  NhaChuaMayBay: 'Nhà mái vòm hoặc hầm, mở ra sân đỗ máy bay.',
  NhaKhoXuong: 'Khối nhà lớn mái phẳng trong khu kho vận, bảo dưỡng.',
  NhaKhac: 'Mọi công trình có mái chưa đủ căn cứ xếp loại chuyên biệt.',
  KhuCayRam: 'Tán cây dày, bề mặt thô, có bóng đổ.',
  KhuThamCo: 'Cỏ, thực vật thấp, bề mặt mịn.',
  DatTrong: 'Đất lộ thiên, không có dấu hiệu thi công hay bề mặt cứng.',
  BaiDoXe: 'Mặt bãi có ô kẻ, nhiều xe đỗ.',
  NhaOCaoTang: 'Nhà nhiều tầng, bóng đổ dài.',
  KhoVuKhi: 'Công trình kho có ụ đất, tường bao; chỉ gán khi có nguồn.',
  KhoNhienLieu: 'Bồn trụ tròn, đường ống, tường chắn.',
  MatNuoc: 'Sông, hồ, ao; vẽ theo mép nước.',
  KhuDangXayDung: 'Đất san gạt, móng, máy móc, vật liệu.',
  MayBayVanTai: 'Thân lớn, cánh thẳng dài, nhiều động cơ.',
  MayBayNemBom: 'Cấu hình cánh, đuôi đặc trưng; không phân loại chỉ bằng kích thước.',
  MayBayChienDau: 'Thân nhỏ gọn, cánh xuôi hoặc tam giác, đỗ theo nhóm.',
  MayBayTrucThang: 'Cánh quạt chính tạo hình tròn quanh thân.',
  UAV: 'Rất nhỏ, sải cánh dài, không buồng lái.',
  XeCon: 'Xe nhỏ, mỗi xe một khung.',
  XeTai: 'Có khoang lái và thùng hàng.',
  XeKhac: 'Phương tiện mặt đất không phải xe con, xe tải.',
  XeTenLua: 'Xe dài mang ống phóng; chỉ gán khi có bằng chứng.',
  XeTang: 'Bánh xích, tháp pháo (ảnh minh hoạ là sơ đồ).',
  Ignore: 'Vùng chưa xác định (ignore), giá trị 27 trong mask: chỗ không thấy rõ (bóng, mây, ảnh mờ) hoặc không đủ căn cứ phân loại; pixel vùng này bị bỏ qua khi huấn luyện. Theo Quy trình V2.1 lớp này có ưu tiên thấp nhất: nhãn thật vẽ chồng lên thì phần chồng thuộc nhãn thật. Ghi lý do vào ô Lý do (cột LY_DO).',
};
const GUIDE_CODES = Object.keys(GUIDE).slice(0, 26);
const sampleUrl = code => { const k = GUIDE_CODES.indexOf(code); return k < 0 ? null : `mau/${String(k + 1).padStart(2, '0')}_${code}.jpg`; };
const RULES = [
  'Mỗi ảnh là một thư mục, một gói nộp; không đổi tên, không xoá riêng file nào của shapefile.',
  'Khai báo vùng sân bay trước khi xuất: vẽ polygon SanBay, hoặc chọn toàn trong, toàn ngoài.',
  'Rà đủ 16 lớp; lớp không có đối tượng thì để trống.',
  'Bề mặt, công trình, lớp phủ vẽ polygon bám ranh giới nhìn thấy.',
  'Máy bay, UAV, xe vẽ hình chữ nhật xoay ôm sát, mỗi phương tiện một khung.',
  'Vẽ theo thứ tự lớp phủ, bề mặt, công trình, đối tượng; không cần cắt lỗ chừa chỗ cho lớp trên.',
  'Không đoán: chỗ chưa xác định được đưa vào Ignore và ghi lý do (LY_DO); nhà chưa rõ công năng dùng NhaKhac.',
  'Lớp cần bằng chứng phải điền XACMINH cho từng đối tượng.',
  'Không vẽ VungNen; chương trình tự tính.',
  'Sửa nhãn sau khi nộp thì phải xuất lại và nộp với nhãn lô mới (ví dụ B01_v02).',
];
/* Nhóm A/B/C chỉ là mức độ thường gặp của đối tượng (Quy trình V2, Bảng 1). Không phải thứ tự vẽ: thứ tự đè nhau khi tạo mask theo TẦNG 1–4. */
const NHOM_TEN = {A: 'A · phổ biến', B: 'B · có thể xuất hiện', C: 'C · đặc thù'};
const NHOM_ABC_GHI_CHU = 'Phân nhóm A/B/C là mức độ thường gặp của đối tượng: A phổ biến (STT 1–10), B có thể xuất hiện (STT 11–24), C đặc thù (STT 25–26). Nó không quy định thứ tự vẽ hay đè nhau; thứ tự đè nhau khi tạo mask theo Tầng 1–4 (lớp phủ, bề mặt, công trình, đối tượng).';
function geomLabel(c){ return c.geom === 'bbox' ? 'BBox xoay (phím B)' : 'Polygon (phím D)'; }
function classCardHTML(c, opt = {}){
  if (!c) return '';
  const hint = GUIDE[c.code], img = cfg.preset === 'v2' || GUIDE_CODES.includes(c.code) ? sampleUrl(c.code) : null;
  return `<div class="ccard${opt.small ? ' small' : ''}">
    ${img ? `<img src="${img}" alt="Ảnh mẫu ${esc(c.name)}" loading="lazy" onerror="this.remove()">` : ''}
    <div class="cbody"><div class="row"><span class="stt" style="--c:${c.color}">${c.num}</span><b class="grow">${esc(c.name)}</b></div>
      <span class="mono hint">${esc(c.code)}</span>
      ${hint ? `<p>${esc(hint)}</p>` : ''}
      <div class="row">${NHOM_TEN[c.group] ? `<span class="tag" title="${esc(NHOM_ABC_GHI_CHU)}">Nhóm ${NHOM_TEN[c.group]}</span>` : ''}<span class="tag ${c.geom === 'bbox' ? 'box' : ''}">${geomLabel(c)}</span><span class="tag ${c.ev === 'bat_buoc' ? 'ev' : ''}">Bằng chứng: ${EV_NAME[c.ev]}</span>${c.tier !== 9 ? `<span class="tag" title="Tầng vẽ: tầng cao đè lên tầng thấp; cùng tầng thì số draw_order lớn đè lên">Tầng ${c.tier} · ${TIER_NAME[c.tier] || ''}${c.ord != null ? ` · vẽ ${c.ord}` : ''}</span>` : '<span class="tag" title="Luôn nằm trên cùng khi tạo mask">Đặc biệt · trên cùng</span>'}</div></div></div>`;
}
function renderGuideDialog(){
  const groups = {A: 'Nhóm A · đối tượng phổ biến', B: 'Nhóm B · đối tượng có thể xuất hiện', C: 'Nhóm C · đối tượng đặc thù', 'Đặc biệt': 'Lớp đặc biệt (27 Ignore, 28 VungNen)'};
  const byG = {}; cfg.classes.forEach(c => (byG[c.group] ||= []).push(c));
  $('#guideBody').innerHTML = `<h3>Mười quy tắc cần nhớ</h3><ol class="rules">${RULES.map(r => `<li>${esc(r)}</li>`).join('')}</ol>`
    + `<p class="hint">${esc(NHOM_ABC_GHI_CHU)}</p>`
    + Object.entries(byG).map(([g, list]) => `<h3>${esc(groups[g] || g)}</h3><div class="cgrid">${list.map(c => classCardHTML(c)).join('')}</div>`).join('');
}
/* Bấm ảnh mẫu (trong Danh mục lớp hoặc thẻ lớp ở cột phải) để xem phóng to; bấm bất kỳ đâu hoặc Esc để đóng. */
document.addEventListener('click', e => {
  const im = e.target.closest('.ccard img'); if (!im) return;
  const card = im.closest('.ccard');
  $('#zoomImg').src = im.src; $('#zoomImg').alt = im.alt;
  $('#zoomCap').innerHTML = `<b>${esc(card.querySelector('b')?.textContent || '')}</b> <span class="mono hint">${esc(card.querySelector('.mono')?.textContent || '')}</span>`
    + (card.querySelector('p') ? `<p>${esc(card.querySelector('p').textContent)}</p>` : '');
  $('#dlgZoom').showModal();
});
$('#dlgZoom').addEventListener('click', () => $('#dlgZoom').close());
$('#btnGuide')?.addEventListener('click', () => { renderGuideDialog(); $('#dlgGuide').showModal(); });
$('#btnGuide2').addEventListener('click', () => { renderGuideDialog(); $('#dlgGuide').showModal(); });
