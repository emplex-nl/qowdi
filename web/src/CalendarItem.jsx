// What you see and fill in for one thing in the calendar, and how dates and times are written there.
import { Segmented } from '@lobehub/ui';
import { useEffect, useRef, useState } from 'react';
import { addDays, atOf, isDay, number, wallOf, weekday } from '../../server/dates.js';
import { Face } from './Face.jsx';
import { agentOf, del, go, patch, post, useStore } from './lib.js';
import { Area, Btn, Choose, Do, Field, Form, Icon, Sheet, Text, Tick } from './ui.jsx';

// The page that keeps what an agent does over time
export const KEPT = '/tasks/';
export const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
// The words are English like the rest of the app; the order, the clock and the first day of the week are those of where you live.
const spot = (() => { try { return new Intl.Locale(navigator.language).maximize(); } catch { return new Intl.Locale('en-GB'); } })();
export const PLACE = (() => { try { const l = `en-${spot.region || 'GB'}`; new Intl.DateTimeFormat(l); return l; } catch { return 'en-GB'; } })();
export const HALF = /^h1/.test(new Intl.DateTimeFormat(navigator.language, { hour: 'numeric' }).resolvedOptions().hourCycle || '');
const SUNDAY = ['US', 'CA', 'MX', 'BR', 'JP', 'KR', 'TW', 'HK', 'IL', 'IN', 'ZA', 'PH', 'CO', 'PE', 'VE', 'SA'];
export const FIRST = (() => { const w = spot.getWeekInfo?.() || spot.weekInfo; return w ? w.firstDay % 7 : SUNDAY.includes(spot.region) ? 0 : 1; })();
const makers = {}; export const say = (day, o) => { const k = JSON.stringify(o); return (makers[k] ||= new Intl.DateTimeFormat(PLACE, { ...o, timeZone: 'UTC' })).format(number(day) * 86400_000); };
export const clock = (time) => { const [h, m] = time.split(':').map(Number); return HALF ? `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}` : `${h}:${String(m).padStart(2, '0')}`; };
export const today = () => wallOf(Date.now(), ZONE).slice(0, 10);
export const wall = (at) => wallOf(at, ZONE);
export const long = (day) => say(day, { weekday: 'long', day: 'numeric', month: 'long', ...(day.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) });
const near = (day) => ({ 0: 'Today', 1: 'Tomorrow', '-1': 'Yesterday' })[number(day) - number(today())];
export const whenOf = (x) => {
  if (x.allDay) return x.lastDay && x.lastDay !== x.day ? `${long(x.day)} to ${long(x.lastDay)}` : near(x.day) ? `${near(x.day)}, ${long(x.day)}` : long(x.day);
  const [a, b] = [wall(x.start), wall(x.end)]; const day = a.slice(0, 10); return `${near(day) ? `${near(day)}, ` : ''}${long(day)}, ${clock(a.slice(11))}${x.end - x.start >= 60_000 ? ` to ${b.slice(0, 10) === day ? '' : `${long(b.slice(0, 10))}, `}${clock(b.slice(11))}` : ''}`;
};
export const WORD = { event: 'Event', reminder: 'Reminder', task: 'Agent task', run: 'Done by an agent', goal: 'Long task', automation: 'Automation', card: 'Card on the board' };

const DAYS = Array.from({ length: 7 }, (_, i) => (FIRST + i) % 7); const nameOf = (d, weekdayWord = 'long') => say(addDays('2026-01-04', d), { weekday: weekdayWord });
const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
const TELL = [['none', 'No'], ['0', 'At the start'], ['5', '5 minutes before'], ['10', '10 minutes before'], ['30', '30 minutes before'], ['60', '1 hour before'], ['120', '2 hours before'], ['1440', '1 day before'], ['10080', '1 week before']];
const ALLDAY = [['none', 'No'], ['0', 'That day at 9:00'], ['1440', 'The day before at 9:00'], ['10080', 'A week before at 9:00']];
const known = (list, v) => list.some(([k]) => k === v) ? list : [...list, [v, `${v} minutes before`]];

