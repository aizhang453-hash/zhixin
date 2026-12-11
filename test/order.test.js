const test = require('node:test');
const assert = require('node:assert');
const { safeIndex, reorder } = require('../src/order.js');

// 1 2 3 4, 其中 2 和 3 分屏
const tabs = () => [{ id: 1 }, { id: 2, pair: 3 }, { id: 3, pair: 2 }, { id: 4 }];

test('新标签不插进分屏的两个中间', () => {
  const t = tabs();
  assert.equal(safeIndex(t, 2), 3);
  assert.equal(safeIndex(t, 1), 1);
  assert.equal(safeIndex(t, 3), 3);
  assert.equal(safeIndex(t, 99), 4);
  assert.equal(safeIndex(t, -1), 0);
});

test('拖完的新顺序', () => {
  const t = tabs();
  assert.deepEqual(reorder(t, [4, 1, 2, 3]).map((x) => x.id), [4, 1, 2, 3]);
  assert.deepEqual(reorder(t, [3, 2, 1, 4]).map((x) => x.id), [3, 2, 1, 4]); // 分屏两个对调也行
  assert.equal(reorder(t, [2, 1, 3, 4]), null); // 分屏的被拆开
  assert.equal(reorder(t, [1, 2, 3]), null); // 少了一个
  assert.equal(reorder(t, [1, 1, 2, 3]), null); // 重复
  assert.equal(reorder(t, [1, 2, 3, 9]), null); // 没有这个标签
  assert.equal(reorder(t, 'x'), null);
});

test('固定的标签都在最左边', () => {
  const t = [{ id: 1, pinned: true }, { id: 2, pinned: true }, { id: 3 }, { id: 4 }];
  assert.equal(safeIndex(t, 0), 2); // 普通的新标签不进固定的那一段
  assert.equal(safeIndex(t, 1), 2);
  assert.equal(safeIndex(t, 3), 3);
  assert.equal(safeIndex(t, 99, true), 2); // 固定的放在那一段的最后
  assert.equal(safeIndex(t, 1, true), 1);
  assert.deepEqual(reorder(t, [2, 1, 4, 3]).map((x) => x.id), [2, 1, 4, 3]);
  assert.equal(reorder(t, [1, 3, 2, 4]), null); // 固定的跑到普通的后面
  assert.equal(reorder(t, [3, 1, 2, 4]), null);
});
