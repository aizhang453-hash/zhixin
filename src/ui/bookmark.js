// 点星星以后弹出的小框: 改书签的名字、放进哪个文件夹, 或者删掉。回车、Esc、点到别处都算完成。
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const head = document.getElementById('head');
const name = document.getElementById('name');
const folder = document.getElementById('folder');
document.getElementById('remove').textContent = T.remove;
document.getElementById('done').textContent = T.done;

panel.on((d) => {
  if (typeof d.title === 'string') {
    head.textContent = d.added ? T.bookmarkAdded : d.folder ? T.editFolder : T.editBookmark;
    name.value = d.title;
  }
  if (Array.isArray(d.folders)) {
    folder.textContent = '';
    for (const f of d.folders) {
      const o = document.createElement('option');
      o.value = f.id == null ? '' : String(f.id);
      o.textContent = '\u3000'.repeat(f.depth) + f.title; // 里面一层的往右缩一格
      folder.append(o);
    }
    folder.value = d.parent == null ? '' : String(d.parent);
  }
  if (d.select) {
    name.focus();
    name.select();
  }
});
name.addEventListener('input', () => panel.send('title', name.value));
folder.addEventListener('change', () => panel.send('folder', folder.value === '' ? null : Number(folder.value)));
document.getElementById('f').addEventListener('submit', (e) => {
  e.preventDefault();
  panel.send('done');
});
document.getElementById('remove').addEventListener('click', () => panel.send('remove'));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing) panel.send('done');
});
