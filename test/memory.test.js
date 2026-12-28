'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Memory } = require('../src/main/memory');

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lulu-memory-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const clock = { now: 1e12 };
  const warnings = [];
  const make = () => {
    const m = new Memory({
      file: path.join(dir, 'memory.json'),
      log: { warn: (msg) => warnings.push(msg), error: (msg, err) => assert.fail(`${msg}: ${err}`) },
      trickNames: ['paw', 'beg', 'zoomies'],
      now: () => clock.now,
    });
    m.load();
    t.after(() => clearTimeout(m.timer));
    return m;
  };
  return { make, clock, warnings, file: path.join(dir, 'memory.json') };
}

test('memory survives a restart; habits fade with a two-week half-life, totals do not', (t) => {
  const { make, clock } = setup(t);
  const m = make();
  for (let i = 0; i < 8; i += 1) m.record('trick', 'paw');
  m.record('trick', 'beg');
  for (let i = 0; i < 10; i += 1) m.record('pet');
  m.flush();
  const again = make();
  assert.deepEqual(again.summary(), { pet: 10, treat: 0, play: 0, trick: 9, favourite: 'paw' });
  assert.ok(Math.abs(again.habits().fondness - 0.5) < 1e-9);
  clock.now += 14 * DAY;
  assert.ok(Math.abs(again.habits().fondness - (1 - 0.5 ** 0.5)) < 1e-9);
  assert.equal(again.summary().pet, 10);
  // New habits overtake old ones.
  clock.now += 60 * DAY;
  again.record('trick', 'beg');
  assert.equal(again.summary().favourite, 'beg');
});

test('one request is not yet a favourite', (t) => {
  const m = setup(t).make();
  m.record('trick', 'paw');
  assert.equal(m.habits().tricks.paw, 0.2);
});

test('time away counts from when you were last here, even across a restart', (t) => {
  const { make, clock } = setup(t);
  const m = make();
  assert.equal(m.seen(), 0, 'the very first time is not a return');
  clock.now += 2000;
  assert.equal(m.seen(), 2000);
  m.flush();
  clock.now += 9 * HOUR;
  assert.equal(make().seen(), 9 * HOUR);
  clock.now -= 20 * HOUR; // the clock was set back
  assert.equal(m.seen(), 0);
});

test('damaged files, unknown tricks and bad requests are refused', (t) => {
  const { make, warnings, file } = setup(t);
  fs.writeFileSync(file, '{oops');
  assert.deepEqual(make().summary(), { pet: 0, treat: 0, play: 0, trick: 0, favourite: null });
  assert.equal(warnings.length, 1);
  fs.writeFileSync(file, JSON.stringify({ totals: { pet: -4, treat: 'x' }, tricks: { hack: 9, paw: 2 }, fondness: 1e999 }));
  const m = make();
  assert.deepEqual(m.summary(), { pet: 0, treat: 0, play: 0, trick: 0, favourite: 'paw' });
  assert.equal(m.habits().fondness, 0);
  assert.throws(() => m.record('bite'), /cannot remember/);
  assert.throws(() => m.record('trick', 'hack'), /Unknown trick/);
});

test('forgetting clears everything but when you were last here', (t) => {
  const { make, clock } = setup(t);
  const m = make();
  m.seen();
  m.record('treat');
  m.forget();
  clock.now += HOUR;
  const again = make();
  assert.deepEqual(again.summary(), { pet: 0, treat: 0, play: 0, trick: 0, favourite: null });
  assert.equal(again.seen(), HOUR);
});
