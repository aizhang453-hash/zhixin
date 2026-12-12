// 温故的标签页里: 告诉温故它装在知新里 (温故看 window.wenguApp 认出是装在 App 里: 分享链接用网站的网址……)
const { contextBridge } = require('electron');

if (location.protocol === 'wengu:') {
  contextBridge.exposeInMainWorld('wenguApp', { platform: 'zhixin' });
}
