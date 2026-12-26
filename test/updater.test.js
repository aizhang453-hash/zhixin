const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { createUpdater, newer, pickAsset } = require('../src/updater.js');

test('更新: 比版本、挑文件', () => {
  assert.equal(newer('0.2.0', '0.1.9'), true);
  assert.equal(newer('1.2.10', '1.2.9'), true);
  assert.equal(newer('0.1.0', '0.1.0'), false);
  assert.equal(newer('0.1.0', '0.2.0'), false);
  assert.equal(newer('abc', '0.1.0'), false);
  const rel = { assets: [
    { name: 'Zhixin-0.2.0-win-x64.zip', browser_download_url: 'https://x/w.zip' },
    { name: 'Zhixin-0.2.0-mac-arm64.zip', browser_download_url: 'https://x/m.zip' },
  ] };
  assert.equal(pickAsset(rel, 'darwin', 'arm64').name, 'Zhixin-0.2.0-mac-arm64.zip');
  assert.equal(pickAsset(rel, 'darwin', 'x64'), null);
  assert.equal(pickAsset(rel, 'win32', 'x64').name, 'Zhixin-0.2.0-win-x64.zip');
  assert.equal(pickAsset(rel, 'win32', 'arm64'), null);
  assert.equal(pickAsset(rel, 'linux', 'x64'), null);
});

function fakeGitHub(zipBytes, { digest, tag = 'v0.2.0' } = {}) {
  const hex = crypto.createHash('sha256').update(zipBytes).digest('hex');
  return async (u) => {
    if (u.includes('api.github.com')) {
      return { ok: true, json: async () => ({ tag_name: tag, assets: [{ name: 'Zhixin-0.2.0-mac-arm64.zip', browser_download_url: 'https://github.com/x/Zhixin-0.2.0-mac-arm64.zip', digest: digest ?? 'sha256:' + hex }] }) };
    }
    return { ok: true, arrayBuffer: async () => zipBytes };
  };
}

