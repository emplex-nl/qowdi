import { useEffect, useRef, useState } from 'react';
import { attempt, call, get, post, store, useHear, useStore } from './lib.js';
import { makeEar, openLine, ringing, spoken } from './voice.js';
import { makeLive, makeTalk } from './talk.js';
import { useThread } from './Chat.jsx';
import { Face } from './Face.jsx';
import { Btn, Icon, IconButton, Sheet } from './ui.jsx';
import { Ask } from './Messages.jsx';

// Starts a call, or goes back to the one that is open. First it asks how this agent can be called; when something is missing it says what, and no microphone opens.
let dialing = false;
export const dial = async (agent, ring) => {
  if (dialing) return; const c = store.get().call; if (c && c.agent.id === agent.id) return store.set({ callSmall: false });
  dialing = true; const plan = await attempt(() => get(`live/way?agent=${agent.id}`)); dialing = false; if (!plan) return;
  store.set({ call: plan.missing.length ? { at: Date.now(), agent, needs: plan.missing } : { at: Date.now(), agent, plan, thread: ring() }, callSmall: false }); // the chat can still be on its way: ringing takes a moment anyway
};
const NEEDS = { transcribe: 'a dictation model so it can hear you', speech: 'a voice so it can speak', chat: 'a model so it can think', live: 'a live model of OpenRouter, or another way to call' };
function Needs({ agent, needs }) {
  const shut = () => store.set({ call: null }); const list = needs.map((k) => NEEDS[k]);
  return <Sheet title={`${agent.name} cannot take calls yet`} onClose={shut} width={440}><p>Choose {list.length > 1 ? `${list.slice(0, -1).join(', ')}, and ${list.at(-1)}` : list[0]}.</p><div className="ends"><Btn type="button" onClick={shut}>Not now</Btn><Btn main href="/settings/models" onClick={shut}>Open Settings</Btn></div></Sheet>;
}
export const Call = (p) => p.needs ? <Needs {...p} /> : <OnCall {...p} />;
const clock = (s) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${s >= 3600 ? String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function Time({ since }) { const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []); return <span className="time">{clock(Math.max(0, Math.floor((Date.now() - since) / 1000)))}</span>; }
const Round = ({ icon, label, on, end, ...p }) => <button type="button" className={`round ${end ? 'end' : ''}`} aria-pressed={on} {...p}><span><Icon name={icon} size={28} /></span>{label}</button>;

