import { mkdirSync, writeFileSync } from 'node:fs';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const cssUrl =
  'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400..700&family=Space+Grotesk:wght@400..700&display=swap';

const css = await (await fetch(cssUrl, { headers: { 'User-Agent': UA } })).text();
mkdirSync('public/fonts', { recursive: true });

const picked = new Map();
for (const block of css.split('@font-face').slice(1)) {
  const family = /font-family:\s*'([^']+)'/.exec(block)?.[1];
  const src = /url\((https:[^)]+\.woff2)\)/.exec(block)?.[1];
  const range = /unicode-range:\s*([^;]+);/.exec(block)?.[1] ?? '';
  if (!family || !src) continue;
  if (!range.includes('U+0000')) continue; // latin subset only
  if (picked.has(family)) continue;
  picked.set(family, src);
}

for (const [family, src] of picked) {
  const slug = family.toLowerCase().replace(/\s+/g, '-');
  const bytes = Buffer.from(await (await fetch(src)).arrayBuffer());
  writeFileSync(`public/fonts/${slug}.woff2`, bytes);
  console.log(`${family} -> public/fonts/${slug}.woff2 (${bytes.length} bytes)`);
}

if (picked.size === 0) {
  console.log('no latin faces found; css head follows');
  console.log(css.slice(0, 400));
}
