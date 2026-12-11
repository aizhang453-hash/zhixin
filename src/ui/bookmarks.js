// 书签管理: 一层一层看文件夹; 能搜 (搜全部)、新建文件夹、改名字和网址、删掉;
// 拖着换顺序, 拖到文件夹上放进去, 拖到上面的「书签栏 › …」放回外面那层。
const T = strings(navigator.language, zhixin.platform);
document.documentElement.lang = navigator.language;
document.title = T.bookmarks;
document.getElementById('h').textContent = T.bookmarks;
const q = document.getElementById('q');
q.placeholder = T.searchBookmarks;
const items = document.getElementById('items');
const empty = document.getElementById('empty');
const crumbs = document.getElementById('crumbs');
const newFolder = document.getElementById('newfolder');
newFolder.textContent = T.newFolder;

const GLOBE = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>';
const FOLDER = '<svg viewBox="0 0 24 24"><path d="M3.5 6.5a1 1 0 011-1h5l2 2.2h8a1 1 0 011 1v9.8a1 1 0 01-1 1h-15a1 1 0 01-1-1z"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
const PEN = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
const decode = (u) => u.replace(/(%[89a-f][0-9a-f]|%20)+/gi, (m) => {
  try { return decodeURIComponent(m); } catch { return m; }
});

let all = [];
let editing = null; // 正在改的书签编号: 改的时候别被刷新冲掉
const byId = (id) => all.find((b) => b.id === id);
const parentOf = (b) => b.parent ?? null;

// 现在在哪个文件夹 (网址后面的 #f编号, 后退能回到上一层)
function current() {
  const id = Number(location.hash.match(/^#f(\d+)$/)?.[1]);
  return byId(id)?.folder ? id : null;
}
function go(id) {
  editing = null;
  q.value = '';
  location.hash = id == null ? '' : 'f' + id;
}

function button(svg, title, fn) {
  const b = document.createElement('button');
  b.innerHTML = svg;
  b.title = title;
  b.addEventListener('click', fn);
  return b;
}

function editForm(b) {
  const form = document.createElement('form');
  form.className = 'edit';
  const name = document.createElement('input');
  name.value = b.title;
  name.spellcheck = false;
  form.append(name);
  let url = null;
  if (!b.folder) {
    url = document.createElement('input');
    url.value = b.url;
    url.spellcheck = false;
    form.append(url);
  }
  const save = document.createElement('button');
  save.type = 'submit';
  save.className = 'save';
  save.textContent = T.save;
  form.append(save);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    editing = null;
    await zhixin.ask('edit', { id: b.id, title: name.value, ...(url ? { url: url.value } : {}) });
  });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) {
      editing = null;
      render();
    }
  });
  setTimeout(() => { name.focus(); name.select(); });
  return form;
}

function row(b, searching) {
  const r = document.createElement('div');
  r.className = 'row';
  r.dataset.id = b.id;
  if (b.folder) r.dataset.folder = '1';
  const icon = document.createElement('span');
  icon.className = 'icon';
  if (b.folder) icon.innerHTML = FOLDER;
  else if (b.icon) {
    const img = new Image();
    img.onerror = () => { icon.innerHTML = GLOBE; };
    img.src = b.icon;
    icon.append(img);
  } else {
    icon.innerHTML = GLOBE;
  }
  r.append(icon);
  if (editing === b.id) {
    r.append(editForm(b));
    items.append(r);
    return;
  }
  const a = document.createElement('a');
  a.className = 'title';
  a.textContent = b.title;
  a.draggable = false;
  const u = document.createElement('span');
  u.className = 'host';
  if (b.folder) {
    a.href = '#f' + b.id;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      go(b.id);
    });
  } else {
    a.href = b.url;
    u.textContent = decode(b.url).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  }
  r.append(a, u,
    button(PEN, T.edit.replace('…', ''), () => { editing = b.id; render(); }),
    button(CROSS, T.remove, () => zhixin.ask('remove', b.id)));
  r.classList.toggle('drag', !searching);
  r.addEventListener('pointerdown', (e) => down(e, r));
  // 点文件夹这一行的空白处也进去
  if (b.folder) r.addEventListener('click', (e) => { if (!e.target.closest('button, a, form') && !clickBlocked) go(b.id); });
  items.append(r);
}

