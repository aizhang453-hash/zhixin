const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { uniquePath } = require('../src/files.js');
const { stepZoom } = require('../src/zoom.js');

test('下载重名加 (1)', () => {
  const have = new Set([path.join('/d', 'a.pdf'), path.join('/d', 'a (1).pdf')]);
  const ex = (p) => have.has(p);
  assert.equal(uniquePath('/d', 'b.pdf', ex), path.join('/d', 'b.pdf'));
  assert.equal(uniquePath('/d', 'a.pdf', ex), path.join('/d', 'a (2).pdf'));
  assert.equal(uniquePath('/d', 'x/y:z', ex), path.join('/d', 'x_y_z'));
  assert.equal(uniquePath('/d', '', ex), path.join('/d', 'download'));
});

test('放大缩小一档一档', () => {
  assert.equal(stepZoom(1, 1), 1.1);
  assert.equal(stepZoom(1, -1), 0.9);
  assert.equal(stepZoom(5, 1), 5);
  assert.equal(stepZoom(0.25, -1), 0.25);
  assert.equal(stepZoom(1.18, 1), 1.25);
  assert.equal(stepZoom(1.18, -1), 1.1);
});
