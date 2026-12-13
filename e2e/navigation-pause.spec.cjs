'use strict';
const {confirmNewGame}=require('./new-game-helpers.cjs');
const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const catalog = require('../assets/catalog.js');

test.skip(({ isMobile }) => isMobile, '本轮以桌面窄窗口及统一暂停为重点');
const route = (protocol, relative) => protocol === 'file'
  ? pathToFileURL(path.resolve(__dirname, '..', relative)).href : '/' + relative;

for (const protocol of ['http', 'file']) {
  test(`导航 ${protocol} 窄窗口滑轨、双向浏览、键盘和尺寸变化`, async ({ page }, info) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 1000, height: 768 });
    await page.goto(route(protocol, 'index.html'));
    await expect(page.locator('#siteHeader')).not.toContainText('离线也能玩');
    await expect(page.locator('#siteNav a')).toHaveCount(catalog.length + 1);
    await expect(page.locator('#navPrevious')).toBeDisabled();
    await expect(page.locator('#navNext')).toBeVisible();
    const scrollLeft = () => page.locator('#siteNav').evaluate(el => el.scrollLeft);
    await page.locator('#navNext').click();
    await expect.poll(scrollLeft).toBeGreaterThan(0);
    await page.locator('#navPrevious').click();
    await expect.poll(scrollLeft).toBe(0);
    await page.locator('#siteNav').hover();
    await page.mouse.wheel(0, 250);
    await expect.poll(scrollLeft).toBeGreaterThan(0);
    const last = page.locator('#siteNav a').last();
    await last.focus();
    await expect.poll(async () => last.evaluate(el => {
      const item = el.getBoundingClientRect(), nav = el.parentElement.getBoundingClientRect();
      return item.right <= nav.right + 1 && item.left >= nav.left - 1;
    })).toBe(true);
    await last.press('Enter');
    await expect(page.locator('body')).toHaveAttribute('data-page', catalog.at(-1).id);
    await expect(page.locator('#siteNav a[aria-current="page"]')).toHaveText(catalog.at(-1).name);
    await expect(page.locator('#navNext')).toBeDisabled();
    await page.setViewportSize({ width: 2560, height: 1080 });
    await expect(page.locator('#navNext')).toBeHidden();
    await expect(page.locator('#navPrevious')).toBeHidden();
    await page.setViewportSize({ width: 1000, height: 768 });
    await expect(page.locator('#navPrevious')).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1000);
    await page.screenshot({ path: info.outputPath(`navigation-${protocol}-1000.png`) });
    expect(errors).toEqual([]);
  });
}

const games = [
  ['go', '#pauseBtn', '#resumeBtn', async page => { await page.locator('#mode-local').click(); await confirmNewGame(page); }],
  ['junqi', '#pauseBtn'],
  ['gomoku', '#pauseBtn', '#resumeBtn', async page => { await page.locator('#modeSelect-local').click(); await confirmNewGame(page); }],
  ['sudoku'],
  ['xiangqi'],
  ['2048', null, null, async page => {
    await page.locator('#mergeBoard').focus();
    for (const key of ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp']) await page.keyboard.press(key);
  }],
  ['tetris', null, null, async page => { await page.locator('#startButton').click(); }],
  ['minesweeper', null, null, async page => { await page.locator('#mineBoard .mine-cell').first().click(); }],
  ['sliding-puzzle', null, null, async page => { await page.locator('#puzzleBoard .can-slide').first().click(); }],
  ['spider', null, null, async page => { await page.locator('#dealButton').click(); }],
  ['zuma', null, null, async page => { await page.locator('#startButton').click(); }],
  ['arrow-clear', null, null, async page => {
    await page.locator('#hintButton').click();
    await page.locator('#arrowsLayer .hint').press('Enter');
  }],
  ['snake', null, null, async page => { await page.locator('#startButton').click(); }],
  ['chinese-checkers']
];
for (const protocol of ['http', 'file']) for (const [id, pause, resume, start] of games) {
  test(`暂停 ${protocol} ${id} 模糊棋盘、居中卡片、输入冻结与继续`, async ({ page }, info) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 1000, height: 768 });
    await page.goto(route(protocol, `games/${id}/index.html`));
    if (start) await start(page);
    const cover = page.locator('#pauseCover'), pauseButton = page.locator(pause || '#pauseButton');
    await expect(pauseButton).toBeEnabled();
    await pauseButton.click();
    await expect(cover).toBeVisible();
    await expect(page.locator(resume || '#resumeButton')).toBeFocused();
    const geometry = await cover.evaluate(el => {
      const rect = el.getBoundingClientRect(), card = el.querySelector('.game-pause-card').getBoundingClientRect();
      const region = el.parentElement.getBoundingClientRect();
      const targets = [...el.parentElement.querySelectorAll('[data-pause-blur]')];
      return { cover: rect.toJSON(), card: card.toJSON(), region: region.toJSON(),
        cardColor: getComputedStyle(el.querySelector('.game-pause-card')).backgroundColor,
        filter: targets.map(target => getComputedStyle(target).filter),
        inert: targets.map(target => target.inert), sidebar: getComputedStyle(document.querySelector('.play-sidebar')).filter };
    });
    expect(geometry.filter.length).toBeGreaterThan(0);
    expect(geometry.filter.every(value => value === 'blur(7px)')).toBe(true);
    expect(geometry.inert.every(Boolean)).toBe(true);
    expect(geometry.sidebar).toBe('none');
    expect(geometry.cardColor).toBe('rgb(250, 249, 244)');
    expect(Math.abs(geometry.card.x + geometry.card.width / 2 - geometry.region.x - geometry.region.width / 2)).toBeLessThan(2);
    expect(geometry.card.y).toBeGreaterThanOrEqual(64);
    expect(geometry.card.bottom).toBeLessThanOrEqual(768);
    const snapshot = () => page.evaluate(() => ({
      boards: [...document.querySelectorAll('[data-pause-blur]')].map(el => el.innerHTML),
      clocks: [...document.querySelectorAll('#elapsedValue,#timerCounter,#timerText,#timeValue')].map(el => el.textContent)
    }));
    const before = await snapshot();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(1150);
    expect(await snapshot()).toEqual(before);
    await page.locator('#allGamesButton').click();
    await page.locator('.collection-close').click();
    await expect(cover).toBeVisible();
    if (id === 'chinese-checkers' || id === 'minesweeper') {
      await page.screenshot({ path: info.outputPath(`pause-${id}-${protocol}.png`) });
    }
    await page.locator(resume || '#resumeButton').click();
    await expect(cover).toBeHidden();
    await expect.poll(() => page.locator('[data-pause-blur]').first().evaluate(el => el.inert)).toBe(false);
    expect(errors).toEqual([]);
  });
}

