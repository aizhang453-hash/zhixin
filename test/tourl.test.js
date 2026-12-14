// 跑法: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const toUrl = require('../src/ui/tourl.js');

const S = 'https://duckduckgo.com/?q=';

test('像网址的直接打开', () => {
  assert.equal(toUrl('example.com'), 'https://example.com');
  assert.equal(toUrl('  www.bbc.com/zhongwen  '), 'https://www.bbc.com/zhongwen');
  assert.equal(toUrl('https://a.org/x?y=1'), 'https://a.org/x?y=1');
  assert.equal(toUrl('http://a.org'), 'http://a.org');
  assert.equal(toUrl('localhost:3000'), 'http://localhost:3000');
  assert.equal(toUrl('192.168.1.1'), 'http://192.168.1.1');
  assert.equal(toUrl('a.com?q=1'), 'https://a.com?q=1');
});

test('不像网址的拿去搜索', () => {
  assert.equal(toUrl('国际象棋 规则'), S + encodeURIComponent('国际象棋 规则'));
  assert.equal(toUrl('天气'), S + encodeURIComponent('天气'));
  assert.equal(toUrl('3.14'), S + '3.14');
  assert.equal(toUrl('what is example.com'), S + encodeURIComponent('what is example.com'));
  assert.equal(toUrl('javascript:alert(1)'), S + encodeURIComponent('javascript:alert(1)'));
  assert.equal(toUrl('file:///etc/passwd'), S + encodeURIComponent('file:///etc/passwd'));
});

test('空的什么也不做', () => {
  assert.equal(toUrl(''), null);
  assert.equal(toUrl('   '), null);
  assert.equal(toUrl(undefined), null);
});

test('选了 Brave Search 就用它搜', () => {
  const B = 'https://search.brave.com/search?q=';
  assert.equal(toUrl('天气', 'brave'), B + encodeURIComponent('天气'));
  assert.equal(toUrl('example.com', 'brave'), 'https://example.com'); // 网址照样直接打开
  assert.equal(toUrl('天气', 'nope'), S + encodeURIComponent('天气')); // 不认得的照 DuckDuckGo
  assert.equal(toUrl.engineOf('brave').suggest, 'https://search.brave.com/api/suggest?q=');
});

test('认得每家的搜索结果页', () => {
  assert.ok(toUrl.isSearch(S + 'x'));
  assert.ok(toUrl.isSearch('https://search.brave.com/search?q=x'));
  assert.equal(toUrl('天气', 'google'), 'https://www.google.com/search?q=' + encodeURIComponent('天气'));
  assert.equal(toUrl('天气', 'bing'), 'https://www.bing.com/search?q=' + encodeURIComponent('天气'));
  assert.equal(toUrl('天气', 'yahoo'), 'https://search.yahoo.com/search?p=' + encodeURIComponent('天气'));
  assert.ok(toUrl.isSearch('https://www.google.com/search?q=x&sca_esv=1') && toUrl.isSearch('https://search.yahoo.com/search?p=x'));
  assert.equal(toUrl('天气', 'yandex'), 'https://yandex.com/search/?text=' + encodeURIComponent('天气'));
  assert.equal(toUrl('天气', 'perplexity'), 'https://www.perplexity.ai/search?s=o&q=' + encodeURIComponent('天气'));
  assert.ok(toUrl.isSearch('https://yandex.com/search/?text=x') && toUrl.isSearch('https://www.perplexity.ai/search?s=o&q=x'));
  // Perplexity 没有搜索建议, 也没有另外的「问 AI」; Yandex 有搜索建议、没有「问 AI」
  assert.equal(toUrl.engineOf('perplexity').suggest, undefined);
  assert.equal(toUrl.engineOf('perplexity').ai, undefined);
  assert.ok(toUrl.engineOf('yandex').suggest && !toUrl.engineOf('yandex').ai);
  assert.ok(!toUrl.isSearch('https://search.brave.com/'));
  assert.ok(!toUrl.isSearch('https://example.com/?q=x'));
});
