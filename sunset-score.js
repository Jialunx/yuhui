// 日落好不好看：用 Open-Meteo 的低/中/高云量预报，在观景点和往日落方向 30–400 公里的 6 个点上打分。
// 思路和 firesky 一样：中高云是"画布"，往西几百公里的光路要通透，头顶低云别太厚，别下雨。
// 依赖 sun.js（sunPos、rad、deg）。
const SS = (() => {
  const UP_KM = [0, 30, 80, 150, 250, 400];
  const cache = {};
  const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  function destPoint(lat, lon, az, km) {
    const d = km / 6371, b = rad(az), p1 = rad(lat), l1 = rad(lon);
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
    const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [deg(p2), deg(l2)];
  }

  // 坐标取整到 0.02°（约 2 公里，和天气模型格距相当）：预报服务看不到观景点的精确位置
  const r2 = v => (Math.round(v / 0.02) * 0.02).toFixed(2);

  // 5 个天气模型 + ECMWF 51 个集合成员。模型权重来自回测（verify/backtest.py → calib.js：日落时刻对 6 个机场实测云量的误差）
  const MODELS = ['ukmo_seamless', 'ecmwf_ifs025', 'icon_seamless', 'gfs_seamless', 'meteofrance_seamless'];
  const MODEL_NAME = { ukmo_seamless: '英国气象局', ecmwf_ifs025: 'ECMWF', icon_seamless: '德国 ICON', gfs_seamless: '美国 GFS', meteofrance_seamless: '法国 Météo' };
  const CAL = () => window.SS_CALIB || {};
  const VARS = 'cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation';
  const KEYS = [['L', 'cloud_cover_low'], ['M', 'cloud_cover_mid'], ['H', 'cloud_cover_high'], ['P', 'precipitation']];

  async function fetchClouds(lat, lon, az) {
    const pts = UP_KM.map(k => destPoint(lat, lon, az, k));
    const qs = '&latitude=' + pts.map(p => r2(p[0])).join(',') + '&longitude=' + pts.map(p => r2(p[1])).join(',');
    if (cache[qs] !== undefined) return cache[qs];
    // 手机里缓存 45 分钟：模型每几个小时才更新一次，没必要每次打开都重新取（Open-Meteo 免费额度有限）
    // 取不到新的（没网、被限流）就用 12 小时内上一次取到的，并记下是几点的预报
    let staleAt = null;
    const get = async url => {
      const k = 'om:' + url;
      let c = null;
      try { c = JSON.parse(localStorage.getItem(k)); if (c && Date.now() - c.at < 45 * 60e3) return c.js; } catch (e) {}
      let js;
      try {
        const r = await fetch(window.omURL ? window.omURL(url) : url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        js = await r.json(); if (js.error) throw new Error(js.reason); js = Array.isArray(js) ? js : [js];
      } catch (e) {
        if (c && c.js && Date.now() - c.at < 12 * 3600e3) { staleAt = Math.min(staleAt ?? Infinity, c.at); return c.js; }
        throw e;
      }
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) { const kk = localStorage.key(i); if (kk && kk.startsWith('om:') && kk !== k) { const c = JSON.parse(localStorage.getItem(kk)); if (!c || Date.now() - c.at > 12 * 3600e3) localStorage.removeItem(kk); } }
        localStorage.setItem(k, JSON.stringify({ at: Date.now(), js }));
      } catch (e) {}
      return js;
    };
    try {
      const [det, ens] = await Promise.all([
        get('https://api.open-meteo.com/v1/forecast?hourly=' + VARS + '&models=' + MODELS.join(',') + '&forecast_days=8&timezone=GMT' + qs),
        get('https://ensemble-api.open-meteo.com/v1/ensemble?hourly=' + VARS + '&models=ecmwf_ifs025&forecast_days=8&timezone=GMT' + qs).catch(() => null),
      ]);
      const times = det[0].hourly.time.map(t => Date.parse(t + ':00Z'));
      const W = CAL().weights || {};
      const members = [];
      const mk = (js, suf) => Object.fromEntries(KEYS.map(([k, v]) => [k, k === 'P' ? js[0].hourly[v + suf] : js.map(x => x.hourly[v + suf])]));
      for (const m of MODELS) { const x = mk(det, '_' + m); if (x.L[0]) members.push({ src: m, kind: 'model', w: W[m] || 1, ...x }); }
      if (ens) {
        const et = ens[0].hourly.time.map(t => Date.parse(t + ':00Z'));
        const off = Math.round((et[0] - times[0]) / 3600e3);
        for (let k = 0; k <= 50; k++) {
          const x = mk(ens, k ? '_member' + String(k).padStart(2, '0') : '');
          if (!x.L[0]) continue;
          const pad = a => a && (off > 0 ? Array(off).fill(null).concat(a) : a.slice(-off));
          members.push({ src: 'ens' + k, kind: 'ens', w: 1, L: x.L.map(pad), M: x.M.map(pad), H: x.H.map(pad), P: pad(x.P) });
        }
      }
      // 渲染 3D 天空用的"平均云"：只用确定性模型按权重平均
      const det5 = members.filter(m => m.kind === 'model'), wsum = det5.reduce((s, m) => s + m.w, 0);
      const avg = (k, pi) => times.map((_, i) => {
        let s = 0, w = 0;
        for (const m of det5) { const v = pi == null ? m[k][i] : m[k][pi][i]; if (v != null) { s += v * m.w; w += m.w; } }
        return w ? s / w : null;
      });
      cache[qs] = { times, members, L: pts.map((_, pi) => avg('L', pi)), M: pts.map((_, pi) => avg('M', pi)), H: pts.map((_, pi) => avg('H', pi)), P: avg('P') };
      cache[qs].wsum = wsum;
      if (staleAt != null) { cache[qs].staleAt = staleAt; const fresh = cache[qs]; delete cache[qs]; return fresh; }   // 旧预报不记进内存，下次再试新的
    } catch (e) { return null; }   // 取不到也不记，下次再试
    return cache[qs];
  }

  function at(fc, ms, src = fc) {
    const t = fc.times, i = Math.max(0, Math.min(t.length - 2, Math.floor((ms - t[0]) / 3600e3)));
    const f = Math.max(0, Math.min(1, (ms - t[i]) / 3600e3));
    let bad = false;
    const lerp = s => { const a = s && s[i], b = s && s[i + 1]; if (a == null || b == null) { bad = true; return 0; } return a * (1 - f) + b * f; };
    const r = { L: src.L.map(lerp), M: src.M.map(lerp), H: src.H.map(lerp) };
    if (bad) return null;
    const p = src.P ? lerp(src.P) : 0;          // 降水缺值当 0
    return { ...r, P: bad ? 0 : p };
  }

  // 把原始打分换成"真的会烧起来的概率"：有 30 天以上的对照（摄像头 + 手机里的评价）才用校准表，否则原样
  // 没有全局校准表时，用这台手机里自己打的分（"这次晚霞怎么样"）校准：
  // 按当时给出的百分比分 5 档，每档实际"烧起来"的比例（一般算半个），再和原值按 4 次的权重混合，档与档之间保持单调。
  // 至少 8 次打分才用；打分只在手机里，不上传。
  let LOCAL = undefined;
  function localMap() {
    if (LOCAL !== undefined) return LOCAL;
    LOCAL = null;
    try {
      const rs = (JSON.parse(localStorage.getItem('yuhui.ratings')) || []).filter(x => x && x.r && (typeof x.raw === 'number' || typeof x.pct === 'number')).map(x => ({ ...x, v: typeof x.raw === 'number' ? x.raw : x.pct / 100 }));
      if (rs.length < 8) return LOCAL;
      const E = [0, 0.15, 0.3, 0.5, 0.7, 1.0], PRIOR = 4, pts = [[0, 0]];
      for (let b = 0; b < E.length - 1; b++) {
        const c = (E[b] + E[b + 1]) / 2, inb = rs.filter(x => x.v >= E[b] && (x.v < E[b + 1] || b === E.length - 2));
        const hit = inb.reduce((a, x) => a + (x.r === 'burn' ? 1 : x.r === 'good' ? 0.75 : x.r === 'meh' ? 0.5 : 0), 0);
        pts.push([c, (hit + PRIOR * c) / (inb.length + PRIOR)]);
      }
      pts.push([1, Math.max(pts[pts.length - 1][1], 0.95)]);
      for (let i = 1; i < pts.length; i++) pts[i][1] = Math.max(pts[i][1], pts[i - 1][1]);
      LOCAL = { map: pts, n: rs.length };
    } catch (e) {}
    return LOCAL;
  }
  function calibrate(x) {
    let mp = CAL().cal && CAL().cal.map;
    if (!mp || mp.length < 2) { const lm = localMap(); if (!lm) return x; mp = lm.map; }
    if (x <= mp[0][0]) return mp[0][1] * x / Math.max(mp[0][0], 1e-6);
    for (let i = 0; i < mp.length - 1; i++) if (x <= mp[i + 1][0]) { const f = (x - mp[i][0]) / (mp[i + 1][0] - mp[i][0]); return mp[i][1] + f * (mp[i + 1][1] - mp[i][1]); }
    return mp[mp.length - 1][1];
  }

  const YES = 0.35;
  // 某一刻的综合判断：5 个模型（按回测权重）占一半，51 个集合成员占一半。
  // 返回百分比、各模型/成员的分数、中间一半成员落在哪（lo–hi），以及有多确定。
  function prob(fc, ms) {
    const mean = at(fc, ms);
    const main = mean ? score(mean) : null;
    const det = [], ens = [];
    for (const m of fc.members || []) {
      const v = at(fc, ms, m);
      if (!v) continue;
      (m.kind === 'model' ? det : ens).push({ src: m.src, w: m.w, s: score(v).score });
    }
    if (!det.length) return main && { ...main, raw: main.score, models: [], ens: [], conf: '—' };
    const wm = det.reduce((a, x) => a + x.s * x.w, 0) / det.reduce((a, x) => a + x.w, 0);
    const em = ens.length ? ens.reduce((a, x) => a + x.s, 0) / ens.length : wm;
    const raw = ens.length ? 0.5 * wm + 0.5 * em : wm;
    const all = [...det.map(x => x.s), ...ens.map(x => x.s)].sort((a, b) => a - b);
    const q = p => all[Math.min(all.length - 1, Math.floor(p * all.length))];
    const lo = q(0.2), hi = q(0.8);
    const lead = (ms - Date.now()) / 86400e3;
    // 一致率：和百分比同一套权重——5 个模型（按回测权重）占一半、51 个集合成员占一半；分数 ≥ 35% 算"会有晚霞"
    const detK = det.filter(x => x.s >= YES).length, ensK = ens.filter(x => x.s >= YES).length;
    const detY = det.reduce((a, x) => a + (x.s >= YES) * x.w, 0) / det.reduce((a, x) => a + x.w, 0);
    const yesW = ens.length ? 0.5 * detY + 0.5 * ensK / ens.length : detY;
    const agree = Math.max(yesW, 1 - yesW), n = all.length, yes = detK + ensK;
    const conf = lead > 3 ? '仅供参考' : agree >= 0.8 ? '把握较大' : agree >= 0.6 ? '把握一般' : '各模型分歧大';
    return { ...main, score: calibrate(raw), raw, lo: calibrate(lo), hi: calibrate(hi), n, yes, agree, yesW, detK, ensK, conf, lead,
      models: det.map(x => ({ ...x, name: MODEL_NAME[x.src] })), ens: ens.map(x => x.s), calibrated: !!(CAL().cal && CAL().cal.map), localCal: !(CAL().cal && CAL().cal.map) && localMap() ? localMap().n : 0 };
  }
  // 日落可见度（sunset-visibility.js 的 SV，Geograph 拍摄记录回测）：和 prob() 同一套权重——5 个模型按回测权重占一半、51 个成员占一半。
  // 只取一个时刻（拟合用的是日落后 10 分钟），不在前后取最大值。返回百分位均值、20%–80% 区间和文字。
  function vis(fc, ms) {
    if (!window.SV || !fc) return null;
    const det = [], ens = [];
    for (const m of fc.members || []) {
      const v = at(fc, ms, m);
      if (v) (m.kind === 'model' ? det : ens).push({ w: m.w, p: SV.visibility(v).pct });
    }
    if (!det.length) { const v = at(fc, ms); if (!v) return null; const r = SV.visibility(v); return { pct: r.pct, lo: r.pct, hi: r.pct, label: r.label }; }
    const wm = det.reduce((a, x) => a + x.p * x.w, 0) / det.reduce((a, x) => a + x.w, 0);
    const em = ens.length ? ens.reduce((a, x) => a + x.p, 0) / ens.length : wm;
    const pct = ens.length ? 0.5 * wm + 0.5 * em : wm;
    // 区间也按同一套权重取（加权分位数），这样均值总落在区间附近
    const dw = det.reduce((a, x) => a + x.w, 0), half = ens.length ? 0.5 : 1;
    const all = [...det.map(x => ({ p: x.p, w: half * x.w / dw })), ...ens.map(x => ({ p: x.p, w: 0.5 / ens.length }))].sort((a, b) => a.p - b.p);
    const q = f => { let c = 0; for (const x of all) { c += x.w; if (c >= f) return x.p; } return all[all.length - 1].p; };
    const label = pct >= 80 ? '很适合看日落' : pct >= 60 ? '适合' : pct >= 40 ? '一般' : pct >= 20 ? '不太好' : '基本看不到';
    return { pct, lo: q(0.2), hi: q(0.8), label };
  }
  const covers = (fc, ms) => fc && ms >= fc.times[0] && ms <= fc.times[fc.times.length - 1];

  function score({ L, M, H, P = 0 }) {
    const avg = (a, i0) => a.slice(i0).reduce((s, v) => s + v, 0) / (a.length - i0) / 100;
    const trans = Math.max(0.06, (1 - 0.85 * avg(L, 3)) * (1 - 0.45 * avg(M, 3)));
    const canvasNear = Math.max((M[0] + M[1] + M[2]) / 300, (H[0] + H[1] + H[2]) / 300);
    const overhead = 1 - 0.85 * ss(0.4, 0.9, (L[0] + L[1]) / 200);
    const rain = 1 - 0.75 * ss(0.1, 1.0, P);
    const s = Math.min(1, ss(0.08, 0.6, canvasNear) * trans * overhead * rain * 1.1);
    let text, short;
    if (P > 0.5) { text = '日落前后有雨：大概率看不到。'; short = '有雨'; }
    else if (canvasNear < 0.12 && avg(L, 0) < 0.15) { text = '几乎没有中高云：日落会很干净，太阳圆盘清楚，但天空不太会烧起来。'; short = '晴，干净'; }
    else if (overhead < 0.4) { text = '头顶低云太厚：太阳和晚霞大概率都看不到。'; short = '阴天'; }
    else if (trans < 0.4) { text = '往西几百公里有厚低云挡光：头顶的云大概率照不红，会是灰色的。'; short = '西边挡光'; }
    else if (s > 0.5) { text = '中高云多、往西光路通透：落山后 5–20 分钟云底很可能被染红，<b>别太早走</b>。'; short = '很可能火烧云'; }
    else if (s > 0.25) { text = '有一些云能被照亮，会有一段颜色，但不会铺满天空。'; short = '有一些颜色'; }
    else { text = '云量偏少或被挡光，颜色一般。'; short = '一般'; }
    return { score: s, trans, canvasNear, overhead, text, short };
  }

  // 某一天的天文日落时刻（太阳上沿落到理想地平线），UTC 毫秒
  function sunsetMs(lat, lon, isoDate) {
    const [y, m, d] = isoDate.split('-').map(Number);
    let t = Date.UTC(y, m - 1, d, 14, 0);
    while (sunPos(lat, lon, t)[1] + 0.27 > 0 && t < Date.UTC(y, m - 1, d, 22, 30)) t += 30e3;
    return t;
  }

  // 未来几天每天的打分：取日落前 10 分钟到日落后 20 分钟里最好的一刻（晚霞常在落山后最红）
  function week(fc, lat, lon, isoDates) {
    return isoDates.map(d => {
      const t0 = sunsetMs(lat, lon, d);
      if (!covers(fc, t0 + 20 * 60e3)) return { d, sunset: t0, ok: false };
      let best = null;
      for (const off of [-10, 0, 10, 20]) {
        const r = prob(fc, t0 + off * 60e3);
        if (r && (!best || r.score > best.score)) best = r;
      }
      if (!best) return { d, sunset: t0, ok: false };
      // 日落时刻本地（0–80 公里）的云量和往西 150–400 公里的低云，给表格用
      const c = at(fc, t0);
      const near3 = a => (a[0] + a[1] + a[2]) / 3, far3 = a => (a[3] + a[4] + a[5]) / 3;
      const v = vis(fc, t0 + 10 * 60e3);
      return { d, sunset: t0, ok: true, ...best, vis: v, low: near3(c.L), mid: near3(c.M), high: near3(c.H), upLow: far3(c.L), rain: c.P };
    });
  }

  // 日出（朝霞）：天文日出时刻（太阳上沿升到理想地平线），UTC 毫秒；方位角
  function sunriseMs(lat, lon, isoDate) {
    const [y, m, d] = isoDate.split('-').map(Number);
    let t = Date.UTC(y, m - 1, d, 2, 0);
    while (sunPos(lat, lon, t)[1] + 0.27 <= 0 && t < Date.UTC(y, m - 1, d, 11, 0)) t += 30e3;
    return t;
  }
  // 朝霞：光路朝日出方向，取日出前 20 分钟到日出后 10 分钟里最好的一刻（朝霞常在日出前最红）。和 verify/fc.py 的 SUNRISE_OFFS 一致
  function weekSunrise(fc, lat, lon, isoDates) {
    return isoDates.map(d => {
      const t0 = sunriseMs(lat, lon, d);
      if (!covers(fc, t0 - 20 * 60e3) || !covers(fc, t0 + 10 * 60e3)) return { d, sunrise: t0, ok: false };
      let best = null;
      for (const off of [-20, -10, 0, 10]) {
        const r = prob(fc, t0 + off * 60e3);
        if (r && (!best || r.score > best.score)) best = r;
      }
      if (!best) return { d, sunrise: t0, ok: false };
      const c = at(fc, t0);
      return { d, sunrise: t0, ok: true, ...best, rain: c ? c.P : 0 };
    });
  }

  // 一句话讲清楚"多数模拟怎么看"：从多数那一方说起，例如"5 个模型里有 4 个、51 次模拟全部认为不会有晚霞"
  function voteText(r) {
    if (!r || !r.models || !r.models.length) return '';
    const yes = r.yesW >= 0.5, nd = r.models.length, ne = r.ens ? r.ens.length : 0;
    const kd = yes ? r.detK : nd - r.detK, ke = yes ? r.ensK : ne - r.ensK;
    // 两组：5 家气象机构各报一次；欧洲中心另外把同一个模型稍微改改起始条件、重复跑 51 次
    const a = kd === nd ? `${nd} 家气象机构全部` : `${nd} 家气象机构里 ${kd} 家`;
    const b = !ne ? '' : ke === ne ? `欧洲中心重复跑的 ${ne} 次全部` : `欧洲中心重复跑的 ${ne} 次里 ${ke} 次`;
    return `${a}${b ? '、' + b : ''}认为${yes ? '会' : '不会'}有晚霞`;
  }

  return { YES, voteText, UP_KM, MODELS, MODEL_NAME, destPoint, fetchClouds, at, prob, vis, calibrate, covers, score, sunsetMs, week, sunriseMs, weekSunrise, ss, r2 };
})();
