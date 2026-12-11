// 从 Chrome 导入: 选 Chrome 里的哪个个人资料 (只有一个就不显示), 勾书签、密码, 点导入。
const T = strings(navigator.language, zhixin.platform);
document.documentElement.lang = navigator.language;
document.title = T.importTitle;
document.getElementById('h').textContent = T.importTitle;
const f = document.getElementById('f');
const profile = document.getElementById('profile');
const bm = document.getElementById('bm');
const pw = document.getElementById('pw');
const go = document.getElementById('go');
const msg = document.getElementById('msg');
document.getElementById('bm-l').textContent = T.bookmarks;
document.getElementById('pw-l').textContent = T.passwords;
go.textContent = T.importGo;

const say = (text) => {
  msg.textContent = text;
  msg.hidden = !text;
};
const sync = () => { go.disabled = !bm.checked && !pw.checked; };
bm.addEventListener('change', sync);
pw.addEventListener('change', sync);

async function start() {
  const info = await zhixin.ask('info');
  if (!info?.profiles?.length) {
    say(T.importNone);
    return;
  }
  for (const p of info.profiles) {
    const o = document.createElement('option');
    o.value = p.dir;
    o.textContent = p.name;
    profile.append(o);
  }
  profile.hidden = info.profiles.length < 2;
  if (!info.passwords) {
    document.getElementById('pw-row').hidden = true;
    pw.checked = false;
  }
  f.hidden = false;
  sync();
}

f.addEventListener('submit', async (e) => {
  e.preventDefault();
  go.disabled = true;
  say(T.importing);
  const r = await zhixin.ask('run', { profile: profile.value, bookmarks: bm.checked, passwords: pw.checked });
  sync();
  if (!r) return say('');
  if (r.error === 'none') return say(T.importNone);
  const parts = [];
  if (r.bookmarks != null) parts.push(r.bookmarks === 1 ? T.importBm1 : T.importBm.replace('%d', r.bookmarks));
  if (r.passwords != null) parts.push(r.passwords === 1 ? T.importPw1 : T.importPw.replace('%d', r.passwords));
  const lines = [];
  if (parts.length) lines.push(T.importDone.replace('%s', parts.join(T.importAnd)));
  if (r.error === 'key') lines.push(T.importNoKey);
  say(lines.join('\n'));
});

start();
