// 网站要共享屏幕时知新自己的选择小框 (苹果电脑上平常用系统的): 标签页 / 窗口 / 整个屏幕, 挑一个点「共享」
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const $ = (id) => document.getElementById(id);
$('cancel').textContent = T.cancel;
$('ok').textContent = T.shareBtn;
let groups = { tab: [], window: [], screen: [] };
let kind = 'tab';
let picked = null;

function draw() {
  $('seg').textContent = '';
  for (const [k, name] of [['tab', T.shareTabs], ['window', T.shareWindows], ['screen', T.shareScreens]]) {
    if (!groups[k]?.length) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.dataset.kind = k;
    b.className = k === kind ? 'on' : '';
    b.addEventListener('click', () => {
      kind = k;
      picked = null;
      draw();
    });
    $('seg').append(b);
  }
  $('grid').textContent = '';
  for (const x of groups[kind] || []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'item' + (x.id === picked ? ' on' : '');
    b.dataset.id = x.id;
    const pic = document.createElement('div');
    pic.className = 'pic';
    if (x.thumb) {
      const img = document.createElement('img');
      img.src = x.thumb;
      img.alt = '';
      pic.append(img);
    } else pic.textContent = (x.name || '?').trim().slice(0, 1).toUpperCase();
    const name = document.createElement('div');
    name.className = 'name';
    if (x.icon) {
      const ic = document.createElement('img');
      ic.src = x.icon;
      ic.alt = '';
      name.append(ic);
    }
    const t = document.createElement('span');
    t.textContent = x.name || '';
    name.append(t);
    name.title = x.name || '';
    b.append(pic, name);
    b.addEventListener('click', () => {
      picked = x.id;
      draw();
    });
    b.addEventListener('dblclick', () => panel.send('pick', x.id));
    $('grid').append(b);
  }
  $('ok').disabled = !picked;
}

panel.on((d) => {
  if (!d.groups) return;
  $('head').textContent = T.shareAsk.replace('%s', d.host || '');
  groups = d.groups;
  kind = ['tab', 'window', 'screen'].find((k) => groups[k]?.length) || 'tab';
  picked = null;
  draw();
  $('grid').scrollTop = 0;
});
$('ok').addEventListener('click', () => picked && panel.send('pick', picked));
$('cancel').addEventListener('click', () => panel.send('cancel'));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') panel.send('cancel');
  else if (e.key === 'Enter' && picked) panel.send('pick', picked);
});
