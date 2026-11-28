/**
 * Rasterises public/logo.svg into the PWA icons.
 *
 *   node scripts/make-logo-icons.mjs
 *
 * "any" icons keep the logo's own rounded card; the maskable one drops the card
 * and centres the glyph on a full-bleed background so Android can crop it to any
 * shape without clipping the brackets.
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const full = readFileSync('public/logo.svg', 'utf8');
const glyph = full
  .replace(/<rect width="160"[^>]*\/>/, '')
  .replace(/<rect x="0.75"[^>]*\/>/, '');

const browser = await chromium.launch();
const page = await browser.newPage();

async function shoot(size, svg, scale, path) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>
       html,body{margin:0;height:100%;background:#0b141c}
       .c{width:100%;height:100%;display:grid;place-items:center}
       .g{width:${Math.round(size * scale)}px;height:${Math.round(size * scale)}px}
     </style>
     <div class="c"><div class="g">${svg.replace(
       '<svg ',
       '<svg style="width:100%;height:100%;display:block" ',
     )}</div></div>`,
  );
  await page.screenshot({ path });
  console.log(`${path} ${size}x${size}`);
}

await shoot(192, full, 1, 'public/icon-192.png');
await shoot(512, full, 1, 'public/icon-512.png');
await shoot(512, glyph, 0.62, 'public/icon-maskable-512.png');

await browser.close();
