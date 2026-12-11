const test = require('node:test');
const assert = require('node:assert');
const { createFavorites } = require('../src/favorites.js');
const { createStats } = require('../src/stats.js');

const mem = (data = {}) => ({ data, save() {}, flush() {} });

test('常用网站: 加、改、挪、删、补图标', () => {
  const fv = createFavorites(mem());
  const a = fv.add('https://www.github.com/', '');
  const b = fv.add('https://example.com/', '例子');
  assert.equal(a.title, 'github.com');
  assert.equal(b.title, '例子');
  assert.ok(fv.edit(a.id, { title: '  ', url: 'https://github.com/x' }));
  assert.equal(fv.list()[0].title, 'github.com');
  assert.ok(fv.move(a.id, 1));
  assert.deepEqual(fv.list().map((x) => x.id), [b.id, a.id]);
  assert.ok(fv.setIcon('https://github.com/abc', 'https://github.com/favicon.ico')); // 先是猜的
  assert.ok(fv.setIcon('https://github.com/abc', 'https://github.com/i.png')); // 见到写明的就换
  assert.equal(fv.setIcon('https://github.com/x', 'https://github.com/favicon.ico'), false); // 写明的不被猜的换掉
  assert.equal(fv.list()[1].icon, 'https://github.com/i.png');
  assert.equal(fv.setIcon('https://github.com/', 'https://github.com/other.png'), false); // 有了就不换
  fv.edit(a.id, { url: 'https://gitlab.com/' }); // 换了网站, 图标不要了
  assert.equal(fv.list()[1].icon, null);
  assert.ok(fv.remove(b.id));
  assert.equal(fv.list().length, 1);
  for (let i = 0; i < 40; i++) fv.add(`https://s${i}.com/`, '');
  assert.equal(fv.list().length, fv.MAX);
});

test('拦了多少: 只算最近 7 天', () => {
  let t = new Date(2026, 11, 1, 10);
  const st = createStats(mem(), () => t);
  st.add();
  st.add(4);
  assert.equal(st.week(), 5);
  t = new Date(2026, 11, 7, 23);
  st.add(2);
  assert.equal(st.week(), 7);
  t = new Date(2026, 11, 8, 1); // 12 月 1 日那天过去 7 天了
  assert.equal(st.week(), 2);
  st.add();
  assert.equal(st.week(), 3);
});
