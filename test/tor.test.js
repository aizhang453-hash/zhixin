// tor.js 换一条新线路: 用假的 tor (test/fake-tor.js, 不连任何网络) 的控制端口试
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const createTor = require('../src/tor.js');

test('换一条新线路: 交了钥匙才换; 钥匙不对、没开都不换', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-tor-'));
  const log = path.join(dir, 'log.txt');
  fs.writeFileSync(log, '');
  const tor = createTor({
    dir,
    fetch: null,
    command: (port, c) => [process.execPath, [path.join(__dirname, 'fake-tor.js'), String(port), '9', log, 'ok', String(c.controlPort), c.cookieFile], {}],
  });
  try {
    assert.strictEqual(await tor.newCircuit(), false); // 还没开
    await tor.start();
    for (let i = 0; i < 50 && !fs.existsSync(path.join(dir, 'data', 'control_auth_cookie')); i++) await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(await tor.newCircuit(), true);
    assert.deepStrictEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), ['NEWNYM']);
    fs.writeFileSync(path.join(dir, 'data', 'control_auth_cookie'), Buffer.alloc(32)); // 钥匙不对
    assert.strictEqual(await tor.newCircuit(), false);
    assert.strictEqual(fs.readFileSync(log, 'utf8').trim().split('\n').length, 1);
  } finally {
    tor.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('网桥写进 torrc: 内置的照 pt_config.json, 自己填的只收普通的一行一个', () => {
  const { torrcText, customBridges } = createTor;
  const pt = {
    pluggableTransports: {
      lyrebird: 'ClientTransportPlugin meek_lite,obfs2,obfs3,obfs4,scramblesuit,webtunnel exec ${pt_path}lyrebird',
      snowflake: 'ClientTransportPlugin snowflake exec ${pt_path}lyrebird',
    },
    bridges: { obfs4: ['obfs4 192.0.2.1:443 AAAA cert=x+y/z= iat-mode=0'], snowflake: ['snowflake 192.0.2.3:80 BBBB fingerprint=BBBB url=https://a.example/ fronts=b.example,c.example'] },
  };
  assert.strictEqual(torrcText({ mode: 'off' }, pt), '');
  assert.strictEqual(torrcText(null, pt), '');
  assert.strictEqual(torrcText({ mode: 'obfs4' }, null), ''); // 没有 pt_config.json
  assert.strictEqual(torrcText({ mode: 'obfs4' }, pt), [
    'UseBridges 1',
    'ClientTransportPlugin meek_lite,obfs2,obfs3,obfs4,scramblesuit,webtunnel exec pluggable_transports/lyrebird',
    'ClientTransportPlugin snowflake exec pluggable_transports/lyrebird',
    'Bridge obfs4 192.0.2.1:443 AAAA cert=x+y/z= iat-mode=0',
  ].join('\n') + '\n');
  assert.match(torrcText({ mode: 'snowflake' }, pt), /\nBridge snowflake 192\.0\.2\.3:80 BBBB .*fronts=b\.example,c\.example\n$/);
  assert.strictEqual(torrcText({ mode: 'meek' }, pt), ''); // 这份里没有 meek
  // 自己填: 「Bridge 」开头的去掉, 空行不要, 夹带别的设置的字不收
  assert.deepStrictEqual(customBridges('Bridge obfs4 1.2.3.4:443 FP cert=a iat-mode=0\n\n  5.6.7.8:9001 FP2  \nobfs4 1.1.1.1:1 x\u0000\nobfs4 2.2.2.2:2 "x"'), [
    'obfs4 1.2.3.4:443 FP cert=a iat-mode=0', '5.6.7.8:9001 FP2',
  ]);
  const t = torrcText({ mode: 'custom', custom: 'obfs4 1.2.3.4:443 FP cert=a iat-mode=0\nControlPort 9051\n' }, pt);
  assert.ok(t.includes('Bridge obfs4 1.2.3.4:443 FP cert=a iat-mode=0\n') && t.includes('Bridge ControlPort 9051\n') && !/^ControlPort/m.test(t));
  assert.strictEqual(torrcText({ mode: 'custom', custom: '' }, pt), '');
});

test('连到一半停了再开: 用新的设置, 旧的那次不去停新的、不报错', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-tor-'));
  const log = path.join(dir, 'log.txt');
  fs.writeFileSync(log, '');
  let cfg = { mode: 'custom', custom: '' };
  const states = [];
  const ptDir = path.join(dir, createTor.VERSION, 'tor', 'pluggable_transports'); // 假的自带设置 (真的在 Tor 压缩包里)
  fs.mkdirSync(ptDir, { recursive: true });
  fs.writeFileSync(path.join(ptDir, 'pt_config.json'), JSON.stringify({ pluggableTransports: { lyrebird: 'ClientTransportPlugin obfs4 exec ${pt_path}lyrebird' } }));
  const tor = createTor({
    dir,
    fetch: null,
    bridges: () => cfg,
    onState: (s) => states.push(s.status),
    command: (port, c) => [process.execPath, [path.join(__dirname, 'fake-tor.js'), String(port), '9', log, 'ok', String(c.controlPort), c.cookieFile], {}],
  });
  try {
    const first = tor.start().catch((e) => e);
    cfg = { mode: 'custom', custom: 'obfs4 198.51.100.7:443 CCCC cert=y iat-mode=0' };
    tor.stop();
    const port = await tor.start();
    assert.ok(port > 0);
    const f1 = await first;
    assert.ok(f1 instanceof Error, String(f1)); // 旧的那次作废了
    await new Promise((r) => setTimeout(r, 200));
    assert.strictEqual(tor.state().status, 'ready');
    assert.ok(tor.running());
    assert.ok(fs.readFileSync(path.join(dir, 'torrc'), 'utf8').includes('Bridge obfs4 198.51.100.7:443'));
    assert.ok(!states.includes('error'), states.join());
  } finally {
    tor.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('连不上: 报连不上 (不是停了)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-tor-'));
  const log = path.join(dir, 'log.txt');
  fs.writeFileSync(log, '');
  const tor = createTor({
    dir,
    fetch: null,
    command: (port, c) => [process.execPath, [path.join(__dirname, 'fake-tor.js'), String(port), '9', log, 'fail', String(c.controlPort), c.cookieFile], {}],
  });
  try {
    await assert.rejects(tor.start());
    assert.strictEqual(tor.state().status, 'error');
    assert.ok(!tor.running());
  } finally {
    tor.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
