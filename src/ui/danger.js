// 危险网站的警告页。网址上带着 url (原来的网址) 和 kind (phishing 骗密码的, malware 放病毒的)。
const T = strings(navigator.language);
document.documentElement.lang = navigator.language;
const params = new URLSearchParams(location.search);
const url = params.get('url') || '';
document.title = T.dangerTitle;
document.getElementById('what').textContent = T.dangerTitle;
document.getElementById('why').textContent = params.get('kind') === 'malware' ? T.dangerMalware : T.dangerPhishing;
let host = '';
try { host = new URL(url).host; } catch { /* 网址坏了就不写 */ }
document.getElementById('host').textContent = host;
const back = document.getElementById('back');
back.textContent = T.dangerBack;
back.addEventListener('click', () => zhixin.ask('back'));
const go = document.getElementById('go');
go.textContent = T.dangerGo;
go.addEventListener('click', () => zhixin.ask('go'));
back.focus();
