// 跑法: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const { cleanUrl } = require('../src/cleanurl.js');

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
