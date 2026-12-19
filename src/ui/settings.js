// 设置页: 搜索引擎、乌龟播放器、书签栏、Tor 网桥、默认浏览器, 还有去密码、导入、删除浏览数据的按钮。
const T = strings(navigator.language, zhixin.platform);
document.documentElement.lang = navigator.language;
document.title = T.settings;
const $ = (id) => document.getElementById(id);
const plain = (s) => s.replace(/…$/, '');

$('h').textContent = T.settings;
$('l-engine').textContent = T.searchEngine;
$('l-turtle').textContent = T.turtle;
const NAMES = { always: T.modeAlways, ask: T.modeAsk, never: T.modeNever };
for (const b of $('turtle').querySelectorAll('button')) b.textContent = NAMES[b.dataset.v];
$('l-bar').textContent = T.showBookmarksBar;
$('l-bridges').textContent = T.torBridges;
for (const [v, name] of [['off', T.bridgesOff], ['obfs4', 'obfs4'], ['snowflake', 'Snowflake'], ['meek', 'meek'], ['custom', T.bridgesCustom]]) $('bridges').add(new Option(name, v));
$('custom').placeholder = 'obfs4 192.0.2.1:443 …';
$('l-default').textContent = T.defaultBrowser;
$('is-default').textContent = T.isDefault;
$('set-default').textContent = T.setDefault;
$('l-pw').textContent = T.passwords;
$('pw').textContent = T.manage;
$('l-import').textContent = plain(T.importChrome);
$('import').textContent = T.importBtn;
$('l-fire').textContent = T.fire;
$('fire').textContent = T.clearBtn + '…';

async function load() {
  const s = await zhixin.ask('get');
  if (!s) return;
  const sel = $('engine');
  if (!sel.options.length) for (const e of s.engines) sel.add(new Option(e.name, e.key));
  sel.value = s.engine;
  for (const b of $('turtle').querySelectorAll('button')) {
    const on = b.dataset.v === s.turtle;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
  $('bar').checked = s.bar;
  if (document.activeElement !== $('custom')) $('custom').value = s.bridges.custom;
  $('bridges').value = s.bridges.mode;
  $('row-custom').hidden = s.bridges.mode !== 'custom';
  $('row-default').hidden = !s.mac;
  $('is-default').hidden = !s.isDefault;
  $('set-default').hidden = s.isDefault;
}

$('turtle').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  await zhixin.ask('turtle', b.dataset.v);
  load();
});
$('engine').addEventListener('change', () => zhixin.ask('engine', $('engine').value));
$('bar').addEventListener('change', () => zhixin.ask('bar', $('bar').checked));
// Tor 网桥: 选了「自己填」下面出一个框, 一行一个; 填完 (离开框) 才存
const saveBridges = () => zhixin.ask('bridges', { mode: $('bridges').value, custom: $('custom').value });
$('bridges').addEventListener('change', async () => {
  $('row-custom').hidden = $('bridges').value !== 'custom';
  await saveBridges();
  if ($('bridges').value === 'custom' && !$('custom').value) $('custom').focus();
});
$('custom').addEventListener('change', saveBridges);
$('set-default').addEventListener('click', async () => {
  await zhixin.ask('setDefault');
  setTimeout(load, 1500); // 系统问完才知道改没改
});
$('pw').addEventListener('click', () => zhixin.ask('passwords'));
$('import').addEventListener('click', () => zhixin.ask('import'));
$('fire').addEventListener('click', () => zhixin.ask('fire'));

zhixin.on((m) => {
  if (m === 'changed') load();
});
window.addEventListener('focus', load); // 在系统设置里改了默认浏览器, 回来就对了
load();
