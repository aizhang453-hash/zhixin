// 从 Chrome 搬书签和密码。只读 Chrome 的文件, 不改它。
// 苹果电脑上 Chrome 的密码是用钥匙串里「Chrome Safe Storage」那把钥匙加密的; 拿钥匙时系统会弹框问你。
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

function chromeDir(platform = process.platform, home = os.homedir(), env = process.env) {
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Google', 'Chrome');
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'User Data');
  return path.join(home, '.config', 'google-chrome');
}

const FILES = ['Bookmarks', 'AccountBookmarks', 'Login Data', 'Login Data For Account'];

// Chrome 里的几个「个人资料」: [{ dir: 'Default', name: '…' }]
function profiles(dir) {
  let info = {};
  let order = [];
  try {
    const ls = JSON.parse(fs.readFileSync(path.join(dir, 'Local State'), 'utf8'));
    info = ls?.profile?.info_cache || {};
    order = Array.isArray(ls?.profile?.profiles_order) ? ls.profile.profiles_order : Object.keys(info);
  } catch {}
  if (!order.length) order = ['Default'];
  const out = [];
  for (const p of order) {
    if (typeof p !== 'string' || !/^[\w ]+$/.test(p)) continue;
    if (!FILES.some((f) => fs.existsSync(path.join(dir, p, f)))) continue;
    out.push({ dir: p, name: String(info[p]?.name || p) });
  }
  return out;
}

// Chrome 开着时它的数据库也能读: 先拷一份到临时文件夹再打开
function withDb(file, fn) {
  if (!fs.existsSync(file)) return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-chrome-'));
  try {
    const copy = path.join(tmp, 'db');
    fs.copyFileSync(file, copy);
    if (fs.existsSync(file + '-wal')) fs.copyFileSync(file + '-wal', copy + '-wal');
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(copy);
    try {
      fn(db);
    } finally {
      db.close();
    }
  } catch {
    // 读不了就当没有
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// 书签的小图标在 Chrome 的 Favicons 数据库里, 拿 16、32 像素的 PNG
function iconsFor(profileDir, urls) {
  const out = new Map();
  if (!urls.length) return out;
  withDb(path.join(profileDir, 'Favicons'), (db) => {
    const q = db.prepare(`SELECT b.image_data AS data, b.width AS w FROM icon_mapping m
      JOIN favicon_bitmaps b ON b.icon_id = m.icon_id WHERE m.page_url = ? AND b.width > 0 ORDER BY abs(b.width - 32) LIMIT 1`);
    for (const u of urls) {
      const r = q.get(u);
      const buf = r?.data && Buffer.from(r.data);
      // 只要真的 PNG, 太大的不要 (书签存在一个文件里)
      if (buf && buf.length < 6000 && buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
        out.set(u, 'data:image/png;base64,' + buf.toString('base64'));
      }
    }
  });
  return out;
}

// 书签: 书签栏上的照原样, 「其他书签」「移动设备书签」各放进一个文件夹
// 给出 [{ title, url, icon } 或 { title, children }] (bookmarks.js 的 merge 收这个)
function readBookmarks(profileDir, names = {}) {
  const roots = [];
  for (const f of ['Bookmarks', 'AccountBookmarks']) {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(profileDir, f), 'utf8')).roots;
      if (r) roots.push(r);
    } catch {}
  }
  const urls = [];
  const conv = (n) => {
    if (n?.type === 'folder') return { title: n.name, children: (n.children || []).map(conv).filter(Boolean) };
    if (n?.type === 'url' && /^https?:/i.test(n.url || '')) {
      urls.push(n.url);
      return { title: n.name, url: n.url };
    }
    return null;
  };
  const bar = [];
  const other = [];
  const mobile = [];
  for (const r of roots) {
    bar.push(...(r.bookmark_bar?.children || []).map(conv).filter(Boolean));
    other.push(...(r.other?.children || []).map(conv).filter(Boolean));
    mobile.push(...(r.synced?.children || []).map(conv).filter(Boolean));
  }
  if (other.length) bar.push({ title: names.other || 'Other bookmarks', children: other });
  if (mobile.length) bar.push({ title: names.mobile || 'Mobile bookmarks', children: mobile });
  const icons = iconsFor(profileDir, [...new Set(urls)]);
  const addIcons = (list) => list.forEach((x) => (x.children ? addIcons(x.children) : (x.icon = icons.get(x.url) || null)));
  addIcons(bar);
  return { tree: bar, count: urls.length };
}

// 存着的账号: [{ origin, username, value (加密的) }]; 「从不保存」的那些不要
function readLogins(profileDir) {
  const out = [];
  for (const f of ['Login Data', 'Login Data For Account']) {
    withDb(path.join(profileDir, f), (db) => {
      const rows = db.prepare('SELECT origin_url, username_value, password_value, blacklisted_by_user FROM logins').all();
      for (const r of rows) {
        if (r.blacklisted_by_user) continue;
        let origin;
        try {
          const u = new URL(r.origin_url);
          if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
          origin = u.origin;
        } catch {
          continue;
        }
        const value = r.password_value ? Buffer.from(r.password_value) : null;
        if (!value?.length) continue;
        out.push({ origin, username: String(r.username_value || ''), value });
      }
    });
  }
  return out;
}

// 苹果电脑上 Chrome 的加密: 钥匙串里的那串字 → PBKDF2 → AES-128-CBC, 前面带 v10
const macKey = (secret) => crypto.pbkdf2Sync(secret, 'saltysalt', 1003, 16, 'sha1');
function macDecrypt(buf, key) {
  if (buf.subarray(0, 3).toString() !== 'v10') return null;
  try {
    const d = crypto.createDecipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20));
    return Buffer.concat([d.update(buf.subarray(3)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
// 测试时做假的 Chrome 数据库用
function macEncrypt(text, key) {
  const c = crypto.createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20));
  return Buffer.concat([Buffer.from('v10'), c.update(text, 'utf8'), c.final()]);
}

// 跟钥匙串要 Chrome 的钥匙 (系统弹框问你; 不允许就失败)
function macSecret() {
  return new Promise((resolve, reject) => {
    execFile('/usr/bin/security', ['find-generic-password', '-w', '-s', 'Chrome Safe Storage', '-a', 'Chrome'],
      { timeout: 5 * 60 * 1000 }, (err, stdout) => {
        const s = String(stdout || '').trim();
        if (err || !s) reject(err || new Error('no key'));
        else resolve(s);
      });
  });
}

// 读出密码 (明文); getSecret 拿不到钥匙就给 { error: 'key' }
async function readPasswords(profileDir, getSecret) {
  const rows = readLogins(profileDir);
  if (!rows.length) return { logins: [] };
  let key;
  try {
    key = macKey(await getSecret());
  } catch {
    return { error: 'key', logins: [] };
  }
  const logins = [];
  for (const r of rows) {
    const password = macDecrypt(r.value, key);
    if (password) logins.push({ origin: r.origin, username: r.username, password });
  }
  return { logins };
}

module.exports = { chromeDir, profiles, readBookmarks, readPasswords, readLogins, macSecret, macKey, macDecrypt, macEncrypt };
