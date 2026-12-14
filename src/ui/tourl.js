// 地址栏和首页搜索框共用: 打的字像网址就打开, 不像就拿去搜索。
// 搜索引擎在设置里选 (默认 DuckDuckGo); 地址都照它们自己公开的 opensearch.xml。
(function (root) {
  const ENGINES = {
    // ai: 新标签页搜索框上面「搜索 / 问 AI」的那个 AI, 每家用自己的 (都是免费、不用登录的; 2026-12-14 用知新真的试过):
    // Duck.ai 由主程序交问题 (main.js openDuckAi); 别的带上问题打开就自己开始答。label 是 strings.js 里的名字 (要分中英文的), 不然用 name
    // 谷歌用搜索里的「AI 模式」(Gemini 做的; Gemini 网页带上问题打开不会自己问); 必应是 Copilot 搜索; 雅虎是 Scout
    ddg: { name: 'DuckDuckGo', search: 'https://duckduckgo.com/?q=', suggest: 'https://duckduckgo.com/ac/?type=list&q=', ai: { name: 'Duck.ai', who: 'Duck.ai' } },
    brave: { name: 'Brave Search', search: 'https://search.brave.com/search?q=', suggest: 'https://search.brave.com/api/suggest?q=',
      ai: { name: 'Ask Brave', who: 'Brave', url: 'https://search.brave.com/ask?q=' } },
    // image: 右键图片「用 X 搜索图片」, 后面接图片网址 (只有谷歌、必应、Yandex 有能用网址搜的; 2026-12-14 必应真的试过能用)
    google: { name: 'Google', search: 'https://www.google.com/search?q=', suggest: 'https://www.google.com/complete/search?client=chrome&q=',
      image: 'https://lens.google.com/uploadbyurl?url=',
      ai: { label: 'googleAi', who: 'Google', url: 'https://www.google.com/search?udm=50&q=' } },
    bing: { name: 'Bing', search: 'https://www.bing.com/search?q=', suggest: 'https://www.bing.com/osjson.aspx?query=',
      image: 'https://www.bing.com/images/search?view=detailv2&iss=sbi&q=imgurl:',
      ai: { name: 'Copilot', who: 'Copilot', url: 'https://www.bing.com/copilotsearch?q=' } },
    yahoo: { name: 'Yahoo', search: 'https://search.yahoo.com/search?p=', suggest: 'https://search.yahoo.com/sugg/os?output=fxjson&command=',
      ai: { name: 'Scout', who: 'Scout', url: 'https://search.yahoo.com/scout/chat?q=' } },
    // Yandex: 国际版 (yandex.com); 它的 opensearch.xml 里带的 clid (给它分成用的编号)、yu (认人的编号)、lr (地区) 去掉了。
    // 搜索建议只有英文 (中文什么都不给)。结果页最上面自己就有 Yandex AI 的回答, 没有另外的「问 AI」(Alice AI 是俄文的)
    yandex: { name: 'Yandex', search: 'https://yandex.com/search/?text=', suggest: 'https://suggest.yandex.com/suggest-ff.cgi?uil=en&v=3&part=',
      image: 'https://yandex.com/images/search?rpt=imageview&url=' },
    // Perplexity: 搜什么都是 AI 回答, 没有另外的「问 AI」; 没有公开的搜索建议。不登录能用 (会弹一个登录框, 能关掉)
    perplexity: { name: 'Perplexity', search: 'https://www.perplexity.ai/search?s=o&q=' },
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
