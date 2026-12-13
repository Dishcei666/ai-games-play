'use strict';

const {test, expect} = require('@playwright/test');
const path = require('node:path');
const {pathToFileURL} = require('node:url');

async function observeArena(page, overrides = {}) {
  await page.addInitScript(options => {
    const probe = window.arenaProbe = {state: null, steps: 0, commands: [], shots: [], weaponEvents: []};
    let engine;
    Object.defineProperty(window, 'TankArenaEngine', {
      configurable: true,
      get: () => engine,
      set(api) {
        engine = {
          ...api,
          createGame(settings) {
            const state = api.createGame({...settings, seed: 41, powerUps: false, ...options});
            probe.state = state;
            probe.commands = state.tanks.map(() => ({turns: 0, moves: 0}));
            probe.shots = state.tanks.map(() => 0);
            return state;
          },
          step(state, inputs, dt) {
            probe.steps++;
            inputs.forEach((input, index) => {
              if (input.turn) probe.commands[index].turns++;
              if (input.throttle) probe.commands[index].moves++;
            });
            const result = api.step(state, inputs, dt);
            for (const event of result.events) {
              if (event.type === 'shot') probe.shots[event.owner]++;
              if (['pickup', 'laser', 'mine-laid', 'mine-trigger', 'bomb-launch', 'blast', 'hit'].includes(event.type)) {
                probe.weaponEvents.push(event);
              }
            }
            return result;
          }
        };
      }
    });
  }, overrides);
}

const stat = (page, seat, key) => page.evaluate(({seat, key}) => arenaProbe.commands[seat][key], {seat, key});
const shots = (page, seat) => page.evaluate(seat => arenaProbe.shots[seat], seat);
const steps = page => page.evaluate(() => arenaProbe.steps);
const waitForTurn = 'tank-arena turn';
async function hold(page, key, assertion) {
  await page.keyboard.down(key);
  try {
    await assertion();
  } finally {
    await page.keyboard.up(key);
  }
}

