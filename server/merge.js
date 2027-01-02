// Two people changed the same text. Both changes stay when they do not touch each other; otherwise the answer is null and a person decides.
// Used by the server and by the app, so it knows nothing of either.
import { diffArrays } from 'diff';

const hunks = (from, to) => {
  const parts = diffArrays(from, to, { timeout: 800, maxEditLength: 6000 }); if (!parts) return null;
  const out = []; let at = 0; let open = null;
  for (const p of parts) { if (!p.added && !p.removed) { at += p.value.length; open = null; continue; } if (!open) { open = { at, end: at, put: [] }; out.push(open); } if (p.removed) { at += p.value.length; open.end = at; } else open.put.push(...p.value); }
  return out;
};
function join(base, mine, theirs) {
  const a = hunks(base, mine); const b = a && hunks(base, theirs); if (!b) return null;
  const same = (x, y) => x.at === y.at && x.end === y.end && x.put.length === y.put.length && x.put.every((t, i) => t === y.put[i]);
  const list = [...a, ...b.filter((y) => !a.some((x) => same(x, y)))].sort((x, y) => x.at - y.at || x.end - y.end); const out = []; let at = 0;
  for (const [i, h] of list.entries()) { const was = list[i - 1]; if (was && (h.at < was.end || (h.at === was.at && h.end === was.end))) return null; out.push(...base.slice(at, h.at), ...h.put); at = h.end; }
  return [...out, ...base.slice(at)];
}
// First by line. Two changes in one paragraph are looked at word by word.
export function merge(base, mine, theirs) {
  if (theirs === base || mine === theirs) return mine; if (mine === base) return theirs;
  const lines = join(base.split('\n'), mine.split('\n'), theirs.split('\n')); if (lines) return lines.join('\n');
  const words = (s) => s.match(/\n|[^\S\n]+|\S+/g) || []; return join(words(base), words(mine), words(theirs))?.join('') ?? null;
}
