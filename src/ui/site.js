// 点地址栏左边的按钮弹出的小框: 这个网站拦不拦广告, 允许过、不允许过的权限 (能改)
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const head = document.getElementById('head');
const rows = document.getElementById('rows');

function row(iconName, label, on, change) {
  const r = document.createElement('label');
  r.className = 'opt';
  r.innerHTML = icon(iconName);
  const text = document.createElement('span');
  text.textContent = label;
  const sw = document.createElement('input');
  sw.type = 'checkbox';
  sw.className = 'switch';
  sw.checked = on;
  sw.addEventListener('change', () => change(sw.checked));
  r.append(text, sw);
  rows.append(r);
}

panel.on((d) => {
  head.textContent = d.host;
  rows.textContent = '';
  row('shield', T.blockAds, d.ads, (on) => panel.send('ads', on));
  for (const p of d.perms) row(p.kind, T.kind[p.kind], p.on, (on) => panel.send('perm', { kind: p.kind, on }));
  if (d.forget != null) row('forget', T.forgetSite, d.forget, (on) => panel.send('forget', on));
  if (d.blocked) { // 右键拦掉过这个网站上的东西: 一下子全恢复
    const r = document.createElement('div');
    r.className = 'opt';
    r.innerHTML = icon('hide');
    const text = document.createElement('span');
    text.textContent = d.blocked === 1 ? T.blockedEl : T.blockedEls.replace('%n', d.blocked);
    const b = document.createElement('button');
    b.className = 'small';
    b.id = 'unblock';
    b.textContent = T.unblockEls;
    b.addEventListener('click', () => panel.send('unblock'));
    r.append(text, b);
    rows.append(r);
  }
  panel.send('size', document.getElementById('box').offsetHeight + 2);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.blur();
});
