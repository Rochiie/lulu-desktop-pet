'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/renderer/logic.js');

// Deterministic "random" numbers.
function seq(...values) {
  let i = 0;
  return () => values[i++ % values.length];
}

test('pickAction never repeats the last non-walk action', () => {
  const weights = { walk: 40, look: 15, sniff: 15, sit: 12, stretch: 10, nap: 8 };
  for (let i = 0; i < 2000; i += 1) {
    assert.notEqual(L.pickAction(Math.random, weights, 'sniff'), 'sniff');
  }
});

test('pickAction may repeat walk', () => {
  assert.equal(L.pickAction(() => 0, { walk: 1, look: 1 }, 'walk'), 'walk');
});

test('pickAction roughly follows the weights', () => {
  const weights = { walk: 40, look: 15, sniff: 15, sit: 12, stretch: 10, nap: 8 };
  const counts = {};
  const n = 50000;
  for (let i = 0; i < n; i += 1) {
    const a = L.pickAction(Math.random, weights, null);
    counts[a] = (counts[a] || 0) + 1;
  }
  assert.ok(Math.abs(counts.walk / n - 0.4) < 0.02);
  assert.ok(Math.abs(counts.nap / n - 0.08) < 0.01);
});

test('randInt is inclusive and stays in range', () => {
  assert.equal(L.randInt(() => 0, 2, 6), 2);
  assert.equal(L.randInt(() => 0.999999, 2, 6), 6);
});

test('stepDistance adds up the frames shown, including across a loop wrap', () => {
  const dx = [5, 1, 2, 3];
  assert.equal(L.stepDistance(dx, -1, 0, false), 5); // the first frame
  assert.equal(L.stepDistance(dx, 0, 2, false), 3); // a skipped frame still counts
  assert.equal(L.stepDistance(dx, 2, 1, true, 7), 3 + 7 + 1); // wrap: 3, then new cycle's 0 and 1
  assert.equal(L.remainingDistance(dx, 1), 5);
  assert.equal(L.remainingDistance(dx, -1), 11);
  assert.equal(L.clipDistance(dx), 11);
  assert.equal(L.clipDistance(dx, 7), 13);
});

test('root motion matches the clips frame for frame', () => {
  require('../src/renderer/root-motion.js');
  const RM = globalThis.LuluRootMotion;
  const m = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'assets', 'manifest.json'), 'utf8'));
  assert.equal(RM.start.length, m.clips.walk_start.frames);
  assert.equal(RM.loop.length, m.clips.walk_loop.frames);
  assert.equal(RM.stop.length, m.clips.walk_stop.frames);
  // Her real walking speed: about 322 px per cycle at Large (~297 px/s).
  const perCycle = L.clipDistance(RM.loop);
  assert.ok(perCycle > 300 && perCycle < 340, `cycle ${perCycle}`);
  // Starting and stopping are gentle: no single frame moves further than a stride step.
  assert.ok(Math.max(...RM.start, ...RM.stop, ...RM.loop) <= 15);
  assert.ok(Math.min(...RM.start, ...RM.stop, ...RM.loop) >= 0);
});

const extents = { back: 200, front: 150 };

test('walkRange leaves room to turn around at either edge', () => {
  assert.deepEqual(L.walkRange(1000, extents, 10), { min: 210, max: 790 });
});

test('walkRange on a tiny screen collapses to the middle', () => {
  assert.deepEqual(L.walkRange(100, extents, 0), { min: 50, max: 50 });
});

const base = { range: { min: 200, max: 800 }, loopDist: 100, stopDist: 80, remaining: 100 };

test('evenSteps gives each step of a loop the same length without changing the total', () => {
  const even = L.evenSteps([2, 1, 1, 3, 2, 3], 3);
  assert.deepEqual(even.map((d) => Math.round(d * 1000) / 1000), [3, 1.5, 1.5, 2.25, 1.5, 2.25]);
  assert.deepEqual([-1, 0, 2, 3, 5].map((i) => L.stepEnd(i, 3)), [3, 3, 3, 6, 6]);
  assert.equal(L.remainingDistance(even, 0, 3), 3);
});

