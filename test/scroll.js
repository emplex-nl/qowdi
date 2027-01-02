// Does a conversation stay at its end, and does your own hand win? Looks at the built app in a real browser, on a desktop and on a phone.
// Usage: npm run build && node test/scroll.js [folder of a build]
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { ROOT, chrome, home } from './home.js';

const web = resolve(process.argv[2] || join(ROOT, 'web', 'dist')); const only = process.argv[3]; const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const results = [];
const long = (n, word = 'garden') => `REPLY<<${Array.from({ length: n }, (_, i) => `Part ${i + 1}. The ${word} is quiet in the morning, and the light moves slowly over the table while the kettle warms up again.`).join('\n\n')}>>`;
// The demo has coding sessions without needing a coding agent. It is a page on its own, so any small web server will do.
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.html': 'text/html' };
const demo = createServer((q, r) => { const p = join(web, decodeURIComponent(new URL(q.url, 'http://x').pathname)); const f = extname(p) && existsSync(p) ? p : join(web, 'demo.html'); r.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)); });
await new Promise((ok) => demo.listen(0, '127.0.0.1', ok)); const DEMO = `http://127.0.0.1:${demo.address().port}`;
const s = await home({ web }); const browser = await chromium.launch({ executablePath: chrome() });

const box = '.log'; const gap = (p) => p.evaluate((b) => { const l = document.querySelector(b); return l ? Math.round(l.scrollHeight - l.clientHeight - l.scrollTop) : -1; }, box); const top = (p) => p.evaluate((b) => document.querySelector(b).scrollTop, box);
const still = async (p) => { let was; for (let i = 0; i < 60; i++) { const n = await p.evaluate((b) => { const l = document.querySelector(b); return l && `${l.scrollTop} ${l.scrollHeight}`; }, box); if (n && n === was) break; was = n; await wait(150); } };
const atEnd = async (p, what, ms = 500) => { await p.waitForSelector(box); await wait(ms); await still(p); const g = await gap(p); if (g < 0 || g > 2) throw new Error(`${what}: ${g}px above the end`); };
const quiet = async (p) => { await p.waitForFunction(() => !document.querySelector('[aria-label="Stop"]'), null, { timeout: 15000 }); };
const write = async (p, text) => { await p.locator('.composer textarea').first().fill(text); await p.getByRole('button', { name: 'Send', exact: true }).click(); };
// Scrolls with a wheel, or with a finger on a phone
async function hand(p, dy) {
  const b = await p.locator(box).boundingBox(); const x = b.x + b.width / 2; const y = b.y + b.height / 2;
  if (!p.touch) { await p.mouse.move(x, y); await p.mouse.wheel(0, dy); return wait(60); }
  for (let left = dy; Math.abs(left) > 1;) { const d = Math.sign(left) * Math.min(Math.abs(left), 200); await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); for (let i = 1; i <= 8; i++) { await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - d * i / 8 }] }); await wait(16); } await p.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); left -= d; }
  return wait(60);
}

// Chats to open: an agent with a past, a long plain one, and one with pictures that come late
const robin = await s.api('POST', 'agents', { name: 'Robin', role: 'Helps in the garden' }); const old = [];
for (let c = 0; c < 4; c++) { const t = await s.api('POST', 'threads', { agentId: robin.id }); old.push(t.id); for (let i = 0; i < 3; i++) await s.say(t.id, `Question ${i + 1} ${long(c === 3 ? 4 : 9)}`); }
const plain = []; for (let c = 0; c < 2; c++) { const t = await s.api('POST', 'threads', {}); plain.push(t.id); for (let i = 0; i < 5; i++) await s.say(t.id, `Question ${i + 1} ${long(10 - 5 * c, 'kitchen')}`); }
const late = (await s.api('POST', 'threads', {})).id; for (let i = 0; i < 4; i++) await s.say(late, `Look ${i} REPLY<<Here it is.\n\n![Lake](/late-${i}.svg)\n\n\`\`\`js\nconst a = ${i};\nconst b = a + 1;\nconsole.log(a, b);\n\`\`\`\n\nThat was it.>>`);