function crumb(id, title) {
  const c = document.createElement('a');
  c.className = 'crumb';
  c.href = id == null ? '#' : '#f' + id;
  c.dataset.id = id == null ? '' : id;
  c.textContent = title;
  c.addEventListener('click', (e) => {
    e.preventDefault();
    go(id);
  });
  return c;
}

function render() {
  const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cur = current();
  // 在文件夹里时, 上面一行「书签栏 › … › 这个文件夹」
  crumbs.textContent = '';
  crumbs.hidden = cur == null || words.length > 0;
  if (!crumbs.hidden) {
    const path = [];
    for (let b = byId(cur); b; b = byId(parentOf(b))) path.unshift(b);
    crumbs.append(crumb(null, T.bookmarksBar));
    for (const b of path) {
      const sep = document.createElement('span');
      sep.textContent = '›';
      crumbs.append(sep, crumb(b.id, b.title));
    }
  }
  const list = words.length
    ? all.filter((b) => words.every((w) => (b.title + ' ' + (b.url || '')).toLowerCase().includes(w)))
    : all.filter((b) => parentOf(b) === cur);
  items.textContent = '';
  for (const b of list) row(b, words.length > 0);
  empty.hidden = list.length > 0;
  empty.textContent = words.length ? T.noResults : cur == null ? T.noBookmarks : T.emptyFolder;
}

async function load() {
  all = await zhixin.ask('list');
  if (!drag) render();
}

newFolder.addEventListener('click', async () => {
  q.value = '';
  const id = await zhixin.ask('newFolder', current());
  if (typeof id === 'number') editing = id;
  await load();
});

// 按住一行上下拖: 换顺序; 拖到文件夹那行的中间: 放进去; 拖到上面的路径: 放回那一层 (搜索时不能拖)
let drag = null;
let clickBlocked = false; // 刚拖完松手, 别当成点了一下
function down(e, r) {
  if (e.button !== 0 || q.value.trim() || e.target.closest('button, a, form')) return;
  drag = { r, y: e.clientY, moved: false, into: null };
  r.setPointerCapture(e.pointerId);
}
function setInto(el) {
  if (drag.into === el) return;
  drag.into?.classList.remove('into');
  drag.into = el;
  el?.classList.add('into');
}
items.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.abs(e.clientY - drag.y) < 4) return;
  drag.moved = true;
  drag.r.classList.add('dragging');
  const cur = current();
  const id = Number(drag.r.dataset.id);
  // 在上面的路径上: 放回那一层 (不是现在这层)
  const c = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.crumb');
  if (c) {
    setInto(String(cur ?? '') === c.dataset.id ? null : c);
    return;
  }
  for (const other of items.children) {
    if (other === drag.r) continue;
    const box = other.getBoundingClientRect();
    if (e.clientY < box.top || e.clientY > box.bottom) continue;
    // 文件夹那行的中间一段: 放进去
    if (other.dataset.folder && e.clientY > box.top + box.height * 0.25 && e.clientY < box.bottom - box.height * 0.25 && other.dataset.id !== String(id)) {
      setInto(other);
      return;
    }
  }
  setInto(null);
  for (const other of items.children) {
    if (other === drag.r) continue;
    const box = other.getBoundingClientRect();
    const mid = box.top + box.height / 2;
    const above = [...items.children].indexOf(other) < [...items.children].indexOf(drag.r);
    if (above && e.clientY < mid) { items.insertBefore(drag.r, other); break; }
    if (!above && e.clientY > mid) { items.insertBefore(drag.r, other.nextSibling); break; }
  }
});
async function up() {
  if (!drag) return;
  const { r, moved, into } = drag;
  drag = null;
  r.classList.remove('dragging');
  into?.classList.remove('into');
  if (!moved) return;
  clickBlocked = true;
  setTimeout(() => { clickBlocked = false; });
  const id = Number(r.dataset.id);
  if (into) {
    const parent = into.dataset.id === '' ? null : Number(into.dataset.id);
    await zhixin.ask('move', { id, parent, to: null });
  } else {
    await zhixin.ask('move', { id, parent: current(), to: [...items.children].indexOf(r) });
  }
}
items.addEventListener('pointerup', up);
items.addEventListener('pointercancel', up);

q.addEventListener('input', render);
window.addEventListener('hashchange', () => {
  editing = null;
  render();
});
zhixin.on(() => load());
load();
