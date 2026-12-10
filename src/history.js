// 历史记录: 每打开一个网页记一条 { id, url, title, icon, t (毫秒) }, 留 90 天。
// 纯数据, 存盘由外面给的 store 管 (见 jsonfile.js)。
const KEEP = 90 * 24 * 3600 * 1000;
const MAX = 50000;

function createHistory(store, now = Date.now) {
  if (!Array.isArray(store.data.visits)) store.data = { visits: [], next: 1 };
  const d = store.data;
  const cut = now() - KEEP;
  d.visits = d.visits.filter((v) => v.t >= cut).slice(-MAX);
  d.next = Math.max(d.next || 1, ...d.visits.map((v) => v.id + 1));
  const byId = (id) => d.visits.find((v) => v.id === id);

  return {
    add(url, title = '', icon = null) {
      const v = { id: d.next++, url, title, icon, t: now() };
      d.visits.push(v);
      if (d.visits.length > MAX) d.visits.shift();
      store.save();
      return v.id;
    },
    // 网页的标题、图标是打开以后才知道的
    update(id, change) {
      const v = byId(id);
      if (!v) return;
      Object.assign(v, change);
      store.save();
    },
    // 历史记录页: 新的在前, 能搜, before 给了就接着往下翻
    list({ q = '', before = Infinity, limit = 150 } = {}) {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      const out = [];
      for (let i = d.visits.length - 1; i >= 0 && out.length <= limit; i--) {
        const v = d.visits[i];
        if (v.t >= before) continue;
        const hay = (v.title + ' ' + v.url).toLowerCase();
        if (words.every((w) => hay.includes(w))) out.push(v);
      }
      return { items: out.slice(0, limit), more: out.length > limit };
    },
    remove(id) {
      d.visits = d.visits.filter((v) => v.id !== id);
      store.save();
    },
    clear() {
      d.visits = [];
      store.save();
    },
    all: () => d.visits,
  };
}

module.exports = { createHistory };
