// 防火的网站 (像 DuckDuckGo 的 Fireproof): 一键删除时, 这些网站的 Cookie 和存的东西留着 = 不退出登录。
// 「关掉就忘了这个网站」(main.js forget) 也用这一套记法, 存在另一个文件。
// 按整个网站记 (accounts.google.com 记成 google.com), 跟 Chromium 清 Cookie 的范围一样。
const { getDomain } = require('tldts-experimental');

function siteOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.replace(/^\[|\]$/g, '');
    return getDomain(host, { allowPrivateDomains: true }) || host;
  } catch {
    return null;
  }
}

function fireproof(store) {
  const list = () => (Array.isArray(store.data.sites) ? store.data.sites : []);
  return {
    siteOf,
    list,
    has: (url) => {
      const s = siteOf(url);
      return !!s && list().includes(s);
    },
    add(url) {
      const s = siteOf(url);
      if (!s || list().includes(s)) return s;
      store.data.sites = [...list(), s];
      store.save();
      return s;
    },
    remove(site) {
      const s = siteOf(site) || site;
      store.data.sites = list().filter((x) => x !== s);
      store.save();
    },
    // 清除时要留下的来源: 每个防火网站本身和 www, 再加上打开过的这个网站下面的各个子网站
    // (localStorage 这些是按来源存的; Cookie 只要给一个就整个网站都留)
    origins: (urls = []) => originsFor(list(), urls),
  };
}

// 这些网站的来源: 网站本身和 www, 再加上 urls 里这些网站下面的各个子网站
function originsFor(sites, urls = []) {
  const keep = new Set(sites);
  const out = new Set();
  for (const s of keep) for (const p of ['https', 'http']) out.add(`${p}://${s}`).add(`${p}://www.${s}`);
  for (const u of urls) {
    if (!keep.has(siteOf(u))) continue;
    try {
      out.add(new URL(u).origin);
    } catch {}
  }
  return [...out];
}

module.exports = fireproof;
module.exports.siteOf = siteOf;
module.exports.originsFor = originsFor;
