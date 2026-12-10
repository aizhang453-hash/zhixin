// DuckDuckGo 邮箱 (Email Protection): 在它的网页 duckduckgo.com/email 上登录以后, 存下 Duck 用户名和凭证 (凭证加密),
// 拿凭证跟它的服务器要新的私密地址。做法照 DuckDuckGo 开源的扩展 (duckduckgo-privacy-extension 的 email-autofill.js, Apache-2.0)。
// store.data: { userName, token (加密过, base64), cohort, nextAlias (先要好的下一个私密地址, 不带 @duck.com) }
// crypt = { encrypt(text) -> Buffer, decrypt(Buffer) -> text }, 跟密码一样用系统的钥匙串; fetch 是 Electron 的 net.fetch。
const API = 'https://quack.duckduckgo.com/api/email/addresses';
const DOMAIN = '@duck.com';
const validUser = (u) => typeof u === 'string' && /^[a-z0-9_]{1,100}$/.test(u);
const validToken = (t) => typeof t === 'string' && /^[a-z0-9]{1,500}$/.test(t);
const validAlias = (a) => typeof a === 'string' && /^[a-z0-9-]{1,100}$/.test(a);

function createDuckMail(store, crypt, fetch) {
  if (!store.data || typeof store.data !== 'object') store.data = {};
  const d = () => store.data;
  const token = () => {
    try {
      return d().token ? crypt.decrypt(Buffer.from(d().token, 'base64')) : '';
    } catch {
      return ''; // 钥匙串打不开
    }
  };
  const signedIn = () => validUser(d().userName) && !!d().token;

  // 跟服务器要一个新的私密地址, 存成下一个用的; 同时只要一次
  let asking = null;
  function fetchAlias() {
    if (asking) return asking;
    const t = token();
    if (!t) return Promise.resolve(false);
    const who = d().userName;
    asking = (async () => {
      try {
        const r = await fetch(API, { method: 'POST', headers: { Authorization: `Bearer ${t}` } });
        if (!r.ok) return false;
        const { address } = await r.json();
        if (!validAlias(address) || d().userName !== who) return false; // 中途退出或换了人, 不要了
        d().nextAlias = address;
        store.save();
        return true;
      } catch {
        return false; // 没网
      } finally {
        asking = null;
      }
    })();
    return asking;
  }

  return {
    signedIn,
    // 在它网页上登录了: 网页交来 { userName, token, cohort }
    async signIn(u) {
      const { userName, token: t, cohort } = u || {};
      if (!validUser(userName) || !validToken(t)) return false;
      if (signedIn() && d().userName === userName && token() === t) return true;
      store.data = { userName, token: crypt.encrypt(t).toString('base64') };
      if (typeof cohort === 'string' && cohort.length < 100) store.data.cohort = cohort;
      store.save();
      await fetchAlias();
      return true;
    },
    signOut() {
      store.data = {};
      store.save();
    },
    // 给它网页的设置页看 (它的扩展也是这样给的)
    userData() {
      if (!signedIn()) return null;
      const u = { userName: d().userName, token: token() };
      if (d().nextAlias) u.nextAlias = d().nextAlias;
      if (d().cohort) u.cohort = d().cohort;
      return u;
    },
    personal: () => (signedIn() ? d().userName + DOMAIN : ''),
    // 用掉先要好的那个私密地址, 再去要下一个
    async takePrivate() {
      if (!signedIn()) return '';
      if (!d().nextAlias) await fetchAlias();
      const a = d().nextAlias;
      if (!validAlias(a)) return '';
      delete d().nextAlias;
      store.save();
      fetchAlias();
      return a + DOMAIN;
    },
    // 打开程序时: 登录着、手里没有下一个私密地址就先要一个
    warm() {
      if (signedIn() && !d().nextAlias) fetchAlias();
    },
  };
}

module.exports = { createDuckMail, API };
