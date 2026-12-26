// 主程序: 开窗口; 最上面一排标签页, 下面一条工具栏 (按钮、地址栏), 再下面放网页。
// 每个标签页是一个 WebContentsView, 平常只显示选中的那个; 分屏时两个并排。
const { app, BrowserWindow, WebContentsView, webContents, ipcMain, Menu, session, nativeTheme, nativeImage, clipboard, dialog, net, screen, systemPreferences, safeStorage, utilityProcess, ShareMenu } = require('electron');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');
const toUrl = require('./ui/tourl.js');
const strings = require('./ui/strings.js');
const { safeIndex, reorder, pinnedCount } = require('./order.js');
const { stepZoom } = require('./zoom.js');
const dl = require('./downloads.js');
const { jsonFile } = require('./jsonfile.js');
const { createHistory } = require('./history.js');
const { createBookmarks } = require('./bookmarks.js');
const { createFavorites, hostOf } = require('./favorites.js');
const { createStats } = require('./stats.js');
const { parseSuggest } = require('./suggest.js');
const adblock = require('./adblock.js');
const consent = require('./consent.js');
const gpc = require('./gpc.js');
const { cleanUrl, tidyNav } = require('./cleanurl.js');
const { createUpgrader } = require('./https-upgrade.js');
const { kindsOf, originOf, createPerms } = require('./perms.js');
const { createPasswords } = require('./passwords.js');
const chrome = require('./chrome.js');
const { createDanger } = require('./danger.js');
const { createUpdater } = require('./updater.js');
// 旧版本换上新的之前试开一下新的 (updater-win.js canRun): 能跑到这里就是打得开, 马上退出, 不碰设置、不开窗口
if (process.argv.includes(require('./updater-win.js').CAN_RUN)) process.exit(0);
const { createTranslator } = require('./translate.js');
const { createDuckMail } = require('./duckmail.js');
const { createTurtle, ytVideo, isYouTube, watchUrl } = require('./turtle.js');
const createFireproof = require('./fireproof.js');
const createElBlock = require('./elblock.js');
const createTor = require('./tor.js');
const wengu = require('./wengu.js');

wengu.registerScheme(); // wengu:// 要在程序准备好以前登记

let T; // 界面上的字, 跟着电脑的语言 (app 准备好以后才知道)

const BAR = 82; // 标签页 (38) + 工具栏 (44) 的高度, 跟 toolbar.css 一致
const BM_H = 30; // 书签栏的高度, 跟 toolbar.css 一致
const GAP = 6; // 分屏时中间那条能拖的缝
const EDGE = 2; // 分屏时每个网页四周留的边 (正在用的那边画成蓝色)
const MIN = 220; // 分屏时一边最窄多宽
// 自己的页面 (file://) 放在压缩包外面 (package.json 的 asarUnpack): 关了 file:// 的额外权限以后 (见 electronFuses),
// 内核自己读文件, 不认程序的压缩包 app.asar
const UI = path.join(__dirname, 'ui').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
const HOME_URL = pathToFileURL(path.join(UI, 'home.html')).href;
const mac = process.platform === 'darwin';
const SHOT = process.env.BROWSER_SHOT; // 测试截图用, 见 dev-shot.js

if (SHOT) {
  app.setPath('userData', path.join(SHOT, 'profile')); // 测试不碰真的设置和记录
  app.setPath('downloads', path.join(SHOT, 'downloads')); // 测试下载的东西也不放进真的下载文件夹
  require('node:fs').mkdirSync(path.join(SHOT, 'downloads'), { recursive: true });
  app.commandLine.appendSwitch('mute-audio');
  // 测试不碰真的摄像头、麦克风: 假的摄像头放 fake-camera.y4m (扫码那项检查写进去一张二维码)
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-file-for-fake-video-capture', path.join(SHOT, 'fake-camera.y4m'));
  // 先放一帧灰的: 没有这个文件网页就找不到摄像头, 不会来要权限 (要权限那几项检查要它)
  require('node:fs').writeFileSync(path.join(SHOT, 'fake-camera.y4m'), Buffer.concat([
    Buffer.from('YUV4MPEG2 W640 H480 F30:1 Ip A1:1 C420jpeg\nFRAME\n'), Buffer.alloc(640 * 480 * 1.5, 128)]));
  // 主程序出错时 Electron 本来会弹个框等人点; 测试窗口在后面、没人点, 会一直卡住 → 只写进日志
  process.on('uncaughtException', (e) => console.error('主程序出错!', e));
  // 测试窗口在别的窗口后面时系统会让它慢下来 (定时器拖延), 测试就不准了
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  require('./shot-focus.js').install(); // 测试窗口待在后面, 不抢用户正在用的窗口和键盘
  // 苹果电脑: 当成后台程序, 系统不会把它提到最前面 (刚打开时、弹确认框时都不会); 程序坞里也没有它的图标
  if (process.platform === 'darwin') app.setActivationPolicy('prohibited');
}

// 打包好的程序不认「远程调试」开关: 不然本机别的程序能带着这个开关打开知新, 从外面操纵它、拿走登录和存的密码
// (Chrome 136 起对平常的资料夹也不认了)
if (app.isPackaged) for (const s of ['remote-debugging-port', 'remote-debugging-pipe']) app.commandLine.removeSwitch(s);

// 挡第三方 Cookie: 在 A 网站上时, 嵌在里面的别家 (广告、统计) 不能存、不能读它自己的 Cookie, 就没法跨网站认出你。
// Safari、Brave 都是这样; 用的是 Chromium 自己的开关 (Chrome 原来打算默认挡, 后来没挡, 留下了这个开关)。
app.commandLine.appendSwitch('test-third-party-cookie-phaseout');

// 网页里写的「先查一下这个网站名字」(<link rel=dns-prefetch>) 不理: 内核不管窗口走不走代理, 都在本机直接查,
// Tor 窗口里也会让平常的 DNS 看到网页提到的网站名字。只能对所有窗口一起关 (Firefox 在加密的网页上本来也不理), 网页慢不了多少
app.commandLine.appendSwitch('blink-settings', 'dnsPrefetchingEnabled=false');

