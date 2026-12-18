/* ============================== Hệ tọa độ: WGS 84, UTM, NAD83/ETRS89 UTM, Lambert-93, RD New, LV95, Web Mercator, hệ Việt Nam (VN-2000, Hà Nội 1972, Indian 1960), hệ tự định nghĩa ==============================
   Không cần thư viện ngoài. Bảng CRS_VN (0_crs_vn.js) sinh từ PROJ; GeoTIFF tự định nghĩa hệ (không mã EPSG) được đăng ký vào CRS_TUY khi nạp ảnh. */
const GEO_A = 6378137, GEO_F = 1 / 298.257223563, GEO_E2 = GEO_F * (2 - GEO_F), GEO_EP2 = GEO_E2 / (1 - GEO_E2);
const ELL_WGS = {a: GEO_A, e2: GEO_E2};
const ellOf = ell => { if (!ell) return ELL_WGS; const f = 1 / ell[1]; return {a: ell[0], e2: f * (2 - f)}; };
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
// EPSG:4756 -> WGS 84, quy ước position vector (như +towgs84 của PROJ): dx, dy, dz (m), rx, ry, rz (giây), ds (ppm)
const VN2000_TOWGS84 = [-191.90441429, -39.30318279, -111.45032835, 0.00928836, -0.01975479, 0.00427372, 0.252906278];
const GCS_VN2000 = 'GEOGCS["GCS_VN_2000",DATUM["D_Vietnam_2000",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
const tmWkt = (name, gcs, cm, k0, fn) => `PROJCS["${name}",${gcs},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",${fn.toFixed(1)}],PARAMETER["Central_Meridian",${cm.toFixed(1)}],PARAMETER["Scale_Factor",${k0}],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;
const CRS_TUY = {};                                       // 'TUY:<n>' -> định nghĩa hệ đọc từ GeoTIFF tự định nghĩa
const laMaEpsg = epsg => /^\d+$/.test(String(epsg ?? ''));
const nhanHe = epsg => epsg == null || epsg === '' ? 'không có' : laMaEpsg(epsg) ? `EPSG:${epsg}` : 'tự định nghĩa trong file';
/* Các hệ hỗ trợ đổi qua lại. Trả null nếu chưa hỗ trợ. Mỗi hệ: name, geog | merc | tm {cm, lat0, k0, fe, fn}, ell, towgs84, wkt. */
/* Hệ châu Âu và Bắc Mỹ cho ảnh mở (AnhMo). NAD83 và ETRS89 coi trùng WGS 84 (lệch dưới 2 m), nên không dịch datum.
   Lambert-93 (RGF93), RD New (Amersfoort, Bessel) và LV95 (CH1903+, Bessel) có phép chiếu riêng bên dưới. */
const GRS80 = [6378137, 298.257222101];
const GCS_GRS80 = (gcs, datum) => `GEOGCS["${gcs}",DATUM["${datum}",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]`;
const GCS_BESSEL = (gcs, datum) => `GEOGCS["${gcs}",DATUM["${datum}",SPHEROID["Bessel_1841",6377397.155,299.1528128]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]`;
function utmGrs80(code){
  const nad = code >= 26000, z = nad ? code - 26900 : code - 25800, cm = -183 + 6 * z;
  const ten = nad ? `NAD83 / UTM ${z}N` : `ETRS89 / UTM ${z}N`;
  const gcs = nad ? GCS_GRS80('GCS_North_American_1983', 'D_North_American_1983') : GCS_GRS80('GCS_ETRS_1989', 'D_ETRS_1989');
  return {name: ten, tm: {cm, lat0: 0, k0: 0.9996, fe: 500000, fn: 0}, ell: GRS80, sai_so_m: nad ? 2 : 1, wkt: tmWkt(`${nad ? 'NAD_1983' : 'ETRS_1989'}_UTM_Zone_${z}N`, gcs, cm, 0.9996, 0)};
}
const CRS_PHAP = {name: 'RGF93 v1 / Lambert-93', lcc: {lat1: 49, lat2: 44, lat0: 46.5, lon0: 3, fe: 700000, fn: 6600000}, ell: GRS80, sai_so_m: 1,
  wkt: `PROJCS["RGF_1993_Lambert_93",${GCS_GRS80('GCS_RGF_1993', 'D_RGF_1993')},PROJECTION["Lambert_Conformal_Conic"],PARAMETER["False_Easting",700000.0],PARAMETER["False_Northing",6600000.0],PARAMETER["Central_Meridian",3.0],PARAMETER["Standard_Parallel_1",49.0],PARAMETER["Standard_Parallel_2",44.0],PARAMETER["Latitude_Of_Origin",46.5],UNIT["Meter",1.0]]`};
const BESSEL = [6377397.155, 299.1528128];
const CRS_HALAN = {name: 'Amersfoort / RD New', stereo: {lat0: 52.15616055555555, lon0: 5.38763888888889, k0: 0.9999079, fe: 155000, fn: 463000}, ell: BESSEL,
  towgs84: [565.4171, 50.3319, 465.5524, -0.398957, 0.343988, -1.8774, 4.0725],
  wkt: `PROJCS["Amersfoort_RD_New",${GCS_BESSEL('GCS_Amersfoort', 'D_Amersfoort')},PROJECTION["Double_Stereographic"],PARAMETER["False_Easting",155000.0],PARAMETER["False_Northing",463000.0],PARAMETER["Central_Meridian",5.38763888888889],PARAMETER["Scale_Factor",0.9999079],PARAMETER["Latitude_Of_Origin",52.15616055555555],UNIT["Meter",1.0]]`};
const CRS_THUYSI = {name: 'CH1903+ / LV95', omerc: {lat0: 46.95240555555556, lon0: 7.439583333333333, fe: 2600000, fn: 1200000}, ell: BESSEL, towgs84: [674.374, 15.056, 405.346, 0, 0, 0, 0],
  wkt: `PROJCS["CH1903+_LV95",${GCS_BESSEL('GCS_CH1903+', 'D_CH1903+')},PROJECTION["Hotine_Oblique_Mercator_Azimuth_Center"],PARAMETER["False_Easting",2600000.0],PARAMETER["False_Northing",1200000.0],PARAMETER["Scale_Factor",1.0],PARAMETER["Azimuth",90.0],PARAMETER["Longitude_Of_Center",7.43958333333333],PARAMETER["Latitude_Of_Center",46.95240555555556],UNIT["Meter",1.0]]`};
function crsDef(epsg){
  if (epsg != null && !laMaEpsg(epsg)) {
    if (!CRS_TUY[epsg] && typeof images !== 'undefined')   // ảnh khôi phục từ máy: định nghĩa nằm trong geo.tuy
      for (const im of images.values()) if (im.geo?.epsg === epsg && im.geo.tuy) { CRS_TUY[epsg] = im.geo.tuy; break; }
    return CRS_TUY[epsg] || null;
  }
  epsg = +epsg;
  if (epsg === 4326) return {name: 'WGS 84 (độ)', geog: true};
  if (epsg === 3857) return {name: 'WGS 84 / Web Mercator', merc: true};
  let m = /^32([67])(\d{2})$/.exec(String(epsg));
  if (m && +m[2] >= 1 && +m[2] <= 60) {
    const z = +m[2], north = m[1] === '6';
    return {name: `WGS 84 / UTM ${z}${north ? 'N' : 'S'}`, tm: {cm: -183 + 6 * z, lat0: 0, k0: 0.9996, fe: 500000, fn: north ? 0 : 10000000}};
  }
  m = /^(269(0[1-9]|1\d|2[0-3])|258(2[89]|3\d))$/.exec(String(epsg));        // NAD83 / UTM 1-23N (NAIP Mỹ), ETRS89 / UTM 28-38N (Đức, Tây Ban Nha)
  if (m) return utmGrs80(+epsg);
  if (epsg === 2154) return CRS_PHAP;
  if (epsg === 28992) return CRS_HALAN;
  if (epsg === 2056) return CRS_THUYSI;
  const v = typeof CRS_VN !== 'undefined' && CRS_VN[epsg];
  if (v) return {name: v.ten, geog: v.geog, tm: v.tm, ell: v.ell, towgs84: v.towgs84, wkt: v.wkt, sai_so_m: v.sai_so_m};
  return null;
}
const OUT_CRS = [4326, 32648, 32649, 3405, 3406, 4756, 3857];
/* Transverse Mercator theo công thức Snyder (USGS PP 1395), sai số cỡ mm trong múi chiếu; ellipsoid tùy hệ. */
function tmM(ph, e2, a){
  const e4 = e2 * e2, e6 = e4 * e2;
  return a * ((1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256) * ph - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * ph)
    + (15 * e4 / 256 + 45 * e6 / 1024) * Math.sin(4 * ph) - (35 * e6 / 3072) * Math.sin(6 * ph));
}
function tmFwd(lat, lon, p, E = ELL_WGS){
  const a = E.a, e2 = E.e2, ep2 = e2 / (1 - e2), ph = lat * D2R;
  const s = Math.sin(ph), c = Math.cos(ph), t = Math.tan(ph);
  const N = a / Math.sqrt(1 - e2 * s * s), T = t * t, C = ep2 * c * c, A = (lon - p.cm) * D2R * c;
  const M = tmM(ph, e2, a), M0 = p.lat0 ? tmM(p.lat0 * D2R, e2, a) : 0;
  const x = p.fe + p.k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
  const y = p.fn + p.k0 * (M - M0 + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
  return [x, y];
}
function tmInv(x, y, p, E = ELL_WGS){
  const a = E.a, e2 = E.e2, ep2 = e2 / (1 - e2), e4 = e2 * e2, e6 = e4 * e2;
  const M0 = p.lat0 ? tmM(p.lat0 * D2R, e2, a) : 0;
  const M = M0 + (y - p.fn) / p.k0, mu = M / (a * (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1);
  const C1 = ep2 * c * c, T1 = t * t, N1 = a / Math.sqrt(1 - e2 * s * s), R1 = a * (1 - e2) / (1 - e2 * s * s) ** 1.5;
  const D = (x - p.fe) / (N1 * p.k0);
  const lat = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = p.cm * D2R + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / c;
  return [lat * R2D, lon * R2D];
}
/* Lambert Conformal Conic 2 vĩ tuyến chuẩn (Snyder, USGS PP 1395 mục 15). Trả [lat, lon] (độ) cho phép nghịch như tmInv. */
function lccTham(p, E){
  const e = Math.sqrt(E.e2), m = ph => Math.cos(ph) / Math.sqrt(1 - E.e2 * Math.sin(ph) ** 2);
  const t = ph => Math.tan(Math.PI / 4 - ph / 2) / ((1 - e * Math.sin(ph)) / (1 + e * Math.sin(ph))) ** (e / 2);
  const f1 = p.lat1 * D2R, f2 = p.lat2 * D2R, n = (Math.log(m(f1)) - Math.log(m(f2))) / (Math.log(t(f1)) - Math.log(t(f2)));
  const F = m(f1) / (n * t(f1) ** n);
  return {e, t, n, F, r0: E.a * F * t(p.lat0 * D2R) ** n};
}
function lccFwd(lat, lon, p, E = ELL_WGS){
  const q = lccTham(p, E), r = E.a * q.F * q.t(lat * D2R) ** q.n, th = q.n * (lon - p.lon0) * D2R;
  return [p.fe + r * Math.sin(th), p.fn + q.r0 - r * Math.cos(th)];
}
function lccInv(x, y, p, E = ELL_WGS){
  const q = lccTham(p, E), dx = x - p.fe, dy = q.r0 - (y - p.fn), r = Math.sign(q.n) * Math.hypot(dx, dy);
  const t = (r / (E.a * q.F)) ** (1 / q.n), th = Math.atan2(Math.sign(q.n) * dx, Math.sign(q.n) * dy);
  let ph = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 8; i++) ph = Math.PI / 2 - 2 * Math.atan(t * ((1 - q.e * Math.sin(ph)) / (1 + q.e * Math.sin(ph))) ** (q.e / 2));
  return [ph * R2D, p.lon0 + th / q.n * R2D];
}
/* Oblique Stereographic (phép chiếu hai bước, EPSG 9809) cho RD New của Hà Lan. */
function stTham(p, E){
  const e = Math.sqrt(E.e2), f0 = p.lat0 * D2R, s0 = Math.sin(f0);
  const rho0 = E.a * (1 - E.e2) / (1 - E.e2 * s0 * s0) ** 1.5, nu0 = E.a / Math.sqrt(1 - E.e2 * s0 * s0), R = Math.sqrt(rho0 * nu0);
  const n = Math.sqrt(1 + E.e2 * Math.cos(f0) ** 4 / (1 - E.e2));
  const w1 = (((1 + s0) / (1 - s0)) * ((1 - e * s0) / (1 + e * s0)) ** e) ** n, sc0 = (w1 - 1) / (w1 + 1);
  const c = (n + s0) * (1 - sc0) / ((n - s0) * (1 + sc0)), chi0 = Math.asin((c * w1 - 1) / (c * w1 + 1));
  return {e, R, n, c, chi0};
}
function stFwd(lat, lon, p, E = ELL_WGS){
  const q = stTham(p, E), ph = lat * D2R, s = Math.sin(ph), dl = q.n * (lon - p.lon0) * D2R;
  const w = q.c * (((1 + s) / (1 - s)) * ((1 - q.e * s) / (1 + q.e * s)) ** q.e) ** q.n, chi = Math.asin((w - 1) / (w + 1));
  const B = 1 + Math.sin(chi) * Math.sin(q.chi0) + Math.cos(chi) * Math.cos(q.chi0) * Math.cos(dl);
  return [p.fe + 2 * q.R * p.k0 * Math.cos(chi) * Math.sin(dl) / B,
    p.fn + 2 * q.R * p.k0 * (Math.sin(chi) * Math.cos(q.chi0) - Math.cos(chi) * Math.sin(q.chi0) * Math.cos(dl)) / B];
}
function stInv(x, y, p, E = ELL_WGS){
  const q = stTham(p, E), dx = x - p.fe, dy = y - p.fn, k = 2 * q.R * p.k0;
  const g = k * Math.tan(Math.PI / 4 - q.chi0 / 2), h = 2 * k * Math.tan(q.chi0) + g;
  const i = Math.atan2(dx, h + dy), j = Math.atan2(dx, g - dy) - i;
  const chi = q.chi0 + 2 * Math.atan((dy - dx * Math.tan(j / 2)) / k), dl = j + 2 * i;
  const psi = 0.5 * Math.log((1 + Math.sin(chi)) / (q.c * (1 - Math.sin(chi)))) / q.n;
  let ph = chi;
  for (let it = 0; it < 12; it++) {
    const s = Math.sin(ph), psiI = Math.log(Math.tan(ph / 2 + Math.PI / 4) * ((1 - q.e * s) / (1 + q.e * s)) ** (q.e / 2));
    ph -= (psiI - psi) * Math.cos(ph) * (1 - E.e2 * s * s) / (1 - E.e2);
  }
  return [ph * R2D, p.lon0 + dl / q.n * R2D];
}
/* Oblique Mercator kiểu Thụy Sĩ (swisstopo: ellipsoid -> mặt cầu -> trụ nghiêng), k0 = 1, dùng cho LV95. */
function omTham(p, E){
  const e = Math.sqrt(E.e2), f0 = p.lat0 * D2R, s0 = Math.sin(f0), R = E.a * Math.sqrt(1 - E.e2) / (1 - E.e2 * s0 * s0);
  const al = Math.sqrt(1 + E.e2 / (1 - E.e2) * Math.cos(f0) ** 4), b0 = Math.asin(s0 / al);
  const K = Math.log(Math.tan(Math.PI / 4 + b0 / 2)) - al * Math.log(Math.tan(Math.PI / 4 + f0 / 2)) + al * e / 2 * Math.log((1 + e * s0) / (1 - e * s0));
  return {e, R, al, b0, K};
}
function omFwd(lat, lon, p, E = ELL_WGS){
  const q = omTham(p, E), ph = lat * D2R, s = Math.sin(ph);
  const S = q.al * Math.log(Math.tan(Math.PI / 4 + ph / 2)) - q.al * q.e / 2 * Math.log((1 + q.e * s) / (1 - q.e * s)) + q.K;
  const b = 2 * (Math.atan(Math.exp(S)) - Math.PI / 4), l = q.al * (lon - p.lon0) * D2R;
  const lb = Math.atan2(Math.sin(l), Math.sin(q.b0) * Math.tan(b) + Math.cos(q.b0) * Math.cos(l));
  const bb = Math.asin(Math.cos(q.b0) * Math.sin(b) - Math.sin(q.b0) * Math.cos(b) * Math.cos(l));
  return [p.fe + q.R * lb, p.fn + q.R / 2 * Math.log((1 + Math.sin(bb)) / (1 - Math.sin(bb)))];
}
function omInv(x, y, p, E = ELL_WGS){
  const q = omTham(p, E), lb = (x - p.fe) / q.R, bb = 2 * (Math.atan(Math.exp((y - p.fn) / q.R)) - Math.PI / 4);
  const b = Math.asin(Math.cos(q.b0) * Math.sin(bb) + Math.sin(q.b0) * Math.cos(bb) * Math.cos(lb));
  const l = Math.atan2(Math.sin(lb), Math.cos(q.b0) * Math.cos(lb) - Math.sin(q.b0) * Math.tan(bb));
  let ph = b;
  for (let i = 0; i < 12; i++) {
    const S = (Math.log(Math.tan(Math.PI / 4 + b / 2)) - q.K) / q.al + q.e * Math.log(Math.tan(Math.PI / 4 + Math.asin(q.e * Math.sin(ph)) / 2));
    ph = 2 * Math.atan(Math.exp(S)) - Math.PI / 2;
  }
  return [ph * R2D, p.lon0 + l / q.al * R2D];
}
/* Dịch datum 7 tham số qua tọa độ địa tâm (độ cao lấy 0). Chiều thuận: datum hệ (ellipsoid E) -> WGS 84; nghịch: WGS 84 -> datum hệ. */
function helmert([lon, lat], prm, inverse, E = ELL_WGS){
  const Ei = inverse ? ELL_WGS : E, Eo = inverse ? E : ELL_WGS;
  const ph = lat * D2R, la = lon * D2R, s = Math.sin(ph);
  const N = Ei.a / Math.sqrt(1 - Ei.e2 * s * s);
  const X = N * Math.cos(ph) * Math.cos(la), Y = N * Math.cos(ph) * Math.sin(la), Z = N * (1 - Ei.e2) * s;
  const k = inverse ? -1 : 1, AS = Math.PI / 648000;
  const [tx, ty, tz] = prm.slice(0, 3).map(v => v * k), [rx, ry, rz] = prm.slice(3, 6).map(v => v * AS * k), sc = 1 + prm[6] * 1e-6 * k;
  const X2 = tx + sc * (X - rz * Y + ry * Z), Y2 = ty + sc * (rz * X + Y - rx * Z), Z2 = tz + sc * (-ry * X + rx * Y + Z);
  const pp = Math.hypot(X2, Y2), lon2 = Math.atan2(Y2, X2);
  let lat2 = Math.atan2(Z2, pp * (1 - Eo.e2));
  for (let i = 0; i < 6; i++) {
    const n = Eo.a / Math.sqrt(1 - Eo.e2 * Math.sin(lat2) ** 2), h = pp / Math.cos(lat2) - n;
    lat2 = Math.atan2(Z2, pp * (1 - Eo.e2 * n / (n + h)));
  }
  return [lon2 * R2D, lat2 * R2D];
}
/* [x, y] trong hệ epsg -> [kinh độ, vĩ độ] WGS 84, và ngược lại. */
function toWgs(epsg, [x, y]){
  const d = crsDef(epsg); if (!d) return null;
  const E = ellOf(d.ell);
  let ll;
  if (d.geog) ll = [x, y];
  else if (d.merc) ll = [x / GEO_A * R2D, (2 * Math.atan(Math.exp(y / GEO_A)) - Math.PI / 2) * R2D];
  else if (d.lcc) { const [la, lo] = lccInv(x, y, d.lcc, E); ll = [lo, la]; }
  else if (d.stereo) { const [la, lo] = stInv(x, y, d.stereo, E); ll = [lo, la]; }
  else if (d.omerc) { const [la, lo] = omInv(x, y, d.omerc, E); ll = [lo, la]; }
  else { const [la, lo] = tmInv(x, y, d.tm, E); ll = [lo, la]; }
  return d.towgs84 ? helmert(ll, d.towgs84, false, E) : ll;
}
function fromWgs(epsg, ll){
  const d = crsDef(epsg); if (!d) return null;
  const E = ellOf(d.ell);
  const [lon, lat] = d.towgs84 ? helmert(ll, d.towgs84, true, E) : ll;
  if (d.geog) return [lon, lat];
  if (d.merc) return [lon * D2R * GEO_A, Math.log(Math.tan(Math.PI / 4 + lat * D2R / 2)) * GEO_A];
  if (d.lcc) return lccFwd(lat, lon, d.lcc, E);
  if (d.stereo) return stFwd(lat, lon, d.stereo, E);
  if (d.omerc) return omFwd(lat, lon, d.omerc, E);
  return tmFwd(lat, lon, d.tm, E);
}
/* Hệ có đổi được tọa độ (tính kinh vĩ độ, đổi hệ, định vị) không: cần biết phép chiếu, không chỉ có .prj. */
const heDoiDuoc = epsg => { const d = crsDef(epsg); return !!(d && (d.geog || d.merc || d.tm || d.lcc || d.stereo || d.omerc)); };

/* ============================== Đọc hệ tọa độ trong GeoTIFF (GeoKey) ==============================
   Mã EPSG chuẩn: dùng thẳng. Hệ tự định nghĩa (mã 32767, ví dụ VN-2000 theo kinh tuyến trục tỉnh không có mã EPSG):
   đọc tham số phép chiếu, datum, ellipsoid trong file; nếu trùng một hệ có mã thì quy về mã đó, nếu không thì đăng ký 'TUY:<n>'
   kèm .prj dựng từ tham số (hoặc chuỗi ESRI PE do GDAL ghi sẵn) và giữ nguyên khóa GeoKey gốc để mask xuất ra cùng hệ với ảnh. */
function docGeoKeys(fd){
  const dir = fd?.GeoKeyDirectory; if (!dir || dir.length < 4) return null;
  const dbl = fd.GeoDoubleParams ? Array.from(fd.GeoDoubleParams) : [], asc = fd.GeoAsciiParams ? String(fd.GeoAsciiParams) : '';
  const k = {};
  for (let j = 0; j < dir[3] && 4 + j * 4 + 3 < dir.length; j++) {
    const i = 4 + j * 4, id = dir[i], loc = dir[i + 1], n = dir[i + 2], off = dir[i + 3];
    k[id] = loc === 0 ? off : loc === 34736 ? (n === 1 ? dbl[off] : dbl.slice(off, off + n)) : loc === 34737 ? asc.slice(off, off + n).replace(/\|$/, '') : null;
  }
  return {k, raw: {dir: Array.from(dir), dbl, asc}};
}
const ELL_MA = {7030: [6378137, 298.257223563], 7024: [6378245, 298.3], 7015: [6377276.345, 300.8017], 7043: [6378135, 298.26], 7022: [6378388, 297]};
const DATUM_MA = {6326: 4326, 6756: 4756, 6147: 4147, 6131: 4131};
const dmsVN = v => { const a = Math.abs(v), d = Math.floor(a + 1e-9), m = Math.round((a - d) * 60 * 100) / 100; return `${v < 0 ? '-' : ''}${d}°${m ? String(m).padStart(2, '0') + '′' : ''}`; };
function heTuGeoTiff(fd){
  const G = docGeoKeys(fd); if (!G) return {epsg: null};
  const k = G.k, model = k[1024], pcs = k[3072], gcs = k[2048];
  const ma = model === 2 ? gcs : (pcs ?? gcs);
  if (ma && ma !== 32767) return {epsg: ma};
  // --- tự định nghĩa ---
  const cit = [k[3073], k[1026], k[2049]].filter(x => typeof x === 'string' && x.trim() && !/^\s*unknown\s*\|?\s*$/i.test(x));       // GDAL hay ghi 'unknown'
  const pe = cit.map(c => /ESRI PE String = (.+)$/s.exec(c)?.[1]).find(Boolean);
  const peNum = (w, n) => { const m = new RegExp(`PARAMETER\\["${n}",(-?[\\d.eE+-]+)\\]`, 'i').exec(w || ''); return m ? +m[1] : undefined; };
  // ellipsoid + datum
  let base = gcs && gcs !== 32767 ? crsDef(gcs) : null, ell, towgs84, gcsWkt;
  if (!base && DATUM_MA[k[2050]]) base = crsDef(DATUM_MA[k[2050]]);
  if (base) { ell = base.ell || [GEO_A, 1 / GEO_F]; towgs84 = base.towgs84; gcsWkt = base.wkt || GCS_WGS84; }
  else {
    ell = ELL_MA[k[2056]] || (k[2057] ? [k[2057], k[2059] || (k[2058] ? k[2057] / (k[2057] - k[2058]) : 298.257223563)] : null);
    const sp = /SPHEROID\["[^"]*",([\d.]+),([\d.]+)\]/.exec(pe || ''); if (!ell && sp) ell = [+sp[1], +sp[2]];
    ell = ell || [GEO_A, 1 / GEO_F];
    const t = k[2062]; if (Array.isArray(t) && t.length >= 3) towgs84 = [...t, 0, 0, 0, 0].slice(0, 7);
    if (towgs84 && Math.abs(towgs84[0] - VN2000_TOWGS84[0]) < 2 && Math.abs(towgs84[1] - VN2000_TOWGS84[1]) < 2) towgs84 = VN2000_TOWGS84;
    const vn = towgs84 === VN2000_TOWGS84 || /VN[-_ ]?2000|Vietnam/i.test(cit.join(' '));
    if (vn) towgs84 = VN2000_TOWGS84;
    gcsWkt = vn ? GCS_VN2000 : (Math.abs(ell[0] - GEO_A) < 0.01 && !towgs84 ? GCS_WGS84
      : `GEOGCS["GCS_Tu_dinh_nghia",DATUM["D_Tu_dinh_nghia",SPHEROID["Ellipsoid",${ell[0]},${ell[1]}]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]`);
  }
  const gcsTen = /GEOGCS\["([^"]+)"/.exec(gcsWkt)?.[1].replace(/^GCS_/, '').replace(/_/g, ' ') || 'tự định nghĩa';
  let tm = null, canh = '';
  if (model === 2) { /* hệ độ */ }
  else if (k[3075] === 1 || /Transverse_Mercator/i.test(pe || '')) {
    tm = {cm: k[3080] ?? k[3088] ?? k[3084] ?? peNum(pe, 'Central_Meridian'), lat0: k[3081] ?? k[3089] ?? k[3085] ?? peNum(pe, 'Latitude_Of_Origin') ?? 0,
          k0: k[3092] ?? k[3093] ?? peNum(pe, 'Scale_Factor') ?? 1, fe: k[3082] ?? peNum(pe, 'False_Easting') ?? 0, fn: k[3083] ?? peNum(pe, 'False_Northing') ?? 0};
    if (tm.cm == null) { tm = null; canh = 'thiếu kinh tuyến trục'; }
    if (k[3076] && k[3076] !== 9001) { tm = null; canh = 'đơn vị không phải mét'; }
  } else canh = 'phép chiếu chưa hỗ trợ đổi tọa độ (vẫn giữ nguyên hệ khi xuất)';
  // trùng hệ có mã EPSG thì dùng mã đó (.prj chuẩn, QGIS nhận đúng tên)
  const cung = (a, b, e) => Math.abs(a - b) <= e;
  const datumCung = d => (d.towgs84 || null) === (towgs84 || null) || (d.towgs84 && towgs84 && d.towgs84.every((v, i) => cung(v, towgs84[i], 1e-3)));
  const ellCung = d => { const e = d.ell || [GEO_A, 1 / GEO_F]; return cung(e[0], ell[0], 0.01) && cung(e[1], ell[1], 1e-6); };
  if (tm) {
    const ung = [...Object.keys(typeof CRS_VN !== 'undefined' ? CRS_VN : {}).map(Number), ...Array.from({length: 120}, (_, i) => (i < 60 ? 32601 : 32641) + i)];
    for (const c of ung) {
      const d = crsDef(c); if (!d?.tm) continue;
      const p = d.tm;
      if (cung(p.cm, tm.cm, 1e-7) && cung(p.lat0 || 0, tm.lat0, 1e-7) && cung(p.k0, tm.k0, 1e-9) && cung(p.fe, tm.fe, 1e-3) && cung(p.fn, tm.fn, 1e-3) && ellCung(d) && datumCung(d)) return {epsg: c, quy_ve: true, gk_raw: G.raw};
    }
  } else if (model === 2) {
    for (const c of [4326, 4756, 4147, 4131]) { const d = crsDef(c); if (ellCung(d) && datumCung(d)) return {epsg: c, quy_ve: true, gk_raw: G.raw}; }
  }
  // tên hệ: bỏ các chuỗi mô tả máy ghi (ESRI PE, "GCS Name = ... Datum = ..." của GDAL), không có thì tự đặt theo tham số
  const tenGon = (cit.find(c => !/ESRI PE String|^\s*(GCS Name|Datum|Ellipsoid|Primem)\s*=/i.test(c)) || '').replace(/\|/g, ' ').trim();
  const ten = tenGon || (tm ? `${gcsTen} / TM kinh tuyến trục ${dmsVN(tm.cm)}, k0 ${tm.k0}` : gcsTen);
  const wkt = pe || (model === 2 ? gcsWkt : tm ? `PROJCS["${(tenGon || `${gcsTen} TM ${tm.cm}`).replace(/[^\w.-]+/g, '_')}",${gcsWkt},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",${tm.fe}],PARAMETER["False_Northing",${tm.fn}],PARAMETER["Central_Meridian",${tm.cm}],PARAMETER["Scale_Factor",${tm.k0}],PARAMETER["Latitude_Of_Origin",${tm.lat0}],UNIT["Meter",1.0]]` : null);
  const def = {name: ten, geog: model === 2, tm: tm || undefined, ell, towgs84, wkt, tu_dinh_nghia: true, canh};
  let h = 0; for (const ch of JSON.stringify(G.raw)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const id = 'TUY:' + h.toString(36);
  CRS_TUY[id] = def;
  return {epsg: id, tuy: def, gk_raw: G.raw};
}
const utmFor = (lon, lat) => (lat >= 0 ? 32600 : 32700) + Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));

/* ============================== Biến đổi pixel -> tọa độ (geotransform kiểu GDAL) ============================== */
const gtOf = geo => geo.gt || [geo.ox, geo.rx, 0, geo.oy, 0, geo.ry];
const gtApply = (g, [c, r]) => [g[0] + c * g[1] + r * g[2], g[3] + c * g[4] + r * g[5]];
const gtPixSize = g => Math.sqrt(Math.abs(g[1] * g[5] - g[2] * g[4]));
/* Thông số ảnh đọc từ tọa độ: tên hệ, cỡ pixel (đơn vị hệ và quy ra mét mặt đất), phạm vi, góc trên trái, góc xoay, tâm ảnh WGS 84.
   Hệ độ (4326, VN-2000 độ) và Web Mercator được quy ra mét thật theo vĩ độ tâm ảnh. */
function geoThongSo(geo, w, h){
  if (!geo) return null;
  const g = gtOf(geo), def = geo.epsg ? crsDef(geo.epsg) : null;
  const geog = def ? !!def.geog : (+geo.epsg >= 4000 && +geo.epsg < 5000);
  const tam = gtApply(g, [w / 2, h / 2]), ll = heDoiDuoc(geo.epsg) ? toWgs(geo.epsg, tam) : (geog ? tam : null);
  const lat = ll ? ll[1] : 0, cl = Math.cos(lat * D2R);
  const [kx, ky] = geog ? [111320 * cl, 110574] : def?.merc ? [cl, cl] : [1, 1];      // đơn vị hệ -> mét mặt đất
  const sx = Math.hypot(g[1], g[4]), sy = Math.hypot(g[2], g[5]);
  const mx = Math.hypot(g[1] * kx, g[4] * ky), my = Math.hypot(g[2] * kx, g[5] * ky);
  const xoay = Math.atan2(g[4], g[1]) / D2R;
  return {epsg: geo.epsg || null, ten: def?.name || null, ho_tro: !!def, geog, sx, sy, mx, my, rongM: mx * w, caoM: my * h,
          goc: [g[0], g[3]], xoay: Math.abs(xoay) > 0.01 ? xoay : 0, ll};
}
const soVN = (v, d) => (+v).toLocaleString('vi-VN', {minimumFractionDigits: d, maximumFractionDigits: d});
const doDaiVN = m => m >= 1000 ? soVN(m / 1000, 2) + ' km' : soVN(m, 0) + ' m';
const mPxVN = m => soVN(m, m < 1 ? 2 : m < 10 ? 1 : 0);
function solveN(A, b){                                  // khử Gauss có chọn trụ; null nếu suy biến
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let k = i + 1; k < n; k++) { const f = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return x;
}
function lsq(rows, vals){                               // bình phương tối thiểu: rows·x ≈ vals
  const n = rows[0].length, A = Array.from({length: n}, () => new Array(n).fill(0)), b = new Array(n).fill(0);
  rows.forEach((r, k) => { for (let i = 0; i < n; i++) { b[i] += r[i] * vals[k]; for (let j = 0; j < n; j++) A[i][j] += r[i] * r[j]; } });
  return solveN(A, b);
}
/* Khớp pixel [cột, hàng] -> [X, Y]. mode 'north': ảnh thẳng hướng bắc (dịch + tỷ lệ, ≥2 điểm); 'affine': có xoay, nghiêng (≥3 điểm). */
function fitAffine(pairs, mode){
  if (pairs.length < (mode === 'affine' ? 3 : 2)) return null;
  // trừ trọng tâm để hệ phương trình ổn định với tọa độ lớn (UTM cỡ 10^6)
  const n = pairs.length, mc = pairs.reduce((s, p) => s + p.px[0], 0) / n, mr = pairs.reduce((s, p) => s + p.px[1], 0) / n;
  const mx = pairs.reduce((s, p) => s + p.q[0], 0) / n, my = pairs.reduce((s, p) => s + p.q[1], 0) / n;
  let g;
  if (mode === 'affine') {
    const rows = pairs.map(p => [1, p.px[0] - mc, p.px[1] - mr]);
    const ax = lsq(rows, pairs.map(p => p.q[0] - mx)), ay = lsq(rows, pairs.map(p => p.q[1] - my));
    if (!ax || !ay) return null;
    g = [mx + ax[0] - ax[1] * mc - ax[2] * mr, ax[1], ax[2], my + ay[0] - ay[1] * mc - ay[2] * mr, ay[1], ay[2]];
  } else {
    const ax = lsq(pairs.map(p => [1, p.px[0] - mc]), pairs.map(p => p.q[0] - mx)), ay = lsq(pairs.map(p => [1, p.px[1] - mr]), pairs.map(p => p.q[1] - my));
    if (!ax || !ay) return null;
    g = [mx + ax[0] - ax[1] * mc, ax[1], 0, my + ay[0] - ay[1] * mr, 0, ay[1]];
  }
  const res = pairs.map(p => { const [x, y] = gtApply(g, p.px); return Math.hypot(x - p.q[0], y - p.q[1]); });
  return {gt: g, res, rmse: Math.sqrt(res.reduce((s, v) => s + v * v, 0) / n)};
}
/* Đổi geotransform sang hệ khác: chiếu lưới 7×7 điểm rồi khớp affine; trả sai số lớn nhất (m). Ảnh và mask giữ nguyên lưới pixel. */
function reprojectGT(g, w, h, from, to){
  if (!crsDef(from) || !crsDef(to)) return null;
  const pairs = [];
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
    const px = [w * i / 6, h * j / 6], q = fromWgs(to, toWgs(from, gtApply(g, px)));
    if (!q || !q.every(Number.isFinite)) return null;
    pairs.push({px, q});
  }
  const f = fitAffine(pairs, 'affine'); if (!f) return null;
  const toM = crsDef(to).geog ? 111320 : 1;
  return {gt: f.gt, maxErrM: Math.max(...f.res) * toM};
}
const realGeo = geo => !!(geo && geo.epsg && heDoiDuoc(geo.epsg) && (geo.src === 'tif' || geo.src === 'georef'));
const fmtLL = ([lon, lat]) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
function parseLL(s){
  const n = String(s || '').replace(/[°NEne]/g, ' ').match(/-?\d+(?:[.,]\d+)?/g);
  if (!n || n.length < 2) return null;
  let [a, b] = n.slice(0, 2).map(v => +v.replace(',', '.'));
  if (Math.abs(a) > 90 && Math.abs(b) <= 90) [a, b] = [b, a];           // người dùng gõ "kinh độ, vĩ độ"
  return Math.abs(a) <= 90 && Math.abs(b) <= 180 ? [a, b] : null;       // [vĩ độ, kinh độ]
}

/* ============================== Hộp thoại định vị ảnh (Georeferencer) ============================== */
const BASEMAPS = {
  esri: {name: 'Ảnh vệ tinh (Esri World Imagery)', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', attr: 'Ảnh: Esri, Maxar, Earthstar Geographics'},
  osm: {name: 'Bản đồ OpenStreetMap', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© OpenStreetMap'},
  none: {name: 'Không dùng bản đồ nền', url: null},
};
const gx = {imgMap: null, baseMap: null, tiles: null, img: null, pts: [], fit: null, epsg: null, prev: null, prevLab: null, url: null, own: false, tileOk: 0, tileBad: 0};
const AffineImg = window.L ? L.Layer.extend({
  initialize(url, w, h, toLL, opacity){ Object.assign(this, {url, w, h, toLL, opacity}); },
  onAdd(map){
    const el = this.el = L.DomUtil.create('img', 'geo-prev');
    el.src = this.url; el.style.cssText = `position:absolute;left:0;top:0;width:${this.w}px;height:${this.h}px;transform-origin:0 0;pointer-events:none;opacity:${this.opacity}`;
    map.getPane('geoPrevPane').appendChild(el);
    map.on('zoomend moveend viewreset resize', this.update, this);
    this.update();
  },
  onRemove(map){ this.el.remove(); map.off('zoomend moveend viewreset resize', this.update, this); },
  setOpacity(o){ this.opacity = o; if (this.el) this.el.style.opacity = o; },
  update(){
    const m = this._map; if (!m) return;
    const [p0, p1, p2] = [[0, 0], [this.w, 0], [0, this.h]].map(p => m.latLngToLayerPoint(this.toLL(p)));
    this.el.style.transform = `matrix(${(p1.x - p0.x) / this.w},${(p1.y - p0.y) / this.w},${(p2.x - p0.x) / this.h},${(p2.y - p0.y) / this.h},${p0.x},${p0.y})`;
  },
}) : null;
const gcpIcon = (n, done) => L.divIcon({className: 'gcp' + (done ? ' ok' : ''), html: `<span>${n}</span>`, iconSize: [22, 22], iconAnchor: [11, 11]});

function openGeoref(){
  if (!cur || !cur.w) { toast('Mở một ảnh trước đã.', 'warn'); return; }
  const dlg = $('#dlgGeo'); dlg.showModal();
  $('#geoTitle').textContent = `Định vị ảnh ${cur.id}`;
  if (!gx.baseMap) {
    gx.imgMap = L.map('geoImg', {crs: L.CRS.Simple, minZoom: -6, maxZoom: 6, zoomSnap: 0.25, attributionControl: false, doubleClickZoom: false});
    gx.baseMap = L.map('geoBase', {zoomAnimation: false, maxZoom: 21, doubleClickZoom: false});
    gx.baseMap.createPane('geoPrevPane').style.zIndex = 350;
    gx.baseMap.attributionControl.setPrefix(false);
    gx.imgMap.on('click', e => addGcp('px', [Math.round(e.latlng.lng * 10) / 10, Math.round(-e.latlng.lat * 10) / 10]));
    gx.baseMap.on('click', e => addGcp('ll', [e.latlng.lat, e.latlng.lng]));
    setBasemap(prefs.basemap || 'esri');
  }
  // nạp ảnh đang mở
  if (gx.img !== cur) {
    gx.imgMap.eachLayer(l => gx.imgMap.removeLayer(l)); gx.imgMap._imgLayer = null;
    clearGcpMarkers(); if (gx.prev) { gx.baseMap.removeLayer(gx.prev); gx.prev = null; } if (gx.prevLab) { gx.baseMap.removeLayer(gx.prevLab); gx.prevLab = null; }
    if (gx.own && gx.url) URL.revokeObjectURL(gx.url);
    gx.img = cur; gx.url = null; gx.own = false;
    gx.pts = (cur.geo?.src === 'georef' && cur.geo.gcp ? cur.geo.gcp : []).map(p => ({px: p.px, ll: p.ll}));
    $('#geoMode').value = cur.geo?.src === 'georef' ? cur.geo.kieu || 'north' : 'north';
    $('#geoCrs').value = cur.geo?.src === 'georef' && cur.geo.chon_he !== 'auto' ? String(cur.geo.epsg) : 'auto';
  }
  if (!gx.own) gx.url = overlay?._baseUrl || overlay?._url || null;          // ảnh trên bản đồ chính (URL đổi mỗi lần mở lại ảnh)
  setTimeout(async () => {
    gx.imgMap.invalidateSize(); gx.baseMap.invalidateSize();
    if (!gx.url) { gx.url = URL.createObjectURL(await blobXemTruoc(anhXemTruoc(curPixels))); gx.own = true; }
    if (!gx.imgMap._imgLayer || gx.imgMap._imgLayer._url !== gx.url) {
      gx.imgMap._imgLayer = L.imageOverlay(gx.url, [[-cur.h, 0], [0, cur.w]], {interactive: false}).addTo(gx.imgMap);
      gx.imgMap._imgLayer._url = gx.url;
    }
    gx.imgMap.fitBounds([[-cur.h, 0], [0, cur.w]]);
    if (realGeo(cur.geo)) {
      const g = gtOf(cur.geo), cs = [[0, 0], [cur.w, 0], [cur.w, cur.h], [0, cur.h]].map(p => toWgs(cur.geo.epsg, gtApply(g, p)));
      gx.baseMap.fitBounds(cs.map(([lo, la]) => [la, lo]), {padding: [30, 30]});
    } else if (!gx.baseMap._loaded) gx.baseMap.setView([16.2, 106.5], 6);
    refreshGeo();
  }, 30);
}
function setBasemap(k){
  prefs.basemap = k; savePrefs();
  if (gx.tiles) { gx.baseMap.removeLayer(gx.tiles); gx.tiles = null; }
  gx.tileOk = gx.tileBad = 0; $('#geoTileWarn').hidden = true;
  const b = BASEMAPS[k];
  if (b?.url) {
    gx.tiles = L.tileLayer(b.url, {maxZoom: 21, maxNativeZoom: 19, attribution: b.attr, crossOrigin: false}).addTo(gx.baseMap);
    gx.tiles.on('tileload', () => { gx.tileOk++; $('#geoTileWarn').hidden = true; });
    gx.tiles.on('tileerror', () => { gx.tileBad++; if (gx.tileBad >= 6 && !gx.tileOk) $('#geoTileWarn').hidden = false; });
  }
  $('#geoBasemap').value = k;
}
function addGcp(side, v){
  const other = side === 'px' ? 'll' : 'px';
  let p = gx.pts.find(q => !q[side] && q[other]);
  if (!p) { p = {px: null, ll: null}; gx.pts.push(p); }
  p[side] = v;
  refreshGeo();
}
function clearGcpMarkers(){ gx.pts.forEach(p => { p.mi?.remove(); p.mb?.remove(); p.mi = p.mb = null; }); }
function targetEpsg(){
  const v = $('#geoCrs').value;
  if (v !== 'auto') return +v;
  const ll = gx.pts.filter(p => p.ll);
  if (!ll.length) return 32648;
  const lat = ll.reduce((s, p) => s + p.ll[0], 0) / ll.length, lon = ll.reduce((s, p) => s + p.ll[1], 0) / ll.length;
  return utmFor(lon, lat);
}
function refreshGeo(){
  if (!gx.baseMap) return;
  clearGcpMarkers();
  const mode = $('#geoMode').value, epsg = gx.epsg = targetEpsg();
  const done = gx.pts.filter(p => p.px && p.ll);
  gx.fit = fitAffine(done.map(p => ({px: p.px, q: fromWgs(epsg, [p.ll[1], p.ll[0]])})), mode);
  gx.pts.forEach((p, i) => {
    const ok = !!(p.px && p.ll);
    if (p.px) {
      p.mi = L.marker([-p.px[1], p.px[0]], {icon: gcpIcon(i + 1, ok), draggable: true}).addTo(gx.imgMap);
      p.mi.on('dragend', e => { const ll = e.target.getLatLng(); p.px = [Math.round(ll.lng * 10) / 10, Math.round(-ll.lat * 10) / 10]; refreshGeo(); });
    }
    if (p.ll) {
      p.mb = L.marker(p.ll, {icon: gcpIcon(i + 1, ok), draggable: true}).addTo(gx.baseMap);
      p.mb.on('dragend', e => { const ll = e.target.getLatLng(); p.ll = [ll.lat, ll.lng]; refreshGeo(); });
    }
  });
  const unitM = crsDef(epsg)?.geog ? 111320 : 1;
  let k = 0;
  $('#geoPts').innerHTML = gx.pts.length ? gx.pts.map((p, i) => {
    const r = p.px && p.ll && gx.fit ? gx.fit.res[k++] * unitM : null;
    return `<tr><td class="mono">${i + 1}</td><td class="mono">${p.px ? `${p.px[0]}, ${p.px[1]}` : '<span class="hint">bấm ảnh</span>'}</td>
      <td><input class="mono" data-ll="${i}" value="${p.ll ? `${p.ll[0].toFixed(6)}, ${p.ll[1].toFixed(6)}` : ''}" placeholder="vĩ độ, kinh độ" aria-label="Tọa độ điểm ${i + 1}"></td>
      <td class="mono ${r != null && gx.fit && r > 3 * Math.max(gx.fit.rmse * unitM, 0.5) ? 'bad' : ''}">${r != null ? nf1.format(r) + ' m' : ''}</td>
      <td><button class="btn ghost icon-btn" type="button" data-delpt="${i}" aria-label="Xóa điểm ${i + 1}">✕</button></td></tr>`;
  }).join('') : '<tr><td colspan="5" class="hint">Chưa có điểm. Bấm một điểm dễ nhận trên ảnh (bên trái), rồi bấm đúng điểm đó trên bản đồ nền (bên phải), hoặc gõ tọa độ vào ô.</td></tr>';
  const need = mode === 'affine' ? 3 : 2;
  if (gx.fit) {
    const ps = gtPixSize(gx.fit.gt) * unitM;
    $('#geoFit').innerHTML = `<b>${done.length} điểm</b> · sai số trung bình (RMSE) <b>${nf1.format(gx.fit.rmse * unitM)} m</b> ≈ ${nf1.format(gx.fit.rmse * unitM / ps)} pixel · 1 pixel ≈ ${ps.toFixed(2)} m · ${esc(crsDef(epsg).name)}`
      + (done.length === need ? '<br><span class="hint">Mới đủ số điểm tối thiểu nên sai số luôn ≈ 0. Thêm 2–4 điểm nữa ở các góc ảnh để kiểm tra.</span>' : '');
  } else $('#geoFit').innerHTML = `<span class="hint">Cần ít nhất ${need} cặp điểm (${mode === 'affine' ? 'có xoay' : 'thẳng hướng bắc'}). Đang có ${done.length}.</span>`;
  $('#geoApply').disabled = !gx.fit;
  $('#geoReset').hidden = !(cur && cur.geo?.src === 'georef');
  drawGeoPreview();
}
function drawGeoPreview(){
  if (gx.prev) { gx.baseMap.removeLayer(gx.prev); gx.prev = null; }
  if (gx.prevLab) { gx.baseMap.removeLayer(gx.prevLab); gx.prevLab = null; }
  let g = null, epsg = null;
  if (gx.fit) { g = gx.fit.gt; epsg = gx.epsg; }
  else if (gx.img && realGeo(gx.img.geo)) { g = gtOf(gx.img.geo); epsg = gx.img.geo.epsg; }
  if (!g || !gx.url || !gx.img) return;
  const toLL = p => { const [lo, la] = toWgs(epsg, gtApply(g, p)); return L.latLng(la, lo); };
  gx.prev = new AffineImg(gx.url, gx.img.w, gx.img.h, toLL, +$('#geoOp').value).addTo(gx.baseMap);
  if ($('#geoLab').checked && gx.img === cur) {
    const lines = [];
    feats.forEach(r => {
      const c = clsByNum(r.cls), col = r.cls === ZONE_CLS ? '#f97316' : c ? c.color : '#94a3b8';
      polysOf(serialize(r).geom).forEach(poly => poly.forEach(ring => lines.push(L.polyline(ring.map(toLL), {color: col, weight: 1.6, interactive: false}))));
    });
    gx.prevLab = L.layerGroup(lines).addTo(gx.baseMap);
  }
}
function applyGeoref(){
  if (!gx.fit || !cur || gx.img !== cur) return;
  const done = gx.pts.filter(p => p.px && p.ll), unitM = crsDef(gx.epsg).geog ? 111320 : 1;
  if (!('geoGoc' in cur)) cur.geoGoc = cur.geo || null;
  cur.geo = {epsg: gx.epsg, gt: gx.fit.gt, src: 'georef', kieu: $('#geoMode').value, chon_he: $('#geoCrs').value,
    gcp: done.map(p => ({px: p.px, ll: p.ll})), rmse_m: Math.round(gx.fit.rmse * unitM * 100) / 100};
  cur.history.push({t: nowISO(), su_kien: 'dinh_vi_anh', he: `EPSG:${gx.epsg}`, so_diem: done.length, rmse_m: cur.geo.rmse_m});
  persistState(cur); renderAll();
  if (typeof DQNA !== 'undefined') DQNA.capNhatTuGeo(cur);                   // AirLabel DQNA: dòng sổ lên mức B kèm RMSE
  toast(`Đã định vị ${cur.id}: EPSG:${gx.epsg}, ${done.length} điểm, sai số ${nf1.format(cur.geo.rmse_m)} m. Khi xuất, ảnh, nhãn và mask mang tọa độ này.`, 'ok', 8000);
}
function resetGeoref(){
  if (!cur || cur.geo?.src !== 'georef') return;
  cur.geo = cur.geoGoc ?? null; delete cur.geoGoc;
  cur.history.push({t: nowISO(), su_kien: 'bo_dinh_vi'});
  gx.pts = []; persistState(cur); renderAll(); refreshGeo();
  if (typeof DQNA !== 'undefined') DQNA.capNhatTuGeo(cur);                   // trả dòng sổ về như lúc nhận
  toast(`Đã bỏ định vị, ${cur.id} quay về tọa độ gốc của file.`);
}
function cursorGeoText(p){
  if (!cur || !realGeo(cur.geo)) return '';
  const ll = toWgs(cur.geo.epsg, gtApply(gtOf(cur.geo), p));
  return ll ? ' · ' + fmtLL(ll) : '';
}
/* Sự kiện của hộp thoại (gắn một lần). */
(function wireGeo(){
  const dlg = document.getElementById('dlgGeo'); if (!dlg) return;
  $('#geoBasemap').innerHTML = Object.entries(BASEMAPS).map(([k, b]) => `<option value="${k}">${esc(b.name)}</option>`).join('');
  $('#geoCrs').innerHTML = '<option value="auto">Tự chọn UTM WGS 84 theo vị trí</option>' + OUT_CRS.filter(e => e !== 3857 && e !== 4756).map(e => `<option value="${e}">EPSG:${e} · ${esc(crsDef(e).name)}</option>`).join('');
  $('#geoBasemap').addEventListener('change', e => setBasemap(e.target.value));
  $('#geoMode').addEventListener('change', refreshGeo);
  $('#geoCrs').addEventListener('change', refreshGeo);
  $('#geoOp').addEventListener('input', e => gx.prev?.setOpacity(+e.target.value));
  $('#geoLab').addEventListener('change', drawGeoPreview);
  $('#geoGo').addEventListener('click', () => {
    const ll = parseLL($('#geoSearch').value);
    if (!ll) { toast('Gõ tọa độ dạng “vĩ độ, kinh độ”, ví dụ 21.2187, 105.8042', 'warn'); return; }
    gx.baseMap.setView(ll, Math.max(gx.baseMap.getZoom(), 15));
  });
  $('#geoSearch').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#geoGo').click(); } });
  $('#geoPts').addEventListener('change', e => {
    const i = e.target.dataset.ll; if (i == null) return;
    const v = e.target.value.trim(), ll = v ? parseLL(v) : null;
    if (v && !ll) { toast('Không đọc được tọa độ. Dạng đúng: 21.2187, 105.8042', 'warn'); return; }
    gx.pts[+i].ll = ll; refreshGeo();
    if (ll) gx.baseMap.panTo(ll);
  });
  $('#geoPts').addEventListener('click', e => {
    const b = e.target.closest('[data-delpt]'); if (!b) return;
    clearGcpMarkers(); gx.pts.splice(+b.dataset.delpt, 1); refreshGeo();
  });
  $('#geoClear').addEventListener('click', () => { clearGcpMarkers(); gx.pts = []; refreshGeo(); });
  $('#geoApply').addEventListener('click', applyGeoref);
  $('#geoReset').addEventListener('click', resetGeoref);
})();