test('turnWalkMotion stands still while turning, then covers all of walk_start', () => {
  const dx = L.turnWalkMotion([0, 1, 2, 3], 5, 2);
  assert.deepEqual(dx.slice(0, 5), [0, 0, 0, 0, 0]);
  assert.equal(dx.length, 7);
  assert.ok(Math.abs(dx.reduce((a, b) => a + b, 0) - 6) < 1e-9);
});

test('shouldEndWalk ends early before a wall', () => {
  // After this cycle + one more + stop she would be at 400 + 280 = 680 + 100 > 800? no: 400+100+80+100 = 680, fine.
  const ok = L.shouldEndWalk({ ...base, cx: 400, dir: 1, aheadIsWall: true, cyclesLeft: 5, wantStop: false });
  assert.deepEqual(ok, { end: false, hitWall: false });
  const tight = L.shouldEndWalk({ ...base, cx: 600, dir: 1, aheadIsWall: true, cyclesLeft: 5, wantStop: false });
  assert.deepEqual(tight, { end: true, hitWall: true });
});

test('shouldEndWalk ends when the cycles run out or someone asks', () => {
  assert.equal(L.shouldEndWalk({ ...base, cx: 300, dir: 1, aheadIsWall: true, cyclesLeft: 1, wantStop: false }).end, true);
  assert.equal(L.shouldEndWalk({ ...base, cx: 300, dir: 1, aheadIsWall: true, cyclesLeft: 3, wantStop: true }).end, true);
});

test('shouldEndWalk never stops her half off a screen that leads somewhere', () => {
  // Stop position would be 650 + 180 = 830 > 800: she keeps walking and crosses.
  const r = L.shouldEndWalk({ ...base, cx: 650, dir: 1, aheadIsWall: false, cyclesLeft: 1, wantStop: true });
  assert.deepEqual(r, { end: false, hitWall: false });
});

test('shouldEndWalk keeps going after entering until fully on screen', () => {
  // Entering from the left: still behind the left limit.
  const r = L.shouldEndWalk({ ...base, cx: -100, dir: 1, aheadIsWall: true, cyclesLeft: 1, wantStop: false });
  assert.equal(r.end, false);
});

test('shouldEndWalk works facing left', () => {
  const r = L.shouldEndWalk({ ...base, cx: 400, dir: -1, aheadIsWall: true, cyclesLeft: 5, wantStop: false });
  assert.deepEqual(r, { end: true, hitWall: true });
});

test('canStartWalk needs room for start, one cycle and stop before a wall', () => {
  const args = { range: { min: 200, max: 800 }, startDist: 50, loopDist: 100, stopDist: 80 };
  assert.equal(L.canStartWalk({ ...args, cx: 500, dir: 1, aheadIsWall: true }), true);
  assert.equal(L.canStartWalk({ ...args, cx: 600, dir: 1, aheadIsWall: true }), false);
  assert.equal(L.canStartWalk({ ...args, cx: 600, dir: 1, aheadIsWall: false }), true);
});

test('chooseDirection heads for more room', () => {
  assert.equal(L.chooseDirection(() => 0, 100, 900), 1);
  assert.equal(L.chooseDirection(() => 0, 900, 100), -1);
  assert.equal(L.chooseDirection(seq(0.2), 500, 500), -1);
  assert.equal(L.chooseDirection(seq(0.8), 500, 500), 1);
});

const rubOptions = { minTravelPx: 10, reversals: 3, windowMs: 1500 };

function rubAt(detector, xs, stepMs = 30) {
  return xs.map((x, i) => detector.move(x, i * stepMs));
}

test('rubbing back and forth counts as petting', () => {
  const d = L.createRubDetector(rubOptions);
  const hits = rubAt(d, [100, 120, 140, 120, 100, 120, 140, 120, 100]);
  assert.equal(hits.filter(Boolean).length, 1);
});

