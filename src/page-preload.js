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

// ---- 用 POST 提交表单: 先告诉主程序 (主程序会把网址里的跟踪尾巴去掉重新打开, 这种不能那样改, 不然填的东西就丢了; 见 main.js cleanNav) ----
if (top && /^https?:$/.test(location.protocol)) {
  addEventListener('submit', (e) => {
    const s = e.submitter;
    const form = e.target;
    const method = s?.hasAttribute('formmethod') ? s.formMethod : form.method;
    if (String(method).toLowerCase() !== 'post') return;
    try {
      ipcRenderer.sendSync('zhixin-post', String(s?.hasAttribute('formaction') ? s.formAction : form.action));
    } catch {}
  }, true);
}

// ---- 网站说它有 .onion 版 (<meta http-equiv="onion-location" content="http://….onion/…">; 响应头那种主程序自己看): 告诉主程序, 地址栏里给个按钮 ----
if (top && location.protocol === 'https:') {
  addEventListener('DOMContentLoaded', () => {
    const m = [...document.querySelectorAll('head meta[http-equiv]')].find((x) => x.httpEquiv.toLowerCase() === 'onion-location');
    if (m?.content) ipcRenderer.send('zhixin-onion', String(m.content).trim().slice(0, 2000));
  }, { once: true });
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

  // 点进登录框、填邮箱的框: 告诉主程序框的位置 (存过账号就列账号; 登录了 DuckDuckGo 邮箱, 填邮箱的框列 Duck 地址)
  let focused = null;
  const loginField = (el) => {
    if (!(el instanceof HTMLInputElement)) return false;
    if (el.type === 'password') return true;
    if (!isUserType(el)) return false;
    const pw = pwFields(el.form || document)[0];
    return !!pw && userFieldFor(pw) === el;
  };
  const emailField = (el) => el instanceof HTMLInputElement && !el.readOnly && !el.disabled && (el.type === 'email'
    || (el.type === 'text' && /e-?mail|邮箱|郵箱|電郵|电邮/i.test([el.name, el.id, el.autocomplete, el.placeholder, el.getAttribute('aria-label')].join(' '))));
  // 注册的表单: 有两个密码框 (再输一次), 或者网页标明要新密码
  const signupForm = (el) => {
    const scope = el.form || document;
    return pwFields(scope).length >= 2 || !!scope.querySelector('input[autocomplete~=new-password]');
  };
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    const login = loginField(el);
    const email = emailField(el);
    if (!login && !email) return;
    focused = el;
    const r = focused.getBoundingClientRect();
    // 注册表单里的密码框 (不是「现在的密码」): 主程序给一个建议的高强度密码
    const newpw = el.type === 'password' && el.autocomplete !== 'current-password' && signupForm(el);
    const maxlen = newpw && el.maxLength > 0 ? el.maxLength : 0;
    ipcRenderer.send('pw', 'focus', { left: r.left, bottom: r.bottom, width: r.width, login, email, signup: email && signupForm(el), newpw, maxlen });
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
  // 建议的密码: 填进这个框, 表单里别的新密码框 (再输一次那个) 也填上; 提交时照常问存不存
  ipcRenderer.on('pw-gen-fill', (_e, password) => {
    if (typeof password !== 'string' || !focused || !focused.isConnected || focused.type !== 'password') return;
    for (const f of pwFields(focused.form || document)) {
      if (f === focused || (f.autocomplete !== 'current-password' && !f.value)) setValue(f, password);
    }
  });
  ipcRenderer.on('duck-fill', (_e, address) => {
    if (focused && focused.isConnected && emailField(focused) && typeof address === 'string') setValue(focused, address);
  });
}

// ---- DuckDuckGo 邮箱: 在它的网页 duckduckgo.com/email 上, 像它的扩展那样跟网页说话
// (说法照它开源的 duckduckgo-autofill, Apache-2.0)。你在那里登录, 网页把 Duck 用户名和凭证交过来, 主程序加密存好;
// 它的设置页里退出也走这里。无痕窗口里主程序不答应, 网页就照常说要装扩展。
if (top && location.origin === 'https://duckduckgo.com' && location.pathname.startsWith('/email')) {
  const tell = (m) => window.postMessage(m, window.origin);
  const capabilities = { addUserData: true, getUserData: true, removeUserData: true };
  let state = 'off'; // off 不管; waiting 等网页交凭证; in 登录着
  const signedIn = (userData, shouldLog) => {
    state = 'in';
    tell({ deviceSignedIn: { value: true, shouldLog, userData, capabilities } });
  };
  window.addEventListener('message', async (e) => {
    const m = e.data;
    if (e.source !== window || e.origin !== window.origin || !m || typeof m !== 'object') return;
    if (m.addUserData && state === 'waiting') {
      const { userName, token, cohort } = m.addUserData;
      const r = await ipcRenderer.invoke('duck', 'signIn', { userName, token, cohort });
      if (r?.userData) signedIn(r.userData, true);
    } else if (m.removeUserData && state === 'in') {
      await ipcRenderer.invoke('duck', 'signOut');
      state = 'waiting'; // 在这一页又登录也收
      tell({ deviceSignedIn: { value: false } });
    }
  });
  const start = async () => {
    const s = await ipcRenderer.invoke('duck', 'state');
    if (!s || s.off) return;
    tell({ isApp: false });
    if (s.userData) signedIn(s.userData, false);
    else {
      state = 'waiting';
      tell({ signMeIn: true });
    }
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}