test('坦克动荡：单人实时切换两套键位和鼠标，比分、席位与当前回合保持', async ({page}) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await observeArena(page);
  await page.goto('/games/tank-arena/index.html');
  await page.locator('#controlP1').click();
  await expect(page.locator('#controlP1')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#readyKeys')).toHaveText('按 Q 开始');
  await page.keyboard.press('m');
  await expect(page.locator('#readyCover')).toBeVisible();
  await hold(page, 'q', async () => {
    await expect(page.locator('#readyCover')).toBeHidden();
    const first = await steps(page);
    await page.keyboard.down('q');
    await expect.poll(() => steps(page)).toBeGreaterThan(first + 3);
    expect(await shots(page, 0)).toBe(0);
  });
  await hold(page, 's', () => expect.poll(() => stat(page, 0, 'turns'), {message: waitForTurn}).toBeGreaterThan(0));
  await expect.poll(() => stat(page, 1, 'moves')).toBeGreaterThan(0);
  await hold(page, 'q', () => expect.poll(() => shots(page, 0)).toBeGreaterThan(0));

  await page.locator('#pauseButton').click();
  await expect(page.locator('#pauseCover')).toBeVisible();
  const paused = await steps(page);
  await page.waitForTimeout(190);
  expect(await steps(page)).toBe(paused);
  await page.locator('#resumeButton').click();
  await expect.poll(() => steps(page)).toBeGreaterThan(paused);

  const snapshot = await page.evaluate(() => {
    const {state} = arenaProbe;
    arenaProbe.startedMatch = state;
    state.scores[0] = 2;
    return {round: state.round, scores: state.scores.slice()};
  });
  await expect(page.locator('#playerScore0')).toHaveText('2');
  async function checkProfile(selector) {
    await page.locator(selector).click();
    await expect(page.locator(selector)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#confirmDialog')).toBeHidden();
    await expect(page.locator('#readyCover')).toBeHidden();
    await expect(page.locator('[data-slot="1"]')).toHaveClass(/is-ai/);
    expect(await page.evaluate(() => ({
      sameMatch: arenaProbe.state === arenaProbe.startedMatch,
      round: arenaProbe.state.round,
      scores: arenaProbe.state.scores.slice()
    }))).toEqual({...snapshot, sameMatch: true});
  }
  async function ignoreControl(key, counter) {
    const before = await counter();
    const start = await steps(page);
    await hold(page, key, () => expect.poll(() => steps(page)).toBeGreaterThanOrEqual(start + 5));
    expect(await counter()).toBe(before);
  }

  await page.locator('#fireKeySettingsButton').click();
  const fireDialog = page.locator('#fireKeyDialog');
  await fireDialog.locator('[data-player="1"]').click();
  await page.keyboard.press('k');
  await fireDialog.getByRole('button', {name: '完成', exact: true}).click();

  await checkProfile('#controlP2');
  await ignoreControl('s', () => stat(page, 0, 'turns'));
  await ignoreControl('q', () => shots(page, 0));
  await ignoreControl('m', () => shots(page, 0));
  const turns = await stat(page, 0, 'turns');
  const playerShots = await shots(page, 0);
  await hold(page, 'ArrowLeft', () => expect.poll(() => stat(page, 0, 'turns')).toBeGreaterThan(turns));
  await hold(page, 'k', () => expect.poll(() => shots(page, 0)).toBeGreaterThan(playerShots));

  await checkProfile('#controlMouse');
  await ignoreControl('k', () => shots(page, 0));
  const beforePointer = await stat(page, 0, 'turns');
  const mouseShots = await shots(page, 0);
  const board = await page.locator('#tankBoard').boundingBox();
  const x = board.x + board.width * .52;
  const y = board.y + board.height * .48;
  await page.mouse.move(x, y);
  await expect.poll(() => stat(page, 0, 'turns')).toBeGreaterThan(beforePointer);
  await expect.poll(() => page.evaluate(() => arenaProbe.state.tanks[0].cooldown)).toBe(0);
  await page.mouse.click(x, y);
  await expect.poll(() => shots(page, 0)).toBeGreaterThan(mouseShots);
  await checkProfile('#controlP1');

  await page.locator('#modeLocal').click();
  await expect(page.locator('#confirmDialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#confirmDialog')).toBeHidden();
  await expect(page.locator('#modeAi')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});


test('坦克动荡：两套开火键跨回合与新对局保存，也可恢复默认', async ({page}) => {
  await observeArena(page);
  await page.goto('/games/tank-arena/index.html');
  await page.locator('#modeLocal').click();
  const open = page.locator('#fireKeySettingsButton');
  const dialog = page.locator('#fireKeyDialog');
  const first = dialog.locator('[data-player="0"]');
  const second = dialog.locator('[data-player="1"]');
  const help = page.locator('#boardInstructions');
  const feedback = dialog.locator('#fireKeyStatus');

  await open.click();
  await first.click();
  await page.keyboard.press('e');
  await expect(feedback).toContainText('已用于驾驶');
  await expect(first.locator('kbd')).toHaveText('Q');
  await page.keyboard.press('Space');
  await expect(first.locator('kbd')).toHaveText('空格');
  await dialog.getByRole('button', {name: '完成', exact: true}).click();
  await expect(help).toContainText('EDSF / 空格');
  await page.locator('#startButton').click();
  await page.evaluate(() => { arenaProbe.beforeBinding = arenaProbe.state; });

  await open.click();
  await expect(dialog).toBeVisible();
  const pausedAt = await steps(page);
  await second.click();
  await page.keyboard.press('Space');
  await expect(feedback).toContainText('玩家 1 的开火键');
  await expect(second.locator('kbd')).toHaveText('M');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await expect(second).toHaveAttribute('aria-pressed', 'false');
  await second.click();
  await page.keyboard.press('Enter');
  await expect(second.locator('kbd')).toHaveText('Enter');
  expect(await steps(page)).toBe(pausedAt);
  expect(await page.evaluate(() => arenaProbe.shots.slice())).toEqual([0, 0]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(help).toContainText('方向键 / Enter');
  expect(await page.evaluate(() => arenaProbe.beforeBinding === arenaProbe.state)).toBe(true);

  const beforeKeys = await steps(page);
  await page.keyboard.press('q');
  await page.keyboard.press('m');
  await expect.poll(() => steps(page)).toBeGreaterThan(beforeKeys + 3);
  expect(await page.evaluate(() => arenaProbe.shots.slice())).toEqual([0, 0]);
  await page.keyboard.press('Space');
  await expect.poll(() => shots(page, 0)).toBe(1);
  expect(await shots(page, 1)).toBe(0);
  await page.keyboard.press('Enter');
  await expect.poll(() => shots(page, 1)).toBe(1);

  await page.evaluate(() => {
    const {state} = arenaProbe;
    state.tanks[0].alive = false;
    state.shells.length = 0;
  });
  await page.locator('#nextRoundButton').click();
  await expect(page.locator('#roundValue')).toHaveText('第 2 回合');
  await expect(help).toContainText('EDSF / 空格 · P2：方向键 / Enter');
  await page.keyboard.press('Enter');
  await expect.poll(() => shots(page, 1)).toBe(2);

  await page.locator('#newGameButton').click();
  await page.locator('#cancelConfirmButton').click();
  await expect(help).toContainText('EDSF / 空格 · P2：方向键 / Enter');
  await page.locator('#newGameButton').click();
  await page.locator('#confirmActionButton').click();
  await expect(help).toContainText('EDSF / 空格 · P2：方向键 / Enter');
  await expect(page.locator('#roundValue')).toHaveText('第 1 回合');
  await page.keyboard.press('Space');
  await expect.poll(() => shots(page, 0)).toBe(1);
  await page.keyboard.press('Enter');
  await expect.poll(() => shots(page, 1)).toBe(1);

  await open.click();
  await dialog.locator('#resetFireKeysButton').click();
  await expect(first.locator('kbd')).toHaveText('Q');
  await expect(second.locator('kbd')).toHaveText('M');
  await page.reload();
  await expect(help).toContainText('EDSF / Q · P2：方向键 / M');
});

test('坦克动荡：双人加电脑真实运行，自动换迷宫，三人鼠标可开炮', async ({page}, info) => {
  await page.setViewportSize({width: 1366, height: 768});
  await observeArena(page, {roundMs: 4000, seed: 2});
  await page.goto('/games/tank-arena/index.html');
  await page.locator('#modeMixed').click();
  if (await page.locator('#confirmDialog').isVisible()) await page.locator('#confirmActionButton').click();
  if (await page.locator('#readyCover').isVisible()) await page.locator('#startButton').click();
  await expect(page.locator('#modeMixed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#playerLabel2')).toBeVisible();
  const board = await page.locator('#tankBoard').boundingBox();
  const scoreBar = await page.locator('.tank-scoreboard').boundingBox();
  expect(scoreBar.width).toBeGreaterThan(board.width + 100);
  expect(scoreBar.y + scoreBar.height).toBeLessThanOrEqual(768);
  const widths = await page.locator('.tank-score-art:visible').evaluateAll(icons => icons.map(icon => icon.getBoundingClientRect().width));
  expect(widths).toHaveLength(3);
  expect(Math.min(...widths)).toBeGreaterThan(75);
  await expect.poll(() => stat(page, 2, 'moves')).toBeGreaterThan(0);
  const first = await page.evaluate(() => ({round: arenaProbe.state.round, maze: JSON.stringify(arenaProbe.state.maze.walls)}));
  await expect.poll(() => page.evaluate(() => arenaProbe.state.round), {timeout: 15000}).toBeGreaterThan(first.round);
  expect(await page.evaluate(() => JSON.stringify(arenaProbe.state.maze.walls))).not.toBe(first.maze);
  await page.locator('#modeThree').click();
  await page.locator('#confirmActionButton').click();
  if (await page.locator('#readyCover').isVisible()) await page.locator('#startButton').click();
  await expect(page.locator('#modeThree')).toHaveAttribute('aria-pressed', 'true');
  const box = await page.locator('#tankBoard').boundingBox();
  // A click on any position inside the unobstructed Canvas triggers the pointer player's gun.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => shots(page, 2)).toBeGreaterThan(0);
  await page.screenshot({path: info.outputPath('tank-arena.png')});
});

test('坦克动荡：横排计分区的音效同步，最终击毁完整播放后再结算', async ({page}, info) => {
  await observeArena(page);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.addInitScript(() => {
    let renderer;
    Object.defineProperty(window, 'TankArenaRenderer', {
      configurable: true,
      get: () => renderer,
      set(api) {
        renderer = {
          ...api,
          createRenderer(...args) {
            const instance = api.createRenderer(...args);
            return {
              ...instance,
              draw(state, aiIndex, dt, readEvents) {
                if (state.phase === 'finished' && readEvents === false) {
                  arenaProbe.resultPaintMs = (arenaProbe.resultPaintMs || 0) + dt;
                }
                instance.draw(state, aiIndex, dt, readEvents);
              }
            };
          }
        };
      }
    });
  });
  await page.goto('/games/tank-arena/index.html');
  const sound = page.locator('#boardSoundToggle');
  await expect(page.locator('.tank-score.is-ai .tank-score-computer')).toBeVisible();
  await sound.click();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#soundToggle')).not.toBeChecked();
  await page.getByText('本机战绩与音效', {exact: true}).click();
  await page.locator('#soundToggle').check();
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#modeLocal').click();
  await expect(page.locator('.tank-score-human:visible')).toHaveCount(2);
  await page.locator('#startButton').click();

  await page.evaluate(() => {
    const {SHELL_SPEED, SHELL_RADIUS, TANK_RADIUS} = TankArenaEngine.constants;
    const state = arenaProbe.state;
    const target = state.tanks[1];
    state.scores[0] = 4;
    state.shells.push({
      id: state.nextShellId++, owner: 0, age: 0, bounces: 0,
      x: target.x - TANK_RADIUS - SHELL_RADIUS - 2, y: target.y,
      vx: SHELL_SPEED, vy: 0
    });
  });
  await expect(page.locator('#playerScore0')).toHaveText('5');
  await expect.poll(() => page.evaluate(() => arenaProbe.resultPaintMs || 0)).toBeGreaterThan(160);
  await expect(page.locator('#resultCover')).toBeHidden();
  await page.screenshot({path: info.outputPath('tank-score-and-impact.png')});
  await expect(page.locator('#resultCover')).toBeVisible();
  expect(await page.evaluate(() => arenaProbe.resultPaintMs)).toBeGreaterThanOrEqual(1700);
  await expect.poll(() => page.evaluate(() => arenaProbe.resultPaintMs)).toBeGreaterThanOrEqual(3650);
  await expect(page.locator('#pauseButton')).toBeDisabled();
});

test('坦克动荡：比分每次增加都爆出烟雾，换图不重复，重开归零不播放', async ({page}) => {
  await observeArena(page);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.goto('/games/tank-arena/index.html');
  await expect(page.locator('[data-score-burst]')).toHaveCount(0);
  await page.evaluate(() => {
    const figures = document.querySelector('.tank-scoreboard');
    arenaProbe.scoreBursts = [];
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element) || !node.matches('[data-score-burst]')) continue;
          const seat = node.closest('.tank-score');
          arenaProbe.scoreBursts.push([Number(seat.dataset.slot), Number(seat.querySelector('strong').textContent)]);
        }
      }
    }).observe(figures, {childList: true, subtree: true});
  });
  await page.locator('#startButton').click();
  const expected = [];
  const scores = [0, 0];
  const orders = [1, 0, 1, 0, 1, 0, 1, 0, 0];
  for (const [index, winner] of orders.entries()) {
    await page.evaluate(seat => {
      // Let the real engine finalize this controlled round with a single survivor.
      const {state} = arenaProbe;
      state.tanks[1 - seat].alive = false;
      state.shells.length = 0;
    }, winner);
    scores[winner]++;
    expected.push([winner, scores[winner]]);
    await expect(page.locator(`#playerScore${winner}`)).toHaveText(String(scores[winner]));
    await expect.poll(() => page.evaluate(() => arenaProbe.scoreBursts)).toEqual(expected);
    if (index < orders.length - 1) {
      await page.locator('#nextRoundButton').click();
      await expect(page.locator('#roundValue')).toContainText(String(index + 2));
    }
  }
  await page.locator('#playAgainButton').click();
  await expect(page.locator('#playerScore0')).toHaveText('0');
  await expect(page.locator('#playerScore1')).toHaveText('0');
  await expect(page.locator('[data-score-burst]')).toHaveCount(0);
  expect(await page.evaluate(() => arenaProbe.scoreBursts)).toEqual(expected);
});

