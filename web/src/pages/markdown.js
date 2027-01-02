// A page is kept as Markdown, so an agent, a file and another app read the same text. Here it becomes what the editor shows, and back.
import { MarkdownManager } from '@tiptap/markdown';
import { Marked } from 'marked';
import { merge } from '../../../server/merge.js';
import { kit, safe } from './kit.js';

// HTML in a page is only text. A line break is the one exception: in a table there is no other way to write it.
const marked = new Marked(); marked.use({ tokenizer: { html() { return undefined; }, def() { return undefined; }, tag(src) { const m = /^<br\s*\/?>/i.exec(src); return m ? { type: 'br', raw: m[0] } : undefined; } } });
let manager; const reader = () => (manager ||= new MarkdownManager({ marked, extensions: kit() }));
// A link that would run something is only its words
const sound = (n) => { if (n.marks) n.marks = n.marks.filter((m) => m.type !== 'link' || safe(m.attrs?.href)); n.content?.forEach(sound); return n; };
// A picture or words that stand alone get a paragraph around them, because a page is made of blocks
const INLINE = ['text', 'image', 'hardBreak']; const HOLDS = ['doc', 'blockquote', 'listItem', 'taskItem', 'tableCell', 'tableHeader'];
const wrap = (n) => { n.content?.forEach(wrap); if (HOLDS.includes(n.type) && n.content?.some((x) => INLINE.includes(x.type))) { const out = []; let line; for (const x of n.content) { if (!INLINE.includes(x.type)) { line = null; out.push(x); continue; } if (!line) out.push(line = { type: 'paragraph', content: [] }); line.content.push(x); } n.content = out; }
  if (HOLDS.includes(n.type) && (!n.content?.length || (/Item$/.test(n.type) && n.content[0].type !== 'paragraph'))) n.content = [{ type: 'paragraph' }, ...(n.content || [])]; return n; };
export const parse = (text) => { const d = wrap(sound(reader().parse(String(text || '')))); return d; };

