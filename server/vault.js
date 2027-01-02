// The vault of an agent: logins, cards and secrets it may use but never sees.
// The model knows a name and an id. The real value goes from here straight into a field of the right site, or into a request to it, and is wiped from whatever comes back.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt } from 'node:crypto';
import { all, get, id, insert, now, run, update } from './db.js';
import { emit } from './bus.js';
import { saveSecret, secret } from './config.js';
import { fail } from './fail.js';

const MOST = 200;
const FIELDS = { login: ['username', 'password', 'code', 'old_password'], card: ['holder', 'number', 'expiry', 'month', 'year', 'cvc'], secret: ['value'] };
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
// On these every customer has a name of their own in front, so the part behind it belongs to nobody in particular.
const SHARED = /^((github|gitlab|azurewebsites|cloudfront|amazonaws|blogspot|web|pages|workers|r2|vercel|netlify|herokuapp|firebaseapp|onrender|fly|railway|glitch|replit|surge|myshopify|wordpress|wixsite|webflow|notion|ngrok(-free)?|trycloudflare|supabase|duckdns|azurestaticapps)\.(io|app|dev|com|net|me|sh|site|co|org))$/;
export const shared = (site) => SHARED.test(site);
const base = (h) => { const p = h.split('.'); const two = p.slice(-2).join('.'); return /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(two) || SHARED.test(two) ? p.slice(-3).join('.') : two; };
export const sameOwner = (a, b) => !!a && !!b && base(a.toLowerCase()) === base(b.toLowerCase());

