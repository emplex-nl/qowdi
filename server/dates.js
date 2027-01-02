// Days, repeats, overlap and .ics files for the calendar. Pure: the server, the page, the demo and the tests share it.
// A time is kept as what the clock on the wall says ('2030-03-30T09:00') with its zone, so 9:00 stays 9:00 when the clocks change. A whole day is just its date.
import { nextRun } from './schedule.js';

const DAY = 86400_000;
const pad = (n, l = 2) => String(n).padStart(l, '0');
export const number = (day) => Math.round(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / DAY);
export const dayOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (day, n) => dayOf(number(day) + n);
export const weekday = (day) => (number(day) + 4) % 7; // 1 January 1970 was a Thursday; 0 is Sunday
export const isDay = (s) => typeof s === 'string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(number(s)) && dayOf(number(s)) === s;
export const isWall = (s) => typeof s === 'string' && /^[\d-]{10}T([01]\d|2[0-3]):[0-5]\d$/.test(s) && isDay(s.slice(0, 10));
const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export const addMonths = (day, n) => { const k = +day.slice(0, 4) * 12 + +day.slice(5, 7) - 1 + n; const y = Math.floor(k / 12); const m = k - y * 12; return `${pad(y, 4)}-${pad(m + 1)}-${pad(Math.min(+day.slice(8, 10), daysIn(y, m)))}`; };
export const monday = (day) => addDays(day, -((weekday(day) + 6) % 7));
export const weekNumber = (day) => { const thursday = addDays(monday(day), 3); return 1 + Math.floor((number(thursday) - number(`${thursday.slice(0, 4)}-01-01`)) / 7); };
export const weekStart = (day, first = 1) => addDays(day, -((weekday(day) - first + 7) % 7));

// Zones
const makers = new Map(); const offsets = new Map();
export const isZone = (z) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return typeof z === 'string' && !!z; } catch { return false; } };
export function offset(at, zone) { // minutes ahead of UTC; it only ever changes on a quarter of an hour
  const slot = Math.floor(at / 900_000); const key = `${zone}|${slot}`; const had = offsets.get(key); if (had !== undefined) return had;
  let f = makers.get(zone); if (!f) makers.set(zone, f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = {}; for (const x of f.formatToParts(slot * 900_000)) p[x.type] = +x.value;
  const off = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - slot * 900_000) / 60_000);
  if (offsets.size > 20_000) offsets.clear(); offsets.set(key, off); return off;
}
export const wallOf = (at, zone) => new Date(at + offset(at, zone) * 60_000).toISOString().slice(0, 16);
// A time that does not exist (the clocks jump over it) moves on by that hour; a time that comes twice is the first one.
export function atOf(wall, zone) {
  const utc = Date.parse(`${wall.length > 10 ? wall : `${wall}T00:00`}:00Z`); const before = offset(utc - DAY, zone); const later = offset(utc + DAY, zone);
  const a = utc - before * 60_000; if (before === later || offset(a, zone) === before) return a;
  const b = utc - later * 60_000; return offset(b, zone) === later ? b : a;
}

