// 书签: items 是 [{ id, url, title, icon, parent }] 和文件夹 [{ id, folder: true, title, parent }],
// parent 是所在文件夹的编号, 没有就是在书签栏上; 同一个文件夹里按 items 里的先后排。bar 是书签栏显示不显示。
function createBookmarks(store) {
  if (!Array.isArray(store.data.items)) store.data = { items: [], next: 1, bar: true };
  const d = store.data;
  if (typeof d.bar !== 'boolean') d.bar = true;
  const byId = (id) => d.items.find((b) => b.id === id);
  const parentOf = (b) => b.parent ?? null;
  const kids = (parent) => d.items.filter((b) => parentOf(b) === parent);
  const isFolder = (id) => id === null || !!byId(id)?.folder;

  // a 是不是 b 自己或者在 b 里面 (文件夹不能放进自己里面)
  function inside(a, b) {
    for (let x = a; x != null; x = parentOf(byId(x) || {})) if (x === b) return true;
    return false;
  }

  // 放到 parent 文件夹里的第 to 个
  function place(b, parent, to) {
    d.items.splice(d.items.indexOf(b), 1);
    if (parent == null) delete b.parent;
    else b.parent = parent;
    const sib = kids(parent).filter((x) => x !== b);
    let at;
    if (to < sib.length) at = d.items.indexOf(sib[Math.max(0, to)]);
    else at = sib.length ? d.items.indexOf(sib[sib.length - 1]) + 1 : d.items.length;
    d.items.splice(at, 0, b);
  }

  function addItem(b, parent) {
    if (parent != null && isFolder(parent)) b.parent = parent;
    const sib = kids(parentOf(b));
    d.items.splice(sib.length ? d.items.indexOf(sib[sib.length - 1]) + 1 : d.items.length, 0, b);
    return b;
  }

  return {
    list: () => d.items,
    children: (parent = null) => kids(parent),
    find: (url) => d.items.find((b) => !b.folder && b.url === url) || null,
    get: byId,
    // 从外面一层到里面一层: [{ id, title }]
    path(id) {
      const out = [];
      for (let b = byId(id); b; b = byId(parentOf(b))) if (b.folder) out.unshift({ id: b.id, title: b.title });
      return out;
    },
    // 全部文件夹, 按树的样子排好 (depth 是第几层, 书签栏上的是 0)
    folders() {
      const out = [];
      const walk = (parent, depth) => {
        for (const f of kids(parent)) {
          if (!f.folder) continue;
          out.push({ id: f.id, title: f.title, depth });
          walk(f.id, depth + 1);
        }
      };
      walk(null, 0);
      return out;
    },
    // 里面一共有几个书签 (连更里面的文件夹)
    count(id) {
      let n = 0;
      for (const b of kids(id)) n += b.folder ? this.count(b.id) : 1;
      return n;
    },
    add(url, title, icon = null, parent = null) {
      const b = addItem({ id: d.next++, url, title: title || url, icon }, parent);
      store.save();
      return b;
    },
    addFolder(title, parent = null) {
      const f = addItem({ id: d.next++, folder: true, title: String(title || '').trim() || 'Folder' }, parent);
      store.save();
      return f;
    },
    edit(id, { title, url, parent } = {}) {
      const b = byId(id);
      if (!b) return;
      if (typeof title === 'string') b.title = title.trim() || (b.folder ? b.title : b.url);
      if (!b.folder && typeof url === 'string' && /^https?:\/\/\S+$/i.test(url.trim())) b.url = url.trim();
      if (parent !== undefined && parent !== parentOf(b) && isFolder(parent) && !inside(parent, b.id)) {
        place(b, parent, Infinity);
      }
      store.save();
    },
    // 删掉; 文件夹连里面的一起删
    remove(id) {
      const gone = new Set([id]);
      let more = true;
      while (more) {
        more = false;
        for (const b of d.items) {
          if (!gone.has(b.id) && gone.has(parentOf(b))) {
            gone.add(b.id);
            more = true;
          }
        }
      }
      d.items = d.items.filter((b) => !gone.has(b.id));
      store.save();
    },
    // 拖到 parent 文件夹 (不给就是原来那个) 里的第 to 个
    move(id, to, parent) {
      const b = byId(id);
      if (!b) return;
      const p = parent === undefined ? parentOf(b) : parent;
      if (!isFolder(p) || inside(p, b.id)) return;
      place(b, p, Number.isFinite(to) ? Math.max(0, to) : Infinity);
      store.save();
    },
    // 从别的浏览器搬过来: nodes 是 [{ title, url, icon } 或 { title, children: [...] }]。
    // 同一个地方已经有同名的文件夹就放进去, 已经有一样网址的书签就跳过 (搬两次不会多一份)。返回搬进来几个书签
    merge(nodes, parent = null) {
      let n = 0;
      const walk = (list, p) => {
        for (const x of list || []) {
          const title = String(x.title || '').trim();
          if (Array.isArray(x.children)) {
            let f = kids(p).find((b) => b.folder && b.title === (title || 'Folder'));
            if (!f) f = addItem({ id: d.next++, folder: true, title: title || 'Folder' }, p);
            walk(x.children, f.id);
          } else if (/^https?:\/\/\S+$/i.test(x.url || '')) {
            if (kids(p).some((b) => !b.folder && b.url === x.url)) continue;
            addItem({ id: d.next++, url: x.url, title: title || x.url, icon: x.icon || null }, p);
            n++;
          }
        }
      };
      walk(nodes, parent);
      store.save();
      return n;
    },
    get bar() {
      return d.bar;
    },
    set bar(on) {
      d.bar = !!on;
      store.save();
    },
  };
}

module.exports = { createBookmarks };
