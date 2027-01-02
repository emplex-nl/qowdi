import { DndContext, DragOverlay, MeasuringStrategy, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { attempt, chatOf, go, loadMe, put, store, useStore } from './lib.js';
import { Btn, Check, Field, Form, Icon, IconButton, More, Sheet, Sure } from './ui.jsx';
import { Face } from './Face.jsx';
import { Mark, top } from './news.jsx';

// Your agents in the sidebar: in the order you like, loose or in folders. Dragging and the menu of a row do the same things.
const inside = (me, id) => me.agents.filter((a) => (a.folder || '') === id);
const move = (agents, id, folder, before) => { const rest = agents.filter((a) => a.id !== id); const at = before ? rest.findIndex((a) => a.id === before) : -1; rest.splice(at < 0 ? rest.length : at, 0, { ...agents.find((a) => a.id === id), folder }); return rest; };
const step = (list, id, by) => { const at = list.findIndex((x) => x.id === id); const to = at + by; if (to < 0 || to >= list.length) return list; const l = [...list]; l.splice(to, 0, ...l.splice(at, 1)); return l; };
// On the screen at once, and then on the server
const keep = (change) => attempt(async () => {
  store.set({ me: { ...store.get().me, ...change } }); const { folders, agents } = store.get().me;
  try { await put('agents/order', { folders: folders.map(({ id, name }) => ({ id, name })), agents: agents.map((a) => ({ id: a.id, folder: a.folder || '' })) }); } catch (e) { loadMe().catch(() => {}); throw e; }
});
const stepAgent = (a, by) => { const { me } = store.get(); const l = step(inside(me, a.folder || ''), a.id, by); const next = l[l.findIndex((x) => x.id === a.id) + 1]; return keep({ agents: move(me.agents, a.id, a.folder || '', next?.id) }); };

// Where a click on an agent goes, and what there is to tell about it
export function newsOf(a, threads, news) {
  const now = news.filter((x) => x.agentId === a.id && x.kind !== 'code'); const first = top(now); const to = first && (first.state !== 'working' || first.kind === 'chat') ? first : null;
  return { state: first?.state, busy: now.some((x) => x.state === 'working'), href: to ? to.task ? `/tasks/${to.task}` : `/chat/${to.id}` : chatOf(threads, a.id) };
}

function FolderSheet({ folder, onClose, onMade }) {
  const me = useStore((s) => s.me); const [picked, set] = useState(() => new Set(folder ? inside(me, folder.id).map((a) => a.id) : []));
  const save = async ({ name }) => {
    name = name.trim(); if (!name) throw new Error('Give the folder a name.'); const id = folder?.id || `f${Date.now().toString(36)}`; const { folders } = store.get().me;
    const agents = store.get().me.agents.map((a) => picked.has(a.id) ? { ...a, folder: id } : a.folder === id ? { ...a, folder: '' } : a);
    if (await keep({ folders: folder ? folders.map((f) => f.id === id ? { id, name } : f) : [...folders, { id, name }], agents })) { onMade?.(id); onClose(); }
  };
  return <Sheet title={folder ? 'Edit folder' : 'New folder'} onClose={onClose} width={440}><Form onSend={save}><Field label="Name" name="name" defaultValue={folder?.name} maxLength={40} required autoFocus autoComplete="off" />
    {!!me.agents.length && <Field group label="Agents in this folder"><div className="infolder">{me.agents.map((a) => <Check key={a.id} checked={picked.has(a.id)} onChange={(on) => set((s) => { const n = new Set(s); if (on) n.add(a.id); else n.delete(a.id); return n; })}>{a.name}</Check>)}</div></Field>}
    <div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn main>{folder ? 'Save' : 'Create'}</Btn></div></Form></Sheet>;
}
function MoveSheet({ agent, onClose, onNew, onMoved }) {
  const { folders } = useStore((s) => s.me); const at = agent.folder || ''; const to = async (id) => { if (id !== at) await keep({ agents: move(store.get().me.agents, agent.id, id) }); if (id) onMoved(id); onClose(); };
  const row = (id, name) => <li key={id || 'none'}><button type="button" className="item" aria-current={id === at || undefined} onClick={() => to(id)}>{id ? <Icon name="folder" /> : <Icon name="out" />}<span className="grow cut">{name}</span>{id === at && <span className="muted small">Here now</span>}</button></li>;
  return <Sheet title={`Move ${agent.name}`} onClose={onClose} width={440}><ul className="list flat">{folders.map((f) => row(f.id, f.name))}{row('', 'No folder')}</ul><div><Btn type="button" onClick={onNew}>New folder</Btn></div></Sheet>;
}

function Agent({ a, info, at, mark, lifted, onMove }) {
  const drag = useDraggable({ id: `a:${a.id}` }); const drop = useDroppable({ id: `a:${a.id}` }); const group = inside(store.get().me, a.folder || ''); const i = group.findIndex((x) => x.id === a.id);
  return <li ref={drop.setNodeRef} className={`withmenu ${info.state || ''} ${lifted === `a:${a.id}` ? 'lifted' : ''}`} data-drop={mark?.id === `a:${a.id}` ? mark.after ? 'after' : 'before' : undefined}>
    <a ref={drag.setNodeRef} {...drag.listeners} draggable={false} className="item" href={info.href} aria-current={a.id === at ? 'page' : undefined}><Face look={a.look} size={30} state={info.busy ? 'working' : 'idle'} /><span className="tx"><span className="t cut">{a.name}</span></span><Mark state={info.state} /></a>
    <More label={`Options for ${a.name}`} items={() => [['edit', 'Edit', () => go(`/agent/${a.id}`)], ['folder', 'Move to folder', onMove], ['send', 'Move up', () => stepAgent(a, -1), false, i < 1], ['down', 'Move down', () => stepAgent(a, 1), false, i === group.length - 1]]} /></li>;
}
function Folder({ f, open, flip, first, last, state, mark, lifted, children, count, onEdit, onGone }) {
  const drag = useDraggable({ id: `f:${f.id}` }); const head = useDroppable({ id: `f:${f.id}` }); const all = useDroppable({ id: `g:${f.id}` }); const shift = (by) => keep({ folders: step(store.get().me.folders, f.id, by) });
  return <li ref={all.setNodeRef} className={`folder ${lifted === `f:${f.id}` ? 'lifted' : ''} ${mark?.id === `f:${f.id}` ? 'into' : ''}`} data-drop={mark?.id === `g:${f.id}` ? mark.after ? 'after' : 'before' : undefined}>
    <div ref={head.setNodeRef} className={`withmenu ${open ? '' : state || ''}`}><button type="button" ref={drag.setNodeRef} {...drag.listeners} className="item" aria-expanded={open} onClick={flip}><span className="foldicon"><Icon name={open ? 'tree' : 'folder'} /></span><span className="tx"><span className="t cut">{f.name}</span></span>{!open && <Mark state={state} />}<Icon name={open ? 'less' : 'right'} size={15} /></button>
      <More label={`Options for the folder ${f.name}`} items={() => [['edit', 'Edit folder', onEdit], ['send', 'Move up', () => shift(-1), false, first], ['down', 'Move down', () => shift(1), false, last], '-', ['trash', 'Delete folder', onGone, true]]} /></div>
    {open && <ul className="plain">{count ? children : <li className="muted small nobody">Drag agents here</li>}</ul>}</li>;
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// After a drag the browser still sends a click to the link that was held
const swallow = (e) => { e.preventDefault(); e.stopPropagation(); };
export function AgentList({ at, threads, news }) {
  const me = useStore((s) => s.me); const [closed, setClosed] = useState(() => { try { return JSON.parse(localStorage.folds || '[]'); } catch { return []; } });
  const [sheet, setSheet] = useState(null); const [lifted, setLifted] = useState(''); const [mark, setMark] = useState(null); const spot = useRef(null); const [said, say] = useState('');
  const fold = (id, shut) => setClosed((l) => { const n = shut ? [...new Set([...l, id])] : l.filter((x) => x !== id); localStorage.folds = JSON.stringify(n); return n; }); const show = !closed.includes('agents');
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }));
  const folders = me.folders || []; const known = new Set(folders.map((f) => f.id)); const loose = me.agents.filter((a) => !known.has(a.folder)); const infos = new Map(me.agents.map((a) => [a.id, newsOf(a, threads, news)]));
  const nameOf = (key) => key[0] === 'a' ? me.agents.find((a) => a.id === key.slice(2))?.name : folders.find((f) => f.id === key.slice(2))?.name;
  // What lies at the height of the pointer, and which half of it. A folder only goes between folders.
  const hit = ({ active, pointerCoordinates: p, droppableContainers, droppableRects }) => {
    if (!p) return []; const fits = String(active.id)[0] === 'f' ? /^g:/ : /^(a:|f:|loose)/;
    return droppableContainers.filter((d) => fits.test(d.id) && droppableRects.get(d.id)).map((d) => { const r = droppableRects.get(d.id); return { id: d.id, data: { droppableContainer: d, value: p.y < r.top ? r.top - p.y : p.y > r.bottom ? p.y - r.bottom : 0, after: p.y > r.top + r.height / 2 } }; }).sort((x, y) => x.data.value - y.data.value).slice(0, 1);
  };
  const track = ({ active, collisions }) => { const c = collisions?.[0]; const n = c && c.id !== active.id && c.id !== `g:${String(active.id).slice(2)}` ? { id: c.id, after: c.data.after } : null; if (n?.id === spot.current?.id && n?.after === spot.current?.after) return; spot.current = n; setMark(n); };
  const stop = () => { setLifted(''); setMark(null); setTimeout(() => removeEventListener('click', swallow, true), 80); };
  const end = ({ active }) => {
    const m = spot.current; spot.current = null; stop(); if (!m) return; const id = String(active.id).slice(2); const to = m.id.slice(2); const now = store.get().me;
    if (m.id.startsWith('g:')) { const rest = now.folders.filter((f) => f.id !== id); rest.splice(rest.findIndex((f) => f.id === to) + (m.after ? 1 : 0), 0, now.folders.find((f) => f.id === id)); keep({ folders: rest }); } else if (m.id === 'loose') keep({ agents: move(now.agents, id, '') });
    else if (m.id.startsWith('f:')) { keep({ agents: move(now.agents, id, to) }); fold(to, false); } else {
      const other = now.agents.find((a) => a.id === to); const folder = now.folders.some((f) => f.id === other.folder) ? other.folder : ''; const group = inside(now, folder).filter((a) => a.id !== id); const next = m.after ? group[group.findIndex((a) => a.id === to) + 1]?.id : to; keep({ agents: move(now.agents, id, folder, next) });
    }
    say(`${nameOf(active.id)} moved.`);
  };
  const row = (a) => <Agent key={a.id} a={a} info={infos.get(a.id)} at={at} mark={mark} lifted={lifted} onMove={() => setSheet({ move: a })} />; const stateOf = (l) => top(l.map((a) => ({ state: infos.get(a.id).state })).filter((x) => x.state))?.state; const held = lifted && (lifted[0] === 'a' ? me.agents.find((a) => a.id === lifted.slice(2)) : folders.find((f) => f.id === lifted.slice(2)));
  return <section className={`agents ${lifted ? 'moving' : ''}`} aria-label="Agents"><div className="label row"><button type="button" className="folds" aria-expanded={show} onClick={() => fold('agents', show)}>Agents<Icon name={show ? 'less' : 'right'} size={14} />{!show && <Mark state={stateOf(me.agents)} />}</button>
    <More label="New agent or folder" items={[['person', 'New agent', () => go('/agent/new')], ['folder', 'New folder', () => setSheet({ folder: true })]]}><IconButton icon="plus" size="small" label="New agent or folder" /></More></div>
    {show && <DndContext sensors={sensors} collisionDetection={hit} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }} accessibility={{ container: document.body, screenReaderInstructions: { draggable: '' }, announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined } }}
      onDragStart={({ active }) => { spot.current = null; setLifted(String(active.id)); addEventListener('click', swallow, true); navigator.vibrate?.(8); }} onDragMove={track} onDragEnd={end} onDragCancel={() => { spot.current = null; stop(); }}>
      <ul className="plain">{folders.map((f, i) => { const l = inside(me, f.id); return <Folder key={f.id} f={f} open={!closed.includes(f.id)} flip={() => fold(f.id, !closed.includes(f.id))} first={!i} last={i === folders.length - 1} state={stateOf(l)} count={l.length} mark={mark} lifted={lifted} onEdit={() => setSheet({ folder: f })} onGone={() => setSheet({ gone: f })}>{l.map(row)}</Folder>; })}{loose.map(row)}</ul>
      {lifted[0] === 'a' && !loose.length && <Loose on={mark?.id === 'loose'} />}
      {createPortal(<DragOverlay dropAnimation={still() ? null : { duration: 160, easing: 'ease-out' }}>{held && <div className="item heldup">{held.look ? <Face look={held.look} size={30} /> : <span className="foldicon"><Icon name="folder" /></span>}<span className="t cut">{held.name}</span></div>}</DragOverlay>, document.body)}
    </DndContext>}
    <span className="sr" role="status">{said}</span>
    {sheet?.folder && <FolderSheet folder={sheet.folder === true ? null : sheet.folder} onClose={() => setSheet(null)} onMade={(id) => fold(id, false)} />}{sheet?.move && <MoveSheet agent={sheet.move} onClose={() => setSheet(null)} onNew={() => setSheet({ folder: true })} onMoved={(id) => fold(id, false)} />}
    {sheet?.gone && <Sure title={`Delete the folder ${sheet.gone.name}?`} text="The agents in it stay, and stand outside folders again." yes="Delete folder" onClose={() => setSheet(null)} onYes={() => { const now = store.get().me; return keep({ folders: now.folders.filter((f) => f.id !== sheet.gone.id), agents: now.agents.map((a) => a.folder === sheet.gone.id ? { ...a, folder: '' } : a) }); }} />}
  </section>;
}
function Loose({ on }) { const d = useDroppable({ id: 'loose' }); return <p ref={d.setNodeRef} className={`muted small nobody ${on ? 'into' : ''}`}>Outside folders</p>; }
