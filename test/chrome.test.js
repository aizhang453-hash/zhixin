const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const chrome = require('../src/chrome.js');

// 做一个假的 Chrome 资料夹 (不碰真的 Chrome)
function fakeChrome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-fake-chrome-'));
  fs.writeFileSync(path.join(dir, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: '小明' }, 'Profile 1': { name: '工作' } }, profiles_order: ['Default', 'Profile 1', 'Profile 9'] } }));
  const p = path.join(dir, 'Default');
  fs.mkdirSync(p);
  fs.mkdirSync(path.join(dir, 'Profile 1'));
  fs.writeFileSync(path.join(dir, 'Profile 1', 'Bookmarks'), '{}');
  fs.writeFileSync(path.join(p, 'Bookmarks'), JSON.stringify({ roots: {
    bookmark_bar: { type: 'folder', children: [
      { type: 'url', name: '维基', url: 'https://zh.wikipedia.org/' },
      { type: 'folder', name: '新闻', children: [{ type: 'url', name: 'BBC', url: 'https://www.bbc.com/' }, { type: 'url', name: '坏的', url: 'javascript:alert(1)' }] },
    ] },
    other: { type: 'folder', children: [{ type: 'url', name: 'GitHub', url: 'https://github.com/' }] },
    synced: { type: 'folder', children: [] },
  } }));
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(20)]);
  const fav = new DatabaseSync(path.join(p, 'Favicons'));
  fav.exec('CREATE TABLE icon_mapping (page_url TEXT, icon_id INTEGER); CREATE TABLE favicon_bitmaps (icon_id INTEGER, image_data BLOB, width INTEGER)');
  fav.prepare('INSERT INTO icon_mapping VALUES (?, ?)').run('https://github.com/', 1);
  fav.prepare('INSERT INTO favicon_bitmaps VALUES (?, ?, ?)').run(1, png, 16);
  fav.close();
  const key = chrome.macKey('test-secret');
  const db = new DatabaseSync(path.join(p, 'Login Data'));
  db.exec('CREATE TABLE logins (origin_url TEXT, username_value TEXT, password_value BLOB, blacklisted_by_user INTEGER)');
  const ins = db.prepare('INSERT INTO logins VALUES (?, ?, ?, ?)');
  ins.run('https://accounts.example.com/login?x=1', 'ming', chrome.macEncrypt('密码 123', key), 0);
  ins.run('https://never.example.com/', '', Buffer.alloc(0), 1); // 「从不保存」
  ins.run('android://abc@com.example/', 'a', chrome.macEncrypt('x', key), 0);
  db.close();
  return dir;
}

test('Chrome: 找到几个个人资料, 读书签 (带文件夹和图标)', () => {
  const dir = fakeChrome();
  assert.deepEqual(chrome.profiles(dir), [{ dir: 'Default', name: '小明' }, { dir: 'Profile 1', name: '工作' }]);
  const { tree } = chrome.readBookmarks(path.join(dir, 'Default'), { other: '其他书签' });
  assert.deepEqual(tree.map((x) => x.title), ['维基', '新闻', '其他书签']);
  assert.deepEqual(tree[1].children.map((x) => x.title), ['BBC']);
  assert.match(tree[2].children[0].icon, /^data:image\/png;base64,/);
  assert.equal(tree[0].icon, null);
  assert.deepEqual(chrome.profiles(path.join(dir, 'nothing')), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Chrome: 读密码; 拿不到钥匙就不读', async () => {
  const dir = fakeChrome();
  const p = path.join(dir, 'Default');
  const ok = await chrome.readPasswords(p, async () => 'test-secret');
  assert.deepEqual(ok, { logins: [{ origin: 'https://accounts.example.com', username: 'ming', password: '密码 123' }] });
  const wrong = await chrome.readPasswords(p, async () => 'wrong');
  assert.deepEqual(wrong.logins, []);
  const denied = await chrome.readPasswords(p, async () => { throw new Error('denied'); });
  assert.equal(denied.error, 'key');
  fs.rmSync(dir, { recursive: true, force: true });
});
