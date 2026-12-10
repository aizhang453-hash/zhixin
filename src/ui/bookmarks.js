// 书签管理: 列出全部书签; 能搜、改名字和网址、删掉, 拖着换顺序 (书签栏上的顺序跟着变)。
const T = strings(navigator.language, zhixin.platform);
document.documentElement.lang = navigator.language;
document.title = T.bookmarks;
document.getElementById('h').textContent = T.bookmarks;
const q = document.getElementById('q');
q.placeholder = T.searchBookmarks;
const items = document.getElementById('items');
const empty = document.getElementById('empty');

const GLOBE = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
const PEN = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>';
const decode = (u) => u.replace(/(%[89a-f][0-9a-f]|%20)+/gi, (m) => {
  try { return decodeURIComponent(m); } catch { return m; }
});

let all = [];
let editing = null; // 正在改的书签编号: 改的时候别被刷新冲掉

function button(svg, title, fn) {
  const b = document.createElement('button');
  b.innerHTML = svg;
  b.title = title;
  b.addEventListener('click', fn);
  return b;
}

function row(b) {
  const r = document.createElement('div');
  r.className = 'row';
  r.dataset.id = b.id;
  const icon = document.createElement('span');
  icon.className = 'icon';
  if (b.icon) {
    const img = new Image();
    img.onerror = () => { icon.innerHTML = GLOBE; };
    img.src = b.icon;
    icon.append(img);
  } else {
    icon.innerHTML = GLOBE;
  }
  r.append(icon);
  if (editing === b.id) {
    const form = document.createElement('form');
    form.className = 'edit';
    const name = document.createElement('input');
    name.value = b.title;
    const url = document.createElement('input');
    url.value = b.url;
    url.spellcheck = name.spellcheck = false;
    const save = document.createElement('button');
    save.type = 'submit';
    save.className = 'save';
    save.textContent = T.save;
    form.append(name, url, save);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      editing = null;
      await zhixin.ask('edit', { id: b.id, title: name.value, url: url.value });
    });
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        editing = null;
        render();
      }
    });
    r.append(form);
    setTimeout(() => { name.focus(); name.select(); });
    items.append(r);
    return;
  }
  const a = document.createElement('a');
  a.className = 'title';
  a.href = b.url;
  a.textContent = b.title;
  a.draggable = false;
  const u = document.createElement('span');
  u.className = 'host';
  u.textContent = decode(b.url).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  r.append(a, u,
    button(PEN, T.edit.replace('…', ''), () => { editing = b.id; render(); }),
    button(CROSS, T.remove, () => zhixin.ask('remove', b.id)));
  r.classList.toggle('drag', !q.value.trim());
  r.addEventListener('pointerdown', (e) => down(e, r));
  items.append(r);
}

function render() {
  const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = all.filter((b) => words.every((w) => (b.title + ' ' + b.url).toLowerCase().includes(w)));
  items.textContent = '';
  list.forEach(row);
  empty.hidden = list.length > 0;
  empty.textContent = words.length ? T.noResults : T.noBookmarks;
}

async function load() {
  all = await zhixin.ask('list');
  if (!drag) render();
}

// 按住一行上下拖, 换顺序 (搜索时不能拖)
let drag = null;
function down(e, r) {
  if (e.button !== 0 || q.value.trim() || e.target.closest('button, a')) return;
  drag = { r, y: e.clientY, moved: false };
  r.setPointerCapture(e.pointerId);
}
items.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!drag.moved && Math.abs(e.clientY - drag.y) < 4) return;
  drag.moved = true;
  drag.r.classList.add('dragging');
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
  const { r, moved } = drag;
  drag = null;
  r.classList.remove('dragging');
  if (moved) await zhixin.ask('move', { id: Number(r.dataset.id), to: [...items.children].indexOf(r) });
}
items.addEventListener('pointerup', up);
items.addEventListener('pointercancel', up);

q.addEventListener('input', render);
zhixin.on(() => load());
load();
