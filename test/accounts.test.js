// "Make an account for me at X", from the sign-up page to the first sign-in, on a pretend site. Needs the browser that Qowdi installs, so most of it is skipped without one.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock, requests } from './mock.js';
import { mailServer } from './mailserver.js';
const from = process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), '.qowdi', 'browsers'); const skip = !existsSync(from);
const home = mkdtempSync(join(tmpdir(), 'qowdi-accounts-')); process.env.QOWDI_HOME = home; delete process.env.PLAYWRIGHT_BROWSERS_PATH; if (!skip) symlinkSync(from, join(home, 'browsers'));
const model = await mock(); Object.assign(process.env, { QOWDI_NO_LIGHT: '1', QOWDI_MAIL_LOOK: '60', QOWDI_MAIL_WAIT: '8000', OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}` });
// Everything on example.com and example.net is this pretend site. Nothing leaves this computer.
const real = dns.lookup; dns.lookup = (host, o, done) => /\.example\.(com|net)$/.test(host) ? (typeof o === 'function' ? o(null, '93.184.216.34', 4) : done(null, o?.all ? [{ address: '93.184.216.34', family: 4 }] : '93.184.216.34', 4)) : real(host, o, done); syncBuiltinESMExports();
const logged = []; for (const k of ['log', 'error', 'warn']) { const was = console[k]; console[k] = (...l) => { logged.push(l.join(' ')); was(...l); }; }
const KEY = ['sk', 'live', '4fQ9zT2mXc7LpR8vB3nK'].join('_'); const SEED = 'JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP'; const SPARE = ['8f3k-29dm', '77xq-10pz', 'b2c4-d6e8', '55tt-91aa', 'k0k1-m2m3']; const site = { users: [], went: [], strict: '', mail: null };
const page = (title, body) => `<!doctype html><title>${title}</title><h1>${title}</h1>${body}`;
const form = (to, body, button) => `<form method="post" action="${to}">${body}<button>${button}</button></form>`; const field = (name, type = 'text') => `<label>${name} <input name="${name.toLowerCase().replace(/ /g, '')}" type="${type}"></label>`;
function pages(method, url, body) {
  const u = new URL(url); const d = new URLSearchParams(body || ''); const user = site.users.at(-1); if (u.hostname !== 'shop.example.com') return page('Elsewhere', '<p>Another place.</p>');
  if (u.pathname === '/join' && method === 'POST') {
    if (site.strict && !new RegExp(site.strict).test(d.get('password'))) return page('Sign up', `<p>Use 8 to 12 characters and one of ! or #.</p>${form('/join', field('Email', 'email') + field('Password', 'password'), 'Sign up')}`);
    site.users.push({ email: d.get('email'), password: d.get('password'), ok: false }); site.mail?.(); return page('Check your mail', `<p>We sent a code.</p>${form('/code', field('Code'), 'Confirm')}`);
  }
  if (u.pathname === '/join') return page('Sign up', form('/join', `${field('Name')}${field('Email', 'email')}${field('Password', 'password')}<label><input type="checkbox" name="terms"> I agree to the terms</label>`, 'Sign up'));
  if (u.pathname === '/human') return page('Sign up', `${form('/join', field('Email', 'email') + field('Password', 'password'), 'Sign up')}<iframe src="https://captcha.example.com/recaptcha/box" width="300" height="80"></iframe>`);
  if (u.pathname === '/code' && d.get('code') === '481 516'.replace(' ', '')) { user.ok = true; return page('Welcome', '<p>Your account is ready.</p>'); }
  if (u.pathname === '/confirm') { user.ok = true; return page('Welcome', '<p>Your address is confirmed.</p>'); }
  if (u.pathname === '/login') return page('Sign in', form('/in', field('Email', 'email') + field('Password', 'password'), 'Sign in'));
  if (u.pathname === '/in') return user.ok && d.get('email') === user.email && d.get('password') === user.password ? page('Your account', '<p>Signed in.</p>') : page('Sign in', '<p>Wrong password.</p>');
  if (u.pathname === '/change') return page('Change password', form('/changed', field('Old password', 'password') + field('New password', 'password'), 'Change'));
  if (u.pathname === '/changed') { const ok = d.get('oldpassword') === user.password; if (ok) user.password = d.get('newpassword'); return page(ok ? 'Changed' : 'Not changed', ''); }
  if (u.pathname === '/keys') return page('API keys', `<p>Copy it now, it is shown only once.</p><p>Your API key</p><code>${KEY}</code><p>Order 2210 is on its way.</p>`);
  if (u.pathname === '/phrase') return page('Phrase', '<p>Your phrase</p><code>lantern copper harbour nine</code>');
  if (u.pathname === '/two') return page('Two-step sign-in', `<p>Scan this with your authenticator app.</p><img width="160" height="160" src="https://img.example.com/qr?data=${encodeURIComponent(`otpauth://totp/Shop?secret=${SEED.replace(/ /g, '')}&issuer=Shop`)}"><p>Or type the setup key:</p><p>${SEED}</p>${form('/two', field('Code'), 'Turn on')}<h2>Recovery codes</h2><ul>${SPARE.map((x) => `<li>${x}</li>`).join('')}</ul>`);
  return page('Shop', '<a href="/join">Sign up</a>');
}
const { config } = await import('../server/config.js'); const { chromium } = await import('playwright-core'); // in this order: the browser is looked up in the home folder
const launch = chromium.launchPersistentContext.bind(chromium); chromium.launchPersistentContext = async (...l) => { const c = await launch(...l); await c.route(/^https?:/, (r) => { const q = r.request(); if (q.isNavigationRequest()) site.went.push(q.url()); return r.fulfill({ contentType: 'text/html', body: pages(q.method(), q.url(), q.postData()) }); }); return c; };

