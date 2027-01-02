import { ArrowUp, ImagePlus, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { attempt, post, wide } from '../lib.js';
import { isCloud, nameOf } from '../providers.jsx';
import { Area, Btn, Choose, IconButton } from '../ui.jsx';
import { Glyph, ModelButton, shapeName, Tap } from './parts.jsx';
import { thumb } from './shared.js';

const DRAFT = 'studio-words';
export function Create({ data, choice, op, sources, setSources, add, busy, details, onDetails, onSent, field, words, setWords }) {
  const pick = useRef(); const form = useRef(); const [sending, setSending] = useState(false); const [better, setBetter] = useState(null); const { now, set, count } = choice; const can = now?.can; const over = !!can && op === 'edit' && sources.length > (can.max || 1);
  useEffect(() => { words ? sessionStorage.setItem(DRAFT, words) : sessionStorage.removeItem(DRAFT); }, [words]);
  const send = async (e) => {
    e?.preventDefault(); const prompt = words.trim(); if (!prompt || sending || busy || over || !now) return; setSending(true);
    await attempt(async () => { const job = await post('studio/jobs', { op, engine: now.engine, model: now.id, prompt, count, sources: sources.map((s) => s.id), ...set }); setWords(''); setBetter(null); setSources([]); if (!wide()) field.current?.blur(); onSent(job); }); setSending(false);
  };
  const improve = async () => { const was = words; setBetter({ busy: true }); const r = await attempt(() => post('studio/words', { prompt: was, edit: op === 'edit' })); if (r?.prompt) { setWords(r.prompt); setBetter({ was, text: r.prompt }); } else setBetter(null); };
  const label = op === 'edit' ? 'What should change?' : 'Describe a picture'; const shape = set.width ? null : set.shape || can?.shape;
  return <form ref={form} className="composer st-create" onSubmit={send}><div className="box">
    {(!!sources.length || busy) && <ul className="plain st-sources" aria-label="Pictures to work from">{sources.map((s, i) => <li key={s.id}><img src={thumb(s.id, 160)} alt={`Picture ${i + 1}`} /><IconButton icon="close" size="small" label={`Remove picture ${i + 1}`} onClick={() => setSources((l) => l.filter((x) => x.id !== s.id))} /></li>)}{busy && <li className="st-wait" role="status" aria-label="Adding picture" />}</ul>}
    {over && <p className="bad small st-note" role="alert">{now.name} takes at most {can.max === 1 ? 'one picture' : `${can.max} pictures`}. Remove {sources.length - can.max} or choose another model.</p>}
    <Area ref={field} variant="borderless" rows={1} autoSize={{ minRows: 1, maxRows: 6 }} maxLength={can?.limit || 4000} aria-label={label} placeholder={label} value={words} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); form.current.requestSubmit(); } }} />
    <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => { const l = [...e.target.files]; e.target.value = ''; add(l); }} />
    <div className="tools"><Tap icon={ImagePlus} label="Add a picture to work from" onClick={() => pick.current.click()} /><ModelButton {...{ choice, data, op }} sources={sources.length} />
      {can?.shapes?.length > 1 && shape && <Choose className="slim st-wide" variant="borderless" label="Shape" popupMatchSelectWidth={false} value={shape} onChange={(v) => choice.change({ shape: v, width: undefined, height: undefined })} options={can.shapes.map((s) => [s, <span className="st-opt"><Glyph of={s} />{shapeName(s)}</span>])} />}
      <Choose className="slim st-wide" variant="borderless" label="How many" popupMatchSelectWidth={false} value={count} onChange={choice.many} options={[1, 2, 3, 4].map((n) => [n, `${n} ${n === 1 ? 'picture' : 'pictures'}`])} />
      <span className="grow" />{better?.was !== undefined && better.text === words ? <Btn type="button" variant="text" size="small" onClick={() => { setWords(better.was); setBetter(null); }}>Undo</Btn> : !!words.trim() && <Tap icon={Sparkles} label="Improve these words" loading={!!better?.busy} disabled={!!better?.busy} onClick={improve} />}
      <Tap icon={SlidersHorizontal} label="More details" on={details} onClick={onDetails} /><Btn main shape="circle" aria-label={op === 'edit' ? 'Change' : 'Create'} icon={<ArrowUp size={18} />} loading={sending} disabled={!words.trim() || busy || over || !now} /></div>
  </div>{!now && <p className="muted small mid st-note">{op === 'edit' ? `None of your models can change pictures. ${data.engines.filter((e) => !e.ready && isCloud(e.engine)).map((e) => nameOf(e.engine)).join(' and ') || 'Another model'} can.` : ''} <a href="/settings/models">Open settings</a></p>}</form>;
}
export const draft = () => sessionStorage.getItem(DRAFT) || '';
