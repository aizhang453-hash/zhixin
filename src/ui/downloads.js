// 下载列表: 正在下的显示进度 (能取消); 下好的点一下打开, 旁边的按钮在访达 (文件夹) 里显示
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const list = document.getElementById('list');

const FILE = '<svg class="file" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
const FOLDER = '<svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';

function size(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function button(svg, title, fn) {
  const b = document.createElement('button');
  b.innerHTML = svg;
  b.title = title;
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    fn();
  });
  return b;
}

function render(items) {
  list.textContent = '';
  if (!items.length) { // 从 ☰ 菜单打开时可能还没下载过
    const empty = document.createElement('div');
    empty.className = 'dl-empty';
    empty.textContent = T.noDownloads;
    list.append(empty);
  }
  for (const d of items) {
    const row = document.createElement('div');
    row.className = 'item ' + ({ completed: 'done', progressing: 'going', cancelled: 'cancelled' }[d.state] || 'bad');
    row.insertAdjacentHTML('beforeend', FILE);
    const text = document.createElement('div');
    text.className = 'text';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = d.name;
    const status = document.createElement('div');
    status.className = 'status';
    text.append(name, status);
    row.append(text);
    if (d.state === 'progressing') {
      status.textContent = d.total ? `${size(d.received)} / ${size(d.total)}` : size(d.received);
      if (d.total) {
        const bar = document.createElement('div');
        bar.className = 'bar';
        const fill = document.createElement('i');
        fill.style.width = `${Math.round((d.received / d.total) * 100)}%`;
        bar.append(fill);
        text.append(bar);
      }
      row.append(button(CROSS, T.cancel, () => panel.send('cancel', d.id)));
    } else if (d.state === 'completed') {
      status.textContent = size(d.total || d.received);
      row.title = d.name;
      row.addEventListener('click', () => panel.send('open', d.id));
      row.append(button(FOLDER, T.showInFolder, () => panel.send('show', d.id)));
    } else {
      status.textContent = d.state === 'cancelled' ? T.cancelled : T.failed;
    }
    list.append(row);
  }
  panel.send('size', Math.ceil(document.getElementById('list').getBoundingClientRect().height) + 2);
}

panel.on((d) => {
  render(d.items || []);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') panel.send('close');
});
