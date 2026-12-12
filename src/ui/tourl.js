// 地址栏和首页搜索框共用: 打的字像网址就打开, 不像就拿去搜索。
// 搜索引擎在设置里选 (默认 DuckDuckGo); 地址都照它们自己公开的 opensearch.xml。
(function (root) {
  const ENGINES = {
    ddg: { name: 'DuckDuckGo', search: 'https://duckduckgo.com/?q=', suggest: 'https://duckduckgo.com/ac/?type=list&q=' },
    brave: { name: 'Brave Search', search: 'https://search.brave.com/search?q=', suggest: 'https://search.brave.com/api/suggest?q=' },
  };
  const engineOf = (key) => ENGINES[key] || ENGINES.ddg;

  function toUrl(text, engine) {
    const s = String(text || '').trim();
    if (!s) return null;
    if (/^https?:\/\//i.test(s)) return s;
    if (!/\s/.test(s)) {
      if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
      if (/^[^/?#]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(s)) return 'https://' + s;
    }
    return engineOf(engine).search + encodeURIComponent(s);
  }

  toUrl.ENGINES = ENGINES;
  toUrl.engineOf = engineOf;
  toUrl.SEARCH = ENGINES.ddg.search;
  // 是不是哪个搜索引擎的搜索结果页的网址 (不管现在选的哪个)
  toUrl.isSearch = (u) => Object.values(ENGINES).some((e) => String(u || '').startsWith(e.search));
  if (typeof module === 'object' && module.exports) module.exports = toUrl;
  else root.toUrl = toUrl;
})(this);
