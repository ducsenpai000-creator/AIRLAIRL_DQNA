/* ============================== Hộp thoại chọn thư mục gốc của hệ điều hành ==============================
   Vỏ macOS (WKWebView) không có window.showDirectoryPicker như Chrome. Khi máy chủ báo AIRLABEL_APP.chon_thu_muc, trang dùng hộp thoại
   thư mục gốc do vỏ mở (qua máy chủ) và một "thư mục ảo" có cùng giao diện FileSystemDirectoryHandle mà phần Xuất và Ảnh đã xuất đang dùng
   (getDirectoryHandle, getFileHandle, createWritable, getFile, values, entries). Tệp được đọc/ghi bên trong thư mục đã chọn, qua máy chủ cục bộ. */
(() => {
  if (!window.AIRLABEL_APP || !window.AIRLABEL_APP.chon_thu_muc) return;
  const H = {'X-Ban-Gan-Nhan': '1'}, B = '/api/app/thu_muc/';
  const qs = (token, duong) => `token=${encodeURIComponent(token)}&duong=${encodeURIComponent(duong)}`;
  const ok = async r => { if (!r.ok) { let m = ''; try { m = (await r.json()).loi; } catch {} throw new Error(m || 'HTTP ' + r.status); } return r; };
  const noi = (a, b) => a ? a + '/' + b : b;
  class Tep {
    constructor(token, duong, ten){ this.token = token; this.duong = duong; this.name = ten; this.kind = 'file'; }
    async getFile(){ const r = await ok(await fetch(B + 'doc?' + qs(this.token, this.duong), {headers: H})); return new File([await r.blob()], this.name); }
    async createWritable(){
      let phan = [];
      return {
        write: async d => { phan.push(d instanceof Blob ? d : new Blob([d])); },
        abort: async () => { phan = []; },
        close: async () => { await ok(await fetch(B + 'ghi?' + qs(this.token, this.duong), {method: 'POST', headers: H, body: new Blob(phan)})); phan = []; }
      };
    }
  }
  class Thu {
    constructor(token, duong, ten){ this.token = token; this.duong = duong; this.name = ten; this.kind = 'directory'; }
    async getDirectoryHandle(ten, opt){
      const d = new Thu(this.token, noi(this.duong, ten), ten);
      if (opt && opt.create) await ok(await fetch(B + 'tao?' + qs(this.token, d.duong), {method: 'POST', headers: H}));
      else { const e = new Error('không có thư mục ' + ten); e.name = 'NotFoundError'; await ok(await fetch(B + 'ls?' + qs(this.token, d.duong), {headers: H})).catch(() => { throw e; }); }
      return d;
    }
    async getFileHandle(ten){ return new Tep(this.token, noi(this.duong, ten), ten); }
    async *values(){
      const ds = await (await ok(await fetch(B + 'ls?' + qs(this.token, this.duong), {headers: H}))).json();
      for (const e of ds) yield e.kind === 'directory' ? new Thu(this.token, noi(this.duong, e.name), e.name) : new Tep(this.token, noi(this.duong, e.name), e.name);
    }
    async *entries(){ for await (const h of this.values()) yield [h.name, h]; }
    async *keys(){ for await (const h of this.values()) yield h.name; }
  }
  window.showDirectoryPicker = async () => {
    const r = await (await ok(await fetch(B + 'chon', {method: 'POST', headers: H}))).json();
    if (r.huy) { const e = new Error('Đã hủy'); e.name = 'AbortError'; throw e; }
    return new Thu(r.token, '', r.ten);
  };
})();