function OnCall({ agent, plan, thread: where }) {
  const small = useStore((s) => s.callSmall); const box = useRef(); const face = useRef(); const [state, setState] = useState('calling'); const [said, setSaid] = useState({ text: '' }); const [error, setError] = useState(''); const [muted, setMuted] = useState(false); const [loud, setLoud] = useState(() => localStorage.speaker ? localStorage.speaker === '1' : window.qowdiApp !== 'ios'); const [since, setSince] = useState(0); const [id, setId] = useState(''); const [work, setWork] = useState(''); const [away, setAway] = useState(false);
  const s = useRef({}).current; const { approvals, messages } = useThread(id); s.asks = approvals.length; s.top = messages.at(-1)?.id || 0; const online = useStore((x) => x.online);
  const tell = (m, tool, again) => { if (!m.running) s.last = Math.max(s.last, m.id); s.talk?.message?.(m.id, m.running, m.error, { tool, again, bye: !!m.steps?.some((x) => x.calls?.some((c) => c.name === 'hang_up' && c.status === 'done')), full: (m.steps || []).map((x) => x.text || '').join('') }); };
  const mouth = (v) => face.current?.style.setProperty('--open', v); const end = () => store.set({ call: null });

  useHear('delta', (e) => { if (e.threadId === s.thread && e.kind === 'text') s.talk?.delta?.(e.messageId, e.text, e.step); });
  useHear('message', ({ threadId: t, message: m }) => { if (t !== s.thread || m.role !== 'assistant') return; const busy = m.running && m.steps?.at(-1)?.calls?.find((c) => c.status === 'running'); setWork(busy?.title || ''); tell(m, !!busy); });
  // The line to the server was gone for a moment: what the agent wrote meanwhile is still said.
  useHear('changed', async (e) => { if (e.what !== 'all' || !s.thread) return; const t = await get(`threads/${s.thread}`).catch(() => null); for (const m of t?.messages || []) if (m.role === 'assistant') tell(m, false, true); });

  useEffect(() => {
    Object.assign(s, { thread: '', muted: false, line: null, ear: null, talk: null, last: 0 }); let gone = false; let stop = () => {}; const off = new AbortController(); const nap = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
    // A network that is gone for a moment does not end the call.
    const stay = async (act) => { for (let n = 0; ; n++) try { const r = await act(n); if (n) setAway(false); return r; } catch (e) { if (e.status !== 0 || gone || n > 20) { setAway(false); throw e; } setAway(true); await nap(1500); } };
    const leave = () => setTimeout(() => { if (!gone) end(); }, 500);
    const voice = async (t, signal) => { const r = await stay(() => call('POST', 'speech', { text: t, voice: agent.voice, agentId: agent.id, hint: s.heard }, { signal })); return { audio: await r.arrayBuffer(), language: r.headers.get('X-Language') || '' }; };
    // The usual way: what you say is written down, answered and read out.
    const usual = (line, thread) => {
      const talk = s.talk = makeTalk({ line, mouth, voice, languages: navigator.languages, show: setState, caption: setSaid, leave, trouble: (e) => setError(e.message),
        waits: () => !!s.asks, timed: (t) => { try { performance.measure('qowdi:answer', { start: t.spoke, end: t.sound, detail: { words: t.text - t.spoke, first: t.word - t.spoke, sound: t.sound - t.spoke } }); } catch { /* only for measuring */ } },
        hear: async (blob, language, signal) => (await stay(() => post(`transcribe${language ? `?language=${language}` : ''}`, blob, { raw: true, signal }))).text,
        // When the answer got lost on the way, the message may have arrived. It is never sent twice.
        send: async (content) => { s.heard = content; const { top } = s; return stay(async (n) => { const had = n && (await get(`threads/${thread}`)).messages.findLast((m) => m.role === 'user' && m.id > top && m.content === content); return had ? had.id : (await post(`threads/${thread}/messages`, { content, voice: true })).id; }); },
        stop: async (cut) => { if (!cut || !await post(`threads/${thread}/live/cut`, cut).catch(() => null)) await post(`threads/${thread}/stop`); } });
      const ear = makeEar({ rate: line.rate, speaking: talk.speaking, onStart() { setError(''); talk.start(); }, onSure: talk.sure, onPause: talk.maybe, onResume: talk.resume, onEnd: talk.end, patience: talk.patience }); s.ear = ear; s.quiet = ear.end; return talk;
    };
    // One model that hears and speaks. Gives true when the usual way has to begin with a hello.
    const live = async (line, thread) => {
      let why = ''; let up = false; let tries = 0;
      for (;;) {
        const part = new AbortController(); const cut = () => part.abort(); off.signal.addEventListener('abort', cut); let over = false; let late; let net = false;
        const talk = s.talk = makeLive({ line, mouth, show: (v) => { if (v === 'hearing') setError(''); setState(v); }, caption: setSaid, leave, trouble: (e) => setError(e.message), started() { stop(); setSince((v) => v || Date.now()); },
          send: (bytes) => post(`threads/${thread}/live/sound`, bytes, { raw: true, signal: part.signal }), heard: (item, ms) => post(`threads/${thread}/live/heard`, { item, ms }, { signal: part.signal }).catch(() => {}) });
        s.ear = talk.mic; s.quiet = talk.quiet;
        try {
          const r = await call('POST', `threads/${thread}/live`, { language: navigator.language, ...(up && { again: true }) }, { signal: part.signal }); const read = r.body.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
          for (;;) { const { done, value } = await Promise.race([read.read(), new Promise((_, no) => { clearTimeout(late); late = setTimeout(no, 40_000, new Error('quiet')); })]); if (done) { net = !over; break; } const list = (rest + value).split('\n'); rest = list.pop(); for (const l of list) { const e = JSON.parse(l); if (e.t === 'ready') { tries = 0; setAway(false); } if (e.t === 'fail') { over = true; why = e.message; } else talk.event(e); } }
        } catch (e) { net = !over && (!e.status || e.status === 409); if (!over && e.status) why = `${e.message}${plan.spare ? ' The call goes on the usual way.' : ''}`; } finally { clearTimeout(late); off.signal.removeEventListener('abort', cut); part.abort(); }
        if (gone) return false; up ||= !!talk.state(); talk.close(); s.ear = null; if (!net || !up || ++tries > 8) break; setAway(true); await nap(Math.min(4000, 700 * tries)); if (gone) return false; // the line to your server dropped: the same call goes on
      }
      setAway(false); why ||= `The live line dropped.${plan.spare ? ' The call goes on the usual way.' : ''}`; setError(why); if (!plan.spare) { stop(); setState('stopped'); return false; }
      setTimeout(() => setError((e) => e === why ? '' : e), 8000); if (!up) return true; usual(line, thread).follow(s.last); setState('listening'); return false;
    };
    (async () => {
      try {
        // It rings while the agent wakes up and thinks of something to say, and not longer than that.
        const [line, thread] = await Promise.all([openLine((c) => { if (!s.muted) s.ear?.(c); }, end), where]); if (gone) return line.close(); s.line = line; s.thread = thread; setId(thread); line.speaker(loud); stop = ringing(line);
        if (plan.way === 'openrouter' && !await live(line, thread)) return;
        const began = Date.now(); const { text } = await post(`threads/${thread}/greet`, { language: navigator.language }); if (gone) return; s.heard = text; const hello = await voice(spoken(text)); if (gone) return; await new Promise((ok) => setTimeout(ok, 1400 - (Date.now() - began))); if (gone) return;
        stop(); setSince(Date.now()); usual(line, thread).open(text, hello);
      } catch (e) { if (gone) return; stop(); setError(e.message); setState('stopped'); }
    })();
    let lock; navigator.wakeLock?.request('screen').then((l) => { if (gone) l.release(); else lock = l; }).catch(() => {});
    return () => { gone = true; off.abort(); stop(); s.talk?.close(); s.line?.close(); lock?.release(); };
  }, []);
  useEffect(() => { const d = box.current; if (small) d.close(); else if (!d.open) { d.showModal(); d.focus(); } }, [small]);

  const mute = () => { s.muted = !muted; s.line?.mute(!muted); if (!muted) s.quiet?.(); setMuted(!muted); }; const speaker = () => { localStorage.speaker = loud ? '0' : '1'; s.line?.speaker(!loud); setLoud(!loud); };
  const label = { calling: 'Calling…', stopped: since ? 'The call has ended' : 'Could not connect', listening: 'Listening', hearing: 'Listening', thinking: work ? `${work}…` : 'Thinking', talking: 'Speaking' }[state]; const lost = (away || !online) && since && state !== 'stopped'; const now = lost ? 'Reconnecting…' : approvals.length ? 'Needs your OK' : muted && ['listening', 'hearing'].includes(state) ? 'Muted' : label; const time = since && state !== 'stopped' ? <Time since={since} /> : label;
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
