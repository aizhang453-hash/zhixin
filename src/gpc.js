// 「别卖我的数据」信号 (Global Privacy Control, GPC): 告诉网站别把你的资料卖给别人、别拿去跟别家共享。
// 美国加州、科罗拉多这些地方的法律要求网站照办。每个请求都带上 Sec-GPC: 1, 网页里 navigator.globalPrivacyControl 是 true。
const path = require('node:path');

function attach(session) {
  session.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (d, cb) => {
    if (!/^(https?|wss?):/i.test(d.url)) return cb({});
    cb({ requestHeaders: { ...d.requestHeaders, 'Sec-GPC': '1' } });
  });
  session.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'gpc-preload.js') });
}

module.exports = { attach };
