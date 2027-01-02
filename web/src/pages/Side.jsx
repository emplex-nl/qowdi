import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { agentOf, attempt, get, post, useLoad, useStore } from '../lib.js';
import { Btn, Choose, Do, Icon, IconButton, Trouble } from '../ui.jsx';
import { Acts, Ask, Message } from '../Messages.jsx';
import { Composer, Preview, useThread } from '../Chat.jsx';
import { Browser } from '../Browser.jsx';
import { Face } from '../Face.jsx';
import { useFollow } from '../scroll.js';
import { useReading } from '../news.jsx';
import { ChatTasks } from '../Working.jsx';
import { isPartner, usual } from '../providers.jsx';

const FULL = [['Continue writing', 'Continue this page where it stops, in the same style.'], ['Make it shorter', 'Make this page shorter and clearer. Keep what matters.'], ['Fix the spelling', 'Fix spelling and grammar in this page. Change nothing else.'], ['Summarise', 'Give me a short summary of this page here in the chat. Do not change the page.']];
const PART = [['Rewrite', 'Rewrite this part so it reads better.'], ['Shorter', 'Make this part shorter.'], ['Longer', 'Work this part out in more detail.'], ['Fix the spelling', 'Fix spelling and grammar in this part only.']];
const NEW = [['Write a first version', 'Write a first version of this page. The title says what it is about.'], ['Make an outline', 'Make an outline for this page with headings and a few words under each. The title says what it is about.']];

