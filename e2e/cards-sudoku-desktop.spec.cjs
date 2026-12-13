'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const Sudoku=require('../games/sudoku/js/engine.js');
const root=path.resolve(__dirname,'..');
const route=(game,file)=>file?pathToFileURL(path.join(root,'games',game,'index.html')).href:`/games/${game}/index.html`;
test.skip(({isMobile})=>isMobile,'本轮优先纸牌与数独的桌面布局和拖放');

for(const viewport of [{width:1366,height:768},{width:1440,height:960}]){
  test(`纸牌与数独：${viewport.width}×${viewport.height} 主操作、牌面和输入布局`,async({page},info)=>{
    await page.setViewportSize(viewport);const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(route('blackjack',false));
    await expect(page.locator('#learningDetails')).not.toHaveAttribute('open');
    await expect(page.locator('#recordDetails')).not.toHaveAttribute('open');
    await page.locator('#dealButton').click();await expect(page.locator('#playerHands .playing-card').first()).toBeVisible();
    const card=await page.locator('#playerHands .playing-card').first().boundingBox();expect(card.width).toBeGreaterThanOrEqual(87);expect(card.height).toBeGreaterThanOrEqual(125);
    const action=await page.locator('.action-bar').boundingBox();expect(action.y+action.height).toBeLessThanOrEqual(viewport.height);
    await expect(page.locator('#dealerTotal')).toHaveCSS('font-size','18px');
    await page.locator('#learningDetails > summary').click();await page.locator('#practiceButton').click();await expect(page.locator('#practiceDialog')).toBeVisible();await page.locator('[data-close="practiceDialog"]').first().click();
    await page.screenshot({path:info.outputPath(`blackjack-${viewport.width}.png`)});
    await page.goto(route('sudoku',false));await expect(page.locator('#numberPad [data-number]')).toHaveCount(9);await expect(page.locator('#hintButton')).toBeEnabled();
    const board=await page.locator('#sudokuBoard').boundingBox(),pad=await page.locator('#numberPad').boundingBox();
    expect(pad.y+pad.height).toBeLessThan(viewport.height);expect((await page.locator('#hintButton').boundingBox()).y+48).toBeLessThanOrEqual(viewport.height);
    if(viewport.height<=800)expect(pad.y).toBeGreaterThan(board.y+board.height);
    await page.locator('#sudokuBoard .sudoku-cell:not(.given)').first().click();await page.locator('#noteButton').click();await expect(page.locator('#noteButton')).toHaveAttribute('aria-pressed','true');
    await page.locator('#numberPad [data-number="1"]').click();await expect(page.locator('#sudokuBoard .selected .cell-notes')).toHaveText('1');await page.locator('#eraseButton').click();await expect(page.locator('#sudokuBoard .selected .cell-notes')).toHaveCount(0);
    await page.locator('#hintButton').click();await expect(page.locator('#hintButton')).toHaveAttribute('aria-expanded','true');await expect(page.locator('#hintEvidence')).toHaveText(/^1 · /);await expect(page.locator('#hintEliminations')).toHaveText(/^2 · /);await expect(page.locator('#hintConclusion')).toHaveText(/^3 · 结论：第/);await expect(page.locator('#hintPanel')).not.toContainText('undefined');
    await page.locator('#applyHintButton').click();await expect(page.locator('#hintButton')).toHaveAttribute('aria-expanded','false');
    await page.screenshot({path:info.outputPath(`sudoku-${viewport.width}.png`)});expect(errors).toEqual([]);
  });
}

for(const file of [false,true])test(`蜘蛛纸牌：${file?'file':'HTTP'} 拖动抓点、长列边缘滚动与取消`,async({page},info)=>{
  await page.setViewportSize({width:1366,height:768});const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(route('spider',file));
  const source=page.locator('#tableau .spider-card.face-up').first(),rect=await source.boundingBox();
  await page.locator('#tableau').evaluate(el=>{el.style.minHeight='1500px';});
  const surface=await page.locator('#tableScroll').boundingBox(),start={x:rect.x+17,y:rect.y+12};
  await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(start.x+30,start.y+18);
  await expect(page.locator('.drag-ghost')).toBeVisible();await expect(source).toHaveCSS('visibility','hidden');
  const ghost=await page.locator('.drag-ghost').boundingBox();expect(Math.abs(ghost.x-(rect.x+30))).toBeLessThan(8);
  await page.mouse.move(surface.x+surface.width*.5,surface.y+surface.height-12);await expect.poll(()=>page.locator('#tableScroll').evaluate(el=>el.scrollTop)).toBeGreaterThan(60);
  await page.keyboard.press('Escape');await expect(page.locator('.drag-ghost')).toHaveCount(0);await expect(page.locator('.drag-source')).toHaveCount(0);await page.mouse.up();
  const stopped=await page.locator('#tableScroll').evaluate(el=>el.scrollTop);await page.waitForTimeout(150);expect(await page.locator('#tableScroll').evaluate(el=>el.scrollTop)).toBe(stopped);await expect(page.locator('#movesValue')).toHaveText('0');
  await page.locator('#tableScroll').evaluate(el=>el.scrollTop=0);await page.screenshot({path:info.outputPath('spider-drag.png')});expect(errors).toEqual([]);
});

test('数独 file：填数冲突与完成单元反馈不阻塞后续输入',async({page})=>{
  await page.setViewportSize({width:1366,height:768});const generated=Sudoku.generate('easy','desktop-feedback-20261102'),values=generated.puzzle.slice();
  const row=Array.from({length:9},(_,r)=>r).find(r=>generated.puzzle.slice(r*9,r*9+9).filter(value=>!value).length>=2),empty=generated.puzzle.map((value,index)=>!value&&Math.floor(index/9)===row?index:-1).filter(index=>index>=0),target=empty[0];
  for(let c=0;c<9;c++)if(row*9+c!==target)values[row*9+c]=generated.solution[row*9+c];
  const saved={version:1,selected:target,noteMode:false,state:{id:'desktop-feedback',puzzle:generated.puzzle,solution:generated.solution,values,notes:Array.from({length:81},()=>[]),difficulty:'easy',seed:generated.seed,elapsed:0,hints:0,paused:false,completed:false,counted:false,history:[],future:[]}};
  await page.addInitScript(data=>localStorage.setItem('ai-collection.sudoku.game.v1',JSON.stringify(data)),saved);await page.goto(route('sudoku',true));await expect(page.locator('#numberPad [data-number]')).toHaveCount(9);
  await page.locator(`[data-index="${target}"]`).click();await page.locator(`[data-number="${generated.solution[target]}"]`).click();await expect(page.locator('#sudokuBoard .unit-complete')).toHaveCount(9);
  await page.locator('#undoButton').click();await expect(page.locator('#sudokuBoard .unit-complete')).toHaveCount(0);
  const other=generated.solution[row*9+(target%9+1)%9];await page.locator(`[data-number="${other}"]`).click();await expect(page.locator(`[data-index="${target}"]`)).toHaveClass(/conflict/);await page.locator('#eraseButton').click();await expect(page.locator(`[data-index="${target}"]`)).toHaveText('');
});