// 网站看到的名字跟 Chrome 一样 (去掉 Electron 和程序名), 不然有的网站不让用
app.userAgentFallback = app.userAgentFallback
  .replace(/ Electron\/\S+/, '')
  .replace(/\(KHTML, like Gecko\) .*?Chrome\//, '(KHTML, like Gecko) Chrome/');

// 是不是自己的某个页面 (首页、历史记录……): 只认程序里 ui 文件夹的那个文件
const isPage = (url, name) => {
  if (typeof url !== 'string' || !url.startsWith('file:')) return false;
  try {
    return fileURLToPath(url.split(/[?#]/)[0]) === path.join(UI, name);
  } catch {
    return false;
  }
};
const pageUrl = (name) => pathToFileURL(path.join(UI, name)).href;
const OWN_PAGES = ['home.html', 'error.html', 'history.html', 'bookmarks.html', 'passwords.html', 'import.html', 'danger.html', 'player.html', 'settings.html'];
const isWeb = (url) => /^https?:/i.test(url || '');
const { notSecure } = require('./secure.js');

let hist; // 历史记录 (history.js)
let marks; // 书签 (bookmarks.js)
let favs; // 新标签页上的常用网站 (favorites.js)
let stats; // 最近 7 天拦了多少广告和跟踪器 (stats.js)
let sessionStore; // 上次开着的标签 (session.json)
let quitting = false;
let perms; // 网站权限 (平常窗口的, 存盘)
let pwds; // 存着的密码
let duck; // DuckDuckGo 邮箱 (duckmail.js)
let turtle; // 乌龟播放器的选择 (turtle.js)
let fp; // 防火的网站 (fireproof.js, fireproof.json): 一键删除时留着登录
let forget; // 关掉就忘了的网站 (fireproof.js 一样的记法, forget.json)
let elb; // 网页上拦掉的东西 (elblock.js, elblock.json): 按网站记的 CSS 选择器
let tor; // Tor 窗口用的 tor 程序 (tor.js)
let torTest = () => { throw new Error('测试时不跑真的 tor'); }; // 测试换成假的 (本机的小代理)
let engineStore; // 搜索引擎的选择 (search.json, 设置里选; 默认 DuckDuckGo)
let bridgeStore; // Tor 网桥 (tor-bridges.json, 设置里选; 默认不用): { mode, custom }
const searchEngine = () => (engineStore && toUrl.ENGINES[engineStore.data.engine] ? engineStore.data.engine : 'ddg');
let wenguSes; // 温故单独的存储 (wengu.js)
let WENGU_DIR; // 温故的文件在哪

const windows = new Map(); // 工具栏的 webContents 编号 -> 窗口 { win, tabs, active }
let nextTabId = 1;

const activeTab = (ctx) => ctx.tabs.find((t) => t.id === ctx.active);
const pageOf = (ctx) => activeTab(ctx).view.webContents;
const partnerOf = (ctx, tab) => (tab.pair ? ctx.tabs.find((t) => t.id === tab.pair) : null);

// 地址栏里显示的网址: 首页不显示, 打不开的提示页显示原来要打开的网址
function shownUrl(url) {
  if (wengu.isWengu(url)) return ''; // 温故
  if (['home.html', 'history.html', 'bookmarks.html', 'passwords.html', 'import.html', 'settings.html'].some((n) => isPage(url, n))) return '';
  if (isPage(url, 'error.html') || isPage(url, 'danger.html') || isPage(url, 'tor.html')) return new URL(url).searchParams.get('url') || '';
  if (isPage(url, 'player.html')) { // 乌龟播放器: 显示这个视频在 YouTube 上的网址
    const q = new URL(url).searchParams;
    const v = ytVideo(`https://www.youtube.com/watch?v=${q.get('v')}&t=${q.get('t') || 0}`);
    return v ? watchUrl(v) : '';
  }
  return url;
}

function tabTitle(tab) {
  const wc = tab.view.webContents;
  const url = wc.getURL();
  if (!url || isPage(url, 'home.html')) return T.newTab;
  if (tab.wengu) return wc.getTitle() || T.wengu;
  return wc.getTitle() || shownUrl(url);
}

function stateOf(ctx) {
  const wc = pageOf(ctx);
  return {
    tabs: ctx.tabs.map((t) => ({
      id: t.id,
      title: tabTitle(t),
      icon: t.icon,
      loading: t.view.webContents.isLoading(),
      pair: t.pair || null,
      pinned: !!t.pinned,
      asleep: !!t.asleep,
      // 喇叭: 在出声就显示, 静音了显示打叉的喇叭
      sound: t.view.webContents.isAudioMuted() ? 'muted' : t.view.webContents.isCurrentlyAudible() ? 'on' : null,
    })),
    active: ctx.active,
    split: ctx.frames, // 分屏时两边的位置, 工具栏照着画边框和中间那条缝
    zoom: wc.getURL().startsWith('file:') ? null : Math.round(wc.getZoomFactor() * 100),
    url: shownUrl(wc.getURL()),
    starable: isWeb(wc.getURL()),
    insecure: notSecure(wc.getURL()),
    starred: !!marks.find(wc.getURL()),
    tr: trShown(activeTab(ctx)),
    onion: activeTab(ctx).onion && isWeb(wc.getURL()) ? (ctx.tor ? 'here' : 'tor') : null,
    // 无痕、Tor 窗口里书签栏只放存好的图标 (data:): 网址的图标工具栏会直接去网站拿, 不经过无痕的 session 和 Tor
    bm: bmShown() ? marks.children().map(({ id, title, icon, folder }) => ({ id, title, icon: ctx.private && !/^data:/i.test(icon || '') ? null : icon, folder: !!folder })) : null,
    loading: wc.isLoading(),
    back: wc.navigationHistory.canGoBack(),
    fwd: wc.navigationHistory.canGoForward(),
  };
}

// 告诉工具栏现在的样子 (一下子来很多变化时只发一次)
function send(ctx) {
  if (ctx.pending) return;
  ctx.pending = true;
  setImmediate(() => {
    ctx.pending = false;
    if (ctx.win.isDestroyed() || !ctx.tabs.length) return;
    ctx.win.webContents.send('state', stateOf(ctx));
    ctx.win.setTitle(tabTitle(activeTab(ctx)));
    const item = Menu.getApplicationMenu()?.getMenuItemById('split');
    if (item && ctx.win.isFocused()) item.checked = !!activeTab(ctx).pair;
    for (const t of ctx.tabs) if (t.picker) showPicker(ctx, t);
  });
  saveSessionSoon();
}

// 分屏空的那一边 (新标签页) 列出已经开着、还没分屏的标签, 点一个放进来
function showPicker(ctx, tab) {
  const wc = tab.view.webContents;
  if (!tab.pair) tab.picker = false; // 取消分屏了, 不用列了
  if (wc.isLoading() || !isPage(wc.getURL(), 'home.html')) return;
  const list = tab.picker
    ? ctx.tabs.filter((t) => t !== tab && !t.pair && !t.pinned).map((t) => ({ id: t.id, title: tabTitle(t), icon: t.icon }))
    : [];
  const json = JSON.stringify(list);
  if (json === tab.pickJson) return; // 没变就不重画
  tab.pickJson = json;
  wc.executeJavaScript(`window.showTabs && showTabs(${json})`).catch(() => {});
}

function pickInto(ctx, tab, id) {
  const other = partnerOf(ctx, tab);
  const chosen = ctx.tabs.find((t) => t.id === id);
  if (!tab.picker || !other || !chosen || chosen === tab || chosen.pair || chosen.pinned) return;
  const before = ctx.tabs.indexOf(tab) < ctx.tabs.indexOf(other); // 空的那边在左边
  const { ratio } = tab;
  delete other.pair;
  dropTab(ctx, tab);
  pairUp(ctx, other, chosen, { ratio, before });
}

// 正在分屏显示的两个标签 [左, 右], 没分屏就是 null
function shownPair(ctx) {
  const tab = activeTab(ctx);
  const other = tab && !tab.full && partnerOf(ctx, tab);
  if (!other) return null;
  return ctx.tabs.indexOf(tab) < ctx.tabs.indexOf(other) ? [tab, other] : [other, tab];
}

const bmShown = () => marks.bar && marks.children().length > 0;
const topOf = () => BAR + (bmShown() ? BM_H : 0);

function layout(ctx) {
  if (ctx.win.isDestroyed()) return;
  const TOP = topOf();
  const [w, h] = ctx.win.getContentSize();
  hideSuggest(ctx);
  const tab = activeTab(ctx);
  const pair = shownPair(ctx);
  ctx.frames = null;
  let shown = new Map();
  if (pair) {
    const ch = Math.max(0, h - TOP);
    let left = Math.round((w - GAP) * pair[0].ratio);
    left = Math.max(Math.min(MIN, (w - GAP) / 2), Math.min(w - GAP - MIN, left));
    const l = { x: 0, y: TOP, width: left, height: ch };
    const r = { x: left + GAP, y: TOP, width: Math.max(0, w - left - GAP), height: ch };
    ctx.frames = { l, r, focus: pair[0] === tab ? 'l' : 'r' };
    const inset = (f) => ({
      x: f.x + EDGE, y: f.y + EDGE,
      width: Math.max(0, f.width - 2 * EDGE), height: Math.max(0, f.height - 2 * EDGE),
    });
    shown = new Map([[pair[0], inset(l)], [pair[1], inset(r)]]);
  } else if (tab) {
    const top = tab.full ? 0 : TOP;
    shown.set(tab, { x: 0, y: top, width: w, height: Math.max(0, h - top) });
  }
  for (const t of ctx.tabs) {
    const box = shown.get(t);
    t.view.setVisible(!!box);
    if (box) t.view.setBounds(box);
  }
  updateFind(ctx);
  updatePerm(ctx);
  updatePwSave(ctx);
  hidePwList(ctx);
  const dp = ctx.panels.downloads;
  if (dp?.shown) dp.view.setBounds(downloadsBox(ctx));
  const mp = ctx.panels.menu;
  if (mp?.shown) mp.view.setBounds(menuBox(ctx));
  const np = ctx.panels.fullnote;
  if (np?.shown) np.view.setBounds(noteBox(ctx));
}

// ---- 网页全屏: 上面正中间提示「按 Esc 退出全屏」, 几秒后收起 (像 Chrome; 不然坏网页能全屏画一个假的浏览器骗人) ----
const NOTE_W = 300;
const NOTE_H = 44;
function noteBox(ctx) {
  const [w] = ctx.win.getContentSize();
  return { x: Math.round((w - NOTE_W) / 2), y: 24, width: NOTE_W, height: NOTE_H };
}
function showFullNote(ctx) {
  const p = panelOf(ctx, 'fullnote');
  showPanel(ctx, p, noteBox(ctx));
  tellPanel(p, {});
  clearTimeout(ctx.noteTimer);
  ctx.noteTimer = setTimeout(() => hideFullNote(ctx), 4000);
}
function hideFullNote(ctx) {
  clearTimeout(ctx.noteTimer);
  const p = ctx.panels.fullnote;
  if (p?.shown) hidePanel(p);
}

function go(ctx, text) {
  const url = toUrl(text, searchEngine());
  if (!url) return;
  hideSuggest(ctx);
  const tab = activeTab(ctx);
  if (tab?.pwSave) {
    tab.pwSave = null; // 自己去别的网页了: 存不存密码的小框不问了
    updatePwSave(ctx);
  }
  loadIn(ctx, tab, playerFor(tab, url) || url); // 打不开的在 did-fail-load 里管
}

// 在这个标签里打开。温故跟平常的网页存储不一样, 换着开时在原地换一个新标签 (原来的能用「找回关掉的标签」找回来)
function loadIn(ctx, tab, url) {
  url = tidyNav(url);
  if (!!tab.wengu === wengu.isWengu(url)) {
    tab.view.webContents.loadURL(url).catch(() => {});
    tab.view.webContents.focus();
    return tab;
  }
  return swapTab(ctx, tab, url);
}
function swapTab(ctx, tab, url) {
  const i = ctx.tabs.indexOf(tab);
  const snap = !ctx.private && snapshot(tab);
  if (snap) remember({ tab: snap, ctx, pos: i });
  const was = ctx.active === tab.id;
  const other = partnerOf(ctx, tab);
  const fresh = addTab(ctx, url, { at: i, pinned: !!tab.pinned, background: true });
  if (other) {
    other.pair = fresh.id;
    fresh.pair = other.id;
  }
  dropTab(ctx, tab);
  if (was) selectTab(ctx, fresh.id);
  else send(ctx);
  return fresh;
}

// 打开温故: 这个窗口里开着的就换过去, 正在空的新标签页上就在这里开, 不然开在右边;
// from 给了 (新标签页上点了温故) 就在那个标签里开。无痕窗口没有温故
function openWengu(ctx, from = null) {
  if (ctx.private) return;
  const cur = from || activeTab(ctx);
  const open = !from && ctx.tabs.find((t) => t.wengu);
  if (open) selectTab(ctx, open.id);
  else if (from || (isPage(cur.view.webContents.getURL(), 'home.html') && !cur.view.webContents.navigationHistory.canGoBack())) swapTab(ctx, cur, wengu.HOME);
  else addTab(ctx, wengu.HOME, { after: cur });
}

// 网页要开新窗口: 登录那种小窗口照开 (只许网页、网页自己生成的 blob:、空白页; 本机文件、知新自己的页面不行), 别的开成新标签 (放在开它的标签右边)。
// Tor 窗口里小窗口也开成标签: 标签一开就管住了视频通话那套 (WebRTC), 小窗口来不及, 会露出真的 IP
// 网页自己开新窗口、新标签: 点了或按了键以后 6 秒内才照开 (跟 DuckDuckGo 一样), 不然先拦下, 地址栏下面问「打开弹出窗口」;
// 允许过的网站照开, 不允许过的不开也不问。opener: 要开的那个网页 (标签或小窗口)
const POPUP_GRACE = 6000;
function popupBlocked(ctx, tab, opener, url) {
  if (!opener || opener.isDestroyed() || !isWeb(opener.getURL())) return false;
  if (Date.now() - (lastGesture.get(opener) || 0) < POPUP_GRACE) return false;
  const origin = originOf(opener.getURL());
  const p = permsOf.get(opener.session);
  const v = origin && p ? p.get(origin, 'popups') : 'block';
  if (v === 'allow') return false;
  if (v === 'block' || !/^https?:/i.test(url)) return true;
  // 问在标签上 (小窗口开的就问在打开它的那个标签上); 已经在问这个网站了就一起等
  const same = tab.permQ?.find((r) => r.popups && r.origin === origin);
  if (same) {
    if (same.popups.length < 10) same.popups.push(url);
    return true;
  }
  const req = { origin, kinds: ['popups'], p, popups: [url] };
  req.cb = (ok) => {
    if (!ok || ctx.win.isDestroyed() || !ctx.tabs.includes(tab)) return;
    let after = tab;
    for (const u of req.popups) after = addTab(ctx, u, { after }) || after;
  };
  ask({ ctx, tab }, req);
  return true;
}

function openFrom(ctx, tab, url, disposition, opener = null) {
  if (popupBlocked(ctx, tab, opener, url)) return { action: 'deny' };
  if (disposition === 'new-window' && !ctx.tor && (/^(https?|blob):/i.test(url) || url === 'about:blank')) {
    return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, ...(SHOT ? { show: false } : {}) } }; // 测试时不弹到用户屏幕上
  }
  if (/^https?:/i.test(url)) addTab(ctx, url, { background: disposition === 'background-tab', after: tab });
  return { action: 'deny' };
}

// 小窗口里再开窗口也照上面的规矩; 无痕窗口关了 (或一键删除) 它开的小窗口一起关
// 小窗口的右键菜单: 打开它的窗口关了, 新标签开在别的平常窗口里; 一个平常窗口都没有就不弹
function popupMenu(ctx, tab, pwc, params) {
  let home = ctx;
  if (ctx.win.isDestroyed()) {
    home = (lastNormal && windows.has(lastNormal.win.webContents.id) && lastNormal) || [...windows.values()].reverse().find((c) => !c.private && !c.tor);
    if (!home) return [];
  }
  return pageMenu(home, tab, params, pwc);
}
function watchPopup(ctx, tab, w) {
  ctx.popups ??= new Set();
  ctx.popups.add(w);
  w.on('closed', () => ctx.popups.delete(w));
  w.webContents.setWindowOpenHandler(({ url, disposition }) => openFrom(ctx, tab, url, disposition, w.webContents));
  watchGesture(w.webContents);
  w.webContents.on('will-navigate', (e) => cleanNav(w.webContents, e));
  w.webContents.on('will-redirect', (e) => cleanNav(w.webContents, e, true));
  // 右键: 跟标签里的一样 (分屏、加书签、翻译、拦截这个东西这些跟标签有关的不给)
  w.webContents.on('context-menu', (_e, params) => {
    const items = popupMenu(ctx, tab, w.webContents, params);
    if (items.length) Menu.buildFromTemplate(items).popup({ window: w, frame: params.frame || undefined });
  });
  w.webContents.on('did-create-window', (w2) => watchPopup(ctx, tab, w2));
}

// 开新标签: 默认放最后; after 给了就放它右边; at 给了就放第几个; restore 是找回关掉的标签时的记录
function addTab(ctx, url = HOME_URL, { background = false, after = null, at = null, restore = null, pinned = false } = {}) {
  // 温故用它单独的存储 (无痕窗口里没有温故, 开成新标签页)
  let isW = wengu.isWengu(restore ? restore.entries?.[restore.index | 0]?.url : url);
  if (isW && ctx.private) {
    isW = false;
    url = HOME_URL;
    restore = null;
  }
  // nodeIntegrationInSubFrames: 网页里嵌的小网页也跑我们的小脚本 (不是给网页 Node, 网页照样什么都拿不到),
  // 嵌在小框里的 Cookie 弹窗才拒绝得了; page-preload.js 在小框里什么都不做
  const view = new WebContentsView({
    webPreferences: isW
      ? { preload: path.join(__dirname, 'wengu-preload.js'), session: wenguSes }
      : { preload: path.join(__dirname, 'page-preload.js'), session: ctx.ses, nodeIntegrationInSubFrames: true },
  });
  const tab = { id: nextTabId++, view, icon: null, full: false, restoring: !!restore, seenAt: Date.now() };
  if (isW) tab.wengu = true;
  if (pinned) tab.pinned = true;
  let i = ctx.tabs.length;
  if (after && ctx.tabs.includes(after)) i = ctx.tabs.indexOf(after) + 1;
  else if (at != null) i = at;
  ctx.tabs.splice(safeIndex(ctx.tabs, i, !!pinned), 0, tab);
  view.setVisible(false);
  ctx.win.contentView.addChildView(view);
  raisePanels(ctx); // 找字的框、下载列表还浮在最上面
  wireTab(ctx, tab);
  if (!restore) url = tidyNav(url);
  if (ctx.tor) {
    view.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'); // 不然视频通话那套会绕过 Tor 露出 IP
    if (!restore && tor.state().status !== 'ready' && !isPage(url, 'tor.html')) url = torPage(url);
  }
  if (restore) {
    // 网页打不开时这里也会报错, 那由 did-fail-load 换成提示页; 记录本身坏了才开首页
    view.webContents.navigationHistory.restore(fixSnap(restore)).catch(() => {
      if (!view.webContents.isDestroyed() && !view.webContents.navigationHistory.length()) view.webContents.loadURL(HOME_URL).catch(() => {});
    });
  } else {
    view.webContents.loadURL(playerFor(null, url) || url).catch(() => {});
  }
  if (background) send(ctx);
  else selectTab(ctx, tab.id);
  return tab;
}

function selectTab(ctx, id) {
  const tab = ctx.tabs.find((t) => t.id === id);
  if (!tab) return;
  if (ctx.share && ctx.share.tab.id !== id) answerShare(ctx, null); // 挑共享什么的时候换了标签: 算取消
  const now = Date.now();
  const before = activeTab(ctx);
  for (const t of [before, before && partnerOf(ctx, before), tab, partnerOf(ctx, tab)]) {
    if (!t) continue;
    t.seenAt = now; // 什么时候还在看 (睡着的标签挑很久没看的)
    if (t !== before || t === tab) wakeTab(t);
  }
  ctx.active = id;
  layout(ctx);
  tab.view.webContents.focus();
  send(ctx);
}

// ---- 内存紧的时候让后台标签睡着 (像 Chrome 的「节省内存」、Brave、DuckDuckGo): 很久没看的标签把网页那边的程序关掉,
// 标签、后退记录都留着, 点回来时重新打开。正在看的、分屏另一边的、正在出声的、温故、填了字没提交的、跟别的网页共用一个程序的都不睡 ----
const SLEEP_IDLE = 10 * 60 * 1000; // 至少这么久没看
const SLEEP_WORLD = 1014; // 看有没有填了字的小程序跑在单独的小世界里, 网页碰不到
function memoryPressure() {
  return new Promise((resolve) => {
    if (process.platform === 'darwin') { // 苹果电脑自己的「内存压力」: 1 正常, 2 紧, 4 很紧
      require('child_process').execFile('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], (e, out) => {
        const n = Number(String(out).trim());
        resolve(e ? 'normal' : n >= 4 ? 'critical' : n >= 2 ? 'warn' : 'normal');
      });
      return;
    }
    const os = require('os');
    const free = os.freemem() / os.totalmem();
    resolve(free < 0.05 ? 'critical' : free < 0.1 ? 'warn' : 'normal');
  });
}
const TYPED = `(() => [...document.querySelectorAll('input, textarea')].some((e) => !['hidden', 'submit', 'button', 'reset', 'image', 'checkbox', 'radio', 'file'].includes(e.type) && e.value !== e.defaultValue))()`;
async function sleepTab(tab) {
  const wc = tab.view.webContents;
  if (tab.asleep || wc.isDestroyed()) return false;
  const pid = wc.getOSProcessId();
  if (!pid || webContents.getAllWebContents().some((o) => o !== wc && !o.isDestroyed() && o.getOSProcessId() === pid)) return false; // 一起关了别的网页也没了
  const typed = await wc.executeJavaScriptInIsolatedWorld(SLEEP_WORLD, [{ code: TYPED }]).catch(() => true);
  if (typed || tab.asleep || wc.isDestroyed() || shownTabs().has(tab)) return false;
  tab.asleep = true;
  wc.forcefullyCrashRenderer();
  const ctx = [...windows.values()].find((c) => c.tabs.includes(tab));
  if (ctx) send(ctx);
  return true;
}
function wakeTab(tab) {
  if (!tab?.asleep) return;
  tab.asleep = false;
  if (!tab.view.webContents.isDestroyed()) tab.view.webContents.reload(); // 在新的程序里重新打开 (后退记录还在)
}
function shownTabs() {
  const out = new Set();
  for (const c of windows.values()) {
    const a = activeTab(c);
    if (a) out.add(a);
    const p = a && partnerOf(c, a);
    if (p) out.add(p);
  }
  return out;
}
// level: 测试时直接给 ('warn' / 'critical'); 返回这次让几个睡着了
async function sleepCheck(level = null) {
  const lv = level || (await memoryPressure());
  if (lv === 'normal') return 0;
  const now = Date.now();
  const shown = shownTabs();
  const list = allTabs().filter((t) => {
    const wc = t.view.webContents;
    return !t.asleep && !shown.has(t) && !t.wengu && !t.full && !wc.isDestroyed() && isWeb(wc.getURL()) && now - (t.seenAt || 0) > SLEEP_IDLE
      && !wc.isCurrentlyAudible() && !wc.isDevToolsOpened() && !wc.isBeingCaptured() && !wc.isLoading();
  }).sort((a, b) => a.seenAt - b.seenAt); // 最久没看的先睡
  let n = 0;
  for (const t of list) {
    if (n >= (lv === 'critical' ? 5 : 2)) break;
    if (await sleepTab(t)) n++;
  }
  return n;
}

// ---- 找回关掉的标签页和窗口 (Chrome 那样一次找回一个, 先找回最后关的) ----
const closed = []; // 最近关的在最后, 最多记 25 个; 程序退出就不记了

function snapshot(tab) {
  const h = tab.view.webContents.navigationHistory;
  const entries = h.getAllEntries();
  if (!entries.length || entries.every((e) => isPage(e.url, 'home.html'))) return null; // 空的新标签页不记
  return { entries, index: h.getActiveIndex(), ...(tab.pinned ? { pinned: true } : {}) };
}
function remember(item) {
  closed.push(item);
  if (closed.length > 25) closed.shift();
}

function reopenClosed() {
  const item = closed.pop();
  if (!item) return;
  if (item.tabs) {
    createWindow({ restore: item });
    return;
  }
  let ctx = [...windows.values()].includes(item.ctx) ? item.ctx : focused() || windows.values().next().value;
  if (!ctx) {
    createWindow({ restore: { tabs: [item.tab], active: 0 } });
    return;
  }
  addTab(ctx, null, { restore: item.tab, at: item.pos, pinned: !!item.tab.pinned });
  ctx.win.show();
  ctx.win.focus();
}

function closeTab(ctx, id) {
  const i = ctx.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  if (ctx.tabs.length === 1) {
    ctx.win.close(); // 最后一个标签关了, 窗口也关 (窗口的 close 里会记下来)
    return;
  }
  const tab = ctx.tabs[i];
  const snap = !ctx.private && snapshot(tab);
  if (snap) remember({ tab: snap, ctx, pos: i });
  const other = partnerOf(ctx, tab);
  if (other) delete other.pair; // 分屏的一边关了, 另一边变回普通标签
  dropTab(ctx, tab);
  if (ctx.active === id) {
    // 关的是正在看的: 分屏的就看另一边; 不然选它右边的, 没有就选左边的
    selectTab(ctx, other ? other.id : ctx.tabs[Math.min(i, ctx.tabs.length - 1)].id);
  } else {
    layout(ctx);
    send(ctx);
  }
}

// 把标签从窗口里拿掉 (不记进找回列表)
function dropTab(ctx, tab) {
  refusePending(tab);
  closeHung(tab);
  ctx.tabs.splice(ctx.tabs.indexOf(tab), 1);
  ctx.win.contentView.removeChildView(tab.view);
  tab.view.webContents.close();
  forgetSoon();
}

function stepTab(ctx, step) {
  const i = ctx.tabs.indexOf(activeTab(ctx));
  const n = ctx.tabs.length;
  selectTab(ctx, ctx.tabs[(i + step + n) % n].id);
}

// ---- 分屏 ----
// a 留在原地, b 挪到 a 旁边 (默认右边, before 就放左边) 并排, 然后用 b
function pairUp(ctx, a, b, { ratio = 0.5, before = false } = {}) {
  ctx.tabs.splice(ctx.tabs.indexOf(b), 1);
  ctx.tabs.splice(ctx.tabs.indexOf(a) + (before ? 0 : 1), 0, b);
  a.pair = b.id;
  b.pair = a.id;
  a.ratio = b.ratio = ratio;
  selectTab(ctx, b.id);
}

// 右键一个标签选「分屏」: 跟正在看的那个并排;
// 点的就是正在看的 (或正在看的已经分屏了): 右边开个新标签页, 能搜索, 也能挑一个已经开着的标签放进来
function splitTab(ctx, tab) {
  if (tab.pair || tab.pinned) return; // 固定的标签不分屏
  const cur = activeTab(ctx);
  if (tab !== cur && !cur.pair && !cur.pinned) {
    pairUp(ctx, cur, tab);
  } else {
    const fresh = addTab(ctx, HOME_URL, { after: tab, background: true });
    fresh.picker = true;
    pairUp(ctx, tab, fresh);
  }
}

function unsplit(ctx, tab) {
  const other = partnerOf(ctx, tab);
  delete tab.pair;
  if (other) delete other.pair;
  layout(ctx);
  send(ctx);
}

function swapSides(ctx, tab) {
  const other = partnerOf(ctx, tab);
  if (!other) return;
  const i = ctx.tabs.indexOf(tab);
  const j = ctx.tabs.indexOf(other);
  ctx.tabs[i] = other;
  ctx.tabs[j] = tab;
  layout(ctx);
  send(ctx);
}

function setRatio(ctx, ratio) {
  const pair = shownPair(ctx);
  if (!pair || !(ratio > 0 && ratio < 1)) return;
  pair[0].ratio = pair[1].ratio = ratio;
  layout(ctx);
  send(ctx);
}

// 右键标签弹出的菜单
function tabMenu(ctx, id) {
  const tab = ctx.tabs.find((t) => t.id === id);
  if (!tab) return;
  const items = tab.pinned ? [] : tab.pair
    ? [
      { label: T.swapSides, click: () => swapSides(ctx, tab) },
      { label: T.unsplit, click: () => unsplit(ctx, tab) },
    ]
    : [{ label: T.split, click: () => splitTab(ctx, tab) }];
  const wc = tab.view.webContents;
  const muted = wc.isAudioMuted();
  const i = ctx.tabs.indexOf(tab);
  const others = ctx.tabs.filter((t) => t !== tab && !t.pinned);
  const right = ctx.tabs.slice(i + 1).filter((t) => !t.pinned);
  items.push(
    { type: 'separator' },
    { label: T.reload, click: () => wc.reload() },
    { label: T.duplicateTab, enabled: !!snapshot(tab), click: () => duplicateTab(ctx, tab) },
    { label: tab.pinned ? T.unpinTab : T.pinTab, click: () => pinTab(ctx, tab, !tab.pinned) },
    { label: muted ? T.unmuteTab : T.muteTab, click: () => { wc.setAudioMuted(!muted); send(ctx); } },
    { type: 'separator' },
    { label: T.reopenTab, accelerator: 'CmdOrCtrl+Shift+T', registerAccelerator: false, enabled: closed.length > 0, click: reopenClosed },
    { label: T.closeTab, accelerator: 'CmdOrCtrl+W', registerAccelerator: false, click: () => closeTab(ctx, tab.id) },
    { label: T.closeOthers, enabled: others.length > 0, click: () => closeMany(ctx, tab, others) },
    { label: T.closeRight, enabled: right.length > 0, click: () => closeMany(ctx, tab, right) },
  );
  Menu.buildFromTemplate(items).popup({ window: ctx.win });
}

// 复制标签页: 在右边开一个一样的, 连后退记录一起
function duplicateTab(ctx, tab) {
  const snap = snapshot(tab);
  if (!snap) return;
  delete snap.pinned;
  addTab(ctx, undefined, { after: tab, restore: snap });
}

// 关闭其他标签页、关闭右侧标签页 (固定的不关); 先选中右键的那个
function closeMany(ctx, keep, list) {
  if (ctx.active !== keep.id) selectTab(ctx, keep.id);
  for (const t of list) if (ctx.tabs.includes(t) && t !== keep) closeTab(ctx, t.id);
}

// 固定标签: 放到最左边那一段 (只剩图标、没有叉); 取消就放回普通标签的最前面
function pinTab(ctx, tab, on) {
  if (!ctx.tabs.includes(tab) || !!tab.pinned === on) return;
  if (tab.pair) unsplit(ctx, tab);
  ctx.tabs.splice(ctx.tabs.indexOf(tab), 1);
  if (on) tab.pinned = true;
  else delete tab.pinned;
  ctx.tabs.splice(pinnedCount(ctx.tabs), 0, tab);
  layout(ctx);
  send(ctx);
}

// Ctrl+Tab 换标签, Cmd+1…9 (Windows 上 Ctrl+1…9) 跳到第几个
function tabKeys(ctx, e, input) {
  if (input.type !== 'keyDown') return;
  if (input.control && !input.meta && !input.alt && input.key === 'Tab') {
    stepTab(ctx, input.shift ? -1 : 1);
    e.preventDefault();
    return;
  }
  const mod = mac ? input.meta : input.control;
  if (mod && !input.alt && input.key === '=') { // 菜单上写的是 Cmd 加号, 不按 Shift 的 Cmd = 也算
    zoomTab(ctx, activeTab(ctx), 1);
    e.preventDefault();
    return;
  }
  if (mod && !input.shift && !input.alt && /^[1-9]$/.test(input.key)) {
    const n = Number(input.key);
    const tab = n === 9 ? ctx.tabs[ctx.tabs.length - 1] : ctx.tabs[n - 1];
    if (tab) selectTab(ctx, tab.id);
    e.preventDefault();
  }
}

function wireTab(ctx, tab) {
  const wc = tab.view.webContents;
  const update = () => send(ctx);
  for (const ev of ['did-stop-loading', 'page-title-updated', 'audio-state-changed']) {
    wc.on(ev, update);
  }
  wc.on('did-start-loading', () => { tab.pickJson = null; update(); });
  // 选了「总是」用乌龟播放器: 别的网站上点了 YouTube 视频的链接, 换成播放器
  wc.on('will-navigate', (e) => {
    // 温故里点了外面的网页: 开在右边的新标签 (用平常的存储); 平常的网页不许打开温故
    if (!!tab.wengu !== wengu.isWengu(e.url)) {
      e.preventDefault();
      if (tab.wengu && isWeb(e.url)) addTab(ctx, e.url, { after: tab });
      return;
    }
    const to = playerFor(tab, e.url);
    if (to) {
      e.preventDefault();
      wc.loadURL(to).catch(() => {});
      return;
    }
    cleanNav(wc, e);
  });
  wc.on('will-redirect', (e) => cleanNav(wc, e, true));
  // 乌龟播放器里的视频开好了: 读视频的名字、看放不放得了
  wc.on('did-frame-finish-load', (_e, isMain) => {
    if (!isMain && isPage(wc.getURL(), 'player.html')) watchPlayer(wc);
  });
  watchGesture(wc);
  // 换了网页: 还没回答的权限询问算不允许
  wc.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument && ctx.share?.tab === tab) answerShare(ctx, null); // 挑共享什么的时候网页换了: 算取消
    if (e.isMainFrame && !e.isSameDocument && tab.permQ?.length) {
      refusePending(tab);
      updatePerm(ctx);
    }
    // 换了网页: 翻译要等新网页说它是什么语言 (翻过的话, 同一种语言的新网页接着翻)
    if (e.isMainFrame && !e.isSameDocument && tab.tr) {
      tab.tr = { auto: tab.tr.auto };
      updateTrPanel(ctx);
    }
  });
  // 记进历史记录 (打不开的、自己的页面、刷新同一个网址都不记; 找回来的标签开头那一下也不记)
  const record = (url) => {
    if (ctx.private) return; // 无痕窗口不记
    if (tab.restoring) {
      tab.restoring = false;
      tab.lastUrl = url;
      return;
    }
    if (!isWeb(url) || url === tab.lastUrl) return;
    tab.lastUrl = url;
    tab.visit = hist.add(url, '', null);
  };
  wc.on('did-navigate', (_e, url, code) => {
    tab.asleep = false; // 睡着的标签被打开了别的网页: 醒了
    applyElBlocks(tab, url);
    forgetSeen(ctx, url);
    forgetSoon(); // 从要忘的网站换到别处: 这个网站没有标签开着就删
    const hint = onionHint.get(wc.id);
    onionHint.delete(wc.id);
    tab.onion = hint && hint.url === url ? hint.onion : null;
    if (tab.torFrom && !isPage(url, 'tor.html')) { // Tor 连上了换过来的: 连接页不留在后退记录里
      tab.torFrom = false;
      const h = wc.navigationHistory;
      const i = h.getActiveIndex();
      if (i >= 1 && isPage(h.getEntryAtIndex(i - 1)?.url || '', 'tor.html')) h.removeEntryAtIndex(i - 1);
    }
    if (ctx.sug?.from === wc) hideSuggest(ctx); // 在中间的搜索框里搜了, 提示收起
    if (code > 0) record(url);
    else tab.visit = null;
    tab.icon = tab.wengu ? wengu.iconData(WENGU_DIR) : null; // 温故一直用自己的图标
    if (tab.find) Object.assign(tab.find, { matches: 0, ordinal: 0, fresh: true }); // 换了网页, 找到的不算了
    if (!isPage(url, 'home.html')) tab.picker = false; // 在空的那边搜了别的, 就不是挑标签了
    setImmediate(() => tidyHistory(ctx, wc, url));
    update();
  });
  wc.on('did-navigate-in-page', (_e, url, mainFrame) => {
    const m = mainFrame && isPage(url, 'home.html') && /#pick-(\d+)$/.exec(url);
    if (m) setImmediate(() => pickInto(ctx, tab, Number(m[1])));
    else {
      if (mainFrame) record(url);
      update();
    }
  });
  wc.on('page-favicon-updated', (_e, icons) => {
    if (tab.wengu) { // 温故自己的图标
      tab.icon = wengu.iconData(WENGU_DIR);
      return update();
    }
    tab.icon = icons.find((u) => /^(https?|data):/i.test(u)) || (isPage(wc.getURL(), 'player.html') ? turtleIcon() : null);
    if (ctx.private && /^https?:/i.test(tab.icon || '')) {
      const want = tab.icon;
      tab.icon = null;
      iconData(ctx.ses, want).then((d) => { if (d && !wc.isDestroyed()) { tab.icon = d; update(); } });
    }
    if (tab.visit && tab.icon && !tab.icon.startsWith('data:')) hist.update(tab.visit, { icon: tab.icon });
    const b = tab.icon && !tab.icon.startsWith('data:') && !ctx.private && marks.find(wc.getURL());
    if (b && !b.icon) { // 搬过来时没有图标的书签, 打开过一次就有了
      b.icon = tab.icon;
      marks.edit(b.id, {});
      bookmarksChanged();
    }
    // 新标签页上还没有图标的常用网站, 打开过一次就有了
    if (tab.icon && !tab.icon.startsWith('data:') && !ctx.private && favs.setIcon(wc.getURL(), tab.icon)) favsChanged();
    update();
  });
  wc.on('page-title-updated', (_e, title) => {
    if (tab.visit) hist.update(tab.visit, { title });
  });

  // 分屏时点了另一边: 地址栏、按钮改管那一边
  wc.on('focus', () => {
    if (ctx.active === tab.id || !shownPair(ctx)?.includes(tab)) return;
    ctx.active = tab.id;
    layout(ctx);
    send(ctx);
  });

  // 打不开的网页换成自己的提示页 (Electron 自己只给一片白)
  wc.on('did-fail-load', (_e, code, _desc, url, mainFrame) => {
    if (!mainFrame || code === -3) return;
    if (httpFallback(wc, url)) return; // 换成 https 打不开: 退回 http
    if (isPage(url, 'error.html') || danger.check(url)) return; // 危险网站换成了警告页
    wc.loadFile(path.join(UI, 'error.html'), { query: { code: String(code), url } }).catch(() => {});
  });

  // 网页崩溃了 (或者被系统、活动监视器停掉了): Electron 自己也只剩一片白, 换成提示页, 点「重新加载」再开
  wc.on('render-process-gone', (_e, d) => {
    closeHung(tab);
    if (tab.asleep) return; // 我们让它睡着的 (省内存), 不是崩了
    if (d.reason === 'clean-exit' || quitting || wc.isDestroyed()) return;
    const url = wc.getURL();
    if (isPage(url, 'error.html')) return; // 提示页自己都开不了, 别一直试
    const code = d.reason === 'oom' ? 'oom' : 'crash';
    loadInFront(ctx.win, wc, () => {
      if (!tab.asleep) wc.loadFile(path.join(UI, 'error.html'), { query: { code, url } }).catch(() => {});
    });
  });

  // 网页卡住了: 像 Chrome 那样问等一等还是退出网页; 自己好了就不问了
  wc.on('unresponsive', () => askHung(ctx, tab));
  wc.on('responsive', () => closeHung(tab));

  // 网页要开新窗口: 登录那种小窗口照开, 别的开成新标签 (放在它右边)
  wc.setWindowOpenHandler(({ url, disposition }) => {
    // 温故开的新窗口都开成标签 (外面的网页用平常的存储); 平常的网页不许开温故
    if (tab.wengu || wengu.isWengu(url)) {
      if (isWeb(url) || (tab.wengu && wengu.isWengu(url))) addTab(ctx, url, { background: disposition === 'background-tab', after: tab });
      return { action: 'deny' };
    }
    return openFrom(ctx, tab, url, disposition, wc);
  });
  wc.on('did-create-window', (w) => watchPopup(ctx, tab, w));

  // 视频全屏时网页盖住整个窗口
  wc.on('enter-html-full-screen', () => { tab.full = true; layout(ctx); send(ctx); showFullNote(ctx); });
  wc.on('leave-html-full-screen', () => { tab.full = false; hideFullNote(ctx); layout(ctx); send(ctx); });

  wc.on('before-input-event', (e, input) => tabKeys(ctx, e, input));

  // 网页里点右键
  wc.on('context-menu', (_e, params) => {
    const items = pageMenu(ctx, tab, params);
    if (items.length) Menu.buildFromTemplate(items).popup({ window: ctx.win, frame: params.frame || undefined });
  });

  // 找字: 找到几个、现在是第几个
  wc.on('found-in-page', (_e, r) => {
    if (!tab.find) return;
    tab.find.matches = r.matches;
    tab.find.ordinal = r.activeMatchOrdinal;
    if (tab === activeTab(ctx)) updateFind(ctx);
  });

  // 按住 Ctrl 滚鼠标滚轮放大缩小; 触控板两指捏合也能放大
  wc.on('zoom-changed', (_e, dir) => zoomTab(ctx, tab, dir === 'in' ? 1 : -1));
  wc.setVisualZoomLevelLimits(1, 3).catch(() => {});
}

// 提示页跟它代表的网页, 后退记录里只留一条: 网页崩溃、刷新打不开换成提示页时, 去掉前面原来那条;
// 在提示页上重新加载好了, 去掉前面的提示页 (不然点后退又回到提示页)
const errorFor = (u) => isPage(u, 'error.html') && new URL(u).searchParams.get('url');
function tidyHistory(ctx, wc, url) {
  if (wc.isDestroyed()) return;
  const h = wc.navigationHistory;
  const i = h.getActiveIndex();
  if (i < 1 || h.getEntryAtIndex(i)?.url !== url) return;
  const prev = h.getEntryAtIndex(i - 1)?.url || '';
  const same = isPage(url, 'error.html') ? prev === errorFor(url) : errorFor(prev) === url;
  if (same && h.removeEntryAtIndex(i - 1)) send(ctx);
}

