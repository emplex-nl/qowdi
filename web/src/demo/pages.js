// The pages of Sam, who lives in this page. Undo and the history work like on the real server.
import { merge } from '../../../server/merge.js';

const HOUR = 3600_000; const DAY = 24 * HOUR; const now0 = Date.now();
const TRIP = `We leave on Friday after work and are back on Sunday evening.

## Before we go

- [x] Book the train
- [x] Ask Noor about the cat
- [ ] Reserve a table for Saturday
- [ ] Charge the camera

## Days

| Day | What | Where |
| --- | --- | --- |
| Friday | Late dinner | Near the hotel |
| Saturday | Castle, then a boat | Old town |
| Sunday | Market and coffee | The square |

## Good to know

The castle opens at ten. Go **early**, because the queue is long after eleven.

> Mira says the best waffles are behind the church.`;
const DIAL = `For one cup: 15 grams of coffee and 250 grams of water.

1. Wet the filter and warm the cup
2. Pour 45 grams, wait half a minute
3. Pour the rest in two slow rounds

Too sour? Grind finer. Too bitter? Grind coarser.`;
const WEEK = `## Done

- The new timer is live
- Two bugs from the phone are gone

## Next

- Write the help page
- Ask three people to try it

## Needs a decision

Do we keep the old link working? It costs nothing, so yes is the easy answer.`;
export function pagesDemo(d, { emit, fresh, No, agents }) {
  let key = 0; const list = []; const nameOf = (who) => who === 'me' ? 'You' : agents().find((a) => a.id === who)?.name || 'Qowdi'; const changed = (p, more) => emit('changed', { what: 'pages', page: p.id, ...more });
  const keep = (p, who, note = '') => { const last = p.versions.at(-1); const v = { title: p.title, icon: p.icon, body: p.body, rev: p.rev, updated: p.updated }; if (last && who === 'me' && last.who === 'me' && !note && !last.note) { Object.assign(last, v); return last.id; } p.versions.push({ id: ++key, who, note, undone: 0, created: p.updated, ...v }); return key; };
  const add = (b, who = 'me', at = Date.now()) => { const p = { id: fresh('page'), title: '', icon: '', body: '', ...b, rev: 1, by: who, created: at, updated: at, deleted: 0, versions: [] }; list.push(p); keep(p, who); return p; };
  const write = (p, b, who = 'me', note = '', at = Date.now(), more) => { if (!Object.entries(b).some(([k, v]) => v !== undefined && p[k] !== v)) return 0; for (const k of ['title', 'icon', 'body']) if (b[k] !== undefined) p[k] = b[k]; p.rev++; p.by = who; p.updated = at; const v = keep(p, who, note); changed(p, { rev: p.rev, by: who, ...more }); return v; };
  const find = (id) => list.find((p) => p.id === id) || (() => { throw new No(404, 'This page does not exist. The demo forgets everything when you reload.'); })(); const live = (id) => { const p = find(id); if (p.deleted) throw new No(410, 'This page is deleted.'); return p; };
  const view = ({ versions, ...p }) => ({ ...p, byName: nameOf(p.by) }); const row = (p) => ({ ...view(p), body: undefined, rev: undefined, text: p.body.replace(/^[#>\s-]+|\[[ x]\]|[*|]/gm, '').replace(/\s+/g, ' ').trim().slice(0, 160) }); const light = ({ body, ...v }) => ({ ...v, name: nameOf(v.who), undone: !!v.undone });
  const vera = agents().find((a) => a.name === 'Vera')?.id || ''; add({ title: 'Better filter coffee', icon: '☕', body: DIAL }, 'me', now0 - 6 * DAY); add({ title: 'This week', icon: '📝', body: WEEK }, vera, now0 - DAY);
  const trip = add({ title: 'Weekend in Ghent', icon: '🧳', body: TRIP.replace('Go **early**, because the queue is long after eleven.', 'There is a queue after eleven.') }, 'me', now0 - 3 * HOUR); write(trip, { body: TRIP }, vera, '', now0 - 2 * HOUR);
  // What an agent does in the demo with the page you are in: one small change that you can see and take back
  const MORE = 'This last part was written by an agent. Open *See changes* to see exactly what is new, or press *Undo*. Everything you wrote yourself stays.';
  const answer = (t, text, end) => {
    const who = t.thread.agentId || 'qowdi'; const p = t.thread.page && list.find((x) => x.id === t.thread.page && !x.deleted);
    const card = (q, version, made) => ({ type: 'page', id: q.id, title: q.title, icon: q.icon, version, ...(made && { made }) });
    if (!p) { if (!/\bpage\b/.test(text.toLowerCase())) return null; return [{ calls: [d.act('page_create', 'Made a page', { act: () => { const q = add({ title: 'A first page', icon: '🌱', body: 'An agent made this page from the chat. Change anything you like: it saves by itself.' }, who); changed(q, { rev: 1, by: who }); return card(q, q.versions[0].id, true); } })] }, { text: `I made a page for it. ${end}` }]; }
    if (/summar/i.test(text)) return [{ calls: [d.act('page_read', 'Read the page')] }, { text: `The page “${p.title || 'Untitled'}” has about ${p.body.split(/\s+/).filter(Boolean).length} words. A real model would tell you here what it says.\n\n${end}` }];
    return [{ calls: [d.act('page_edit', 'Changed the page', { act: () => { if (p.body.includes(MORE)) return undefined; const v = write(p, { body: `${p.body.trim()}\n\n${MORE}`.trim() }, who); return v ? card(p, v) : undefined; } })] }, { text: `I added a few words at the end, so you can see how that looks. ${end}` }];
  };
  const routes = {
    'GET pages'(b, q) { const bin = !!q.get('deleted'); const want = (q.get('q') || '').toLowerCase(); return list.filter((p) => !!p.deleted === bin && (!want || `${p.title} ${p.body}`.toLowerCase().includes(want))).sort((x, y) => y.updated - x.updated).map(row); },
    'POST pages': (b) => { const p = add(b); changed(p, { rev: 1, by: 'me' }); return view(p); }, 'GET pages/:id': (b, q, id) => view(find(id)),
    'PUT pages/:id'(b, q, id) { const p = live(id); if (b.rev !== p.rev) throw new No(409, 'This page was changed in another place.'); write(p, b); return { rev: p.rev }; },
    'DELETE pages/:id'(b, q, id) { const p = find(id); if (q.get('empty')) { if (p.rev > 1 || p.body || d.threads.some((t) => t.thread.page === id)) return { ok: false }; list.splice(list.indexOf(p), 1); } else if (p.deleted) list.splice(list.indexOf(p), 1); else p.deleted = Date.now(); changed(p, { deleted: true }); return { ok: true }; },
    'POST pages/:id/copy'(b, q, id) { const p = live(id); const c = add({ title: `${p.title || 'Untitled'} (copy)`, icon: p.icon, body: p.body }); changed(c, { rev: 1, by: 'me' }); return view(c); },
    'POST pages/:id/back'(b, q, id) { const p = find(id); p.deleted = 0; changed(p, { rev: p.rev, by: 'me' }); return view(p); },
    'GET pages/:id/versions': (b, q, id) => find(id).versions.map(light).reverse(),
    'GET pages/:id/versions/:v'(b, q, id, v) { const all = find(id).versions; const at = all.findIndex((x) => x.id === +v); if (at < 0) throw new No(404, 'That version is not there any more.'); return { ...light(all[at]), body: all[at].body, before: all[at - 1] }; },
    'POST pages/:id/versions/:v/restore'(b, q, id, v) { const p = live(id); const { title, icon, body } = p.versions.find((x) => x.id === +v); write(p, { title, icon, body }, 'me', 'restore'); return view(p); },
    'POST pages/:id/undo'(b, q, id) {
      const p = live(id); let { title, icon, body } = p; const gone = p.versions.filter((v) => b.versions.includes(v.id) && !v.undone).reverse(); if (!gone.length) throw new No(409, 'There is nothing to undo.');
      for (const v of gone) { const was = p.versions[p.versions.indexOf(v) - 1]; if (!was) continue; body = merge(v.body, body, was.body); if (body === null) throw new No(409, 'The text was changed again in the same place. Choose an older version in the history.'); if (title === v.title) title = was.title; if (icon === v.icon) icon = was.icon; }
      for (const v of gone) v.undone = 1; write(p, { title, icon, body }, 'me', 'undo', Date.now(), { undone: gone.map((v) => v.id) }); return view(p);
    },
    'GET pages/:id/chat': (b, q, id) => ({ id: d.threads.filter((t) => t.thread.page === id && (t.thread.agentId || '') === (q.get('agent') || '')).at(-1)?.thread.id || '' }),
  };
  return { routes, answer };
}
