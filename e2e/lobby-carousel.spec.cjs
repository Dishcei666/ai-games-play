'use strict';

const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const catalog = require('../assets/catalog.js');

const readyGames = catalog.filter(game => game.ready);
const destination = game => `games/${game.id}/index.html`;
const activeCard = page => page.locator('#carouselStage .carousel-card[data-slot="0"]');
const expectGame = (page, index) => expect(activeCard(page)).toHaveAttribute('href', destination(readyGames.at(index)));

test('游戏库：分类与搜索叠加、无结果恢复、按结果随机进入', async ({ page }) => {
  await page.goto('/');
  const input = page.getByRole('searchbox', { name: '搜索游戏' });
  const visibleCards = page.locator('.game-card:visible');
  await page.locator('#catalogFilters').getByRole('button', { name: '棋类' }).click();
  await expect(visibleCards).toHaveCount(readyGames.filter(game => game.category === '棋类').length);
  await input.fill('扫雷');
  await expect(page.locator('#catalogEmpty')).toBeVisible();
  await expect(page.locator('#randomGame')).toBeDisabled();
  await page.locator('#clearFilters').click();
  await expect(input).toBeFocused();
  await expect(visibleCards).toHaveCount(readyGames.length);
  await input.fill(' Ｇｏｍｏｋｕ ');
  await expect(visibleCards).toHaveCount(1);
  await page.locator('#randomGame').click();
  await expect(page.locator('body')).toHaveAttribute('data-page', 'gomoku');
});

test('离线游戏库：搜索回车直达，游戏菜单标识当前位置', async ({ page }) => {
  await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
  const input = page.locator('#catalogSearch');
  await input.fill('扫雷');
  await input.press('Enter');
  await page.locator('#allGamesButton').click();
  await expect(page.locator('#collectionMenu [aria-current="page"]')).toContainText('扫雷');
  await page.keyboard.press('Escape');
  await expect(page.locator('#allGamesButton')).toBeFocused();
});

test('大厅每两秒自动切换，悬停或聚焦卡片时暂缓', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/');

  const stage = page.locator('#carouselStage');
  await expect(page.locator('#gameCarousel button')).toHaveCount(2);
  await expect(page.locator('#gameCarousel').getByRole('heading')).toHaveCount(0);
  await expectGame(page, 0);
  await page.clock.runFor(2100);
  await expectGame(page, 1);

  await page.locator('.carousel-controls').hover();
  await page.clock.runFor(2100);
  await expectGame(page, 1);

  await stage.hover();
  await page.clock.runFor(3100);
  await expectGame(page, 1);

  await activeCard(page).focus();
  await page.mouse.move(0, 0);
  await page.clock.runFor(3100);
  await expectGame(page, 1);

  await activeCard(page).blur();
  await page.clock.runFor(3100);
  await expectGame(page, 2);
});

test('大厅转盘尊重减少动态效果，并能用按钮和方向键循环选游戏', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto('/');

  const carousel = page.locator('#gameCarousel');
  const links = await carousel.locator('#carouselStage .carousel-card').evaluateAll(cards => cards.map(card => card.getAttribute('href')));
  expect(links.sort()).toEqual(readyGames.map(destination).sort());
  await page.clock.runFor(3100);
  await expectGame(page, 0);

  await carousel.locator('#carouselPrev').click();
  await expectGame(page, -1);
  await carousel.locator('#carouselNext').click();
  await expectGame(page, 0);
  await page.keyboard.press('ArrowRight');
  await expectGame(page, 1);
  await page.keyboard.press('ArrowLeft');
  await expectGame(page, 0);
});

test('离线大厅可以从转盘进入当前游戏', async ({ page }) => {
  const lobby = pathToFileURL(path.resolve(__dirname, '../index.html'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(lobby.href);
  await page.locator('#carouselNext').click();
  await expectGame(page, 1);
  await activeCard(page).click();
  await expect(page).toHaveURL(new URL(destination(readyGames[1]), lobby).href);
  await expect(page.locator('body')).toHaveAttribute('data-page', readyGames[1].id);
});

for (const protocol of ['http', 'file']) test(`${protocol} 大厅轮播方框内滚轮切换，方框外滚动页面`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await page.goto(protocol === 'file' ? pathToFileURL(path.resolve(__dirname, '../index.html')).href : '/');
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1000));
  await expect(page.getByText('14 款游戏已就绪 · 打开即玩', { exact: true })).toHaveCount(0);

  // The controls row and the cards belong to the same wheel interaction area.
  await page.locator('.carousel-controls').hover();
  await page.mouse.wheel(0, 120);
  await expectGame(page, 1);
  await page.mouse.wheel(0, 600);
  await expectGame(page, 1);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.clock.runFor(400);
  await page.locator('#carouselStage').hover();
  await page.mouse.wheel(0, -120);
  await expectGame(page, 0);
  await page.clock.runFor(400);
  await page.mouse.wheel(0, -120);
  await expectGame(page, -1);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  const wheel = options => page.locator('#gameCarousel').evaluate((element, options) => {
    return !element.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ...options }));
  }, options);
  await page.clock.runFor(400);
  expect(await wheel({ deltaY: 10 })).toBe(true);
  await expectGame(page, -1);
  await wheel({ deltaY: 10 });
  await wheel({ deltaY: 20 });
  await expectGame(page, 0);
  await page.clock.runFor(400);
  await wheel({ deltaY: 3, deltaMode: 1 });
  await expectGame(page, 1);
  await page.clock.runFor(400);
  await wheel({ deltaY: -1, deltaMode: 2 });
  await expectGame(page, 0);
  expect(await wheel({ deltaY: 120, ctrlKey: true })).toBe(false);
  await expectGame(page, 0);

  // Real scrolling outside the frame must reach the page, not the carousel.
  await page.locator('.catalog-intro').hover();
  await page.mouse.wheel(0, 350);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expectGame(page, 0);
});
