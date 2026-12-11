// 乌龟播放器 (照 DuckDuckGo 的 Duck Player 做): 用 YouTube 的隐私模式 (youtube-nocookie.com) 放视频
const T = strings(navigator.language, zhixin.platform);
document.documentElement.lang = navigator.language;
document.title = T.turtle;
const $ = (id) => document.getElementById(id);

const q = new URLSearchParams(location.search);
const id = q.get('v') || '';
const start = parseInt(q.get('t'), 10) || 0;

$('name').textContent = T.turtle;
$('info').title = T.moreInfo;
$('info').setAttribute('aria-label', T.moreInfo);
$('tip').textContent = T.turtleInfo;
$('gear').title = T.settings;
$('gear').setAttribute('aria-label', T.settings);
$('yt').textContent = T.watchOnYouTube;
$('always-text').textContent = T.turtleAlwaysHere;

const ERRORS = { noEmbed: T.playerNoEmbed, age: T.playerAge, bot: T.playerBot, bad: T.playerBadId };
function showError(kind) {
  $('video').remove();
  $('err').textContent = ERRORS[kind] || '';
  $('err').hidden = false;
}

if (/^[\w-]{11}$/.test(id)) {
  const u = new URL(`https://www.youtube-nocookie.com/embed/${id}`);
  u.searchParams.set('iv_load_policy', '1');
  u.searchParams.set('autoplay', '1');
  u.searchParams.set('rel', '0');
  u.searchParams.set('modestbranding', '1');
  u.searchParams.set('color', 'white');
  if (start > 0) u.searchParams.set('start', String(start));
  $('video').src = u.href;
} else {
  showError('bad');
  $('yt').hidden = true;
}

// 「i」: 点了出一句这个播放器有什么用, 再点或点别处收起
const tip = (on) => {
  $('tip').hidden = !on;
  $('info').classList.toggle('on', on);
};
$('info').addEventListener('click', (e) => {
  e.stopPropagation();
  tip($('tip').hidden);
});
document.addEventListener('click', () => tip(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') tip(false);
});

// 每次问的时候才有这个勾: 勾上就是以后都在这里打开
zhixin.ask('info').then((r) => {
  if (r?.mode === 'ask' || r?.mode === 'always') {
    $('always').hidden = r.mode !== 'ask';
    $('always-box').checked = r.mode === 'always';
  }
});
$('always-box').addEventListener('change', () => zhixin.ask('always', $('always-box').checked));
$('gear').addEventListener('click', () => zhixin.ask('settings'));
$('yt').addEventListener('click', () => zhixin.ask('youtube'));

// 主程序从视频里读到的: 视频的名字、放不了的原因
zhixin.on((m) => {
  if (m?.title) document.title = m.title;
  if (m?.error) showError(m.error);
});
