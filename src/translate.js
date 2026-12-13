// 网页翻译 (在电脑上翻, 网页内容不发出去): 用 Firefox 的翻译引擎和 Mozilla 公开的翻译模型。
// 引擎 (wasm) 和每种语言的模型第一次用时从 Mozilla 下载 (对过指纹), 存在电脑上; 两种不是英语的语言之间经过英语转一道。
// 模型清单在 Mozilla 的 Remote Settings 上, 一个星期看一次有没有新的。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SETTINGS = 'https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records';
const CDN = 'https://firefox-settings-attachments.cdn.mozilla.net/';
// 引擎固定用 3.0 版 (跟 vendor/bergamot-translator.js 配套)
const WASM = {
  url: CDN + 'main-workspace/translations-wasm/05082c31-aee8-4249-9e01-c1865afd7520.wasm',
  hash: 'a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc',
  size: 4960506,
};
const LIST_AGE = 7 * 24 * 3600 * 1000;
const IDLE = 5 * 60 * 1000; // 不翻译了 5 分钟就把引擎关掉, 省内存

// 清单上写着这条给哪种 Firefox 用 (像 "env.appinfo.OS != 'Android' || env.channel != 'release'"): 我们算正式版的电脑 Firefox
function filterOk(expr, os) {
  if (!expr || !expr.trim()) return true;
  const env = { 'env.appinfo.OS': os, 'env.channel': 'release' };
  return expr.split('||').some((part) => part.split('&&').every((c) => {
    const m = c.trim().match(/^(env\.[\w.]+)\s*(==|!=)\s*'([^']*)'$/);
    if (!m || !(m[1] in env)) return false;
    return m[2] === '==' ? env[m[1]] === m[3] : env[m[1]] !== m[3];
  }));
}

