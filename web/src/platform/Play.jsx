import { CopyButton, Highlighter, Markdown, Segmented } from '@lobehub/ui';
import { ArrowUp, Code as CodeIcon, FileAudio, Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { attempt, count, copy, useStore } from '../lib.js';
import { Area, Btn, Choose, Field, IconButton, More, Page, Sheet, Tick } from '../ui.jsx';
import { events, fetchV1, formOf, size, useModels, useV1, v1, voiceName } from './api.js';
import { snippet } from './code.js';

const LANGS = [['python', 'Python'], ['javascript', 'JavaScript'], ['bash', 'cURL']];
// One frame for every playground: the work, the settings next to it (a sheet on the phone) and the code.
function Lab({ title, kind, settings, code, onClear, children }) {
  const [show, setShow] = useState(''); const [lang, setLang] = useState('python'); const models = useModels(kind);
  const knobs = <div className="knobs">{models[0] && <Field label="Model" group><span className="cut">{models[0].id}</span></Field>}{settings}</div>;
  return <Page title={title} bare actions={<>{onClear && <Btn type="button" variant="text" onClick={onClear}>Clear</Btn>}<Btn type="button" icon={<CodeIcon size={16} />} onClick={() => setShow('code')}>Code</Btn><span className="phone"><IconButton icon="settings" label="Settings" onClick={() => setShow('knobs')} /></span></>}>
    <div className="lab">{children}<aside className="side-knobs" aria-label="Settings">{knobs}</aside></div>
    {show === 'knobs' && <Sheet title="Settings" onClose={() => setShow('')}>{knobs}</Sheet>}
    {show === 'code' && <Sheet title="Code" width={720} onClose={() => setShow('')}><Segmented aria-label="Language" value={lang} onChange={setLang} options={LANGS.map(([value, label]) => ({ value, label }))} style={{ justifySelf: 'start' }} /><Highlighter key={lang} language={lang} variant="filled" copyable>{snippet(lang, ...code())}</Highlighter></Sheet>}</Page>;
}
const Prompt = ({ value, onChange, onSend, label, busy, onStop, left, chips, can = value.trim() }) => <form className="composer" onSubmit={(e) => { e.preventDefault(); if (!busy && can) onSend(); }}><div className="box">{chips}<Area variant="borderless" rows={1} aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); if (!busy && can) onSend(); } }} />
  <div className="tools">{left}<span className="grow" />{busy ? <Btn type="button" main shape="circle" aria-label="Stop" icon={<Square size={14} fill="currentColor" />} onClick={onStop} /> : <Btn main shape="circle" aria-label="Send" icon={<ArrowUp size={18} />} disabled={!can} />}</div></div></form>;
const PHOTO = 'image/png,image/jpeg,image/webp';
function Clip({ files, set, accept, label }) { const pick = useRef(); return <><input ref={pick} type="file" accept={accept} multiple hidden onChange={(e) => { const l = [...e.target.files]; e.target.value = ''; set([...files, ...l].slice(0, 4)); }} /><IconButton icon="clip" label={label} onClick={() => pick.current.click()} /></>; }
const Chips = ({ files, set }) => !!files.length && <ul className="chips plain">{files.map((f, i) => <li key={i}>{f.type.startsWith('image/') && <Thumb file={f} />}<span className="cut">{f.name}</span><IconButton icon="close" size="small" label={`Remove ${f.name}`} onClick={() => set(files.filter((x) => x !== f))} /></li>)}</ul>;
function Thumb({ file }) { const [url, set] = useState(); useEffect(() => { const u = URL.createObjectURL(file); set(u); return () => URL.revokeObjectURL(u); }, [file]); return url ? <img src={url} alt="" /> : null; }
const dataUrl = (file) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('That file could not be read.')); r.readAsDataURL(file); });
// Work that can be stopped, and stops when you leave the page
function useWork() { const [busy, set] = useState(false); const now = useRef(null); useEffect(() => () => now.current?.abort(), []); return { busy, stop: () => now.current?.abort(), run: async (fn) => { const c = now.current = new AbortController(); set(true); const r = await attempt(() => fn(c.signal)); set(false); return r; } }; }

