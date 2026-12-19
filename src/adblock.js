// 拦截广告和跟踪器: 用 Ghostery 的开源拦截程序 (@ghostery/adblocker, MPL-2.0),
// 名单是公开的 EasyList、EasyPrivacy、uBlock Origin 的名单, 再加 EasyList China (中文网站的广告)。
// 名单第一次打开时从网上拿, 存在电脑上, 三天以上就在后台换新的。
// 某个网站不拦 (网站坏了时用): 记在 paused 里 (按网站的主机名)。
const { ipcMain, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { ElectronBlocker, adsAndTrackingLists } = require('@ghostery/adblocker-electron');
const { tidyNav } = require('./cleanurl.js');
const { parse } = require('tldts-experimental');

const PRELOAD = require.resolve('@ghostery/adblocker-electron-preload');
// uBlock 的「Quick fixes」直接从 uBlock 自己那里拿: YouTube 的规则都在这里, 改得很勤, Ghostery 的那份跟不上 (2026-12 还是旧办法, 挡了广告要黑屏等)
const UBO_QUICK = 'https://ublockorigin.github.io/uAssets/filters/quick-fixes.txt';
const LISTS = [
  ...adsAndTrackingLists.map((u) => (u.endsWith('/ublock-origin/quick-fixes.txt') ? UBO_QUICK : u)),
  'https://easylist-downloads.adblockplus.org/easylistchina.txt',
];
const MAX_AGE = 24 * 3600 * 1000; // 一天换一次 (YouTube 一改, 名单很快就跟上)

let blocker = null;
let pausedStore = null;
let cancelAlso = null; // 测试用: 这些网址也挡掉
let guard = null; // 危险网站: 给 true 就挡掉 (main.js 换成警告页)
let upgrade = null; // http:// 的网页先试 https:// (main.js 给; 给网址就换成它)
let headerWatch = null; // 网页 (最外层) 的响应头给 main.js 看一眼 (Onion-Location)

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const paused = () => pausedStore.data.paused;
// 无痕、Tor 窗口里改的「这个网站拦不拦」只记在内存里 (session -> Map(主机名 -> 不拦吗)), 窗口全关了就没了, 不写进 adblock.json
const overlay = new WeakMap();
const isPaused = (url, ses) => {
  const h = hostOf(url);
  const o = ses && overlay.get(ses);
  return o && o.has(h) ? o.get(h) : paused().includes(h);
};
const pagePaused = (wc) => !!wc && !wc.isDestroyed() && isPaused(wc.getURL(), wc.session);

// 每个 session (平常的、无痕窗口的) 都接上; onBlocked: 名单拦下一个请求时叫一下 (数拦了多少个)
function attach(session, { onBlocked } = {}) {
  session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => {
    if (cancelAlso && cancelAlso(d.url)) return cb({ cancel: true });
    if (guard && (d.resourceType === 'mainFrame' || d.resourceType === 'subFrame') && guard(d)) return cb({ cancel: true });
    if (d.resourceType === 'mainFrame' && d.method === 'GET') {
      let clean = tidyNav(d.url); // 跳转跟踪直接去真的网页, 网址里的跟踪尾巴还没发出去就去掉
      clean = upgrade?.(clean, d) || clean;
      if (clean !== d.url) return cb({ redirectURL: clean });
    }
    if (!blocker || !/^(https?|wss?):/i.test(d.url) || pagePaused(d.webContents)) return cb({});
    if (!onBlocked) return blocker.onBeforeRequest(d, cb);
    blocker.onBeforeRequest(d, (r) => {
      if (r && (r.cancel || r.redirectURL)) onBlocked();
      cb(r);
    });
  });
  session.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (d, cb) => {
    if (d.resourceType === 'mainFrame') headerWatch?.(d);
    if (!blocker || (d.resourceType !== 'mainFrame' && d.resourceType !== 'subFrame')) return cb({});
    if (isPaused(d.resourceType === 'mainFrame' ? d.url : d.webContents?.getURL() || '', session)) return cb({});
    blocker.onHeadersReceived(d, cb);
  });
  session.registerPreloadScript({ type: 'frame', filePath: PRELOAD }); // 把网页上广告的位置藏起来
  session.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'scriptlet-preload.js') }); // 网页一开始就跑的拦广告小程序
}

