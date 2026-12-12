const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fileOf, isWengu, HOME } = require('../src/wengu.js');

test('温故的网址: 只给温故文件夹里的文件', () => {
  const dir = path.resolve('/tmp/wengu-files');
  assert.equal(fileOf(dir, HOME), path.join(dir, 'index.html'));
  assert.equal(fileOf(dir, 'wengu://app/js/app.js?v=1#/read'), path.join(dir, 'js', 'app.js'));
  assert.equal(fileOf(dir, 'wengu://app/js/%E4%B9%A6.js'), path.join(dir, 'js', '书.js'));
  assert.equal(fileOf(dir, 'wengu://app/../secret.txt'), path.join(dir, 'secret.txt')); // 网址里的 .. 本来就会被去掉
  assert.equal(fileOf(dir, 'wengu://app/%2e%2e/%2e%2e/etc/passwd'), path.join(dir, 'etc', 'passwd')); // 也被去掉了, 还在温故文件夹里
  assert.equal(fileOf(dir, 'wengu://app/js/..%2f..%2f..%2fetc/passwd'), null);
  assert.equal(fileOf(dir, 'wengu://other/index.html'), null);
  assert.equal(fileOf(dir, 'https://app/index.html'), null);
  assert.equal(fileOf(dir, 'wengu://app/%zz'), null);
});

test('认得出温故的网址', () => {
  assert.ok(isWengu('wengu://app/#/read'));
  assert.ok(!isWengu('https://aizhang453-hash.github.io/wengu/'));
  assert.ok(!isWengu(null));
});
