// 新标签页上的常用网站: items 是 [{ id, url, title, icon }], 顺序就是显示的顺序。
// 只放用户自己加的 (不按常去的网站自动排)。
const MAX = 24;

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

function createFavorites(store) {
  if (!store.data || !Array.isArray(store.data.items)) store.data = { next: 1, items: [] };
  const d = store.data;
  if (!d.next) d.next = 1 + Math.max(0, ...d.items.map((x) => x.id));
  const find = (id) => d.items.find((x) => x.id === id);
  const save = () => store.save();
  return {
    MAX,
    list: () => d.items.map((x) => ({ ...x })),
    add(url, title, icon = null) {
      if (d.items.length >= MAX) return null;
      const f = { id: d.next++, url, title: String(title || '').trim() || hostOf(url) || url, icon };
      d.items.push(f);
      save();
      return f;
    },
    edit(id, { title, url } = {}) {
      const f = find(id);
      if (!f) return false;
      if (url && url !== f.url) {
        if (hostOf(url) !== hostOf(f.url)) f.icon = null;
        f.url = url;
      }
      if (typeof title === 'string') f.title = title.trim() || hostOf(f.url) || f.url;
      save();
      return true;
    },
    remove(id) {
      const i = d.items.findIndex((x) => x.id === id);
      if (i < 0) return false;
      d.items.splice(i, 1);
      save();
      return true;
    },
    // 挪到第 to 个 (从 0 数)
    move(id, to) {
      const i = d.items.findIndex((x) => x.id === id);
      if (i < 0) return false;
      const [f] = d.items.splice(i, 1);
      d.items.splice(Math.max(0, Math.min(Number(to) || 0, d.items.length)), 0, f);
      save();
      return true;
    },
    // 打开过这个网站, 拿到图标了: 还没有图标的同一个网站补上
    setIcon(url, icon) {
      const h = hostOf(url);
      let changed = false;
      // 网页没写图标时浏览器猜的是 /favicon.ico (常常没有): 先用着, 以后见到网页自己写的图标就换上; 已经有写明的图标就不换
      const guess = (u) => /^https?:\/\/[^/]+\/favicon\.ico$/i.test(u || '');
      for (const f of d.items) {
        if (h && hostOf(f.url) === h && f.icon !== icon && (!f.icon || (guess(f.icon) && !guess(icon)))) {
          f.icon = icon;
          changed = true;
        }
      }
      if (changed) save();
      return changed;
    },
  };
}

module.exports = { createFavorites, hostOf };
