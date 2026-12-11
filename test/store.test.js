const test = require('node:test');
const assert = require('node:assert');
const { createHistory } = require('../src/history.js');
const { createBookmarks } = require('../src/bookmarks.js');
const { parseSuggest } = require('../src/suggest.js');

const mem = (data = {}) => ({ data, saved: 0, save() { this.saved++; } });
const DAY = 86400000;

test('历史记录: 记、改标题、搜、翻页、删、旧的扔掉', () => {
  let t = 100 * DAY;
  const store = mem({ visits: [{ id: 1, url: 'https://old.com/', title: 'old', t: 1 }], next: 2 });
  const h = createHistory(store, () => t);
  assert.equal(h.all().length, 0); // 90 天以前的扔掉
  const a = h.add('https://example.com/', '');
  t += 1000;
  h.add('https://chess.com/play', 'Play Chess');
  t += 1000;
  h.add('https://zh.wikipedia.org/wiki/国际象棋', '国际象棋 - 维基百科');
  h.update(a, { title: 'Example Domain' });
  assert.deepEqual(h.list().items.map((v) => v.title), ['国际象棋 - 维基百科', 'Play Chess', 'Example Domain']);
  assert.deepEqual(h.list({ q: 'chess' }).items.map((v) => v.title), ['Play Chess']);
  assert.deepEqual(h.list({ q: '象棋 维基' }).items.length, 1);
  const first = h.list({ limit: 2 });
  assert.equal(first.more, true);
  assert.deepEqual(h.list({ before: first.items[1].t, limit: 2 }).items.map((v) => v.title), ['Example Domain']);
  h.remove(a);
  assert.equal(h.all().length, 2);
  h.clear();
  assert.equal(h.all().length, 0);
  assert.ok(store.saved > 0);
});

test('书签: 加、改、删、挪', () => {
  const b = createBookmarks(mem());
  const x = b.add('https://a.com/', 'A');
  const y = b.add('https://b.com/', '');
  assert.equal(y.title, 'https://b.com/');
  assert.equal(b.find('https://a.com/').id, x.id);
  b.edit(x.id, { title: '  甲  ', url: 'javascript:alert(1)' });
  assert.equal(b.get(x.id).title, '甲');
  assert.equal(b.get(x.id).url, 'https://a.com/'); // 不是网页的网址不收
  b.move(y.id, 0);
  assert.deepEqual(b.list().map((i) => i.id), [y.id, x.id]);
  b.remove(y.id);
  assert.deepEqual(b.list().map((i) => i.id), [x.id]);
  assert.equal(b.bar, true);
  b.bar = false;
  assert.equal(b.bar, false);
});

test('书签文件夹: 放进去、挪出来、连里面一起删、不能放进自己里面', () => {
  const b = createBookmarks(mem());
  const a = b.add('https://a.com/', 'A');
  const f = b.addFolder('新闻');
  const g = b.addFolder('国外', f.id);
  const n = b.add('https://n.com/', 'N', null, f.id);
  const m = b.add('https://m.com/', 'M', null, g.id);
  const z = b.add('https://z.com/', 'Z');
  assert.deepEqual(b.children().map((x) => x.id), [a.id, f.id, z.id]);
  assert.deepEqual(b.children(f.id).map((x) => x.id), [g.id, n.id]);
  assert.deepEqual(b.path(m.id).map((x) => x.title), ['新闻', '国外']);
  assert.deepEqual(b.folders().map((x) => [x.title, x.depth]), [['新闻', 0], ['国外', 1]]);
  assert.equal(b.count(f.id), 2);
  b.move(z.id, 0, f.id); // 拖进文件夹的最前面
  assert.deepEqual(b.children(f.id).map((x) => x.id), [z.id, g.id, n.id]);
  b.move(g.id, 1, null); // 拖回书签栏第二个
  assert.deepEqual(b.children().map((x) => x.id), [a.id, g.id, f.id]);
  b.move(f.id, 0, f.id); // 不能放进自己里面
  b.edit(f.id, { parent: g.id });
  b.edit(g.id, { parent: f.id }); // f 已经在 g 里面了, g 不能再放进 f
  assert.equal(b.get(g.id).parent, undefined);
  assert.equal(b.get(f.id).parent, g.id);
  b.edit(f.id, { title: '  ', url: 'https://x.com/' }); // 文件夹名字不能空, 没有网址
  assert.equal(b.get(f.id).title, '新闻');
  assert.equal(b.get(f.id).url, undefined);
  b.remove(g.id); // 连里面的 f、m、n、z 一起删
  assert.deepEqual(b.list().map((x) => x.id), [a.id]);
});

