import { Tooltip } from '@lobehub/ui';
import { ChevronDown, Ellipsis, GitBranch } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { attempt, go, post, useLoad, useStore } from './lib.js';
import { closeFolder, openFolder, useDevice } from './device.js';
import { Btn, Choose, Icon, IconButton, Sheet, Text } from './ui.jsx';
import { Chat } from './Chat.jsx';
import { ModelSheet, modelOf, usualModel } from './Models.jsx';
import { isCloud, isPartner, Logo, nameOf, PROVIDERS, usual } from './providers.jsx';

const Pick = ({ icon: I, className = '', ...p }) => <div className={`pick ${className}`}>{I && <I size={15} aria-hidden="true" />}<Choose variant="borderless" {...p} /></div>;

// Who does the work: three providers with their logo, the chosen one always among them (and it keeps its place when you look at another), and the others behind More.
// One that is not installed can be chosen too, and then says what it needs. Choosing the chosen one again opens its models, which a radio button does not tell by itself.
function Providers({ value, onChange, has, model, own, onModel }) {
  const [all, setAll] = useState(false); const ids = Object.keys(PROVIDERS); const row = [...ids.filter(has), ...ids.filter((k) => !has(k))].slice(0, 3); const third = useRef(); if (!row.includes(value)) third.current = value; if (third.current && !row.includes(third.current)) row[2] = third.current;
  const needs = (k) => has(k) ? '' : isCloud(k) ? 'Needs a key' : 'Not installed';
  return <><fieldset className="tiles"><legend className="sr">Provider</legend>{row.map((k) => { const again = k === value && onModel; return <Tooltip key={k} title={`${model}. Click again to change`} disabled={!again}><label className={has(k) ? 'tile' : 'tile off'}><input type="radio" name="provider" className="sr" checked={k === value} aria-describedby={again ? 'tile-model' : undefined} onChange={() => onChange(k)} onClick={() => again && onModel()} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && again && !e.repeat) { e.preventDefault(); onModel(); } }} /><Logo of={k} size={22} /><span>{nameOf(k)}{!has(k) && <span className="sr">, {needs(k)}</span>}</span>{again && <span className={own ? 'hinted own' : 'hinted'} aria-hidden="true">{!own && <ChevronDown size={12} />}</span>}</label></Tooltip>; })}
    <button type="button" className="tile" aria-haspopup="dialog" onClick={() => setAll(true)}><Ellipsis size={22} aria-hidden="true" /><span>More</span></button>{onModel && <span id="tile-model" className="sr">Model: {model}. Press Space or Enter to change it.</span>}</fieldset>
    {all && <Sheet title="Other providers" onClose={() => setAll(false)} width={420}><ul className="list flat">{ids.filter((k) => !row.includes(k)).map((k) => <li key={k}><button type="button" className="item" onClick={() => { onChange(k); setAll(false); }}><Logo of={k} size={22} /><span className="tx"><span className="t">{nameOf(k)}</span></span>{!has(k) && <span className="muted small">{needs(k)}</span>}</button></li>)}</ul></Sheet>}</>;
}
// Asks one thing in a popup: a name for the new project, or which repository.
function AskText({ title, label, value, yes, onSave, onClose, ...p }) {
  const [v, setV] = useState(value); const field = useRef(); useEffect(() => { const t = setTimeout(() => { field.current?.focus(); field.current?.select?.(); }, 60); return () => clearTimeout(t); }, []);
  return <Sheet title={title} onClose={onClose} width={420}><form className="stack" onSubmit={(e) => { e.preventDefault(); attempt(async () => onSave(v.trim())); }}><Text ref={field} aria-label={label} value={v} onChange={(e) => setV(e.target.value)} autoComplete="off" {...p} /><div className="ends"><Btn type="button" onClick={onClose}>Cancel</Btn><Btn main disabled={!v.trim()}>{yes}</Btn></div></form></Sheet>;
}
// "Build me a timer for pour-over coffee. It should…" becomes "Timer for pour-over coffee"
const nameFrom = (text) => { const l = text.trim().split(/\n|[.!?](?:\s|$)/)[0].replace(/^(?:(?:please|can you|could you|i want(?: you to)?|build|make|create|write|me|us|a|an|the)\s+)+/i, '').trim(); const cut = l.length > 40 ? l.slice(0, 41).replace(/\s+\S*$/, '').slice(0, 40) : l; return cut ? cut[0].toUpperCase() + cut.slice(1) : 'New project'; };
const Out = ({ href, children }) => <a href={href} {...(href.startsWith('http') && { target: '_blank', rel: 'noreferrer' })}>{children}</a>;

