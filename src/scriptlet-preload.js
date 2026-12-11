// 每个网页 (连网页里嵌的) 一开始、网页自己的程序还没跑之前: 问主程序这个网址要跑哪些拦广告的小程序 (名单里 +js(...) 那种), 马上在网页里跑。
// YouTube 的广告靠这个挡: 网页一拿到视频信息, 就把里面的广告删掉 (跟 uBlock Origin、DuckDuckGo 浏览器一样)。
// Ghostery 自带的办法要等网页开始跑了才放进去, YouTube 来不及, 所以自己做。
const { ipcRenderer, webFrame } = require('electron');

if (/^https?:/i.test(location.href)) {
  let scripts = [];
  try {
    scripts = ipcRenderer.sendSync('zhixin-scriptlets', location.href) || [];
  } catch {}
  for (const s of scripts) webFrame.executeJavaScript(s).catch(() => {});
}
