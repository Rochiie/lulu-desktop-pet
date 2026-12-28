'use strict';

// Runs Lulu's real page (real clips, player and drawing code) in hidden
// windows, one per scenario and all at once, and prints what each one saw as
// a JSON line. Started by test/render.test.js. The scenarios run in the page:
// see scenarios.js.

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, ipcMain } = require('electron');

const ROOT = path.join(__dirname, '..', '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'manifest.json'), 'utf8'));
const scenarios = fs.readFileSync(path.join(__dirname, 'scenarios.js'), 'utf8');
const WIDTH = 1400;

app.setPath('userData', process.env.LULU_TEST_DATA);

const pages = new Map(); // webContents id -> { ready, fail }

ipcMain.handle('lulu:init', () => ({
  manifest,
  settings: { xFraction: 0.25 },
  prefs: {
    walkPace: 1, tripChance: 0, lookMultiplier: 1, moodStrength: 1,
    followSeconds: 60, noticeMouse: false, walkIn: false,
    waterBowl: false, bowlX: 0.85, shadow: false,
    dogBed: false, bedX: 0.12, toy: false, toyX: 0.6, snow: 'off',
    energy: 0, volume: 0, // never makes a sound
  },
  habits: { fondness: 0, tricks: {} },
  layout: {
    seq: 1, reason: 'init', width: WIDTH, height: manifest.height, scale: 1, displayId: 1,
    edges: { left: false, right: false },
  },
  tune: true, // gives the scenarios window.__lulu
}));
ipcMain.on('lulu:ready', (event) => pages.get(event.sender.id).ready());
for (const channel of ['lulu:error', 'lulu:fatal']) {
  ipcMain.on(channel, (event, message) => pages.get(event.sender.id).fail(new Error(message)));
}

async function run(name) {
  const win = new BrowserWindow({
    show: false,
    width: WIDTH,
    height: manifest.height,
    webPreferences: {
      preload: path.join(ROOT, 'src', 'preload', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  const page = win.webContents;
  let fail;
  const failed = new Promise((_resolve, reject) => { fail = reject; });
  const ready = new Promise((resolve) => { pages.set(page.id, { ready: resolve, fail }); });
  const work = (async () => {
    await win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));
    await ready;
    page.send('lulu:run-state', true);
    return page.executeJavaScript(`${scenarios}\nrunScenario(${JSON.stringify(name)})`);
  })();
  try {
    return { name, ...(await Promise.race([work, failed])) };
  } catch (err) {
    return { name, error: String((err && err.stack) || err) };
  }
}

app.whenReady().then(async () => {
  const names = process.env.LULU_TEST_SCENARIOS.split(',');
  await Promise.all(names.map(async (name) => {
    process.stdout.write(`RESULT ${JSON.stringify(await run(name))}\n`);
  }));
  app.exit(0);
}).catch((err) => {
  process.stderr.write(`${err.stack}\n`);
  app.exit(1);
});
