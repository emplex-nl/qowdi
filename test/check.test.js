// An app with mistakes in it, looked at the way an agent does. Needs the browser that Qowdi installs, so it is skipped without one.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
const from = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.qowdi', 'browsers'); const skip = !existsSync(from);
const home = mkdtempSync(join(tmpdir(), 'qowdi-check-')); process.env.QOWDI_HOME = home; delete process.env.PLAYWRIGHT_BROWSERS_PATH; if (!skip) symlinkSync(from, join(home, 'browsers'));
after(() => { rmSync(home, { recursive: true, force: true }); setTimeout(() => process.exit(), 50).unref(); });

test('a look at an app finds what is wrong in it, and stays inside it', { skip }, async () => {
  const { insert } = await import('../server/db.js'); const apps = await import('../server/apps.js'); const { look } = await import('../server/check.js');
  insert('users', { id: 'u', name: 'Sam', email: 's@example.com', pw: 'x', created: 1 }); insert('agents', { id: 'a', user_id: 'u', name: 'A', created: 1 }); insert('threads', { id: 't', user_id: 'u', agent_id: 'a', kind: 'code', created: 1, updated: 1 });
  let met = 0; const near = createServer((_, res) => { met++; res.end('private'); }); await new Promise((ok) => near.listen(0, '127.0.0.1', ok));
  const files = { '/index.html': '<!doctype html><title>Good</title><h1>Hello</h1>', '/bad.html': `<!doctype html><title>Bad</title><h1>Half done</h1><script src="gone.js"></script><script>console.error('first', { n: 1 }); fetch('http://127.0.0.1:${near.address().port}/').catch(() => {}); missing();</script>`, '/empty.html': '<!doctype html><title>Nothing</title><body></body>' };
  const on = { peek: async () => [{ dir: '.', has: ['index.html'] }], bytes: async ({ path, from, to }) => files[path] === undefined ? null : { size: files[path].length, data: Buffer.from(files[path]).subarray(from, to) } };
  const app = await apps.start({ id: 't', user_id: 'u' }, on);
  const good = await look(app); assert.deepEqual(good.trouble, []); assert.equal(good.title, 'Good'); assert.match(good.text, /Hello/);
  const bad = (await look(app, '/bad.html')); const all = bad.trouble.join('\n'); assert.match(all, /missing is not defined/); assert.match(all, /Console: first/); assert.match(all, /gone\.js answered 404/); assert.match(bad.text, /Half done/); assert.ok(!all.includes(app.key));
  assert.equal(met, 0, 'the page reached another address in the home'); assert.match(all, /127\.0\.0\.1/);
  assert.match((await look(app, '/empty.html')).trouble.join(), /empty/); assert.match((await look(app, '/none')).trouble.join(), /404/); assert.deepEqual(app.faults, []);
  apps.stop('t'); near.close();
});
