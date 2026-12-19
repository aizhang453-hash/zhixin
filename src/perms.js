// 网站要的权限 (摄像头、麦克风、位置、通知、读剪贴板): 每个网站 (按 origin) 允许过、不允许过什么都记下来。
const KINDS = ['camera', 'microphone', 'location', 'notifications', 'clipboard', 'downloads', 'popups']; // downloads: 自动下载好几个文件 (不是 Electron 的权限, main.js dlGate 问); popups: 没点就开的弹出窗口 (main.js popupBlocked 问)

// Electron 给的权限名 -> 我们的几样; 不认识的返回 null (一律不给)
function kindsOf(permission, details = {}) {
  if (permission === 'media') {
    const types = details.mediaTypes || (details.mediaType ? [details.mediaType] : []);
    const out = [];
    if (types.includes('video')) out.push('camera');
    if (types.includes('audio')) out.push('microphone');
    return out.length ? out : null;
  }
  return { geolocation: ['location'], notifications: ['notifications'], 'clipboard-read': ['clipboard'] }[permission] || null;
}

function originOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.origin : '';
  } catch {
    return '';
  }
}

// store: 存盘的 (jsonfile) 或只在内存里的 (无痕窗口)
function createPerms(store) {
  if (!store.data || typeof store.data.sites !== 'object') store.data = { sites: {} };
  const sites = () => store.data.sites;
  return {
    get: (origin, kind) => sites()[origin]?.[kind] || null,
    set(origin, kind, value) {
      if (!origin || !KINDS.includes(kind)) return;
      const s = sites()[origin] || (sites()[origin] = {});
      s[kind] = value === 'allow' ? 'allow' : 'block';
      store.save?.();
    },
    // 这个网站记过的, 按固定的顺序
    list: (origin) => KINDS.filter((k) => sites()[origin]?.[k]).map((k) => ({ kind: k, value: sites()[origin][k] })),
  };
}

module.exports = { KINDS, kindsOf, originOf, createPerms };
