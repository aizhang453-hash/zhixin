// 窗口最上面: 一排标签页, 下面是工具栏 (后退、前进、重新加载、首页、地址栏)。
const addr = document.getElementById('addr');
const backBtn = document.getElementById('back');
const fwdBtn = document.getElementById('fwd');
const reloadBtn = document.getElementById('reload');
const homeBtn = document.getElementById('home');
const progress = document.getElementById('progress');

if (browser.platform === 'darwin') document.body.classList.add('mac');
const isPrivate = new URLSearchParams(location.search).get('private') === '1';
document.body.classList.toggle('private', isPrivate);
const isTor = new URLSearchParams(location.search).get('tor') === '1';
document.body.classList.toggle('tor', isTor);

const T = strings(navigator.language);
document.documentElement.lang = navigator.language;
addr.placeholder = T.search;
backBtn.title = T.back;
fwdBtn.title = T.fwd;
reloadBtn.title = T.reload;
homeBtn.title = T.home;

let state = { tabs: [], active: null, url: '', loading: false, back: false, fwd: false };
let editing = false;   // 正在地址栏里打字时, 网页那边的变化不盖掉打的字
let justFocused = false;

// 网址里的中文和空格是 %E5%9B… 这种样子, 显示时换回原来的字
const decode = (u) => u.replace(/(%[89a-f][0-9a-f]|%20)+/gi, (m) => {
  try { return decodeURIComponent(m); } catch { return m; }
});
// 不在打字时地址栏只显示 example.com/路径, 点进去才是完整网址
const pretty = (u) => decode(u).replace(/^https:\/\//, '').replace(/^([^/]+)\/$/, '$1');

function showUrl() {
  if (editing) return;
  addr.value = document.activeElement === addr ? decode(state.url) : pretty(state.url);
}

function setLoading(on) {
  document.body.classList.toggle('loading', on);
  reloadBtn.title = on ? T.stop : T.reload;
  if (on) {
    progress.style.transition = 'none';
    progress.style.width = '0';
    progress.style.opacity = '1';
    void progress.offsetWidth;
    progress.style.transition = 'width 8s cubic-bezier(.1,.7,.3,1)';
    progress.style.width = '85%';
  } else {
    progress.style.transition = 'width .2s, opacity .3s .2s';
    progress.style.width = '100%';
    progress.style.opacity = '0';
  }
}

// ---- 标签页 ----
const tablist = document.getElementById('tablist');
const newTabBtn = document.getElementById('newtab');
newTabBtn.title = T.newTab;
newTabBtn.addEventListener('click', () => browser.tab('new'));

const GLOBE = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const SPEAKER = '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 010 6M18.2 6.5a7.8 7.8 0 010 11"/></svg>';
const FOLDER = '<svg viewBox="0 0 24 24"><path d="M3.5 6.5a1 1 0 011-1h5l2 2.2h8a1 1 0 011 1v9.8a1 1 0 01-1 1h-15a1 1 0 01-1-1z"/></svg>';
const MUTED = '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';
const tabEls = new Map(); // 标签编号 -> 那个标签的元素

function makeTab(id) {
  const el = document.createElement('div');
  el.className = 'tab';
  el.dataset.id = id;
  const icon = document.createElement('span');
  icon.className = 'icon';
  const title = document.createElement('span');
  title.className = 'title';
  const snd = document.createElement('button'); // 喇叭: 点了静音、再点取消
  snd.className = 'snd';
  const x = document.createElement('button');
  x.className = 'x';
  x.title = T.closeTab;
  x.innerHTML = CROSS;
  el.append(icon, title, snd, x);
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    browser.tab('select', id);
    dragStart(el, e);
  });
  el.addEventListener('auxclick', (e) => { if (e.button === 1) browser.tab('close', id); }); // 中键关掉
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    browser.tab('menu', id);
  });
  snd.addEventListener('pointerdown', (e) => e.stopPropagation());
  snd.addEventListener('click', (e) => { e.stopPropagation(); browser.tab('mute', id); });
  x.addEventListener('pointerdown', (e) => e.stopPropagation());
  x.addEventListener('click', (e) => { e.stopPropagation(); browser.tab('close', id); });
  return el;
}

