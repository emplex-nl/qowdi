// A look at an app the way its user sees it: opens one page in a browser of its own and says what went wrong there.
import { browserInstalled } from './browser.js';
import { chromium } from 'playwright-core';
import { checking, inside } from './apps.js';
import { proxyFor } from './net.js';

const MAX = 12; const line = (s) => String(s).replace(/\s+/g, ' ').trim().slice(0, 500);
// Gives { trouble, title, text }, or null when there is no browser to look with.
export async function look(app, path = '/', signal) {
  if (!browserInstalled()) return null;
  const url = await inside(app); const { origin, host } = new URL(url); const trouble = new Set(); const add = (s) => { if (trouble.size < MAX) trouble.add(line(String(s).replaceAll(origin, ''))); };
  // Everything but the app itself goes out through the same door as an agent's browser, so a page cannot reach into the home network.
  const way = await proxyFor(host); const browser = await chromium.launch({ headless: true, chromiumSandbox: process.env.QOWDI_BROWSER_SANDBOX !== '0', proxy: { server: way.url }, args: ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] }).catch((e) => { way.close(); throw e; });
  const stop = () => browser.close().catch(() => {}).finally(way.close); signal?.addEventListener('abort', stop, { once: true }); const done = checking(app);
  try {
    const page = await (await browser.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: 'block', acceptDownloads: false })).newPage();
    await page.route(`${origin}/__qowdi.js`, (r) => r.fulfill({ contentType: 'text/javascript', body: '' }));
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    page.on('pageerror', (e) => add(`Error in the page: ${e.stack || e.message || e}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) add(`Console: ${m.text()}`); });
    page.on('requestfailed', (r) => { const why = r.failure()?.errorText || ''; if (!/ERR_ABORTED/.test(why)) add(`Could not load ${r.url().slice(0, 200)} (${why})`); });
    page.on('response', (r) => { if (r.status() >= 400 && !/\/favicon\.ico$/.test(r.url())) add(`${r.request().method()} ${r.url().slice(0, 200)} answered ${r.status()}`); });
    await page.goto(`${url}?to=${encodeURIComponent(path)}`, { waitUntil: 'load', timeout: 20_000 }).catch((e) => { if (signal?.aborted) throw e; add(`The page did not open: ${e.message.split('\n')[0]}`); });
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {}); await page.waitForTimeout(500);
    const seen = await page.evaluate(() => ({ title: document.title, text: (document.body?.innerText || '').trim().slice(0, 1500), empty: !document.body?.innerText.trim() && !document.querySelector('canvas,img,svg,video,input,button,iframe'), overlay: document.querySelector('vite-error-overlay')?.shadowRoot?.textContent?.slice(0, 1200) || '' })).catch(() => ({ title: '', text: '' }));
    if (seen.overlay) add(`Build error: ${seen.overlay.replace(/:host[^]*?\}\s*(?=\S*\[)/, '')}`); if (seen.empty) add('The page is empty.');
    return { trouble: [...trouble], title: seen.title, text: seen.text };
  } finally { done(); signal?.removeEventListener('abort', stop); await stop(); }
}
