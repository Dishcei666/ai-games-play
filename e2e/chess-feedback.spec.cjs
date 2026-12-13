'use strict';
const {confirmNewGame}=require('./new-game-helpers.cjs');
const {test,expect}=require('@playwright/test');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..');
const address=(game,offline)=>offline?pathToFileURL(path.join(root,'games',game,'index.html')).href:`/games/${game}/index.html`;
test.skip(({isMobile})=>isMobile,'本轮优先桌面棋类动画和路径预览');

for(const offline of [false,true]){
  const protocol=offline?'file':'HTTP';
  test(`${protocol} 象棋：移动和吃子非阻塞，重绘保留动画，暂停悔棋清理，减少动态有效`,async({page},info)=>{
    await page.setViewportSize({width:1366,height:768});await page.emulateMedia({reducedMotion:'no-preference'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(address('xiangqi',offline));await page.locator('[data-mode="local"]').click();await confirmNewGame(page);
    const first=await page.evaluate(()=>{
      const cell=i=>document.querySelector(`[data-display="${i}"]`);
      cell(54).click();cell(45).click();
      const piece=cell(45).querySelector('.piece'),before=piece.getAnimations()[0];
      document.getElementById('highlightSetting').checked=false;document.getElementById('highlightSetting').dispatchEvent(new Event('change'));
      return {originEmpty:!cell(54).querySelector('.piece'),samePiece:piece===cell(45).querySelector('.piece'),sameAnimation:piece.getAnimations()[0]===before,duration:before?.effect.getTiming().duration,undoEnabled:!document.getElementById('undoButton').disabled};
    });
    expect(first).toEqual({originEmpty:true,samePiece:true,sameAnimation:true,duration:150,undoEnabled:true});
    const undo=await page.evaluate(()=>{document.getElementById('undoButton').click();return {effects:document.getElementById('xiangqiBoard').getAnimations({subtree:true}).length,origin:!!document.querySelector('[data-display="54"] .piece')};});
    expect(undo).toEqual({effects:0,origin:true});
    const capture=await page.evaluate(()=>{const cell=i=>document.querySelector(`[data-display="${i}"]`);for(const [from,to]of [[54,45],[27,36],[45,36]]){cell(from).click();cell(to).click();}return {ghosts:document.querySelectorAll('.capture-ghost').length,durations:document.getElementById('xiangqiBoard').getAnimations({subtree:true}).map(a=>a.effect.getTiming().duration).sort((a,b)=>a-b),moves:JSON.parse(localStorage.getItem('ai-collection.xiangqi.game.v1')).game.moves.length};});
    expect(capture).toEqual({ghosts:1,durations:[150,260],moves:3});
    await page.locator('#pauseButton').click();await expect(page.locator('.capture-ghost')).toHaveCount(0);
    expect(await page.locator('#xiangqiBoard').evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
    await page.locator('#resumeButton').click();await page.locator('#undoButton').click();
    await expect(page.locator('[data-display="45"] .piece')).toHaveText('兵');await expect(page.locator('[data-display="36"] .piece')).toHaveText('卒');
    await page.emulateMedia({reducedMotion:'reduce'});
    const reduced=await page.evaluate(()=>{document.querySelector('[data-display="45"]').click();document.querySelector('[data-display="36"]').click();return {effects:document.getElementById('xiangqiBoard').getAnimations({subtree:true}).length,ghosts:document.querySelectorAll('.capture-ghost').length};});
    expect(reduced).toEqual({effects:0,ghosts:0});
    expect(await page.locator('#turnText').evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(18);
    await expect(page.locator('.ai-details')).not.toHaveAttribute('open');await expect(page.locator('.record-section')).not.toHaveAttribute('open');
    await page.screenshot({path:info.outputPath(`xiangqi-${protocol}-1366.png`)});expect(errors).toEqual([]);
  });

  test(`${protocol} 军棋：合法铁路路径预览、短战斗层和暗棋身份隔离`,async({page},info)=>{
    await page.setViewportSize({width:1440,height:960});await page.emulateMedia({reducedMotion:'no-preference'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(address('junqi',offline));
    const initial=await page.evaluate(()=>JunqiState.serializeState(JunqiState.createState('明棋','local','medium',20261102)));
    // Set after the departing page's normal pagehide save, before the new app restores.
    await page.addInitScript(value=>localStorage.setItem('junqi-ai-save-v3',value),initial);await page.reload();
    await expect(page.locator('#modeSelect')).toHaveValue('明棋');await expect(page.locator('#opponentSelect')).toHaveValue('local');
    const sequence=[['r07c03','r06c03'],['r06c02','r06c03'],['r07c05','r06c05'],['r06c01','r07c01'],['r06c05','r05c05']];
    const first=await page.evaluate(([from,to])=>{document.querySelector(`[data-pos="${from}"]`).click();document.querySelector(`[data-pos="${to}"]`).click();return {feedback:!!document.querySelector('.combat-feedback'),turn:JunqiStorage.load().turn};},sequence[0]);
    expect(first).toEqual({feedback:true,turn:'blue'});
    await expect(page.locator('.combat-feedback')).toHaveCount(0);
    await page.evaluate(moves=>{for(const [from,to]of moves){document.querySelector(`[data-pos="${from}"]`).click();document.querySelector(`[data-pos="${to}"]`).click();}},sequence.slice(1));
    await page.locator('[data-pos="r06c03"]').click();
    const target=page.locator('[data-pos="r06c01"]');await target.hover();
    await expect(page.locator('.path-preview polyline')).toHaveCount(1);await expect(page.locator('.path-preview circle')).toHaveCount(3);await expect(page.locator('#pathPreview')).toContainText('铁路路径');
    await target.focus();await expect(target).toHaveAttribute('aria-label',/可移动/);
    const sizing=await page.locator('#board').evaluate(el=>({width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,font:parseFloat(getComputedStyle(el.querySelector('.piece')).fontSize)}));
    expect(sizing.width/sizing.height).toBeGreaterThan(.59);expect(sizing.font).toBeGreaterThanOrEqual(24);
    await page.screenshot({path:info.outputPath(`junqi-${protocol}-railway.png`)});
    await page.locator('[data-select="modeSelect"] [data-value="暗棋"]').click();await confirmNewGame(page);
    const privacy=await page.evaluate(()=>{const s=JunqiStorage.load();return s.pieces.filter(p=>p.side==='blue'&&!p.revealed&&p.alive).every(p=>{const c=document.querySelector(`[data-pos="${p.position}"]`),piece=c.querySelector('.piece');return c.getAttribute('aria-label')===p.position&&piece.textContent==='陆战未知'&&piece.className==='piece hidden-piece';});});
    expect(privacy).toBe(true);await expect(page.locator('.path-preview polyline')).toHaveCount(0);
    await expect(page.locator('#modal')).toHaveClass(/hidden/);expect(errors).toEqual([]);
  });
}
