// 日落可见度：用 Geograph 2015–2024 年 2722 个"有人拍了日落"的日子（每个配 10 个同地点、同季节的对照日）
// 和 ERA5 云量拟合的条件 logistic 回归。交叉验证匹配 AUC 0.680（只看晴不晴的基线 0.629）。
// 衡量的是"日落值不值得看/拍"，不专门是火烧云；和 SS 的火烧云概率互补。
// 输入和 SS.at() 返回的一样：L/M/H 是往日落方向 0、30、80、150、250、400 公里 6 个点的云量（0–100）。
// 输出 pct：这一天的条件比历史上 pct% 的日落时刻更好（同一套英国观景点的历史分布）。
// 由 firesky/yuhui_export.py 生成，勿手改。
window.SV = (() => {
  const M = {"bands":{"near":[0,1],"80":[2],"mid":[3,4],"far":[5]},"features":["low_near","mid_near","low_80","mid_80","low_mid","mid_mid","low_far","mid_far","high_0","canvas","canvas_sq"],"mean":[0.422984,0.314492,0.447027,0.320935,0.45165,0.328845,0.485003,0.337987,0.3852,0.519817,0.419811],"sd":[0.346899,0.336203,0.352842,0.341133,0.321707,0.32326,0.342059,0.347031,0.401847,0.386783,0.40594],"beta":[-0.404867,-0.025253,-0.120249,-0.318604,0.007263,-0.184645,0.039063,-0.114198,0.011153,0.199017,-0.141223],"q":[-2.127037,-1.58113,-1.240341,-0.968679,-0.730795,-0.550566,-0.401141,-0.281396,-0.17447,-0.063341,0.049885,0.162086,0.271533,0.375014,0.473531,0.578503,0.700313,0.821927,0.962106,1.075772,1.39362],"p":[0,5,10,15,20,25,30,35,40,45,50,55,60,65,70,75,80,85,90,95,100],"up_km":[0,30,80,150,250,400],"n_cases":2722,"cv_auc":0.68,"baseline_auc":0.629,"years":"2015-2024"};
  function feats({ L, M: Mi, H }) {
    const f = v => Math.max(0, Math.min(1, v / 100));
    const mean = (a, idx) => idx.reduce((s, i) => s + f(a[i]), 0) / idx.length;
    const x = {};
    for (const [name, idx] of Object.entries(M.bands)) { x['low_' + name] = mean(L, idx); x['mid_' + name] = mean(Mi, idx); }
    x.high_0 = f(H[0]);
    x.canvas = 1 - (1 - x.mid_near) * (1 - x.high_0);
    x.canvas_sq = x.canvas * x.canvas;
    return x;
  }
  function eta(c) {
    const x = feats(c);
    return M.features.reduce((s, k, i) => s + M.beta[i] * (x[k] - M.mean[i]) / M.sd[i], 0);
  }
  // 线性预测值 -> 历史百分位（0–100）
  function pct(e) {
    const q = M.q, p = M.p;
    if (e <= q[0]) return 0;
    for (let i = 0; i < q.length - 1; i++) if (e <= q[i + 1]) return p[i] + (p[i + 1] - p[i]) * (e - q[i]) / (q[i + 1] - q[i] || 1);
    return 100;
  }
  function visibility(c) {
    const e = eta(c), p = pct(e);
    const label = p >= 80 ? '很适合看日落' : p >= 60 ? '适合' : p >= 40 ? '一般' : p >= 20 ? '不太好' : '基本看不到';
    return { eta: e, pct: p, label };
  }
  return { visibility, eta, pct, model: M };
})();
