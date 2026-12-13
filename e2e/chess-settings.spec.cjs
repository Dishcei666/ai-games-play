'use strict';
const {confirmation,confirmNewGame}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
for(const protocol of ['http','file'])for(const game of ['gomoku','xiangqi'])test(`${game} ${protocol} 分段设置确认后开局`,async({page},info)=>{
  await page.setViewportSize({width:1366,height:768});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games',game,'index.html')).href:`/games/${game}/index.html`);
  if(game==='gomoku'){
    await page.locator('#modeSelect-local').click();await confirmNewGame(page);
    await expect(page.locator('#difficulty-sharp')).toBeDisabled();
    await page.locator('#board [data-row="7"][data-col="7"]').click();
    await page.locator('#modeSelect-local').click();await expect(confirmation(page)).toHaveCount(0);await expect(page.locator('#moveCount')).toHaveText('1');
    await page.locator('#modeSelect-ai').click();await confirmNewGame(page);await expect(page.locator('#moveCount')).toHaveText('0');
    await page.locator('#difficulty-sharp').click();await confirmNewGame(page);await expect(page.locator('#difficulty-sharp')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#undoBtn')).toBeDisabled();
    await page.locator('#sideSelect-white').click();await confirmNewGame(page);await expect(page.locator('#moveCount')).toHaveText('1',{timeout:12000});
    await expect(page.locator('#sideSelect-white')).toHaveAttribute('aria-pressed','true');
  }else{
    await page.locator('[data-mode="local"]').click();await confirmNewGame(page);
    await page.locator('#xiangqiBoard [data-display="54"]').click();await page.locator('#xiangqiBoard [data-display="45"]').click();
    await page.locator('[data-mode="local"]').click();await expect(confirmation(page)).toHaveCount(0);await expect(page.locator('#recordCount')).toHaveText('1 手');
    await page.locator('[data-mode="ai"]').click();await confirmNewGame(page);await expect(page.locator('#recordCount')).toHaveText('0 手');
    await page.locator('[data-level="hard"]').click();await confirmNewGame(page);await expect(page.locator('[data-level="hard"]')).toHaveAttribute('aria-pressed','true');
    await page.locator('[data-side="black"]').click();await confirmNewGame(page);await expect(page.locator('#recordCount')).toHaveText('1 手',{timeout:12000});
    await expect(page.locator('#bottomPlayer')).toHaveText('你 · 黑方');
    await expect(page.locator('#confirmDialog')).not.toBeVisible();
  }
  await page.screenshot({path:info.outputPath('settings.png'),fullPage:true});
  expect(errors).toEqual([]);
});