// 版本号 '2.2' → [2, 2]; 带字母的 (测试版) 不要
function versionOf(v) {
  const m = /^(\d+)\.(\d+)$/.exec(String(v));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

// 每对语言挑能用的最新一版 (引擎 3.0 能用 1.x、2.x 的模型): { 'en-zh-Hans': { from, to, files: { model: {url, hash, size, name}, … } } }
function pickModels(records, os = process.platform === 'darwin' ? 'Darwin' : 'WINNT') {
  const groups = new Map();
  for (const r of records || []) {
    const v = versionOf(r.version);
    if (!v || v[0] < 1 || v[0] > 2 || !r.fromLang || !r.toLang || !r.attachment?.location) continue;
    if (!filterOk(r.filter_expression, os)) continue;
    const key = `${r.fromLang}|${r.toLang}|${r.version}`;
    if (!groups.has(key)) groups.set(key, { from: r.fromLang, to: r.toLang, v, files: {} });
    groups.get(key).files[r.fileType] = { url: CDN + r.attachment.location, hash: r.attachment.hash, size: r.attachment.size, name: r.name };
  }
  const out = {};
  for (const g of groups.values()) {
    const f = g.files;
    if (!f.model || !(f.vocab || (f.srcvocab && f.trgvocab))) continue;
    const k = `${g.from}-${g.to}`;
    const old = out[k];
    if (!old || g.v[0] > old.v[0] || (g.v[0] === old.v[0] && g.v[1] > old.v[1])) out[k] = g;
  }
  return out;
}

// 从 from 翻成 to 要哪几个模型 (直接有就一个, 不然经过英语两个); 没有就 null
function route(models, from, to) {
  if (!from || !to || from === to) return null;
  if (models[`${from}-${to}`]) return [models[`${from}-${to}`]];
  if (from !== 'en' && to !== 'en' && models[`${from}-en`] && models[`en-${to}`]) return [models[`${from}-en`], models[`en-${to}`]];
  return null;
}

// 能翻的语言: from 能从哪些翻, to 能翻成哪些
function languages(models) {
  const from = new Set();
  const to = new Set();
  for (const m of Object.values(models)) {
    from.add(m.from);
    to.add(m.to);
  }
  if (from.size) from.add('en');
  if (to.size) to.add('en');
  return { from: [...from].sort(), to: [...to].sort() };
}

function createTranslator({ dir, fetch, fork, os, now = Date.now }) {
  let models = {};
  let listAt = 0;
  let listing = null;
  const listFile = path.join(dir, 'models.json');
  const fileOf = (hash) => path.join(dir, hash);
  try {
    const d = JSON.parse(fs.readFileSync(listFile, 'utf8'));
    models = pickModels(d.records, os);
    listAt = Number(d.at) || 0;
  } catch {}

  // 模型清单 (存着的太旧了或者还没有, 就从网上拿); get: 用哪条路下载 (Tor 窗口里走 Tor), 不给就用平常的
  async function list(get = fetch) {
    if (Object.keys(models).length && now() - listAt < LIST_AGE) return models;
    if (!listing) {
      listing = (async () => {
        try {
          const r = await get(SETTINGS);
          if (!r.ok) throw new Error('list');
          const records = (await r.json())?.data;
          const picked = pickModels(records, os);
          if (!Object.keys(picked).length) throw new Error('empty');
          models = picked;
          listAt = now();
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(listFile + '.tmp', JSON.stringify({ at: listAt, records }));
          fs.renameSync(listFile + '.tmp', listFile);
        } catch {
          // 拿不到就先用旧的
        } finally {
          listing = null;
        }
      })();
    }
    await listing;
    return models;
  }

  const have = (f) => fs.existsSync(fileOf(f.hash));

  // 下载还没有的文件 (对过指纹才留下); progress(已下载, 一共)
  async function download(files, progress, get = fetch) {
    const need = files.filter((f) => !have(f));
    const total = need.reduce((n, f) => n + (f.size || 0), 0);
    let done = 0;
    fs.mkdirSync(dir, { recursive: true });
    for (const f of need) {
      const r = await get(f.url);
      if (!r.ok || !r.body) throw new Error('download');
      const hash = crypto.createHash('sha256');
      const tmp = fileOf(f.hash) + '.part';
      const out = fs.openSync(tmp, 'w');
      try {
        const reader = r.body.getReader();
        for (;;) {
          const { done: end, value } = await reader.read();
          if (end) break;
          hash.update(value);
          fs.writeSync(out, value);
          done += value.length;
          progress?.(done, total);
        }
      } finally {
        fs.closeSync(out);
      }
      if (hash.digest('hex') !== f.hash) {
        fs.rmSync(tmp, { force: true });
        throw new Error('hash');
      }
      fs.renameSync(tmp, fileOf(f.hash));
    }
  }

  // 引擎: 每种翻法一个, 最多同时开两个 (两个标签翻不同的语言时不用来回换), 不用了 5 分钟就关掉
  const engines = new Map();
  function stopEngine(key) {
    const e = engines.get(key);
    if (!e) return;
    engines.delete(key);
    clearTimeout(e.idle);
    e.child.kill();
    for (const p of e.waiting.values()) p.reject(new Error('stopped'));
    e.waiting.clear();
  }
  function touch(e) {
    e.used = now();
    clearTimeout(e.idle);
    e.idle = setTimeout(() => stopEngine(e.key), IDLE);
    e.idle.unref?.();
  }

  function startEngine(key, chain) {
    const old = engines.get(key);
    if (old) {
      touch(old);
      return old.ready;
    }
    if (engines.size >= 2) stopEngine([...engines.values()].sort((a, b) => a.used - b.used)[0].key);
    const child = fork(path.join(__dirname, 'translate-worker.js'));
    const e = { key, child, waiting: new Map(), next: 1, used: now() };
    engines.set(key, e);
    e.ready = new Promise((resolve, reject) => {
      child.on('message', (m) => {
        if (m.type === 'ready') resolve();
        else if (m.type === 'failed') {
          reject(new Error(m.error || 'engine'));
          stopEngine(key);
        }
        else if (m.type === 'done' || m.type === 'error') {
          const p = e.waiting.get(m.id);
          e.waiting.delete(m.id);
          if (m.type === 'done') p?.resolve(m.out);
          else p?.reject(new Error(m.error || 'translate'));
        }
      });
      child.on('exit', () => {
        reject(new Error('exit'));
        for (const p of e.waiting.values()) p.reject(new Error('exit'));
        e.waiting.clear();
        if (engines.get(key) === e) {
          clearTimeout(e.idle);
          engines.delete(key);
        }
      });
    });
    e.ready.catch(() => {});
    child.postMessage({
      type: 'init',
      wasm: fileOf(WASM.hash),
      models: chain.map((m) => ({
        from: m.from,
        to: m.to,
        files: { ...Object.fromEntries(Object.entries(m.files).map(([t, f]) => [t, fileOf(f.hash)])), modelName: m.files.model.name },
      })),
    });
    touch(e);
    return e.ready;
  }

  return {
    list,
    languages: () => languages(models),
    can: (from, to) => !!route(models, from, to),
    // 准备好 from → to (下载、开引擎); progress(已下载, 一共)
    async prepare(from, to, progress, get = fetch) {
      await list(get);
      const chain = route(models, from, to);
      if (!chain) throw new Error('unsupported');
      await download([WASM, ...chain.flatMap((m) => Object.values(m.files))], progress, get);
      await startEngine(`${from}>${to}`, chain);
    },
    // 都下载好了吗 (没下载好的要先说「正在下载」)
    ready(from, to) {
      const chain = route(models, from, to);
      return !!chain && [WASM, ...chain.flatMap((m) => Object.values(m.files))].every(have);
    },
    async run(from, to, items) {
      const key = `${from}>${to}`;
      if (!engines.has(key)) await this.prepare(from, to);
      const e = engines.get(key);
      if (!e) throw new Error('engine');
      await e.ready;
      touch(e);
      return new Promise((resolve, reject) => {
        const id = e.next++;
        e.waiting.set(id, { resolve, reject });
        e.child.postMessage({ type: 'run', id, items });
      });
    },
    stop: () => [...engines.keys()].forEach(stopEngine),
  };
}

module.exports = { createTranslator, pickModels, route, languages, filterOk };