test('坦克动荡：断网改键与鼠标开炮，刷新后记住键位', async ({page, context}) => {
  await observeArena(page);
  const errors = [];
  const external = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/^https?:/i.test(request.url())) external.push(request.url());
  });
  await context.setOffline(true);
  const root = path.resolve(__dirname, process.env.PLAYWRIGHT_USE_DIST === '1' ? '../dist' : '..');
  await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
  await page.locator('.game-card[href="games/tank-arena/index.html"]').click();
  await page.locator('#controlMouse').click();
  await expect(page.locator('#controlMouse')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#fireKeySettingsButton').click();
  const dialog = page.locator('#fireKeyDialog');
  await dialog.locator('[data-player="0"]').click();
  await page.keyboard.press('g');
  await expect(dialog.locator('[data-fire-key="0"]')).toHaveText('G');
  await dialog.getByRole('button', {name: '完成', exact: true}).click();
  await expect(page.locator('#readyKeys')).toHaveText('点击场地开始');
  const board = await page.locator('#tankBoard').boundingBox();
  await page.mouse.click(board.x + board.width * .12, board.y + board.height * .15);
  await expect(page.locator('#readyCover')).toBeHidden();
  const beforeKey = await steps(page);
  await page.keyboard.press('g');
  await expect.poll(() => steps(page)).toBeGreaterThan(beforeKey + 3);
  expect(await shots(page, 0)).toBe(0);
  await page.locator('#tankBoard').click();
  await expect.poll(() => shots(page, 0)).toBeGreaterThan(0);
  await page.locator('#allGamesButton').click();
  await expect(page.locator('#collectionMenu')).toBeVisible();
  const paused = await steps(page);
  await page.waitForTimeout(190);
  expect(await steps(page)).toBe(paused);
  await page.locator('.collection-close').click();
  await expect.poll(() => steps(page)).toBeGreaterThan(paused);
  await page.reload();
  await expect(page.locator('#controlMouse')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#fireKeySettingsButton').click();
  await expect(dialog.locator('[data-fire-key="0"]')).toHaveText('G');
  await expect(dialog.locator('[data-fire-key="1"]')).toHaveText('M');
  await dialog.getByRole('button', {name: '完成', exact: true}).click();
  await page.locator('#controlP1').click();
  await expect(page.locator('#readyKeys')).toHaveText('按 G 开始');
  await page.keyboard.press('g');
  await expect(page.locator('#readyCover')).toBeHidden();
  expect(await shots(page, 0)).toBe(0);
  await page.keyboard.press('g');
  await expect.poll(() => shots(page, 0)).toBe(1);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

async function placeSupplyFixture(page, kind, positions, crate, extraWalls = []) {
  await page.evaluate(({kind, positions, crate, extraWalls}) => {
    const {state} = arenaProbe;
    const maze = state.maze;
    const width = maze.width;
    const height = maze.height;
    state.maze = {
      ...maze,
      walls: [
        {x1: 0, y1: 0, x2: width, y2: 0},
        {x1: width, y1: 0, x2: width, y2: height},
        {x1: 0, y1: height, x2: width, y2: height},
        {x1: 0, y1: 0, x2: 0, y2: height},
        ...extraWalls
      ],
      tankWalls: undefined,
      shellWalls: undefined
    };
    for (const [index, [x, y, angle]] of positions.entries()) {
      Object.assign(state.tanks[index], {x, y, angle});
    }
    state.powerUps = true;
    state.pickupDelay = 60000;
    const {x, y} = crate ?? state.tanks[0];
    state.pickups.push({kind, x, y, age: 0});
  }, {kind, positions, crate, extraWalls});
}

async function supplyScenario(page, kind, positions, extraWalls) {
  await placeSupplyFixture(page, kind, positions, undefined, extraWalls);
  await expect.poll(() => page.evaluate(type =>
    arenaProbe.weaponEvents.some(event => event.type === 'pickup' && event.kind === type && event.owner === 0), kind)).toBe(true);
}

async function openSupplyArena(page, context) {
  if (process.env.PLAYWRIGHT_USE_DIST === '1') {
    await context.setOffline(true);
    await page.goto(pathToFileURL(path.resolve(__dirname, '../dist/games/tank-arena/index.html')).href);
  } else {
    await page.goto('/games/tank-arena/index.html');
  }
}

test('坦克动荡：静音和规则弹窗归还棋盘焦点，快捷开局不会开炮', async ({page, context}) => {
  await observeArena(page);
  await openSupplyArena(page, context);
  const board = page.locator('#tankBoard');
  const cover = page.locator('#readyCover');
  const mute = page.locator('#boardSoundToggle');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await expect(board).toBeFocused();
  await page.keyboard.press('q');
  await expect(cover).toBeHidden();
  expect(await shots(page, 0)).toBe(0);

  for (const dismiss of ['button', 'Escape']) {
    await page.reload();
    await page.locator('#rulesButton').click();
    await expect(page.locator('#rulesDialog')).toBeVisible();
    await page.keyboard.press('q');
    await expect(cover).toBeVisible();
    if (dismiss === 'button') await page.locator('#closeRulesButton').click();
    else await page.keyboard.press(dismiss);
    await expect(board).toBeFocused();
    await page.keyboard.press('q');
    await expect(cover).toBeHidden();
    expect(await shots(page, 0)).toBe(0);
  }
  await page.reload();
  await page.getByText('本机战绩与音效', {exact: true}).click();
  await page.locator('#soundToggle').check();
  await expect(board).toBeFocused();
  await page.keyboard.press('q');
  await expect(cover).toBeHidden();
  expect(await shots(page, 0)).toBe(0);
  await page.keyboard.press('q');
  await expect.poll(() => shots(page, 0)).toBe(1);
});

test('坦克动荡：桌面大图在真实刷新周期内出现三个补给箱', async ({page, context}, info) => {
  await page.clock.install();
  await page.setViewportSize({width: 1366, height: 768});
  await observeArena(page, {seed: 148, powerUps: true});
  await openSupplyArena(page, context);
  await page.locator('#modeLocal').click();
  await page.keyboard.press('m');
  await expect(page.locator('#readyCover')).toBeHidden();
  expect(await page.evaluate(() => [arenaProbe.state.maze.cols, arenaProbe.state.maze.rows])).toEqual([12, 10]);
  expect(await shots(page, 1)).toBe(0);
  await page.clock.runFor(17800);
  const remaining = await page.evaluate(() => ({
    timeLeft: arenaProbe.state.timeLeft,
    ages: arenaProbe.state.pickups.map(box => box.age)
  }));
  expect(remaining.timeLeft).toBeGreaterThan(41100);
  expect(remaining.ages).toHaveLength(3);
  const [first, second, third] = remaining.ages;
  expect(first - second).toBeGreaterThan(4100);
  expect(second - third).toBeGreaterThan(4100);
  const board = await page.locator('#tankBoard').boundingBox();
  const score = await page.locator('#scoreboard').boundingBox();
  expect(board.width / 12).toBeGreaterThan(42);
  expect(score.y + score.height).toBeLessThanOrEqual(768);
  await page.screenshot({path: info.outputPath('tank-large-map-supplies.png')});
});

test('坦克动荡：驶过固定补给箱时，当帧完成拾取及提示', async ({page, context}) => {
  await observeArena(page);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.addInitScript(() => {
    let renderer;
    Object.defineProperty(window, 'TankArenaRenderer', {
      configurable: true,
      get: () => renderer,
      set(api) {
        renderer = {
          ...api,
          createRenderer(...args) {
            const instance = api.createRenderer(...args);
            return {
              ...instance,
              draw(state, aiIndex, dt, readEvents) {
                instance.draw(state, aiIndex, dt, readEvents);
                if (!dt || readEvents === false || arenaProbe.collectionFrame) return;
                const tank = state.tanks[0];
                const crate = state.pickups[0];
                if (crate) arenaProbe.lastCrateFrame = {x: crate.x, y: crate.y, tankX: tank.x};
                const event = state.events.find(entry => entry.type === 'pickup' && entry.owner === 0);
                if (!event) return;
                const frame = arenaProbe.collectionFrame = {
                  x: event.x,
                  y: event.y,
                  tankX: tank.x,
                  tankY: tank.y,
                  remaining: state.pickups.length,
                  equipped: tank.weapon?.kind
                };
                // The app updates the HUD immediately after drawing in the same animation frame.
                queueMicrotask(() => {
                  frame.status = document.getElementById('playerInfo0').textContent;
                  frame.message = document.getElementById('gameMessage').textContent;
                });
              }
            };
          }
        };
      }
    });
  });

  await openSupplyArena(page, context);
  await page.locator('#modeLocal').click();
  await page.locator('#startButton').click();

  const crate = {x: 195, y: 120};
  await placeSupplyFixture(page, 'laser', [[95, 120, 0], [350, 245, 0]], crate);
  await expect.poll(() => page.evaluate(() => arenaProbe.lastCrateFrame)).toEqual({...crate, tankX: 95});
  const radius = await page.evaluate(() => TankArenaEngine.constants.PICKUP_RADIUS);
  await hold(page, 'e', async () => {
    await expect.poll(() => page.evaluate(() => arenaProbe.collectionFrame?.message)).toBe('玩家 1 拾取了激光。');
    const {collectionFrame, lastCrateFrame} = await page.evaluate(() => ({
      collectionFrame: arenaProbe.collectionFrame, lastCrateFrame: arenaProbe.lastCrateFrame
    }));
    expect(lastCrateFrame).toMatchObject(crate);
    expect(crate.x - lastCrateFrame.tankX).toBeGreaterThan(radius);
    expect(collectionFrame).toMatchObject({
      ...crate, tankY: crate.y, remaining: 0, equipped: 'laser', status: '激光 · 就绪'
    });
    expect(crate.x - collectionFrame.tankX).toBeLessThanOrEqual(radius);
    expect(collectionFrame.tankX).toBeLessThan(crate.x);

    await expect.poll(() => page.evaluate(() => arenaProbe.state.tanks[0].x)).toBeGreaterThan(crate.x + radius);
  });
  expect(await page.evaluate(() => arenaProbe.weaponEvents.filter(event => event.type === 'pickup'))).toHaveLength(1);
});


test('坦克动荡：多人压住同一枚地雷，最后一辆驶离才引爆', async ({page, context}) => {
  await observeArena(page);
  await openSupplyArena(page, context);
  await page.locator('#modeThree').click();
  await page.keyboard.press('q');
  await expect(page.locator('#readyCover')).toBeHidden();
  await supplyScenario(page, 'mine', [[230, 200, 0], [115, 115, 0], [350, 345, 0]]);
  await page.keyboard.press('q');
  await expect(page.locator('#playerInfo0')).toHaveText('地雷 ×2');
  const mineX = await page.evaluate(() => {
    const {state} = arenaProbe;
    const mine = state.mines[0];
    Object.assign(state.tanks[0], {x: state.maze.width - 39, y: state.maze.height - 39});
    Object.assign(state.tanks[1], {x: mine.x, y: mine.y - 16, angle: 0});
    Object.assign(state.tanks[2], {x: mine.x, y: mine.y + 16, angle: 0});
    return mine.x;
  });
  const message = page.locator('#gameMessage');
  await expect(message).toHaveText('玩家 2 压住了地雷。最后一辆坦克驶离雷盘后引爆。');
  await hold(page, 'ArrowUp', async () => {
    await expect.poll(() => page.evaluate(() => arenaProbe.state.tanks[1].x)).toBeGreaterThan(mineX + 25);
  });
  await expect(message).toHaveText('雷盘上仍有坦克。全部驶离后引爆。');
  expect(await page.evaluate(() => ({
    release: arenaProbe.state.mines[0].release,
    blasts: arenaProbe.weaponEvents.filter(event => event.type === 'blast').length,
  }))).toEqual({release: null, blasts: 0});

  const destination = await page.evaluate(() => {
    const {maze, tanks} = arenaProbe.state;
    const canvas = document.getElementById('tankBoard');
    const bounds = canvas.getBoundingClientRect();
    const scale = canvas.width / (maze.width + 28);
    return {
      x: bounds.left + (tanks[2].x + 100 + 14) * scale * bounds.width / canvas.width,
      y: bounds.top + (tanks[2].y + 14) * scale * bounds.height / canvas.height,
    };
  });
  await page.mouse.move(destination.x, destination.y);
  await expect.poll(() => page.evaluate(() => arenaProbe.weaponEvents
    .filter(event => event.type === 'blast' && event.kind === 'mine')
    .map(event => event.x))).toEqual([mineX]);
});

test('坦克动荡：大图远距两次折返激光与命中状态同帧可见', async ({page, context}) => {
  await observeArena(page, {seed: 148});
  await page.setViewportSize({width: 1366, height: 768});
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await openSupplyArena(page, context);
  await page.locator('#modeLocal').click();
  await page.locator('#startButton').click();
  const upperWall = 230;
  const lowerWall = 398;
  const shellClearance = await page.evaluate(() => TankArenaEngine.SHELL_RADIUS + TankArenaEngine.WALL_WIDTH / 2);
  // Unfold the two reflections between the horizontal wall faces to pick the shot angle.
  const angle = Math.atan2(330 + 2 * (lowerWall - upperWall - 2 * shellClearance) - 315, 485 - 100);
  await supplyScenario(page, 'laser', [[100, 315, angle], [485, 330, 0]], [
    {x1: 0, y1: upperWall, x2: 936, y2: upperWall},
    {x1: 0, y1: lowerWall, x2: 936, y2: lowerWall}
  ]);
  await expect(page.locator('#playerInfo0')).toHaveText('激光 · 就绪');
  const segments = await page.evaluate(() => TankArenaEngine.laserPath(arenaProbe.state, 0));
  expect(segments.map(segment => segment.wallHit)).toEqual([true, true, false]);
  expect(segments.at(-1).hitTank).toBe(1);
  expect(segments.reduce((sum, segment) => sum + segment.distance, 0)).toBeGreaterThan(450);

  await page.evaluate(segment => {
    const {state} = arenaProbe;
    const canvas = document.getElementById('tankBoard');
    const target = state.tanks[1];
    const outCard = document.querySelector('[data-slot="1"]');
    const score = document.getElementById('playerScore0');
    const ctx = canvas.getContext('2d');
    // Sample just outside the impact cloud, on the final reflected leg.
    const ratio = 24 / segment.distance;
    const probeX = segment.x2 + (segment.x1 - segment.x2) * ratio;
    const probeY = segment.y2 + (segment.y1 - segment.y2) * ratio;
    function tint(x, y, channel, threshold) {
      const scale = canvas.width / (state.maze.width + 28);
      const pixels = ctx.getImageData(Math.round((x + 14) * scale) - 2, Math.round((y + 14) * scale) - 2, 5, 5).data;
      for (let i = 0; i < pixels.length; i += 4) {
        const tintValue = pixels[i + channel];
        if (tintValue >= pixels[i + (1 - channel)] + threshold && tintValue >= pixels[i + 2] + threshold) return true;
      }
      return false;
    }
    function recordFrame() {
      if (!target.alive) {
        const out = outCard.classList.contains('is-out');
        (arenaProbe.reflectedFrames ??= []).push({
          out,
          score: score.textContent,
          beamNearHit: tint(probeX, probeY, 0, 24),
          targetPaint: tint(target.x, target.y, 1, 17),
        });
        if (out) return;
      }
      requestAnimationFrame(recordFrame);
    }
    requestAnimationFrame(recordFrame);
  }, segments.at(-1));

  await page.keyboard.press('q');
  await expect(page.locator('#playerScore0')).toHaveText('1');
  await expect.poll(() => page.evaluate(() => arenaProbe.reflectedFrames?.at(-1))).toMatchObject({
    out: true, score: '1', beamNearHit: true,
  });
  expect(await page.evaluate(() => arenaProbe.reflectedFrames[0])).toEqual({
    out: false, score: '0', beamNearHit: false, targetPaint: true,
  });
});

test('坦克动荡：贴墙爆炸烟团按直墙和拐角遮挡', async ({page, context}) => {
  await openSupplyArena(page, context);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  const results = await page.evaluate(() => {
    const wallX = 156;
    const y = 117;
    function darkenedPixels(walls, blocks) {
      const maze = {cols: 4, rows: 4, cell: 78, width: 312, height: 312, walls};
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', {willReadFrequently: true});
      const renderer = TankArenaRenderer.createRenderer(canvas, {style: {setProperty() {}}});
      const state = {maze, tanks: [], mines: [], pickups: [], shells: [], events: [], phase: 'playing'};
      renderer.draw(state, -1);
      const scale = canvas.width / (maze.width + 28);
      const crop = ([x, y, w, h]) => context.getImageData(
        Math.round((x + 14) * scale), Math.round((y + 14) * scale),
        Math.round(w * scale), Math.round(h * scale)).data;
      const baseline = blocks.map(crop);
      state.events = [{type: 'blast', kind: 'bomb', x: wallX - 7, y, owner: 0, traceRays: []}];
      renderer.draw(state, -1, 16);
      renderer.draw(state, -1, 140, false);
      return blocks.map((block, index) => {
        const actual = crop(block);
        let darker = 0;
        for (let i = 0; i < actual.length; i += 4) {
          if (baseline[index][i] - actual[i] >= 12) darker++;
        }
        return darker;
      });
    }
    const back = [wallX + 4, y - 20, 31, 40];
    const front = [wallX - 37, y - 20, 32, 40];
    const flat = darkenedPixels([{x1: wallX, y1: 0, x2: wallX, y2: 312}], [back, front]);
    const corner = darkenedPixels([
      {x1: wallX, y1: 0, x2: wallX, y2: y + 9},
      {x1: 0, y1: y + 9, x2: wallX, y2: y + 9}
    ], [[wallX + 4, y - 20, 24, 25], [wallX - 27, y + 15, 22, 20], [wallX - 32, y - 23, 26, 28]]);
    return {flat, corner};
  });
  expect(results.flat[0]).toBe(0);
  expect(results.flat[1]).toBeGreaterThan(80);
  expect(results.corner.slice(0, 2)).toEqual([0, 0]);
  expect(results.corner[2]).toBeGreaterThan(60);
});

test('坦克动荡：拾取激光、布雷和二次引爆，计分解释击毁及超时', async ({page, context}, info) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await observeArena(page);
  await page.setViewportSize({width: 1366, height: 768});
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await openSupplyArena(page, context);
  await page.locator('#modeLocal').click();
  await page.locator('#startButton').click();
  const player = page.locator('#playerInfo0');
  const reason = page.locator('#roundDescription');
  const next = page.locator('#nextRoundButton');

  await supplyScenario(page, 'laser', [[100, 120, 0], [285, 120, 0]]);
  await expect(player).toHaveText('激光 · 就绪');
  await expect(page.locator('#gameMessage')).toHaveText('玩家 1 拾取了激光。');
  await page.screenshot({path: info.outputPath('tank-laser-ready.png')});
  await page.evaluate(() => {
    function recordFrame() {
      if (arenaProbe.weaponEvents.some(event => event.source === 'laser')) {
        const out = document.querySelector('[data-slot="1"]').classList.contains('is-out');
        (arenaProbe.laserFrames ??= []).push([out, document.getElementById('playerScore0').textContent]);
        if (out) return;
      }
      requestAnimationFrame(recordFrame);
    }
    requestAnimationFrame(recordFrame);
  });
  await page.keyboard.press('q');
  await expect(page.locator('#playerScore0')).toHaveText('1');
  await expect.poll(() => page.evaluate(() => arenaProbe.laserFrames?.at(-1))).toEqual([true, '1']);
  expect(await page.evaluate(() => arenaProbe.laserFrames[0])).toEqual([false, '0']);
  await expect(reason).toHaveText(/玩家 2.*玩家 1.*激光/);
  await next.click();

  await supplyScenario(page, 'mine', [[200, 145, 0], [280, 260, 0]]);
  await expect(player).toHaveText('地雷 ×3');
  await hold(page, 'q', async () => {
    await expect(player).toHaveText('地雷 ×2');
    const before = await steps(page);
    await expect.poll(() => steps(page)).toBeGreaterThan(before + 12);
    await expect(player).toHaveText('地雷 ×2');
  });
  await page.evaluate(() => {
    const {state} = arenaProbe;
    const {x, y} = state.mines[0];
    Object.assign(state.tanks[0], {x: state.maze.width - 39, y: state.maze.height - 39});
    Object.assign(state.tanks[1], {x, y, angle: 0});
  });
  await expect.poll(() => page.evaluate(() => arenaProbe.state.mines[0]?.triggeredBy)).toBe(1);
  await expect(page.locator('#gameMessage')).toHaveText('玩家 2 压住了地雷。最后一辆坦克驶离雷盘后引爆。');
  await page.screenshot({path: info.outputPath('tank-mine-pressure.png')});
  await hold(page, 'ArrowDown', () => expect(page.locator('#playerScore0')).toHaveText('2'));
  await expect(reason).toHaveText(/玩家 2.*玩家 1.*地雷/);
  await next.click();

  await supplyScenario(page, 'bomb', [[95, 105, 0], [330, 155, 0]]);
  await expect(player).toHaveText('碎片炸弹 · 就绪');
  await page.keyboard.press('q');
  await expect(player).toHaveText('碎片炸弹 · 再按引爆');
  await page.screenshot({path: info.outputPath('tank-bomb-remote.png')});
  await expect.poll(() => page.evaluate(() => arenaProbe.state.shells.find(shell => shell.kind === 'bomb')?.x))
    .toBeGreaterThan(245);
  await page.keyboard.press('q');
  await expect(page.locator('#playerScore0')).toHaveText('3');
  await expect(reason).toHaveText(/玩家 2.*玩家 1.*炸弹/);
  await next.click();

  await page.evaluate(() => { arenaProbe.state.timeLeft = 5; });
  await expect(page.locator('#roundTitle')).toHaveText('本回合平局');
  await expect(reason).toHaveText('时间到，仍有 2 辆坦克存活。');
  await expect(page.locator('#playerScore0')).toHaveText('3');
  expect(errors).toEqual([]);
});
