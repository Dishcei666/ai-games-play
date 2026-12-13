'use strict';

const path = require('node:path');
const E = require('../games/tank-arena/engine.js');
const current = require('../games/tank-arena/ai.js');
const args = process.argv.slice(2);
const largeOnly = args.includes('--large');
const baselinePath = args.find(arg => arg !== '--large');
const prior = baselinePath ? require(path.resolve(baselinePath)) : current;
const noShotSeeds = [4, 10, 11, 12, 16, 19, 26, 28];
const holdout = Array.from({ length: 32 }, (_, index) => index + 32);
const FRAME = 1000 / 60;
const IDLE = () => ({});
const SHOTS = new Set(['shot', 'laser', 'bomb-launch']);

function round(seed, players, powerUps) {
  const state = E.createGame({ seed, targetScore: 1, powerUps });
  let time = 0;
  let firstShot;
  let firstHit;
  let pickups = 0;
  let peakBoxes = 0;
  let mineTriggers = 0;
  let hits = 0;
  let selfHits = 0;
  while (state.phase === 'playing' || state.phase === 'settling') {
    E.step(state, players.map(play => play(state, FRAME)), FRAME);
    time += FRAME;
    peakBoxes = Math.max(peakBoxes, state.pickups.length);
    for (const event of state.events) {
      if (SHOTS.has(event.type)) firstShot ??= time;
      if (event.type === 'pickup') pickups++;
      if (event.type === 'mine-trigger') mineTriggers++;
      if (event.type === 'hit') {
        if (event.owner === event.tank) selfHits++;
        else {
          hits++;
          firstHit ??= time;
        }
      }
    }
  }
  return {
    winner: state.roundWinner, timeout: state.roundOutcome.reason === 'timeout',
    firstShot, firstHit, time, hits, selfHits, pickups, peakBoxes, mineTriggers
  };
}

function report(title, seeds, makePlayers, { swap = false, powerUps = false } = {}) {
  const series = seeds.flatMap(seed => {
    const result = [round(seed, makePlayers(0), powerUps)];
    if (swap) {
      const reverse = round(seed, makePlayers(1), powerUps);
      if (reverse.winner !== null) reverse.winner = 1 - reverse.winner;
      result.push(reverse);
    }
    return result;
  });
  const firstShots = series.flatMap(result => result.firstShot === undefined ? [] : [result.firstShot]).sort((a, b) => a - b);
  const firstHits = series.flatMap(result => result.firstHit === undefined ? [] : [result.firstHit]);
  const seconds = (total, count) => count ? Math.round(total / count / 100) / 10 : null;
  return {
    case: title,
    rounds: series.length,
    firstPlayerWins: series.filter(result => result.winner === 0).length,
    secondPlayerWins: series.filter(result => result.winner === 1).length,
    timeouts: series.filter(result => result.timeout).length,
    mutual: series.filter(result => result.winner === null && !result.timeout).length,
    noShots: series.length - firstShots.length,
    firstShotSeconds: seconds(firstShots.reduce((left, right) => left + right, 0), firstShots.length),
    shotP90Seconds: seconds(firstShots[Math.ceil(firstShots.length * .9) - 1], Number(firstShots.length > 0)),
    lastOpeningSeconds: firstShots.length ? seconds(firstShots.at(-1), 1) : null,
    firstRivalHitSeconds: seconds(firstHits.reduce((left, right) => left + right, 0), firstHits.length),
    meanSeconds: seconds(series.reduce((total, result) => total + result.time, 0), series.length),
    hits: series.reduce((total, result) => total + result.hits, 0),
    selfHits: series.reduce((total, result) => total + result.selfHits, 0),
    pickups: series.reduce((total, result) => total + result.pickups, 0),
    threeBoxRounds: series.filter(result => result.peakBoxes === 3).length,
    mineTriggers: series.reduce((total, result) => total + result.mineTriggers, 0)
  };
}

const bots = (left, right = left) => seat => {
  const players = [];
  players[seat] = left.createBot(seat).controls;
  players[1 - seat] = right.createBot(1 - seat).controls;
  return players;
};

const stationary = ai => seat => seat === 0 ? [ai.createBot(0).controls, IDLE] : [IDLE, ai.createBot(1).controls];
const cases = [];
if (largeOnly) {
  const sizes = new Map([['10x8', []], ['12x10', []]]);
  for (let seed = 100; seed < 340; seed++) {
    const {cols, rows} = E.makeMaze(seed);
    sizes.get(cols + 'x' + rows)?.push(seed);
  }

  for (const [size, seeds] of sizes) {
    if (!seeds.length) throw new Error('No seeds for ' + size);
    const paired = { swap: true, powerUps: true };
    if (baselinePath) {
      cases.push(report(size + ' baseline vs stationary', seeds, stationary(prior), paired));
      cases.push(report(size + ' current vs baseline', seeds, bots(current, prior), paired));
    }
    cases.push(report(size + ' current vs stationary', seeds, stationary(current), paired));
    cases.push(report(size + ' current self-play', seeds, bots(current), { powerUps: true }));
  }
} else {
  if (baselinePath) {
    cases.push(report('baseline, stalled seeds', noShotSeeds, bots(prior)));
    cases.push(report('baseline, holdout seeds', holdout, bots(prior)));
    cases.push(report('current vs baseline, paired holdout', holdout, bots(current, prior), { swap: true }));
  }
  cases.push(report('current, stalled seeds', noShotSeeds, bots(current)));
  cases.push(report('current, holdout seeds', holdout, bots(current)));
  cases.push(report('current vs stationary', holdout, stationary(current)));
  cases.push(report('current, holdout with pickups', holdout, bots(current), { powerUps: true }));
}
console.table(cases);
