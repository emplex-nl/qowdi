import { useEffect, useRef, useState } from 'react';
import { call, get, post, store, useHear, useStore } from './lib.js';
import { makeEar, openLine, ringing, spoken } from './voice.js';
import { makeLive, makeTalk } from './talk.js';
import { useThread } from './Chat.jsx';
import { Face } from './Face.jsx';
import { Icon, IconButton } from './ui.jsx';
import { Ask } from './Messages.jsx';

// Starts a call, or goes back to the one that is open. The chat can still be on its way: ringing takes a moment anyway.
export const dial = (agent, thread) => { const c = store.get().call; store.set(c && c.agent.id === agent.id ? { callSmall: false } : { call: { at: Date.now(), agent, thread }, callSmall: false }); };
const clock = (s) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${s >= 3600 ? String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function Time({ since }) { const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []); return <span className="time">{clock(Math.max(0, Math.floor((Date.now() - since) / 1000)))}</span>; }
const Round = ({ icon, label, on, end, ...p }) => <button type="button" className={`round ${end ? 'end' : ''}`} aria-pressed={on} {...p}><span><Icon name={icon} size={28} /></span>{label}</button>;

export function Call({ agent, thread: where }) {
  const small = useStore((s) => s.callSmall); const box = useRef(); const face = useRef(); const [state, setState] = useState('calling'); const [said, setSaid] = useState({ text: '' }); const [error, setError] = useState(''); const [muted, setMuted] = useState(false); const [loud, setLoud] = useState(() => localStorage.speaker ? localStorage.speaker === '1' : window.qowdiApp !== 'ios'); const [since, setSince] = useState(0); const [id, setId] = useState('');
  const s = useRef({}).current; const { approvals } = useThread(id);
  const mouth = (v) => face.current?.style.setProperty('--open', v); const end = () => store.set({ call: null });

  useHear('delta', (e) => { if (e.threadId === s.thread && e.kind === 'text') s.talk?.delta?.(e.messageId, e.text); });
  useHear('message', ({ threadId: t, message: m }) => { if (t !== s.thread || m.role !== 'assistant') return; const busy = m.running && m.steps?.at(-1)?.calls?.find((c) => c.status === 'running'); if (busy && s.talk?.state() === 'thinking') setSaid({ text: `${busy.title}…`, soft: true }); if (!m.running) s.last = Math.max(s.last, m.id); s.talk?.message?.(m.id, m.running, m.error); });

  useEffect(() => {
    Object.assign(s, { thread: '', muted: false, line: null, ear: null, talk: null, last: 0 }); let gone = false; let stop = () => {}; const off = new AbortController();
    const voice = async (t, signal) => { const r = await call('POST', 'speech', { text: t, voice: agent.voice, agentId: agent.id, hint: s.heard }, { signal }); return { audio: await r.arrayBuffer(), language: r.headers.get('X-Language') || '' }; };
    // The usual way: what you say is written down, answered and read out.
    const usual = (line, thread) => {
      const talk = s.talk = makeTalk({ line, mouth, voice, languages: navigator.languages, show: setState, caption: setSaid, trouble: (e) => setError(e.message),
        hear: async (blob, language) => (await post(`transcribe${language ? `?language=${language}` : ''}`, blob, { raw: true })).text,
        send: async (content) => { s.heard = content; return (await post(`threads/${thread}/messages`, { content, voice: true })).id; }, stop: () => post(`threads/${thread}/stop`) });
      const ear = makeEar({ rate: line.rate, speaking: talk.speaking, onStart() { setError(''); talk.start(); }, onSure: talk.sure, onEnd: talk.end }); s.ear = ear; s.quiet = ear.end; return talk;
    };
    const live = async (line, thread) => {
      const talk = s.talk = makeLive({ line, mouth, show: (v) => { if (v === 'hearing') setError(''); setState(v); }, caption: setSaid, trouble: (e) => setError(e.message), started() { stop(); setSince(Date.now()); },
        send: (bytes) => post(`threads/${thread}/live/sound`, bytes, { raw: true, signal: off.signal }), heard: (item, ms) => post(`threads/${thread}/live/heard`, { item, ms }, { signal: off.signal }).catch(() => {}) });
      s.ear = talk.mic; s.quiet = talk.quiet; let why = 'The live line dropped. The call goes on the usual way.'; let late;
      try {
        const r = await call('POST', `threads/${thread}/live`, { language: navigator.language }, { signal: off.signal }); const read = r.body.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
        for (;;) { const { done, value } = await Promise.race([read.read(), new Promise((_, no) => { clearTimeout(late); late = setTimeout(no, 40_000, new Error(why)); })]); if (done) break; const list = (rest + value).split('\n'); rest = list.pop(); for (const l of list) { const e = JSON.parse(l); if (e.t === 'fail') why = e.message; else talk.event(e); } }
      } catch (e) { if (e.status) why = `${e.message} The call goes on the usual way.`; } finally { clearTimeout(late); }
      off.abort(); if (gone) return false; const talked = !!talk.state(); talk.close(); setError(why); setTimeout(() => setError((e) => e === why ? '' : e), 8000); if (!talked) return true; usual(line, thread).follow(s.last); setState('listening'); return false;
    };
    (async () => {
      try {
        // It rings while the agent wakes up and thinks of something to say, and not longer than that.
        const [line, thread] = await Promise.all([openLine((c) => { if (!s.muted) s.ear?.(c); }, end), where]); if (gone) return line.close(); s.line = line; s.thread = thread; setId(thread); line.speaker(loud); stop = ringing(line);
        const models = store.get().me.status.live; if (Object.values(models || {}).some(Boolean)) { const t = (await get(`threads/${thread}`)).thread; if (gone) return; if (!t.engine && t.kind !== 'code' && models[t.provider] && !await live(line, thread)) return; }
        const began = Date.now(); const { text } = await post(`threads/${thread}/greet`, { language: navigator.language }); if (gone) return; s.heard = text; const hello = await voice(spoken(text)); if (gone) return; await new Promise((ok) => setTimeout(ok, 1400 - (Date.now() - began))); if (gone) return;
        stop(); setSince(Date.now()); usual(line, thread).open(text, hello);
      } catch (e) { if (gone) return; stop(); setError(e.message); setState('stopped'); }
    })();
    let lock; navigator.wakeLock?.request('screen').then((l) => { if (gone) l.release(); else lock = l; }).catch(() => {});
    return () => { gone = true; off.abort(); stop(); s.talk?.close(); s.line?.close(); lock?.release(); };
  }, []);
  useEffect(() => { const d = box.current; if (small) d.close(); else if (!d.open) { d.showModal(); d.focus(); } }, [small]);

  const mute = () => { s.muted = !muted; s.line?.mute(!muted); if (!muted) s.quiet?.(); setMuted(!muted); }; const speaker = () => { localStorage.speaker = loud ? '0' : '1'; s.line?.speaker(!loud); setLoud(!loud); };
  const label = { calling: 'Calling…', stopped: 'Could not connect', listening: 'Listening', hearing: 'Listening', thinking: 'Thinking', talking: 'Speaking' }[state]; const now = approvals.length ? 'Needs your OK' : muted && ['listening', 'hearing'].includes(state) ? 'Muted' : label; const time = since ? <Time since={since} /> : label;
  return <>{small && <div className="callbar" role="region" aria-label="Call"><button type="button" onClick={() => store.set({ callSmall: false })}><Face look={agent.look} size={30} /><span className="grow cut"><strong>{agent.name}</strong> <span className="muted">{approvals.length ? 'Needs you' : time}</span></span></button><IconButton icon={muted ? 'muted' : 'mic'} label="Mute" on={muted} onClick={mute} /><button type="button" className="hang" aria-label="End call" onClick={end}><Icon name="call" size={18} /></button></div>}
    <dialog ref={box} tabIndex={-1} className="call" data-state={approvals.length ? 'asking' : state} aria-label={`Call with ${agent.name}`} onCancel={(e) => { e.preventDefault(); store.set({ callSmall: true }); }}>
      <div className="fold"><IconButton icon="less" label="Back to the chat" onClick={() => store.set({ callSmall: true })} /></div>
      <div className="whom"><h1>{agent.name}</h1><p className="muted">{time}</p></div>
      <Face look={agent.look} innerRef={face} size={Math.round(Math.min(240, innerWidth * .54, innerHeight * .3))} />
      <p className="mood muted" role="status">{since ? now : ''}</p>
      <div className="words">{approvals.length ? approvals.map((a) => <Ask key={a.id} ask={a} />) : error ? <p role="alert">{error}</p> : <p className={said.soft ? 'muted' : ''}>{said.text}</p>}</div>
      <div className="keys"><Round icon={muted ? 'muted' : 'mic'} label="Mute" on={muted} onClick={mute} /><Round icon="call" label="End" end onClick={end} /><Round icon={loud ? 'volume' : 'quiet'} label="Speaker" on={loud} onClick={speaker} /></div>
    </dialog></>;
}
