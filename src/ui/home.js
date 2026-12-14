// 新标签页: 小乌龟、搜索框 (搜索 / 问 Duck.ai)、常用网站、最近拦了多少广告和跟踪器。
// 搜索框跟地址栏一样, 像网址就打开, 不像就搜索; 切到 Duck.ai 就打开 Duck.ai, 打的字自动发出去。
const T = strings(navigator.language);
document.documentElement.lang = navigator.language;
document.title = T.newTab;
const Z = window.zhixin;
const $ = (id) => document.getElementById(id);

const q = $('q');
let mode = 'search';
let engine = 'ddg'; // 设置里选的搜索引擎 (主程序告诉的)
$('mode-search').textContent = T.modeSearch;
const setMode = (m) => {
  mode = m;
  for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('on', b.dataset.mode === m);
  q.placeholder = m === 'ai' ? T.askAi.replace('%s', aiOf().who) : T.search;
  if (m === 'ai') hideSuggest();
  q.focus();
};
for (const b of document.querySelectorAll('#mode button')) b.addEventListener('click', () => setMode(b.dataset.mode));
// 「搜索 / 问 AI」跟着设置里的搜索引擎, 每家用自己的 AI (见 tourl.js 的 ENGINES; 用户 2026-12-14 要的)
function aiOf() {
  return toUrl.engineOf(engine).ai || null;
}
const setEngine = (e) => {
  engine = e || 'ddg';
  const ai = aiOf();
  $('mode').hidden = !ai;
  if (ai) {
    $('mode-ai').textContent = ai.label ? T[ai.label] : ai.name;
    if (mode === 'ai') q.placeholder = T.askAi.replace('%s', ai.who);
  } else if (mode === 'ai') {
    mode = 'search';
    for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('on', b.dataset.mode === 'search');
    q.placeholder = T.search;
  }
};
q.placeholder = T.search;
$('f').addEventListener('submit', (e) => {
  e.preventDefault();
  const ai = mode === 'ai' && aiOf();
  if (ai && ai.url) { // Ask Brave、谷歌 AI 模式、Copilot、Scout: 带上问题打开, 它自己开始答
    const text = q.value.trim();
    if (text) location.href = ai.url + encodeURIComponent(text);
    return;
  }
  if (ai) {
    // 交给主程序: 打开 Duck.ai, 问题像 DuckDuckGo 浏览器那样直接交给它, 自动发出去
    Z.ask('duckAi', q.value.trim());
    return;
  }
  const url = toUrl(q.value, engine);
  if (url) location.href = url;
});

// 打字时下面列出搜索引擎给的搜索建议 (跟地址栏一样, 不列打开过的网页和书签); 上下键选, 回车打开。
// 提示那一栏是主程序画的 (跟地址栏同一个), 这里只告诉它打了什么、框在哪。
let fills = []; // 每一行选中时框里换成的字, 第一行是自己打的
let sel = 0;
function hideSuggest() {
  fills = [];
  Z?.ask('suggestHide');
}
if (Z) {
  Z.on((d) => {
    if (d && Array.isArray(d.suggest)) {
      fills = d.suggest;
      sel = 0;
    }
  });
  q.addEventListener('input', () => {
    if (mode === 'ai') return; // 问 Duck.ai 时不列搜索建议
    const r = q.getBoundingClientRect();
    Z.ask('suggest', { text: q.value, box: { left: r.left, bottom: r.bottom, width: r.width } });
  });
  q.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 中文输入法还在选字
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && fills.length > 1) {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + fills.length) % fills.length;
      q.value = fills[sel];
      Z.ask('suggestSel', sel);
    } else if (e.key === 'Escape' && fills.length) {
      e.preventDefault(); // 搜索框按 Esc 本来会清空, 有提示时只收起提示
      q.value = fills[0];
      hideSuggest();
    }
  });
  // 晚一点再收: 点提示里的一行时这里先失去焦点, 别把那一行收掉了
  q.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.activeElement !== q || !document.hasFocus()) hideSuggest();
    }, 200);
  });
}

// 分屏时空的那一边: 主程序把已经开着的标签告诉这里 (showTabs), 点一个就把它放进来并排
const pick = document.getElementById('pick');
const pickList = document.getElementById('pick-list');
document.getElementById('pick-title').textContent = T.openTabs;
const GLOBE = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>';

window.showTabs = (tabs) => {
  pick.hidden = !tabs.length;
  document.body.classList.toggle('picking', tabs.length > 0);
  pickList.textContent = '';
  for (const t of tabs) {
    const b = document.createElement('button');
    b.type = 'button';
    const icon = document.createElement('span');
    icon.className = 'icon';
    if (t.icon) {
      const img = new Image();
      img.onerror = () => { icon.innerHTML = GLOBE; };
      img.src = t.icon;
      icon.append(img);
    } else {
      icon.innerHTML = GLOBE;
    }
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = t.title;
    b.append(icon, title);
    b.addEventListener('click', () => { location.hash = 'pick-' + t.id; }); // 主程序看见这个就换过来
    pickList.append(b);
  }
};