// 网页卡住时问一下 (只问看得见的那个; 在后面的标签卡住了不打扰)
function askHung(ctx, tab) {
  const wc = tab.view.webContents;
  const shown = tab === activeTab(ctx) || shownPair(ctx)?.includes(tab);
  if (tab.hung || !shown || ctx.win.isDestroyed() || wc.isDestroyed()) return;
  const ac = new AbortController();
  tab.hung = ac;
  let host = '';
  try { host = new URL(wc.getURL()).host; } catch { /* 没有网址就不写 */ }
  dialog.showMessageBox(ctx.win, {
    type: 'warning', message: T.hung, detail: host,
    buttons: [T.wait, T.exitPage], defaultId: 0, cancelId: 0, signal: ac.signal,
  }).then(({ response }) => {
    if (tab.hung !== ac) return;
    tab.hung = null;
    if (response === 1 && !wc.isDestroyed()) wc.forcefullyCrashRenderer(); // 停掉以后换成崩溃的提示页
  }).catch(() => {});
}
function closeHung(tab) {
  const ac = tab.hung;
  tab.hung = null;
  ac?.abort();
}

// Windows 上, 崩了的网页重新加载时内核会把整个窗口提到最前面 (Electron 的毛病)。
// 用户正在用别的程序时先不加载, 等切回知新再加载, 不打断他; 苹果电脑上照旧马上加载
function loadInFront(win, wc, load) {
  if (mac || win.isDestroyed() || win.isFocused()) {
    load();
    return;
  }
  win.once('focus', () => {
    if (!wc.isDestroyed() && wc.isCrashed()) load();
  });
}

// 自己的页面 (工具栏、浮着的小框) 崩溃了就重新加载, 不然窗口上面一片空白; 一分钟最多三次, 免得一直崩一直加载
function reviveOnCrash(win, wc, before = () => {}) {
  const times = [];
  wc.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || quitting || wc.isDestroyed()) return;
    const now = Date.now();
    while (times.length && now - times[0] > 60000) times.shift();
    if (times.length >= 3) return;
    times.push(now);
    before();
    loadInFront(win, wc, () => wc.reload());
  });
}

// ---- 网页里点右键的菜单 (跟 Chrome 差不多: 点在链接、图片、选中的字、输入框上各有不同) ----
// popup: 网页弹出的小窗口里点的右键 (那个小窗口的网页); 新标签开在打开它的那个标签右边
function pageMenu(ctx, tab, p, popup = null) {
  const wc = popup || tab.view.webContents;
  const items = [];
  const sep = () => { if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' }); };
  const label = (t) => (mac ? t : t.replace(/&/g, '&&')); // Windows 菜单里 & 有别的意思
  const web = (u) => /^https?:/i.test(u);
  const pageUrl = wc.getURL();
  const onWeb = web(pageUrl);
  const mainFrame = !p.frame || p.frame === wc.mainFrame;
  const m = T.menu;
  const f = p.editFlags;
  const text = p.selectionText.trim().replace(/\s+/g, ' ');
  const short = text.length > 20 ? text.slice(0, 20) + '…' : text;
  const engine = toUrl.engineOf(searchEngine());
  const searchItem = () => ({ label: label(T.searchFor.replace('%e', engine.name).replace('%s', short)), click: () => addTab(ctx, engine.search + encodeURIComponent(text), { after: tab }) });
  const lookUp = () => (mac ? [{ label: label(T.lookUp.replace('%s', short)), click: () => wc.showDefinitionForSelection() }] : []);
  const speech = () => (mac ? [{ label: T.speech, submenu: [{ role: 'startSpeaking', label: T.startSpeaking }, { role: 'stopSpeaking', label: T.stopSpeaking }] }] : []);
  const saveUrl = (u) => dl.start(wc, u, { ask: true });

  // 拼错的字: 改成哪个、加进词典
  if (p.isEditable && p.misspelledWord) {
    for (const word of p.dictionarySuggestions.slice(0, 5)) {
      items.push({ label: label(word), click: () => wc.replaceMisspelling(word) });
    }
    items.push({ label: T.addToDict, click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord) });
    sep();
  }
  // 链接
  if (p.linkURL && web(p.linkURL)) {
    const link = p.linkURL;
    items.push(
      { label: T.openLinkTab, click: () => addTab(ctx, link, { after: tab, background: true }) },
      { label: T.openLinkWindow, click: () => (ctx.tor ? openTor(link, { newWindow: true }) : createWindow({ url: link, priv: ctx.private })) },
      ...(ctx.private ? [] : [{ label: T.openLinkPrivate, click: () => openPrivate(link) }]),
      ...(ctx.tor ? [] : [{ label: T.openLinkTor, click: () => openTor(link) }]),
      ...(tab.pinned || popup ? [] : [{ label: T.openLinkSplit, click: () => splitWithUrl(ctx, tab, link) }]),
    );
    sep();
    items.push(
      { label: T.saveLink, click: () => saveUrl(link) },
      { label: T.copyLink, click: () => clipboard.writeText(cleanUrl(link)) },
      ...(p.linkText.trim() ? [{ label: T.copyLinkText, click: () => clipboard.writeText(p.linkText.trim()) }] : []),
      { label: T.bookmarkLink, click: () => { if (!marks.find(link)) { marks.add(link, p.linkText.trim() || link); bookmarksChanged(); } } },
    );
    sep();
  } else if (/^mailto:/i.test(p.linkURL)) {
    const addr = decodeURIComponent(p.linkURL.slice(7).split('?')[0]);
    if (addr) items.push({ label: T.copyEmail, click: () => clipboard.writeText(addr) });
    sep();
  }
  // 图片
  if (p.mediaType === 'image' && p.srcURL) {
    if (web(p.srcURL)) items.push({ label: T.openImageTab, click: () => addTab(ctx, p.srcURL, { after: tab, background: true }) });
    items.push(
      { label: T.saveImage, click: () => saveUrl(p.srcURL) },
      { label: T.copyImage, click: () => wc.copyImageAt(p.x, p.y) },
    );
    if (web(p.srcURL)) items.push({ label: T.copyImageLink, click: () => clipboard.writeText(cleanUrl(p.srcURL)) });
    // 用图片搜索: 跟着设置里的搜索引擎 (用户 2026-12-14 定的); 只有网上公开的图片 (有网址的) 能搜
    if (web(p.srcURL) && engine.image) {
      items.push({ type: 'separator' }, { label: label(T.searchImage.replace('%e', engine.name)), click: () => addTab(ctx, engine.image + encodeURIComponent(cleanUrl(p.srcURL)), { after: tab }) });
    }
    sep();
  }
  // 视频、音频: 播放暂停、静音、循环、控件、画中画, 在新标签页打开、另存为、拷贝地址
  if ((p.mediaType === 'video' || p.mediaType === 'audio') && !p.mediaFlags.inError) {
    const mf = p.mediaFlags;
    const video = p.mediaType === 'video';
    const act = (js) => () => mediaAction(wc, p, js);
    items.push(
      { label: mf.isPaused ? T.play : T.pause, click: act('el.paused ? el.play() : el.pause();') },
      ...(mf.hasAudio !== false ? [{ label: mf.isMuted ? T.mediaUnmute : T.mediaMute, click: act('el.muted = !el.muted;') }] : []),
      ...(mf.canLoop ? [{ label: T.loop, type: 'checkbox', checked: mf.isLooping, click: act('el.loop = !el.loop;') }] : []),
      ...(mf.canToggleControls ? [{ label: T.showControls, type: 'checkbox', checked: mf.isControlsVisible, click: act('el.controls = !el.controls;') }] : []),
      ...(video && mf.canShowPictureInPicture ? [{ label: T.pip, type: 'checkbox', checked: mf.isShowingPictureInPicture,
        click: act('if (document.pictureInPictureElement) document.exitPictureInPicture(); else el.requestPictureInPicture();') }] : []),
    );
    if (web(p.srcURL)) {
      sep();
      items.push(
        { label: video ? T.openVideoTab : T.openAudioTab, click: () => addTab(ctx, p.srcURL, { after: tab, background: true }) },
        ...(mf.canSave ? [{ label: video ? T.saveVideo : T.saveAudio, click: () => saveUrl(p.srcURL) }] : []),
        { label: video ? T.copyVideoLink : T.copyAudioLink, click: () => clipboard.writeText(cleanUrl(p.srcURL)) },
      );
    }
    sep();
  }
  if (p.isEditable) {
    // 输入框
    items.push(
      { label: m.undo, enabled: f.canUndo, click: () => wc.undo() },
      { label: m.redo, enabled: f.canRedo, click: () => wc.redo() },
      { type: 'separator' },
      { label: m.cut, enabled: f.canCut, click: () => wc.cut() },
      { label: m.copy, enabled: f.canCopy, click: () => wc.copy() },
      { label: m.paste, enabled: f.canPaste, click: () => wc.paste() },
      { label: T.pasteMatch, enabled: f.canPaste, click: () => wc.pasteAndMatchStyle() },
      { label: T.del, enabled: f.canDelete, click: () => wc.delete() },
      { label: m.selectAll, enabled: f.canSelectAll, click: () => wc.selectAll() },
    );
    if (text && p.inputFieldType !== 'password') {
      sep();
      items.push(searchItem(), ...lookUp());
    }
    sep();
    if (app.isEmojiPanelSupported()) items.push({ label: T.emoji, click: () => app.showEmojiPanel() });
    items.push(...speech());
  } else if (text) {
    // 选中的字
    items.push({ label: m.copy, click: () => wc.copy() });
    if (onWeb && mainFrame) items.push({ label: T.copyHighlight, click: () => clipboard.writeText(highlightUrl(pageUrl, text)) });
    sep();
    items.push(searchItem(), ...lookUp());
    items.push({ label: T.duckSummarize, click: () => openDuckAi(ctx, tab, duckSummary(p.selectionText.trim().slice(0, 20000), onWeb ? pageUrl : null, wc.getTitle()), { newTab: true }) });
    sep();
    items.push(...speech());
  } else if (!items.length) {
    // 网页空白的地方
    const h = wc.navigationHistory;
    items.push(
      { label: T.back, enabled: h.canGoBack(), click: () => h.goBack() },
      { label: T.fwd, enabled: h.canGoForward(), click: () => h.goForward() },
      { label: T.reload, click: () => wc.reload() },
      { type: 'separator' },
    );
    if (onWeb && !popup && tab === activeTab(ctx)) items.push({ label: T.bookmarkPage, click: () => commands.star(ctx) });
    if (onWeb) items.push({ label: T.savePage, click: () => savePageAs(ctx, wc) });
    items.push({ label: T.print, click: () => wc.print() });
    if (mac && onWeb) items.push({ role: 'shareMenu', label: T.share, sharingItem: { urls: [pageUrl] } });
    // 网页翻译: 「翻译成中文」或「显示原文」
    const tr = popup ? null : trShown(tab);
    if (tr?.on) items.push({ type: 'separator' }, { label: T.showOriginal, click: () => stopTr(ctx, tab) });
    else if (tr?.show) {
      const to = trTarget(tab.tr.lang);
      items.push({ type: 'separator' }, { label: label(T.translateTo.replace('%s', langName(to))), click: () => startTr(ctx, tab, tab.tr.lang, to) });
    }
  }
  // 最下面: 拦截这个东西 (像 Brave; 无痕窗口不记规则, 不给)、检查 (开发者工具, 只在网页上)
  if (onWeb) {
    sep();
    if (!ctx.private && !popup && /^https?:/.test(wc.getURL())) items.push({ label: T.blockEl, click: () => pickElement(ctx, tab, p) });
    items.push({ label: T.inspect, click: () => wc.inspectElement(p.x, p.y) });
  }
  if (items[items.length - 1]?.type === 'separator') items.pop();
  return items;
}

// 右键视频、音频时对它做的事 (在它所在的那个小框里找到它: 先按地址找, 再按点的位置找)
function mediaAction(wc, p, js) {
  const frame = p.frame && !p.frame.detached ? p.frame : wc.mainFrame;
  const code = `(() => {
    const src = ${JSON.stringify(p.srcURL || '')}, x = ${Number(p.x) || 0}, y = ${Number(p.y) || 0};
    const all = [...document.querySelectorAll('video, audio')];
    let el = src ? all.find((v) => v.currentSrc === src || v.src === src) : null;
    if (!el) { const e = document.elementFromPoint(x, y); el = e && e.closest ? e.closest('video, audio') : null; }
    if (!el) el = all.find((v) => { const r = v.getBoundingClientRect(); return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
    if (!el) return false;
    ${js}
    return true;
  })()`;
  frame.executeJavaScript(code, true).catch(() => {});
}

// 「拷贝指向高亮内容的链接」: 网址后面加 #:~:text=…, 打开时浏览器会滚到这段字并标黄
function highlightUrl(pageUrl, text) {
  const enc = (s) => encodeURIComponent(s).replace(/-/g, '%2D');
  let frag;
  if (text.length <= 80) frag = enc(text);
  else {
    const words = text.split(' ');
    frag = words.length >= 10
      ? enc(words.slice(0, 4).join(' ')) + ',' + enc(words.slice(-4).join(' '))
      : enc(text.slice(0, 15)) + ',' + enc(text.slice(-15));
  }
  return cleanUrl(pageUrl).split('#')[0] + '#:~:text=' + frag;
}

// 在分屏里打开链接: 没分屏就在右边开一个并排; 已经分屏了就开在另一边
function splitWithUrl(ctx, tab, url) {
  if (tab.pinned) return;
  const other = partnerOf(ctx, tab);
  if (other) {
    loadIn(ctx, other, url);
    selectTab(ctx, other.id);
    return;
  }
  const fresh = addTab(ctx, url, { after: tab, background: true });
  pairUp(ctx, tab, fresh);
}

// 网页另存为 (整个网页, 连图片一起)
async function savePageAs(ctx, wc = pageOf(ctx)) {
  if (!wc || wc.isDestroyed() || !isWeb(wc.getURL())) return;
  const name = (wc.getTitle() || 'page').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 100) || 'page';
  const r = await dialog.showSaveDialog(ctx.win, { defaultPath: path.join(app.getPath('downloads'), name + '.html') });
  if (r.canceled || !r.filePath || wc.isDestroyed()) return;
  wc.savePage(r.filePath, 'HTMLComplete').catch(() => {});
}

// ---- 浮在网页上面的小窗: 找字的框、下载列表 ----
const panelOwner = new Map(); // 小窗的 webContents 编号 -> { ctx, name }

function panelOf(ctx, name) {
  if (ctx.panels[name]) return ctx.panels[name];
  const view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'panel-preload.js') } });
  const p = { view, name, shown: false, ready: false, last: null, select: false, height: 0, hiddenAt: 0 };
  ctx.panels[name] = p;
  if (name === 'menu') view.setBackgroundColor('#00000000'); // ☰ 菜单: 透明地盖住工具栏下面整块, 菜单自己画圆角
  else view.setBorderRadius(10);
  view.setVisible(false);
  ctx.win.contentView.addChildView(view);
  const wc = view.webContents;
  panelOwner.set(wc.id, { ctx, name });
  // 新建的小窗一开始会把键盘焦点抢过去 (系统的做法): 不用打字的, 把焦点还回去
  const before = webContents.getFocusedWebContents();
  const born = Date.now();
  wc.on('focus', () => {
    let back = null;
    if (name === 'pwlist') back = ctx.pwFor?.tab.view.webContents; // 账号列表永远不拿焦点, 光标留在登录框里
    else if (name === 'fullnote') back = activeTab(ctx)?.view.webContents; // 全屏的提示: 点了焦点也还给网页, 不然 Esc 退不出
    else if (!p.focusOk && Date.now() - born < 2000) back = before;
    if (back && !back.isDestroyed()) back.focus();
  });
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('did-finish-load', () => {
    p.ready = true;
    if (p.last) wc.send('panel', { ...p.last, select: p.select });
    if (p.shown && p.select) wc.focus();
    p.select = false;
  });
  wc.on('before-input-event', (e, input) => tabKeys(ctx, e, input));
  reviveOnCrash(ctx.win, wc, () => { p.ready = false; }); // 重新加载好了 did-finish-load 再把内容发过去
  // 下载列表、书签的小框: 点到别处就收起来
  if (name === 'downloads') {
    wc.on('blur', () => {
      if (!p.shown) return;
      hidePanel(p);
      p.hiddenAt = Date.now();
    });
  }
  if (name === 'bookmark') wc.on('blur', () => closeBubble(ctx));
  if (name === 'menu') wc.on('blur', () => closeMenu(ctx, false)); // 点到工具栏、换了程序: 关掉, 焦点留在点到的地方
  if (name === 'site' || name === 'translate') {
    wc.on('blur', () => {
      if (!p.shown) return;
      hidePanel(p);
      p.hiddenAt = Date.now();
    });
  }
  wc.loadFile(path.join(UI, name + '.html'), ctx.private ? { query: { private: '1' } } : {});
  return p;
}

function tellPanel(p, data, select = false) {
  p.last = data;
  if (select) p.focusOk = true;
  if (!p.ready) {
    p.select = p.select || select;
    return;
  }
  p.view.webContents.send('panel', { ...data, select });
  if (select) p.view.webContents.focus();
}

function showPanel(ctx, p, box) {
  if (!p.shown) ctx.win.contentView.addChildView(p.view); // 放到最上面
  p.view.setBounds(box);
  p.view.setVisible(true);
  p.shown = true;
}
function hidePanel(p) {
  p.view.setVisible(false);
  p.shown = false;
}
function raisePanels(ctx) {
  for (const p of Object.values(ctx.panels)) if (p.shown) ctx.win.contentView.addChildView(p.view);
}

// ---- 在网页里找字 (Cmd+F): 正在看的网页右上角浮一个小框 ----
const FIND_W = 380;
const FIND_H = 48;

function updateFind(ctx, select = false) {
  const tab = activeTab(ctx);
  const fp = ctx.panels.findbar;
  if (!tab || !tab.find || tab.full) {
    if (fp?.shown) hidePanel(fp);
    return;
  }
  const p = fp || panelOf(ctx, 'findbar');
  const b = tab.view.getBounds();
  const width = Math.min(FIND_W, Math.max(0, b.width - 16));
  showPanel(ctx, p, { x: b.x + b.width - width - 16, y: b.y + 8, width, height: FIND_H });
  const { text, matches, ordinal } = tab.find;
  tellPanel(p, { tab: tab.id, text, matches, ordinal }, select);
}

function openFind(ctx) {
  const tab = activeTab(ctx);
  tab.find = tab.find || { text: '', matches: 0, ordinal: 0 };
  updateFind(ctx, true);
}

function findText(ctx, text) {
  const tab = activeTab(ctx);
  if (!tab.find) return;
  const wc = tab.view.webContents;
  tab.find.text = text;
  tab.find.fresh = false;
  if (text) {
    wc.findInPage(text, { findNext: true }); // Electron 的说法: findNext 为 true 是「新开一次查找」
  } else {
    wc.stopFindInPage('clearSelection');
    Object.assign(tab.find, { matches: 0, ordinal: 0 });
    updateFind(ctx);
  }
}

function findStep(ctx, forward) {
  const tab = activeTab(ctx);
  if (!tab.find || !tab.find.text) {
    openFind(ctx);
    return;
  }
  const fresh = tab.find.fresh;
  tab.find.fresh = false;
  tab.view.webContents.findInPage(tab.find.text, { forward, findNext: !!fresh });
}

function closeFind(ctx) {
  const tab = activeTab(ctx);
  if (!tab.find) return;
  tab.find = null;
  tab.view.webContents.stopFindInPage('keepSelection');
  updateFind(ctx);
  tab.view.webContents.focus();
}

// ---- 放大缩小 ----
function zoomTab(ctx, tab, dir) {
  const wc = tab?.view.webContents;
  // 自己的页面 (首页、打不开的提示页) 不缩放: 它们跟工具栏同一个来源, 会连工具栏一起变大
  if (!wc || wc.getURL().startsWith('file:')) return;
  wc.setZoomFactor(dir === 0 ? 1 : stepZoom(wc.getZoomFactor(), dir));
  send(ctx);
}

// ---- 下载列表 (工具栏右边的下载按钮点开) ----
const DL_W = 360;

function downloadsBox(ctx) {
  const [w] = ctx.win.getContentSize();
  const right = Math.min(w - 8, ctx.dlRight || w - 8);
  const p = ctx.panels.downloads;
  return { x: Math.max(8, right - DL_W), y: BAR - 4, width: DL_W, height: Math.max(56, Math.min(480, p?.height || 120)) };
}

const dlGroup = (ctx) => (ctx.private ? ctx.ses : null); // 无痕、Tor 窗口只看自己的下载

function toggleDownloads(ctx, right) {
  const p = panelOf(ctx, 'downloads');
  // 点按钮时列表正开着: 那一下先让列表收起来了 (blur), 别又马上打开
  if (p.shown || Date.now() - p.hiddenAt < 400) {
    hidePanel(p);
    return;
  }
  if (right) ctx.dlRight = right;
  showPanel(ctx, p, downloadsBox(ctx));
  tellPanel(p, { items: dl.items(dlGroup(ctx)) }, true);
}

// 下载有变化: 告诉每个窗口的下载按钮和下载列表 (变得太快时最多 0.2 秒一次)
let dlTimer = null;
function downloadsChanged() {
  if (dlTimer) return;
  dlTimer = setTimeout(() => {
    dlTimer = null;
    for (const ctx of windows.values()) {
      if (ctx.win.isDestroyed()) continue;
      ctx.win.webContents.send('downloads', dl.summary(dlGroup(ctx)));
      const p = ctx.panels.downloads;
      if (p) tellPanel(p, { items: dl.items(dlGroup(ctx)) });
    }
  }, 200);
}

ipcMain.on('panel', (e, action, arg) => {
  const o = panelOwner.get(e.sender.id);
  if (!o || o.ctx.win.isDestroyed()) return;
  const { ctx, name } = o;
  if (name === 'fullnote') {
    if (action === 'hide') hideFullNote(ctx);
  } else if (name === 'findbar') {
    if (action === 'text') findText(ctx, String(arg));
    else if (action === 'next') findStep(ctx, true);
    else if (action === 'prev') findStep(ctx, false);
    else if (action === 'close') closeFind(ctx);
  } else if (name === 'pwsave') {
    if (action === 'save' || action === 'no') answerPw(ctx, action === 'save', arg);
    else if (action === 'size') {
      const p = ctx.panels.pwsave;
      const b = p.view.getBounds();
      p.view.setBounds({ ...b, height: Math.max(100, Math.min(320, Number(arg) || b.height)) });
    }
  } else if (name === 'pwlist') {
    if (action === 'pick') pickPw(ctx, arg);
    else if (action === 'gen') pickGen(ctx);
    else if (action === 'duck') pickDuck(ctx, arg);
  } else if (name === 'menu') {
    if (action === 'pick') pickMenu(ctx, arg?.path, arg?.mods);
    else if (action === 'close') closeMenu(ctx);
    else if (action === 'zoom') {
      zoomTab(ctx, activeTab(ctx), Math.sign(Number(arg)) || 0);
      const p = ctx.panels.menu;
      const zoom = zoomOf(ctx);
      if (p.last) p.last.zoom = zoom;
      p.view.webContents.send('panel', { zoom });
    } else if (action === 'full') {
      closeMenu(ctx);
      ctx.win.setFullScreen(!ctx.win.isFullScreen());
    }
  } else if (name === 'perm') {
    if (action === 'allow' || action === 'block') answerPerm(ctx, action === 'allow');
  } else if (name === 'share') {
    if (action === 'pick') answerShare(ctx, arg);
    else if (action === 'cancel') answerShare(ctx, null);
  } else if (name === 'translate') {
    const tab = activeTab(ctx);
    if (action === 'go' && arg) startTr(ctx, tab, String(arg.from), String(arg.to));
    else if (action === 'stop') stopTr(ctx, tab);
    else if (action === 'close') hidePanel(ctx.panels.translate);
  } else if (name === 'site') {
    if (action === 'size') {
      const p = ctx.panels.site;
      const b = p.view.getBounds();
      p.view.setBounds({ ...b, height: Math.max(60, Math.min(480, Number(arg) || b.height)) });
    } else siteChange(ctx, action, arg);
  } else if (name === 'bookmark') {
    const p = ctx.panels.bookmark;
    if (action === 'title') p.title = String(arg);
    else if (action === 'folder') p.parent = arg == null ? null : Number(arg);
    else if (action === 'done') closeBubble(ctx);
    else if (action === 'remove') closeBubble(ctx, true);
  } else if (name === 'suggest') {
    const row = ctx.sug?.shown && ctx.sug.rows[Number(arg)];
    if (action === 'pick' && row) {
      hideSuggest(ctx);
      openUrl(ctx, row.url, 'here');
    }
  } else if (name === 'downloads') {
    const p = ctx.panels.downloads;
    if (action === 'size') {
      p.height = Number(arg) || 0;
      if (p.shown) p.view.setBounds(downloadsBox(ctx));
    } else if (action === 'open') {
      dl.open(Number(arg), dlGroup(ctx));
      hidePanel(p);
    } else if (action === 'show') {
      dl.show(Number(arg), dlGroup(ctx));
      hidePanel(p);
    } else if (action === 'cancel') {
      dl.cancel(Number(arg), dlGroup(ctx));
    } else if (action === 'close') {
      hidePanel(p);
      pageOf(ctx).focus();
    }
  }
});

