// Tor 窗口刚打开、还没连上 Tor 网络时显示的页面: 下载 Tor (第一次)、连接、连不上。连上了主程序把这个标签换成要打开的网页。
const T = strings(navigator.language);
document.documentElement.lang = navigator.language;
const what = document.getElementById('what');
const bar = document.getElementById('bar');
const fill = document.getElementById('fill');
const retry = document.getElementById('retry');
retry.textContent = T.retry;
retry.addEventListener('click', (e) => {
  e.preventDefault();
  zhixin.ask('torRetry');
});

function show(s) {
  const bad = s.status === 'error';
  what.textContent = bad ? T.torFailed : s.status === 'download' ? T.torDownloading : T.torConnecting;
  document.title = what.textContent;
  bar.hidden = bad;
  retry.hidden = !bad;
  fill.style.width = `${Math.max(3, Math.min(100, s.pct || 0))}%`;
}

zhixin.on((m) => { if (m && m.tor) show(m.tor); });
zhixin.ask('torState').then((s) => s && show(s));
