// 地址栏 (或新标签页中间的框) 下面的提示: 一行一个, 主程序给内容和选中第几行; 点一行就打开 (按下去就算, 不等松开)
const rowsEl = document.getElementById('rows');
const ICON = {
  search: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>',
  url: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>',
};
const decode = (u) => u.replace(/(%[89a-f][0-9a-f]|%20)+/gi, (m) => {
  try { return decodeURIComponent(m); } catch { return m; }
});

let q = '';
function render(rows) {
  rowsEl.textContent = '';
  rows.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'row ' + r.kind;
    const icon = document.createElement('span');
    icon.className = 'icon';
    icon.innerHTML = ICON[r.kind];
    const main = document.createElement('span');
    main.className = 'main';
    if (r.kind === 'search' && i > 0 && r.text.toLowerCase().startsWith(q.toLowerCase())) {
      // 搜索建议: 自己打的照常, 后面补上的加粗
      const b = document.createElement('b');
      b.textContent = r.text.slice(q.length);
      main.append(r.text.slice(0, q.length), b);
    } else if (r.kind === 'url') {
      main.textContent = decode(r.text);
    } else {
      main.textContent = r.text;
    }
    row.append(icon, main);
    row.addEventListener('pointerdown', (e) => {
      if (e.button === 0) panel.send('pick', i);
    });
    rowsEl.append(row);
  });
}

panel.on((d) => {
  if (d.rows) {
    q = d.q || '';
    render(d.rows);
  }
  if (typeof d.sel === 'number') {
    [...rowsEl.children].forEach((el, i) => el.classList.toggle('sel', i === d.sel));
  }
});