function setIcon(el, t) {
  const icon = el.querySelector('.icon');
  const want = t.loading ? 'spin' : t.icon || '';
  if (icon.dataset.v === want) return;
  icon.dataset.v = want;
  icon.textContent = '';
  if (t.loading) {
    const s = document.createElement('span');
    s.className = 'spin';
    icon.append(s);
  } else if (t.icon) {
    const img = new Image();
    img.onerror = () => { icon.innerHTML = GLOBE; };
    img.src = t.icon;
    icon.append(img);
  } else {
    icon.innerHTML = GLOBE;
  }
}

function renderTabs(s) {
  const seen = new Set();
  const ids = s.tabs.map((t) => t.id);
  s.tabs.forEach((t, i) => {
    let el = tabEls.get(t.id);
    if (!el) {
      el = makeTab(t.id);
      tabEls.set(t.id, el);
    }
    seen.add(t.id);
    const left = t.pair && ids[i + 1] === t.pair;
    el.classList.toggle('active', t.id === s.active);
    el.classList.toggle('lit', t.id === s.active || (t.pair != null && t.pair === s.active));
    el.classList.toggle('split', !!t.pair);
    el.classList.toggle('pinned', !!t.pinned);
    el.classList.toggle('asleep', !!t.asleep); // 省内存睡着了: 图标和名字淡一点
    el.classList.toggle('split-l', !!left);
    el.classList.toggle('split-r', !!t.pair && !left);
    el.dataset.pair = t.pair || '';
    el.querySelector('.title').textContent = t.title;
    el.title = t.title;
    setIcon(el, t);
    if (el.dataset.sound !== (t.sound || '')) {
      el.dataset.sound = t.sound || '';
      el.classList.toggle('sound', !!t.sound);
      const snd = el.querySelector('.snd');
      snd.innerHTML = t.sound === 'muted' ? MUTED : t.sound ? SPEAKER : '';
      snd.title = t.sound === 'muted' ? T.unmuteTab : T.muteTab;
    }
    // 正在拖的时候先不按主程序的顺序排, 松手以后再说
    if (!drag?.moved && tablist.children[i] !== el) tablist.insertBefore(el, tablist.children[i] || null);
  });
  for (const [id, el] of tabEls) {
    if (!seen.has(id)) {
      el.remove();
      tabEls.delete(id);
    }
  }
  layoutTabs();
}

// 标签一样宽, 最宽 220; 挤窄了换个样子 (见 toolbar.css 的 .narrow 和 .tiny); 固定的标签只有图标那么宽
const strip = document.querySelector('.strip');
const PINNED_W = 40;
function layoutTabs() {
  const cs = getComputedStyle(strip);
  const pinned = [...tabEls.values()].filter((el) => el.classList.contains('pinned'));
  const room = strip.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    - newTabBtn.offsetWidth - 8 - pinned.length * PINNED_W;
  const w = Math.max(28, Math.min(220, Math.floor(room / Math.max(1, tabEls.size - pinned.length))));
  for (const el of tabEls.values()) {
    if (el.classList.contains('pinned')) {
      el.style.width = PINNED_W + 'px';
      el.classList.remove('narrow', 'tiny');
      continue;
    }
    el.style.width = w + 'px';
    el.classList.toggle('narrow', w < 90);
    el.classList.toggle('tiny', w < 64);
  }
}
window.addEventListener('resize', layoutTabs);

// ---- 拖动标签换位置 ----
// 分屏的两个标签算一组, 一起拖
function groupOf(el) {
  const other = el.dataset.pair && tabEls.get(Number(el.dataset.pair));
  if (!other) return [el];
  return el.classList.contains('split-l') ? [el, other] : [other, el];
}
const leftOf = (g) => g[0].offsetLeft;
const widthOf = (g) => g.reduce((n, e) => n + e.offsetWidth, 0);

