// 点进登录框时, 框下面列出这个网站存过的账号; 点一个就填进去。
// 登录了 DuckDuckGo 邮箱, 填邮箱的框下面还有「用 Duck 地址」「生成私密 Duck 地址」; 注册表单的密码框下面是建议的密码。
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const accts = document.getElementById('accts');
const KEY = '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2"/></svg>';
const MAIL = '<svg viewBox="0 0 24 24"><rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3.5 7l8.5 6 8.5-6"/></svg>';
const SHIELD = '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v5.5c0 4.3-3 7.8-7 9.5-4-1.7-7-5.2-7-9.5V6z"/><path d="M9 12l2 2 4-4"/></svg>';

function oneLine(icon, text, onPick) {
  const r = document.createElement('div');
  r.className = 'acct';
  r.innerHTML = icon;
  const who = document.createElement('div');
  who.className = 'who';
  who.textContent = text;
  r.append(who);
  r.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onPick();
  });
  accts.append(r);
}

panel.on((d) => {
  accts.textContent = '';
  if (d.gen) {
    const r = document.createElement('div');
    r.className = 'acct';
    r.innerHTML = KEY;
    const box = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'who';
    name.textContent = T.pwSuggest;
    const pw = document.createElement('div');
    pw.className = 'dots gen';
    pw.textContent = d.gen;
    box.append(name, pw);
    r.append(box);
    r.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      panel.send('gen');
    });
    accts.append(r);
  }
  for (const a of d.list) {
    const r = document.createElement('div');
    r.className = 'acct';
    r.innerHTML = KEY;
    const box = document.createElement('div');
    const name = document.createElement('div');
    name.className = 'who';
    name.textContent = a.username || T.noUsername;
    const dots = document.createElement('div');
    dots.className = 'dots';
    dots.textContent = '••••••••';
    box.append(name, dots);
    r.append(box);
    r.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      panel.send('pick', a.id);
    });
    accts.append(r);
  }
  if (d.duck) {
    oneLine(MAIL, T.duckUse.replace('%s', d.duck.personal), () => panel.send('duck', 'personal'));
    oneLine(SHIELD, T.duckNew, () => panel.send('duck', 'private'));
  }
});
