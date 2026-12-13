// 乌龟播放器在 YouTube 网页上的那部分 (照 DuckDuckGo 的 Duck Player 做, 只在 youtube.com 的最外层跑):
// 每次问: 打开视频时先停住、盖一层问「打开乌龟播放器」; 不用了以后只在视频角上留个小乌龟。
// 每次问时, 鼠标移到视频小图上, 角上出现小乌龟, 点了用播放器开。
// 总是: 在 YouTube 上点视频直接用播放器开。从不: 什么都不做。
// 这段跑在网页看不见的地方; YouTube 不许 innerHTML, 所以一个一个元素建。
const { ipcRenderer } = require('electron');

const LOGO = ["svg",{"viewBox":"26 0 108 156"},[["defs",{},[["linearGradient",{"id":"zx-turtle-gc","x1":"0","y1":"0","x2":"0.3","y2":"1"},[["stop",{"offset":"0","stop-color":"#62c690"},[]],["stop",{"offset":"1","stop-color":"#2a7f55"},[]]]]]],["g",{"stroke":"#1f4a34","stroke-width":"3","stroke-linejoin":"round","stroke-linecap":"round"},[["ellipse",{"cx":"80","cy":"108","rx":"52","ry":"42","fill":"url(#zx-turtle-gc)"},[]],["path",{"d":"M33 92 L46 96 M127 92 L114 96 M30 116 L44 114 M130 116 L116 114","fill":"none","stroke-width":"2.4"},[]],["ellipse",{"cx":"60","cy":"146","rx":"13","ry":"8","fill":"#a6d98a"},[]],["ellipse",{"cx":"100","cy":"146","rx":"13","ry":"8","fill":"#a6d98a"},[]],["ellipse",{"cx":"80","cy":"114","rx":"33","ry":"34","fill":"#f6e7ae"},[]],["path",{"d":"M50 104 H110 M50 124 H110 M80 82 V146","fill":"none","stroke-width":"2.2"},[]],["ellipse",{"cx":"44","cy":"112","rx":"9","ry":"14","fill":"#c4eaa4","transform":"rotate(25 44 112)"},[]],["ellipse",{"cx":"116","cy":"112","rx":"9","ry":"14","fill":"#c4eaa4","transform":"rotate(-25 116 112)"},[]],["ellipse",{"cx":"80","cy":"60","rx":"36","ry":"32","fill":"#c4eaa4"},[]]]],["circle",{"cx":"66","cy":"60","r":"7","fill":"#1f4a34"},[]],["circle",{"cx":"63.55","cy":"57.34","r":"2.52","fill":"#fff"},[]],["circle",{"cx":"94","cy":"60","r":"7","fill":"#1f4a34"},[]],["circle",{"cx":"91.55","cy":"57.34","r":"2.52","fill":"#fff"},[]],["ellipse",{"cx":"55","cy":"72","rx":"5","ry":"3","fill":"#ff8f8f","opacity":"0.55"},[]],["ellipse",{"cx":"105","cy":"72","rx":"5","ry":"3","fill":"#ff8f8f","opacity":"0.55"},[]],["path",{"d":"M73 74 Q80 80 87 74","fill":"none","stroke":"#1f4a34","stroke-width":"2.6","stroke-linecap":"round"},[]],["g",{"transform":"translate(80 29) scale(1)","stroke":"#1f4a34","stroke-width":"2.6","stroke-linejoin":"round","stroke-linecap":"round"},[["path",{"d":"M0 0 C0 -6 0.5 -11 1.5 -16","fill":"none"},[]],["path",{"d":"M1 -9 C-6 -9 -14 -12 -16 -21 C-8 -22 -1 -18 1 -9 Z","fill":"#7fd65a"},[]],["path",{"d":"M1.5 -13 C3 -22 10 -28 19 -27 C18 -18 10 -13 1.5 -13 Z","fill":"#7fd65a"},[]]]]]];
const SVG = 'http://www.w3.org/2000/svg';
function build([tag, attrs, kids], svg) {
  const el = svg || tag === 'svg' ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) el.appendChild(build(k, true));
  return el;
}
const logo = (size) => {
  const el = build(LOGO);
  el.setAttribute('width', size);
  el.setAttribute('height', size);
  el.style.flex = 'none';
  return el;
};
const h = (tag, style, text) => {
  const el = document.createElement(tag);
  Object.assign(el.style, style);
  if (text != null) el.textContent = text;
  return el;
};

const PLAYER = '[full-bleed-player] #player-full-bleed-container .html5-video-player, #player .html5-video-player, #movie_player';
const VIDEO = '[full-bleed-player] #player-full-bleed-container video, #player video, #movie_player video';
const EXCLUDED = '#playlist, ytd-movie-renderer, ytd-grid-movie-renderer';
const FONT = '14px "YouTube Sans", Roboto, -apple-system, "PingFang SC", sans-serif';