let drag = null;

function dragStart(el, e) {
  drag = { el, x0: e.clientX, moved: false };
  // 鼠标交给整排标签 (不交给这个标签自己: 它拖着拖着会在页面里挪位置, 一挪就跟丢了)
  tablist.setPointerCapture(e.pointerId);
}

// 别的标签被挤开时滑过去, 不是一下跳过去
function slide(els, change) {
  const before = els.map((e) => e.offsetLeft);
  change();
  els.forEach((e, k) => {
    e.style.transition = 'none';
    e.style.transform = `translateX(${before[k] - e.offsetLeft}px)`;
    void e.offsetWidth;
    e.style.transition = 'transform .15s ease-out';
    e.style.transform = '';
  });
}

function dragMove(e) {
  const dx = e.clientX - drag.x0;
  if (!drag.moved) {
    if (Math.abs(dx) < 5) return;
    drag.moved = true;
    drag.group = groupOf(drag.el);
    drag.left0 = leftOf(drag.group);
    document.body.classList.add('tab-drag');
    for (const g of drag.group) {
      g.style.transition = 'none';
      g.classList.add('dragging');
    }
  }
  const g = drag.group;
  const w = widthOf(g);
  const pos = Math.max(0, Math.min(tablist.clientWidth - w, drag.left0 + dx));
  // 盖过旁边那个 (或那一组) 的一半就跟它换位置
  for (;;) {
    const next = g[g.length - 1].nextElementSibling;
    const prev = g[0].previousElementSibling;
    const ng = next && groupOf(next);
    const pg = prev && groupOf(prev);
    if (ng && pos + w > leftOf(ng) + widthOf(ng) / 2) {
      slide(ng, () => ng[ng.length - 1].after(...g));
    } else if (pg && pos < leftOf(pg) + widthOf(pg) / 2) {
      slide(pg, () => pg[0].before(...g));
    } else {
      break;
    }
  }
  for (const el of g) el.style.transform = `translateX(${pos - leftOf(g)}px)`;
}

function dragEnd() {
  const d = drag;
  drag = null;
  if (!d.moved) return;
  document.body.classList.remove('tab-drag');
  for (const el of d.group) {
    el.style.transition = 'transform .15s ease-out';
    el.style.transform = '';
    el.classList.remove('dragging');
  }
  browser.tab('order', [...tablist.children].map((el) => Number(el.dataset.id)));
}

tablist.addEventListener('pointermove', (e) => { if (drag) dragMove(e); });
tablist.addEventListener('pointerup', () => { if (drag) dragEnd(); });
tablist.addEventListener('pointercancel', () => { if (drag) dragEnd(); });
tablist.addEventListener('lostpointercapture', () => { if (drag) dragEnd(); }); // 松手没收到时也结束

// ---- 分屏: 两边网页的边框、中间能拖的缝 ----
const frameL = document.getElementById('frame-l');
const frameR = document.getElementById('frame-r');
const divider = document.getElementById('divider');
const place = (el, r) => Object.assign(el.style, {
  left: r.x + 'px', top: r.y + 'px', width: r.width + 'px', height: r.height + 'px',
});

function renderSplit(sp) {
  document.body.classList.toggle('split', !!sp);
  if (!sp) return;
  place(frameL, sp.l);
  place(frameR, sp.r);
  const x = sp.l.x + sp.l.width;
  place(divider, { x, y: sp.l.y, width: sp.r.x - x, height: sp.l.height });
  frameL.classList.toggle('focus', sp.focus === 'l');
  frameR.classList.toggle('focus', sp.focus === 'r');
}

let resizing = false;
divider.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  resizing = true;
  divider.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
});
divider.addEventListener('pointermove', (e) => {
  if (!resizing) return;
  const gap = divider.offsetWidth;
  browser.tab('ratio', (e.clientX - gap / 2) / (window.innerWidth - gap));
});
const stopResize = () => {
  resizing = false;
  document.body.classList.remove('resizing');
};
divider.addEventListener('pointerup', stopResize);
divider.addEventListener('pointercancel', stopResize);

