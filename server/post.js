// The post office: this server receives mail for a domain by itself and brings mail away by itself, without anybody in between.
// The port is open to the whole internet. So it only takes mail for addresses that exist here, offers no sign-in, and says nothing about itself.
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { promises as dns } from 'node:dns';
import { realpathSync, statfsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { BlockList, connect, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { domainToASCII } from 'node:url';
import { authenticate, spf } from 'mailauth';
import nodemailer from 'nodemailer';
import DKIM from 'nodemailer/lib/dkim';
import { SMTPServer } from 'smtp-server';
import { bring } from './agent.js';
import { emit } from './bus.js';
import { config, dir, saveConfig } from './config.js';
import { all, get, insert, now, parse, run, update } from './db.js';
import { fail } from './fail.js';
import { certificate } from './lan.js';
import { confOf, forget, keep, keysOf } from './mail.js';
import { arrive } from './mailboxes.js';
import { isPrivate } from './net.js';
import { notify } from './push.js';

const MIN = 60_000; const HOUR = 60 * MIN; const DAY = 24 * HOUR;
const line = (s, n = 200) => { s = String(s ?? '').replace(/[\s\x00-\x1f\x7f]+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const changed = (x) => emit(x.user_id, 'changed', { what: 'mailboxes' });
export const SELECTOR = 'qowdi';
// What this file needs of the world outside, in one place, so a test can put a small pretend world there.
const PUBLIC = ['1.1.1.1', '8.8.8.8', '9.9.9.9']; const asker = (servers) => { const r = new dns.Resolver(servers ? { timeout: 2000, tries: 1 } : { timeout: 2500, tries: 2 }); if (servers) r.setServers(servers); return r; };
export const world = {
  ask: (name, type) => asker().resolve(name, type), fresh, publicIp, reverse: (ip) => asker(PUBLIC).reverse(ip), outgoing,
  port: 25, blocked: isPrivate, size: 25_000_000, clients: 50, perIp: 5, perMinute: 30, perHour: 120, room: 2e9, most: 2e9, daily: 200, waits: [1, 5, 15, 30, 60, 120, 240, 480].map((m) => m * MIN), giveUp: 2 * DAY,
};

// --- Looking things up ---
const NONE = /^(ENOTFOUND|ENODATA)$/;
const hosts = new Map();
async function serversOf(name) {
  const r = asker(PUBLIC); const p = name.split('.');
  for (let i = 0; i < p.length - 1; i++) {
    const zone = p.slice(i).join('.'); const had = hosts.get(zone); if (had?.at > now() - 10 * MIN) return had.ips;
    const ns = await r.resolveNs(zone).catch(() => []); const ips = (await Promise.all(ns.slice(0, 3).map((n) => r.resolve4(n).catch(() => [])))).flat().filter((ip) => !isPrivate(ip));
    if (ips.length) { if (hosts.size > 200) hosts.clear(); hosts.set(zone, { at: now(), ips }); return ips; }
  }
  return [];
}
// Asks the servers that hold the domain themselves. Others keep an old answer for hours, and then a record that is right looks wrong.
async function fresh(name, type) {
  const at = await serversOf(name); let error;
  for (const servers of [at, PUBLIC, null]) {
    if (servers && !servers.length) continue;
    try { return await asker(servers).resolve(name, type); } catch (e) { if (e.code === 'ENOTFOUND' || (e.code === 'ENODATA' && servers !== at)) return []; error = e; }
  }
  if (error?.code === 'ENODATA') return []; throw error;
}
// Two name servers tell who asks them, which is all that is needed to learn the address of this connection.
async function publicIp() {
  const good = (ip) => isIP(ip) === 4 && !isPrivate(ip) ? ip : '';
  return good((await asker(['216.239.32.10', '216.239.34.10']).resolveTxt('o-o.myaddr.l.google.com').catch(() => []))[0]?.join('')) || good((await asker(['208.67.222.222', '208.67.220.220']).resolve4('myip.opendns.com').catch(() => []))[0]);
}
const myIp = async () => config.mail.ip || await world.publicIp().catch(() => '') || '';
const same = (a, b) => String(a).toLowerCase().replace(/\.$/, '') === String(b).toLowerCase().replace(/\.$/, '');
const WHO = [[/google(mail)?\.com$/, 'Google'], [/outlook\.com$|\.mx\.microsoft$/, 'Microsoft 365'], [/zoho(mail)?\.\w+$/, 'Zoho'], [/messagingengine\.com$/, 'Fastmail'], [/icloud\.com$/, 'iCloud'], [/protonmail\.ch$/, 'Proton'], [/cloudflare\.net$/, 'Cloudflare'], [/transip\.\w+$/, 'TransIP'], [/mijndomein\.nl$/, 'Mijndomein'], [/hostnet\.nl$/, 'Hostnet'], [/mijn\.host$/, 'mijn.host'], [/migadu\.com$/, 'Migadu'], [/mailbox\.org$/, 'mailbox.org'], [/tutanota\.de$|tuta\.com$/, 'Tuta'], [/ionos\.\w+$|kundenserver\.de$/, 'IONOS'], [/ovh\.net$/, 'OVH'], [/gandi\.net$/, 'Gandi'], [/secureserver\.net$/, 'GoDaddy'], [/registrar-servers\.com$|privateemail\.com$/, 'Namecheap']];
const DOMAIN = /^(?=.{4,200}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
export const domainOf = (v) => { const d = domainToASCII(line(v, 250).toLowerCase().replace(/^.*@/, '').replace(/^https?:\/\//, '').replace(/[/.]+$/, '')); return DOMAIN.test(d) ? d : fail(400, 'Fill in the domain, such as example.com.'); };
const mxOf = async (name) => { try { return (await world.fresh(name, 'MX')).filter((m) => m.exchange && m.exchange !== '.').sort((a, b) => a.priority - b.priority).map((m) => m.exchange.toLowerCase().replace(/\.$/, '')); } catch { fail(502, `${name} could not be looked up. Check your connection and try again.`); } };
// A record for *.example.com answers for every name that was not set, so that is no sign of mail on this one.
async function mailOn(name) { const l = await mxOf(name); if (!l.length) return l; const any = await mxOf(`${randomBytes(6).toString('hex')}.${name.split('.').slice(1).join('.')}`).catch(() => []); return any.length && any.join() === l.join() && name.split('.').length > 2 ? [] : l; }
export async function lookAt(v) {
  const domain = domainOf(v); const mx = (await mailOn(domain)).filter((m) => !config.mail.host || !same(m, config.mail.host)); let suggestion = '';
  for (const word of ['agents', 'qowdi', 'team']) { const s = `${word}.${domain}`; if (!(await mailOn(s)).length) { suggestion = s; break; } }
  return { domain, mail: !!mx.length, by: WHO.find(([r]) => mx.some((m) => r.test(m)))?.[1] || mx[0] || '', mx: mx.slice(0, 5), suggestion };
}

// --- The settings of a domain on this server ---
export const isHere = (box) => box.kind === 'domain' && confOf(box).via === 'here';
const boxes = () => all("SELECT * FROM mailboxes WHERE kind='domain' AND enabled=1 ORDER BY created").filter(isHere);
export async function cleanHere(b, old, c, keys) {
  const main = old ? c.main : domainOf(b.domain); const address = old ? old.address : domainOf(b.address || b.domain); if (address !== main && !address.endsWith(`.${main}`)) fail(400, `Choose a name that ends in .${main}.`);
  if (!old) {
    if (get("SELECT conf FROM mailboxes WHERE kind='domain' AND address=?", address)) fail(409, `${address} is already here.`);
    const mx = (await mailOn(address)).filter((m) => !config.mail.host || !same(m, config.mail.host)); if (mx.length) fail(409, `${address} already gets mail somewhere else, and that stays so. Choose another name, such as agents.${main}.`);
    keys.dkim = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  }
  const forward = address !== main && !!(b.forward ?? c.forward); if (old && c.forward && !forward && get('SELECT 1 FROM mailbox_agents WHERE mailbox_id=? AND address LIKE ?', old.id, `%@${main}`)) fail(409, `Agents have an address on ${main}. Change those first.`);
  const forwarder = forward ? b.forwarder === undefined ? c.forwarder || '' : b.forwarder ? domainOf(b.forwarder) : '' : '';
  return { address, conf: { ...c, via: 'here', main, forward, forwarder, direct: b.send === undefined ? !!c.direct || !old : b.send === 'direct' } };
}
// The name this server has as a mail server. There is one, because a connection has one address and that address has one name.
export async function named(address) {
  if (config.mail.host) return; const ip = await myIp(); let host = `mail.${address}`; const has = await world.fresh(host, 'A').catch(() => []); if (has.length && !has.includes(ip)) host = `qowdi-mail.${address}`; saveConfig({ mail: { host } });
}
export const viewHere = (box, full) => {
  const c = confOf(box); const s = parse(box.state); return { via: 'here', main: c.main, forward: !!c.forward, forwarder: c.forwarder || '', send: c.smtp ? 'relay' : c.direct ? 'direct' : 'none', host: config.mail.host, ready: !!s.rows?.length && s.rows.every((r) => r.state === 'ok' || r.soft), proven: s.lastIn || 0, ...(full && { records: status(box) }) };
};

// --- The records ---
const publicKey = (pem) => createPublicKey(createPrivateKey(pem)).export({ type: 'spki', format: 'der' }).toString('base64');
// Two SPF records make both of them worthless. So what is needed goes into the one that is there.
export function mergeSpf(record, part) {
  const words = String(record || '').trim().split(/\s+/).filter(Boolean); if (!/^v=spf1$/i.test(words[0] || '')) return `v=spf1 ${part} ~all`;
  if (words.some((w) => w.toLowerCase().replace(/^\+/, '') === part.toLowerCase())) return words.join(' ');
  const at = words.findIndex((w, i) => i && /^([+?~-]?all|redirect=.*)$/i.test(w)); words.splice(at < 0 ? words.length : at, 0, part); return words.join(' ');
}
const orange = new BlockList(); for (const r of ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22']) { const [n, b] = r.split('/'); orange.addSubnet(n, Number(b), 'ipv4'); }
const texts = async (name, start) => (await world.fresh(name, 'TXT')).map((p) => [].concat(p).join('')).filter((t) => start.test(t));
// The names and values to set, without looking at anything yet.
function wanted(box, ip) {
  const c = confOf(box); const host = config.mail.host; const pub = `v=DKIM1; k=rsa; p=${publicKey(keysOf(box).dkim)}`; const sends = c.direct || c.smtp; const d = box.address;
  return [
    { id: 'a', type: 'A', name: host, value: ip }, { id: 'mx', type: 'MX', name: d, value: host, priority: 10 },
    ...(sends ? [...(c.smtp ? [] : [{ id: 'spf', type: 'TXT', name: d, value: 'v=spf1 mx ~all' }]), { id: 'dkim', type: 'TXT', name: `${SELECTOR}._domainkey.${d}`, value: pub }, ...(c.forward ? [{ id: 'dkim2', type: 'TXT', name: `${SELECTOR}._domainkey.${c.main}`, value: pub }] : []), { id: 'dmarc', type: 'TXT', name: `_dmarc.${d}`, value: 'v=DMARC1; p=quarantine' }] : []),
    ...(c.direct && !c.smtp ? [{ id: 'ptr', type: 'PTR', name: ip, value: host, soft: true }] : []),
  ];
}
const LOOK = {
  async a(r, { ip }) {
    const l = await world.fresh(r.name, 'A'); const six = await world.fresh(r.name, 'AAAA').catch(() => []); const found = [...l, ...six].join(', ');
    if (!ip) return { state: 'unknown', found, note: 'The public address of this connection could not be found out.' };
    if (!l.length) return { state: 'missing', found }; if (l.some((x) => orange.check(x, 'ipv4'))) return { state: 'wrong', found, note: 'This goes through Cloudflare, which does not pass mail on. Set it to “DNS only”, the grey cloud.' };
    if (l.length > 1 || l[0] !== ip) return { state: 'wrong', found, note: 'This is not the address of your connection now. Some providers change it from time to time.' };
    const mine = Object.values(networkInterfaces()).flat().map((x) => x.address); return six.some((x) => !mine.includes(x)) ? { state: 'wrong', found, note: 'There is an AAAA record too, and it does not lead to this computer. Delete it.' } : { state: 'ok', found };
  },
  async mx(r) { const l = (await world.fresh(r.name, 'MX')).sort((a, b) => a.priority - b.priority); const found = l.map((m) => `${m.priority} ${m.exchange || '.'}`).join(', '); return !l.length ? { state: 'missing', found } : l.every((m) => same(m.exchange, r.value)) ? { state: 'ok', found } : { state: 'wrong', found, note: 'This should be the only MX record on this name.' }; },
  async spf(r, { ip, host }) {
    const l = await texts(r.name, /^v=spf1(\s|$)/i); const found = l.join('\n'); if (!l.length) return { state: 'missing', found }; if (l.length > 1) return { state: 'wrong', found, value: mergeSpf(l[0], 'mx'), note: 'There are two SPF records. Only one may stay, or neither counts.' };
    const resolver = async (n, t) => { const x = await world.fresh(n, t); if (!x.length) throw Object.assign(new Error('none'), { code: 'ENODATA' }); return x; };
    if (ip && (await spf({ sender: `postmaster@${r.name}`, ip, helo: host, mta: host, resolver, maxElapsedTime: 10_000 })).status.result === 'pass') return { state: 'ok', found, value: l[0] };
    const value = mergeSpf(l[0], 'mx'); return value === l[0].trim() ? { state: 'wrong', found, value, note: 'This is right as soon as the A and MX records above are.' } : { state: 'wrong', found, value, note: 'Change the record that is there to this. Do not add a second one.' };
  },
  async dkim(r) { const l = await texts(r.name, /p=/); const p = (t) => /(?:^|;)\s*p=([^;]*)/.exec(t)?.[1].replace(/[\s"]/g, '') || ''; return !l.length ? { state: 'missing', found: '' } : l.length === 1 && p(l[0]) === p(r.value) ? { state: 'ok', found: l[0] } : { state: 'wrong', found: l.join('\n'), note: 'The key in it is another one, or a part is missing.' }; },
  async dmarc(r) {
    const l = await texts(r.name, /^v=DMARC1\b/i); if (l.length) return l.length === 1 && /;\s*p=(none|quarantine|reject)\b/i.test(l[0]) ? { state: 'ok', found: l[0], value: l[0] } : { state: 'wrong', found: l.join('\n'), note: 'There should be one record, and it needs p=.' };
    const p = r.name.split('.').slice(2); while (p.length > 1) { const up = await texts(`_dmarc.${p.join('.')}`, /^v=DMARC1\b/i); if (up.length === 1) return { state: 'ok', found: up[0], note: `The one of ${p.join('.')} counts here too.` }; p.shift(); } return { state: 'missing', found: '' };
  },
  async ptr(r, { ip }) { if (!ip) return { state: 'unknown' }; const l = await world.reverse(ip).catch((e) => { if (NONE.test(e.code)) return []; throw e; }); return { found: l.join(', '), state: l.some((n) => same(n, r.value)) ? 'ok' : l.length ? 'wrong' : 'missing', note: 'Not in your DNS: only your internet provider can set this. Without it, many mail servers treat your mail as spam.' }; },
}; LOOK.dkim2 = LOOK.dkim;
// Port 25 out is often closed at home. This only says hello to a large mail server and hangs up.
async function outgoing() {
  const one = (host) => new Promise((ok) => { const s = connect({ host, port: 25, family: 4 }); let t = ''; const end = (v) => { s.destroy(); ok(v); }; s.setTimeout(8000, () => end(false)); s.on('error', () => end(false)); s.on('close', () => ok(false)); s.on('data', (d) => { t += d; if (/^220[ -]/.test(t)) s.end('QUIT\r\n', () => end(true)); else if (t.length > 3) end(false); }); });
  return await one('gmail-smtp-in.l.google.com') || one('mx.zoho.com');
}
let out = { at: 0, ok: null };
export async function check(box) {
  const ip = await myIp(); const host = config.mail.host; const c = confOf(box);
  const rows = await Promise.all(wanted(box, ip).map(async (r) => { try { return { ...r, ...await LOOK[r.id](r, { ip, host }) }; } catch { return { ...r, state: 'unknown', note: 'This could not be looked up just now.' }; } }));
  if (c.direct && !c.smtp && out.at < now() - 10 * MIN) out = { at: now(), ok: await world.outgoing() };
  const b = get('SELECT * FROM mailboxes WHERE id=?', box.id); if (!b) return null; update('mailboxes', box.id, { checked: now(), state: JSON.stringify({ ...parse(b.state), rows, ip, out: out.ok, checkedAt: now() }) }); if (viewHere(b).ready !== viewHere({ ...b, state: JSON.stringify({ rows }) }).ready) changed(box);
  return status(get('SELECT * FROM mailboxes WHERE id=?', box.id));
}
export function status(box) {
  const c = confOf(box); const s = parse(box.state); const l = all('SELECT l.address,a.name FROM mailbox_agents l JOIN agents a ON a.id=l.agent_id WHERE l.mailbox_id=? ORDER BY l.rowid', box.id); const want = wanted(box, s.ip || config.mail.ip || ''); const direct = !!c.direct && !c.smtp;
  return {
    host: config.mail.host, ip: s.ip || '', port: config.mail.port, checked: s.checkedAt || 0, direct, relay: c.smtp?.[0] || '', rows: want.map((r) => { const had = s.rows?.find((x) => x.id === r.id && x.name === r.name); return { ...r, state: 'new', found: '', note: '', ...had, ...(r.id.startsWith('dkim') && { value: r.value }) }; }),
    incoming: trouble ? { state: 'wrong', note: trouble, command } : s.lastIn ? { state: 'ok', at: s.lastIn } : { state: 'waiting', address: `postmaster@${box.address}` }, outgoing: direct ? { state: s.out === true ? 'ok' : s.out === false ? 'wrong' : 'new' } : null,
    forwards: c.forward ? l.filter((x) => x.address.endsWith(`@${c.main}`)).map((x) => ({ agent: x.name, from: x.address, to: `${x.address.split('@')[0]}@${box.address}` })) : [],
    queue: all("SELECT id,rcpt,subject,status,error,tries,next,created FROM mail_queue WHERE mailbox_id=? AND (status IN ('waiting','sending') OR (status='failed' AND created>?)) ORDER BY id DESC LIMIT 20", box.id, now() - 7 * DAY),
    notes: all('SELECT id,mail FROM mails WHERE mailbox_id=? AND address=? AND out=0 ORDER BY id DESC LIMIT 10', box.id, `postmaster@${box.address}`).map((m) => { const x = parse(m.mail); return { id: m.id, from: x.from, subject: x.subject, text: line(x.text, 600), date: x.date }; }),
  };
}

// --- Who a mail really comes from ---
const headOf = (raw) => { const end = raw.indexOf('\r\n\r\n'); const text = raw.subarray(0, end < 0 ? raw.length : end).toString('latin1'); return { rest: end < 0 ? Buffer.from('\r\n\r\n') : raw.subarray(end), lines: text.split(/\r\n(?![ \t])/) }; };
const nameOf = (h) => /^([!-9;-~]+)[ \t]*:/.exec(h)?.[1].toLowerCase() || '';
const clock = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('That took too long.')), ms); })]).finally(() => clearTimeout(t)); };
const words = (v) => String(v || '').replace(/[^a-z0-9.-]/gi, '').slice(0, 200).toLowerCase();
// `forwarder`: mail for an address that another mail server forwards. Only then, and only from the one the owner named, its word about the sender counts.
export async function judge(raw, { ip, helo, sender, forwarder = '' }) {
  const r = await clock(authenticate(raw, { ip, helo, sender, mta: 'qowdi', resolver: world.ask, disableBimi: true, rejectRsaSha1: true, maxSignatures: 10, maxElapsedTime: 10_000, trustReceived: false }), 25_000); const d = r.dmarc || null;
  let pass = d?.status?.result === 'pass' && r.dkim?.headerFrom?.length === 1; let from = words(d?.status?.header?.from);
  // A signature over only a part of the text lets anyone write something below it.
  if (pass && !d.alignment?.spf?.result && d.alignment?.dkim?.underSized) pass = false;
  let arc = false;
  if (!pass && forwarder && r.arc?.status?.result === 'pass') {
    const seal = r.arc.chain?.at(-1)?.['arc-seal']?.parsed?.d?.value; const said = r.arc.authenticationResults?.dmarc; const whose = words(said?.header?.from);
    if (same(r.arc.signature?.signingDomain, forwarder) && same(seal, forwarder) && !r.arc.signature?.status?.underSized && said?.result === 'pass' && whose && whose === words(r.dkim?.headerFrom?.length === 1 ? r.dkim.headerFrom[0].split('@').pop() : '')) { pass = arc = true; from = whose; }
  }
  return { pass, from, arc, reject: d?.status?.result === 'fail' && d.policy === 'reject', spf: words(r.spf?.status?.result) || 'none', dkim: r.dkim?.results?.some((x) => x.status.result === 'pass') ? 'pass' : 'none' };
}
// The result goes on top under a name only this mailbox uses, and every line of that kind that came along goes out. `open` in mail.js reads only ours.
export function stamped(raw, box, j, { ip, helo, sender, to }) {
  const { lines, rest } = headOf(raw); const mine = lines.filter((h) => !['authentication-results', 'return-path', 'delivered-to', 'x-original-to', 'envelope-to'].includes(nameOf(h)));
  const top = [`Return-Path: <${line(sender, 320)}>`, `Delivered-To: ${to}`, `Authentication-Results: ${box.id}; spf=${j.spf}; dkim=${j.dkim}; dmarc=${j.pass ? `pass header.from=${j.from}` : 'none'}`, `Received: from ${words(helo) || 'unknown'} ([${ip}]) by ${config.mail.host}; ${new Date().toUTCString().replace('GMT', '+0000')}`];
  return Buffer.concat([Buffer.from([...top, ...mine].join('\r\n'), 'latin1'), rest]);
}

// --- Receiving ---
const no = (code, text) => Object.assign(new Error(text), { responseCode: code });
function whose(address) {
  const [name, domain] = String(address || '').toLowerCase().replace(/\+[^@]*@/, '@').split('@'); if (!name || !domain) return null;
  const box = boxes().find((b) => b.address === domain); if (!box) return null; const c = confOf(box);
  const to = get('SELECT * FROM mailbox_agents WHERE mailbox_id=? AND (address=? OR address=?)', box.id, `${name}@${box.address}`, c.forward ? `${name}@${c.main}` : '');
  return to ? { box, link: to, to: to.address, forwarded: to.address !== `${name}@${box.address}` } : ['postmaster', 'abuse'].includes(name) ? { box, to: `postmaster@${box.address}` } : null;
}
const plainIp = (ip) => String(ip || '').replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
// With IPv6 a whole street of addresses belongs to one house.
const house = (ip) => { if (isIP(ip) !== 6) return ip; const [a, b = ''] = ip.split('::'); const l = a.split(':'); const r = b.split(':').filter(Boolean); return (ip.includes('::') ? [...l.filter(Boolean), ...Array(Math.max(0, 8 - l.filter(Boolean).length - r.length)).fill('0'), ...r] : l).slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':'); };
const seen = new Map(); // house -> { open, met, mails } since when it was last quiet
const meet = (ip) => { const k = house(ip); let h = seen.get(k); if (!h) { if (seen.size > 20_000) for (const [x, v] of seen) if (!v.open) seen.delete(x); seen.set(k, h = { open: 0, met: [], mails: [] }); } h.met = h.met.filter((t) => t > now() - MIN); h.mails = h.mails.filter((t) => t > now() - HOUR); return h; };
let reading = 0; const wrong = new Map(); const told = new Map();
const spare = () => { try { const s = statfsSync(dir('mail')); return s.bavail * s.bsize; } catch { return Infinity; } };
async function read(stream) { const parts = []; let n = 0; for await (const d of stream) { n += d.length; if (n <= world.size) parts.push(d); else parts.length = 0; } return n > world.size ? null : Buffer.concat(parts); }
async function take(stream, session) {
  const ip = plainIp(session.remoteAddress); const h = meet(ip); if (reading >= 6 || h.mails.length >= world.perHour) throw no(451, 'Busy, try again later'); if (spare() < world.room) throw no(452, 'No room now, try again later');
  reading++;
  try {
    h.mails.push(now()); const raw = await read(stream); if (!raw) throw no(552, 'Message too large');
    // A line end that is only half there is how somebody hides a second mail inside the first one.
    if (/(^|[^\r])\n|\r(?!\n)/.test(raw.toString('latin1'))) throw no(550, 'Lines have to end in CR LF');
    const { lines } = headOf(raw); const count = (k) => lines.filter((x) => nameOf(x) === k).length; if (lines.length > 1000 || count('received') > 40) throw no(554, 'Too many hops'); if (count('from') !== 1) throw no(550, 'A message needs one From line');
    // Who it is for is looked up again: an address can be taken away while the mail comes in.
    const to = [...new Map(session.envelope.rcptTo.map((r) => whose(r.address)).filter(Boolean).map((w) => [`${w.box.id} ${w.to}`, w])).values()]; if (!to.length) throw no(550, 'No such address');
    const about = { ip, helo: session.hostNameAppearsAs || '', sender: session.envelope.mailFrom?.address || '' }; const kept = new Map();
    for (const w of to) {
      const forwarder = w.forwarded ? confOf(w.box).forwarder || '' : ''; if (!kept.has(forwarder)) kept.set(forwarder, await judge(raw, { ...about, forwarder })); const j = kept.get(forwarder); if (j.reject && !j.pass && !w.forwarded) { if (to.length === 1) throw no(550, 'The policy of the sender refuses this message'); continue; }
      const mail = await keep(w.box, w.to, stamped(raw, w.box, j, { ...about, to: w.to })); const b = get('SELECT * FROM mailboxes WHERE id=?', w.box.id); const s = parse(b.state); const first = !s.lastIn && !world.blocked(ip);
      update('mailboxes', b.id, { fails: 0, problem: '', ...(!world.blocked(ip) && { state: JSON.stringify({ ...s, lastIn: now() }) }) }); await room(b); if (mail) { if (w.link) arrive(b, mail, w.link); else toOwner(b, mail, first); } changed(b);
    }
  } finally { reading--; }
}
// Mail to postmaster@ and abuse@ is for the person whose server this is. No agent reads it.
async function toOwner(box, mail, first) {
  for (const o of all('SELECT id FROM mails WHERE mailbox_id=? AND address=? AND out=0 ORDER BY id DESC LIMIT -1 OFFSET 50', box.id, `postmaster@${box.address}`)) await forget(o.id);
  if (!first && told.get(box.id) > now() - 6 * HOUR) return; told.set(box.id, now()); notify(box.user_id, { title: first ? `Mail for ${box.address} comes in` : `Mail to postmaster@${box.address}`, body: line(mail.subject, 180), url: '/settings/mailboxes' }).catch(() => {});
}
// So many large mails must not fill the disk: the oldest make room.
async function room(box) { let n = 0; for (const m of all('SELECT id,size FROM mails WHERE mailbox_id=? ORDER BY id DESC', box.id)) { n += m.size; if (n > world.most) await forget(m.id); } }

let server = null; export let trouble = ''; let command = ''; let off = true; let clocks = [];
function open() {
  const tls = certificate('mail', config.mail.host); const later = (f) => (...a) => { const done = a.at(-1); Promise.resolve().then(() => f(...a)).then(() => done(), (e) => { if (!e.responseCode) console.error('Incoming mail:', e.message); done(e.responseCode ? e : no(451, 'Try again later')); }); };
  const s = new SMTPServer({
    name: config.mail.host, banner: '', secure: false, cert: tls.cert, key: tls.key, authOptional: true, authMethods: [], disabledCommands: ['AUTH', 'VRFY', 'HELP', 'WIZ', 'SHELL', 'KILL', 'XCLIENT', 'XFORWARD'], hideREQUIRETLS: true, disableReverseLookup: true, logger: false,
    size: world.size, maxClients: world.clients, maxRecipients: 20, maxCommandLength: 2048, socketTimeout: MIN, closeTimeout: 2000, greetingDelay: 200,
    onConnect: later((session) => { const h = meet(plainIp(session.remoteAddress)); h.met.push(now()); if (h.met.length > world.perMinute) throw no(421, 'Too many connections, try again later'); }),
    onMailFrom: later((address, session) => { if (meet(plainIp(session.remoteAddress)).mails.length >= world.perHour) throw no(451, 'Too many messages, try again later'); }),
    onRcptTo: later((address, session) => { if (whose(address.address)) return; const n = (wrong.get(session.id) || 0) + 1; wrong.set(session.id, n); throw n > 5 ? no(421, 'Too many wrong addresses') : no(550, 'No such address here'); }),
    onData: later(take), onClose: (session) => { wrong.delete(session.id); },
  });
  // Counted where a connection starts, before anything is said. Nobody stays longer than ten minutes, however slowly they talk.
  s.server.on('connection', (c) => { const h = meet(plainIp(c.remoteAddress)); h.open++; c.once('close', () => { h.open--; }); if (h.open > world.perIp) return c.destroy(); const t = setTimeout(() => c.destroy(), 10 * MIN); t.unref(); c.once('close', () => clearTimeout(t)); });
  return new Promise((ok, bad) => { s.once('error', bad); s.listen(config.mail.port, () => { s.off('error', bad); s.on('error', () => {}); ok(s); }); });
}
function why(e) {
  command = ''; if (e.code === 'EADDRINUSE') return `Another program on this computer already uses port ${config.mail.port}, so mail cannot come in.`;
  if (e.code === 'EACCES') { if (process.platform === 'linux') command = `sudo setcap 'cap_net_bind_service=+ep' '${realpathSync(process.execPath)}'`; return `This computer does not let Qowdi use port ${config.mail.port}.${command ? ' Run this once, then restart Qowdi. After an update of Node it is needed again.' : ''}`; }
  return `Port ${config.mail.port} could not be opened (${line(e.code || e.message, 80)}).`;
}
// Open while there is a domain that needs it, and closed otherwise.
let busy = Promise.resolve();
export const settle = () => (busy = busy.then(async () => {
  const l = off ? [] : boxes(); const was = trouble;
  if (!l.length) { trouble = ''; if (server) { const s = server; server = null; await new Promise((ok) => s.close(ok)); } return; }
  if (!server) try { server = await open(); trouble = ''; } catch (e) { trouble = why(e); if (trouble !== was) console.error(trouble); }
  if (trouble !== was) for (const b of l) changed(b);
}).catch((e) => console.error('Mail port:', e.message)));
export const listening = () => server?.server.address()?.port || 0;

// --- Sending ---
const outFile = (key) => join(dir('mail'), `out-${String(key).replace(/\W/g, '')}.eml`);
// From an address on the main domain the envelope still carries the own one, so the SPF record of the main domain can stay as it is.
export const envelopeOf = (box, from) => `${from.split('@')[0]}@${box.address}`;
export async function signed(box, from, raw) {
  const s = new DKIM({ domainName: from.split('@')[1], keySelector: SELECTOR, privateKey: keysOf(box).dkim }).sign(Buffer.from(raw.toString('latin1').replace(/\r?\n/g, '\r\n'), 'latin1')); const l = []; for await (const d of s) l.push(d); return Buffer.concat(l);
}
export function allow(box, n) { if (get('SELECT COUNT(*) n FROM mail_queue WHERE mailbox_id=? AND created>?', box.id, now() - DAY).n + n > world.daily) throw new Error(`${box.address} can send to ${world.daily} people a day, and that is reached. Try again tomorrow.`); }
export async function enqueue(box, agent, { from, to, subject, raw }) {
  allow(box, to.length); const key = randomBytes(12).toString('hex'); await writeFile(outFile(key), raw, { mode: 0o600 });
  for (const rcpt of to) insert('mail_queue', { mailbox_id: box.id, agent_id: agent.id, user_id: box.user_id, file: key, sender: envelopeOf(box, from), rcpt, subject: line(subject, 200), next: now(), created: now() }); changed(box); setTimeout(pump, 10);
}
const stop = (text, more) => Object.assign(new Error(text), { final: true, ...more }); const wait = (text, more) => Object.assign(new Error(text), more);
// RFC 5321, 5.1: the MX records in order, else the domain itself. "MX 0 ." says that a domain takes no mail.
export async function routeTo(domain, userId) {
  // Between agents on this server it stays in the house; many routers do not let you reach your own address from inside.
  if (listening() && boxes().some((b) => b.address === domain && b.user_id === userId)) return [{ name: config.mail.host, ip: '127.0.0.1', port: listening() }];
  let mx; try { mx = await world.ask(domain, 'MX'); } catch (e) { if (e.code === 'ENOTFOUND') throw stop(`${domain} does not exist.`); if (e.code !== 'ENODATA') throw wait(`${domain} could not be looked up.`); mx = []; }
  if (mx.length && mx.every((m) => !m.exchange || m.exchange === '.')) throw stop(`${domain} does not take any mail.`);
  const names = mx.length ? mx.filter((m) => m.exchange && m.exchange !== '.').map((m) => ({ ...m, r: Math.random() })).sort((a, b) => a.priority - b.priority || a.r - b.r).map((m) => m.exchange.toLowerCase().replace(/\.$/, '')) : [domain]; const l = []; let hidden = false; let later = false;
  for (const name of names.slice(0, 5)) {
    if (isIP(name)) continue;
    const ips = (await Promise.all(['A', 'AAAA'].map((t) => world.ask(name, t).catch((e) => { if (!NONE.test(e.code)) later = true; return []; })))).flat(); const good = ips.filter((ip) => isIP(ip) && !world.blocked(ip)); if (good.length < ips.length) hidden = true; l.push(...good.slice(0, 3).map((ip) => ({ name, ip, port: world.port })));
  }
  if (l.length) return l.slice(0, 8); if (later) throw wait(`The mail server of ${domain} could not be looked up.`); throw stop(hidden ? `The mail server of ${domain} is on a private network.` : `${domain} has no mail server.`);
}
async function handOver(at, envelope, raw, plain) {
  const t = nodemailer.createTransport({ host: at.ip, port: at.port, name: config.mail.host, secure: false, ...(plain ? { ignoreTLS: true } : { opportunisticTLS: true }), tls: { rejectUnauthorized: false, servername: at.name }, connectionTimeout: 20_000, greetingTimeout: 30_000, socketTimeout: 2 * MIN, disableFileAccess: true, disableUrlAccess: true });
  try { await t.sendMail({ envelope, raw }); } finally { t.close(); }
}
const MEANS = [[/\b5\.1\.[0-3]\b|no such (user|address)|user unknown|does not exist/i, 'That address does not exist.'], [/\b5\.2\.2\b|mailbox (is )?full|over quota/i, 'That mailbox is full.'], [/\b5\.3\.4\b|too large|size/i, 'The mail is too large for them.'], [/\b5\.7\.\d+\b|spam|block|reputation|policy|PTR|listed/i, 'Their mail server refused it. Often that is because of the address of this connection, or a record that is missing.']];
async function deliver(q) {
  const raw = await readFile(outFile(q.file)).catch(() => { throw stop('The mail was gone before it could be sent.'); }); let last;
  for (const at of await routeTo(domainToASCII(q.rcpt.split('@').pop()), q.user_id)) {
    const envelope = { from: q.sender, to: [q.rcpt] };
    try { try { return await handOver(at, envelope, raw); } catch (e) { if (e.responseCode || !/TLS|SSL/i.test(`${e.code} ${e.message}`)) throw e; return await handOver(at, envelope, raw, true); } } catch (e) {
      const code = Number(e.responseCode) || 0; const reply = line(e.response || e.code || e.message, 200);
      if (code >= 500) throw stop(MEANS.find(([r]) => r.test(reply))?.[1] || 'Their mail server refused it.', { reply }); last = wait(code ? 'Their mail server asked to try again later.' : 'Their mail server could not be reached. Many connections at home block port 25 for outgoing mail.', { reply });
    }
  }
  throw last;
}
const going = new Set();
async function bringAway(q) {
  going.add(q.id); update('mail_queue', q.id, { status: 'sending', tries: q.tries + 1 }); const put = (row) => { update('mail_queue', q.id, row); changed(q); };
  const say = (title, body) => { const agent = get('SELECT * FROM agents WHERE id=?', q.agent_id); if (agent) bring(agent, { item: { id: '', kind: 'mail', title: line(q.subject, 100) }, need: true, title, body }); };
  try { await deliver(q); put({ status: 'sent', error: '', done: now() }); } catch (e) {
    if (off) { update('mail_queue', q.id, { status: 'waiting' }); return; } if (!e.final && !e.message) e.message = 'It did not work.'; const error = line(`${e.message}${e.reply ? ` (${e.reply})` : ''}`, 400); const old = now() - q.created;
    // What the other side wrote is only shown in Settings. In the chat it would be a text from outside that the agent reads.
    if (e.final || old > world.giveUp) { put({ status: 'failed', error, done: now() }); say(`Mail to ${q.rcpt} did not arrive`, `My mail “${q.subject}” to ${q.rcpt} was not delivered. ${e.message}${e.final ? '' : ' I tried for two days and stopped.'}`); }
    else { const late = !q.told && old > HOUR; put({ status: 'waiting', error, next: now() + world.waits[Math.min(q.tries, world.waits.length - 1)], ...(late && { told: 1 }) }); if (late) say(`Mail to ${q.rcpt} is still waiting`, `My mail “${q.subject}” to ${q.rcpt} has not been delivered yet. ${e.message} I keep trying for two days.`); }
  } finally { going.delete(q.id); if (!get("SELECT 1 FROM mail_queue WHERE file=? AND status IN ('waiting','sending')", q.file)) await rm(outFile(q.file), { force: true }); if (!off) setTimeout(pump, 10); }
}
export function pump() { if (off) return; for (const q of all("SELECT q.* FROM mail_queue q JOIN mailboxes b ON b.id=q.mailbox_id WHERE b.enabled=1 AND q.status='waiting' AND q.next<=? ORDER BY q.next LIMIT 4", now())) if (going.size < 4 && !going.has(q.id)) bringAway(q).catch((e) => console.error('Outgoing mail:', e.message)); }
export async function dropQueue(box) { for (const q of all('SELECT DISTINCT file FROM mail_queue WHERE mailbox_id=?', box.id)) await rm(outFile(q.file), { force: true }); run('DELETE FROM mail_queue WHERE mailbox_id=?', box.id); }
// An address at home can change overnight, and then mail goes to somebody else's door.
async function moved() {
  const l = boxes(); if (!l.length || config.mail.ip) return; const ip = await myIp(); if (!ip || off) return;
  for (const b of l) { const s = parse(b.state); if (!s.ip || s.ip === ip) continue; update('mailboxes', b.id, { state: JSON.stringify({ ...s, ip }) }); await check(get('SELECT * FROM mailboxes WHERE id=?', b.id)); notify(b.user_id, { title: 'Your internet address has changed', body: `Mail for ${b.address} needs the new one in its A record: ${ip}`, url: '/settings/mailboxes' }).catch(() => {}); }
}
export function startPost() {
  off = false; run("UPDATE mail_queue SET status='waiting' WHERE status='sending'"); run("DELETE FROM mail_queue WHERE status NOT IN ('waiting','sending') AND created<?", now() - 30 * DAY);
  clocks = [setInterval(pump, 15_000), setInterval(settle, MIN), setInterval(() => moved().catch(() => {}), 30 * MIN)]; for (const c of clocks) c.unref(); pump(); return settle();
}
export function stopPost() { off = true; for (const c of clocks) clearInterval(c); return settle(); }

const own = (c) => get('SELECT * FROM mailboxes WHERE id=? AND user_id=?', c.params.id, c.user.id) || fail(404, 'Not found.'); const here = (b) => isHere(b) ? b : fail(400, 'This mailbox has no records on this server.');
export const postApi = {
  async 'POST /api/mail/domain'(c) { c.send(200, await lookAt((await c.json()).domain)); },
  'GET /api/mailboxes/:id/check': (c) => c.send(200, status(here(own(c)))),
};
