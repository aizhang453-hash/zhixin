// 历史记录页: 按天分开, 新的在前; 能搜; 每条能删; 往下翻自动接着拿。
const T = strings(navigator.language, zhixin.platform);
const lang = navigator.language;
document.documentElement.lang = lang;
document.title = T.history;
document.getElementById('h').textContent = T.history;
const q = document.getElementById('q');
q.placeholder = T.searchHistory;
const clearBtn = document.getElementById('clear');
clearBtn.textContent = T.clearHistory;
const items = document.getElementById('items');
const empty = document.getElementById('empty');

const GLOBE = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
const dayFmt = new Intl.DateTimeFormat(lang, { dateStyle: 'full' });
const timeFmt = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' });
const dayKey = (t) => new Date(t).toDateString();
const host = (u) => {
  try { return new URL(u).host.replace(/^www\./, ''); } catch { return u; }
};

let last = null; // 最后一条的时间, 接着往下拿用
let more = false;
let loading = false;
let lastDay = '';
let gen = 0; // 搜索换了, 前一次没回来的结果不要

function icon(src) {
  const el = document.createElement('span');
  el.className = 'icon';
  if (src) {
    const img = new Image();
    img.onerror = () => { el.innerHTML = GLOBE; };
    img.src = src;
    el.append(img);
  } else {
    el.innerHTML = GLOBE;
  }
  return el;
}

function dayTitle(t) {
  const d = new Date(t);
  const now = new Date();
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  const pre = d.toDateString() === now.toDateString() ? T.today : d.toDateString() === y.toDateString() ? T.yesterday : '';
  const h = document.createElement('h2');
  if (pre) {
    h.append(pre + ' ');
    const s = document.createElement('span');
    s.textContent = dayFmt.format(d);
    h.append(s);
  } else {
    h.textContent = dayFmt.format(d);
  }
  return h;
}

function row(v) {
  const r = document.createElement('div');
  r.className = 'row';
  const time = document.createElement('span');
  time.className = 'time';
  time.textContent = timeFmt.format(new Date(v.t));
  const a = document.createElement('a');
  a.className = 'title';
  a.href = v.url;
  a.textContent = v.title || v.url;
  a.title = v.url;
  const h = document.createElement('span');
  h.className = 'host';
  h.textContent = host(v.url);
  const x = document.createElement('button');
  x.className = 'x';
  x.title = T.remove;
  x.innerHTML = CROSS;
  x.addEventListener('click', async () => {
    await zhixin.ask('remove', v.id);
    const sec = r.parentNode;
    r.remove();
    if (sec && !sec.querySelector('.row')) sec.remove();
    if (!items.querySelector('.row')) showEmpty();
  });
  r.append(time, icon(v.icon), a, h, x);
  return r;
}

function showEmpty() {
  empty.hidden = false;
  empty.textContent = q.value.trim() ? T.noResults : T.noHistory;
}

async function load(reset) {
  if (reset) {
    gen++;
    last = null;
    more = false;
    loading = false;
  }
  if (loading || (!reset && !more)) return;
  loading = true;
  const my = gen;
  const r = await zhixin.ask('list', { q: q.value.trim(), before: last || 0 });
  if (my !== gen) return;
  loading = false;
  if (reset) {
    items.textContent = '';
    lastDay = '';
  }
  let sec = items.lastElementChild;
  for (const v of r.items) {
    if (dayKey(v.t) !== lastDay) {
      lastDay = dayKey(v.t);
      sec = document.createElement('section');
      sec.append(dayTitle(v.t));
      items.append(sec);
    }
    sec.append(row(v));
  }
  if (r.items.length) last = r.items[r.items.length - 1].t;
  more = r.more;
  empty.hidden = true;
  if (!items.querySelector('.row')) showEmpty();
  clearBtn.disabled = !items.querySelector('.row') && !q.value.trim();
  fill();
}

// 往下翻到底就接着拿; 一页没满屏也接着拿
function fill() {
  if (more && document.getElementById('end').getBoundingClientRect().top < innerHeight + 600) load(false);
}
addEventListener('scroll', fill, { passive: true });

let timer = null;
q.addEventListener('input', () => {
  clearTimeout(timer);
  timer = setTimeout(() => load(true), 150);
});
clearBtn.addEventListener('click', async () => {
  if (await zhixin.ask('clear')) load(true);
});
// 换回这个标签时拿新的
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load(true);
});
load(true);
