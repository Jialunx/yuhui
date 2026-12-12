// 余晖的发布设置。自己用（非商业）时全部留空：直接用 Open-Meteo 的免费接口。
// 上架收费之后，Open-Meteo 要求用商用接口，二选一：
//   omProxy：自己的转发服务地址（推荐，见 deploy/om-proxy-worker.js）。密钥放在转发服务里、不进 App；
//            所有人看的都是同一批伦敦地点的预报，转发服务缓存一小时，接口调用次数和用户多少基本无关。
//   omKey：  直接把商用密钥写在这里（最省事，但密钥会跟着 App 包被别人拆出来）。
window.YUHUI_CONFIG = {
  omProxy: null,   // 例如 'https://yuhui-om.<你的子域>.workers.dev'
  omKey: null,
  // 卫星图至少要多旧（分钟）。EUMETSAT 的数据政策：15 分钟一张的全分辨率图在拍摄 3 小时后免费、不限用途；
  // 更新的图商用要许可。公开版由 public.py 设成 180，自己用时留空（取最新的，约 35 分钟前）。
  satMinAgeMin: 180,
};
// 把 Open-Meteo 的地址按上面的设置改写；页面里所有请求都过这一道
window.omURL = function (url) {
  const c = window.YUHUI_CONFIG || {};
  if (c.omProxy) return url.replace('https://api.open-meteo.com', c.omProxy + '/api').replace('https://ensemble-api.open-meteo.com', c.omProxy + '/ensemble');
  if (c.omKey) return url.replace('https://api.open-meteo.com', 'https://customer-api.open-meteo.com').replace('https://ensemble-api.open-meteo.com', 'https://customer-ensemble-api.open-meteo.com') + '&apikey=' + encodeURIComponent(c.omKey);
  return url;
};
