import { useEffect, useState } from 'react';
import { ago, attempt, del, go, patch, post, tell, useLoad, when } from './lib.js';
import { Area, Btn, Choose, Do, Field, Form, Icon, Loaded, More, Nothing, Page, Sheet, Sure, Tick } from './ui.jsx';
import { fresh, minuteOf, When } from './Watching.jsx';

const STARTS = [['time', 'At set times'], ['push', 'A push'], ['pull', 'A new pull request'], ['issue', 'A new issue'], ['checks', 'Failed checks'], ['release', 'A new release']];
const IDEAS = [
  { title: 'Review pull requests', prompt: 'Review this pull request. Look for bugs, missing tests and things that are hard to read. Name the file and line, and keep it short.', trigger: { kind: 'pull' }, pr: false, reply: true, text: 'Reads each new one and answers with what it found' },
  { title: 'Fix failing checks', prompt: 'Find out why the checks failed, fix the cause and run the tests.', trigger: { kind: 'checks' }, pr: true, text: 'Finds the cause and opens a pull request' },
  { title: 'Update dependencies', prompt: 'Update the dependencies that have a newer minor or patch version, and run the tests. Leave out what breaks them.', trigger: { kind: 'time', rule: { kind: 'daily', time: '07:00', days: [1] } }, pr: true, text: 'Every Monday at 7:00' },
];
const OUTCOME = { failed: 'Did not work', stopped: 'Stopped', nothing: 'Nothing to do' };
const how = (a) => a.busy ? 'Working on it…' : a.waiting ? 'Starts soon' : !a.enabled ? 'Paused' : a.problem ? 'Cannot reach GitHub' : [a.last && `Last ran ${ago(a.last)}`, a.last && OUTCOME[a.outcome]?.toLowerCase(), a.next && `next ${when(a.next)}`].filter(Boolean).join(', ') || 'Has not run yet';

function Edit({ a, idea, onClose }) {
  const hub = useLoad('github', ['status']); const repos = hub.data?.repos || []; const from = a || idea || {}; const [kind, setKind] = useState(from.trigger?.kind || 'push'); const [repo, setRepo] = useState(a?.repo || ''); const [base, setBase] = useState(a?.base || ''); const [pr, setPr] = useState(from.pr ?? true); const [reply, setReply] = useState(!!from.reply);
  const old = from.trigger?.rule; const [rule, setRule] = useState({ ...fresh, ...old, ...(old?.at && { at: minuteOf(old.at) }) }); const chosen = repo || (repos.some((r) => r.name === localStorage.repo) ? localStorage.repo : repos[0]?.name) || ''; const main = repos.find((r) => r.name === chosen)?.base;
  const branches = useLoad(chosen ? `github/branches?repo=${encodeURIComponent(chosen)}` : null); const names = (Array.isArray(branches.data) ? branches.data : []).map((b) => b.name || b); const at = base || main || ''; const talks = kind === 'pull' || kind === 'issue';
  const save = async (f) => {
    if (kind === 'time' && rule.kind === 'daily' && !rule.days.length) throw new Error('Pick at least one day.');
    const b = { title: f.title, prompt: f.prompt, repo: chosen, base: at, pr, reply: talks && reply, trigger: kind === 'time' ? { kind, rule: { ...rule, at: rule.at && new Date(rule.at).getTime() } } : kind === 'issue' ? { kind, label: f.label } : { kind } };
    const r = a ? await patch(`automations/${a.id}`, b) : await post('automations', b); onClose(); if (!a) go(`/code/automations/${r.id}`);
  };
  return <Sheet title={a ? 'Change automation' : 'New automation'} onClose={onClose}><Loaded of={hub}>{(h) => !h.connected && !a ? <><p>Connect GitHub first, so Qowdi can see what happens in your repositories.</p><div className="ends"><Btn type="button" main onClick={() => go('/settings/github')}>Connect GitHub</Btn></div></> : <Form onSend={save}>{(busy) => <>
    <Field label="Name" name="title" required maxLength={80} defaultValue={from.title} placeholder="Keep the docs up to date" autoComplete="off" />
    <Field label="What to do"><Area name="prompt" rows={4} required maxLength={8000} defaultValue={from.prompt} placeholder="Check if the README still matches the code, and correct it." /></Field>
    <Field group label="Repository"><Choose label="Repository" showSearch={repos.length > 8} value={chosen || undefined} onChange={(v) => { setRepo(v); setBase(''); }} options={[...new Set([...repos.map((r) => r.name), a?.repo].filter(Boolean))].map((n) => [n, n])} /></Field>
    <Field group label="Starts with"><Choose label="Starts with" value={kind} onChange={setKind} options={STARTS} /></Field>
    {kind === 'time' && <When rule={rule} set={setRule} watch />}
    {kind === 'issue' && <Field label="Only with this label" hint="Leave empty for every issue from people who work on the repository" name="label" maxLength={60} defaultValue={from.trigger?.label} autoComplete="off" autoCapitalize="none" />}
    {kind !== 'pull' && !!at && <Field group label="Branch"><Choose label="Branch" showSearch={names.length > 8} value={at} onChange={setBase} options={[...new Set([at, ...names])].map((n) => [n, n])} /></Field>}
    <Tick title="Open a pull request" text="When it changed something" checked={pr} onChange={setPr} />{talks && <Tick title="Answer on GitHub" text="Puts the result under it as a comment" checked={reply} onChange={setReply} />}
    <div className="ends"><Btn main disabled={busy || !chosen}>{busy ? 'Saving…' : 'Save'}</Btn></div></>}</Form>}</Loaded></Sheet>;
}

