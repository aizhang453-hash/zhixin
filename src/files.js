// 下载的文件放哪: 下载文件夹里已经有同名的, 就跟 Chrome 一样在后面加 (1)、(2)……
const fs = require('node:fs');
const path = require('node:path');

function uniquePath(dir, name, exists = fs.existsSync) {
  const clean = (name || 'download').replace(/[/\\:*?"<>|]/g, '_');
  const ext = path.extname(clean);
  const stem = clean.slice(0, clean.length - ext.length);
  let p = path.join(dir, clean);
  for (let i = 1; exists(p); i++) p = path.join(dir, `${stem} (${i})${ext}`);
  return p;
}

module.exports = { uniquePath };