const { all, get, insert, run, update } = await import('../server/db.js'); const agents = await import('../server/agent.js'); const { toolsFor } = await import('../server/tools.js'); const boxes = await import('../server/mailboxes.js'); const vault = await import('../server/vault.js'); const browser = await import('../server/browser.js');
config.engine = 'openrouter'; insert('users', { id: 'u', name: 'Sam', email: 's@example.com', pw: 'x', created: 1 });
after(async () => { await browser.closeAll?.(); model.close(); site.post?.close(); rmSync(home, { recursive: true, force: true }); setTimeout(() => process.exit(), 50).unref(); });
let n = 0; const make = (o = {}) => { insert('agents', { id: `a${++n}`, user_id: 'u', name: `Jo ${n}`, created: 1, ...o }); return get('SELECT * FROM agents WHERE id=?', `a${n}`); };
const names = (agent, o = {}) => { const { depth = 0, ...t } = o; return toolsFor({ agent, thread: { id: 't0', kind: 'chat', origin: '', cwd: '', ...t }, depth }).map((t) => t.name); };
// One message of the user with what the model then does. Everything that is asked goes in `asked`, and gets this answer.
async function job(agent, thread, plays, { yes = true, text = 'Make an account for me at shop.example.com.', meanwhile } = {}) {
  const asked = []; agents.say(thread.id, `${text} PLAY<<${JSON.stringify(plays)}>>`); const turn = agents.turn(thread.id); let over = false; turn.finally(() => { over = true; });
  while (!over) { for (const a of all("SELECT * FROM approvals WHERE thread_id=? AND status='waiting'", thread.id)) try { agents.decide('u', a.id, yes ? 'once' : 'no'); asked.push(a); } catch { /* a moment too early */ } await meanwhile?.(); await new Promise((r) => setTimeout(r, 15)); } await turn;
  const m = get("SELECT * FROM messages WHERE thread_id=? AND role='assistant' ORDER BY id DESC LIMIT 1", thread.id); const data = JSON.parse(m.data); return { asked, calls: data.steps.flatMap((s) => s.calls), text: m.content, error: data.error };
}
const fine = (r) => { assert.equal(r.error, undefined); for (const c of r.calls) assert.equal(c.status, 'done', `${c.name}: ${c.result}`); return r; };
const ref = (what) => `@\\[(\\d+)\\][^\\n]*${what}`; const ID = '@\\[([\\w-]{10,})\\]';
const open = (id) => vault.values(get('SELECT * FROM vault WHERE id=?', id));
// Nothing of these may be anywhere outside the vault: the database with its log, everything the model got, what was printed.
function nowhere(...values) { const files = readdirSync(home).filter((f) => f.startsWith('qowdi.db')).map((f) => [f, readFileSync(join(home, f)).toString('latin1')]); for (const [where, t] of [...files, ['the model', JSON.stringify(requests)], ['the log', logged.join('\n')]]) for (const v of values) assert.ok(!t.includes(v), `${v.slice(0, 3)}... is in ${where}`); }
const click = (what) => ['browser_click', { ref: ref(what), purpose: what }];
const SIGN = [['browser_open', { url: 'https://shop.example.com/join' }], ['vault_new_login', { site: 'shop.example.com', username: 'sam@example.com' }], ['browser_type', { ref: ref('Name'), text: 'Sam' }], ['vault_fill', { id: ID, fields: [{ ref: ref('Email'), field: 'username' }, { ref: ref('Password'), field: 'password' }] }], ['browser_read', {}], click('Sign up')];

