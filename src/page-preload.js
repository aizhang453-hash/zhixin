// 每个标签页都带着, 但只在自己的页面 (历史记录、书签管理) 里放出跟主程序说话的办法;
// 网上的网页什么都拿不到。主程序那边也会再看一遍是不是自己的页面。
// 网页里嵌的小网页 (iframe) 也会跑这个文件 (为了让 Cookie 弹窗的程序进得去), 但这里什么都不做:
// 不然嵌着的别家网页能装成登录框, 骗你把这个网站存的密码填进去。
const { contextBridge, ipcRenderer } = require('electron');

const top = window.top === window;

if (top && location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('zhixin', {
    platform: process.platform,
    ask: (action, arg) => ipcRenderer.invoke('page', String(action), arg),
    on: (fn) => ipcRenderer.on('page', (_e, what) => fn(what)),
  });
}

// ---- 记住密码 (只在网上的网页里; 这段代码跑在网页看不见的地方, 网页自己的程序碰不到) ----
// 提交登录表单时把用户名和密码交给主程序 (主程序问你存不存);
// 点进用户名或密码框时告诉主程序框在哪 (存过的话主程序在框下面列出来, 你点了才填)。
if (top && /^https?:$/.test(location.protocol)) {
  const shown = (el) => el.getClientRects().length > 0;
  const pwFields = (scope = document) => [...scope.querySelectorAll('input[type=password]')].filter(shown);
  const isUserType = (el) => ['text', 'email', 'tel'].includes(el.type);
  // 密码框前面最近的一个文字框当用户名
  const userFieldFor = (pw) => {
    const scope = pw.form || document;
    const named = scope.querySelector('input[autocomplete~=username]');
    if (named && shown(named)) return named;
    const inputs = [...scope.querySelectorAll('input')].filter(shown);
    for (let i = inputs.indexOf(pw) - 1; i >= 0; i--) if (isUserType(inputs[i])) return inputs[i];
    return null;
  };
  let sent = '';
  const capture = (pw) => {
    pw = pw || pwFields().find((f) => f.value);
    if (!pw || !pw.value) return;
    const user = userFieldFor(pw);
    const data = { username: user ? user.value.trim() : '', password: pw.value };
    const key = `${data.username}\n${data.password}`;
    if (key === sent) return;
    sent = key;
    ipcRenderer.send('pw', 'submit', data);
  };
  document.addEventListener('submit', (e) => capture(pwFields(e.target).find((f) => f.value)), true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.type === 'password') capture(e.target);
    else if (e.target === focused) ipcRenderer.send('pw', 'typing');
  }, true);
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, input[type=submit]');
    if (b && b.type === 'submit') capture();
  }, true);

  // 点进登录框: 告诉主程序框的位置
  let focused = null;
  const loginField = (el) => {
    if (!(el instanceof HTMLInputElement)) return false;
    if (el.type === 'password') return true;
    if (!isUserType(el)) return false;
    const pw = pwFields(el.form || document)[0];
    return !!pw && userFieldFor(pw) === el;
  };
  document.addEventListener('focusin', (e) => {
    if (!loginField(e.target)) return;
    focused = e.target;
    const r = focused.getBoundingClientRect();
    ipcRenderer.send('pw', 'focus', { left: r.left, bottom: r.bottom, width: r.width });
  }, true);
  document.addEventListener('focusout', (e) => {
    if (e.target !== focused) return;
    ipcRenderer.send('pw', 'blur');
  }, true);

  // 主程序给了你选的那一个: 填进去
  const setValue = (el, v) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  ipcRenderer.on('pw-fill', (_e, d) => {
    const base = focused && focused.isConnected ? focused : pwFields()[0];
    if (!base) return;
    const pw = base.type === 'password' ? base : pwFields(base.form || document)[0];
    if (!pw) return;
    const user = userFieldFor(pw);
    if (user && d.username) setValue(user, d.username);
    setValue(pw, d.password);
    sent = `${d.username}\n${d.password}`; // 填进去的再提交, 不用问存不存
  });
}
