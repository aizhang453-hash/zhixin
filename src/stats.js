// 拦了多少广告和跟踪器: 按天记个数, 只留最近 7 天。只记平常的窗口, 无痕窗口不记。
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function createStats(store, now = () => new Date()) {
  if (!store.data || typeof store.data.days !== 'object' || !store.data.days) store.data = { days: {} };
  const days = () => store.data.days;
  const last7 = () => {
    const t = now();
    return Array.from({ length: 7 }, (_, i) => dayKey(new Date(t.getFullYear(), t.getMonth(), t.getDate() - i)));
  };
  let today = '';
  return {
    add(n = 1) {
      const k = dayKey(now());
      if (k !== today) { // 换了一天: 扔掉 7 天以前的
        today = k;
        const keep = new Set(last7());
        for (const key of Object.keys(days())) if (!keep.has(key)) delete days()[key];
      }
      days()[k] = (days()[k] || 0) + n;
      store.save();
    },
    week: () => last7().reduce((a, k) => a + (days()[k] || 0), 0),
  };
}

module.exports = { createStats };
