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

// ---- 网桥 (被封的地方连 Tor 网络用; 像 Tor 浏览器、Brave 的设置): 内置的 obfs4 / Snowflake / meek, 或者自己填的 ----
// 内置网桥和怎么开 lyrebird (负责伪装的小程序) 都照 Tor Expert Bundle 自带的 pt_config.json (跟 Tor 浏览器同一份)。
const BRIDGE_MODES = ['off', 'obfs4', 'snowflake', 'meek', 'custom'];
const SAFE_LINE = /^[\w .:=,/+\-[\]@?&%~]+$/; // 自己填的网桥只收一行一个、普通的字 (不让夹带别的设置)
function customBridges(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim().replace(/^bridge\s+/i, '')).filter((l) => l && l.length <= 2000 && SAFE_LINE.test(l)).slice(0, 50);
}
// 写进 torrc 的字 (没开网桥就是空的); pt: pt_config.json 读出来的; ptDir: lyrebird 那个文件夹 (相对 tor 程序所在的文件夹, 路径里有空格也不怕)
function torrcText(cfg, pt, ptDir = 'pluggable_transports/') {
  const mode = BRIDGE_MODES.includes(cfg?.mode) ? cfg.mode : 'off';
  if (mode === 'off' || !pt?.pluggableTransports) return '';
  const lines = mode === 'custom' ? customBridges(cfg.custom) : [].concat(pt.bridges?.[mode] || []).filter((l) => typeof l === 'string' && SAFE_LINE.test(l));
  if (!lines.length) return '';
  const plugins = Object.values(pt.pluggableTransports).filter((l) => typeof l === 'string' && l.startsWith('ClientTransportPlugin ')).map((l) => l.replaceAll('${pt_path}', ptDir));
  return ['UseBridges 1', ...plugins, ...lines.map((l) => 'Bridge ' + l)].join('\n') + '\n';
}

// tor 打出来的一行 → 连上了百分之几
const bootPct = (line) => {
  const m = /Bootstrapped (\d+)%/.exec(line);
  return m ? Number(m[1]) : null;
};

/**
 * dir: 放 tor 程序和它的资料的文件夹; fetch: 下载用的 (主程序给的); onState: 状态变了告诉主程序
 * command: 测试时换成假的 tor (给它端口, 返回 [程序, 参数, 选项])
 */
function createTor({ dir, fetch, onState = () => {}, command = null, bridges = () => null, platform = `${process.platform}-${process.arch}` }) {
  let state = { status: 'idle', pct: 0 }; // idle / download / start / ready / error
  let proc = null;
  let port = null;
  let cport = null; // tor 的控制端口 (换新线路用; 只认这次开的 tor 写的钥匙文件)
  let starting = null;
  let gen = 0; // 每次开、每次停加一: 停了以后还没开完的那次作废 (不再改状态、不再停新开的)
  let downloading = null; // 正在下载 (停了再开不重复下载)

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

  function run(my) {
    return new Promise((resolve, reject) => {
      set({ status: 'start', pct: 0 });
      const data = path.join(dir, 'data');
      fs.mkdirSync(data, { recursive: true });
      const cookieFile = path.join(data, 'control_auth_cookie');
      // 网桥写进自己的 torrc (没开就是空的)
      const torrc = path.join(dir, 'torrc');
      let pt = null;
      try {
        pt = JSON.parse(fs.readFileSync(path.join(binDir, 'tor', 'pluggable_transports', 'pt_config.json'), 'utf8'));
      } catch {
        // 没有 (测试时)
      }
      fs.writeFileSync(torrc, torrcText(bridges(), pt));
      const [cmd, args, opts] = command ? command(port, { controlPort: cport, cookieFile, torrc }) : [exe, [
        '--ignore-missing-torrc', '-f', torrc, // 不读系统里别处的设置
        '--DataDirectory', data,
        '--SocksPort', `127.0.0.1:${port}`,
        '--ControlPort', `127.0.0.1:${cport}`, // 换新线路时跟它说 (SIGNAL NEWNYM)
        '--CookieAuthentication', '1', // 要先交钥匙文件里的字才听 (钥匙文件只有这台电脑上的这个用户读得到)
        '--CookieAuthFile', cookieFile,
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
        if (my === gen) stop(false); // 作废了的那次 (已经停了, 可能又开了新的) 别去停新的; 自己连不上: 关掉 tor, 这次不算作废 (要报连不上)
        reject(e);
      };
      p.stdout.on('data', (d) => {
        buf += d.toString();
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          const pct = bootPct(line);
          if (pct == null || done || my !== gen) continue;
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
    const my = ++gen;
    const alive = () => {
      if (my !== gen) throw new Error('停了');
    };
    const job = (async () => {
      try {
        if (!command) {
          downloading = downloading || download().finally(() => { downloading = null; });
          await downloading;
          alive();
        }
        const sp = port || (await freePort());
        alive();
        port = sp;
        const cp = await freePort();
        alive();
        cport = cp;
        await run(my);
        alive();
        set({ status: 'ready', pct: 100, error: null });
        return port;
      } catch (e) {
        if (my === gen) set({ status: 'error', error: String(e.message || e) });
        throw e;
      } finally {
        if (starting === job) starting = null;
      }
    })();
    starting = job;
    return job;
  }

  function stop(cancel = true) {
    if (cancel) { // 外面叫停: 正在连的那次作废
      gen++;
      starting = null;
    }
    const p = proc;
    proc = null;
    port = null;
    cport = null;
    if (p && p.exitCode == null) p.kill();
    if (state.status !== 'error') set({ status: 'idle', pct: 0 });
  }

  // 先定好端口 (Tor 窗口的网页从一开始就只走这个端口; tor 还没开时打不开, 不会绕过去直连)
  async function portNow() {
    port = port || (await freePort());
    return port;
  }

  // 换一条新线路 (像 Tor 浏览器): 让 tor 以后的新连接都用新的线路 (SIGNAL NEWNYM); 已经连着的要主程序断掉
  function newCircuit() {
    if (state.status !== 'ready' || !proc || !cport) return Promise.resolve(false);
    const cookieFile = path.join(dir, 'data', 'control_auth_cookie');
    return new Promise((resolve) => {
      let cookie;
      try {
        cookie = fs.readFileSync(cookieFile);
      } catch {
        return resolve(false);
      }
      const c = net.connect(cport, '127.0.0.1');
      const steps = [`AUTHENTICATE ${cookie.toString('hex')}`, 'SIGNAL NEWNYM', 'QUIT'];
      let buf = '';
      let ok = 0;
      const end = (r) => {
        clearTimeout(timer);
        c.destroy();
        resolve(r);
      };
      const timer = setTimeout(() => end(false), 5000);
      c.on('error', () => end(false));
      c.on('connect', () => c.write(steps[0] + '\r\n'));
      c.on('data', (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf('\r\n')) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 2);
          if (!line.startsWith('250 ')) return end(false); // 钥匙不对、不认这个命令
          ok++;
          if (ok === 2) return end(true); // 换好了 (QUIT 不用等)
          c.write(steps[ok] + '\r\n');
        }
      });
    });
  }

  return { start, stop, portNow, newCircuit, state: () => state, running: () => !!proc };
}

module.exports = createTor;
module.exports.bootPct = bootPct;
module.exports.torrcText = torrcText;
module.exports.customBridges = customBridges;
module.exports.BRIDGE_MODES = BRIDGE_MODES;
module.exports.BUNDLES = BUNDLES;
module.exports.VERSION = VERSION;