export function Chat({ title }) {
  const [talk, setTalk] = useState([]); const [text, setText] = useState(''); const [files, setFiles] = useState([]); const [note, setNote] = useState(''); const work = useWork(); const log = useRef(); const stores = useV1('vector_stores');
  const [set, setSet] = useState({ system: '', temperature: '0.7', max: '2000', think: false, web: false, draw: false, store: '' }); const put = (k) => (v) => setSet((s) => ({ ...s, [k]: v?.target ? v.target.value : v }));
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [talk]);
  const tools = [set.web && { type: 'web_search' }, set.store && { type: 'file_search', vector_store_ids: [set.store] }, set.draw && { type: 'image_generation' }].filter(Boolean);
  const body = (input) => ({ model: 'qowdi', ...(set.system.trim() && { instructions: set.system.trim() }), input, temperature: Number(set.temperature), max_output_tokens: Number(set.max), reasoning: { effort: set.think ? 'medium' : 'none' }, ...(tools.length && { tools }) });
  const turn = (m) => ({ role: m.role, content: m.role === 'assistant' ? m.content || '(a picture)' : [{ type: 'input_text', text: m.content }, ...(m.pics || []).map((image_url) => ({ type: 'input_image', image_url }))] });
  const send = async () => {
    const was = talk; const mine = { role: 'user', content: text.trim() }; const sent = files; setText(''); setFiles([]); setNote('');
    let reply = { role: 'assistant', content: '', pics: [], doing: '' }; const show = (p) => { reply = { ...reply, ...p }; setTalk([...was, mine, reply]); };
    await work.run(async (signal) => {
      mine.pics = await Promise.all(sent.map(dataUrl)); show({}); const t0 = performance.now(); let first = 0;
      for await (const e of events(await fetchV1('POST', 'responses', { ...body([...was, mine].map(turn)), stream: true, store: false }, { signal }))) {
        if (e.type === 'response.output_text.delta') { first ||= performance.now(); show({ content: reply.content + e.delta, doing: '' }); }
        else if (/(web_search|file_search|image_generation)_call\.in_progress$/.test(e.type)) show({ doing: /image/.test(e.type) ? 'Drawing…' : 'Searching…' });
        else if (e.type === 'response.output_item.done' && e.item.type === 'image_generation_call' && e.item.result) show({ pics: [...reply.pics, `data:image/png;base64,${e.item.result}`], doing: '' });
        else if (e.type === 'error' || e.type === 'response.failed') throw new Error(e.message || e.response?.error?.message || 'The model stopped.');
        else if (/^response\.(completed|incomplete)$/.test(e.type)) { const u = e.response.usage; const s = (performance.now() - first) / 1000; setNote([`${count(u.input_tokens)} in`, `${count(u.output_tokens)} out`, first && `${((first - t0) / 1000).toFixed(1)} s to first word`, first && !tools.length && s > .2 && `${Math.round(u.output_tokens / s)} tokens/s`].filter(Boolean).join(' · ')); }
      }
    });
    if (!reply.content && !reply.pics.length) { setTalk(was); setText(mine.content); setFiles(sent); }
  };
  const code = () => ['responses', body(talk.length ? talk.filter((m) => m.content || m.pics?.length).map((m) => ({ ...turn(m), ...(m.role === 'user' && !m.pics?.length && { content: m.content }), ...(m.pics?.length && m.role === 'user' && { content: [{ type: 'input_text', text: m.content }, { type: 'input_image', image_url: 'https://example.com/picture.jpg' }] }) })) : text || 'Hello!')];
  const settings = <><Field label="Instructions"><Area rows={4} value={set.system} onChange={put('system')} placeholder="Optional" /></Field>
    <div className="two"><Field label="Temperature" type="number" min="0" max="2" step="0.1" value={set.temperature} onChange={put('temperature')} /><Field label="Max tokens" type="number" min="1" max="16000" value={set.max} onChange={put('max')} /></div>
    <Tick title="Reasoning" checked={set.think} onChange={put('think')} /><Tick title="Web search" checked={set.web} onChange={put('web')} /><Tick title="Image generation" checked={set.draw} onChange={put('draw')} />
    {!!stores.data?.data.length && <Field label="File search" group><Choose label="File search" placeholder="Off" value={set.store || null} onChange={put('store')} options={[['', 'Off'], ...stores.data.data.map((s) => [s.id, s.name || 'Untitled'])]} /></Field>}</>;
  return <Lab title={title} kind="chat" settings={settings} code={code} onClear={talk.length && !work.busy ? () => { setTalk([]); setNote(''); } : null}><div className="talk">
    {talk.length ? <main className="log" ref={log} tabIndex={0} aria-label="Conversation"><ol className="col">{talk.map((m, i) => <li key={i}>{m.role === 'user' ? <div className="mine-row">{!!m.pics?.length && <div className="pics">{m.pics.map((p, j) => <img key={j} src={p} alt="" style={{ maxHeight: 200 }} />)}</div>}{m.content && <div className="mine">{m.content}</div>}</div>
      : <div className="said">{m.pics.map((p, j) => <div key={j} className="pics"><img src={p} alt="Made by the model" /></div>)}{m.content && <Markdown variant="chat" enableImageGallery={false}>{m.content}</Markdown>}{work.busy && i === talk.length - 1 && (m.doing || !m.content) && <p className="shine" role="status">{m.doing || 'Thinking…'}</p>}</div>}</li>)}{note && <li className="muted small">{note}</li>}</ol></main> : <main className="home"><h1>What should it say?</h1></main>}
    <Prompt label="Message" value={text} onChange={setText} onSend={send} busy={work.busy} onStop={work.stop} can={!!text.trim()} chips={<Chips files={files} set={setFiles} />} left={<Clip files={files} set={setFiles} accept={PHOTO} label="Add a picture" />} /></div></Lab>;
}

