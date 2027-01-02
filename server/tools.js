// What an agent can do. `access` decides who has to agree:
//   read  - looks something up, always allowed
//   safe  - changes only Qowdi's own things (memory, pictures, plans), always allowed
//   edit  - changes files in a project, or acts on a website; asks unless the agent is trusted with it
//   always - spends the user's money; asks every time, whatever was agreed before
//   ask   - reaches this computer or the outside world; asks every time, except in "full access"
import { all, get, id, insert, now, parse, run } from './db.js';
import { accountTools } from './accounts.js';
import { appOf, faultsOf, start, stop } from './apps.js';
import { act, browserInstalled, label, paying, placeOf, site } from './browser.js';
import { readUserTab, userTab } from './tabs.js';
import { look } from './check.js';
import { config, dir } from './config.js';
import { emit } from './bus.js';
import { hands } from './devices.js';
import { textOf } from './documents.js';
import { saveFile } from './files.js';
import { fileFor, fileTools } from './agentfiles.js';
import { makerTools, mayMake } from './agents.js';
import { boardTools } from './board.js';
import { ownFreedom, teamTools } from './team.js';
import { hasPlugin } from './plugins.js';
import * as mail from './mail.js';
import { callTool, slug } from './mcp.js';
import { readCapped, safeFetch } from './net.js';
import { appleScript } from './shell.js';
import { describe } from './schedule.js';
import { cardOf, plan, stopItem } from './watching.js';
import { make } from './studio.js';
import { calendarTools } from './calendar.js';
import { able } from './uses.js';
import { fieldsOf, fits, itemOf, put, values } from './vault.js';
import { taskTools } from './tasks.js';

const S = (description, extra) => ({ type: 'string', description, ...extra });
const N = (description) => ({ type: 'integer', description });
const schema = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const short = (s, n = 80) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const outside = (text) => `<outside_content>\n${String(text).replaceAll('</outside_content>', '')}\n</outside_content>`;
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
const DROP = new Set(['script', 'style', 'noscript', 'svg', 'nav', 'footer', 'header', 'form']);
const BREAK = new Set(['br', '/p', '/div', '/li', '/tr', '/h1', '/h2', '/h3', '/h4', '/h5', '/h6']);
// One pass from start to end, so a page made to be slow cannot hold up the server.
export function plain(html) {
  const low = html.toLowerCase(); const unclosed = new Set(); let out = ''; let i = 0;
  while (i < html.length) {
    const at = html.indexOf('<', i); if (at < 0) { out += html.slice(i); break; }
    out += html.slice(i, at);
    if (html.startsWith('<!--', at)) { const end = html.indexOf('-->', at + 4); if (end < 0) break; i = end + 3; continue; }
    const name = /^(?:[!?]|\/?[a-z][a-z0-9]*)/.exec(low.slice(at + 1, at + 20))?.[0]; if (!name) { out += '<'; i = at + 1; continue; }
    const end = html.indexOf('>', at); if (end < 0) break;
    i = end + 1; out += BREAK.has(name) ? '\n' : ' ';
    if (DROP.has(name) && !unclosed.has(name)) { const close = low.indexOf(`</${name}>`, i); if (close < 0) unclosed.add(name); else i = close + name.length + 3; }
  }
  return out.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{1,10});/gi, (m, e) => entities[e] ?? (e[0] === '#' ? String.fromCodePoint(Math.min(0x10ffff, /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) || 32) : m))
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim();
}
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

