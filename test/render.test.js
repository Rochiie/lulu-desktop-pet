'use strict';

// Checks what Lulu's real drawing code puts on screen. The other tests use a
// stand-in for the player, so they cannot see mistakes between the two.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const electron = require('electron');

const SCENARIOS = ['treat', 'click-while-eating', 'clicks', 'squeak', 'unloaded'];
const TIMEOUT_MS = 28000;

let data;
let child;
let results; // promise of Map(name -> result)

test.before(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'lulu-render-test-'));
  const env = { ...process.env, LULU_TEST_DATA: data, LULU_TEST_SCENARIOS: SCENARIOS.join(',') };
  delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(electron, [path.join(__dirname, 'render', 'main.js')], { env, windowsHide: true });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { err += chunk; });
  results = new Promise((resolve, reject) => {
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      const lines = out.split(/\r?\n/).filter((line) => line.startsWith('RESULT '));
      if (lines.length < SCENARIOS.length) {
        reject(new Error(`The hidden windows stopped early (exit ${code}):\n${out}\n${err}`));
        return;
      }
      resolve(new Map(lines.map((line) => JSON.parse(line.slice(7))).map((r) => [r.name, r])));
    });
  });
  results.catch(() => {}); // reported by the tests below
});

test.after(() => {
  if (child && child.exitCode === null) child.kill();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function result(name) {
  const r = (await results).get(name);
  assert.equal(r.error, undefined);
  return r;
}

// The bone sits still, shrinks bit by bit, and is gone before she looks up.
function assertEaten({ bone, boneX }) {
  const boxes = bone.filter((b) => b.box).map((b) => b.box);
  for (const { left, right } of boxes) {
    assert.ok(left > boneX - 40 && right < boneX + 40, `painted from ${left} to ${right}, bone at ${boneX}`);
  }
  const widths = boxes.map((b) => b.right - b.left);
  assert.ok(new Set(widths).size >= 5, `sizes seen while eating: ${[...new Set(widths)].join(', ')}`);
  widths.forEach((w, i) => assert.ok(i === 0 || w <= widths[i - 1] + 1, `grew from ${widths[i - 1]} to ${w}`));
  assert.ok(widths.at(-1) < widths[0] * 0.75, `still ${widths.at(-1)} wide at the end, ${widths[0]} at the start`);
  assert.equal(bone.at(-1).box, null, 'eaten up');
}

test('a treat shrinks under her nose as she eats it', { timeout: TIMEOUT_MS + 1000 }, async () => {
  const r = await result('treat');
  assertEaten(r);
  assert.match(r.clips.join(' '), /walk_stop sniff happy$/);
});

test('clicked while eating, she finishes the treat, then wags once', { timeout: TIMEOUT_MS + 1000 }, async () => {
  const r = await result('click-while-eating');
  assertEaten(r);
  assert.match(r.clips.join(' '), /walk_stop sniff happy$/);
});

test('several quick clicks are one wag, not a wag that keeps restarting', { timeout: TIMEOUT_MS + 1000 }, async () => {
  const r = await result('clicks');
  assert.deepEqual(r.clips, ['happy']);
});

test('the squeak is two chirps, the second softer, then silence', { timeout: TIMEOUT_MS + 1000 }, async () => {
  const r = await result('squeak');
  assert.ok(r.first > 0.15 && r.first < 0.6, `first ${r.first}`);
  assert.ok(r.second > 0.05 && r.second < r.first, `second ${r.second}`);
  assert.equal(r.after, 0);
});

test('clips she is not using are unloaded, and load again in time', { timeout: TIMEOUT_MS + 1000 }, async () => {
  const r = await result('unloaded');
  assert.deepEqual(r.idle, []);
  const walk = ['walk_loop', 'walk_start', 'walk_stop'];
  assert.deepEqual(r.walking.sort(), walk);
  assert.deepEqual(r.stillWalking.sort(), walk, 'the clips a walk still needs stay loaded');
  assert.match(r.clips.join(' '), /^walk_start (walk_loop )?walk_stop look sit$/);
});
