// 防指纹: 网站的 service worker (后台常驻的小程序) 开始跑以前, 也放进 fp-farble.js (跟网页一样的杂音)。
const { contextBridge, ipcRenderer } = require('electron');

let cfg = null;
try {
  cfg = ipcRenderer.sendSync('zhixin-fp-sw');
} catch {}
if (cfg && cfg.src && (cfg.mode === 'standard' || cfg.mode === 'strict')) {
  try {
    const func = new Function(`return (${cfg.src})`)();
    contextBridge.executeInMainWorld({ func, args: [{ mode: cfg.mode, seed: cfg.seed }, cfg.src] });
  } catch {}
}
