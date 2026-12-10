# 知新 (Zhixin)

自己做的浏览器。用 Electron (谷歌的 Chromium 内核) 做, 苹果电脑和 Windows 都要能用 (Windows 还没试过)。

## 开发

要先装 Node, 再 `npm install`。

- 运行: `npm start`
- 单元测试: `npm test`
- 全部自动检查 (苹果电脑, 会弹窗口、截图): `BROWSER_SHOT=<放截图的文件夹> npx electron .`
- 打包苹果版: `npm run mac` (在 `dist/mac-arm64/Zhixin.app`)
- 打包 Windows 版: `npm run win`

## 用到的别人的东西

- [Electron](https://www.electronjs.org/) (MIT)
- 拦广告和跟踪器: [@ghostery/adblocker-electron](https://github.com/ghostery/adblocker) (MPL-2.0), 名单来自 EasyList、EasyPrivacy、uBlock Origin、EasyList China
- 自动拒绝 Cookie 弹窗: [@duckduckgo/autoconsent](https://github.com/duckduckgo/autoconsent) (MPL-2.0)
