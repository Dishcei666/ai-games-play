'use strict';
const {confirmNewGameIfShown}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
test.skip(({isMobile})=>isMobile,'本轮优先桌面连五提示');
const route=protocol=>protocol==='file'?pathToFileURL(path.resolve(__dirname,'../games/gomoku/index.html')).href:'/games/gomoku/index.html';
const cell=(page,r,c)=>page.locator(`#board .cell[data-row="${r}"][data-col="${c}"]`);

for(const protocol of ['http','file'])for(const theme of ['light','dark']){
  test(`五子棋：${protocol} ${theme} 蓝色连五呼吸、静态替代与悔棋清理`,async({page},info)=>{
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto(route(protocol));await page.locator('#modeSelect-local').click();await confirmNewGameIfShown(page);
    if(theme==='dark')await page.locator('#themeBtn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    if(theme==='dark'){
      await expect(page.locator('#siteHeader')).toHaveCSS('background-color','rgb(43, 48, 40)');
      await expect(page.locator('#undoBtn')).toHaveCSS('background-color','rgb(43, 48, 40)');
      await expect(page.locator('#undoBtn')).toHaveCSS('color','rgb(238, 234, 222)');
    }
    for(const winner of ['black','white']){
      if(winner==='white'){await page.locator('#resetBtn').click();await confirmNewGameIfShown(page);}
      const moves=winner==='black'?[[7,3],[0,0],[7,4],[0,2],[7,5],[0,4],[7,6],[0,6],[7,7]]:[[0,0],[7,3],[0,2],[7,4],[0,4],[7,5],[0,6],[7,6],[0,8],[7,7]];
      for(const [r,c]of moves)await cell(page,r,c).click();
      const winners=page.locator('#board .stone.win');
      await expect(winners).toHaveCount(5);await expect(page.locator(`#board .stone.win.${winner}`)).toHaveCount(5);
      const sample=await winners.first().evaluate(el=>{
        const animation=el.getAnimations({subtree:true}).find(a=>a.animationName==='winningBluePulse');
        if(!animation)return null;
        animation.pause();animation.currentTime=0;
        const low=parseFloat(getComputedStyle(el,'::before').opacity);
        animation.currentTime=700;
        const style=getComputedStyle(el),high=parseFloat(getComputedStyle(el,'::before').opacity);
        return {low,high,outline:style.outlineColor,width:parseFloat(style.outlineWidth),duration:animation.effect.getTiming().duration};
      });
      expect(sample).not.toBeNull();expect(sample.low).toBeLessThan(.4);expect(sample.high).toBeGreaterThan(.9);
      expect(sample.high-sample.low).toBeGreaterThan(.5);expect(sample.duration).toBe(1400);
      expect(sample.outline).toBe('rgb(20, 109, 204)');
      // Windows display scaling rounds outlines to physical pixels (3px may
      // compute to 2.4 CSS px). Keep a visible lower bound without assuming 1x.
      expect(sample.width).toBeGreaterThanOrEqual(2);expect(sample.width).toBeLessThanOrEqual(3.5);
      if(winner==='black')await page.screenshot({path:info.outputPath(`gomoku-blue-win-${protocol}-${theme}.png`)});
      await page.emulateMedia({reducedMotion:'reduce'});
      await expect(winners.first()).toHaveCSS('outline-color','rgb(20, 109, 204)');
      expect(await winners.first().evaluate(el=>getComputedStyle(el,'::before').animationName)).toBe('none');
      await page.locator('#undoBtn').click();await expect(winners).toHaveCount(0);
      expect(await page.locator('#board').evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.animationName==='winningBluePulse').length)).toBe(0);
      await page.emulateMedia({reducedMotion:'no-preference'});
    }
    expect(errors).toEqual([]);
  });
}
