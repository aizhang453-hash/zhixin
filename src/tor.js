// Tor 窗口用的 tor 程序 (像 Brave 的「Tor 无痕窗口」): 网页经过 Tor 网络 (三台志愿者的电脑转一圈) 再出去, 网站看不到你的 IP, 能开 .onion 网站。
// 程序从 Tor 官方下载 (Tor Expert Bundle, 固定版本; 指纹是官方的 sha256sums-signed-build.txt 里的, 那个文件对过 Tor 浏览器开发者的签名),
// 第一次开 Tor 窗口时下载解开, 放在资料夹里; 开着 Tor 窗口时跑, 全关了就停。
// 只换路, 不防指纹 (网站还能靠屏幕、字体这些认出是同一台电脑), 这一点跟用户说过。
const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const VERSION = '16.0.4';
const BUNDLES = {
  'darwin-arm64': ['tor-expert-bundle-macos-aarch64-16.0.4.tar.gz', 'cad68d130daeaa24a10a6dd3c42174f5c20cbc0a91e84a9e0a88422fafebf0c8'],
  'darwin-x64': ['tor-expert-bundle-macos-x86_64-16.0.4.tar.gz', 'ef8d2b4e251b4649816caccac4b1006c0b44aa1d61ee7f08f3e10bb7724a6fd0'],
  'win32-x64': ['tor-expert-bundle-windows-x86_64-16.0.4.tar.gz', 'a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9'],
};
// archive 那边的地址不会删 (dist 那边只留最新的)
const BASE = `https://archive.torproject.org/tor-package-archive/torbrowser/${VERSION}/`;
const MAX_BYTES = 80 * 1024 * 1024;
const BOOT_MS = 120 * 1000;

// 找一个空着的本机端口给 tor 的 SOCKS 用
const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => {
    const { port } = srv.address();
    srv.close(() => resolve(port));
  });
});

// tor 打出来的一行 → 连上了百分之几
const bootPct = (line) => {
  const m = /Bootstrapped (\d+)%/.exec(line);
  return m ? Number(m[1]) : null;
};

/**
 * dir: 放 tor 程序和它的资料的文件夹; fetch: 下载用的 (主程序给的); onState: 状态变了告诉主程序
 * command: 测试时换成假的 tor (给它端口, 返回 [程序, 参数, 选项])
 */
function createTor({ dir, fetch, onState = () => {}, command = null, platform = `${process.platform}-${process.arch}` }) {
  let state = { status: 'idle', pct: 0 }; // idle / download / start / ready / error
  let proc = null;
  let port = null;
  let starting = null;

  const set = (s) => {
    state = { ...state, ...s };
    onState(state);
  };
  const binDir = path.join(dir, VERSION);
  const exe = path.join(binDir, 'tor', process.platform === 'win32' ? 'tor.exe' : 'tor');

  async function download() {
    const b = BUNDLES[platform];
    if (!b) throw new Error('这个系统没有 Tor');
    if (fs.existsSync(exe)) return;
    set({ status: 'download', pct: 0 });
    const res = await fetch(BASE + b[0]);
    if (!res.ok) throw new Error('下载不了 ' + res.status);
    const total = Number(res.headers.get('content-length')) || 0;
    const chunks = [];
    let got = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (got > MAX_BYTES) throw new Error('文件太大');
      chunks.push(Buffer.from(value));
      if (total) set({ pct: Math.round((got / total) * 100) });
    }
    const buf = Buffer.concat(chunks);
    if (crypto.createHash('sha256').update(buf).digest('hex') !== b[1]) throw new Error('指纹对不上');
    const tmp = binDir + '.tmp';
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    const file = path.join(tmp, b[0]);
    fs.writeFileSync(file, buf);
    await new Promise((resolve, reject) => execFile('tar', ['-xzf', file, '-C', tmp], (e) => (e ? reject(e) : resolve())));
    fs.rmSync(file, { force: true });
    fs.rmSync(binDir, { recursive: true, force: true });
    fs.renameSync(tmp, binDir);
    // 旧版本的删掉
    for (const name of fs.readdirSync(dir)) if (/^\d+\.\d/.test(name) && name !== VERSION) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
  }

  function run() {
    return new Promise((resolve, reject) => {
      set({ status: 'start', pct: 0 });
      const data = path.join(dir, 'data');
      fs.mkdirSync(data, { recursive: true });
      const [cmd, args, opts] = command ? command(port) : [exe, [
        '--ignore-missing-torrc', '-f', path.join(dir, 'torrc'), // 不读系统里别处的设置
        '--DataDirectory', data,
        '--SocksPort', `127.0.0.1:${port}`,
        '--GeoIPFile', path.join(binDir, 'data', 'geoip'),
        '--GeoIPv6File', path.join(binDir, 'data', 'geoip6'),
        '--ClientOnly', '1',
        '--AvoidDiskWrites', '1',
        '--Log', 'notice stdout',
        '__OwningControllerProcess', String(process.pid), // 知新没了它也跟着退出
      ], { cwd: path.dirname(exe), windowsHide: true }];
      const p = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
      proc = p;
      let buf = '';
      let done = false;
      const timer = setTimeout(() => fail(new Error('连不上')), BOOT_MS);
      const fail = (e) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        stop();
        reject(e);
      };
      p.stdout.on('data', (d) => {
        buf += d.toString();
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          const pct = bootPct(line);
          if (pct == null || done) continue;
          set({ pct });
          if (pct >= 100) {
            done = true;
            clearTimeout(timer);
            resolve();
          }
        }
      });
      p.on('error', fail);
      p.on('exit', () => {
        if (proc === p) proc = null;
        if (!done) fail(new Error('tor 退出了'));
        else if (state.status === 'ready') set({ status: 'idle', pct: 0 }); // 跑着跑着没了
      });
    });
  }

  // 要用 Tor 时: 下载 (第一次)、开起来、等连上; 已经在连就等同一个
  function start() {
    if (state.status === 'ready' && proc) return Promise.resolve(port);
    if (starting) return starting;
    starting = (async () => {
      try {
        if (!command) await download();
        port = port || (await freePort());
        await run();
        set({ status: 'ready', pct: 100, error: null });
        return port;
      } catch (e) {
        set({ status: 'error', error: String(e.message || e) });
        throw e;
      } finally {
        starting = null;
      }
    })();
    return starting;
  }

  function stop() {
    const p = proc;
    proc = null;
    port = null;
    if (p && p.exitCode == null) p.kill();
    if (state.status !== 'error') set({ status: 'idle', pct: 0 });
  }

  // 先定好端口 (Tor 窗口的网页从一开始就只走这个端口; tor 还没开时打不开, 不会绕过去直连)
  async function portNow() {
    port = port || (await freePort());
    return port;
  }

  return { start, stop, portNow, state: () => state, running: () => !!proc };
}

module.exports = createTor;
module.exports.bootPct = bootPct;
module.exports.BUNDLES = BUNDLES;
module.exports.VERSION = VERSION;