const SHAPES = [['1024x1024', 'Square'], ['1536x1024', 'Wide'], ['1024x1536', 'Tall'], ['512x512', 'Small']];
export function Images({ title }) {
  const [list, setList] = useState([]); const [text, setText] = useState(''); const [files, setFiles] = useState([]); const [set, setSet] = useState({ size: '1024x1024', n: 1, format: 'png' }); const work = useWork(); const [making, setMaking] = useState(0);
  const facts = (prompt) => ({ model: 'qowdi', prompt, ...(!(files.length && set.size === 'auto') && { size: set.size }), ...(set.n > 1 && { n: set.n }), ...(set.format !== 'png' && { output_format: set.format }) });
  const send = async () => {
    const prompt = text.trim(); const b = facts(prompt); setMaking(set.n);
    const ok = await work.run(async (signal) => { const t0 = performance.now(); const r = await v1('POST', files.length ? 'images/edits' : 'images/generations', files.length ? formOf({ ...b, [files.length > 1 ? 'image[]' : 'image']: files }) : b, { signal }); const secs = ((performance.now() - t0) / 1000).toFixed(1); setList((l) => [...r.data.map((d) => ({ url: `data:image/${set.format};base64,${d.b64_json}`, prompt, secs, name: `picture.${set.format === 'jpeg' ? 'jpg' : 'png'}` })), ...l]); });
    setMaking(0); if (ok) setText('');
  };
  const reuse = async (p) => { const b = await (await fetch(p.url)).blob(); setFiles([new File([b], p.name, { type: b.type })]); };
  const settings = <><Field label="Size" group><Choose label="Size" value={set.size} onChange={(size) => setSet({ ...set, size })} options={files.length ? [['auto', 'Same as picture'], ...SHAPES] : SHAPES} /></Field><Field label="Number" group><Segmented block aria-label="Number" value={set.n} onChange={(n) => setSet({ ...set, n })} options={[1, 2, 3, 4].map((n) => ({ value: n, label: String(n) }))} /></Field><Field label="Format" group><Segmented block aria-label="Format" value={set.format} onChange={(format) => setSet({ ...set, format })} options={[{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }]} /></Field></>;
  const edit = (l) => { setFiles(l); setSet((s) => ({ ...s, size: l.length ? 'auto' : s.size === 'auto' ? '1024x1024' : s.size })); };
  return <Lab title={title} kind="image" settings={settings} code={() => [files.length ? 'images/edits' : 'images/generations', facts(text || 'A lighthouse in a storm')]}><div className="talk">
    {list.length || making ? <main className="lab-main"><div className="col"><div className="shots">{Array.from({ length: making }, (_, i) => <figure key={`m${i}`}><div className="making" role="status"><span className="shine">Creating…</span></div></figure>)}{list.map((p, i) => <figure key={list.length - i}><img src={p.url} alt={p.prompt} /><figcaption><span className="muted small grow cut" title={p.prompt}>{p.prompt}</span><span className="muted small">{p.secs} s</span><More label="Picture" items={[['edit', 'Edit', () => reuse(p).then(() => setSet((s) => ({ ...s, size: 'auto' })))], ['download', 'Download', () => Object.assign(document.createElement('a'), { href: p.url, download: p.name }).click()]]} /></figcaption></figure>)}</div></div></main> : <main className="home"><h1>What should it draw?</h1></main>}
    <Prompt label={files.length ? 'What should change?' : 'Describe a picture'} value={text} onChange={setText} onSend={send} busy={work.busy} onStop={work.stop} chips={<Chips files={files} set={edit} />} left={<Clip files={files} set={edit} accept={PHOTO} label="Add a picture to edit" />} /></div></Lab>;
}