for (const protocol of ['http', 'file']) {
  test(`军棋 ${protocol} 真实计算开始后暂停、刷新冻结及继续重算`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      let api;
      Object.defineProperty(window, 'JunqiAITasks', { configurable: true, get: () => api, set: value => {
        api = { ...value, create() {
          const client = value.create();
          return { ...client, run(request, done) {
            window.__junqiRealTasks = (window.__junqiRealTasks || 0) + 1;
            client.run(request, done);
            if (window.__pauseNextJunqiTask) {
              window.__pauseNextJunqiTask = false;
              queueMicrotask(() => document.getElementById('pauseBtn').click());
            }
          } };
        } };
      } });
    });
    await page.goto(route(protocol, 'games/junqi/index.html'));
    const move = await page.evaluate(() => {
      const state = JunqiState.deserializeState(JSON.parse(localStorage.getItem('junqi-ai-save-v3')));
      return JunqiRules.moves(state, state.humanSide).find(move => move.action === 'move');
    });
    const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('junqi-ai-save-v3')).state);
    await page.evaluate(() => window.__pauseNextJunqiTask = true);
    await page.locator(`#board [data-pos="${move.from}"]`).click();
    await page.locator(`#board [data-pos="${move.to}"]`).click();
    await expect(page.locator('#pauseCover')).toBeVisible();
    expect(await page.evaluate(() => window.__junqiRealTasks)).toBeGreaterThan(0);
    const paused = await state();
    expect(paused.moveCount).toBe(1);
    expect(paused.uiPaused).toBe(true);
    const clock = await page.locator('#timerText').textContent();
    await page.waitForTimeout(1400);
    expect((await state()).moveCount).toBe(1);
    await page.reload();
    await expect(page.locator('#pauseCover')).toBeVisible();
    await expect(page.locator('#timerText')).toHaveText(clock);
    await page.locator('#resumeButton').click();
    await expect.poll(async () => (await state()).moveCount).toBe(2);
    expect(['worker', 'fallback']).toContain((await state()).aiDecision.source);
    expect(errors).toEqual([]);
  });

  test(`特殊暂停布局 ${protocol} 攻防预览与长牌桌`, async ({ page }, info) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 1000, height: 768 });
    await page.goto(route(protocol, 'games/tetris/index.html'));
    await page.locator('#navPrevious').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#readyCover')).toBeVisible();
    await page.locator('[data-mode="versus"]').click(); await confirmNewGame(page);
    await page.locator('#startButton').click();
    await page.locator('#pauseButton').click();
    const boards = page.locator('#boardsArea [data-pause-blur]');
    await expect(boards).toHaveCount(4);
    expect(await boards.evaluateAll(list => list.every(el => el.inert && getComputedStyle(el).filter === 'blur(7px)'))).toBe(true);
    await page.locator('#resumeButton').click();
    await expect(page.locator('#pauseCover')).toBeHidden();

    await page.goto(route(protocol, 'games/spider/index.html'));
    await page.locator('#dealButton').click();
    const scrolled = await page.evaluate(() => {
      document.getElementById('tableSurface').style.minHeight = '2400px';
      const scroll = document.getElementById('tableScroll');
      scroll.scrollTop = 1500;
      return scroll.scrollTop;
    });
    expect(scrolled).toBeGreaterThan(1000);
    await page.locator('#pauseButton').click();
    await expect(page.locator('#resumeButton')).toBeInViewport();
    expect(await page.locator('.game-pause-card').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(250, 249, 244)');
    await page.screenshot({ path: info.outputPath(`spider-long-pause-${protocol}.png`) });
    await page.locator('#resumeButton').click();
    expect(await page.locator('#tableScroll').evaluate(el => el.scrollTop)).toBe(scrolled);
    expect(errors).toEqual([]);
  });
}