function One({ id }) {
  const o = useLoad(`automations/${id}`, ['automations', 'threads']); const a = o.data; const [edit, setEdit] = useState(false); const [gone, setGone] = useState(false); const act = (f, said) => () => attempt(async () => { await f(); o.reload(); }, said); const url = `automations/${id}`;
  return <Page title={a?.title || 'Automation'} back="/code/automations" actions={a && <><More items={[a.enabled ? ['pause', 'Pause', act(() => patch(url, { enabled: false }), 'Paused')] : ['play', 'Go on', act(() => patch(url, { enabled: true }), 'It goes on')], ['edit', 'Change', () => setEdit(true)], '-', ['trash', 'Delete', () => setGone(true), true]]} /><Do main disabled={a.busy || !!a.waiting} act={async () => { await post(`${url}/run`); o.reload(); }}>Run now</Do></>}>
    <Loaded of={o}>{(x) => <><p className="muted small" role="status">{how(x)}</p>{x.problem && <p className="bad">{x.problem}</p>}
      <dl className="facts"><div><dt>What it does</dt><dd>{x.prompt}</dd></div><div><dt>Starts</dt><dd>{x.when}</dd></div><div><dt>Repository</dt><dd>{x.repo}{x.trigger.kind === 'pull' ? '' : ` · ${x.base}`}</dd></div><div><dt>Result</dt><dd>{[x.pr && 'Pull request', x.reply && 'Comment on GitHub'].filter(Boolean).join(' and ') || 'Only here'}</dd></div></dl>
      <section><h2>Runs</h2>{x.runs.length ? <ul className="list flat">{x.runs.map((r) => <li key={r.id}><a className="item" href={`/code/${r.id}`}><span className="tx"><span className="t">{r.title}</span>{r.text && r.outcome !== 'nothing' && <span className="d lines">{r.text}</span>}<span className="d">{[r.busy ? 'Working' : OUTCOME[r.outcome], r.pr && 'Pull request open', ago(r.created)].filter(Boolean).join(' · ')}</span></span>{r.busy && <span className="live" role="img" aria-label="Working" />}</a></li>)}</ul> : <p className="muted">It has not run yet.</p>}</section>
      {edit && <Edit a={x} onClose={() => { setEdit(false); o.reload(); }} />}{gone && <Sure title={`Delete “${x.title}”?`} text="Its runs go too. Pull requests on GitHub stay." yes="Delete" onClose={() => setGone(false)} onYes={async () => { await del(url); tell('Deleted'); go('/code/automations', { replace: true }); }} />}</>}</Loaded></Page>;
}
export function Automations({ id }) {
  const l = useLoad(id ? null : 'automations', ['automations']); const [add, setAdd] = useState(null); const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  if (id) return <One key={id} id={id} />;
  return <Page title="Automations" actions={<Btn type="button" main onClick={() => setAdd({})}>New</Btn>}><Loaded of={l}>{(d) => <>
    {d.length ? <ul className="list flat">{d.map((a) => <li key={a.id}><a className="item" href={`/code/automations/${a.id}`}><span className="tx"><span className="t">{a.title}</span><span className="d">{a.when} · {a.repo}</span><span className="d">{how(a)}</span></span>{a.busy && <span className="live" role="img" aria-label="Working" />}</a></li>)}</ul>
      : <><Nothing>Coding tasks that start by themselves, in a sandbox on your server</Nothing><section><h2>To start with</h2><ul className="list flat">{IDEAS.map((i) => <li key={i.title}><button type="button" className="item" onClick={() => setAdd(i)}><Icon name="plus" /><span className="tx"><span className="t">{i.title}</span><span className="d">{i.text}</span></span></button></li>)}</ul></section></>}</>}</Loaded>
    {add && <Edit idea={add} onClose={() => setAdd(null)} />}</Page>;
}