test('moving across her in one direction is not petting', () => {
  const d = L.createRubDetector(rubOptions);
  assert.ok(rubAt(d, [100, 120, 140, 160, 180, 200, 220, 240]).every((h) => !h));
});

test('tiny jitters are not petting', () => {
  const d = L.createRubDetector(rubOptions);
  assert.ok(rubAt(d, [100, 103, 100, 103, 100, 103, 100, 103, 100]).every((h) => !h));
});

test('slow back-and-forth outside the time window is not petting', () => {
  const d = L.createRubDetector(rubOptions);
  assert.ok(rubAt(d, [100, 130, 100, 130, 100], 1000).every((h) => !h));
});

test('crossed and entryPosition put her just out of sight', () => {
  assert.equal(L.crossed({ cx: 1199, dir: 1, width: 1000, extents }), false);
  assert.equal(L.crossed({ cx: 1201, dir: 1, width: 1000, extents }), true);
  assert.equal(L.crossed({ cx: -199, dir: -1, width: 1000, extents }), false);
  assert.equal(L.crossed({ cx: -201, dir: -1, width: 1000, extents }), true);
  // Entering the next screen from the left, facing right: nose just off-screen.
  const enterRight = L.entryPosition({ dir: 1, width: 1000, extents });
  assert.ok(enterRight + extents.front < 0);
  const enterLeft = L.entryPosition({ dir: -1, width: 1000, extents });
  assert.ok(enterLeft - extents.front > 1000);
});

const MOODS = require('./moods-fixture.js');

test('moodAt picks the mood for the hour, wrapping past midnight', () => {
  assert.equal(L.moodAt(7, MOODS).name, 'morning');
  assert.equal(L.moodAt(12, MOODS).name, 'day');
  assert.equal(L.moodAt(19, MOODS).name, 'evening');
  assert.equal(L.moodAt(23, MOODS).name, 'night');
  assert.equal(L.moodAt(3, MOODS).name, 'night');
  assert.equal(L.moodAt(5, []).name, 'neutral');
});

test('applyMood multiplies only the listed actions', () => {
  assert.deepEqual(L.applyMood({ walk: 10, nap: 2, look: 5 }, { weights: { nap: 3 } }), { walk: 10, nap: 6, look: 5 });
});

test('shouldEndWalk with a target stops at the closest cycle', () => {
  const args = { range: { min: 0, max: 5000 }, aheadIsWall: true, remaining: 100, loopDist: 100, stopDist: 80, cyclesLeft: Infinity, wantStop: false };
  // From 1000: stopping now lands at 1180, after one more cycle at 1280.
  assert.equal(L.shouldEndWalk({ ...args, cx: 1000, dir: 1, target: 1200 }).end, true);
  assert.equal(L.shouldEndWalk({ ...args, cx: 1000, dir: 1, target: 1260 }).end, false);
  assert.equal(L.shouldEndWalk({ ...args, cx: 1000, dir: -1, target: 820 }).end, true);
});

test('scaleMood softens a mood towards no effect', () => {
  const m = { name: 'night', weights: { nap: 6, walk: 0.4 }, hold: 1.5, nap: 3 };
  assert.deepEqual(L.scaleMood(m, 0), { name: 'night', weights: { nap: 1, walk: 1 }, hold: 1, nap: 1 });
  assert.deepEqual(L.scaleMood(m, 1).weights, { nap: 6, walk: 0.4 });
  assert.equal(L.scaleMood(m, 0.5).weights.nap, 3.5);
});

test('treatPlan lines her eating nose up exactly with the bone', () => {
  const args = { width: 3000, range: { min: 200, max: 2800 }, reach: 223, start: 94, loop: 135, stop: 154, edge: 30 };
  const plan = L.treatPlan({ ...args, from: 500, bone: 1500 });
  // She stops at 500 + 94 + n*135 + 154 and the bone sits 223 px beyond.
  const n = (plan.stop - 500 - 94 - 154) / 135;
  assert.equal(Number.isInteger(Math.round(n * 1e6) / 1e6), true);
  assert.equal(plan.boneX, plan.stop + 223);
  assert.ok(Math.abs(plan.boneX - 1500) <= 135 / 2);
  // A bone right next to her goes to the nearest reachable spot instead.
  const close = L.treatPlan({ ...args, from: 1500, bone: 1520 });
  assert.ok(Math.abs(close.stop - 1500) >= 94 + 154 - 1e-9);
  // Nothing fits on a tiny screen.
  assert.equal(L.treatPlan({ ...args, width: 300, range: { min: 150, max: 150 }, from: 150, bone: 150 }), null);
});

