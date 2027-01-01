import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { all, get, id, insert, now, parse, run } from './db.js';

const derive = promisify(scrypt);
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const sha = (text) => createHash('sha256').update(text).digest('hex');
export const token = () => randomBytes(32).toString('base64url');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}:${(await derive(password, salt, 64, COST)).toString('base64')}`;
}
async function matches(password, stored) {
  const [salt, hash] = stored.split(':').map((s) => Buffer.from(s, 'base64'));
  return timingSafeEqual(await derive(password, salt, 64, COST), hash);
}
const dummy = hashPassword(token());

const clean = (email) => String(email || '').trim().toLowerCase().slice(0, 200);
export const hasUser = () => !!get('SELECT 1 FROM users LIMIT 1');
export const checkPassword = (p) => { if (typeof p !== 'string' || p.length < 8 || p.length > 200) throw Object.assign(new Error('Use a password of at least 8 characters.'), { status: 400 }); };
export async function createUser(email, password, name = '') {
  email = clean(email);
  if (!/^\S+@\S+$/.test(email)) throw Object.assign(new Error('Enter an email address.'), { status: 400 });
  checkPassword(password);
  const pw = await hashPassword(password);
  if (hasUser()) throw Object.assign(new Error('This server already has an owner.'), { status: 409 });
  const user = { id: id(), email, name: String(name || email.split('@')[0]).slice(0, 80), pw, created: now() };
  insert('users', user);
  return user;
}

// Failed sign-ins: 5 tries per address and 20 in total per 15 minutes.
// The computer itself (address 'home') is not part of the total, so nobody on the Wi-Fi can lock the owner out.
// An address you signed in from before is not part of it either, so strangers on the internet cannot lock you out.
const fails = new Map(); const known = new Set();
const WINDOW = 15 * 60_000;
const recent = (key) => (fails.get(key) || []).filter((t) => t > now() - WINDOW);
export async function signIn(email, password, address) {
  email = clean(email);
  const keys = address === 'home' || known.has(address) ? [address] : [address, '*'];
  if (recent(address).length >= 5 || (keys[1] && recent('*').length >= 20)) throw Object.assign(new Error('Too many tries. Wait 15 minutes.'), { status: 429 });
  const user = all('SELECT * FROM users').find((u) => u.email === email || parse(u.aliases, []).includes(email));
  // Count the try before the slow check, so parallel guesses cannot slip past the limit.
  const stamp = now();
  for (const key of keys) fails.set(key, [...recent(key), stamp]);
  const ok = await matches(String(password || '').slice(0, 200), user?.pw || await dummy);
  if (!user || !ok) throw Object.assign(new Error('That email and password do not match.'), { status: 401 });
  fails.delete(address); known.add(address); if (known.size > 200) known.delete(known.values().next().value);
  fails.set('*', recent('*').filter((t) => t !== stamp));
  return user;
}

const LIFE = 60 * 24 * 3600_000;
export function openSession(userId, label) {
  const t = token();
  run('DELETE FROM sessions WHERE seen<?', now() - LIFE);
  insert('sessions', { hash: sha(t), user_id: userId, label: String(label || 'Browser').slice(0, 80), created: now(), seen: now() });
  return t;
}
export function sessionUser(t) {
  if (!t) return null;
  const row = get('SELECT u.id,u.email,u.name,s.hash,s.seen FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=?', sha(t));
  if (!row || row.seen < now() - LIFE) return null;
  if (row.seen < now() - 60_000) run('UPDATE sessions SET seen=? WHERE hash=?', now(), row.hash);
  return row;
}

export function createKey(userId, name) {
  const key = `qw-${token()}`;
  const row = { id: id(), user_id: userId, name: String(name || 'Untitled key').slice(0, 80), prefix: `${key.slice(0, 7)}…${key.slice(-4)}`, hash: sha(key), created: now() };
  insert('api_keys', row);
  return { id: row.id, name: row.name, prefix: row.prefix, created: row.created, key };
}
export function keyUser(key) {
  if (!/^(qw|hb)-/.test(key || '')) return null;
  const row = get('SELECT k.id AS key_id,u.id,u.name FROM api_keys k JOIN users u ON u.id=k.user_id WHERE k.hash=? AND k.revoked IS NULL', sha(key));
  if (row) run('UPDATE api_keys SET used=? WHERE id=?', now(), row.key_id);
  return row || null;
}
