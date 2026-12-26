const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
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
  assert.equal(pickAsset(rel, 'win32', 'x64'), null);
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
  // 换上新的靠 /bin/sh, Windows 上没有 (那边的自动更新也还没做), 只测上面那半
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
