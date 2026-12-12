// duck.ai 网页里: 装成 DuckDuckGo 浏览器 (照 DuckDuckGo 开源的 content-scope-scripts 里的 navigator.duckduckgo)。
// duck.ai 看到 navigator.duckduckgo.createMessageBridge('aiChat'), 就会问浏览器「有没有要问的问题」,
// 拿到就自动发出去 (在新标签页里问 Duck.ai、右键用 Duck.ai 总结)。只在 https://duck.ai 的最外层跑。
const { contextBridge, ipcRenderer } = require('electron');

if (window.top === window && location.protocol === 'https:' && location.hostname === 'duck.ai') {
  const api = {
    request: (method, params) => ipcRenderer.invoke('zhixin-duckai', String(method), params ?? null),
    notify: (method, params) => { ipcRenderer.invoke('zhixin-duckai', String(method), params ?? null).catch(() => {}); },
  };
  const platform = process.platform === 'darwin' ? 'macos' : 'windows';
  try {
    contextBridge.executeInMainWorld({
      func: (api, platform) => {
        if ('duckduckgo' in navigator) return;
        const fail = () => { throw new Error('Did not install Message Bridge'); };
        let bridge = null;
        const createMessageBridge = (featureName) => {
          if (featureName !== 'aiChat') fail();
          if (!bridge) {
            bridge = Object.freeze({
              notify: (method, params) => { api.notify(method, params); },
              request: (method, params) => api.request(method, params),
              subscribe: () => () => {}, // 知新不往网页推东西
            });
          }
          return bridge;
        };
        const dd = Object.freeze({ platform, isDuckDuckGo: () => Promise.resolve(true), createMessageBridge });
        Object.defineProperty(Navigator.prototype, 'duckduckgo', { get: () => dd, enumerable: true, configurable: false });
      },
      args: [api, platform],
    });
  } catch {}
}