// Repeats: {every:'day'|'week'|'month'|'year', step, days?:[0-6], until?:'2030-05-01'}. The 31st of a short month is its last day.
export function cleanRepeat(r, start) {
  if (!r || !r.every || r.every === 'never') return null;
  if (!['day', 'week', 'month', 'year'].includes(r.every)) throw new Error('Repeat every day, week, month or year.');
  const step = Math.round(Number(r.step ?? 1)); if (!(step >= 1 && step <= 99)) throw new Error('Repeat with 1 to 99 in between.');
  const o = { every: r.every, step };
  if (r.every === 'week') { const days = [...new Set((Array.isArray(r.days) && r.days.length ? r.days : [weekday(start)]).map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort(); if (!days.length) throw new Error('Pick at least one day.'); o.days = days; }
  if (r.until) { if (!isDay(r.until)) throw new Error('Give the last day as a date, such as 2030-05-01.'); if (r.until < start.slice(0, 10)) throw new Error('The last day is before the first one.'); o.until = r.until; }
  return o;
}
// The days something starts on, from a day on. Jumps straight there, so ten years of every day costs nothing.
export function* startDays({ start, repeat }, from = '1970-01-02') {
  const first = start.slice(0, 10); const last = repeat?.until || '2199-12-31';
  if (!repeat) { if (first >= from) yield first; return; }
  const gap = Math.max(0, number(from) - number(first)); const { step = 1 } = repeat;
  if (repeat.every === 'day') for (let n = Math.ceil(gap / step) * step; ; n += step) { const d = addDays(first, n); if (d > last) return; yield d; }
  if (repeat.every === 'week') { const base = monday(first); const days = repeat.days.map((d) => (d + 6) % 7).sort(); for (let w = Math.max(0, Math.floor(gap / 7 / step) - 1) * step; ; w += step) for (const d of days) { const day = addDays(base, w * 7 + d); if (day > last) return; if (day >= first && day >= from) yield day; } }
  const unit = repeat.every === 'year' ? 12 : 1;
  for (let k = Math.max(0, Math.floor(gap / (unit * 31) / step) - 1); ; k++) { const day = addMonths(first, k * step * unit); if (day > last) return; if (day >= from) yield day; }
}
// What you see of an item between two moments. `zone` is the zone of who looks: a whole day is their whole day.
export function occurrences(item, from, to, zone, cap = 400) {
  const out = []; const long = number((item.end || item.start).slice(0, 10)) - number(item.start.slice(0, 10)); const skip = new Set(item.skip || []); const own = item.allDay ? zone : item.zone;
  const begin = addDays(wallOf(from, own).slice(0, 10), -long - 1);
  for (const day of startDays(item, begin)) {
    const start = atOf(item.allDay ? day : day + item.start.slice(10), own); if (start >= to) break; if (skip.has(day)) continue;
    const lastDay = addDays(day, long); const end = item.allDay ? atOf(addDays(lastDay, 1), own) : item.end ? Math.max(start, atOf(lastDay + item.end.slice(10), own)) : start;
    if (end < from || (end === from && end > start)) continue;
    out.push({ day, start, end, ...(item.allDay && { lastDay }) }); if (out.length >= cap) break;
  }
  return out;
}
// The next moment to say something, and about which day. A whole day counts from nine in the morning.
export function nextTell(item, after) {
  if (item.notify === null || item.notify === undefined) return null; const skip = new Set([...(item.skip || []), ...(item.done || [])]); let n = 0;
  for (const day of startDays(item, addDays(wallOf(after, item.zone).slice(0, 10), -1))) {
    if (++n > 4000) return null; if (skip.has(day)) continue;
    const start = atOf(item.allDay ? `${day}T09:00` : day + item.start.slice(10), item.zone); const at = start - item.notify * 60_000; if (at > after) return { at, day, start };
  }
  return null;
}
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function sayRepeat(r) {
  if (!r) return 'Does not repeat'; const s = r.days?.join('') || '';
  const what = r.every === 'week' && r.step === 1 && s === '12345' ? 'Weekdays' : r.step === 1 ? `Every ${r.every}` : `Every ${r.step} ${r.every}s`;
  return what + (r.every === 'week' && s !== '12345' ? ` on ${r.days.map((d) => NAMES[d]).join(', ').replace(/, ([^,]+)$/, ' and $1')}` : '') + (r.until ? `, until ${new Date(`${r.until}T00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}` : '');
}

// An item as it may be kept, or a plain sentence about what is wrong with it.
const words = (v, max) => String(v ?? '').trim().slice(0, max);
export function cleanItem(b) {
  const kind = b.kind === 'reminder' ? 'reminder' : 'event'; const title = words(b.title, 200).replace(/\s+/g, ' '); if (!title) throw new Error('Give it a name.');
  const allDay = kind === 'event' && !!b.allDay; if (!(allDay ? isDay : isWall)(b.start)) throw new Error(allDay ? 'Give a date, such as 2030-05-01.' : 'Give a date and time, such as 2030-05-01T09:00.');
  if (!isZone(b.zone)) throw new Error('That time zone is not known.'); let { start } = b; let end = kind === 'reminder' ? null : b.end || (allDay ? start : null);
  if (end && !(allDay ? isDay : isWall)(end)) throw new Error('The end is not a date and time.'); if (end && end < start) throw new Error('The end is before the start.'); if (end && number(end.slice(0, 10)) - number(start.slice(0, 10)) > 366) throw new Error('Something can take a year at most.');
  const repeat = cleanRepeat(b.repeat, start);
  if (repeat?.days && !repeat.days.includes(weekday(start))) { const first = startDays({ start, repeat }).next().value; if (!first) throw new Error('It never happens before the last day.'); const by = number(first) - number(start.slice(0, 10)); start = first + start.slice(10); if (end) end = addDays(end.slice(0, 10), by) + end.slice(10); }
  const raw = b.notify === undefined ? (kind === 'reminder' ? 0 : null) : b.notify; const notify = raw === null || raw === '' ? null : Math.round(Number(raw)); if (notify !== null && !(notify >= 0 && notify <= 40320)) throw new Error('Let it know at most four weeks before.');
  return { kind, title, notes: words(b.notes, 4000), place: kind === 'event' ? words(b.place, 200) : '', allDay, start, end, zone: b.zone, repeat, notify };
}
const moved = (wall, by) => wall && addDays(wall.slice(0, 10), by) + wall.slice(10);
// Changing one day of a series takes that day out; changing the days after it ends the series there and starts a new one. Gives { save, add }.
export function changeItem(item, patch, scope = 'all', day = '') {
  const first = item.start.slice(0, 10); if (!item.repeat) scope = 'all'; else if (scope !== 'all' && !occursOn(item, day)) throw new Error('It does not happen on that day.'); if (scope === 'next' && day === first) scope = 'all';
  const by = day && item.repeat ? number(day) - number(first) : 0; const then = { ...item, start: moved(item.start, by), end: moved(item.end, by) };
  if (scope === 'one') { const { repeat, ...rest } = patch; return { save: { ...item, skip: [...item.skip, day] }, add: { ...cleanItem({ ...then, ...rest, repeat: null }), skip: [], done: [] } }; }
  const next = { ...then, ...patch }; const shift = number(next.start.slice(0, 10)) - number(then.start.slice(0, 10));
  // Dragging the Monday of "every Monday" to Tuesday means every Tuesday.
  if (shift && next.repeat?.days?.length === 1 && patch.repeat === undefined) next.repeat = { ...next.repeat, days: [weekday(next.start)] };
  const days = (l) => l.map((d) => addDays(d, shift));
  if (scope === 'next') return { save: { ...item, repeat: { ...item.repeat, until: addDays(day, -1) } }, add: { ...cleanItem(next), skip: days(item.skip.filter((d) => d > day)), done: [] } };
  if (by) { next.start = moved(next.start, -by); next.end = moved(next.end, -by); }
  const fits = cleanItem(next); return { save: { ...item, ...fits, skip: fits.repeat ? days(item.skip) : [], done: days(item.done) } };
}
export const occursOn = (item, day) => isDay(day) && !item.skip.includes(day) && startDays(item, day).next().value === day;
export function removeItem(item, scope = 'all', day = '') {
  if (!item.repeat || scope === 'all' || (scope === 'next' && day === item.start.slice(0, 10))) return { drop: true }; if (!occursOn(item, day)) throw new Error('It does not happen on that day.');
  return { save: scope === 'one' ? { ...item, skip: [...item.skip, day] } : { ...item, repeat: { ...item.repeat, until: addDays(day, -1) } } };
}

// What an agent will still do, from its own rule. More than once a day is a hum, not a list: it is told in one line.
export const hums = (rule) => rule.kind === 'every' && rule.minutes < 1440;
export function ahead(rule, next, { from = 0, to, until = null, nights = true, cap = 400 }) {
  const out = []; let at = next; for (let i = 0; at && at < to && !(until && at > until) && out.length < cap && i < 5000; i++) { if (at >= from) out.push(at); at = nextRun(rule, at, nights); } return out;
}
// An agent runs on the clock of its computer. Someone in another zone picks their own time, and sees their own days.
export function ruleAt({ at, repeat, days, zone }, home) {
  if (!Number.isFinite(at)) throw new Error('Give a date and time.'); if (!repeat || repeat === 'never') return { kind: 'once', at };
  const there = wallOf(at, home); const by = weekday(there) - weekday(wallOf(at, zone)); const pick = repeat === 'day' ? [0, 1, 2, 3, 4, 5, 6] : days?.length ? days.map(Number) : [weekday(wallOf(at, zone))];
  return { kind: 'daily', time: there.slice(11), days: [...new Set(pick.map((d) => (d + by + 7) % 7))].sort() };
}
export const daysAt = (rule, at, home, zone) => { const by = weekday(wallOf(at, zone)) - weekday(wallOf(at, home)); return rule.days.map((d) => (d + by + 7) % 7).sort(); };

// Things at the same time sit side by side. Each one gets a column, how many there are, and how many free ones it may take to its right.
export function layout(items, least = 20) {
  const list = items.map((x, i) => ({ i, from: x.from, to: Math.max(x.to, x.from + least) })).sort((a, b) => a.from - b.from || b.to - a.to || a.i - b.i); const out = new Array(items.length);
  let group = []; let end = -1;
  const close = () => { const cols = Math.max(0, ...group.map((g) => g.col + 1)); for (const g of group) { let span = 1; while (g.col + span < cols && !group.some((o) => o.col === g.col + span && o.from < g.to && g.from < o.to)) span++; out[g.i] = { col: g.col, cols, span }; } group = []; };
  for (const x of list) { if (x.from >= end) { close(); end = -1; } x.col = 0; while (group.some((g) => g.col === x.col && g.to > x.from)) x.col++; group.push(x); end = Math.max(end, x.to); }
  close(); return out;
}

// .ics files
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1');
const unesc = (s) => s.replace(/\\([\\;,nN])/g, (_, c) => c === 'n' || c === 'N' ? '\n' : c);
const fold = (line) => { const out = []; let now = ''; let size = 0; for (const c of line) { const n = new TextEncoder().encode(c).length; if (size + n > 74) { out.push(now); now = ' '; size = 1; } now += c; size += n; } return [...out, now].join('\r\n'); };
const flat = (s) => s.replace(/[-:]/g, ''); const stamp = (ms) => `${flat(new Date(ms).toISOString().slice(0, 19))}Z`;
const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
function rrule(x) {
  const { every, step, days, until } = x.repeat; const d = +x.start.slice(8, 10); const month = x.start.slice(5, 7); const p = [`FREQ=${{ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[every]}`]; if (step > 1) p.push(`INTERVAL=${step}`);
  if (days) p.push(`BYDAY=${days.map((n) => CODES[n]).join(',')}`, 'WKST=MO');
  if (every === 'month' && d > 28) p.push(`BYMONTHDAY=${[28, 29, 30, 31].filter((n) => n <= d).join(',')}`, 'BYSETPOS=-1');
  if (every === 'year' && month === '02' && d === 29) p.push('BYMONTH=2', 'BYMONTHDAY=-1');
  if (until) p.push(`UNTIL=${x.allDay ? flat(until) : stamp(atOf(`${until}T23:59`, x.zone))}`); return p.join(';');
}
// When the clocks change in a zone, for apps that do not know its name.
function zoneLines(zone, year) {
  const clock = (m) => `${m < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(m) / 60))}${pad(Math.abs(m) % 60)}`; const out = ['BEGIN:VTIMEZONE', `TZID:${zone}`]; const jan = Date.UTC(year, 0, 1); let had = offset(jan, zone); let any = false; const base = Math.min(had, offset(Date.UTC(year, 6, 1), zone));
  for (let h = 1; h < 8784; h++) { const at = jan + h * 3600_000; const now = offset(at, zone); if (now === had) continue; any = true; const wall = new Date(at + had * 60_000).toISOString().slice(0, 16); const d = +wall.slice(8, 10); const nth = d + 7 > daysIn(year, +wall.slice(5, 7) - 1) ? -1 : Math.ceil(d / 7); const kind = now > base ? 'DAYLIGHT' : 'STANDARD';
    out.push(`BEGIN:${kind}`, `DTSTART:${flat(wall)}00`, `TZOFFSETFROM:${clock(had)}`, `TZOFFSETTO:${clock(now)}`, `RRULE:FREQ=YEARLY;BYMONTH=${+wall.slice(5, 7)};BYDAY=${nth}${CODES[weekday(wall.slice(0, 10))]}`, `END:${kind}`); had = now; }
  if (!any) out.push('BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${clock(had)}`, `TZOFFSETTO:${clock(had)}`, 'END:STANDARD');
  return [...out, 'END:VTIMEZONE'];
}
export function toIcs(items, now = Date.now()) {
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Qowdi//Calendar//EN', 'CALSCALE:GREGORIAN']; const zones = new Map();
  for (const x of items) if (!x.allDay) zones.set(x.zone, Math.min(zones.get(x.zone) || 9999, +x.start.slice(0, 4)));
  for (const [z, year] of zones) out.push(...zoneLines(z, year));
  for (const x of items) {
    const time = (name, v) => x.allDay ? `${name};VALUE=DATE:${flat(v)}` : `${name};TZID=${x.zone}:${flat(v)}00`; const end = x.allDay ? addDays((x.end || x.start).slice(0, 10), 1) : x.end;
    out.push('BEGIN:VEVENT', `UID:${x.uid || `${x.id}@qowdi`}`, `DTSTAMP:${stamp(now)}`, time('DTSTART', x.start)); if (end) out.push(time('DTEND', end)); out.push(`SUMMARY:${esc(x.title)}`);
    if (x.notes) out.push(`DESCRIPTION:${esc(x.notes)}`); if (x.place) out.push(`LOCATION:${esc(x.place)}`); if (x.repeat) out.push(`RRULE:${rrule(x)}`); for (const d of x.skip || []) out.push(time('EXDATE', x.allDay ? d : d + x.start.slice(10)));
    if (x.kind === 'reminder') out.push('X-QOWDI-KIND:REMINDER'); if (x.kind === 'reminder' && x.done?.length) out.push(`X-QOWDI-DONE:${x.done.join(',')}`);
    if (x.notify !== null && x.notify !== undefined) { const m = x.allDay ? 540 - x.notify : -x.notify; out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(x.title)}`, `TRIGGER:${m < 0 ? '-' : ''}PT${Math.abs(m)}M`, 'END:VALARM'); }
    out.push('END:VEVENT');
  }
  return [...out, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
// Strict: what it does not know for sure is left out and counted, never guessed. `zone` is for times without one.
export const MOST_BYTES = 1_000_000; const MOST_ITEMS = 2000;
export function fromIcs(text, zone) {
  if (text.length > MOST_BYTES) throw new Error('This file is too big. It can be 1 MB at most.');
  const lines = text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(Boolean); if (!/^BEGIN:VCALENDAR\s*$/i.test(lines[0] || '') || !/^END:VCALENDAR\s*$/i.test(lines.at(-1) || '')) throw new Error('This is not a calendar file.');
  const items = []; let left = 0; let x = null; const path = [];
  for (const line of lines) {
    const m = /^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^;:"]*))*):(.*)$/.exec(line); if (!m) { if (x) x.bad = true; continue; }
    const name = m[1].toUpperCase(); const value = m[3]; const params = {}; for (const p of m[2].matchAll(/;([\w-]+)=("[^"]*"|[^;:"]*)/g)) params[p[1].toUpperCase()] = p[2].replace(/^"|"$/g, '');
    if (name === 'BEGIN') { path.push(value.trim().toUpperCase()); if (path.length > 6) throw new Error('This is not a calendar file.'); if (path.at(-1) === 'VEVENT') x = { exdate: [] }; continue; }
    if (name === 'END') { if (path.pop() !== value.trim().toUpperCase()) throw new Error('This calendar file is damaged.'); if (value.trim().toUpperCase() === 'VEVENT') { try { items.push(eventOf(x, zone)); } catch { left++; } x = null; if (items.length > MOST_ITEMS) throw new Error(`This file has more than ${MOST_ITEMS} events.`); } continue; }
    if (!x) { continue; }
    if (path.at(-1) === 'VALARM') { if (name === 'TRIGGER' && x.alarm === undefined) x.alarm = { value, params }; continue; }
    if (path.at(-1) !== 'VEVENT') continue;
    if (name === 'EXDATE') { if (x.exdate.length < 400) x.exdate.push(...value.split(',').map((v) => ({ value: v, params }))); } else if (x[name]) { if (/^(DTSTART|DTEND|RRULE|DURATION)$/.test(name)) x.bad = true; } else x[name] = { value, params };
  }
  // A changed day of a series is its own item here, and the series skips it.
  const series = new Map(items.filter((i) => !i.instead).map((i) => [i.uid, i]));
  for (const i of items) if (i.instead) { const s = series.get(i.uid); if (s?.repeat && !s.skip.includes(i.instead)) s.skip.push(i.instead); i.uid = `${i.uid}#${i.instead}`; delete i.instead; }
  return { items: items.filter((i) => !i.gone).map(({ gone, ...i }) => i), left };
}
const span = (v) => { const m = /^([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(v); if (!m) throw new Error('length'); return (m[1] === '-' ? -1 : 1) * ((+m[2] || 0) * 10080 + (+m[3] || 0) * 1440 + (+m[4] || 0) * 60 + (+m[5] || 0)); };
function timeOf({ value, params }, zone, into) {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)\d\d(Z?))?$/.exec(value.trim()); if (!m) throw new Error('time'); const day = `${m[1]}-${m[2]}-${m[3]}`; if (!isDay(day)) throw new Error('time');
  if (!m[4]) return { day }; const wall = `${day}T${m[4]}:${m[5]}`; if (!isWall(wall)) throw new Error('time');
  const own = m[6] ? 'UTC' : params.TZID ? isZone(params.TZID) ? params.TZID : null : zone; if (!own) throw new Error('zone');
  const to = into || (m[6] ? zone : own); return { wall: to === own ? wall : wallOf(atOf(wall, own), to), zone: to };
}
function eventOf(x, zone) {
  if (x.bad || !x.DTSTART) throw new Error('event'); const s = timeOf(x.DTSTART, zone); const allDay = !!s.day; const own = s.zone || zone; const start = s.day || s.wall; let end = null;
  if (x.DTEND) { const e = timeOf(x.DTEND, zone, own); if (allDay !== !!e.day) throw new Error('end'); end = allDay ? addDays(e.day, -1) : e.wall; } else if (x.DURATION) { const n = span(x.DURATION.value); end = allDay ? addDays(start, Math.max(1, Math.round(n / 1440)) - 1) : wallOf(atOf(start, own) + n * 60_000, own); }
  if (end && end < start) { if (!allDay || end < addDays(start, -1)) throw new Error('end'); end = start; } if (allDay) end ||= start;
  const words = (k, max) => unesc(x[k]?.value || '').slice(0, max); const kind = x['X-QOWDI-KIND']?.value === 'REMINDER' && !allDay ? 'reminder' : 'event'; const gone = x.STATUS?.value === 'CANCELLED';
  const repeat = x.RRULE ? repeatOf(x.RRULE.value, start, own, zone) : null; let notify = null;
  if (x.alarm && !x.alarm.params.VALUE && x.alarm.params.RELATED !== 'END') { const n = 0 - span(x.alarm.value); notify = allDay ? n + 540 : n; if (notify < 0 || notify > 40320) notify = null; }
  const skip = [...new Set(x.exdate.map((e) => { const t = timeOf(e, zone, own); return t.day || t.wall.slice(0, 10); }))]; const r = x['RECURRENCE-ID'] && timeOf(x['RECURRENCE-ID'], zone, own);
  return { uid: (x.UID?.value || '').slice(0, 200), kind, title: words('SUMMARY', 200).replace(/\s+/g, ' ').trim() || 'No title', notes: words('DESCRIPTION', 4000), place: words('LOCATION', 200), allDay, start, end: kind === 'reminder' || end === start && !allDay ? null : end, zone: own, repeat: r ? null : repeat, skip: r ? [] : skip, notify: kind === 'reminder' ? notify ?? 0 : notify, done: (x['X-QOWDI-DONE']?.value || '').split(',').filter(isDay).slice(0, 400), ...(r && { instead: r.day || r.wall.slice(0, 10) }), ...(gone && { gone }) };
}
function repeatOf(text, start, own, zone) {
  const p = {}; for (const part of text.trim().split(';').filter(Boolean)) { const [k, v] = part.split('='); if (!v || p[k.toUpperCase()]) throw new Error('repeat'); p[k.toUpperCase()] = v.toUpperCase(); }
  const { FREQ, INTERVAL = '1', BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, UNTIL, COUNT, WKST, ...rest } = p; const every = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[FREQ]; if (!every || Object.keys(rest).length || (UNTIL && COUNT) || !/^\d+$/.test(INTERVAL)) throw new Error('repeat');
  const d = +start.slice(8, 10); const r = { every, step: +INTERVAL };
  if (BYDAY) { const days = BYDAY.split(',').map((c) => CODES.indexOf(c)); if (days.includes(-1) || BYSETPOS || BYMONTHDAY || BYMONTH || !(every === 'week' || (every === 'day' && r.step === 1))) throw new Error('repeat'); r.every = 'week'; r.days = days; }
  if (r.every === 'week' && r.step > 1 && WKST && WKST !== 'MO' && r.days?.length > 1) throw new Error('repeat');
  const last = [28, 29, 30, 31].filter((n) => n <= d).join(',');
  if (BYMONTHDAY || BYSETPOS) { const own = BYMONTHDAY === String(d) && !BYSETPOS; const short = every === 'month' && d > 28 && BYMONTHDAY === last && BYSETPOS === '-1'; const leap = every === 'year' && BYMONTHDAY === '-1' && !BYSETPOS && start.slice(5, 10) === '02-29'; if (!own && !short && !leap) throw new Error('repeat'); }
  if (BYMONTH && !(every === 'year' && BYMONTH.split(',').length === 1 && +BYMONTH === +start.slice(5, 7))) throw new Error('repeat');
  if (UNTIL) { const t = timeOf({ value: UNTIL, params: {} }, zone, UNTIL.includes('T') ? own : undefined); r.until = t.day || (t.wall.slice(11) < start.slice(11) && start.length > 10 ? addDays(t.wall.slice(0, 10), -1) : t.wall.slice(0, 10)); if (r.until < start.slice(0, 10)) r.until = start.slice(0, 10); }
  if (COUNT) { const n = +COUNT; if (!(n >= 1 && n <= 5000)) throw new Error('repeat'); let k = 0; for (const day of startDays({ start, repeat: cleanRepeat(r, start) })) if (++k >= n) { r.until = day; break; } }
  return cleanRepeat(r, start);
}
