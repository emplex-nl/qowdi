// The vault of an agent: logins, cards and secrets it may use but never sees.
// The model knows a name and an id. The real value goes from here straight into a field of the right site, or into a request to it, and is wiped from whatever comes back.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt } from 'node:crypto';
import { all, get, id, insert, now, run, update } from './db.js';
import { emit } from './bus.js';
import { saveSecret, secret } from './config.js';
import { fail } from './fail.js';

const MOST = 200;
const FIELDS = { login: ['username', 'password', 'code'], card: ['holder', 'number', 'expiry', 'month', 'year', 'cvc'], secret: ['value'] };
const line = (v, max = 200) => String(v ?? '').trim().slice(0, max);

// Sealed with a key that lives outside the database, so a copy of the database alone opens nothing.
function key() { let k = secret('VAULT_KEY'); if (!k) { k = randomBytes(32).toString('base64'); saveSecret('VAULT_KEY', k); } return Buffer.from(k, 'base64'); }
export function seal(value, about) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key(), iv); c.setAAD(Buffer.from(about)); return Buffer.concat([iv, c.update(JSON.stringify(value), 'utf8'), c.final(), c.getAuthTag()]).toString('base64'); }
export function unseal(text, about) { const b = Buffer.from(text, 'base64'); const d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAAD(Buffer.from(about)); d.setAuthTag(b.subarray(-16)); return JSON.parse(Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString()); }
const open = (row) => unseal(row.sealed, `${row.id} ${row.agent_id}`);

