// 网页全屏时上面正中间的提示: 「按 Esc 退出全屏」(Esc 画成一个键)
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const [before, after] = T.fullNote.split('%s');
const key = document.createElement('kbd');
key.textContent = 'Esc';
document.getElementById('note').append(before, key, after);
// 点了也收起来 (焦点主程序会还给网页)
document.addEventListener('mousedown', () => panel.send('hide'));
