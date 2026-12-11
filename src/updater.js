// 自动更新 (苹果电脑): 去 GitHub 上 zhixin 的发布页看有没有新版本, 有就在后台下载、解开、检查好,
// 等你退出程序时换上新的, 下次打开就是新版本。Windows 上还没做。
// 发布页上要有「Zhixin-版本-mac-arm64.zip」(scripts/release-mac.sh 做的)。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile, spawn } = require('node:child_process');

const REPO = 'aizhang453-hash/zhixin';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const APP_ID = 'io.github.aizhang453-hash.zhixin';

// a 比 b 新吗 ('1.2.10' 比 '1.2.9' 新)
function newer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  if (pa.length !== 3 || pb.length !== 3 || [...pa, ...pb].some((n) => !Number.isInteger(n) || n < 0)) return false;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i];
  return false;
}

// 发布页上这台电脑用的那个文件
function pickAsset(release, platform = process.platform, arch = process.arch) {
  if (platform !== 'darwin') return null;
  const want = new RegExp(`^Zhixin-\\d+\\.\\d+\\.\\d+-mac-${arch}\\.zip$`);
  return (release?.assets || []).find((a) => want.test(a.name) && /^https:\/\//.test(a.browser_download_url)) || null;
}

const run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { timeout: 120000 }, (err, stdout) => (err ? reject(err) : resolve(String(stdout).trim())));
});

// 解开的程序: 是知新、版本对、签名没坏
async function checkApp(app, version) {
  const plist = path.join(app, 'Contents', 'Info.plist');
  const id = await run('/usr/bin/plutil', ['-extract', 'CFBundleIdentifier', 'raw', plist]);
  const v = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', plist]);
  if (id !== APP_ID || v !== version) throw new Error('not ours');
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
}

function createUpdater({ fetch, version, appPath, tmpDir, platform = process.platform, arch = process.arch,
  unzip = (zip, dir) => run('/usr/bin/ditto', ['-x', '-k', zip, dir]), verify = checkApp, log = () => {} }) {
  let staged = null; // { version, app }: 下载好、检查好的新版本
  let busy = false;
  // 上次换完新版留下的空文件夹、没换成的旧下载, 打开时清掉 (要的话会重新下载)
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}

  async function check() {
    if (busy || platform !== 'darwin') return null;
    busy = true;
    try {
      const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Zhixin' } });
      if (!r.ok) return null;
      const rel = await r.json();
      const v = String(rel?.tag_name || '').replace(/^v/, '');
      if (rel?.draft || rel?.prerelease || !newer(v, version) || staged?.version === v) return staged;
      const asset = pickAsset(rel, platform, arch);
      const want = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest || '')?.[1];
      if (!asset || !want) return null; // 没有指纹的不要
      const dir = path.join(tmpDir, 'zhixin-update-' + v);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const d = await fetch(asset.browser_download_url, { headers: { 'User-Agent': 'Zhixin' } });
      if (!d.ok) return null;
      const buf = Buffer.from(await d.arrayBuffer());
      if (crypto.createHash('sha256').update(buf).digest('hex') !== want) throw new Error('digest');
      const zip = path.join(dir, 'update.zip');
      fs.writeFileSync(zip, buf);
      await unzip(zip, path.join(dir, 'x'));
      const app = path.join(dir, 'x', 'Zhixin.app');
      await verify(app, v);
      fs.rmSync(zip, { force: true });
      staged = { version: v, app };
      log('新版本下载好了', v);
      return staged;
    } catch (e) {
      log('更新没成功', e.message);
      return null;
    } finally {
      busy = false;
    }
  }

  // 退出时: 另开一个小程序, 等知新真的关了再把新的换上去 (换不了就还是旧的)
  function applyOnQuit(pid = process.pid) {
    if (!staged || !appPath || !appPath.endsWith('.app') || appPath.includes('/AppTranslocation/')) return false;
    try {
      fs.accessSync(path.dirname(appPath), fs.constants.W_OK);
      fs.accessSync(appPath, fs.constants.W_OK);
    } catch {
      return false;
    }
    const script = 'while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; '
      + 'rm -rf "$2.old"; mv "$2" "$2.old" && { mv "$3" "$2" && rm -rf "$2.old" || mv "$2.old" "$2"; }';
    const p = spawn('/bin/sh', ['-c', script, 'sh', String(pid), appPath, staged.app], { detached: true, stdio: 'ignore' });
    p.unref();
    staged = null;
    return true;
  }

  return { check, applyOnQuit, staged: () => staged };
}

module.exports = { createUpdater, newer, pickAsset, APP_ID };
