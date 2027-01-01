// A new version: of the server (restart), of this Mac app (install) or of this page (reload). One line above your name, one button.
import { useEffect, useState } from 'react';
import { attempt, copy, get, hear, post } from './lib.js';
import { Btn, Icon, Sheet } from './ui.jsx';

const MINE = document.querySelector('script[type=module][src*="/assets/"]')?.getAttribute('src').split('/').pop(); const mac = window.qowdiApp === 'mac';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let state = null; const subs = new Set(); let asked = 0; let busy = '';
const set = (s) => { state = s; for (const f of subs) f({}); };
const look = async () => { if (busy || Date.now() - asked < 5000) return; asked = Date.now(); try { set(await get('updates')); } catch { /* an older server, or none */ } };
hear('changed', (e) => { if (e.what === 'updates') { asked = 0; look(); } if (e.what === 'all') look(); });
export function useUpdate() {
  const [, again] = useState(); useEffect(() => { subs.add(again); look(); const t = setInterval(look, 3_600_000); return () => { subs.delete(again); clearInterval(t); }; }, []);
  if (!state) return null;
  return state.restart ? 'restart' : mac && state.mac > Number(window.qowdiBuild || 0) ? 'install' : MINE && state.web && state.web !== MINE ? 'reload' : null;
}
const TEXT = { restart: ['Restart', 'Restarting…'], install: ['Install', 'Installing…'], reload: ['Reload', 'Reload'] };
export function Update() {
  if (window.qowdiDemo) return <div className="update"><span className="grow">This is a demo</span><Btn size="small" href="https://qowdi.emplex.nl/">Get Qowdi</Btn></div>;
  return <Newer />;
}
function Newer() {
  const kind = useUpdate(); const [working, setWorking] = useState(busy); const [ask, setAsk] = useState(null); if (!kind && !working) return null;
  const during = async (k, f) => { busy = k; setWorking(k); await attempt(f); busy = ''; setWorking(''); };
  const restart = () => during('restart', async () => {
    const was = state.running; setAsk(null); await post('restart', {});
    for (let i = 0; i < 90; i++) { await sleep(1000); const now = await get('updates').catch(() => null); if (now && now.running !== was) { if (now.web !== MINE) return location.reload(); return set(now); } }
    throw new Error('Qowdi did not come back yet. Look at the computer it runs on.');
  });
  const install = async () => {
    if (!window.qowdiBuild) { const { mac: line } = await get('downloads'); return setAsk({ line }); } // an app from before it could do this itself
    await during('install', async () => { await window.webkit.messageHandlers.device.postMessage({ do: 'update' }); await sleep(60_000); });
  };
  const act = async () => { if (kind === 'reload') return location.reload(); if (kind === 'install') return install(); const { working: n } = await get('restart'); if (n) setAsk({ n }); else restart(); };
  const k = working || kind;
  return <><div className="update" role="status"><Icon name="download" size={16} /><span className="grow">{k === 'install' ? 'New Mac app' : 'Update ready'}</span><Btn type="button" size="small" loading={!!working} onClick={() => attempt(act)}>{TEXT[k][working ? 1 : 0]}</Btn></div>
    {ask?.n && <Sheet title="Restart Qowdi?" onClose={() => setAsk(null)} width={440}><p>{ask.n === 1 ? 'One chat is still working. A restart stops it.' : `${ask.n} chats are still working. A restart stops them.`}</p><div className="ends"><Btn type="button" onClick={() => setAsk(null)}>Later</Btn><Btn type="button" main onClick={restart}>Restart</Btn></div></Sheet>}
    {ask?.line !== undefined && <Sheet title="Update the Mac app" onClose={() => setAsk(null)} width={520}>{ask.line ? <><p>Paste this in Terminal once. After that the app updates itself.</p><pre className="block">{ask.line}</pre><div className="ends"><Btn type="button" main onClick={() => copy(ask.line)}>Copy</Btn></div></> : <p>Open Qowdi at home to update this app.</p>}</Sheet>}</>;
}
