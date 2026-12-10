// 点星星以后弹出的小框: 改书签的名字, 或者删掉。回车、Esc、点到别处都算完成。
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const head = document.getElementById('head');
const name = document.getElementById('name');
document.getElementById('remove').textContent = T.remove;
document.getElementById('done').textContent = T.done;

panel.on((d) => {
  if (typeof d.title === 'string') {
    head.textContent = d.added ? T.bookmarkAdded : T.editBookmark;
    name.value = d.title;
  }
  if (d.select) {
    name.focus();
    name.select();
  }
});
name.addEventListener('input', () => panel.send('title', name.value));
document.getElementById('f').addEventListener('submit', (e) => {
  e.preventDefault();
  panel.send('done');
});
document.getElementById('remove').addEventListener('click', () => panel.send('remove'));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing) panel.send('done');
});
