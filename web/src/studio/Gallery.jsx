import { Check, Heart, ImagePlus, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { attempt, del, patch, post } from '../lib.js';
import { Btn, Do } from '../ui.jsx';
import { Spin, Tap } from './parts.jsx';
import { shapeOf, thumb } from './shared.js';

const GAP = 6; const limit = (r) => Math.min(2.2, Math.max(.5, r || 1));
export const doing = { make: 'Creating', edit: 'Changing', upscale: 'Making larger', background: 'Removing background' };
// Columns of equal width; each picture goes where there is most room, so the order of the page stays the order you read in.
function useColumns(items) {
  const ref = useRef(); const [w, set] = useState(0); useLayoutEffect(() => { const e = ref.current; const see = () => set(e.clientWidth); see(); const o = new ResizeObserver(see); o.observe(e); return () => o.disconnect(); }, []);
  const placed = useMemo(() => { if (!w) return { at: [], height: 0 }; const n = Math.min(6, Math.max(2, Math.round(w / 230))); const one = (w - GAP * (n - 1)) / n; const ends = Array(n).fill(0); const at = items.map((i) => { const c = ends.reduce((b, e, k) => e < ends[b] - 1 ? k : b, 0); const h = one / limit(i.ratio); const box = { left: c * (one + GAP), top: ends[c], width: one, height: h }; ends[c] += h + GAP; return box; }); return { at, height: Math.max(0, ...ends) - GAP }; }, [w, items]);
  return [ref, placed];
}
export function Gallery({ of, jobs, chosen, setChosen, onSource, onOpen, empty }) {
  const [every, setEvery] = useState(false); const working = jobs.filter((j) => j.status === 'queued' || j.status === 'running'); const failed = jobs.filter((j) => j.status === 'failed'); const list = of.list || [];
  const items = useMemo(() => [...working.flatMap((j) => Array.from({ length: Math.max(1, j.count - j.done) }, (_, i) => ({ key: `${j.id}-${i}`, job: j, i, ratio: j.ratio }))), ...list.map((p) => ({ key: p.root, p, ratio: shapeOf(p) }))], [of.list, working.map((j) => `${j.id}${j.status}${j.done}${j.progress}`).join()]);
  const [ref, { at, height }] = useColumns(items); const end = useRef(); const more = useRef(); more.current = of.more; const act = (j, what) => attempt(() => post(`studio/jobs/${j.id}/${what}`));
  useEffect(() => { if (!of.next) return; const o = new IntersectionObserver((e) => { if (e[0].isIntersecting) more.current(); }, { rootMargin: '900px' }); o.observe(end.current); return () => o.disconnect(); }, [of.next]);
  const toggle = (id) => setChosen((l) => l.includes(id) ? l.filter((x) => x !== id) : [...l, id]);
  return <>{!!failed.length && <><ul className="plain st-failed">{(every ? failed : failed.slice(0, 2)).map((j) => <Failed key={j.id} job={j} act={act} />)}</ul>{failed.length > 2 && <div className="st-rest"><Btn type="button" variant="text" aria-expanded={every} onClick={() => setEvery((v) => !v)}>{every ? 'Show less' : `${failed.length - 2} more did not work`}</Btn><Btn type="button" variant="text" onClick={() => attempt(async () => { for (const j of failed) await del(`studio/jobs/${j.id}`); })}>Remove all</Btn></div>}</>}
    <ul ref={ref} className={`plain st-wall ${chosen ? 'choosing' : ''}`} style={{ height }} aria-label="Pictures">{at.length === items.length && items.map(({ key, p, job, i }, n) => p ? <li key={key} style={at[n]}>
      <button type="button" className="st-pic" data-id={p.id} aria-label={`${chosen ? 'Choose' : 'Open'}: ${p.prompt || p.name || 'Picture'}`} aria-pressed={chosen ? chosen.includes(p.id) : undefined} onClick={() => chosen ? toggle(p.id) : onOpen(p)}><img src={thumb(p.id, at[n].width * devicePixelRatio > 520 ? 1280 : 480)} alt="" loading="lazy" decoding="async" draggable={!chosen} onDragStart={(e) => e.dataTransfer.setData('text/x-picture', JSON.stringify({ id: p.id, width: p.width, height: p.height }))} /></button>
      {chosen ? <span className="st-check" aria-hidden="true">{chosen.includes(p.id) && <Check size={14} />}</span> : <><span className={`st-over ${p.favourite ? 'kept' : ''}`}><Tap icon={ImagePlus} size="small" label="Work from this picture" onClick={() => onSource(p)} /><Tap icon={Heart} size="small" className="st-heart" label={p.favourite ? 'Remove from favourites' : 'Add to favourites'} on={p.favourite} onClick={() => attempt(async () => { await patch(`studio/pictures/${p.id}`, { favourite: !p.favourite }); await of.reload(); })} /></span>{p.versions > 1 && <span className="st-count" aria-label={`${p.versions} versions`}>{p.versions}</span>}</>}
    </li> : <li key={key} style={at[n]} className="st-making"><Spin at={job.progress} /><span className="shine">{job.status === 'queued' ? 'Waiting' : doing[job.op]}</span>{i === 0 && <Tap icon={X} size="small" className="st-stop" label={`Stop: ${job.prompt || doing[job.op]}`} onClick={() => act(job, 'cancel')} />}</li>)}</ul>
    {!items.length && !failed.length && of.list && empty}{of.next && <div ref={end} className="st-more"><Btn type="button" variant="text" disabled={of.busy} onClick={of.more}>More</Btn></div>}</>;
}
export const Failed = ({ job: j, act }) => <li><p role="alert"><strong className="cut">{j.prompt || doing[j.op]}</strong><span>{j.error}</span></p><div><Btn type="button" variant="text" onClick={() => attempt(async () => { await del(`studio/jobs/${j.id}`); })}>Remove</Btn>{j.code === 'key' ? <Btn type="button" href="/settings/models">Open settings</Btn> : <Do act={() => act(j, 'retry')}>Try again</Do>}</div></li>;
