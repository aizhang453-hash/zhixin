// 防指纹: 每个网页和网页里嵌的小框, 网页自己的程序跑以前, 跟主程序要这个网站的杂音和 fp-farble.js 的源代码, 放进网页里跑。
// 网站设置里关了「拦截广告」的网站、自己的页面不掺 (主程序回 off)。
const { contextBridge, ipcRenderer } = require('electron');

if (/^(https?|about|data|blob):$/.test(location.protocol)) {
  let cfg = null;
  try {
    cfg = ipcRenderer.sendSync('zhixin-fp', location.href, window.top === window);
  } catch {}
  if (cfg && cfg.src && (cfg.mode === 'standard' || cfg.mode === 'strict')) {
    try {
      const func = new Function(`return (${cfg.src})`)();
      contextBridge.executeInMainWorld({ func, args: [{ mode: cfg.mode, seed: cfg.seed, cookie: cfg.cookie || null }, cfg.src] });
    } catch {}
  }
}
