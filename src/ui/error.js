// 打不开时的提示页, 网页崩溃时也用它。网址上带着 code (出错的编号; 崩溃是 crash 或 oom) 和 url (原来的网址)。
const T = strings(navigator.language);
document.documentElement.lang = navigator.language;

const params = new URLSearchParams(location.search);
const kind = params.get('code') || '';
const code = Number(kind);
const url = params.get('url') || '';

const CRASH = { crash: T.crashed, oom: T.oom };
const WHAT = {
  [-105]: T.notFound,
  [-106]: T.offline,
  [-102]: T.refused,
  [-118]: T.timeout,
  [-7]: T.timeout,
};
let what = CRASH[kind] || WHAT[code];
if (!what && code <= -200 && code > -300) what = T.cert;
document.getElementById('what').textContent = what || T.cantOpen;
document.title = CRASH[kind] || T.cantOpen;

let host = '';
try { host = new URL(url).host; } catch { /* 网址坏了就不写 */ }
document.getElementById('host').textContent = host;

const retry = document.getElementById('retry');
retry.textContent = CRASH[kind] ? T.reload : T.retry;
if (/^(https?|wengu):\/\//i.test(url) || (CRASH[kind] && /^file:\/\//i.test(url))) retry.href = url;
else retry.remove();
