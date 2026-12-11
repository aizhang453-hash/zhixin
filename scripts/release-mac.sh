#!/bin/sh
# 做发布页上用的苹果电脑压缩包 dist/Zhixin-版本-mac-arm64.zip (自动更新从发布页下载它)
set -e
cd "$(dirname "$0")/.."
V=$(node -p "require('./package.json').version")
npm run mac
codesign --force --deep --sign - dist/mac-arm64/Zhixin.app
codesign --verify --deep --strict dist/mac-arm64/Zhixin.app
rm -f "dist/Zhixin-$V-mac-arm64.zip"
ditto -c -k --keepParent dist/mac-arm64/Zhixin.app "dist/Zhixin-$V-mac-arm64.zip"
echo "dist/Zhixin-$V-mac-arm64.zip"