// ---- 书签: 地址栏右边的星星, 工具栏下面的书签栏 ----
const BUB_W = 320;
const BUB_H = 188;

function bookmarksChanged() {
  for (const ctx of windows.values()) {
    if (ctx.win.isDestroyed()) continue;
    layout(ctx);
    send(ctx);
    for (const t of ctx.tabs) {
      if (isPage(t.view.webContents.getURL(), 'bookmarks.html')) t.view.webContents.send('page', 'changed');
      if (isPage(t.view.webContents.getURL(), 'settings.html')) t.view.webContents.send('page', 'changed');
    }
  }
  const item = Menu.getApplicationMenu()?.getMenuItemById('bmbar');
  if (item) item.checked = marks.bar;
}

// 点星星 (或 Cmd+D): 还没加就加上, 然后在星星下面弹个小框能改名字、能删
function starTab(ctx, rect) {
  const tab = activeTab(ctx);
  const wc = tab.view.webContents;
  const url = wc.getURL();
  if (!isWeb(url)) return;
  const p = panelOf(ctx, 'bookmark');
  if (p.shown || Date.now() - p.hiddenAt < 400) { // 小框开着时点星星: 收起来
    closeBubble(ctx);
    return;
  }
  let b = marks.find(url);
  const added = !b;
  if (!b) {
    b = marks.add(url, wc.getTitle() || url, tab.icon && !tab.icon.startsWith('data:') ? tab.icon : null);
    bookmarksChanged();
  }
  openBubble(ctx, b, rect, added);
}

function openBubble(ctx, b, rect, added) {
  const p = panelOf(ctx, 'bookmark');
  const [w] = ctx.win.getContentSize();
  const right = Number(rect?.right) || w - 8;
  const x = Math.max(8, Math.min(w - BUB_W - 8, Math.round(right - BUB_W + 8)));
  const y = Math.round(Number(rect?.bottom) || BAR - 4) + 4;
  p.bookmark = b.id;
  p.title = null;
  p.parent = undefined;
  showPanel(ctx, p, { x, y, width: BUB_W, height: BUB_H });
  // 能放进哪个文件夹 (文件夹自己和它里面的不算)
  const inside = (f) => marks.path(f.id).some((x) => x.id === b.id);
  const folders = [{ id: null, title: T.bookmarksBar, depth: 0 }, ...marks.folders().filter((f) => !inside(f)).map((f) => ({ ...f, depth: f.depth + 1 }))];
  tellPanel(p, { title: b.title, added, folder: !!b.folder, folders, parent: b.parent ?? null }, true);
}

function closeBubble(ctx, remove = false) {
  const p = ctx.panels.bookmark;
  if (!p?.shown) return;
  hidePanel(p);
  p.hiddenAt = Date.now();
  if (remove) marks.remove(p.bookmark);
  else marks.edit(p.bookmark, { ...(p.title != null ? { title: p.title } : {}), ...(p.parent !== undefined ? { parent: p.parent } : {}) });
  bookmarksChanged();
}

function openUrl(ctx, url, how) {
  if (!isWeb(url)) return;
  if (how === 'tab') addTab(ctx, url, { after: activeTab(ctx), background: true });
  else loadIn(ctx, activeTab(ctx), url);
}

