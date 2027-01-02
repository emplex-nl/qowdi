// Your own picture: what is taken, who may see and change it, and that the old file goes away
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { home } from './home.js';

const q = await home(); after(() => q.stop()); const sam = `${q.cookie().name}=${q.cookie().value}`;
// Qowdi makes one account. A second person is put in the database by hand, to see that nobody reaches into the row of another.
const db = new DatabaseSync(join(q.dir, readdirSync(q.dir).find((f) => f.endsWith('.db')))); db.prepare("INSERT INTO users (id,email,name,pw,created) VALUES ('eve','eve@example.com','Eve','x',1)").run(); db.prepare("INSERT INTO sessions (hash,user_id,label,created,seen) VALUES (?,'eve','Browser',?,?)").run(createHash('sha256').update('token-of-eve').digest('hex'), Date.now(), Date.now()); const eve = `${q.cookie().name}=token-of-eve`;
const ask = (method, path, { cookie = sam, body, headers } = {}) => fetch(`${q.base}/api/${path}`, { method, body, headers: { 'X-Qowdi': '1', ...(cookie && { Cookie: cookie }), ...headers } });
const mine = async (cookie) => (await (await ask('GET', 'me', { cookie })).json()).user.avatar; const files = () => existsSync(join(q.dir, 'avatars')) ? readdirSync(join(q.dir, 'avatars')) : [];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('a picture is kept, shown to who is signed in, replaced and removed', async () => {
  assert.equal(await mine(sam), ''); const a = await (await ask('POST', 'avatar', { body: PNG })).json(); assert.match(a.avatar, /^\/api\/avatar\/[\w-]+$/); assert.equal(await mine(sam), a.avatar);
  const r = await ask('GET', a.avatar.slice(5)); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.match(r.headers.get('cache-control'), /private/); assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG); assert.equal(statSync(join(q.dir, 'avatars', files()[0])).mode & 0o777, 0o600);
  const b = await (await ask('POST', 'avatar', { body: PNG })).json(); assert.notEqual(b.avatar, a.avatar); assert.equal(files().length, 1); assert.equal((await ask('GET', a.avatar.slice(5))).status, 404);
  await ask('DELETE', 'avatar'); assert.equal(await mine(sam), ''); assert.deepEqual(files(), []); assert.equal((await ask('GET', b.avatar.slice(5))).status, 404);
});
test('only a real jpeg, png or webp is taken', async () => {
  for (const body of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'GIF89a', '<!doctype html>', '']) { const r = await ask('POST', 'avatar', { body, headers: { 'Content-Type': 'image/png' } }); assert.equal(r.status, 400, body); }
  assert.equal(await mine(sam), ''); assert.deepEqual(files(), []);
});
test('nobody else can change it: not another user, not without signing in, not with an API key', async () => {
  const { avatar } = await (await ask('POST', 'avatar', { body: PNG })).json(); await ask('POST', 'avatar', { cookie: eve, body: PNG }); await ask('DELETE', 'avatar', { cookie: eve }); assert.equal(await mine(sam), avatar); assert.equal(await mine(eve), ''); assert.equal(files().length, 1);
  const { key } = await q.api('POST', 'keys', { name: 'Test' }); const headers = { Authorization: `Bearer ${key}` };
  for (const [method, path] of [['POST', 'avatar'], ['DELETE', 'avatar'], ['GET', avatar.slice(5)]]) { const body = method === 'POST' ? PNG : undefined; assert.equal((await ask(method, path, { cookie: '', body })).status, 401); assert.equal((await ask(method, path, { cookie: '', body, headers })).status, 401); }
  const r = await fetch(`${q.base}/api/avatar`, { method: 'DELETE', headers: { Cookie: sam } }); assert.notEqual(r.status, 200, 'another website cannot do it'); assert.equal(await mine(sam), avatar);
});
// Last, because the server hangs up on a body that is too big.
test('a picture that is too big is refused, and the one you had stays', async () => { const had = await mine(sam); assert.equal((await ask('POST', 'avatar', { body: Buffer.concat([PNG, Buffer.alloc(2_100_000)]) }).catch(() => ({ status: 413 }))).status, 413); assert.deepEqual(files(), [had.split('/').pop()]); });
