// 跑法: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const createFireproof = require('../src/fireproof.js');

const mem = () => ({ data: {}, save() {} });

test('按整个网站记', () => {
  const f = createFireproof(mem());
  assert.equal(f.siteOf('https://accounts.google.com/x'), 'google.com');
  assert.equal(f.siteOf('https://www.bbc.co.uk/'), 'bbc.co.uk');
  assert.equal(f.siteOf('https://someone.github.io/a'), 'someone.github.io');
  assert.equal(f.siteOf('http://127.0.0.1:8080/'), '127.0.0.1');
  assert.equal(f.siteOf('file:///x.html'), null);
  assert.equal(f.siteOf('不是网址'), null);
});

test('加、查、取消', () => {
  const st = mem();
  const f = createFireproof(st);
  f.add('https://mail.google.com/');
  f.add('https://www.google.com/');
  assert.deepEqual(f.list(), ['google.com']);
  assert.ok(f.has('https://docs.google.com/'));
  assert.ok(!f.has('https://example.com/'));
  f.remove('google.com');
  assert.deepEqual(f.list(), []);
  assert.deepEqual(st.data.sites, []);
});

test('清除时留下的来源', () => {
  const f = createFireproof(mem());
  f.add('https://github.com/');
  const o = f.origins(['https://gist.github.com/a', 'https://example.com/', 'about:blank']);
  assert.ok(o.includes('https://github.com') && o.includes('https://www.github.com') && o.includes('https://gist.github.com'));
  assert.ok(!o.some((x) => x.includes('example.com')));
});