test('pickAction repeats only when nothing else is possible', () => {
  assert.equal(L.pickAction(Math.random, { sit: 1 }, 'sit'), 'sit');
  assert.equal(L.pickAction(() => 0, { sit: 1, look: 1 }, 'sit'), 'look');
});

test('bowlRoute always lands her nose exactly at the bowl, with a modest stride change', () => {
  const args = { reach: 223, start: 155, loop: 322, stop: 219, range: { min: 212, max: 2348 }, fMin: 0.88, fMax: 1.12 };
  for (let from = 212; from <= 2348; from += 37) {
    for (const bowl of [300, 1280, 2200]) {
      const route = L.bowlRoute({ ...args, from, bowl });
      assert.ok(route, `no route from ${from} to ${bowl}`);
      assert.ok(route.length <= 2);
      let at = from;
      for (const leg of route) {
        assert.ok(leg.f >= 0.88 && leg.f <= 1.12);
        // Each leg is a real walk: start + n loops + stop, scaled by f.
        const n = (Math.abs(leg.stop - at) / leg.f - 155 - 219) / 322;
        assert.ok(Math.abs(n - Math.round(n)) < 1e-6 && Math.round(n) >= 0, `leg ${at}->${leg.stop} is not a whole walk`);
        at = leg.stop;
      }
      assert.ok(Math.abs(Math.abs(bowl - at) - 223) < 1e-6, 'nose lands in the bowl');
    }
  }
});

test('lying-down artwork is shown at standing size, eased in and out', () => {
  const cfg = { lyingSize: 1 / 1.15, lyingSizeRamps: { lie_down: [30, 60], wake_up: [70, 94] } };
  assert.equal(L.displaySize('walk_loop', null, 5, cfg), 1);
  assert.equal(L.displaySize(null, 'stand', 0, cfg), 1);
  assert.equal(L.displaySize(null, 'sleep', 0, cfg), cfg.lyingSize);
  assert.equal(L.displaySize('sleep_loop', null, 40, cfg), cfg.lyingSize);
  // lie_down: full size while standing, lying size once down, smooth between.
  assert.equal(L.displaySize('lie_down', null, 0, cfg), 1);
  assert.equal(L.displaySize('lie_down', null, 120, cfg), cfg.lyingSize);
  const mid = L.displaySize('lie_down', null, 45, cfg);
  assert.ok(mid < 1 && mid > cfg.lyingSize);
  // wake_up mirrors it, and its ends match sleep and stand exactly.
  assert.equal(L.displaySize('wake_up', null, 0, cfg), cfg.lyingSize);
  assert.equal(L.displaySize('wake_up', null, 120, cfg), 1);
  // No step bigger than 2% between neighbouring frames.
  for (const clip of ['lie_down', 'wake_up']) {
    for (let i = 1; i < 121; i += 1) {
      assert.ok(Math.abs(L.displaySize(clip, null, i, cfg) - L.displaySize(clip, null, i - 1, cfg)) < 0.02);
    }
  }
});

test('run root motion matches the run clips', () => {
  const m = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'assets', 'manifest.json'), 'utf8'));
  require('../src/renderer/root-motion.js');
  const run = globalThis.LuluRootMotion.run;
  for (const part of ['start', 'loop', 'stop']) {
    assert.equal(run[part].length, m.clips[`run_${part}`].frames, part);
    assert.ok(Math.min(...run[part]) >= 0);
  }
  assert.equal(run.start[0], 0);
  assert.equal(run.stop[run.stop.length - 1], 0);
});
