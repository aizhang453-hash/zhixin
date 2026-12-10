// 地址栏和首页搜索框共用: 打的字像网址就打开, 不像就拿去搜索。
(function (root) {
  const SEARCH = 'https://duckduckgo.com/?q=';

  function toUrl(text) {
    const s = String(text || '').trim();
    if (!s) return null;
    if (/^https?:\/\//i.test(s)) return s;
    if (!/\s/.test(s)) {
      if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|$)/i.test(s)) return 'http://' + s;
      if (/^[^/?#]+\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(s)) return 'https://' + s;
    }
    return SEARCH + encodeURIComponent(s);
  }

  toUrl.SEARCH = SEARCH;
  if (typeof module === 'object' && module.exports) module.exports = toUrl;
  else root.toUrl = toUrl;
})(this);
