// 每个网页 (连网页里嵌的) 一开始就跑: 让网页的 navigator.globalPrivacyControl 是 true (见 gpc.js)
const { contextBridge } = require('electron');

const define = () => {
  Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true, enumerable: true });
};
try {
  contextBridge.executeInMainWorld({ func: define });
} catch {
  try {
    define();
  } catch {}
}
