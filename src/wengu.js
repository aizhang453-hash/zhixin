// 温故 (用户自己的学习网站) 整个装在知新里: wengu://app/ 打开程序里带的温故文件。
// 温故存的东西 (卡片、题目、同步的设置……) 放在单独的存储 persist:wengu 里: 一键删除、拦广告、翻译这些都碰不到它;
// 只有这个存储认 wengu://, 平常的网页打不开温故。
const path = require('node:path');
const { kindsOf } = require('./perms.js');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { protocol, session, net } = require('electron');

const SCHEME = 'wengu';
const HOME = 'wengu://app/';
const PARTITION = 'persist:wengu';
const isWengu = (url) => typeof url === 'string' && /^wengu:/i.test(url);

// 要在程序准备好以前调 (Electron 的规定): 像 https 一样能存东西 (localStorage、IndexedDB)、能 fetch
function registerScheme() {
  protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true },
  }]);
}

// 温故的文件在哪: 打包好的程序里带着 (Resources/wengu); 开发时用旁边的温故仓库 (~/game/wengu)
function wenguDir(app) {
  if (process.env.ZHIXIN_WENGU) return path.resolve(process.env.ZHIXIN_WENGU);
  return app.isPackaged ? path.join(process.resourcesPath, 'wengu') : path.resolve(__dirname, '..', '..', 'wengu');
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.m4a': 'audio/mp4', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};

// wengu://app/路径 → 温故文件夹里的那个文件 (出不了这个文件夹)
function fileOf(dir, url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== SCHEME + ':' || u.host !== 'app') return null;
  let p;
  try {
    p = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(dir, p);
  return file.startsWith(dir + path.sep) ? file : null;
}

function serve(dir) {
  return async (req) => {
    const file = fileOf(dir, req.url);
    let ok = false;
    try {
      ok = !!file && fs.statSync(file).isFile();
    } catch {}
    if (!ok) return new Response('', { status: 404 });
    const r = await net.fetch(pathToFileURL(file).href);
    const type = TYPES[path.extname(file).toLowerCase()] || r.headers.get('content-type') || 'application/octet-stream';
    return new Response(r.body, { headers: { 'content-type': type, 'cache-control': 'no-cache' } });
  };
}

// 温故的存储: 打开温故的文件; 温故要的权限 (天气的定位、录音的麦克风、扫码的摄像头、粘贴) 直接给 —— 是程序自己带的
// grant(kinds, cb): 摄像头、麦克风还要苹果系统同意 (跟平常网页一样走主程序的 grant)
function setupSession({ dir, track, grant = null }) {
  const ses = session.fromPartition(PARTITION);
  ses.protocol.handle(SCHEME, serve(dir));
  const ours = (u) => isWengu(u || '');
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    const ok = permission !== 'openExternal' && ours(details.requestingUrl || wc.getURL());
    const kinds = ok && permission === 'media' && grant ? kindsOf(permission, details) : null;
    if (kinds) return grant(kinds, cb);
    cb(ok);
  });
  ses.setPermissionCheckHandler((_wc, permission, origin) => permission !== 'openExternal' && ours(origin));
  if (track) track(ses);
  return ses;
}

// 标签上的图标: 温故自己的图标 (工具栏打不开 wengu://, 换成 data: 网址)
let iconCache;
function iconData(dir) {
  if (iconCache === undefined) {
    try {
      iconCache = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(dir, 'icon.svg')).toString('base64');
    } catch {
      iconCache = null;
    }
  }
  return iconCache;
}

module.exports = { HOME, PARTITION, isWengu, registerScheme, wenguDir, fileOf, setupSession, iconData };
