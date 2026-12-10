// 只给工具栏用: 让工具栏能叫主程序前进后退、打开网址, 别的都碰不到。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('browser', {
  platform: process.platform,
  go: (text) => ipcRenderer.send('nav', 'go', String(text)),
  cmd: (name) => ipcRenderer.send('nav', name),
  tab: (action, arg) => ipcRenderer.send('tab', action, arg),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onFocusBar: (fn) => ipcRenderer.on('focus-bar', () => fn()),
  onFullscreen: (fn) => ipcRenderer.on('fullscreen', (_e, f) => fn(f)),
  downloads: (right) => ipcRenderer.send('downloads', Number(right)),
  onDownloads: (fn) => ipcRenderer.on('downloads', (_e, d) => fn(d)),
  bm: (action, id, arg) => ipcRenderer.send('bm', String(action), id, arg),
  ui: (action, arg) => ipcRenderer.send('ui', String(action), arg),
  onClickStar: (fn) => ipcRenderer.on('click-star', () => fn()),
  suggest: (text, box) => ipcRenderer.send('suggest', 'text', String(text), box),
  suggestSel: (i) => ipcRenderer.send('suggest', 'sel', Number(i)),
  onSuggest: (fn) => ipcRenderer.on('suggest', (_e, fills) => fn(fills)),
});
