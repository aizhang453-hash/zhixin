// 测试用的假 tor (dev-shot 里的 Tor 窗口检查用): 不连任何网络。
// 开一个本机的 SOCKS5 代理, 不管要去哪个网站都转到测试自己的本机网页服务器, 去过哪里记进文件; 像 tor 那样打出「Bootstrapped N%」。
// 用法: 程序 fake-tor.js 端口 网页服务器端口 记录文件 [fail|ok] [控制端口 钥匙文件]
// 给了控制端口: 像 tor 那样写一个钥匙文件, 控制端口只认交了钥匙的 (AUTHENTICATE 十六进制), 「SIGNAL NEWNYM」记成一行 NEWNYM
const net = require('net');
const fs = require('fs');
const crypto = require('crypto');

const [port, target, logFile, mode, cport, cookieFile] = process.argv.slice(2);
if (mode === 'fail') {
  console.log('[err] 假的连不上');
  process.exit(1);
}
const srv = net.createServer((c) => {
  c.on('error', () => {});
  c.once('data', (hello) => {
    if (hello[0] !== 5) return c.destroy();
    c.write(Buffer.from([5, 0])); // 不用密码
    c.once('data', (req) => {
      let host;
      let off;
      if (req[3] === 3) { // 给的是网站名字 (要 tor 那边查地址)
        host = req.subarray(5, 5 + req[4]).toString();
        off = 5 + req[4];
      } else if (req[3] === 1) {
        host = [...req.subarray(4, 8)].join('.');
        off = 8;
      } else {
        host = 'ipv6';
        off = 20;
      }
      fs.appendFileSync(logFile, `${host}:${req.readUInt16BE(off)}\n`);
      const up = net.connect(Number(target), '127.0.0.1', () => {
        c.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
        c.pipe(up);
        up.pipe(c);
      });
      up.on('error', () => c.destroy());
    });
  });
});
if (Number(cport) > 0 && cookieFile) {
  const cookie = crypto.randomBytes(32);
  fs.writeFileSync(cookieFile, cookie);
  net.createServer((c) => {
    c.on('error', () => {});
    let authed = false;
    let buf = '';
    c.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (line.startsWith('AUTHENTICATE ')) {
          authed = line.slice(13) === cookie.toString('hex');
          c.write(authed ? '250 OK\r\n' : '515 Authentication failed\r\n');
        } else if (!authed) {
          c.write('514 Authentication required.\r\n');
        } else if (line === 'SIGNAL NEWNYM') {
          fs.appendFileSync(logFile, 'NEWNYM\n');
          c.write('250 OK\r\n');
        } else if (line === 'QUIT') {
          c.end('250 closing connection\r\n');
        } else {
          c.write('510 Unrecognized command\r\n');
        }
      }
    });
  }).listen(Number(cport), '127.0.0.1');
}
srv.listen(Number(port), '127.0.0.1', async () => {
  for (const p of [5, 50, 90, 100]) {
    await new Promise((r) => setTimeout(r, 200));
    console.log(`Dec 12 00:00:00.000 [notice] Bootstrapped ${p}% (test): 假的`);
  }
});
