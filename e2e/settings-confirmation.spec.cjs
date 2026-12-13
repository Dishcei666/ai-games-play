'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {confirmation,confirmNewGame}=require('./new-game-helpers.cjs');

test.skip(({isMobile})=>isMobile,'桌面模式切换回归');

const scenarios=[
  {id:'go',current:'#mode-ai',next:'#mode-local'},
  {id:'gomoku',current:'#modeSelect-ai',next:'#modeSelect-local'},
  {id:'xiangqi',current:'[data-mode="ai"]',next:'[data-mode="local"]'},
  {id:'junqi',select:'#opponentSelect',old:'ai',value:'local'},
  {id:'chinese-checkers',select:'#modeSelect',old:'ai',value:'local'},
  {id:'2048',current:'[data-mode="free"]',next:'[data-mode="daily"]'},
  {id:'sliding-puzzle',current:'[data-mode="free"]',next:'[data-mode="daily"]'},
  {id:'minesweeper',current:'[data-difficulty="easy"]',next:'[data-difficulty="medium"]'},
  {id:'sudoku',current:'[data-difficulty="easy"]',next:'[data-difficulty="medium"]'},
  {id:'spider',current:'[data-suits="1"]',next:'[data-suits="2"]'},
  {id:'snake',current:'[data-speed="2"]',next:'[data-speed="1"]'},
  {id:'zuma',current:'[data-level="1"]',next:'[data-level="2"]'},
  {id:'arrow-clear',current:'[data-mode="relaxed"]',next:'[data-mode="timed"]'},
  {id:'tetris',current:'[data-mode="classic"]',next:'[data-mode="versus"]'},
];

for(const item of scenarios)test(`${item.id}：空局也先询问，Esc保留原设置，确认后切换`,async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`/games/${item.id}/index.html`);
  const dialog=confirmation(page);
  const current=page.locator(item.select||item.current);
  const next=page.locator(item.select||item.next);
  const expectOld=()=>item.select?expect(current).toHaveValue(item.old):expect(current).toHaveAttribute('aria-pressed','true');
  const choose=()=>item.select?next.selectOption(item.value):next.click();
  await expectOld();
  if(!item.select){await current.click();await expect(dialog).toHaveCount(0);}
  await choose();await expect(dialog).toBeVisible();await expectOld();
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expectOld();
  await choose();await confirmNewGame(page);
  if(item.select)await expect(next).toHaveValue(item.value);
  else await expect(next).toHaveAttribute('aria-pressed','true');
  expect(errors).toEqual([]);
});

test('file:// 五子棋：默认19路进阶，取消切换保留双方落子和原设置',async({page},info)=>{
  await page.goto(pathToFileURL(path.resolve(__dirname,'../games/gomoku/index.html')).href);
  await expect(page.locator('#boardSizeSelect')).toHaveValue('19');
  await expect(page.locator('#difficulty-standard')).toHaveAttribute('aria-pressed','true');
  await page.locator('#modeSelect-local').click();await confirmNewGame(page);
  await page.locator('#board [data-row="9"][data-col="9"]').click();
  await page.locator('#board [data-row="10"][data-col="10"]').click();
  const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ai-collection.gomoku.game.v1')));
  const before=await save();expect(before.moves).toHaveLength(2);
  await page.locator('#boardSizeSelect').selectOption('13');
  await expect(confirmation(page)).toBeVisible();
  await expect(page.locator('#cancelNewGameBtn')).toBeFocused();
  await page.screenshot({path:info.outputPath('settings-confirmation.png')});
  await page.locator('#cancelNewGameBtn').click();
  expect((await save()).moves).toEqual(before.moves);
  await expect(page.locator('#boardSizeSelect')).toHaveValue('19');
  await page.locator('#forbiddenToggle').click();await expect(confirmation(page)).toBeVisible();
  await page.keyboard.press('Escape');await expect(page.locator('#forbiddenToggle')).not.toBeChecked();
  await page.reload();await expect(page.locator('#moveCount')).toHaveText('2');
  await page.locator('#boardSizeSelect').selectOption('13');await confirmNewGame(page);
  await expect(page.locator('#moveCount')).toHaveText('0');
  await page.reload();await expect(page.locator('#boardSizeSelect')).toHaveValue('13');
});

test('围棋：首次进入用19路进阶，保存的其他尺寸可以继续',async({page})=>{
  await page.goto('/games/go/index.html');
  await expect(page.locator('#level-medium')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#board button[data-index]')).toHaveCount(361);
  await page.locator('#boardSizeSelect').selectOption('9');await confirmNewGame(page);
  await page.reload();await expect(page.locator('#board button[data-index]')).toHaveCount(81);
});

test('二十一点：取消新牌桌保留当前牌局',async({page})=>{
  await page.goto('/games/blackjack/index.html');
  await page.locator('#dealButton').click();
  const hands=page.locator('#playerHands .playing-card');
  await expect(hands.first()).toBeVisible();
  const save=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ai-collection.blackjack.game.v1')).game);
  const before=await save();
  await page.locator('#newTableButton').click();await expect(confirmation(page)).toBeVisible();
  await page.keyboard.press('Escape');await expect(confirmation(page)).toHaveCount(0);
  expect(await save()).toEqual(before);
  await page.locator('#newTableButton').click();await confirmNewGame(page);
  await expect(hands).toHaveCount(0);
});
