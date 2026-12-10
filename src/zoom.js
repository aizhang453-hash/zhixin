// 放大缩小: 跟 Chrome 一样一档一档地变
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

// dir 是 1 (放大) 或 -1 (缩小); 现在不在档上 (比如捏出来的) 就到最近的下一档
function stepZoom(now, dir) {
  if (dir > 0) return STEPS.find((z) => z > now + 0.001) ?? STEPS[STEPS.length - 1];
  return [...STEPS].reverse().find((z) => z < now - 0.001) ?? STEPS[0];
}

module.exports = { stepZoom };
