// 跑法: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const { cleanUrl, debounce, tidyNav } = require('../src/cleanurl.js');

test('去掉跟踪参数, 别的留着', () => {
  assert.equal(cleanUrl('https://a.com/p?utm_source=x&utm_medium=y&id=5'), 'https://a.com/p?id=5');
  assert.equal(cleanUrl('https://a.com/p?id=5&fbclid=IwAR0abc'), 'https://a.com/p?id=5');
  assert.equal(cleanUrl('https://a.com/p?gclid=1&UTM_Campaign=2'), 'https://a.com/p');
  assert.equal(cleanUrl('https://a.com/p?utm_source=x#part2'), 'https://a.com/p#part2');
  assert.equal(cleanUrl('https://a.com/?q=a+b%20c&mc_eid=9&x=%E4%B8%AD'), 'https://a.com/?q=a+b%20c&x=%E4%B8%AD');
});

test('没有跟踪参数就原样不动', () => {
  for (const u of ['https://a.com/p?id=5&q=%2B', 'https://a.com/', 'https://a.com/p?', 'http://a.com/p?si=1', 'file:///x?utm_source=1', 'not a url']) {
    assert.equal(cleanUrl(u), u);
  }
});

test('只在某个网站上算跟踪的', () => {
  assert.equal(cleanUrl('https://youtu.be/abc?si=XyZ&t=30'), 'https://youtu.be/abc?t=30');
  assert.equal(cleanUrl('https://www.youtube.com/watch?v=abc&si=XyZ'), 'https://www.youtube.com/watch?v=abc');
  assert.equal(cleanUrl('https://x.com/a/status/1?s=20&t=k9'), 'https://x.com/a/status/1');
  assert.equal(cleanUrl('https://example.com/?s=hello&t=1'), 'https://example.com/?s=hello&t=1');
});

test('Brave、DuckDuckGo 也去掉的; 退订链接里要用的留着; 没值的、邮件安全网关的不动', () => {
  assert.equal(cleanUrl('https://a.com/?ga_source=x&gs_l=1&mtm_cid=2&ok=1'), 'https://a.com/?ok=1');
  assert.equal(cleanUrl('https://a.com/?mkt_tok=abc&x=1'), 'https://a.com/?x=1');
  assert.equal(cleanUrl('https://a.com/unsubscribe?mkt_tok=abc&utm_source=a'), 'https://a.com/unsubscribe?mkt_tok=abc');
  assert.equal(cleanUrl('https://a.com/email/x?h_sid=1&h_slt=2'), 'https://a.com/email/x?h_sid=1&h_slt=2');
  assert.equal(cleanUrl('https://a.com/?fbclid=&a=1'), 'https://a.com/?fbclid=&a=1');
  const ud = 'https://urldefense.com/v3/__https://a.com__;?utm_source=a';
  assert.equal(cleanUrl(ud), ud);
  assert.equal(cleanUrl('https://twitter.com/a?ref_src=twsrc%5Etfw'), 'https://twitter.com/a');
});

test('跳转跟踪: 直接去真的网页', () => {
  assert.equal(tidyNav('https://go.redirectingat.com/?id=1&url=https%3A%2F%2Fshop.example.org%2Fitem%3Futm_source%3Dx%26a%3D1'), 'https://shop.example.org/item?a=1');
  assert.equal(debounce('https://www.google.com/amp/s/www.bbc.com/news/amp/1'), 'https://www.bbc.com/news/amp/1');
  assert.equal(debounce('https://www.google.co.uk/amp/s/www.bbc.co.uk/news/amp/1'), 'https://www.bbc.co.uk/news/amp/1');
  assert.equal(debounce('https://abc.cdn.ampproject.org/c/s/www.example.com/page'), 'https://www.example.com/page');
  assert.equal(debounce('https://y2u.be/dQw4w9WgXcQ'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  const b64 = Buffer.from('https://real.example.net/p').toString('base64url');
  assert.equal(debounce(`https://foo.lt.acemlna.com/Prod/link-tracker?redirectUrl=${b64}`), 'https://real.example.net/p');
  // 跳回同一个网站的、不是网页的、没有那个参数的: 不动
  for (const u of ['https://go.redirectingat.com/?url=https%3A%2F%2Fredirectingat.com%2Fx', 'https://go.redirectingat.com/?url=javascript%3Aalert(1)',
    'https://go.redirectingat.com/?id=1', 'https://www.google.com/search?q=amp', 'not a url']) {
    assert.equal(debounce(u), u);
  }
});
