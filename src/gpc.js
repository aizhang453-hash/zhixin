// 「别卖我的数据」信号 (Global Privacy Control, GPC): 告诉网站别把你的资料卖给别人、别拿去跟别家共享。
// 美国加州、科罗拉多这些地方的法律要求网站照办。每个请求都带上 Sec-GPC: 1, 网页里 navigator.globalPrivacyControl 是 true。
const path = require('node:path');

const PLAYER_REFERER = 'https://io.github.aizhang453-hash.zhixin/'; // 照 YouTube 的说法: 程序里嵌的, 写程序的编号
let isPlayer = null; // main.js 给: 这个请求是不是乌龟播放器那一页发的

// Tor 窗口里 .onion 网站往别的网站发请求时, 请求里的 Origin、Referer 写着这个 .onion 地址, 别的网站就知道你从哪个 .onion 网站来; 去掉 (像 Brave、Tor 浏览器)。
// 同一个网站里的照旧 (ws: 当 http:、wss: 当 https: 比, 不然同一个网站的 WebSocket 也算外面的)
const originOfUrl = (u) => {
  try {
    const x = new URL(u);
    return `${x.protocol.replace(/^ws(s?):$/, 'http$1:')}//${x.host}`;
  } catch {
    return null;
  }
};
function dropOnion(headers, url) {
  for (const k of Object.keys(headers)) {
    if (!/^(origin|referer)$/i.test(k)) continue;
    const from = originOfUrl(headers[k]);
    if (from && /\.onion$/i.test(new URL(from).hostname) && from !== originOfUrl(url)) delete headers[k];
  }
  return headers;
}

// 去别的网站时, Referer 只写从哪个网站来 (https://a.com/), 不写是哪一页 (像 Brave)。
// 内核平常就这样, 只有网页自己说「整个网址都给」(referrerpolicy=unsafe-url) 时才给全的, 这里一律管住
function capReferer(headers, url) {
  for (const k of Object.keys(headers)) {
    if (!/^referer$/i.test(k)) continue;
    const from = originOfUrl(headers[k]);
    if (from && from !== originOfUrl(url) && headers[k] !== from + '/') headers[k] = from + '/';
  }
  return headers;
}

function attach(session) {
  session.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (d, cb) => {
    if (!/^(https?|wss?):/i.test(d.url)) return cb({});
    const h = capReferer(dropOnion({ ...d.requestHeaders, 'Sec-GPC': '1' }, d.url), d.url);
    // 乌龟播放器里嵌的 YouTube 视频: YouTube 要求说明是哪个程序嵌的 (Referer), 不然不放 (报错 153)
    if (d.resourceType === 'subFrame' && /^https:\/\/www\.youtube-nocookie\.com\/embed\//.test(d.url) && isPlayer?.(d)) h.Referer = PLAYER_REFERER;
    cb({ requestHeaders: h });
  });
  session.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'gpc-preload.js') });
}

module.exports = { attach, dropOnion, capReferer, setPlayerCheck: (fn) => { isPlayer = fn; } };