test('书签: 从别的浏览器搬过来, 搬两次不多一份', () => {
  const b = createBookmarks(mem());
  b.add('https://a.com/', 'A');
  const tree = [
    { title: 'A', url: 'https://a.com/' },
    { title: '工作', children: [{ title: 'W', url: 'https://w.com/' }, { title: '坏的', url: 'javascript:1' }, { title: '空的', children: [] }] },
    { title: 'B', url: 'https://b.com/', icon: 'data:image/png;base64,AA' },
  ];
  assert.equal(b.merge(tree), 2); // A 已经有了, 坏的不收
  assert.equal(b.merge(tree), 0);
  const f = b.children().find((x) => x.folder);
  assert.equal(f.title, '工作');
  assert.deepEqual(b.children(f.id).map((x) => x.title), ['W', '空的']);
  assert.equal(b.children().filter((x) => x.folder).length, 1);
  assert.equal(b.find('https://b.com/').icon, 'data:image/png;base64,AA');
});

test('搜索建议: 读出建议, 坏的给空', () => {
  assert.deepEqual(parseSuggest('["国际象棋",["国际象棋规则","国际象棋在线"],[],{}]'), ['国际象棋规则', '国际象棋在线']);
  assert.deepEqual(parseSuggest('<html>'), []);
  assert.deepEqual(parseSuggest('{"a":1}'), []);
});

const { kindsOf, originOf, createPerms } = require('../src/perms.js');
test('网站权限: 认出要什么、记下允许不允许', () => {
  assert.deepEqual(kindsOf('media', { mediaTypes: ['video', 'audio'] }), ['camera', 'microphone']);
  assert.deepEqual(kindsOf('media', { mediaType: 'audio' }), ['microphone']);
  assert.equal(kindsOf('media', { mediaTypes: [] }), null);
  assert.deepEqual(kindsOf('geolocation'), ['location']);
  assert.equal(kindsOf('usb'), null);
  assert.equal(originOf('https://a.example.com/x?y'), 'https://a.example.com');
  assert.equal(originOf('file:///x'), '');
  const p = createPerms(mem());
  p.set('https://a.com', 'notifications', 'allow');
  p.set('https://a.com', 'camera', 'block');
  p.set('https://a.com', 'nonsense', 'allow');
  assert.equal(p.get('https://a.com', 'notifications'), 'allow');
  assert.equal(p.get('https://b.com', 'notifications'), null);
  assert.deepEqual(p.list('https://a.com'), [{ kind: 'camera', value: 'block' }, { kind: 'notifications', value: 'allow' }]);
});

const { createPasswords } = require('../src/passwords.js');
test('存密码: 加密存、认出一样的和要更新的', () => {
  const crypt = { encrypt: (s) => Buffer.from('x' + s), decrypt: (b) => b.toString().slice(1) };
  const s = mem();
  let t = 0;
  const P = createPasswords(s, crypt, () => ++t);
  assert.equal(P.status('https://a.com', 'u1', 'p1'), 'new');
  const id = P.save('https://a.com', 'u1', 'p1');
  assert.ok(!JSON.stringify(s.data).includes('"p1"'), '存的不是原文');
  assert.equal(P.status('https://a.com', 'u1', 'p1'), 'same');
  assert.equal(P.status('https://a.com', 'u1', 'p2'), 'update');
  assert.equal(P.save('https://a.com', 'u1', 'p2'), id);
  assert.equal(P.get(id).password, 'p2');
  P.save('https://a.com', 'u2', 'q');
  P.save('https://b.com', '', 'r');
  assert.deepEqual(P.forOrigin('https://a.com').map((x) => x.username), ['u2', 'u1']);
  assert.deepEqual(P.list().map((x) => x.origin + x.username), ['https://a.comu1', 'https://a.comu2', 'https://b.com']);
  P.remove(id);
  assert.equal(P.get(id), null);
  assert.equal(P.save('https://a.com', 'u', ''), null);
});