// 这个网址 (网页里嵌的也算) 要跑哪些拦广告的小程序; 网页所在的网站不拦时不给
function scriptsFor(wc, frame, url) {
  if (!blocker || !/^https?:/i.test(url)) return [];
  const top = !frame || !wc || frame === wc.mainFrame ? url : wc.getURL();
  if (isPaused(top, wc?.session)) return [];
  const { hostname = '', domain = '' } = parse(url);
  const { active, scripts } = blocker.getCosmeticsFilters({
    url, hostname, domain: domain || '',
    getBaseRules: false, getInjectionRules: true, getExtendedRules: false, getRulesFromHostname: true, getRulesFromDOM: false,
  });
  // 每个包在自己的函数里: 好几个都在最外面声明了同名的东西 (像 JSONPath), 放在一起会冲突、整个跑不了
  return active === false ? [] : scripts.map((x) => `(function () {\n${x}\n})();`);
}
ipcMain.on('zhixin-scriptlets', (e, url) => {
  try {
    e.returnValue = scriptsFor(e.sender, e.senderFrame, String(url));
  } catch {
    e.returnValue = [];
  }
});

// 网页里藏广告用的 (Ghostery 的小脚本问主程序要该藏哪些)
// 跟 Ghostery 自带的一样, 只是不放小程序 (上面 scriptlet-preload.js 一开始就放过了, 再放一遍会晚、还会出错)
ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) => {
  if (!blocker || !/^https?:/i.test(url) || pagePaused(event.sender)) return undefined;
  const { hostname = '', domain = '' } = parse(url);
  const first = msg === undefined;
  const { active, styles } = blocker.getCosmeticsFilters({
    url, hostname, domain: domain || '',
    classes: msg?.classes, hrefs: msg?.hrefs, ids: msg?.ids,
    getBaseRules: first, getInjectionRules: false, getExtendedRules: false, getRulesFromHostname: first, getRulesFromDOM: !first,
    callerContext: { frameId: event.frameId, processId: event.processId, lifecycle: msg?.lifecycle },
  });
  if (active !== false && styles.length > 0) event.sender.insertCSS(styles, { cssOrigin: 'user' }).catch(() => {});
  return undefined;
});
ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', () => !!blocker?.config.enableMutationObserver);

// 先用存着的名单, 没有或太旧就在后台拿新的
async function load(dir) {
  const file = path.join(dir, 'adblock-engine.bin');
  let fresh = false;
  try {
    blocker = ElectronBlocker.deserialize(new Uint8Array(fs.readFileSync(file)));
    // 名单换了 (程序更新以后) 就算旧的
    fresh = Date.now() - fs.statSync(file).mtimeMs < MAX_AGE && fs.readFileSync(file + '.lists', 'utf8') === LISTS.join('\n');
  } catch {
    // 没有, 或者程序换了版本读不了
  }
  if (fresh) return;
  try {
    const b = await ElectronBlocker.fromLists((u) => net.fetch(u), LISTS, { enableCompression: true });
    fs.writeFileSync(file + '.tmp', b.serialize());
    fs.renameSync(file + '.tmp', file);
    fs.writeFileSync(file + '.lists', LISTS.join('\n'));
    blocker = b;
  } catch (e) {
    console.error('拿不到拦截名单', e.message); // 没网就先用旧的, 下次打开再试
  }
}

module.exports = {
  attach,
  load,
  init(store) {
    pausedStore = store;
    if (!Array.isArray(store.data.paused)) store.data = { paused: [] };
  },
  // 测试用: 用自己给的几条规则
  useRules(text) {
    blocker = ElectronBlocker.parse(text, { enableCompression: false });
  },
  setCancelAlso(fn) {
    cancelAlso = fn;
  },
  setUpgrade(fn) {
    upgrade = fn;
  },
  setHeaderWatch(fn) {
    headerWatch = fn;
  },
  setGuard(fn) {
    guard = fn;
  },
  ready: () => !!blocker,
  scriptsFor,
  isPaused,
  // ses: 无痕、Tor 窗口的 session (只记在内存里); 平常的窗口不给
  setPaused(url, on, ses = null) {
    const h = hostOf(url);
    if (!h) return;
    if (ses) {
      if (!overlay.has(ses)) overlay.set(ses, new Map());
      overlay.get(ses).set(h, !!on);
      return;
    }
    const list = paused().filter((x) => x !== h);
    if (on) list.push(h);
    pausedStore.data.paused = list;
    pausedStore.save();
  },
};
