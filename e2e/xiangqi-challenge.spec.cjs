'use strict';
const {test, expect} = require('@playwright/test');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const E = require('../games/xiangqi/js/engine.js');
const KEY = 'ai-collection.xiangqi.game.v1';

for (const protocol of ['http', 'file']) test(`xiangqi ${protocol}：极难实时倒计时、暂停续玩、两次超时与禁悔棋`, async ({page}, info) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const config = {mode:'ai', playerSide:'red', difficulty:'hard', highlight:true, thinkingTime:'normal'};
  const save = {version:1, game:E.createGame(), config, pending:config, elapsed:{red:0,black:0}, paused:false, flipped:false, sessionId:'challenge-browser'};
  await page.addInitScript(({key, save}) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(save));
  }, {key:KEY, save});
  const base = Date.now();
  await page.clock.install({time:new Date(base)});
  await page.clock.pauseAt(new Date(base + 60000));
  await page.goto(protocol === 'file' ? pathToFileURL(path.resolve(__dirname, '../games/xiangqi/index.html')).href : '/games/xiangqi/index.html');
  await expect(page.locator('[data-level]')).toHaveText(['入门','进阶','极难']);
  await expect(page.locator('#thinkingTimeSetting')).toHaveCount(0);
  await expect(page.locator('#aiStrengthNote')).toContainText('固定最高搜索强度');
  await expect(page.locator('#playerClock')).toBeVisible();
  await expect(page.locator('#difficultyNote')).toContainText('每手 15 秒');
  await expect(page.locator('#playerTimeLeft')).toHaveText('15.0');
  await page.clock.runFor(1200);
  await expect(page.locator('#playerTimeLeft')).toHaveText('13.8');
  await page.keyboard.press('p');
  await expect(page.locator('#pauseCover')).toBeVisible();
  await page.clock.runFor(20000);
  await expect(page.locator('#playerTimeLeft')).toHaveText('13.8');
  await page.reload();
  await expect(page.locator('#pauseCover')).toBeVisible();
  await expect(page.locator('#playerTimeLeft')).toHaveText('13.8');
  await page.keyboard.press('p');
  await page.clock.runFor(13800);
  await expect(page.locator('#playerTimeoutWarning')).toBeVisible();
  await expect(page.locator('#playerTimeLeft')).toHaveText('15.0');
  await expect(page.locator('#resultDialog')).not.toBeVisible();
  await page.reload();
  await expect(page.locator('#playerTimeoutWarning')).toBeVisible();
  await expect(page.locator('#undoButton')).toBeDisabled();
  await page.screenshot({path:info.outputPath('first-warning.png')});
  await page.clock.runFor(15000);
  await expect(page.locator('#resultDialog')).toBeVisible();
  await expect(page.locator('#resultReason')).toContainText('第二次超时');
  await expect(page.locator('#lossesCount')).toHaveText('1');
  await page.reload();
  await expect(page.locator('#lossesCount')).toHaveText('1');
  await expect(page.locator('#turnText')).toHaveText('黑方获胜');
  await expect(page.locator('#undoButton')).toBeDisabled();
  expect(errors).toEqual([]);
});

for (const protocol of ['http', 'file']) test(`xiangqi ${protocol}：旧常规设置恢复为固定最高强度并真实应手`, async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  const config = {mode:'ai', playerSide:'black', difficulty:'medium', highlight:true, thinkingTime:'normal'};
  const save = {version:1, game:E.createGame(), config, pending:config, elapsed:{red:0,black:0}, paused:false, flipped:true, sessionId:'locked-browser'};
  await page.addInitScript(({key, save}) => {
    localStorage.setItem(key, JSON.stringify(save));
    let api;
    Object.defineProperty(window, 'XiangqiAI', {configurable:true, get:() => api, set:value => {
      api = {...value, chooseMove:async (game, options) => {
        window.__xiangqiOptions = {difficulty:options.difficulty, thinkingTime:options.thinkingTime};
        const result = await value.chooseMove(game, options);
        window.__xiangqiDecision = result;
        return result;
      }};
    }});
  }, {key:KEY, save});
  await page.goto(protocol === 'file' ? pathToFileURL(path.resolve(__dirname, '../games/xiangqi/index.html')).href : '/games/xiangqi/index.html');
  const dot = page.locator('#boardThinking i');
  await expect(dot).toBeVisible();
  await expect(page.locator('#boardThinking')).toHaveText('AI Thinking...');
  await expect(dot).toHaveCSS('width','8px');
  await expect(dot).toHaveCSS('animation-name','xiangqi-think-pulse');
  await expect.poll(() => dot.evaluate(element => Number(getComputedStyle(element).opacity))).toBeLessThan(.9);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(dot).toHaveCSS('animation-name','none');
  await expect(page.locator('#recordCount')).toHaveText('1 手', {timeout:14000});
  expect(await page.evaluate(() => window.__xiangqiOptions)).toEqual({difficulty:'medium',thinkingTime:'deep'});
  const result = await page.evaluate(() => window.__xiangqiDecision);
  expect(result.requestedTimeMs).toBe(10000);
  expect(result.maxDepth).toBe(8);
  expect(result.move).toBeTruthy();
  await expect(page.locator('#playerClock')).toBeHidden();
  await expect(page.locator('#thinkingTimeSetting')).toHaveCount(0);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).config.thinkingTime, KEY)).toBe('deep');
});
