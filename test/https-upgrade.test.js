// 跑法: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const { createUpgrader } = require('../src/https-upgrade.js');

test('http:// 的网页先试 https://', () => {
  const u = createUpgrader();
  assert.equal(u.upgrade('http://example.com/a?b=1#c'), 'https://example.com/a?b=1#c');
  assert.equal(u.upgrade('http://www.Example.org/'), 'https://www.example.org/');
});

test('本机、内网、.onion、带端口的、Brave 名单上 https 坏的不试', () => {
  const u = createUpgrader();
  for (const x of ['http://127.0.0.1/', 'http://192.168.1.1/', 'http://[::1]/', 'http://localhost/', 'http://a.localhost/', 'http://router/',
    'http://nas.local/', 'http://x.onion/', 'http://plain.test/', 'http://a.com:8080/', 'http://columbia.edu/', 'https://a.com/', 'ftp://a.com/', 'not a url']) {
    assert.equal(u.upgrade(x), null, x);
  }
});

test('https 不行的网站以后一直用 http', () => {
  const u = createUpgrader();
  u.fellBack('Old.Example.com');
  assert.equal(u.upgrade('http://old.example.com/p'), null);
  assert.ok(u.usesHttp('old.example.com'));
  assert.equal(u.upgrade('http://new.example.com/p'), 'https://new.example.com/p');
});
