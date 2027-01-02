import { diffLines, diffWordsWithSpace } from 'diff';
import { useLoad } from '../lib.js';
import { Loaded, Sheet } from '../ui.jsx';

// What changed in a text, as you read it: new words are marked, old words are struck through
const Words = ({ a, b }) => { const parts = diffWordsWithSpace(a, b); const same = parts.reduce((n, p) => n + (p.added || p.removed ? 0 : p.value.trim().length), 0); return same < Math.max(a.length, b.length) * .35 ? <><del>{a}</del>{b && <ins>{b}</ins>}</> : parts.map((p, i) => p.added ? <ins key={i}>{p.value}</ins> : p.removed ? <del key={i}>{p.value}</del> : <span key={i}>{p.value}</span>); };
const near = (text, first, last) => { const l = text.replace(/\n$/, '').split('\n'); return l.length < 7 ? text : `${first ? '' : `${l.slice(0, 2).join('\n')}\n`}⋯\n${last ? '' : `${l.slice(-2).join('\n')}\n`}`; };
export function Changes({ before, after }) {
  const name = (x) => [x.icon, x.title || 'Untitled'].filter(Boolean).join(' '); const parts = diffLines(before.body, after.body); const out = [];
  for (let i = 0; i < parts.length; i++) { const p = parts[i]; const n = parts[i + 1]; if (p.removed && n?.added) { out.push(<div key={i} className="chg"><Words a={p.value} b={n.value} /></div>); i++; } else out.push(p.added || p.removed ? <div key={i} className="chg">{p.added ? <ins>{p.value}</ins> : <del>{p.value}</del>}</div> : <div key={i} className="muted">{near(p.value, !i, i === parts.length - 1)}</div>); }
  return <div className="changes">{name(before) !== name(after) && <p className="chg-name"><del>{name(before)}</del> <ins>{name(after)}</ins></p>}{before.body === after.body ? name(before) === name(after) && <p className="muted">No changes in the text</p> : out}</div>;
}
// The changes of one version, or of a few in a row
export function Seen({ page, from, to, onClose }) { const a = useLoad(`pages/${page}/versions/${from}`); const b = useLoad(`pages/${page}/versions/${to}`); return <Sheet title="Changes" width={720} onClose={onClose}><Loaded of={a}>{(x) => <Loaded of={b}>{(y) => <Changes before={x.before || { title: '', icon: '', body: '' }} after={y} />}</Loaded>}</Loaded></Sheet>; }
