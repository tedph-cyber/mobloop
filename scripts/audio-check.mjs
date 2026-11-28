/**
 * Counts AudioBufferSourceNodes that were started but never fired `ended`.
 * A source that is still alive after the UI says "paused" is the bug we are
 * hunting, and this is the only reliable way to see it without ears.
 *
 *   npm run build && npm run preview -- --port 4173 --strictPort
 *   node scripts/audio-check.mjs
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { makeDemoWav } from './demo-audio.mjs';

const fixture = join(tmpdir(), 'mobloop-demo.wav');
makeDemoWav(fixture, 16);

const browser = await chromium.launch({
  args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });

await page.addInitScript(() => {
  window.__audio = { started: 0, ended: 0 };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    window.__audio.started += 1;
    this.addEventListener('ended', () => {
      window.__audio.ended += 1;
    });
    return start.apply(this, args);
  };
});

const read = () =>
  page.evaluate(() => ({
    started: window.__audio.started,
    ended: window.__audio.ended,
    live: window.__audio.started - window.__audio.ended,
  }));

const play = () => page.locator('.play').click();
const tempoUp = () => page.locator('button[aria-label="Increase tempo"]').click();
const sleep = (ms) => page.waitForTimeout(ms);

await page.goto('http://localhost:4173/', { waitUntil: 'networkidle' });
await page.setInputFiles('input[type=file]', fixture);
await sleep(2500);

const results = {};

// A — plain play then pause
await play();
await sleep(700);
await play();
await sleep(600);
results.simple = await read();

// B — change tempo mid-playback (rebuild restarts the voice), then pause
await play();
await sleep(400);
await tempoUp();
await sleep(1300);
await play();
await sleep(700);
results.tempoChange = await read();

// C — pause in the middle of a rebuild
await play();
await sleep(200);
await tempoUp();
await sleep(300);
await play();
await sleep(700);
results.rebuildRace = await read();

// D — rapid toggling
for (let i = 0; i < 8; i++) {
  await play();
  await sleep(80);
}
await sleep(800);
results.rapidToggle = await read();

// E — pause, then a rebuild lands afterwards
await play();
await sleep(300);
await play();
await tempoUp();
await sleep(1400);
results.pauseThenRebuild = await read();

const verdict = Object.fromEntries(
  Object.entries(results).map(([key, value]) => [key, value.live === 0 ? 'clean' : `${value.live} LEAKED`]),
);

console.log(JSON.stringify({ results, verdict }, null, 2));
await browser.close();
