// Takes the pictures of the landing page and the README from the demo, so they never show anything real.
// Usage: node tools/shots.mjs <address of the demo> <chrome>
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [base = 'https://qowdi-demo.emplex.nl', executablePath] = process.argv.slice(2);
const DESK = { width: 1280, height: 800 }; const PHONE = { width: 390, height: 800 };
const say = async (p) => { await p.locator('.composer textarea').first().fill('Name three birds that stay all winter.'); await p.keyboard.press('Enter'); await p.waitForTimeout(2600); };
const SHOTS = [
  ['agent', '/chat/robin-now', DESK], ['code', '/code/pourover', DESK], ['pictures', '/pictures', { width: 1280, height: 640 }], ['api', '/platform/playground', DESK, say], ['chat', '/chat/bike-to-work', DESK],
  ['phone-watching', '/watching', PHONE], ['phone-ask', '/chat/robin-now', PHONE], ['phone-call', '/chat/new/robin', PHONE, async (p) => { await p.getByLabel('Start a voice call').click(); await p.waitForTimeout(4200); }], ['phone-code', '/code/pourover', PHONE], ['phone-chat', '/chat/bike-to-work', PHONE], ['phone-pictures', '/pictures', PHONE],
];
const browser = await chromium.launch({ executablePath, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const take = async ([name, path, viewport, act], colorScheme) => {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme, locale: 'en-GB', isMobile: viewport === PHONE, hasTouch: viewport === PHONE }); await c.addInitScript((t) => { localStorage.theme = t; }, colorScheme);
  const p = await c.newPage(); await p.goto(base + path); await p.addStyleTag({ content: '.update { display: none !important; }' }); await p.waitForTimeout(1800); await act?.(p);
  const s = await c.newCDPSession(p); const { data } = await s.send('Page.captureScreenshot', { format: 'webp', quality: 86 });
  writeFileSync(`web/public/site/${name}-${colorScheme}.webp`, Buffer.from(data, 'base64')); await c.close();
};
for (const theme of ['light', 'dark']) await Promise.all(SHOTS.map((s) => take(s, theme)));
await browser.close();
