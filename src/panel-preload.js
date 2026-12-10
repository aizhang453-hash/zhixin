// 只给浮在网页上面的小窗 (找字的框、下载列表) 用: 跟主程序说话, 别的都碰不到。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('panel', {
  platform: process.platform,
  send: (action, arg) => ipcRenderer.send('panel', String(action), arg),
  on: (fn) => ipcRenderer.on('panel', (_e, d) => fn(d)),
});

// 无痕窗口的小窗一律深色
if (new URLSearchParams(location.search).get('private') === '1') {
  window.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('dark'));
}
