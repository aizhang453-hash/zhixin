# 知新 (Zhixin)

自己做的浏览器。用 Electron (谷歌的 Chromium 内核) 做, 苹果电脑 (M 系列芯片) 和 Windows (64 位) 都能用。

## 下载

在 [发布页](https://github.com/aizhang453-hash/zhixin/releases/latest) 下载: 苹果电脑用 `mac-arm64.zip`, Windows 用 `win-x64.zip`。

Windows 上:

- 不用安装: 把压缩包整个解压, 双击里面的 `Zhixin.exe`
- 程序没有正式签名, 第一次打开时 Windows 可能会拦一下: 点「更多信息」, 再点「仍要运行」。开着 Windows 11「智能应用控制」的电脑可能直接不让打开
- 会自动更新 (v0.9.0 还不会, 之后的版本才会): 在后台下载好, 退出再打开就是新版本。新版本在这台电脑上打不开就不换, 还用旧的
- 自动更新要能往知新的文件夹里写东西, 所以别放在 Program Files 里
- 还不能设为默认浏览器, 也不能从 Chrome 导入密码

## 开发

要先装 Node, 再 `npm install`。

- 运行: `npm start`
- 单元测试: `npm test`
- 全部自动检查 (会开测试窗口、截图, 约 10 分钟): `BROWSER_SHOT=<放截图的文件夹> npx electron .` (Windows 上在 Git Bash 里跑)
- 打包苹果版: `npm run mac` (在 `dist.noindex/mac-arm64/Zhixin.app`)
- 打包 Windows 版: 在 Git Bash 里 `npm run win` (在 `dist.noindex/win-unpacked/Zhixin.exe` 和 `dist.noindex/Zhixin-版本-win-x64.zip`, 自动更新用的, 传到发布页)
- 发布苹果版 (自动更新用的 zip): `scripts/release-mac.sh`, 把 `dist.noindex/Zhixin-版本-mac-arm64.zip` 传到 GitHub 发布页
- 每次发新版, 苹果和 Windows 的 zip 都要传: 少了哪个, 那种电脑就不会更新

## 用到的别人的东西

- [Electron](https://www.electronjs.org/) (MIT)
- 拦广告和跟踪器: [@ghostery/adblocker-electron](https://github.com/ghostery/adblocker) (MPL-2.0), 名单来自 EasyList、EasyPrivacy、uBlock Origin、EasyList China
- 自动拒绝 Cookie 弹窗: [@duckduckgo/autoconsent](https://github.com/duckduckgo/autoconsent) (MPL-2.0)
- 网页翻译: Firefox 的翻译引擎 [bergamot-translator](https://github.com/browsermt/bergamot-translator) (MPL-2.0, `src/vendor/bergamot-translator.js` 来自 Firefox 源码), 翻译模型是 Mozilla 公开的 [Firefox 翻译模型](https://github.com/mozilla/firefox-translations-models), 第一次用时从 Mozilla 下载
- 危险网站名单: [malware-filter](https://gitlab.com/malware-filter) 的 URLhaus 名单 (CC0 / MIT) 和钓鱼网站名单 (CC BY-SA 4.0, 来源 OpenPhish、PhishTank 等)
- Tor 窗口: [Tor](https://www.torproject.org/) (Tor Expert Bundle, BSD 许可), 第一次开 Tor 窗口时从 Tor 官方的服务器下载 (核对过指纹)
- 防指纹的做法照 [Brave](https://github.com/brave/brave-browser/wiki/Fingerprinting-Protections) 公开的说明 (掺杂音), 代码是自己写的
- 温故: 打包时从旁边的 [温故](https://github.com/aizhang453-hash/wengu) 仓库复制网页文件 (`scripts/wengu.sh`)
