// 网页翻译在网页里的那一半: 认出网页是什么语言、把网页里的字一段一段送去翻译、换成译文、点「显示原文」时换回来。
// 只在最外层的网页里干活。翻译本身在主程序那边 (translate.js), 网页内容不出电脑。
const { ipcRenderer } = require('electron');

if (window.top === window && /^https?:$/.test(location.protocol)) {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'CODE', 'PRE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
    'SVG', 'MATH', 'svg', 'math', 'IFRAME', 'CANVAS', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'KBD', 'SAMP', 'VAR', 'HEAD', 'TITLE']);
  const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'BDO', 'BR', 'CITE', 'DATA', 'DFN', 'EM', 'FONT', 'I', 'IMG', 'LABEL', 'MARK',
    'Q', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'WBR', 'INS', 'DEL', 'BIG', 'TT', 'ACRONYM', 'STRIKE',
    'NOBR', 'CODE', 'KBD', 'SAMP', 'VAR',
    'LINK', 'META', 'STYLE', 'SCRIPT', 'NOSCRIPT', 'TEMPLATE']); // 后面这几个看不见, 夹在段落里不算打断
  const VOID = new Set(['BR', 'IMG', 'WBR']);
  const CJK = /^(zh|ja|ko)/;
  const LETTER = /\p{L}/u;
  const SKIP_SEL = [...SKIP].join(',') + ',[translate=no],.notranslate,[contenteditable]';

  // ---- 网页是什么语言 ----
  const SCRIPT_OF = { zh: 'han', ja: 'han', ko: 'hangul', ru: 'cyr', uk: 'cyr', be: 'cyr', bg: 'cyr', sr: 'cyr', mk: 'cyr',
    ar: 'arab', fa: 'arab', ur: 'arab', ug: 'arab', he: 'hebr', el: 'grek', th: 'thai', hi: 'deva', mr: 'deva',
    bn: 'beng', gu: 'gujr', kn: 'knda', ml: 'mlym', ta: 'taml', te: 'telu' };
  const STOP = {
    en: ['the', 'and', 'of', 'to', 'is', 'in', 'that', 'for', 'with', 'are'],
    fr: ['le', 'la', 'les', 'des', 'et', 'est', 'une', 'pour', 'dans', 'qui'],
    de: ['der', 'die', 'und', 'das', 'ist', 'nicht', 'mit', 'ein', 'sie', 'auf'],
    es: ['el', 'los', 'que', 'y', 'es', 'por', 'una', 'del', 'las', 'con'],
    it: ['il', 'di', 'che', 'e', 'per', 'una', 'non', 'della', 'sono', 'gli'],
    pt: ['que', 'não', 'uma', 'para', 'com', 'os', 'do', 'da', 'em', 'são'],
    nl: ['het', 'een', 'van', 'en', 'niet', 'dat', 'zijn', 'voor', 'op', 'ook'],
  };
  // 简体、繁体: 看几个常用字是哪种写法
  const SIMP = '这个们说来时国会对发学为经关东车门问间长开动见现无机业从电话语读书体万与产';
  const TRAD = '這個們說來時國會對發學為經關東車門問間長開動見現無機業從電話語讀書體萬與產';

  function attrLang() {
    const l = (document.documentElement.lang || '').trim().replace('_', '-');
    if (!l) return '';
    const low = l.toLowerCase();
    if (low.startsWith('zh')) {
      if (/hant|-tw|-hk|-mo/.test(low)) return 'zh-Hant';
      if (/hans|-cn|-sg|-my/.test(low)) return 'zh-Hans';
      return 'zh';
    }
    if (low === 'no') return 'nb';
    return low.split('-')[0];
  }
  function detect() {
    const text = (document.body?.innerText || '').slice(0, 6000);
    const n = (re) => (text.match(re) || []).length;
    const s = {
      han: n(/\p{Script=Han}/gu), kana: n(/[぀-ヿ]/g), hangul: n(/\p{Script=Hangul}/gu), cyr: n(/\p{Script=Cyrillic}/gu),
      arab: n(/\p{Script=Arabic}/gu), hebr: n(/\p{Script=Hebrew}/gu), grek: n(/\p{Script=Greek}/gu), thai: n(/\p{Script=Thai}/gu),
      deva: n(/\p{Script=Devanagari}/gu), latin: n(/\p{Script=Latin}/gu),
    };
    const total = Object.values(s).reduce((a, b) => a + b, 0);
    if (total < 30) return null;
    const attr = attrLang();
    const zh = () => {
      let a = 0;
      let b = 0;
      for (const c of text) {
        if (SIMP.includes(c)) a++;
        else if (TRAD.includes(c)) b++;
      }
      return b > a ? 'zh-Hant' : 'zh-Hans';
    };
    if (s.kana > total * 0.05) return 'ja';
    if (s.hangul > total * 0.2) return 'ko';
    if (s.han > total * 0.3) return attr === 'ja' ? 'ja' : attr === 'zh-Hans' || attr === 'zh-Hant' ? attr : zh();
    const top = Object.entries(s).sort((x, y) => y[1] - x[1])[0][0];
    if (top !== 'latin') return SCRIPT_OF[attr] === top ? attr : { cyr: 'ru', arab: 'ar', hebr: 'he', grek: 'el', thai: 'th', deva: 'hi' }[top] || null;
    if (attr && !SCRIPT_OF[attr] && attr !== 'zh') return attr; // 网页自己说了, 也是拉丁字母的语言
    const words = text.toLowerCase().match(/\p{L}+/gu) || [];
    let best = null;
    let most = 0;
    for (const [lang, list] of Object.entries(STOP)) {
      const set = new Set(list);
      const c = words.filter((w) => set.has(w)).length;
      if (c > most) {
        most = c;
        best = lang;
      }
    }
    return most >= 3 ? best : null;
  }

  // 字太少认不出 (有的网页字是后来才加载的), 过两秒再认, 最多三次
  function report(tries = 0) {
    const lang = detect();
    if (lang || tries >= 2) ipcRenderer.send('tr', 'lang', lang);
    else setTimeout(() => report(tries + 1), 2000);
  }
  if (document.readyState === 'complete') setTimeout(report, 300);
  else window.addEventListener('load', () => setTimeout(report, 300), { once: true });

  // ---- 翻译 ----
  // 先翻屏幕上和附近的, 往下滚到了再翻; 藏起来的 (没展开的菜单) 显示出来才翻
  let job = null; // { from, to }
  const kids = new Map(); // 换过的元素 → 原来的子节点 (换回原文用)
  const texts = new Map(); // 换过的字 → 原来的字
  let done = new WeakSet(); // 已经排上队或者翻过的, 不再翻
  let observer = null; // 网页后来加的东西
  let io = null; // 滚到附近了没有
  const waiting = new Map(); // 还没滚到的: 元素 → 里面要翻的
  let queue = [];
  let pumping = false;
  const MAX_ITEMS = 48;

  const skip = (el) => SKIP.has(el.tagName) || el.getAttribute('translate') === 'no' || el.classList?.contains('notranslate')
    || el.isContentEditable || el.hidden;
  const isInline = (n) => n.nodeType === 3 || n.nodeType === 8 || (n.nodeType === 1 && INLINE.has(n.tagName) && !n.querySelector?.(':scope *:not(' + [...INLINE].join(',') + ')'));
  // 看得见的字 (不算 style、script 里的)
  const HIDE = 'style,script,noscript,template';
  const textOf = (n) => {
    if (n.nodeType !== 1) return n.nodeType === 3 ? n.data : '';
    if (n.matches(HIDE)) return '';
    if (!n.querySelector(HIDE)) return n.textContent;
    let s = '';
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    for (let t = w.nextNode(); t; t = w.nextNode()) if (!t.parentElement.closest(HIDE)) s += t.data;
    return s;
  };
  const hasText = (n) => LETTER.test(textOf(n));
  const nodeOf = (u) => u.el || u.text;

  // 找出要翻的段落: 子节点全是字和行内元素的元素整个翻; 跟块元素混在一起的字一个一个翻
  function collect(root, out) {
    if (root.nodeType !== 1 || skip(root) || done.has(root)) return;
    const children = [...root.childNodes];
    if (children.length && children.every(isInline) && root !== document.body) {
      if (hasText(root)) out.push({ el: root });
      return;
    }
    for (const c of children) {
      if (c.nodeType === 3) {
        if (LETTER.test(c.data) && !done.has(c)) out.push({ text: c });
      } else if (c.nodeType === 1) {
        if (isInline(c) && hasText(c) && !skip(c)) out.push({ el: c });
        else collect(c, out);
      }
    }
  }

  function remember(el) {
    if (!kids.has(el)) kids.set(el, [...el.childNodes]);
  }

  // 中文的标点: 引擎常给英文的逗号、感叹号、括号
  const FW = { ',': '，', '!': '！', '?': '？', ':': '：', ';': '；' };
  function fixPunct(t, to) {
    if (!/^zh/.test(to)) return t;
    return t.replace(/([\p{Script=Han}\]】”’」）])([,!?:;]) ?(?=[\p{Script=Han}\[【“‘「（]|$)/gu, (_m, a, p) => a + FW[p])
      .replace(/\((?=[\p{Script=Han}\[【])/gu, '（')
      .replace(/(?<=[\p{Script=Han}\]】])\)/gu, '）');
  }

  // 一段里的子节点换成文字和元素 (pieces: 字或者元素); 没有字的元素 (图片、换行) 按原来在第几个字的位置放回去
  function place(el, pieces, extras) {
    const cjkEdge = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}、。，！？：；（）「」『』“”]/u;
    const list = [];
    pieces.forEach((p, i) => {
      if (typeof p !== 'string') return list.push(p);
      let t = p;
      // 链接两边多出来的空格 (中文里不要)
      if (typeof pieces[i + 1] === 'object' && cjkEdge.test(t.trimEnd().slice(-1))) t = t.trimEnd();
      if (typeof pieces[i - 1] === 'object' && cjkEdge.test(t.trimStart()[0] || '')) t = t.trimStart();
      if (t) list.push(document.createTextNode(t));
    });
    remember(el);
    el.replaceChildren(...list);
    for (const { c, at } of extras) {
      const want = Math.round(at * textOf(el).length);
      let seen = 0;
      let placed = false;
      for (const n of [...el.childNodes]) {
        const len = textOf(n).length;
        if (seen + len >= want) {
          if (n.nodeType === 3 && want - seen > 0 && want - seen < len) el.insertBefore(c, n.splitText(want - seen));
          else el.insertBefore(c, want - seen <= 0 ? n : n.nextSibling);
          placed = true;
          break;
        }
        seen += len;
      }
      if (!placed) el.append(c);
    }
  }
  function extrasOf(el, marked) {
    const total = textOf(el).length || 1;
    let pos = 0;
    const extras = [];
    for (const c of [...el.childNodes]) {
      if (c.nodeType === 1 && !marked.includes(c) && !hasText(c)) extras.push({ c, at: pos / total });
      pos += textOf(c).length;
    }
    return extras;
  }

  // 要送去翻的字 (一段可能送好几条)
  //   非中日韩: 用引擎的 HTML 办法, 链接、加粗留在原位
  //   翻成中日韩: 引擎对不准 HTML 的位置, 改成
  //     single: 一段里只有一个链接、别的没字 → 只翻链接里的字
  //     marked: 链接里的字用 [[ ]] 括起来一起翻, 译文里按顺序找回来
  //     aligned: [[ ]] 对不上 (链接太多时会这样) → 整段翻一遍 (句子通顺), 链接的字再单独翻, 到整段译文里找对应的词
  function prepare(unit, to) {
    if (unit.text) return [{ text: unit.text.data, html: false }];
    const el = unit.el;
    if (!el.children.length) return [{ text: el.textContent, html: false }];
    const top = [...el.childNodes];
    if (CJK.test(to)) {
      const marked = top.filter((c) => c.nodeType === 1 && hasText(c));
      unit.marked = marked;
      const word = (c) => (c.nodeType === 3 ? c.data : marked.includes(c) ? textOf(c) : c.nodeType === 1 && c.tagName === 'BR' ? ' ' : '');
      if (marked.length === 1 && !top.some((c) => c.nodeType === 3 && LETTER.test(c.data))) {
        unit.mode = 'single';
        return [{ text: textOf(marked[0]), html: false }];
      }
      if (unit.mode === 'aligned' || /[[\]【】]/.test(el.textContent)) {
        unit.mode = 'aligned';
        let at = 0;
        unit.offsets = top.map((c) => {
          const o = at;
          at += word(c).length;
          return o;
        });
        unit.total = at || 1;
        unit.source = top;
        return [{ text: top.map(word).join(''), html: false }, ...marked.map((m) => ({ text: textOf(m), html: false }))];
      }
      unit.mode = 'marked';
      return [{ text: top.map((c) => (marked.includes(c) ? `[[${textOf(c)}]]` : word(c))).join(''), html: false }];
    }
    let n = 0;
    unit.map = new Map();
    const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const ser = (node) => {
      if (node.nodeType === 3) return esc(node.data);
      if (node.nodeType !== 1) return '';
      const id = n++;
      const tag = node.tagName.toLowerCase();
      if (SKIP.has(node.tagName) || node.getAttribute('translate') === 'no') {
        unit.map.set(id, { el: node, keep: true });
        return `<span data-zx="${id}"></span>`;
      }
      unit.map.set(id, { el: node });
      if (VOID.has(node.tagName)) return `<${tag} data-zx="${id}">`;
      return `<${tag} data-zx="${id}">${[...node.childNodes].map(ser).join('')}</${tag}>`;
    };
    return [{ text: top.map(ser).join(''), html: true }];
  }

  // 把译文放回去; 返回 false 是对不上, 要换办法再翻
  function apply(unit, out) {
    if (unit.text) {
      if (!texts.has(unit.text)) texts.set(unit.text, unit.text.data);
      unit.text.data = out[0];
      return true;
    }
    const el = unit.el;
    if (unit.mode === 'single') {
      if (!skip(unit.marked[0])) setText(unit.marked[0], out[0].trim());
      return true;
    }
    if (unit.mode === 'marked') return applyMarked(unit, out[0]);
    if (unit.mode === 'aligned') return applyAligned(unit, out);
    if (!unit.map) {
      remember(el);
      el.replaceChildren(document.createTextNode(out[0]));
      return true;
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = out[0];
    const used = new Set();
    const rebuild = (orig, t) => {
      const list = [];
      for (const c of t.childNodes) {
        if (c.nodeType === 3) list.push(document.createTextNode(c.data));
        else if (c.nodeType === 1) {
          const m = unit.map.get(Number(c.getAttribute('data-zx')));
          if (m && !used.has(m.el)) {
            used.add(m.el);
            if (!m.keep && !VOID.has(m.el.tagName)) rebuild(m.el, c);
            list.push(m.el);
          } else if (c.textContent) list.push(document.createTextNode(c.textContent));
        }
      }
      remember(orig);
      orig.replaceChildren(...list);
    };
    rebuild(el, tpl.content);
    return true;
  }

  // [[ ]]: 译文里第几个括号就是第几个链接 (原文里没有方括号, 译文里多出来的都去掉)
  function applyMarked(unit, out) {
    const groups = [...out.matchAll(/(\[\[?|【)(.*?)(\]\]?|】)/g)];
    if (groups.length !== unit.marked.length || groups.some((g) => !LETTER.test(g[2]))) return false;
    const clean = (s) => s.replace(/[[\]【】]/g, '');
    const extras = extrasOf(unit.el, unit.marked);
    const pieces = [];
    let last = 0;
    groups.forEach((g, i) => {
      pieces.push(clean(out.slice(last, g.index)));
      const m = unit.marked[i];
      if (!skip(m)) setText(m, g[2].trim());
      pieces.push(m);
      last = g.index + g[0].length;
    });
    pieces.push(clean(out.slice(last)));
    place(unit.el, pieces, extras);
    return true;
  }

  // 两段字最长的相同部分 (从 from 往后找): [开始, 长度]
  function common(t, from, p) {
    const s = t.slice(from);
    let best = 0;
    let end = 0;
    let prev = new Array(p.length + 1).fill(0);
    for (let i = 1; i <= s.length; i++) {
      const cur = new Array(p.length + 1).fill(0);
      for (let j = 1; j <= p.length; j++) {
        if (s[i - 1] !== p[j - 1]) continue;
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) {
          best = cur[j];
          end = i;
        }
      }
      prev = cur;
    }
    return [from + end - best, best];
  }

  // 整段的译文里找每个链接的词: 找到原样的就挂上; 找不到就挑最长的相同部分;
  // 还找不到就按原文里的位置比例, 在前后两个链接中间挑一段 (链接还能点)
  function applyAligned(unit, out) {
    const t = out[0];
    const { marked, source, offsets, total } = unit;
    const strip = (s) => s.trim().replace(/[。．.!！?？,，;；:：、]+$/u, '');
    const spans = [];
    let pos = 0;
    marked.forEach((m, i) => {
      const p = strip(skip(m) ? textOf(m) : out[i + 1] || '');
      let s = -1;
      let len = 0;
      if (p) {
        s = t.indexOf(p, pos);
        if (s >= 0) len = p.length;
        else {
          const [a, l] = common(t, pos, p);
          if (l >= Math.min(2, p.length) && /[\p{L}\p{N}]/u.test(t.slice(a, a + l))) {
            s = a;
            len = l;
          }
        }
      }
      const at = offsets[source.indexOf(m)] / total;
      spans.push({ m, s, e: s + len, at, size: textOf(m).length / total });
      if (s >= 0) pos = s + len;
    });
    spans.forEach((sp, i) => {
      if (sp.s >= 0) return;
      const lo = spans.slice(0, i).reverse().find((x) => x.s >= 0)?.e ?? 0;
      const hi = spans.slice(i + 1).find((x) => x.s >= 0)?.s ?? t.length;
      const s = Math.min(Math.max(Math.round(sp.at * t.length), lo), hi);
      sp.s = s;
      sp.e = Math.min(hi, s + Math.max(1, Math.round(sp.size * t.length)));
      if (sp.e <= sp.s) sp.text = strip(out[i + 1] || ''); // 没地方了: 用它自己的译文
    });
    const extras = extrasOf(unit.el, marked);
    const pieces = [];
    let last = 0;
    for (const sp of spans) {
      pieces.push(t.slice(last, sp.s));
      if (!skip(sp.m)) setText(sp.m, sp.text ?? t.slice(sp.s, sp.e));
      pieces.push(sp.m);
      last = Math.max(last, sp.e);
    }
    pieces.push(t.slice(last));
    place(unit.el, pieces, extras);
    return true;
  }

  // 元素里换成译文: 里面只有字就整个换; 还有别的元素 (图标、加粗) 就把译文放进第一段字, 别的字清空, 元素留着
  function setText(m, t) {
    if (!m.children.length) {
      remember(m);
      m.replaceChildren(document.createTextNode(t));
      return;
    }
    const w = document.createTreeWalker(m, NodeFilter.SHOW_TEXT);
    let first = true;
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!LETTER.test(n.data) || n.parentElement?.closest(SKIP_SEL)) continue;
      if (!texts.has(n)) texts.set(n, n.data);
      n.data = first ? t : '';
      first = false;
    }
  }

  // 排上队: 滚到附近了才送去翻
  function observe(units) {
    for (const u of units) {
      const node = nodeOf(u);
      if (done.has(node)) continue;
      done.add(node);
      const box = u.el || u.text.parentElement;
      if (!box) continue;
      if (!waiting.has(box)) {
        waiting.set(box, []);
        io.observe(box);
      }
      waiting.get(box).push(u);
    }
  }
  function near(entries) {
    const ready = [];
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      ready.push(...(waiting.get(e.target) || []));
      waiting.delete(e.target);
    }
    if (ready.length) {
      queue.push(...ready);
      pump();
    }
  }

  // 一批一批送去翻 (一次只有一批在路上)
  async function pump() {
    if (pumping || !job) return;
    pumping = true;
    const my = job;
    try {
      while (queue.length && job === my) {
        const batch = [];
        let items = 0;
        let size = 0;
        while (queue.length && items < MAX_ITEMS && size < 4000) {
          const u = queue[0];
          if (!nodeOf(u).isConnected) {
            queue.shift();
            continue;
          }
          const ps = prepare(u, my.to);
          if (batch.length && items + ps.length > MAX_ITEMS) break;
          queue.shift();
          items += ps.length;
          size += ps.reduce((n, p) => n + p.text.length, 0);
          batch.push({ u, ps });
        }
        if (!batch.length) break;
        let out;
        try {
          out = await ipcRenderer.invoke('tr-run', batch.flatMap((b) => b.ps));
        } catch {
          out = null;
        }
        if (job !== my) return;
        if (!Array.isArray(out)) {
          queue = [];
          ipcRenderer.send('tr', 'failed');
          return;
        }
        pause();
        const again = [];
        let k = 0;
        for (const b of batch) {
          const o = out.slice(k, k + b.ps.length);
          k += b.ps.length;
          if (!nodeOf(b.u).isConnected || o.length !== b.ps.length || o.some((s) => typeof s !== 'string')) continue;
          if (apply(b.u, o.map((s) => fixPunct(s, my.to)))) continue;
          // [[ ]] 对不上: 换成整段翻再找链接的词 (链接太多的话一小段一小段地翻)
          if (b.u.marked.length <= 100) {
            b.u.mode = 'aligned';
            again.push(b.u);
          } else {
            const w = document.createTreeWalker(b.u.el, NodeFilter.SHOW_TEXT);
            for (let n = w.nextNode(); n; n = w.nextNode()) if (LETTER.test(n.data)) again.push({ text: n });
          }
        }
        resume();
        queue.unshift(...again);
      }
    } finally {
      pumping = false;
      if (job && job !== my) pump(); // 中途换了别的语言
    }
  }

  // 网页后来加的东西 (往下滚加载的、点开的) 也翻
  let pending = [];
  let timer = null;
  function pause() {
    if (observer) take(observer.takeRecords());
    observer?.disconnect();
  }
  function resume() {
    if (job && observer) observer.observe(document.body, { childList: true, subtree: true });
  }
  function take(list) {
    for (const m of list) for (const n of m.addedNodes) pending.push(n);
    if (!pending.length) return;
    clearTimeout(timer);
    timer = setTimeout(flush, 300);
  }
  function flush() {
    const nodes = pending;
    pending = [];
    if (!job) return;
    const units = [];
    for (const n of nodes) {
      if (!n.isConnected || n.parentElement?.closest(SKIP_SEL)) continue;
      if (n.nodeType === 3) {
        if (LETTER.test(n.data)) units.push({ text: n });
      } else if (n.nodeType === 1) {
        if (isInline(n) && hasText(n) && !skip(n)) units.push({ el: n });
        else collect(n, units);
      }
    }
    observe(units);
  }

  function start(from, to) {
    if (job && job.from === from && job.to === to) return;
    if (job) restore();
    job = { from, to };
    io = new IntersectionObserver(near, { rootMargin: '100%' });
    observer = new MutationObserver(take);
    resume();
    const units = [];
    collect(document.body, units);
    observe(units);
  }

  function restore() {
    job = null;
    observer?.disconnect();
    observer = null;
    io?.disconnect();
    io = null;
    waiting.clear();
    queue = [];
    clearTimeout(timer);
    pending = [];
    for (const [el, list] of kids) el.replaceChildren(...list);
    for (const [n, t] of texts) n.data = t;
    kids.clear();
    texts.clear();
    done = new WeakSet(); // 换回原文后还能再翻
  }

  ipcRenderer.on('tr-start', (_e, d) => start(d.from, d.to));
  ipcRenderer.on('tr-stop', () => restore());
}
