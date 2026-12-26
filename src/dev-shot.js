// 只在测试时用 (苹果电脑): BROWSER_SHOT=<文件夹> npm start
// 自动走一遍: 首页、开几个标签、切换、拖动换位置、找回关掉的、分屏、很多标签、深色、找回关掉的窗口;
// 每步截一张窗口的图放进那个文件夹, 然后退出。
// 真的去 DuckDuckGo 搜只在 BROWSER_SHOT_SEARCH=1 时做 (连着搜几次就要验证是不是机器人)。
const { app, nativeTheme, Menu } = require('electron');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');

module.exports = async function shoot(dir, ctx, f) {
  const { win } = ctx;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const settle = async (c = ctx) => {
    await wait(500);
    for (let i = 0; i < 200 && c.tabs.some((t) => t.view.webContents.isLoading()); i++) await wait(100);
    await wait(1200);
  };
  const activeTabOf = () => ctx.tabs.find((t) => t.id === ctx.active);
  const where = () => ctx.tabs.indexOf(activeTabOf()) + 1;
  const order = () => ctx.tabs.map((t) => t.id).join(',');
  const urlOf = (t) => t.view.webContents.getURL().replace(/^file:.*\/ui\//, '');
  const bar = (js) => win.webContents.executeJavaScript(js);
  let failed = 0;
  const check = (what, ok, extra = '') => {
    if (!ok) failed++;
    console.log(`  ${ok ? '对' : '错!'}  ${what} ${extra}`);
  };
  const cap = async (name, c = ctx) => { // c: 截哪个窗口 (默认第一个)
    const addr = await c.win.webContents.executeJavaScript('addr.value');
    // 等工具栏、网页、开着的小框都画好 (测试窗口在后面时, 刚改了大小的小框要慢一点才画出来)
    const shown = Object.values(c.panels).filter((p) => p.shown).map((p) => p.view.webContents);
    await Promise.all([c.win.webContents, f.pageOf(c), ...shown].map((w) => painted(w).catch(() => {})));
    const id = c.win.getMediaSourceId().split(':')[1];
    try {
      execFileSync('screencapture', ['-x', '-o', `-l${id}`, path.join(dir, name)], { stdio: 'ignore' });
    } catch {
      // 屏幕锁着或睡着时系统截不了窗口, 就只截网页那一块
      const img = await f.pageOf(c).capturePage();
      fs.writeFileSync(path.join(dir, name.replace('.png', '-page.png')), img.toPNG());
      fs.writeFileSync(path.join(dir, name.replace('.png', '-bar.png')), (await c.win.webContents.capturePage()).toPNG()); // 工具栏也截一张
    }
    console.log(`${name}  第 ${where()}/${ctx.tabs.length} 个  地址栏: ${addr}`);
    if (process.env.BROWSER_SHOT_QUICK === name) app.exit(0); // BROWSER_SHOT_QUICK=<截图名>: 截到这张就停 (只想跑前面一部分时用)
  };
  const key = async (keyCode, modifiers) => {
    win.webContents.focus();
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await wait(400);
  };
  // 等小框画好了再点 (电脑忙时刚换的内容还没画出来, 点下去会被丢掉)
  // 在网页左上角点一下 (像真的人点了一下; 网页没点过就开的弹出窗口会被拦下)
  const poke = async (wc) => {
    wc.sendInputEvent({ type: 'mouseDown', x: 2, y: 2, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x: 2, y: 2, button: 'left', clickCount: 1 });
    await wait(150);
  };
  const painted = (wc) => wc.executeJavaScript(
    'new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(() => r(0))); setTimeout(() => r(0), 1000); })', true);
  // 在工具栏上按住鼠标拖 (从 a 拖到 b, 分几步走); 中途 mid() 截图用
  const mouseDrag = async (a, b, mid) => {
    const wc = win.webContents;
    wc.sendInputEvent({ type: 'mouseDown', x: a[0], y: a[1], button: 'left', clickCount: 1 });
    await wait(100);
    const n = 12;
    for (let i = 1; i <= n; i++) {
      const x = Math.round(a[0] + ((b[0] - a[0]) * i) / n);
      const y = Math.round(a[1] + ((b[1] - a[1]) * i) / n);
      wc.sendInputEvent({ type: 'mouseMove', x, y, button: 'left', modifiers: ['leftButtonDown'] });
      await wait(40);
    }
    if (mid) await mid();
    wc.sendInputEvent({ type: 'mouseUp', x: b[0], y: b[1], button: 'left', clickCount: 1 });
    await wait(600);
  };
  const hidePanelOf = (name) => {
    const p = ctx.panels[name];
    if (p?.shown) {
      p.view.setVisible(false);
      p.shown = false;
    }
  };
  const tabBox = (id) => bar(`(() => { const r = document.querySelector('.tab[data-id="${id}"]').getBoundingClientRect();
    return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), Math.round(r.width)]; })()`);

  win.on('close', () => console.log('窗口被关了'));
  app.on('before-quit', () => console.log('程序要退出'));

  // BROWSER_SHOT_MONKEY=1: 在真的网页上乱点一通 (只点网页里的链接、滚动、前进后退、开关标签、分屏、找字、放大、右键菜单),
  // 不填表、不点按钮; 看主程序有没有出错。BROWSER_SHOT_MONKEY_N 是一共做几步 (默认 150)
  if (process.env.BROWSER_SHOT_MONKEY) {
    const errs = [];
    process.on('uncaughtException', (e) => errs.push('主程序出错: ' + (e?.stack || e).toString().slice(0, 300)));
    process.on('unhandledRejection', (e) => errs.push('主程序没接住的错: ' + String(e?.stack || e).slice(0, 300)));
    const SITES = ['https://en.wikipedia.org/wiki/Turtle', 'https://zh.wikipedia.org/wiki/龜', 'https://developer.mozilla.org/en-US/docs/Web/HTML',
      'https://github.com/electron/electron', 'https://www.bbc.com/news', 'https://news.ycombinator.com/', 'https://www.gutenberg.org/',
      'https://www.npr.org/', 'https://www.nasa.gov/', 'https://stackoverflow.com/questions'];
    let seed = Number(process.env.BROWSER_SHOT_MONKEY_SEED) || Date.now() % 100000;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    console.log('乱点开始, 种子', seed);
    const live = () => ctx.tabs.filter((t) => !t.view.webContents.isDestroyed());
    const tab = () => f.activeTab(ctx);
    const wcNow = () => tab().view.webContents;
    // 网页里挑一个看得见的、同一个网站的链接点 (不点按钮、不填表)
    const clickLink = `(() => {
      const as = [...document.querySelectorAll('a[href]')].filter((a) => {
        const r = a.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight) return false;
        try { const u = new URL(a.href); return u.protocol.startsWith('http') && u.host === location.host && !/logout|signout|login|signin|delete|download/i.test(u.href); } catch { return false; }
      });
      if (!as.length) return null;
      const a = as[Math.floor(Math.random() * as.length)];
      const r = a.getBoundingClientRect();
      return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), a.href];
    })()`;
    const steps = {
      async open() { f.go(pick(SITES)); },
      async link() {
        const r = await wcNow().executeJavaScript(clickLink).catch(() => null);
        if (!r) return;
        const w = wcNow();
        const z = w.getZoomFactor();
        const button = rnd() < 0.15 ? 'middle' : 'left'; // 中键 = 开成新标签
        w.sendInputEvent({ type: 'mouseDown', x: Math.round(r[0] * z), y: Math.round(r[1] * z), button, clickCount: 1 });
        w.sendInputEvent({ type: 'mouseUp', x: Math.round(r[0] * z), y: Math.round(r[1] * z), button, clickCount: 1 });
      },
      async scroll() { wcNow().sendInputEvent({ type: 'mouseWheel', x: 300, y: 300, deltaX: 0, deltaY: -Math.round(rnd() * 2000) }); },
      async back() { f.commands.back(ctx); },
      async fwd() { f.commands.fwd(ctx); },
      async reload() { f.commands.reload(ctx); },
      async newTab() { f.addTab(ctx, rnd() < 0.5 ? undefined : pick(SITES)); },
      async closeTab() { if (ctx.tabs.length > 1) f.closeTab(ctx, ctx.active); },
      async switchTab() { f.selectTab(ctx, pick(ctx.tabs).id); },
      async reopen() { f.reopenClosed(); },
      async split() { const t = tab(); if (t.pair) f.unsplit(ctx, t); else if (!t.pinned) f.splitTab(ctx, pick(ctx.tabs)); },
      async swap() { if (tab().pair) f.swapSides(ctx, tab()); },
      async pin() { const t = pick(ctx.tabs); f.pinTab(ctx, t, !t.pinned); },
      async dup() { f.duplicateTab(ctx, tab()); },
      async find() { f.openFind(ctx); },
      async zoom() { f.commands[pick(['zoomIn', 'zoomOut', 'actualSize'])](ctx); },
      async menu() {
        const link = rnd() < 0.5 ? await wcNow().executeJavaScript(clickLink).catch(() => null) : null;
        f.pageMenu(ctx, tab(), { x: 100, y: 100, linkURL: link ? link[2] : '', linkText: link ? 'x' : '', srcURL: '', mediaType: 'none', mediaFlags: {}, isEditable: false,
          selectionText: rnd() < 0.5 ? 'turtle' : '', misspelledWord: '', dictionarySuggestions: [], frame: null, inputFieldType: 'none',
          editFlags: { canUndo: false, canRedo: false, canCut: true, canCopy: true, canPaste: true, canDelete: true, canSelectAll: true } });
      },
      async mainMenu() { f.mainMenuItems(ctx, null); },
      async stop() { f.commands.stop(ctx); },
      async home() { f.commands.home(ctx); },
      async history() { f.commands.history(ctx); },
    };
    const weights = { open: 6, link: 18, scroll: 8, back: 6, fwd: 3, reload: 2, newTab: 4, closeTab: 4, switchTab: 4, reopen: 2, split: 3, swap: 1, pin: 1, dup: 1, find: 1, zoom: 2, menu: 3, mainMenu: 1, stop: 1, home: 1, history: 1 };
    const bag = Object.entries(weights).flatMap(([k, n]) => Array(n).fill(k));
    try {
      win.showInactive();
      const N = Number(process.env.BROWSER_SHOT_MONKEY_N) || 150;
      for (let i = 1; i <= N; i++) {
        const name = pick(bag);
        try {
          await steps[name]();
        } catch (e) {
          errs.push(`第 ${i} 步 ${name} 出错: ${String(e?.stack || e).slice(0, 300)}`);
        }
        await wait(300 + Math.round(rnd() * 1200));
        if (i % 10 === 0) {
          for (let k = 0; k < 40 && ctx.tabs.some((t) => t.view.webContents.isLoading()); k++) await wait(250);
          const st = f.stateOf(ctx);
          const bad = ctx.tabs.length < 1 || !ctx.tabs.some((t) => t.id === ctx.active) || ctx.tabs.some((t) => t.pair && !ctx.tabs.find((x) => x.id === t.pair));
          if (bad) errs.push(`第 ${i} 步以后标签乱了: ${JSON.stringify(ctx.tabs.map((t) => [t.id, t.pair || 0, t.pinned ? 1 : 0]))} 选中 ${ctx.active}`);
          console.log(`第 ${i} 步 ${ctx.tabs.length} 个标签 地址栏 ${String(st.url).slice(0, 80)}`);
        }
        if (ctx.win.isDestroyed()) { errs.push('窗口没了'); break; }
      }
      await cap('monkey-end.png');
    } catch (e) {
      errs.push('测试出错 ' + String(e?.stack || e));
    }
    for (const e of errs) console.log('错!', e);
    console.log(errs.length ? `有 ${errs.length} 处出错` : '全部对');
    app.quit();
    return;
  }

  // BROWSER_SHOT_URL=网址: 用真的拦截名单打开一个真的网页, 每 5 秒看一次视频在不在放、拦了哪些请求 (查 YouTube 黑屏用), 别的检查都不跑
  if (process.env.BROWSER_SHOT_URL) {
    try {
      const ses = f.pageOf(ctx).session;
      for (let i = 0; i < 60 && !f.adblockReady(); i++) await wait(500);
      console.log('拦截名单好了吗:', f.adblockReady());
      ses.webRequest.onErrorOccurred({ urls: ['<all_urls>'] }, (d) => {
        if (/BLOCKED_BY_CLIENT/.test(d.error)) console.log('拦下:', d.resourceType, d.url.slice(0, 140));
      });
      f.pageOf(ctx).on('console-message', (e) => {
        if (e.level === 'error' || e.level === 'warning') console.log('网页报错:', String(e.message).slice(0, 300), (e.sourceId || '').slice(0, 80), e.lineNumber);
      });
      win.showInactive();
      const pv = /^player:(.+)$/.exec(process.env.BROWSER_SHOT_URL); // player:视频编号 = 用乌龟播放器开
      if (pv) f.pageOf(ctx).loadURL(require('node:url').pathToFileURL(path.join(__dirname, 'ui', 'player.html')).href + '?v=' + pv[1]);
      else f.go(process.env.BROWSER_SHOT_URL);
      await settle();
      await wait(1500);
      console.log('打开后的网址:', f.pageOf(ctx).getURL(), '.onion 版:', ctx.tabs.find((t) => t.id === ctx.active)?.onion || '没有');
      const look = `(() => { const v = document.querySelector('video'); if (!v) return 'no video';
        const q = v.getVideoPlaybackQuality();
        return JSON.stringify({ t: +v.currentTime.toFixed(1), dur: +(v.duration || 0).toFixed(0), rs: v.readyState, paused: v.paused, w: v.videoWidth, err: v.error && (v.error.code + ' ' + v.error.message),
          frames: q.totalVideoFrames, dropped: q.droppedVideoFrames, ad: !!document.querySelector('.ad-showing'), src: (v.currentSrc || '').slice(0, 30),
          player: (document.querySelector('#movie_player')?.className || '').slice(0, 200), err2: (document.querySelector('.ytp-error')?.innerText || '').slice(0, 200),
          enforce: !!document.querySelector('ytd-enforcement-message-view-model'), adp: typeof window.ytInitialPlayerResponse?.adPlacements }); })()`;
      for (let i = 0; i < Number(process.env.BROWSER_SHOT_URL_N || 6); i++) {
        await wait(5000);
        let res = 'no video';
        for (const fr of f.pageOf(ctx).mainFrame.framesInSubtree) {
          const r = await fr.executeJavaScript(look).catch((e) => '出错 ' + e.message);
          if (r !== 'no video') { res = (fr === f.pageOf(ctx).mainFrame ? '' : '[小框] ') + r; break; }
        }
        console.log(`第 ${(i + 1) * 5} 秒:`, res);
        if (i % 2 === 1) await cap(`real-${i}.png`);
      }
    } catch (e) {
      console.error('测试出错', e);
    }
    app.quit();
    return;
  }

  // ---- 温故 (装在知新里): 新标签页的入口和要复习几张、点进去、工具栏按钮、外面的链接开在平常的标签、
  // 平常的网页打不开温故、地址栏去别的网页、一键删除不碰温故的卡片、无痕窗口没有温故 ----
  // 用的是旁边温故仓库里真的文件, 存的东西在测试的资料夹里
  async function wenguChecks() {
    const { session, dialog } = require('electron');
    const T = require('./ui/strings.js')(app.getLocale(), process.platform);
    const wsite = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><title>外面 ${req.url}</title><p>外面的网页`);
    });
    await new Promise((r) => wsite.listen(0, '127.0.0.1', r));
    const wb = `http://127.0.0.1:${wsite.address().port}`;
    const homeWc = () => f.pageOf(ctx);
    const wses = f.wenguSes();
    f.commands.newTab(ctx);
    await settle();
    const entry = () => homeWc().executeJavaScript(`(() => { const b = document.getElementById('wengu');
      return { shown: !b.hidden && b.offsetHeight > 0, text: b.textContent }; })()`);
    const e1 = await entry();
    check('温故: 新标签页上有入口, 只写「温故」', e1.shown && e1.text === T.wengu, JSON.stringify(e1));
    await cap('w1-wengu-home.png');
    const nTabs = ctx.tabs.length;
    const homeTab = activeTabOf();
    await homeWc().executeJavaScript(`document.getElementById('wengu').click()`);
    await settle();
    let wt = activeTabOf();
    const wwc = () => wt.view.webContents;
    check('点了: 在这个标签里开温故 (标签数不变、位置不变)', wt !== homeTab && wt.wengu && ctx.tabs.length === nTabs
      && wwc().getURL() === 'wengu://app/' && ctx.tabs.indexOf(wt) === nTabs - 1, wwc().getURL());
    check('温故用单独的存储', wwc().session !== session.defaultSession && wwc().session === wses);
    const fresh = await wwc().executeJavaScript('document.body.innerText');
    check('温故首页 (还没卡片): 叫人连上网页版的仓库', fresh.includes('连上网页版用的仓库'), fresh.slice(0, 120).replace(/\n/g, ' '));
    await cap('w0-wengu-empty.png');
    // 扫码连接: 假的摄像头放一张二维码 (测试不碰真的摄像头), 先放不是温故的, 再放温故的连接二维码 (假仓库假密钥, 不点「连接」)
    {
      const { pathToFileURL } = require('node:url');
      const { qrMatrix } = await import(pathToFileURL(path.join(require('./wengu.js').wenguDir(app), 'js', 'qr.js')).href);
      const camFile = path.join(process.env.BROWSER_SHOT, 'fake-camera.y4m');
      const writeCam = (text) => { // 640x480 一帧: 白底黑格, 放在正中间 (text 空就只有白底)
        const m = text ? qrMatrix(text) : [];
        const W = 640, H = 480, k = Math.floor((H * 0.8) / (m.length + 8));
        const y = Buffer.alloc(W * H, 235);
        const x0 = Math.floor((W - m.length * k) / 2), y0 = Math.floor((H - m.length * k) / 2);
        m.forEach((row, r) => row.forEach((dark, c) => {
          if (!dark) return;
          for (let dy = 0; dy < k; dy++) y.fill(16, (y0 + r * k + dy) * W + x0 + c * k, (y0 + r * k + dy) * W + x0 + (c + 1) * k);
        }));
        // 先写到旁边再换过去: 假摄像头正读着的时候不会读到写了一半的文件 (全部检查里偶尔「打不开摄像头」)
        fs.writeFileSync(camFile + '.new', Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F30:1 Ip A1:1 C420jpeg\nFRAME\n`), y, Buffer.alloc((W * H) / 2, 128)]));
        fs.renameSync(camFile + '.new', camFile);
      };
      const wjs = (c) => wwc().executeJavaScript(c);
      await wjs(`location.hash = '#/sync'`);
      await wait(600);
      check('温故同步页 (还没连上): 有「扫码连接」', (await wjs(`!!document.querySelector('.scan-btn')`)) === true);
      writeCam('https://example.com/');
      await wjs(`document.querySelector('.scan-btn').click()`);
      let m1 = '';
      for (let i = 0; i < 40 && !m1; i++) { await wait(200); m1 = await wjs(`document.querySelector('dialog[open] .sync-msg')?.textContent || ''`); }
      check('扫到别的二维码: 写着不是温故的', m1 === '不是温故的二维码', m1);
      await cap('w0-wengu-scan.png');
      await wjs(`document.querySelector('dialog[open]').close()`);
      await wait(300);
      const cdata = Buffer.from(JSON.stringify({ r: 'someone/wengu-data', t: 'github_pat_zxtest' })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      writeCam(`https://someone.github.io/wengu/#/sync/connect/${cdata}`);
      await wjs(`document.querySelector('.scan-btn').click()`);
      let h1 = '';
      for (let i = 0; i < 40 && !h1.startsWith('#/sync/connect'); i++) { await wait(200); h1 = await wjs('location.hash'); }
      await wait(300);
      const t1 = await wjs('document.body.innerText');
      // 温故打开连接页后自己把密钥从网址里拿掉 (只剩 #/sync/connect)
      check('扫到温故的连接二维码: 到连接页 (要点「连接」才连), 摄像头关了', h1.startsWith('#/sync/connect') && !h1.includes('zxtest') && t1.includes('someone/wengu-data')
        && (await wjs(`!document.querySelector('dialog[open]')`)) === true, h1.slice(0, 40) + ' ' + t1.slice(0, 80).replace(/\n/g, ' '));
      await cap('w0-wengu-scanned.png');
      await wjs(`location.hash = '#/'`);
      await wait(400);
      writeCam(''); // 换回没有二维码的 (要权限那几项检查还要用摄像头)
    }
    // 放 30 张新卡片 (用温故自己的程序存), 再打开
    await wwc().executeJavaScript(`Promise.all([import('/js/store.js'), import('/js/plan.js')]).then(([s, p]) => {
      const cards = Array.from({ length: 30 }, (_, i) => s.makeCard('w' + i, 'd' + i));
      const set = s.makeSet({ title: '测试单词', cards, plan: p.cleanPlan({ on: true, perDay: 12 }) });
      localStorage.setItem(s.KEY, JSON.stringify(s.cleanData({ sets: [set] })));
      return true; })`);
    wwc().reload();
    await settle();
    const look = await wwc().executeJavaScript(`({ app: window.wenguApp && window.wenguApp.platform, logo: !!document.querySelector('.logo'),
      zhixin: typeof window.zhixin, text: document.body.innerText })`);
    check('温故的程序跑起来了、知道自己在知新里', look.app === 'zhixin' && look.logo && look.zhixin === 'undefined' && look.text.includes('测试单词'),
      JSON.stringify(look).slice(0, 200));
    const st = f.stateOf(ctx);
    const tabInfo = st.tabs.find((x) => x.id === wt.id);
    check('标签上: 温故、温故的图标; 地址栏空着、没有星星', tabInfo.title === '温故' && /^data:image\/svg/.test(tabInfo.icon || '') && st.url === '' && !st.starable
      && (await bar('addr.value')) === '', JSON.stringify({ ...tabInfo, icon: (tabInfo.icon || '').slice(0, 30) }));
    await cap('w2-wengu-app.png');
    await wwc().executeJavaScript(`location.hash = '#/read'`);
    await settle();
    check('温故里换页: 还在这个标签、能后退', wwc().getURL() === 'wengu://app/#/read' && wwc().navigationHistory.canGoBack());
    await cap('w3-wengu-read.png');
    // 温故的公共卫生: 让电脑找数在后台 (Worker) 算, 在 wengu:// 里也要能用
    {
      const wjs = (c) => wwc().executeJavaScript(c);
      await wjs(`location.hash = '#/health/school'`);
      await settle();
      await wjs(`[...document.querySelectorAll('.health-chips .chip')].find((b) => b.textContent === '简单模型').click(); 0`);
      await wait(300);
      await wjs(`document.querySelector('.school-fit button').click(); 0`);
      let fit = '';
      for (let i = 0; i < 50 && !fit.includes('最合适'); i++) {
        await wait(200);
        fit = await wjs(`document.querySelector('.school-fit .epi-compare:not([hidden])')?.textContent || ''`);
      }
      const r0 = await wjs(`document.querySelector('.epi-num strong')?.textContent || ''`);
      check('温故的公共卫生: 让电脑找最合适的数 (后台算) 能用', fit.includes('最合适') && r0 === '3.8', `${fit} R0 ${r0}`);
      await cap('w3-wengu-health.png');
    }

    // 工具栏的温故按钮: 这个窗口里开着温故就换过去
    f.commands.newTab(ctx);
    await settle();
    const n2 = ctx.tabs.length;
    await bar(`document.getElementById('wengu').click()`);
    await settle();
    check('工具栏按钮: 换到开着的温故, 不多开', activeTabOf() === wt && ctx.tabs.length === n2);

    // 温故里点外面的链接: 开在右边的平常标签; 温故还在
    await wwc().executeJavaScript(`(() => { const a = document.createElement('a'); a.href = '${wb}/new'; a.target = '_blank'; document.body.append(a); a.click(); a.remove(); })()`);
    await settle();
    let nt = ctx.tabs[ctx.tabs.indexOf(wt) + 1];
    check('温故里点外面的链接 (新窗口): 右边的平常标签', !!nt && !nt.wengu && nt.view.webContents.session === session.defaultSession
      && nt.view.webContents.getURL() === wb + '/new' && wwc().getURL().startsWith('wengu://app/'));
    await wwc().executeJavaScript(`(() => { const a = document.createElement('a'); a.href = '${wb}/same'; document.body.append(a); a.click(); a.remove(); })()`);
    await settle();
    nt = ctx.tabs[ctx.tabs.indexOf(wt) + 1];
    check('温故里点外面的链接 (这一页): 也开成右边的平常标签, 温故不走', !!nt && !nt.wengu && nt.view.webContents.getURL() === wb + '/same'
      && wwc().getURL().startsWith('wengu://app/'));

    // 平常的网页打不开温故
    const nwc = nt.view.webContents;
    const before = ctx.tabs.length;
    await nwc.executeJavaScript(`location.href = 'wengu://app/'; window.open('wengu://app/#/sync'); 1`).catch(() => {});
    await settle();
    check('平常的网页打不开温故', nwc.getURL() === wb + '/same' && ctx.tabs.length === before && ctx.tabs.filter((t) => t.wengu).length === 1);
    const peek = await nwc.executeJavaScript(`fetch('wengu://app/index.html').then(() => '拿到了', () => '拿不到')`).catch(() => '拿不到');
    check('平常的网页也读不到温故的文件', peek === '拿不到', peek);

    // 在温故的标签里从地址栏去别的网页: 原地换成平常的标签, 温故能找回来
    f.selectTab(ctx, wt.id);
    const at = ctx.tabs.indexOf(wt);
    f.go(wb + '/typed');
    await settle();
    const gone = activeTabOf();
    check('温故里在地址栏打网址: 原地换成平常的标签', !gone.wengu && ctx.tabs.indexOf(gone) === at && gone.view.webContents.getURL() === wb + '/typed'
      && !ctx.tabs.includes(wt));
    f.reopenClosed();
    await settle();
    wt = activeTabOf();
    check('找回关掉的标签: 温故回来了', wt.wengu && wwc().getURL().startsWith('wengu://app/'));
    f.commands.home(ctx);
    await settle();
    check('温故里点首页按钮: 换成新标签页', !activeTabOf().wengu && urlOf(activeTabOf()) === 'home.html');
    f.reopenClosed();
    await settle();
    wt = activeTabOf();

    // 下次打开接着上次: 温故的标签也记着
    const sd = f.sessionData();
    check('记着开着的温故标签', JSON.stringify(sd).includes('wengu://app/'));

    // 一键删除: 平常网页的东西都清掉, 温故的卡片还在
    const realBox = dialog.showMessageBox;
    dialog.showMessageBox = async () => ({ response: 0 });
    await f.fire(ctx);
    dialog.showMessageBox = realBox;
    await settle();
    f.commands.wengu(ctx);
    await settle();
    const after = await f.pageOf(ctx).executeJavaScript('document.body.innerText').catch(() => '');
    check('一键删除: 温故的卡片还在', activeTabOf().wengu && after.includes('测试单词'));

    // 无痕窗口: 没有温故 (工具栏按钮、新标签页的入口都没有)
    f.openPrivate();
    const pctx = [...f.windows.values()].find((c) => c.private);
    await settle(pctx);
    const pHas = await pctx.win.webContents.executeJavaScript(`document.getElementById('wengu').hidden`);
    const pEntry = await f.pageOf(pctx).executeJavaScript(`document.getElementById('wengu').hidden`);
    check('无痕窗口: 没有温故按钮和入口', pHas === true && pEntry === true);
    pctx.win.close();
    await wait(500);
    wsite.close();
  }

  // 防指纹: 两个假网站读画布、声音、CPU 核数, 看是不是每个网站不一样、同一个网站读两次一样、图看不出变化
  async function fpChecks(sitePort) {
    const os = require('os');
    const { session: S2 } = require('electron');
    const FP_PAGE = '<!doctype html><meta charset="utf-8"><title>fp</title><h1>fp</h1>';
    // 别的网站来的脚本写 Cookie (一年): 最多留 7 天; 网站自己写的照旧
    const YEAR = 'Date.now() + 365 * 864e5';
    const COOKIE_3P = `document.cookie = 'trk=1; max-age=31536000; path=/';
      document.cookie = 'trk3=1; expires=' + new Date(${YEAR}).toUTCString() + '; path=/';
      document.cookie = 'trks=1; path=/';
      window.p3 = window.cookieStore ? cookieStore.set({ name: 'trk2', value: '1', expires: ${YEAR} }) : Promise.resolve();`;
    const COOKIE_PAGE = `<!doctype html><meta charset="utf-8"><title>cookie</title><script src="https://fp-b.test/3p.js"></script>
      <script>document.cookie = 'own=1; expires=' + new Date(${YEAR}).toUTCString() + '; path=/'; document.cookie = 'own2=1; max-age=31536000; path=/';</script>`;
    // 后台小程序里画一块颜色、读出来, 报回核数和像素 (跟网页里读的比)
    const PIX = `const px = () => { const c = new OffscreenCanvas(100, 100); const x = c.getContext('2d'); x.fillStyle = 'rgb(10,20,30)'; x.fillRect(0, 0, 100, 100);
      const d = x.getImageData(0, 0, 100, 100).data; let changed = 0, hash = 0;
      for (let i = 0; i < d.length; i++) hash = (Math.imul(hash, 31) + d[i]) | 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] !== 10 || d[i + 1] !== 20 || d[i + 2] !== 30) changed++;
      return { cores: navigator.hardwareConcurrency, changed, hash }; };`;
    const WORKER_CODE = `${PIX} onmessage = () => postMessage(px());`;
    const SHARED_CODE = `let n = 0; ${PIX} onconnect = (e) => { n++; const p = e.ports[0]; p.onmessage = () => p.postMessage({ n, ...px() }); };`;
    const SW = `${PIX}
      self.addEventListener('install', () => self.skipWaiting());
      self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
      self.addEventListener('message', (e) => e.source.postMessage(px()));`;
    const handle = (ses) => ses.protocol.handle('https', (req) => {
      const u = new URL(req.url);
      if (!/^fp-[ab]\.test$/.test(u.hostname)) return ses.fetch(req, { bypassCustomProtocolHandlers: true });
      if (u.pathname === '/sw.js') return new Response(SW, { headers: { 'content-type': 'text/javascript' } });
      if (u.pathname === '/3p.js') return new Response(COOKIE_3P, { headers: { 'content-type': 'text/javascript' } });
      if (u.pathname === '/cookie') return new Response(COOKIE_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      return new Response(FP_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    });
    handle(S2.defaultSession);
    const READ = `(async () => {
      const hash = (s) => { let x = 0; for (let i = 0; i < s.length; i++) x = (Math.imul(x, 31) + s.charCodeAt(i)) | 0; return x; };
      const c = document.createElement('canvas'); c.width = 200; c.height = 50;
      const x = c.getContext('2d'); x.fillStyle = '#f60'; x.font = '16px sans-serif'; x.fillText('知新 Zhixin', 4, 30);
      const url = hash(c.toDataURL());
      const c2 = document.createElement('canvas'); c2.width = 100; c2.height = 100;
      const x2 = c2.getContext('2d'); x2.fillStyle = 'rgb(10,20,30)'; x2.fillRect(0, 0, 100, 100);
      const d = x2.getImageData(0, 0, 100, 100).data;
      let changed = 0, maxDiff = 0;
      for (let i = 0; i < d.length; i += 4) { const df = Math.max(Math.abs(d[i] - 10), Math.abs(d[i + 1] - 20), Math.abs(d[i + 2] - 30)); if (df) changed++; maxDiff = Math.max(maxDiff, df); }
      const ac = new OfflineAudioContext(1, 4410, 44100); const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = 1000;
      o.connect(ac.destination); o.start(); const buf = await ac.startRendering();
      const sumOf = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i]); return s; };
      const sum = sumOf(buf.getChannelData(0)); const sum2 = sumOf(buf.getChannelData(0));
      let renderer = 'none';
      try { const g = document.createElement('canvas').getContext('webgl'); const ext = g && g.getExtension('WEBGL_debug_renderer_info'); renderer = ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null; } catch {}
      const f = HTMLCanvasElement.prototype.toDataURL;
      // 网页里同样一块颜色的像素 (后台小程序里读的要跟这个一样)
      ${PIX}
      const page = px();
      const ask = (w, port = w) => new Promise((res) => { const t = setTimeout(() => res('超时'), 5000); port.onmessage = (e) => { clearTimeout(t); res(e.data); }; port.postMessage(1); });
      const workerCode = ${JSON.stringify(WORKER_CODE)};
      const blobUrl = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
      const blobW = await ask(new Worker(blobUrl));
      const dataW = await ask(new Worker('data:text/javascript,' + encodeURIComponent(workerCode)));
      // SharedWorker: 同一个网址开两次还是同一个 (没被弄坏)
      const sharedCode = ${JSON.stringify(SHARED_CODE)};
      const sUrl = URL.createObjectURL(new Blob([sharedCode], { type: 'text/javascript' }));
      new SharedWorker(sUrl).port.start();
      const s2 = new SharedWorker(sUrl);
      const sharedW = await ask(null, s2.port);
      let swW = '没有';
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        await navigator.serviceWorker.ready;
        swW = await new Promise((res) => { const t = setTimeout(() => res('超时'), 5000);
          navigator.serviceWorker.addEventListener('message', (e) => { clearTimeout(t); res(e.data); }, { once: true });
          (reg.active || reg.waiting || reg.installing).postMessage(1); });
        await reg.unregister();
      } catch (e) { swW = '出错 ' + e.message; }
      // 抢先拿小框里没换过的 toDataURL
      const fr = document.createElement('iframe'); document.body.appendChild(fr);
      const viaFrame = hash(fr.contentWindow.HTMLCanvasElement.prototype.toDataURL.call(c));
      await new Promise((r) => setTimeout(r, 300)); // 过一会再拿一次: 不能换两遍 (翻两次等于没翻)
      const viaFrame2 = hash(fr.contentWindow.HTMLCanvasElement.prototype.toDataURL.call(c));
      const sd = document.createElement('iframe'); sd.srcdoc = '<p>x</p>'; document.body.appendChild(sd);
      await new Promise((r) => { sd.onload = r; setTimeout(r, 2000); });
      const viaSrcdoc = hash(sd.contentWindow.HTMLCanvasElement.prototype.toDataURL.call(c));
      const ts = Function.prototype.toString;
      const prints = ts.call(HTMLCanvasElement.prototype.toDataURL) + '|' + ts.call(ts) + '|' + ts.call(Object.getOwnPropertyDescriptor(Navigator.prototype, 'hardwareConcurrency').get);
      fr.remove(); sd.remove();
      await new Promise((r) => { if (speechSynthesis.getVoices().length) return r(); speechSynthesis.onvoiceschanged = r; setTimeout(r, 1500); });
      const vs = speechSynthesis.getVoices();
      const vl = vs[vs.length - 1];
      return { url, changed, maxDiff, sum, sum2, cores: navigator.hardwareConcurrency, sw: screen.width, iw: innerWidth, renderer,
        langs: [...navigator.languages], mem: navigator.deviceMemory, vn: vs.length, vlast: vl ? [vl.name, vl.default, vl instanceof SpeechSynthesisVoice, vl.lang] : null,
        native: Function.prototype.toString.call(f).includes('[native code]') && f.name === 'toDataURL' && f.length === 0,
        page, blobW, dataW, sharedW, swW, viaFrame, viaFrame2, viaSrcdoc, prints,
        mmIw: matchMedia('(device-width: ' + innerWidth + 'px)').matches, mmReal: matchMedia('(device-width: __REALSW__px)').matches };
    })()`;
    const readOn = async (c, url) => {
      const t = f.addTab(c, url);
      await settle(c);
      const r = await t.view.webContents.executeJavaScript(READ.replace('__REALSW__', String(realSw)), true);
      f.closeTab(c, t.id);
      f.closed.splice(-1);
      return r;
    };
    const realSw = require('electron').screen.getPrimaryDisplay().size.width;
    const a1 = await readOn(ctx, 'https://fp-a.test/');
    const a2 = await readOn(ctx, 'https://fp-a.test/');
    const b1 = await readOn(ctx, 'https://fp-b.test/');
    const cores = os.cpus().length;
    check('防指纹: 两个网站读到的画布、声音不一样', a1.url !== b1.url && a1.sum !== b1.sum, JSON.stringify([a1.url, b1.url, a1.sum, b1.sum]));
    check('防指纹: 同一个网站读两次一样 (网站不会坏)', a1.url === a2.url && a1.sum === a2.sum && a1.sum === a1.sum2 && a1.changed === a2.changed);
    check('防指纹: 图看不出来 (只有少数像素差 1)', a1.maxDiff === 1 && a1.changed > 50 && a1.changed < 1000, `${a1.changed} 个像素`);
    check('防指纹: CPU 核数报 2 到真的之间, 换掉的函数看着还是原来的', a1.cores >= 2 && a1.cores <= cores && a1.native, `${a1.cores} / ${cores}`);
    const same = (w) => w && w.hash === a1.page.hash && w.cores === a1.cores && w.changed > 50;
    check('防指纹: 网页临时开的后台小程序 (blob、data) 里也掺, 跟网页一样', a1.page.changed > 50 && same(a1.blobW) && same(a1.dataW), JSON.stringify([a1.page, a1.blobW, a1.dataW]));
    check('防指纹: SharedWorker 也掺, 同一个网址开两次还是同一个', same(a1.sharedW) && a1.sharedW.n === 2, JSON.stringify(a1.sharedW));
    check('防指纹: service worker 里也掺, 跟网页一样', same(a1.swW), JSON.stringify(a1.swW));
    check('防指纹: 从空白小框里抢先拿原来的 toDataURL 也是掺过的 (不会换两遍)', a1.viaFrame === a1.url && a1.viaFrame2 === a1.url && a1.viaSrcdoc === a1.url,
      JSON.stringify([a1.viaFrame, a1.viaFrame2, a1.viaSrcdoc, a1.url]));
    check('防指纹: 换掉的功能打印出来跟原来一模一样', a1.prints === 'function toDataURL() { [native code] }|function toString() { [native code] }|function get hardwareConcurrency() { [native code] }', a1.prints);
    // 网站设置里关了拦截: 这个网站不掺
    f.adblock.setPaused('https://fp-a.test/', true);
    const raw = await readOn(ctx, 'https://fp-a.test/');
    f.adblock.setPaused('https://fp-a.test/', false);
    check('防指纹: 网站设置里关了拦截的网站不掺', raw.changed === 0 && raw.url !== a1.url && raw.cores === cores
      && raw.blobW.changed === 0 && raw.swW.changed === 0, JSON.stringify(raw));
    check('防指纹: 语言只给第一个 (电脑上还设了哪些不给), 内存报 4 到真的之间', a1.langs.length === 1 && a1.langs[0] === raw.langs[0]
      && [4, 8, 16, 32].includes(a1.mem) && a1.mem <= Math.max(4, raw.mem),
      JSON.stringify([a1.langs, raw.langs, a1.mem, raw.mem]));
    check('防指纹: 朗读的声音多一个假的, 看着跟真的一样', a1.vn === 0 || (a1.vn === raw.vn + 1 && a1.vlast[1] === false && a1.vlast[2] === true
      && !raw.vlast?.[0]?.startsWith?.(a1.vlast[0]) && /^[A-Z][a-z]+$/.test(a1.vlast[0])), JSON.stringify([a1.vn, raw.vn, a1.vlast, raw.vlast]));
    {
      f.go('https://fp-a.test/cookie');
      await settle();
      await f.pageOf(ctx).executeJavaScript('window.p3', true).catch(() => {});
      await wait(300);
      const ck = await S2.defaultSession.cookies.get({ url: 'https://fp-a.test/' });
      const life = (n) => { const c = ck.find((x) => x.name === n); return c ? (c.expirationDate ? Math.round(c.expirationDate - Date.now() / 1000) : 'session') : null; };
      const WEEK = 7 * 24 * 3600;
      const near = (v, want) => typeof v === 'number' && Math.abs(v - want) < 120;
      const lives = ['trk', 'trk3', 'trk2', 'trks', 'own', 'own2'].map((n) => `${n}=${life(n)}`).join(' ');
      check('别的网站来的脚本写的 Cookie 最多留 7 天 (max-age、expires、cookieStore 都是), 没写多久的不动', near(life('trk'), WEEK) && near(life('trk3'), WEEK)
        && near(life('trk2'), WEEK) && life('trks') === 'session', lives);
      check('网站自己的脚本写的 Cookie 照旧 (一年)', near(life('own'), 365 * 86400) && near(life('own2'), 365 * 86400), lives);
      check('换掉的 Cookie 写法看着跟原来一样', (await f.pageOf(ctx).executeJavaScript(`Object.getOwnPropertyDescriptor(Document.prototype, 'cookie').set.toString()`)) === 'function set cookie() { [native code] }');
      for (const c of ck) await S2.defaultSession.cookies.remove('https://fp-a.test/', c.name);
    }
    // Tor 窗口: 最严那档
    const tlog = path.join(os.tmpdir(), `zhixin-fake-tor-fp-${process.pid}.log`);
    fs.writeFileSync(tlog, '');
    f.setTorTest((port) => [process.execPath, [path.join(__dirname, '..', 'test', 'fake-tor.js'), String(port), String(sitePort), tlog, 'ok'],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }]);
    await f.openTor(null, { newWindow: true });
    const tc = [...f.windows.values()].find((c) => c.tor);
    for (let i = 0; i < 40 && f.tor().state().status !== 'ready'; i++) await wait(150);
    await settle(tc);
    handle(f.torSes());
    const t1 = await readOn(tc, 'https://fp-a.test/');
    check('防指纹: Tor 窗口最严 (核数 2、不给显卡名字、屏幕报成窗口大小), 跟平常窗口读到的也不一样',
      t1.cores === 2 && t1.renderer === null && t1.sw === t1.iw && t1.url !== a1.url && t1.maxDiff === 1, JSON.stringify(t1));
    check('防指纹: Tor 窗口里后台小程序也是最严那档, 问屏幕多宽 (matchMedia) 也报窗口大小',
      t1.blobW.cores === 2 && t1.swW.cores === 2 && t1.mmIw === true && (realSw === t1.iw || t1.mmReal === false), JSON.stringify([t1.blobW, t1.swW, t1.mmIw, t1.mmReal, realSw]));
    tc.win.close();
    await wait(800);
    f.setTorTest(() => { throw new Error('测试时不跑真的 tor'); });
    fs.rmSync(tlog, { force: true });
    S2.defaultSession.protocol.unhandle('https');
    for (const x of f.hist().list({ q: 'fp-', limit: 50 }).items) f.hist().remove(x.id);
    await settle();
  }

  // 网站要共享屏幕: 知新自己的选择小框 (测试时不用系统的), 挑标签页共享; 取消、换标签、网页换了都算不共享
  async function shareChecks() {
    const T = require('./ui/strings.js')(app.getLocale(), process.platform);
    const { nativeImage, session: S6 } = require('electron');
    S6.defaultSession.protocol.handle('https', (req) => (new URL(req.url).hostname.endsWith('share.test')
      ? new Response(`<title>${new URL(req.url).hostname}</title><h1>${new URL(req.url).hostname}</h1><p id="c"></p><script>setInterval(() => { c.textContent = Date.now(); }, 50)</script>`, { headers: { 'content-type': 'text/html' } })
      : S6.defaultSession.fetch(req, { bypassCustomProtocolHandlers: true })));
    f.setShareSources(async () => [ // 假的 (真的苹果会问录屏权限)
      { id: 'window:7:0', name: '假的窗口', thumbnail: nativeImage.createEmpty() },
      { id: 'screen:1:0', name: 'Screen 1', thumbnail: nativeImage.createEmpty() },
    ]);
    const sh0 = f.activeTab(ctx);
    const sa = f.addTab(ctx, 'https://a.share.test/');
    await settle();
    const sb = f.addTab(ctx, 'https://b.share.test/', { background: true });
    await settle();
    f.selectTab(ctx, sa.id);
    await settle();
    const pjs = (js) => sa.view.webContents.executeJavaScript(js, true);
    const shareP = () => f.panels(ctx).share;
    const shareJs = (js) => shareP().view.webContents.executeJavaScript(js);
    const startShare = async () => {
      await pjs(`window.sh = null; window.shareN = (window.shareN || 0) + 1; { const n = window.shareN;
        navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).then((s) => { window.st = s; if (n === window.shareN) window.sh = 'ok:' + s.getVideoTracks().length + ':' + s.getAudioTracks().length; },
          (e) => { if (n === window.shareN) window.sh = 'err:' + e.name; }); } 0`);
      for (let i = 0; i < 40 && !(shareP()?.shown && (await shareJs(`document.querySelectorAll('.item').length`).catch(() => 0))); i++) await wait(150);
    };
    const result = async () => {
      let r = null;
      for (let i = 0; i < 60 && !(r = await pjs('window.sh').catch(() => null)); i++) await wait(150);
      return r;
    };
    const denied = (r) => /^err:(NotAllowedError|AbortError)$/.test(r || ''); // 不给的时候 Electron 报 AbortError
    await startShare();
    const segs = shareP()?.shown ? await shareJs(`[...document.querySelectorAll('#seg button')].map((b) => b.textContent).join()`) : '';
    const tabIds = shareP()?.shown ? await shareJs(`[...document.querySelectorAll('.item')].map((b) => b.dataset.id).join()`) : '';
    check('网站要共享屏幕: 弹出知新的选择小框, 写着跟谁共享', shareP()?.shown && (await shareJs(`head.textContent`)) === T.shareAsk.replace('%s', 'a.share.test'));
    check('选择小框: 标签页、窗口、整个屏幕三样, 标签页里有这个窗口的标签', segs === [T.shareTabs, T.shareWindows, T.shareScreens].join() && tabIds.includes('tab:' + sa.id) && tabIds.includes('tab:' + sb.id), segs + ' ' + tabIds);
    await cap('share-picker.png');
    await shareJs(`document.querySelector('#seg button[data-kind="screen"]').click(); 0`);
    check('整个屏幕那一页: 名字是「整个屏幕」', (await shareJs(`[...document.querySelectorAll('.item .name')].map((x) => x.textContent).join()`)) === T.shareWholeScreen);
    await shareJs(`document.querySelector('#seg button[data-kind="tab"]').click(); document.querySelector('[data-id="tab:${sb.id}"]').click(); document.getElementById('ok').click(); 0`);
    const r1 = await result();
    check('挑了另一个标签页点「共享」: 网页拿到了画面和声音, 小框收起, 换到了那个标签 (像 Chrome)', r1 === 'ok:1:1' && !shareP().shown && sb.view.webContents.isBeingCaptured() && f.activeTab(ctx) === sb, String(r1));
    f.selectTab(ctx, sa.id);
    await wait(500);
    const frames = await pjs(`new Promise((res) => { const v = document.createElement('video'); v.muted = true; v.srcObject = window.st; document.body.append(v); v.play();
      let n = 0; const tick = () => { n++; v.requestVideoFrameCallback(tick); }; v.requestVideoFrameCallback(tick); setTimeout(() => { v.remove(); res(n); }, 2000); })`);
    check('换回原来的标签: 共享的那个在后面照样有画面', frames > 5, String(frames));
    await pjs(`window.st && window.st.getTracks().forEach((t) => t.stop()); 0`);
    await startShare();
    await shareJs(`document.getElementById('cancel').click(); 0`);
    const r2 = await result();
    check('点「取消」: 网页拿不到', denied(r2) && !shareP().shown, String(r2));
    await startShare();
    f.selectTab(ctx, sb.id);
    const r3 = await result();
    check('挑的时候换了标签: 算取消, 小框收起', denied(r3) && !shareP().shown, String(r3));
    f.selectTab(ctx, sa.id);
    await settle();
    await startShare();
    f.go('https://c.share.test/');
    await settle();
    check('挑的时候网页换了: 算取消, 小框收起', !shareP().shown);
    for (const t of [sa, sb]) {
      f.closeTab(ctx, t.id);
      f.closed.pop();
    }
    S6.defaultSession.protocol.unhandle('https');
    f.selectTab(ctx, sh0.id);
    await settle();
  }

  // BROWSER_SHOT_SHARE=1: 只跑共享屏幕这一段
  if (process.env.BROWSER_SHOT_SHARE) {
    try {
      await settle();
      await shareChecks();
      console.log(failed ? `有 ${failed} 处不对` : '全部对');
    } catch (e) {
      console.error('测试出错', e);
    }
    app.quit();
    return;
  }
  // BROWSER_SHOT_FP=1: 只跑防指纹这一段
  if (process.env.BROWSER_SHOT_FP) {
    try {
      await settle();
      await fpChecks(1);
      console.log(failed ? `有 ${failed} 处不对` : '全部对');
    } catch (e) {
      console.error('测试出错', e);
    }
    app.quit();
    return;
  }
  // BROWSER_SHOT_WENGU=1: 只跑温故这一段
  if (process.env.BROWSER_SHOT_WENGU) {
    try {
      await settle();
      await wenguChecks();
      console.log(failed ? `有 ${failed} 处不对` : '全部对');
    } catch (e) {
      console.error('测试出错', e);
    }
    app.quit();
    return;
  }
  // BROWSER_SHOT_TURTLE=视频编号: 用真的 YouTube 试乌龟播放器 (静音): 每次问那一层、打开播放器、「i」、在 YouTube 上看、设置页、总是、从不
  if (process.env.BROWSER_SHOT_TURTLE) {
    const id = process.env.BROWSER_SHOT_TURTLE;
    const wc = () => f.pageOf(ctx);
    const js = (code) => wc().executeJavaScript(code).catch((e) => '出错 ' + e.message);
    const yt = `(() => { const v = document.querySelector('#movie_player video'); return JSON.stringify({ ask: !!document.querySelector('.zhixin-turtle-ask'), icon: !!document.querySelector('.zhixin-turtle-icon'),
      thumb: document.querySelector('.zhixin-turtle-thumb')?.style.display || null, paused: v ? v.paused : null, t: v ? +v.currentTime.toFixed(1) : null, op: v ? getComputedStyle(v).opacity : null }); })()`;
    const inFrame = async () => {
      for (const fr of wc().mainFrame.framesInSubtree) {
        if (fr === wc().mainFrame) continue;
        const r = await fr.executeJavaScript(`(() => { const v = document.querySelector('video'); return v ? JSON.stringify({ t: +v.currentTime.toFixed(1), paused: v.paused, w: v.videoWidth, err: (document.querySelector('.ytp-error')?.innerText || '').slice(0, 120) }) : null; })()`).catch(() => null);
        if (r) return r;
      }
      return '没有视频';
    };
    const where = () => { const u = wc().getURL(); return u.startsWith('file:') ? u.slice(u.lastIndexOf('/') + 1) : u; };
    try {
      for (let i = 0; i < 60 && !f.adblockReady(); i++) await wait(500);
      wc().on('console-message', (e) => {
        if (e.level === 'error') console.log('网页报错:', String(e.message).slice(0, 200));
      });
      win.showInactive();
      console.log('一开始选的:', JSON.stringify(f.turtle().values()));
      f.go(`https://www.youtube.com/watch?v=${id}`);
      await settle();
      await wait(5000);
      console.log('1 每次问, 打开视频:', await js(yt));
      await cap('t1-ask.png');

      await js(`document.querySelectorAll('.zhixin-turtle-ask button')[1].click(); 0`);
      await settle();
      await wait(6000);
      console.log('2 点了「打开」:', where(), '标题:', wc().getTitle(), '地址栏:', f.stateOf(ctx).url, '图标:', (f.activeTab(ctx).icon || '').slice(0, 30));
      console.log('  视频:', await inFrame(), '选的:', JSON.stringify(f.turtle().values()));
      await cap('t2-player.png');
      await js(`document.getElementById('info').click(); 0`);
      await wait(400);
      await cap('t3-info.png');
      await js(`document.body.click(); 0`);

      await js(`document.getElementById('yt').click(); 0`);
      await settle();
      for (let i = 1; i <= 4; i++) {
        await wait(5000);
        console.log(`3 在 YouTube 上看 (${i * 5} 秒):`, where(), await js(yt));
      }
      await cap('t4-youtube.png');

      f.commands.settings(ctx);
      await settle();
      await cap('t5-settings.png');
      console.log('4 设置页:', where(), await js(`JSON.stringify({ on: document.querySelector('.seg .on')?.dataset.v, bar: bar.checked, def: !document.getElementById('row-default').hidden })`));
      await js(`document.querySelector('.seg [data-v=always]').click(); 0`);
      await wait(500);
      console.log('  点了「总是」:', JSON.stringify(f.turtle().values()), await js(`document.querySelector('.seg .on')?.dataset.v`));

      f.go('https://www.youtube.com/results?search_query=sea+turtle');
      await settle();
      await wait(4000);
      const link = `[...document.querySelectorAll('a[href^="/watch"]')].find((a) => a.querySelector('img') && a.getBoundingClientRect().width > 120)`;
      console.log('5 总是, 点搜索结果里的视频:', await js(`(() => { const a = ${link}; if (!a) return '没找到视频'; a.click(); return a.getAttribute('href'); })()`));
      await settle();
      await wait(4000);
      console.log('  点完在:', where(), await inFrame());

      f.turtle().set({ mode: 'ask', interacted: false });
      f.go('https://www.youtube.com/results?search_query=sea+turtle');
      await settle();
      await wait(4000);
      await js(`(() => { const a = ${link}; a && a.querySelector('img').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); })(); 0`);
      await wait(300);
      console.log('6 每次问, 鼠标移到小图上:', await js(yt));
      await cap('t6-thumb.png');

      f.go(`https://www.youtube.com/watch?v=${id}`);
      await settle();
      await wait(4000);
      await js(`(() => { const b = document.querySelectorAll('.zhixin-turtle-ask button'); document.querySelector('.zhixin-turtle-ask input').click(); b[0].click(); })(); 0`);
      await wait(8000);
      console.log('7 不用了 + 记住 (8 秒后):', JSON.stringify(f.turtle().values()), await js(yt));
      await cap('t7-no.png');

      f.turtle().set({ mode: 'never' });
      f.go('https://www.youtube.com/results?search_query=sea+turtle');
      await settle();
      f.go(`https://www.youtube.com/watch?v=${id}`);
      await settle();
      await wait(4000);
      console.log('8 从不:', where(), await js(yt));
    } catch (e) {
      console.error('测试出错', e);
    }
    app.quit();
    return;
  }
  // BROWSER_SHOT_DDGMAIL=1: 只打开真的 DuckDuckGo 邮箱网页看它认不认知新 (不登录), 别的检查都不跑
  if (process.env.BROWSER_SHOT_DDGMAIL) {
    try {
      win.showInactive();
      f.go('https://duckduckgo.com/email/');
      await settle();
      await wait(5000);
      console.log('网页上的字:', (await f.pageOf(ctx).executeJavaScript('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 400));
      await cap('ddg-email-real.png');
    } catch (e) {
      console.error('测试出错', e);
    }
    app.quit();
    return;
  }

  // BROWSER_SHOT_DUCKAI=1: 打开真的 duck.ai, 看它认不认知新、来不来拿问题 (不点它的同意条款, 也就发不出去)
  if (process.env.BROWSER_SHOT_DUCKAI) {
    try {
      win.showInactive();
      const t = f.openDuckAi(ctx, f.activeTab(ctx), f.duckQuery('你好'));
      await settle();
      for (let i = 1; i <= 3; i++) {
        await wait(4000);
        console.log(`${i * 4} 秒: duck.ai 问过`, JSON.stringify(f.duckAsked), '问题还在:', !!t.duckPrompt,
          '有 navigator.duckduckgo:', await t.view.webContents.executeJavaScript('JSON.stringify([!!navigator.duckduckgo, navigator.duckduckgo && navigator.duckduckgo.platform])'));
      }
      console.log('网页上的字:', (await t.view.webContents.executeJavaScript('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 600));
      console.log('输入框里:', await t.view.webContents.executeJavaScript(`JSON.stringify([...document.querySelectorAll('textarea')].map((x) => x.value))`));
      await cap('duckai-real.png');
    } catch (e) {
      console.error('测试出错', e);
    }
    app.quit();
    return;
  }

  try {
    nativeTheme.themeSource = 'light'; // 前面的截图都用浅色, 后面专门截一张深色的
    win.showInactive();
    await settle();
    await cap('1-home.png');

    if (process.env.BROWSER_SHOT_SEARCH) {
      await f.pageOf(ctx).executeJavaScript(`q.value = '国际象棋 规则'; f.requestSubmit()`);
      await settle();
      await cap('1b-search.png');
    }

    f.go('example.com');
    await settle();
    f.addTab(ctx);
    await settle();
    f.go('nosuchsite.invalid');
    await settle();
    f.addTab(ctx);
    await settle();
    await cap('2-three-tabs.png');

    await key('Tab', ['control']);
    check('Ctrl+Tab 到第 1 个', where() === 1);
    await key('Tab', ['control', 'shift']);
    check('Ctrl+Shift+Tab 到第 3 个', where() === 3);
    await key('2', [process.platform === 'darwin' ? 'meta' : 'control']);
    check('Cmd+2 (Windows 上是 Ctrl+2) 到第 2 个', where() === 2);

    // ---- 拖动换位置: 把第 1 个拖到最后 ----
    const [a, b, c] = ctx.tabs.map((t) => t.id);
    const pa = await tabBox(a);
    const pc = await tabBox(c);
    await mouseDrag([pa[0], pa[1]], [pc[0] + 30, pc[1]], () => cap('3-dragging.png'));
    check('拖完顺序', order() === [b, c, a].join(','), order());
    check('拖的那个变成正在看的', ctx.active === a);
    // 稍微动一下不算拖, 只是点
    const pb = await tabBox(b);
    await mouseDrag([pb[0], pb[1]], [pb[0] + 3, pb[1]]);
    check('只动 3 点不换位置', order() === [b, c, a].join(',') && ctx.active === b);

    // 网页里点 target=_blank 的链接: 在它右边开新标签
    f.selectTab(ctx, a);
    await wait(300);
    await poke(f.pageOf(ctx));
    await f.pageOf(ctx).executeJavaScript(
      `const x = document.createElement('a'); x.href = 'https://example.org/'; x.target = '_blank'; document.body.append(x); x.click();`);
    await settle();
    check('链接开在右边的新标签', ctx.tabs.length === 4 && where() === 4 && urlOf(ctx.tabs[3]) === 'https://example.org/');

    // ---- 找回关掉的标签 (带着后退记录) ----
    f.go('example.com');
    await settle();
    const before = order().split(',').slice(0, 3).join(',');
    f.closeTab(ctx, ctx.active);
    await wait(500);
    check('关掉后剩 3 个', ctx.tabs.length === 3);
    f.reopenClosed();
    await settle();
    const back = ctx.tabs[3] && ctx.tabs[3].view.webContents.navigationHistory.canGoBack();
    check('找回来放回原处、网址对、能后退', ctx.tabs.length === 4 && order().startsWith(before)
      && urlOf(ctx.tabs[3]) === 'https://example.com/' && back && where() === 4, urlOf(ctx.tabs[3] || ctx.tabs[0]));
    f.commands.back(ctx);
    await settle();
    check('后退到原来的 example.org', urlOf(activeTabOf()) === 'https://example.org/');

    // ---- 网页右键菜单 ----
    const T = require('./ui/strings.js')(app.getLocale(), process.platform);
    const cur = activeTabOf();
    const P = (o) => ({
      x: 10, y: 10, linkURL: '', linkText: '', srcURL: '', mediaType: 'none', mediaFlags: {}, isEditable: false, selectionText: '',
      misspelledWord: '', dictionarySuggestions: [], frame: null, inputFieldType: 'none',
      editFlags: { canUndo: false, canRedo: false, canCut: true, canCopy: true, canPaste: true, canDelete: true, canSelectAll: true }, ...o,
    });
    const menuOf = (o) => f.pageMenu(ctx, cur, P(o));
    const labels = (o) => menuOf(o).map((i) => i.label || '—').join(' | ');
    const m = T.menu;
    const MAC = process.platform === 'darwin';
    const J = (...a) => a.flat().join(' | ');
    const tail = ['—', T.blockEl, T.inspect]; // 网页上最下面都有「拦截这个东西」「检查」
    {
      // 英文网页右键空白处还有「翻译成…」
      const base = J(T.back, T.fwd, T.reload, '—', T.bookmarkPage, T.savePage, T.print, MAC ? [T.share] : []);
      const blank = labels({});
      check('右键空白处', blank === J(base, tail) || (blank.startsWith(base + ' | — | ' + T.translateTo.replace('%s', '')) && blank.endsWith(J(tail))), blank);
    }
    check('右键链接', labels({ linkURL: 'https://example.com/a', linkText: '例子' })
      === J(T.openLinkTab, T.openLinkWindow, T.openLinkPrivate, T.openLinkTor, T.openLinkSplit, '—', T.saveLink, T.copyLink, T.copyLinkText, T.bookmarkLink, tail),
      labels({ linkURL: 'https://example.com/a', linkText: '例子' }));
    check('右键邮箱链接', labels({ linkURL: 'mailto:a@example.com?subject=x' }) === J(T.copyEmail, tail));
    check('右键图片: 用 DuckDuckGo 时没有「用图片搜索」(它没有)', labels({ mediaType: 'image', srcURL: 'https://example.com/a.png' })
      === J(T.openImageTab, T.saveImage, T.copyImage, T.copyImageLink, tail));
    for (const [k, n, u] of [['google', 'Google', 'https://lens.google.com/uploadbyurl?url='], ['bing', 'Bing', 'https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:'],
      ['yandex', 'Yandex', 'https://yandex.com/images/search?rpt=imageview&url=']]) {
      f.setEngine(k);
      const img = { mediaType: 'image', srcURL: 'https://example.com/a.png?utm_source=x&w=2' };
      const ok = labels(img) === J(T.openImageTab, T.saveImage, T.copyImage, T.copyImageLink, '—', T.searchImage.replace('%e', n), tail);
      const n1 = ctx.tabs.length;
      menuOf(img).find((i) => i.label === T.searchImage.replace('%e', n)).click();
      await settle();
      const got = ctx.tabs[ctx.tabs.indexOf(cur) + 1];
      // 测试时这几家都挡掉, 会是「打不开」的提示页, 看它原来要打开的网址
      const gu = got.view.webContents.getURL();
      const want = /\/ui\/error\.html\?/.test(gu) ? new URL(gu).searchParams.get('url') : gu;
      check(`右键图片: 选了 ${n} 时「用 ${n} 搜索图片」, 开在右边新标签页 (图片网址去掉跟踪尾巴)`, ok && ctx.tabs.length === n1 + 1
        && want === u + encodeURIComponent('https://example.com/a.png?w=2') && ctx.active === got.id, `${labels(img)} ${want}`);
      f.closeTab(ctx, got.id);
      f.closed.pop();
      f.selectTab(ctx, cur.id);
    }
    f.setEngine('ddg');
    check('右键网页里画的图 (blob:) 没有「用图片搜索」', !labels({ mediaType: 'image', srcURL: 'blob:https://example.com/x' }).includes(T.searchImage.replace('%e', 'DuckDuckGo')));
    const vf = { isPaused: true, isMuted: false, hasAudio: true, canLoop: true, isLooping: false, canToggleControls: true, isControlsVisible: false, canShowPictureInPicture: true, canSave: true };
    check('右键视频', labels({ mediaType: 'video', srcURL: 'https://example.com/v.mp4', mediaFlags: vf })
      === J(T.play, T.mediaMute, T.loop, T.showControls, T.pip, '—', T.openVideoTab, T.saveVideo, T.copyVideoLink, tail),
      labels({ mediaType: 'video', srcURL: 'https://example.com/v.mp4', mediaFlags: vf }));
    const sel = labels({ selectionText: '  国际象棋\n规则 ' });
    check('右键选中的字', sel === J(m.copy, T.copyHighlight, '—', T.searchFor.replace('%e', 'DuckDuckGo').replace('%s', '国际象棋 规则'),
      MAC ? [T.lookUp.replace('%s', '国际象棋 规则')] : [], T.duckSummarize, MAC ? ['—', T.speech] : [], tail), sel);
    {
      const cb = require('electron').clipboard;
      const realW = cb.writeText;
      let hl = null;
      cb.writeText = (t) => { hl = t; }; // 不碰真的剪贴板
      if (cb.writeText !== realW) menuOf({ selectionText: '国际象棋 规则' }).find((i) => i.label === T.copyHighlight).click();
      cb.writeText = realW;
      check('拷贝指向高亮内容的链接', hl === 'https://example.org/#:~:text=' + encodeURIComponent('国际象棋 规则'), String(hl));
    }
    const edit = menuOf({ isEditable: true, editFlags: { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: true, canDelete: false, canSelectAll: true } });
    const editWant = J(m.undo, m.redo, '—', m.cut, m.copy, m.paste, T.pasteMatch, T.del, m.selectAll,
      app.isEmojiPanelSupported() || MAC ? '—' : [], app.isEmojiPanelSupported() ? [T.emoji] : [], MAC ? [T.speech] : [], tail);
    check('右键输入框', edit.map((i) => i.label || '—').join(' | ') === editWant
      && edit.filter((i) => i.label && 'enabled' in i).map((i) => i.enabled).join() === 'false,false,false,false,true,true,false,true', edit.map((i) => i.label || '—').join(' | '));
    check('右键拼错的字: 改法和加进词典', labels({ isEditable: true, misspelledWord: 'teh', dictionarySuggestions: ['the', 'ten'] }).startsWith(J('the', 'ten', T.addToDict, '—', m.undo)));
    const n0 = ctx.tabs.length;
    menuOf({ linkURL: 'https://example.com/' })[0].click();
    await settle();
    const opened = ctx.tabs[ctx.tabs.indexOf(cur) + 1];
    check('在新标签页中打开链接: 开在右边、不跳过去', ctx.tabs.length === n0 + 1 && urlOf(opened) === 'https://example.com/' && ctx.active === cur.id);
    f.closeTab(ctx, opened.id);
    f.closed.pop(); // 这个是测试开的, 别留在找回列表里
    // 在分屏中打开链接: 右边并排开; 再点一次开在另一边, 不再开新的
    menuOf({ linkURL: 'https://example.com/s1' }).find((i) => i.label === T.openLinkSplit).click();
    await settle();
    const spl = ctx.tabs.find((t) => t.id === cur.pair);
    check('在分屏中打开链接', !!spl && urlOf(spl) === 'https://example.com/s1' && ctx.active === spl.id && ctx.tabs.length === n0 + 1, spl && urlOf(spl));
    f.pageMenu(ctx, spl, P({ linkURL: 'https://example.com/s2' })).find((i) => i.label === T.openLinkSplit).click();
    await settle();
    check('分屏里再在分屏中打开: 开在另一边', urlOf(cur) === 'https://example.com/s2' && ctx.tabs.length === n0 + 1 && ctx.active === cur.id, urlOf(cur));
    f.closeTab(ctx, spl.id);
    f.closed.pop();
    f.commands.back(ctx);
    await settle();
    // 右键视频: 真的改到网页里的视频
    {
      const vt = f.addTab(ctx, 'data:text/html,<video src="https://example.com/v.mp4"></video>');
      await settle();
      const vwc = vt.view.webContents;
      f.mediaAction(vwc, P({ mediaType: 'video', srcURL: 'https://example.com/v.mp4' }), 'el.loop = !el.loop;');
      f.mediaAction(vwc, P({ mediaType: 'video', srcURL: 'https://example.com/v.mp4' }), 'el.controls = !el.controls;');
      await wait(300);
      check('右键视频: 循环播放、显示控件', await vwc.executeJavaScript(`document.querySelector('video').loop && document.querySelector('video').controls`));
      f.closeTab(ctx, vt.id);
      f.closed.pop();
    }

    // ---- 标签右键: 复制标签页、关闭其他、关闭右侧 ----
    {
      const k = ctx.tabs.length;
      f.duplicateTab(ctx, cur);
      await settle();
      const dup = ctx.tabs[ctx.tabs.indexOf(cur) + 1];
      const hl = (t) => t.view.webContents.navigationHistory.length();
      for (let i = 0; i < 30 && hl(dup) !== hl(cur); i++) await wait(100);
      check('复制标签页: 右边一个一样的, 带着后退记录', ctx.tabs.length === k + 1 && urlOf(dup) === urlOf(cur) && hl(dup) === hl(cur)
        && dup.view.webContents.navigationHistory.getActiveIndex() === cur.view.webContents.navigationHistory.getActiveIndex(), `${urlOf(dup)} ${hl(dup)}/${hl(cur)}`);
      const extra = f.addTab(ctx, 'https://example.com/r');
      await settle();
      f.closeMany(ctx, dup, ctx.tabs.slice(ctx.tabs.indexOf(dup) + 1).filter((t) => !t.pinned));
      check('关闭右侧标签页', !ctx.tabs.includes(extra) && ctx.tabs.includes(dup) && ctx.active === dup.id);
      f.closeTab(ctx, dup.id);
      f.closed.splice(-2);
      f.selectTab(ctx, cur.id);
      await settle();
    }

    // ---- ☰ 菜单 ----
    {
      check('工具栏最右边有 ☰ 按钮', await ctx.win.webContents.executeJavaScript(`!document.getElementById('menu').hidden && document.getElementById('menu').title === ${JSON.stringify(T.appMenu)}`));
      const mi = f.mainMenuItems(ctx, { right: 1190, bottom: 80 });
      const got = mi.map((i) => i.label || '—').filter((l) => l !== T.translatePage && l !== T.setDefault).join(' | ');
      const want = J(T.newTab, m.newWindow, T.newPrivate, T.newTor, '—', T.zoom, '—', T.wengu, T.duckAi, '—', T.bookmarks, T.history, T.downloads, T.passwords, T.duckMail, T.fireproof,
        '—', T.find, MAC ? [T.share] : [], T.print, T.savePage, '—', T.moreTools, '—', T.settingsMenu, MAC ? [] : ['—', m.quit.trim()]);
      check('☰ 菜单: 一项一项', got === want, got);
      const sub = (l) => mi.find((i) => i.label === l).submenu.map((i) => i.label || '—').join(' | ');
      check('☰ 菜单: 缩放是一行, 书签、历史记录、Duck 邮箱', mi.find((i) => i.label === T.zoom)?.type === 'zoom'
        && sub(T.bookmarks).startsWith(J(T.bookmarkPage, T.bookmarkManager, T.showBookmarksBar, T.importChrome))
        && sub(T.history) === J(T.showHistory, T.reopenTab, '—', T.fire + '…')
        && sub(T.duckMail) === J(T.duckTurnOn), `${sub(T.bookmarks)} / ${sub(T.history)} / ${sub(T.duckMail)}`);

      // 自己画的菜单 (像 Brave): 缩放一行 − 100% + 连着点菜单不关; 子菜单往左弹; 点空白处关; 点一项做那件事
      {
        const until = async (fn, ms = 4000) => { for (let i = 0; i < ms / 100 && !(await fn()); i++) await wait(100); };
        const W = ctx.win.getContentSize()[0];
        const open = async () => {
          f.mainMenu(ctx, { right: W - 10, bottom: 80 });
          await until(async () => !!f.panels(ctx).menu?.ready && !!f.panels(ctx).menu.shown
            && (await f.panels(ctx).menu.view.webContents.executeJavaScript(`!!document.querySelector('.menu .row')`).catch(() => false)));
          return f.panels(ctx).menu;
        };
        const pw = cur.view.webContents;
        pw.setZoomFactor(1);
        let mp = await open();
        const mjs = (code) => mp.view.webContents.executeJavaScript(code);
        const pct = () => mjs(`document.querySelector('.zoom-row .pct').textContent`);
        check('自己画的菜单: 开在 ☰ 下面, 右边对齐, 缩放一行写 100%', (await pct()) === '100%'
          && Math.abs((await mjs(`document.querySelector('.menu').getBoundingClientRect().right`)) - (W - 10)) <= 1
          && mp.view.getBounds().y === 82, `${await pct()} ${JSON.stringify(mp.view.getBounds())}`);
        await mjs(`document.querySelector('.zoom-row [data-z="1"]').click(); 0`);
        await until(async () => (await pct()) === '110%');
        await mjs(`document.querySelector('.zoom-row [data-z="1"]').click(); 0`);
        await until(async () => (await pct()) === '125%');
        check('自己画的菜单: 点两下 + 放大到 125%, 菜单还开着', Math.round(pw.getZoomFactor() * 100) === 125 && mp.shown && (await pct()) === '125%', `${pw.getZoomFactor()} ${await pct()}`);
        await cap('menu-zoom.png');
        for (let i = 0; i < 3; i++) await mjs(`document.querySelector('.zoom-row [data-z="-1"]').click(); 0`);
        await until(async () => (await pct()) === '90%');
        check('自己画的菜单: 点三下 − 缩小到 90%', Math.round(pw.getZoomFactor() * 100) === 90 && mp.shown);
        pw.setZoomFactor(1);
        // 鼠标移到「书签」上: 往左弹出子菜单
        const bmRow = mi.findIndex((i) => i.label === T.bookmarks);
        await mjs(`document.querySelectorAll('.menu')[0].children[${bmRow}].dispatchEvent(new MouseEvent('mouseenter')); 0`);
        await until(async () => (await mjs(`document.querySelectorAll('.menu').length`)) === 2);
        const subOk = await mjs(`(() => { const [a, b] = [...document.querySelectorAll('.menu')].map((m) => m.getBoundingClientRect());
          return b.right <= a.left + 6 && [...document.querySelectorAll('.menu')[1].querySelectorAll('.label')].map((x) => x.textContent).join('|'); })()`);
        check('自己画的菜单: 鼠标移到「书签」, 往左弹出子菜单', typeof subOk === 'string' && subOk.startsWith(J(T.bookmarkPage, T.bookmarkManager, T.showBookmarksBar).split(' | ').join('|')), String(subOk));
        await cap('menu-sub.png');
        await mjs(`document.getElementById('back').click(); 0`);
        await until(async () => !mp.shown);
        check('自己画的菜单: 点空白处关掉', !mp.shown);
        // 点「新标签页」: 开新标签, 菜单关
        const k2 = ctx.tabs.length;
        mp = await open();
        await mjs(`document.querySelector('.menu .row').click(); 0`);
        await until(async () => ctx.tabs.length === k2 + 1);
        await settle();
        check('自己画的菜单: 点「新标签页」开了新标签, 菜单关了', ctx.tabs.length === k2 + 1 && !mp.shown && urlOf(activeTabOf()).endsWith('home.html'), `${ctx.tabs.length - k2} ${mp.shown} ${urlOf(activeTabOf())}`);
        if (ctx.active !== cur.id) f.closeTab(ctx, ctx.active);
        f.selectTab(ctx, cur.id);
        await settle();
        // Esc 关掉; 键盘上下选
        mp = await open();
        mp.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Down' });
        mp.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Down' });
        await wait(200);
        check('自己画的菜单: 按两下 ↓ 选到第二项', (await mjs(`document.querySelector('.menu .row.on .label').textContent`).catch(() => '')) === m.newWindow);
        mp.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
        await until(async () => !mp.shown);
        check('自己画的菜单: 按 Esc 关掉', !mp.shown);
      }
      const k = ctx.tabs.length;
      mi[0].click();
      await settle();
      check('☰ 菜单: 新标签页', ctx.tabs.length === k + 1 && urlOf(activeTabOf()).endsWith('home.html'));
      f.closeTab(ctx, ctx.active);
      f.selectTab(ctx, cur.id);
      await settle();
      if (!f.dl.items().length) {
        mi.find((i) => i.label === T.downloads).click();
        await wait(800);
        const dp = f.panels(ctx).downloads;
        check('☰ 菜单: 还没下载过时, 下载列表写「没有下载内容」', !!dp?.shown && (await dp.view.webContents.executeJavaScript(`document.body.innerText.trim()`)) === T.noDownloads);
        await cap('menu-downloads-empty.png');
        f.toggleDownloads(ctx);
        await wait(300);
      }
      const pm = f.mainMenuItems({ ...ctx, private: true }, null).map((i) => i.label);
      check('☰ 菜单: 无痕窗口没有温故、Duck 邮箱', !pm.includes(T.wengu) && !pm.includes(T.duckMail));
    }

    // ---- 拦截这个东西: 右键挑一块, 记成这个网站的规则, 以后打开也藏着; 网站设置里恢复 (假的网页, 不上网) ----
    {
      const ses = cur.view.webContents.session;
      const PAGE = `<!doctype html><meta charset="utf-8"><title>el</title><body style="margin:0;font:16px sans-serif">
        <div id="ad-box" style="padding:20px;background:#fe9"><p class="x" style="margin:0;height:60px">广告</p></div>
        <div class="keep" style="height:80px">留着</div><a id="go" href="https://elblock.test/other">链接</a></body>`;
      ses.protocol.handle('https', (req) => (new URL(req.url).hostname === 'elblock.test'
        ? new Response(PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } })
        : require('electron').net.fetch(req, { bypassCustomProtocolHandlers: true })));
      const EB = f.elb();
      const et = f.addTab(ctx, 'https://elblock.test/');
      await settle();
      const ewc = et.view.webContents;
      const ejs = (c) => ewc.executeJavaScript(c);
      check('右键网页: 有「拦截这个东西…」, 在「检查」上面', JSON.stringify(menuOf({}).slice(-2).map((i) => i.label)) === JSON.stringify([T.blockEl, T.inspect]));
      const at = await ejs(`(() => { const r = document.querySelector('.x').getBoundingClientRect(); return { x: r.left + 10, y: r.top + 10 }; })()`);
      const key = async (k) => { ewc.sendInputEvent({ type: 'keyDown', keyCode: k }); ewc.sendInputEvent({ type: 'keyUp', keyCode: k }); await wait(150); };
      let picking = f.pickElement(ctx, et, at);
      await wait(400);
      check('挑的时候: 网页上盖了一层 (选中的框和下面一排按钮)', await ejs(`document.documentElement.lastElementChild.style.zIndex === '2147483647'`));
      await cap('elblock-pick.png');
      await key('Up'); // 大一点: 选外面那层
      await cap('elblock-bigger.png');
      await key('Enter');
      const got = await picking;
      check('挑好了: 记成这个网站的一条规则', got === '#ad-box' && JSON.stringify(EB.list('https://elblock.test/x')) === '["#ad-box"]', got);
      await wait(200);
      const vis = () => ejs(`[getComputedStyle(document.getElementById('ad-box')).display, getComputedStyle(document.querySelector('.keep')).display, !!document.documentElement.lastElementChild.shadowRoot || document.documentElement.lastElementChild.style.zIndex === '2147483647']`);
      let v = await vis();
      check('拦掉的藏起来了, 别的照旧, 盖的那层撤了', v[0] === 'none' && v[1] === 'block' && v[2] === false, JSON.stringify(v));
      ewc.reload();
      await settle();
      v = await vis();
      check('重新打开这个网站: 还藏着', v[0] === 'none' && v[1] === 'block', JSON.stringify(v));
      f.selectTab(ctx, et.id);
      await settle();
      check('网站设置里写着拦了几个', f.siteInfo(ctx)?.blocked === 1);
      // Esc: 不挑了, 什么都不记
      picking = f.pickElement(ctx, et, { x: 20, y: 130 });
      await wait(400);
      await key('Escape');
      check('按 Esc 不挑了', (await picking) === null && EB.list('https://elblock.test/').length === 1);
      // 挑的时候点链接不会打开, 只是换选那一块
      picking = f.pickElement(ctx, et, at);
      await wait(400);
      const r2 = await ejs(`(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.left + 5, y: r.top + 5 }; })()`);
      ewc.sendInputEvent({ type: 'mouseDown', x: Math.round(r2.x), y: Math.round(r2.y), button: 'left', clickCount: 1 });
      ewc.sendInputEvent({ type: 'mouseUp', x: Math.round(r2.x), y: Math.round(r2.y), button: 'left', clickCount: 1 });
      await wait(400);
      await key('Enter');
      const got2 = await picking;
      check('挑的时候点链接: 不打开, 选中的是链接', ewc.getURL() === 'https://elblock.test/' && got2 === '#go', `${ewc.getURL()} ${got2}`);
      f.unblockEls(ewc.getURL());
      await wait(200);
      v = await vis();
      check('网站设置里点「恢复」: 不用重新加载就都回来了, 规则清了', v[0] === 'block' && EB.list('https://elblock.test/').length === 0
        && (await ejs(`getComputedStyle(document.getElementById('go')).display`)) !== 'none', JSON.stringify(v));
      ses.protocol.unhandle('https');
      f.closeTab(ctx, et.id);
      f.closed.splice(-1);
      for (const x of f.hist().list({ q: 'elblock.test', limit: 50 }).items) f.hist().remove(x.id);
      f.selectTab(ctx, cur.id);
      await settle();
    }

    // ---- 没加密的 http 网页: 地址栏写「不安全」(假的网页, 不上网); 加密的不写 (本机的不写在单元测试里) ----
    {
      const ses = cur.view.webContents.session;
      const fake = (req) => (new URL(req.url).hostname === 'plain.test'
        ? new Response('<!doctype html><meta charset="utf-8"><title>plain</title><p>没加密', { headers: { 'content-type': 'text/html; charset=utf-8' } })
        : require('electron').net.fetch(req, { bypassCustomProtocolHandlers: true }));
      ses.protocol.handle('http', fake);
      ses.protocol.handle('https', fake);
      const tag = () => ctx.win.webContents.executeJavaScript(`(() => { const t = document.getElementById('insecure'); const a = document.getElementById('addr');
        return { shown: !t.hidden && t.offsetWidth > 0, text: t.textContent, pad: parseFloat(a.style.paddingLeft) || 0, site: document.getElementById('site').getBoundingClientRect().right - a.getBoundingClientRect().left }; })()`);
      const pt = f.addTab(ctx, 'http://plain.test/');
      await settle();
      await wait(200);
      let g = await tag();
      check('http 网页: 地址栏写「不安全」, 网址不被盖住', g.shown && g.text === T.notSecure && g.pad > g.site, JSON.stringify(g));
      await cap('3h-not-secure.png');
      pt.view.webContents.loadURL('https://plain.test/').catch(() => {});
      await settle();
      await wait(200);
      g = await tag();
      check('https 网页: 不写「不安全」', !g.shown && g.pad === 36, JSON.stringify(g));
      ses.protocol.unhandle('http');
      ses.protocol.unhandle('https');
      f.closeTab(ctx, pt.id);
      f.closed.splice(-1);
      for (const x of f.hist().list({ q: 'plain.test', limit: 50 }).items) f.hist().remove(x.id);
      f.selectTab(ctx, cur.id);
      await settle();
    }

    // ---- 网页全屏: 上面正中间提示「按 Esc 退出全屏」, 几秒后收起 ----
    // 真的全屏会把测试窗口变成整个屏幕 (抢用户的屏幕), 这里只假装发全屏的事件
    {
      const fwc = cur.view.webContents;
      fwc.emit('enter-html-full-screen');
      await wait(700);
      const np = ctx.panels.fullnote;
      const text = np ? (await np.view.webContents.executeJavaScript('document.body.innerText')).replace(/\s+/g, ' ') : '';
      const b = np?.view.getBounds();
      const [cw] = ctx.win.getContentSize();
      check('网页全屏: 上面正中间提示「按 Esc 退出全屏」', !!np?.shown && text.includes('Esc') && text.includes(T.fullNote.split('%s')[0].trim())
        && Math.abs(b.x + b.width / 2 - cw / 2) <= 1 && b.y < 60 && cur.view.getBounds().y === 0, `${text} ${JSON.stringify(b)}`);
      await cap('3i-full-note.png');
      await wait(3600);
      check('全屏的提示几秒后自己收起', !np.shown);
      fwc.emit('enter-html-full-screen');
      await wait(300);
      fwc.emit('leave-html-full-screen');
      await wait(200);
      check('退出全屏: 提示马上收起, 网页回到工具栏下面', !np.shown && !cur.full && cur.view.getBounds().y > 0);
    }

    // ---- Duck.ai: 装成 DuckDuckGo 浏览器, 把问题交给它 (假的 duck.ai 网页) ----
    {
      const ses = cur.view.webContents.session;
      const FAKE_AI = `<!doctype html><meta charset="utf-8"><title>Duck.ai</title><script>
        (async () => {
          const b = navigator.duckduckgo.createMessageBridge('aiChat');
          const c = await b.request('getAIChatNativeConfigValues');
          const p = c.supportsNativePrompt ? await b.request('getAIChatNativePrompt') : null;
          document.documentElement.dataset.r = JSON.stringify({ platform: navigator.duckduckgo.platform, native: c.supportsNativePrompt, p });
        })().catch((e) => { document.documentElement.dataset.r = 'err ' + e.message; });
      </script>`;
      ses.protocol.handle('https', (req) => (new URL(req.url).hostname === 'duck.ai'
        ? new Response(FAKE_AI, { headers: { 'content-type': 'text/html; charset=utf-8' } })
        : require('electron').net.fetch(req, { bypassCustomProtocolHandlers: true })));
      const aiTitle = async (t) => {
        let r = '';
        for (let i = 0; i < 40 && !r; i++) {
          r = await t.view.webContents.executeJavaScript(`document.documentElement.dataset.r || ''`).catch(() => '');
          if (!r) await wait(100);
        }
        try { return JSON.parse(r); } catch { return r; }
      };
      const PF = process.platform === 'darwin' ? 'macos' : 'windows';
      // 新标签页的框切到 Duck.ai, 打字回车
      const ht = f.addTab(ctx);
      await settle();
      await ht.view.webContents.executeJavaScript(`document.querySelector('#mode [data-mode=ai]').click(); q.value = '你好呀'; document.getElementById('f').requestSubmit(); 0`);
      await settle();
      let r = await aiTitle(ht);
      check('新标签页问 Duck.ai: duck.ai 认出 DuckDuckGo 浏览器, 拿到问题自动发', urlOf(ht).startsWith('https://duck.ai/') && r?.platform === PF && r.native === true
        && r.p?.tool === 'query' && r.p.query.prompt === '你好呀' && r.p.query.autoSubmit === true, JSON.stringify(r));
      ht.view.webContents.reload();
      await settle();
      r = await aiTitle(ht);
      check('问题只给一次: 重新加载就没有了', r?.native === false && r.p === null, JSON.stringify(r));
      // 右键选中的字: 用 Duck.ai 总结 (开在右边的新标签页)
      const k = ctx.tabs.length;
      menuOf({ selectionText: '一段要总结的字' }).find((i) => i.label === T.duckSummarize).click();
      await settle();
      const st = activeTabOf();
      r = await aiTitle(st);
      check('右键用 Duck.ai 总结', ctx.tabs.length === k + 1 && r?.p?.tool === 'summary' && r.p.summary.text === '一段要总结的字' && r.p.summary.sourceURL === 'https://example.org/', JSON.stringify(r));
      check('别的网站上没有 navigator.duckduckgo', (await cur.view.webContents.executeJavaScript(`'duckduckgo' in navigator`)) === false);
      ses.protocol.unhandle('https');
      f.closeTab(ctx, st.id);
      f.closeTab(ctx, ht.id);
      f.closed.splice(-2);
      for (const x of f.hist().list({ q: 'duck.ai', limit: 50 }).items) f.hist().remove(x.id); // 测试开的假网页, 别留在历史记录里
      f.selectTab(ctx, cur.id);
      await settle();
    }

    // ---- 在网页里找字 ----
    f.openFind(ctx);
    await wait(1500);
    const fb = ctx.panels.findbar;
    const fjs = (js) => fb.view.webContents.executeJavaScript(js);
    check('找字的框出来了', !!fb && fb.shown);
    await fjs(`q.value = 'domain'; q.dispatchEvent(new Event('input'))`);
    await wait(800);
    check('找到了', cur.find.matches >= 2 && cur.find.ordinal === 1, `${cur.find.ordinal}/${cur.find.matches}`);
    await fjs(`q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))`);
    await wait(600);
    check('回车找下一个, 框里写 2/几', cur.find.ordinal === 2 && (await fjs('count.textContent')) === `2/${cur.find.matches}`);
    await cap('3c-find.png');
    f.selectTab(ctx, ctx.tabs[0].id);
    await wait(400);
    check('换个标签框收起来', !fb.shown);
    f.selectTab(ctx, cur.id);
    await wait(400);
    check('换回来框还在、字还在', fb.shown && (await fjs('q.value')) === 'domain');
    await fjs(`q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    await wait(500);
    check('Esc 关掉', !cur.find && !fb.shown);

    // ---- 放大缩小 ----
    const zoomText = () => bar(`document.getElementById('zoom').hidden ? '' : document.getElementById('zoom').textContent`);
    f.commands.zoomIn(ctx);
    f.commands.zoomIn(ctx);
    await wait(500);
    check('放大两档是 125%, 地址栏右边显示', Math.abs(cur.view.webContents.getZoomFactor() - 1.25) < 0.01 && (await zoomText()) === '125%');
    await cap('3d-zoom.png');
    f.commands.zoomOut(ctx);
    await wait(300);
    check('缩小一档 110%', (await zoomText()) === '110%');
    f.commands.actualSize(ctx);
    await wait(300);
    check('实际大小, 比例不显示了', cur.view.webContents.getZoomFactor() === 1 && (await zoomText()) === '');

    // ---- 下载 (本机临时开一个慢慢给文件的小网站) ----
    const big = Buffer.alloc(3 * 1024 * 1024, 120);
    const server = http.createServer((_req, res) => {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': big.length,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('测试文件.bin')}`,
      });
      let i = 0;
      const tick = () => {
        if (res.destroyed) return;
        if (i >= big.length) return res.end();
        res.write(big.subarray(i, i + 64 * 1024));
        i += 64 * 1024;
        setTimeout(tick, 40);
      };
      tick();
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const durl = `http://127.0.0.1:${server.address().port}/f`;
    check('下载按钮一开始没有', (await bar(`document.getElementById('dl').hidden`)) === true);
    f.dl.start(cur.view.webContents, durl);
    await wait(800);
    const sum = f.dl.summary();
    check('正在下载、有进度', sum.active === 1 && sum.progress > 0 && sum.progress < 1, JSON.stringify(sum));
    const right = await bar(`document.getElementById('dl').hidden ? 0 : Math.round(document.getElementById('dl').getBoundingClientRect().right)`);
    check('下载按钮出来了', right > 0);
    f.toggleDownloads(ctx, right);
    await wait(500);
    await cap('3e-downloading.png');
    for (let i = 0; i < 60 && f.dl.summary().active; i++) await wait(100);
    const [d0] = f.dl.items();
    check('下载完了, 文件在下载文件夹里', d0.state === 'completed' && d0.name === '测试文件.bin'
      && fs.statSync(path.join(dir, 'downloads', '测试文件.bin')).size === big.length, JSON.stringify(d0));
    if (process.platform === 'darwin') {
      let qtn = '';
      try { qtn = execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', path.join(dir, 'downloads', '测试文件.bin')], { encoding: 'utf8' }).trim(); } catch {}
      check('下载的文件打上了「从网上下载的」记号 (打开下载的程序时系统先检查)', /^0081;[0-9a-f]+;Zhixin;/.test(qtn), qtn);
    }
    await wait(400);
    await cap('3f-downloaded.png');
    f.dl.start(cur.view.webContents, durl);
    await wait(600);
    const dp = ctx.panels.downloads;
    await dp.view.webContents.executeJavaScript(`document.querySelector('.item.going button').click()`);
    await wait(800);
    const [d1] = f.dl.items();
    check('同名的第二个叫 (1)、点叉取消了', d1.name === '测试文件 (1).bin' && d1.state === 'cancelled', JSON.stringify(d1));
    check('列表里两行', (await dp.view.webContents.executeJavaScript(`document.querySelectorAll('.item').length`)) === 2);
    await dp.view.webContents.executeJavaScript(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
    await wait(300);
    check('Esc 收起下载列表', !dp.shown);
    server.close();

    // ---- 网页自己一下子要下好几个文件: 第一个照下, 再要就先问 (按网站记住) ----
    {
      const many = http.createServer((req, res) => {
        if (req.url.startsWith('/f')) {
          const big = req.url.includes('big') ? Buffer.alloc(3 * 1024 * 1024, 65) : null; // 大的慢慢给, 看问的时候停没停住
          res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="many${req.url.slice(2).replace(/\W/g, '')}.bin"`, ...(big ? { 'Content-Length': big.length } : {}) });
          if (!big) return res.end('x');
          let i = 0;
          const tick = () => {
            if (res.destroyed) return;
            if (i >= big.length) return res.end();
            res.write(big.subarray(i, i + 64 * 1024));
            i += 64 * 1024;
            setTimeout(tick, 20);
          };
          return tick();
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<title>多个下载</title><p>下载</p>');
      });
      await new Promise((r) => many.listen(0, '127.0.0.1', r));
      const port = many.address().port;
      const files = () => fs.readdirSync(path.join(dir, 'downloads'));
      const has = (n) => files().includes(`many${n}.bin`);
      const hidden = () => files().some((n) => n.startsWith('.zhixin-wait-'));
      const grab = (t, n) => t.view.webContents.executeJavaScript(`(() => { const a = document.createElement('a'); a.href = '/f${n}'; a.download = ''; document.body.append(a); a.click(); a.remove(); })()`);
      const pp = () => ctx.panels.perm;
      const t = f.addTab(ctx, `http://127.0.0.1:${port}/page`);
      await settle();
      await grab(t, 1);
      await wait(700);
      check('网页自己下载: 第一个照下、不问', has(1) && !pp()?.shown);
      await grab(t, 2);
      await wait(800);
      check('网页没被点过又要下载: 先问「下载多个文件」, 下好的先藏着', !!pp()?.shown && !has(2) && hidden()
        && (await pp().view.webContents.executeJavaScript('document.body.innerText')).includes(T.ask.downloads));
      await cap('3g-many-downloads.png');
      await grab(t, 3);
      await wait(500);
      check('又要下载: 还是那一个询问, 不多弹', t.permQ?.length === 1);
      await pp().view.webContents.executeJavaScript(`document.getElementById('block').click()`);
      await wait(800);
      check('不允许: 都不下, 藏着的删了', !has(2) && !has(3) && !hidden() && !pp().shown, JSON.stringify(files()));
      await grab(t, 4);
      await wait(600);
      check('不允许记住了: 再要下载不问、不下', !has(4) && !pp().shown);
      t.view.webContents.sendInputEvent({ type: 'mouseDown', x: 5, y: 5, button: 'left', clickCount: 1 });
      t.view.webContents.sendInputEvent({ type: 'mouseUp', x: 5, y: 5, button: 'left', clickCount: 1 });
      await wait(300);
      await grab(t, 5);
      await wait(600);
      check('点了网页以后又能下一个', has(5));
      check('网站设置里有「自动下载」(关着)', f.siteInfo(ctx).perms.some((x) => x.kind === 'downloads' && !x.on));
      // ---- 网页没点过就开弹出窗口: 先拦下, 问「打开弹出窗口」; 允许了把拦下的打开、记住 ----
      {
        const twc = t.view.webContents;
        const popOrigin = `http://127.0.0.1:${port}`;
        const openPop = (n) => twc.executeJavaScript(`window.open('/pop${n}'); 0`);
        const popTab = (n) => ctx.tabs.find((x) => urlOf(x) === `${popOrigin}/pop${n}`);
        const n0 = ctx.tabs.length;
        f.forgetGesture(twc);
        await openPop(1);
        await wait(600);
        check('网页没点过就开新窗口: 不开, 问「打开弹出窗口」', ctx.tabs.length === n0 && !!pp()?.shown
          && (await pp().view.webContents.executeJavaScript('document.body.innerText')).includes(T.ask.popups));
        await openPop(2);
        await wait(400);
        check('又开一个: 还是那一个询问', t.permQ?.length === 1 && ctx.tabs.length === n0);
        await pp().view.webContents.executeJavaScript(`document.getElementById('allow').click()`);
        for (let i = 0; i < 40 && !(popTab(1) && popTab(2)); i++) await wait(100);
        check('允许: 拦下的两个都打开了, 记住了', !!popTab(1) && !!popTab(2) && f.perms().get(popOrigin, 'popups') === 'allow', `${ctx.tabs.length - n0}`);
        f.selectTab(ctx, t.id);
        await openPop(3);
        for (let i = 0; i < 20 && !popTab(3); i++) await wait(100);
        check('允许过的网站: 没点也照开', !!popTab(3) && !pp().shown);
        f.selectTab(ctx, t.id);
        f.perms().set(popOrigin, 'popups', 'block');
        f.forgetGesture(twc);
        await openPop(4);
        await wait(600);
        check('不允许过的网站: 不开也不问', !popTab(4) && !pp().shown);
        await poke(twc);
        await openPop(5);
        for (let i = 0; i < 20 && !popTab(5); i++) await wait(100);
        check('点了网页以后开的照开 (就算不允许过)', !!popTab(5));
        check('网站设置里有「弹出窗口」', f.siteInfo(ctx).perms.some((x) => x.kind === 'popups'));
        for (const n of [1, 2, 3, 5]) if (popTab(n)) f.closeTab(ctx, popTab(n).id);
        f.selectTab(ctx, t.id);
      }
      // 另一个网站: 网页自己跳了一下也不重新算; 点允许: 下好的换成真的名字, 列在下载列表里
      const t2 = f.addTab(ctx, `http://localhost:${port}/page`);
      await settle();
      await grab(t2, 6);
      await wait(600);
      await t2.view.webContents.executeJavaScript(`location.href = '/page?again'; 0`);
      await settle();
      await grab(t2, '7big');
      await wait(800);
      check('网页自己跳一下不算数, 还是要问', has(6) && !has('7big') && !!pp()?.shown && t2.view.webContents.getURL().endsWith('?again'));
      const held = () => files().filter((n) => n.startsWith('.zhixin-wait-')).map((n) => fs.statSync(path.join(dir, 'downloads', n)).size)[0];
      const h1 = held();
      await wait(1200);
      check('问的时候先停住, 不接着下', h1 !== undefined && h1 < 1024 * 1024 && held() === h1, `${h1} ${held()}`);
      await pp().view.webContents.executeJavaScript(`document.getElementById('allow').click()`);
      for (let i = 0; i < 50 && !has('7big'); i++) await wait(100);
      await wait(300);
      check('允许: 接着下完, 换成真的名字、列在下载列表里、藏着的没了', has('7big') && !hidden() && fs.statSync(path.join(dir, 'downloads', 'many7big.bin')).size === 3 * 1024 * 1024
        && f.dl.items().some((d) => d.name === 'many7big.bin' && d.state === 'completed'));
      await grab(t2, 8);
      await grab(t2, 9);
      await wait(800);
      check('允许记住了: 好几个都下、不问', has(8) && has(9) && !pp().shown);
      f.closeTab(ctx, t2.id);
      f.closeTab(ctx, t.id);
      f.selectTab(ctx, cur.id);
      await settle();
      many.close();
    }

    // ---- 打印 (真打印会弹系统的打印框, 这里只看菜单) ----
    const printItem = Menu.getApplicationMenu().items.flatMap((x) => x.submenu?.items || []).find((i) => i.label === T.print);
    check('文件菜单里有打印 Cmd+P', !!printItem && printItem.accelerator === 'CmdOrCtrl+P');

    // ---- 历史记录 ----
    const H = f.hist();
    const vis = () => H.all().map((v) => v.url);
    check('历史记录记下了 example.com、example.org', vis().includes('https://example.com/') && vis().includes('https://example.org/'));
    check('打不开的网址没记', !vis().some((u) => u.includes('nosuchsite')), JSON.stringify(vis()));
    check('标题也记下了', H.all().find((v) => v.url === 'https://example.com/')?.title === 'Example Domain');
    const nTabs = ctx.tabs.length;
    f.commands.history(ctx);
    await settle();
    const hp = activeTabOf();
    const hjs = (js) => hp.view.webContents.executeJavaScript(js);
    check('历史记录页开在新标签, 地址栏空着', urlOf(hp) === 'history.html' && (await bar('addr.value')) === '' && ctx.tabs.length === nTabs + 1);
    const nRows = await hjs(`document.querySelectorAll('.row').length`);
    check('历史记录页列出来了', nRows === H.all().length && nRows >= 3, `${nRows} 行`);
    await cap('h1-history.png');
    await hjs(`q.value = 'org'; q.dispatchEvent(new Event('input'))`);
    await wait(700);
    const hosts = await hjs(`[...document.querySelectorAll('.row .host')].map((e) => e.textContent)`);
    check('搜 org 只剩 example.org 的', hosts.length >= 1 && hosts.every((h) => h === 'example.org'), JSON.stringify(hosts));
    const n0h = H.all().length;
    await hjs(`document.querySelector('.row .x').click()`);
    await wait(500);
    check('删了一条', H.all().length === n0h - 1 && (await hjs(`document.querySelectorAll('.row').length`)) === hosts.length - 1);
    f.selectTab(ctx, cur.id);
    f.commands.history(ctx);
    await wait(300);
    check('再开历史记录: 跳到开着的那个, 不另开', ctx.active === hp.id && ctx.tabs.length === nTabs + 1);
    f.closeTab(ctx, hp.id);
    f.closed.pop();
    f.selectTab(ctx, cur.id);
    await wait(300);

    // ---- 书签 ----
    const M = f.marks();
    const viewY = () => cur.view.getBounds().y;
    check('还没书签时没有书签栏', (await bar(`document.getElementById('bmbar').hidden`)) && viewY() === 82);
    check('网页上有星星', await bar(`!document.getElementById('star').hidden`));
    await bar(`document.getElementById('star').click()`);
    await wait(1200);
    const bp = f.panels(ctx).bookmark;
    check('点星星加了书签、弹出小框', M.list().length === 1 && M.list()[0].url === 'https://example.org/' && bp?.shown);
    check('书签栏出来了, 网页往下挪了 30', viewY() === 112, viewY());
    await cap('b1-bookmark-added.png');
    await bp.view.webContents.executeJavaScript(`name.value = '例子'; name.dispatchEvent(new Event('input')); document.getElementById('f').requestSubmit()`);
    await wait(600);
    check('改名字、完成', !bp.shown && M.list()[0].title === '例子', M.list()[0].title);
    check('星星变蓝', await bar(`document.getElementById('star').classList.contains('on')`));
    const bmText = () => bar(`[...document.querySelectorAll('#bmlist .bm')].map((e) => e.textContent).join('|')`);
    check('书签栏上有它', (await bmText()) === '例子');
    M.add('https://example.com/', 'Example Domain');
    f.bookmarksChanged();
    await wait(400);
    // 点书签栏上的「Example Domain」: 在这个标签打开
    const bmBox = (i) => bar(`(() => { const r = document.querySelectorAll('#bmlist .bm')[${i}].getBoundingClientRect();
      return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
    const [bx, by] = await bmBox(1);
    win.webContents.sendInputEvent({ type: 'mouseDown', x: bx, y: by, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x: bx, y: by, button: 'left', clickCount: 1 });
    await settle();
    check('点书签栏上的书签, 在这个标签打开', urlOf(cur) === 'https://example.com/', urlOf(cur));
    // 拖着换顺序
    await mouseDrag(await bmBox(1), [(await bmBox(0))[0] - 30, by]);
    check('书签栏上拖着换顺序', M.list().map((b) => b.title).join('|') === 'Example Domain|例子' && (await bmText()) === 'Example Domain|例子',
      M.list().map((b) => b.title).join('|'));
    // 很多书签放不下
    const extra = [];
    for (let i = 1; i <= 25; i++) extra.push(M.add(`https://example.net/${i}`, `第 ${i} 个很长很长的书签名字`).id);
    f.bookmarksChanged();
    await wait(500);
    const cut = await bar(`document.querySelectorAll('#bmlist .bm.cut').length`);
    check('放不下的收进 »', cut > 0 && (await bar(`!document.getElementById('bmmore').hidden`)), `${cut} 个`);
    await cap('b2-bookmarks-bar.png');
    for (const id of extra) M.remove(id);
    f.bookmarksChanged();
    await wait(300);
    // 书签管理页
    f.commands.bookmarks(ctx);
    await settle();
    const mp = activeTabOf();
    const mjs = (js) => mp.view.webContents.executeJavaScript(js);
    check('书签管理页列出两个', urlOf(mp) === 'bookmarks.html' && (await mjs(`document.querySelectorAll('.row').length`)) === 2);
    await mjs(`document.querySelector('.row button').click()`);
    await wait(300);
    await mjs(`(() => { const f = document.querySelector('form.edit'); const [n, u] = f.querySelectorAll('input');
      n.value = '例子网站'; u.value = 'https://example.com/?a=1'; f.requestSubmit(); })()`);
    await wait(600);
    check('在管理页改名字和网址', M.list()[0].title === '例子网站' && M.list()[0].url === 'https://example.com/?a=1'
      && (await mjs(`document.querySelector('.row .title').textContent`)) === '例子网站' && (await bmText()) === '例子网站|例子');
    await cap('b3-manager.png');
    await mjs(`document.querySelectorAll('.row')[0].querySelectorAll('button')[1].click()`);
    await wait(600);
    check('在管理页删掉', M.list().length === 1 && (await mjs(`document.querySelectorAll('.row').length`)) === 1);
    f.closeTab(ctx, mp.id);
    f.closed.pop();
    f.selectTab(ctx, cur.id);
    // 书签栏能关掉
    const bmItem = Menu.getApplicationMenu().getMenuItemById('bmbar');
    bmItem.click();
    await wait(400);
    check('关掉书签栏, 网页挪回去', !M.bar && viewY() === 82 && (await bar(`document.getElementById('bmbar').hidden`)));
    bmItem.click();
    await wait(400);
    check('再打开书签栏', M.bar && viewY() === 112);
    // 加过书签的网页再点星星: 能删掉
    f.go('example.org');
    await settle();
    await bar(`document.getElementById('star').click()`);
    await wait(800);
    check('加过的再点星星, 小框写「修改书签」', bp.shown && (await bp.view.webContents.executeJavaScript('head.textContent')) === T.editBookmark);
    await bp.view.webContents.executeJavaScript(`document.getElementById('remove').click()`);
    await wait(600);
    check('删掉书签, 书签栏没了', !M.list().length && viewY() === 82 && !(await bar(`document.getElementById('star').classList.contains('on')`)));

    // ---- 书签文件夹, 从 Chrome 导入 ----
    {
      const M = f.marks();
      const before = M.list().length;
      const fo = M.addFolder('新闻');
      M.add('https://example.com/a', '甲', null, fo.id);
      const sub = M.addFolder('国外', fo.id);
      M.add('https://example.com/b', '乙', null, sub.id);
      M.add('https://example.com/c', '丙');
      f.bookmarksChanged();
      await wait(400);
      check('书签栏上有文件夹', await bar(`!!document.querySelector('#bmlist .bm[data-folder] svg')`));
      await cap('k1-folder-bar.png');
      // 点星星: 小框里能挑文件夹
      f.go('example.org');
      await settle();
      await bar(`document.getElementById('star').click()`);
      await wait(1000);
      const bp = f.panels(ctx).bookmark;
      const bjs = (js) => bp.view.webContents.executeJavaScript(js);
      const opts = await bjs(`[...folder.options].map((o) => o.textContent.trim())`);
      check('小框里列出文件夹', JSON.stringify(opts) === JSON.stringify([T.bookmarksBar, '新闻', '国外']), JSON.stringify(opts));
      await cap('k2-bubble-folder.png');
      await bjs(`folder.value = '${sub.id}'; folder.dispatchEvent(new Event('change')); document.getElementById('f').requestSubmit()`);
      await wait(600);
      const org = M.find('https://example.org/');
      check('挑了文件夹, 书签放进去', org && org.parent === sub.id && !bp.shown);
      // 书签管理页: 进文件夹、新建文件夹、拖进文件夹
      f.commands.bookmarks(ctx);
      await settle();
      const mp = activeTabOf();
      const mjs = (js) => mp.view.webContents.executeJavaScript(js);
      await mjs(`[...document.querySelectorAll('.row')].find((r) => r.textContent.includes('新闻')).querySelector('.title').click()`);
      await wait(400);
      const rows = () => mjs(`[...document.querySelectorAll('.row .title')].map((e) => e.textContent).join('|')`);
      check('管理页进文件夹, 上面有路径', (await rows()) === '甲|国外' && (await mjs(`document.getElementById('crumbs').textContent`)) === T.bookmarksBar + '›新闻',
        (await rows()) + ' ' + (await mjs(`document.getElementById('crumbs').textContent`)));
      await mjs(`document.getElementById('newfolder').click()`);
      await wait(600);
      await mjs(`(() => { const f = document.querySelector('form.edit'); f.querySelector('input').value = '读书'; f.requestSubmit(); })()`);
      await wait(600);
      check('新建文件夹、改名字', (await rows()) === '甲|国外|读书', await rows());
      await cap('k3-manager-folder.png');
      // 把「甲」拖到「读书」上
      const box = (name) => mjs(`(() => { const r = [...document.querySelectorAll('.row')].find((x) => x.querySelector('.title')?.textContent === ${JSON.stringify(name)}).getBoundingClientRect();
        return [Math.round(r.left + 200), Math.round(r.top + r.height / 2)]; })()`);
      const from = await box('甲');
      const to = await box('读书');
      const wc = mp.view.webContents;
      wc.sendInputEvent({ type: 'mouseDown', x: from[0], y: from[1], button: 'left', clickCount: 1 });
      for (let i = 1; i <= 8; i++) {
        wc.sendInputEvent({ type: 'mouseMove', x: from[0], y: Math.round(from[1] + ((to[1] - from[1]) * i) / 8), button: 'left' });
        await wait(40);
      }
      wc.sendInputEvent({ type: 'mouseUp', x: to[0], y: to[1], button: 'left', clickCount: 1 });
      await wait(600);
      const du = M.list().find((b) => b.title === '读书');
      check('拖到文件夹上: 放进去', M.find('https://example.com/a')?.parent === du?.id && (await rows()) === '国外|读书', await rows());
      // 删有书签的文件夹会先问 (测试里直接从数据删)
      f.closeTab(ctx, mp.id);
      f.closed.pop();
      M.remove(fo.id);
      M.remove(M.find('https://example.com/c').id);
      f.bookmarksChanged();
      check('删文件夹连里面的一起删', M.list().length === before, M.list().length);

      // 从 Chrome 导入: 假的 Chrome 资料夹和钥匙 (不碰真的)
      const { DatabaseSync } = require('node:sqlite');
      const chrome = require('./chrome.js');
      const cdir = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-fake-chrome-'));
      fs.mkdirSync(path.join(cdir, 'Default'));
      fs.writeFileSync(path.join(cdir, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Person 1' } } } }));
      fs.writeFileSync(path.join(cdir, 'Default', 'Bookmarks'), JSON.stringify({ roots: {
        bookmark_bar: { children: [{ type: 'url', name: 'Chrome 的书签', url: 'https://example.com/chrome' }, { type: 'folder', name: '工作', children: [{ type: 'url', name: '工作的书签', url: 'https://example.com/work' }] }] },
        other: { children: [{ type: 'url', name: '其他的', url: 'https://example.com/other' }] },
      } }));
      const secret = crypto.randomBytes(8).toString('hex');
      const pass = crypto.randomBytes(6).toString('hex');
      const user = 'u' + crypto.randomBytes(3).toString('hex');
      const db = new DatabaseSync(path.join(cdir, 'Default', 'Login Data'));
      db.exec('CREATE TABLE logins (origin_url TEXT, username_value TEXT, password_value BLOB, blacklisted_by_user INTEGER)');
      db.prepare('INSERT INTO logins VALUES (?, ?, ?, ?)').run('https://login.example.com/signin', user, chrome.macEncrypt(pass, chrome.macKey(secret)), 0);
      db.close();
      const old = { ...f.chromeOpts };
      f.chromeOpts.dir = cdir;
      f.chromeOpts.getSecret = async () => secret;
      f.commands.importChrome(ctx);
      await settle();
      const ip = activeTabOf();
      const ijs = (js) => ip.view.webContents.executeJavaScript(js);
      await wait(400);
      check('导入页: 一个个人资料就不让选, 书签密码都勾着', urlOf(ip) === 'import.html' && (await ijs(`profile.hidden && bm.checked && pw.checked === ${process.platform === 'darwin'}`)));
      await cap('k4-import.png');
      await ijs(`document.getElementById('go').click()`);
      for (let i = 0; i < 20 && !(await ijs(`msg.textContent.includes('${T.importDone.slice(0, 2)}')`)); i++) await wait(200);
      const top = M.children().map((b) => b.title);
      check('导入了书签: 书签栏上的照样、其他书签放进文件夹', top.includes('Chrome 的书签') && top.includes('工作') && top.includes(T.otherBookmarks)
        && M.find('https://example.com/work')?.parent === M.children().find((b) => b.title === '工作')?.id, JSON.stringify(top));
      if (process.platform === 'darwin') {
        const got = f.pwds().forOrigin('https://login.example.com');
        check('导入了密码', got.length === 1 && got[0].username === user && f.pwds().get(got[0].id).password === pass);
      }
      await cap('k5-imported.png');
      await ijs(`document.getElementById('go').click()`);
      await wait(800);
      check('再导入一次不多一份', M.list().filter((b) => b.url === 'https://example.com/chrome').length === 1);
      f.chromeOpts.getSecret = async () => { throw new Error('denied'); };
      if (process.platform === 'darwin') {
        await ijs(`bm.checked = false; document.getElementById('go').click()`);
        await wait(800);
        check('钥匙串不允许: 说一句', (await ijs('msg.textContent')) === T.importNoKey, await ijs('msg.textContent'));
      }
      Object.assign(f.chromeOpts, old);
      f.closeTab(ctx, ip.id);
      f.closed.pop();
      for (const b of M.children().filter((x) => ['Chrome 的书签', '工作', T.otherBookmarks].includes(x.title))) M.remove(b.id);
      for (const p of f.pwds().forOrigin('https://login.example.com')) f.pwds().remove(p.id);
      f.bookmarksChanged();
      fs.rmSync(cdir, { recursive: true, force: true });
      f.selectTab(ctx, cur.id);
      await wait(300);
    }

    // ---- 地址栏提示 ----
    await bar(`addr.focus(); addr.value = 'exa'; addr.dispatchEvent(new Event('input'))`);
    await wait(900);
    const sp = f.panels(ctx).suggest;
    const sjs = (js) => sp.view.webContents.executeJavaScript(js);
    const sugRows = () => sjs(`[...document.querySelectorAll('.row')].map((r) => r.className.replace('row ', '').replace(' sel', '') + ':'
      + r.querySelector('.main').textContent.replace(r.querySelector('.sub')?.textContent || '', ''))`);
    const rows = await sugRows();
    check('打 exa: 第一行搜 exa, 下面只有搜索建议, 不列打开过的网页', sp?.shown
      && JSON.stringify(rows) === JSON.stringify(['search:exa', 'search:exa 规则', 'search:exa 在线']), JSON.stringify(rows));
    check('搜索建议也来了 (测试时是假的)', (await sjs(`[...document.querySelectorAll('.row b')].map((b) => b.textContent).join('|')`)) === ' 规则| 在线');
    await cap('s1-suggest.png');
    await key('Down');
    const filled = await bar('addr.value');
    check('下键选第二行, 地址栏换成它', filled === 'exa 规则', filled);
    check('提示里第二行亮着', (await sjs(`document.querySelectorAll('.row')[1].classList.contains('sel')`)));
    await key('Escape');
    await wait(300);
    check('Esc 收起提示、地址栏回到打的字', !sp.shown && (await bar('addr.value')) === 'exa');
    await bar(`addr.value = 'exam'; addr.dispatchEvent(new Event('input'))`);
    await wait(900);
    const pickIdx = (await sugRows()).findIndex((r) => r.startsWith('search:exam 规则'));
    const pr = await sjs(`(() => { const r = document.querySelectorAll('.row')[${pickIdx}].getBoundingClientRect(); return [Math.round(r.left + 40), Math.round(r.top + r.height / 2)]; })()`);
    let gone = '';
    const idx0 = cur.view.webContents.navigationHistory.getActiveIndex();
    cur.view.webContents.once('did-start-navigation', (e) => { gone = e.url; });
    await painted(sp.view.webContents);
    sp.view.webContents.sendInputEvent({ type: 'mouseDown', x: pr[0], y: pr[1], button: 'left', clickCount: 1 });
    sp.view.webContents.sendInputEvent({ type: 'mouseUp', x: pr[0], y: pr[1], button: 'left', clickCount: 1 });
    await wait(500);
    check('点提示里的一行就去 DuckDuckGo 搜它', pickIdx > 0 && !sp.shown && gone.startsWith('https://duckduckgo.com/?q=')
      && decodeURIComponent(gone).includes('exam 规则'),
      `${gone} 第 ${pickIdx} 行 ${JSON.stringify(pr)} 提示还开着: ${sp.shown}`);
    await settle();
    cur.view.webContents.navigationHistory.goToIndex(idx0); // 回到点之前那一页 (测试时那次搜索被挡掉了)
    await settle();

    // ---- 新标签页中间的搜索框: 也有一样的提示, 列在那个框下面 ----
    const homeTab = f.addTab(ctx);
    f.selectTab(ctx, homeTab.id);
    await settle();
    const hwc = homeTab.view.webContents;
    const homeJs = (js) => hwc.executeJavaScript(js, true);
    const hkey = async (keyCode) => {
      hwc.sendInputEvent({ type: 'keyDown', keyCode });
      hwc.sendInputEvent({ type: 'keyUp', keyCode });
      await wait(250);
    };
    hwc.focus();
    await homeJs(`q.focus(); q.value = 'exa'; q.dispatchEvent(new Event('input')); 0`);
    await wait(900);
    const hrows = await sugRows();
    check('中间的框打 exa: 只列搜索建议', sp.shown
      && JSON.stringify(hrows) === JSON.stringify(['search:exa', 'search:exa 规则', 'search:exa 在线']), JSON.stringify(hrows));
    const hb = homeTab.view.getBounds();
    const qr = await homeJs(`(() => { const r = q.getBoundingClientRect(); return [r.left, r.bottom, r.width]; })()`);
    const sugBox = sp.view.getBounds();
    check('提示就在中间那个框下面, 一样宽', Math.abs(sugBox.x - Math.round(hb.x + qr[0])) <= 1 && Math.abs(sugBox.y - Math.round(hb.y + qr[1] + 4)) <= 1
      && Math.abs(sugBox.width - Math.round(qr[2])) <= 1, JSON.stringify({ sugBox, hb, qr }));
    check('打字时中间的框一直有焦点', (await homeJs('document.activeElement === q && document.hasFocus()')) === true);
    await cap('s2-home-suggest.png');
    await hkey('Down');
    const hfilled = await homeJs('q.value');
    check('下键选第二行, 中间的框换成它', hfilled === 'exa 规则'
      && (await sjs(`document.querySelectorAll('.row')[1].classList.contains('sel')`)), hfilled);
    await hkey('Escape');
    await wait(200);
    check('Esc 收起提示、框里回到打的字', !sp.shown && (await homeJs('q.value')) === 'exa');
    await homeJs(`q.value = 'exam'; q.dispatchEvent(new Event('input')); 0`);
    await wait(900);
    const hIdx = (await sugRows()).findIndex((r) => r.startsWith('search:exam 规则'));
    const hpr = await sjs(`(() => { const r = document.querySelectorAll('.row')[${hIdx}].getBoundingClientRect(); return [Math.round(r.left + 40), Math.round(r.top + r.height / 2)]; })()`);
    let hgone = '';
    hwc.once('did-start-navigation', (e) => { hgone = e.url; });
    await painted(sp.view.webContents);
    sp.view.webContents.sendInputEvent({ type: 'mouseDown', x: hpr[0], y: hpr[1], button: 'left', clickCount: 1 });
    sp.view.webContents.sendInputEvent({ type: 'mouseUp', x: hpr[0], y: hpr[1], button: 'left', clickCount: 1 });
    await wait(500);
    check('点一行就在这个标签里搜它', hIdx > 0 && !sp.shown && hgone.startsWith('https://duckduckgo.com/?q=') && decodeURIComponent(hgone).includes('exam 规则'),
      `${hgone} 第 ${hIdx} 行`);
    await settle();
    f.closeTab(ctx, homeTab.id);
    await settle();
    // 地址栏的提示还是好的 (换回来给地址栏用)
    await bar(`addr.focus(); addr.value = 'exa'; addr.dispatchEvent(new Event('input'))`);
    await wait(700);
    const tbBox = await bar(`(() => { const r = addr.getBoundingClientRect(); return [r.left, r.bottom]; })()`);
    check('地址栏再打字: 提示回到地址栏下面', sp.shown && Math.abs(sp.view.getBounds().y - Math.round(tbBox[1] + 4)) <= 1, JSON.stringify([sp.view.getBounds(), tbBox]));
    check('地址栏也不列打开过的网页', !(await sugRows()).some((r) => r.startsWith('history:') || r.startsWith('bookmark:')));
    await key('Escape');
    await bar('addr.blur()');
    await wait(300);

    // ---- 分屏 ----
    // 正在看第 4 个; 右键第 1 个选分屏: 两个并排
    const t1 = ctx.tabs[0];
    const t4 = ctx.tabs[3];
    f.splitTab(ctx, t1);
    await settle();
    check('分屏: 两个挨着、正在看点的那个', t4.pair === t1.id && t1.pair === t4.id
      && ctx.tabs.indexOf(t1) === ctx.tabs.indexOf(t4) + 1 && ctx.active === t1.id, order());
    check('两个网页都显示', ctx.tabs.filter((t) => t.view.getVisible()).length === 2
      && t1.view.getVisible() && t4.view.getVisible());
    await cap('4-split.png');

    // 点另一边: 地址栏改管那一边
    t4.view.webContents.focus();
    await wait(500);
    check('点了左边, 地址栏跟着变', ctx.active === t4.id && (await bar('addr.value')) === 'example.org');

    // 拖中间那条缝
    const d = await bar(`(() => { const r = divider.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + 200)]; })()`);
    const w0 = t4.view.getBounds().width;
    await mouseDrag(d, [d[0] - 250, d[1]]);
    const w1 = t4.view.getBounds().width;
    check('拖缝以后左边窄了 250 左右', Math.abs(w0 - w1 - 250) < 12, `${w0} -> ${w1}`);
    await cap('5-split-resized.png');

    f.swapSides(ctx, t4);
    await wait(500);
    check('左右对调', ctx.tabs.indexOf(t1) < ctx.tabs.indexOf(t4) && t1.view.getBounds().x < t4.view.getBounds().x);

    // 切到别的标签: 分屏的两个都藏起来, 标签上还连着
    const other = ctx.tabs.find((t) => !t.pair);
    f.selectTab(ctx, other.id);
    await wait(500);
    check('切走以后只显示一个', ctx.tabs.filter((t) => t.view.getVisible()).length === 1);
    await cap('6-split-hidden.png');
    // 拖分屏的那一组到最前面
    const p1 = await tabBox(t1.id);
    await mouseDrag([p1[0], p1[1]], [20, p1[1]]);
    check('分屏的两个一起拖到最前', ctx.tabs[0] === t1 && ctx.tabs[1] === t4, order());

    // 正在看的标签自己选分屏: 右边开个新标签页, 列出已经开着、还没分屏的标签, 点一个放进来
    f.addTab(ctx, 'https://example.org/', { background: true });
    f.addTab(ctx, 'https://example.com/', { background: true });
    await settle();
    const lone = ctx.tabs[2];
    f.selectTab(ctx, lone.id);
    await wait(300);
    f.splitTab(ctx, lone);
    await settle();
    const fresh = ctx.tabs[3];
    check('自己分屏: 右边开新标签页', fresh && fresh.pair === lone.id && ctx.active === fresh.id && urlOf(fresh) === 'home.html');
    const want = ctx.tabs.filter((t) => !t.pair).map((t) => String(t.id));
    const listed = await fresh.view.webContents.executeJavaScript(
      `[...document.querySelectorAll('#pick-list button')].map(b => b.querySelector('.title').textContent)`);
    check('列出没分屏的标签', listed.length === want.length && listed.length === 3, JSON.stringify(listed));
    await cap('7-pick.png');
    const chosen = ctx.tabs[ctx.tabs.length - 1];
    await fresh.view.webContents.executeJavaScript(`document.querySelectorAll('#pick-list button')[${want.length - 1}].click()`);
    await wait(800);
    check('点了一个, 它跟原来的并排', lone.pair === chosen.id && chosen.pair === lone.id && ctx.active === chosen.id
      && !ctx.tabs.includes(fresh) && ctx.tabs.indexOf(chosen) === ctx.tabs.indexOf(lone) + 1, order());
    check('两个都显示', lone.view.getVisible() && chosen.view.getVisible());
    await cap('7b-picked.png');

    // ---- 记下开着的标签, 下次打开照着开 ----
    f.saveSessionNow();
    const sess = JSON.parse(fs.readFileSync(path.join(dir, 'profile', 'session.json'), 'utf8'));
    check('记下了开着的标签', sess.windows.length === 1 && sess.windows[0].tabs.length === ctx.tabs.length
      && sess.windows[0].pairs.length * 2 === ctx.tabs.filter((t) => t.pair).length, JSON.stringify(sess.windows.map((w) => [w.tabs.length, w.pairs])));
    const visits0 = f.hist().all().length;
    const [rc] = f.restoreSession(sess);
    await settle(rc);
    const noCode = (t) => urlOf(t).replace(/code=-?\d+&/, ''); // 打不开的网页, 两次的错误编号可能不一样 (网络切换)
    const same = rc.tabs.map(noCode).join(' ') === ctx.tabs.map(noCode).join(' ');
    check('照着记下的开出来: 标签、正在看的、分屏都一样', same && rc.tabs.indexOf(rc.tabs.find((t) => t.id === rc.active)) === ctx.tabs.indexOf(activeTabOf())
      && rc.tabs.filter((t) => t.pair).length === ctx.tabs.filter((t) => t.pair).length,
    `\n      原来 ${ctx.tabs.map(urlOf).join(' ')} 第 ${ctx.tabs.indexOf(activeTabOf())} 个\n      开出 ${rc.tabs.map(urlOf).join(' ')} 第 ${rc.tabs.indexOf(rc.tabs.find((t) => t.id === rc.active))} 个`);
    check('后退记录也在', rc.tabs.some((t) => t.view.webContents.navigationHistory.canGoBack()));
    check('开出来的不算新的历史记录', f.hist().all().length === visits0, `${visits0} -> ${f.hist().all().length}`);
    await cap('7c-restored.png');
    rc.win.close();
    await wait(500);
    f.closed.pop();
    // 关掉分屏的一边: 另一边变回普通标签
    f.closeTab(ctx, chosen.id);
    await wait(500);
    check('关掉一边, 另一边留着', !lone.pair && ctx.active === lone.id && lone.view.getVisible());
    f.unsplit(ctx, t1);
    await wait(300);
    check('取消分屏', !t1.pair && !t4.pair);

    // ---- 拦截广告 (测试时用两条自己的规则: 网址里有 zhixin-test-ad. 的不让拿, class 是 zhixin-test-banner 的藏起来) ----
    const siteLog = []; // 测试网站收到的每个请求 (看带没带 Cookie、GPC, 网址里有没有跟踪尾巴)
    const site = http.createServer((req, res) => {
      const u = req.url.split('?')[0];
      siteLog.push({ url: req.url, host: req.headers.host, cookie: req.headers.cookie || '', gpc: req.headers['sec-gpc'] || '', origin: req.headers.origin, referer: req.headers.referer });
      if (u === '/tp-set') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'tp=1; SameSite=None; Secure; Path=/' });
        return res.end('<!doctype html><title>存 Cookie</title>');
      }
      const js = {
        '/zhixin-test-ad.js': 'window.adLoaded = true',
        '/fine.js': 'window.fineLoaded = true',
        // 网站自己的 service worker: /swz/ 下面的网页都由它接手打开 (不经过网络), 网页上写着它收到的是什么请求
        '/swz-sw.js': `self.addEventListener('install', () => self.skipWaiting());
          self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));
          self.addEventListener('fetch', (e) => { if (e.request.mode === 'navigate') e.respondWith(new Response('<!doctype html><title>sw</title>sw ' + e.request.method + ' ' + e.request.url, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })); });`,
        '/cookie.js': `for (const [c, v] of [['.cmplz-accept', 'accept'], ['.cmplz-deny', 'deny']]) {
          document.querySelector(c).addEventListener('click', () => {
            window.choice = v;
            document.cookie = 'cmplz_banner-status=dismissed; path=/';
            document.querySelector('.cmplz-cookiebanner').style.display = 'none';
          });
        }`,
      }[u];
      if (js) {
        res.writeHead(200, { 'Content-Type': 'text/javascript' });
        return res.end(js);
      }
      if (u === '/i.png') { // 一个像素的红点, 网站图标用 (要在写网页的头之前)
        res.writeHead(200, { 'Content-Type': 'image/png' });
        return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (u === '/cookie') {
        return res.end(`<!doctype html><title>Cookie 测试</title><h1>正文</h1>
          <div id="cmplz-cookiebanner-container"><div class="cmplz-cookiebanner" style="position:fixed;left:0;right:0;bottom:0;padding:24px;background:#eee">
          我们用 Cookie <button class="cmplz-accept">接受</button> <button class="cmplz-deny">拒绝</button></div></div>
          <script src="/cookie.js"></script>`);
      }
      if (u === '/tp-page') {
        return res.end(`<!doctype html><title>第三方 Cookie 测试</title><script>addEventListener('message', (e) => { window.got = e.data })</script>
          <iframe src="http://localhost:${site.address().port}/tp-frame"></iframe>`);
      }
      if (u === '/tp-frame') {
        return res.end(`<!doctype html><script>document.cookie = 'tpjs=1; SameSite=None; Secure';
          parent.postMessage({ cookie: document.cookie, gpc: navigator.globalPrivacyControl }, '*')</script>`);
      }
      if (u === '/cmp-page') {
        return res.end(`<!doctype html><title>小框里的 Cookie 弹窗</title><h1>正文</h1>
          <script>addEventListener('message', (e) => { if (e.data?.cmp) window.frameChoice = e.data.cmp })</script>
          <iframe src="http://localhost:${site.address().port}/cmp-frame" style="width:600px;height:120px;border:0"></iframe>`);
      }
      if (u === '/cmp-frame') {
        return res.end(`<!doctype html><div id="test-cmp" style="padding:20px;background:#eee">我们用 Cookie
          <button class="accept">接受</button> <button class="reject">拒绝</button></div>
          <script>for (const [c, v] of [['.accept', 'accept'], ['.reject', 'deny']]) {
            document.querySelector(c).addEventListener('click', () => {
              document.getElementById('test-cmp').style.display = 'none';
              parent.postMessage({ cmp: v }, '*');
            });
          }</script>`);
      }
      if (u === '/frame-login') {
        return res.end('<!doctype html><title>小框里的登录</title><iframe src="/login" style="width:500px;height:200px;border:0"></iframe>');
      }
      if (u === '/login') {
        return res.end(`<!doctype html><title>登录测试</title><form action="/welcome" method="post">
          <input name="u" autocomplete="username"> <input name="p" type="password"> <button>登录</button></form>`);
      }
      if (u === '/iconpage') {
        return res.end('<!doctype html><title>图标</title><link rel="icon" href="/i.png"><h1>图标</h1>');
      }
      if (u === '/ad') {
        return res.end(`<!doctype html><title>广告测试</title><h1>正文</h1><div class="zhixin-test-banner">广告</div>
          <script src="/zhixin-test-ad.js"></script><script src="/fine.js"></script>`);
      }
      res.end(`<!doctype html><title>权限测试</title><h1>${u}</h1>`);
    });
    await new Promise((r) => site.listen(0, '127.0.0.1', r));
    site.on('upgrade', (req, sock) => { // WebSocket: 只记下请求带了什么
      siteLog.push({ url: req.url, host: req.headers.host, origin: req.headers.origin, referer: req.headers.referer, ws: true });
      sock.destroy();
    });
    const base = `http://127.0.0.1:${site.address().port}`;
    const origin = base;
    const pjs = (js, t = activeTabOf()) => t.view.webContents.executeJavaScript(js, true);
    const adState = (t) => pjs(`({ ad: !!window.adLoaded, fine: !!window.fineLoaded,
      banner: getComputedStyle(document.querySelector('.zhixin-test-banner')).display })`, t);
    check('拦截名单准备好了', f.adblock.ready());
    const blocked0 = f.stats().week();
    f.go(`${base}/ad`);
    await settle();
    let adSt = await adState();
    check('平常窗口拦下的算进最近 7 天', f.stats().week() > blocked0, `${blocked0} -> ${f.stats().week()}`);
    check('广告脚本被拦了, 正常的脚本照样拿', !adSt.ad && adSt.fine, JSON.stringify(adSt));
    check('广告的位置藏起来了', adSt.banner === 'none', adSt.banner);

    // ---- 网站设置的小框: 关掉这个网站的拦截 ----
    check('网页上有网站设置按钮', await bar(`!document.getElementById('site').hidden`));
    await bar(`document.getElementById('site').click()`);
    await wait(900);
    const sitePanel = f.panels(ctx).site;
    const siteJs = (js) => sitePanel.view.webContents.executeJavaScript(js);
    check('点了弹出网站设置: 拦截广告 (开着)、关掉就忘了这个网站 (关着)', sitePanel?.shown && (await siteJs(`[...document.querySelectorAll('.opt')].map((o) => o.querySelector('span').textContent + o.querySelector('.switch').checked).join()`)) === `${T.blockAds}true,${T.forgetSite}false` && (await siteJs(`head.textContent`)) === `127.0.0.1:${site.address().port}`);
    await cap('p1-site.png');
    await siteJs(`document.querySelector('.opt .switch').click()`);
    await settle();
    adSt = await adState();
    check('关掉以后重新加载, 这个网站不拦了', f.adblock.isPaused(base) && adSt.ad && adSt.banner !== 'none', JSON.stringify(adSt));
    f.adblock.setPaused(base, true); // 再打开
    f.adblock.setPaused(base, false);
    sitePanel.view.webContents.executeJavaScript('window.blur()');
    hidePanelOf('site');
    f.pageOf(ctx).reload();
    await settle();
    adSt = await adState();
    check('打开回来, 又拦了', !f.adblock.isPaused(base) && !adSt.ad && adSt.banner === 'none', JSON.stringify(adSt));

    // ---- 自动拒绝 Cookie 弹窗 (测试页仿一个常见的 Cookie 弹窗 Complianz, 用 DuckDuckGo 真的规则) ----
    f.go(`${base}/cookie`);
    await settle();
    for (let i = 0; i < 30 && !(await pjs('window.choice || ""')); i++) await wait(200);
    const ck = await pjs(`({ choice: window.choice || '', shown: getComputedStyle(document.querySelector('.cmplz-cookiebanner')).display })`);
    check('Cookie 弹窗自动点了拒绝, 弹窗没了', ck.choice === 'deny' && ck.shown === 'none', JSON.stringify(ck));
    const cd = f.consent.done(activeTabOf().view.webContents);
    check('认出是哪一家的弹窗', cd.some((x) => x.type === 'autoconsentDone' && /complianz/i.test(x.cmp)), JSON.stringify(cd));
    await cap('c1-cookie.png');

    // ---- 嵌在小框 (iframe) 里的 Cookie 弹窗: 小框里也跑拒绝程序 (测试用一条自己的规则, 只认这个测试页的小框) ----
    f.consent.useRules([{
      name: 'zhixin-test-frame',
      runContext: { main: false, frame: true, urlPattern: '^http://localhost:\\d+/cmp-frame' },
      prehideSelectors: [],
      detectCmp: [{ exists: '#test-cmp' }],
      detectPopup: [{ visible: '#test-cmp' }],
      optIn: [{ waitForThenClick: '#test-cmp .accept' }],
      optOut: [{ waitForThenClick: '#test-cmp .reject' }],
    }]);
    f.go(`${base}/cmp-page`);
    await settle();
    for (let i = 0; i < 30 && !(await pjs('window.frameChoice || ""')); i++) await wait(200);
    check('小框里的 Cookie 弹窗也自动点了拒绝', (await pjs('window.frameChoice || ""')) === 'deny', await pjs('window.frameChoice || ""'));
    check('认出是小框里的那个弹窗', f.consent.done(activeTabOf().view.webContents).some((x) => x.type === 'autoconsentDone' && x.cmp === 'zhixin-test-frame'),
      JSON.stringify(f.consent.done(activeTabOf().view.webContents)));
    await cap('c2-cookie-frame.png');

    // ---- 挡第三方 Cookie (127.0.0.1 的网页里嵌 localhost 的, 算两个网站) ----
    const tpOther = `http://localhost:${site.address().port}`;
    f.go(`${tpOther}/tp-set`);
    await settle();
    f.go(`${base}/tp-page`);
    await settle();
    for (let i = 0; i < 20 && !(await pjs('window.got || null')); i++) await wait(150);
    const tp = await pjs('window.got || null');
    const tpReq = siteLog.filter((r) => r.url === '/tp-frame').at(-1);
    check('嵌在别的网站里: 请求不带它的 Cookie, 也存不了、读不到', !!tp && tp.cookie === '' && tpReq?.cookie === '', JSON.stringify({ tp, tpReq }));
    f.go(`${tpOther}/tp-frame`);
    await settle();
    check('直接打开那个网站: 它自己的 Cookie 照样有', /tp=1/.test(siteLog.filter((r) => r.url === '/tp-frame').at(-1)?.cookie || ''));

    // ---- 「别卖我的数据」信号 (GPC) ----
    check('请求都带 Sec-GPC: 1 (嵌着的也带)', tpReq?.gpc === '1' && siteLog.filter((r) => r.url === '/tp-page').at(-1)?.gpc === '1');
    check('网页里和嵌着的小框里 navigator.globalPrivacyControl 都是 true', (await pjs('navigator.globalPrivacyControl')) === true && tp?.gpc === true);

    // ---- 网址里的跟踪尾巴 ----
    const cleanFrom = siteLog.length;
    f.go(`${base}/clean?utm_source=news&id=5&fbclid=abc#top`);
    await settle();
    check('打开时去掉了跟踪尾巴, 别的留着', urlOf(activeTabOf()) === `${base}/clean?id=5#top`, urlOf(activeTabOf()));
    const cleanReqs = siteLog.slice(cleanFrom).map((r) => r.url);
    check('带尾巴的网址根本没发给网站', cleanReqs.includes('/clean?id=5') && !cleanReqs.some((x) => /utm_|fbclid/.test(x)), JSON.stringify(cleanReqs));
    {
      // 网站自己的 service worker 接手打开网页 (请求不经过网络, Brave 1.101 修的同一个毛病): 也要去掉
      const swBody = () => pjs('document.body.textContent');
      const swGo = async (fn) => {
        await fn();
        for (let i = 0; i < 30 && !/^sw /.test(await swBody().catch(() => '')); i++) await wait(100);
        await settle();
      };
      check('网站的 service worker 装好了', (await pjs(`navigator.serviceWorker.register('/swz-sw.js', { scope: '/swz/' }).then((r) => new Promise((ok) => {
        const w = r.installing || r.waiting || r.active;
        if (w.state === 'activated') ok(true);
        else w.addEventListener('statechange', () => w.state === 'activated' && ok(true));
      }))`)) === true);
      await swGo(() => f.go(`${base}/swz/a?utm_source=news&id=6`));
      check('网站的 service worker 接手打开: 地址栏打开的也去掉了跟踪尾巴', urlOf(activeTabOf()) === `${base}/swz/a?id=6` && (await swBody()) === `sw GET ${base}/swz/a?id=6`,
        `${urlOf(activeTabOf())} ${await swBody()}`);
      await swGo(() => pjs(`location.href = '/swz/b?fbclid=x&id=7'; 0`));
      check('网站的 service worker 接手打开: 网页里点过去的也去掉了', urlOf(activeTabOf()) === `${base}/swz/b?id=7` && (await swBody()) === `sw GET ${base}/swz/b?id=7`,
        `${urlOf(activeTabOf())} ${await swBody()}`);
      await swGo(() => pjs(`document.body.innerHTML = '<form method="post" action="/swz/c?utm_source=x"><input name="q" value="1"><button>提交</button></form>';
        document.querySelector('button').click(); 0`));
      check('用 POST 提交的表单不改 (改了填的东西就丢了)', (await swBody()) === `sw POST ${base}/swz/c?utm_source=x`, await swBody());
      await pjs('navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister()))).then(() => 0)');
    }
    const { clipboard } = require('electron');
    const realWrite = clipboard.writeText;
    let copied = null;
    clipboard.writeText = (t) => { copied = t; }; // 不碰真的剪贴板
    if (clipboard.writeText !== realWrite) {
      menuOf({ linkURL: 'https://example.com/a?utm_medium=mail&b=1&gclid=z' }).find((i) => i.label === T.copyLink).click();
    }
    clipboard.writeText = realWrite;
    check('右键拷贝链接也去掉了', copied === 'https://example.com/a?b=1', String(copied));

    // ---- 网站要权限: 先问 ----
    const permPanel = () => f.panels(ctx).perm;
    const pjsPanel = (js) => permPanel().view.webContents.executeJavaScript(js);
    f.go(`${base}/perm`);
    await settle();
    pjs(`navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(() => window.cam = 'ok', (e) => window.cam = e.name)`);
    await wait(900);
    check('要摄像头和麦克风: 弹出询问', permPanel()?.shown && (await pjsPanel(`document.querySelectorAll('.want').length`)) === 2,
      await pjsPanel(`document.body.innerText`).catch(() => ''));
    await cap('p2-ask-camera.png');
    await pjsPanel(`document.getElementById('block').click()`);
    await wait(600);
    check('点不允许: 网页拿不到、记下来了', (await pjs('window.cam')) === 'NotAllowedError' && !permPanel().shown
      && f.perms().get(origin, 'camera') === 'block' && f.perms().get(origin, 'microphone') === 'block', await pjs('window.cam'));
    pjs(`Notification.requestPermission().then((r) => window.note = r)`);
    await wait(900);
    check('要发通知: 弹出询问', permPanel().shown && (await pjsPanel(`document.querySelector('.want').textContent`)) === T.ask.notifications);
    await pjsPanel(`document.getElementById('allow').click()`);
    await wait(600);
    check('点允许: 网页拿到了、记下来了', (await pjs('window.note')) === 'granted' && f.perms().get(origin, 'notifications') === 'allow'
      && (await pjs('Notification.permission')) === 'granted');
    pjs(`navigator.mediaDevices.getUserMedia({ audio: true }).then(() => window.mic = 'ok', (e) => window.mic = e.name)`);
    await wait(700);
    check('不允许过的再要: 不问, 直接不给', !permPanel().shown && (await pjs('window.mic')) === 'NotAllowedError');
    pjs(`navigator.geolocation.getCurrentPosition(() => window.geo = 'ok', (e) => window.geo = e.code)`);
    await wait(900);
    check('要位置: 弹出询问', permPanel().shown);
    f.go(`${base}/other`);
    await settle();
    check('没回答就换了网页: 小框收起, 没记', !permPanel().shown && f.perms().get(origin, 'location') === null);
    await bar(`document.getElementById('site').click()`);
    await wait(900);
    const kinds = await siteJs(`[...document.querySelectorAll('.opt')].map((o) => o.querySelector('span').textContent + (o.querySelector('.switch').checked ? '开' : '关')).join(' ')`);
    check('网站设置里列出记过的权限', kinds === [T.blockAds + '开', T.kind.camera + '关', T.kind.microphone + '关', T.kind.notifications + '开', T.forgetSite + '关'].join(' '), kinds);
    await cap('p3-site-perms.png');
    await siteJs(`document.querySelectorAll('.opt .switch')[1].click()`);
    await wait(300);
    check('在网站设置里把摄像头改成允许', f.perms().get(origin, 'camera') === 'allow');
    hidePanelOf('site');

    // ---- 关掉就忘了这个网站: 这个网站的标签全关了, 它的 Cookie 和存的东西都删掉 ----
    {
      const S4 = require('electron').session.defaultSession;
      const FG = `<title>f</title><script>if (location.pathname === '/read') document.title = 'k=' + (localStorage.getItem('k') || 'none');
        else { document.cookie = 'k=1; max-age=99999; path=/'; localStorage.setItem('k', '1'); }</script>`;
      S4.protocol.handle('https', (req) => (new URL(req.url).hostname.endsWith('forget.test')
        ? new Response(FG, { headers: { 'content-type': 'text/html' } }) : S4.fetch(req, { bypassCustomProtocolHandlers: true })));
      const cookiesOf = async () => (await S4.cookies.get({ url: 'https://forget.test/' })).length + (await S4.cookies.get({ url: 'https://www.forget.test/' })).length;
      const fa = f.addTab(ctx, 'https://forget.test/');
      await settle();
      check('网站设置里有「关掉就忘了这个网站」(关着)', f.siteInfo(ctx).forget === false);
      f.siteChange(ctx, 'forget', true);
      check('打开: 记下了 (按整个网站)', f.siteInfo(ctx).forget === true && f.forget().list().includes('forget.test'));
      const fb2 = f.addTab(ctx, 'https://www.forget.test/');
      await settle();
      check('这个网站存了 Cookie', (await cookiesOf()) === 2, String(await cookiesOf()));
      f.closeTab(ctx, fa.id);
      f.closed.pop();
      await f.forgetSweep();
      check('还有这个网站的标签开着: 不删', (await cookiesOf()) === 2);
      f.closeTab(ctx, fb2.id);
      f.closed.pop();
      await f.forgetSweep();
      check('这个网站的标签全关了: Cookie 都删了 (子网站的也是)', (await cookiesOf()) === 0, String(await cookiesOf()));
      const fr = f.addTab(ctx, 'https://forget.test/read');
      await settle();
      check('存的东西 (localStorage) 也删了', fr.view.webContents.getTitle() === 'k=none', fr.view.webContents.getTitle());
      f.siteChange(ctx, 'forget', false);
      check('关掉: 不记了', f.siteInfo(ctx).forget === false && !f.forget().list().includes('forget.test'));
      f.closeTab(ctx, fr.id);
      f.closed.pop();
      for (const u of ['https://forget.test/', 'https://www.forget.test/']) for (const c of await S4.cookies.get({ url: u })) await S4.cookies.remove(u, c.name);
      S4.protocol.unhandle('https');
      await settle();
    }

    // ---- 内存紧时让后台标签睡着: 很久没看的关掉网页那边的程序, 点回来重新打开; 填了字的不睡 ----
    {
      const S5 = require('electron').session.defaultSession;
      S5.protocol.handle('https', (req) => (new URL(req.url).hostname.endsWith('sleep.test')
        ? new Response(`<title>${new URL(req.url).hostname}</title><input id="i"><script>window.n = 1</script>`, { headers: { 'content-type': 'text/html' } })
        : S5.fetch(req, { bypassCustomProtocolHandlers: true })));
      const cur = f.activeTab(ctx);
      const sa = f.addTab(ctx, 'https://a.sleep.test/', { background: true });
      const sb = f.addTab(ctx, 'https://b.sleep.test/', { background: true });
      await settle();
      await wait(500);
      await sb.view.webContents.executeJavaScript(`document.getElementById('i').value = '写了一半'`);
      for (const t of f.windows.values()) for (const x of t.tabs) x.seenAt = Date.now();
      check('内存不紧: 一个都不睡', (await f.sleepCheck('normal')) === 0);
      check('刚看过的不睡', (await f.sleepCheck('warn')) === 0);
      sa.seenAt = sb.seenAt = 0;
      cur.seenAt = 0;
      const n = await f.sleepCheck('critical');
      await wait(600);
      check('内存紧: 很久没看的后台标签睡着了, 正在看的、填了字的不睡', n === 1 && sa.asleep && !sb.asleep && !cur.asleep && sa.view.webContents.isCrashed() && !sb.view.webContents.isCrashed(),
        JSON.stringify([n, sa.asleep, sb.asleep, cur.asleep]));
      check('睡着的不换成崩溃提示页, 标签名字还在', sa.view.webContents.getURL() === 'https://a.sleep.test/' && f.tabTitle(sa) === 'a.sleep.test', sa.view.webContents.getURL() + ' ' + f.tabTitle(sa));
      check('标签栏上睡着的淡一点', await bar(`document.querySelectorAll('.tab.asleep').length === 1`));
      f.selectTab(ctx, sa.id);
      await settle();
      await wait(300);
      check('点回来: 醒了、重新打开了', !sa.asleep && !sa.view.webContents.isCrashed() && (await sa.view.webContents.executeJavaScript('window.n')) === 1
        && sa.view.webContents.getURL() === 'https://a.sleep.test/' && (await bar(`document.querySelectorAll('.tab.asleep').length === 0`)));
      f.selectTab(ctx, cur.id);
      for (const t of [sa, sb]) {
        f.closeTab(ctx, t.id);
        f.closed.pop();
      }
      S5.protocol.unhandle('https');
      await settle();
    }

    await shareChecks();

    // ---- 网页开的小窗口 (登录那种): 只许网页、空白页; 小窗口里再开的照样管 ----
    {
      const { BrowserWindow } = require('electron');
      const wins = () => BrowserWindow.getAllWindows().length;
      const n0 = wins();
      const was = activeTabOf();
      await poke(activeTabOf().view.webContents);
      await pjs(`window.open('${base}/second', 'zxpop', 'popup,width=420,height=320'); 0`);
      for (let i = 0; i < 30 && wins() === n0; i++) await wait(100);
      const pop = [...(ctx.popups || [])][0];
      check('网页开的登录小窗口照开', wins() === n0 + 1 && !!pop && !pop.isDestroyed(), `${wins() - n0}`);
      if (pop) {
        for (let i = 0; i < 30 && (pop.webContents.isLoading() || pop.webContents.getURL() !== `${base}/second`); i++) await wait(100);
        const tn = ctx.tabs.length;
        await poke(pop.webContents);
        await pop.webContents.executeJavaScript(`window.open('${base}/third'); window.open('file:///etc/hosts', 'f', 'popup'); 0`, true);
        await wait(700);
        await settle();
        const third = ctx.tabs.find((t) => urlOf(t) === `${base}/third`);
        check('小窗口里开的新标签开在原来的窗口里, 本机文件不开', ctx.tabs.length === tn + 1 && !!third && wins() === n0 + 1, `${ctx.tabs.length - tn} ${wins() - n0}`);
        if (third) f.closeTab(ctx, third.id);
        // 小窗口里点右键: 跟标签里一样有菜单, 跟标签有关的 (分屏、加书签、拦截这个东西) 不给; 新标签开在原来的窗口里
        const pm = (o) => f.popupMenu(ctx, was, pop.webContents, P(o));
        const pl = (o) => pm(o).map((i) => i.label || '—');
        const linkM = pl({ linkURL: `${base}/fourth`, linkText: 'x' });
        const blankM = pl({});
        check('小窗口里右键: 有菜单, 链接能开成标签, 没有分屏、加书签、拦截这个东西', pop.webContents.listenerCount('context-menu') > 0
          && linkM.includes(T.openLinkTab) && linkM.includes(T.copyLink) && !linkM.includes(T.openLinkSplit)
          && blankM.includes(T.reload) && blankM.includes(T.inspect) && !blankM.includes(T.bookmarkPage) && !blankM.includes(T.blockEl), `${linkM.join(' | ')} // ${blankM.join(' | ')}`);
        const tn2 = ctx.tabs.length;
        pm({ linkURL: `${base}/fourth`, linkText: 'x' }).find((i) => i.label === T.openLinkTab).click();
        await settle();
        const fourth = ctx.tabs.find((t) => urlOf(t) === `${base}/fourth`);
        check('小窗口里右键「在新标签页中打开」: 开在原来的窗口里', ctx.tabs.length === tn2 + 1 && !!fourth && wins() === n0 + 1);
        if (fourth) f.closeTab(ctx, fourth.id);
        pop.close();
        for (let i = 0; i < 20 && ctx.popups.size; i++) await wait(100);
        check('小窗口关了就不记着', ctx.popups.size === 0 && wins() === n0);
        f.selectTab(ctx, was.id);
        await settle();
      }
    }

    // ---- 无痕窗口 ----
    check('文件菜单里有新建无痕窗口 Cmd+Shift+N', Menu.getApplicationMenu().items.flatMap((x) => x.submenu?.items || [])
      .some((i) => i.label === T.newPrivate && i.accelerator === 'CmdOrCtrl+Shift+N'));
    await pjs(`document.cookie = 'plain=1; path=/'`);
    const visitsP = f.hist().all().length;
    const closedP = f.closed.length;
    const blockedP = f.stats().week();
    f.openPrivate(`${base}/ad`);
    await wait(300);
    const privCtx = [...f.windows.values()].find((c) => c.private);
    await settle(privCtx);
    check('无痕窗口拦下的不算数', f.stats().week() === blockedP, `${blockedP} -> ${f.stats().week()}`);
    const privTab = privCtx?.tabs[0];
    check('开了无痕窗口, 用另外的 session', !!privCtx && privCtx.ses !== ctx.ses && privCtx.ses === f.privateSes());
    check('无痕窗口样子不一样 (深色、右上角有图标)', await privCtx.win.webContents.executeJavaScript(
      `document.body.classList.contains('private') && !document.getElementById('private-mark').hidden`));
    adSt = await adState(privTab);
    check('无痕窗口里也拦广告', !adSt.ad && adSt.fine && adSt.banner === 'none', JSON.stringify(adSt));
    {
      // 无痕窗口里关掉这个网站的拦截: 只管这个无痕窗口, 不记进平常的 (不写进 adblock.json)
      await privCtx.win.webContents.executeJavaScript(`document.getElementById('site').click()`);
      await wait(900);
      const sp = f.panels(privCtx).site;
      await sp.view.webContents.executeJavaScript(`document.querySelector('.opt .switch').click()`);
      await settle(privCtx);
      const st = await adState(privTab);
      check('无痕窗口里关掉拦截: 这个窗口里不拦了, 平常的照样拦、不记下来', f.adblock.isPaused(base, privCtx.ses) && !f.adblock.isPaused(base) && st.ad
        && !(() => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'profile', 'adblock.json'), 'utf8')).paused || []; } catch { return []; } })().includes('127.0.0.1'), JSON.stringify(st));
      await sp.view.webContents.executeJavaScript(`document.querySelector('.opt .switch').click()`);
      await settle(privCtx);
      sp.view.webContents.executeJavaScript('window.blur()');
      await wait(300);
      check('无痕窗口里再打开拦截', !f.adblock.isPaused(base, privCtx.ses) && !(await adState(privTab)).ad);
    }
    check('无痕窗口看不到平常的 cookie', (await pjs('document.cookie', privTab)) === '');
    await pjs(`document.cookie = 'secret=2; path=/'`, privTab);
    check('平常的窗口看不到无痕的 cookie', (await pjs('document.cookie')).includes('plain=1') && !(await pjs('document.cookie')).includes('secret'));
    privTab.view.webContents.loadURL(`${base}/second`);
    await settle(privCtx);
    check('无痕窗口不记历史记录', f.hist().all().length === visitsP, `${visitsP} -> ${f.hist().all().length}`);
    check('记开着的标签时不算无痕窗口', f.sessionData().windows.length === 1);
    pjs(`Notification.requestPermission().then((r) => window.note = r)`, privTab);
    await wait(900);
    check('无痕窗口里平常允许过的通知还要再问', privCtx.panels.perm?.shown);
    await wait(600);
    console.log('  无痕窗口的询问框', JSON.stringify(privCtx.panels.perm.view.getBounds()), privCtx.panels.perm.view.getVisible(), privCtx.panels.perm.ready, JSON.stringify(privCtx.addr));
    const capWin = privCtx.win;
    {
      const id = capWin.getMediaSourceId().split(':')[1];
      try {
        execFileSync('screencapture', ['-x', '-o', `-l${id}`, path.join(dir, 'p4-private.png')], { stdio: 'ignore' });
      } catch {
        // 截不了就算了
      }
      console.log('p4-private.png  无痕窗口');
    }
    await privCtx.panels.perm.view.webContents.executeJavaScript(`document.getElementById('allow').click()`);
    await wait(400);
    check('无痕窗口里允许的不记进平常的', f.perms().get(origin, 'notifications') === 'allow' && (await pjs('window.note', privTab)) === 'granted');
    await poke(privTab.view.webContents);
    await pjs(`window.open('${base}/second', 'zxpop', 'popup,width=420,height=320'); 0`, privTab);
    for (let i = 0; i < 30 && !privCtx.popups?.size; i++) await wait(100);
    const privPop = [...(privCtx.popups || [])][0];
    // 无痕窗口里下载: 只列在无痕窗口里, 平常窗口的下载列表看不到
    const dlN = f.dl.items().length;
    f.dl.start(privTab.view.webContents, 'data:application/octet-stream;base64,aGk=');
    for (let i = 0; i < 30 && !f.dl.items(privCtx.ses).some((d) => d.state === 'completed'); i++) await wait(100);
    check('无痕窗口里下的只列在无痕窗口里', f.dl.items(privCtx.ses).length === 1 && f.dl.items().length === dlN && f.dl.summary().count === dlN,
      `${f.dl.items(privCtx.ses).length} ${f.dl.items().length - dlN}`);
    f.addTab(privCtx, `${base}/third`);
    await settle(privCtx);
    f.closeTab(privCtx, privCtx.active);
    check('关掉无痕的标签不进找回列表', f.closed.length === closedP);
    privCtx.win.close();
    await wait(800);
    check('无痕窗口关了也不进找回列表, 东西清掉了', f.closed.length === closedP && !f.privateSes() && f.windows.size === 1);
    check('无痕窗口关了, 它的网页开的小窗口也一起关了', !!privPop && privPop.isDestroyed());
    check('无痕窗口关了, 那边的下载从列表里拿掉', !f.dl.items(privCtx.ses).length && f.dl.items().length === dlN);
    f.openPrivate(`${base}/again`);
    await wait(300);
    const privCtx2 = [...f.windows.values()].find((c) => c.private);
    await settle(privCtx2);
    check('再开无痕窗口: 上次的 cookie 没了', (await pjs('document.cookie', privCtx2.tabs[0])) === '');
    privCtx2.win.close();
    await wait(800);

    // ---- 新标签页: 小乌龟、搜索 / Duck.ai、常用网站、最近拦了多少 ----
    {
      const FV = f.favs();
      const nt = f.addTab(ctx);
      f.selectTab(ctx, nt.id);
      await settle();
      const nwc = nt.view.webContents;
      const njs = (js) => nwc.executeJavaScript(js, true);
      const tiles = (wc = nwc) => wc.executeJavaScript(`[...document.querySelectorAll('a.fav')].map((a) => a.querySelector('.label').textContent)`, true);
      // 点了要打开的网址 (拦下来不真的打开)
      const navOf = async (wc, doIt) => {
        let to = '';
        const stop = (e, url) => { to = url || e.url; e.preventDefault(); };
        wc.once('will-navigate', stop);
        await doIt();
        await wait(500);
        wc.removeListener('will-navigate', stop);
        return to;
      };
      check('新标签页: 小乌龟、搜索和 Duck.ai、添加按钮', await njs(`!!document.querySelector('#mascot svg') && document.querySelectorAll('#mode button').length === 2
        && document.querySelector('#mode .on').dataset.mode === 'search' && !!document.querySelector('.fav.add') && document.querySelectorAll('a.fav').length === 0`));
      const week = f.stats().week();
      const shownBlocked = await njs(`blockedEl.hidden ? '' : blockedEl.textContent`);
      check('下面一行写最近 7 天拦了几个', week > 0 && shownBlocked.includes(String(week)) && shownBlocked !== '', `${week} ${shownBlocked}`);
      await cap('h1-newtab.png');

      // 添加: 网址不像网址不收
      await njs(`document.querySelector('.fav.add').click(); 0`);
      await wait(300);
      check('点添加弹出小框', (await njs(`dlg.open && document.getElementById('dlg-title').textContent`)) === T.addSiteTitle
        && (await njs(`document.getElementById('dlg-ok').disabled`)) === true);
      const fill = (name, url) => njs(`dName.value = ${JSON.stringify(name)}; dUrl.value = ${JSON.stringify(url)};
        dUrl.dispatchEvent(new Event('input')); dOk.click(); 0`);
      await fill('', 'hello world');
      await wait(400);
      check('网址不像网址: 不收, 小框还开着、框变红', (await njs(`dlg.open && dUrl.classList.contains('bad')`)) && FV.list().length === 0);
      await cap('h2-add.png');
      await fill('', 'javascript:alert(1)');
      await wait(400);
      check('javascript: 也不收', (await njs('dlg.open')) && FV.list().length === 0);
      await fill('', `127.0.0.1:${site.address().port}/ad`);
      await wait(500);
      const f1 = FV.list()[0];
      check('加上了: 没写名字用网站的名字, 网址补上 http', !(await njs('dlg.open')) && FV.list().length === 1
        && f1.title === '127.0.0.1' && f1.url === `${base}/ad`, JSON.stringify(FV.list()));
      check('新标签页上多了一个方块', JSON.stringify(await tiles()) === '["127.0.0.1"]');

      // 另一个新标签页也跟着变
      const nt2 = f.addTab(ctx);
      await settle();
      const nwc2 = nt2.view.webContents;
      await njs(`document.querySelector('.fav.add').click(); 0`);
      await wait(300);
      await fill('例子', 'example.com');
      await wait(500);
      check('加第二个, 名字照写', FV.list().length === 2 && FV.list()[1].title === '例子' && FV.list()[1].url === 'https://example.com');
      check('开着的另一个新标签页也马上有了', JSON.stringify(await tiles(nwc2)) === '["127.0.0.1","例子"]', JSON.stringify(await tiles(nwc2)));
      f.closeTab(ctx, nt2.id);
      await settle();

      // 修改 (右键菜单里点「修改」时主程序这样告诉网页)
      nwc.send('page', { editFav: f1.id });
      await wait(400);
      check('修改: 小框里是原来的名字和网址', (await njs(`dlg.open && document.getElementById('dlg-title').textContent === ${JSON.stringify(T.editSiteTitle)}
        && dName.value === '127.0.0.1' && dUrl.value === ${JSON.stringify(`${base}/ad`)}`)) === true);
      await fill('本机', `${base}/iconpage`);
      await wait(500);
      check('改了名字和网址', FV.list()[0].title === '本机' && FV.list()[0].url === `${base}/iconpage`
        && JSON.stringify(await tiles()) === '["本机","例子"]');

      // 拖着换位置: 第一个拖到第二个的右半边
      await njs(`(() => {
        const [a, b] = document.querySelectorAll('a.fav');
        const dt = new DataTransfer();
        const r = b.getBoundingClientRect();
        const at = { dataTransfer: dt, bubbles: true, cancelable: true, clientX: r.right - 3, clientY: r.top + 10 };
        a.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
        b.dispatchEvent(new DragEvent('dragover', at));
        b.dispatchEvent(new DragEvent('drop', at));
        a.dispatchEvent(new DragEvent('dragend', { dataTransfer: dt, bubbles: true }));
      })(); 0`);
      await wait(500);
      check('拖着换了位置', JSON.stringify(FV.list().map((x) => x.title)) === '["例子","本机"]' && JSON.stringify(await tiles()) === '["例子","本机"]');

      // 打开过这个网站就有图标
      const it = f.addTab(ctx, `${base}/iconpage`);
      await settle();
      f.closeTab(ctx, it.id);
      await settle();
      f.selectTab(ctx, nt.id);
      await settle();
      const icon = FV.list().find((x) => x.title === '本机')?.icon || '';
      check('打开过这个网站, 方块有了图标', icon.startsWith(base) && (await njs(`!!document.querySelectorAll('a.fav')[1].querySelector('img')`)), icon);

      // 点方块: 在这个标签里打开
      const toFav = await navOf(nwc, () => njs(`document.querySelectorAll('a.fav')[0].click(); 0`));
      check('点方块打开那个网站', toFav === 'https://example.com/', toFav);

      // 删了 (右键菜单「删除」)
      FV.remove(FV.list()[0].id);
      f.favsChanged();
      await wait(400);
      check('删了一个, 方块也没了', JSON.stringify(await tiles()) === '["本机"]');

      // 问 Duck.ai: 不列搜索建议, 回车把字填进 Duck.ai
      await njs(`document.querySelector('#mode [data-mode=ai]').click(); 0`);
      await wait(200);
      check('切到 Duck.ai: 按钮亮了、框里提示换了', (await njs(`document.querySelector('#mode .on').dataset.mode === 'ai' && q.placeholder === ${JSON.stringify(T.askAi.replace('%s', 'Duck.ai'))}`)) === true);
      await njs(`q.focus(); q.value = 'exa'; q.dispatchEvent(new Event('input')); 0`);
      await wait(900);
      check('问 Duck.ai 时不列搜索建议', !f.panels(ctx).suggest?.shown);
      await cap('h3-duckai.png');
      await njs(`q.value = 'hi 你好'; 0`);
      // 主程序打开 Duck.ai (不是网页自己跳), 问题放在标签上等 duck.ai 来拿; 用一个空的假 duck.ai 接住 (不上网), 再退回新标签页
      {
        const { session: S2, net: N2 } = require('electron');
        S2.defaultSession.protocol.handle('https', (req) => (new URL(req.url).hostname === 'duck.ai'
          ? new Response('<!doctype html><title>Duck.ai</title>', { headers: { 'content-type': 'text/html; charset=utf-8' } })
          : N2.fetch(req, { bypassCustomProtocolHandlers: true })));
        await njs(`document.getElementById('f').requestSubmit(); 0`);
        await settle();
        const ntTab = ctx.tabs.find((t) => t.view.webContents === nwc);
        check('回车: 打开 Duck.ai, 问题交过去', nwc.getURL() === 'https://duck.ai/chat' && ntTab?.duckPrompt?.prompt.query.prompt === 'hi 你好', `${nwc.getURL()} ${JSON.stringify(ntTab?.duckPrompt)}`);
        if (ntTab) ntTab.duckPrompt = null;
        nwc.navigationHistory.goBack();
        await settle();
        S2.defaultSession.protocol.unhandle('https');
        for (const x of f.hist().list({ q: 'duck.ai', limit: 50 }).items) f.hist().remove(x.id);
      }
      await njs(`document.querySelector('#mode [data-mode=search]').click(); q.value = 'exa'; 0`);
      const toSearch = await navOf(nwc, () => njs(`document.getElementById('f').requestSubmit(); 0`));
      check('切回搜索: 照常用 DuckDuckGo 搜', toSearch.startsWith('https://duckduckgo.com/?q=exa'), toSearch);
      f.closeTab(ctx, nt.id);
      await settle();

      // 无痕窗口的新标签页: 方块照样有, 不写拦了多少
      f.openPrivate();
      await wait(300);
      const pc = [...f.windows.values()].find((c) => c.private);
      await settle(pc);
      const pwc = pc.tabs[0].view.webContents;
      check('无痕窗口的新标签页: 方块照样有, 不写拦了多少', urlOf(pc.tabs[0]) === 'home.html'
        && JSON.stringify(await tiles(pwc)) === '["本机"]' && (await pwc.executeJavaScript('blockedEl.hidden', true)) === true);
      pc.win.close();
      await wait(800);
      FV.remove(FV.list()[0].id);
      f.favsChanged();
    }
    // ---- Tor 窗口: 用假的 tor (test/fake-tor.js, 本机的小代理, 不连任何网络), 看网页是不是都走它 ----
    {
      const os = require('os');
      const tlog = path.join(os.tmpdir(), `zhixin-fake-tor-${process.pid}.log`);
      fs.writeFileSync(tlog, '');
      const sitePort = site.address().port;
      let torMode = 'fail';
      f.setTorTest((port, c) => [process.execPath, [path.join(__dirname, '..', 'test', 'fake-tor.js'), String(port), String(sitePort), tlog, torMode, String(c?.controlPort || 0), c?.cookieFile || ''],
        { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }]);
      const seen = () => fs.readFileSync(tlog, 'utf8').trim().split('\n').filter(Boolean);
      const torCtx = () => [...f.windows.values()].find((c) => c.tor);
      // 连不上: 连接页写着连不上, 有「重试」
      await f.openTor('http://zxtest.onion/iconpage', { newWindow: true });
      let tc = torCtx();
      await wait(1500);
      await settle(tc);
      const tt = () => tc.tabs[0];
      const tjs = (c) => tt().view.webContents.executeJavaScript(c, true);
      check('Tor 窗口: 先显示连接的页面, 连不上写着连不上、有重试', urlOf(tt()).startsWith('tor.html?url=') && f.tor().state().status === 'error'
        && (await tjs(`document.getElementById('what').textContent === ${JSON.stringify(T.torFailed)} && !document.getElementById('retry').hidden`)), urlOf(tt()));
      check('Tor 窗口: 深紫色, 标签那排右边是洋葱图标', await tc.win.webContents.executeJavaScript(`document.body.classList.contains('tor') && document.body.classList.contains('private')
        && !document.getElementById('private-mark').hidden && document.getElementById('private-mark').title === ${JSON.stringify(T.torWin)}`));
      check('Tor 窗口: 网页只走 tor 的代理, 视频通话那套 (WebRTC) 不绕过去', (await f.torSes().resolveProxy('https://example.com/')).startsWith('SOCKS5 127.0.0.1:')
        && (await f.torSes().resolveProxy('http://127.0.0.1/')).startsWith('SOCKS5') && tt().view.webContents.getWebRTCIPHandlingPolicy() === 'disable_non_proxied_udp');
      check('网页里写的「先查网站名字」不理 (不然 Tor 窗口里也在本机查, 平常的 DNS 看得到)', app.commandLine.getSwitchValue('blink-settings').split(',').includes('dnsPrefetchingEnabled=false'));
      check('平常的窗口不走 tor', (await require('electron').session.defaultSession.resolveProxy('https://example.com/')) === 'DIRECT');
      await cap('tor-failed.png', tc);
      // 点重试 (这回假的 tor 能连上): 连上了换成要打开的网页, 连接页不留在后退记录里
      torMode = 'ok';
      await tjs(`document.getElementById('retry').click(); 0`);
      for (let i = 0; i < 40 && !urlOf(tt()).startsWith('http'); i++) await wait(150);
      await settle(tc);
      await wait(600);
      const ttab = tt();
      check('Tor 连上了: 打开要去的网页, 网站名字交给 tor 去查 (.onion 也行)', f.tor().state().status === 'ready' && ttab.view.webContents.getURL() === 'http://zxtest.onion/iconpage'
        && seen().includes('zxtest.onion:80'), `${ttab.view.webContents.getURL()} ${JSON.stringify(seen())}`);
      check('连接页不在后退记录里', !ttab.view.webContents.navigationHistory.canGoBack());
      for (let i = 0; i < 30 && !String(ttab.icon || '').startsWith('data:'); i++) await wait(100);
      // 网页和图标可能走同一条连接, 代理只记一次; 是 data: 就说明是 Tor 窗口自己的 session (只走 tor) 拿的, 不是工具栏直接连
      check('Tor 窗口里的网页图标也是经过 tor 拿的', String(ttab.icon || '').startsWith('data:image/'), String(ttab.icon).slice(0, 30));
      await cap('tor-page.png', tc);
      {
        // .onion 网站往别的网站发请求: Origin、Referer 里不带这个 .onion 地址 (像 Brave、Tor 浏览器); 同一个网站里的照旧
        const o0 = siteLog.length;
        await tjs(`fetch('http://zxclear.test/onion-xo', { method: 'POST', mode: 'no-cors', body: 'a' }).catch(() => {});
          fetch('/onion-same', { method: 'POST', body: 'a' }).catch(() => {});
          new Image().src = 'http://zxclear.test/onion-img.png';
          try { new WebSocket('ws://zxclear.test/onion-ws'); } catch {}
          0`);
        const got = (u) => siteLog.slice(o0).find((r) => r.url === u);
        for (let i = 0; i < 40 && !['/onion-xo', '/onion-same', '/onion-img.png', '/onion-ws'].every(got); i++) await wait(100);
        const xo = got('/onion-xo');
        const img = got('/onion-img.png');
        const ws = got('/onion-ws');
        const same = got('/onion-same');
        check('Tor 窗口: .onion 网站发到别的网站的请求不带 .onion 地址 (Origin、Referer、WebSocket 都是)', !!xo && !!img && !!ws
          && ![xo.origin, xo.referer, img.origin, img.referer, ws.origin, ws.referer].some((v) => /onion/.test(v || '')), JSON.stringify([xo, img, ws]));
        check('Tor 窗口: 同一个 .onion 网站里的请求照旧带着', same?.origin === 'http://zxtest.onion' && same?.referer === 'http://zxtest.onion/iconpage', JSON.stringify(same));
        await tjs(`location.href = 'http://zxclear.test/onion-nav'; 0`);
        for (let i = 0; i < 40 && ttab.view.webContents.getURL() !== 'http://zxclear.test/onion-nav'; i++) await wait(100);
        await settle(tc);
        const nav = got('/onion-nav');
        check('Tor 窗口: 从 .onion 网站点到别的网站, 那边看不到从哪来 (请求和网页里都是)', !!nav && !/onion/.test(nav.referer || '') && (await tjs('document.referrer')) === '',
          `${JSON.stringify(nav)} ${await tjs('document.referrer').catch(() => '?')}`);
        ttab.view.webContents.navigationHistory.goBack();
        await settle(tc);
      }
      // 再开新标签: 已经连上, 直接打开; 本机的地址也走 tor
      const n0 = seen().length;
      const t2 = f.addTab(tc, `${base}/x`);
      await settle(tc);
      check('Tor 窗口的新标签也走 tor (本机地址也是)', urlOf(t2) === `${base}/x` && seen().slice(n0).includes(`127.0.0.1:${sitePort}`), JSON.stringify(seen().slice(n0)));
      // 翻译: Tor 窗口里下载翻译文件也走 tor (假的 tor 不连网络, 只看它是不是经过了 tor); 平常窗口不走
      const n1 = seen().length;
      await f.trFetchOf(tc)('https://firefox-settings-attachments.cdn.mozilla.net/zx-test').catch(() => {});
      check('Tor 窗口里下载翻译文件也走 tor, 平常窗口不走', seen().slice(n1).includes('firefox-settings-attachments.cdn.mozilla.net:443') && f.trFetchOf(ctx) === null,
        JSON.stringify(seen().slice(n1)));
      {
        // 网页开小窗口: Tor 窗口里开成标签 (标签一开就管住了视频通话那套), 不开真的小窗口
        const { BrowserWindow } = require('electron');
        const nw = BrowserWindow.getAllWindows().length;
        const nt = tc.tabs.length;
        await poke(t2.view.webContents);
        await t2.view.webContents.executeJavaScript(`window.open('${base}/z', 'zx', 'popup,width=400,height=300'); 0`, true);
        for (let i = 0; i < 30 && tc.tabs.length === nt; i++) await wait(100);
        await settle(tc);
        const pt = tc.tabs.find((t) => t.view.webContents.getURL() === `${base}/z`);
        check('Tor 窗口里网页开的小窗口开成标签, 视频通话那套也管住了', BrowserWindow.getAllWindows().length === nw && tc.tabs.length === nt + 1 && !!pt
          && pt.view.webContents.getWebRTCIPHandlingPolicy() === 'disable_non_proxied_udp', `${BrowserWindow.getAllWindows().length - nw} ${tc.tabs.length - nt}`);
        if (pt) f.closeTab(tc, pt.id);
        f.selectTab(tc, t2.id);
        await settle(tc);
      }
      check('Tor 窗口不记历史记录', !f.hist().all().some((h) => h.url.includes('zxtest.onion')));
      // 菜单: ☰ 和右键链接
      check('☰ 菜单有「新建 Tor 窗口」', f.mainMenuItems(ctx, null).some((i) => i.label === T.newTor));
      const lm = f.pageMenu(tc, ttab, { ...P({}), linkURL: 'http://zxtest.onion/a', linkText: 'a' }).map((i) => i.label);
      check('Tor 窗口里右键链接没有「在 Tor 窗口中打开」(本来就是)', !lm.includes(T.openLinkTor) && !lm.includes(T.openLinkPrivate) && lm.includes(T.openLinkWindow));
      // 平常窗口右键链接「在 Tor 窗口中打开链接」: 开在开着的 Tor 窗口里
      const nT = tc.tabs.length;
      f.pageMenu(ctx, cur, { ...P({}), linkURL: `${base}/y`, linkText: 'y' }).find((i) => i.label === T.openLinkTor).click();
      await wait(300);
      await settle(tc);
      check('平常窗口右键「在 Tor 窗口中打开链接」: 开在 Tor 窗口里', tc.tabs.length === nT + 1 && urlOf(tc.tabs[tc.tabs.length - 1]) === `${base}/y`
        && f.windows.size === [...f.windows.values()].length);
      {
        // 网站有 .onion 版 (Onion-Location 响应头, 或 <meta http-equiv>): 地址栏里出「.onion 版」; 平常窗口点了开在 Tor 窗口, Tor 窗口里点了就在这个标签换过去
        const ONION = 'http://zxtest.onion/iconpage';
        const page = (meta) => `<title>onion</title>${meta ? `<meta http-equiv="Onion-Location" content="${meta}">` : ''}<p>x`;
        const handler = (ses) => ses.protocol.handle('https', (req) => {
          const h = new URL(req.url).hostname;
          if (h === 'onion-h.test') return new Response(page(), { headers: { 'content-type': 'text/html', 'onion-location': ONION } });
          if (h === 'onion-m.test') return new Response(page(ONION), { headers: { 'content-type': 'text/html' } });
          if (h === 'onion-bad.test') return new Response(page('https://example.com/'), { headers: { 'content-type': 'text/html', 'onion-location': 'https://example.com/' } });
          return ses.fetch(req, { bypassCustomProtocolHandlers: true });
        });
        const S3 = require('electron').session;
        handler(S3.defaultSession);
        handler(f.torSes());
        const btn = (c) => c.win.webContents.executeJavaScript(`(() => { const b = document.getElementById('onion'); return b.hidden ? null : b.title; })()`);
        const showUp = async (c) => {
          for (let i = 0; i < 20 && !(await btn(c)); i++) await wait(100);
          return btn(c);
        };
        f.selectTab(ctx, cur.id);
        // 测试的假网页 (protocol.handle) 不经过看响应头的那一步, 这里照真的那样先交一份响应头
        f.onionHeaders({ resourceType: 'mainFrame', webContentsId: f.pageOf(ctx).id, url: 'https://onion-h.test/', responseHeaders: { 'Onion-Location': [ONION] } });
        f.go('https://onion-h.test/');
        await settle();
        check('网站的响应头说有 .onion 版: 地址栏出「在 Tor 窗口中打开 .onion 版」', (await showUp(ctx)) === T.onionTor, String(await btn(ctx)));
        await cap('onion-button.png');
        f.go('https://onion-m.test/');
        await settle();
        check('网页里 <meta http-equiv="onion-location"> 也认', (await showUp(ctx)) === T.onionTor);
        const nO = tc.tabs.length;
        await ctx.win.webContents.executeJavaScript(`document.getElementById('onion').click(); 0`);
        for (let i = 0; i < 30 && tc.tabs.length === nO; i++) await wait(100);
        await settle(tc);
        check('平常窗口点「.onion 版」: 在 Tor 窗口里开 .onion 地址', tc.tabs.length === nO + 1 && urlOf(tc.tabs[tc.tabs.length - 1]) === ONION, urlOf(tc.tabs[tc.tabs.length - 1]));
        f.go('https://onion-bad.test/');
        await settle();
        await wait(400);
        check('说的不是 .onion 地址: 不出按钮', (await btn(ctx)) === null);
        f.go(`${base}/x`);
        await settle();
        check('换到别的网页: 按钮没了', (await btn(ctx)) === null);
        const t3 = f.addTab(tc, 'https://onion-m.test/');
        await settle(tc);
        check('Tor 窗口里也出, 叫「打开 .onion 版」', (await showUp(tc)) === T.onionHere);
        await tc.win.webContents.executeJavaScript(`document.getElementById('onion').click(); 0`);
        for (let i = 0; i < 30 && urlOf(t3) !== ONION; i++) await wait(100);
        await settle(tc);
        check('Tor 窗口里点了: 就在这个标签换成 .onion 地址', urlOf(t3) === ONION && t3.view.webContents.navigationHistory.canGoBack(), urlOf(t3));
        S3.defaultSession.protocol.unhandle('https');
      }
      {
        // 换一条新线路: ☰ 菜单里 (只有 Tor 窗口有); 交了钥匙跟 tor 的控制端口说 SIGNAL NEWNYM
        const nc = f.mainMenuItems(tc, null).find((i) => i.label === T.newCircuit);
        check('Tor 窗口的 ☰ 菜单有「换一条新线路」, 平常窗口没有', !!nc && nc.enabled !== false && !f.mainMenuItems(ctx, null).some((i) => i.label === T.newCircuit));
        const before = seen().filter((l) => l === 'NEWNYM').length;
        const ok = await f.newTorCircuit(tc);
        check('换一条新线路: 交了钥匙跟 tor 说换 (SIGNAL NEWNYM)', ok === true && seen().filter((l) => l === 'NEWNYM').length === before + 1, JSON.stringify(seen().slice(-3)));
      }
      {
        // Tor 网桥 (设置页): 内置的照 tor 自带的 pt_config.json 写进 torrc, tor 重新连; 「自己填」下面出一个框; 选回「不用」
        const ud = app.getPath('userData');
        const torVer = require('./tor.js').VERSION;
        const ptDir = path.join(ud, 'tor', torVer, 'tor', 'pluggable_transports');
        fs.mkdirSync(ptDir, { recursive: true });
        fs.writeFileSync(path.join(ptDir, 'pt_config.json'), JSON.stringify({
          pluggableTransports: { lyrebird: 'ClientTransportPlugin obfs4 exec ${pt_path}lyrebird' },
          bridges: { obfs4: ['obfs4 192.0.2.1:443 AAAA cert=x iat-mode=0'], snowflake: ['snowflake 192.0.2.3:80 BBBB'], meek: ['meek_lite 192.0.2.20:80 url=https://a.example/'] },
        }));
        const torrc = () => fs.readFileSync(path.join(ud, 'tor', 'torrc'), 'utf8');
        const until2 = async (fn) => { for (let i = 0; i < 60 && !fn(); i++) await wait(100); };
        f.commands.settings(ctx);
        await settle();
        const sjs = (c) => f.pageOf(ctx).executeJavaScript(c, true);
        const pick = (v) => sjs(`{ const s = document.getElementById('bridges'); s.value = '${v}'; s.dispatchEvent(new Event('change')); } 0`);
        check('设置页: Tor 网桥默认「不用」, 能选 obfs4、Snowflake、meek、自己填', await sjs(`document.getElementById('bridges').value + '|' + document.getElementById('row-custom').hidden
          + '|' + [...document.getElementById('bridges').options].map((o) => o.text).join()`) === `off|true|${T.bridgesOff},obfs4,Snowflake,meek,${T.bridgesCustom}`);
        await pick('obfs4');
        await until2(() => f.tor().state().status === 'ready' && torrc().includes('UseBridges'));
        check('选了内置 obfs4: 写进 torrc (lyrebird 照自带的设置), tor 重新连上',
          torrc() === 'UseBridges 1\nClientTransportPlugin obfs4 exec pluggable_transports/lyrebird\nBridge obfs4 192.0.2.1:443 AAAA cert=x iat-mode=0\n' && f.tor().state().status === 'ready', torrc());
        const nB = seen().length;
        t2.view.webContents.reload();
        await settle(tc);
        check('换了网桥, Tor 窗口的网页还是走 tor (新的端口)', seen().slice(nB).includes(`127.0.0.1:${sitePort}`) && (await f.torSes().resolveProxy('https://example.com/')).startsWith('SOCKS5 127.0.0.1:'));
        await pick('custom');
        await wait(300);
        check('选「自己填」: 下面出一个框', await sjs(`!document.getElementById('row-custom').hidden`));
        await sjs(`{ const t = document.getElementById('custom'); t.value = 'obfs4 198.51.100.7:443 CCCC cert=y iat-mode=0'; } 0`);
        await cap('settings-bridges.png');
        await sjs(`document.getElementById('custom').dispatchEvent(new Event('change')); 0`);
        await until2(() => f.tor().state().status === 'ready' && torrc().includes('198.51.100.7'));
        check('自己填的网桥: 一行一个写进 torrc', torrc().endsWith('\nBridge obfs4 198.51.100.7:443 CCCC cert=y iat-mode=0\n') && f.tor().state().status === 'ready', torrc());
        await pick('off');
        await until2(() => f.tor().state().status === 'ready' && torrc() === '');
        check('选回「不用」: torrc 是空的', torrc() === '' && f.tor().state().status === 'ready');
        const st = ctx.tabs.find((t) => urlOf(t) === 'settings.html');
        if (st) f.closeTab(ctx, st.id);
        f.closed.pop();
        fs.rmSync(path.join(ud, 'tor', torVer), { recursive: true, force: true });
      }
      // 全关了: tor 停掉, 那个 session 不要了
      tc.win.close();
      await wait(800);
      check('Tor 窗口全关了: tor 停了', !torCtx() && !f.tor().running() && f.torSes() === null);
      f.setTorTest(() => { throw new Error('测试时不跑真的 tor'); });
      fs.rmSync(tlog, { force: true });
      f.selectTab(ctx, cur.id);
      await settle();
    }

    await fpChecks(site.address().port);

    // ---- 乌龟播放器和设置页 (假的 YouTube 网页, 不上网) ----
    {
      const { session: S, net } = require('electron');
      const ses = S.defaultSession;
      const TU = f.turtle();
      const html = (body) => new Response(`<!doctype html><meta charset=utf-8>${body}`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      const YT = `<title>假的 YouTube</title><div id="player"><div class="html5-video-player" style="position:relative;width:640px;height:360px;background:#222"><video style="width:640px;height:360px"></video></div></div>
        <a id="th" href="/watch?v=bbbbbbbbbbb" style="display:block;width:320px;height:180px;margin-top:20px"><img width="320" height="180" alt=""></a>`;
      ses.protocol.handle('https', (req) => {
        const u = new URL(req.url);
        if (u.hostname === 'www.youtube.com') return html(YT);
        if (u.hostname === 'www.youtube-nocookie.com') {
          const id = u.pathname.split('/').pop();
          if (id === 'errerrerrer') {
            return html(`<title>坏视频 - YouTube</title><div class="ytp-error">x</div><script>window.ytcfg = { get: () => ({ embedded_player_response: JSON.stringify({ playabilityStatus: { status: 'UNPLAYABLE' } }) }) };</script>`);
          }
          return html(`<title>测试视频 - YouTube</title><video></video>`);
        }
        if (u.hostname === 'i.ytimg.com') return new Response('', { status: 404 });
        return net.fetch(req, { bypassCustomProtocolHandlers: true });
      });
      const tab = () => activeTabOf();
      const js = (code) => tab().view.webContents.executeJavaScript(code, true);
      const ytState = `JSON.stringify({ ask: document.querySelector('.zhixin-turtle-ask')?.innerText || null, icon: !!document.querySelector('.zhixin-turtle-icon'),
        thumb: document.querySelector('.zhixin-turtle-thumb')?.style.display || null, op: getComputedStyle(document.querySelector('video')).opacity })`;
      const yt = async () => JSON.parse(await js(ytState));
      const until = async (fn, ms = 4000) => { for (let i = 0; i < ms / 100 && !(await fn()); i++) await wait(100); };

      check('乌龟播放器: 一开始是每次问', JSON.stringify(TU.values()) === '{"mode":"ask","interacted":false}');
      f.go('https://www.youtube.com/watch?v=aaaaaaaaaaa');
      await settle();
      await until(async () => (await yt()).ask);
      let st = await yt();
      check('每次问: YouTube 视频上盖了一层, 视频藏起来', !!st.ask && st.ask.includes(T.turtleAsk) && st.ask.includes(T.turtleOn) && st.ask.includes(T.noThanks)
        && st.ask.includes(T.rememberChoice) && st.op === '0', JSON.stringify(st));
      await js(`document.querySelectorAll('.zhixin-turtle-ask button')[1].click(); 0`);
      await until(async () => urlOf(tab()).startsWith('player.html'));
      await settle();
      await until(async () => tab().view.webContents.getTitle() === '测试视频', 4000);
      check('点「打开」: 换成播放器, 没勾记住还是每次问', urlOf(tab()) === 'player.html?v=aaaaaaaaaaa' && TU.values().mode === 'ask', urlOf(tab()));
      const ps = f.stateOf(ctx);
      check('播放器: 标签上是视频的名字和小乌龟, 地址栏是 YouTube 的网址', tab().view.webContents.getTitle() === '测试视频'
        && (tab().icon || '').startsWith('data:image/svg') && ps.url === 'https://www.youtube.com/watch?v=aaaaaaaaaaa', `${tab().view.webContents.getTitle()} ${ps.url}`);
      check('播放器: 名字、勾、齿轮、在 YouTube 上看', await js(`document.getElementById('name').textContent === ${JSON.stringify(T.turtle)} && !document.getElementById('always').hidden
        && !document.getElementById('always-box').checked && document.getElementById('yt').textContent === ${JSON.stringify(T.watchOnYouTube)} && !!document.getElementById('gear').querySelector('svg')`));
      await js(`document.getElementById('info').click(); 0`);
      await wait(200);
      check('点「i」出一句话', await js(`!document.getElementById('tip').hidden && document.getElementById('tip').textContent === ${JSON.stringify(T.turtleInfo)}`));
      await cap('turtle-player.png');
      await js(`document.body.click(); 0`);
      await js(`document.getElementById('yt').click(); 0`);
      await until(async () => urlOf(tab()).startsWith('https://www.youtube.com/'));
      await settle();
      await wait(800);
      st = await yt();
      check('在 YouTube 上看: 回到 YouTube, 这次不问, 视频角上有小乌龟', urlOf(tab()) === 'https://www.youtube.com/watch?v=aaaaaaaaaaa' && !st.ask && st.icon && st.op === '1', `${urlOf(tab())} ${JSON.stringify(st)}`);

      // 设置页
      const ytTab = tab();
      f.commands.settings(ctx);
      await settle();
      check('设置页: 八行', await js(`[...document.querySelectorAll('.set')].filter((r) => !r.hidden).length`) === (process.platform === 'darwin' ? 8 : 7));
      check('设置页: 显示书签栏的开关是正常的开关样子 (没被别的页面的样式压扁)', await js(`(() => { const r = document.getElementById('bar').getBoundingClientRect(); return r.width === 38 && r.height === 22; })()`));
      check('设置页: 搜索引擎默认 DuckDuckGo, 能选 Brave Search、Google、Bing、Yahoo、Yandex、Perplexity', f.searchEngine() === 'ddg'
        && await js(`JSON.stringify([...document.getElementById('engine').options].map((o) => o.text)) + document.getElementById('engine').value`) === '["DuckDuckGo","Brave Search","Google","Bing","Yahoo","Yandex","Perplexity"]ddg');
      const homeTab = f.addTab(ctx, undefined, { background: true }); // 开着的新标签页: 换了搜索引擎跟着变
      await settle();
      const homeMode = () => homeTab.view.webContents.executeJavaScript(`document.getElementById('mode').hidden`);
      const hjs = (c) => homeTab.view.webContents.executeJavaScript(c, true);
      check('新标签页: 用 DuckDuckGo 时有「搜索 / Duck.ai」', (await homeMode()) === false && (await hjs(`document.getElementById('mode-ai').textContent`)) === 'Duck.ai');
      check('设置页: 乌龟播放器是每次问, 书签栏开着', await js(`document.querySelector('.seg .on').dataset.v === 'ask' && document.getElementById('bar').checked
        && [...document.querySelectorAll('.seg button')].map((b) => b.textContent).join() === ${JSON.stringify([T.modeAlways, T.modeAsk, T.modeNever].join())}`));
      await cap('settings.png');
      await js(`{ const s = document.getElementById('engine'); s.value = 'brave'; s.dispatchEvent(new Event('change')); } 0`);
      await wait(300);
      const bRows = f.suggestRows('天气', []);
      check('选了 Brave Search: 打字回车去它那里搜', f.searchEngine() === 'brave' && bRows[0].url === 'https://search.brave.com/search?q=' + encodeURIComponent('天气'), JSON.stringify(bRows[0]));
      // 每家: 回车去它那里搜; 新标签页「搜索 / 问 AI」换成它自己的 AI, 问的时候带上问题打开它 (测试时不真的打开)
      const askVia = async (text) => {
        let to = '';
        const stop = (e) => { to = e.url; e.preventDefault(); };
        homeTab.view.webContents.once('will-navigate', stop);
        await hjs(`document.querySelector('#mode [data-mode=ai]').click(); q.value = ${JSON.stringify(text)}; document.getElementById('f').requestSubmit(); 0`);
        await wait(500);
        homeTab.view.webContents.removeListener('will-navigate', stop);
        return to;
      };
      const Q = '天为什么是蓝的';
      for (const [k, n, u, ai, who, url] of [
        ['brave', 'Brave Search', 'https://search.brave.com/search?q=', 'Ask Brave', 'Brave', 'https://search.brave.com/ask?q='],
        ['google', 'Google', 'https://www.google.com/search?q=', T.googleAi, 'Google', 'https://www.google.com/search?udm=50&q='],
        ['bing', 'Bing', 'https://www.bing.com/search?q=', 'Copilot', 'Copilot', 'https://www.bing.com/copilotsearch?q='],
        ['yahoo', 'Yahoo', 'https://search.yahoo.com/search?p=', 'Scout', 'Scout', 'https://search.yahoo.com/scout/chat?q='],
      ]) {
        if (k !== 'brave') {
          await js(`{ const s = document.getElementById('engine'); s.value = '${k}'; s.dispatchEvent(new Event('change')); } 0`);
          await wait(300);
        }
        check(`选了 ${n}: 打字回车去它那里搜, 开着的新标签页换成「搜索 / ${ai}」`, f.searchEngine() === k && f.suggestRows('天气', [])[0].url === u + encodeURIComponent('天气')
          && (await homeMode()) === false && (await hjs(`document.getElementById('mode-ai').textContent`)) === ai);
        const to = await askVia(Q);
        const hint = await hjs('q.placeholder');
        check(`新标签页问 ${ai}: 带上问题打开它`, to === url + encodeURIComponent(Q) && hint === T.askAi.replace('%s', who), `${to} ${hint}`);
      }
      // Yandex、Perplexity 没有另外的「问 AI」: 按钮收起来, 正在问 AI 的框回到搜索
      for (const [k, n, u] of [['yandex', 'Yandex', 'https://yandex.com/search/?text='], ['perplexity', 'Perplexity', 'https://www.perplexity.ai/search?s=o&q=']]) {
        await js(`{ const s = document.getElementById('engine'); s.value = '${k}'; s.dispatchEvent(new Event('change')); } 0`);
        await wait(300);
        check(`选了 ${n}: 打字回车去它那里搜, 新标签页没有「问 AI」, 框回到搜索`, f.searchEngine() === k && f.suggestRows('天气', [])[0].url === u + encodeURIComponent('天气')
          && (await homeMode()) === true && (await hjs(`document.querySelector('#mode .on')?.dataset.mode + '|' + q.placeholder`)) === 'search|' + T.search,
          await hjs(`document.querySelector('#mode .on')?.dataset.mode + '|' + q.placeholder`));
      }
      await js(`{ const s = document.getElementById('engine'); s.value = 'ddg'; s.dispatchEvent(new Event('change')); } 0`);
      await wait(300);
      check('换回 DuckDuckGo', f.searchEngine() === 'ddg' && f.suggestRows('天气', [])[0].url.startsWith('https://duckduckgo.com/?q=') && (await homeMode()) === false
        && (await hjs(`document.getElementById('mode-ai').textContent`)) === 'Duck.ai');
      f.closeTab(ctx, homeTab.id);
      f.closed.pop();
      await js(`document.getElementById('bar').click(); 0`);
      await wait(300);
      check('设置页: 关掉书签栏', f.marks().bar === false);
      await js(`document.getElementById('bar').click(); 0`);
      await wait(300);
      await js(`document.querySelector('.seg [data-v=always]').click(); 0`);
      await wait(400);
      check('设置页: 选「总是」', TU.values().mode === 'always' && (await js(`document.querySelector('.seg .on').dataset.v`)) === 'always' && f.marks().bar === true);
      const setTab = tab();
      f.selectTab(ctx, ytTab.id);
      await settle();

      // 总是: 地址栏打开、新标签、别的网站上的链接、YouTube 上点视频, 都换成播放器
      f.go('https://www.youtube.com/watch?v=ccccccccccc&t=1m5s');
      await settle();
      check('总是: 地址栏打开 YouTube 视频 → 播放器 (带上时间)', urlOf(tab()) === 'player.html?v=ccccccccccc&t=65', urlOf(tab()));
      const nt2 = f.addTab(ctx, 'https://youtu.be/ddddddddddd');
      await settle();
      check('总是: 新标签开 YouTube 视频 → 播放器', urlOf(nt2) === 'player.html?v=ddddddddddd', urlOf(nt2));
      f.go(`${base}/iconpage`);
      await settle();
      await js(`location.href = 'https://www.youtube.com/watch?v=eeeeeeeeeee'; 0`);
      await until(async () => urlOf(tab()).startsWith('player.html'));
      check('总是: 别的网站上点的链接 → 播放器', urlOf(tab()) === 'player.html?v=eeeeeeeeeee', urlOf(tab()));
      f.go('https://www.youtube.com/results?search_query=x');
      await settle();
      await wait(700);
      // 在 YouTube 上点视频: 右边开新标签放, YouTube 那页留着不动 (不然退回来要重新加载)
      let listTab = tab();
      let n0 = ctx.tabs.length;
      await js(`document.getElementById('th').click(); 0`);
      await until(async () => urlOf(tab()).startsWith('player.html'));
      check('总是: 在 YouTube 上点视频 → 右边新标签开播放器, 马上切过去, YouTube 那页留着', urlOf(tab()) === 'player.html?v=bbbbbbbbbbb' && tab() !== listTab
        && ctx.tabs.length === n0 + 1 && ctx.tabs.indexOf(tab()) === ctx.tabs.indexOf(listTab) + 1 && urlOf(listTab).includes('/results?'), `${urlOf(tab())} ${urlOf(listTab)}`);
      check('总是: 播放器上没有那个勾', await js(`document.getElementById('always').hidden`));
      f.closeTab(ctx, tab().id);
      f.selectTab(ctx, listTab.id);
      await settle();

      // 每次问: 鼠标移到小图上有小乌龟, 点了用播放器开
      TU.set({ mode: 'ask' });
      f.go('https://www.youtube.com/results?search_query=x');
      await settle();
      await wait(700);
      await js(`document.getElementById('th').querySelector('img').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); 0`);
      await wait(200);
      check('每次问: 鼠标移到视频小图上出现小乌龟', (await yt()).thumb === 'flex');
      listTab = tab();
      n0 = ctx.tabs.length;
      await js(`document.querySelector('.zhixin-turtle-thumb').click(); 0`);
      await until(async () => urlOf(tab()).startsWith('player.html'));
      check('点小图上的小乌龟 → 新标签开播放器, YouTube 那页留着', urlOf(tab()) === 'player.html?v=bbbbbbbbbbb' && ctx.tabs.length === n0 + 1 && urlOf(listTab).includes('/results?'), urlOf(tab()));
      f.closeTab(ctx, tab().id);
      f.selectTab(ctx, listTab.id);
      await settle();

      // 不用了 + 记住: 以后不问, 只有小乌龟
      f.go('https://www.youtube.com/watch?v=fffffffffff');
      await settle();
      await until(async () => (await yt()).ask);
      await js(`document.querySelector('.zhixin-turtle-ask input').click(); document.querySelectorAll('.zhixin-turtle-ask button')[0].click(); 0`);
      await wait(800);
      st = await yt();
      check('不用了 + 记住: 盖的那层没了, 视频回来, 有小乌龟', !st.ask && st.icon && st.op === '1' && TU.values().interacted === true, JSON.stringify(st));
      f.go('https://www.youtube.com/watch?v=ggggggggggg');
      await settle();
      await wait(1000);
      st = await yt();
      check('记住了以后: 别的视频也不问', !st.ask && st.icon, JSON.stringify(st));
      f.selectTab(ctx, setTab.id);
      await settle();
      await js(`document.querySelector('.seg [data-v=never]').click(); 0`);
      await wait(300);
      await js(`document.querySelector('.seg [data-v=ask]').click(); 0`);
      await wait(300);
      check('设置里改回每次问: 又会问了', JSON.stringify(TU.values()) === '{"mode":"ask","interacted":false}');
      TU.set({ mode: 'never' });
      f.go('https://www.youtube.com/watch?v=hhhhhhhhhhh');
      await settle();
      await wait(1000);
      st = await yt();
      check('从不: 什么都没有', !st.ask && !st.icon && st.op === '1', JSON.stringify(st));

      // 放不了: 写原因; 编号不对
      const playerFile = require('node:url').pathToFileURL(require('node:path').join(__dirname, 'ui', 'player.html')).href;
      tab().view.webContents.loadURL(`${playerFile}?v=errerrerrer`);
      await settle();
      await until(async () => js(`!document.getElementById('err').hidden`), 5000);
      check('视频放不了: 写原因', await js(`!document.getElementById('err').hidden && document.getElementById('err').textContent === ${JSON.stringify(T.playerNoEmbed)} && !document.getElementById('video')`));
      tab().view.webContents.loadURL(`${playerFile}?v=bad`);
      await settle();
      check('视频编号不对', await js(`!document.getElementById('err').hidden && document.getElementById('err').textContent === ${JSON.stringify(T.playerBadId)} && document.getElementById('yt').hidden`));

      TU.set({ mode: 'ask', interacted: false });
      f.closeTab(ctx, nt2.id);
      f.closeTab(ctx, setTab.id);
      ses.protocol.unhandle('https');
      await settle();
    }
    // ---- 记住密码 (本机的登录页, 每次现编的假账号) ----
    const fakeUser = 'tester-' + crypto.randomBytes(3).toString('hex');
    const fakePass = crypto.randomBytes(8).toString('hex');
    const fakePass2 = crypto.randomBytes(8).toString('hex');
    const PW = f.pwds();
    const savePanel = () => f.panels(ctx).pwsave;
    const listPanel = () => f.panels(ctx).pwlist;
    // 真的用鼠标点网页里的一个东西
    const clickIn = async (t, sel) => {
      const [x, y] = await pjs(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect();
        return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`, t);
      const wc = t.view.webContents;
      wc.focus();
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    };
    const login = async (t, user, pass) => {
      await pjs(`document.querySelector('[name=u]').value = ${JSON.stringify(user)};
        document.querySelector('[name=p]').value = ${JSON.stringify(pass)};
        document.querySelector('button').click(); 0`, t);
      await wait(400);
    };
    f.go(`${base}/login`);
    await settle();
    await clickIn(activeTabOf(), '[name=u]');
    await wait(500);
    check('没存过密码: 点进登录框不弹列表', !listPanel()?.shown);
    await login(activeTabOf(), fakeUser, fakePass);
    await settle();
    const svJs = (js) => savePanel().view.webContents.executeJavaScript(js);
    check('提交登录: 问存不存, 用户名对', savePanel()?.shown && (await svJs('head.textContent')) === T.savePw
      && (await svJs('user.value')) === fakeUser && PW.list().length === 0);
    check('提交以后网页照样跳走', urlOf(activeTabOf()).endsWith('/welcome'));
    await cap('w1-save-password.png');
    await svJs(`save.click()`);
    await wait(500);
    const saved = PW.list();
    check('点保存: 存下了, 小框收起', saved.length === 1 && saved[0].username === fakeUser && saved[0].origin === origin
      && PW.get(saved[0].id).password === fakePass && !savePanel().shown);
    f.go(`${base}/login`);
    await settle();
    await clickIn(activeTabOf(), '[name=u]');
    await wait(600);
    check('点进登录框: 下面列出存过的账号', listPanel()?.shown
      && (await listPanel().view.webContents.executeJavaScript(`document.querySelectorAll('.acct').length`)) === 1);
    await cap('w2-fill.png');
    await listPanel().view.webContents.executeJavaScript(`document.querySelector('.acct').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 0`);
    await wait(500);
    const pwFilled = await pjs(`[document.querySelector('[name=u]').value, document.querySelector('[name=p]').value]`);
    check('点了就填进去', pwFilled[0] === fakeUser && pwFilled[1] === fakePass && !listPanel().shown);
    await pjs(`document.querySelector('button').click(); 0`);
    await settle();
    check('用存着的登录: 不再问', !savePanel().shown);
    f.go(`${base}/login`);
    await settle();
    await login(activeTabOf(), fakeUser, fakePass2);
    await settle();
    check('同一个用户名换了密码: 问要不要更新', savePanel().shown && (await svJs('head.textContent')) === T.updatePw);
    await svJs(`document.getElementById('no').click()`);
    await wait(400);
    check('点不用了: 还是原来的密码', !savePanel().shown && PW.get(saved[0].id).password === fakePass);
    // 小框里的登录框 (跟外面同一个网站、存过密码): 不列账号、不问存不存, 防嵌着的别家网页骗密码
    f.go(`${base}/frame-login`);
    await settle();
    const inner = activeTabOf().view.webContents.mainFrame.frames[0];
    const [fx, fy] = await pjs(`(() => { const r = document.querySelector('iframe').getBoundingClientRect(); return [r.left, r.top]; })()`);
    const [ix, iy] = await inner.executeJavaScript(`(() => { const r = document.querySelector('[name=u]').getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    activeTabOf().view.webContents.focus();
    for (const type of ['mouseDown', 'mouseUp']) {
      activeTabOf().view.webContents.sendInputEvent({ type, x: Math.round(fx + ix), y: Math.round(fy + iy), button: 'left', clickCount: 1 });
    }
    await wait(600);
    check('点进小框里的登录框: 不列存过的账号', !listPanel()?.shown && (await inner.executeJavaScript('document.activeElement?.name')) === 'u');
    await inner.executeJavaScript(`document.querySelector('[name=u]').value = 'frame-user'; document.querySelector('[name=p]').value = ${JSON.stringify(fakePass2)};
      document.querySelector('button').click(); 0`);
    await wait(800);
    check('在小框里登录: 不问存不存', !savePanel().shown && PW.list().length === 1);
    f.openPrivate(`${base}/login`);
    await wait(300);
    const privCtx3 = [...f.windows.values()].find((c) => c.private);
    await settle(privCtx3);
    await login(privCtx3.tabs[0], 'someone-else', fakePass2);
    await settle(privCtx3);
    check('无痕窗口里登录不问存不存', !privCtx3.panels.pwsave?.shown && PW.list().length === 1);
    privCtx3.win.close();
    await wait(800);
    check('菜单里有密码', Menu.getApplicationMenu().items.flatMap((x) => x.submenu?.items || []).some((i) => i.label === T.passwords));
    f.commands.passwords(ctx);
    await settle();
    const pwPage = activeTabOf();
    const ppJs = (js) => pwPage.view.webContents.executeJavaScript(js);
    check('密码页列出来, 密码先是圆点', urlOf(pwPage) === 'passwords.html' && (await ppJs(`document.querySelectorAll('.row').length`)) === 1
      && (await ppJs(`document.querySelector('.secret').textContent`)) === '••••••••'
      && (await ppJs(`document.querySelector('.user').textContent`)) === fakeUser);
    await cap('w3-passwords.png');
    await ppJs(`document.querySelector('.row button').click(); 0`);
    await wait(500);
    check('点眼睛看得见密码', (await ppJs(`document.querySelector('.secret').textContent`)) === fakePass);
    const { dialog } = require('electron');
    const realBox = dialog.showMessageBox;
    dialog.showMessageBox = async () => ({ response: 0 }); // 测试时不弹真的确认框, 当作点了删除
    await ppJs(`document.querySelectorAll('.row button')[2].click(); 0`);
    await wait(600);
    dialog.showMessageBox = realBox;
    check('删掉了', PW.list().length === 0 && (await ppJs(`document.querySelectorAll('.row').length`)) === 0);
    f.closeTab(ctx, pwPage.id);
    f.closed.pop();

    site.close();
    f.selectTab(ctx, ctx.tabs[0].id);
    await wait(300);

    // ---- 很多标签、深色 ----
    for (let i = 0; i < 12; i++) f.addTab(ctx);
    await settle();
    f.selectTab(ctx, ctx.tabs[1].id);
    f.splitTab(ctx, ctx.tabs[0]);
    await settle();
    await cap('8-many-tabs.png');
    nativeTheme.themeSource = 'dark';
    await wait(1200);
    await cap('9-dark.png');
    f.openFind(ctx);
    const right2 = await bar(`Math.round(document.getElementById('dl').getBoundingClientRect().right)`);
    await wait(800);
    f.toggleDownloads(ctx, right2);
    await wait(800);
    await cap('9b-dark-panels.png');
    // 深色时新标签页中间那个框下面的提示
    f.toggleDownloads(ctx, right2);
    const darkHome = f.addTab(ctx);
    f.selectTab(ctx, darkHome.id);
    await settle();
    darkHome.view.webContents.focus();
    await darkHome.view.webContents.executeJavaScript(`q.focus(); q.value = 'exa'; q.dispatchEvent(new Event('input')); 0`, true);
    await wait(900);
    check('深色: 中间的框也弹出提示', f.panels(ctx).suggest.shown);
    await cap('9c-dark-home-suggest.png');
    f.closeTab(ctx, darkHome.id);
    await settle();

    // ---- 找回关掉的窗口 ----
    const c2 = f.createWindow();
    await settle(c2);
    c2.tabs[0].view.webContents.loadURL('https://example.com/');
    await settle(c2);
    f.addTab(c2, 'https://example.org/');
    await settle(c2);
    c2.win.close();
    await wait(800);
    check('第二个窗口关了', f.windows.size === 1);
    f.reopenClosed();
    await wait(300);
    const c3 = [...f.windows.values()].find((x) => x !== ctx);
    if (c3) await settle(c3);
    check('窗口找回来了, 两个标签都在', !!c3 && c3.tabs.length === 2 && urlOf(c3.tabs[0]) === 'https://example.com/'
      && urlOf(c3.tabs[1]) === 'https://example.org/' && c3.active === c3.tabs[1].id);
    c3?.win.close();
    await wait(500);

    // ---- 一键删除 ----
    {
      const { dialog, session: S } = require('electron');
      const realBox = dialog.showMessageBox;
      check('历史记录菜单里有删除浏览数据', Menu.getApplicationMenu().items.flatMap((x) => x.submenu?.items || [])
        .some((i) => i.label === T.fire + '…' && i.accelerator === 'CmdOrCtrl+Shift+Backspace'));
      check('工具栏上有火焰按钮', await bar(`!document.getElementById('fire').hidden`));
      for (let i = 0; i < 3; i++) f.addTab(ctx, 'https://example.com/');
      await settle();
      const other = f.createWindow();
      await settle(other);
      f.openPrivate('https://example.org/');
      await wait(300);
      const priv = [...f.windows.values()].find((c) => c.private);
      await settle(priv);
      check('无痕窗口没有火焰按钮', await priv.win.webContents.executeJavaScript(`document.getElementById('fire').hidden`));
      await S.defaultSession.cookies.set({ url: 'https://example.com/', name: 'zx', value: '1', expirationDate: Date.now() / 1000 + 3600 });
      f.marks().add('https://example.net/', '留着的书签', null);
      f.pwds().save('https://example.net', 'keep-' + crypto.randomBytes(2).toString('hex'), crypto.randomBytes(6).toString('hex'));
      f.closeTab(ctx, ctx.tabs[ctx.tabs.length - 1].id);
      const nTabs = ctx.tabs.length;
      const nWins = f.windows.size;
      check('删之前: 很多标签、有历史记录、有 cookie、有可找回的', nTabs > 3 && f.hist().all().length > 0 && f.closed.length > 0
        && (await S.defaultSession.cookies.get({})).length > 0, `${nTabs} 个标签`);
      await cap('f1-fire.png');
      dialog.showMessageBox = async () => ({ response: 1 }); // 先点取消
      check('点取消: 什么都不动', (await f.fire(ctx)) === false && ctx.tabs.length === nTabs && f.windows.size === nWins && f.hist().all().length > 0);
      dialog.showMessageBox = async () => ({ response: 0 });
      check('点删除', (await f.fire(ctx)) === true);
      dialog.showMessageBox = realBox;
      await settle();
      check('平常的标签只剩一个新标签页, 别的平常窗口关了, 无痕窗口留着', ctx.tabs.length === 1 && urlOf(ctx.tabs[0]) === 'home.html'
        && f.windows.size === 2 && f.windows.has(priv.win.webContents.id), `${ctx.tabs.length} 个标签 ${f.windows.size} 个窗口`);
      check('历史记录、找回列表、下载列表空了', f.hist().all().length === 0 && f.closed.length === 0 && f.dl.items().length === 0);
      check('cookie 没了', (await S.defaultSession.cookies.get({})).length === 0);
      check('书签、密码留着', f.marks().list().some((b) => b.title === '留着的书签') && f.pwds().list().length === 1);
      check('记开着的标签: 也只剩一个', f.sessionData().windows.length === 1 && f.sessionData().windows[0].tabs.length === 1);
      await cap('f2-after-fire.png');

      // 防火这个网站: ☰ 菜单里加上, 删除时它的 Cookie 和存的东西留着, 别的照样清
      {
        const FP = f.fp();
        f.go('https://example.org/');
        await settle();
        const mi = () => f.mainMenuItems(ctx, null).map((i) => i.label);
        check('☰ 菜单: 网页上有「防火这个网站」, 无痕窗口没有', mi().includes(T.fireproof) && !f.mainMenuItems(priv, null).some((i) => i.label === T.fireproof));
        f.mainMenuItems(ctx, null).find((i) => i.label === T.fireproof).click();
        check('点了: 按整个网站记, 菜单换成「取消防火」', JSON.stringify(FP.list()) === '["example.org"]' && mi().includes(T.unfireproof) && !mi().includes(T.fireproof));
        await f.activeTab(ctx).view.webContents.executeJavaScript(`localStorage.setItem('zx', 'keep'); 0`);
        const exp = Date.now() / 1000 + 3600;
        await S.defaultSession.cookies.set({ url: 'https://sub.example.org/', name: 'keep', value: '1', domain: '.example.org', expirationDate: exp });
        await S.defaultSession.cookies.set({ url: 'https://example.com/', name: 'gone', value: '1', expirationDate: exp });
        let detail = '';
        dialog.showMessageBox = async (w, o) => { detail = (o || w).detail; return { response: 0 }; };
        check('防火以后删除', (await f.fire(ctx)) === true);
        dialog.showMessageBox = realBox;
        await settle();
        const names = (await S.defaultSession.cookies.get({})).map((c) => c.name);
        check('删除时问的话里写着留下哪个网站', detail === T.fireDetailKeep.replace('%s', 'example.org'), detail);
        check('防火的网站 Cookie 留着, 别的网站的清了', JSON.stringify(names) === '["keep"]', JSON.stringify(names));
        f.go('https://example.org/');
        await settle();
        check('防火的网站存的东西 (localStorage) 也留着', (await f.activeTab(ctx).view.webContents.executeJavaScript(`localStorage.getItem('zx')`)) === 'keep');
        f.mainMenuItems(ctx, null).find((i) => i.label === T.unfireproof).click();
        check('取消防火', FP.list().length === 0 && mi().includes(T.fireproof));
        dialog.showMessageBox = async () => ({ response: 0 });
        await f.fire(ctx);
        dialog.showMessageBox = realBox;
        await settle();
        check('取消以后再删除: 它的 Cookie 也清了', (await S.defaultSession.cookies.get({})).length === 0);
      }
      priv.win.close();
      await wait(800);
    }

    // ---- DuckDuckGo 邮箱: 假的它的邮箱网页和发地址的服务器 (不碰真的账号) ----
    {
      const { session: S, net } = require('electron');
      const ses = S.defaultSession;
      const duck = f.duck();
      const auths = [];
      let aliasN = 0;
      const FAKE = `<!doctype html><meta charset=utf-8><title>假的 Duck 邮箱页</title><h1 id=s>等着</h1><button id=out>退出</button>
<script>
window.got = [];
addEventListener('message', (e) => {
  if (e.source !== window || !e.data) return;
  got.push(Object.keys(e.data)[0]);
  if (e.data.signMeIn) { s.textContent = '请登录'; setTimeout(() => postMessage({ addUserData: { userName: 'zhixintest', token: 'testtoken123', cohort: 'c' } }, location.origin), 200); }
  if (e.data.deviceSignedIn) s.textContent = e.data.deviceSignedIn.value
    ? '已登录 ' + e.data.deviceSignedIn.userData.userName + ' ' + (e.data.deviceSignedIn.userData.nextAlias || '') + (e.data.deviceSignedIn.shouldLog ? ' 刚登录' : '')
    : '退出了';
});
setTimeout(() => { if (!got.length) s.textContent = '要装扩展'; }, 1500);
out.onclick = () => postMessage({ removeUserData: true }, location.origin);
</script>`;
      const oldCancel = (u) => /^https?:\/\/([^/]*\.)?duckduckgo\.com\//i.test(u);
      f.adblock.setCancelAlso((u) => oldCancel(u) && !/^https:\/\/(duckduckgo\.com\/email|quack\.duckduckgo\.com\/api\/email\/addresses)/.test(u));
      const fake = (req) => {
        const u = new URL(req.url);
        if (u.hostname === 'duckduckgo.com' && u.pathname.startsWith('/email')) {
          return new Response(FAKE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
        }
        if (u.hostname === 'quack.duckduckgo.com' && u.pathname === '/api/email/addresses' && req.method === 'POST') {
          auths.push(req.headers.get('authorization'));
          return new Response(JSON.stringify({ address: 'zhixin-test-' + ++aliasN }), { headers: { 'content-type': 'application/json' } });
        }
        return net.fetch(req, { bypassCustomProtocolHandlers: true });
      };
      ses.protocol.handle('https', fake);
      const pageText = (t = activeTabOf()) => pjs('document.getElementById("s").textContent', t);

      f.openPrivate('about:blank');
      await wait(300);
      const pc = [...f.windows.values()].find((c) => c.private);
      f.privateSes().protocol.handle('https', fake); // 无痕窗口是另一套 session, 假网页也要装上
      pc.tabs[0].view.webContents.loadURL('https://duckduckgo.com/email/');
      await settle(pc);
      await wait(800);
      check('无痕窗口里: 不跟它的网页说话 (网页说要装扩展)', (await pageText(pc.tabs[0]).catch(() => '')) === '要装扩展' && !duck.signedIn());
      f.privateSes().protocol.unhandle('https');
      pc.win.close();
      await wait(600);

      f.addTab(ctx, 'https://duckduckgo.com/email/');
      await settle();
      await wait(800);
      check('在它网页上登录: 存下了, 先要好一个私密地址', duck.signedIn() && duck.personal() === 'zhixintest@duck.com'
        && auths[0] === 'Bearer testtoken123' && (await pageText()) === '已登录 zhixintest zhixin-test-1 刚登录', await pageText());
      await wait(300);
      const saved = fs.readFileSync(path.join(dir, 'profile', 'duckmail.json'), 'utf8');
      check('存在盘上的凭证不是原样', saved.includes('zhixintest') && !saved.includes('testtoken123'));
      await cap('d1-duck-page.png');
      f.commands.reload(ctx);
      await settle();
      await wait(500);
      check('再打开它的网页: 直接是登录着的', (await pageText()) === '已登录 zhixintest zhixin-test-1');

      // 别的网站上: 注册表单、登录表单、普通的框
      const forms = http.createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (req.url === '/signup') res.end('<title>注册</title><form><input type=email name=mail><input type=password autocomplete=new-password><input type=password></form>');
        else if (req.url === '/login') res.end('<title>登录</title><form><input type=email name=mail><input type=password name=p><button>登录</button></form>');
        else res.end('<title>订阅</title><input type=text name=newsletter-email placeholder="你的邮箱"><input type=text name=city>');
      });
      await new Promise((r) => forms.listen(0, '127.0.0.1', r));
      const fb = `http://127.0.0.1:${forms.address().port}`;
      const lp = () => f.panels(ctx).pwlist;
      const rowsText = () => lp().view.webContents.executeJavaScript(`[...document.querySelectorAll('.acct')].map((r) => r.textContent)`);
      const pickRow = (i) => lp().view.webContents.executeJavaScript(`document.querySelectorAll('.acct')[${i}].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 0`);
      f.go(fb + '/signup');
      await settle();
      await clickIn(activeTabOf(), '[name=mail]');
      await wait(600);
      const rows = lp()?.shown ? await rowsText() : [];
      check('注册表单的邮箱框: 列出两个 Duck 选项', rows.length === 2 && rows[0] === T.duckUse.replace('%s', 'zhixintest@duck.com') && rows[1] === T.duckNew, rows.join(' | '));
      await cap('d2-duck-list.png');
      await pickRow(0);
      await wait(500);
      check('点「用 Duck 地址」: 填进去', (await pjs('document.querySelector("[name=mail]").value')) === 'zhixintest@duck.com' && !lp().shown);
      await pjs('document.querySelector("[name=mail]").value = ""; document.activeElement.blur(); 0');
      await wait(900);
      await clickIn(activeTabOf(), '[name=mail]');
      await wait(600);
      await pickRow(1);
      await wait(700);
      check('点「生成私密 Duck 地址」: 填先要好的那个, 再去要下一个', (await pjs('document.querySelector("[name=mail]").value')) === 'zhixin-test-1@duck.com'
        && aliasN === 2 && duck.userData().nextAlias === 'zhixin-test-2');

      f.go(fb + '/plain');
      await settle();
      await clickIn(activeTabOf(), '[name=newsletter-email]');
      await wait(600);
      check('不在表单里、名字带 email 的框也列', lp()?.shown && (await rowsText()).length === 2);
      await clickIn(activeTabOf(), '[name=city]');
      await wait(700);
      check('不是填邮箱的框: 不列', !lp().shown);

      f.pwds().save(fb, 'me@example.com', crypto.randomBytes(6).toString('hex'));
      f.go(fb + '/login');
      await settle();
      await clickIn(activeTabOf(), '[name=mail]');
      await wait(600);
      check('存过账号的登录框: 只列账号', lp()?.shown && (await rowsText()).length === 1);
      f.go(fb + '/signup');
      await settle();
      await clickIn(activeTabOf(), '[name=mail]');
      await wait(600);
      check('同一个网站的注册表单: 账号和 Duck 都列', lp()?.shown && (await rowsText()).length === 3);
      await pjs('document.activeElement.blur(); 0');
      await wait(600);
      // 注册表单的密码框: 建议一个高强度密码, 点了两个密码框都填上; 登录表单的密码框不给
      await clickIn(activeTabOf(), '[autocomplete=new-password]');
      await wait(600);
      const genRows = lp()?.shown ? await rowsText() : [];
      check('注册表单的密码框: 列出建议的密码 (不列账号)', genRows.length === 1 && genRows[0].startsWith(T.pwSuggest), genRows.join(' | '));
      await pickRow(0);
      await wait(500);
      const pws = await pjs('[...document.querySelectorAll("input[type=password]")].map((x) => x.value)');
      check('点建议的密码: 两个密码框都填上, 三段六个字母数字', pws.length === 2 && pws[0] === pws[1] && /^[A-Za-z0-9]{6}-[A-Za-z0-9]{6}-[A-Za-z0-9]{6}$/.test(pws[0])
        && genRows[0].includes(pws[0]) && !lp().shown, JSON.stringify(pws));
      const short = f.makePassword(12);
      check('网页限了长度: 照限的长度, 大写小写数字都有', short.length === 12 && /[a-z]/.test(short) && /[A-Z]/.test(short) && /[0-9]/.test(short) && !short.includes('-'), short);
      await pjs('document.activeElement.blur(); 0');
      await wait(600);
      f.go(fb + '/login');
      await settle();
      await clickIn(activeTabOf(), '[name=p]');
      await wait(600);
      const loginRows = lp()?.shown ? await rowsText() : [];
      check('登录表单的密码框: 只列账号, 不建议密码', loginRows.length === 1 && !loginRows[0].startsWith(T.pwSuggest), loginRows.join(' | '));
      await pjs('document.activeElement.blur(); 0');
      await wait(600);

      // 在它网页的设置里退出
      f.go('https://duckduckgo.com/email/');
      await settle();
      await wait(500);
      await pjs('document.getElementById("out").click(); 0');
      await wait(600);
      check('在它网页上退出: 什么都不留', !duck.signedIn() && (await pageText()) === '退出了'
        && !fs.readFileSync(path.join(dir, 'profile', 'duckmail.json'), 'utf8').includes('zhixintest'));
      f.go(fb + '/plain');
      await settle();
      await clickIn(activeTabOf(), '[name=newsletter-email]');
      await wait(600);
      check('退出以后: 邮箱框不列了', !lp()?.shown);

      ses.protocol.unhandle('https');
      f.adblock.setCancelAlso(oldCancel);
      forms.close();
    }

    // ---- 网页翻译 (测试用假的翻译: 英文字前面加「译」) ----
    {
      const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
      const site = http.createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (req.url === '/two') return res.end(page('Two', '<p>Another page about the weather and the news.</p>'));
        res.end(page('One', '<h1>Good morning</h1><p id="p">Click <a href="#x">here</a> to <b>download</b> the file.<img src="data:," alt=""></p>'
          + '<ul><li>First item</li><li>Second item</li></ul><div id="mix">Some loose text<p>An inner paragraph with the words.</p></div><pre>code stays</pre>'
          + '<div id="hid" style="display:none"><p>Hidden menu words</p></div>'));
      });
      await new Promise((r) => site.listen(0, '127.0.0.1', r));
      const base = `http://127.0.0.1:${site.address().port}`;
      f.addTab(ctx, base + '/');
      const tt = activeTabOf();
      await settle();
      const tjs = (js) => tt.view.webContents.executeJavaScript(js);
      for (let i = 0; i < 20 && !tt.tr?.lang; i++) await wait(150);
      await wait(200);
      check('认出网页是英语, 地址栏有翻译按钮', tt.tr?.lang === 'en' && (await bar(`!document.getElementById('tr').hidden`)), JSON.stringify(tt.tr));
      const before = await tjs('document.body.innerHTML');
      f.openTr(ctx, await bar(`(() => { const r = document.getElementById('tr').getBoundingClientRect(); return { right: r.right, bottom: r.bottom }; })()`));
      await wait(800);
      const tp = f.panels(ctx).translate;
      const pjs = (js) => tp.view.webContents.executeJavaScript(js);
      check('点翻译按钮: 小框写着从英语翻成中文', tp?.shown && (await pjs('from.value')) === 'en' && (await pjs('to.value')) === 'zh-Hans', await pjs('from.value + ">" + to.value'));
      await cap('t1-translate-panel.png');
      await pjs(`document.getElementById('go').click()`);
      for (let i = 0; i < 30 && !(await tjs(`document.querySelector('h1').textContent.includes('译')`)); i++) await wait(150);
      check('翻好了: 标题', (await tjs(`document.querySelector('h1').textContent`)) === '译Good 译morning');
      check('链接、加粗留在原位, 链接还能点', (await tjs(`[document.querySelector('#p a').textContent, document.querySelector('#p a').getAttribute('href'), document.querySelector('#p b').textContent, document.querySelector('#p').firstChild.data, !!document.querySelector('#p img')].join('|')`)) === '译here|#x|译download|译Click |true',
        await tjs(`document.querySelector('#p').innerHTML`));
      check('跟段落混在一起的字也翻; 代码不翻', (await tjs(`document.querySelector('#mix').firstChild.data + '|' + document.querySelector('pre').textContent`)) === '译Some 译loose 译text|code stays');
      check('地址栏的翻译按钮变蓝', await bar(`document.getElementById('tr').classList.contains('on')`));
      await cap('t2-translated.png');
      check('藏起来的先不翻', (await tjs(`document.querySelector('#hid p').textContent`)) === 'Hidden menu words');
      await tjs(`document.getElementById('hid').style.display = 'block'`);
      for (let i = 0; i < 20 && !(await tjs(`document.querySelector('#hid p').textContent.includes('译')`)); i++) await wait(150);
      check('显示出来就翻', (await tjs(`document.querySelector('#hid p').textContent`)) === '译Hidden 译menu 译words');
      await tjs(`document.getElementById('hid').setAttribute('style', 'display:none')`); // 跟原来一字不差, 后面要比
      await tjs(`(() => { const p = document.createElement('p'); p.id = 'later'; p.textContent = 'Added later'; document.body.append(p); })()`);
      for (let i = 0; i < 20 && !(await tjs(`document.getElementById('later').textContent.includes('译')`)); i++) await wait(150);
      check('网页后来加的也翻', (await tjs(`document.getElementById('later').textContent`)) === '译Added 译later');
      await tjs(`document.getElementById('later').remove()`);
      await wait(200);
      f.stopTr(ctx, tt);
      await wait(400);
      check('显示原文: 跟原来一模一样', (await tjs('document.body.innerHTML')) === before && !(await bar(`document.getElementById('tr').classList.contains('on')`)));
      f.startTr(ctx, tt, 'en', 'zh-Hans');
      for (let i = 0; i < 30 && !(await tjs(`document.querySelector('h1').textContent.includes('译')`)); i++) await wait(150);
      f.go(base + '/two');
      await settle();
      for (let i = 0; i < 30 && !(await tjs(`document.body.textContent.includes('译')`)); i++) await wait(150);
      check('翻过以后, 这个标签里的英语新网页接着翻', (await tjs(`document.querySelector('p').textContent`)).startsWith('译Another'));
      f.stopTr(ctx, tt);
      f.closeTab(ctx, tt.id);
      f.closed.pop();
      site.close();
    }

    // ---- 危险网站: 换成红色警告页; 返回、仍然访问 ----
    {
      const site = http.createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<title>骗子网站</title><p>假的</p>');
      });
      await new Promise((r) => site.listen(0, '127.0.0.1', r));
      const bad = `http://127.0.0.1:${site.address().port}/login`;
      f.danger.use({ phishing: ['127.0.0.1'] });
      f.addTab(ctx, 'about:blank');
      const dt = activeTabOf();
      await settle();
      f.go(bad);
      await settle();
      await wait(400);
      const djs = (js) => dt.view.webContents.executeJavaScript(js);
      check('打开名单上的网站: 换成警告页', urlOf(dt).startsWith('danger.html?') && (await djs(`document.getElementById('what').textContent`)) === T.dangerTitle
        && (await djs(`document.getElementById('why').textContent`)) === T.dangerPhishing, urlOf(dt));
      check('地址栏还是原来的网址', (await bar('addr.value')).includes('127.0.0.1'));
      await cap('d1-danger.png');
      await djs(`document.getElementById('back').click()`);
      await settle();
      check('点「返回」回到上一页', dt.view.webContents.getURL() === 'about:blank', dt.view.webContents.getURL());
      f.go(bad);
      await settle();
      await wait(300);
      await djs(`document.getElementById('go').click()`);
      await settle();
      check('点「仍然访问」打开原来的网站', dt.view.webContents.getURL() === bad && dt.view.webContents.getTitle() === '骗子网站', dt.view.webContents.getURL());
      f.danger.use({});
      f.closeTab(ctx, dt.id);
      f.closed.pop();
      site.close();
    }

    // ---- 固定标签 ----
    {
      const tabsBefore = ctx.tabs.length;
      f.addTab(ctx, 'about:blank');
      const pa = activeTabOf();
      f.addTab(ctx, 'about:blank');
      const pb = activeTabOf();
      await settle();
      f.pinTab(ctx, pb, true);
      await wait(300);
      check('固定: 挪到最左边', ctx.tabs[0] === pb && pb.pinned);
      f.pinTab(ctx, pa, true);
      await wait(300);
      check('再固定一个: 排在第一个后面', ctx.tabs[0] === pb && ctx.tabs[1] === pa);
      const pinW = await bar(`[...document.querySelectorAll('.tab.pinned')].map((e) => [e.offsetWidth, getComputedStyle(e.querySelector('.x')).display, getComputedStyle(e.querySelector('.title')).display])`);
      check('固定的标签只有图标那么宽, 没有叉', pinW.length === 2 && pinW.every(([w, x, t]) => w === 40 && x === 'none' && t === 'none'), JSON.stringify(pinW));
      f.selectTab(ctx, ctx.tabs[ctx.tabs.length - 1].id);
      f.addTab(ctx, 'about:blank', { at: 0 });
      check('新标签不会插进固定的那一段', ctx.tabs[0].pinned && ctx.tabs[1].pinned && ctx.tabs[2] === activeTabOf() && !activeTabOf().pinned);
      f.closeTab(ctx, activeTabOf().id);
      const saved = f.sessionData().windows[0].tabs;
      check('记开着的标签: 记得哪些固定了', saved[0]?.pinned === true && saved[1]?.pinned === true && !saved[2]?.pinned);
      f.splitTab(ctx, pb);
      check('固定的标签不分屏', !pb.pair);
      await cap('n1-pinned.png');
      f.pinTab(ctx, pb, false);
      await wait(300);
      check('取消固定: 放回普通标签的最前面', ctx.tabs[0] === pa && ctx.tabs[1] === pb && !pb.pinned);
      f.closeTab(ctx, pa.id);
      await wait(200);
      f.reopenClosed();
      await settle();
      check('关掉的固定标签找回来还是固定的', ctx.tabs[0].pinned === true);
      f.closeTab(ctx, ctx.tabs[0].id);
      f.closeTab(ctx, pb.id);
      check('收拾干净', ctx.tabs.length === tabsBefore);
    }

    // ---- 有声音的标签: 喇叭, 点了静音 ----
    {
      const sndSite = http.createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end('<title>有声音</title><p>sound</p>');
      });
      await new Promise((r) => sndSite.listen(0, '127.0.0.1', r));
      f.addTab(ctx, `http://127.0.0.1:${sndSite.address().port}/`);
      await settle();
      const st = activeTabOf();
      // 测试时整个程序静音 (不能让人听到), 系统也就认不出在出声: 假装这个标签在出声
      const swc = st.view.webContents;
      swc.isCurrentlyAudible = () => !swc.isAudioMuted();
      swc.emit('audio-state-changed', { audible: true });
      const audible = swc.isCurrentlyAudible();
      await wait(400);
      const sndBtn = (js) => bar(`(() => { const b = document.querySelector('.tab[data-id="${st.id}"] .snd'); return ${js}; })()`);
      check('出声的标签上有喇叭', audible && (await sndBtn('getComputedStyle(b).display !== "none" && b.title')) === T.muteTab, String(audible));
      await sndBtn('(b.click(), 0)');
      await wait(400);
      check('点喇叭: 静音了, 变成打叉的喇叭', st.view.webContents.isAudioMuted() && (await sndBtn('b.title')) === T.unmuteTab);
      await cap('m1-muted.png');
      await sndBtn('(b.click(), 0)');
      await wait(400);
      check('再点: 取消静音', !st.view.webContents.isAudioMuted() && (await sndBtn('b.title')) === T.muteTab);
      f.closeTab(ctx, st.id);
      sndSite.close();
    }

    // ---- 别的程序里点的链接、双击的网页文件在知新里开; 网页崩溃、卡住 ----
    {
      const { dialog } = require('electron');
      const pages = http.createServer((req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (req.url.startsWith('/hang')) {
          res.end('<title>卡住</title><h1>按一下键就卡住</h1><script>addEventListener("keydown", () => { for (;;) {} });</script>');
        } else {
          res.end(`<title>好的 ${req.url}</title><h1>好的网页 ${req.url}</h1>`);
        }
      });
      await new Promise((r) => pages.listen(0, '127.0.0.1', r));
      const pb = `http://127.0.0.1:${pages.address().port}`;
      const ev = { preventDefault() {} };
      const urlNow = () => f.pageOf(ctx).getURL();

      if (process.platform === 'darwin') {
        check('苹果菜单里有设为默认浏览器 (测试时不点, 不然真的改了)', Menu.getApplicationMenu().items[0].submenu.items
          .some((i) => i.id === 'setDefault' && i.label === T.setDefault) && f.isDefault() === false);
      } else {
        check('Windows 上还不能设为默认浏览器: 菜单里没有, 也没真的改了', !Menu.getApplicationMenu().items
          .some((m) => m.submenu?.items.some((i) => i.id === 'setDefault')) && f.isDefault() === false);
      }

      f.openPrivate(pb + '/private');
      await wait(300);
      const priv = [...f.windows.values()].find((c) => c.private);
      await settle(priv);
      const n0 = ctx.tabs.length;
      app.emit('open-url', ev, pb + '/from-mail');
      await settle();
      check('别的程序里点的链接: 开在平常窗口的新标签里 (不放进无痕窗口)', ctx.tabs.length === n0 + 1 && urlNow() === pb + '/from-mail'
        && priv.tabs.length === 1);
      priv.win.close();
      await wait(600);
      app.emit('open-url', ev, 'javascript:alert(1)');
      await wait(300);
      check('不是网址的不开', ctx.tabs.length === n0 + 1);
      const local = path.join(dir, '本机网页.html');
      fs.writeFileSync(local, '<title>本机网页</title><h1>双击打开的网页文件</h1>');
      app.emit('open-file', ev, local);
      await settle();
      check('双击的网页文件在新标签里开', ctx.tabs.length === n0 + 2 && urlNow() === require('node:url').pathToFileURL(local).href
        && f.pageOf(ctx).getTitle() === '本机网页');
      {
        // 本机的网页文件开小窗口、开新标签去打开知新自己的页面 (像密码页): 都不开
        const { BrowserWindow } = require('electron');
        const nw = BrowserWindow.getAllWindows().length;
        const pwUrl = require('node:url').pathToFileURL(path.join(__dirname, 'ui', 'passwords.html')).href;
        await f.pageOf(ctx).executeJavaScript(`window.open(${JSON.stringify(pwUrl)}, 'pw', 'popup,width=400,height=300'); window.open(${JSON.stringify(pwUrl)}); 0`, true);
        await wait(700);
        check('本机的网页文件打不开知新自己的页面 (像密码页)', BrowserWindow.getAllWindows().length === nw && ctx.tabs.length === n0 + 2, `${BrowserWindow.getAllWindows().length - nw} ${ctx.tabs.length - n0}`);
      }
      app.emit('second-instance', ev, ['/x/Zhixin.exe', '--some-switch', pb + '/second', local, 'no.html', '/not/there.html']);
      await settle();
      check('Windows 上再开一次带着网址: 交给开着的这个', ctx.tabs.length === n0 + 4
        && urlOf(ctx.tabs[ctx.tabs.length - 2]) === pb + '/second', `${ctx.tabs.length - n0} 个新标签`);
      await cap('g0-open-url.png');

      // 崩溃: 前面一个网页, 后面一个网页, 后面那个崩了
      const t = f.addTab(ctx, pb + '/a');
      await settle();
      f.go(pb + '/b');
      await settle();
      const wc = t.view.webContents;
      wc.forcefullyCrashRenderer();
      await wait(800);
      await settle();
      const crashText = await wc.executeJavaScript('document.body.innerText').catch(() => '');
      check('崩溃了: 换成提示页', urlOf(t).startsWith('error.html?code=crash') && crashText.includes(T.crashed) && crashText.includes(T.reload)
        && crashText.includes('127.0.0.1'), crashText.replace(/\n/g, ' '));
      check('地址栏还是原来的网址, 标签名是提示', (await bar('addr.value')) === pb + '/b'
        && (await bar(`document.querySelector('.tab.active .title')?.textContent || ''`)) === T.crashed);
      check('后退记录: 崩了的那条换成提示页, 前面的还在', wc.navigationHistory.length() === 2
        && wc.navigationHistory.getEntryAtIndex(0).url === pb + '/a');
      await cap('g1-crash.png');
      await wc.executeJavaScript('document.getElementById("retry").click()');
      await settle();
      check('点重新加载: 网页回来了, 提示页那条没了', wc.getURL() === pb + '/b' && wc.navigationHistory.length() === 2
        && wc.navigationHistory.canGoBack() && wc.getTitle() === '好的 /b', `${wc.navigationHistory.length()} 条`);
      wc.forcefullyCrashRenderer();
      await wait(800);
      await settle();
      f.commands.reload(ctx);
      await settle();
      check('再崩一次, 用工具栏的刷新按钮也行', wc.getURL() === pb + '/b' && wc.navigationHistory.length() === 2);
      wc.navigationHistory.goBack();
      await settle();
      check('后退回到前一个网页', wc.getURL() === pb + '/a');
      if (process.platform !== 'darwin') {
        // 知新不在前面 (这里让另一个窗口在前面) 时崩了: 先不加载, 不然窗口会抢到最前面; 切回来再换成提示页
        f.openPrivate(pb + '/private');
        await wait(300);
        const other = [...f.windows.values()].find((c) => c.private);
        await settle(other);
        other.win.focus();
        wc.forcefullyCrashRenderer();
        win.webContents.forcefullyCrashRenderer();
        await wait(1500);
        const waited = wc.isCrashed() && win.webContents.isCrashed();
        win.focus();
        await wait(800);
        await settle();
        check('Windows 上不在前面时崩了: 等切回来才换成提示页, 工具栏也回来了', waited && urlOf(t).startsWith('error.html?code=crash')
          && (await bar('addr.value')) === pb + '/a', `${waited} ${urlOf(t).slice(0, 30)}`);
        other.win.close();
        await wait(600);
        win.focus();
      }
      wc.loadFile(path.join(__dirname, 'ui', 'error.html'), { query: { code: 'oom', url: pb + '/big' } });
      await settle();
      check('内存不够的提示', (await wc.executeJavaScript('document.body.innerText')).includes(T.oom));

      // 卡住: 真的让网页卡住, 等系统发现 (要十几秒)
      wc.loadURL(pb + '/hang');
      await settle();
      const realBox = dialog.showMessageBox;
      let asked = null;
      dialog.showMessageBox = async (_w, o) => { asked = o; return { response: 1 }; }; // 点「退出网页」
      require('./shot-focus.js').release(wc); // 假装焦点用的开发者工具挂着时, 系统不报网页卡住
      wc.focus();
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'A' });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'A' });
      for (let i = 0; i < 120 && !asked; i++) {
        await wait(500);
        if (i % 10 === 9) wc.sendInputEvent({ type: 'mouseMove', x: 100 + i, y: 100 }); // 一直有事要它做, 它才会被发现卡住
      }
      check('网页卡住了: 问等待还是退出网页', !!asked && asked.message === T.hung && asked.buttons.join() === [T.wait, T.exitPage].join()
        && asked.detail === '127.0.0.1:' + pages.address().port);
      await wait(800);
      await settle();
      check('选了退出网页: 换成崩溃的提示页', urlOf(t).startsWith('error.html?code=crash') && (await bar('addr.value')) === pb + '/hang');
      dialog.showMessageBox = realBox;
      // 真的弹出来的样子; 网页自己好了, 框就收起来
      f.commands.reload(ctx);
      await settle();
      // Windows 上真的框一收起来, 系统就把窗口提到最前面 (抢用户的窗口): 换成假的, 照样听 signal 收起来
      let boxOpen = null;
      if (process.platform === 'win32') {
        dialog.showMessageBox = (_w, o) => new Promise((_ok, no) => {
          boxOpen = true;
          o.signal.addEventListener('abort', () => { boxOpen = false; no(new Error('收起来了')); }, { once: true });
        });
      }
      wc.emit('unresponsive');
      await wait(800);
      await cap('g2-hung.png');
      check('弹出来了', !!t.hung && (process.platform !== 'win32' || boxOpen));
      wc.emit('responsive');
      await wait(800);
      check('网页好了, 框收起来了', !t.hung && !boxOpen);
      dialog.showMessageBox = realBox;
      await cap('g3-hung-gone.png');

      // 工具栏崩了: 自己重新加载
      win.webContents.forcefullyCrashRenderer();
      await wait(1500);
      await settle();
      check('工具栏崩了自己回来', (await bar(`document.querySelectorAll('.tab').length`)) === ctx.tabs.length
        && (await bar('addr.value')) === pb + '/hang');
      await cap('g4-toolbar-revived.png');
      pages.close();
    }

    await wenguChecks();

    // 一个一个关掉, 最后一个关了窗口也该关
    while (ctx.tabs.length > 1) f.closeTab(ctx, ctx.active);
    check('只剩 1 个标签', ctx.tabs.length === 1);
    check('测试程序一次也没跑到最前面 (没抢用户的窗口)', require('./shot-focus.js').activated === 0);
    console.log(failed ? `有 ${failed} 处不对` : '全部对');
    f.closeTab(ctx, ctx.active);
    await wait(1000);
  } catch (e) {
    console.error('测试出错', e);
  }
  app.quit();
};