export function Speech({ title }) {
  const voices = useStore((s) => s.me.status.voices) || []; const [text, setText] = useState(''); const [list, setList] = useState([]); const [set, setSet] = useState({ voice: '', format: 'mp3', speed: '1' }); const work = useWork(); const voice = set.voice || voices[0]?.id || voices[0] || 'alloy';
  const body = (input) => ({ model: 'qowdi', voice, input, ...(set.format !== 'mp3' && { response_format: set.format }), ...(Number(set.speed) !== 1 && { speed: Number(set.speed) }) });
  const send = async () => { const input = text.trim(); const ok = await work.run(async (signal) => { const t0 = performance.now(); const blob = await (await fetchV1('POST', 'audio/speech', body(input), { signal })).blob(); setList((l) => [{ id: Date.now(), input, voice, name: `speech.${set.format}`, url: URL.createObjectURL(blob), bytes: blob.size, secs: ((performance.now() - t0) / 1000).toFixed(1) }, ...l]); }); if (ok) setText(''); };
  const named = (v) => typeof v === 'string' ? [v, voiceName(v)] : [v.id, v.name || v.id];
  const settings = <>{!!voices.length && <Field label="Voice" group><Choose label="Voice" value={voice} onChange={(voice) => setSet({ ...set, voice })} options={voices.map(named)} /></Field>}<Field label="Format" group><Choose label="Format" value={set.format} onChange={(format) => setSet({ ...set, format })} options={[['mp3', 'MP3'], ['wav', 'WAV'], ['flac', 'FLAC'], ['aac', 'AAC'], ['opus', 'Opus']]} /></Field><Field label="Speed" type="number" min="0.25" max="4" step="0.25" value={set.speed} onChange={(e) => setSet({ ...set, speed: e.target.value })} /></>;
  return <Lab title={title} kind="speech" settings={settings} code={() => ['audio/speech', body(text || 'Good morning!')]}><div className="talk">
    {list.length || work.busy ? <main className="lab-main"><div className="col">{work.busy && <div className="clip"><p className="shine" role="status">Creating…</p></div>}{list.map((x) => <div key={x.id} className="clip"><p className="clamp">{x.input}</p><audio controls src={x.url} /><div className="row muted small"><span className="grow">{voiceName(x.voice)} · {size(x.bytes)} · {x.secs} s</span><a href={x.url} download={x.name}>Download</a></div></div>)}</div></main> : <main className="home"><h1>What should it read out?</h1></main>}
    <Prompt label="Text" value={text} onChange={setText} onSend={send} busy={work.busy} onStop={work.stop} /></div></Lab>;
}

