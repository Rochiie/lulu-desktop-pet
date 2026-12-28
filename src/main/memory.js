'use strict';

// What Lulu remembers about you: how often you pet her, give her treats, play
// ball and ask for each trick, and when you were last here. Only numbers and
// times, in one file on this PC (memory.json); nothing is ever sent anywhere.
//
// Totals are kept for good (Settings shows them). What shapes her behaviour is
// a score that halves every two weeks, so she follows your current habits.

const fs = require('node:fs');
const { writeJson } = require('./json-file');

const KINDS = Object.freeze(['pet', 'treat', 'play', 'trick']);
const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;
const FOND_AT = 10; // this many recent cuddles, treats and games make her half as fond as can be
const FEW_TRICKS = 5; // a favourite needs about this many requests to count fully
const SAVE_DELAY_MS = 500;
const SEEN_SAVE_MS = 5 * 60 * 1000; // "last here" is written at most this often

const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
const score = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
const time = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

function sanitize(raw, trickNames) {
  const from = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const part = (key) => (from[key] && typeof from[key] === 'object' ? from[key] : {});
  const totals = {};
  for (const kind of KINDS) totals[kind] = count(part('totals')[kind]);
  const tricks = {};
  for (const name of trickNames) {
    const s = score(part('tricks')[name]);
    if (s > 0) tricks[name] = s;
  }
  return { totals, tricks, fondness: score(from.fondness), scoredAt: time(from.scoredAt), lastSeen: time(from.lastSeen) };
}

class Memory {
  // trickNames: the tricks that exist; anything else in the file is ignored.
  constructor({ file, log, trickNames, now = Date.now }) {
    this.file = file;
    this.log = log;
    this.trickNames = trickNames;
    this.now = now;
    this.data = sanitize(null, trickNames);
    this.timer = null;
    this.seenSavedAt = 0;
  }

  load() {
    try {
      this.data = sanitize(JSON.parse(fs.readFileSync(this.file, 'utf8')), this.trickNames);
    } catch (err) {
      if (err.code !== 'ENOENT') this.log.warn('Could not read what Lulu remembers; starting afresh', err);
    }
  }

  // Fade the scores for the time since they were last touched.
  fade() {
    const { data } = this;
    const now = this.now();
    const k = data.scoredAt ? 0.5 ** (Math.max(0, now - data.scoredAt) / HALF_LIFE_MS) : 1;
    data.fondness *= k;
    for (const name of Object.keys(data.tricks)) data.tricks[name] *= k;
    data.scoredAt = now;
  }

  // kind: 'pet' | 'treat' | 'play' | 'trick' (with the trick's name).
  record(kind, name) {
    if (!KINDS.includes(kind)) throw new TypeError(`Lulu cannot remember a ${kind}`);
    if (kind === 'trick' && !this.trickNames.includes(name)) throw new TypeError(`Unknown trick ${name}`);
    this.fade();
    this.data.totals[kind] += 1;
    if (kind === 'trick') this.data.tricks[name] = (this.data.tricks[name] || 0) + 1;
    else this.data.fondness += 1;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  // You are here now. Returns how long you were away, in ms (0 the first time).
  seen() {
    const now = this.now();
    const away = this.data.lastSeen ? Math.max(0, now - this.data.lastSeen) : 0;
    this.data.lastSeen = now;
    if (now - this.seenSavedAt >= SEEN_SAVE_MS) {
      this.seenSavedAt = now;
      this.flush();
    }
    return away;
  }

  // For her behaviour: fondness 0-1, and each trick's share of your requests.
  habits() {
    this.fade();
    const { fondness, tricks } = this.data;
    const total = Object.values(tricks).reduce((sum, s) => sum + s, 0);
    const shares = {};
    for (const [name, s] of Object.entries(tricks)) shares[name] = s / Math.max(total, FEW_TRICKS);
    return { fondness: 1 - 0.5 ** (fondness / FOND_AT), tricks: shares };
  }

  // For Settings: all-time totals and the current favourite trick (or null).
  summary() {
    const [favourite] = Object.entries(this.data.tricks).sort((a, b) => b[1] - a[1]);
    return { ...this.data.totals, favourite: favourite ? favourite[0] : null };
  }

  forget() {
    this.data = { ...sanitize(null, this.trickNames), lastSeen: this.data.lastSeen };
    this.flush();
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      writeJson(this.file, this.data);
    } catch (err) {
      this.log.error('Could not save what Lulu remembers', err);
    }
  }
}

module.exports = { Memory };
