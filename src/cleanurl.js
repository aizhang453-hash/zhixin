// 网址里的跟踪尾巴: 广告、邮件、社交网站在链接后面加的参数 (fbclid、gclid、utm_source……),
// 用来记你是从哪儿点进来的、是谁分享给你的。打开网页和拷贝链接时去掉。
// 名单参考 Brave、Firefox 去掉的那些, 再加上 utm_ 开头的 (只记哪次推广, 去掉不影响网页)。

const PARAMS = new Set([
  // 广告点击
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', 'srsltid',
  'msclkid', 'twclid', 'ttclid', 'li_fat_id', 'yclid', 'ysclid', 'epik', 'irclickid', 'rb_clickid', 'wickedid',
  'fb_action_ids', 'fb_action_types', 'fb_ref', 'fb_source', 'igshid',
  // 邮件和营销工具
  'mc_cid', 'mc_eid', 'mkt_tok', '_hsenc', '_hsmi', '__hssc', '__hstc', '__hsfp', 'hsCtaTracking',
  'oly_anon_id', 'oly_enc_id', 'vero_conv', 'vero_id', 'ss_email_id', 'bsft_clkid', 'bsft_uid',
  'ml_subscriber', 'ml_subscriber_hash', 's_cid', '_openstat', '_branch_match_id', '_branch_referrer',
  // 谷歌统计跨网站带过去的
  '_gl',
  // Brave、DuckDuckGo 也去掉的 (2026-12-18 对照它们的名单补的)
  '__s', '_bhlid', 'at_recipient_id', 'at_recipient_list', 'bbeml', 'et_rid', 'fb_comment_id', 'guce_referrer', 'guce_referrer_sig',
  'mtm_cid', 'oft_c', 'oft_ck', 'oft_d', 'oft_id', 'oft_ids', 'oft_k', 'oft_lk', 'oft_sk', 'pk_cid', 'sc_customer', 'sc_eh', 'sc_uid',
  'sfmc_activityid', 'sfmc_id', 'sms_click', 'sms_source', 'sms_uph', 'syclid', 'unicorn_click_id', 'vgo_ee', 'ymclid',
  'ga_source', 'ga_medium', 'ga_term', 'ga_content', 'ga_campaign', 'ga_place', 'hmb_campaign', 'hmb_source', 'hmb_medium',
  'action_object_map', 'action_type_map', 'action_ref_map', 'gs_l',
]);

// 这几个在「退订邮件」这种链接里是真要用的 (去掉就退订不了), 网址像这样时留着 (跟 Brave 一样)
const KEEP_IF = {
  mkt_tok: /[uU]nsubscribe|emailWebview/,
  ck_subscriber_id: /\/unsubscribe/,
  h_sid: /\/email\//,
  h_slt: /\/email\//,
};
// 这些网站上一个也不去 (邮件安全网关包着的链接, 改了就打不开)
const SKIP_HOSTS = /(^|\.)urldefense\.com$/;

// 只在某个网站上算跟踪的 (别的网站可能真的要用这个名字)
const BY_HOST = {
  'youtube.com': ['si'],
  'youtu.be': ['si'],
  'open.spotify.com': ['si'],
  'instagram.com': ['igsh'],
  'x.com': ['s', 't', 'ref_src', 'ref_url'],
  'twitter.com': ['s', 't', 'ref_src', 'ref_url'],
};

function nameOf(part) {
  const raw = part.split('=')[0].replace(/\+/g, ' ');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

// 去掉跟踪参数; 没有要去的就原样返回 (同一个字符串)
function cleanUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (!/^https?:$/.test(u.protocol) || u.search.length < 2 || SKIP_HOSTS.test(u.hostname)) return url;
  const extra = BY_HOST[u.hostname.replace(/^(www|m|mobile)\./, '')] || [];
  // 一段一段拆开挑, 不用 URLSearchParams 重新拼 (它会改写别的参数的写法, 有的网站就认不出了)
  const parts = u.search.slice(1).split('&');
  const keep = parts.filter((part) => {
    const name = nameOf(part);
    if (!part.split('=').slice(1).join('=')) return true; // 没有值的不算 (Brave 也留着)
    if (KEEP_IF[name]) return KEEP_IF[name].test(url);
    return !(PARAMS.has(name) || /^utm_/i.test(name) || extra.includes(name));
  });
  if (keep.length === parts.length) return url;
  u.search = keep.length ? '?' + keep.join('&') : '';
  return u.href;
}