// The chat next to a page. Each agent has its own chat with this page, and always works in the newest text.
export function Side({ page, agentId, onAgent, part, onPart, ready, titled, empty, calm, onClose }) {
  const me = useStore((s) => s.me); const online = useStore((s) => s.online); const agent = agentOf(me, agentId) || me.plain; const plain = !!agent.plain; const was = useLoad(`pages/${page}/chat?agent=${plain ? '' : agent.id}`); const [mine, setMine] = useState(null); const id = mine?.of === agent.id ? mine.id : was.data?.id || '';
  const t = useThread(id || undefined); const [pending, setPending] = useState(null); const [made, setMade] = useState(null); const [web, setWeb] = useState(false); const { ref, away, open, settle, follow, box } = useFollow();
  useLayoutEffect(() => { setPending(null); setMade(null); setWeb(false); open(); }, [agent.id]); useLayoutEffect(settle, [t.loading, id]);
  const by = plain ? usual(me.status) : t.thread?.provider || agent.use?.provider || me.status.engine; const partner = isPartner(by);
  const messages = useMemo(() => pending && !t.messages.some((m) => m.role === 'user' && m.id > pending.after) ? [...t.messages, pending] : t.messages, [t.messages, pending]);
  const running = t.messages.findLast((m) => m.role === 'assistant')?.running; const last = messages.at(-1); const busy = running || !!last?.pending || (last?.role === 'user' && t.thread?.busy !== false && !!id && !t.loading);
  const send = async (m, files) => {
    setPending({ id: 'pending', role: 'user', content: m.content, files, pending: true, after: t.messages.at(-1)?.id || 0 }); follow(); const text = part; onPart('');
    try { await ready(); const to = id || (await post('threads', { agentId: plain ? undefined : agent.id, page })).id; if (!id) setMine({ of: agent.id, id: to }); await post(`threads/${to}/messages`, { ...m, page: { id: page, ...(text && { text }) } }); t.load(); } catch (e) { setPending(null); onPart(text); throw e; }
  };
  const now = useRef({}); now.current = { edit: async (m, content) => { await ready(); await post(`threads/${id}/edit`, { messageId: m.id, content }); setPending(null); follow(); }, retry: async () => { await ready(); await post(`threads/${id}/retry`); follow(); } };
  const acts = useMemo(() => ({ busy: !!busy, voice: agent.voice, agentId: agent.id, edit: id && ((...a) => now.current.edit(...a)), retry: id && (() => now.current.retry()), preview: setMade, browser: () => setWeb(true), page }), [!!busy, agent.voice, agent.id, id, page]);
  useReading((tid) => tid === id && !!box()?.clientHeight && !t.loading, [id, t.loading, messages.length]);
  if (made) return <Preview made={made} onClose={() => setMade(null)} />; if (web) return <Browser key={agent.id} agent={agent} onClose={() => setWeb(false)} />;
  const newest = last?.steps?.at(-1); const quiet = running && !newest?.text && !newest?.calls?.some((c) => c.status === 'running'); const doing = me.status.state.drawing ? 'Making a picture…' : by === 'local' && !me.status.state.ready.chat ? 'Waking up the model…' : 'Thinking…'; const waits = busy && quiet !== false && !t.approvals.length;
  const fresh = !messages.length && !t.loading && (was.data || mine); const ideas = part ? PART : empty ? titled ? NEW : [] : FULL;
  return <Acts value={acts}><header className="top side-top">{!plain && <Face look={agent.look} size={26} state={busy ? 'working' : 'idle'} />}<div className="grow">{me.agents.length ? <Choose variant="borderless" label="Agent" value={agent.id} onChange={onAgent} options={[[me.plain.id, 'Qowdi'], ...me.agents.map((a) => [a.id, a.name])]} /> : <h2>Qowdi</h2>}</div>{!!messages.length && <IconButton icon="write" label="New chat about this page" disabled={!!busy} onClick={() => { setMine({ of: agent.id, id: '' }); setPending(null); }} />}<IconButton icon="close" label="Close the chat" onClick={onClose} /></header>
    <div className={`talk ${fresh ? 'fresh-side' : ''}`}><div className="logs">{t.error || was.error ? <div className="fill"><Trouble error={t.error || was.error} retry={t.error ? t.load : was.reload} /></div> : fresh ? <div className="calm"><p>{empty ? `Say what this page should become, and ${plain ? 'it gets written here' : `${agent.name} writes it here`}.` : `Ask about this page, or say what should change.`}</p></div>
      : <main className="log" ref={ref} tabIndex={0} aria-label="Conversation about this page"><ol className="col" aria-live="polite" aria-busy={!!running}>{messages.map((m) => <Message key={m.pending || (pending && m.role === 'user' && m === messages.find((x) => x.role === 'user' && x.id > pending.after)) ? `sent-${pending.after}` : m.id} m={m} agent={agent} last={m === last} extra={waits && m === last && m.running ? <p className="shine" role="status">{doing}</p> : null} />)}{t.approvals.map((a) => <li key={a.id}><Ask ask={a} /></li>)}
        {waits && !last?.running && <li className="now">{!plain && <Face look={agent.look} size={28} state="thinking" />}<span className="shine" role="status">{doing}</span></li>}{!busy && last?.error && <li className="stack" role="alert"><p className="bad">{last.error}</p><div className="row"><Do act={() => now.current.retry()}>Try again</Do></div></li>}</ol></main>}
      {away && !fresh && <button type="button" className="jump" aria-label="Go to the latest message" onMouseDown={(e) => e.preventDefault()} onClick={follow}><ArrowDown size={18} aria-hidden="true" /></button>}</div>
      {id && <ChatTasks id={id} />}
      {(fresh || part) && !busy && !!ideas.length && <div className="start">{ideas.map(([n, x]) => <Btn key={n} type="button" shape="round" size="small" onClick={() => attempt(() => send({ content: x }))}>{n}</Btn>)}</div>}
      {part && <div className="part-of small"><Icon name="file" size={15} /><span className="grow cut">{part.replace(/\s+/g, ' ')}</span><IconButton icon="close" size="small" label="Ask about the whole page" onClick={() => onPart('')} /></div>}
      <Composer busy={!!busy} draftKey={`draft-page-${page}-${agent.id}`} calm={calm} call={part} hint={part ? 'What should change here?' : plain ? 'Ask about this page' : `Message ${agent.name}`} onSend={send} onStop={() => attempt(() => post(`threads/${id}/stop`))} partner={partner} />
      {!online && <p className="muted small offline" role="status">Reconnecting…</p>}</div></Acts>;
}
