// 下载: 跟 Chrome 一样直接存进下载文件夹 (重名加编号), 记下进度; 有变化就叫 onChange。
// 只记这次打开程序以后的下载 (文件本身一直留在下载文件夹里)。
// 无痕、Tor 窗口下的只在那种窗口的列表里 (group 是那个 session), 平常窗口看不到; 那种窗口全关了就从列表里拿掉。
const { app, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { uniquePath } = require('./files.js');
const quarantine = require('./quarantine.js');

const list = []; // 新的在前
let nextId = 1;
const askWhere = new Set(); // 「图片另存为…」的网址: 下载时先问存在哪
const ours = new Set(); // 知新自己开始的下载 (右键「另存为」这些), 不算网页自己要下的, 不用问
let onChange = () => {};
const HOLD = '.zhixin-wait-'; // 正在问要不要下的, 先存成下载文件夹里藏起来的这个名字

// 知新自己开始下载; ask: 先问存在哪
function start(wc, url, { ask = false } = {}) {
  ours.add(url);
  if (ask) askWhere.add(url);
  wc.downloadURL(url);
}

// 上次没问完就关了程序, 留下的藏起来的文件删掉
let swept = false;
function sweep(dir) {
  if (swept) return;
  swept = true;
  fs.readdir(dir, (err, names) => {
    if (!err) for (const n of names) if (n.startsWith(HOLD)) fs.rm(path.join(dir, n), { force: true }, () => {});
  });
}

// gate(item, 网页): 网页自己要下载时问一下: 'allow' 照下, 'block' 不下, 给 Promise 就等回答 (true 下, false 不下)
function track(session, changed, { priv = false, gate = null } = {}) {
  onChange = changed;
  const group = priv ? session : null;
  session.on('will-download', (e, item, wc) => {
    const url = item.getURL();
    const verdict = ours.delete(url) || !gate ? 'allow' : gate(item, wc);
    if (verdict === 'block') return e.preventDefault();
    const dir = app.getPath('downloads');
    const id = nextId++;
    const waiting = verdict !== 'allow';
    if (askWhere.delete(url)) {
      item.setSaveDialogOptions({ defaultPath: path.join(dir, item.getFilename()) });
    } else if (waiting) {
      sweep(dir);
      item.setSavePath(path.join(dir, `${HOLD}${id}-${item.getFilename()}`));
      item.pause(); // 问完再下 (很小的文件可能已经下完了)
    } else {
      item.setSavePath(uniquePath(dir, item.getFilename()));
    }
    // hidden: 存的是藏起来的名字, 名字照原来的显示, 下完了再换成真的名字
    const d = { id, group, item, name: item.getFilename(), path: item.getSavePath(), received: 0, total: 0, state: 'progressing', hidden: waiting, waiting };
    const update = () => {
      d.received = item.getReceivedBytes();
      d.total = item.getTotalBytes();
      if (item.getSavePath() && !d.hidden) {
        d.path = item.getSavePath();
        d.name = path.basename(d.path);
      }
    };
    if (!waiting) list.unshift(d);
    item.on('updated', (_e2, state) => {
      update();
      d.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      if (!d.waiting) onChange();
    });
    item.once('done', (_e2, state) => {
      update();
      d.item = null;
      d.done = state;
      d.noPath = !item.getSavePath();
      if (!d.waiting) finish(d);
    });
    if (waiting) {
      Promise.resolve(verdict).then((ok) => {
        d.waiting = false;
        if (!ok) { // 不下: 还在下的取消 (下了一半的内核自己删), 下好了的删掉
          if (d.item) d.item.cancel();
          else if (d.done === 'completed') fs.rm(d.path, { force: true }, () => {});
          return;
        }
        list.unshift(d);
        if (d.done) finish(d);
        else {
          if (d.item.isPaused()) d.item.resume();
          onChange();
        }
      }, () => {});
    }
    onChange();
  });
}

async function finish(d) {
  const state = d.done;
  if (state === 'completed' && d.hidden) { // 问完允许了: 换成真的名字
    const to = uniquePath(path.dirname(d.path), d.name);
    try {
      await fs.promises.rename(d.path, to);
      d.path = to;
      d.name = path.basename(to);
      d.hidden = false;
    } catch {}
  }
  // 下完了先打上「从网上下载的」记号, 再算下完 (不然列表里能抢先点开)
  if (state === 'completed') await quarantine.mark(d.path);
  d.state = state; // completed、cancelled、interrupted
  // 问存在哪时点了取消: 不算一次下载
  if (state === 'cancelled' && d.noPath && list.includes(d)) list.splice(list.indexOf(d), 1);
  if (state === 'completed' && process.platform === 'darwin') app.dock?.downloadFinished(d.path);
  onChange();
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

module.exports = { track, start, summary, items, open, show, cancel, clearDone, forget };
