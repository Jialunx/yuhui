// 太阳位置（和 Python 版 geo.py 同一套 NOAA 公式），返回 [真方位角, 含折射的视高度]，单位度
const rad = x => x * Math.PI / 180, deg = x => x * 180 / Math.PI;
function sunPos(lat, lon, ms) {
  const jd = ms / 86400000 + 2440587.5, T = (jd - 2451545) / 36525;
  const L0 = ((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360 + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T), e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(rad(M)) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(rad(2 * M)) * (0.019993 - 0.000101 * T) + Math.sin(rad(3 * M)) * 0.000289;
  const om = 125.04 - 1934.136 * T, lam = L0 + C - 0.00569 - 0.00478 * Math.sin(rad(om));
  const eps = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(rad(om));
  const decl = Math.asin(Math.sin(rad(eps)) * Math.sin(rad(lam))), y = Math.tan(rad(eps) / 2) ** 2;
  const eot = 4 * deg(y * Math.sin(2 * rad(L0)) - 2 * e * Math.sin(rad(M)) + 4 * e * y * Math.sin(rad(M)) * Math.cos(2 * rad(L0)) - 0.5 * y * y * Math.sin(4 * rad(L0)) - 1.25 * e * e * Math.sin(2 * rad(M)));
  const tst = (((ms / 60000) % 1440) + eot + 4 * lon + 1440 * 2) % 1440;
  const ha = tst / 4 < 0 ? tst / 4 + 180 : tst / 4 - 180;
  const zen = Math.acos(Math.sin(rad(lat)) * Math.sin(decl) + Math.cos(rad(lat)) * Math.cos(decl) * Math.cos(rad(ha)));
  let az = deg(Math.acos(Math.max(-1, Math.min(1, (Math.sin(rad(lat)) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(rad(lat)) * Math.sin(zen))))));
  az = ha > 0 ? (az + 180) % 360 : (540 - az) % 360;
  let el = 90 - deg(zen);
  const te = Math.tan(rad(el));
  const r = el > 85 ? 0 : el > 5 ? 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5 : el > -0.575 ? 1735 + el * (-518.2 + el * (103.4 + el * (-12.79 + el * 0.711))) : -20.774 / te;
  return [az, el + r / 3600];
}


// —— 日落数据过期了就在手机上现算：data.js 是 build.py 某天生成的一年数据，过了最后一天（或者快到了）
// 就用同一套算法（天际线 + 地标都在 data.js 里）往后补，保证从今天起至少还有 40 天 ——
(() => {
  const D = window.SUNSET_DATA; if (!D || !D.spots || !D.spots.length) return;
  const LON = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hour12: false });
  const fmt = ms => LON.format(new Date(ms));
  const ymd = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(ms));
  const today = ymd(Date.now()), need = 40;
  const SUN_R = 0.27;
  function blocker(angle, dist, az, lms) {
    for (const lm of lms) if (Math.abs(lm.az - az) < 0.8 && Math.abs(lm.dist - dist) < 250) return `落在${lm.name}后面`;
    if (angle < 0.3) return '几乎贴着地平线落下，前方很开阔';
    if (dist < 60) return `被身边约 ${dist.toFixed(0)} 米处的树或建筑挡住`;
    return `落进约 ${dist.toFixed(0)} 米外、比你高约 ${(Math.tan(angle * Math.PI / 180) * dist).toFixed(0)} 米的建筑或树后面`;
  }
  function day(sp, dstr) {
    const H = sp.horizon, n = H.angle.length;
    const hzAt = az => { const f = (az - H.az0) / H.step; if (f < 0 || f > n - 1) return NaN; const i = Math.floor(f), u = f - i; return H.angle[i] * (1 - u) + (H.angle[Math.min(n - 1, i + 1)]) * u; };
    const [y, m, d] = dstr.split('-').map(Number), start = Date.UTC(y, m - 1, d, 14, 30);
    const ts = [], az = [], el = [];
    for (let t = start; t < start + 8.5 * 3600e3; t += 20e3) { const [a, e] = sunPos(sp.lat, sp.lon, t); ts.push(t); az.push(a); el.push(e); }
    const astroI = Math.max(0, el.findIndex(e => e + SUN_R < 0)), goldI = Math.max(0, el.findIndex(e => e < 6));
    const vis = ts.map((_, i) => i < astroI && el[i] + SUN_R > hzAt(az[i]));
    const rec = { d: dstr, astro: fmt(ts[astroI]), astroAz: Math.round(az[astroI] * 10) / 10, gold: fmt(ts[goldI]) };
    const last = vis.lastIndexOf(true);
    if (last < 0) Object.assign(rec, { actual: null, lost: null, lightMin: 0, block: '傍晚太阳一直被挡住，这里看不到日落' });
    else {
      const j = Math.max(0, Math.min(n - 1, Math.round((az[last] - H.az0) / H.step)));
      Object.assign(rec, { actual: fmt(ts[last]), actualAz: Math.round(az[last] * 10) / 10, lost: Math.round((ts[astroI] - ts[last]) / 60e3),
        lightMin: Math.round(vis.slice(goldI, astroI).filter(Boolean).length * 20 / 60),
        block: blocker(H.angle[j], (H.dist || [])[j] ?? 0, az[last], sp.landmarks || []) });
    }
    rec.align = [];
    for (const lm of sp.landmarks || []) {
      if (!lm.visible) continue;
      const i = ts.findIndex((_, k) => Math.abs(az[k] - lm.az) < 0.5 && el[k] - SUN_R < lm.top && el[k] + SUN_R > lm.front && k <= astroI);
      if (i >= 0) rec.align.push({ name: lm.name, t: fmt(ts[i]) });
    }
    return rec;
  }
  window.sunDayCalc = day;   // 调试和自检用：和 build.py 算的对比
  for (const sp of D.spots) {
    if (!sp.days || !sp.horizon) continue;
    // 过去的日子扔掉（数组第一天 = 今天，各处都这么假设过），再往后补到今天 + 40 天
    const i0 = sp.days.findIndex(x => x.d >= today);
    if (i0 > 0) sp.days.splice(0, i0); else if (i0 < 0) sp.days.length = 0;
    let lastMs = sp.days.length ? Date.parse(sp.days[sp.days.length - 1].d + 'T12:00Z') : Date.parse(today + 'T12:00Z') - 86400e3;
    while (sp.days.length < need) { lastMs += 86400e3; sp.days.push(day(sp, ymd(lastMs))); }
  }
})();
