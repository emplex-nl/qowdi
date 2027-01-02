// Puts a newer text into an open editor. Only what differs is replaced, so your cursor stays, and the changed parts light up.
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { diffArrays } from 'diff';

const key = new PluginKey('fresh');
const blocks = (doc) => { const out = []; doc.forEach((node, at) => out.push({ node, at, end: at + node.nodeSize, text: JSON.stringify(node.toJSON()) })); return out; };
export function renew(editor, json, light) {
  const { state } = editor; const to = state.schema.nodeFromJSON(json); const a = blocks(state.doc); const b = blocks(to); const tr = state.tr; const spots = []; let i = 0; let j = 0;
  const parts = diffArrays(a.map((x) => x.text), b.map((x) => x.text)); const hunks = [];
  for (let n = 0; n < parts.length; n++) { const p = parts[n]; if (!p.added && !p.removed) { i += p.count; j += p.count; continue; } const next = parts[n + 1]; const two = next && (next.added || next.removed); const del = p.removed ? p.count : two && next.removed ? next.count : 0; const add = p.added ? p.count : two && next.added ? next.count : 0; hunks.push([i, i + del, j, j + add]); i += del; j += add; if (two) n++; }
  if (!hunks.length) return false;
  const edge = (l, n, doc) => n < l.length ? l[n].at : doc.content.size;
  for (const [f, g, h, k] of hunks.reverse()) {
    let from = edge(a, f, state.doc); let end = edge(a, g, state.doc); let start = edge(b, h, to); let stop = edge(b, k, to); for (let n = h; n < k; n++) spots.push(n);
    // One paragraph that became another: only the words in it
    if (g - f === 1 && k - h === 1 && a[f].node.type === b[h].node.type && a[f].node.isTextblock && a[f].node.sameMarkup(b[h].node)) { const x = a[f].node.content; const y = b[h].node.content; const s = x.findDiffStart(y); const e = x.findDiffEnd(y); if (s !== null && e) { const over = Math.max(0, s - Math.min(e.a, e.b)); from += 1 + s; start += 1 + s; end = a[f].at + 1 + e.a + over; stop = b[h].at + 1 + e.b + over; } }
    tr.replace(from, end, to.slice(start, stop));
  }
  if (!tr.doc.eq(to)) tr.replaceWith(0, tr.doc.content.size, to.content);
  editor.view.dispatch(tr.setMeta('live', true).setMeta('addToHistory', false).setMeta(key, light ? spots : undefined)); return true;
}
export const calm = (editor) => { if (!editor.isDestroyed && key.getState(editor.state) !== DecorationSet.empty) editor.view.dispatch(editor.state.tr.setMeta('live', true).setMeta('addToHistory', false).setMeta(key, [])); };
export const Fresh = Extension.create({ name: 'fresh', addProseMirrorPlugins: () => [new Plugin({ key, state: { init: () => DecorationSet.empty, apply(tr, was) {
  const spots = tr.getMeta(key); const kept = was.map(tr.mapping, tr.doc); if (!spots) return kept; if (!spots.length) return DecorationSet.empty; const on = new Set(spots); const add = []; let n = 0; tr.doc.forEach((node, at) => { if (on.has(n++)) add.push(Decoration.node(at, at + node.nodeSize, { class: 'fresh' })); }); return kept.add(tr.doc, add);
} }, props: { decorations: (s) => key.getState(s) } })] });