// ---- 常用网站 ----
const favsEl = $('favs');
let favs = [];
let max = 24;
const PLUS = '<svg class="plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
const COLORS = ['#1a73e8', '#188038', '#c5221f', '#e37400', '#9334e6', '#007b83', '#b06000', '#3b5998'];
const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const letterTile = (f) => {
  const span = document.createElement('span');
  span.className = 'letter';
  const h = hostOf(f.url);
  span.textContent = (f.title || h || '?').trim().charAt(0).toUpperCase();
  let n = 0;
  for (const c of h) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  span.style.background = COLORS[n % COLORS.length];
  return span;
};

let dragId = null;
function drawFavs() {
  favsEl.textContent = '';
  favs.forEach((f, i) => {
    const a = document.createElement('a');
    a.className = 'fav';
    a.href = f.url;
    a.title = f.title;
    a.dataset.id = f.id;
    const tile = document.createElement('span');
    tile.className = 'tile';
    if (f.icon) {
      const img = new Image();
      img.alt = '';
      img.onerror = () => img.replaceWith(letterTile(f));
      img.src = f.icon;
      tile.append(img);
    } else {
      tile.append(letterTile(f));
    }
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = f.title;
    a.append(tile, label);
    a.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      Z?.ask('favMenu', f.id);
    });
    // 拖着换位置
    a.addEventListener('dragstart', (e) => {
      dragId = f.id;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/uri-list', f.url);
      requestAnimationFrame(() => a.classList.add('dragging'));
    });
    a.addEventListener('dragend', () => {
      dragId = null;
      a.classList.remove('dragging');
    });
    a.addEventListener('dragover', (e) => {
      if (dragId == null || dragId === f.id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
    a.addEventListener('drop', (e) => {
      if (dragId == null || dragId === f.id) return;
      e.preventDefault();
      const from = favs.findIndex((x) => x.id === dragId);
      const r = a.getBoundingClientRect();
      let to = i + (e.clientX > r.left + r.width / 2 ? 1 : 0);
      if (from < to) to -= 1;
      const id = dragId;
      const [moved] = favs.splice(from, 1); // 先在这里挪好, 不等主程序
      favs.splice(to, 0, moved);
      drawFavs();
      Z?.ask('favMove', { id, to });
    });
    favsEl.append(a);
  });
  if (favs.length < max) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fav add';
    b.innerHTML = `<span class="tile">${PLUS}</span>`;
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = T.addSite;
    b.append(label);
    b.addEventListener('click', () => openDlg(null));
    favsEl.append(b);
  }
}

// 添加、修改网站的小框
const dlg = $('dlg');
const dName = $('dlg-name');
const dUrl = $('dlg-url');
const dOk = $('dlg-ok');
let editing = null;
dName.placeholder = T.siteName;
dUrl.placeholder = T.siteUrl;
$('dlg-cancel').textContent = T.cancel;
dOk.textContent = T.done;
const okState = () => {
  dOk.disabled = !dUrl.value.trim();
  dUrl.classList.remove('bad');
};
dUrl.addEventListener('input', okState);
function openDlg(id) {
  const f = favs.find((x) => x.id === id);
  editing = f ? f.id : null;
  $('dlg-title').textContent = f ? T.editSiteTitle : T.addSiteTitle;
  dName.value = f ? f.title : '';
  dUrl.value = f ? f.url : '';
  okState();
  hideSuggest();
  dlg.showModal();
  dName.focus();
}
$('dlg-cancel').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // 点小框外面就关
$('dlg-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const data = { id: editing, title: dName.value, url: dUrl.value };
  const ok = await Z?.ask(editing == null ? 'favAdd' : 'favEdit', data).catch(() => false);
  if (ok) dlg.close();
  else {
    dUrl.classList.add('bad');
    dUrl.focus();
  }
});

$('wengu').textContent = T.wengu; // 温故 (无痕窗口没有)

// 最近 7 天拦了多少 (无痕窗口不显示)
const blockedEl = $('blocked');
function showBlocked(n) {
  blockedEl.hidden = !(n > 0);
  if (n > 0) blockedEl.textContent = n === 1 ? T.blockedWeek1 : T.blockedWeek.replace('%s', n.toLocaleString(navigator.language));
}

if (Z) {
  Z.on((d) => {
    if (d && Array.isArray(d.favs)) {
      favs = d.favs;
      if (dragId == null) drawFavs();
    }
    if (d && d.editFav != null) openDlg(Number(d.editFav));
    if (d && d.engine) setEngine(d.engine);
  });
  Z.ask('home').then((info) => {
    if (!info) return;
    setEngine(info.engine);
    favs = info.favs || [];
    max = info.max || max;
    drawFavs();
    showBlocked(info.blocked);
    $('wengu').hidden = !info.wengu;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) Z.ask('blocked').then(showBlocked);
  });
  $('wengu').addEventListener('click', () => Z.ask('wengu'));
}
