(function (root, factory) {
  'use strict';
  const games = Object.freeze(factory().map(game => Object.freeze(game)));
  if (typeof module === 'object' && module.exports) module.exports = games;
  else root.GameCatalog = games;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // 游戏清单的唯一来源；更新后运行 npm run sync:catalog。
  return [
    { id: 'go', name: '围棋', category: '棋类', ready: true, summary: '黑白围地 · 人机 / 双人 / 解谜', description: '从一口气到一片势，在提子与围地之间思考。与电脑对弈、和朋友切磋，或从精选小题练习手筋。', detail: '9 / 13 / 19 路 · 三档 AI · 解谜', imageAlt: '暖木围棋盘上的黑白棋子、星位与提子局面', action: '进入棋局' },
    { id: 'gomoku', name: '五子棋', category: '棋类', ready: true, summary: '黑白对弈 · 三种棋盘 · 三档 AI', description: '从一枚棋子开始，在横、竖、斜线之间寻找机会。连续五子，即可赢下这一局。', detail: '13 / 15 / 19 路 · 三档 AI', imageAlt: '木质五子棋盘上的黑白棋子', action: '进入棋局' },
    { id: 'xiangqi', name: '中国象棋', category: '棋类', ready: true, summary: '人机 / 双人 · 三档 AI · 棋谱回看', description: '车行直路，马踏日字，炮隔一子。越过楚河汉界，在攻守之间谋下一步好棋。', detail: '人机 / 双人 · 三档 AI · 棋谱回看', imageAlt: '楚河汉界两侧的木质棋盘与红黑圆形象棋子', action: '进入棋局' },
    { id: 'junqi', name: '中国军棋', category: '棋类', ready: true, summary: '布阵博弈 · 明棋 / 暗棋 / 翻翻棋', description: '沿铁路调兵，在行营设防。排兵布阵，试探未知的军衔，守住自己的军旗。', detail: '两国军棋 · 人机 / 双人', imageAlt: '米绿色军棋盘与红蓝棋子', action: '进入棋局' },
    { id: 'minesweeper', name: '扫雷', category: '益智', ready: true, summary: '经典扫雷 · 三档 / 自定义 · 逻辑提示', description: '读懂每一个数字，标记可疑的方格。从一片安全区域出发，步步推理，扫清雷区。', detail: '三档 / 自定义 · 逻辑提示', imageAlt: '暖灰色凸起方格、红色旗帜与彩色扫雷数字', action: '开始排雷' },
    { id: 'sudoku', name: '数独', category: '益智', ready: true, summary: '九宫推理 · 三档难度 · 笔记与提示', description: '让每一行、每一列和每一宫都有 1 到 9。在候选数字之间，找到唯一的答案。', detail: '三档难度 · 笔记与提示', imageAlt: '九宫格数独盘与蓝色候选数字', action: '开始推理' },
    { id: '2048', name: '2048', category: '益智', ready: true, summary: '数字合并 · 自由 / 每日挑战 · 三种尺寸', description: '轻推方块，让相同数字相遇。用一次次合并腾出空间，逐步挑战 2048。', detail: '4 / 5 / 6 阶 · 撤销与道具', imageAlt: '米色方格中的 2、4、8 等暖色数字方块', action: '开始合并' },
    { id: 'tetris', name: '俄罗斯方块', category: '街机', ready: true, summary: '经典单人 · 双人攻防 · 暂存与预览', description: '转动、暂存、落下，让彩色方块填满整行。独自挑战最高分，或用连续消行向对手发起攻防。', detail: '单人 / AI / 同屏 · 落点影子 · 自动保存', imageAlt: '白色网格中的彩色俄罗斯方块与下一块预览', action: '开始下落' },
    { id: 'blackjack', name: '二十一点', category: '纸牌', ready: true, summary: '绿色牌桌 · 单机对庄 · 提示与练习', description: '在要牌与停牌之间，把握接近二十一点的时机。用免费筹码对战庄家，再从每次决策中积累经验。', detail: '六副牌 · 分牌与加倍 · 每日五题', imageAlt: '绿色绒面牌桌上的红黑扑克牌', action: '入座发牌' },
    { id: 'sliding-puzzle', name: '数字华容道', category: '益智', ready: true, summary: '木纹滑块 · 四种盘面 · 每日挑战', description: '借助一个空格，把打乱的数字慢慢排回原位。沿行列腾挪，找到每一步的去处。', detail: '3 / 4 / 5 / 6 阶 · 提示与演示', imageAlt: '木色九宫格中带有一个空位的数字滑块', action: '开始复原' },
    { id: 'spider', name: '蜘蛛纸牌', category: '纸牌', ready: true, summary: '十列理牌 · 一 / 二 / 四花色 · 撤销与提示', description: '在十列纸牌间腾挪，把同花数字从 K 排到 A。翻出暗牌，留好空列，逐组收齐整副牌。', detail: '三档花色 · 拖动 / 点击 · 本机存档', imageAlt: '绿色绒面牌桌上的十列红黑纸牌与蓝金牌背', action: '开始理牌' },
    { id: 'zuma', name: '祖玛', category: '街机', ready: true, summary: '三关试玩 · 石轨珠链 · 三消连锁', description: '转动玉蛙，瞄准轨道上的同色珠。清出空隙，等待回缩连锁，在珠链进入洞口前清空它。', detail: '三关试玩 · 瞄准 / 换球 · 本机最佳', imageAlt: '苔藓石板上的彩色珠链与玉石青蛙发射器', action: '试玩三关' },
    { id: 'arrow-clear', name: '箭头消消快', category: '益智', ready: true, summary: '三关教学 · 无限烧脑随机盘', description: '沿箭头头部的方向移出折线。先解开出口，连消交错的线段，在三颗心内清空这一关。', detail: '烧脑挑战 · 5 分钟 / 三颗心 · 本机纪录', imageAlt: '浅蓝底色上通向四方的深色折线箭头', action: '解开箭头' },
    { id: 'chinese-checkers', name: '中国跳棋', category: '棋类', ready: true, summary: '双人十子 · 人机 / 双人 · 连续跳跃', description: '在六角星棋盘上搭桥连跳，让十枚棋子率先抵达对面的营地。与电脑或同屏朋友认真下一局。', detail: '四档 AI · 连跳预览 · 提示与悔棋', imageAlt: '木质六边棋盘、星形凹孔与蓝色珊瑚色立体棋子', action: '开始跳棋' },
    { id: 'snake', name: '贪吃蛇', category: '街机', ready: true, summary: '经典撞墙 · 三档速度 · 平滑游走', description: '圆润的小蛇沿着前路连续游走。用方向键转弯、吃果子，挑战自己的最高分。', detail: '方向键 / WASD · 自动保存 · 最高分', imageAlt: '浅色方格中的圆润绿色小蛇与红色果子', action: '开始游走' },
    { id: 'tank-arena', name: '坦克动荡', category: '街机', ready: true, summary: '迷宫反弹 · 单人 / 同屏 · 先到五分', description: '驾驶坦克穿过随机迷宫，让炮弹绕墙命中对手，也小心它弹回自己。与电脑较量，或在一台电脑上同屏对战。', detail: '反弹射击 · 可选单双人与三方对战', imageAlt: '灰白迷宫中两辆坦克和一次折角反弹', action: '进入迷宫' }
  ];
});
