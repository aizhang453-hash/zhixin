const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createDanger, parseHosts } = require('../src/danger.js');

test('危险网站: 读名单、查网址 (上一级在名单上也算)、仍然访问', () => {
  assert.deepEqual(parseHosts('# 注释\n0.0.0.0 Evil.example\n0.0.0.0 localhost\nfoo\n127.0.0.1 b.test\n'), ['evil.example', 'b.test']);
  const d = createDanger();
  d.use({ malware: ['bad.example'], phishing: ['phish.example'] });
  assert.equal(d.check('https://bad.example/x'), 'malware');
  assert.equal(d.check('http://a.b.bad.example/'), 'malware');
  assert.equal(d.check('https://PHISH.example./login'), 'phishing');
  assert.equal(d.check('https://notbad.example/'), null);
  assert.equal(d.check('https://example/'), null);
  assert.equal(d.check('file:///bad.example'), null);
  assert.equal(d.check('不是网址'), null);
  d.allow('https://phish.example/other');
  assert.equal(d.check('https://phish.example/login'), null);
});

test('危险网站: 从网上拿名单, 存起来; 拿不到就留着旧的', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-danger-')), 'danger.json');
  const many = (name) => Array.from({ length: 150 }, (_, i) => `0.0.0.0 ${name}${i}.example`).join('\n');
  let calls = [];
  const fetch = async (u) => {
    calls.push(u);
    if (u.includes('gitlab')) throw new Error('down'); // 第一个地址坏了, 用备用的
    return { ok: true, text: async () => many(u.includes('phishing') ? 'p' : 'm') };
  };
  const d = createDanger({ file, fetch, now: () => 1000 });
  await d.refresh();
  assert.equal(d.check('https://p3.example/'), 'phishing');
  assert.equal(d.check('https://m3.example/'), 'malware');
  assert.equal(calls.length, 4);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.phishing.length, 150);
  const broken = createDanger({ file, fetch: async () => ({ ok: true, text: async () => '0.0.0.0 x.example' }), now: () => 1000 });
  broken.use(saved);
  await broken.refresh();
  assert.equal(broken.check('https://p3.example/'), 'phishing'); // 太少的不要
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
});
