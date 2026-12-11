// 乌龟播放器 (照 DuckDuckGo 的 Duck Player 做): YouTube 视频换成知新自己的一页, 用 YouTube 的隐私模式 (youtube-nocookie.com) 放。
// 三种: always 总是 / ask 每次问 (默认) / never 从不。
// interacted: 在 YouTube 上点过「不用了」又勾了「记住我的选择」, 以后不再盖那一层, 只在视频角上留小图标。

const MODES = ['always', 'ask', 'never'];

// 「1m30s」「90s」「90」都认; 认不出来就是 0
function parseTime(s) {
  if (!s) return 0;
  s = String(s);
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0;
  const units = { h: 3600, m: 60, s: 1 };
  for (const [, n, u] of s.matchAll(/(\d+)([hms])/g)) total += Number(n) * units[u];
  return total;
}

// YouTube 视频的网址 → { id, t }; 不是视频就是 null
function ytVideo(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.replace(/^(www|m)\./, '');
    let id = null;
    if (host === 'youtube.com' && u.pathname === '/watch') id = u.searchParams.get('v');
    else if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    return { id, t: parseTime(u.searchParams.get('t') || u.searchParams.get('start')) };
  } catch {
    return null;
  }
}

const isYouTube = (url) => {
  try {
    return /^(www\.|m\.)?youtube\.com$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
};

const watchUrl = (v) => `https://www.youtube.com/watch?v=${v.id}${v.t > 0 ? `&t=${v.t}s` : ''}`;

function createTurtle(store) {
  const d = store.data;
  return {
    values: () => ({ mode: MODES.includes(d.mode) ? d.mode : 'ask', interacted: d.interacted === true }),
    set({ mode, interacted } = {}) {
      if (MODES.includes(mode)) d.mode = mode;
      if (typeof interacted === 'boolean') d.interacted = interacted;
      store.save();
    },
  };
}

module.exports = { createTurtle, ytVideo, parseTime, isYouTube, watchUrl, MODES };
