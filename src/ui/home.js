// 首页的搜索框: 跟地址栏一样, 像网址就打开, 不像就搜索。
const T = strings(navigator.language);
document.documentElement.lang = navigator.language;
document.title = T.newTab;

const q = document.getElementById('q');
q.placeholder = T.search;
document.getElementById('f').addEventListener('submit', (e) => {
  e.preventDefault();
  const url = toUrl(q.value);
  if (url) location.href = url;
});

// 打字时下面列出 DuckDuckGo 的搜索建议 (跟地址栏一样, 不列打开过的网页和书签); 上下键选, 回车打开。
// 提示那一栏是主程序画的 (跟地址栏同一个), 这里只告诉它打了什么、框在哪。
const Z = window.zhixin;
let fills = []; // 每一行选中时框里换成的字, 第一行是自己打的
let sel = 0;
const hideSuggest = () => {
  fills = [];
  Z.ask('suggestHide');
};
if (Z) {
  Z.on((d) => {
    if (d && Array.isArray(d.suggest)) {
      fills = d.suggest;
      sel = 0;
    }
  });
  q.addEventListener('input', () => {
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
