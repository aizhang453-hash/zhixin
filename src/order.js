// 标签页的顺序。分屏的两个标签 (tab.pair 是对方的编号) 一直挨着, 别的标签不能插到它们中间。

// 新标签想放在第 i 个: 正好落在分屏的两个中间, 就往后挪一个
function safeIndex(tabs, i) {
  i = Math.max(0, Math.min(tabs.length, i));
  if (i > 0 && i < tabs.length && tabs[i - 1].pair === tabs[i].id) i++;
  return i;
}

// 工具栏拖完以后发来新的顺序 (编号的列表): 合规就给出排好的标签, 不合规给 null
function reorder(tabs, ids) {
  if (!Array.isArray(ids) || ids.length !== tabs.length) return null;
  const byId = new Map(tabs.map((t) => [t.id, t]));
  const out = ids.map((id) => byId.get(id));
  if (out.some((t) => !t) || new Set(out).size !== tabs.length) return null;
  for (let i = 0; i < out.length; i++) {
    const t = out[i];
    if (t.pair && out[i - 1]?.id !== t.pair && out[i + 1]?.id !== t.pair) return null;
  }
  return out;
}

module.exports = { safeIndex, reorder };