// 网址里的视频: { id, t }
function videoOf(href) {
  try {
    const u = new URL(href, location.href);
    if (!/^(www\.|m\.)?youtube\.com$/.test(u.hostname) || u.pathname !== '/watch') return null;
    const id = u.searchParams.get('v');
    if (!/^[\w-]{11}$/.test(id || '')) return null;
    const t = u.searchParams.get('t') || '';
    let s = /^\d+$/.test(t) ? Number(t) : 0;
    for (const [, n, k] of t.matchAll(/(\d+)([hms])/g)) s += Number(n) * { h: 3600, m: 60, s: 1 }[k];
    return { id, t: s };
  } catch {
    return null;
  }
}
const visible = (sel) => [...document.querySelectorAll(sel)].find((el) => el.getClientRects().length && el.offsetWidth > 0);
// newTab: 从视频列表 (首页、搜索结果、旁边的推荐) 点的, 播放器开在右边的新标签, 这一页留着不动 (用户 2026-12-12 要的, 不然退回来要重新加载)
const open = (v, remember = false, newTab = false) => ipcRenderer.invoke('zhixin-turtle-do', { act: 'open', id: v.id, t: v.t, remember, newTab, href: location.href }).catch(() => {});

let cfg = null; // { mode, interacted, allow, T }
let cleanup = [];
const reset = () => {
  for (const fn of cleanup.splice(0)) fn();
};

