// 把一样东西存成 JSON 文件 (历史记录、书签、上次开着的标签)。
// 改了以后等一会儿再一起写 (改得很快时不会一直写盘); 先写到临时文件再换过去, 写到一半断电也不会坏。
const fs = require('node:fs');
const path = require('node:path');

function jsonFile(file, fallback, delay = 1000) {
  let data = fallback;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    // 没有或坏了就从头开始
  }
  let timer = null;
  const write = () => {
    clearTimeout(timer);
    timer = null;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(store.data));
      fs.renameSync(file + '.tmp', file);
    } catch (e) {
      console.error('存不了', file, e.message);
    }
  };
  const store = {
    data,
    save() {
      if (!timer) timer = setTimeout(write, delay);
    },
    flush() {
      if (timer) write();
    },
  };
  return store;
}

module.exports = { jsonFile };
