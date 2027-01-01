import { Segmented } from '@lobehub/ui';
import { FolderGit2, GitBranch, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { attempt, go, post, useLoad, useStore } from './lib.js';
import { closeFolder, openFolder, useDevice } from './device.js';
import { Btn, Choose, Icon, Text } from './ui.jsx';
import { Chat, TRUST } from './Chat.jsx';

const Pick = ({ icon: I, ...p }) => <div className="pick"><I size={15} aria-hidden="true" /><Choose variant="borderless" {...p} /></div>;

export function Code({ id }) {
  const { status } = useStore((s) => s.me);
  // Only the app on a computer can work in the folders of that computer. Everywhere else a session runs in the cloud.
  const device = useDevice(); const folders = device?.folders || []; const [place, setPlace] = useState(localStorage.place === 'cloud' ? 'cloud' : 'local'); const cloud = !device || place === 'cloud'; const hub = useLoad(!id && cloud && status.github ? 'github' : null, ['status']);
  const [cwd, setCwd] = useState(localStorage.project || ''); const folder = folders.includes(cwd) ? cwd : folders[0]; const [trust, setTrust] = useState('ask');
  const [repo, setRepo] = useState(localStorage.repo || ''); const [typed, setTyped] = useState(''); const [base, setBase] = useState(''); const [name, setName] = useState('');
  const repos = hub.data?.repos || []; const other = repo === 'other'; const fresh = cloud ? !other && !repos.some((r) => r.name === repo) : false; const chosen = fresh ? '' : other ? typed.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '') : repo;
  const main = repos.find((r) => r.name === chosen)?.base; const branches = useLoad(!id && cloud && chosen && !other ? `github/branches?repo=${encodeURIComponent(chosen)}` : null);
  const pick = async () => { const path = await openFolder(); if (path) { setCwd(path); localStorage.project = path; } return path; };
  const start = async () => {
    if (cloud) { if (!fresh && !/^[\w.-]+\/[\w.-]+$/.test(chosen)) throw new Error('Name the repository first, as owner/name.'); localStorage.repo = other ? 'other' : chosen; return post('threads', { kind: 'code', cloud: true, title: fresh ? name.trim() : '', repo: chosen, base: base || main || '' }); }
    const path = folder || await pick(); if (!path) throw new DOMException('', 'AbortError'); return post('threads', { kind: 'code', deviceId: device.id, cwd: path, trust });
  };
  return <Chat code id={id} start={start} ideas={[]}
    under={<div className="under">{device && <Segmented aria-label="Where it runs" value={cloud ? 'cloud' : 'local'} onChange={(v) => { setPlace(v); localStorage.place = v; }} options={[{ value: 'cloud', label: <span className="where"><Icon name="cloud" size={14} />Cloud</span> }, { value: 'local', label: <span className="where"><Icon name="laptop" size={14} />Local</span> }]} />}
      {cloud ? <><Pick icon={FolderGit2} label="Project" showSearch={repos.length > 8} value={other ? 'other' : chosen || 'new'} onChange={(v) => { if (v === 'connect') return go('/settings/github'); setRepo(v); setBase(''); }} options={[['new', 'New project'], ...repos.map((r) => [r.name, r.name]), ['other', 'Other repository…'], !status.github && ['connect', 'Connect GitHub…']].filter(Boolean)} />
          {!other && chosen && <Pick icon={GitBranch} label="Branch" showSearch value={base || main} onChange={setBase} options={(Array.isArray(branches.data) ? branches.data : main ? [main] : []).map((b) => [b.name || b, b.name || b])} />}
          {fresh && <Text className="newname" aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" maxLength={80} autoComplete="off" />}
          {other && <Text className="newname" aria-label="Repository" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="owner/repository" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />}</>
        : <>{folder ? <Pick icon={FolderGit2} label="Folder" value={folder} onChange={(v) => { if (v === 'open') return attempt(pick); if (v === 'close') return attempt(() => closeFolder(folder)); setCwd(v); localStorage.project = v; }} options={[...folders.map((f) => [f, f.split('/').at(-1)]), ['open', 'Open folder…'], ['close', `Close ${folder.split('/').at(-1)}`]]} /> : <Btn type="button" size="small" icon={<Icon name="folder" size={15} />} onClick={() => attempt(pick)}>Open folder…</Btn>}
          <Pick icon={ShieldCheck} label="Permissions" value={trust} onChange={setTrust} options={TRUST} /></>}</div>} />;
}
