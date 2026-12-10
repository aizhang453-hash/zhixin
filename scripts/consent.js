// 生成 src/consent-preload.js: 把 DuckDuckGo 的 autoconsent (MPL-2.0) 包进一个网页里能跑的小脚本。
// 网页的小脚本只能用 electron 自己的东西, 不能 require 别的文件, 所以要拼成一个文件。
// 换了 autoconsent 的版本以后跑一次: node scripts/consent.js
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'node_modules', '@duckduckgo', 'autoconsent');
const lib = fs.readFileSync(path.join(dir, 'dist', 'autoconsent.cjs.js'), 'utf8');
const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));

const out = `// 这个文件是 scripts/consent.js 生成的, 别手改。
// 自动拒绝 Cookie 弹窗: 里面是 DuckDuckGo 的 autoconsent ${version}
// (https://github.com/duckduckgo/autoconsent, Mozilla Public License 2.0)。
// 每个网页都带着; 规则由主程序按网址挑好了给 (ipc 'consent')。
const { ipcRenderer, webFrame } = require('electron');

if (/^https?:$/.test(location.protocol)) {
  const AutoConsent = (() => {
    const module = { exports: {} };
    // eslint-disable-next-line no-unused-vars
    const exports = module.exports;
    // ---- autoconsent 原样 ----
${lib}
    // ---- autoconsent 完 ----
    return module.exports.default;
  })();
  let consent = null;
  const send = async (msg) => {
    if (msg.type === 'eval') {
      // 有的规则要在网页自己的环境里跑一小段 (问网页的 Cookie 管理程序)
      let result = false;
      try {
        result = await webFrame.executeJavaScript(msg.code);
      } catch {
        // 跑不了就当没有
      }
      consent?.receiveMessageCallback({ type: 'evalResp', id: msg.id, result });
      return;
    }
    ipcRenderer.send('consent', msg);
  };
  ipcRenderer.on('consent', (_e, msg) => consent?.receiveMessageCallback(msg));
  consent = new AutoConsent(send);
}
`;
fs.writeFileSync(path.join(__dirname, '..', 'src', 'consent-preload.js'), out);
console.log('生成了 src/consent-preload.js', (out.length / 1024).toFixed(0), 'KB, autoconsent', version);
