// The first start, after the account: models, phone, and the wait for the downloads. Three short steps, all of it also in Settings.
import { useState } from 'react';
import { Scan } from './Apps.jsx';
import { Logo } from './Face.jsx';
import { Parts, sizeOf, useInstall } from './Install.jsx';
import { attempt, go, loadMe, patch, useStore } from './lib.js';
import { CLOUDS, isCloud, keyed, nameOf } from './providers.jsx';
import { Btn, Choices, Do, Field, Form } from './ui.jsx';

const size = (n) => n < 1 ? `${Math.round(n * 1000)} MB` : `${Math.round(n)} GB`;
export function Welcome() {
  const s = useStore((x) => x.me.status); const [d, start] = useInstall(); const [step, setStep] = useState(0); const [engine, setEngine] = useState(''); const [pick, setPick] = useState(null);
  if (!d) return <main className="door" aria-busy="true"><Logo state="thinking" size={72} /></main>;
  const at = d.work?.on && step === 0 ? 1 : step; const mine = pick || d.parts.map((p) => p.id); const use = engine || (d.local ? 'local' : 'openrouter'); const gb = sizeOf(d, mine); const full = gb > d.freeGB - d.keepFreeGB;
  const chat = d.parts.find((p) => p.kind === 'chat'); const ready = s.hasKey || s.hasVenice || chat?.ready; const end = async () => { await patch('settings', { welcome: false }); await loadMe(); go('/', { replace: true }); };
  const begin = async (f) => {
    const parts = use === 'local' ? mine : ['browser']; if (use === 'local' && !mine.some((x) => x === chat.id)) throw new Error('Qowdi needs the chat model. The rest can wait.');
    if (isCloud(use)) { if (!keyed(s, use)) await patch('settings', { [CLOUDS[use].send]: f.key.trim() }); await patch('settings', { engine: use }); }
    if (d.parts.some((p) => parts.includes(p.id) && !p.ready)) await start(parts); await loadMe(); setStep(1);
  };
  return <main className="door welcome"><Logo state={at === 2 && !ready ? 'thinking' : at === 2 ? 'done' : 'idle'} size={72} />
    {at === 0 && <Form onSend={begin}>{(busy) => <><div className="mid"><h1>Choose your models</h1></div>
      {!d.local && <p className="muted mid">{d.memoryGB < 12 ? `Local models need at least 12 GB of memory, and this computer has ${d.memoryGB} GB.` : 'This computer can not run the models itself.'} These services run them for you, paid per use.</p>}<Choices label="Run models on" value={use} onChange={setEngine} options={[...(d.local ? [['local', 'This computer', 'Private and free']] : []), ...Object.keys(CLOUDS).map((k) => [k, nameOf(k), 'Larger models, paid per use. Messages leave your computer.'])]} />
      {use === 'local' ? <><Parts d={d} pick={mine} onPick={setPick} /><p className={full ? 'bad small' : 'muted small'} role={full ? 'alert' : undefined}>{size(gb)} to download. {d.freeGB} GB is free, and Qowdi always leaves {d.keepFreeGB} GB.{full && ' Choose less, or free up space.'}</p></> : !keyed(s, use) && <><Field key={use} label={`${nameOf(use)} key`} name="key" type="password" autoComplete="off" required placeholder={CLOUDS[use].like} /><p className="muted small">Create one at <a href={CLOUDS[use].url} target="_blank" rel="noreferrer">{CLOUDS[use].site}</a></p></>}
      <Btn main size="large" loading={busy} disabled={use === 'local' && full}>{use === 'local' && gb ? 'Download' : 'Continue'}</Btn></>}</Form>}
    {at === 1 && <div className="stack step"><div className="mid"><h1>Use it on your phone</h1><p className="muted">{s.lan ? 'Your phone has to be on the same Wi-Fi.' : 'Let phones and computers on your Wi-Fi reach Qowdi. They still have to sign in.'}</p></div>
      {s.lan ? <><Scan /><Btn type="button" main size="large" onClick={() => setStep(2)}>Continue</Btn></> : <><Do main size="large" act={async () => { await patch('settings', { lan: true }); await loadMe(); }}>Turn on</Do><Btn type="button" size="large" variant="text" onClick={() => setStep(2)}>Not now</Btn></>}</div>}
    {at === 2 && <div className="stack step"><div className="mid"><h1>{ready ? 'Ready' : d.work?.error ? 'That did not work' : 'Almost there'}</h1><p className="muted">{d.work?.error && !ready ? 'Nothing is lost. What came in stays.' : !ready ? 'You can close this page. The download goes on.' : d.work?.on ? 'You can start. The rest comes in by itself.' : 'Qowdi is all yours.'}</p></div>
      {(d.work || use === 'local') && <Parts d={{ ...d, parts: d.parts.filter((p) => p.ready || !d.work || d.work.left.includes(p.id)) }} />}{d.work?.error && <p className="bad" role="alert">{d.work.error}</p>}
      {d.work?.error && <Btn type="button" size="large" onClick={() => attempt(() => start(d.work.left))}>Try again</Btn>}{!ready && d.work?.error ? <Btn type="button" size="large" variant="text" onClick={() => setStep(0)}>Choose again</Btn> : <Btn type="button" main size="large" disabled={!ready} onClick={() => attempt(end)}>Start chatting</Btn>}</div>}
  </main>;
}