const luhn = (n) => [...n].reverse().reduce((s, d, i) => { let x = Number(d); if (i % 2) { x *= 2; if (x > 9) x -= 9; } return s + x; }, 0) % 10 === 0;
function clean(kind, b, old = {}) {
  const has = (k) => b[k] !== undefined && String(b[k]).trim() !== '';
  if (kind === 'login') {
    const v = { username: b.username === undefined ? old.username || '' : line(b.username, 320), password: has('password') ? String(b.password).slice(0, 1000) : old.password || '', otp: has('otp') ? otpKey(b.otp) : old.otp || '' };
    if (old.before && !has('password')) Object.assign(v, { before: old.before, beforeAt: old.beforeAt });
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
const pickOf = (set) => set[randomInt(set.length)];
// A password with the kinds of characters nearly every site wants. Letters that look alike are left out, for when somebody has to read it.
export function password({ length = 20, symbols = '-' } = {}) {
  const n = Math.floor(Number(length)); if (!(n >= 8 && n <= 64)) throw new Error('A password has 8 to 64 characters.');
  const sets = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789']; const signs = [...new Set(String(symbols ?? ''))].filter((c) => /[!-/:-@[-`{-~]/.test(c)).join(''); if (signs) sets.push(signs);
  const out = sets.map(pickOf); const most = sets.slice(0, 3).join(''); while (out.length < n) out.push(pickOf(signs && randomInt(8) === 0 ? signs : most));
  for (let i = out.length - 1; i > 0; i--) { const j = randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}
export function newLogin(agent, { site, username, name, length, symbols, another }) {
  const at = siteOf(site); if (shared(at)) throw new Error(`Many owners share ${at}. Give the full name of the site.`); const user = line(username, 320); if (!user) throw new Error('Say which username or email address the account gets.');
  const had = all("SELECT * FROM vault WHERE agent_id=? AND kind='login'", agent.id).find((r) => fits(at, r.site) || fits(r.site, at)); if (had && another !== true) throw new Error(`There is a login for this site already: [${had.id}] ${had.name}, ${had.hint}. Use that one. Only when the user wants a second account there, call this again with another: true.`);
  return add(agent, { kind: 'login', name: name || at, site: at, username: user, password: password({ length, symbols }) });
}
// After a reset. The one before stays in the entry, because the page that changes it asks for both, and the site can still refuse the new one.
export function renew(row, { length, symbols, undo, refused }) {
  const old = open(row); let v;
  if (undo) { if (!old.before) throw new Error('There is no earlier password to go back to.'); v = { ...old, password: old.before, before: old.password, beforeAt: now() }; }
  else v = { ...old, password: password({ length, symbols }), ...(!refused && { before: old.password, beforeAt: now() }) };
  update('vault', row.id, { sealed: seal(v, `${row.id} ${row.agent_id}`) }); changed(row);
}
const CHARS = { hex: '0123456789abcdef', letters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789' };
export function newSecret(agent, { name, site, format = 'letters', length }) {
  const words = format === 'words'; const n = Math.floor(Number(length) || (words ? 6 : 40)); if (words ? n < 5 || n > 20 : n < 16 || n > 200) throw new Error(words ? 'Take 5 to 20 words.' : 'Take 16 to 200 characters.');
  const value = words ? Array.from({ length: n }, () => Array.from({ length: 3 }, () => pickOf('bdfghjklmnprstvz') + pickOf('aeiou')).join('')).join('-') : format === 'base64' ? randomBytes(n).toString('base64').slice(0, n) : Array.from({ length: n }, () => pickOf(CHARS[format] || CHARS.letters)).join('');
  return keepSecret(agent, { name, site, value });
}
export function keepSecret(agent, { name, site, value }) {
  const at = siteOf(site); const n = line(name, 60); if (!n) throw new Error('Give it a name.'); if (shared(at)) throw new Error(`Many owners share ${at}. Give the full name of the site.`);
  if (get("SELECT 1 FROM vault WHERE agent_id=? AND site=? AND lower(name)=lower(?) AND kind='secret'", agent.id, at, n)) throw new Error(`“${n}” is in your vault already for this site. Nothing was replaced. Give this one another name.`);
  return add(agent, { kind: 'secret', name: n, site: at, value });
}
export const keepCode = (row, otp) => change(row, { otp });
function otpKey(raw) {
  let t = line(raw, 500); if (!t) return ''; if (/^otpauth:/i.test(t)) { let u; try { u = new URL(t).searchParams; } catch { u = new URLSearchParams(); } if (/^otpauth:\/\/hotp/i.test(t) || !['', '6'].includes(u.get('digits') || '') || !['', '30'].includes(u.get('period') || '') || !/^(sha-?1)?$/i.test(u.get('algorithm') || '')) fail(400, 'This site uses a kind of code that the vault cannot make. Keep it in an authenticator app.'); t = u.get('secret') || ''; }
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
  return row.kind === 'login' ? { username: v.username, password: v.password, ...(v.otp && { code: oneTime(v.otp) }), ...(v.before && { old_password: v.before }) } : row.kind === 'card' ? { ...v, expiry: `${v.month}/${v.year.slice(2)}` } : v;
}
export const fieldsOf = (row) => FIELDS[row.kind].filter((f) => f !== 'code' || row.code);

// Whatever a site or program says back, the values are taken out before the model or the chat gets it.
export const scrub = (agent, text) => scrubber(agent)(text);
export function scrubber(agent) {
  const gone = []; const cards = [];
  for (const r of all('SELECT * FROM vault WHERE agent_id=?', agent.id)) {
    let v; try { v = open(r); } catch { continue; } const put = (...l) => gone.push(...l.filter(Boolean).map((t) => [t, r.name]));
    for (const p of [v.password, v.before]) if (p) put(p, Buffer.from(`${v.username}:${p}`).toString('base64'));
    if (v.otp) put(v.otp, v.otp.toLowerCase(), v.otp.match(/.{1,4}/g).join(' '), v.otp.toLowerCase().match(/.{1,4}/g).join(' '), v.otp.match(/.{1,4}/g).join('-'));
    if (v.value) { put(v.value); if (v.value.includes('\n')) put(...v.value.split('\n').map((x) => x.trim()).filter((x) => x.length >= 8 && !x.startsWith('-----'))); }
    if (v.number) cards.push([new RegExp(`(?<!\\d)${[...v.number].join('[ -]?')}(?!\\d)`, 'g'), r.name]);
  }
  const list = gone.filter(([t]) => t.length >= 4).sort((a, b) => b[0].length - a[0].length).flatMap(([t, name]) => [...new Set([t, encodeURIComponent(t), JSON.stringify(t).slice(1, -1), t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')])].map((s) => [s, name]));
  const one = (text) => { let out = String(text); for (const [re, name] of cards) out = out.replace(re, `[${name}]`); for (const [s, name] of list) out = out.replaceAll(s, `[${name}]`); return out; };
  // The same for everything in an object, such as the input of a tool.
  one.deep = (o) => !list.length && !cards.length ? o : typeof o === 'string' ? one(o) : Array.isArray(o) ? o.map(one.deep) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, one.deep(v)])) : o;
  return one;
}
// "Authorization: Bearer {{value}}": the names in double braces become the real thing, in the address, the headers and the text.
export function put(text, v, how = (x) => x) {
  return String(text).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => { const x = k === 'basic' && v.password !== undefined ? Buffer.from(`${v.username}:${v.password}`).toString('base64') : v[k]; if (x === undefined) throw new Error(`There is no field "${k}" in this vault entry.`); return how(x); });
}
