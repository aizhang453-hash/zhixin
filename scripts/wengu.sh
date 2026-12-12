#!/bin/sh
# 打包前把温故的网页文件复制进来 (wengu-web/web, 打包时放进程序的 Resources/wengu)。
# 用温故给 iPhone、iPad App 复制文件的那个脚本 (照它 sw.js 里的名单), 两边带的文件一样。
# 温故在旁边的 ../wengu (另一个仓库); 别的地方用 WENGU=路径
set -e
cd "$(dirname "$0")/.."
W=${WENGU:-../wengu}
if [ ! -f "$W/ios/copy-web.sh" ]; then
  echo "找不到温故 ($W): 把温故仓库放在知新旁边, 或者用 WENGU=路径" >&2
  exit 1
fi
rm -rf wengu-web
SRCROOT="$(cd "$W/ios" && pwd)" TARGET_BUILD_DIR="$PWD" UNLOCALIZED_RESOURCES_FOLDER_PATH=wengu-web sh "$W/ios/copy-web.sh"
# 记下带的是温故的哪个版本 (还有没提交的改动就标出来)
c=$(git -C "$W" rev-parse --short HEAD)
[ -z "$(git -C "$W" status --porcelain)" ] || c="$c+改动"
echo "$c" > wengu-web/web/zhixin-wengu.txt
echo "温故 $c"
