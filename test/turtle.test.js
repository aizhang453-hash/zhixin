const test = require('node:test');
const assert = require('node:assert');
const { createTurtle, ytVideo, parseTime, isYouTube, watchUrl } = require('../src/turtle.js');

test('乌龟播放器: 认出 YouTube 视频的网址', () => {
  assert.deepEqual(ytVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { id: 'dQw4w9WgXcQ', t: 0 });
  assert.deepEqual(ytVideo('https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s'), { id: 'dQw4w9WgXcQ', t: 90 });
  assert.deepEqual(ytVideo('https://youtu.be/dQw4w9WgXcQ?t=42'), { id: 'dQw4w9WgXcQ', t: 42 });
  assert.equal(ytVideo('https://www.youtube.com/'), null);
  assert.equal(ytVideo('https://www.youtube.com/watch?v=short'), null);
  assert.equal(ytVideo('https://example.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(ytVideo('javascript:alert(1)'), null);
  assert.equal(parseTime('1h2m3s'), 3723);
  assert.equal(parseTime('abc'), 0);
  assert.ok(isYouTube('https://www.youtube.com/feed'));
  assert.ok(!isYouTube('https://www.youtube-nocookie.com/embed/x'));
  assert.equal(watchUrl({ id: 'dQw4w9WgXcQ', t: 5 }), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s');
});

test('乌龟播放器: 默认每次问, 只认三种', () => {
  const store = { data: {}, save() {} };
  const t = createTurtle(store);
  assert.deepEqual(t.values(), { mode: 'ask', interacted: false });
  t.set({ mode: 'always' });
  t.set({ mode: 'bogus', interacted: true });
  assert.deepEqual(t.values(), { mode: 'always', interacted: true });
});
