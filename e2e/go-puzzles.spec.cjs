'use strict';
const {test,expect}=require('@playwright/test');
const path=require('node:path'),{pathToFileURL}=require('node:url');
const P=require('../games/go/puzzles.js');
const {confirmNewGameIfShown}=require('./go-helpers.cjs');
const route=p=>p==='file'?pathToFileURL(path.resolve(__dirname,'../games/go/index.html')).href:'/games/go/index.html';
const cell=(page,i)=>page.locator(`#board [data-index="${i}"]`);
const select=async(page,id)=>{await page.locator('#puzzleSelect').selectOption(String(P.list.findIndex(p=>p.id===id)));await confirmNewGameIfShown(page);};
test.skip(({isMobile})=>isMobile,'本轮验收桌面离线解谜');
for(const protocol of ['http','file']){
  test(`围棋 ${protocol} 多手倒扑、章节、星级与重放恢复`,async({page},info)=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(route(protocol));await page.locator('#mode-puzzle').click();await confirmNewGameIfShown(page);
    await expect(page.locator('#puzzleSelect option')).toHaveCount(24);
    await page.locator('#chapterSelect').selectOption('tactics');await confirmNewGameIfShown(page);await expect(page.locator('#puzzleSelect option')).toHaveCount(6);
    await select(page,'snapback');await cell(page,10).click();
    await expect(cell(page,11).locator('.stone.white')).toHaveCount(1);
    await expect(cell(page,10).locator('.stone.black')).toHaveCount(0);
    await expect(page.locator('#puzzleVariationInfo')).toContainText('已走 2 手');
    await page.reload();await expect(page.locator('#puzzleVariationInfo')).toContainText('已走 2 手');
    await cell(page,10).click();await expect(page.locator('#puzzleFeedback')).toContainText('成功');
    await expect(page.locator('#puzzleStars')).toContainText('本次 ★★★');
    await expect(page.locator('#board .stone.white')).toHaveCount(0);
    await page.reload();await expect(page.locator('#puzzleFeedback')).toContainText('成功');await expect(page.locator('#puzzleStars')).toContainText('最好 ★★★');
    await page.locator('#puzzleUndoBtn').click();await expect(page.locator('#puzzleVariationInfo')).toContainText('已走 2 手');
    await page.screenshot({path:info.outputPath('multi-hand.png')});expect(errors).toEqual([]);
  });
  test(`围棋 ${protocol} 三级提示、真实错误反驳和错题重练`,async({page})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(route(protocol));await page.locator('#mode-puzzle').click();await confirmNewGameIfShown(page);await select(page,'escape');
    await cell(page,80).click();await expect(page.locator('#puzzleFeedback')).toContainText('白棋');
    await expect(page.locator('#puzzleStars')).toContainText('本次错误 1');
    await page.locator('#showRefutationBtn').click();await expect(cell(page,40).locator('.stone.black')).toHaveCount(0);await expect(cell(page,41).locator('.stone.white')).toHaveCount(1);
    await page.locator('#puzzleUndoBtn').click();await expect(cell(page,40).locator('.stone.black')).toHaveCount(1);
    await page.locator('#hintBtn').click();await expect(page.locator('#puzzleHintText')).toContainText('思路提示');await expect(page.locator('#board .hint')).toHaveCount(0);
    await page.locator('#hintBtn').click();expect(await page.locator('#board .hint-region').count()).toBeGreaterThanOrEqual(3);await expect(page.locator('#board .hint')).toHaveCount(0);
    await page.locator('#hintBtn').click();await expect(page.locator('#board .hint')).toHaveCount(1);await cell(page,41).click();
    await expect(page.locator('#puzzleFeedback')).toContainText('成功');await expect(page.locator('#puzzleStars')).toContainText('本次 ★☆☆');
    await page.locator('#puzzleReviewOnly').check();await expect(page.locator('#puzzleSelect option')).toHaveCount(1);
    await page.reload();await expect(page.locator('#puzzleReviewOnly')).toBeChecked();await expect(page.locator('#puzzleStars')).toContainText('最好 ★☆☆');
    expect(errors).toEqual([]);
  });
}
test('围棋 旧六题进度迁移不伪造三星',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('ai-collection.go.progress.v1',JSON.stringify(['one-liberty','escape'])));
  await page.goto(route('http'));await page.locator('#mode-puzzle').click();await confirmNewGameIfShown(page);
  await expect(page.locator('#puzzleStars')).toContainText('旧版已完成');await expect(page.locator('#puzzleStars')).toContainText('星级未记录');
  await expect(page.locator('#puzzleProgress')).toContainText('已完成 2 / 24');
});
test('围棋 暂停与切换模式隔离题目旧应手',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto(route('http'));await page.locator('#mode-puzzle').click();await confirmNewGameIfShown(page);await select(page,'snapback');
  await page.evaluate(()=>{document.querySelector('#board [data-index="10"]').click();document.querySelector('#pauseBtn').click();});
  await expect(page.locator('#pauseCover')).toBeVisible();await page.waitForTimeout(400);await expect(cell(page,11).locator('.stone.white')).toHaveCount(0);
  await page.reload();await expect(page.locator('#pauseCover')).toBeVisible();await page.locator('#resumeBtn').click();await expect(cell(page,11).locator('.stone.white')).toHaveCount(1);
  await page.locator('#puzzleUndoBtn').click();
  await page.evaluate(()=>{document.querySelector('#board [data-index="10"]').click();document.querySelector('#mode-local').click();});
  await confirmNewGameIfShown(page);
  await page.waitForTimeout(400);await expect(page.locator('#board .stone.black,#board .stone.white')).toHaveCount(0);
});
