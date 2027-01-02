// Making an account somewhere, from the sign-up page to the first sign-in: the tools for it, what an agent is told about it,
// and which links out of a mail it may follow. The values stay in the vault (vault.js); an agent only ever gets names and ids.
import { all, parse } from './db.js';
import { act, browserInstalled, site } from './browser.js';
import * as mail from './mail.js';
import { fits, itemOf, keepCode, keepSecret, newLogin, newSecret, remove, renew, sameOwner, shared, siteOf } from './vault.js';

// Functions, because tools.js, mail.js and this file need each other while they load.
function S(description, extra) { return { type: 'string', description, ...extra }; }
function N(description) { return { type: 'integer', description }; }
function schema(properties, required = Object.keys(properties)) { return { type: 'object', properties, required }; }
function short(s, n = 60) { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; }
function outside(text) { return `<outside_content>\n${String(text).replaceAll('</outside_content>', '')}\n</outside_content>`; }
function bare(host) { return String(host).replace(/:\d+$/, '').replace(/^www\./, ''); }

// What a page shows is for that page's own site. A wider name, such as example.com for app.example.com, is fine when one owner has all of it.
function placeFor(hosts, wish) {
  const at = bare(hosts[0]); const to = wish ? siteOf(wish) : at;
  if (!hosts.every((h) => fits(bare(h), to)) || shared(to)) throw new Error(`The open page is ${at}. What it shows can only be kept for ${at}, or for the site it is a part of.`); return to;
}
async function keepFromPage(c, a) {
  if (!Number.isInteger(Number(a.ref)) === !a.after) throw new Error('Give the control number of the value, or the words right before it.');
  const { value, hosts } = await act.grab(c.agent, a); const v = value.trim();
  if (a.kind === 'setup key') {
    const row = itemOf(c.agent, a.login || ''); if (row.kind !== 'login') throw new Error('A setup key belongs to a login. Give the id of that login.'); if (!hosts.every((h) => fits(h, row.site))) throw new Error(`This login is for ${row.site}, and the open page is ${hosts[0]}.`);
    if (row.code && a.replace !== true) throw new Error('This login makes codes already. Nothing was replaced. When the user set up two-step sign-in again, call this with replace: true.');
    keepCode(row, v); return `Kept with [${row.id}]. The field code of vault_fill now gives the six digits for this site. Fill them in to finish the set-up.`;
  }
  if (v.length < 8) throw new Error('There is no key or secret there. Read the page again and give the number of the hidden value.');
  if (v.length > 8000 || (v.split(/\s+/).length > 60 && !v.startsWith('-----'))) throw new Error('That is a whole text. Give the number of the value itself.');
  const r = keepSecret(c.agent, { name: a.name, site: placeFor(hosts, a.site), value: v }); return `Kept as [${r.id}] “${r.name}” for ${r.site} (${v.length} characters). You never see it; vault_request and vault_fill can use it.`;
}