test('更新: 下载、对指纹、解开、检查; 退出时换上新的', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-upd-'));
  const appPath = path.join(tmp, 'Applications', 'Zhixin.app');
  fs.mkdirSync(appPath, { recursive: true });
  fs.writeFileSync(path.join(appPath, 'v'), 'old');
  const zip = Buffer.from('假的压缩包');
  const unzip = async (z, dir) => {
    assert.deepEqual(fs.readFileSync(z), zip);
    fs.mkdirSync(path.join(dir, 'Zhixin.app'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'Zhixin.app', 'v'), 'new');
  };
  let verified = null;
  const u = createUpdater({ fetch: fakeGitHub(zip), version: '0.1.0', appPath, tmpDir: path.join(tmp, 'update'), platform: 'darwin', arch: 'arm64', unzip, verify: async (a, v) => { verified = v; } });
  const s = await u.check();
  assert.equal(s.version, '0.2.0');
  assert.equal(verified, '0.2.0');
  // 苹果电脑上换新的靠 /bin/sh, Windows 上没有; Windows 换新的在下面另外测
  if (process.platform !== 'win32') {
    const sleeper = spawn('/bin/sleep', ['0.3']);
    assert.equal(u.applyOnQuit(sleeper.pid), true);
    for (let i = 0; i < 50 && fs.readFileSync(path.join(appPath, 'v'), 'utf8') !== 'new'; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(fs.readFileSync(path.join(appPath, 'v'), 'utf8'), 'new');
    assert.equal(fs.existsSync(appPath + '.old'), false);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('更新: 指纹不对、没有指纹、版本不新、检查不过, 都不换', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-upd-'));
  const zip = Buffer.from('x');
  const base = { version: '0.1.0', appPath: path.join(tmp, 'Zhixin.app'), tmpDir: path.join(tmp, 'update'), platform: 'darwin', arch: 'arm64', unzip: async (z, d) => fs.mkdirSync(path.join(d, 'Zhixin.app'), { recursive: true }), verify: async () => {} };
  assert.equal(await createUpdater({ ...base, fetch: fakeGitHub(zip, { digest: 'sha256:' + '0'.repeat(64) }) }).check(), null);
  assert.equal(await createUpdater({ ...base, fetch: fakeGitHub(zip, { digest: '' }) }).check(), null);
  assert.equal(await createUpdater({ ...base, fetch: fakeGitHub(zip, { tag: 'v0.1.0' }) }).check(), null);
  assert.equal(await createUpdater({ ...base, fetch: fakeGitHub(zip), verify: async () => { throw new Error('bad'); } }).check(), null);
  assert.equal(await createUpdater({ ...base, fetch: fakeGitHub(zip), platform: 'win32' }).check(), null);
  const u = createUpdater({ ...base, fetch: fakeGitHub(zip) });
  assert.equal(u.applyOnQuit(), false); // 还没下载好
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---- Windows: 真的压缩、解开、用 PowerShell 换 (别的电脑上没有, 跳过) ----
const winOnly = { skip: process.platform !== 'win32' };
const win = require('../src/updater-win.js');

// 假的程序包 app.asar (跟真的一样的格式), 里面只有 package.json
function fakeAsar(pkg) {
  const body = Buffer.from(JSON.stringify(pkg));
  const list = Buffer.from(JSON.stringify({ files: { 'package.json': { size: body.length, offset: '0' } } }));
  const pad = Buffer.alloc((4 - (list.length % 4)) % 4);
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0);
  head.writeUInt32LE(8 + list.length + pad.length, 4);
  head.writeUInt32LE(4 + list.length + pad.length, 8);
  head.writeUInt32LE(list.length, 12);
  return Buffer.concat([head, list, pad, body]);
}
const put = (dir, all) => {
  for (const [name, text] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
};
const fakeApp = (v, more = {}) => ({
  'Zhixin.exe': 'exe ' + v, 'ffmpeg.dll': 'dll ' + v, 'locales/zh-CN.pak': 'zh ' + v,
  'resources/app.asar': fakeAsar({ name: 'zhixin', version: v }), 'resources/wengu/index.html': 'wengu ' + v, ...more,
});
const text = (...p) => fs.readFileSync(path.join(...p), 'utf8');
// 等换文件的小帮手做完: 换好了它把 .zhixin-update 删掉, 没换成就在里面写上原因 (数字)
async function swapped(appPath) {
  const dir = path.join(appPath, '.zhixin-update');
  for (let i = 0; i < 150; i++) {
    if (!fs.existsSync(dir)) return 0;
    if (fs.existsSync(path.join(dir, 'result.txt'))) return Number(text(dir, 'result.txt'));
    await new Promise((r) => setTimeout(r, 100));
  }
  return '15 秒还没做完';
}
// 文件夹名字带中文、空格、方括号, 旁边有用户自己的文件 (有人会直接解压在「下载」里)
function winBox() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-win-'));
  const appPath = path.join(tmp, "下载 [新] it's 100%");
  put(appPath, fakeApp('0.1.0', { 'resources/wengu/old-only.js': '旧的', '我的作业.txt': '别动', 'resources/我的图.png': '别动', 'locales/我的.txt': '别动' }));
  const zipDir = path.join(tmp, 'zip');
  put(zipDir, fakeApp('0.2.0', { 'new.dll': '新加的' }));
  spawnSync('C:\\Windows\\System32\\tar.exe', ['-a', '-cf', '../new.zip', '.'], { cwd: zipDir });
  const zip = fs.readFileSync(path.join(tmp, 'new.zip'));
  const hex = crypto.createHash('sha256').update(zip).digest('hex');
  const fetch = async (u) => (u.includes('api.github.com')
    ? { ok: true, json: async () => ({ tag_name: 'v0.2.0', assets: [{ name: 'Zhixin-0.2.0-win-x64.zip', browser_download_url: 'https://github.com/x/w.zip', digest: 'sha256:' + hex }] }) }
    : { ok: true, arrayBuffer: async () => zip });
  const make = (more = {}) => createUpdater({ fetch, version: '0.1.0', appPath, tmpDir: path.join(appPath, '.zhixin-update'), platform: 'win32', arch: 'x64', canRun: async () => true, ...more });
  const mine = () => [text(appPath, '我的作业.txt'), text(appPath, 'resources', '我的图.png'), text(appPath, 'locales', '我的.txt')].join() === '别动,别动,别动';
  return { tmp, appPath, make, mine, end: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

test('Windows 更新: 下载、解开、检查, 退出后换上新的, 用户自己的文件不动', winOnly, async () => {
  const b = winBox();
  const u = b.make();
  assert.equal(u.applyOnQuit(), false); // 还没下载好
  assert.equal((await u.check())?.version, '0.2.0');
  assert.equal(text(b.appPath, 'Zhixin.exe'), 'exe 0.1.0'); // 没退出就还是旧的
  const running = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1500)']); // 当作还没关掉的知新
  assert.equal(u.applyOnQuit(running.pid), true);
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(text(b.appPath, 'Zhixin.exe'), 'exe 0.1.0'); // 等它真的关了才换
  assert.equal(await swapped(b.appPath), 0);
  assert.equal(text(b.appPath, 'Zhixin.exe'), 'exe 0.2.0');
  assert.equal(text(b.appPath, 'locales', 'zh-CN.pak'), 'zh 0.2.0');
  assert.equal(text(b.appPath, 'resources', 'wengu', 'index.html'), 'wengu 0.2.0');
  assert.equal(fs.existsSync(path.join(b.appPath, 'resources', 'wengu', 'old-only.js')), false);
  assert.equal(text(b.appPath, 'new.dll'), '新加的');
  assert.equal(win.packageOf(path.join(b.appPath, 'resources', 'app.asar')).version, '0.2.0');
  assert.equal(fs.existsSync(path.join(b.appPath, '.zhixin-update')), false); // 收拾干净了
  assert.ok(b.mine());
  b.end();
});

test('Windows 更新: 换到一半出错, 全部换回旧的', winOnly, async () => {
  const b = winBox();
  const u = b.make();
  await u.check();
  // 别的程序占着一个文件 (不许改名): 换不了
  const locked = path.join(b.appPath, 'resources', 'app.asar');
  const hold = spawn('powershell.exe', ['-NoProfile', '-Command', "$f = [IO.File]::Open($env:HOLD, 'Open', 'Read', 'None'); 'ok'; Start-Sleep 60"], { env: { ...process.env, HOLD: locked } });
  await new Promise((r) => hold.stdout.once('data', r));
  assert.equal(u.applyOnQuit(999999), true);
  assert.equal(await swapped(b.appPath), 4);
  hold.kill();
  await new Promise((r) => hold.once('exit', r));
  assert.equal(text(b.appPath, 'Zhixin.exe'), 'exe 0.1.0');
  assert.equal(text(b.appPath, 'ffmpeg.dll'), 'dll 0.1.0');
  assert.equal(text(b.appPath, 'locales', 'zh-CN.pak'), 'zh 0.1.0');
  assert.equal(win.packageOf(locked).version, '0.1.0');
  assert.equal(text(b.appPath, 'resources', 'wengu', 'old-only.js'), '旧的');
  assert.equal(fs.existsSync(path.join(b.appPath, 'new.dll')), false);
  assert.ok(b.mine());
  b.make(); // 下次打开时把没换成的下载清掉
  assert.equal(fs.existsSync(path.join(b.appPath, '.zhixin-update')), false);
  b.end();
});

test('Windows 更新: 不是知新、版本不对、程序改了名字、文件夹不让写, 都不换', winOnly, async () => {
  const b = winBox();
  const dir = path.join(b.tmp, 'other');
  put(dir, fakeApp('0.2.0'));
  await win.check(dir, '0.2.0');
  await assert.rejects(win.check(dir, '0.3.0'));
  put(dir, { 'resources/app.asar': fakeAsar({ name: 'other', version: '0.2.0' }) });
  await assert.rejects(win.check(dir, '0.2.0'));
  let downloads = 0;
  put(b.tmp, { file: '' }); // 上一层是个文件: 建不了文件夹, 跟不让写一样
  const u = b.make({ tmpDir: path.join(b.tmp, 'file', 'update'), unzip: async () => { downloads++; } });
  assert.equal(await u.check(), null);
  assert.equal(downloads, 0);
  const u2 = b.make();
  await u2.check();
  fs.renameSync(path.join(b.appPath, 'Zhixin.exe'), path.join(b.appPath, '浏览器.exe'));
  assert.equal(u2.applyOnQuit(999999), false);
  b.end();
});

test('Windows 更新: 新版本在这台电脑上打不开 (被系统拦下): 不换, 一个星期里不再下载', winOnly, async () => {
  const b = winBox();
  const badFile = path.join(b.tmp, 'bad.json');
  let tried = 0;
  const more = { badFile, canRun: (dir) => { tried++; return win.canRun(dir); } }; // 假的 Zhixin.exe 不是真的程序, 真的打不开
  const u = b.make(more);
  assert.equal(await u.check(), null);
  assert.equal(tried, 1);
  assert.equal(u.applyOnQuit(999999), false);
  assert.equal(text(b.appPath, 'Zhixin.exe'), 'exe 0.1.0');
  assert.equal(await b.make(more).check(), null);
  assert.equal(tried, 1); // 没有再下载、再试
  fs.writeFileSync(badFile, JSON.stringify({ ...JSON.parse(text(badFile)), at: Date.now() - 8 * 24 * 3600 * 1000 }));
  await b.make(more).check();
  assert.equal(tried, 2); // 过了一个星期再试一次
  b.end();
});