export function Code({ id }) {
  const { status } = useStore((s) => s.me); const device = useDevice(); const online = useLoad(id ? null : 'code/computers', ['computers']); const computers = online.data || [];
  const [picked, setPicked] = useState(''); const [want, setWant] = useState(''); const [cwd, setCwd] = useState(localStorage.project || ''); const [models, setModels] = useState(false);
  const [repo, setRepo] = useState(localStorage.repo || ''); const [typed, setTyped] = useState(localStorage.otherRepo || ''); const [ask, setAsk] = useState(null); const [base, setBase] = useState(''); const [model, setModel] = useState({});
  // The app on a computer opens the folders of that computer. Everywhere else you choose from the folders that are open on your computers now.
  const here = device && (device.partners || computers.find((c) => c.id === device.id)?.partners);
  const spots = device ? (device.folders || []).map((path) => ({ id: device.id, path, name: path.split('/').at(-1), partners: here })) : computers.flatMap((c) => c.folders.map(({ path }) => ({ id: c.id, path, on: c.name, name: path.split('/').at(-1), partners: c.partners || [] })));
  const ready = { local: !!status.state.installed.chat, openrouter: status.hasKey, venice: status.hasVenice }; const runs = (k, partners) => isPartner(k) ? !partners || partners.includes(k) : ready[k];
  const can = (k) => ({ cloud: runs(k, (status.partners || []).filter((p) => !p.on).map((p) => p.kind)), local: device ? runs(k, here) : spots.some((s) => runs(k, s.partners)) }); const has = (k) => { const c = can(k); return c.cloud || c.local; };
  const first = [localStorage.provider, status.advanced && status.uses?.code?.engine, usual(status)].filter((k) => PROVIDERS[k]); const provider = picked || (online.data || online.error ? [...first, ...Object.keys(PROVIDERS)].find(has) : '') || first[0];
  const at = can(provider); const liked = localStorage.place === 'cloud' ? 'cloud' : 'local'; const place = want || (at[liked] ? liked : at.cloud ? 'cloud' : at.local ? 'local' : liked); const cloud = place === 'cloud'; const ok = at[place];
  const folders = spots.filter((s) => runs(provider, s.partners)); const keyOf = (s) => `${s.id} ${s.path}`; const folder = folders.find((s) => keyOf(s) === cwd) || folders.find((s) => s.path === cwd) || folders[0]; const many = new Set(folders.map((s) => s.id)).size > 1;
  const hub = useLoad(!id && cloud && status.github ? 'github' : null, ['status']); const repos = hub.data?.repos || []; const listed = repos.some((r) => r.name === repo); const other = !!repo && !listed && repo === typed;
  const chosen = listed || other || (repo && status.github && !hub.data && !hub.error) ? repo : ''; const fresh = cloud && !chosen;
  const main = repos.find((r) => r.name === chosen)?.base; const branches = useLoad(!id && cloud && chosen && !other ? `github/branches?repo=${encodeURIComponent(chosen)}` : null);
  const keep = (v) => { setCwd(v); localStorage.project = v; }; const pick = async () => { const path = await openFolder(); if (path) keep(`${device.id} ${path}`); return path && { id: device.id, path }; };
  // One line about what is missing, and where to get it
  const who = nameOf(provider); const lack = ok ? null : isCloud(provider) && !ready[provider] ? [`${who} needs a key.`, 'Add key', '/settings/models'] : provider === 'local' && !ready.local ? ['There is no local model on your server yet.', 'Settings', '/settings/models']
    : cloud ? [`${who} is not installed on your server.`, 'How to install', PROVIDERS[provider][2]] : device ? [`${who} is not installed on this Mac.`, 'How to install', PROVIDERS[provider][2]] : spots.length ? [`${who} is not installed on ${[...new Set(spots.map((s) => s.on))].join(' or ')}.`, 'How to install', PROVIDERS[provider][2]] : ['Open a folder in Qowdi on your computer first.', 'Get the app', '/apps'];
  const mine = model.of === provider ? { model: model.model, effort: model.effort } : {};
  const normal = usualModel(status, provider); const name = [(mine.model && (model.name || mine.model)) || normal, mine.effort].filter(Boolean).join(', ');
  const start = async (m) => {
    if (lack) throw new Error(lack[0]); localStorage.provider = provider;
    if (cloud) { const title = fresh ? await new Promise((done, stop) => setAsk({ name: nameFrom(m?.content || ''), done, stop: () => stop(new DOMException('', 'AbortError')) })) : ''; localStorage.repo = chosen; return post('threads', { kind: 'code', provider, ...mine, cloud: true, title, repo: chosen, base: base || main || '' }); }
    const on = folder || await pick(); if (!on) throw new DOMException('', 'AbortError'); return post('threads', { kind: 'code', provider, ...mine, deviceId: on.id, cwd: on.path });
  };
  const short = (n) => hub.data?.login && n.startsWith(`${hub.data.login}/`) ? n.slice(hub.data.login.length + 1) : n; // your own repositories go by their own name
  const choose = (v) => { if (v === 'connect') return go('/settings/github'); if (v === 'other') return setAsk({ repo: true }); setRepo(v === 'new' ? '' : v); setBase(''); };
  const shut = () => { ask.stop?.(); setAsk(null); };
  return <><Chat code id={id} start={start} ideas={[]} provider={provider}
    first={<IconButton icon={cloud ? 'cloud' : 'laptop'} label={cloud ? 'Runs on your server. Switch to a computer' : `Runs on ${device ? 'this Mac' : 'your computer'}. Switch to the server`} onClick={() => { const v = cloud ? 'local' : 'cloud'; setWant(v); localStorage.place = v; }} />}
    project={cloud ? <Pick className="what" label="Project" showSearch={repos.length > 8} value={chosen || 'new'} onChange={choose} options={[['new', 'New project'], ...repos.map((r) => [r.name, short(r.name)]), ...(chosen && !listed ? [[chosen, chosen]] : []), ['other', 'Other repository…'], !status.github && ['connect', 'Connect GitHub…']].filter(Boolean)} />
        : folder ? <Pick className="what" label="Folder" value={keyOf(folder)} onChange={(v) => { if (v === 'open') return attempt(pick); if (v === 'close') return attempt(() => closeFolder(folder.path)); keep(v); }} options={[...folders.map((s) => [keyOf(s), many ? `${s.name} · ${s.on}` : s.name]), ...(device ? [['open', 'Open folder…'], ['close', `Close ${folder.name}`]] : [])]} />
          : device && <Btn type="button" size="small" variant="text" icon={<Icon name="folder" size={15} />} onClick={() => attempt(pick)}>Open folder…</Btn>}
    under={<div className="under"><Providers value={provider} has={has} model={name} own={!!(mine.model || mine.effort)} onModel={lack ? undefined : () => setModels(true)} onChange={(k) => { setPicked(k); setWant(''); localStorage.provider = k; }} />
      {lack ? <p className="muted small lack" role="status">{lack[0]} <Out href={lack[2]}>{lack[1]}</Out></p>
        : cloud && listed && <Pick icon={GitBranch} label="Branch" showSearch value={base || main} onChange={setBase} options={(Array.isArray(branches.data) ? branches.data : main ? [main] : []).map((b) => [b.name || b, b.name || b])} />}</div>} />
    {models && <ModelSheet engine={isPartner(provider) && !cloud && folder ? `${provider}@${folder.id}` : provider} value={mine} onClose={() => setModels(false)} onDefault={model.of === provider && (mine.model || mine.effort) ? () => setModel({}) : undefined} onSave={(u) => setModel(isCloud(provider) && u.model === normal ? {} : { of: provider, ...u, name: provider === 'local' ? modelOf(status, { engine: 'local', model: u.model }) : u.name })} />}
    {ask && (ask.repo ? <AskText title="Other repository" label="Repository" value={typed} yes="Choose" placeholder="owner/repository" autoCapitalize="none" autoCorrect="off" spellCheck={false} onClose={shut} onSave={(v) => { const r = v.replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''); if (!/^[\w.-]+\/[\w.-]+$/.test(r)) throw new Error('Write the repository as owner/name.'); setTyped(r); localStorage.otherRepo = r; setRepo(r); setBase(''); setAsk(null); }} />
      : <AskText title="Name your project" label="Project name" value={ask.name} yes="Start" maxLength={80} onClose={shut} onSave={(v) => { ask.done(v); setAsk(null); }} />)}</>;
}
