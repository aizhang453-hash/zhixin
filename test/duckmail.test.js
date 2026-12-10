const test = require('node:test');
const assert = require('node:assert');
const { createDuckMail, API } = require('../src/duckmail.js');

const crypt = { encrypt: (t) => Buffer.from('x:' + t), decrypt: (b) => b.toString().slice(2) };
const memStore = () => ({ data: {}, saves: 0, save() { this.saves++; } });

// 假的服务器: 每次给一个新地址, 记下收到的凭证
function fakeServer(ok = true) {
  const s = { n: 0, auth: [] };
  s.fetch = async (url, o) => {
    assert.strictEqual(url, API);
    assert.strictEqual(o.method, 'POST');
    s.auth.push(o.headers.Authorization);
    if (!ok) return { ok: false, json: async () => ({}) };
    s.n++;
    return { ok: true, json: async () => ({ address: 'alias-' + s.n }) };
  };
  return s;
}

test('登录: 凭证加密存, 先要好一个私密地址', async () => {
  const st = memStore();
  const srv = fakeServer();
  const m = createDuckMail(st, crypt, srv.fetch);
  assert.strictEqual(m.signedIn(), false);
  assert.strictEqual(m.personal(), '');
  assert.strictEqual(await m.signIn({ userName: 'zhixin_test', token: 'abc123', cohort: 'c1' }), true);
  assert.strictEqual(m.signedIn(), true);
  assert.notStrictEqual(st.data.token, 'abc123'); // 存的不是原样
  assert.deepStrictEqual(srv.auth, ['Bearer abc123']);
  assert.strictEqual(m.personal(), 'zhixin_test@duck.com');
  assert.deepStrictEqual(m.userData(), { userName: 'zhixin_test', token: 'abc123', nextAlias: 'alias-1', cohort: 'c1' });
});

test('不像样的用户名、凭证不收', async () => {
  const m = createDuckMail(memStore(), crypt, fakeServer().fetch);
  for (const u of [{}, { userName: 'A B', token: 'abc' }, { userName: 'ok', token: 'ABC!' }, { userName: 'ok', token: 7 }, null]) {
    assert.strictEqual(await m.signIn(u), false);
  }
  assert.strictEqual(m.signedIn(), false);
});

test('用掉一个私密地址: 给先要好的, 再去要下一个', async () => {
  const srv = fakeServer();
  const m = createDuckMail(memStore(), crypt, srv.fetch);
  await m.signIn({ userName: 'zx', token: 'tok' });
  assert.strictEqual(await m.takePrivate(), 'alias-1@duck.com');
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(m.userData().nextAlias, 'alias-2');
  assert.strictEqual(await m.takePrivate(), 'alias-2@duck.com');
});

test('服务器不给: 私密地址是空的, 登录照样算', async () => {
  const m = createDuckMail(memStore(), crypt, fakeServer(false).fetch);
  assert.strictEqual(await m.signIn({ userName: 'zx', token: 'tok' }), true);
  assert.strictEqual(await m.takePrivate(), '');
  assert.strictEqual(m.personal(), 'zx@duck.com');
});

test('退出: 什么都不留; 重新打开程序还认得登录', async () => {
  const st = memStore();
  const srv = fakeServer();
  const m = createDuckMail(st, crypt, srv.fetch);
  await m.signIn({ userName: 'zx', token: 'tok' });
  const again = createDuckMail({ data: JSON.parse(JSON.stringify(st.data)), save() {} }, crypt, srv.fetch);
  assert.strictEqual(again.personal(), 'zx@duck.com');
  m.signOut();
  assert.deepStrictEqual(st.data, {});
  assert.strictEqual(m.signedIn(), false);
  assert.strictEqual(m.userData(), null);
  assert.strictEqual(await m.takePrivate(), '');
});
