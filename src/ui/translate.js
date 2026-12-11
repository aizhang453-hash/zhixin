// 地址栏右边「翻译此页」点开的小框: 从哪种语言翻成哪种, 翻译 / 显示原文; 第一次用某种语言时显示下载到多少了。
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
document.getElementById('head').textContent = T.translatePage;
const from = document.getElementById('from');
const to = document.getElementById('to');
const go = document.getElementById('go');
const stop = document.getElementById('stop');
const status = document.getElementById('status');
go.textContent = T.translate;
stop.textContent = T.showOriginal;
let cur = null;

function fill(sel, list, value) {
  const json = JSON.stringify(list);
  if (sel.dataset.list !== json) {
    sel.dataset.list = json;
    sel.textContent = '';
    for (const l of list) {
      const o = document.createElement('option');
      o.value = l.code;
      o.textContent = l.name;
      sel.append(o);
    }
  }
  if (value) sel.value = value;
}
function sync() {
  const busy = cur?.busy != null;
  const same = cur?.on && from.value === cur.from && to.value === cur.to;
  go.disabled = busy || !from.value || !to.value || from.value === to.value || same;
}

panel.on((d) => {
  if (!d.fromList) return;
  cur = d;
  fill(from, d.fromList, d.from);
  fill(to, d.toList, d.to);
  stop.hidden = !d.on;
  status.textContent = d.busy != null ? T.translating.replace('%d', Math.round(d.busy * 100)) : d.error ? T.translateFailed : '';
  sync();
  if (d.select) go.focus();
});
from.addEventListener('change', sync);
to.addEventListener('change', sync);
document.getElementById('f').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!go.disabled) panel.send('go', { from: from.value, to: to.value });
});
stop.addEventListener('click', () => panel.send('stop'));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing) panel.send('close');
});
