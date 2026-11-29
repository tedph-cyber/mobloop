/**
 * Visual + smoke check for the UI.
 *
 *   npm run build
 *   npm run preview -- --port 4173 --strictPort   (in another shell)
 *   node scripts/shot.mjs
 *
 * Writes screenshots to $SHOT_DIR (default: <tmp>/mobloop-shots) and prints
 * layout metrics, console errors, and whether playback actually started.
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const SHOTS = process.env.SHOT_DIR ?? join(tmpdir(), 'mobloop-shots');
const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const fixture = join(tmpdir(), 'mobloop-demo.wav');
mkdirSync(SHOTS, { recursive: true });

/* 16 s, 120 BPM stereo demo: kick, snare, hats and a moving pad. */
function makeWav(path) {
  const sr = 44100;
  const frames = sr * 16;
  const beat = 0.5;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);

  for (let i = 0; i < frames; i++) {
    const t = i / sr;
    const inBeat = t % beat;
    let v = 0;

    if (inBeat < 0.12) {
      const env = Math.exp(-inBeat * 38);
      v += Math.sin(2 * Math.PI * (58 - inBeat * 90) * inBeat) * env * 0.8;
    }
    const beatIndex = Math.floor(t / beat) % 4;
    if ((beatIndex === 1 || beatIndex === 3) && inBeat < 0.1) {
      const env = Math.exp(-inBeat * 55);
      v += (Math.random() * 2 - 1) * env * 0.35;
      v += Math.sin(2 * Math.PI * 190 * inBeat) * env * 0.25;
    }
    if (inBeat > 0.24 && inBeat < 0.3) {
      const env = Math.exp(-(inBeat - 0.24) * 90);
      v += (Math.random() * 2 - 1) * env * 0.14;
    }
    const bar = Math.floor(t / (beat * 4));
    const root = [110, 130.81, 98, 146.83][bar % 4];
    const swell = 0.06 * (0.55 + 0.45 * Math.sin(2 * Math.PI * t * 0.25));
    v += Math.sin(2 * Math.PI * root * t) * swell;
    v += Math.sin(2 * Math.PI * root * 1.5 * t) * swell * 0.7;
    v += Math.sin(2 * Math.PI * root * 2 * t) * swell * 0.45;

    v = Math.tanh(v * 1.1);
    left[i] = v * 0.85;
    right[i] = v * 0.85 * (0.9 + 0.1 * Math.sin(2 * Math.PI * t * 0.5));
  }

  const data = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) {
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(left[i] * 32767))), i * 4);
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(right[i] * 32767))), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(sr, 24);
  header.writeUInt32LE(sr * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([header, data]));
}

makeWav(fixture);

const browser = await chromium.launch({
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});

const consoleErrors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => consoleErrors.push(String(err)));

await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.screenshot({ path: join(SHOTS, '01-empty.png') });

await page.setInputFiles('input[type=file]', fixture);
await page.waitForTimeout(3000);
await page.screenshot({ path: join(SHOTS, '02-main.png') });

const loaded = {
  readout: (await page.locator('.readout strong').textContent())?.trim(),
  status: (await page.locator('.readout span').textContent())?.trim(),
};

// headless Chromium never fires beforeinstallprompt, so fake the event to
// exercise the banner and its dismiss state
await page.evaluate(() => {
  window.dispatchEvent(new Event('beforeinstallprompt'));
});
await page.waitForTimeout(300);
const installVisible = await page.locator('.install').isVisible().catch(() => false);
await page.screenshot({ path: join(SHOTS, '02b-install.png') });
await page.locator('.install-close').click();
await page.waitForTimeout(200);
const installAfterDismiss = await page.locator('.install').count();

// real playback: ring must advance and the state must flip
const ringBefore = await page
  .locator('.play-ring .progress')
  .evaluate((el) => getComputedStyle(el).strokeDashoffset);
await page.getByRole('button', { name: 'Play' }).click();
await page.waitForTimeout(1600);
const ringAfter = await page
  .locator('.play-ring .progress')
  .evaluate((el) => getComputedStyle(el).strokeDashoffset);
const statusPlaying = (await page.locator('.readout span').textContent())?.trim();
await page.screenshot({ path: join(SHOTS, '03-playing.png') });

// tempo change while playing
await page.getByRole('button', { name: 'Increase tempo' }).click();
await page.waitForTimeout(900);
const readoutAfterTempo = (await page.locator('.readout strong').textContent())?.trim();

await page.getByRole('button', { name: 'Tempo', exact: true }).click();
await page.waitForTimeout(450);
await page.screenshot({ path: join(SHOTS, '04-tempo.png') });

await page.getByRole('button', { name: 'Setup', exact: true }).click();
await page.waitForTimeout(450);
await page.screenshot({ path: join(SHOTS, '05-setup.png') });

await page.getByRole('button', { name: 'Export' }).click();
await page.waitForTimeout(500);
await page.locator('.length-input').fill('00:10');
await page.keyboard.press('Enter');
await page.waitForTimeout(250);
await page.screenshot({ path: join(SHOTS, '06-export.png') });

const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.getByRole('button', { name: /Download WAV/ }).click(),
]);
const exported = {
  filename: download.suggestedFilename(),
  bytes: statSync(await download.path()).size,
  seconds: 10,
};
// the AudioContext runs at the device rate (often 48 kHz), so derive it back
const exportedFrames = (exported.bytes - 44) / 4;
exported.impliedRate = exportedFrames / exported.seconds;
exported.exactDuration = Number.isInteger(exportedFrames);
await page.waitForTimeout(250);

// library: save, survive a reload, load back
await page.locator('.file-lib').click();
await page.waitForTimeout(400);
await page.locator('.lib-name-input').fill('practice-loop');
await page.getByRole('button', { name: 'Save current' }).click();
await page.waitForTimeout(800);
const savedRows = await page.locator('.lib-item').count();
await page.screenshot({ path: join(SHOTS, '07-library.png') });

await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(2600);
await page.locator('.file-lib').click();
await page.waitForTimeout(400);
const rowsAfterReload = await page.locator('.lib-item').count();
await page.locator('.lib-title').first().click();
await page.waitForTimeout(2600);
const loadedName = (await page.locator('.file-open').textContent())?.trim();

const library = { savedRows, rowsAfterReload, loadedName };

const metrics = await page.evaluate(() => ({
  scrollWidth: document.documentElement.scrollWidth,
  clientWidth: document.documentElement.clientWidth,
  scrollHeight: document.documentElement.scrollHeight,
  viewport: window.innerHeight,
}));

console.log(
  JSON.stringify(
    {
      metrics,
      loaded,
      playback: {
        statusPlaying,
        ringMoved: ringBefore !== ringAfter,
        ringBefore,
        ringAfter,
        readoutAfterTempo,
      },
      exported,
      library,
      install: { installVisible, installAfterDismiss },
      consoleErrors,
      shots: SHOTS,
      base: BASE,
    },
    null,
    2,
  ),
);

await browser.close();
