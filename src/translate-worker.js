// 网页翻译的引擎: 在单独的后台进程里跑 Firefox 的翻译引擎 (Bergamot, wasm), 不卡浏览器。
// 主程序 (translate.js) 发来:
//   { type: 'init', wasm: 文件, models: [{ from, to, files: { model, lex, vocab | srcvocab + trgvocab } }] } (两个就是经过英语转一道)
//   { type: 'run', id, items: [{ text, html }] } → 回 { type: 'done', id, out: [译文] } 或 { type: 'error', id }
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ALIGN = { model: 256, lex: 64, vocab: 64, srcvocab: 64, trgvocab: 64 };
const code = fs.readFileSync(path.join(__dirname, 'vendor', 'bergamot-translator.js'), 'utf8');
const loadBergamot = vm.runInThisContext(code + '\n;loadBergamot', { filename: 'bergamot-translator.js' });

let B = null;
let models = [];
let service = null;
let fromLang = '';
// 在 Electron 里是 utilityProcess (parentPort); 单元测试时用 Node 的 fork (process.send)
const port = process.parentPort || {
  on: (_ev, fn) => process.on('message', (data) => fn({ data })),
  postMessage: (m) => process.send(m),
};

function config(isInt8) {
  const c = {
    'beam-size': '1', normalize: '1.0', 'word-penalty': '0', 'max-length-break': '128', 'mini-batch-words': '1024',
    workspace: '128', 'max-length-factor': '2.0', 'skip-cost': 'true', 'cpu-threads': '0', quiet: 'true',
    'quiet-translation': 'true', 'gemm-precision': isInt8 ? 'int8shiftAll' : 'int8shiftAlphaAll', alignment: 'soft',
  };
  return '\n' + Object.entries(c).map(([k, v]) => `            ${k}: ${v}\n`).join('') + '            ';
}

function memory(file, type) {
  const buf = fs.readFileSync(file);
  const m = new B.AlignedMemory(buf.length, ALIGN[type]);
  m.getByteArrayView().set(buf);
  return m;
}

function makeModel({ from, to, files }) {
  const vocabs = new B.AlignedMemoryList();
  if (files.vocab) vocabs.push_back(memory(files.vocab, 'vocab'));
  else {
    vocabs.push_back(memory(files.srcvocab, 'srcvocab'));
    vocabs.push_back(memory(files.trgvocab, 'trgvocab'));
  }
  return new B.TranslationModel(from, to, config(/intgemm8\.bin$/.test(files.modelName || '')),
    memory(files.model, 'model'), files.lex ? memory(files.lex, 'lex') : null, vocabs, null);
}

// 跟 Firefox 一样: 前后的空白留着, 去掉软连字符, 中日韩的句号后面紧跟引号时加个空格 (不然分句不对)
function clean(text) {
  const m = /^(\s*)(.*?)(\s*)$/s.exec(text);
  let t = m[2].replaceAll('­', '');
  if (['ja', 'ko', 'zh'].includes(fromLang.split('-')[0])) t = t.replace(/([。！？])“/g, '$1 “');
  return { before: m[1], t, after: m[3] };
}

function translate(items) {
  const msgs = new B.VectorString();
  const opts = new B.VectorResponseOptions();
  const parts = items.map((x) => clean(String(x.text || '')));
  const idx = [];
  parts.forEach((p, i) => {
    if (!p.t) return; // 空的会让引擎出错
    msgs.push_back(p.t);
    opts.push_back({ qualityScores: false, alignment: true, html: !!items[i].html });
    idx.push(i);
  });
  const out = items.map((x) => String(x.text || ''));
  let res = null;
  try {
    if (idx.length) {
      res = models.length === 1
        ? service.translate(models[0], msgs, opts)
        : service.translateViaPivoting(models[0], models[1], msgs, opts);
      idx.forEach((i, k) => {
        out[i] = parts[i].before + res.get(k).getTranslatedText() + parts[i].after;
      });
    }
  } finally {
    msgs.delete();
    opts.delete();
    res?.delete();
  }
  return out;
}

port.on('message', (e) => {
  const m = e.data;
  if (m.type === 'init') {
    B = loadBergamot({
      INITIAL_MEMORY: 234_291_200,
      print: () => {},
      printErr: () => {},
      wasmBinary: fs.readFileSync(m.wasm),
      onAbort: () => port.postMessage({ type: 'failed' }),
      onRuntimeInitialized: () => setTimeout(() => {
        try {
          fromLang = m.models[0].from;
          models = m.models.map(makeModel);
          service = new B.BlockingService({ cacheSize: 0 });
          port.postMessage({ type: 'ready' });
        } catch (err) {
          port.postMessage({ type: 'failed', error: String(err?.message || err) });
        }
      }),
    });
  } else if (m.type === 'run') {
    try {
      port.postMessage({ type: 'done', id: m.id, out: translate(m.items || []) });
    } catch (err) {
      port.postMessage({ type: 'error', id: m.id, error: String(err?.message || err) });
    }
  }
});
