// 「别卖我的数据」信号 (Global Privacy Control, GPC): 告诉网站别把你的资料卖给别人、别拿去跟别家共享。
// 美国加州、科罗拉多这些地方的法律要求网站照办。每个请求都带上 Sec-GPC: 1, 网页里 navigator.globalPrivacyControl 是 true。
const path = require('node:path');

const PLAYER_REFERER = 'https://io.github.aizhang453-hash.zhixin/'; // 照 YouTube 的说法: 程序里嵌的, 写程序的编号
let isPlayer = null; // main.js 给: 这个请求是不是乌龟播放器那一页发的

function attach(session) {
  session.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (d, cb) => {
    if (!/^(https?|wss?):/i.test(d.url)) return cb({});
    const h = { ...d.requestHeaders, 'Sec-GPC': '1' };
    // 乌龟播放器里嵌的 YouTube 视频: YouTube 要求说明是哪个程序嵌的 (Referer), 不然不放 (报错 153)
    if (d.resourceType === 'subFrame' && /^https:\/\/www\.youtube-nocookie\.com\/embed\//.test(d.url) && isPlayer?.(d)) h.Referer = PLAYER_REFERER;
    cb({ requestHeaders: h });
  });
  session.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'gpc-preload.js') });
}

module.exports = { attach, setPlayerCheck: (fn) => { isPlayer = fn; } };