export function Transcription({ title }) {
  const [list, setList] = useState([]); const [set, setSet] = useState({ format: 'text', english: false }); const [rec, setRec] = useState(null); const [over, setOver] = useState(false); const work = useWork(); const pick = useRef(); const mic = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices; const live = useRef(null);
  useEffect(() => () => { if (live.current?.state === 'recording') live.current.stop(); live.current?.stream.getTracks().forEach((t) => t.stop()); }, []);
  const path = set.english ? 'audio/translations' : 'audio/transcriptions';
  const send = (file) => file && work.run(async (signal) => { const t0 = performance.now(); const r = await fetchV1('POST', path, formOf({ model: 'qowdi', response_format: set.format, file }), { signal }); const text = (await r.text()).trim(); setList((l) => [{ id: Date.now(), name: file.name, text, format: set.format, secs: ((performance.now() - t0) / 1000).toFixed(1) }, ...l]); });
  const record = () => attempt(async () => { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { throw new Error('The microphone is not allowed. Change that in your browser settings.'); }); const r = live.current = new MediaRecorder(stream); const parts = []; r.ondataavailable = (e) => parts.push(e.data); r.onstop = () => { stream.getTracks().forEach((t) => t.stop()); setRec(null); const type = (r.mimeType || 'audio/webm').split(';')[0]; if (parts.length) send(new File(parts, `recording.${type.includes('mp4') ? 'm4a' : 'webm'}`, { type })); }; r.start(); setRec(r); });
  const settings = <><Field label="Format" group><Choose label="Format" value={set.format} onChange={(format) => setSet({ ...set, format })} options={[['text', 'Text'], ['srt', 'Subtitles (SRT)'], ['vtt', 'Subtitles (VTT)'], ['verbose_json', 'JSON with times']]} /></Field><Tick title="Translate to English" checked={set.english} onChange={(english) => setSet({ ...set, english })} /></>;
  return <Lab title={title} kind="transcribe" settings={settings} code={() => [path, { model: 'qowdi', response_format: set.format }]}><main className="lab-main"><div className="col">
    <div className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!work.busy) send(e.dataTransfer.files[0]); }}><FileAudio size={28} aria-hidden="true" className="muted" /><input ref={pick} type="file" accept="audio/*,video/mp4,video/webm,.m4a,.ogg,.flac" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; send(f); }} />
      {work.busy ? <><p className="shine" role="status">Listening…</p><Btn type="button" onClick={work.stop}>Stop</Btn></> : rec ? <Btn type="button" main icon={<Square size={14} fill="currentColor" />} onClick={() => rec.stop()}>Stop recording</Btn> : <div className="row"><Btn type="button" main onClick={() => pick.current.click()}>Choose audio</Btn>{mic && <Btn type="button" icon={<Mic size={16} />} onClick={record}>Record</Btn>}</div>}</div>
    {list.map((x) => <div key={x.id} className="clip"><div className="row"><strong className="grow cut">{x.name}</strong><span className="muted small">{x.secs} s</span><CopyButton content={x.text} /></div><pre>{x.text || 'No speech found'}</pre></div>)}</div></main></Lab>;
}