// 删书签; 文件夹里有书签就先问一下
async function removeBookmark(ctx, id) {
  const b = marks.get(id);
  if (!b) return false;
  const n = b.folder ? marks.count(id) : 0;
  if (n > 0) {
    const { response } = await dialog.showMessageBox(ctx?.win && !ctx.win.isDestroyed() ? ctx.win : undefined, {
      type: 'question',
      message: T.removeFolderQ.replace('%s', b.title).replace('%d', n),
      buttons: [T.remove, T.cancel],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) return false;
  }
  marks.remove(id);
  bookmarksChanged();
  return true;
}

// 书签栏上右键一个书签或文件夹
function bookmarkMenu(ctx, id, rect) {
  const b = marks.get(id);
  if (!b) return;
  Menu.buildFromTemplate([
    ...(b.folder ? [] : [
      { label: T.open, click: () => openUrl(ctx, b.url, 'here') },
      { label: T.openNewTab, click: () => openUrl(ctx, b.url, 'tab') },
      { type: 'separator' },
    ]),
    { label: T.edit, click: () => openBubble(ctx, b, rect, false) },
    { label: T.remove, click: () => removeBookmark(ctx, id) },
  ]).popup({ window: ctx.win });
}

// 菜单里一行书签 (文件夹就是下一层菜单); 搬过来的书签带着小图标
const shortTitle = (t) => (t.length > 60 ? t.slice(0, 60) + '…' : t);
function bmMenuItem(ctx, b) {
  if (b.folder) return { label: shortTitle(b.title), submenu: folderItems(ctx, b.id) };
  let icon;
  if (b.icon?.startsWith('data:image/')) {
    const img = nativeImage.createFromDataURL(b.icon);
    if (!img.isEmpty()) icon = img.resize({ width: 16, height: 16 });
  }
  return { label: shortTitle(b.title), icon, click: (_i, _w, e) => openUrl(ctx, b.url, e?.metaKey || e?.ctrlKey ? 'tab' : 'here') };
}
function folderItems(ctx, parent) {
  const list = marks.children(parent);
  return list.length ? list.map((b) => bmMenuItem(ctx, b)) : [{ label: T.emptyFolder, enabled: false }];
}
const popupAt = (ctx, items, rect) =>
  Menu.buildFromTemplate(items).popup({ window: ctx.win, x: Math.round(rect?.left || 0), y: Math.round(rect?.bottom || topOf()) });

// 书签栏上点文件夹: 下面列出里面的
function folderMenu(ctx, id, rect) {
  if (marks.get(id)?.folder) popupAt(ctx, folderItems(ctx, id), rect);
}

// 书签栏放不下的, 点最右边的 » 列出来
function moreMenu(ctx, ids, rect) {
  const items = ids.map((id) => marks.get(id)).filter(Boolean).map((b) => bmMenuItem(ctx, b));
  if (items.length) popupAt(ctx, items, rect);
}

ipcMain.on('bm', (e, action, id, arg) => {
  const ctx = windows.get(e.sender.id);
  if (!ctx) return;
  if (action === 'star') starTab(ctx, arg);
  else if (action === 'open') openUrl(ctx, marks.get(Number(id))?.url, arg === 'tab' ? 'tab' : 'here');
  else if (action === 'menu') bookmarkMenu(ctx, Number(id), arg);
  else if (action === 'folder') folderMenu(ctx, Number(id), arg);
  else if (action === 'more') moreMenu(ctx, Array.isArray(id) ? id.map(Number) : [], arg);
  else if (action === 'move') {
    marks.move(Number(id), Number(arg), null);
    bookmarksChanged();
  }
});

// ---- 地址栏打字时下面列出来的提示 ----
// DuckDuckGo 给的搜索建议 (边打边问; 测试时不连它, 用假的)
let remoteSuggest = async (text, signal) => {
  const base = toUrl.engineOf(searchEngine()).suggest;
  if (!base) return []; // Perplexity 没有搜索建议
  const u = base + encodeURIComponent(text);
  const r = await net.fetch(u, { signal, credentials: 'omit' });
  return r.ok ? parseSuggest(await r.text()) : [];
};
if (SHOT && !process.env.BROWSER_SHOT_SEARCH) remoteSuggest = async (text) => (toUrl.engineOf(searchEngine()).suggest ? [text + ' 规则', text + ' 在线'] : []);

const SUG_ROW = 36;

// 第一行是回车会做的 (搜打的字, 或者打开打的网址), 下面是 DuckDuckGo 的搜索建议;
// 不列打开过的网页和书签 (用户不要这种「记着你以前看过什么」的提示)
function suggestRows(text, remote) {
  const first = toUrl(text, searchEngine());
  const rows = [toUrl.isSearch(first)
    ? { kind: 'search', text, url: first, fill: text }
    : { kind: 'url', text: first, url: first, fill: text }];
  for (const r of remote) {
    if (rows.length >= 10) break;
    if (r.trim().toLowerCase() === text.trim().toLowerCase()) continue;
    rows.push({ kind: 'search', text: r, url: toUrl(r, searchEngine()), fill: r });
  }
  return rows;
}

// 提示是给哪个框的: from 是 null 就是地址栏 (工具栏), 不然是新标签页中间搜索框所在的网页
function tellFills(ctx, fills) {
  const s = ctx.sug;
  if (s?.from) {
    if (!s.from.isDestroyed()) s.from.send('page', { suggest: fills });
  } else if (!ctx.win.isDestroyed()) {
    ctx.win.webContents.send('suggest', fills);
  }
}

function suggest(ctx, text, box, from = null) {
  const s = ctx.sug || (ctx.sug = { rows: [], remote: [], remoteFor: '', from: null });
  if (s.from !== from) {
    if (s.shown) tellFills(ctx, []); // 原来那个框的提示收掉
    s.from = from;
  }
  clearTimeout(s.timer);
  s.abort?.abort();
  s.text = String(text || '');
  if (box) s.box = box;
  if (!s.text.trim()) {
    hideSuggest(ctx);
    return;
  }
  // 新的建议回来以前, 先接着用上一次的里面还对得上的
  if (!s.text.toLowerCase().startsWith(s.remoteFor.toLowerCase())) s.remote = [];
  s.remote = s.remote.filter((r) => r.toLowerCase().startsWith(s.text.toLowerCase()));
  showSuggest(ctx);
  if (/^https?:\/\//i.test(s.text) || ctx.tor) return; // 打的是完整网址不用问; Tor 窗口里打的字不从 Tor 外面发给搜索引擎
  const text0 = s.text;
  s.timer = setTimeout(async () => {
    const ac = new AbortController();
    s.abort = ac;
    try {
      const list = await remoteSuggest(text0, ac.signal);
      if (s.text !== text0 || !s.shown) return;
      s.remote = list;
      s.remoteFor = text0;
      showSuggest(ctx);
    } catch {
      // 没网、太慢就算了
    }
  }, 120);
}

function showSuggest(ctx) {
  const s = ctx.sug;
  s.rows = suggestRows(s.text, s.remote);
  s.shown = true;
  tellFills(ctx, s.rows.map((r) => r.fill));
  const p = panelOf(ctx, 'suggest');
  const b = s.box || { left: 200, bottom: 76, width: 600 };
  showPanel(ctx, p, {
    x: Math.round(b.left), y: Math.round(b.bottom) + 4,
    width: Math.round(b.width), height: s.rows.length * SUG_ROW + 14,
  });
  tellPanel(p, { rows: s.rows.map(({ kind, text }) => ({ kind, text })), sel: 0, q: s.text });
}

function hideSuggest(ctx) {
  const s = ctx.sug;
  if (!s?.shown) return;
  s.shown = false;
  clearTimeout(s.timer);
  s.abort?.abort();
  const p = ctx.panels.suggest;
  if (p) hidePanel(p);
  tellFills(ctx, []);
}

ipcMain.on('suggest', (e, action, arg, box) => {
  const ctx = windows.get(e.sender.id);
  if (!ctx) return;
  if (action === 'text') suggest(ctx, arg, box, null);
  else if (action === 'sel' && ctx.sug?.shown) {
    const p = ctx.panels.suggest;
    if (p) tellPanel(p, { sel: Number(arg) });
  }
});

// ---- 新标签页: 常用网站、拦了多少 ----
function favsChanged() {
  for (const ctx of windows.values()) {
    for (const t of ctx.tabs) {
      const wc = t.view.webContents;
      if (!wc.isDestroyed() && isPage(wc.getURL(), 'home.html')) wc.send('page', { favs: favs.list() });
    }
  }
}

// 加常用网站时先找找有没有这个网站的图标: 开着的标签、历史记录里的 (平常窗口的)
function iconFor(url) {
  const h = hostOf(url);
  if (!h) return null;
  const ok = (u) => !!u && /^https?:/i.test(u);
  for (const ctx of windows.values()) {
    if (ctx.private) continue;
    for (const t of ctx.tabs) if (ok(t.icon) && hostOf(t.view.webContents.getURL()) === h) return t.icon;
  }
  const v = hist.list({ q: h, limit: 50 }).items.find((x) => ok(x.icon) && hostOf(x.url) === h);
  return v ? v.icon : null;
}

// 常用网站的网址: 要像网址 (像 github.com), 不像就不收
function favUrl(text) {
  const u = toUrl(String(text || ''));
  return u && isWeb(u) && !toUrl.isSearch(u) ? u : null;
}

// ---- 历史记录页、书签管理页 (自己的页面, 开在标签里) ----
function openPage(ctx, name) {
  const tab = ctx.tabs.find((t) => isPage(t.view.webContents.getURL(), name));
  if (tab) selectTab(ctx, tab.id);
  else addTab(ctx, pageUrl(name));
}

function ctxOfPage(wc) {
  for (const ctx of windows.values()) if (ctx.tabs.some((t) => t.view.webContents === wc)) return ctx;
  return null;
}

ipcMain.handle('page', async (e, action, arg) => {
  if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame) return undefined; // 只认最外层的网页
  // 只认标签 (网页开的小窗口里就算打开了自己的页面也不理); 危险网站的警告页例外 (小窗口里也会换成它, 「返回」「仍然访问」要能点)
  const url = e.senderFrame.url;
  if (!tabOfWc(e.sender) && !isPage(url, 'danger.html')) return undefined;
  if (isPage(url, 'tor.html')) { // Tor 窗口连接时的页面
    if (action === 'torState') return tor.state();
    if (action === 'torRetry' && tabOfWc(e.sender)?.ctx.tor) startTor();
    return undefined;
  }
  if (isPage(url, 'home.html')) {
    // 新标签页中间的搜索框: 跟地址栏一样的提示, 列在搜索框下面
    const where = tabOfWc(e.sender);
    if (!where) return undefined;
    const { ctx, tab } = where;
    if (action === 'suggest') {
      const r = arg?.box;
      const b = tab.view.getBounds();
      const box = r && { left: b.x + Number(r.left), bottom: b.y + Number(r.bottom), width: Number(r.width) };
      suggest(ctx, String(arg?.text || ''), box, e.sender);
    } else if (action === 'suggestSel' && ctx.sug?.shown && ctx.sug.from === e.sender) {
      const p = ctx.panels.suggest;
      if (p) tellPanel(p, { sel: Number(arg) });
    } else if (action === 'suggestHide' && ctx.sug?.from === e.sender) {
      hideSuggest(ctx);
    } else if (action === 'home') {
      return { favs: favs.list(), max: favs.MAX, blocked: ctx.private ? null : stats.week(), wengu: !ctx.private, engine: searchEngine() };
    } else if (action === 'blocked') {
      return ctx.private ? null : stats.week();
    } else if (action === 'wengu') {
      openWengu(ctx, tab);
    } else if (action === 'duckAi') {
      const text = String(arg || '').trim().slice(0, 10000);
      openDuckAi(ctx, tab, text ? duckQuery(text) : null);
    } else if (action === 'favAdd' || action === 'favEdit') {
      const url = favUrl(arg?.url);
      if (!url) return false;
      const ok = action === 'favAdd'
        ? !!favs.add(url, arg?.title, ctx.private ? null : iconFor(url))
        : favs.edit(Number(arg?.id), { url, title: String(arg?.title ?? '') });
      if (ok) favsChanged();
      return ok;
    } else if (action === 'favMove') {
      if (favs.move(Number(arg?.id), Number(arg?.to))) favsChanged();
    } else if (action === 'favMenu') {
      const id = Number(arg);
      Menu.buildFromTemplate([
        { label: T.edit, click: () => { if (!e.sender.isDestroyed()) e.sender.send('page', { editFav: id }); } },
        { label: T.remove, click: () => { if (favs.remove(id)) favsChanged(); } },
      ]).popup({ window: ctx.win });
    }
    return undefined;
  }
  if (isPage(url, 'history.html')) {
    if (action === 'list') return hist.list({ q: String(arg?.q || ''), before: Number(arg?.before) || Infinity });
    if (action === 'remove') return hist.remove(Number(arg));
    if (action === 'clear') {
      const win = ctxOfPage(e.sender)?.win;
      const r = await dialog.showMessageBox(win, {
        type: 'question', message: T.clearAsk, buttons: [T.clear, T.cancel], defaultId: 0, cancelId: 1,
      });
      if (r.response === 0) hist.clear();
      return r.response === 0;
    }
  }
  if (isPage(url, 'passwords.html')) {
    if (action === 'list') return pwds.list().map((x) => ({ ...x, host: new URL(x.origin).host }));
    if (action === 'remove') {
      const one = pwds.list().find((x) => x.id === Number(arg));
      if (!one) return false;
      const r = await dialog.showMessageBox(ctxOfPage(e.sender)?.win, {
        type: 'question', message: T.removePwAsk.replace('%s', new URL(one.origin).host), buttons: [T.remove, T.cancel], defaultId: 0, cancelId: 1,
      });
      if (r.response !== 0) return false;
      pwds.remove(one.id);
      return true;
    }
    if (action === 'reveal' || action === 'copy') {
      if (!(await unlock())) return null;
      let login = null;
      try {
        login = pwds.get(Number(arg));
      } catch {
        return null;
      }
      if (!login) return null;
      if (action === 'copy') {
        clipboard.writeText(login.password);
        return true;
      }
      return login.password;
    }
    return null;
  }
  if (isPage(url, 'danger.html')) {
    const wc = e.sender;
    const orig = new URL(url).searchParams.get('url');
    if (action === 'back') {
      if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      else wc.loadURL(HOME_URL).catch(() => {});
    } else if (action === 'go' && isWeb(orig) && danger.check(orig)) {
      danger.allow(orig); // 这次开着程序时这个网站不再拦
      wc.loadURL(orig).catch(() => {});
    }
    return null;
  }
  if (isPage(url, 'player.html')) {
    const where = tabOfWc(e.sender);
    if (action === 'info') return turtle.values();
    if (action === 'always') {
      turtle.set({ mode: arg ? 'always' : 'ask' });
      turtleChanged();
      return true;
    }
    if (action === 'settings') { if (where) openPage(where.ctx, 'settings.html'); return true; }
    if (action === 'youtube') { if (where) playerToYouTube(where.tab); return true; }
    return null;
  }
  if (isPage(url, 'settings.html')) {
    const where = tabOfWc(e.sender);
    if (action === 'get') {
      return {
        turtle: turtle.values().mode, bar: marks.bar, isDefault: isDefault(), mac, engine: searchEngine(), engines: Object.entries(toUrl.ENGINES).map(([key, e]) => ({ key, name: e.name })),
        bridges: { mode: createTor.BRIDGE_MODES.includes(bridgeStore.data.mode) ? bridgeStore.data.mode : 'off', custom: String(bridgeStore.data.custom || '') },
      };
    }
    if (action === 'bridges') {
      const mode = createTor.BRIDGE_MODES.includes(arg?.mode) ? arg.mode : 'off';
      const custom = String(arg?.custom || '').slice(0, 20000);
      if (mode === bridgeStore.data.mode && custom === (bridgeStore.data.custom || '')) return true;
      bridgeStore.data = { mode, custom };
      bridgeStore.save();
      tor.stop(); // 换了网桥, tor 照新的重新连 (正连着一半的那次作废)
      if ([...windows.values()].some((c) => c.tor)) startTor();
      return true;
    }
    if (action === 'engine') {
      if (!toUrl.ENGINES[arg]) return false;
      engineStore.data.engine = arg;
      engineStore.save();
      for (const ctx of windows.values()) if (ctx.sug?.shown) hideSuggest(ctx); // 提示是原来那个引擎给的, 收起
      for (const wc of webContents.getAllWebContents()) { // 开着的新标签页: 搜索框跟着换 (问 AI 那个按钮也换)
        if (!wc.isDestroyed() && isPage(wc.getURL(), 'home.html')) wc.send('page', { engine: arg });
      }
      return true;
    }
    if (action === 'turtle') {
      turtle.set({ mode: arg, ...(arg === 'ask' ? { interacted: false } : {}) }); // 改回每次问: YouTube 上又会问了
      turtleChanged();
      return true;
    }
    if (action === 'bar') {
      marks.bar = !!arg;
      bookmarksChanged();
      return true;
    }
    if (action === 'setDefault') { // 测试时绝不改 (会真的改掉电脑的默认浏览器)
      if (!SHOT) setDefault();
      return isDefault();
    }
    if (action === 'passwords' || action === 'import') {
      if (where) openPage(where.ctx, action === 'import' ? 'import.html' : 'passwords.html');
      return true;
    }
    if (action === 'fire') return fire(where?.ctx);
    return null;
  }
  if (isPage(url, 'import.html')) {
    if (action === 'info') return { profiles: chrome.profiles(chromeOpts.dir), passwords: mac };
    if (action === 'run') return importChrome(arg);
    return null;
  }
  if (isPage(url, 'bookmarks.html')) {
    const fid = (v) => (v == null ? null : Number(v));
    if (action === 'list') return marks.list();
    if (action === 'remove') return removeBookmark(ctxOfPage(e.sender), Number(arg));
    let out = true;
    if (action === 'edit') marks.edit(Number(arg?.id), { title: arg?.title, url: arg?.url });
    else if (action === 'move') marks.move(Number(arg?.id), arg?.to == null ? Infinity : Number(arg.to), fid(arg?.parent));
    else if (action === 'newFolder') out = marks.addFolder(T.newFolder, fid(arg)).id;
    else return null;
    bookmarksChanged();
    return out;
  }
  return null;
});

// ---- 乌龟播放器 (照 DuckDuckGo 的 Duck Player 做): YouTube 视频换成自己的一页放 (ui/player.html) ----
let turtleIconUrl = null; // 乌龟播放器的标签上显示小乌龟
const turtleIcon = () => (turtleIconUrl ||= 'data:image/svg+xml;base64,' + require('node:fs').readFileSync(path.join(UI, 'turtle.svg')).toString('base64'));
const playerUrl = (v) => `${pageUrl('player.html')}?v=${v.id}${v.t > 0 ? `&t=${v.t}` : ''}`;
const EMBED = /^https:\/\/www\.youtube-nocookie\.com\/embed\//;
const embedFrame = (wc) => wc.mainFrame.frames.find((f) => EMBED.test(f.url));

// 选了「总是」: 打开 YouTube 视频换成播放器的网址; 在播放器里点了「在 YouTube 上看」的那个视频放过
function playerFor(tab, url) {
  if (!turtle || turtle.values().mode !== 'always') return null;
  const v = ytVideo(url);
  if (!v || tab?.ytAllow === v.id) return null;
  return playerUrl(v);
}

// 在视频里读: 名字、放不了的原因 (照 DuckDuckGo 认的那几种; 别的就让 YouTube 自己写)
const PROBE = `(() => {
  const title = (document.title || '').replace(/ - YouTube$/, '');
  const box = document.querySelector('.ytp-error, yt-player-interstitial-renderer');
  if (!box || !box.getClientRects().length) return { title };
  if (document.querySelector('[href*="//support.google.com/youtube/answer/3037019"]')) return { title, err: 'bot' };
  let ps = null;
  try { ps = JSON.parse(ytcfg.get('PLAYER_VARS').embedded_player_response).playabilityStatus; } catch {}
  const s = JSON.stringify(ps || {});
  if (/AgeGate|AGE_(VERIFICATION|CHECK)/.test(s)) return { title, err: 'age' };
  if (ps && ps.status === 'LOGIN_REQUIRED') return { title, err: 'bot' };
  if (ps && ps.status === 'UNPLAYABLE') return { title, err: 'noEmbed' };
  return { title };
})()`;
const playerWatch = new WeakMap();
function watchPlayer(wc) {
  clearInterval(playerWatch.get(wc));
  let n = 0;
  let shown = '';
  const timer = setInterval(async () => {
    const f = !wc.isDestroyed() && isPage(wc.getURL(), 'player.html') && embedFrame(wc);
    if (!f || ++n > 30) return clearInterval(timer);
    const r = await f.executeJavaScript(PROBE).catch(() => null);
    if (wc.isDestroyed() || !r) return;
    if (r.title && r.title !== 'YouTube' && r.title !== shown) {
      shown = r.title;
      wc.send('page', { title: r.title });
    }
    if (r.err) {
      clearInterval(timer);
      wc.send('page', { error: r.err });
    }
  }, 1000);
  playerWatch.set(wc, timer);
}

// 播放器里点「在 YouTube 上看」: 从现在放到的地方接着看, 这一次不再换回播放器
async function playerToYouTube(tab) {
  const wc = tab.view.webContents;
  const q = new URL(wc.getURL()).searchParams;
  const v = ytVideo(`https://www.youtube.com/watch?v=${q.get('v')}&t=${q.get('t') || 0}`);
  if (!v) return;
  const f = embedFrame(wc);
  const now = f ? await f.executeJavaScript('(() => { const v = document.querySelector("video"); return v && !v.ended ? Math.floor(v.currentTime) : 0; })()').catch(() => 0) : 0;
  if (now > 0) v.t = now;
  tab.ytAllow = v.id;
  if (!wc.isDestroyed()) wc.loadURL(watchUrl(v)).catch(() => {});
}

// 改了选择: 开着的设置页跟着变
function turtleChanged() {
  for (const ctx of windows.values()) {
    for (const t of ctx.tabs) if (isPage(t.view.webContents.getURL(), 'settings.html')) t.view.webContents.send('page', 'changed');
  }
}

// YouTube 网页里的小脚本 (turtle-preload.js) 问: 现在选的什么、这个视频是不是刚从播放器出来的、要显示的字
// (刚打开的网页, 主程序这边记的网址可能还是上一页的, 所以网址由小脚本一起带来; 只认最外层)
const topFrame = (e) => !!e.senderFrame && !e.senderFrame.parent;
// ---- Duck.ai: 装成 DuckDuckGo 浏览器 (duck.ai 网页里的 duckai-preload.js 问) ----
// tab.duckPrompt = { prompt: 交给 duck.ai 的东西 (照 DuckDuckGo 浏览器的格式), at } 打开 duck.ai 前放好, 它来拿一次就没了
const DUCK_PROMPT_MS = 60000;
const duckAsked = []; // 测试时记下 duck.ai 问过什么
function openDuckAi(ctx, tab, prompt, { newTab = false } = {}) {
  const t = newTab ? addTab(ctx, DUCK_AI, { after: tab, background: false }) : tab;
  t.duckPrompt = prompt ? { prompt, at: Date.now() } : null;
  if (!newTab) loadIn(ctx, t, DUCK_AI);
  return t;
}
const duckPlatform = mac ? 'macOS' : 'windows';
const duckQuery = (text) => ({ platform: duckPlatform, tool: 'query', query: { prompt: text, autoSubmit: true } });
const duckSummary = (text, url, title) => ({ platform: duckPlatform, tool: 'summary', summary: { text, sourceURL: url || null, sourceTitle: title || null } });
ipcMain.handle('zhixin-duckai', (e, method) => {
  let host = '';
  try { host = new URL(e.senderFrame?.url || '').hostname; } catch {}
  if (host !== 'duck.ai' || e.senderFrame !== e.sender.mainFrame) return null;
  if (SHOT) duckAsked.push(method);
  const where = tabOfWc(e.sender);
  const tab = where?.tab;
  const pending = tab?.duckPrompt && Date.now() - tab.duckPrompt.at < DUCK_PROMPT_MS ? tab.duckPrompt : null;
  if (method === 'getAIChatNativeConfigValues') {
    // 只说知新会的: 有要问的问题时才说「能交问题」(没问题时 duck.ai 就不来要)
    return {
      platform: duckPlatform,
      appVersion: app.getVersion(),
      isAIChatHandoffEnabled: false,
      supportsClosingAIChat: false,
      supportsOpeningSettings: false,
      supportsNativePrompt: !!pending,
      supportsNativeChatInput: false,
      supportsURLChatIDRestoration: false,
      supportsFullChatRestoration: false,
      supportsPageContext: false,
      supportsAIChatFullMode: false,
      supportsAIChatContextualMode: false,
      supportsAIChatSync: false,
      supportsSubscription: false,
    };
  }
  if (method === 'getAIChatNativePrompt') {
    if (!pending) return null;
    tab.duckPrompt = null;
    return pending.prompt;
  }
  return null; // 别的 (打开设置、关掉、同步……) 知新都不做
});

ipcMain.on('zhixin-turtle', (e, id, href) => {
  let r = null;
  try {
    if (turtle && topFrame(e) && (isYouTube(e.senderFrame.url) || isYouTube(String(href)))) {
      const tab = tabOfWc(e.sender)?.tab;
      r = {
        ...turtle.values(),
        allow: !!tab && !!id && tab.ytAllow === id,
        T: { name: T.turtle, ask: T.turtleAsk, on: T.turtleOn, no: T.noThanks, remember: T.rememberChoice, open: T.turtleOpenHere },
      };
    }
  } catch { /* 出错就当没有 */ }
  e.returnValue = r;
});
// YouTube 网页里点了: open 用播放器打开 (remember = 以后都这样); no 不用了 (remember = 以后不问)
ipcMain.handle('zhixin-turtle-do', (e, arg) => {
  if (!turtle || !topFrame(e) || !(isYouTube(e.senderFrame.url) || isYouTube(String(arg?.href)))) return false;
  const owner = tabOfWc(e.sender);
  if (!owner) return false;
  if (arg?.act === 'open') {
    const v = ytVideo(`https://www.youtube.com/watch?v=${arg.id}&t=${arg.t | 0}`);
    if (arg.remember) turtle.set({ mode: 'always' });
    turtleChanged();
    if (!v) return false;
    // 从视频列表点的: 开在右边的新标签、马上切过去, YouTube 这一页不动 (不然退回来要重新加载); 视频页上点的: 这一页换成播放器
    if (arg.newTab) addTab(owner.ctx, playerUrl(v), { after: owner.tab });
    else e.sender.loadURL(playerUrl(v)).catch(() => {});
    return true;
  }
  if (arg?.act === 'no') {
    if (arg.remember) turtle.set({ interacted: true });
    turtleChanged();
    return true;
  }
  return false;
});

// ---- 危险网站: 打开名单上的网站时换成红色警告页 (名单见 danger.js) ----
const danger = createDanger();
function dangerGuard(d) {
  const kind = danger.check(d.url);
  if (!kind) return false;
  const wc = d.webContents;
  // 网页里嵌的小框直接挡掉; 整个网页换成警告页
  if (d.resourceType === 'mainFrame' && wc && !wc.isDestroyed()) {
    setImmediate(() => {
      if (!wc.isDestroyed()) wc.loadFile(path.join(UI, 'danger.html'), { query: { url: d.url, kind } }).catch(() => {});
    });
  }
  return true;
}

// ---- 从 Chrome 搬书签和密码 (书签菜单「从 Chrome 导入…」) ----
// 测试时不碰真的 Chrome 和钥匙串: dev-shot 换成假的资料夹和钥匙
const chromeOpts = {
  dir: SHOT ? path.join(require('os').tmpdir(), 'zhixin-no-chrome') : chrome.chromeDir(),
  getSecret: SHOT ? () => Promise.reject(new Error('test')) : chrome.macSecret,
};
let importing = false;
async function importChrome(arg) {
  if (importing) return null;
  const list = chrome.profiles(chromeOpts.dir);
  const p = list.find((x) => x.dir === arg?.profile) || list[0];
  if (!p) return { error: 'none' };
  importing = true;
  try {
    const dir = path.join(chromeOpts.dir, p.dir);
    const out = {};
    if (arg?.bookmarks) {
      const { tree } = chrome.readBookmarks(dir, { other: T.otherBookmarks, mobile: T.mobileBookmarks });
      out.bookmarks = marks.merge(tree);
      bookmarksChanged();
    }
    if (arg?.passwords && mac) {
      const r = await chrome.readPasswords(dir, chromeOpts.getSecret);
      if (r.error) out.error = r.error;
      else {
        // 知新里已经存过的账号不动
        out.passwords = 0;
        for (const l of r.logins) {
          if (pwds.status(l.origin, l.username, l.password) !== 'new') continue;
          pwds.save(l.origin, l.username, l.password);
          out.passwords++;
        }
      }
    }
    return out;
  } finally {
    importing = false;
  }
}

// ---- 下次打开接着上次的标签 ----
const MAX_ENTRIES = 50;

// 自己的页面换了地方 (程序挪了位置) 也能找回来; 打不开的提示页换回原来的网址, 找回来时再试一次
function fixEntry(e) {
  if (!e.url.startsWith('file:')) return e;
  const name = OWN_PAGES.find((n) => e.url.split(/[?#]/)[0].endsWith('/ui/' + n));
  if (!name) return e;
  if (name === 'error.html' || name === 'danger.html') { // 危险网站的警告页: 找回来时再查一次
    const orig = new URL(e.url).searchParams.get('url');
    return isWeb(orig) ? { url: orig, title: e.title } : { url: HOME_URL, title: '' };
  }
  const rest = e.url.slice(e.url.split(/[?#]/)[0].length);
  return { ...e, url: pageUrl(name) + rest };
}
function fixSnap(snap) {
  const entries = snap.entries.filter((e) => e && typeof e.url === 'string').map(fixEntry);
  if (!entries.length) return { entries: [{ url: HOME_URL, title: '' }], index: 0 };
  return { entries, index: Math.max(0, Math.min(entries.length - 1, snap.index | 0)) };
}

function sessionTab(tab) {
  const h = tab.view.webContents.navigationHistory;
  let entries = h.getAllEntries();
  let index = h.getActiveIndex();
  if (!entries.length) return null;
  if (entries.length > MAX_ENTRIES) {
    const start = Math.max(0, Math.min(index - MAX_ENTRIES / 2, entries.length - MAX_ENTRIES));
    entries = entries.slice(start, start + MAX_ENTRIES);
    index -= start;
  }
  return { entries: entries.map(({ url, title, pageState }) => ({ url, title, pageState })), index, ...(tab.pinned ? { pinned: true } : {}) };
}

function sessionData() {
  const wins = [...windows.values()].filter((c) => !c.win.isDestroyed() && c.tabs.length && !c.private);
  return {
    windows: wins.map((c) => ({
      bounds: c.win.getNormalBounds(),
      max: c.win.isMaximized(),
      tabs: c.tabs.map(sessionTab),
      active: Math.max(0, c.tabs.indexOf(activeTab(c))),
      pairs: c.tabs
        .filter((t) => t.pair && c.tabs.indexOf(t) < c.tabs.indexOf(partnerOf(c, t)))
        .map((t) => [c.tabs.indexOf(t), c.tabs.indexOf(partnerOf(c, t)), t.ratio]),
    })),
  };
}

let sessionTimer = null;
function saveSessionSoon() {
  if (quitting || !sessionStore || sessionTimer) return;
  sessionTimer = setTimeout(saveSessionNow, 1000);
}
function saveSessionNow() {
  clearTimeout(sessionTimer);
  sessionTimer = null;
  if (quitting || !sessionStore) return;
  sessionStore.data = sessionData();
  sessionStore.save();
  sessionStore.flush();
}

// 窗口放回原来的地方 (屏幕换了、原来的地方看不见了就不放)
function onScreen(b) {
  if (!b || !(b.width > 0)) return null;
  const ok = screen.getAllDisplays().some(({ workArea: a }) =>
    b.x < a.x + a.width - 50 && b.x + b.width > a.x + 50 && b.y >= a.y - 10 && b.y < a.y + a.height - 50);
  return ok ? b : { width: b.width, height: b.height };
}

function restoreSession(data) {
  const list = (data?.windows || []).filter((w) => Array.isArray(w.tabs) && w.tabs.length);
  return list.map((w) => createWindow({ restore: { ...w, bounds: onScreen(w.bounds) } }));
}

// ---- 网站要权限 (摄像头、麦克风、位置、通知、读剪贴板、打开别的程序): 先问你, 按网站记下来 ----
const ALWAYS = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock']);
const permsOf = new WeakMap(); // session -> 它的权限记录 (无痕窗口的只在内存里)
const PERM_W = 340;

function tabOfWc(wc) {
  for (const ctx of windows.values()) {
    const tab = ctx.tabs.find((t) => t.view.webContents === wc);
    if (tab) return { ctx, tab };
  }
  return null;
}

// 允许以后, 苹果电脑上摄像头、麦克风还要系统同意 (第一次会弹系统的框)
async function grant(kinds, cb) {
  if (mac && !SHOT) {
    for (const k of kinds) {
      const type = { camera: 'camera', microphone: 'microphone' }[k];
      if (type && systemPreferences.getMediaAccessStatus(type) !== 'granted') {
        const ok = await systemPreferences.askForMediaAccess(type).catch(() => false);
        if (!ok) return cb(false);
      }
    }
  }
  cb(true);
}

// ---- http:// 的网页先试 https:// (https-upgrade.js); https 打不开或网站自己跳回 http 就退回 http ----
const httpsUp = createUpgrader();
const upgradedNav = new WeakMap(); // 网页 -> 刚换成 https 的那次 { https, http }
adblock.setUpgrade((url, d) => {
  const up = httpsUp.upgrade(url);
  if (up && d.webContents) upgradedNav.set(d.webContents, { https: up, http: url });
  return up;
});
function httpFallback(wc, url) {
  const up = upgradedNav.get(wc);
  if (!up) return false;
  let host;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname !== new URL(up.https).hostname) return false;
    host = u.hostname;
  } catch {
    return false;
  }
  upgradedNav.delete(wc);
  httpsUp.fellBack(host);
  wc.loadURL(up.http).catch(() => {});
  return true;
}

// ---- 网站有 .onion 版 (像 Tor 浏览器、Brave): 网站在 https 网页上用 Onion-Location 响应头或 <meta http-equiv> 说出 .onion 地址,
// 地址栏里出一个「.onion 版」按钮; 平常窗口点了在 Tor 窗口里开, Tor 窗口里点了就在这个标签换过去。不自己跳过去 ----
function onionOf(pageUrl, value) {
  try {
    const page = new URL(pageUrl);
    if (page.protocol !== 'https:' || page.hostname.endsWith('.onion')) return null;
    const u = new URL(String(value).trim());
    if (!/^https?:$/.test(u.protocol) || !/\.onion$/i.test(u.hostname) || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}
const onionHint = new Map(); // webContents 编号 → { url, onion } (响应头先到, did-navigate 时放进标签)
function onionHeaders(d) {
  if (!d.webContentsId) return;
  const h = Object.entries(d.responseHeaders || {}).find(([k]) => k.toLowerCase() === 'onion-location');
  const onion = h ? onionOf(d.url, [].concat(h[1])[0]) : null;
  if (onion) onionHint.set(d.webContentsId, { url: d.url, onion });
  else onionHint.delete(d.webContentsId);
}
adblock.setHeaderWatch(onionHeaders);
ipcMain.on('zhixin-onion', (e, value) => {
  const where = tabOfWc(e.sender);
  if (!where || e.senderFrame !== e.sender.mainFrame) return;
  const onion = onionOf(e.senderFrame.url, value);
  if (!onion || where.tab.onion === onion) return;
  where.tab.onion = onion;
  send(where.ctx);
});
function openOnion(ctx) {
  const tab = activeTab(ctx);
  const url = tab?.onion;
  if (!url) return;
  if (ctx.tor) loadIn(ctx, tab, url);
  else openTor(url);
}

function setupSession(ses, p, count = false) {
  permsOf.set(ses, p);
  // 网站自己从 https 跳回同一个网站的 http: 这个网站用 http (不然换过去又跳回来, 一直转)
  ses.webRequest.onBeforeRedirect({ urls: ['https://*/*'] }, (d) => {
    if (d.resourceType !== 'mainFrame') return;
    try {
      const a = new URL(d.url);
      const b = new URL(d.redirectURL);
      if (b.protocol === 'http:' && a.hostname === b.hostname) httpsUp.fellBack(a.hostname);
    } catch {}
  });
  adblock.attach(ses, { onBlocked: count ? () => stats?.add() : undefined }); // 只数平常窗口拦下的
  consent.attach(ses);
  gpc.attach(ses);
  gpc.setPlayerCheck((d) => !!d.webContents && !d.webContents.isDestroyed() && isPage(d.webContents.getURL(), 'player.html'));
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'translate-preload.js') }); // 网页翻译
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'turtle-preload.js') }); // YouTube 上问要不要用乌龟播放器
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'duckai-preload.js') }); // duck.ai 上装成 DuckDuckGo 浏览器
  ses.registerPreloadScript({ type: 'frame', filePath: path.join(__dirname, 'fp-preload.js') }); // 防指纹 (掺杂音)
  ses.registerPreloadScript({ type: 'service-worker', filePath: path.join(__dirname, 'fp-sw-preload.js') }); // service worker 里也掺
  fpServiceWorkers(ses);
  ses.setDisplayMediaRequestHandler((req, cb) => askShare(ses, req, cb), { useSystemPicker: mac && !SHOT }); // 共享屏幕 (测试时不弹系统的选择窗口)
  dl.track(ses, downloadsChanged, { priv: ses !== session.defaultSession, gate: dlGate }); // 无痕、Tor 窗口的下载只列在那种窗口里
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    if (ALWAYS.has(permission)) return cb(true);
    const origin = originOf(details.requestingUrl || wc.getURL());
    const where = tabOfWc(wc);
    if (!origin || !where) return cb(false);
    if (permission === 'display-capture') return cb(true); // 共享屏幕: 挑共享什么的那一下就算同意 (像 Chrome), 不另外问
    if (permission === 'openExternal') {
      const url = details.externalURL || '';
      const appName = url && app.getApplicationNameForProtocol(url);
      if (!appName) return cb(false);
      return ask(where, { origin, external: appName.replace(/\.app$/, ''), cb });
    }
    const kinds = kindsOf(permission, details);
    if (!kinds) return cb(false);
    const vals = kinds.map((k) => p.get(origin, k));
    if (vals.includes('block')) return cb(false);
    if (vals.every((v) => v === 'allow')) return grant(kinds, cb);
    ask(where, { origin, kinds, cb, p });
  });
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    if (ALWAYS.has(permission)) return true;
    if (permission === 'display-capture') return !!originOf(requestingOrigin || '');
    const kinds = kindsOf(permission, details);
    const origin = originOf(requestingOrigin || '');
    return !!kinds && !!origin && kinds.every((k) => p.get(origin, k) === 'allow');
  });
}

// ---- 网页一下子自动下载好几个文件: 像 Chrome, 第一个照下; 网页没被点过、没按过键又要下载就先问 (按网站记住) ----
const dlLeft = new WeakMap(); // 网页 -> 还能不问就下几个 (没记 = 1)
const GESTURE = new Set(['mouseDown', 'rawKeyDown', 'keyDown', 'touchStart']);
const lastGesture = new WeakMap(); // 网页 -> 最后一次点、按键是什么时候 (弹出窗口要看)
function watchGesture(wc) {
  wc.on('input-event', (_e, ev) => {
    if (!GESTURE.has(ev.type)) return;
    dlLeft.delete(wc);
    lastGesture.set(wc, Date.now());
  });
  // 自己从地址栏、书签打开的网页重新算; 网页自己跳的不算 (不然下一个、跳一下、再下一个)
  wc.on('did-start-navigation', (e) => {
    if (!e.isMainFrame || e.isSameDocument) return;
    const mine = cleanLoads.get(wc) === e.url; // 网页自己跳的, 只是被换成了干净的网址重新打开 (cleanNav): 照样不算
    if (mine) cleanLoads.delete(wc);
    if (!e.initiator && !mine) dlLeft.delete(wc);
  });
}

// ---- 网址里的跟踪尾巴: 平常在请求发出去前去掉 (adblock.js); 网站自己的 service worker 接手打开网页时, 请求不经过那里 (Brave 1.101 修的同一个毛病),
// 所以网页要跳过去、要转到别的网址时, 先拦下来换成干净的网址重新打开。用 POST 提交的表单不动 (改成普通打开, 填的东西就丢了; Brave 也只管普通打开) ----
const postNav = new WeakMap(); // 网页 -> 刚用 POST 提交的表单要去哪 (page-preload.js 提交时先说一声)
const cleanLoads = new WeakMap(); // 网页 -> 换成干净网址重新打开的那个网址
ipcMain.on('zhixin-post', (e, url) => {
  if (e.senderFrame === e.sender.mainFrame) postNav.set(e.sender, { url: String(url), at: Date.now() });
  e.returnValue = 0;
});
function cleanNav(wc, e, redirect = false) {
  if (!e.isMainFrame) return;
  const clean = tidyNav(e.url);
  if (clean === e.url) return;
  const p = postNav.get(wc);
  if (p && Date.now() - p.at < 3000 && (redirect || p.url === e.url)) return;
  e.preventDefault();
  cleanLoads.set(wc, clean);
  wc.loadURL(clean).catch(() => {});
}
function dlGate(_item, wc) {
  if (!wc || wc.isDestroyed() || !isWeb(wc.getURL())) return 'allow';
  const left = dlLeft.has(wc) ? dlLeft.get(wc) : 1;
  if (left > 0) {
    dlLeft.set(wc, left - 1);
    return 'allow';
  }
  const origin = originOf(wc.getURL());
  const p = permsOf.get(wc.session);
  const v = origin && p ? p.get(origin, 'downloads') : 'block';
  if (v === 'allow' || v === 'block') return v;
  const where = tabOfWc(wc); // 网页开的小窗口里的不问, 不下
  if (!where) return 'block';
  const same = where.tab.permQ?.find((r) => r.dl && r.origin === origin); // 已经在问了: 一起等这一个回答
  if (same) return same.dl;
  let req;
  const answer = new Promise((resolve) => { req = { origin, kinds: ['downloads'], cb: resolve, p }; });
  req.dl = answer;
  ask(where, req);
  return answer;
}

function ask({ ctx, tab }, req) {
  (tab.permQ || (tab.permQ = [])).push(req);
  if (tab === activeTab(ctx)) {
    updatePerm(ctx);
    updatePwSave(ctx);
  }
}

function refusePending(tab) {
  const q = tab.permQ || [];
  tab.permQ = [];
  for (const r of q) r.cb(false);
  for (const c of windows.values()) if (c.share?.tab === tab) answerShare(c, null); // 要共享屏幕的网页换了、关了: 算取消
}