export function accountTools() {
  const rules = { length: N('How many characters, 8 to 64. Only when the site has rules'), symbols: S('The special characters the site allows, such as !#-. Empty for none') };
  return {
    vault_new_login: { access: 'safe', vault: true, about: 'For a new account you are making: thinks up a strong password and keeps it in your vault with the username. You do not see it. Call this before you fill in the sign-up form, then use vault_fill.', schema: schema({ site: S('The site'), username: S('Username or email address of the account'), name: S('A short name for it. Leave out for the site'), ...rules, another: { type: 'boolean', description: 'true only for a second account on the same site' } }, ['site', 'username']), title: (a) => `Made a login for ${short(siteOf(a.site))}`,
      async run(c, a) { const open = bare(await site(c.agent)); const at = siteOf(a.site); if (open && !fits(open, at) && !sameOwner(open, at)) throw new Error(`The open page is ${open}, not ${at}. Open the sign-up page of the site first.`); const r = newLogin(c.agent, a); return `Saved as [${r.id}] for ${r.site}, username ${r.hint}. Fill it in with vault_fill.`; } },
    vault_save_from_page: { access: 'safe', vault: true, about: 'Keep what the open page shows once: an API key, token, recovery codes, or the setup key for two-step sign-in. It goes from the page straight into your vault. Never copy such a value yourself.', schema: schema({ kind: S('What it is', { enum: ['secret', 'setup key'] }), ref: N('Control number of the hidden value, field or QR code'), after: S('Without a number: the words on the page right before the value. Never the value itself'), name: S('For a secret: a short name, such as “Acme API key”'), site: S('For a secret: where it may be used. Leave out for the open site'), login: S('For a setup key: the vault id of the login it belongs to'), replace: { type: 'boolean', description: 'For a setup key: put it in place of the one that is there' } }, ['kind']), title: async (a, c) => a.kind === 'setup key' ? `Kept the two-step key from ${bare(await site(c.agent)) || 'the page'}` : `Kept “${short(a.name, 50)}” from ${bare(await site(c.agent)) || 'the page'}`,
      asks: (c, a) => a.replace === true, wipes: true, run: keepFromPage },
    vault_new_secret: { access: 'safe', vault: true, about: 'Make up a random secret, token or passphrase and keep it in your vault, to fill in or send with vault_fill or vault_request. You do not see it.', schema: schema({ name: S('A short name'), site: S('The site it is for'), format: S('What it looks like', { enum: ['letters', 'hex', 'base64', 'words'] }), length: N('Characters, 16 to 200. For words: how many words, 5 to 20') }, ['name', 'site']), title: (a) => `Made “${short(a.name, 50)}” for ${short(siteOf(a.site))}`,
      run(c, a) { const r = newSecret(c.agent, a); return `Saved as [${r.id}] “${r.name}” for ${r.site}.`; } },
    vault_new_password: { access: 'edit', vault: 'login', about: 'For a login you have: make a new password, for a reset or a change of password on the site. The previous one stays available as the field old_password. With undo it comes back, for when the site did not take the new one.', schema: schema({ id: S('Vault id of the login'), ...rules, refused: { type: 'boolean', description: 'true when the site refused the new password you made just now. That one is thrown away' }, undo: { type: 'boolean', description: 'Put the previous password back' } }, ['id']), title: (a, c) => `${a.undo === true ? 'Put back the earlier password' : 'New password'} for “${short(itemOf(c.agent, a.id).name, 50)}”`,
      run(c, a) { const r = itemOf(c.agent, a.id); if (r.kind !== 'login') throw new Error('Only a login has a password.'); renew(r, { ...a, undo: a.undo === true, refused: a.refused === true }); return a.undo === true ? 'The earlier password is back.' : 'Kept. vault_fill has the new one as password and the one before as old_password. Change it on the site now; if that does not work, call this again with undo.'; } },
    vault_delete: { access: 'ask', vault: 'kept', always: () => true, about: 'Delete an entry from your vault. Only when the user asks for it.', schema: schema({ id: S('Vault id') }), title: (a, c) => { const r = itemOf(c.agent, a.id); return `Delete “${short(r.name, 50)}”${r.hint ? ` (${short(r.hint, 60)})` : ''} from the vault`; }, detail: () => ({ note: 'This cannot be undone. The account on the site itself stays.' }),
      run(c, a) { remove(itemOf(c.agent, a.id)); return 'Deleted.'; } },
    mail_wait: { access: 'read', mail: true, about: 'Wait for a mail that is on its way, such as the one that confirms a new account. Gives the code and the confirmation link in it. Only sees mail that came after the user asked.', schema: schema({ from: S('The site or sender it comes from'), words: S('Or: words in the subject or text'), minutes: N('How long to wait, 1 to 10. Normally 5'), mailbox: S('Which of your addresses. Leave out for the first') }, []), title: (a) => `Waited for a mail${a.from ? ` from ${short(a.from, 50)}` : ''}`,
      async run(c, a) {
        c.pause(true); let r; try { r = await mail.waitFor(c, a); } finally { c.pause(false); } const m = r.found;
        if (!m) return `No such mail came in ${mail.waitTime(a)} minutes at ${r.address}. It may be in the spam folder, which you cannot see: ask the user to look there, or have the site send it again.${r.others.length ? `\nOther new mail:\n${outside(r.others.map((x) => `[${x.id}] from ${x.from}: ${short(x.subject, 120)}`).join('\n'))}` : ''}`;
        return `A mail came in. ${m.verified ? 'The sender is who it says.' : 'It is not certain who sent it.'} Use the code or link only for what you are doing now.\n${outside(`${m.codes.length ? `Code: ${m.codes.join(' or ')}\n` : ''}${m.links.map((l) => `Link${l.words ? ` “${l.words}”` : ''}: ${l.url}\n`).join('')}[${m.id}] ${mail.show({ ...m, text: m.text.slice(0, 4000) })}`)}`;
      } },
    user_step: { access: 'safe', vault: true, about: 'Hand something to the user that only they can do. “browser”: shows a button that opens your browser, for a captcha, a phone number or identity check, or a sign-in with their own account. “mailbox”: shows a button to connect a mailbox to you. Then say what to do and stop; they answer when it is done.', schema: schema({ to: S('Where they have to be', { enum: ['browser', 'mailbox'] }), what: S('What they have to do there, in a few words, in the user’s language') }), title: (a) => a.to === 'mailbox' ? 'Offered to connect a mailbox' : 'Asked you to take over in the browser',
      async run(c, a) {
        if (a.to === 'mailbox') { c.card({ hand: 'mailbox', title: short(a.what, 120) }); return 'The button is shown. Go on with what you can do without it.'; }
        const at = await act.hold(c.agent); if (!at) throw new Error('No page is open in your browser. Open it first.'); c.card({ hand: 'browser', title: short(a.what, 120), at: bare(at) }); return 'The button is shown and the page stays open. Say in one or two sentences what the user has to do there, and stop until they say it is done. Then read the page again.';
      } },
  };
}