// ---- 视频上盖的那一层 (每次问) ----
function ask(v) {
  // 停住、藏起来 (视频还没出来时也一直看着)
  // 视频一要放就停 (YouTube 自己会一直想放; 只靠每 10 毫秒看一次会漏掉一点)
  const stop = (e) => {
    if (e.target instanceof HTMLVideoElement && e.target.matches(VIDEO)) e.target.pause();
  };
  for (const ev of ['play', 'playing', 'timeupdate']) document.addEventListener(ev, stop, true);
  const hold = setInterval(() => {
    for (const el of document.querySelectorAll(VIDEO)) {
      el.style.setProperty('opacity', '0', 'important');
      if (!el.paused) el.pause();
    }
  }, 10);
  let layer = null;
  const place = setInterval(() => {
    const box = visible(PLAYER);
    if (!box || layer?.isConnected) return;
    layer = h('div', {
      position: 'absolute', inset: '0', zIndex: '2000', display: 'flex', alignItems: 'center', justifyContent: 'center',
      backgroundColor: '#000', backgroundSize: 'cover', backgroundPosition: 'center', font: FONT, color: '#fff',
      backgroundImage: `linear-gradient(rgba(0,0,0,.75), rgba(0,0,0,.75)), url("https://i.ytimg.com/vi/${v.id}/maxresdefault.jpg"), url("https://i.ytimg.com/vi/${v.id}/hqdefault.jpg")`,
    });
    layer.className = 'zhixin-turtle-ask';
    const card = h('div', { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', maxWidth: '440px', padding: '0 24px', textAlign: 'center' });
    card.appendChild(logo(72));
    card.appendChild(h('div', { fontSize: '20px', fontWeight: '600', lineHeight: '1.4' }, cfg.T.ask));
    const row = h('div', { display: 'flex', gap: '10px' });
    const btn = (text, main) => h('button', {
      height: '38px', padding: '0 18px', border: '0', borderRadius: '8px', cursor: 'pointer', font: FONT, fontWeight: '600',
      background: main ? '#fff' : 'rgba(255,255,255,.18)', color: main ? '#0f0f0f' : '#fff',
    }, text);
    const no = btn(cfg.T.no, false);
    const on = btn(cfg.T.on, true);
    row.append(no, on);
    card.appendChild(row);
    const lab = h('label', { display: 'flex', alignItems: 'center', gap: '7px', cursor: 'pointer', fontSize: '13px', color: '#ddd' });
    const box2 = document.createElement('input');
    box2.type = 'checkbox';
    box2.style.margin = '0';
    lab.append(box2, h('span', {}, cfg.T.remember));
    card.appendChild(lab);
    layer.appendChild(card);
    for (const ev of ['click', 'mousedown', 'mouseup', 'dblclick', 'keydown']) layer.addEventListener(ev, (e) => e.stopPropagation());
    on.addEventListener('click', () => open(v, box2.checked));
    no.addEventListener('click', () => {
      ipcRenderer.invoke('zhixin-turtle-do', { act: 'no', remember: box2.checked, href: location.href }).catch(() => {});
      reset();
      const el = visible(VIDEO);
      if (el) el.play().catch(() => {});
      icon(v);
    });
    box.appendChild(layer);
  }, 100);
  cleanup.push(() => {
    for (const ev of ['play', 'playing', 'timeupdate']) document.removeEventListener(ev, stop, true);
    clearInterval(hold);
    clearInterval(place);
    layer?.remove();
    for (const el of document.querySelectorAll(VIDEO)) el.style.removeProperty('opacity');
  });
}

// ---- 视频角上的小乌龟: 鼠标在视频上时出现, 点了用播放器开 ----
function icon(v) {
  let btn = null;
  let box = null;
  const show = () => { if (btn) btn.style.opacity = '1'; };
  const hide = () => { if (btn) btn.style.opacity = '0'; };
  const place = setInterval(() => {
    const b = visible(PLAYER);
    if (!b || (btn?.isConnected && b === box)) return;
    box?.removeEventListener('mouseenter', show);
    box?.removeEventListener('mouseleave', hide);
    btn?.remove();
    box = b;
    btn = h('button', {
      position: 'absolute', top: '12px', left: '12px', zIndex: '2000', display: 'flex', alignItems: 'center', gap: '6px',
      height: '36px', padding: '0 10px 0 6px', border: '0', borderRadius: '18px', cursor: 'pointer',
      background: 'rgba(0,0,0,.6)', color: '#fff', font: FONT, fontWeight: '600', opacity: '0', transition: 'opacity .2s',
    });
    btn.className = 'zhixin-turtle-icon';
    btn.title = cfg.T.open;
    btn.append(logo(26), h('span', {}, cfg.T.name));
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) btn.addEventListener(ev, (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const el = visible(VIDEO);
      open({ id: v.id, t: el ? Math.floor(el.currentTime) : v.t });
    });
    box.addEventListener('mouseenter', show);
    box.addEventListener('mouseleave', hide);
    box.appendChild(btn);
    if (box.matches(':hover')) show();
  }, 300);
  cleanup.push(() => {
    clearInterval(place);
    box?.removeEventListener('mouseenter', show);
    box?.removeEventListener('mouseleave', hide);
    btn?.remove();
  });
}

// ---- 视频小图上的小乌龟 (每次问时) ----
let thumbBtn = null;
let thumbFor = null;
function thumbButton() {
  if (thumbBtn) return thumbBtn;
  thumbBtn = h('button', {
    position: 'fixed', zIndex: '2100', display: 'none', alignItems: 'center', justifyContent: 'center',
    width: '36px', height: '36px', padding: '0', border: '0', borderRadius: '8px', cursor: 'pointer', background: 'rgba(0,0,0,.7)',
  });
  thumbBtn.className = 'zhixin-turtle-thumb';
  thumbBtn.appendChild(logo(26));
  for (const ev of ['mousedown', 'mouseup', 'dblclick']) thumbBtn.addEventListener(ev, (e) => e.stopPropagation());
  thumbBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    const v = thumbFor && videoOf(thumbFor.href);
    thumbBtn.style.display = 'none';
    if (v) open(v, false, true);
  });
  document.documentElement.appendChild(thumbBtn);
  return thumbBtn;
}
const hideThumb = () => {
  if (thumbBtn) thumbBtn.style.display = 'none';
  thumbFor = null;
};
function listen() {
  window.addEventListener('mouseover', (e) => {
    if (cfg?.mode !== 'ask' || !(e.target instanceof Element)) return;
    if (thumbBtn && (e.target === thumbBtn || thumbBtn.contains(e.target))) return;
    const a = e.target.closest('a[href^="/watch"]');
    if (!a || !a.querySelector('img') || a.closest(EXCLUDED) || a.closest(PLAYER) || !videoOf(a.href)) return hideThumb();
    const r = a.getBoundingClientRect();
    if (r.width < 120) return hideThumb();
    const b = thumbButton();
    thumbFor = a;
    b.title = cfg.T.open;
    b.style.left = `${r.left + 8}px`;
    b.style.top = `${r.top + 8}px`;
    b.style.display = 'flex';
  }, true);
  window.addEventListener('scroll', hideThumb, true);

  // ---- 总是: 点视频直接用播放器开, 开在新标签 (带 Cmd、Shift 这些键的点击照旧) ----
  window.addEventListener('click', (e) => {
    if (cfg?.mode !== 'always' || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!(e.target instanceof Element)) return;
    const a = e.target.closest('a[href^="/watch"]');
    if (!a || a.closest(EXCLUDED)) return;
    if (e.target.closest('button, [role="button"], ytd-thumbnail-overlay-toggle-button-renderer, ytd-menu-renderer')) return;
    const v = videoOf(a.href);
    if (!v) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    open(v, false, true);
  }, true);
}

// ---- 换了视频 (YouTube 换页不重新加载, 每半秒看一次网址) ----
let last = null;
let tries = 0;
function check() {
  if (location.href === last) return;
  last = location.href;
  reset();
  hideThumb();
  const v = videoOf(location.href);
  try {
    cfg = ipcRenderer.sendSync('zhixin-turtle', v?.id || null, location.href);
  } catch {
    cfg = null;
  }
  if (!cfg && tries++ < 20) last = null; // 没问到: 过半秒再问
  if (!cfg || !v || cfg.mode === 'never') return;
  if (cfg.mode === 'ask' && !cfg.interacted && !cfg.allow) ask(v);
  else icon(v);
}

if (window.top === window && location.protocol === 'https:' && /^(www\.|m\.)?youtube\.com$/.test(location.hostname)) {
  listen();
  check();
  setInterval(check, 500);
}