// ---- 网站要共享屏幕 (getDisplayMedia, 像谷歌 Meet 的「共享屏幕」): 苹果电脑 (macOS 15 起) 用系统自带的选择窗口, 不进这里;
// 系统给不了时 (还有 Windows) 用知新自己的小框挑: 同一种窗口里的标签页、窗口、整个屏幕。挑的那一下就算同意 ----
const SHARE_W = 660;
const SHARE_H = 480;
let shareSources = (opts) => require('electron').desktopCapturer.getSources(opts); // 测试时换掉 (真的苹果会问「录屏」权限)
const thumb = (img) => (img && !img.isEmpty() ? img.resize({ width: 320 }).toDataURL() : null);
async function askShare(ses, req, cb) {
  let done = false;
  const answer = (streams) => {
    if (done) return;
    done = true;
    try {
      cb(streams);
    } catch (e) {
      if (SHOT) console.log('共享屏幕回答出错', e.message); // 网页已经没了
    }
  };
  let wc = null;
  try {
    wc = req.frame ? webContents.fromFrame(req.frame) : null;
  } catch {}
  const where = wc && tabOfWc(wc);
  if (!where || !req.videoRequested) return answer(null);
  const { ctx, tab } = where;
  if (ctx.share) answerShare(ctx, null); // 上一个还没挑的: 算取消
  const share = { answer, tab, req, items: new Map() };
  ctx.share = share;
  const groups = { tab: [], window: [], screen: [] };
  // 标签页: 跟它同一种窗口 (平常 / 无痕 / Tor) 的, 正在看的窗口排前面
  const wins = [ctx, ...[...windows.values()].filter((c) => c !== ctx && c.ses === ses)];
  const tabs = wins.flatMap((c) => c.tabs).filter((t) => !t.wengu && !t.asleep && !t.view.webContents.isDestroyed() && isWeb(t.view.webContents.getURL())).slice(0, 40);
  const shots = await Promise.all(tabs.map((t) => Promise.race([
    t.view.webContents.capturePage(undefined, { stayHidden: true }).then(thumb, () => null),
    new Promise((r) => setTimeout(() => r(null), 1500)),
  ])));
  tabs.forEach((t, i) => {
    const id = 'tab:' + t.id;
    share.items.set(id, { tab: t });
    groups.tab.push({ id, name: tabTitle(t), thumb: shots[i], icon: /^data:image\//.test(t.icon || '') ? t.icon : null });
  });
  // 窗口、整个屏幕 (苹果电脑上要先在系统设置里允许录屏, 没允许就是空的)
  let srcs = [];
  try {
    srcs = await shareSources({ types: ['window', 'screen'], thumbnailSize: { width: 320, height: 200 } });
  } catch {}
  for (const s of srcs || []) {
    const screen = String(s.id).startsWith('screen:');
    share.items.set(s.id, { id: s.id, name: s.name, screen });
    groups[screen ? 'screen' : 'window'].push({ id: s.id, name: screen ? '' : s.name, thumb: thumb(s.thumbnail) });
  }
  if (groups.screen.length === 1) groups.screen[0].name = T.shareWholeScreen;
  else groups.screen.forEach((x, i) => { x.name = T.shareScreenN.replace('%n', i + 1); });
  if (ctx.share !== share || done || ctx.win.isDestroyed()) return answer(null); // 等的时候取消了
  const p = ctx.panels.share || panelOf(ctx, 'share');
  const b = tab.view.getBounds();
  const width = Math.min(SHARE_W, Math.max(320, b.width - 24));
  const height = Math.min(SHARE_H, Math.max(260, b.height - 16));
  if (activeTab(ctx) !== tab) selectTab(ctx, tab.id);
  showPanel(ctx, p, { x: Math.round(b.x + (b.width - width) / 2), y: b.y + 8, width, height });
  let host = '';
  try {
    host = new URL(req.securityOrigin || wc.getURL()).host;
  } catch {}
  tellPanel(p, { host, groups }, true);
}
function answerShare(ctx, id) {
  const s = ctx.share;
  if (!s) return;
  ctx.share = null;
  if (ctx.panels.share?.shown) hidePanel(ctx.panels.share);
  const item = id ? s.items.get(String(id)) : null;
  if (!item) return s.answer(null);
  if (item.tab) {
    const w = item.tab.view.webContents;
    if (w.isDestroyed()) return s.answer(null);
    // 像 Chrome: 换到要共享的那个标签 (在后面的标签不画画面, 网页那边一直等不到)
    const owner = [...windows.values()].find((c) => c.tabs.includes(item.tab));
    if (owner && activeTab(owner) !== item.tab && partnerOf(owner, activeTab(owner)) !== item.tab) selectTab(owner, item.tab.id);
    if (owner && owner !== ctx && !SHOT) owner.win.focus();
    return s.answer({ video: w.mainFrame, ...(s.req.audioRequested ? { audio: w.mainFrame } : {}) }); // 标签页的声音一起
  }
  s.answer({ video: { id: item.id, name: item.name }, ...(s.req.audioRequested && item.screen && process.platform === 'win32' ? { audio: 'loopback' } : {}) }); // 整个屏幕的声音只有 Windows 能给
}

// 正在看的标签有没回答的询问: 在地址栏左边下面弹个小框
function updatePerm(ctx) {
  const tab = activeTab(ctx);
  const pp = ctx.panels.perm;
  const req = tab && !tab.full && tab.permQ?.[0];
  if (!req) {
    if (pp?.shown) hidePanel(pp);
    return;
  }
  const p = pp || panelOf(ctx, 'perm');
  const lines = req.external ? 1 : req.kinds.length;
  const a = ctx.addr || { left: 150, bottom: 76 };
  showPanel(ctx, p, { x: Math.round(a.left), y: Math.round(a.bottom) + 4, width: PERM_W, height: 106 + lines * 30 });
  tellPanel(p, { host: new URL(req.origin).host, kinds: req.kinds || null, external: req.external || null, n: tab.permQ.length });
}

function answerPerm(ctx, allow) {
  const tab = activeTab(ctx);
  const req = tab?.permQ?.shift();
  if (!req) return;
  if (req.kinds) for (const k of req.kinds) req.p.set(req.origin, k, allow ? 'allow' : 'block');
  if (allow) grant(req.kinds || [], req.cb);
  else req.cb(false);
  updatePerm(ctx);
  updatePwSave(ctx);
}

// ---- 地址栏左边的「网站设置」: 这个网站拦不拦广告, 记过的权限能改 ----
function siteInfo(ctx) {
  const url = pageOf(ctx).getURL();
  const origin = originOf(url);
  if (!origin) return null;
  return {
    host: new URL(url).host,
    ads: !adblock.isPaused(url, ctx.ses),
    perms: permsOf.get(ctx.ses).list(origin).map(({ kind, value }) => ({ kind, on: value === 'allow' })),
    blocked: elb.list(url).length,
    forget: ctx.private ? null : forget.has(url), // 无痕、Tor 窗口本来就不留, 不给这个开关
  };
}

function openSite(ctx, rect) {
  const p = panelOf(ctx, 'site');
  if (p.shown || Date.now() - p.hiddenAt < 400) {
    hidePanel(p);
    return;
  }
  const info = siteInfo(ctx);
  if (!info) return;
  const a = ctx.addr || { left: 150, bottom: 76 };
  const x = Math.round(Number(rect?.left) || a.left);
  showPanel(ctx, p, { x, y: Math.round(Number(rect?.bottom) || a.bottom) + 6, width: PERM_W, height: 74 + (1 + info.perms.length + (info.blocked ? 1 : 0) + (info.forget != null ? 1 : 0)) * 40 });
  tellPanel(p, info, true);
}

ipcMain.on('ui', (e, action, arg) => {
  const ctx = windows.get(e.sender.id);
  if (!ctx) return;
  if (action === 'addr' && arg) ctx.addr = { left: Number(arg.left) || 0, bottom: Number(arg.bottom) || 0 };
  else if (action === 'site') openSite(ctx, arg);
  else if (action === 'tr') openTr(ctx, arg);
  else if (action === 'menu') mainMenu(ctx, arg);
});

// ---- 工具栏最右边的 ☰ 菜单 (照 DuckDuckGo、Chrome、Firefox、Brave 的主菜单) ----
const DUCK_AI = 'https://duck.ai/chat';
function mainMenuItems(ctx, rect) {
  const m = T.menu;
  const tab = activeTab(ctx);
  const url = tab ? tab.view.webContents.getURL() : '';
  const web = isWeb(url);
  const sep = { type: 'separator' };
  const acc = (a) => ({ accelerator: a, registerAccelerator: false }); // 快捷键在菜单栏里管, 这里只显示
  const bar = marks.children();
  const duckItems = duck.signedIn()
    ? [
      { label: T.duckNew, click: () => duckCopy(ctx) },
      { label: T.duckManage, click: () => addTab(ctx, 'https://duckduckgo.com/email/settings', { after: tab }) },
    ]
    : [{ label: T.duckTurnOn, click: () => addTab(ctx, 'https://duckduckgo.com/email/', { after: tab }) }];
  return [
    { label: T.newTab, ...acc('CmdOrCtrl+T'), click: () => addTab(ctx) },
    { label: m.newWindow, ...acc('CmdOrCtrl+N'), click: () => createWindow() },
    { label: T.newPrivate, ...acc('CmdOrCtrl+Shift+N'), click: () => createWindow({ priv: true }) },
    { label: T.newTor, ...acc('CmdOrCtrl+Alt+N'), click: () => openTor(null, { newWindow: true }) },
    ...(ctx.tor ? [{ label: T.newCircuit, enabled: tor.state().status === 'ready', click: () => newTorCircuit(ctx) }] : []),
    sep,
    { type: 'zoom', label: T.zoom }, // 一行: 缩放  −  100%  +  全屏 (点 − + 菜单不关)
    sep,
    ...(ctx.private ? [] : [{ label: T.wengu, click: () => openWengu(ctx) }]),
    { label: T.duckAi, click: () => addTab(ctx, DUCK_AI, { after: tab }) },
    sep,
    {
      label: T.bookmarks,
      submenu: [
        { label: T.bookmarkPage, ...acc('CmdOrCtrl+D'), enabled: web, click: () => commands.star(ctx) },
        { label: T.bookmarkManager, ...acc(mac ? 'Cmd+Alt+B' : 'Ctrl+Shift+O'), click: () => commands.bookmarks(ctx) },
        {
          label: T.showBookmarksBar, type: 'checkbox', checked: marks.bar, ...acc('CmdOrCtrl+Shift+B'),
          click: (item) => { marks.bar = item.checked; bookmarksChanged(); },
        },
        { label: T.importChrome, click: () => commands.importChrome(ctx) },
        ...(bar.length ? [sep, ...bar.map((b) => bmMenuItem(ctx, b))] : []),
      ],
    },
    {
      label: T.history,
      submenu: [
        { label: T.showHistory, ...acc(mac ? 'Cmd+Y' : 'Ctrl+H'), click: () => commands.history(ctx) },
        { label: T.reopenTab, ...acc('CmdOrCtrl+Shift+T'), enabled: closed.length > 0, click: reopenClosed },
        ...(ctx.private ? [] : [sep, { label: T.fire + '…', ...acc('CmdOrCtrl+Shift+Backspace'), click: () => fire(ctx) }]),
      ],
    },
    { label: T.downloads, click: () => toggleDownloads(ctx, Number(rect?.right) || undefined) },
    { label: T.passwords, click: () => commands.passwords(ctx) },
    ...(ctx.private ? [] : [{ label: T.duckMail, submenu: duckItems }]),
    ...(!ctx.private && /^https?:/.test(url) ? [fp.has(url)
      ? { label: T.unfireproof, click: () => fp.remove(fp.siteOf(url)) }
      : { label: T.fireproof, click: () => fp.add(url) }] : []),
    sep,
    { label: T.find, ...acc('CmdOrCtrl+F'), click: () => commands.find(ctx) },
    ...(trShown(tab) ? [{ label: T.translatePage, click: () => openTr(ctx, rect) }] : []),
    ...(mac && web ? [{ role: 'shareMenu', label: T.share, sharingItem: { urls: [url] } }] : []),
    { label: T.print, ...acc('CmdOrCtrl+P'), click: () => commands.print(ctx) },
    { label: T.savePage, ...acc('CmdOrCtrl+S'), enabled: web, click: () => commands.savePage(ctx) },
    sep,
    { label: T.moreTools, submenu: [{ label: T.devTools, ...acc(mac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I'), click: () => commands.devTools(ctx) }] },
    sep,
    ...(mac && !isDefault() ? [{ label: T.setDefault, click: () => { if (!SHOT) setDefault(); } }] : []), // 测试时绝不改默认浏览器
    { label: T.settingsMenu, ...acc('CmdOrCtrl+,'), click: () => commands.settings(ctx) },
    ...(mac ? [] : [sep, { label: m.quit.trim(), click: () => app.quit() }]),
  ];
}
// ---- ☰ 菜单: 自己画的 (像 Brave: 缩放那一行 − 100% + 能连着点; 系统的菜单一行里放不了按钮) ----
// 小框透明地盖住 ☰ 按钮下面整块, 菜单画在按钮下面、右边对齐, 子菜单往左边弹; 点空白处、Esc、点到别处就关
function menuBox(ctx) {
  const [w, h] = ctx.win.getContentSize();
  const y = Math.min(ctx.menuTop || BAR, h);
  return { x: 0, y, width: w, height: h - y };
}
// 快捷键怎么写: 苹果电脑 ⇧⌘T, Windows Ctrl+Shift+T
function accelText(a) {
  const parts = String(a).split('+');
  let key = parts.pop() || '+';
  if (key === '' || key === 'Plus') key = '+';
  const mods = parts.map((x) => (x === 'CmdOrCtrl' ? (mac ? 'Cmd' : 'Ctrl') : x));
  if (!mac) return [...mods, key === 'Backspace' ? 'Backspace' : key].join('+');
  const sym = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Cmd: '⌘' };
  return ['Ctrl', 'Alt', 'Shift', 'Cmd'].filter((x) => mods.includes(x)).map((x) => sym[x]).join('') + ({ Backspace: '⌫' }[key] || key);
}
// 菜单项变成能发给小框的样子 (点了做什么留在主程序, 小框只发回第几项)
function menuData(items) {
  return items.map((i) => {
    if (i.type === 'separator') return { sep: true };
    if (i.type === 'zoom') return { zoom: true, label: i.label };
    const o = { label: i.label, enabled: i.enabled !== false };
    if (i.accelerator) o.accel = accelText(i.accelerator);
    if (i.type === 'checkbox') o.check = !!i.checked;
    if (i.icon) o.icon = typeof i.icon === 'string' ? i.icon : i.icon.toDataURL();
    if (i.submenu) o.sub = menuData(i.submenu);
    return o;
  });
}
// 正在看的网页放大了多少 (自己的页面不缩放)
function zoomOf(ctx) {
  const wc = activeTab(ctx)?.view.webContents;
  const can = !!wc && !wc.getURL().startsWith('file:');
  return { pct: can ? Math.round(wc.getZoomFactor() * 100) : 100, can };
}
function mainMenu(ctx, rect) {
  const p = panelOf(ctx, 'menu');
  // 菜单开着时点 ☰: 那一下先让菜单收起来了 (失焦), 别又马上打开
  if (p.shown || Date.now() - p.hiddenAt < 400) {
    closeMenu(ctx);
    return;
  }
  const [w] = ctx.win.getContentSize();
  ctx.menuItems = mainMenuItems(ctx, rect);
  ctx.menuTop = Math.round(Number(rect?.bottom) || BAR - 4) + 2;
  ctx.menuGap = Math.max(4, w - Math.round(Number(rect?.right) || w - 8)); // 菜单右边离窗口右边多远 (窗口变宽窄时跟着按钮走)
  showPanel(ctx, p, menuBox(ctx));
  tellPanel(p, { items: menuData(ctx.menuItems), gap: ctx.menuGap, zoom: zoomOf(ctx) }, true);
}
function closeMenu(ctx, refocus = true) {
  const p = ctx.panels.menu;
  if (!p?.shown) return;
  hidePanel(p);
  if (!refocus) p.hiddenAt = Date.now(); // 失焦关的 (多半是点了 ☰ 本身): 紧接着那一下点击别再打开
  ctx.menuItems = null;
  const wc = activeTab(ctx)?.view.webContents;
  if (refocus && wc && !wc.isDestroyed()) wc.focus();
}
// 小框里点了一项: path 是第几项 (子菜单里的再往下数)
function pickMenu(ctx, path, mods) {
  let list = ctx.menuItems;
  let item = null;
  for (const i of Array.isArray(path) ? path : []) {
    item = list?.[i];
    list = item?.submenu;
  }
  if (!item || item.enabled === false || item.submenu) return;
  const top = ctx.menuTop;
  closeMenu(ctx);
  if (item.role === 'shareMenu') {
    const [w] = ctx.win.getContentSize();
    new ShareMenu(item.sharingItem).popup({ window: ctx.win, x: Math.max(4, w - ctx.menuGap - 260), y: top });
    return;
  }
  if (typeof item.click !== 'function') return;
  const e = { metaKey: !!mods?.metaKey, ctrlKey: !!mods?.ctrlKey, shiftKey: !!mods?.shiftKey };
  item.click(item.type === 'checkbox' ? { ...item, checked: !item.checked } : item, ctx.win, e);
}
// 生成一个私密 Duck 地址, 拷贝下来, 告诉一声
async function duckCopy(ctx) {
  const a = await duck.takePrivate();
  if (!a) return;
  clipboard.writeText(a);
  if (!ctx.win.isDestroyed()) dialog.showMessageBox(ctx.win, { message: T.duckCopied.replace('%s', a), buttons: [T.done] }).catch(() => {});
}

// ---- 网页翻译 (在电脑上翻, 见 translate.js、translate-preload.js) ----
// tab.tr = { lang: 网页的语言, on: 翻译着, from, to, auto: 翻过就记下, 这个标签里同一种语言的新网页接着翻, busy: 正在下载 (0–1), error }
let translator = null;
let trStore = null; // 上次选的「翻译成」哪种语言
const TR_W = 380;
const TR_H = 134;

// 'zh-Hans-US' → 'zh-Hans', 'zh-TW' → 'zh-Hant', 'en-US' → 'en'
function normLang(l) {
  const low = String(l || '').toLowerCase();
  if (low.startsWith('zh')) return /hant|-tw|-hk|-mo/.test(low) ? 'zh-Hant' : 'zh-Hans';
  return low.split('-')[0];
}
function langName(code) {
  try {
    return new Intl.DisplayNames([app.getLocale()], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
}
// 翻成哪种: 上次选的; 没选过就按电脑的语言顺序, 挑第一个不是这个网页的语言
function trTarget(lang) {
  if (!translator || !lang) return null;
  const can = (x) => x && translator.can(lang, x);
  if (can(trStore?.data.to)) return trStore.data.to;
  return app.getPreferredSystemLanguages().map(normLang).find(can) || null;
}
function trShown(tab) {
  if (!tab?.tr || !isWeb(tab.view.webContents.getURL())) return null;
  const on = !!tab.tr.on;
  const show = on || !!trTarget(tab.tr.lang);
  return show ? { show, on } : null;
}

function trInfo(tab) {
  const t = tab.tr || {};
  const langs = translator.languages();
  const from = t.on ? t.from : t.lang;
  const to = t.on ? t.to : trTarget(t.lang);
  const names = (list) => list.map((c) => ({ code: c, name: langName(c) })).sort((a, b) => a.name.localeCompare(b.name));
  return { from, to, on: !!t.on, busy: t.busy ?? null, error: !!t.error, fromList: names(langs.from), toList: names(langs.to) };
}
function updateTrPanel(ctx) {
  const p = ctx.panels?.translate;
  if (p?.shown) tellPanel(p, trInfo(activeTab(ctx)));
  send(ctx);
}
function openTr(ctx, rect) {
  const tab = activeTab(ctx);
  if (!translator || !trShown(tab)) return;
  const p = panelOf(ctx, 'translate');
  if (p.shown || Date.now() - p.hiddenAt < 400) {
    hidePanel(p);
    return;
  }
  const [w] = ctx.win.getContentSize();
  const right = Number(rect?.right) || w - 8;
  const x = Math.max(8, Math.min(w - TR_W - 8, Math.round(right - TR_W + 8)));
  showPanel(ctx, p, { x, y: Math.round(Number(rect?.bottom) || BAR - 4) + 4, width: TR_W, height: TR_H });
  tellPanel(p, trInfo(tab), true);
}

// 下载翻译文件走哪条路: Tor 窗口里走 Tor (不然 Mozilla 看得到这台电脑的地址), 别的窗口用平常的 (null)
// 单独一个只在内存里的 session, 报知新自己的名字 (Mozilla 不给报 Chrome 的下载), 代理跟 Tor 窗口一样; tor 没连上就下不了, 不会绕过去直连
let trTorNet = null;
async function torFetch(u) {
  if (!trTorNet) {
    trTorNet = session.fromPartition('zhixin-translate-tor');
    trTorNet.setUserAgent(`Zhixin/${app.getVersion()}`);
  }
  await trTorNet.setProxy(torProxy(await tor.portNow()));
  return trTorNet.fetch(u);
}
const trFetchOf = (ctx) => (ctx.tor ? torFetch : null);

async function startTr(ctx, tab, from, to) {
  if (!translator || !tab) return;
  if (!translator.can(from, to)) {
    tab.tr = { ...tab.tr, on: false, error: true };
    updateTrPanel(ctx);
    return;
  }
  const wc = tab.view.webContents;
  tab.tr = { ...tab.tr, on: true, from, to, auto: { from, to }, error: false };
  if (trStore) {
    trStore.data.to = to;
    trStore.save();
  }
  updateTrPanel(ctx);
  try {
    if (!translator.ready(from, to)) {
      tab.tr.busy = 0;
      updateTrPanel(ctx);
    }
    let last = 0;
    await translator.prepare(from, to, (done, total) => {
      const f = total ? done / total : 0;
      if (f - last < 0.02 && f < 1) return;
      last = f;
      tab.tr.busy = f;
      updateTrPanel(ctx);
    }, trFetchOf(ctx) || undefined);
    if (!tab.tr.on || tab.tr.to !== to || tab.tr.from !== from || wc.isDestroyed()) return;
    tab.tr.busy = null;
    wc.send('tr-start', { from, to });
  } catch {
    if (tab.tr.to !== to) return;
    tab.tr = { lang: tab.tr.lang, error: true };
  }
  updateTrPanel(ctx);
}
function stopTr(ctx, tab) {
  if (!tab?.tr) return;
  tab.tr = { lang: tab.tr.lang };
  if (!tab.view.webContents.isDestroyed()) tab.view.webContents.send('tr-stop');
  updateTrPanel(ctx);
}

ipcMain.on('tr', (e, action, arg) => {
  if (e.senderFrame !== e.sender.mainFrame) return;
  const where = tabOfWc(e.sender);
  if (!where) return;
  const { ctx, tab } = where;
  if (action === 'lang') {
    const lang = typeof arg === 'string' && /^[a-z]{2,3}(-Hans|-Hant)?$/.test(arg) ? arg : null;
    const auto = tab.tr?.auto;
    tab.tr = { ...tab.tr, lang };
    if (auto && lang === auto.from && !tab.tr.on) startTr(ctx, tab, auto.from, auto.to);
    else updateTrPanel(ctx);
  } else if (action === 'failed' && tab.tr?.on) {
    tab.tr = { lang: tab.tr.lang, error: true };
    updateTrPanel(ctx);
  }
});
ipcMain.handle('tr-run', async (e, items) => {
  if (e.senderFrame !== e.sender.mainFrame) return null;
  const tab = tabOfWc(e.sender)?.tab;
  if (!tab?.tr?.on || !translator || !Array.isArray(items) || items.length > 128) return null;
  const clean = items.map((x) => ({ text: String(x?.text ?? '').slice(0, 20000), html: !!x?.html }));
  return translator.run(tab.tr.from, tab.tr.to, clean);
});

// ---- 关掉就忘了这个网站 (像 Brave「关闭网站时忘记我」): 网站设置里打开。这个网站的标签全关了 (或都换到别的网站),
// 它的 Cookie 和存的东西就删掉 (= 退出登录); 打开程序时也删一遍 (上次没来得及删的)。历史记录、书签、密码不动。只管平常窗口 ----
const forgetDirty = new Map(); // 网站 → 打开过的网址 (还没删)
let forgetTimer = null;
function openSitesNow() {
  const out = new Set();
  for (const c of windows.values()) {
    if (c.private) continue;
    for (const t of c.tabs) {
      const s = !t.view.webContents.isDestroyed() && createFireproof.siteOf(t.view.webContents.getURL());
      if (s) out.add(s);
    }
  }
  return out;
}
function forgetSeen(ctx, url) {
  if (ctx.private || !forget?.has(url)) return;
  const site = createFireproof.siteOf(url);
  if (!forgetDirty.has(site)) forgetDirty.set(site, new Set());
  forgetDirty.get(site).add(url);
}
function forgetSoon() {
  if (!forgetDirty.size) return;
  clearTimeout(forgetTimer);
  forgetTimer = setTimeout(forgetSweep, 1500);
}
const forgetSite = (site, urls = []) => session.defaultSession.clearData({ origins: createFireproof.originsFor([site], [...hist.all().map((h) => h.url), ...urls]) }).catch(() => {});
async function forgetSweep() {
  const open = openSitesNow();
  const jobs = [];
  for (const [site, urls] of forgetDirty) {
    if (open.has(site)) continue;
    forgetDirty.delete(site);
    if (forget.list().includes(site)) jobs.push(forgetSite(site, [...urls]));
  }
  await Promise.all(jobs);
}

function siteChange(ctx, action, arg) {
  const wc = pageOf(ctx);
  const url = wc.getURL();
  const origin = originOf(url);
  if (!origin) return;
  if (action === 'ads') {
    adblock.setPaused(url, !arg, ctx.private ? ctx.ses : null); // 关掉: 这个网站不拦; 重新加载才算数 (无痕窗口里的只记在内存里)
    wc.reload();
  } else if (action === 'perm' && arg) {
    permsOf.get(ctx.ses).set(origin, String(arg.kind), arg.on ? 'allow' : 'block');
  } else if (action === 'forget' && !ctx.private) {
    if (arg) {
      forget.add(url);
      forgetSeen(ctx, url);
    } else {
      const site = createFireproof.siteOf(url);
      forget.remove(site);
      forgetDirty.delete(site);
    }
  } else if (action === 'unblock') {
    unblockEls(url);
    const info = siteInfo(ctx);
    if (info && ctx.panels.site?.shown) tellPanel(ctx.panels.site, info, true);
  }
}

// ---- 拦掉网页上的东西 (elblock.js): 打开网页时插进样式藏起来; 右键挑; 网站设置里恢复 ----
const PICK_WORLD = 1013; // 挑东西的小程序跑在单独的小世界里
const allTabs = () => [...windows.values()].flatMap((c) => c.tabs);
function applyElBlocks(tab, url = tab.view.webContents.getURL()) {
  tab.elCss = []; // 换了网页, 原来插的样式跟着旧网页没了
  const css = elb.css(url);
  if (!css) return;
  const wc = tab.view.webContents;
  wc.insertCSS(css, { cssOrigin: 'user' }).then((k) => { if (wc.getURL() === url) tab.elCss.push(k); }).catch(() => {});
}
async function pickElement(ctx, tab, p) {
  const wc = tab.view.webContents;
  const url = wc.getURL();
  const z = wc.getZoomFactor() || 1;
  const words = { hint: T.pickHint, bigger: T.pickBigger, smaller: T.pickSmaller, block: T.pickBlock, cancel: T.cancel };
  wc.focus();
  let sel = null;
  try {
    sel = await wc.executeJavaScriptInIsolatedWorld(PICK_WORLD, [{ code: createElBlock.pickerCode(words, p.x / z, p.y / z) }], true);
  } catch {}
  if (typeof sel !== 'string' || wc.isDestroyed() || elb.hostOf(wc.getURL()) !== elb.hostOf(url)) return null;
  if (!elb.add(url, sel)) return sel;
  const css = createElBlock.cssOf([sel]);
  for (const t of allTabs()) {
    const w = t.view.webContents;
    if (elb.hostOf(w.getURL()) !== elb.hostOf(url)) continue;
    w.insertCSS(css, { cssOrigin: 'user' }).then((k) => (t.elCss ||= []).push(k)).catch(() => {});
  }
  return sel;
}
function unblockEls(url) {
  const h = elb.hostOf(url);
  elb.clear(url);
  for (const t of allTabs()) {
    const w = t.view.webContents;
    if (elb.hostOf(w.getURL()) !== h) continue;
    for (const k of t.elCss || []) w.removeInsertedCSS(k).catch(() => {});
    t.elCss = [];
  }
}

// ---- 无痕窗口: 用只在内存里的 session, 不记历史记录、不记开着的标签; 全关了就清空 ----
let privateSes = null;
let privateGen = 0;
function privateSession() {
  if (!privateSes) {
    privateSes = session.fromPartition('zhixin-private-' + ++privateGen); // 名字不带 persist: 就不写进硬盘
    setupSession(privateSes, createPerms({ data: {} }));
  }
  return privateSes;
}
function privateClosed() {
  if (!privateSes || [...windows.values()].some((c) => c.private && !c.tor)) return;
  dl.forget(privateSes);
  privateSes.clearStorageData().catch(() => {});
  privateSes.clearCache().catch(() => {});
  privateSes = null;
}
function openPrivate(url) {
  const ctx = [...windows.values()].find((c) => c.private && !c.tor);
  if (ctx && url) {
    addTab(ctx, url);
    ctx.win.focus();
  } else if (ctx) {
    ctx.win.focus();
  } else {
    createWindow({ priv: true, url });
  }
}

// 无痕、Tor 窗口里的网页图标: 用这个窗口的 session 拿下来变成 data: 网址 (小于 200 KB 的图片)
async function iconData(ses, url) {
  try {
    const r = await ses.fetch(url, { signal: AbortSignal.timeout(15000) });
    const type = (r.headers.get('content-type') || '').split(';')[0].trim();
    if (!r.ok || !/^image\//.test(type)) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length < 200 * 1024 ? `data:${type};base64,${buf.toString('base64')}` : null;
  } catch {
    return null;
  }
}

// ---- 防指纹 (fp-preload.js 来问): 这个网站掺哪一档、用什么杂音 ----
// 每个 session (平常、无痕、Tor) 各一把这次打开程序才有的钥匙, 同一个网站在不同窗口、下次打开程序时杂音都不一样
const fpKeys = new WeakMap();
function fpSeed(ses, site) {
  if (!fpKeys.has(ses)) fpKeys.set(ses, require('node:crypto').randomBytes(32));
  return require('node:crypto').createHmac('sha256', fpKeys.get(ses)).update(site).digest().readUInt32LE(0);
}
const FP_SRC = require('./fp-farble.js').toString();
function fpFor(ses, url) {
  const site = createFireproof.siteOf(url);
  if (!site || adblock.isPaused(url, ses)) return { mode: 'off' }; // 网站设置里关了拦截的网站不掺 (网站坏了的退路)
  const strict = !!torSes && ses === torSes;
  return { mode: strict ? 'strict' : 'standard', seed: fpSeed(ses, site), src: FP_SRC };
}
// 别的网站来的脚本写的 Cookie 最多留 7 天 (fp-farble.js 那段); 照 DuckDuckGo 的例外: 这几处限了会登录、付款不了
const COOKIE_MAX_AGE = 7 * 24 * 3600;
const COOKIE_EXEMPT = ['accounts.google.com', 'pay.google.com', 'payments.google.com', 'docs.google.com'];
function cookieCapFor(href, topUrl) {
  try {
    const u = new URL(href);
    if (!/^https?:$/.test(u.protocol)) return null;
    const hosts = [u.hostname, new URL(topUrl).hostname];
    if (hosts.some((h) => COOKIE_EXEMPT.some((d) => h === d || h.endsWith('.' + d)))) return null;
    return { site: createFireproof.siteOf(href) || u.hostname, maxAge: COOKIE_MAX_AGE };
  } catch {
    return null;
  }
}
// 注意: e.returnValue 一填就回过去了, 只能填一次
function fpConfig(e, href, isTop) {
  // 小框里的按最外层的网站算 (同一个跟踪器嵌在不同网站里, 拿到的也不一样)
  const url = isTop ? String(href) : e.senderFrame?.top?.url || e.sender.getURL();
  const cfg = fpFor(e.sender.session, url);
  if (cfg.mode !== 'off') cfg.cookie = cookieCapFor(String(href), url); // Cookie 是写给这个网页 (小框) 自己的网站的
  return cfg;
}
// service worker: 开始跑时接上它的传话, 按它管的网址 (scope) 算
const fpWorkers = new WeakSet();
function fpServiceWorkers(ses) {
  ses.serviceWorkers.on('running-status-changed', ({ versionId, runningStatus }) => {
    if (runningStatus !== 'starting') return;
    const w = ses.serviceWorkers.getWorkerFromVersionID(versionId);
    if (!w || fpWorkers.has(w)) return;
    fpWorkers.add(w);
    w.ipc.on('zhixin-fp-sw', (e) => {
      let cfg = { mode: 'off' };
      try {
        cfg = fpFor(ses, w.scope);
      } catch {}
      e.returnValue = cfg;
    });
  });
}
ipcMain.on('zhixin-fp', (e, href, isTop) => {
  let cfg = { mode: 'off' };
  try {
    cfg = fpConfig(e, href, isTop);
  } catch {}
  e.returnValue = cfg;
});

// ---- Tor 窗口 (像 Brave): 只在内存里的 session, 网页都走本机 tor 程序的 SOCKS 端口 (连不上就打不开, 不会绕过去直连) ----
let torSes = null;
let torGen = 0;
const torPage = (url) => pathToFileURL(path.join(UI, 'tor.html')).href + (url && url !== HOME_URL ? '?url=' + encodeURIComponent(url) : '');
const torProxy = (port) => ({ proxyRules: `socks5://127.0.0.1:${port}`, proxyBypassRules: '<-loopback>' }); // 本机的地址也走 tor (等于打不开)
async function openTor(url = null, { newWindow = false } = {}) {
  const old = !newWindow && [...windows.values()].find((c) => c.tor);
  if (old) {
    if (url) addTab(old, url);
    old.win.focus();
    return old;
  }
  if (!torSes) {
    torSes = session.fromPartition('zhixin-tor-' + ++torGen); // 名字不带 persist: 就不写进硬盘
    setupSession(torSes, createPerms({ data: {} }));
    await torSes.setProxy(torProxy(await tor.portNow())); // 先定好代理再开网页
  }
  const ctx = createWindow({ tor: true, url });
  startTor();
  return ctx;
}
async function startTor() {
  try {
    const port = await tor.start();
    if (!torSes) return;
    await torSes.setProxy(torProxy(port)); // 重试时端口可能换了
    for (const c of windows.values()) {
      if (!c.tor) continue;
      for (const t of c.tabs) {
        const u = t.view.webContents.getURL();
        if (!isPage(u, 'tor.html')) continue;
        t.torFrom = true; // 打开以后把连接页从后退记录里拿掉
        loadIn(c, t, new URL(u).searchParams.get('url') || HOME_URL);
      }
    }
  } catch {
    // 连接页上写着连不上, 有「重试」
  }
}
function torChanged(state) {
  for (const c of windows.values()) {
    if (!c.tor) continue;
    for (const t of c.tabs) if (isPage(t.view.webContents.getURL(), 'tor.html')) t.view.webContents.send('page', { tor: state });
  }
}
// 换一条新线路 (像 Tor 浏览器、Brave): tor 以后的新连接都换新线路, 已经连着的断掉, 正在看的网页重新打开 (就走新线路了)
async function newTorCircuit(ctx) {
  if (!ctx?.tor || !torSes) return false;
  if (!(await tor.newCircuit())) return false;
  await torSes.closeAllConnections().catch(() => {});
  const tab = activeTab(ctx);
  if (tab && isWeb(tab.view.webContents.getURL())) tab.view.webContents.reload();
  return true;
}
function torClosed() {
  if (!torSes || [...windows.values()].some((c) => c.tor)) return;
  tor.stop();
  dl.forget(torSes);
  torSes.clearStorageData().catch(() => {});
  torSes.clearCache().catch(() => {});
  torSes = null;
}

// ---- 记住密码 ----
// 提交登录表单时问存不存 (无痕窗口不问); 点进登录框时, 存过的列在框下面, 点了才填。
const PW_W = 340;

function updatePwSave(ctx) {
  const tab = activeTab(ctx);
  const sp = ctx.panels.pwsave;
  const req = tab && !tab.full && !tab.permQ?.length && tab.pwSave;
  if (!req) {
    if (sp?.shown) hidePanel(sp);
    return;
  }
  const p = sp || panelOf(ctx, 'pwsave');
  const a = ctx.addr || { left: 150, bottom: 76 };
  if (!p.shown) showPanel(ctx, p, { x: Math.round(a.left), y: Math.round(a.bottom) + 4, width: PW_W, height: 186 });
  if (p.last?.key !== req.key) tellPanel(p, { key: req.key, update: req.update, username: req.username, password: req.password });
}

function hidePwList(ctx) {
  const p = ctx.panels.pwlist;
  if (p?.shown) hidePanel(p);
  ctx.pwFor = null;
}

let pwKey = 0;
ipcMain.on('pw', (e, action, arg) => {
  const where = tabOfWc(e.sender);
  if (!where || e.senderFrame !== e.sender.mainFrame) return;
  const { ctx, tab } = where;
  const origin = originOf(e.senderFrame.url);
  if (!origin) return;
  if (action === 'submit') {
    const username = String(arg?.username || '').slice(0, 500);
    const password = String(arg?.password || '').slice(0, 1000);
    if (ctx.private || !password) return;
    let status;
    try {
      status = pwds.status(origin, username, password);
    } catch {
      return; // 钥匙串打不开
    }
    if (status === 'same') return;
    tab.pwSave = { key: ++pwKey, origin, username, password, update: status === 'update' };
    if (tab === activeTab(ctx)) updatePwSave(ctx);
  } else if (action === 'focus') {
    clearTimeout(ctx.pwTimer);
    if (tab !== activeTab(ctx) || tab.full || Date.now() < (ctx.pwQuiet || 0)) return;
    // 注册表单的密码框: 建议一个高强度密码 (无痕窗口不给: 存不下来, 用了就忘了), 不列存过的账号
    const gen = arg?.newpw && !ctx.private ? makePassword(Number(arg?.maxlen) || 0) : null;
    const list = arg?.login && !arg?.newpw ? pwds.forOrigin(origin).slice(0, 8) : [];
    // 登录了 DuckDuckGo 邮箱: 填邮箱的框列 Duck 地址 (存过账号的登录框只列账号, 注册的表单两样都列)
    const duckRows = !!arg?.email && duck.signedIn() && (!list.length || !!arg?.signup);
    if (!list.length && !duckRows && !gen) return hidePwList(ctx);
    const z = e.sender.getZoomFactor();
    const b = tab.view.getBounds();
    const w = ctx.win.getContentBounds().width;
    const width = Math.round(Math.max(duckRows ? 300 : 240, Math.min(360, (Number(arg?.width) || 0) * z)));
    const x = Math.round(Math.max(8, Math.min(w - width - 8, b.x + (Number(arg?.left) || 0) * z)));
    const y = Math.round(b.y + (Number(arg?.bottom) || 0) * z + 4);
    const p = panelOf(ctx, 'pwlist');
    ctx.pwFor = { tab, origin, gen };
    showPanel(ctx, p, { x, y, width: gen ? Math.max(width, 280) : width, height: (list.length + (duckRows ? 2 : 0) + (gen ? 1 : 0)) * 44 + 14 });
    tellPanel(p, { list, duck: duckRows ? { personal: duck.personal() } : null, gen });
  } else if (action === 'blur') {
    clearTimeout(ctx.pwTimer);
    ctx.pwTimer = setTimeout(() => {
      if (ctx.pwFor?.tab === tab && !ctx.pwFor.picking) hidePwList(ctx);
    }, 300);
  } else if (action === 'typing') {
    if (ctx.pwFor?.tab === tab) hidePwList(ctx);
  }
});

function pickPw(ctx, id) {
  const f = ctx.pwFor;
  if (!f) return;
  f.picking = true;
  const wc = f.tab.view.webContents;
  let login = null;
  try {
    login = pwds.get(Number(id));
  } catch {
    // 钥匙串打不开
  }
  hidePwList(ctx);
  if (!login || wc.isDestroyed() || originOf(wc.getURL()) !== login.origin || login.origin !== f.origin) return;
  pwds.used(Number(id));
  ctx.pwQuiet = Date.now() + 800; // 填完光标回到框里, 别又把列表弹出来
  wc.focus();
  wc.send('pw-fill', { username: login.username, password: login.password });
}

// 建议的高强度密码: 像 Safari 那样三段六个字母数字, 中间连字号 (好认、好抄); 大写、小写、数字都有。
// 网页的框限了长度 (少于 20 个) 就不要连字号, 照限的长度
const PW_CHARS = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉了容易看错的 l、I、O、0、1
function makePassword(maxlen = 0) {
  const { randomInt } = require('node:crypto');
  const n = maxlen > 0 && maxlen < 20 ? Math.max(8, maxlen) : 18;
  for (;;) {
    let raw = '';
    for (let i = 0; i < n; i++) raw += PW_CHARS[randomInt(PW_CHARS.length)];
    if (!/[a-z]/.test(raw) || !/[A-Z]/.test(raw) || !/[0-9]/.test(raw)) continue;
    return n === 18 ? raw.match(/.{6}/g).join('-') : raw;
  }
}
function pickGen(ctx) {
  const f = ctx.pwFor;
  if (!f?.gen) return;
  f.picking = true;
  const wc = f.tab.view.webContents;
  hidePwList(ctx);
  if (wc.isDestroyed() || originOf(wc.getURL()) !== f.origin) return;
  ctx.pwQuiet = Date.now() + 800;
  wc.focus();
  wc.send('pw-gen-fill', f.gen);
}

// 点了 Duck 地址: 填进框里; 私密地址用掉先要好的那个, 再去要下一个
async function pickDuck(ctx, which) {
  const f = ctx.pwFor;
  if (!f) return;
  f.picking = true;
  const wc = f.tab.view.webContents;
  const address = which === 'private' ? await duck.takePrivate() : duck.personal();
  if (ctx.pwFor === f) hidePwList(ctx);
  if (!address || wc.isDestroyed() || originOf(wc.getURL()) !== f.origin) return;
  ctx.pwQuiet = Date.now() + 800;
  wc.focus();
  wc.send('duck-fill', address);
}

// 它的网页 duckduckgo.com/email 上跟它说话 (page-preload.js 那一段): 只认那个网页的最外层, 无痕窗口不答应
const isDuckPage = (url) => {
  try {
    const u = new URL(url);
    return u.origin === 'https://duckduckgo.com' && u.pathname.startsWith('/email');
  } catch {
    return false;
  }
};
ipcMain.handle('duck', async (e, action, arg) => {
  const where = tabOfWc(e.sender);
  if (!where || e.senderFrame !== e.sender.mainFrame || !isDuckPage(e.senderFrame.url)) return null;
  if (where.ctx.private) return { off: true };
  try {
    if (action === 'state') return { userData: duck.userData() };
    if (action === 'signIn') return (await duck.signIn(arg)) ? { userData: duck.userData() } : null;
    if (action === 'signOut') {
      duck.signOut();
      return {};
    }
  } catch {
    // 钥匙串打不开
  }
  return null;
});

function answerPw(ctx, save, arg) {
  const tab = activeTab(ctx);
  const req = tab?.pwSave;
  if (!req) return;
  tab.pwSave = null;
  if (save) {
    try {
      pwds.save(req.origin, String(arg?.username ?? req.username).trim().slice(0, 500), String(arg?.password || req.password).slice(0, 1000));
    } catch {
      // 钥匙串打不开: 不存
    }
  }
  updatePwSave(ctx);
  pageOf(ctx).focus();
}

// 密码页里看、拷贝密码前先验一下是你 (有指纹的苹果电脑按指纹); 一分钟内不再问
let unlockedUntil = 0;
async function unlock() {
  if (SHOT || Date.now() < unlockedUntil) return true;
  if (mac && systemPreferences.canPromptTouchID()) {
    try {
      await systemPreferences.promptTouchID(T.authReason);
    } catch {
      return false;
    }
  }
  unlockedUntil = Date.now() + 60 * 1000;
  return true;
}

// ---- 一键删除 (像 DuckDuckGo 的火焰按钮): 先问; 关掉所有平常的标签和窗口, 只留一个新标签页;
// 删掉历史记录、找回列表、下载列表, 网站存的东西 (Cookie、缓存……) 全清 = 退出所有网站的登录。
// 书签、密码、网站权限留着; 无痕窗口不动 (它关了自己会清空)。
async function fire(from) {
  const ctx = from && !from.private ? from : [...windows.values()].find((c) => !c.private) || null;
  const keep = fp.list();
  const names = keep.length > 5 ? keep.slice(0, 5).join(T.listSep) + T.andMore.replace('%n', keep.length - 5) : keep.join(T.listSep);
  const r = await dialog.showMessageBox(ctx?.win || from?.win, {
    type: 'warning', message: T.fireAsk, detail: keep.length ? T.fireDetailKeep.replace('%s', names) : T.fireDetail,
    buttons: [T.fireBtn, T.cancel], defaultId: 0, cancelId: 1,
  });
  if (r.response !== 0) return false;
  // 防火的网站: 打开过的它下面的子网站也留着 (要在删历史记录、关标签以前收集)
  const openUrls = [...windows.values()].filter((c) => !c.private).flatMap((c) => c.tabs.map((t) => t.view.webContents.getURL()));
  const keepOrigins = keep.length ? fp.origins([...hist.all().map((h) => h.url), ...openUrls]) : [];
  for (const c of [...windows.values()]) {
    if (c.private || c === ctx) continue;
    c.wiping = true;
    c.win.close();
  }
  if (ctx && !ctx.win.isDestroyed()) {
    const fresh = addTab(ctx, HOME_URL);
    for (const t of [...ctx.tabs]) if (t !== fresh) dropTab(ctx, t);
    delete fresh.pair;
    selectTab(ctx, fresh.id);
    for (const name of ['findbar', 'site', 'pwlist', 'pwsave', 'perm', 'translate']) if (ctx.panels[name]?.shown) hidePanel(ctx.panels[name]);
  }
  closed.splice(0, closed.length);
  hist.clear();
  dl.clearDone();
  const ses = session.defaultSession;
  const wipe = keepOrigins.length ? ses.clearData({ excludeOrigins: keepOrigins }) : Promise.all([ses.clearStorageData(), ses.clearCache()]);
  await Promise.all([wipe, ses.clearAuthCache(), ses.clearHostResolverCache()]).catch(() => {});
  saveSessionNow();
  return true;
}

ipcMain.on('downloads', (e, right) => {
  const ctx = windows.get(e.sender.id);
  if (ctx) toggleDownloads(ctx, Number(right));
});

const commands = {
  back: (c) => pageOf(c).navigationHistory.goBack(),
  fwd: (c) => pageOf(c).navigationHistory.goForward(),
  reload: (c) => {
    const wc = pageOf(c);
    const url = wc.getURL();
    const failed = isPage(url, 'error.html') && new URL(url).searchParams.get('url');
    if (failed) wc.loadURL(failed).catch(() => {});
    else wc.reload();
  },
  stop: (c) => pageOf(c).stop(),
  home: (c) => loadIn(c, activeTab(c), HOME_URL),
  wengu: (c) => openWengu(c),
  focusBar: (c) => {
    c.win.webContents.focus();
    c.win.webContents.send('focus-bar');
  },
  newTab: (c) => addTab(c),
  closeTab: (c) => closeTab(c, c.active),
  nextTab: (c) => stepTab(c, 1),
  prevTab: (c) => stepTab(c, -1),
  toggleSplit: (c) => {
    const tab = activeTab(c);
    if (tab.pair) unsplit(c, tab);
    else splitTab(c, tab);
  },
  print: (c) => pageOf(c).print(),
  find: (c) => openFind(c),
  findNext: (c) => findStep(c, true),
  findPrev: (c) => findStep(c, false),
  zoomIn: (c) => zoomTab(c, activeTab(c), 1),
  zoomOut: (c) => zoomTab(c, activeTab(c), -1),
  actualSize: (c) => zoomTab(c, activeTab(c), 0),
  history: (c) => openPage(c, 'history.html'),
  bookmarks: (c) => openPage(c, 'bookmarks.html'),
  star: (c) => c.win.webContents.send('click-star'),
  passwords: (c) => openPage(c, 'passwords.html'),
  importChrome: (c) => openPage(c, 'import.html'),
  settings: (c) => openPage(c, 'settings.html'),
  savePage: (c) => savePageAs(c),
  devTools: (c) => pageOf(c).toggleDevTools(),
};

// restore: 找回关掉的窗口时的记录 { tabs, active, bounds }
function createWindow({ restore = null, priv = false, tor: isTor = false, url = null } = {}) {
  if (isTor) priv = true; // Tor 窗口也是一种无痕窗口: 不记历史记录、不记开着的标签, 只是网页经过 Tor 网络
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    ...(restore?.bounds || {}),
    minWidth: 500,
    minHeight: 300,
    show: !SHOT,
    title: T.name,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1a1916' : '#efeadf',
    autoHideMenuBar: true,
    ...(mac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 13 } } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });

  const id = win.webContents.id;
  const ctx = {
    win, tabs: [], active: null, frames: null, pending: false, panels: {},
    private: priv, tor: isTor, ses: isTor ? torSes : priv ? privateSession() : session.defaultSession,
  };
  windows.set(id, ctx);

  win.on('resize', () => { layout(ctx); send(ctx); });
  win.on('move', saveSessionSoon);
  win.on('focus', () => {
    if (!priv) lastNormal = ctx;
    send(ctx);
  });
  reviveOnCrash(win, win.webContents);
  win.webContents.on('did-finish-load', () => {
    send(ctx);
    win.webContents.send('downloads', dl.summary(dlGroup(ctx)));
  });
  win.webContents.on('before-input-event', (e, input) => tabKeys(ctx, e, input));
  win.on('enter-full-screen', () => win.webContents.send('fullscreen', true));
  win.on('leave-full-screen', () => win.webContents.send('fullscreen', false));

  // Windows 上鼠标侧面的后退、前进键
  win.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward') commands.back(ctx);
    if (cmd === 'browser-forward') commands.fwd(ctx);
  });

  // 工具栏自己不许跳走、不许开新窗口
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // 窗口关掉前记下里面的标签, 能整个找回来
  win.on('close', () => {
    // Windows 上关了最后一个窗口程序就退出了: 先记下开着的标签, 下次打开接着用
    if (!mac && !quitting && windows.size === 1 && !priv) {
      saveSessionNow();
      quitting = true;
    }
    if (priv || ctx.wiping) return; // 无痕窗口关了不能找回; 一键删除关的也不记
    const snaps = ctx.tabs.map(snapshot);
    const tabs = snaps.filter(Boolean);
    if (!tabs.length) return;
    const act = snaps[ctx.tabs.indexOf(activeTab(ctx))];
    remember({ tabs, active: Math.max(0, tabs.indexOf(act)), bounds: win.getNormalBounds() });
  });
  win.on('closed', () => {
    if (ctx.share) answerShare(ctx, null);
    windows.delete(id);
    if (lastNormal === ctx) lastNormal = null;
    saveSessionSoon();
    if (isTor) setImmediate(torClosed);
    else if (priv) setImmediate(privateClosed);
    for (const t of ctx.tabs) if (!t.view.webContents.isDestroyed()) t.view.webContents.close();
    if (priv || ctx.wiping) for (const w of ctx.popups || []) if (!w.isDestroyed()) w.destroy();
    for (const p of Object.values(ctx.panels)) {
      panelOwner.delete(p.view.webContents.id);
      if (!p.view.webContents.isDestroyed()) p.view.webContents.close();
    }
    ctx.tabs = [];
    forgetSoon();
  });

  if (SHOT) win.webContents.on('console-message', (e) => { if (e.level !== 'info' && e.level !== 'debug') console.log('工具栏', e.level, e.message, e.lineNumber); });
  win.loadFile(path.join(UI, 'toolbar.html'), isTor ? { query: { private: '1', tor: '1' } } : priv ? { query: { private: '1' } } : {});
  if (restore) {
    if (restore.max) win.maximize();
    restore.tabs.forEach((snap) => {
      if (snap?.entries?.length) addTab(ctx, null, { restore: snap, background: true, pinned: !!snap.pinned });
      else addTab(ctx, HOME_URL, { background: true });
    });
    for (const [i, j, ratio] of restore.pairs || []) {
      const a = ctx.tabs[i];
      const b = ctx.tabs[j];
      if (!a || !b || j !== i + 1 || a.pair || b.pair) continue;
      a.pair = b.id;
      b.pair = a.id;
      a.ratio = b.ratio = ratio > 0 && ratio < 1 ? ratio : 0.5;
    }
    selectTab(ctx, ctx.tabs[Math.max(0, Math.min(restore.active | 0, ctx.tabs.length - 1))].id);
  } else {
    const first = addTab(ctx, url || HOME_URL);
    // 首页的搜索框直接能打字
    first.view.webContents.once('did-finish-load', () => first.view.webContents.focus());
    win.once('focus', () => {
      const wc = ctx.tabs.length && pageOf(ctx);
      if (wc && isPage(wc.getURL(), 'home.html')) wc.focus();
    });
  }
  return ctx;
}

ipcMain.on('nav', (e, action, text) => {
  const ctx = windows.get(e.sender.id);
  if (!ctx) return;
  if (action === 'go') go(ctx, text);
  else if (['back', 'fwd', 'reload', 'stop', 'home', 'wengu', 'actualSize'].includes(action)) commands[action](ctx);
  else if (action === 'fire') fire(ctx);
  else if (action === 'onion') openOnion(ctx);
});

ipcMain.on('tab', (e, action, arg) => {
  const ctx = windows.get(e.sender.id);
  if (!ctx) return;
  if (action === 'new') addTab(ctx);
  else if (action === 'select') selectTab(ctx, Number(arg));
  else if (action === 'close') closeTab(ctx, Number(arg));
  else if (action === 'menu') tabMenu(ctx, Number(arg));
  else if (action === 'mute') {
    const t = ctx.tabs.find((x) => x.id === Number(arg));
    if (t) t.view.webContents.setAudioMuted(!t.view.webContents.isAudioMuted());
    send(ctx);
  }
  else if (action === 'ratio') setRatio(ctx, Number(arg));
  else if (action === 'order') {
    const tabs = reorder(ctx.tabs, arg);
    if (tabs) ctx.tabs = tabs;
    layout(ctx);
    send(ctx); // 不合规也发一次, 让工具栏排回原样
  }
});

function focused() {
  const w = BrowserWindow.getFocusedWindow();
  return w && windows.get(w.webContents.id);
}
const run = (name) => () => {
  const c = focused();
  if (c) commands[name](c);
  else if (name === 'closeTab') BrowserWindow.getFocusedWindow()?.close(); // 登录那种小窗口
  else if (name === 'newTab') createWindow(); // 没有窗口时 (苹果电脑上) 开一个新窗口
};

function buildMenu() {
  const name = T.name;
  const m = T.menu;
  return Menu.buildFromTemplate([
    ...(mac ? [{
      label: name,
      submenu: [
        { role: 'about', label: m.about + name },
        { type: 'separator' },
        { label: T.settingsMenu, accelerator: 'CmdOrCtrl+,', click: run('settings') },
        { id: 'setDefault', label: T.setDefault, click: setDefault },
        { type: 'separator' },
        { label: T.passwords, click: run('passwords') },
        { label: T.importChrome, click: run('importChrome') },
        { type: 'separator' },
        { role: 'hide', label: m.hide + name },
        { role: 'hideOthers', label: m.hideOthers },
        { role: 'unhide', label: m.showAll },
        { type: 'separator' },
        { role: 'quit', label: m.quit + name },
      ],
    }] : []),
    {
      label: m.file,
      submenu: [
        { label: T.newTab, accelerator: 'CmdOrCtrl+T', click: run('newTab') },
        { label: m.newWindow, accelerator: 'CmdOrCtrl+N', click: () => createWindow() },
        { label: T.newPrivate, accelerator: 'CmdOrCtrl+Shift+N', click: () => createWindow({ priv: true }) },
        { label: T.newTor, accelerator: 'CmdOrCtrl+Alt+N', click: () => openTor(null, { newWindow: true }) },
        { label: T.reopenTab, accelerator: 'CmdOrCtrl+Shift+T', click: reopenClosed },
        { type: 'separator' },
        { label: T.closeTab, accelerator: 'CmdOrCtrl+W', click: run('closeTab') },
        { role: 'close', label: m.closeWindow, accelerator: 'CmdOrCtrl+Shift+W' },
        { type: 'separator' },
        { label: m.addressBar, accelerator: 'CmdOrCtrl+L', click: run('focusBar') },
        { label: T.savePage, accelerator: 'CmdOrCtrl+S', click: run('savePage') },
        { label: T.print, accelerator: 'CmdOrCtrl+P', click: run('print') },
        ...(mac ? [] : [{ type: 'separator' }, { label: T.settingsMenu, accelerator: 'CmdOrCtrl+,', click: run('settings') }, { label: T.passwords, click: run('passwords') }, { type: 'separator' }, { role: 'quit', label: m.quit.trim() }]),
      ],
    },
    {
      label: m.edit,
      submenu: [
        { role: 'undo', label: m.undo },
        { role: 'redo', label: m.redo },
        { type: 'separator' },
        { role: 'cut', label: m.cut },
        { role: 'copy', label: m.copy },
        { role: 'paste', label: m.paste },
        { role: 'selectAll', label: m.selectAll },
        { type: 'separator' },
        { label: T.find, accelerator: 'CmdOrCtrl+F', click: run('find') },
        { label: T.findNext, accelerator: 'CmdOrCtrl+G', click: run('findNext') },
        { label: T.findPrev, accelerator: 'CmdOrCtrl+Shift+G', click: run('findPrev') },
      ],
    },
    {
      label: T.view,
      submenu: [
        { label: T.reload, accelerator: 'CmdOrCtrl+R', click: run('reload') },
        { type: 'separator' },
        { label: T.actualSize, accelerator: 'CmdOrCtrl+0', click: run('actualSize') },
        { label: T.zoomIn, accelerator: 'CmdOrCtrl+Plus', click: run('zoomIn') },
        { label: T.zoomOut, accelerator: 'CmdOrCtrl+-', click: run('zoomOut') },
        { type: 'separator' },
        { label: T.devTools, accelerator: mac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I', click: run('devTools') },
      ],
    },
    {
      label: T.history,
      submenu: [
        { label: T.back, accelerator: 'CmdOrCtrl+[', click: run('back') },
        { label: T.fwd, accelerator: 'CmdOrCtrl+]', click: run('fwd') },
        { label: T.home, accelerator: 'CmdOrCtrl+Shift+H', click: run('home') },
        { type: 'separator' },
        { label: T.showHistory, accelerator: mac ? 'Cmd+Y' : 'Ctrl+H', click: run('history') },
        { label: T.fire + '…', accelerator: 'CmdOrCtrl+Shift+Backspace', click: () => fire(focused()) },
      ],
    },
    {
      label: T.bookmarks,
      submenu: [
        { label: T.bookmarkPage, accelerator: 'CmdOrCtrl+D', click: run('star') },
        { label: T.bookmarkManager, accelerator: mac ? 'Cmd+Alt+B' : 'Ctrl+Shift+O', click: run('bookmarks') },
        { label: T.importChrome, click: run('importChrome') },
        { type: 'separator' },
        {
          id: 'bmbar', label: T.showBookmarksBar, type: 'checkbox', checked: marks.bar, accelerator: 'CmdOrCtrl+Shift+B',
          click: (item) => { marks.bar = item.checked; bookmarksChanged(); },
        },
      ],
    },
    {
      label: m.window,
      role: 'window',
      submenu: [
        { role: 'minimize', label: m.minimize },
        { role: 'togglefullscreen', label: m.fullScreen },
        { type: 'separator' },
        // 这两个快捷键在 tabKeys 里管, 菜单上只显示
        { label: m.nextTab, accelerator: 'Ctrl+Tab', registerAccelerator: false, click: run('nextTab') },
        { label: m.prevTab, accelerator: 'Ctrl+Shift+Tab', registerAccelerator: false, click: run('prevTab') },
        { id: 'split', label: T.split, type: 'checkbox', click: run('toggleSplit') },
        ...(mac ? [{ type: 'separator' }, { role: 'front', label: m.front }] : []),
      ],
    },
  ]);
}

// ---- 别的程序里点的链接、双击的网页文件, 在知新里打开 (设成默认浏览器以后就都这样) ----
let lastNormal = null; // 最后用过的平常窗口 (无痕窗口不放别处来的链接)
let ready = false;
const incoming = []; // 程序还没准备好时先记下来
function openIncoming(url) {
  if (!ready) {
    incoming.push(url);
    return;
  }
  const ctx = (lastNormal && windows.has(lastNormal.win.webContents.id) && lastNormal)
    || [...windows.values()].reverse().find((c) => !c.private);
  if (!ctx) {
    createWindow({ url });
    return;
  }
  addTab(ctx, url);
  if (ctx.win.isMinimized()) ctx.win.restore();
  ctx.win.show();
  ctx.win.focus();
}
app.on('open-url', (e, url) => {
  e.preventDefault();
  if (isWeb(url)) openIncoming(url);
});
app.on('open-file', (e, file) => {
  e.preventDefault();
  openIncoming(pathToFileURL(file).href);
});
// Windows 上点链接是再开一个知新、网址写在后面; 只留一个, 把网址交给已经开着的那个 (苹果电脑上直接开程序两次也一样)
const argUrls = (argv) => argv.slice(1).flatMap((a) => {
  if (isWeb(a) && /^https?:\/\//i.test(a)) return [a];
  if (/\.(html?|xhtml)$/i.test(a) && path.isAbsolute(a) && require('node:fs').existsSync(a)) return [pathToFileURL(a).href];
  return [];
});
const second = !SHOT && !app.requestSingleInstanceLock();
if (second) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    const urls = argUrls(argv);
    if (urls.length) urls.forEach(openIncoming);
    else if (lastNormal && windows.has(lastNormal.win.webContents.id)) lastNormal.win.focus();
    else createWindow();
  });
  if (!mac && !SHOT) argUrls(process.argv).forEach(openIncoming);
}

// 设成默认浏览器: 苹果电脑上系统会弹框问一次「要不要改」
const isDefault = () => app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https');
function setDefault() {
  app.setAsDefaultProtocolClient('http');
  app.setAsDefaultProtocolClient('https');
}

app.whenReady().then(() => {
  if (second) return;
  T = strings(app.getLocale(), process.platform);
  const ud = app.getPath('userData');
  adblock.init(jsonFile(path.join(ud, 'adblock.json'), {}));
  if (SHOT && (process.env.BROWSER_SHOT_URL || process.env.BROWSER_SHOT_TURTLE || process.env.BROWSER_SHOT_MONKEY)) {
    adblock.load(ud); // 查真网页时用真的名单 (存在测试的资料夹里)
  } else if (SHOT) {
    adblock.useRules('/zhixin-test-ad.\n##.zhixin-test-banner'); // 测试不从网上拿名单, 用两条自己的规则
    // 测试时不真的去搜 (连着搜几次就要验证是不是机器人)
    if (!process.env.BROWSER_SHOT_SEARCH && !process.env.BROWSER_SHOT_DDGMAIL && !process.env.BROWSER_SHOT_DUCKAI) adblock.setCancelAlso((u) => /^https?:\/\/(([^/]*\.)?duckduckgo\.com|search\.brave\.com|www\.google\.com|lens\.google\.com|www\.bing\.com|search\.yahoo\.com|([^/]*\.)?yandex\.com|www\.perplexity\.ai)\//i.test(u));
  } else {
    adblock.load(ud);
    danger.load({ file: path.join(ud, 'danger.json'), fetch: (u) => net.fetch(u) }); // 12 小时换新的
  }
  adblock.setGuard(dangerGuard);
  perms = createPerms(jsonFile(path.join(ud, 'permissions.json'), {}));
  trStore = jsonFile(path.join(ud, 'translate.json'), {});
  if (SHOT) {
    // 测试不下载模型: 假的翻译 (英文字前面加「译」), 中日韩的 [[ ]] 和 HTML 标签照样留着
    const fake = (t, html) => (html ? t.split(/(<[^>]+>)/) : [t]).map((p) => (p.startsWith('<') ? p : p.replace(/[A-Za-z]+/g, (w) => '译' + w))).join('');
    translator = {
      list: async () => {}, stop() {},
      languages: () => ({ from: ['en', 'fr', 'zh-Hans'], to: ['en', 'fr', 'zh-Hans'] }),
      can: (a, b) => !!a && !!b && a !== b && ['en', 'fr', 'zh-Hans'].includes(a) && ['en', 'fr', 'zh-Hans'].includes(b),
      ready: () => true,
      prepare: async () => {},
      run: async (_a, _b, items) => items.map((x) => fake(x.text, x.html)),
    };
  } else {
    // Mozilla 放模型的服务器不给报 Chrome 的浏览器下载 (回 406), 所以下载走一个单独的通道: 报知新自己的名字,
    // 只在内存里, 不带任何网站的登录信息
    const trNet = session.fromPartition('zhixin-translate-download');
    trNet.setUserAgent(`Zhixin/${app.getVersion()}`);
    translator = createTranslator({
      dir: path.join(ud, 'translate'),
      fetch: (u) => trNet.fetch(u),
      fork: (file) => utilityProcess.fork(file, [], { serviceName: 'Zhixin Translate' }),
      os: mac ? 'Darwin' : 'WINNT',
    });
    translator.list().catch(() => {}); // 能翻哪些语言 (一个星期看一次)
  }
  // 密码用系统的钥匙串加密 (Windows 上是系统给每个用户的加密); 测试时不碰钥匙串, 用个假的
  const crypt = SHOT
    ? { encrypt: (t) => Buffer.from('test:' + t), decrypt: (b) => b.toString().slice(5) }
    : { encrypt: (t) => safeStorage.encryptString(t), decrypt: (b) => safeStorage.decryptString(b) };
  pwds = createPasswords(jsonFile(path.join(ud, 'passwords.json'), {}), crypt);
  const duckStore = jsonFile(path.join(ud, 'duckmail.json'), {}, 0);
  duck = createDuckMail(duckStore, crypt, (u, o) => net.fetch(u, o));
  const favStore = jsonFile(path.join(ud, 'favorites.json'), {});
  const turtleStore = jsonFile(path.join(ud, 'turtle.json'), {}, 0);
  engineStore = jsonFile(path.join(ud, 'search.json'), {}, 0);
  bridgeStore = jsonFile(path.join(ud, 'tor-bridges.json'), {}, 0);
  fp = createFireproof(jsonFile(path.join(ud, 'fireproof.json'), {}, 0));
  forget = createFireproof(jsonFile(path.join(ud, 'forget.json'), {}, 0));
  elb = createElBlock(jsonFile(path.join(ud, 'elblock.json'), {}, 0));
  const torNet = session.fromPartition('zhixin-tor-download'); // 下载 tor 程序: 只在内存里, 不带网站的登录信息
  tor = createTor({
    dir: path.join(ud, 'tor'),
    fetch: (u) => torNet.fetch(u),
    onState: torChanged,
    bridges: () => bridgeStore.data,
    command: SHOT ? (port, c) => torTest(port, c) : null, // 测试时绝不下载、不跑真的 tor
  });
  turtle = createTurtle(turtleStore);
  const statStore = jsonFile(path.join(ud, 'blocked.json'), {}, 10000);
  favs = createFavorites(favStore);
  stats = createStats(statStore);
  setupSession(session.defaultSession, perms, true);
  WENGU_DIR = wengu.wenguDir(app);
  wenguSes = wengu.setupSession({ dir: WENGU_DIR, track: (s) => dl.track(s, downloadsChanged), grant });
  const histStore = jsonFile(path.join(ud, 'history.json'), {}, 3000);
  const markStore = jsonFile(path.join(ud, 'bookmarks.json'), {});
  sessionStore = jsonFile(path.join(ud, 'session.json'), {}, 0);
  hist = createHistory(histStore);
  marks = createBookmarks(markStore);
  // 退出前: 记下开着的标签, 没写完的都写进去
  app.on('before-quit', () => {
    saveSessionNow();
    quitting = true;
  });
  // 自动更新: 打包好的程序才查 (测试、开发时不查); 打开半分钟后查一次, 以后每 6 小时查一次
  let updater = null;
  if (!SHOT && app.isPackaged && (mac || process.platform === 'win32')) {
    const exe = app.getPath('exe');
    updater = createUpdater({
      fetch: (u, o) => net.fetch(u, o),
      version: app.getVersion(),
      appPath: mac ? path.resolve(exe, '..', '..', '..') : path.dirname(exe),
      // Windows 上放在程序自己的文件夹里: 在同一个盘上, 换的时候只是改名, 一下就好
      tmpDir: mac ? path.join(ud, 'update') : path.join(path.dirname(exe), '.zhixin-update'),
      badFile: path.join(ud, 'update-bad.json'),
    });
    const check = () => updater.check().catch(() => {});
    setTimeout(check, 30 * 1000);
    setInterval(check, 6 * 3600 * 1000);
  }
  app.on('will-quit', () => {
    duckStore.flush();
    trStore?.flush();
    translator?.stop();
    histStore.flush();
    markStore.flush();
    favStore.flush();
    turtleStore.flush();
    statStore.flush();
    sessionStore.flush();
    updater?.applyOnQuit(); // 下载好了新版本: 关掉以后换上, 下次打开就是新的
  });
  if (SHOT) console.log('语言', app.getLocale(), T.name);

  Menu.setApplicationMenu(buildMenu());
  // 已经是默认浏览器了, 菜单里这一项变灰
  const appMenu = mac && Menu.getApplicationMenu().items[0].submenu;
  if (appMenu) appMenu.on('menu-will-show', () => { appMenu.getMenuItemById('setDefault').enabled = !isDefault(); });
  for (const site of forget.list()) forgetSite(site); // 上次没来得及删的 (直接退出了): 在恢复标签以前删
  if (!SHOT) setInterval(() => sleepCheck().catch(() => {}), 60 * 1000); // 每分钟看一次内存紧不紧
  const last = SHOT ? [] : restoreSession(sessionStore.data);
  ready = true;
  const early = incoming.splice(0); // 是点了链接才打开的知新: 没有上次的标签就直接开那个链接
  const ctx = last[0] || createWindow(early.length ? { url: early.shift() } : {});
  early.forEach(openIncoming);
  if (SHOT) {
    require('./dev-shot.js')(SHOT, ctx, {
      go: (t) => go(ctx, t), commands, addTab, selectTab, closeTab, pageOf,
      splitTab, unsplit, swapSides, pinTab, reopenClosed, createWindow, windows, closed,
      pageMenu, popupMenu, openFind, toggleDownloads, dl, activeTab,
      hist: () => hist, marks: () => marks, chromeOpts, danger, translator: () => translator, startTr, stopTr, openTr, sessionData, restoreSession, saveSessionNow, panels: (c) => c.panels, bookmarksChanged,
      forgetGesture: (wc) => lastGesture.delete(wc), httpsUp, makePassword,
      adblock, perms: () => perms, fp: () => fp, elb: () => elb, pickElement, unblockEls, siteInfo, tor: () => tor, newTorCircuit, onionHeaders, forget: () => forget, forgetSweep, siteChange, sleepCheck, sleepTab, tabTitle, answerShare, setShareSources: (fn) => { shareSources = fn; }, setTorTest: (fn) => { torTest = fn; }, trFetchOf, openTor, torSes: () => torSes, openPrivate, privateSes: () => privateSes, pwds: () => pwds, consent, fire,
      isDefault, duck: () => duck, favs: () => favs, stats: () => stats, favsChanged, adblockReady: () => adblock.ready(),
      turtle: () => turtle, stateOf, wenguSes: () => wenguSes, searchEngine, setEngine: (k) => { engineStore.data.engine = k; }, suggestRows, mainMenuItems, mainMenu, closeMenu, mediaAction, duplicateTab, closeMany, openDuckAi, duckQuery, duckAsked,
    });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (!mac || SHOT) app.quit();
});
