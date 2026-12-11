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
  const cap = async (name) => {
    const addr = await bar('addr.value');
    // 等工具栏、网页、开着的小框都画好 (测试窗口在后面时, 刚改了大小的小框要慢一点才画出来)
    const shown = Object.values(ctx.panels).filter((p) => p.shown).map((p) => p.view.webContents);
    await Promise.all([win.webContents, f.pageOf(ctx), ...shown].map((w) => painted(w).catch(() => {})));
    const id = win.getMediaSourceId().split(':')[1];
    try {
      execFileSync('screencapture', ['-x', '-o', `-l${id}`, path.join(dir, name)], { stdio: 'ignore' });
    } catch {
      // 屏幕锁着或睡着时系统截不了窗口, 就只截网页那一块
      const img = await f.pageOf(ctx).capturePage();
      fs.writeFileSync(path.join(dir, name.replace('.png', '-page.png')), img.toPNG());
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
    await key('2', ['meta']);
    check('Cmd+2 到第 2 个', where() === 2);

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
      x: 10, y: 10, linkURL: '', srcURL: '', mediaType: 'none', isEditable: false, selectionText: '',
      misspelledWord: '', dictionarySuggestions: [], frame: null,
      editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true }, ...o,
    });
    const menuOf = (o) => f.pageMenu(ctx, cur, P(o));
    const labels = (o) => menuOf(o).map((i) => i.label || '—').join(' | ');
    const m = T.menu;
    {
      // 英文网页右键空白处最后还有「翻译成…」
      const base = [T.back, T.fwd, T.reload, '—', T.print].join(' | ');
      const blank = labels({});
      check('右键空白处', blank === base || blank.startsWith(base + ' | — | ' + T.translateTo.replace('%s', '')), blank);
    }
    check('右键链接', labels({ linkURL: 'https://example.com/a' }) === [T.openLinkTab, T.openLinkPrivate, T.copyLink].join(' | '));
    check('右键图片', labels({ mediaType: 'image', srcURL: 'https://example.com/a.png' })
      === [T.openImageTab, T.saveImage, T.copyImage, T.copyImageLink].join(' | '));
    check('右键选中的字', labels({ selectionText: '  国际象棋\n规则 ' }) === [m.copy, T.searchFor.replace('%s', '国际象棋 规则')].join(' | '),
      labels({ selectionText: '  国际象棋\n规则 ' }));
    const edit = menuOf({ isEditable: true, editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true } });
    check('右键输入框', edit.map((i) => i.label).join(' | ') === [m.cut, m.copy, m.paste, m.selectAll].join(' | ')
      && edit.map((i) => i.enabled).join() === 'false,false,true,true');
    const n0 = ctx.tabs.length;
    menuOf({ linkURL: 'https://example.com/' })[0].click();
    await settle();
    const opened = ctx.tabs[ctx.tabs.indexOf(cur) + 1];
    check('在新标签页中打开链接: 开在右边、不跳过去', ctx.tabs.length === n0 + 1 && urlOf(opened) === 'https://example.com/' && ctx.active === cur.id);
    f.closeTab(ctx, opened.id);
    f.closed.pop(); // 这个是测试开的, 别留在找回列表里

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
    cur.view.webContents.downloadURL(durl);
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
    await wait(400);
    await cap('3f-downloaded.png');
    cur.view.webContents.downloadURL(durl);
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
      siteLog.push({ url: req.url, cookie: req.headers.cookie || '', gpc: req.headers['sec-gpc'] || '' });
      if (u === '/tp-set') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'tp=1; SameSite=None; Secure; Path=/' });
        return res.end('<!doctype html><title>存 Cookie</title>');
      }
      const js = {
        '/zhixin-test-ad.js': 'window.adLoaded = true',
        '/fine.js': 'window.fineLoaded = true',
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
    check('点了弹出网站设置, 一行拦截广告 (开着)', sitePanel?.shown && (await siteJs(`document.querySelectorAll('.opt').length`)) === 1
      && (await siteJs(`document.querySelector('.opt .switch').checked`)) === true && (await siteJs(`head.textContent`)) === `127.0.0.1:${site.address().port}`);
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
    check('网站设置里列出记过的权限', kinds === [T.blockAds + '开', T.kind.camera + '关', T.kind.microphone + '关', T.kind.notifications + '开'].join(' '), kinds);
    await cap('p3-site-perms.png');
    await siteJs(`document.querySelectorAll('.opt .switch')[1].click()`);
    await wait(300);
    check('在网站设置里把摄像头改成允许', f.perms().get(origin, 'camera') === 'allow');
    hidePanelOf('site');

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
    f.addTab(privCtx, `${base}/third`);
    await settle(privCtx);
    f.closeTab(privCtx, privCtx.active);
    check('关掉无痕的标签不进找回列表', f.closed.length === closedP);
    privCtx.win.close();
    await wait(800);
    check('无痕窗口关了也不进找回列表, 东西清掉了', f.closed.length === closedP && !f.privateSes() && f.windows.size === 1);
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
      check('切到 Duck.ai: 按钮亮了、框里提示换了', (await njs(`document.querySelector('#mode .on').dataset.mode === 'ai' && q.placeholder === ${JSON.stringify(T.askAi)}`)) === true);
      await njs(`q.focus(); q.value = 'exa'; q.dispatchEvent(new Event('input')); 0`);
      await wait(900);
      check('问 Duck.ai 时不列搜索建议', !f.panels(ctx).suggest?.shown);
      await cap('h3-duckai.png');
      await njs(`q.value = 'hi 你好'; 0`);
      const toAi = await navOf(nwc, () => njs(`document.getElementById('f').requestSubmit(); 0`));
      check('回车: 打开 Duck.ai, 字带过去', toAi === 'https://duck.ai/chat?q=hi%20%E4%BD%A0%E5%A5%BD', toAi);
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
      check('设置页: 六行', await js(`[...document.querySelectorAll('.set')].filter((r) => !r.hidden).length`) === (process.platform === 'darwin' ? 6 : 5));
      check('设置页: 乌龟播放器是每次问, 书签栏开着', await js(`document.querySelector('.seg .on').dataset.v === 'ask' && document.getElementById('bar').checked
        && [...document.querySelectorAll('.seg button')].map((b) => b.textContent).join() === ${JSON.stringify([T.modeAlways, T.modeAsk, T.modeNever].join())}`));
      await cap('settings.png');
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
      await js(`document.getElementById('th').click(); 0`);
      await until(async () => urlOf(tab()).startsWith('player.html'));
      check('总是: 在 YouTube 上点视频 → 播放器', urlOf(tab()) === 'player.html?v=bbbbbbbbbbb', urlOf(tab()));
      check('总是: 播放器上没有那个勾', await js(`document.getElementById('always').hidden`));

      // 每次问: 鼠标移到小图上有小乌龟, 点了用播放器开
      TU.set({ mode: 'ask' });
      f.go('https://www.youtube.com/results?search_query=x');
      await settle();
      await wait(700);
      await js(`document.getElementById('th').querySelector('img').dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); 0`);
      await wait(200);
      check('每次问: 鼠标移到视频小图上出现小乌龟', (await yt()).thumb === 'flex');
      await js(`document.querySelector('.zhixin-turtle-thumb').click(); 0`);
      await until(async () => urlOf(tab()).startsWith('player.html'));
      check('点小图上的小乌龟 → 播放器', urlOf(tab()) === 'player.html?v=bbbbbbbbbbb', urlOf(tab()));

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

      check('苹果菜单里有设为默认浏览器 (测试时不点, 不然真的改了)', Menu.getApplicationMenu().items[0].submenu.items
        .some((i) => i.id === 'setDefault' && i.label === T.setDefault) && f.isDefault() === false);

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
      wc.emit('unresponsive');
      await wait(800);
      await cap('g2-hung.png');
      check('弹出来了', !!t.hung);
      wc.emit('responsive');
      await wait(800);
      check('网页好了, 框收起来了', !t.hung);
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
