// 下载的文件打上「从网上下载的」记号, 像 Chrome、Safari 那样:
// 苹果电脑上是 com.apple.quarantine (打开下载的程序时系统先检查、问一句), Windows 上是 Zone.Identifier (网上来的)。
// 不写从哪个网址下的 (无痕窗口下的也一样, 不留痕迹)。
const fs = require('node:fs');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');

// 0081: 下载来的 (跟 Chrome 一样); 时间是十六进制的秒; 然后是哪个程序下的、一个编号
const macValue = (now = Date.now(), id = crypto.randomUUID().toUpperCase()) =>
  `0081;${Math.floor(now / 1000).toString(16)};Zhixin;${id}`;

const WIN_ZONE = '[ZoneTransfer]\r\nZoneId=3\r\n';

// 打上记号; 打不上 (文件被挪走了、不是苹果的文件系统) 就算了, 不耽误下载
function mark(file, platform = process.platform) {
  return new Promise((done) => {
    if (platform === 'darwin') {
      execFile('/usr/bin/xattr', ['-w', 'com.apple.quarantine', macValue(), file], () => done());
    } else if (platform === 'win32') {
      fs.writeFile(file + ':Zone.Identifier', WIN_ZONE, () => done());
    } else {
      done();
    }
  });
}

module.exports = { mark, macValue, WIN_ZONE };
