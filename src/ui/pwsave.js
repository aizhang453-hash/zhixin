// 提交登录表单以后弹的小框: 保存密码？ 用户名能改
const T = strings(navigator.language, panel.platform);
document.documentElement.lang = navigator.language;
const head = document.getElementById('head');
const user = document.getElementById('user');
const pass = document.getElementById('pass');
document.getElementById('lu').textContent = T.username;
document.getElementById('lp').textContent = T.password;
document.getElementById('no').textContent = T.notNow;
const save = document.getElementById('save');

panel.on((d) => {
  head.textContent = d.update ? T.updatePw : T.savePw;
  save.textContent = d.update ? T.updateBtn : T.saveBtn;
  user.value = d.username;
  pass.value = d.password;
  panel.send('size', document.getElementById('f').offsetHeight + 2);
});
document.getElementById('f').addEventListener('submit', (e) => {
  e.preventDefault();
  panel.send('save', { username: user.value, password: pass.value });
});
document.getElementById('no').addEventListener('click', () => panel.send('no'));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing) panel.send('no');
});
