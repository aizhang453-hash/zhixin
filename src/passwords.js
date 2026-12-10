// 存着的密码: 每条 { id, origin, username, secret, t }; secret 是加密过的密码 (base64)。
// crypt = { encrypt(text) -> Buffer, decrypt(Buffer) -> text }, 平常用系统的钥匙串 (Electron safeStorage)。
function createPasswords(store, crypt, now = Date.now) {
  if (!store.data || !Array.isArray(store.data.items)) store.data = { items: [], next: 1 };
  const d = () => store.data;
  const find = (origin, username) => d().items.find((x) => x.origin === origin && x.username === username);
  const open = (x) => crypt.decrypt(Buffer.from(x.secret, 'base64'));
  return {
    // 不带密码的列表 (按网站、用户名排)
    list: () => d().items.map(({ id, origin, username }) => ({ id, origin, username }))
      .sort((a, b) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username)),
    forOrigin: (origin) => d().items.filter((x) => x.origin === origin)
      .sort((a, b) => b.t - a.t).map(({ id, username }) => ({ id, username })),
    // 提交了表单: 'same' 存过一样的, 'update' 用户名存过、密码不一样, 'new' 没存过
    status(origin, username, password) {
      const x = find(origin, username);
      if (!x) return 'new';
      return open(x) === password ? 'same' : 'update';
    },
    save(origin, username, password) {
      if (!origin || !password) return null;
      const secret = crypt.encrypt(password).toString('base64');
      let x = find(origin, username);
      if (x) Object.assign(x, { secret, t: now() });
      else {
        x = { id: d().next++, origin, username, secret, t: now() };
        d().items.push(x);
      }
      store.save();
      return x.id;
    },
    get(id) {
      const x = d().items.find((y) => y.id === id);
      return x ? { origin: x.origin, username: x.username, password: open(x) } : null;
    },
    used(id) {
      const x = d().items.find((y) => y.id === id);
      if (x) {
        x.t = now();
        store.save();
      }
    },
    remove(id) {
      d().items = d().items.filter((x) => x.id !== id);
      store.save();
    },
  };
}

module.exports = { createPasswords };
