// 每个网页 (连网页里嵌的) 一开始就跑: 让网页的 navigator.globalPrivacyControl 是 true (见 gpc.js);
// 从别的 .onion 网站点过来的网页, document.referrer 不写那个 .onion 地址 (请求里的 Referer 在 gpc.js 去掉了, 网页里也要藏起来)
const { contextBridge } = require('electron');

const define = () => {
  Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true, enumerable: true });
  const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'referrer');
  if (!desc?.get) return;
  let from;
  try {
    from = new URL(desc.get.call(document));
  } catch {
    return;
  }
  if (!/\.onion$/i.test(from.hostname) || from.origin === location.origin) return;
  const doc = document;
  const get = new Proxy(desc.get, { apply: (fn, self, args) => (self === doc ? '' : Reflect.apply(fn, self, args)) });
  Object.defineProperty(Document.prototype, 'referrer', { ...desc, get });
};
try {
  contextBridge.executeInMainWorld({ func: define });
} catch {
  try {
    define();
  } catch {}
}
