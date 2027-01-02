import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { Bold, CodeXml, Code, Columns3, Heading1, Heading2, Heading3, Image as ImageIcon, Italic, Link2, List, ListOrdered, ListTodo, Minus, Pilcrow, Quote, Rows3, Strikethrough, Table2, Trash2 } from 'lucide-react';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { attempt, file, upload } from '../lib.js';
import { Btn, IconButton } from '../ui.jsx';
import { Face } from '../Face.jsx';
import { kit, ours, Picture, safe } from './kit.js';
import { calm, Fresh, renew } from './live.js';
import { parse, write } from './markdown.js';

// A picture of Qowdi is shown. One from elsewhere stays a name, because loading it would tell its owner that you read this.
const Shown = Picture.extend({ addNodeView: () => ({ node }) => {
  const dom = document.createElement('span'); dom.className = 'pic'; const { src, alt } = node.attrs;
  if (ours(src)) { const img = new Image(); img.src = file(src.split('/').pop()); img.alt = alt || ''; img.draggable = false; img.onerror = () => { dom.className = 'pic away'; dom.textContent = 'This picture is gone'; }; dom.append(img); } else { dom.className = 'pic away'; dom.textContent = alt ? `Picture from another site: ${alt}` : 'Picture from another site'; }
  return { dom };
} });
const KINDS = [
  ['Text', 'plain paragraph', Pilcrow, (c) => c.setParagraph()], ['Heading 1', 'big title', Heading1, (c) => c.setHeading({ level: 1 })], ['Heading 2', 'title', Heading2, (c) => c.setHeading({ level: 2 })], ['Heading 3', 'small title', Heading3, (c) => c.setHeading({ level: 3 })],
  ['Bullet list', 'points', List, (c) => c.toggleBulletList()], ['Numbered list', 'ordered', ListOrdered, (c) => c.toggleOrderedList()], ['To-do list', 'task check', ListTodo, (c) => c.toggleTaskList()], ['Quote', 'blockquote', Quote, (c) => c.setBlockquote()], ['Code', 'block program', CodeXml, (c) => c.setCodeBlock()],
  ['Table', 'grid', Table2, (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })], ['Picture', 'image photo upload', ImageIcon, null], ['Divider', 'line rule', Minus, (c) => c.setHorizontalRule()],
];
const MARKDOWN = /(^|\n)(#{1,6} \S|[-*+] \S|\d+[.)] \S|> |```|\|.+\|)|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\n]+\)/;
const words = (s) => { try { return write({ type: 'doc', content: s.content.toJSON() }); } catch { return s.content.textBetween(0, s.content.size, '\n\n'); } };
const Tool = ({ icon: I, label, on, ...p }) => <button type="button" className="tool" title={label} aria-label={label} aria-pressed={on === undefined ? undefined : !!on} {...p}><I size={17} aria-hidden="true" /></button>;

// What you can do with what is selected, with a link, or with the table you are in
function Tools({ editor, s, agent, onAsk, link, setLink }) {
  const c = () => editor.chain().focus(); const at = (n, a) => s.on.includes(a ? `${n}${a.level}` : n);
  if (link !== null) { const put = (e) => { e.preventDefault(); e.stopPropagation(); const v = link.trim(); const href = !v ? '' : safe(v) ? v : /^[^\s@]+@[^\s@]+\.\w+$/.test(v) ? `mailto:${v}` : `https://${v}`; setLink(null); if (href) c().extendMarkRange('link').setLink({ href }).run(); else c().extendMarkRange('link').unsetLink().run(); };
    return <form className="tools-in" onSubmit={put}><input className="linkto" aria-label="Link address" placeholder="Paste a link" value={link} autoFocus inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setLink(null); editor.commands.focus(); } }} /><Btn size="small">{link.trim() || !s.href ? 'Save' : 'Remove'}</Btn></form>; }
  if (s.empty && s.href) return <div className="tools-in"><a className="linkat cut small" href={safe(s.href) ? s.href : undefined} target="_blank" rel="noopener noreferrer">{s.href.replace(/^https?:\/\//, '')}</a><Btn type="button" size="small" variant="text" onClick={() => setLink(s.href)}>Change</Btn><Btn type="button" size="small" variant="text" onClick={() => c().extendMarkRange('link').unsetLink().run()}>Remove</Btn></div>;
  if (s.empty && at('table')) return <div className="tools-in words"><button type="button" className="tool" onClick={() => c().addRowAfter().run()}><Rows3 size={15} aria-hidden="true" />Add row</button><button type="button" className="tool" onClick={() => c().addColumnAfter().run()}><Columns3 size={15} aria-hidden="true" />Add column</button><span className="bar" /><button type="button" className="tool" onClick={() => c().deleteRow().run()}>Delete row</button><button type="button" className="tool" onClick={() => c().deleteColumn().run()}>Delete column</button><Tool icon={Trash2} label="Delete table" onClick={() => c().deleteTable().run()} /></div>;
  return <div className="tools-in" role="toolbar" aria-label="Text style">{onAsk && !s.empty && <><button type="button" className="tool ask-it" onClick={() => onAsk(words(editor.state.selection.content()))}>{!agent?.plain && <Face look={agent.look} size={18} />}Ask {agent?.name || 'Qowdi'}</button><span className="bar" /></>}
    <Tool icon={Bold} label="Bold" on={at('bold')} onClick={() => c().toggleBold().run()} /><Tool icon={Italic} label="Italic" on={at('italic')} onClick={() => c().toggleItalic().run()} /><Tool icon={Strikethrough} label="Strikethrough" on={at('strike')} onClick={() => c().toggleStrike().run()} /><Tool icon={Code} label="Code" on={at('code')} onClick={() => c().toggleCode().run()} /><Tool icon={Link2} label="Link" on={!!s.href} onClick={() => setLink(s.href || '')} /><span className="bar" />
    <Tool icon={Heading2} label="Heading" on={at('heading', { level: 2 })} onClick={() => c().toggleHeading({ level: 2 }).run()} /><Tool icon={Heading3} label="Small heading" on={at('heading', { level: 3 })} onClick={() => c().toggleHeading({ level: 3 }).run()} /><Tool icon={List} label="Bullet list" on={at('bulletList')} onClick={() => c().toggleBulletList().run()} /><Tool icon={ListTodo} label="To-do list" on={at('taskList')} onClick={() => c().toggleTaskList().run()} /><Tool icon={Quote} label="Quote" on={at('blockquote')} onClick={() => c().toggleBlockquote().run()} /></div>;
}
// Typing / anywhere gives everything a page can hold
function Slash({ menu, list, at, onPick, onPoint }) {
  const ref = useRef(); useEffect(() => { ref.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  return <ul ref={ref} id="slash" className="slash" role="listbox" aria-label="Add to the page" style={{ left: menu.left, ...(menu.up ? { bottom: menu.bottom } : { top: menu.top }), maxHeight: menu.room }}>{list.map(([name, , I], i) => <li key={name} id={`slash-${i}`} role="option" aria-selected={i === at} className={i === at ? 'sg on' : 'sg'} onPointerMove={() => onPoint(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => onPick(i)}><I size={17} aria-hidden="true" />{name}</li>)}</ul>;
}

export function Editor({ text, label, agent, onChange, onAsk, onSave, onTop, ref }) {
  const coarse = matchMedia('(pointer: coarse)').matches; const box = useRef(); const pick = useRef(); const [link, setLink] = useState(null); const [menu, setMenu] = useState(null); const [at, setAt] = useState(0); const [wait, setWait] = useState(false); const [inside, setInside] = useState(false); const now = useRef({});
  const list = menu ? KINDS.filter(([n, more]) => `${n} ${more}`.toLowerCase().includes(menu.q.toLowerCase().trim())) : [];
  const addFiles = async (files, spot) => { const pics = [...files].filter((f) => f.type.startsWith('image/')); if (!pics.length) return false; setWait(true); for (const f of pics) await attempt(async () => { if (f.size > 25e6) throw new Error(`${f.name} is larger than 25 MB.`); const r = await upload(f); const e = now.current.editor; if (!e || e.isDestroyed) return; e.chain().focus().insertContentAt(Math.min(spot ?? e.state.selection.to, e.state.doc.content.size), { type: 'image', attrs: { src: `/api/files/${r.id}`, alt: (r.name || '').replace(/\.\w+$/, '') } }).run(); }); setWait(false); return true; };
  const choose = (i) => { const k = list[i]; const e = now.current.editor; if (!k || !menu) return; setMenu(null); const c = e.chain().focus().deleteRange({ from: menu.from, to: e.state.selection.from }); if (k[3]) k[3](c).run(); else { c.run(); pick.current.click(); } };
  // Where the / is, as long as you only typed letters after it
  const watch = (e) => {
    const { selection: { empty, $from } } = e.state; const before = empty && $from.parent.isTextblock && !$from.parent.type.spec.code && e.isFocused ? $from.parent.textBetween(0, $from.parentOffset, '\n', '￼') : ''; const m = /(?:^|\s)\/([\p{L}\d -]{0,16})$/u.exec(before);
    if (!m) { now.current.shut = ''; return setMenu(null); } const from = $from.pos - m[1].length - 1; if (now.current.shut === from || !KINDS.some(([n, more]) => `${n} ${more}`.toLowerCase().includes(m[1].toLowerCase().trim()))) return setMenu(null);
    const p = e.view.coordsAtPos(from); const b = box.current.getBoundingClientRect(); const scroll = box.current.closest('.sheet-page').getBoundingClientRect(); const below = scroll.bottom - p.bottom - 12; const up = below < 220 && p.top - scroll.top > below; setMenu((o) => { if (o?.from !== from || o.q !== m[1]) setAt(0); return { from, q: m[1], left: Math.min(p.left - b.left, b.width - 230), top: p.bottom - b.top + 6, bottom: b.bottom - p.top + 6, up, room: Math.max(120, Math.min(340, up ? p.top - scroll.top - 12 : below)) }; });
  };
  const editor = useEditor({
    extensions: [...kit({ picture: Shown, code: CodeBlockLowlight }).map((x) => x.name === 'soft' ? x.configure({ save: () => now.current.onSave?.() }) : x), Fresh, Placeholder.configure({ placeholder: ({ node, editor: e }) => node.type.name === 'heading' ? `Heading ${node.attrs.level}` : e.isEmpty ? 'Start writing, or type / for lists, tables and more' : node.type.name === 'paragraph' ? 'Type / for more' : '' })],
    content: parse(text), shouldRerenderOnTransaction: false,
    onUpdate: ({ editor: e, transaction: t }) => { if (!t.getMeta('live') && t.docChanged) { now.current.onChange(); calm(e); } watch(e); }, onSelectionUpdate: ({ editor: e }) => { setLink(null); watch(e); }, onFocus: () => setInside(true), onBlur: ({ event }) => { if (!event?.relatedTarget?.closest?.('.fmt')) setInside(false); setMenu(null); },
    editorProps: {
      attributes: { class: 'write', 'aria-label': label, role: 'textbox', 'aria-multiline': 'true' }, clipboardTextSerializer: (s) => words(s),
      handleKeyDown(view, e) {
        const n = now.current; if (e.isComposing) return false;
        if (n.menu && n.list.length) { const l = n.list.length; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { setAt((n.at + (e.key === 'ArrowDown' ? 1 : l - 1)) % l); return true; } if (e.key === 'Enter' || e.key === 'Tab') { n.choose(n.at); return true; } if (e.key === 'Escape') { n.shut = n.menu.from; setMenu(null); return true; } }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && (!view.state.selection.empty || n.editor.isActive('link'))) { setLink(n.editor.getAttributes('link').href || ''); return true; }
        if (e.key === 'ArrowUp' && !e.shiftKey && view.state.selection.empty && view.state.selection.$from.before(1) === 0 && view.endOfTextblock('up')) { n.onTop?.(); return true; } return false;
      },
      handleClick(view, pos, e) { const a = (e.metaKey || e.ctrlKey) && e.target.closest?.('a[href]'); if (a && safe(a.getAttribute('href'))) { window.open(a.href, '_blank', 'noopener'); return true; } return false; },
      handlePaste(view, e) { const d = e.clipboardData; if (!d) return false; if (d.files.length && [...d.files].some((f) => f.type.startsWith('image/')) && !d.getData('text/html').includes('<p')) { addFiles(d.files); return true; } const t = d.getData('text/plain'); if (!t || d.getData('text/html') || view.state.selection.$from.parent.type.spec.code || !MARKDOWN.test(t)) return false; const c = parse(t.replace(/\r\n?/g, '\n')).content; now.current.editor.chain().focus().insertContent(c.length === 1 && c[0].type === 'paragraph' ? c[0].content || [] : c).run(); return true; },
      handleDrop(view, e, slice, moved) { const files = e.dataTransfer?.files; if (moved || !files?.length) return false; e.preventDefault(); addFiles(files, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos); return true; },
    },
  }, []);
  Object.assign(now.current, { editor, menu, list, at, choose, onChange, onSave, onTop });
  const s = useEditorState({ editor, selector: ({ editor: e }) => e ? { empty: e.state.selection.empty, href: e.getAttributes('link').href || '', on: [...['bold', 'italic', 'strike', 'code', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'table', 'codeBlock'].filter((n) => e.isActive(n)), ...[1, 2, 3].filter((level) => e.isActive('heading', { level })).map((l) => `heading${l}`)] } : { empty: true, href: '', on: [] } });
  useEffect(() => { const d = editor?.view?.dom; if (!d) return; if (menu && list.length) { d.setAttribute('aria-controls', 'slash'); d.setAttribute('aria-activedescendant', `slash-${at}`); } else { d.removeAttribute('aria-controls'); d.removeAttribute('aria-activedescendant'); } }, [!!menu, at, list.length]);
  useImperativeHandle(ref, () => ({ doc: () => editor.state.doc.toJSON(), put: (t, light) => renew(editor, parse(t), light), calm: () => calm(editor), focus: (w = 'start') => { editor.view.focus(); editor.commands.focus(w); }, get empty() { return editor.isEmpty; } }), [editor]);
  if (!editor) return null; const tools = <Tools editor={editor} s={s} agent={agent} onAsk={onAsk} link={link} setLink={setLink} />;
  return <><div className="paper" ref={box}><EditorContent editor={editor} />{menu && !!list.length && <Slash menu={menu} list={list} at={Math.min(at, list.length - 1)} onPick={choose} onPoint={(i) => i !== at && setAt(i)} />}
    {!coarse && <BubbleMenu editor={editor} className="bubble" updateDelay={80} options={{ placement: 'top-start', offset: 8, flip: true, shift: { padding: 10 } }} shouldShow={({ editor: e, state, element }) => { const { selection: x } = state; if (!e.isEditable || (!e.isFocused && !element.contains(document.activeElement))) return false; if (x.node) return false; return x.empty ? e.isActive('link') || e.isActive('table') : !e.isActive('codeBlock') && !!state.doc.textBetween(x.from, x.to).trim(); }}>{tools}</BubbleMenu>}
    <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />{wait && <p className="muted small shine" role="status">Adding the picture…</p>}</div>
    {coarse && (inside || link !== null) && <div className="fmt" onPointerDown={(e) => { if (!e.target.closest('input')) e.preventDefault(); }} onMouseDown={(e) => { if (!e.target.closest('input')) e.preventDefault(); }}>{tools}{link === null && !(s.empty && (s.href || s.on.includes('table'))) && <IconButton icon="pictures" label="Add a picture" onClick={() => pick.current.click()} />}</div>}</>;
}
