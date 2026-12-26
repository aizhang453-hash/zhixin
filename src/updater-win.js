// 自动更新里只有 Windows 才用的几步 (updater.js 用): 解压、检查、退出后换上新的。
// 知新在 Windows 上是解压出来就能用的一个文件夹, 没有安装程序。有人会直接解压在「下载」或桌面里,
// 旁边就是他自己的文件, 所以只一个一个换知新自己的文件, 绝不动整个文件夹。
const path = require('node:path');
const { execFile, spawnSync } = require('node:child_process');

// Electron 的 fs 把 app.asar 当成文件夹, 删、挪都会出错, 要用原来的
let fs;
try {
  fs = require('original-fs');
} catch {
  fs = require('node:fs'); // 单元测试 (不在 Electron 里)
}

const EXE = 'Zhixin.exe';
const system = (...p) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', ...p);

// Windows 10 起自带 tar, 能解 zip。在那个文件夹里用短名字, 路径里有中文也不怕
function unzip(zip, dir) {
  fs.mkdirSync(dir, { recursive: true });
  return new Promise((resolve, reject) => {
    execFile(system('tar.exe'), ['-xf', path.basename(zip), '-C', path.relative(path.dirname(zip), dir)],
      { cwd: path.dirname(zip), timeout: 5 * 60 * 1000, windowsHide: true }, (err) => (err ? reject(err) : resolve()));
  });
}

// 读程序包 (app.asar) 里的 package.json: 前面 16 个字节是长度, 然后是文件清单, 再后面是文件内容
function packageOf(asar) {
  const fd = fs.openSync(asar, 'r');
  const read = (length, at) => {
    const b = Buffer.alloc(length);
    if (fs.readSync(fd, b, 0, length, at) !== length) throw new Error('asar');
    return b;
  };
  try {
    const head = read(16, 0);
    const list = JSON.parse(read(Math.min(head.readUInt32LE(12), 64 * 1024 * 1024), 16).toString('utf8'));
    const f = list.files['package.json'];
    return JSON.parse(read(f.size, 8 + head.readUInt32LE(4) + Number(f.offset)).toString('utf8'));
  } finally {
    fs.closeSync(fd);
  }
}

// 解开的程序: 是知新、版本对、要紧的文件都在
async function check(dir, version) {
  if (!fs.statSync(path.join(dir, EXE)).isFile() || !fs.statSync(path.join(dir, 'locales')).isDirectory()) throw new Error('not ours');
  const pkg = packageOf(path.join(dir, 'resources', 'app.asar'));
  if (pkg.name !== 'zhixin' || pkg.version !== version) throw new Error('not ours');
}

// 新版本在这台电脑上打得开吗: 知新没有正式签名, Windows 11 的「智能应用控制」可能不让新的运行 (每个新文件单独判断)。
// 先试开一下 (main.js 看到 CAN_RUN 马上退出), 打不开就不换, 不然换完就没有能用的知新了
const CAN_RUN = '--zhixin-can-run';
function canRun(dir) {
  return new Promise((resolve) => {
    try {
      execFile(path.join(dir, EXE), [CAN_RUN], { cwd: system(), timeout: 60 * 1000, windowsHide: true }, (err) => resolve(!err));
    } catch {
      resolve(false);
    }
  });
}

