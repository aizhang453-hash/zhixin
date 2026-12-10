// 自动拒绝 Cookie 弹窗 (DuckDuckGo 的 autoconsent, MPL-2.0):
// 网页里的小脚本 (consent-preload.js) 打开时来要规则, 这里按网址挑出用得上的给它;
// 它找到弹窗就自己点「拒绝」, 只是告知的弹窗就藏起来。
const { ipcMain } = require('electron');
const path = require('node:path');
const { filterCompactRules } = require('@duckduckgo/autoconsent');
const compact = require('@duckduckgo/autoconsent/rules/compact-rules.json');

const CONFIG = {
  enabled: true,
  autoAction: 'optOut', // 只拒绝, 不替你同意
  enablePrehide: true,
  enableCosmeticRules: true,
  logs: { lifecycle: false, rulesteps: false, detectionsteps: false, evals: false, errors: false, messages: false, waits: false },
};
const done = new Map(); // webContents 编号 -> 处理过的弹窗 (测试看)
let extra = []; // 测试用: 自己加的规则

function attach(session) {
  session.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'consent-preload.js') });
}

ipcMain.on('consent', (e, msg) => {
  const frame = e.senderFrame;
  if (!frame || !msg || typeof msg.type !== 'string') return;
  if (msg.type === 'init') {
    if (!/^https?:/i.test(frame.url)) return;
    const mainFrame = !frame.parent;
    const rules = { autoconsent: extra, compact: filterCompactRules(compact, { url: frame.url, mainFrame }) };
    frame.send('consent', { type: 'initResp', config: CONFIG, rules });
  } else if (msg.type === 'optOutResult' || msg.type === 'autoconsentDone') {
    const list = done.get(e.sender.id) || [];
    list.push({ type: msg.type, cmp: String(msg.cmp || ''), result: msg.result, url: frame.url });
    done.set(e.sender.id, list.slice(-20));
  }
});

module.exports = {
  attach,
  done: (wc) => done.get(wc.id) || [],
  useRules: (rules) => { extra = rules; }, // 测试用
};