const SIZES = { desktop: { viewport: { width: 1280, height: 800 } }, phone: { viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const CASES = {
  'opening a long chat': async (p) => { await p.goto(`${s.base}/chat/${plain[0]}`); await atEnd(p, 'opened'); },
  'opening a chat with an agent with a past': async (p) => { await p.goto(`${s.base}/chat/${old[3]}`); await atEnd(p, 'opened', 900); },
  'a new chat with an agent with a past': async (p) => { await p.goto(`${s.base}/chat/${old[3]}`); await atEnd(p, 'opened', 900); await p.getByLabel('New chat').last().click(); await atEnd(p, 'new chat', 900); await p.goto(`${s.base}/chat/new/${robin.id}`); await atEnd(p, 'new chat after loading', 900); },
  'a new chat after reading back': async (p) => { await p.goto(`${s.base}/chat/${old[3]}`); await atEnd(p, 'opened', 900); await hand(p, -900); await p.getByLabel('New chat').last().click(); await atEnd(p, 'new chat', 900); },
  'the first message in a new chat with an agent': async (p) => { await p.goto(`${s.base}/chat/new/${robin.id}`); await p.waitForSelector(box); await wait(900); await write(p, `First ${long(8)}`); await wait(300); await quiet(p); await atEnd(p, 'after the answer', 900); await s.api('DELETE', `threads/${p.url().split('/').at(-1)}`); },
  'the first message in a new plain chat': async (p) => { await p.goto(`${s.base}/`); await write(p, `First ${long(14)}`); await wait(300); await quiet(p); await atEnd(p, 'after the answer'); },
  'sending from far up': async (p) => { await p.goto(`${s.base}/chat/${plain[0]}`); await atEnd(p, 'opened'); await hand(p, -2400); if (await gap(p) < 1200) throw new Error('could not scroll up'); await write(p, `Again ${long(3)}`); await wait(300); await quiet(p); await atEnd(p, 'after sending'); },
  'sending from far up with an agent': async (p) => { await p.goto(`${s.base}/chat/${old[3]}`); await atEnd(p, 'opened', 900); for (let i = 0; i < 3; i++) await hand(p, -1500); await write(p, `Again ${long(2)}`); await wait(300); await quiet(p); await atEnd(p, 'after sending', 900); },
  'a long answer that is being written': async (p) => { await p.goto(`${s.base}/chat/${plain[1]}`); await atEnd(p, 'opened'); await write(p, 'SLOW'); await wait(600); let worst = 0; for (let i = 0; i < 20; i++) { worst = Math.max(worst, await gap(p)); await wait(120); } if (worst > 90) throw new Error(`fell ${worst}px behind`); await quiet(p); await atEnd(p, 'after the answer'); },
  'reading back while it writes': async (p) => { await p.goto(`${s.base}/chat/${plain[1]}`); await atEnd(p, 'opened'); await write(p, 'SLOW'); await wait(900); await hand(p, -400); await wait(250); const a = await top(p); await wait(1500); const b = await top(p); if (Math.abs(a - b) > 2) throw new Error(`moved ${b - a}px by itself`); if (await gap(p) < 150) throw new Error('was pulled back to the end'); await quiet(p); await wait(500); const c = await top(p); if (Math.abs(a - c) > 2) throw new Error(`moved ${c - a}px when the answer was ready`); },
  'a small nudge up while it writes': async (p) => { await p.goto(`${s.base}/chat/${plain[1]}`); await atEnd(p, 'opened'); await write(p, 'SLOW'); await wait(900); for (let i = 0; i < 4; i++) { await hand(p, -40); await wait(60); } await wait(300); const a = await top(p); await wait(1200); const b = await top(p); if (Math.abs(a - b) > 2) throw new Error(`moved ${b - a}px by itself`); await quiet(p); },
  'back to the end by hand, then following again': async (p) => { await p.goto(`${s.base}/chat/${plain[1]}`); await atEnd(p, 'opened'); await hand(p, -500); await hand(p, 900); await write(p, `More ${long(5)}`); await wait(300); await quiet(p); await atEnd(p, 'after'); },
  'pictures and code that come late': async (p) => { await p.goto(`${s.base}/chat/${late}`); await atEnd(p, 'before the pictures', 100); await wait(3000); await atEnd(p, 'after the pictures'); },
  'reading back while pictures come late': async (p) => { await p.goto(`${s.base}/chat/${late}`); await p.waitForSelector(box); await wait(500); await hand(p, -150); await wait(900); const where = () => p.evaluate((b) => { const l = document.querySelector(b); const t = l.getBoundingClientRect().top; const e = window.mark ||= [...l.querySelectorAll('.said, .md p, li')].find((x) => x.getBoundingClientRect().top >= t + 4); return e.getBoundingClientRect().top; }, box); const a = await where(); await wait(2800); const b = await where(); if (Math.abs(a - b) > 3) throw new Error(`what you were reading moved ${Math.round(b - a)}px`); },
  'going from one chat to another': async (p) => { await p.goto(`${s.base}/chat/${plain[0]}`); await atEnd(p, 'opened'); await hand(p, -900); for (const to of [`/chat/${plain[1]}`, `/chat/${old[3]}`, `/chat/${plain[0]}`, `/chat/${old[3]}`, `/chat/${late}`]) { await p.evaluate((u) => { const a = Object.assign(document.createElement('a'), { href: u }); document.body.append(a); a.click(); a.remove(); }, to); await atEnd(p, to, 900); } },
  'a message field that grows': async (p) => { await p.goto(`${s.base}/chat/${plain[0]}`); await atEnd(p, 'opened'); const t = p.locator('.composer textarea').first(); await t.fill('one\ntwo\nthree\nfour\nfive\nsix'); await atEnd(p, 'six lines'); await t.fill(''); await atEnd(p, 'empty again'); },
  'a keyboard that comes and goes': async (p, size) => { await p.goto(`${s.base}/chat/${plain[0]}`); await atEnd(p, 'opened'); const v = size.viewport; await p.setViewportSize({ ...v, height: v.height - 300 }); await atEnd(p, 'keyboard'); await p.setViewportSize(v); await atEnd(p, 'no keyboard'); await write(p, 'SLOW'); await wait(500); await p.setViewportSize({ ...v, height: v.height - 300 }); await wait(600); await p.setViewportSize(v); await quiet(p); await atEnd(p, 'after the answer'); },
  'a side panel that opens': async (p, size, name) => { if (name === 'phone') return; await p.goto(`${s.base}/chat/${old[3]}`); await atEnd(p, 'opened', 900); const b = p.getByRole('button', { name: 'Browser', exact: true }); await b.click(); await atEnd(p, 'open'); await b.click(); await atEnd(p, 'closed'); },
  'a coding session': async (p) => { await p.goto(`${DEMO}/code/pourover`); await atEnd(p, 'opened', 900); await hand(p, -700); await write(p, 'Make the button bigger.'); await wait(600); await quiet(p); await atEnd(p, 'after the answer', 900); },
  'the first message in a new coding session': async (p) => { await p.goto(`${DEMO}/code`); await wait(600); await write(p, 'Make the button bigger.'); await wait(900); await quiet(p); await atEnd(p, 'after the answer', 900); },
};
for (const [name, size] of Object.entries(SIZES)) for (const [what, run] of Object.entries(CASES)) {
  if (only && !what.includes(only)) continue;
  const c = await browser.newContext({ ...size, serviceWorkers: 'block' }); await c.addCookies([s.cookie()]); const p = await c.newPage(); p.touch = !!size.hasTouch; p.cdp = await c.newCDPSession(p); await p.route('**/late-*.svg', async (r) => { await wait(2400); await r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="420"><rect width="600" height="420" fill="#888"/></svg>' }); });
  let wrong = ''; try { await run(p, size, name); } catch (e) { wrong = e.message.split('\n')[0]; if (process.env.SHOTS) await p.screenshot({ path: join(process.env.SHOTS, `${name}-${what.replaceAll(' ', '-')}.png`) }); } results.push(wrong); console.log(`${wrong ? 'FAIL' : 'ok  '} ${name}: ${what}${wrong ? ` (${wrong})` : ''}`); await c.close();
}
await browser.close(); demo.close(); demo.closeAllConnections(); await s.stop();
const bad = results.filter(Boolean).length; console.log(bad ? `${bad} of ${results.length} went wrong` : `All ${results.length} are right`); process.exit(bad ? 1 : 0);