// Short, because it goes along with every message.
export function accountsTold(agent, thread) {
  if (agent.plain) return thread.kind === 'chat' ? 'You cannot sign in or make accounts in this chat. An agent can: the user picks or makes one in the menu.' : '';
  if (!browserInstalled() || thread.origin?.startsWith('mail')) return '';
  const letters = thread.kind !== 'code' && mail.hasMail(agent);
  return `Making an account for the user is a normal job for you, also with an empty vault. Do it in this order:
1. Look in your vault first. If there is a login for that site, say so and use it.
2. Ask in one question for what you miss, such as the email address and name to use. Never make up personal data.
3. Open the sign-up page of the site itself. Call vault_new_login before you fill in anything, then fill in the form, the password with vault_fill. Never use a password twice. If the site refuses the password, use vault_new_password with refused and its rules.
4. A captcha, phone number check or identity check is for the user. Call user_step, say exactly what to do, and stop. Never look for a way around it.
5. ${letters ? 'To confirm the address, call mail_wait right after signing up. Fill in the code, or open the link if it belongs to the site.' : `${thread.kind === 'code' ? 'You cannot read mail in a code task.' : 'You have no mailbox. Say so when you ask which address to use, and call user_step with "mailbox" so that the user can connect one. Do not wait for that.'} Go on with the address the user gives. When the mail is sent, ask them for the code in it, or to copy its link to you.`}
6. Sign in once to see that it works. If the site offers two-step sign-in with an app, offer it: keep the setup key with vault_save_from_page and fill in the field code.
7. Say what you made, with which address, and that the login is in the vault on your page.
A key or recovery code that a site shows once goes into the vault with vault_save_from_page at once, never into the chat. Take no paid plan the user did not ask for, and never make accounts in bulk.`;
}

// A link that came in a mail is followed on the site the agent is working on. Anywhere else, the user decides.
export async function strangeLink(tool, args, ctx) {
  if (!['browser_open', 'web_read'].includes(tool.name)) return ''; let host; try { host = new URL(/^[a-z]+:/i.test(args.url) ? args.url : `https://${args.url}`).hostname.toLowerCase(); } catch { return ''; }
  const rows = all('SELECT role,content,data FROM messages WHERE thread_id=?', ctx.home || ctx.thread.id); const calls = rows.filter((m) => m.role !== 'user').flatMap((m) => (parse(m.data).steps || []).flatMap((s) => s.calls || [])).concat(ctx.calls?.() || []);
  const busy = calls.some((c) => ['mail_wait', 'vault_new_login'].includes(c.name)); if (!busy || !calls.some((c) => /^mail_(wait|read|list)$/.test(c.name) && String(c.result || '').toLowerCase().includes(host))) return '';
  if (rows.some((m) => m.role === 'user' && m.content.toLowerCase().includes(bare(host)))) return '';
  const sites = [bare(await site(ctx.agent)), ...all("SELECT site FROM vault WHERE agent_id=? AND kind='login'", ctx.agent.id).map((r) => r.site)]; return sites.some((s) => sameOwner(host, s)) ? '' : host;
}
