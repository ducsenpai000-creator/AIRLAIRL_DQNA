/* ============================== Cấu hình ONNX Runtime dùng chung cho AI có sẵn và SAM ============================== */
if (LIBS.ort) {
  try {
    ort.env.wasm.wasmPaths = new URL('vendor/', location.href).href;
    // App desktop gửi header cách ly trang nên chạy được nhiều luồng; trang web thường thì 1 luồng.
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;
    ort.env.wasm.simd = true;
  } catch {}
}
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
/* Model AI nằm trong bộ nhớ (nhất là chạy WebGPU) chiếm vài trăm MB tới hơn 1 GB, máy card tích hợp là RAM chung.
   Dùng xong RANH_MS mà không dùng lại thì nhả; lần sau nạp lại mất vài giây. */
const RANH_MS = 90e3;
const henNha = (o, nha) => { clearTimeout(o._hen); o._hen = setTimeout(nha, RANH_MS); };
const nhaPhien = s => { try { s?.release?.(); } catch {} return null; };
/* Bản đồ mã lớp → polygon từng lớp (d3-contour), giảm nút, bỏ mảnh nhỏ. */
function polygonizeInto(cmap, W, H, src, note, minArea = 0, tol = 1.0){
  if (!LIBS.contour) { toast('Thiếu thư viện tách đường viền.', 'bad'); return 0; }
  const nums = [...new Set(cmap)].filter(v => v && clsByNum(v));
  const before = [], vals = new Float32Array(W * H);
  let made = 0;
  nums.forEach(num => {
    const c = clsByNum(num);
    for (let i = 0; i < vals.length; i++) vals[i] = cmap[i] === num ? 1 : 0;
    const mp = d3.contours().size([W, H]).smooth(false).thresholds([0.5])(vals)[0];
    (mp?.coordinates || []).forEach(poly => {
      const rings = poly.map(r => { const s = L.LineUtil.simplify(r.map(([x, y]) => L.point(x, y)), tol).map(p => [p.x, p.y]); return closeRing(s); }).filter(r => r.length >= 4);
      if (!rings.length || polyArea(rings) < Math.max(minPxOf(c, cur), 6, minArea)) return;
      const fid = nextFid(); before.push({fid, rec: null});
      register({fid, cls: num, geom: {type: 'Polygon', coordinates: rings}, src, note});
      made++;
    });
  });
  if (before.length) pushUndo('AI vẽ sẵn', before);
  return made;
}

/* ============================== Máy chủ của app (app_server.py) ============================== */
async function detectServer(){
  if (!/^https?:$/.test(location.protocol) || /claude\.ai|claudeusercontent|anthropic/i.test(location.hostname)) return null;
  try {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('/api/al/info', {signal: ctl.signal, cache: 'no-store'});
    const j = await r.json();
    return j && j.airlabel ? j : null;
  } catch { return null; }
}
