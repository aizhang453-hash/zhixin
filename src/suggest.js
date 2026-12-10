// 地址栏和新标签页中间的搜索框打字时下面列出的: DuckDuckGo 给的搜索建议 (不列打开过的网页和书签, 用户不要)。

// 搜索建议接口回来的东西: ["打的字", ["建议1", "建议2", ...], ...]
function parseSuggest(json) {
  try {
    const a = typeof json === 'string' ? JSON.parse(json) : json;
    return Array.isArray(a) && Array.isArray(a[1]) ? a[1].filter((s) => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

module.exports = { parseSuggest };
