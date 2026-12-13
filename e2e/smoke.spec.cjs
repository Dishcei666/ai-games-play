'use strict';
const {confirmNewGame,confirmNewGameIfShown}=require('./new-game-helpers.cjs');
const {test,expect} = require('@playwright/test');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const catalog = require('../assets/catalog.js');
test.beforeEach(async({page})=>{page.on('dialog',dialog=>dialog.accept());});
async function menu(page) {
  const opener=page.locator('#allGamesButton');
  await opener.click();await expect(page.locator('#collectionMenu')).toBeVisible();
  await expect(page.locator('#collectionMenu .collection-menu-item')).toHaveCount(catalog.length);
  await page.locator('.collection-close').click();
  await expect(page.locator('#collectionMenu')).not.toBeVisible();await expect(opener).toBeFocused();
}
test('大厅：游戏入口、菜单、键盘焦点和截图',async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');await expect(page.locator('.game-card')).toHaveCount(catalog.filter(game=>game.ready).length);
  await expect(page.locator('.upcoming-card')).toHaveCount(catalog.filter(game=>!game.ready).length);
  await menu(page);await expect(page.locator('#siteHeader .site-nav a[aria-current="page"]')).toHaveText('游戏大厅');
  await page.screenshot({path:info.outputPath('hall.png'),fullPage:true});expect(errors).toEqual([]);
});
const actions={
  async go(page){await page.locator('#mode-local').click();await confirmNewGame(page);await page.locator('#board [data-index="0"]').click();await expect(page.locator('#board .stone.black')).toHaveCount(1);await expect(page.locator('#undoBtn')).toBeEnabled();},
  async junqi(page){
    await page.locator('#opponentSelect').selectOption('local');await confirmNewGame(page);
    await page.locator('[data-select="modeSelect"] [data-value="暗棋"]').click();await confirmNewGameIfShown(page);
    await page.locator('#hintBtn').click();
    await expect(page.locator('#board .hint-cell')).toHaveCount(2);
    const from=page.locator('#board .hint-cell').filter({has:page.locator('.piece.red')}).first();
    await from.click();await page.locator('#board .legal, #board .attackable').first().click();
    await expect(page.locator('#board .last-to')).toHaveCount(1);
    // 双人暗棋落子后必须完成交接，才能访问菜单和保存下一位的查看视角。
    await expect(page.locator('#passTurnBtn')).toBeVisible();
    await page.locator('#passTurnBtn').click();
    await expect(page.locator('#modal')).toHaveClass(/hidden/);
    await expect(page.locator('body')).not.toHaveClass(/handoff-hidden/);
  },
  async gomoku(page){
    await page.locator('#modeSelect-local').click();await confirmNewGame(page);
    await expect(page.locator('#aiMetric')).toBeHidden();
    await page.locator('#board [role="gridcell"]').first().click();
    await expect(page.locator('#undoBtn')).toBeEnabled();
    await expect(page.locator('#statusText')).toHaveText('玩家 2 落子');
  },
  async sudoku(page){await page.locator('#sudokuBoard .sudoku-cell:not(.given)').first().click();await page.locator('#numberPad [data-number]:enabled').first().click();await expect(page.locator('#undoButton')).toBeEnabled();},
  async xiangqi(page){await page.locator('#xiangqiBoard [data-display="54"]').click();await page.locator('#xiangqiBoard [data-display="45"]').click();await expect(page.locator('#undoButton')).toBeEnabled();await page.locator('#pauseButton').click();},
  async '2048'(page){await page.locator('#mergeBoard').focus();for(const key of ['ArrowLeft','ArrowDown','ArrowRight','ArrowUp'])await page.keyboard.press(key);await expect(page.locator('#movesValue')).toHaveText(/[1-9]\d* 步/);},
  async tetris(page){await page.locator('#startButton').click();await page.locator('#board1').press('Space');await expect(page.locator('#score1')).not.toHaveText('0');await page.locator('#pauseButton').click();await expect(page.locator('#pauseCover')).toBeVisible();},
  async minesweeper(page){await page.locator('#mineBoard [role="gridcell"]').first().click();await expect(page.locator('#mineBoard .revealed').first()).toBeVisible();},
  async blackjack(page){await page.locator('#dealButton').click();await expect(page.locator('#playerHands .playing-card').first()).toBeVisible();},
  async 'sliding-puzzle'(page){await page.locator('#puzzleBoard').focus();for(const key of ['ArrowLeft','ArrowDown','ArrowRight','ArrowUp'])await page.keyboard.press(key);await expect(page.locator('#movesValue')).not.toHaveText('0');},
  async spider(page){await page.locator('#dealButton').click();await expect(page.locator('#movesValue')).toHaveText('1');},
  async zuma(page){await page.locator('#startButton').click();await expect(page.locator('#readyCover')).toBeHidden();await page.locator('#gameCanvas').press('Enter');await page.locator('#pauseButton').click();await expect(page.locator('#pauseCover')).toBeVisible();await page.locator('#resumeButton').click();},
  async 'arrow-clear'(page){await page.locator('#hintButton').click();await page.locator('#arrowsLayer .hint').press('Enter');await expect(page.locator('#scoreValue')).toHaveText('100');},
  async 'tank-arena'(page){await page.locator('#startButton').click();await expect(page.locator('#readyCover')).toBeHidden();await page.locator('#pauseButton').click();await expect(page.locator('#pauseCover')).toBeVisible();},
  async snake(page){await page.locator('#startButton').click();await page.locator('#snakeBoard').press('ArrowUp');await expect(page.locator('#movesValue')).toHaveText(/[1-9]\d* 步/);await page.locator('#pauseButton').click();},
  async 'chinese-checkers'(page){await page.locator('#modeSelect').selectOption('local');await confirmNewGame(page);const move=await page.evaluate(()=>CheckersEngine.legalMoves(CheckersEngine.createGame().board,2).find(m=>m.kind==='step'));await page.locator(`#checkersBoard [data-index="${move.from}"]`).click();await page.locator(`#checkersBoard [data-index="${move.to}"]`).click();await expect(page.locator('#movesValue')).toHaveText('1 手');}
};
async function progress(page,id){
  return page.evaluate(game=>{
    const list=selector=>Array.from(document.querySelectorAll(selector));
    if(game==='go')return list('#board [data-index]').map(cell=>cell.getAttribute('aria-label'));
    if(game==='junqi')return list('#board .cell').map(cell=>({position:cell.dataset.pos,piece:cell.querySelector('.piece')?.textContent||null}));
    if(game==='gomoku')return list('#board .stone').map(stone=>stone.classList.contains('black')?1:stone.classList.contains('white')?2:0);
    if(game==='sudoku')return list('#sudokuBoard .sudoku-cell').map(cell=>cell.textContent);
    if(game==='xiangqi')return list('#xiangqiBoard .square').map(cell=>cell.textContent);
    if(game==='2048')return list('#mergeBoard [role="gridcell"]').map(cell=>cell.textContent);
    if(game==='tetris'){const saved=JSON.parse(localStorage.getItem('ai-collection.tetris.game.v1'));const session=JSON.parse(saved.session).state;return session.games.map(g=>({board:g.board,active:g.active,score:g.score,hold:g.hold,next:g.next}));}
    if(game==='minesweeper')return list('#mineBoard .mine-cell').map(cell=>cell.getAttribute('aria-label'));
    if(game==='blackjack')return [document.querySelector('#dealerCards').textContent,document.querySelector('#playerHands').textContent];
    if(game==='sliding-puzzle')return list('#puzzleBoard .puzzle-tile').map(tile=>({value:tile.dataset.value,position:tile.style.transform})).sort((a,b)=>Number(a.value)-Number(b.value));
    if(game==='spider')return document.querySelector('#tableau').textContent;
    if(game==='arrow-clear')return JSON.parse(localStorage.getItem('ai-collection.arrow-clear.game.v1')).game;
    if(game==='snake')return JSON.parse(JSON.parse(localStorage.getItem('ai-collection.snake.game.v1')).game);
    if(game==='chinese-checkers'){const raw=JSON.parse(localStorage.getItem('ai-collection.chinese-checkers.game.v1'));return{first:raw.first,moves:raw.moves,reason:raw.reason};}
    return null;
  },id);
}
for(const game of catalog.filter(game=>game.ready))test(`${game.name}：真实操作、菜单、刷新和布局截图`,async({page},info)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`/games/${game.id}/index.html`);await expect(page.locator('body')).toHaveAttribute('data-page',game.id);await expect(page.locator('h1')).toBeVisible();
  await actions[game.id](page);await menu(page);
  const savedView=await progress(page,game.id);
  await page.screenshot({path:info.outputPath(game.id+'.png'),fullPage:true});
  await page.reload();await expect(page.locator('body')).toHaveAttribute('data-page',game.id);await expect(page.locator('#allGamesButton')).toBeVisible();
  if(game.id==='zuma'||game.id==='tank-arena')await expect(page.locator('#readyCover')).toBeVisible();
  else await expect.poll(()=>progress(page,game.id)).toEqual(savedView);
  expect(errors).toEqual([]);
});
test('file://：大厅与所有游戏可脱离服务器打开',async({page})=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const root=path.resolve(__dirname,'..');
  for(const file of ['index.html',...catalog.map(game=>`games/${game.id}/index.html`)]){
    await page.goto(pathToFileURL(path.join(root,file)).href);
    await expect(page.locator('#allGamesButton')).toBeVisible();await menu(page);
    const planned=catalog.find(game=>!game.ready&&file===`games/${game.id}/index.html`);
    if(planned){
      await expect(page.locator('main h1')).toHaveText(planned.name);
      await expect(page.locator('.coming-note')).toContainText('尚未开放游玩');
      await expect(page.locator('main button')).toHaveCount(0);
      await expect(page.locator('.site-nav a[aria-current="page"]')).toContainText(planned.name);
      const bounds=await page.locator('.site-nav a[aria-current="page"]').evaluate(el=>({current:el.getBoundingClientRect().toJSON(),viewport:el.parentElement.getBoundingClientRect().toJSON()}));
      expect(bounds.current.right).toBeLessThanOrEqual(bounds.viewport.right+1);
      expect(bounds.current.left).toBeGreaterThanOrEqual(bounds.viewport.left-1);
      await page.getByRole('link',{name:'返回游戏大厅',exact:true}).click();
      await expect(page.locator('.game-card')).toHaveCount(catalog.filter(game=>game.ready).length);
    }
  }
  expect(errors).toEqual([]);
});
