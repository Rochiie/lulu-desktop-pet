'use strict';

// Finds, for each clip, the frames where Lulu is already back in the pose the
// clip ends in (her outline within a few percent of that pose's picture), and
// writes them to assets/manifest.json as "exitFrames": [[from, to], ...].
// When you click her or give her a command, the player may end a clip early
// on one of these frames, so she answers sooner without a visible jump.
//
// Run it after adding or changing a clip (needs ffmpeg):
//   node tools/exit-frames.js
//
// Clips whose movement must play out in full (walking and running strides,
// being picked up, breathing between actions) get none. Turning round only has
// the last few frames, where she already stands facing the other way.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const MANIFEST = path.join(ROOT, 'assets', 'manifest.json');
const SKIP = new Set([
  'walk_start', 'turn_walk', 'walk_loop', 'run_start', 'run_loop',
  'pickup_lift', 'pickup_held', 'pickup_down', 'stand_idle',
]);
const MAX_DIFF = 0.08; // share of her outline that may differ from the pose
const MIN_RUN = 4; // frames in a row; shorter matches are passing moments

function rgba(args, size) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 2 ** 31 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr}`);
  if (r.stdout.length % size !== 0) throw new Error(`Unexpected frame data size ${r.stdout.length}`);
  return r.stdout;
}

// Share of pixels inside either outline that are inside only one of them.
function outlineDiff(a, aOff, b, size) {
  let differ = 0;
  let inside = 0;
  for (let p = 3; p < size; p += 16) { // every 4th pixel's alpha
    const inA = a[aOff + p] > 40;
    const inB = b[p] > 40;
    if (inA || inB) {
      inside += 1;
      if (inA !== inB) differ += 1;
    }
  }
  return inside ? differ / inside : 0;
}

// The picture flipped left to right about her centre (centerX).
function mirrored(image, width, height, centerX) {
  const out = Buffer.alloc(image.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = Math.round(2 * centerX - x);
      if (from >= 0 && from < width) image.copy(out, (y * width + x) * 4, (y * width + from) * 4, (y * width + from) * 4 + 4);
    }
  }
  return out;
}

function exitRanges(diffs) {
  const ranges = [];
  let start = -1;
  for (let i = 0; i <= diffs.length; i += 1) {
    const close = i < diffs.length && diffs[i] < MAX_DIFF;
    if (close && start < 0) start = i;
    if (!close && start >= 0) {
      if (i - start >= MIN_RUN) ranges.push([start, i - 1]);
      start = -1;
    }
  }
  return ranges;
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
  const size = manifest.width * manifest.height * 4;
  const poses = new Map();
  const pose = (name) => {
    if (!poses.has(name)) {
      const file = manifest.poses[name];
      if (!file) throw new Error(`No picture for pose "${name}"`);
      poses.set(name, rgba(['-i', path.join(ROOT, 'assets', file)], size));
    }
    return poses.get(name);
  };
  for (const [name, clip] of Object.entries(manifest.clips)) {
    delete clip.exitFrames;
    if (SKIP.has(name)) continue;
    const frames = rgba(['-c:v', 'libvpx-vp9', '-i', path.join(ROOT, 'assets', clip.file)], size);
    const count = frames.length / size;
    if (Number.isInteger(clip.frames) && clip.frames !== count) {
      throw new Error(`${name}: manifest says ${clip.frames} frames, the file has ${count}`);
    }
    const target = clip.flipsFacing
      ? mirrored(pose(clip.endPose), manifest.width, manifest.height, manifest.standingCenterX)
      : pose(clip.endPose);
    const diffs = [];
    for (let i = 0; i < count; i += 1) diffs.push(outlineDiff(frames, i * size, target, size));
    const ranges = exitRanges(diffs);
    if (ranges.length) clip.exitFrames = ranges;
    console.log(`${name.padEnd(12)} ${JSON.stringify(ranges)}`);
  }
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log('Updated assets/manifest.json');
}

main();
