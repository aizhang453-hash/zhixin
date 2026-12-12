// 拦掉网页上的某个东西 (像 Brave 右键「通过选择器屏蔽元素」、uBlock 的元素拾取):
// 右键「拦截这个东西…」→ 网页上挑一块 → 记成这个网站的一条规则 (CSS 选择器), 以后打开这个网站都藏起来。
// 规则按网站存 (去掉开头的 www.) 在 elblock.json; 地址栏左边「网站设置」里能一下子全恢复。

function hostOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

// 一条规则一段, 一条写坏了不连累别的
const cssOf = (sels) => sels.map((s) => `${s} { display: none !important; }`).join('\n');

function createElBlock(store) {
  const hosts = () => (store.data.hosts && typeof store.data.hosts === 'object' ? store.data.hosts : (store.data.hosts = {}));
  const list = (url) => {
    const h = hostOf(url);
    return (h && hosts()[h]) || [];
  };
  return {
    hostOf,
    list,
    css: (url) => cssOf(list(url)),
    add(url, sel) {
      const h = hostOf(url);
      sel = String(sel || '').trim();
      if (!h || !sel || sel.length > 2000) return false;
      const now = list(url);
      if (now.includes(sel)) return false;
      hosts()[h] = [...now, sel];
      store.save();
      return true;
    },
    clear(url) {
      const h = hostOf(url);
      if (!h || !hosts()[h]) return;
      delete hosts()[h];
      store.save();
    },
  };
}

