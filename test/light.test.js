// Needs the internet and a Mac, so it only runs when asked: QOWDI_ONLINE=1 node --test test/light.test.js
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const skip = !process.env.QOWDI_ONLINE || process.platform !== 'darwin';
test('agents read in the light browser, and Chromium takes over where it must', { skip, timeout: 90_000 }, async () => {
  process.env.QOWDI_HOME = mkdtempSync(join(tmpdir(), 'qowdi-light-')); symlinkSync(join(homedir(), '.qowdi', 'browsers'), join(process.env.QOWDI_HOME, 'browsers'));
  const { need } = await import('../server/fetch.js'); await need('lightpanda'); const { act, closeAll, closeBrowser, frame } = await import('../server/browser.js'); const { openLight } = await import('../server/light.js');
  const a = { id: 'a', user_id: 'u' }; const b = { id: 'b', user_id: 'u' }; const all = () => execFileSync('ps', ['-axo', 'ppid=,rss=,command='], { encoding: 'utf8' }).split('\n'); const chrome = () => all().some((l) => l.includes(join(process.env.QOWDI_HOME, 'profiles')));
  try {
    const t = Date.now(); const first = await act.open(a, { url: 'https://example.com/' }); assert.match(first, /Example Domain/); assert.match(first, /\[1\] link/); assert.ok(!chrome()); console.log('first page', Date.now() - t, 'ms');
    assert.match(await act.click(a, { ref: 1 }), /iana\.org/); assert.match(await act.back(a), /Example Domain/); assert.ok(!chrome());
    // Typing and sending
    const news = await act.open(b, { url: 'https://en.wikipedia.org/wiki/Coffee' }); const field = /\[(\d+)\] input search/.exec(news)[1]; assert.match(await act.type(b, { ref: field, text: 'Pierogi', submit: true }), /Address: https:\/\/en\.wikipedia\.org\/\S*[Pp]ierogi/);
    assert.match(await act.scroll(b, {}), /Pierogi/); assert.ok(!chrome()); console.log(all().filter((l) => l.includes('lightpanda')).map((l) => `light ${Math.round(l.trim().split(/\s+/)[1] / 1024)} MB`).join());
    // The fence: no files, and nothing on this computer or the home network
    const { page, close } = await openLight(); await page.goto('https://example.com/');
    for (const u of ['http://127.0.0.1:4747/', 'http://localhost:4747/', `http://${[192, 168, 1, 1].join('.')}/`]) await assert.rejects(page.goto(u, { timeout: 5000 }).then((r) => { if (r && r.status() < 400) return; throw new Error('refused'); }));
    await assert.rejects(page.goto('file:///etc/hosts', { timeout: 5000 })); await close();
    // A page to sign in goes to Chromium, and so does the agent's next visit there
    assert.match(await act.open(a, { url: 'https://github.com/login' }), /password/i); assert.ok(chrome()); await closeBrowser('a'); await act.open(a, { url: 'https://github.com/about' }); assert.ok(chrome());
    await closeBrowser('a'); await act.open(a, { url: 'https://example.com/' }); await new Promise((r) => setTimeout(r, 500)); assert.ok(!chrome());
    // Watching shows the same page
    const f = await frame(a); assert.equal(f.url, 'https://example.com/'); assert.ok(f.bytes.length > 2000); assert.ok(chrome());
    // A page that shows nothing in the light browser is tried in Chromium
    await closeBrowser('a'); await new Promise((r) => setTimeout(r, 500)); assert.ok(!chrome()); await act.open(b, { url: 'https://www.coolblue.nl/' }); assert.ok(chrome());
  } finally { await closeAll(); }
  await new Promise((r) => setTimeout(r, 500)); assert.ok(!all().some((l) => l.includes(process.env.QOWDI_HOME)));
});