browser.onState((s) => {
  if (s.active !== state.active) {
    editing = false; // 换了标签, 地址栏里没打完的字不要了
    if (document.activeElement === addr) addr.blur();
  }
  if (s.loading !== state.loading) setLoading(s.loading);
  state = s;
  renderTabs(s);
  renderSplit(s.split);
  backBtn.disabled = !s.back;
  fwdBtn.disabled = !s.fwd;
  zoomBtn.hidden = !s.zoom || s.zoom === 100;
  zoomBtn.textContent = `${s.zoom}%`;
  starBtn.hidden = !s.starable;
  siteBtn.hidden = !s.starable;
  insecureTag.hidden = !s.insecure;
  onionBtn.hidden = !s.onion;
  onionBtn.title = s.onion === 'here' ? T.onionHere : T.onionTor;
  trBtn.hidden = !s.tr;
  trBtn.classList.toggle('on', !!s.tr?.on);
  addr.style.paddingLeft = s.starable ? `${siteBtn.offsetWidth + 10}px` : '';
  starBtn.classList.toggle('on', !!s.starred);
  starBtn.title = s.starred ? T.editBookmark : T.bookmarkPage.replace('…', '');
  addr.style.paddingRight = `${addrEnd.offsetWidth + 12}px`;
  renderBookmarks(s.bm);
  showUrl();
});

// ---- 地址栏右边的「.onion 版」: 网站说它有 .onion 地址时出来 ----
const onionBtn = document.getElementById('onion');
onionBtn.querySelector('span').textContent = T.onion;
onionBtn.addEventListener('click', () => browser.cmd('onion'));

// ---- 地址栏右边的「翻译此页」 ----
const trBtn = document.getElementById('tr');
trBtn.title = T.translatePage;
trBtn.addEventListener('click', () => browser.ui('tr', rectOf(trBtn)));

// ---- 地址栏左边的「网站设置」: 拦不拦广告、记过的权限 ----
const siteBtn = document.getElementById('site');
siteBtn.title = T.siteSettings;
const insecureTag = document.getElementById('insecure');
insecureTag.textContent = T.notSecure;
siteBtn.addEventListener('click', () => browser.ui('site', rectOf(siteBtn)));
const fireBtn = document.getElementById('fire');
fireBtn.title = T.fire;
fireBtn.hidden = isPrivate; // 无痕窗口关了自己就清空, 不用这个
fireBtn.addEventListener('click', () => browser.cmd('fire'));
const menuBtn = document.getElementById('menu');
menuBtn.title = T.appMenu;
menuBtn.addEventListener('click', () => browser.ui('menu', rectOf(menuBtn)));
const privateMark = document.getElementById('private-mark');
privateMark.hidden = !isPrivate;
privateMark.title = isTor ? T.torWin : T.privateWin;
if (isTor) privateMark.querySelector('svg').innerHTML = '<path d="M12 3.5c-.5 1.5-2 2.5-2 2.5s3 .5 4-2.5"/><path d="M12 6c-4 1.5-6.5 5-6.5 8.5 0 3.2 3 5.5 6.5 5.5s6.5-2.3 6.5-5.5C18.5 11 16 7.5 12 6z"/><path d="M12 9c-2.4 1.6-4 4-4 6 0 2 2 3.5 4 3.5s4-1.5 4-3.5c0-2-1.6-4.4-4-6z"/><path d="M12 12c-1 1-2 2-2 3.3 0 1 1 1.7 2 1.7s2-.7 2-1.7C14 14 13 13 12 12z"/>';
// 告诉主程序地址栏在哪 (权限询问的小框弹在它下面)
const tellAddr = () => browser.ui('addr', rectOf(addr));
window.addEventListener('resize', tellAddr);