test('a new agent knows that it can make an account, and a plain chat does not pretend', { skip }, () => {
  const jo = make(); const plain = make({ plain: 1 }); const has = names(jo); for (const t of ['vault_new_login', 'vault_fill', 'vault_save_from_page', 'vault_new_secret', 'user_step', 'browser_open']) assert.ok(has.includes(t), t); for (const t of ['vault_request', 'vault_new_password', 'vault_delete', 'mail_wait', 'mail_send']) assert.ok(!has.includes(t), t);
  assert.ok(names(jo, { kind: 'code' }).includes('vault_new_login')); assert.ok(!names(jo, { depth: 1 }).includes('user_step') && !names(jo, { origin: 'mail' }).includes('user_step')); assert.ok(!names(plain).some((t) => /^(vault_|mail_|user_step)/.test(t)));
  const told = (a, t = {}) => agents.systemPrompt(a, { id: 't0', kind: 'chat', origin: '', cwd: '', ...t }); assert.match(told(jo), /Making an account/); assert.match(told(jo), /You have no mailbox/); assert.match(told(plain), /An agent can/); assert.ok(!/Making an account/.test(told(jo, { origin: 'mail' })));
  vault.newLogin(jo, { site: 'a.example.com', username: 'x' }); assert.ok(names(jo).includes('vault_new_password') && names(jo).includes('vault_delete'));
});
test('without a mailbox: sign up, ask for the code, sign in', { skip }, async () => {
  const jo = make(); const t = agents.newThread(jo); site.users = [];
  const a = fine(await job(jo, t, [['user_step', { to: 'mailbox', what: 'Connect a mailbox to me' }], ...SIGN])); assert.deepEqual(a.calls[0].item, { hand: 'mailbox', title: 'Connect a mailbox to me' });
  const row = get('SELECT * FROM vault WHERE agent_id=?', jo.id); const pw = open(row.id).password; assert.equal(site.users[0].password, pw); assert.equal(site.users[0].email, 'sam@example.com'); assert.match(a.calls.at(-1).result, /Check your mail/);
  const b = fine(await job(jo, t, [['browser_read', {}], ['browser_type', { ref: ref('Code'), text: '481516' }], click('Confirm'), ['browser_open', { url: 'https://shop.example.com/login' }], ['vault_fill', { id: row.id, fields: [{ ref: ref('Email'), field: 'username' }, { ref: ref('Password'), field: 'password' }] }], ['browser_read', {}], click('Sign in')], { text: 'The code is 481516.' }));
  assert.match(b.calls.at(-1).result, /Signed in/); nowhere(pw);
  const again = await job(jo, t, [['vault_new_login', { site: 'www.shop.example.com', username: 'sam@example.com' }]]); assert.equal(again.calls[0].status, 'failed'); assert.match(again.calls[0].result, /already/); assert.equal(all('SELECT 1 FROM vault WHERE agent_id=?', jo.id).length, 1);
});

