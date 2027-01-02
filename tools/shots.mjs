// Takes the pictures of the README from the demo in web/dist, so they never show anything real. First: npm run build.
// Usage: node tools/shots.mjs [chrome]
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const AT = 'https://qowdi-demo.emplex.nl'; const DIST = 'web/dist'; const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/json' };
const DESK = { width: 1280, height: 800 }; const PHONE = { width: 390, height: 800 };
const SHOTS = [['chat', '/chat/bike-to-work', DESK], ['code', '/code/pourover', DESK, (p) => p.getByText('Your app').click()], ['phone', '/chat/robin-now', PHONE]];
const browser = await chromium.launch({ executablePath: process.argv[2] });
await Promise.all(SHOTS.map(async ([name, path, viewport, act]) => {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: 'light', locale: 'en-GB', isMobile: viewport === PHONE, hasTouch: viewport === PHONE, serviceWorkers: 'block' });
  await c.addInitScript(() => { localStorage.theme = 'light'; });
  // The address of the demo, with the files of this build
  await c.route(`${AT}/**`, (r) => { let f = join(DIST, new URL(r.request().url()).pathname.replace(/^\/api\/(?:files|studio\/thumb)\/(.+)/, '/demo/files/$1.jpg')); if (!existsSync(f) || statSync(f).isDirectory()) f = join(DIST, 'demo.html'); return r.fulfill({ body: readFileSync(f), contentType: TYPES[extname(f)] || 'application/octet-stream' }); });
  const p = await c.newPage(); await p.goto(AT + path); await p.addStyleTag({ content: '.update { display: none !important; }' }); await p.waitForTimeout(1800); await act?.(p); await p.waitForTimeout(1500);
  await p.screenshot({ path: `docs/images/${name}.png` }); await c.close();
}));
await browser.close();