// ---- 地址栏右边的星星: 点了加书签 (加过的点了能改名字、删掉) ----
const starBtn = document.getElementById('star');
const addrEnd = document.querySelector('.addrbox .end');
const rectOf = (el) => {
  const r = el.getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
};
starBtn.addEventListener('click', () => browser.bm('star', null, rectOf(starBtn)));
tellAddr();
browser.onClickStar(() => {
  if (!starBtn.hidden) starBtn.click();
});

// ---- 书签栏: 点了打开, 中键或 Cmd 点开在新标签页, 右键有菜单, 能拖着换位置; 放不下的收进最右边的 » ----
const bmbar = document.getElementById('bmbar');
const bmlist = document.getElementById('bmlist');
const bmmore = document.getElementById('bmmore');
let bmJson = '';
let bmDrag = null;

function renderBookmarks(list) {
  const json = JSON.stringify(list);
  if (json === bmJson || bmDrag) return;
  bmJson = json;
  bmbar.hidden = !list;
  document.body.classList.toggle('has-bm', !!list);
  bmlist.textContent = '';
  for (const b of list || []) {
    const el = document.createElement('button');
    el.className = 'bm';
    el.dataset.id = b.id;
    if (b.folder) el.dataset.folder = '1';
    el.title = b.title;
    const icon = document.createElement('span');
    icon.className = 'icon';
    el.append(icon);
    if (b.folder) icon.innerHTML = FOLDER;
    else setIcon(el, { icon: b.icon });
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = b.title;
    el.append(title);
    el.addEventListener('pointerdown', (e) => bmDown(e, el));
    el.addEventListener('auxclick', (e) => {
      if (e.button === 1 && !b.folder) browser.bm('open', b.id, 'tab');
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      browser.bm('menu', b.id, rectOf(el));
    });
    bmlist.append(el);
  }
  fitBookmarks();
}

// 放不下的藏起来, 点 » 列出来
function fitBookmarks() {
  const items = [...bmlist.children];
  items.forEach((el) => el.classList.remove('cut'));
  bmmore.hidden = true;
  if (!items.length) return;
  const room = () => bmlist.getBoundingClientRect().right;
  if (items[items.length - 1].getBoundingClientRect().right <= room()) return;
  bmmore.hidden = false;
  for (const el of items) if (el.getBoundingClientRect().right > room()) el.classList.add('cut');
}
window.addEventListener('resize', fitBookmarks);
bmmore.addEventListener('click', () => {
  const ids = [...bmlist.querySelectorAll('.bm.cut')].map((el) => Number(el.dataset.id));
  browser.bm('more', ids, rectOf(bmmore));
});

function bmDown(e, el) {
  if (e.button !== 0) return;
  bmDrag = { el, x: e.clientX, moved: false, from: [...bmlist.children].indexOf(el) };
  bmlist.setPointerCapture(e.pointerId);
}
bmlist.addEventListener('pointermove', (e) => {
  const d = bmDrag;
  if (!d) return;
  if (!d.moved && Math.abs(e.clientX - d.x) < 5) return;
  d.moved = true;
  d.el.classList.add('dragging');
  // 拖过了旁边那个的一半就换位置
  for (const other of bmlist.children) {
    if (other === d.el || other.classList.contains('cut')) continue;
    const r = other.getBoundingClientRect();
    const mid = r.left + r.width / 2;
    const before = [...bmlist.children].indexOf(other) < [...bmlist.children].indexOf(d.el);
    if (before && e.clientX < mid) { bmlist.insertBefore(d.el, other); break; }
    if (!before && e.clientX > mid) { bmlist.insertBefore(d.el, other.nextSibling); break; }
  }
});
function bmUp(e) {
  const d = bmDrag;
  if (!d) return;
  bmDrag = null;
  d.el.classList.remove('dragging');
  const id = Number(d.el.dataset.id);
  if (d.moved) {
    const to = [...bmlist.children].indexOf(d.el);
    if (to !== d.from) browser.bm('move', id, to);
    else bmJson = '';
    fitBookmarks();
  } else if (e.type === 'pointerup') {
    if (d.el.dataset.folder) browser.bm('folder', id, rectOf(d.el)); // 文件夹: 下面列出里面的
    else browser.bm('open', id, e.metaKey || e.ctrlKey ? 'tab' : 'here');
  }
}
bmlist.addEventListener('pointerup', bmUp);
bmlist.addEventListener('pointercancel', bmUp);