// ---- 跳转跟踪 (bounce tracking): 链接先经过一个跟踪网站, 它记下你再跳到真的网页。照 Brave 的规则 (debounce-rules.js) 从网址里直接拿出真的网页 ----
const RULES = require('./debounce-rules.js');
const { getDomain } = require('tldts-experimental');

// 扩展程序那种网址样式: *://*.example.com/path* (路径连着 ? 后面的一起比)
const patCache = new Map();
function patOf(p) {
  let re = patCache.get(p);
  if (re) return re;
  const m = /^(\*|https?):\/\/([^/]*)(\/.*)$/.exec(p);
  if (!m) re = null;
  else {
    const esc = (x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const host = m[2] === '*' ? '[^/]*' : m[2].startsWith('*.') ? `(?:[^/]*\\.)?${esc(m[2].slice(2))}` : esc(m[2]);
    re = { scheme: m[1], host: new RegExp(`^${host}$`, 'i'), path: new RegExp(`^${esc(m[3])}$`) };
  }
  patCache.set(p, re);
  return re;
}
function matches(p, u) {
  const re = patOf(p);
  if (!re) return false;
  if (re.scheme !== '*' && re.scheme + ':' !== u.protocol) return false;
  return re.host.test(u.hostname) && re.path.test(u.pathname + u.search);
}
const unescape = (v) => {
  try {
    return decodeURIComponent(v.replace(/\+/g, ' '));
  } catch {
    return v;
  }
};
const siteOf = (host) => getDomain(host, { allowPrivateDomains: false }) || host;

// 一条规则用在这个网址上: 拿到的真网页, 拿不到返回 null
function applyRule(r, u) {
  let v;
  if (r.action === 'regex-path' || r.action === 'regex-path-template') {
    const m = new RegExp(r.param).exec(u.pathname);
    if (!m) return null;
    const groups = m.slice(1).map((g) => g || '');
    if (r.action === 'regex-path-template') {
      if (!r.redirect_url_template || groups.length > 9) return null;
      v = r.redirect_url_template.replace(/\$([1-9])/g, (_x, n) => groups[n - 1] ?? '');
    } else v = groups.join('');
    v = unescape(v);
  } else {
    if (!u.searchParams.has(r.param)) return null;
    v = u.searchParams.get(r.param);
    if (r.action === 'base64,redirect') {
      if (!/^[A-Za-z0-9_\-+/]*=*$/.test(v)) return null;
      v = Buffer.from(v, 'base64url').toString('utf8');
    }
  }
  if (!v) return null;
  if (r.prepend_scheme) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null; // 规则说要补 https:// 却已经有了: 当成规则写错了, 不用
    v = `${r.prepend_scheme}://${v}`;
  }
  let to;
  try {
    to = new URL(v);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(to.protocol)) return null;
  if (siteOf(to.hostname) === siteOf(u.hostname)) return null; // 同一个网站里跳不算
  return to.href;
}

// 谷歌各国的 AMP 网址 (www.google.co.uk/amp/s/…) Brave 只管 google.com, DuckDuckGo 都管
const GOOGLE_AMP = /^www\.google\.(?:[a-z]{2,3}|com?\.[a-z]{2})$/i;

function debounce(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (!/^https?:$/.test(u.protocol)) return url;
  if (GOOGLE_AMP.test(u.hostname) && /^\/amp\/s\/./.test(u.pathname)) {
    const to = applyRule({ action: 'regex-path', param: '^/amp/s/(.*)$', prepend_scheme: 'https' }, u);
    if (to) return to;
  }
  for (const r of RULES) {
    if (!r.include.some((p) => matches(p, u)) || (r.exclude || []).some((p) => matches(p, u))) continue;
    const to = applyRule(r, u);
    if (to && to !== url) return to;
  }
  return url;
}

// 要打开的网页: 先跳过跳转跟踪 (最多跳三层), 再去掉跟踪尾巴
function tidyNav(url) {
  let out = url;
  for (let i = 0; i < 3; i++) {
    const next = debounce(out);
    if (next === out) break;
    out = next;
  }
  return cleanUrl(out);
}

module.exports = { cleanUrl, debounce, tidyNav };
