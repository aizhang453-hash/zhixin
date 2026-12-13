const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');
const { pickModels, route, languages, filterOk, createTranslator } = require('../src/translate.js');

const rec = (fromLang, toLang, version, fileType, filter = '', name = fileType + '.bin') =>
  ({ fromLang, toLang, version, fileType, filter_expression: filter, name, attachment: { location: `x/${fromLang}${toLang}${version}${fileType}`, hash: `${fromLang}${toLang}${version}${fileType}`, size: 10 } });
const set = (f, t, v, filter, vocabs = ['vocab']) => ['model', 'lex', ...vocabs].map((x) => rec(f, t, v, x, filter));

test('翻译模型: 挑电脑正式版能用的最新一版', () => {
  assert.equal(filterOk('', 'Darwin'), true);
  assert.equal(filterOk("env.appinfo.OS == 'Android'", 'Darwin'), false);
  assert.equal(filterOk("env.appinfo.OS != 'Android' || env.channel != 'release'", 'Darwin'), true);
  assert.equal(filterOk("env.channel == 'default' || env.channel == 'nightly'", 'Darwin'), false);
  assert.equal(filterOk('something.weird()', 'Darwin'), false);
  const records = [
    ...set('en', 'zh-Hans', '2.0', "env.appinfo.OS != 'Android' || env.channel != 'release'", ['srcvocab', 'trgvocab']),
    ...set('en', 'zh-Hans', '2.2', '', ['srcvocab', 'trgvocab']),
    ...set('en', 'zh-Hans', '2.1', "env.appinfo.OS == 'Android'", ['srcvocab', 'trgvocab']),
    ...set('en', 'zh-Hans', '2.3a1', ''),
    ...set('en', 'zh-Hans', '3.0', ''), // 新引擎才能用
    ...set('ja', 'en', '2.0', ''),
    rec('fr', 'en', '1.0', 'model'), // 缺词表, 不算
  ];
  const m = pickModels(records, 'Darwin');
  assert.deepEqual(Object.keys(m).sort(), ['en-zh-Hans', 'ja-en']);
  assert.equal(m['en-zh-Hans'].v.join('.'), '2.2');
  assert.deepEqual(Object.keys(m['en-zh-Hans'].files).sort(), ['lex', 'model', 'srcvocab', 'trgvocab']);
  assert.equal(route(m, 'en', 'zh-Hans').length, 1);
  assert.deepEqual(route(m, 'ja', 'zh-Hans').map((x) => `${x.from}-${x.to}`), ['ja-en', 'en-zh-Hans']); // 经过英语
  assert.equal(route(m, 'zh-Hans', 'ja'), null);
  assert.equal(route(m, 'en', 'en'), null);
  assert.deepEqual(languages(m), { from: ['en', 'ja'], to: ['en', 'zh-Hans'] });
});

test('翻译模型: 下载对指纹; 指纹不对不留', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-tr-'));
  const crypto = require('crypto');
  const body = Buffer.from('模型');
  const good = crypto.createHash('sha256').update(body).digest('hex');
  const records = [{ fromLang: 'en', toLang: 'fr', version: '1.0', fileType: 'model', name: 'm', filter_expression: '', attachment: { location: 'm', hash: good, size: body.length } },
    { fromLang: 'en', toLang: 'fr', version: '1.0', fileType: 'vocab', name: 'v', filter_expression: '', attachment: { location: 'v', hash: '0'.repeat(64), size: 1 } }];
  const fetch = async (u) => {
    if (u.includes('firefox.settings')) return { ok: true, json: async () => ({ data: records }) };
    const b = u.endsWith('/m') ? body : Buffer.from('x');
    return { ok: true, body: new Blob([b]).stream() };
  };
  const t = createTranslator({ dir, fetch, fork: () => { throw new Error('no'); }, os: 'Darwin' });
  await assert.rejects(t.prepare('en', 'fr'), /hash/); // 引擎的 wasm 或词表指纹不对
  assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.part')), false);
  assert.ok(fs.existsSync(path.join(dir, 'models.json')));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('翻译模型: 给了别的下载路 (Tor 窗口里走 Tor), 清单和文件都从那条路下, 不碰平常的', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zhixin-tr-'));
  const records = [{ fromLang: 'en', toLang: 'fr', version: '1.0', fileType: 'model', name: 'm', filter_expression: '', attachment: { location: 'm', hash: '0'.repeat(64), size: 1 } },
    { fromLang: 'en', toLang: 'fr', version: '1.0', fileType: 'vocab', name: 'v', filter_expression: '', attachment: { location: 'v', hash: '0'.repeat(64), size: 1 } }];
  const plain = [];
  const viaTor = [];
  const answer = (u) => (u.includes('firefox.settings') ? { ok: true, json: async () => ({ data: records }) } : { ok: true, body: new Blob([Buffer.from('x')]).stream() });
  const t = createTranslator({ dir, fetch: async (u) => { plain.push(u); return answer(u); }, fork: () => { throw new Error('no'); }, os: 'Darwin' });
  await assert.rejects(t.prepare('en', 'fr', null, async (u) => { viaTor.push(u); return answer(u); }), /hash/);
  assert.equal(plain.length, 0);
  assert.ok(viaTor.some((u) => u.includes('firefox.settings')) && viaTor.length >= 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

// 真的翻一句 (要先有下载好的引擎和模型: ZHIXIN_TR_FILES=放 bergamot.wasm、model、lex、srcvocab、trgvocab 的文件夹)
test('翻译引擎: 真的翻英语到中文', { skip: !process.env.ZHIXIN_TR_FILES }, async () => {
  const d = process.env.ZHIXIN_TR_FILES;
  const child = fork(path.join(__dirname, '..', 'src', 'translate-worker.js'));
  const next = () => new Promise((r) => child.once('message', r));
  child.send({ type: 'init', wasm: path.join(d, 'bergamot.wasm'), models: [{ from: 'en', to: 'zh-Hans', files: { model: path.join(d, 'model'), lex: path.join(d, 'lex'), srcvocab: path.join(d, 'srcvocab'), trgvocab: path.join(d, 'trgvocab'), modelName: 'model.enzh.intgemm.alphas.bin' } }] });
  assert.equal((await next()).type, 'ready');
  child.send({ type: 'run', id: 1, items: [{ text: '  Hello, world!  ', html: false }, { text: '', html: false }, { text: 'Click <a>here</a>.', html: true }] });
  const r = await next();
  child.kill();
  assert.equal(r.type, 'done');
  assert.match(r.out[0], /^ {2}.*你好.* {2}$/);
  assert.equal(r.out[1], '');
  assert.match(r.out[2], /<a>/);
});