// ---- 放大缩小过的网页: 地址栏右边显示比例, 点一下回到 100% ----
const zoomBtn = document.getElementById('zoom');
zoomBtn.title = T.actualSize;
zoomBtn.addEventListener('click', () => browser.cmd('actualSize'));

// ---- 下载按钮 ----
const dlBtn = document.getElementById('dl');
const ring = dlBtn.querySelector('.ring circle');
dlBtn.title = T.downloads;
let dlCount = 0;
browser.onDownloads((d) => {
  dlBtn.hidden = !d.count;
  dlBtn.classList.toggle('going', d.active > 0);
  dlBtn.classList.toggle('unknown', d.active > 0 && d.progress < 0);
  ring.style.strokeDashoffset = d.progress >= 0 ? String(100.5 * (1 - d.progress)) : '';
  if (d.count > dlCount) {
    dlBtn.classList.remove('pop');
    void dlBtn.offsetWidth;
    dlBtn.classList.add('pop'); // 新下载跳一下, 让人看见
  }
  dlCount = d.count;
});
dlBtn.addEventListener('click', () => browser.downloads(dlBtn.getBoundingClientRect().right));

browser.onFocusBar(() => {
  addr.focus();
  addr.select();
});

browser.onFullscreen((f) => {
  document.body.classList.toggle('full', f);
  layoutTabs();
});

backBtn.addEventListener('click', () => browser.cmd('back'));
fwdBtn.addEventListener('click', () => browser.cmd('fwd'));
reloadBtn.addEventListener('click', () => browser.cmd(state.loading ? 'stop' : 'reload'));
homeBtn.addEventListener('click', () => browser.cmd('home'));
// 温故 (无痕窗口没有)
const wenguBtn = document.getElementById('wengu');
wenguBtn.title = T.wengu;
wenguBtn.hidden = isPrivate;
wenguBtn.addEventListener('click', () => browser.cmd('wengu'));

addr.addEventListener('focus', () => {
  justFocused = true;
  if (!editing) addr.value = decode(state.url);
  addr.select();
});
addr.addEventListener('mouseup', (e) => {
  if (justFocused) e.preventDefault(); // 点一下就全选, 不被松开鼠标取消
  justFocused = false;
});
addr.addEventListener('blur', () => {
  justFocused = false;
  editing = false;
  showUrl();
  // 晚一点再收起提示: 点提示里的一行时, 地址栏先失去焦点, 别把那一行收掉了
  setTimeout(() => {
    if (document.activeElement !== addr) hideSuggest();
  }, 200);
});

// ---- 打字时下面列出提示 (打过的网址、书签、DuckDuckGo 的搜索建议); 上下键选, 回车打开 ----
let fills = []; // 每一行选中时地址栏里换成的字, 第一行是自己打的
let sel = 0;
function hideSuggest() {
  browser.suggest('');
  fills = [];
}
browser.onSuggest((f) => {
  fills = f;
  sel = 0;
});
const boxOfAddr = () => rectOf(addr);
addr.addEventListener('input', () => {
  editing = true;
  browser.suggest(addr.value, boxOfAddr());
});
addr.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return; // 中文输入法还在选字
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && fills.length > 1) {
    e.preventDefault();
    sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + fills.length) % fills.length;
    addr.value = fills[sel];
    browser.suggestSel(sel);
  } else if (e.key === 'Enter') {
    const text = addr.value.trim();
    if (!text) return;
    editing = false;
    hideSuggest();
    browser.go(text);
    addr.blur();
  } else if (e.key === 'Escape') {
    if (fills.length) {
      addr.value = fills[0];
      hideSuggest();
      return;
    }
    editing = false;
    addr.value = decode(state.url);
    addr.select();
  }
});
