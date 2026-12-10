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
]);

// 只在某个网站上算跟踪的 (别的网站可能真的要用这个名字)
const BY_HOST = {
  'youtube.com': ['si'],
  'youtu.be': ['si'],
  'open.spotify.com': ['si'],
  'instagram.com': ['igsh'],
  'x.com': ['s', 't'],
  'twitter.com': ['s', 't'],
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
  if (!/^https?:$/.test(u.protocol) || u.search.length < 2) return url;
  const extra = BY_HOST[u.hostname.replace(/^(www|m|mobile)\./, '')] || [];
  // 一段一段拆开挑, 不用 URLSearchParams 重新拼 (它会改写别的参数的写法, 有的网站就认不出了)
  const parts = u.search.slice(1).split('&');
  const keep = parts.filter((part) => {
    const name = nameOf(part);
    return !(PARAMS.has(name) || /^utm_/i.test(name) || extra.includes(name));
  });
  if (keep.length === parts.length) return url;
  u.search = keep.length ? '?' + keep.join('&') : '';
  return u.href;
}

module.exports = { cleanUrl };
