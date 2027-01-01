// Rules: {kind:'once',at} | {kind:'every',minutes} | {kind:'daily',time,days:[0-6]}. Times are this computer's local time.
export function cleanRule(r) {
  if (r?.kind === 'once') { const at = new Date(r.at).getTime(); if (!Number.isFinite(at)) throw new Error('Give a date and time, such as 2030-05-01T09:00.'); return { kind: 'once', at }; }
  if (r?.kind === 'every') { const minutes = Math.round(Number(r.minutes)); if (!(minutes >= 5 && minutes <= 43200)) throw new Error('Repeat between every 5 minutes and every 30 days.'); return { kind: 'every', minutes }; }
  if (r?.kind === 'daily') {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time || '')) throw new Error('Give a time such as 08:30.');
    const days = [...new Set((r.days?.length ? r.days : [0, 1, 2, 3, 4, 5, 6]).map(Number))].filter((d) => d >= 0 && d <= 6).sort();
    if (!days.length) throw new Error('Pick at least one day.');
    return { kind: 'daily', time: r.time, days };
  }
  throw new Error('Choose once, every or daily.');
}
// Something that repeats through the day can rest at night: from 23:00 to 7:30.
const morning = (at) => { const d = new Date(at); const m = d.getHours() * 60 + d.getMinutes(); if (m >= 450 && m < 1380) return at; if (m >= 1380) d.setDate(d.getDate() + 1); d.setHours(7, 30, 0, 0); return d.getTime(); };
export function nextRun(rule, from = Date.now(), nights = true) {
  if (rule.kind === 'once') return rule.at > from ? rule.at : null;
  if (rule.kind === 'every') { const at = from + rule.minutes * 60_000; return nights ? at : morning(at); }
  const [h, m] = rule.time.split(':').map(Number);
  for (let i = 0; i < 8; i++) { const d = new Date(from); d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0); if (d.getTime() > from && rule.days.includes(d.getDay())) return d.getTime(); }
  return null;
}
const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const clock = (time) => time.replace(/^0/, '');
const many = (n, word) => n === 1 ? `Every ${word}` : `Every ${n} ${word}s`;
export function describe(rule) {
  if (rule.kind === 'once') { const d = new Date(rule.at); return `${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).replace(',', '')} at ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; }
  if (rule.kind === 'every') { const m = rule.minutes; return m % 10080 === 0 ? many(m / 10080, 'week') : m % 1440 === 0 ? many(m / 1440, 'day') : m % 60 === 0 ? many(m / 60, 'hour') : many(m, 'minute'); }
  const set = rule.days.join(''); const h = Number(rule.time.split(':')[0]); const days = rule.days.map((d) => DAYS[d]);
  const part = h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 18 ? 'afternoon' : h >= 18 && h < 23 ? 'evening' : 'night';
  return `${set === '0123456' ? `Every ${part}` : set === '12345' ? 'Weekdays' : set === '06' ? 'Weekends' : [days.slice(0, -1).join(', '), days.at(-1)].filter(Boolean).join(' and ')} at ${clock(rule.time)}`;
}
