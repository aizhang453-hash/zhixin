// 拦截广告和跟踪器: 用 Ghostery 的开源拦截程序 (@ghostery/adblocker, MPL-2.0),
// 名单是公开的 EasyList、EasyPrivacy、uBlock Origin 的名单, 再加 EasyList China (中文网站的广告)。
// 名单第一次打开时从网上拿, 存在电脑上, 三天以上就在后台换新的。
// 某个网站不拦 (网站坏了时用): 记在 paused 里 (按网站的主机名)。
const { ipcMain, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { ElectronBlocker, adsAndTrackingLists } = require('@ghostery/adblocker-electron');
const { cleanUrl } = require('./cleanurl.js');

const PRELOAD = require.resolve('@ghostery/adblocker-electron-preload');
const LISTS = [...adsAndTrackingLists, 'https://easylist-downloads.adblockplus.org/easylistchina.txt'];
const MAX_AGE = 3 * 24 * 3600 * 1000;

let blocker = null;
let pausedStore = null;
let cancelAlso = null; // 测试用: 这些网址也挡掉
let guard = null; // 危险网站: 给 true 就挡掉 (main.js 换成警告页)

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const paused = () => pausedStore.data.paused;
const isPaused = (url) => paused().includes(hostOf(url));
const pagePaused = (wc) => !!wc && !wc.isDestroyed() && isPaused(wc.getURL());

// 每个 session (平常的、无痕窗口的) 都接上
function attach(session) {
  session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => {
    if (cancelAlso && cancelAlso(d.url)) return cb({ cancel: true });
    if (guard && (d.resourceType === 'mainFrame' || d.resourceType === 'subFrame') && guard(d)) return cb({ cancel: true });
    if (d.resourceType === 'mainFrame' && d.method === 'GET') {
      const clean = cleanUrl(d.url); // 网址里的跟踪尾巴, 还没发出去就去掉
      if (clean !== d.url) return cb({ redirectURL: clean });
    }
    if (!blocker || !/^(https?|wss?):/i.test(d.url) || pagePaused(d.webContents)) return cb({});
    blocker.onBeforeRequest(d, cb);
  });
  session.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (d, cb) => {
    if (!blocker || (d.resourceType !== 'mainFrame' && d.resourceType !== 'subFrame')) return cb({});
    if (isPaused(d.resourceType === 'mainFrame' ? d.url : d.webContents?.getURL() || '')) return cb({});
    blocker.onHeadersReceived(d, cb);
  });
  session.registerPreloadScript({ type: 'frame', filePath: PRELOAD }); // 把网页上广告的位置藏起来
}

// 网页里藏广告用的 (Ghostery 的小脚本问主程序要该藏哪些)
ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) => {
  if (!blocker || !/^https?:/i.test(url) || pagePaused(event.sender)) return undefined;
  return blocker.onInjectCosmeticFilters(event, url, msg);
});
ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', () => !!blocker?.config.enableMutationObserver);

// 先用存着的名单, 没有或太旧就在后台拿新的
async function load(dir) {
  const file = path.join(dir, 'adblock-engine.bin');
  let fresh = false;
  try {
    blocker = ElectronBlocker.deserialize(new Uint8Array(fs.readFileSync(file)));
    fresh = Date.now() - fs.statSync(file).mtimeMs < MAX_AGE;
  } catch {
    // 没有, 或者程序换了版本读不了
  }
  if (fresh) return;
  try {
    const b = await ElectronBlocker.fromLists((u) => net.fetch(u), LISTS, { enableCompression: true });
    fs.writeFileSync(file + '.tmp', b.serialize());
    fs.renameSync(file + '.tmp', file);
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
  setGuard(fn) {
    guard = fn;
  },
  ready: () => !!blocker,
  isPaused,
  setPaused(url, on) {
    const h = hostOf(url);
    if (!h) return;
    const list = paused().filter((x) => x !== h);
    if (on) list.push(h);
    pausedStore.data.paused = list;
    pausedStore.save();
  },
};
