const { test } = require('node:test');
const assert = require('node:assert');
const { notSecure } = require('../src/secure.js');

test('没加密的网页标「不安全」', () => {
  assert.equal(notSecure('http://example.com/'), true);
  assert.equal(notSecure('http://192.168.1.1/'), true);
  assert.equal(notSecure('HTTP://Example.com/a?b'), true);
});

test('加密的、本机的、Tor 的、自己的页面不标', () => {
  for (const u of ['https://example.com/', 'http://localhost:3000/', 'http://app.localhost/', 'http://127.0.0.1:8080/', 'http://[::1]/',
    'http://abcdefghijklmnop.onion/', 'file:///Users/x/a.html', 'wengu://app/', 'about:blank', '', 'not a url']) {
    assert.equal(notSecure(u), false, u);
  }
});
