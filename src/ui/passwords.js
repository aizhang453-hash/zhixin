// 存着的密码: 按网站列出来; 能搜、看密码、拷贝密码、删掉 (看和拷贝之前主程序先验一下是你)
const T = strings(navigator.language, zhixin.platform);
document.documentElement.lang = navigator.language;
document.title = T.passwords;
document.getElementById('h').textContent = T.passwords;
const q = document.getElementById('q');
q.placeholder = T.searchPasswords;
const items = document.getElementById('items');
const empty = document.getElementById('empty');

const KEY = '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2"/></svg>';
const EYE = '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><path d="M4 20L20 4"/></svg>';
const COPY = '<svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V5.5a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';

let all = [];
const shown = new Map(); // 编号 -> 看得见的密码

function button(svg, title, fn) {
  const b = document.createElement('button');
  b.innerHTML = svg;
  b.title = title;
  b.addEventListener('click', fn);
  return b;
}

function row(p) {
  const r = document.createElement('div');
  r.className = 'row';
  const icon = document.createElement('span');
  icon.className = 'icon';
  icon.innerHTML = KEY;
  const host = document.createElement('a');
  host.className = 'title site';
  host.href = p.origin;
  host.textContent = p.host;
  const user = document.createElement('span');
  user.className = 'user';
  user.textContent = p.username || T.noUsername;
  const pw = document.createElement('span');
  pw.className = 'secret';
  pw.textContent = shown.has(p.id) ? shown.get(p.id) : '••••••••';
  const eye = button(shown.has(p.id) ? EYE_OFF : EYE, shown.has(p.id) ? T.hidePw : T.showPw, async () => {
    if (shown.has(p.id)) shown.delete(p.id);
    else {
      const v = await zhixin.ask('reveal', p.id);
      if (typeof v !== 'string') return;
      shown.set(p.id, v);
    }
    render();
  });
  const copy = button(COPY, T.copyPw, async () => {
    if (await zhixin.ask('copy', p.id)) {
      copy.title = T.copied;
      copy.classList.add('done');
      setTimeout(() => { copy.title = T.copyPw; copy.classList.remove('done'); }, 1500);
    }
  });
  const del = button(CROSS, T.remove, async () => {
    if (await zhixin.ask('remove', p.id)) {
      shown.delete(p.id);
      load();
    }
  });
  r.append(icon, host, user, pw, eye, copy, del);
  items.append(r);
}

function render() {
  const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = all.filter((p) => words.every((w) => (p.host + ' ' + p.username).toLowerCase().includes(w)));
  items.textContent = '';
  list.forEach(row);
  empty.hidden = list.length > 0;
  empty.textContent = words.length ? T.noResults : T.noPasswords;
}

async function load() {
  all = await zhixin.ask('list');
  render();
}

q.addEventListener('input', render);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    shown.clear(); // 切走了就把看得见的密码藏回去
    render();
  } else load();
});
load();