// 在网页里挑东西 (跑在单独的小世界里, 网页自己的程序碰不到这些变量)。
// 一开始就选中右键点的那块; 点别的地方换一块; 「大一点」「小一点」换外面一层、里面一层; 「拦截」交回选择器, 「取消」或 Esc 交回 null。
// 画的东西都放在关着的影子里, 用 el.style 设样式 (网页的 CSP、Trusted Types 管不着)。
function pickerCode(T, x, y) {
  const run = (T, x, y) => new Promise((resolve) => {
    if (window.__zxPick) window.__zxPick();
    const doc = document;
    const host = doc.createElement('div');
    host.style.cssText = 'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;';
    const root = host.attachShadow({ mode: 'closed' });
    const box = doc.createElement('div');
    Object.assign(box.style, {
      position: 'fixed', pointerEvents: 'none', background: 'rgba(229, 72, 77, 0.22)', outline: '2px solid #e5484d',
      borderRadius: '2px', display: 'none', boxSizing: 'border-box',
    });
    const bar = doc.createElement('div');
    Object.assign(bar.style, {
      position: 'fixed', left: '50%', bottom: '24px', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: '6px',
      padding: '6px', borderRadius: '22px', background: 'rgba(32, 33, 36, 0.94)', color: '#fff', pointerEvents: 'auto',
      font: '13px -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
      boxShadow: '0 4px 18px rgba(0, 0, 0, 0.3)', whiteSpace: 'nowrap', userSelect: 'none',
    });
    const hint = doc.createElement('span');
    hint.textContent = T.hint;
    hint.style.padding = '0 8px';
    const btn = (label, strong, fn) => {
      const b = doc.createElement('button');
      b.textContent = label;
      Object.assign(b.style, {
        font: 'inherit', color: '#fff', border: '0', borderRadius: '16px', padding: '6px 14px', cursor: 'pointer',
        background: strong ? '#e5484d' : 'rgba(255, 255, 255, 0.14)',
      });
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      return b;
    };
    const bigger = btn(T.bigger, false, () => { if (sel && sel.parentElement && sel.parentElement !== doc.body && sel.parentElement !== doc.documentElement) { inner.push(sel); choose(sel.parentElement, true); } });
    const smaller = btn(T.smaller, false, () => { if (inner.length) choose(inner.pop(), true); });
    const block = btn(T.block, true, () => { if (sel) finish(selectorFor(sel)); });
    const cancel = btn(T.cancel, false, () => finish(null));
    bar.append(hint, bigger, smaller, block, cancel);
    root.append(box, bar);
    doc.documentElement.append(host);

    let sel = null; // 选中的那块
    let inner = []; // 「大一点」以前选的, 「小一点」退回去
    const usable = (el) => el && el.nodeType === 1 && el !== host && el !== doc.body && el !== doc.documentElement;
    const draw = (el) => {
      if (!el || !el.isConnected) { box.style.display = 'none'; return; }
      const r = el.getBoundingClientRect();
      Object.assign(box.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    };
    const show = () => {
      const on = !!sel;
      hint.style.display = on ? 'none' : '';
      for (const b of [bigger, smaller, block]) b.style.display = on ? '' : 'none';
      smaller.disabled = !inner.length;
      smaller.style.opacity = inner.length ? '1' : '0.4';
    };
    function choose(el, keepInner) {
      if (!usable(el)) return;
      if (!keepInner) inner = [];
      sel = el;
      draw(sel);
      show();
    }
    function selectorFor(el) {
      const parts = [];
      let node = el;
      const okId = (id) => /^[A-Za-z][\w-]*$/.test(id) && !/\d{3,}/.test(id);
      const okClass = (c) => /^[A-Za-z_-][\w-]*$/.test(c) && !/\d{4,}/.test(c);
      while (node && node.nodeType === 1 && node !== doc.documentElement) {
        if (node.id && okId(node.id) && doc.querySelectorAll('#' + CSS.escape(node.id)).length === 1) {
          parts.unshift('#' + CSS.escape(node.id));
        } else {
          let part = node.localName;
          const cls = [...node.classList].filter(okClass).slice(0, 2);
          part += cls.map((c) => '.' + CSS.escape(c)).join('');
          const parent = node.parentElement;
          if (parent) {
            const sameTag = [...parent.children].filter((c) => c.localName === node.localName);
            const alike = sameTag.filter((c) => cls.every((k) => c.classList.contains(k)));
            if (alike.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
          }
          parts.unshift(part);
        }
        const s = parts.join(' > ');
        try {
          if (doc.querySelectorAll(s).length === 1 && doc.querySelector(s) === el) return s;
        } catch {}
        if (parts[0].startsWith('#')) break;
        node = node.parentElement;
      }
      return parts.join(' > ');
    }
    const ours = (e) => e.composedPath().includes(host);
    const stop = (e) => {
      if (ours(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const onMove = (e) => {
      if (ours(e) || sel) return;
      const el = doc.elementFromPoint(e.clientX, e.clientY);
      if (usable(el)) draw(el);
    };
    const onClick = (e) => {
      if (ours(e)) return;
      stop(e);
      choose(doc.elementFromPoint(e.clientX, e.clientY));
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { stop(e); finish(null); }
      else if (e.key === 'Enter' && sel) { stop(e); finish(selectorFor(sel)); }
      else if (e.key === 'ArrowUp' && sel) { stop(e); bigger.click(); }
      else if (e.key === 'ArrowDown' && sel) { stop(e); smaller.click(); }
    };
    const redraw = () => draw(sel);
    const evs = [['mousemove', onMove], ['click', onClick], ['keydown', onKey], ['scroll', redraw], ['resize', redraw]];
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick', 'contextmenu']) evs.push([t, stop]);
    for (const [t, fn] of evs) window.addEventListener(t, fn, true);
    function finish(result) {
      for (const [t, fn] of evs) window.removeEventListener(t, fn, true);
      host.remove();
      if (window.__zxPick === quit) delete window.__zxPick;
      resolve(result);
    }
    const quit = () => finish(null);
    window.__zxPick = quit;
    choose(doc.elementFromPoint(x, y));
    show();
  });
  return `(${run.toString()})(${JSON.stringify(T)}, ${Number(x) || 0}, ${Number(y) || 0})`;
}

module.exports = createElBlock;
module.exports.hostOf = hostOf;
module.exports.cssOf = cssOf;
module.exports.pickerCode = pickerCode;
