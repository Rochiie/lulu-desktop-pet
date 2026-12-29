'use strict';

// Runs inside Lulu's page (see main.js). Records what is really painted on
// the layer her treat is drawn on, and which clips really play.

// eslint-disable-next-line no-unused-vars
async function runScenario(name) {
  if (name === 'squeak') {
    // Into a recording, not the speakers.
    const ctx = new OfflineAudioContext(1, 44100 / 2, 44100);
    window.LuluSound.squeak(ctx, 1, 0);
    const wave = (await ctx.startRendering()).getChannelData(0);
    const loudest = (from, to) => wave.slice(from * 44100, to * 44100).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return { first: loudest(0, 0.13), second: loudest(0.17, 0.27), after: loudest(0.28, 0.5) };
  }
  const { behaviour, player } = window.__lulu;
  behaviour.config = { ...behaviour.config, tuneHoldSeconds: [60, 60], pawShare: 0, idleClipChance: 0 };

  const seen = { clips: [], bone: [], boneX: null };
  const until = async (test, what) => {
    const end = performance.now() + 15000;
    while (!test()) {
      if (performance.now() > end) throw new Error(`Timed out waiting for ${what}; clips: ${seen.clips.join(' ')}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };
  const playing = (clip, from) => player.active && player.active.name === clip && player.active.lastIndex >= from;
  const settled = () => !player.active && !player.turning && !behaviour.pending && !behaviour.treat;

  // The painted box on the layer behind her, which holds only the bone here.
  const back = document.getElementById('back');
  const paintedBox = () => {
    const { width, height } = back;
    const { data } = back.getContext('2d').getImageData(0, 0, width, height);
    let [left, right, top, bottom] = [width, -1, height, -1];
    for (let i = 3, p = 0; i < data.length; i += 4, p += 1) {
      if (data[i] < 8) continue;
      const x = p % width;
      const y = (p - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    if (right < 0) return null;
    const d = player.dpr;
    return { left: left / d, right: (right + 1) / d, height: (bottom + 1 - top) / d };
  };

  const play = player.play.bind(player);
  player.play = (clip, options) => {
    seen.clips.push(clip);
    return play(clip, options);
  };
  // Look at the bone each time she is drawn while eating.
  const draw = player.draw.bind(player);
  player.draw = () => {
    draw();
    const a = player.active;
    if (a && a.name === 'sniff') seen.bone.push({ frame: a.lastIndex, box: paintedBox() });
  };

  await until(() => behaviour.onNotify, 'her to stand');
  if (name === 'unloaded') {
    // Nothing loaded: she must still walk over and sit without a hitch.
    const loaded = () => [...player.videos].filter(([, v]) => v.hasAttribute('src')).map(([clip]) => clip);
    for (const clip of player.videos.keys()) player._release(clip);
    seen.idle = loaded();
    behaviour.command('come', { x: 900 });
    await until(() => playing('walk_start', 2), 'her to walk');
    seen.walking = loaded();
    for (const clip of player.videos.keys()) player._release(clip);
    seen.stillWalking = loaded();
    await until(() => seen.clips.includes('look'), 'her to arrive');
    behaviour.command('sit');
    await until(() => playing('sit', 40), 'her to sit');
    return seen;
  }
  if (name === 'turn') {
    // Called from behind: she turns straight into a walk that stops after an
    // odd number of steps. What is shown, frame by frame:
    seen.shown = [];
    player.draw = () => {
      draw();
      const a = player.active;
      if (!a) return;
      const last = seen.shown.at(-1);
      if (last && last.clip === a.name && last.frame === a.lastIndex) return;
      seen.shown.push({ clip: a.name, frame: a.lastIndex, dir: behaviour.dir, cx: behaviour.cx, at: performance.now() });
    };
    seen.from = behaviour.cx;
    seen.to = behaviour.cx + 700;
    behaviour.dir = -1;
    behaviour.command('come', { x: seen.to });
    await until(() => playing('look', 0), 'her to arrive');
    return seen;
  }
  if (name === 'clicks') {
    behaviour.click();
    for (let i = 0; i < 4; i += 1) {
      await until(() => playing('happy', 0), 'her wag');
      await new Promise((resolve) => setTimeout(resolve, 150));
      behaviour.click();
    }
  } else {
    behaviour.dropTreat(1000);
    seen.boneX = behaviour.treat.x;
    if (name === 'click-while-eating') {
      await until(() => playing('sniff', 5), 'her to start eating');
      behaviour.click();
    }
  }
  await until(() => seen.clips.includes('happy') && settled(), 'her to finish');
  return seen;
}
