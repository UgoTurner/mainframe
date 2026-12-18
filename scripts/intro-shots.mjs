// Screenshots of the intro at given moments: node scripts/intro-shots.mjs <outDir> <seconds…>
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const [out, ...moments] = process.argv.slice(2);
// The software renderer needs a while to build the 3D scene and draw its first frames.
const SETTLE_MS = { story: 1500, film: Number(process.env.FILM_SETTLE_MS) || 25000 };
const STORY_END = 26;

await mkdir(out, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 0, strictPort: false } });
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}`;
const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,800'] });
try {
  for (const at of moments) {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on('pageerror', (e) => console.log(`error at ${at}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') console.log(`console at ${at}: ${m.text()}`); });
    await page.evaluateOnNewDocument(() => localStorage.setItem('mainframe.settings', JSON.stringify({ quality: 'high', volume: 0, tips: false })));
    await page.goto(`${base}/?intro=${at}`);
    await new Promise((resolve) => setTimeout(resolve, Number(at) < STORY_END ? SETTLE_MS.story : SETTLE_MS.film));
    await page.screenshot({ path: `${out}/intro-${String(at).padStart(4, '0')}.png` });
    console.log(`ok   ${at}`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
