// 点进登录框时, 框下面列出这个网站存过的账号; 点一个就填进去
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const accts = document.getElementById('accts');
const KEY = '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2"/></svg>';

panel.on((d) => {
  accts.textContent = '';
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
});
