import { Segmented } from '@lobehub/ui';
import { FolderGit2, GitBranch, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { attempt, go, post, useLoad, useStore } from './lib.js';
import { closeFolder, openFolder, useDevice } from './device.js';
import { Btn, Choose, Icon, Text } from './ui.jsx';
import { Chat, TRUST } from './Chat.jsx';
import { isPartner, Logo, nameOf, PROVIDERS, usual } from './providers.jsx';

const Pick = ({ icon: I, ...p }) => <div className="pick"><I size={15} aria-hidden="true" /><Choose variant="borderless" {...p} /></div>;

// Who does the work: every provider with its logo. One that is not installed stays in sight, and says what it needs when you choose it.
const Providers = ({ value, onChange, has }) => <fieldset className="tiles"><legend className="sr">Provider</legend>{Object.keys(PROVIDERS).map((k) => <label key={k} className={has(k) ? 'tile' : 'tile off'}><input type="radio" name="provider" className="sr" checked={k === value} onChange={() => onChange(k)} /><Logo of={k} size={22} /><span>{nameOf(k)}{!has(k) && <span className="sr">, {k === 'openrouter' ? 'no key' : 'not installed'}</span>}</span></label>)}</fieldset>;
const Out = ({ href, children }) => <a href={href} {...(href.startsWith('http') && { target: '_blank', rel: 'noreferrer' })}>{children}</a>;

export function Code({ id }) {
  const { status } = useStore((s) => s.me); const device = useDevice(); const online = useLoad(id ? null : 'code/computers', ['computers']); const computers = online.data || [];
  const [picked, setPicked] = useState(''); const [want, setWant] = useState(''); const [cwd, setCwd] = useState(localStorage.project || ''); const [trust, setTrust] = useState('ask');
  const [repo, setRepo] = useState(localStorage.repo || ''); const [typed, setTyped] = useState(''); const [base, setBase] = useState(''); const [name, setName] = useState('');
  // The app on a computer opens the folders of that computer. Everywhere else you choose from the folders that are open on your computers now.
  const here = device && (device.partners || computers.find((c) => c.id === device.id)?.partners);
  const spots = device ? (device.folders || []).map((path) => ({ id: device.id, path, name: path.split('/').at(-1), partners: here })) : computers.flatMap((c) => c.folders.map(({ path }) => ({ id: c.id, path, on: c.name, name: path.split('/').at(-1), partners: c.partners || [] })));
  const ready = { local: !!status.state.installed.chat, openrouter: status.hasKey }; const runs = (k, partners) => isPartner(k) ? !partners || partners.includes(k) : ready[k];
  const can = (k) => ({ cloud: runs(k, (status.partners || []).filter((p) => !p.on).map((p) => p.kind)), local: device ? runs(k, here) : spots.some((s) => runs(k, s.partners)) }); const has = (k) => { const c = can(k); return c.cloud || c.local; };
  const first = [localStorage.provider, usual(status)].filter((k) => PROVIDERS[k]); const provider = picked || (online.data || online.error ? [...first, ...Object.keys(PROVIDERS)].find(has) : '') || first[0];
  const at = can(provider); const liked = localStorage.place === 'cloud' ? 'cloud' : 'local'; const place = want || (at[liked] ? liked : at.cloud ? 'cloud' : at.local ? 'local' : liked); const cloud = place === 'cloud'; const ok = at[place];
  const folders = spots.filter((s) => runs(provider, s.partners)); const keyOf = (s) => `${s.id} ${s.path}`; const folder = folders.find((s) => keyOf(s) === cwd) || folders.find((s) => s.path === cwd) || folders[0]; const many = new Set(folders.map((s) => s.id)).size > 1;
  const hub = useLoad(!id && cloud && status.github ? 'github' : null, ['status']); const repos = hub.data?.repos || []; const other = repo === 'other'; const fresh = cloud ? !other && !repos.some((r) => r.name === repo) : false; const chosen = fresh ? '' : other ? typed.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '') : repo;
  const main = repos.find((r) => r.name === chosen)?.base; const branches = useLoad(!id && cloud && chosen && !other ? `github/branches?repo=${encodeURIComponent(chosen)}` : null);
  const keep = (v) => { setCwd(v); localStorage.project = v; }; const pick = async () => { const path = await openFolder(); if (path) keep(`${device.id} ${path}`); return path && { id: device.id, path }; };
  // One line about what is missing, and where to get it
  const who = nameOf(provider); const lack = ok ? null : provider === 'openrouter' && !ready.openrouter ? ['OpenRouter needs a key.', 'Add key', '/settings/models'] : provider === 'local' && !ready.local ? ['There is no local model on your server yet.', 'Settings', '/settings/models']
    : cloud ? [`${who} is not installed on your server.`, 'How to install', PROVIDERS[provider][2]] : device ? [`${who} is not installed on this Mac.`, 'How to install', PROVIDERS[provider][2]] : spots.length ? [`${who} is not installed on ${[...new Set(spots.map((s) => s.on))].join(' or ')}.`, 'How to install', PROVIDERS[provider][2]] : ['Open a folder in Qowdi on your computer first.', 'Get the app', '/apps'];
  const start = async () => {
    if (lack) throw new Error(lack[0]); localStorage.provider = provider;
    if (cloud) { if (!fresh && !/^[\w.-]+\/[\w.-]+$/.test(chosen)) throw new Error('Name the repository first, as owner/name.'); localStorage.repo = other ? 'other' : chosen; return post('threads', { kind: 'code', provider, cloud: true, title: fresh ? name.trim() : '', repo: chosen, base: base || main || '' }); }
    const on = folder || await pick(); if (!on) throw new DOMException('', 'AbortError'); return post('threads', { kind: 'code', provider, deviceId: on.id, cwd: on.path, trust });
  };
  return <Chat code id={id} start={start} ideas={[]} provider={provider}
    under={<div className="under"><Providers value={provider} has={has} onChange={(k) => { setPicked(k); setWant(''); localStorage.provider = k; }} />
      <Segmented aria-label="Where it runs" value={place} onChange={(v) => { setWant(v); localStorage.place = v; }} options={[{ value: 'local', label: <span className="where"><Icon name="laptop" size={14} />Local</span> }, { value: 'cloud', label: <span className="where"><Icon name="server" size={14} />Server</span> }]} />
      {lack ? <p className="muted small lack" role="status">{lack[0]} <Out href={lack[2]}>{lack[1]}</Out></p>
        : cloud ? <><Pick icon={FolderGit2} label="Project" showSearch={repos.length > 8} value={other ? 'other' : chosen || 'new'} onChange={(v) => { if (v === 'connect') return go('/settings/github'); setRepo(v); setBase(''); }} options={[['new', 'New project'], ...repos.map((r) => [r.name, r.name]), ['other', 'Other repository…'], !status.github && ['connect', 'Connect GitHub…']].filter(Boolean)} />
          {!other && chosen && <Pick icon={GitBranch} label="Branch" showSearch value={base || main} onChange={setBase} options={(Array.isArray(branches.data) ? branches.data : main ? [main] : []).map((b) => [b.name || b, b.name || b])} />}
          {fresh && <Text className="newname" aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" maxLength={80} autoComplete="off" />}
          {other && <Text className="newname" aria-label="Repository" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="owner/repository" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />}</>
        : <>{folder ? <Pick icon={FolderGit2} label="Folder" value={keyOf(folder)} onChange={(v) => { if (v === 'open') return attempt(pick); if (v === 'close') return attempt(() => closeFolder(folder.path)); keep(v); }} options={[...folders.map((s) => [keyOf(s), many ? `${s.name} · ${s.on}` : s.name]), ...(device ? [['open', 'Open folder…'], ['close', `Close ${folder.name}`]] : [])]} /> : <Btn type="button" size="small" icon={<Icon name="folder" size={15} />} onClick={() => attempt(pick)}>Open folder…</Btn>}
          <Pick icon={ShieldCheck} label="Permissions" value={trust} onChange={setTrust} options={TRUST} /></>}</div>} />;
}