// "https://www.shop.com/login" is the same place as "shop.com". Names that many owners share, such as co.uk, are no place at all.
export function siteOf(raw) {
  const t = line(raw, 500).toLowerCase(); if (!t) return ''; let host;
  try { host = new URL(/^[a-z]+:\/\//.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, '').replace(/\.$/, ''); } catch { fail(400, 'That is not a web address.'); }
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(host)) fail(400, 'That is not a web address.');
  return host;
}
export const fits = (host, site) => !!site && (host === site || host.endsWith(`.${site}`));

const luhn = (n) => [...n].reverse().reduce((s, d, i) => { let x = Number(d); if (i % 2) { x *= 2; if (x > 9) x -= 9; } return s + x; }, 0) % 10 === 0;
function clean(kind, b, old = {}) {
  const has = (k) => b[k] !== undefined && String(b[k]).trim() !== '';
  if (kind === 'login') {
    const v = { username: b.username === undefined ? old.username || '' : line(b.username, 320), password: has('password') ? String(b.password).slice(0, 1000) : old.password || '', otp: has('otp') ? otpKey(b.otp) : old.otp || '' };
    if (!v.password && !v.username) fail(400, 'Fill in a username or a password.'); return v;
  }
  if (kind === 'card') {
    const number = has('number') ? String(b.number).replace(/[\s-]/g, '') : old.number || ''; if (!/^\d{12,19}$/.test(number) || !luhn(number)) fail(400, 'That card number is not right.');
    const e = has('expiry') ? /^(\d{1,2})\s*[/-]?\s*(?:20)?(\d{2})$/.exec(String(b.expiry).trim()) : [0, old.month, old.year?.slice(2)]; const month = Number(e?.[1]);
    if (!(month >= 1 && month <= 12)) fail(400, 'Write the expiry date as MM/YY.');
    const cvc = has('cvc') ? String(b.cvc).trim() : old.cvc || ''; if (cvc && !/^\d{3,4}$/.test(cvc)) fail(400, 'The security code has 3 or 4 digits.');
    return { number, cvc, holder: has('holder') ? line(b.holder, 100) : old.holder || '', month: String(month).padStart(2, '0'), year: `20${e[2]}` };
  }
  const value = has('value') ? String(b.value).trim().slice(0, 8000) : old.value || ''; if (!value) fail(400, 'Fill in the secret.'); return { value };
}
const hintOf = (kind, v) => kind === 'login' ? v.username : kind === 'card' ? `•••• ${v.number.slice(-4)}` : '';
const KINDS = { visa: /^4/, mastercard: /^(5[1-5]|2[2-7])/, amex: /^3[47]/ }; const BRAND = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express' };
const view = (r) => ({ id: r.id, kind: r.kind, name: r.name, site: r.site, hint: r.hint, code: !!r.code, created: r.created, used: r.used });
const changed = (r) => emit(r.user_id, 'changed', { what: 'vault' });

export const list = (agentId) => all('SELECT * FROM vault WHERE agent_id=? ORDER BY kind,name COLLATE NOCASE', agentId).map(view);
export function add(agent, b) {
  if (!FIELDS[b.kind]) fail(400, 'Choose what you want to keep.');
  if (get('SELECT COUNT(*) n FROM vault WHERE agent_id=?', agent.id).n >= MOST) fail(400, `A vault holds ${MOST} things. Remove something first.`);
  const site = b.kind === 'card' ? '' : siteOf(b.site); if (b.kind !== 'card' && !site) fail(400, 'Say on which site this may be used.');
  const v = clean(b.kind, b); const key = id(); const brand = b.kind === 'card' && Object.keys(KINDS).find((k) => KINDS[k].test(v.number));
  const row = { id: key, user_id: agent.user_id, agent_id: agent.id, kind: b.kind, name: line(b.name, 60) || (b.kind === 'card' ? BRAND[brand] || 'Card' : site), site, hint: hintOf(b.kind, v), code: v.otp ? 1 : 0, sealed: seal(v, `${key} ${agent.id}`), created: now() };
  insert('vault', row); changed(row); return view(row);
}
export function change(row, b) {
  const old = open(row); const v = clean(row.kind, b, old); const site = b.site === undefined || row.kind === 'card' ? row.site : siteOf(b.site); if (row.kind !== 'card' && !site) fail(400, 'Say on which site this may be used.');
  // A value that was given for one site does not move to another one along with the address.
  if (site !== row.site && ((row.kind === 'login' && old.password && !b.password) || (row.kind === 'secret' && !b.value))) fail(400, `Fill in the ${row.kind === 'login' ? 'password' : 'secret'} again for the new site.`);
  update('vault', row.id, { name: line(b.name ?? row.name, 60) || row.name, site, hint: hintOf(row.kind, v), code: v.otp ? 1 : 0, sealed: seal(v, `${row.id} ${row.agent_id}`) }); changed(row); return view(get('SELECT * FROM vault WHERE id=?', row.id));
}
export function remove(row) { run('DELETE FROM vault WHERE id=?', row.id); changed(row); }

// --- For the tools ---
export const itemOf = (agent, key) => get('SELECT * FROM vault WHERE agent_id=? AND id=?', agent.id, String(key)) || (() => { throw new Error('There is nothing with that id in your vault.'); })();
export function told(agent) {
  const l = list(agent.id); if (!l.length) return '';
  const does = { login: (x) => `login for ${x.site}${x.hint ? `, ${x.hint}` : ''} (fields username, password${x.code ? ', code' : ''})`, card: (x) => `payment card ${x.hint} (fields ${FIELDS.card.join(', ')})`, secret: (x) => `secret for ${x.site} (field value)` };
  return `Your vault. You can use these, but you never see the values and never ask for them:\n${l.map((x) => `- [${x.id}] ${x.name}: ${does[x.kind](x)}`).join('\n')}`;
}
export function newLogin(agent, { site, username }) {
  const at = siteOf(site); const user = line(username, 320); if (!user) throw new Error('Say which username or email address the account gets.'); const LETTERS = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const password = `${Array.from({ length: 20 }, () => LETTERS[randomInt(LETTERS.length)]).join('').replace(/(.{5})(?=.)/g, '$1-')}${randomInt(10)}a`;
  return add(agent, { kind: 'login', name: at, site: at, username: user, password });
}
function otpKey(raw) {
  let t = line(raw, 500); if (!t) return ''; if (/^otpauth:/i.test(t)) { try { t = new URL(t).searchParams.get('secret') || ''; } catch { t = ''; } }
  t = t.replace(/[\s=-]/g, '').toUpperCase(); if (!/^[A-Z2-7]{16,}$/.test(t)) fail(400, 'That setup key is not right. It is the long code a site shows when you turn on an authenticator app.'); return t;
}
export function oneTime(k, at = now()) {
  let bits = ''; for (const c of k) bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(Math.floor(at / 30_000))); const h = createHmac('sha1', Buffer.from((bits.match(/.{8}/g) || []).map((b) => parseInt(b, 2)))).update(n).digest(); const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// The real values, for the one moment they are needed.
export function values(row) {
  const v = open(row); update('vault', row.id, { used: now() });
  return row.kind === 'login' ? { username: v.username, password: v.password, ...(v.otp && { code: oneTime(v.otp) }) } : row.kind === 'card' ? { ...v, expiry: `${v.month}/${v.year.slice(2)}` } : v;
}
export const fieldsOf = (row) => FIELDS[row.kind].filter((f) => f !== 'code' || row.code);

// Whatever a site or program says back, the values are taken out before the model or the chat gets it.
export function scrub(agent, text) {
  let out = String(text); const rows = all('SELECT * FROM vault WHERE agent_id=?', agent.id); if (!rows.length) return out;
  const gone = []; for (const r of rows) { let v; try { v = open(r); } catch { continue; } if (v.password) gone.push([v.password, r.name], [Buffer.from(`${v.username}:${v.password}`).toString('base64'), r.name]); if (v.otp) gone.push([v.otp, r.name]); if (v.value) gone.push([v.value, r.name]); if (v.number) out = out.replace(new RegExp(`(?<!\\d)${[...v.number].join('[ -]?')}(?!\\d)`, 'g'), `[${r.name}]`); }
  for (const [t, name] of gone.sort((a, b) => b[0].length - a[0].length)) if (t.length >= 4) for (const s of new Set([t, encodeURIComponent(t), JSON.stringify(t).slice(1, -1), t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')])) out = out.replaceAll(s, `[${name}]`);
  return out;
}
// "Authorization: Bearer {{value}}": the names in double braces become the real thing, in the address, the headers and the text.
export function put(text, v, how = (x) => x) {
  return String(text).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => { const x = k === 'basic' && v.password !== undefined ? Buffer.from(`${v.username}:${v.password}`).toString('base64') : v[k]; if (x === undefined) throw new Error(`There is no field "${k}" in this vault entry.`); return how(x); });
}
