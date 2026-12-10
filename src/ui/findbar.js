// 找字的框: 打字就找, 回车找下一个, Shift+回车找上一个, Esc 关掉
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const q = document.getElementById('q');
const count = document.getElementById('count');
const prev = document.getElementById('prev');
const next = document.getElementById('next');
document.getElementById('prev').title = T.findPrev;
document.getElementById('next').title = T.findNext;
document.getElementById('close').title = T.close;

let tab = null; // 现在管的是哪个标签 (换了标签才把框里的字换掉, 不然会盖掉正在打的字)
let last = { matches: 0, ordinal: 0 };

function showCount() {
  const has = q.value !== '';
  count.textContent = has ? `${last.ordinal}/${last.matches}` : '';
  document.body.classList.toggle('none', has && last.matches === 0);
  prev.disabled = next.disabled = !last.matches;
}

panel.on((d) => {
  if (d.tab !== tab) {
    tab = d.tab;
    q.value = d.text;
  }
  last = d;
  showCount();
  if (d.select) {
    q.focus();
    q.select();
  }
});

// 中文输入法还在选字时不找, 选好了再找
q.addEventListener('input', (e) => {
  if (e.isComposing) return;
  panel.send('text', q.value);
});
q.addEventListener('compositionend', () => panel.send('text', q.value));
q.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    panel.send(e.shiftKey ? 'prev' : 'next');
  } else if (e.key === 'Escape') {
    panel.send('close');
  }
});
prev.addEventListener('click', () => panel.send('prev'));
next.addEventListener('click', () => panel.send('next'));
document.getElementById('close').addEventListener('click', () => panel.send('close'));
