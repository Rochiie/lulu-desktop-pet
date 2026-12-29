// Pure behaviour maths with no DOM access, shared by the page and the tests.
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LuluLogic = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  function clamp(value, lo, hi) {
    return Math.max(lo, Math.min(hi, value));
  }

  function randRange(rng, min, max) {
    return min + rng() * (max - min);
  }

  // Inclusive of both ends.
  function randInt(rng, min, max) {
    return Math.min(max, min + Math.floor(rng() * (max - min + 1)));
  }

  function pickWeighted(rng, weights, exclude) {
    const entries = Object.entries(weights).filter(([key, w]) => key !== exclude && w > 0);
    if (entries.length === 0) throw new Error('pickWeighted: nothing to pick from');
    const total = entries.reduce((sum, [, w]) => sum + w, 0);
    let r = rng() * total;
    for (const [key, w] of entries) {
      if (r < w) return key;
      r -= w;
    }
    return entries[entries.length - 1][0];
  }

  // Weighted random action that never repeats the previous non-walk action
  // (unless it is the only one available).
  function pickAction(rng, weights, lastAction) {
    const exclude = lastAction && lastAction !== 'walk' ? lastAction : null;
    const others = Object.entries(weights).some(([key, w]) => key !== exclude && w > 0);
    return pickWeighted(rng, weights, others ? exclude : null);
  }

  // Walking distances come from per-frame root motion (see root-motion.js):
  // dx[i] is how far she moves when frame i is shown.

  // Distance for the frames shown after `prev` up to and including `index`
  // (prev = -1 before the first frame). If the loop wrapped, it runs to the
  // end and on through frame `index` of the next cycle, whose frame 0 moves
  // by wrapFirst.
  function stepDistance(dx, prev, index, wrapped, wrapFirst = dx[0]) {
    let d = 0;
    if (!wrapped) {
      for (let i = prev + 1; i <= index; i += 1) d += dx[i];
      return d;
    }
    for (let i = prev + 1; i < dx.length; i += 1) d += dx[i];
    for (let i = 0; i <= index; i += 1) d += i === 0 ? wrapFirst : dx[i];
    return d;
  }

  // Distance still to go after frame `index`, up to (not including) `end`.
  function remainingDistance(dx, index, end = dx.length) {
    let d = 0;
    for (let i = index + 1; i < end; i += 1) d += dx[i];
    return d;
  }

  // Which of the loop's steps frame `index` is in ends at this frame (-1, before
  // the first frame, counts as the first step).
  function stepEnd(index, step) {
    return (Math.floor(Math.max(0, index) / step) + 1) * step;
  }

  // The same movement with every step of a loop covering the same distance (a
  // filmed left and right step differ by a few percent), so stopping after
  // any number of steps lands exactly where it was planned.
  function evenSteps(dx, step) {
    const mean = (clipDistance(dx) * step) / dx.length;
    return dx.map((d, i) => {
      const end = stepEnd(i, step);
      return (d * mean) / remainingDistance(dx, end - step - 1, end);
    });
  }

  // Movement for turn_walk: none for the first `turnFrames`, then walk_start
  // from frame `from`, covering in all what walk_start covers by itself.
  function turnWalkMotion(start, turnFrames, from) {
    const walk = start.slice(from);
    const k = clipDistance(start) / walk.reduce((a, b) => a + b, 0);
    return [...new Array(turnFrames).fill(0), ...walk.map((d) => d * k)];
  }

  // Whole clip (a repeat cycle when wrapFirst is given).
  function clipDistance(dx, wrapFirst = dx[0]) {
    return wrapFirst + remainingDistance(dx, 0);
  }

  // extents: how far her body reaches behind (back) and in front of (front)
  // her centre point, in window pixels. Returns the range of centre positions
  // that keep her whole body on screen facing either way, so turning around
  // at an edge never swings her longer half off the screen.
  function walkRange(width, extents, margin) {
    const reach = Math.max(extents.back, extents.front) + margin;
    const range = { min: reach, max: width - reach };
    if (range.min > range.max) {
      const mid = width / 2;
      return { min: mid, max: mid };
    }
    return range;
  }

  function beyondAhead(position, dir, range) {
    return dir > 0 ? position > range.max : position < range.min;
  }

  function inRange(position, range) {
    return position >= range.min && position <= range.max;
  }

  // Decide whether the current step of the walk should be the last one.
  //   remaining: distance still to cover in the current step
  //   aheadIsWall: true when there is no screen to walk onto in that direction
  // Never ends a walk where she would stop half off-screen; if the side ahead
  // leads to another screen she keeps going and crosses instead.
  //   target (optional): walking to a spot; end on whichever step stops
  //   her closest to it.
  function shouldEndWalk({ cx, dir, range, aheadIsWall, remaining, loopDist, stopDist, cyclesLeft, wantStop, target = null }) {
    const endIfLast = cx + dir * (remaining + stopDist);
    const endIfNext = endIfLast + dir * loopDist;
    if (aheadIsWall && beyondAhead(endIfNext, dir, range)) return { end: true, hitWall: true };
    if (!inRange(endIfLast, range)) return { end: false, hitWall: false };
    const atTarget = target !== null && Math.abs(target - endIfLast) <= Math.abs(target - endIfNext);
    return { end: cyclesLeft <= 1 || wantStop || atTarget, hitWall: false };
  }

  // The mood for an hour of the day (0-23). Each mood has from/to hours (to is
  // exclusive and may wrap past midnight), weight multipliers per action, and
  // multipliers for how long she holds still and how long she naps.
  const NEUTRAL_MOOD = Object.freeze({ name: 'neutral', weights: {}, hold: 1, nap: 1 });

  function moodAt(hour, moods) {
    for (const m of moods) {
      const inside = m.from <= m.to ? hour >= m.from && hour < m.to : hour >= m.from || hour < m.to;
      if (inside) return m;
    }
    return NEUTRAL_MOOD;
  }

  // Display size for a clip frame or pose (1 = as drawn). Lying-down artwork
  // is shown at cfg.lyingSize; lie_down eases into it and wake_up out of it
  // over the frame ranges in cfg.lyingSizeRamps.
  function displaySize(clip, pose, index, cfg) {
    if (pose === 'sleep' || clip === 'sleep_loop') return cfg.lyingSize;
    const ramp = cfg.lyingSizeRamps[clip];
    if (!ramp) return 1;
    const [a, b] = ramp;
    const t = clamp((index - a) / (b - a), 0, 1);
    const eased = t * t * (3 - 2 * t);
    const from = clip === 'wake_up' ? cfg.lyingSize : 1;
    const to = clip === 'wake_up' ? 1 : cfg.lyingSize;
    return from + (to - from) * eased;
  }

  // Soften a mood: strength 0 = no effect (all multipliers 1), 1 = full.
  function scaleMood(mood, strength) {
    const soften = (m) => 1 + (m - 1) * strength;
    const weights = {};
    for (const [action, m] of Object.entries(mood.weights)) weights[action] = soften(m);
    return { ...mood, weights, hold: soften(mood.hold), nap: soften(mood.nap) };
  }

  // The mood, made livelier or calmer. energy: -1 calm, 0 unchanged, 1 playful.
  function energize(mood, energy, cfg) {
    const more = cfg.energyFactor ** energy;
    const weights = { ...mood.weights };
    const scale = (actions, k) => actions.forEach((a) => {
      weights[a] = (weights[a] === undefined ? 1 : weights[a]) * k;
    });
    scale(cfg.energyActive, more);
    scale(cfg.energyRestful, 1 / more);
    return { ...mood, weights, hold: mood.hold / cfg.energyHoldFactor ** energy };
  }

  function applyMood(weights, mood) {
    const out = {};
    for (const [action, w] of Object.entries(weights)) {
      out[action] = w * (mood.weights[action] === undefined ? 1 : mood.weights[action]);
    }
    return out;
  }

  // Is there room to start a walk in this direction (start, one cycle, stop)?
  function canStartWalk({ cx, dir, range, aheadIsWall, startDist, loopDist, stopDist }) {
    if (!aheadIsWall) return true;
    return inRange(cx + dir * (startDist + loopDist + stopDist), range);
  }

  // Plan a treat so her nose lands exactly on the bone. Walking from `from`,
  // she can only stop at from ± (start + n·loop + stop) for n = 0, 1, 2…
  // Picks the stop whose nose point (stop ± reach) is closest to `bone`,
  // keeping her on screen (range) and the bone inside [edge, width - edge].
  // Returns { stop, boneX } or null if nothing fits.
  function treatPlan({ from, bone, width, range, reach, start, loop, stop, edge }) {
    let best = null;
    const maxCycles = Math.ceil(width / loop) + 2;
    for (const dir of [1, -1]) {
      for (let n = 0; n <= maxCycles; n += 1) {
        const at = from + dir * (start + n * loop + stop);
        const boneX = at + dir * reach;
        if (at < range.min || at > range.max || boneX < edge || boneX > width - edge) continue;
        const miss = Math.abs(boneX - bone);
        if (!best || miss < best.miss) best = { stop: at, boneX, miss };
      }
    }
    return best && { stop: best.stop, boneX: best.boneX };
  }

  // Plan a walk to a fixed spot (her water bowl) so her nose lands exactly in
  // it. She may approach from either side (stopping `reach` short of the bowl)
  // and may stretch or shorten her stride by a factor in [fMin, fMax] for this
  // one walk. Picks the plan whose stride factor is closest to 1.
  // Returns { stop, dir, n, f } or null if no exact plan fits.
  function bowlPlan({ from, bowl, reach, start, loop, stop, range, fMin, fMax }) {
    let best = null;
    for (const side of [1, -1]) {
      const at = bowl - side * reach; // where her centre must end up
      if (at < range.min || at > range.max) continue;
      const dist = (at - from) * side; // she walks in direction `side`
      if (dist <= 0) continue;
      for (let n = 0; n < 200; n += 1) {
        const f = dist / (start + n * loop + stop);
        if (f < fMin) break;
        if (f > fMax) continue;
        if (!best || Math.abs(f - 1) < Math.abs(best.f - 1)) best = { stop: at, dir: side, n, f };
      }
    }
    return best;
  }

  // Whole steps (n) and stride factor (f, within [fMin, fMax]) that carry her
  // closest to `dist` away, when `ahead` is what start and stop still cover.
  // Never further than `max`. Returns null if she cannot stop that soon.
  function stridePlan({ dist, max, ahead, loop, fMin, fMax }) {
    let best = null;
    for (let total = ahead, n = 0; fMin * total <= max; total += loop, n += 1) {
      const f = Math.min(max / total, clamp(dist / total, fMin, fMax));
      const miss = Math.abs(f * total - dist);
      if (!best || miss < best.miss - 0.5 || (miss <= best.miss + 0.5 && Math.abs(f - 1) < Math.abs(best.f - 1))) {
        best = { n, f, miss };
      }
    }
    return best;
  }

  // A route to the bowl: one exact walk if possible, otherwise a first walk to
  // a spot from which an exact walk exists (shortest total distance).
  // Returns an array of legs [{ stop, f }] or null.
  function bowlRoute(args) {
    const direct = bowlPlan(args);
    if (direct) return [{ stop: direct.stop, f: direct.f }];
    const { from, range, start, loop, stop, fMin, fMax } = args;
    let best = null;
    for (const dir of [1, -1]) {
      for (let n = 0; n < 40; n += 1) {
        for (const f of [1, (1 + fMin) / 2, (1 + fMax) / 2, fMin, fMax]) {
          const at = from + dir * f * (start + n * loop + stop);
          if (at < range.min || at > range.max) continue;
          const second = bowlPlan({ ...args, from: at });
          if (!second) continue;
          const total = Math.abs(at - from) + Math.abs(second.stop - at);
          if (!best || total < best.total) best = { total, legs: [{ stop: at, f }, { stop: second.stop, f: second.f }] };
        }
      }
    }
    return best && best.legs;
  }

  // Head towards the side with more room; a tie is a coin toss.
  function chooseDirection(rng, roomLeft, roomRight) {
    if (roomLeft === roomRight) return rng() < 0.5 ? -1 : 1;
    return roomRight > roomLeft ? 1 : -1;
  }

  // Facing right her body spans [cx - back, cx + front]; facing left it spans
  // [cx - front, cx + back]. True once she is completely past the edge ahead.
  function crossed({ cx, dir, width, extents }) {
    return dir > 0 ? cx - extents.back > width : cx + extents.back < 0;
  }

  // Centre position just out of sight on the side she enters a new screen from.
  function entryPosition({ dir, width, extents }) {
    return dir > 0 ? -extents.front - 1 : width + extents.front + 1;
  }

  // Spots petting: the mouse rubbed back and forth. Feed it x positions with
  // timestamps (ms); it returns true once it has seen `reversals` changes of
  // direction, each after at least `minTravelPx` of movement, within
  // `windowMs`, then starts counting afresh.
  function createRubDetector({ minTravelPx, reversals, windowMs }) {
    let dir = 0;
    let travel = 0;
    let lastX = null;
    let marks = [];
    const reset = () => {
      dir = 0;
      travel = 0;
      lastX = null;
      marks = [];
    };
    const move = (x, t) => {
      if (lastX === null) {
        lastX = x;
        return false;
      }
      const dx = x - lastX;
      lastX = x;
      if (dx === 0) return false;
      const d = Math.sign(dx);
      if (d === dir) {
        travel += Math.abs(dx);
        return false;
      }
      if (dir !== 0 && travel >= minTravelPx) marks.push(t);
      dir = d;
      travel = Math.abs(dx);
      marks = marks.filter((m) => t - m <= windowMs);
      if (marks.length >= reversals) {
        reset();
        return true;
      }
      return false;
    };
    return { move, reset };
  }

  return {
    displaySize,
    bowlPlan,
    stridePlan,
    bowlRoute,
    treatPlan,
    moodAt,
    scaleMood,
    applyMood,
    energize,
    createRubDetector,
    clamp,
    randRange,
    randInt,
    pickWeighted,
    pickAction,
    stepDistance,
    remainingDistance,
    stepEnd,
    evenSteps,
    turnWalkMotion,
    clipDistance,
    walkRange,
    shouldEndWalk,
    canStartWalk,
    chooseDirection,
    crossed,
    entryPosition,
  };
});