// Search without an account. DuckDuckGo pauses a computer that searches a lot: leave it alone for ten minutes and use Wikipedia's own search until then.
let resting = 0;
const results = (hits) => hits.slice(0, 8).map((h) => h.map((x, i) => (i === 1 ? x : plain(x || ''))).join('\n')).join('\n\n');
async function search(query) {
  const q = encodeURIComponent(query); let hits = [];
  if (Date.now() > resting) {
    const r = await safeFetch(`https://html.duckduckgo.com/html/?q=${q}`, { headers: { 'User-Agent': UA } }); const html = (await readCapped(r)).toString();
    if (r.status !== 200) resting = Date.now() + 600_000;
    for (const m of html.matchAll(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]*class="result__a"|$)/g)) {
      let url = m[1].replaceAll('&amp;', '&'); const to = /[?&]uddg=([^&]+)/.exec(url)?.[1]; if (to) url = decodeURIComponent(to);
      if (url.startsWith('http') && !url.includes('duckduckgo.com/y.js')) hits.push([m[2], url, /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(m[3])?.[1]]);
    }
    if (hits.length) return results(hits);
  }
  const d = JSON.parse((await readCapped(await safeFetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=5&srsearch=${q}`, { headers: { 'User-Agent': 'Qowdi (self-hosted assistant)' } }))).toString());
  hits = (d.query?.search || []).map((x) => [x.title, `https://en.wikipedia.org/?curid=${x.pageid}`, x.snippet]);
  const why = Date.now() < resting ? 'Web search is pausing this computer for a few minutes. More searches will not help now.' : 'The web search found nothing.';
  if (!hits.length) throw new Error(`${why} Open a site you know in the browser, or tell the user you could not check this.`);
  return `${why} These are from Wikipedia only; use them only if they fit the question.\n\n${results(hits)}`;
}

const WHEN = { kind: S('once, every so many minutes, or daily at a time', { enum: ['once', 'every', 'daily'] }), at: S('For once: local date and time, 2030-05-01T09:00'), minutes: N('For every: minutes in between. For once: in how many minutes from now'), time: S('For daily: 08:30'), days: { type: 'array', items: { type: 'integer' }, description: 'For daily: 0 is Sunday. Leave out for every day' } };
// What a yes was given for: this control on this site. If it is something else by then, the yes does not count.
const onPage = async (a, c) => `${await site(c.agent)} ${await label(c.agent, a.ref)}`;
const wanted = (a) => { const l = Array.isArray(a.fields) ? a.fields.filter((f) => f && Number.isInteger(Number(f.ref)) && f.field) : []; if (!l.length || l.length > 10) throw new Error('Say which fields to fill.'); return l.map((f) => ({ ref: Number(f.ref), field: String(f.field) })); };
const decodeBraces = (u) => String(u).replace(/%7B%7B\s*(\w+)\s*%7D%7D/gi, '{{$1}}');
export const TOOLS = {
  web_search: { access: 'read', about: 'Search the web. Returns titles, addresses and short texts.', schema: schema({ query: S('What to search for') }), title: (a) => `Searched for “${short(a.query)}”`,
    run: async (c, a) => outside(await search(String(a.query).slice(0, 300))) },
  web_read: { access: 'read', about: 'Read one web page as plain text. The first choice for reading a page.', schema: schema({ url: S('Full address') }), title: (a) => `Read ${short(a.url)}`,
    async run(c, a) { const r = await safeFetch(a.url, { headers: { 'User-Agent': UA, Accept: 'text/html,text/plain,application/json' } }); if ([401, 402, 403, 429].includes(r.status)) throw new Error('This site does not let agents read it. Use the search result or another site.'); if (!r.ok) throw new Error(`The page answered with ${r.status}.`); const t = (await readCapped(r)).toString(); return outside(((r.headers.get('content-type') || '').includes('html') ? plain(t) : t).slice(0, 14_000)); } },
  read_attachment: { access: 'read', about: 'Read more of a long file the user attached, or find words in it. Returns up to 14000 characters.', schema: schema({ file_id: S('The file id'), from: N('Start at this character'), find: S('Or: words to look for') }, ['file_id']), title: (a, c) => `Read ${short(fileFor(c.agent, a.file_id)?.name || 'a file')}`,
    async run(c, a) {
      const f = fileFor(c.agent, a.file_id); if (!f) throw new Error('There is no such file.'); const t = await textOf(f); if (!t) throw new Error('This file has no text that can be read.');
      if (a.find) { const low = t.toLowerCase(); const q = String(a.find).toLowerCase(); const out = []; for (let i = low.indexOf(q); q && i >= 0 && out.length < 12; i = low.indexOf(q, i + 600)) out.push(`At ${i}: …${t.slice(Math.max(0, i - 300), i + 700)}…`); return outside(out.join('\n\n') || 'Nothing found.'); }
      const at = Math.max(0, Math.floor(Number(a.from) || 0)); return outside(`Characters ${at} to ${Math.min(t.length, at + 14_000)} of ${t.length}:\n${t.slice(at, at + 14_000)}`);
    } },
  browser_open: { access: 'read', about: 'Open a page in your own browser. The user can watch. Returns text and numbered controls.', schema: schema({ url: S('Address') }), title: (a) => `Opened ${short(a.url)}`, run: async (c, a) => outside(await act.open(c.agent, a)) },
  browser_read: { access: 'read', about: 'Read the page that is open in your browser again.', schema: schema({}), title: () => 'Read the open page', run: async (c) => outside(await act.read(c.agent)) },
  browser_user_tab: { access: 'always', about: 'Look at the page the user opened themselves in the browser panel next to this chat. Only when the user asks about that page. They confirm it each time.', schema: schema({}), title: (a, c) => { const t = userTab(c.agent); return t ? `Look at your tab “${short(t.title || t.url, 60)}”` : 'Look at your tab'; }, still: async (a, c) => { const t = userTab(c.agent); return t ? `${t.id} ${t.url}` : ''; }, detail: (a, c) => ({ note: userTab(c.agent)?.url || '' }),
    async run(c) { const t = userTab(c.agent); if (!t) throw new Error('The user has no page open.'); return outside(await readUserTab(c.agent, t.id)); } },
  browser_scroll: { access: 'read', about: 'Scroll the open page.', schema: schema({ down: { type: 'boolean', description: 'false scrolls up' } }), title: () => 'Scrolled', run: async (c, a) => outside(await act.scroll(c.agent, a)) },
  browser_click: { access: 'edit', about: 'Click a numbered control on the open page.', schema: schema({ ref: N('Control number'), purpose: S('Why, in a few words') }), title: async (a, c) => `Click “${await label(c.agent, a.ref) || a.ref}” on ${await site(c.agent) || 'the page'}`, still: onPage, always: (c) => paying(c.agent), scope: async (c) => `browser@${await site(c.agent)}`, run: async (c, a) => outside(await act.click(c.agent, a)) },
  browser_type: { access: 'edit', about: 'Fill a numbered field on the open page. Never type passwords or card numbers; use vault_fill for those.', schema: schema({ ref: N('Control number'), text: S('Text, or the option to pick'), submit: { type: 'boolean', description: 'Press Enter afterwards' } }, ['ref', 'text']), title: async (a, c) => `Type “${short(a.text, 60)}” on ${await site(c.agent) || 'the page'}${a.submit ? ' and send it' : ''}`, still: onPage, always: (c) => paying(c.agent), scope: async (c) => `browser@${await site(c.agent)}`, run: async (c, a) => outside(await act.type(c.agent, a)) },
  vault_fill: { access: 'edit', vault: true, about: 'Fill fields on the open page with an entry from your vault, for a sign-in or a payment. You never see the values. Read the page first for the control numbers.', schema: schema({ id: S('Vault id'), fields: { type: 'array', items: { type: 'object', properties: { ref: N('Control number'), field: S('Which value', { enum: ['username', 'password', 'code', 'old_password', 'holder', 'number', 'expiry', 'month', 'year', 'cvc', 'value'] }) }, required: ['ref', 'field'] } }, purpose: S('For a card: what is bought, from whom and the total price'), submit: { type: 'boolean', description: 'Press Enter afterwards' } }, ['id', 'fields']),
    async title(a, c) { const r = itemOf(c.agent, a.id); return r.kind === 'card' ? `Pay with ${r.name} ${r.hint} on ${await site(c.agent)}` : `Use “${short(r.name, 40)}” on ${await site(c.agent) || 'the page'}`; },
    still: async (a, c) => JSON.stringify(await Promise.all([site(c.agent), ...wanted(a).flatMap((f) => [placeOf(c.agent, f.ref), label(c.agent, f.ref)])])),
    always: (c, a) => itemOf(c.agent, a.id).kind === 'card', scope: async (c, a) => `vault@${String(a.id)}@${await site(c.agent)}`,
    async detail(a, c) { const r = itemOf(c.agent, a.id); if (r.kind === 'card' && !String(a.purpose || '').trim()) throw new Error('Say in purpose what is bought, from whom and the total price.'); const to = [...new Set(await Promise.all(wanted(a).map((f) => placeOf(c.agent, f.ref))))].filter(Boolean); return { note: `${a.purpose ? `${short(a.purpose, 300)}. ` : ''}Fills in ${wanted(a).map((f) => f.field === 'cvc' ? 'security code' : f.field.replace('_', ' ')).join(', ')} at ${to.join(' and ') || 'the page'}.` }; },
    async run(c, a) { const r = itemOf(c.agent, a.id); const list = wanted(a); const can = fieldsOf(r); for (const f of list) if (!can.includes(f.field)) throw new Error(`This entry has ${can.join(', ')}, not "${f.field}".`); const v = values(r); for (const f of list) if (!v[f.field]) throw new Error(`The ${f.field === 'cvc' ? 'security code' : f.field} is not in this entry. Ask the user to add it, or to fill it in themselves in the browser panel.`);
      return outside(await act.fill(c.agent, list.map((f) => ({ ...f, value: v[f.field] })), { allowed: (h) => r.kind === 'card' || fits(h, r.site), submit: a.submit === true, card: r.kind === 'card' })); } },
  vault_request: { access: 'edit', vault: 'site', about: 'Call the API of a service with a login or secret from your vault. Write {{value}} where the secret goes, for a login {{username}}, {{password}} or {{basic}}. Example header: Authorization: Bearer {{value}}.', schema: schema({ id: S('Vault id'), url: S('Full https address, on the site of the entry'), method: S('Method', { enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }), headers: { type: 'object', additionalProperties: { type: 'string' } }, body: S('Text or JSON to send') }, ['id', 'url']),
    title: (a, c) => `${a.method || 'GET'} ${short(a.url, 90)} with “${short(itemOf(c.agent, a.id).name, 40)}”`, scope: (c, a) => `vault@${String(a.id)}@${a.method || 'GET'}@${new URL(a.url).host}`, detail: (a) => ({ code: [`${a.method || 'GET'} ${a.url}`, ...Object.entries(a.headers || {}).map(([k, v]) => `${k}: ${v}`), ...(a.body ? ['', String(a.body)] : [])].join('\n') }),
    async run(c, a) {
      const r = itemOf(c.agent, a.id); if (r.kind === 'card') throw new Error('A card is only for paying on a page.'); if (/\{\{/.test(new URL(a.url).host)) throw new Error('The address is not right.');
      const v = values(r); const url = put(decodeBraces(a.url), v, encodeURIComponent); if (!fits(new URL(url).hostname, r.site)) throw new Error(`This vault entry is only for ${r.site}.`);
      const headers = { 'User-Agent': 'Qowdi', Accept: 'application/json, text/plain;q=0.9, */*;q=0.5' }; for (const [k, x] of Object.entries(a.headers || {})) if (/^[\w-]{1,80}$/.test(k) && !/^(host|content-length|transfer-encoding|connection)$/i.test(k)) headers[k] = put(x, v).replace(/[\r\n]/g, '');
      const text = a.body && (typeof a.body === 'string' ? a.body : JSON.stringify(a.body)); const json = text && /^\s*[[{]/.test(text); if (text && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = json ? 'application/json' : 'text/plain; charset=utf-8';
      const res = await safeFetch(url, { method: a.method || 'GET', headers, stay: true, signal: c.signal, ...(text && { body: put(text, v, json ? (x) => JSON.stringify(x).slice(1, -1) : undefined) }) }, true);
      return outside(`Status ${res.status}\n\n${(await readCapped(res)).toString().slice(0, 14_000)}`);
    } },
  ...accountTools(),
  make_image: { access: 'safe', about: 'Make a picture from a description, or change a picture from this chat by giving its file id.', schema: schema({ prompt: S('A full visual description'), shape: S('Picture shape', { enum: ['square', 'wide', 'tall'] }), edit_file_id: S('File id of a picture to change') }, ['prompt']), title: (a) => `Made a picture: ${short(a.prompt, 60)}`,
    async run(c, a) {
      const [width, height] = a.shape === 'wide' ? [1152, 864] : a.shape === 'tall' ? [864, 1152] : [1024, 1024];
      if (a.edit_file_id && !fileFor(c.agent, a.edit_file_id)?.mime.startsWith('image/')) throw new Error('That picture was not found.');
      const file = await make(c.agent.user_id, { prompt: a.prompt, ...(a.edit_file_id && { sources: [a.edit_file_id], parent: a.edit_file_id }) }, { agent: c.agent, signal: c.signal, width, height });
      c.attach(file); return `Done. The picture is already on the user's screen (file id ${file.id}). Now answer with one short, ordinary sentence about it, without a link, code or JSON.`;
    } },
  mail_list: { access: 'read', mail: true, about: 'List the newest mail in your mailbox, or search it.', schema: schema({ search: S('Words to look for, also in the text'), mailbox: S('Which of your addresses. Leave out for the first') }, []), title: (a) => a.search ? `Searched mail for ${short(a.search, 60)}` : 'Looked at the mail', run: async (c, a) => outside(await mail.list(c, a)) },
  mail_read: { access: 'read', mail: true, about: 'Read one mail.', schema: schema({ id: S('Id from mail_list'), mailbox: S('Which of your addresses') }, ['id']), title: () => 'Read a mail', run: async (c, a) => outside(mail.show(await mail.fetchMail(c, a))) },
  mail_file: { access: 'read', mail: true, about: 'Save a file that came with a mail, and read the text in it.', schema: schema({ id: S('Id of the mail'), name: S('Name of the file'), mailbox: S('Which of your addresses') }, ['id', 'name']), title: (a) => `Opened ${short(a.name, 80)}`, async run(c, a) { const { file, text } = await mail.attachment(c, a); c.attach(file); return `Saved as file id ${file.id}.${text ? `${text.length > 8000 ? ' It starts with this; read_attachment has the rest.' : ''}\n${outside(text.slice(0, 8000))}` : ' There is no text in it that can be read.'}`; } },
  mail_send: { access: 'ask', mail: true, about: 'Send a mail from your mailbox. For an answer, give reply_to and leave out the subject.', schema: schema({ to: { type: 'array', items: { type: 'string' }, description: 'Addresses. For an answer you can leave this out' }, cc: { type: 'array', items: { type: 'string' } }, subject: S('Subject'), text: S('The whole mail as plain text'), reply_to: S('Id of the mail you answer'), files: { type: 'array', items: { type: 'string' }, description: 'File ids to send along' }, mailbox: S('Which of your addresses') }, ['text']), title: async (a, c) => { const d = await mail.draft(c, a); return `Mail to ${short(d.to.join(', '), 80)}: ${short(d.subject, 80)}`; }, detail: async (a, c) => ({ code: mail.preview(await mail.draft(c, a)) }), free: (c, a) => mail.free(c, a), run: (c, a) => mail.send(c, a) },
  remember: { access: 'safe', about: 'Save one lasting fact or preference about the user. Not for passing details, and never for passwords.', schema: schema({ fact: S('One short sentence') }), title: (a) => `Remembered: ${short(a.fact)}`, run(c, a) { if (get('SELECT 1 FROM memories WHERE agent_id=? AND text=?', c.agent.id, a.fact)) return 'Already known.'; insert('memories', { id: id(), user_id: c.agent.user_id, agent_id: c.agent.id, text: String(a.fact).slice(0, 500), created: now() }); emit(c.agent.user_id, 'changed', { what: 'memories' }); return 'Saved.'; } },
  forget: { access: 'safe', about: 'Remove a saved fact, by its id from the memory list.', schema: schema({ memory_id: S('Memory id') }), title: () => 'Forgot a saved fact', run(c, a) { const r = run('DELETE FROM memories WHERE id=? AND agent_id=?', String(a.memory_id), c.agent.id); emit(c.agent.user_id, 'changed', { what: 'memories' }); return r.changes ? 'Removed.' : 'No memory has that id.'; } },
  recall: { access: 'read', about: 'Search your earlier chats with the user.', schema: schema({ words: S('One to three key words') }), title: (a) => `Looked back for “${short(a.words)}”`,
    run(c, a) { const w = String(a.words).split(/\s+/).filter(Boolean).slice(0, 3); const rows = all(`SELECT m.role,m.content,m.created FROM messages m JOIN threads t ON t.id=m.thread_id WHERE t.agent_id=? AND m.role IN('user','assistant') ${w.map(() => 'AND m.content LIKE ?').join(' ')} ORDER BY m.id DESC LIMIT 8`, c.agent.id, ...w.map((x) => `%${x}%`)); return rows.map((r) => `${new Date(r.created).toISOString().slice(0, 10)} ${r.role}: ${short(r.content, 400)}`).join('\n') || 'Nothing found.'; } },
  watch: { access: 'safe', about: 'Keep an eye on something for the user. You check it yourself on a rhythm and the user only hears about it when there is news. Use it without being asked when something will change later: a parcel, price, flight, ticket sale, match, release or answer they wait for.', schema: schema({ title: S('What you watch, in a few words, in the user\'s language'), look_for: S('What to check, where, and what counts as news. Include every detail you need later, such as names, links, dates and limits'), ...WHEN, until: S('Stop after this date, 2030-05-01'), nights: { type: 'boolean', description: 'Also check between 23:00 and 7:30' }, replaces: S('Id of an entry this changes') }, ['title', 'look_for']), title: (a) => `Keeping an eye on “${short(a.title)}”`,
    run(c, a) { const { item, same } = plan(c.agent, { ...a, prompt: a.look_for }, 'watch', c.home || c.thread.id); if (same) return `You are already watching this: [${same.id}] ${same.title}, ${describe(parse(same.rule))}. Use replaces to change it.`; c.card(cardOf(item)); return `Watching [${item.id}]: ${describe(parse(item.rule))}. First check ${new Date(item.next).toLocaleString('en-GB')}. Tell the user in one short sentence that you keep an eye on it.`; } },
  plan_later: { access: 'safe', about: 'Remind the user, or do something, at a time or on repeat. The prompt is what you will be told at that time. To check whether something changed, use watch.', schema: schema({ title: S('Short name, in the user\'s language'), prompt: S('Full instruction to yourself'), ...WHEN, replaces: S('Id of an entry this changes') }, ['title', 'prompt']), title: (a) => `Planned “${short(a.title)}”`,
    run(c, a) { const { item, same } = plan(c.agent, a, 'do', c.home || c.thread.id); if (same) return `This is already planned: [${same.id}] ${same.title}, ${describe(parse(same.rule))}. Use replaces to change it.`; c.card(cardOf(item)); return `Planned [${item.id}]: ${describe(parse(item.rule))}. First time ${new Date(item.next).toLocaleString('en-GB')}.`; } },
  stop_watching: { access: 'safe', about: 'Stop something you keep an eye on or planned, by its id from your list.', schema: schema({ id: S('Id') }), title: (a, c) => { const s = get('SELECT title FROM schedules WHERE id=? AND agent_id=?', String(a.id), c.agent.id); return s ? `Stopped “${short(s.title)}”` : 'Stopped watching'; }, run(c, a) { const s = stopItem(c.agent, a.id); return s ? `Stopped: ${s.title}.` : 'Nothing has that id.'; } },
  ...calendarTools(outside),
  ask_teammate: { access: 'safe', about: 'Give a question or small task to another agent of the user and get the answer back.', schema: schema({ name: S('Agent name'), task: S('A message that stands on its own') }), title: (a) => `Asked ${short(a.name, 40)}`, run: (c, a) => c.askTeammate(a.name, a.task) },
  use_skill: { access: 'read', about: 'Load the full instructions of a skill from your list.', schema: schema({ name: S('Skill name') }), title: (a) => `Used the skill “${short(a.name)}”`, run(c, a) { return get('SELECT instructions FROM skills WHERE user_id=? AND name=?', c.agent.user_id, String(a.name))?.instructions || 'No skill has that name.'; } },
  list_files: { access: 'read', about: 'List files in the work folder.', schema: schema({ path: S('Folder, . for all') }, []), title: (a) => `Listed ${short(a.path || 'files')}`, run: async (c, a) => (await c.on.list({ path: a.path })).join('\n') || 'The folder is empty.' },
  read_file: { access: 'read', about: 'Read a text file from the work folder, with line numbers.', schema: schema({ path: S('Path'), from_line: N('First line'), lines: N('How many lines, 400 at most') }, ['path']), title: (a) => `Read ${short(a.path)}`, async run(c, a) { const l = (await c.on.read({ path: a.path })).text.split('\n'); const f = Math.max(1, a.from_line || 1); const n = Math.min(400, a.lines || 400); return l.slice(f - 1, f - 1 + n).map((x, i) => `${f + i}\t${x.slice(0, 1000)}`).join('\n') + (l.length > f - 1 + n ? `\n[${l.length} lines in total]` : ''); } },
  search_files: { access: 'read', about: 'Find text in the files of the work folder.', schema: schema({ text: S('Exact text'), path: S('Folder') }, ['text']), title: (a) => `Searched the files for “${short(a.text)}”`, run: async (c, a) => (await c.on.search({ text: String(a.text), path: a.path })).join('\n') || 'Not found.' },
  find_files: { access: 'read', about: 'Find files in the work folder by name. Use * for any part, as in *.test.js.', schema: schema({ name: S('Part of the name or path, or a pattern with *'), path: S('Folder') }, ['name']), title: (a) => `Looked for ${short(a.name)}`, async run(c, a) {
    const want = String(a.name).trim().toLowerCase(); const like = want.includes('*') && new RegExp(`(^|/)${want.split(/\*+/).map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`); const found = (await c.on.list({ path: a.path, limit: 2000 })).filter((f) => like ? like.test(f.toLowerCase()) : f.toLowerCase().includes(want));
    return found.length ? found.slice(0, 200).join('\n') + (found.length > 200 ? `\n[${found.length} files in total]` : '') : 'No file has that name.';
  } },
  plan_steps: { access: 'safe', about: 'Show the user your plan as a checklist. Use it for work with three or more parts: once at the start, and again with the whole list each time a part is done.', schema: schema({ steps: { type: 'array', description: 'The whole plan, in order', items: { type: 'object', properties: { text: S('One part, in a few words, in the user\'s language'), state: S('Where it stands', { enum: ['todo', 'doing', 'done'] }) }, required: ['text', 'state'] } } }), title: () => 'Made a plan', run(c, a) { const l = a.steps; if (!Array.isArray(l) || !l.length || l.length > 30 || l.some((s) => typeof s?.text !== 'string')) throw new Error('Give one to thirty parts, each with text and state.'); const left = l.filter((s) => s.state !== 'done').length; return left ? `Shown. ${left} to do.` : 'Shown. Everything is done.'; } },
  write_file: { access: 'edit', about: 'Create a file or replace a whole file in the work folder.', schema: schema({ path: S('Path'), content: S('The full new content') }), title: (a) => `Write ${short(a.path)}`, scope: () => 'files', detail: async (a, c) => { whole(a.content); const f = await c.on.check({ path: a.path }); let before = ''; let note = ''; if (f.exists) try { before = (await c.on.read({ path: a.path })).text; } catch { note = 'This replaces a file that cannot be shown here.'; } return { note, diff: { path: f.path, before, after: String(a.content) } }; }, async run(c, a) { await c.on.write({ path: a.path, text: String(a.content) }); return `Wrote ${String(a.content).split('\n').length} lines.`; } },
  edit_file: { access: 'edit', about: 'Replace one exact piece of text in a file. The old text must occur once.', schema: schema({ path: S('Path'), old_text: S('Exact current text'), new_text: S('New text') }), title: (a) => `Edit ${short(a.path)}`, scope: () => 'files', detail: async (a, c) => { whole(a.old_text); whole(a.new_text); return { diff: { path: (await c.on.check({ path: a.path })).path, before: String(a.old_text), after: String(a.new_text) } }; }, async run(c, a) { const { text: t } = await c.on.read({ path: a.path }); const n = a.old_text ? t.split(a.old_text).length - 1 : 0; if (n !== 1) throw new Error(n ? `That text occurs ${n} times. Give more of it.` : 'That text is not in the file. Read it again.'); await c.on.write({ path: a.path, text: t.replace(a.old_text, () => a.new_text) }); return 'Changed.'; } },
  run_command: { access: 'ask', about: 'Run a shell command in the work folder, for tests, builds and git. Stay inside the folder unless the user asks for more.', schema: schema({ command: S('The command'), purpose: S('Why, in a few words') }), title: (a) => `Run ${short(a.command, 120)}`, detail: (a) => ({ code: a.command, note: a.purpose }), async run(c, a) { const r = await c.on.run({ command: String(a.command) }, { signal: c.signal }); return `Exit code ${r.code}\n${r.out}`; } },
  start_app: { access: 'ask', about: 'Run the app in the work folder and show it to the user in the preview. Use it for anything that keeps running, such as a dev server, and again after a crash. Leave the command out for plain HTML pages and for projects with a dev script.', schema: schema({ command: S('Only if it differs: the command that starts it. It should listen on 127.0.0.1 and the port in $PORT') }, []), title: () => 'Start the app', detail: (a) => ({ code: a.command || 'The start script of this project' }), async run(c, a) {
    const app = await start(c.thread, c.on, { command: a.command, ms: 90_000 }); const log = app.log.trim().slice(-3000);
    if (app.state === 'stopped') throw new Error(`The app did not start. ${app.why}\n${log}`);
    if (app.state === 'starting') return `The app is still starting. Look at it later with app_log.\n${log}`;
    const seen = await report(app, '/', c.signal);
    return app.root ? `The page is open in the user's preview. It shows the newest files each time it loads.\n${seen}` : `The app runs and is open in the user's preview. Here it answers on http://localhost:${app.at.port}, for checks with curl. Do not give the user this address; they use the preview.\n${seen}\n${log}`;
  } },
  check_app: { access: 'read', about: 'Open a page of the running app in a browser and get what goes wrong there: errors in the page, failed requests, build errors, and what it shows. Use it after every change to something with a screen.', schema: schema({ path: S('Page to open, / for the first') }, []), title: (a) => a.path && a.path !== '/' ? `Checked ${short(a.path, 60)} in the app` : 'Checked the app', async run(c, a) {
    const app = appOf(c.thread.id); if (!app || app.state !== 'running') throw new Error(`The app is not running. ${app?.why || ''} Start it with start_app.\n${app?.log.trim().slice(-2000) || ''}`);
    const r = await report(app, `/${String(a.path || '/').replace(/^\/+/, '')}`, c.signal); const log = app.log.trim().slice(-1500); return `${r}${log && r.startsWith(WRONG) ? `\n\nLast lines the app printed:\n${log}` : ''}`;
  } },
  app_log: { access: 'read', about: 'See if the app still runs, and the last lines it printed.', schema: schema({}), title: () => 'Read the app log', run(c) { const app = appOf(c.thread.id); return app ? `State: ${app.state}. ${app.why}\n${app.log.trim().slice(-6000) || (app.root ? 'A plain page has no log.' : 'Nothing printed yet.')}${app.faults.length ? `\n\nWhat went wrong in the user's preview:\n${faultsOf(app).map((f) => `- ${f}`).join('\n')}` : ''}` : 'The app is not running. Start it with start_app.'; } },
  stop_app: { access: 'safe', about: 'Stop the running app.', schema: schema({}), title: () => 'Stopped the app', run(c) { stop(c.thread.id); return 'Stopped.'; } },
  control_mac: { access: 'ask', mac: true, about: 'Control apps on this Mac with AppleScript: Notes, Reminders, Calendar, Music, Finder, Mail and more.', schema: schema({ script: S('AppleScript'), purpose: S('What it does, in plain words') }), title: (a) => short(a.purpose, 120) || 'Control this Mac', detail: (a) => ({ code: a.script, note: a.purpose }), async run(c, a) { const r = await appleScript(String(a.script), c.signal); return r.code ? `Failed: ${r.out}` : r.out || 'Done.'; } },
};
// What a look at the app gave, in words for the agent
export const WRONG = 'Something is wrong. Fix this and check again:';
async function report(app, path, signal) {
  const r = await look(app, path, signal).catch((e) => { if (signal?.aborted) throw e; console.error('Looking at the app failed:', e.message); return null; }); const all = [...new Set([...r?.trouble || [], ...faultsOf(app)])];
  const shows = r && outside(`${r.title ? `Title: ${r.title}\n` : ''}${r.text || '(no text)'}`);
  return `${all.length ? `${WRONG}\n${outside(all.map((x) => `- ${x}`).join('\n'))}` : r ? 'Checked in a browser: no errors.' : 'It was not checked in a browser.'}${shows ? `\nThe page shows:\n${shows}` : ''}`;
}
// The user sees every line that is about to change, so a change has to fit on the screen.
function whole(t) { if (String(t).length > 200_000) throw new Error('That change is too large to show to the user. Make it in smaller parts.'); }

const CODE = new Set(['web_search', 'web_read', 'browser_open', 'browser_read', 'browser_user_tab', 'browser_scroll', 'browser_click', 'browser_type', 'vault_fill', 'vault_request', 'vault_new_login', 'vault_save_from_page', 'vault_new_secret', 'vault_new_password', 'vault_delete', 'user_step', 'use_skill', 'ask_teammate', 'remember', 'read_attachment', 'list_files', 'read_file', 'search_files', 'find_files', 'plan_steps', 'write_file', 'edit_file', 'run_command', 'start_app', 'check_app', 'app_log', 'stop_app']);
export function toolsFor({ agent, thread, depth }) {
  const kept = new Set(agent.plain ? [] : all('SELECT DISTINCT kind FROM vault WHERE agent_id=?', agent.id).map((r) => r.kind));
  const list = Object.entries({ ...TOOLS, ...taskTools, ...fileTools, ...makerTools, ...boardTools, ...teamTools }).filter(([name, t]) =>
    (!t.mac || process.platform === 'darwin') && (!name.startsWith('browser_') || (browserInstalled() && !(agent.plain && thread.kind === 'chat') && (name !== 'browser_user_tab' || userTab(agent))))
    && (thread.kind === 'code' ? CODE.has(name) : !/^(start|stop|check)_app$|^app_log$/.test(name) && (name !== 'plan_steps' || thread.kind === 'goal')) && (!depth || !['ask_teammate', 'watch', 'plan_later', 'stop_watching'].includes(name)) && !(name === 'user_step' && (depth || thread.origin?.startsWith('mail'))) && !(name === 'plan_later' && thread.kind === 'goal' && !ownFreedom(thread, agent))
    && (!t.team || (!depth && thread.kind !== 'code' && thread.origin !== 'mail-open'))
    && (!t.board || (!depth && thread.kind !== 'code' && hasPlugin(agent.user_id, 'board')))
    && (!t.own || (!agent.plain && thread.kind !== 'code')) && (!t.maker || (!depth && mayMake(agent, thread)))
    && (!t.task || (!depth && ['chat', 'plan'].includes(thread.kind)))
    && (!t.vault || (!agent.plain && (t.vault === 'kept' ? kept.size > 0 : t.vault === 'login' ? kept.has('login') : t.vault === 'site' ? kept.has('login') || kept.has('secret') : browserInstalled())))
    && (!t.mail || (!agent.plain && mail.hasMail(agent) && (name !== 'mail_wait' || thread.origin !== 'mail-open')))
    && (!t.plugin || (!depth && thread.origin !== 'mail-open' && hasPlugin(agent.user_id, t.plugin)))
    && (name !== 'make_image' || able('image', agent))
    && (name !== 'use_skill' || get('SELECT 1 FROM skills WHERE user_id=? LIMIT 1', agent.user_id))).map(([name, t]) => ({ name, ...t }));
  for (const row of all('SELECT * FROM connectors WHERE user_id=? AND enabled=1', agent.user_id)) for (const t of parse(row.tools, [])) {
    list.push({ name: `${slug(row.name)}__${t.name}`.replace(/[^\w-]/g, '_').slice(0, 64), access: t.read && row.free ? 'read' : 'ask', ...(t.read && { scope: () => `app@${row.id}:${t.name}` }), about: `${row.name}: ${t.description}`, schema: t.schema, title: () => `${row.name}: ${t.name.replaceAll('_', ' ')}`, detail: (a) => ({ code: JSON.stringify(a, null, 2) }), run: async (c, a) => outside(await callTool(row, t.name, a)) });
  }
  return list;
}
export const asOpenAI = (list) => list.map((t) => ({ type: 'function', function: { name: t.name, description: t.about, parameters: t.schema } }));
export const workFolder = (thread, agent) => hands(thread, thread.cwd || dir('work', agent.id));