// A day of a series: what does the change or the removal count for?
export function Which({ word, no = [], onPick, onClose }) {
  return <Sheet title={`${word} something that repeats`} onClose={onClose} width={400}><div className="which">{[['one', 'Only this one'], ['next', 'This one and all after it'], ['all', 'All of them']].filter(([k]) => !no.includes(k)).map(([k, label]) => <Do key={k} type="button" act={() => onPick(k)}>{label}</Do>)}</div></Sheet>;
}

const When2 = ({ label, day, time, set, allDay, min }) => <div className="field"><span>{label}</span><div className="cal-when"><Text type="date" aria-label={`${label}, date`} value={day} min={min} required onChange={(e) => set({ day: e.target.value })} />{!allDay && <Text type="time" aria-label={`${label}, time`} value={time} required onChange={(e) => set({ time: e.target.value })} />}</div></div>;

// New: { kind, start, end, allDay } as walls in your own zone. Change: the item and the day you opened.
export function Editor({ draft, item, seen, plan, onClose, onSaved }) {
  const me = useStore((s) => s.me); const first = useRef(null); const was = item?.repeat || null; const [which, setWhich] = useState(null);
  const [s, put] = useState(() => {
    const base = { kind: plan ? 'task' : 'event', title: '', notes: '', place: '', allDay: false, notify: 'none', every: 'never', days: [], until: '', step: 1, agentId: me.agents[0]?.id || me.plain.id, prompt: '', ...draft };
    const from = item ? seen.allDay ? seen.day : wall(seen.start) : plan ? wall(seen.start) : draft.start; const to = item ? seen.allDay ? seen.lastDay : item.end ? wall(seen.end) : '' : draft?.end || '';
    const o = { ...base, ...(item && { kind: item.kind, title: item.title, notes: item.notes, place: item.place, allDay: item.allDay, notify: item.notify === null ? 'none' : String(item.notify), ...(was && { every: was.every, step: was.step, days: was.days || [], until: was.until || '' }) }), ...(plan && { title: plan.title, prompt: plan.prompt, agentId: plan.agentId, every: plan.repeat, days: plan.days || [], until: plan.until ? wall(plan.until).slice(0, 10) : '' }) };
    const time = from.slice(11) || '09:00'; return { ...o, day: from.slice(0, 10), time, endDay: (to || from).slice(0, 10), endTime: to.slice(11) || wall(atOf(`${from.slice(0, 10)}T${time}`, ZONE) + 3600_000).slice(11), more: !!(o.notes || o.place) };
  });
  const set = (o) => put((x) => ({ ...x, ...o })); const task = s.kind === 'task'; const event = s.kind === 'event'; const fixed = !!(item || plan);
  useEffect(() => { if (matchMedia('(hover: hover)').matches) first.current?.querySelector('input, textarea')?.focus(); }, [s.kind]);
  // Moving the start keeps the length, as in any calendar.
  const setStart = (o) => put((x) => { const n = { ...x, ...o }; if (!isDay(n.day)) return n; const length = atOf(`${x.endDay}T${x.endTime}`, ZONE) - atOf(`${x.day}T${x.time}`, ZONE); if (Number.isFinite(length) && length >= 0 && n.time) { const e = wall(atOf(`${n.day}T${n.time}`, ZONE) + length); n.endDay = x.allDay ? addDays(n.day, number(x.endDay) - number(x.day)) : e.slice(0, 10); n.endTime = e.slice(11); } if (x.days.length === 1 && x.every === 'week') n.days = [weekday(n.day)]; return n; });
  const every = s.every === 'week' && s.step === 1 && same(s.days, [1, 2, 3, 4, 5]) ? 'weekdays' : s.every === 'week' && s.step === 1 && s.days.length > 1 ? 'days' : s.step > 1 ? 'own' : s.every;
  const options = [['never', 'Does not repeat'], ['day', 'Every day'], ['weekdays', 'Weekdays'], ['week', `Every ${isDay(s.day) ? nameOf(weekday(s.day)) : 'week'}`], ['days', 'On chosen days'], ...(task ? [] : [['month', 'Every month'], ['year', 'Every year']]), ...(every === 'own' ? [['own', `Every ${s.step} ${s.every}s`]] : [])];
  const setEvery = (v) => v === 'own' || set({ step: 1, every: v === 'weekdays' || v === 'days' ? 'week' : v, days: v === 'weekdays' ? [1, 2, 3, 4, 5] : v === 'days' ? [...new Set([weekday(s.day), (weekday(s.day) + 1) % 7])] : v === 'week' ? [weekday(s.day)] : [] });
  const repeat = s.every === 'never' ? null : { every: s.every, step: s.step, ...(s.every === 'week' && { days: s.days }), ...(s.until && { until: s.until }) };
  const save = async (scope) => {
    if (task) { const body = { agentId: s.agentId, title: s.title.trim(), prompt: s.prompt.trim(), at: atOf(`${s.day}T${s.time}`, ZONE), repeat: s.every === 'day' ? 'day' : s.every === 'week' ? 'week' : 'never', days: s.days, until: s.until || null, zone: ZONE }; if (!body.prompt) throw new Error('Say what has to be done.'); await (plan ? patch(`calendar/tasks/${plan.id}`, body) : post('calendar/tasks', body)); return onSaved(plan ? 'Changed' : `${agentOf(me, s.agentId).name} will do this`, null, s.day); }
    const zone = item && !item.allDay ? item.zone : ZONE; const at = (day, time) => wallOf(atOf(`${day}T${time}`, ZONE), zone);
    const body = { kind: s.kind, title: s.title, notes: s.notes, place: event ? s.place : '', allDay: event && s.allDay, zone, notify: event ? s.notify === 'none' ? null : Number(s.notify) : 0, start: event && s.allDay ? s.day : at(s.day, s.time), end: !event ? null : s.allDay ? s.endDay : at(s.endDay, s.endTime) };
    const moved = item && JSON.stringify(repeat) !== JSON.stringify(was && { every: was.every, step: was.step, ...(was.days && { days: was.days }), ...(was.until && { until: was.until }) }); if (!item || moved) body.repeat = repeat;
    if (item && was && !scope) return setWhich({ no: moved ? ['one'] : [] });
    const r = await (item ? patch(`calendar/items/${item.id}`, { ...body, ...(was && { scope, day: seen.day }) }) : post('calendar/items', body)); onSaved(item ? 'Changed' : event ? 'In your calendar' : 'You will get a message', r.undo, s.day);
  };
  if (which) return <Which word="Change" no={which.no} onClose={() => setWhich(null)} onPick={save} />;
  const agents = [...me.agents, me.plain];
  return <Sheet title={plan || item ? `Change ${WORD[s.kind].toLowerCase()}` : 'New'} onClose={onClose} width={480}>
    <Form onSend={() => save()} className="stack cal-form">{(busy) => <>
      {!fixed && <Segmented block aria-label="What is it" value={s.kind} onChange={(kind) => set({ kind, ...(kind === 'task' && ['month', 'year'].includes(s.every) && { every: 'never' }) })} options={[['event', 'Event'], ['reminder', 'Reminder'], ['task', 'Agent task']].map(([value, label]) => ({ value, label }))} />}
      {task ? <>
        <div className="field"><span>Who does it</span><Choose label="Who does it" value={s.agentId} onChange={(agentId) => set({ agentId })} options={agents.map((a) => [a.id, <span key={a.id} className="cal-who"><Face look={a.look} size={20} />{a.name}</span>])} /></div>
        <div ref={first}><Field label="What has to be done"><Area rows={3} value={s.prompt} maxLength={4000} placeholder="Sum up the new tickets and say which ones cannot wait" onChange={(e) => set({ prompt: e.target.value })} /></Field></div>
        <Field label="Name in the calendar"><Text value={s.title} maxLength={80} placeholder={s.prompt.trim().slice(0, 48) || 'Optional'} onChange={(e) => set({ title: e.target.value })} /></Field>
      </> : <div ref={first}><Field label="Name"><Text value={s.title} maxLength={200} required placeholder={event ? 'Dentist' : 'Call the bank'} onChange={(e) => set({ title: e.target.value })} /></Field></div>}
      {event && <Tick title="All day" checked={s.allDay} onChange={(allDay) => set({ allDay })} />}
      {plan?.repeat && plan.repeat !== 'never' && s.every !== 'never' ? <Field label="Time"><Text type="time" value={s.time} required onChange={(e) => set({ time: e.target.value })} /></Field> : <When2 label={event ? 'From' : 'When'} day={s.day} time={s.time} allDay={event && s.allDay} set={setStart} />}
      {event && <When2 label={s.allDay ? 'Until and including' : 'To'} day={s.endDay} time={s.endTime} allDay={s.allDay} min={s.day} set={(o) => set({ ...(o.day !== undefined && { endDay: o.day }), ...(o.time !== undefined && { endTime: o.time }) })} />}
      <div className="cal-two"><div className="field"><span>Repeat</span><Choose label="Repeat" value={every} onChange={setEvery} options={options} /></div>
        {s.every !== 'never' ? <Field label="Last day"><Text type="date" value={s.until} min={s.day} onChange={(e) => set({ until: e.target.value })} /></Field> : event && <div className="field"><span>Notify me</span><Choose label="Notify me" value={s.notify} onChange={(notify) => set({ notify })} options={known(s.allDay ? ALLDAY : TELL, s.notify)} /></div>}</div>
      {every === 'days' && <div className="cal-days" role="group" aria-label="Days">{DAYS.map((d) => <button type="button" key={d} aria-pressed={s.days.includes(d)} aria-label={nameOf(d)} onClick={() => set({ days: s.days.includes(d) ? s.days.length > 1 ? s.days.filter((x) => x !== d) : s.days : [...s.days, d].sort() })}>{nameOf(d, 'short').slice(0, 2)}</button>)}</div>}
      {event && s.every !== 'never' && <div className="field"><span>Notify me</span><Choose label="Notify me" value={s.notify} onChange={(notify) => set({ notify })} options={known(s.allDay ? ALLDAY : TELL, s.notify)} /></div>}
      {!task && (s.more ? <>{event && <Field label="Place"><Text value={s.place} maxLength={200} onChange={(e) => set({ place: e.target.value })} /></Field>}<Field label="Notes"><Area rows={2} value={s.notes} maxLength={4000} onChange={(e) => set({ notes: e.target.value })} /></Field></> : <button type="button" className="cal-add" onClick={() => set({ more: true })}><Icon name="plus" size={16} />{event ? 'Place and notes' : 'Notes'}</button>)}
      <div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn main loading={busy}>{fixed ? 'Save' : task ? 'Plan it' : 'Add'}</Btn></div>
    </>}</Form>
  </Sheet>;
}

