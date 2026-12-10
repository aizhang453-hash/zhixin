// 网站要权限时弹的小框: 「某某网站想要 使用你的摄像头」, 允许 / 不允许
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const head = document.getElementById('head');
const what = document.getElementById('what');
document.getElementById('allow').textContent = T.allow;
document.getElementById('block').textContent = T.block;

panel.on((d) => {
  head.textContent = T.wantsTo.replace('%s', d.host);
  what.textContent = '';
  const lines = d.external ? [['external', T.openApp.replace('%s', d.external)]] : d.kinds.map((k) => [k, T.ask[k]]);
  for (const [k, text] of lines) {
    const row = document.createElement('div');
    row.className = 'want';
    row.innerHTML = icon(k);
    row.append(text);
    what.append(row);
  }
});
document.getElementById('allow').addEventListener('click', () => panel.send('allow'));
document.getElementById('block').addEventListener('click', () => panel.send('block'));