// 退出后换文件的小帮手 (Windows 自带的 PowerShell; 里面只写英文, 免得编码出错)。路径从环境变量给, 不怕特别的字符。
//   1. 等知新真的关了; 用户马上又打开了就算了, 下次再换
//   2. 旧文件挪进 old: 先挪 Zhixin.exe, 换的时候就打不开半新半旧的知新
//   3. 新文件挪进来: Zhixin.exe 放最后
//   4. 中间出错就全部挪回去; 都好了才删旧的
// 都在同一个文件夹里改名, 很快。resources、locales 里也是一个一个换, 不是知新的文件不碰
const SWAP = `$ErrorActionPreference = 'Stop'
$app = $env:ZHIXIN_APP; $new = $env:ZHIXIN_NEW; $tmp = $env:ZHIXIN_TMP
$old = [IO.Path]::Combine($tmp, 'old')
$exe = [IO.Path]::Combine($app, '${EXE}')
[Environment]::CurrentDirectory = $env:SystemRoot; Set-Location -LiteralPath $env:SystemRoot

# 1 still running, 2 opened again, 3 nothing to install, 4 put back, 5 could not put everything back
function Stop-Here($code) { [IO.File]::WriteAllText([IO.Path]::Combine($tmp, 'result.txt'), [string]$code); exit $code }
function Test-Any($p) { [IO.File]::Exists($p) -or [IO.Directory]::Exists($p) }
function Move-One($from, $to) {
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($to))
  for ($i = 0; ; $i++) {
    try {
      if ([IO.Directory]::Exists($from)) { [IO.Directory]::Move($from, $to) } else { [IO.File]::Move($from, $to) }
      return
    } catch { if ($i -ge 24) { throw } }
    Start-Sleep -Milliseconds 200
  }
}
function Test-Running { @(Get-Process -Name Zhixin -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }).Count -gt 0 }

try { if (-not [Diagnostics.Process]::GetProcessById([int]$env:ZHIXIN_PID).WaitForExit(120000)) { Stop-Here 1 } } catch [ArgumentException] { }
for ($i = 0; $i -lt 50 -and (Test-Running); $i++) { Start-Sleep -Milliseconds 200 }
if (Test-Running) { Stop-Here 2 }

if (-not [IO.File]::Exists([IO.Path]::Combine($new, '${EXE}'))) { Stop-Here 3 }
$names = @()
foreach ($f in [IO.Directory]::GetFiles($new)) { $names += [IO.Path]::GetFileName($f) }
foreach ($d in [IO.Directory]::GetDirectories($new)) {
  foreach ($c in [IO.Directory]::GetFileSystemEntries($d)) { $names += [IO.Path]::Combine([IO.Path]::GetFileName($d), [IO.Path]::GetFileName($c)) }
}
$rest = @($names | Where-Object { $_ -ne '${EXE}' })

$out = @(); $in = @()
try {
  foreach ($n in @('${EXE}') + $rest) {
    $p = [IO.Path]::Combine($app, $n)
    if (Test-Any $p) { Move-One $p ([IO.Path]::Combine($old, $n)); $out += $n }
  }
  foreach ($n in $rest + @('${EXE}')) { Move-One ([IO.Path]::Combine($new, $n)) ([IO.Path]::Combine($app, $n)); $in += $n }
} catch {
  $bad = $false
  [array]::Reverse($in); [array]::Reverse($out)
  foreach ($n in $in) { try { Move-One ([IO.Path]::Combine($app, $n)) ([IO.Path]::Combine($new, $n)) } catch { $bad = $true } }
  foreach ($n in $out) { try { Move-One ([IO.Path]::Combine($old, $n)) ([IO.Path]::Combine($app, $n)) } catch { $bad = $true } }
  if ($bad) { Stop-Here 5 }
  Stop-Here 4
}
for ($i = 0; $i -lt 25; $i++) {
  try { [IO.Directory]::Delete($tmp, $true); break } catch { Start-Sleep -Milliseconds 200 }
}
exit 0
`;

// 开那个小帮手 (知新关了它还在), 换不了就还是旧的。
// 不能直接用 detached 开 PowerShell: 没有命令行窗口时它一声不响就退出, 什么都不做。
// 先开一个看不见的 cmd, 让它去开 PowerShell: 用的是同一个看不见的窗口, 知新退出时也不会被一起关掉
function swap({ appPath, fresh, tmpDir, pid }) {
  if (!fs.existsSync(path.join(appPath, EXE)) || !fs.existsSync(path.join(fresh, EXE))) return false; // 程序改了名字就不换
  fs.writeFileSync(path.join(tmpDir, 'swap.ps1'), SWAP);
  const r = spawnSync(system('cmd.exe'),
    ['/d', '/c', 'start', '""', '/b', system('WindowsPowerShell', 'v1.0', 'powershell.exe'),
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', 'swap.ps1'], // 只写短名字: 路径里有 % & 这些字符 cmd 会认错
    { cwd: tmpDir, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, timeout: 10000,
      env: { ...process.env, ZHIXIN_APP: appPath, ZHIXIN_NEW: fresh, ZHIXIN_TMP: tmpDir, ZHIXIN_PID: String(pid) } });
  return r.status === 0;
}

module.exports = { unzip, check, canRun, swap, packageOf, fs, CAN_RUN };
