// 危险网站提醒: 用公开的免费名单 (malware-filter 整理的: 放病毒的网站来自 URLhaus, 骗密码的网站来自 OpenPhish、PhishTank 等)。
// 名单下载到电脑上查, 你打开的网址不发给别人。名单每 12 小时换新的。
const fs = require('node:fs');

const SOURCES = {
  malware: [
    'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts.txt',
    'https://curbengh.github.io/malware-filter/urlhaus-filter-hosts.txt',
  ],
  phishing: [
    'https://malware-filter.gitlab.io/malware-filter/phishing-filter-hosts.txt',
    'https://curbengh.github.io/malware-filter/phishing-filter-hosts.txt',
  ],
};
const MAX_AGE = 12 * 3600 * 1000;

// 「0.0.0.0 主机名」一行一个
function parseHosts(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const m = line.match(/^\s*(?:0\.0\.0\.0|127\.0\.0\.1)\s+([a-z0-9.-]+)\s*$/i);
    if (m && m[1].includes('.')) out.push(m[1].toLowerCase());
  }
  return out;
}

function createDanger({ file = null, fetch = null, now = Date.now } = {}) {
  let lists = { malware: new Set(), phishing: new Set() };
  const allowed = new Set(); // 点了「仍然访问」的网站, 这次开着程序时不再拦
  let at = 0;
  let busy = false;

  function use(data) {
    lists = { malware: new Set(data.malware || []), phishing: new Set(data.phishing || []) };
  }

  async function refresh() {
    if (!fetch || busy) return;
    busy = true;
    try {
      const got = {};
      for (const [kind, urls] of Object.entries(SOURCES)) {
        for (const u of urls) {
          try {
            const r = await fetch(u);
            if (!r.ok) continue;
            const hosts = parseHosts(await r.text());
            if (hosts.length > 100) { // 太少多半是拿错了, 不要
              got[kind] = hosts;
              break;
            }
          } catch {
            // 换下一个地址
          }
        }
      }
      if (!got.malware && !got.phishing) return;
      const data = { malware: got.malware || [...lists.malware], phishing: got.phishing || [...lists.phishing] };
      use(data);
      at = now();
      if (file) {
        fs.writeFileSync(file + '.tmp', JSON.stringify({ at, ...data }));
        fs.renameSync(file + '.tmp', file);
      }
    } finally {
      busy = false;
    }
  }

  // 先用存着的名单, 没有或太旧就在后台拿新的; 开着的时候每 12 小时再拿
  function load(opts = {}) {
    if (opts.file) file = opts.file;
    if (opts.fetch) fetch = opts.fetch;
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      use(d);
      at = Number(d.at) || 0;
    } catch {
      // 还没有
    }
    if (now() - at > MAX_AGE) refresh().catch(() => {});
    setInterval(() => refresh().catch(() => {}), MAX_AGE).unref?.();
  }

  // 网址危险不危险: 'malware' 放病毒的, 'phishing' 骗密码的, null 没事 (上一级域名在名单上也算)
  function check(url) {
    let host;
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      host = u.hostname.toLowerCase().replace(/\.$/, '');
    } catch {
      return null;
    }
    if (allowed.has(host)) return null;
    const parts = host.split('.');
    for (let i = 0; i < parts.length - 1; i++) {
      const h = parts.slice(i).join('.');
      if (lists.phishing.has(h)) return 'phishing';
      if (lists.malware.has(h)) return 'malware';
    }
    return null;
  }

  function allow(url) {
    try {
      allowed.add(new URL(url).hostname.toLowerCase().replace(/\.$/, ''));
    } catch {}
  }

  return { load, refresh, use, check, allow, size: () => lists.malware.size + lists.phishing.size };
}

module.exports = { createDanger, parseHosts };
