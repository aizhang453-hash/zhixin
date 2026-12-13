// 地址栏要不要标「不安全」: 没加密的 http 网页标, 本机的 (localhost、127.x、::1) 和 Tor 的 .onion 不标 (Chrome、Brave 也这样)
function notSecure(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'http:') return false;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h === '[::1]' || /^127(\.\d{1,3}){3}$/.test(h)) return false;
  if (h.endsWith('.onion')) return false;
  return true;
}

module.exports = { notSecure };