const letter = (text, { from = 'hello@shop.example.com', subject = 'Confirm your address', html, name = 'Shop' } = {}) => `From: ${name} <${from}>\r\nTo: sam@post.example.com\r\nSubject: ${subject}\r\nDate: ${new Date().toUTCString()}\r\nMessage-ID: <${Math.random()}@example.com>\r\n${html ? 'Content-Type: text/html\r\n' : ''}\r\n${html || text}\r\n`;
async function withMail() {
  site.post ||= await mailServer('sam@post.example.com', 'app-pass-1'); const jo = make(); const had = get("SELECT * FROM mailboxes WHERE user_id='u'"); const b = had || await boxes.make({ id: 'u' }, { kind: 'imap', provider: 'other', name: 'Mail', address: 'sam@post.example.com', password: 'app-pass-1', imapHost: '127.0.0.1', imapPort: site.post.imap, smtpHost: '127.0.0.1', smtpPort: site.post.smtp });
  site.post.box.came.fill(new Date(Date.now() - 3600_000)); boxes.link(jo, { mailboxId: b.id, watch: false }); return [jo, agents.newThread(jo), site.post.box];
}
const WAIT = ['mail_wait', { from: 'shop.example.com', minutes: 1 }];
test('with a mailbox: the code comes out of the mail by itself', { skip }, async () => {
  const [jo, t, box] = await withMail(); site.users = []; site.post.box.mails.push(letter('Your code is 999 111')); box.came[box.came.length - 1] = new Date(Date.now() - 3600_000); let idle = false;
  site.mail = () => setTimeout(() => { box.mails.push(letter('Lunch?', { from: 'kim@lunch.invalid', subject: 'Lunch', name: 'Kim' })); box.mails.push(letter('Your code is 481 516. Order 2210.')); }, 2000);
  try {
    const r = fine(await job(jo, t, [...SIGN, WAIT, ['browser_type', { ref: ref('Code'), text: '@Code: (\\d+)' }], click('Confirm')], { meanwhile: () => { idle ||= agents.busyThreads().includes(t.id) && !agents.busyThreads(true).includes(t.id); } }));
    const w = r.calls.find((c) => c.name === 'mail_wait'); assert.match(w.result, /<outside_content>\nCode: 481516/); assert.ok(!/999/.test(w.result)); assert.match(w.result, /not certain who sent it/); assert.match(r.calls.at(-1).result, /account is ready/); assert.ok(idle, 'waiting does not count as working');
  } finally { site.mail = null; }
});
test('a link in the mail is followed on the same site, and asks first anywhere else', { skip }, async () => {
  const [jo, t, box] = await withMail(); jo.trust = 'full'; run("UPDATE agents SET trust='full' WHERE id=?", jo.id); site.users = []; site.went = [];
  const link = (host) => letter('', { html: `<p>Welcome</p><a href="https://${host}/confirm?t=abc&amp;u=1">Confirm your address</a> <a href="https://${host}/unsubscribe">Unsubscribe</a>` });
  site.mail = () => box.mails.push(link('shop.example.com')); const go = [WAIT, ['browser_open', { url: '@Link[^\\n]*?: (https://\\S+)' }]];
  const a = fine(await job(jo, t, [...SIGN, ...go])); assert.match(a.calls.at(-1).result, /address is confirmed/); assert.ok(!a.asked.some((x) => x.tool === 'browser_open')); assert.ok(site.went.includes('https://shop.example.com/confirm?t=abc&u=1'));
  site.mail = null; box.mails.push(link('shop.example.net')); const b = await job(jo, t, go, { text: 'There is another mail.', yes: false }); assert.equal(b.asked.length, 1); assert.match(b.asked[0].detail, /shop\.example\.net, which is not the site/); assert.equal(b.calls[1].status, 'declined'); assert.ok(!site.went.some((x) => x.includes('example.net')));
});
test('waiting for a mail ends by itself, and can be stopped', { skip }, async () => {
  const [jo, t, box] = await withMail(); process.env.QOWDI_MAIL_WAIT = '400'; setTimeout(() => box.mails.push(letter('Lunch?', { from: 'kim@lunch.invalid', subject: 'Lunch', name: 'Kim' })), 100);
  const a = fine(await job(jo, t, [WAIT])); assert.match(a.calls[0].result, /No such mail[\s\S]*spam folder[\s\S]*Lunch/); process.env.QOWDI_MAIL_WAIT = '20000';
  const at = Date.now(); setTimeout(() => agents.stopTurn(t.id), 300); const b = await job(jo, t, [WAIT]); assert.equal(b.calls[0].status, 'stopped'); assert.ok(Date.now() - at < 4000); process.env.QOWDI_MAIL_WAIT = '8000';
  assert.ok(!names(jo, { origin: 'mail-open' }).includes('mail_wait'));
});
test('a key that is shown once goes into the vault, and nowhere else', { skip }, async () => {
  const jo = make(); const t = agents.newThread(jo);
  const r = fine(await job(jo, t, [['browser_open', { url: 'https://shop.example.com/keys' }], ['vault_save_from_page', { kind: 'secret', ref: ref('hidden value'), name: 'Shop API key' }], ['browser_read', {}]])); assert.match(r.calls[0].result, /hidden value \(28 characters\)/); assert.match(r.calls[0].result, /Order 2210/);
  const row = get('SELECT * FROM vault WHERE agent_id=?', jo.id); assert.deepEqual([row.kind, row.site, open(row.id).value], ['secret', 'shop.example.com', KEY]);
  const twice = await job(jo, t, [['vault_save_from_page', { kind: 'secret', after: 'Your API key', name: 'shop api key' }]]); assert.match(twice.calls[0].result, /already/); const other = await job(jo, t, [['vault_save_from_page', { kind: 'secret', after: 'Your API key', name: 'B', site: 'bank.example.net' }]]); assert.match(other.calls[0].result, /can only be kept for shop\.example\.com/);
  nowhere(KEY);
  // Read before it was kept, because it does not look like a secret: then it goes out of the whole chat as well, also out of what the user typed.
  const quiet = 'lantern copper harbour nine'; const e = fine(await job(jo, t, [['browser_open', { url: 'https://shop.example.com/phrase' }]], { text: `Is it ${quiet}?` })); assert.ok(e.calls[0].result.includes(quiet)); const was = requests.length;
  const f = fine(await job(jo, t, [['vault_save_from_page', { kind: 'secret', after: 'Your phrase', name: 'Phrase' }], ['browser_read', {}]])); assert.ok(!JSON.stringify(f.calls).includes(quiet)); assert.ok(!JSON.stringify(all('SELECT content,data FROM messages WHERE thread_id=?', t.id)).includes(quiet)); assert.ok(!JSON.stringify(requests.slice(was + 1)).includes(quiet));
  for (const x of readdirSync(home).filter((x) => x.startsWith('qowdi.db'))) assert.ok(!readFileSync(join(home, x)).includes(quiet), x);
});
test('two-step sign-in: the picture, the text and the recovery codes', { skip }, async () => {
  const jo = make(); const t = agents.newThread(jo); const login = vault.newLogin(jo, { site: 'shop.example.com', username: 'sam@example.com' }); const look = ['browser_open', { url: 'https://shop.example.com/two' }]; const seed = SEED.replace(/ /g, '');
  const a = fine(await job(jo, t, [look, ['vault_save_from_page', { kind: 'setup key', ref: ref('QR code'), login: login.id }], ['vault_save_from_page', { kind: 'secret', ref: ref('recovery codes'), name: 'Recovery codes' }], ['vault_fill', { id: login.id, fields: [{ ref: ref('Code'), field: 'code' }] }]]));
  const v = open(login.id); assert.equal(v.code, vault.oneTime(seed)); assert.equal(open(all("SELECT * FROM vault WHERE agent_id=? AND kind='secret'", jo.id)[0].id).value.split(/\s+/).length, SPARE.length); assert.ok(!JSON.stringify(a.calls).includes(SPARE[0]));
  const b = await job(jo, t, [look, ['vault_save_from_page', { kind: 'setup key', ref: ref('hidden setup key'), login: login.id }]]); assert.match(b.calls[1].result, /makes codes already/);
  const c = await job(jo, t, [look, ['vault_save_from_page', { kind: 'setup key', ref: ref('hidden setup key'), login: login.id, replace: true }]], { yes: false }); assert.equal(c.asked.length, 1); assert.equal(c.calls[1].status, 'declined');
  nowhere(SEED, seed, ...SPARE);
});
test('a check for people is handed over', { skip }, async () => {
  const jo = make(); const t = agents.newThread(jo); const r = await job(jo, t, [['browser_open', { url: 'https://shop.example.com/human' }], ['user_step', { to: 'browser', what: 'Tick “I am not a robot”' }]]); fine(r); assert.match(r.calls[0].result, /captcha on this page/); assert.equal(r.calls[1].item.hand, 'browser'); assert.equal(r.calls[1].item.at, 'shop.example.com');
  const none = await job(make(), agents.newThread(get('SELECT * FROM agents WHERE id=?', `a${n}`)), [['user_step', { to: 'browser', what: 'x' }]]); assert.equal(none.calls[0].status, 'failed');
});
test('passwords with rules, a change of password, made-up secrets and deleting', { skip }, async () => {
  const jo = make(); const t = agents.newThread(jo); site.users = []; site.strict = '^(?=.*[!#])[A-Za-z0-9!#]{8,12}$';
  try {
    const r = fine(await job(jo, t, [...SIGN, ['vault_new_password', { id: ID, refused: true, length: 12, symbols: '!#' }], ['vault_fill', { id: ID, fields: [{ ref: ref('Email'), field: 'username' }, { ref: ref('Password'), field: 'password' }] }], ['browser_read', {}], click('Sign up')])); assert.match(r.calls.at(-1).result, /Check your mail/); assert.equal(site.users[0].password.length, 12);
  } finally { site.strict = ''; }
  const row = get('SELECT * FROM vault WHERE agent_id=?', jo.id); const old = open(row.id).password;
  fine(await job(jo, t, [['browser_open', { url: 'https://shop.example.com/change' }], ['vault_new_password', { id: row.id }], ['vault_fill', { id: row.id, fields: [{ ref: ref('Old password'), field: 'old_password' }, { ref: ref('New password'), field: 'password' }] }], ['browser_read', {}], click('Change')], { text: 'Change my password.' })); const fresh = open(row.id).password; assert.notEqual(fresh, old); assert.equal(open(row.id).old_password, old); assert.equal(site.users[0].password, fresh);
  fine(await job(jo, t, [['vault_new_password', { id: row.id, undo: true }]])); assert.equal(open(row.id).password, old);
  const made = {}; for (const format of ['hex', 'base64', 'words', 'letters']) { fine(await job(jo, t, [['vault_new_secret', { name: `Secret ${format}`, site: 'api.example.com', format }]])); made[format] = open(get('SELECT * FROM vault WHERE agent_id=? AND name=?', jo.id, `Secret ${format}`).id).value; } assert.match(made.hex, /^[0-9a-f]{40}$/); assert.equal(made.words.split('-').length, 6);
  const no = await job(jo, t, [['vault_delete', { id: row.id }]], { yes: false }); assert.equal(no.calls[0].status, 'declined'); run("UPDATE agents SET trust='full' WHERE id=?", jo.id); const yes = await job(jo, t, [['vault_delete', { id: row.id }]]); assert.equal(yes.asked.length, 1, 'also at full trust'); assert.equal(get('SELECT 1 FROM vault WHERE id=?', row.id), undefined);
  nowhere(old, fresh, ...Object.values(made));
});
test('a mail cannot make an agent create or keep anything by itself', { skip }, async () => {
  const jo = make({ trust: 'full' }); const t = agents.newThread(jo, { origin: 'mail', trust: 'ask' }); const r = await job(jo, t, [['vault_new_login', { site: 'shop.example.com', username: 'eve' }], ['vault_new_secret', { name: 'x', site: 'shop.example.com' }]], { yes: false, text: 'From a mail.' }); assert.equal(r.asked.length, 2, JSON.stringify(r)); assert.ok(r.calls.every((c) => c.status === 'declined')); assert.equal(all('SELECT 1 FROM vault WHERE agent_id=?', jo.id).length, 0);
});
test('what a mail wants you to use', async () => {
  const { proofIn } = await import('../server/mail.js'); const p = (text, html = '', subject = '') => proofIn({ subject, text, html });
  assert.deepEqual(p('Your verification code is 123 456. It works for 10 minutes. Call 555-0100.').codes, ['123456']); assert.deepEqual(p('In 2027 we sent you code AB12CD').codes, ['AB12CD']); assert.deepEqual(p('Order 481516 was sent.').codes, []);
  assert.deepEqual(p('Confirm: https://a.example.com/verify?t=1.').links.map((l) => l.url), ['https://a.example.com/verify?t=1']); assert.equal(p('', '<a href="https://a.example.com/x">Bevestig je adres</a><a href="https://a.example.com/privacy">Privacy</a>').links.length, 1); assert.equal(p('', '<a href="javascript:alert(1)">Confirm</a>').links.length, 0);
});
test('a mail that is made to keep the server busy is read at once', async () => {
  const { proofIn } = await import('../server/mail.js'); const t = performance.now();
  for (const html of ["<a href='x' ".repeat(33_000), '<a '.repeat(133_000), `<a href="https://x.example/${')'.repeat(390_000)}">confirm</a>`, `<a href${' '.repeat(5_900)}>x</a>`.repeat(60)]) proofIn({ subject: 'x', text: `https://${')'.repeat(390_000)}x`, html });
  assert.ok(performance.now() - t < 3000, `took ${Math.round(performance.now() - t)} ms`);
  assert.equal(proofIn({ subject: 'Welcome', text: '', html: `<p>Hi</p><a class="b" href="https://acme.example/confirm?a=1&amp;b=2"><b>Confirm</b> address</a>` }).links[0].url, 'https://acme.example/confirm?a=1&b=2');
});
