'use strict';
const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const E = require('../games/chinese-checkers/js/engine.js');
const key = 'ai-collection.chinese-checkers.game.v1';
test.skip(({ isMobile }) => isMobile, '本轮优先桌面中国跳棋');
const route = protocol => protocol === 'file'
  ? pathToFileURL(path.resolve(__dirname, '../games/chinese-checkers/index.html')).href : '/games/chinese-checkers/index.html';
const hole = (page, id) => page.locator(`#checkersBoard .hole[data-index="${id}"]`);
const saved = page => page.evaluate(key => localStorage.getItem(key), key).then(E.deserializeState);
async function actualMove(page, move) {
  await hole(page, move.from).click();
  await hole(page, move.to).click();
}
for (const protocol of ['http', 'file']) {
  test(`中国跳棋 ${protocol} 蓝方先行、点终点落子、棋谱回看和刷新`, async ({ page }, info) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(route(protocol));
    await expect(page.locator('#checkersBoard .hole')).toHaveCount(121);
    await expect(page.locator('#boardArt .board-wood')).toHaveCount(1);
    await expect(page.locator('#checkersBoard .piece-blue')).toHaveCount(10);
    await expect(page.locator('#checkersBoard .piece-red')).toHaveCount(10);
    await expect(page.locator('#bottomLegend')).toContainText('蓝方');
    expect(await page.locator('#difficultySelect option').allTextContents()).toEqual(['新手', '熟练', '专家', '大师']);
    await page.locator('#modeSelect').selectOption('local');
    await page.locator('#confirmActionButton').click();
    const game = E.createGame({ first: 2 }), jump = E.legalMoves(game.board, 2).find(move => move.kind === 'jump');
    await hole(page, jump.from).click();
    await hole(page, jump.to).hover();
    await expect(hole(page, jump.to)).toHaveClass(/legal/);
    await expect(page.locator('#pathOverlay .route-line')).toHaveCount(1);
    await expect(page.locator('#movesValue')).toHaveText('0 手');
    await page.locator('#cancelPathButton').click();
    await expect(page.locator('#checkersBoard .legal')).toHaveCount(0);
    await actualMove(page, jump);
    await expect(page.locator('#movesValue')).toHaveText('1 手');
    await page.locator('#replayRange').focus();
    await page.keyboard.press('Home');
    await expect(page.locator('#replayStatus')).toHaveText('0 / 1 手');
    await expect(hole(page, jump.from)).toHaveClass(/piece-blue/);
    await expect(hole(page, jump.to)).not.toHaveClass(/piece-blue/);
    await expect(hole(page, jump.from)).toBeDisabled();
    await expect(page.locator('#undoButton')).toBeDisabled();
    expect((await saved(page)).game.moves).toHaveLength(1);
    await page.locator('#replayLast').click();
    await expect(hole(page, jump.to)).toHaveClass(/piece-blue/);
    await page.screenshot({ path: info.outputPath(`checkers-${protocol}-1366.png`) });
    await page.reload();
    await expect(page.locator('#pauseCover')).toBeVisible();
    await page.locator('#resumeButton').click();
    await page.locator('#undoButton').click();
    await expect(page.locator('#movesValue')).toHaveText('0 手');
    await page.locator('#allGamesButton').click();
    await expect(page.locator('#collectionMenu')).toBeVisible();
    await page.locator('.collection-close').click();
    await expect(page.locator('#allGamesButton')).toBeFocused();
    expect(errors).toEqual([]);
  });
  test(`中国跳棋 ${protocol} 真实 AI 应手、提示和大师搜索取消`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      let api;
      Object.defineProperty(window, 'CheckersAI', { configurable: true, get: () => api, set: value => {
        api = { ...value, search: options => value.search({ ...options, onProgress: info => {
          if (window.__pauseCheckersSearch) {
            window.__pauseCheckersSearch = false;
            window.__pausedSearchProgress = { ...info, difficulty: options.difficulty };
            document.getElementById('pauseButton').click();
          }
          options.onProgress?.(info);
        } }) };
      } });
    });
    await page.goto(route(protocol));
    const initial = E.createGame({ first: 2 }), first = E.legalMoves(initial.board, 2).find(move => move.kind === 'step');
    await actualMove(page, first);
    await expect(page.locator('#movesValue')).toHaveText('2 手', { timeout: 7000 });
    await expect(page.locator('#aiDetails')).toContainText('完成');
    const { game } = await saved(page);
    expect(E.validatePath(E.play(initial, game.moves[0]).board, 1, game.moves[1].path)).toBe(true);
    await page.locator('#hintButton').click();
    await expect(page.locator('#checkersBoard .suggested')).toHaveCount(1);
    await expect(page.locator('#movesValue')).toHaveText('2 手');
    await page.locator('#cancelPathButton').click();
    await page.locator('#undoButton').click();
    await expect(page.locator('#movesValue')).toHaveText('0 手');
    await page.locator('#difficultySelect').selectOption('master');
    await page.locator('#confirmActionButton').click();
    await page.evaluate(() => window.__pauseCheckersSearch = true);
    await actualMove(page, first);
    await expect(page.locator('#pauseCover')).toBeVisible();
    const progress = await page.evaluate(() => window.__pausedSearchProgress);
    expect(progress.nodes).toBeGreaterThan(0);
    expect(progress.difficulty).toBe('master');
    await page.waitForTimeout(1300);
    await expect(page.locator('#movesValue')).toHaveText('1 手');
    expect(errors).toEqual([]);
  });
  test(`中国跳棋 ${protocol} 点击连跳终点并沿中间孔播放`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    let game = E.createGame({ first: 2 }), chain;
    for (let i = 0; i < 100 && game.status === 'playing'; i++) {
      const list = E.legalMoves(game.board, game.turn);
      chain = list.find(move => move.path.length >= 3);
      if (chain) break;
      game = E.play(game, list[(i * 17 + 3) % list.length]);
    }
    expect(chain).toBeTruthy();
    const raw = E.serializeState(game, { mode: 'local', playerSide: 2, id: 'chain-browser' });
    await page.addInitScript(({ raw, key }) => {
      localStorage.setItem(key, raw);
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (this.classList.contains('marble')) window.__checkersAnimation = { frames, duration: options.duration };
        return animate.call(this, frames, options);
      };
    }, { raw, key });
    await page.goto(route(protocol));
    await page.locator('#resumeButton').click();
    await hole(page, chain.from).click();
    await hole(page, chain.to).hover();
    await expect(page.locator('#pathOverlay .route-dot')).toHaveCount(chain.path.length);
    await expect(page.locator('#movesValue')).toHaveText(`${game.moves.length} 手`);
    await hole(page, chain.to).click();
    await expect(page.locator('#movesValue')).toHaveText(`${game.moves.length + 1} 手`);
    const played = (await saved(page)).game.moves.at(-1);
    expect(played.path).toEqual(chain.path);
    const animation = await page.evaluate(() => window.__checkersAnimation);
    expect(animation.frames).toHaveLength(chain.path.length);
    expect(animation.frames[1].offset).toBeGreaterThan(0);
    expect(animation.frames[1].offset).toBeLessThan(1);
    expect(animation.duration).toBeGreaterThan(145);
    await expect(page.locator('#checkersBoard .moving')).toHaveCount(0);
  });
}
