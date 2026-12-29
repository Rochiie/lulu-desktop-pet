'use strict';

// Recuts some of Lulu's clips from her own footage. The clips as they came out
// of make-clip are kept in clip-references/originals; this writes the recut
// ones to assets/ (and prints what manifest.json should say about them).
//
//   node tools/recut-clips.js [name...]      (needs ffmpeg on the PATH)
//
// turn        she turns round, then settles into her standing pose with real
//             footage (walk_start played backwards) instead of a cross-fade,
//             which showed two of her at once.
// turn_walk   the same turn going straight on into walk_start.
// pickup_held there and back again, instead of a cross-faded loop.
// run_*       brightness and colour matched to her standing pose.
// roll_over   the tip of her tail fades out at the edge of the picture.
//
// Both turns are stored mirrored: she starts facing LEFT and ends facing
// right like every other clip ("startsFlipped" in the manifest).

const { execFileSync, spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const manifest = require('../assets/manifest.json');
const { width: W, height: H, fps, standingCenterX } = manifest;
const SIZE = W * H * 4;

// The turn is left on this frame, where one front paw is in the air, just as
// it is in the walk_start frame that takes over.
const TURN_LAST = 66;
const WALK_FIRST = 16;
const HELD_LAST = 30; // later frames of the original are the cross-fade
const EDGE_FADE_PX = 26;
const COLOUR_SMOOTH = 5; // frames either side
const MARKS = [0, 0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95, 1];

function decode(file) {
  const codec = file.endsWith('.webm') ? ['-c:v', 'libvpx-vp9'] : []; // keeps the alpha
  const raw = execFileSync('ffmpeg', ['-v', 'error', ...codec, '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 2 ** 31 });
  if (raw.length === 0 || raw.length % SIZE !== 0) throw new Error(`${file}: unexpected frame size`);
  return Array.from({ length: raw.length / SIZE }, (_, i) => raw.subarray(i * SIZE, (i + 1) * SIZE));
}
const asset = (name) => decode(path.join(ROOT, 'assets', `${name}.webm`));
const original = (name) => decode(path.join(ROOT, 'clip-references', 'originals', `${name}.webm`));

function encode(name, frames) {
  const r = spawnSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-framerate', String(fps), '-i', '-',
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '24',
    '-row-mt', '1', '-auto-alt-ref', '0', '-deadline', 'good', '-cpu-used', '1',
    '-metadata:s:v:0', 'alpha_mode=1', path.join(ROOT, 'assets', `${name}.webm`),
  ], { input: Buffer.concat(frames), encoding: 'utf8', maxBuffer: 2 ** 31 });
  if (r.status !== 0) throw new Error(`ffmpeg failed for ${name}: ${r.stderr}`);
  console.log(`${name}: frames ${frames.length}, seconds ${(frames.length / fps).toFixed(3)}`);
}

// Mirrored the way the player draws her facing left (about standingCenterX).
function mirror(frame) {
  const out = Buffer.alloc(SIZE);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const from = 2 * standingCenterX - 1 - x;
      if (from >= 0 && from < W) frame.copy(out, (y * W + x) * 4, (y * W + from) * 4, (y * W + from) * 4 + 4);
    }
  }
  return out;
}

// Per colour channel, the values at MARKS (shares of her solid pixels).
function quantiles(frame) {
  return [0, 1, 2].map((c) => {
    const hist = new Float64Array(256);
    let n = 0;
    for (let i = 0; i < SIZE; i += 4) {
      if (frame[i + 3] < 200) continue;
      hist[frame[i + c]] += 1;
      n += 1;
    }
    const out = [];
    let sum = 0;
    let v = 0;
    for (const m of MARKS) {
      while (v < 255 && sum + hist[v] < m * n) { sum += hist[v]; v += 1; }
      out.push(v);
    }
    return out;
  });
}

// Colour curves that give each frame the spread of colours she has standing,
// smoothed over time so nothing flickers. strength(i): 0 none .. 1 full.
function matchColours(frames, target, { cyclic = false, strength = () => 1 } = {}) {
  const q = frames.map(quantiles);
  const n = frames.length;
  return frames.map((frame, i) => {
    const near = [];
    for (let k = -COLOUR_SMOOTH; k <= COLOUR_SMOOTH; k += 1) {
      const j = i + k;
      if (cyclic) near.push(q[((j % n) + n) % n]);
      else if (j >= 0 && j < n) near.push(q[j]);
    }
    const s = strength(i);
    const luts = [0, 1, 2].map((c) => {
      const from = MARKS.map((_, m) => near.reduce((a, b) => a + b[c][m], 0) / near.length);
      const to = target[c];
      const lut = new Uint8Array(256);
      for (let v = 0; v < 256; v += 1) {
        let m = 0;
        while (m < MARKS.length - 2 && v > from[m + 1]) m += 1;
        const span = Math.max(1, from[m + 1] - from[m]);
        const t = Math.min(1, Math.max(0, (v - from[m]) / span));
        const mapped = to[m] + (to[m + 1] - to[m]) * t;
        lut[v] = Math.round(Math.min(255, Math.max(0, v + (mapped - v) * s)));
      }
      return lut;
    });
    const out = Buffer.from(frame);
    for (let p = 0; p < SIZE; p += 4) for (let c = 0; c < 3; c += 1) out[p + c] = luts[c][frame[p + c]];
    return out;
  });
}

function fadeEdges(frame) {
  const out = Buffer.from(frame);
  for (let y = 0; y < H; y += 1) {
    for (const [edge, step] of [[0, 1], [W - 1, -1]]) {
      if (frame[(y * W + edge) * 4 + 3] < 20) continue; // nothing cut off in this row
      for (let k = 0; k < EDGE_FADE_PX; k += 1) {
        const p = (y * W + edge + step * k) * 4 + 3;
        const t = (k + 0.5) / EDGE_FADE_PX;
        out[p] = Math.round(frame[p] * t * t * (3 - 2 * t));
      }
    }
  }
  return out;
}

const turned = () => original('turn').slice(0, TURN_LAST + 1).map(mirror);
const standing = () => quantiles(decode(path.join(ROOT, 'assets', manifest.poses.stand))[0]);

const RECIPES = {
  turn: () => [...turned(), ...asset('walk_start').slice(0, WALK_FIRST + 1).reverse()],
  turn_walk: () => [...turned(), ...asset('walk_start').slice(WALK_FIRST)],
  pickup_held: () => {
    const there = original('pickup_held').slice(0, HELD_LAST + 1);
    return [...there, ...there.slice(1, -1).reverse()];
  },
  run_start: () => matchColours(original('run_start'), standing()),
  run_loop: () => matchColours(original('run_loop'), standing(), { cyclic: true }),
  run_stop: () => matchColours(original('run_stop'), standing()),
  roll_over: () => original('roll_over').map(fadeEdges),
};

const names = process.argv.slice(2);
for (const name of names.length > 0 ? names : Object.keys(RECIPES)) {
  if (!RECIPES[name]) throw new Error(`Unknown clip ${name}; known: ${Object.keys(RECIPES).join(', ')}`);
  encode(name, RECIPES[name]());
}
