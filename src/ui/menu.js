// ☰ 菜单 (自己画的): 主程序发来菜单项, 点了哪项发回第几项; 缩放一行点 − + 菜单不关
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;

const SVG = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const MINUS = SVG('<path d="M5 12h14"/>');
const PLUS = SVG('<path d="M5 12h14M12 5v14"/>');
const FULL = SVG('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>');
const CHECK = SVG('<path d="M5 12.5l4.5 4.5L19 7"/>');
const ARROW = SVG('<path d="M14.5 6l-6 6 6 6"/>'); // 子菜单往左边弹, 箭头朝左

let data = null; // { items, gap, zoom }
let levels = []; // 开着的每一层: { box, items, path, rows, sel }
let timer = null;
let zoomEls = null;

const send = (action, arg) => panel.send(action, arg);
const usable = (it) => it && !it.sep && !it.zoom && it.enabled !== false;

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

function zoomRow(it) {
  const row = el('div', 'zoom-row');
  const label = el('span', 'label');
  label.textContent = it.label;
  const btn = (svg, title, fn) => {
    const b = el('button', '', svg);
    b.title = title;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      fn();
    });
    return b;
  };
  const out = btn(MINUS, T.zoomOut, () => send('zoom', -1));
  out.dataset.z = '-1';
  const pct = el('span', 'pct');
  const inn = btn(PLUS, T.zoomIn, () => send('zoom', 1));
  inn.dataset.z = '1';
  const full = btn(FULL, T.menu.fullScreen, () => send('full'));
  full.dataset.z = 'full';
  row.append(label, out, pct, inn, el('span', 'bar'), full);
  row.addEventListener('mouseenter', () => {
    clearTimeout(timer);
    highlight(0, -1);
    timer = setTimeout(() => closeFrom(1), 200);
  });
  zoomEls = { out, pct, inn };
  showZoom();
  return row;
}
function showZoom() {
  if (!zoomEls || !data?.zoom) return;
  zoomEls.pct.textContent = `${data.zoom.pct}%`;
  zoomEls.out.disabled = !data.zoom.can;
  zoomEls.inn.disabled = !data.zoom.can;
}

function buildLevel(items, path) {
  const depth = path.length;
  const box = el('div', 'menu');
  const rows = [];
  const lead = items.some((it) => it.check !== undefined || it.icon); // 有勾或者图标的一层, 左边留一格
  items.forEach((it, i) => {
    if (it.sep) {
      rows.push(null);
      box.append(el('div', 'sep'));
      return;
    }
    if (it.zoom) {
      rows.push(null);
      box.append(zoomRow(it));
      return;
    }
    const row = el('div', 'row' + (it.enabled === false ? ' off' : ''));
    if (lead) {
      if (it.icon) {
        const img = document.createElement('img');
        img.src = it.icon;
        row.append(img);
      } else row.append(el('span', 'check', it.check ? CHECK : ''));
    }
    const label = el('span', 'label');
    label.textContent = it.label;
    row.append(label);
    if (it.accel) {
      const a = el('span', 'accel');
      a.textContent = it.accel;
      row.append(a);
    }
    if (it.sub) row.append(el('span', 'arrow', ARROW));
    row.addEventListener('mouseenter', () => {
      clearTimeout(timer);
      highlight(depth, i);
      if (it.sub && it.enabled !== false) {
        if (levels[depth + 1]?.from !== i) timer = setTimeout(() => openSub(depth, i), 150);
      } else timer = setTimeout(() => closeFrom(depth + 1), 200);
    });
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      activate(depth, i, e);
    });
    rows.push(row);
    box.append(row);
  });
  box.addEventListener('click', (e) => e.stopPropagation());
  return { box, items, path, rows, sel: -1 };
}

function render() {
  for (const l of levels) l.box.remove();
  levels = [];
  zoomEls = null;
  const top = buildLevel(data.items, []);
  top.box.style.top = '0px';
  top.box.style.right = `${data.gap}px`;
  top.box.style.maxHeight = `${Math.max(60, innerHeight - 6)}px`;
  document.body.append(top.box);
  levels.push(top);
}

// 子菜单: 往左边弹, 跟那一行对齐; 左边放不下就往右
function openSub(depth, i) {
  clearTimeout(timer);
  const parent = levels[depth];
  const it = parent?.items[i];
  if (!it?.sub || it.enabled === false) return;
  closeFrom(depth + 1);
  const l = buildLevel(it.sub, [...parent.path, i]);
  l.from = i;
  l.box.style.visibility = 'hidden';
  l.box.style.maxHeight = `${Math.max(60, innerHeight - 6)}px`;
  document.body.append(l.box);
  const pr = parent.box.getBoundingClientRect();
  const rr = parent.rows[i].getBoundingClientRect();
  const w = l.box.offsetWidth;
  const h = l.box.offsetHeight;
  let left = pr.left - w + 4;
  if (left < 4) left = Math.min(pr.right - 4, innerWidth - w - 4);
  const top = Math.max(0, Math.min(rr.top - 6, innerHeight - 6 - h));
  l.box.style.left = `${Math.max(4, left)}px`;
  l.box.style.top = `${top}px`;
  l.box.style.visibility = '';
  levels.push(l);
  return l;
}
function closeFrom(depth) {
  while (levels.length > Math.max(1, depth)) levels.pop().box.remove();
}

function highlight(depth, i) {
  const l = levels[depth];
  if (!l) return;
  if (l.rows[l.sel]) l.rows[l.sel].classList.remove('on');
  l.sel = i;
  if (l.rows[i]) {
    l.rows[i].classList.add('on');
    l.rows[i].scrollIntoView({ block: 'nearest' });
  }
}

function activate(depth, i, e) {
  const l = levels[depth];
  const it = l?.items[i];
  if (!usable(it)) return;
  if (it.sub) {
    const sub = openSub(depth, i);
    if (sub && !e) moveSel(sub.items.length ? 1 : 0, sub);
    return;
  }
  send('pick', { path: [...l.path, i], mods: e ? { metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey } : {} });
}

// 上下键: 跳过分隔线、缩放那一行、用不了的
function moveSel(dir, l = levels[levels.length - 1]) {
  const n = l.items.length;
  let i = l.sel;
  for (let k = 0; k < n; k++) {
    i = i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n;
    if (usable(l.items[i])) {
      highlight(levels.indexOf(l), i);
      return;
    }
  }
}

document.addEventListener('keydown', (e) => {
  if (!levels.length) return;
  const depth = levels.length - 1;
  const l = levels[depth];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') moveSel(e.key === 'ArrowDown' ? 1 : -1);
  else if (e.key === 'Enter' || e.key === ' ') activate(depth, l.sel, null);
  else if (e.key === 'ArrowLeft') {
    if (l.items[l.sel]?.sub) activate(depth, l.sel, null);
  } else if (e.key === 'ArrowRight') {
    if (depth > 0) closeFrom(depth);
  } else if (e.key === 'Escape') {
    if (depth > 0) closeFrom(depth);
    else send('close');
  } else return;
  e.preventDefault();
});

document.getElementById('back').addEventListener('click', () => send('close'));
addEventListener('resize', () => {
  if (data) render();
});

panel.on((d) => {
  if (d.items) {
    data = d;
    render();
  } else if (d.zoom && data) {
    data.zoom = d.zoom;
    showZoom();
  }
});
