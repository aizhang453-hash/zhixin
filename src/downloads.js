// 下载: 跟 Chrome 一样直接存进下载文件夹 (重名加编号), 记下进度; 有变化就叫 onChange。
// 只记这次打开程序以后的下载 (文件本身一直留在下载文件夹里)。
// 无痕、Tor 窗口下的只在那种窗口的列表里 (group 是那个 session), 平常窗口看不到; 那种窗口全关了就从列表里拿掉。
const { app, shell } = require('electron');
const path = require('node:path');
const { uniquePath } = require('./files.js');
const quarantine = require('./quarantine.js');

const list = []; // 新的在前
let nextId = 1;
const askWhere = new Set(); // 「图片另存为…」的网址: 下载时先问存在哪
let onChange = () => {};

function track(session, changed, { priv = false } = {}) {
  onChange = changed;
  const group = priv ? session : null;
  session.on('will-download', (_e, item) => {
    const dir = app.getPath('downloads');
    if (askWhere.delete(item.getURL())) {
      item.setSaveDialogOptions({ defaultPath: path.join(dir, item.getFilename()) });
    } else {
      item.setSavePath(uniquePath(dir, item.getFilename()));
    }
    const d = { id: nextId++, group, item, name: item.getFilename(), path: item.getSavePath(), received: 0, total: 0, state: 'progressing' };
    const update = () => {
      d.received = item.getReceivedBytes();
      d.total = item.getTotalBytes();
      if (item.getSavePath()) {
        d.path = item.getSavePath();
        d.name = path.basename(d.path);
      }
    };
    list.unshift(d);
    item.on('updated', (_e2, state) => {
      update();
      d.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      onChange();
    });
    item.once('done', async (_e2, state) => {
      update();
      d.item = null;
      // 下完了先打上「从网上下载的」记号, 再算下完 (不然列表里能抢先点开)
      if (state === 'completed') await quarantine.mark(d.path);
      d.state = state; // completed、cancelled、interrupted
      // 问存在哪时点了取消: 不算一次下载
      if (state === 'cancelled' && !item.getSavePath() && list.includes(d)) list.splice(list.indexOf(d), 1);
      if (state === 'completed' && process.platform === 'darwin') app.dock?.downloadFinished(d.path);
      onChange();
    });
    onChange();
  });
}

const mine = (group) => list.filter((d) => d.group === (group || null));

// 给工具栏的下载按钮: 一共几个、几个还在下、整体进度 (0 到 1, 不知道总大小时是 -1)
// group: 无痕、Tor 窗口给它的 session, 平常的窗口不给
function summary(group = null) {
  const own = mine(group);
  const going = own.filter((d) => d.state === 'progressing');
  const total = going.reduce((n, d) => n + d.total, 0);
  const got = going.reduce((n, d) => n + d.received, 0);
  const known = going.length && going.every((d) => d.total > 0);
  return { count: own.length, active: going.length, progress: known ? got / total : -1 };
}

// 给下载列表那个小窗
const items = (group = null) => mine(group).map(({ id, name, state, received, total }) => ({ id, name, state, received, total }));

const find = (id, group = null) => list.find((d) => d.id === id && d.group === group);
function open(id, group) {
  const d = find(id, group);
  if (d && d.state === 'completed') shell.openPath(d.path);
}
function show(id, group) {
  const d = find(id, group);
  if (d && d.path) shell.showItemInFolder(d.path);
}
function cancel(id, group) {
  find(id, group)?.item?.cancel();
}

// 无痕、Tor 窗口全关了: 那边的下载从列表里拿掉 (还在下的取消, 下好的文件留着)
function forget(group) {
  if (!group) return;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].group !== group) continue;
    list[i].item?.cancel();
    list.splice(i, 1);
  }
  onChange();
}

// 一键删除时: 平常窗口列表里下完的、取消的都拿掉 (文件本身不动), 正在下的留着
function clearDone() {
  for (let i = list.length - 1; i >= 0; i--) if (!list[i].group && list[i].state !== 'progressing') list.splice(i, 1);
  onChange();
}

module.exports = { track, summary, items, open, show, cancel, askWhere, clearDone, forget };
