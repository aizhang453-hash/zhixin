// 书签: [{ id, url, title, icon }], 按书签栏上的顺序; bar 是书签栏显示不显示。
function createBookmarks(store) {
  if (!Array.isArray(store.data.items)) store.data = { items: [], next: 1, bar: true };
  const d = store.data;
  if (typeof d.bar !== 'boolean') d.bar = true;
  const byId = (id) => d.items.find((b) => b.id === id);

  return {
    list: () => d.items,
    find: (url) => d.items.find((b) => b.url === url) || null,
    get: byId,
    add(url, title, icon = null) {
      const b = { id: d.next++, url, title: title || url, icon };
      d.items.push(b);
      store.save();
      return b;
    },
    edit(id, { title, url }) {
      const b = byId(id);
      if (!b) return;
      if (typeof title === 'string') b.title = title.trim() || b.url;
      if (typeof url === 'string' && /^https?:\/\/\S+$/i.test(url.trim())) b.url = url.trim();
      store.save();
    },
    remove(id) {
      d.items = d.items.filter((b) => b.id !== id);
      store.save();
    },
    // 拖到第 to 个的位置
    move(id, to) {
      const b = byId(id);
      if (!b) return;
      d.items.splice(d.items.indexOf(b), 1);
      d.items.splice(Math.max(0, Math.min(to, d.items.length)), 0, b);
      store.save();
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