// Everything about one thing, and what you can do with it.
export function Details({ seen: x, data, onClose, onEdit, onSaved, onRemove }) {
  const me = useStore((s) => s.me); const item = data.mine.find((m) => m.id === x.id); const plan = data.plans.find((p) => p.id === x.id); const who = x.agentId && agentOf(me, x.agentId); const [sure, setSure] = useState(false); const to = (path) => { onClose(); go(path); };
  const thread = x.threadId || (x.type === 'task' && plan?.threadId); const can = item || (plan && plan.kind === 'do' && plan.enabled && plan.repeat !== 'every'); const state = x.running ? 'Working on it now' : x.type === 'goal' ? x.failed ? 'This did not work' : x.stopped ? 'Stopped' : 'Done' : '';
  if (sure) return <Sheet title={`Remove ${plan.title}?`} onClose={() => setSure(false)} width={440}><p>{plan.repeat === 'never' ? 'It will not be done.' : 'It will not be done again, on any day.'}</p><div className="ends"><Btn type="button" onClick={() => setSure(false)}>Keep it</Btn><Do main danger act={async () => { await del(`schedules/${plan.id}`); onSaved('Removed'); }}>Remove</Do></div></Sheet>;
  return <Sheet title={x.title} onClose={onClose} width={460}>
    <div className="cal-facts">{who && <div className="cal-who"><Face look={who.look} size={28} state={x.running ? 'thinking' : 'idle'} /><strong>{who.name}</strong></div>}<p>{whenOf(x)}</p>
      <p className="muted">{[state || WORD[x.type], item?.repeat ? item.says : x.type === 'task' && x.repeat && plan?.when, item && item.zone !== ZONE && !item.allDay && `Kept in the time of ${item.zone.split('/').pop().replaceAll('_', ' ')}`].filter(Boolean).join(' · ')}</p></div>
    {item?.place && <p className="cal-note"><Icon name="screen" size={16} />{item.place}</p>}{(item?.notes || (x.type === 'task' && plan?.prompt) || x.note) && <p className="cal-text">{item?.notes || (x.type === 'task' && plan?.prompt) || x.note}</p>}
    {item && item.notify !== null && item.kind === 'event' && <p className="cal-note muted"><Icon name="bell" size={16} />{known(item.allDay ? ALLDAY : TELL, String(item.notify)).find(([k]) => k === String(item.notify))[1]}</p>}
    <div className="ends cal-ends">{(item || (plan && x.type === 'task')) && <Btn type="button" danger onClick={() => item ? onRemove(x, item) : setSure(true)}>Remove</Btn>}<span className="grow" />
      {item?.kind === 'reminder' && <Do main={!x.done} act={async () => { await post(`calendar/items/${item.id}/done`, { day: x.day, done: !x.done }); onClose(); }}>{x.done ? 'Not done yet' : 'Done'}</Do>}
      {plan && x.type === 'task' && <Do act={async () => { await post(`schedules/${plan.id}/run`); onSaved(`${who?.name || 'It'} is on it`); }}>{plan.kind === 'watch' ? 'Check now' : 'Run now'}</Do>}
      {plan && !can && x.type === 'task' && <Btn type="button" onClick={() => to(KEPT + plan.id)}>Change</Btn>}{x.type === 'automation' && !x.threadId && <Btn type="button" onClick={() => to('/code/automations')}>Open</Btn>}{x.type === 'card' && <Btn type="button" main onClick={() => to(`/board/${x.id}`)}>Open the card</Btn>}
      {can && <Btn type="button" main={item?.kind !== 'reminder'} onClick={() => onEdit(x, item, plan)}>Change</Btn>}{thread && <Btn type="button" main={!can} onClick={() => to(x.type === 'goal' ? KEPT + x.id : `/chat/${thread}`)}>{x.type === 'goal' ? 'Open the task' : 'Go to chat'}</Btn>}</div>
  </Sheet>;
}
// Checks that go on all day long
export function Quiet({ list, onClose }) {
  const me = useStore((s) => s.me); return <Sheet title="All day long" onClose={onClose} width={460}><p className="muted">These come back too often to put in the calendar.</p><ul className="list">{list.map((q) => { const who = q.agentId && agentOf(me, q.agentId); return <li key={q.id}><a className="item cal-go" href={q.kind === 'automation' ? '/code/automations' : KEPT + q.id} onClick={onClose}>{who ? <Face look={who.look} size={32} /> : <Icon name="automation" />}<div className="tx grow"><div className="t">{q.title}</div><div className="d">{q.when}</div></div></a></li>; })}</ul></Sheet>;
}
