const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { mark, macValue, WIN_ZONE } = require('../src/quarantine.js');

test('下载记号: 苹果的写法跟 Chrome 一样, 不带网址', () => {
  const v = macValue(Date.UTC(2026, 11, 13), 'ABC');
  assert.equal(v, `0081;${(Date.UTC(2026, 11, 13) / 1000).toString(16)};Zhixin;ABC`);
  assert.match(macValue(), /^0081;[0-9a-f]+;Zhixin;[0-9A-F-]{36}$/);
  assert.equal(WIN_ZONE, '[ZoneTransfer]\r\nZoneId=3\r\n');
});

test('下载记号: 真的打在文件上 (苹果电脑)', { skip: process.platform !== 'darwin' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-qtn-'));
  try {
    const f = path.join(dir, '下载 的.command');
    fs.writeFileSync(f, 'echo hi\n');
    await mark(f);
    const got = execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', f], { encoding: 'utf8' }).trim();
    assert.match(got, /^0081;[0-9a-f]+;Zhixin;/);
    await mark(path.join(dir, '没有这个文件')); // 打不上也不出错
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
