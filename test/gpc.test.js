// 跑法: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const { dropOnion, capReferer } = require('../src/gpc.js');

test('.onion 网站发到别的网站: 去掉 Origin、Referer', () => {
  assert.deepEqual(dropOnion({ Origin: 'http://abc.onion', Referer: 'http://abc.onion/x', 'Sec-GPC': '1' }, 'https://example.com/a'), { 'Sec-GPC': '1' });
  assert.deepEqual(dropOnion({ origin: 'https://abc.onion' }, 'wss://example.com/ws'), {});
  assert.deepEqual(dropOnion({ Referer: 'http://a.abc.onion/' }, 'http://b.abc.onion/'), {}); // 不同的 .onion 地址也算别的网站
});

test('同一个 .onion 网站里、不是 .onion 的: 照旧', () => {
  const same = { Origin: 'http://abc.onion', Referer: 'http://abc.onion/x' };
  assert.deepEqual(dropOnion({ ...same }, 'http://abc.onion/b'), same);
  assert.deepEqual(dropOnion({ Origin: 'https://abc.onion' }, 'wss://abc.onion/ws'), { Origin: 'https://abc.onion' }); // 同一个网站的 WebSocket
  const plain = { Origin: 'https://a.com', Referer: 'https://a.com/x' };
  assert.deepEqual(dropOnion({ ...plain }, 'https://b.com/'), plain);
  assert.deepEqual(dropOnion({ Origin: 'null' }, 'https://b.com/'), { Origin: 'null' });
});

test('去别的网站: Referer 只写从哪个网站来', () => {
  assert.deepEqual(capReferer({ Referer: 'https://a.com/secret/page?id=5' }, 'https://b.com/x'), { Referer: 'https://a.com/' });
  assert.deepEqual(capReferer({ referer: 'https://a.com/p' }, 'https://a.com/other'), { referer: 'https://a.com/p' });
  assert.deepEqual(capReferer({ Referer: 'https://a.com/' }, 'https://b.com/'), { Referer: 'https://a.com/' });
  assert.deepEqual(capReferer({ Referer: 'https://a.com/chat' }, 'wss://a.com/ws'), { Referer: 'https://a.com/chat' });
  assert.deepEqual(capReferer({ Origin: 'https://a.com' }, 'https://b.com/'), { Origin: 'https://a.com' });
});
