// 只给测试用 (BROWSER_SHOT): 测试窗口一直待在后面, 不把用户正在用的程序挤下去、不抢键盘。
// 苹果电脑上 win.show()、win.focus()、webContents.focus() 都会把整个程序提到最前面;
// 测试模式里换成假装的焦点: 自己记着哪个窗口、哪个网页「有焦点」, 照样发 focus / blur 事件;
// 网页里面用 Chromium 的焦点模拟 (开发者工具的 Emulation.setFocusEmulationEnabled):
// 只有「有焦点」的那个网页当自己有焦点, 换走了就跟真的一样失去焦点 (框里的 blur 照样发)。
const { app, BrowserWindow, webContents } = require('electron');

let curWin = null; // 假装有焦点的窗口
let curWc = null; // 假装有焦点的网页 (工具栏、标签、小框都算)
const stack = []; // 窗口焦点的先后, 关掉一个就回到上一个
const lastWcOf = new WeakMap(); // 每个窗口里最后有焦点的网页
const released = new WeakSet(); // 不再模拟的 (测试网页卡住时要拿掉, 挂着开发者工具时系统不报卡住)

const alive = (x) => x && !x.isDestroyed();

function emulate(wc, on) {
  if (!alive(wc) || released.has(wc)) return;
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
    // 网页还没起来时这句要等它起来才有回音, 不等
    wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: on }).catch(() => {});
  } catch {
    // 已经挂着别的开发者工具
  }
}

function setWc(wc) {
  if (wc === curWc) return;
  const old = curWc;
  curWc = wc;
  if (alive(old)) {
    emulate(old, false);
    old.emit('blur');
  }
  if (alive(wc)) {
    emulate(wc, true);
    wc.emit('focus');
  }
}

function setWin(win, wc) {
  if (win !== curWin) {
    const old = curWin;
    curWin = win;
    const i = stack.indexOf(win);
    if (i >= 0) stack.splice(i, 1);
    if (win) stack.push(win);
    if (alive(old)) old.emit('blur');
    if (alive(win)) win.emit('focus');
  }
  const last = wc || (win && lastWcOf.get(win));
  setWc(alive(last) ? last : alive(win) ? win.webContents : null);
}

function ownerOf(wc) {
  try {
    return wc.getOwnerBrowserWindow() || BrowserWindow.fromWebContents(wc);
  } catch {
    return null;
  }
}

function install() {
  const P = BrowserWindow.prototype;
  P.show = function show() {
    this.showInactive();
  };
  P.focus = function focus() {
    if (!this.isVisible()) this.showInactive();
    setWin(this);
  };
  P.isFocused = function isFocused() {
    return curWin === this;
  };
  BrowserWindow.getFocusedWindow = () => (alive(curWin) ? curWin : null);
  webContents.getFocusedWebContents = () => (alive(curWc) ? curWc : null);

  app.on('did-become-active', () => {
    module.exports.activated++;
    console.log('[前面] 测试程序到了最前面');
  });
  app.on('web-contents-created', (_e, wc) => {
    wc.focus = () => {
      const win = ownerOf(wc);
      if (alive(win)) {
        lastWcOf.set(win, wc);
        setWin(win, wc);
      } else setWc(wc);
    };
    wc.isFocused = () => curWc === wc;
    wc.once('destroyed', () => {
      if (curWc === wc) curWc = null;
    });
  });
  app.on('browser-window-created', (_e, win) => {
    // 放在所有普通窗口后面 (比普通窗口低一层), 不会盖住用户正在用的窗口; 截图照样能截
    win.setAlwaysOnTop(true, 'normal', -1);
    win.once('closed', () => {
      const i = stack.indexOf(win);
      if (i >= 0) stack.splice(i, 1);
      if (curWin !== win) return;
      curWin = null;
      curWc = null;
      const next = stack.at(-1);
      if (alive(next)) setWin(next); // 跟真的一样: 关掉一个窗口, 后面那个接着有焦点
    });
  });
}

// 不再模拟这个网页的焦点 (拿掉开发者工具)
function release(wc) {
  if (!alive(wc)) return;
  released.add(wc);
  try {
    if (wc.debugger.isAttached()) wc.debugger.detach();
  } catch {
    // 没挂着
  }
}

module.exports = { install, release, activated: 0 };