const PUNCT = /[!-/:-@[-`{-~]/; const WORD = /[\p{L}\p{N}]/u; const CLEAN = /^(https?:\/\/[\w-]+(\.[\w-]+)+([/?#][^\s<>()[\]*~`\\|]*)?|[\w.+-]+@[\w-]+(\.[\w-]+)+)(?<=[\w/])$/; const ORDER = ['link', 'bold', 'italic', 'strike', 'code'];
// Every sign that would mean something in Markdown gets a backslash, and no others, so the text stays easy to read.
function escape(s, { all, cell, linked, struck, inLink, before, after }) {
  const links = linked || all.includes(']('); const tildes = struck || all.split('~').length > 2; let out = '';
  // An address that stands alone becomes a link by itself. One with other signs in it would take their backslashes along.
  const web = new Set(); for (const m of s.matchAll(/(?:https?|ftp):\/\/\S*|www\.\S*|[\w.+-]+@[\w-]+\.\S*/gi)) if (inLink || !CLEAN.test(m[0]) || /&#?\w+;/.test(m[0]) || /\S/.test(s[m.index - 1] ?? before) || /\S/.test(s[m.index + m[0].length] ?? after)) web.add(m.index + m[0].search(/:|(?<=^www)\.|@/i));
  for (let i = 0; i < s.length; i++) {
    const c = s[i]; const p = s[i - 1] ?? before; const n = s[i + 1] ?? after; const loose = /\s/.test(p) && /\s/.test(n);
    const bad = c === '\\' ? i === s.length - 1 || n === '\n' || PUNCT.test(n) : c === '!' ? linked && i === s.length - 1 : c === '*' ? !loose : c === '_' ? !loose && !(WORD.test(p) && WORD.test(n)) : c === '`' ? true : c === '~' ? tildes && !loose
      : c === '[' || (c === ']' && linked) ? links : c === '<' ? /[a-z/!?]/i.test(n) : c === '&' ? /^&(#\d+|#x[\da-f]+|[a-z][a-z\d]*);/i.test(s.slice(i, i + 40)) : c === '|' ? cell : false;
    out += bad || web.has(i) ? `\\${c}` : c;
  }
  return out;
}
// A line that happens to begin like a list, heading or rule stays a line.
const start = (l, first, item) => l.replace(/^(#{1,6})(?=\s|$)/, '\\$1').replace(/^([-+>*])(?=\s|$)/, '\\$1').replace(/^>/, '\\>').replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2').replace(/^(-{2,}\s*$|~{3,})/, '\\$1').replace(first ? /^$/ : /^([=|:-][\s|:=-]*$)/, (m) => m && `\\${m}`).replace(item ? /^\[(?=[ xX]\](\s|$))/ : /^$/, (m) => m && '\\[');
const href = (u) => /[\s()<>]/.test(u) ? `<${u.replace(/[<>\n]/g, encodeURIComponent)}>` : u;
const titled = (t) => t ? ` "${t.replace(/["\\]/g, '\\$&').replace(/\n+/g, ' ')}"` : '';
const code = (s) => { const ticks = '`'.repeat(Math.max(0, ...(s.match(/`+/g) || []).map((x) => x.length)) + 1); const pad = /^`|`$|^ .* $/s.test(s) && s.trim() ? ' ' : ''; return ticks + pad + s + pad + ticks; };
const same = (a, b) => a.type === b.type && (a.type !== 'link' || (a.attrs?.href === b.attrs?.href && (a.attrs?.title || '') === (b.attrs?.title || '')));

function inline(nodes = [], { cell = false, flat = cell, item = false } = {}) {
  const all = nodes.map((n) => n.text || '￼').join(''); let at = 0;
  const items = nodes.map((n) => { const text = n.type === 'text' ? flat ? n.text.replace(/\n/g, ' ') : n.text : ''; const o = { node: n, text, marks: (n.marks || []).filter((m) => ORDER.includes(m.type)), from: at }; at += (n.text || ' ').length; return o; });
  const has = (k) => items.some((x) => x.marks.some((m) => m.type === k)); const linked = has('link'); const struck = has('strike'); const br = flat ? '<br>' : '\\\n';
  const leaf = (x) => x.node.type === 'hardBreak' ? br : x.node.type === 'image' ? `![${(x.node.attrs.alt || '').replace(/[[\]\\]/g, '\\$&').replace(/\n+/g, ' ')}](${href(x.node.attrs.src || '')}${titled(x.node.attrs.title)})` : escape(x.text, { all, cell, linked, struck, inLink: x.inLink, before: all[x.from - 1] || '', after: all[x.from + x.text.length] || '' });
  // Signs around words only count when they touch the words, so spaces at the edge go outside.
  const wrap = (sign, s, out, next) => { const m = /^(\s*)(.*?)(\s*)$/s.exec(s); if (!m[2]) return [s]; let [, a, mid, b] = m; const prev = (out + a).at(-1) || ''; const then = b[0] || next || '';
    if (sign === '*' && (prev === '*' || then === '*') && !WORD.test(prev) && !WORD.test(then)) sign = '_';
    return [a + sign + mid + sign + b, WORD.test(prev) && PUNCT.test(mid[0]), WORD.test(then) && !b && PUNCT.test(mid.at(-1))]; };
  const num = (ch) => `&#${ch.codePointAt(0)};`;
  const draw = (list, out0 = '') => {
    let out = ''; let i = 0; let swap = false;
    const push = (s) => { if (swap && WORD.test(s[0] || '')) { const ch = String.fromCodePoint(s.codePointAt(0)); s = num(ch) + s.slice(ch.length); } swap = false; out += s; };
    while (i < list.length) {
      let best = null; let end = i + 1;
      for (const k of ORDER) { const m = list[i].marks.find((x) => x.type === k); if (!m) continue; let j = i + 1; while (j < list.length && list[j].marks.some((x) => same(x, m))) j++; if (!best || (k !== 'code' && (best.type === 'code' || j > end))) { best = m; end = j; } }
      if (!best) { push(leaf(list[i])); i++; continue; }
      const run = list.slice(i, end); const after = list[end]?.text?.[0] || ''; i = end; const inner = run.map((x) => ({ ...x, inLink: x.inLink || best.type === 'link', marks: x.marks.filter((m) => m.type !== best.type) }));
      if (best.type === 'code') { const s = run.map((x) => x.text || ' ').join('').replace(/\n/g, ' '); push(code(cell ? s.replaceAll('|', '\\|') : s)); continue; }
      if (best.type === 'link') {
        const to = best.attrs?.href || ''; const s = run.map((x) => x.text).join(''); const alone = run.every((x) => x.marks.length === 1 && x.text) && /(^|[\s(])$/.test(out0 + out) && /^(\s|$)/.test(after) && !best.attrs?.title;
        if (alone && CLEAN.test(s) && (s === to || to === `mailto:${s}`)) { push(s); continue; }
        const m = /^(\s*)(.*?)(\s*)$/s.exec(draw(inner)); push(m[2] ? `${m[1]}[${m[2].replace(/\n/g, ' ')}](${href(cell ? to.replaceAll('|', '%7C') : to)}${titled(best.attrs?.title)})${m[3]}` : m[0]); continue;
      }
      const [s, left, right] = wrap({ bold: '**', italic: '*', strike: '~~' }[best.type], draw(inner), out0 + out, after || (list[end] ? '!' : ''));
      if (left && out && !/^\s/.test(s)) { const ch = [...out].at(-1); out = out.slice(0, -ch.length) + num(ch); }
      push(s); swap = !!right;
    }
    return out;
  };
  let s = draw(items); if (flat) return s.replace(/((?<!\\)<br>|\s)+$/, '').trim();
  s = s.replace(/[^\S\n ]+(?=\n)/g, '').replace(/(\\\n|\s)+$/, (m, _, i) => m.startsWith('\\') && s[i - 1] === '\\' ? '\\' : '').replace(/^\s+/, '');
  return s.split('\n').map((l, i) => start(l.replace(/^[^\S ]+/, ''), !i, item && !i)).filter((l) => l.trim()).join('\n');
}
const pad = (s, n) => s.replace(/\n(?=[^\n])/g, `\n${' '.repeat(n)}`);
function list(n, other) {
  const ordered = n.type === 'orderedList'; let no = n.attrs?.start ?? 1; let loose = false;
  const rows = (n.content || []).map((li) => {
    const mark = ordered ? `${no++}${other ? ')' : '.'} ` : other ? '* ' : '- '; const box = li.type === 'taskItem' ? `[${li.attrs?.checked ? 'x' : ' '}] ` : ''; const [first, ...rest] = li.content || []; const plain = first?.type === 'paragraph';
    const head = plain ? inline(first.content, { item: !box }) : ''; const more = blocks(plain ? rest : li.content || []); let s = head;
    if (more) { const tight = !head ? !box : rest.length === 1 && /^([-*]|1[.)]) \S/.test(more); if (!tight || rest.length > 1) loose = true; s += (tight ? '\n' : '\n\n') + more; }
    return s || box ? mark + box + pad(s, mark.length) : mark.trim();
  });
  return rows.join(loose ? '\n\n' : '\n');
}
function table(n) {
  const rows = (n.content || []).map((r) => (r.content || []).flatMap((c) => [(c.content || []).map((p) => inline(p.content, { cell: true })).filter(Boolean).join('<br>'), ...Array(Math.max(0, (c.attrs?.colspan || 1) - 1)).fill('')])); const wide = Math.max(1, ...rows.map((r) => r.length)); const as = (n.content?.[0]?.content || []).map((c) => c.attrs?.align);
  const draw = (r) => `| ${Array.from({ length: wide }, (_, i) => r[i] || '').join(' | ')} |`.replace(/ {2,}/g, ' '); return [draw(rows[0] || []), `| ${Array.from({ length: wide }, (_, i) => ({ left: ':---', right: '---:', center: ':---:' })[as[i]] || '---').join(' | ')} |`, ...rows.slice(1).map(draw)].join('\n');
}
function blocks(nodes = []) {
  const out = []; let was = ''; let other = false;
  for (const n of nodes) {
    const kind = n.type === 'taskList' ? 'bulletList' : n.type; let s = '';
    if (n.type === 'paragraph') s = inline(n.content);
    else if (n.type === 'heading') { const t = inline(n.content, { flat: true }); s = t ? `${'#'.repeat(n.attrs?.level || 1)} ${t.replace(/(#+)$/, '\\$1')}` : ''; }
    else if (/List$/.test(n.type)) { other = kind === was && !other; s = list(n, other); }
    else if (n.type === 'blockquote') { const q = blocks(n.content); s = q && q.split('\n').map((l) => l ? `> ${l}` : '>').join('\n'); }
    else if (n.type === 'codeBlock') { const t = (n.content || []).map((x) => x.text || '').join(''); const f = '`'.repeat(Math.max(3, ...(t.match(/^\s*`{3,}/gm) || []).map((x) => x.trim().length + 1))); s = `${f}${(n.attrs?.language || '').replace(/[\s`]/g, '')}\n${t}${t ? '\n' : ''}${f}`; }
    else if (n.type === 'horizontalRule') s = '---'; else if (n.type === 'table') s = table(n); else if (n.type === 'image') s = inline([n]); else s = inline(n.content);
    if (!s) continue; if (kind !== was) other = false; was = kind; out.push(s);
  }
  return out.join('\n\n');
}
export const write = (doc) => blocks(doc.content);
// What you did not touch keeps the exact words an agent or a file wrote it with. So a change of one line is a change of one line.
export function save(doc, was) { const now = write(doc); if (!was) return now; const old = write(parse(was)); if (old === now) return was; if (old === was) return now; const both = merge(old, now, was); return both !== null && write(parse(both)) === now ? both : now; }
