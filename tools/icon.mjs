// 程序图标的几种画法 (1024 见方, 圆角方块照苹果的格子放在 100..924)。
// 用法: node tools/icon.mjs <几号> > build/icon.svg ; 不写几号就印出所有画法的名字
// 用户 2026-12-10 选了 3 号新芽; build/icon.png 是用无头 Chrome 把 icon.svg 截成 1024 见方 (透明底) 的图
const CARD = '<rect x="100" y="100" width="824" height="824" rx="185"';
const bg = (id, a, b) => `<linearGradient id="bg${id}" x1="0" y1="0" x2="0.25" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

// 印章: 跟温故的「温」一样, 方块里一圈细边、中间一个大字
function seal(id, a, b) {
  return `<defs>${bg(id, a, b)}</defs>
  ${CARD} fill="url(#bg${id})"/>
  <rect x="168" y="168" width="688" height="688" rx="120" fill="none" stroke="#fff" stroke-width="30" opacity="0.85"/>
  <text x="512" y="700" font-size="470" text-anchor="middle" fill="#fff" font-family="'Songti SC','STSong',serif" font-weight="900">新</text>`;
}

// 新芽: 一根茎两片叶子
function sprout(id) {
  return `<defs>${bg(id, '#4fb37b', '#1d6b47')}</defs>
  ${CARD} fill="url(#bg${id})"/>
  <rect x="380" y="790" width="264" height="34" rx="17" fill="#fff" opacity="0.55"/>
  <path d="M512 806 C508 700 510 590 522 478" fill="none" stroke="#fff" stroke-width="24" stroke-linecap="round"/>
  <g fill="#fff">
    <path d="M516 542 C430 540 300 500 262 360 C380 330 500 380 516 542 Z"/>
    <path d="M520 474 C540 330 660 230 790 250 C770 400 650 474 520 474 Z"/>
  </g>`;
}

// 地球: 跟标签上没有图标时的小地球一样的线条
function globe(id) {
  return `<defs>${bg(id, '#4a8fe0', '#1a4f9c')}</defs>
  ${CARD} fill="url(#bg${id})"/>
  <g fill="none" stroke="#fff" stroke-width="34" stroke-linecap="round">
    <circle cx="512" cy="512" r="270"/>
    <path d="M242 512 H782"/>
    <path d="M512 242 C590 320 630 410 630 512 C630 614 590 704 512 782 C434 704 394 614 394 512 C394 410 434 320 512 242 Z"/>
    <path d="M285 370 H739 M285 654 H739" stroke-width="26" opacity="0.8"/>
  </g>`;
}

export const DESIGNS = {
  1: ['蓝色印章「新」', (id) => seal(id, '#3a7bc8', '#17457e')],
  2: ['红色印章「新」(跟温故一样的红)', (id) => seal(id, '#c9463b', '#962a22')],
  3: ['新芽', sprout],
  4: ['地球', globe],
};

export function iconSvg(n, id = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${DESIGNS[n][1](id)}</svg>\n`;
}

if (process.argv[1]?.endsWith('icon.mjs')) {
  const n = process.argv[2];
  if (!DESIGNS[n]) {
    for (const [k, [name]] of Object.entries(DESIGNS)) console.error(k, name);
    process.exit(1);
  }
  process.stdout.write(iconSvg(n));
}
