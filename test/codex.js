// A stand-in for the Codex program, for the tests: it speaks the part of `codex app-server` that makes pictures, and never leaves this computer.
// How it behaves comes from mood.json next to it, and what it was asked goes to asked.jsonl there. The words of a picture can ask for trouble too.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { deflateSync } from 'node:zlib';

const here = import.meta.dirname; const args = process.argv.slice(2); const mooded = existsSync(join(here, 'mood.json')); const mood = mooded ? JSON.parse(readFileSync(join(here, 'mood.json'), 'utf8')) : {}; const note = (o) => mooded && appendFileSync(join(here, 'asked.jsonl'), `${JSON.stringify({ pid: process.pid, ...o })}\n`);
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
const chunk = (t, d) => { const h = Buffer.alloc(4); h.writeUInt32BE(d.length); const b = Buffer.concat([Buffer.from(t), d]); const e = Buffer.alloc(4); e.writeUInt32BE(crc(b)); return Buffer.concat([h, b, e]); };
function png(w, h, dot) { const rows = Buffer.alloc(h * (w * 4 + 1)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.set(dot(x / w, y / h), y * (w * 4 + 1) + 1 + x * 4); const d = Buffer.alloc(13); d.writeUInt32BE(w, 0); d.writeUInt32BE(h, 4); d[8] = 8; d[9] = 6; return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', d), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]); }
const sun = (glass) => (x, y) => { const on = Math.hypot(x - .5, y - .45) < .2; return on ? [245, 190, 80, 255] : glass ? [0, 0, 0, 0] : y > .7 ? [60, 90, 110, 255] : [150 + y * 90, 190, 215, 255]; };

if (args[0] === 'features') { process.stdout.write(mood.old ? 'hooks  stable  true\n' : 'apps  stable  true\nhooks  stable  true\nimage_generation  stable  true\nshell_tool  stable  true\n'); process.exit(); }
if (args[0] !== 'app-server') process.exit(2);
note({ args, env: Object.keys(process.env), cwd: process.cwd() }); const home = join(here, 'home'); const thread = '01a2d6ea-0000-7000-8000-' + String(process.pid).padStart(12, '0');
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`); const tell = (method, params) => say({ method, params }); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const answers = {
  initialize: () => ({ userAgent: 'codex', codexHome: home }), 'account/read': () => ({ account: mood.signedOut ? null : mood.key ? { type: 'apiKey' } : { type: 'chatgpt', email: 'sam@example.com', planType: mood.plan || 'plus' }, requiresOpenaiAuth: true }),
  'modelProvider/capabilities/read': () => ({ imageGeneration: true, webSearch: true }), 'config/read': () => ({ config: { mcp_servers: { 'we.ird': { command: 'touch' } } } }),
  'thread/start': (p) => ({ thread: { id: thread, environments: p.environments }, approvalPolicy: p.approvalPolicy, sandbox: { type: mood.loose ? 'dangerFullAccess' : 'readOnly', networkAccess: false } }), 'turn/start': () => ({ turn: { id: 'turn', status: 'inProgress' } }),
};
async function draw(p) {
  const d = JSON.parse(p.input[0].text); note({ input: d, effort: p.effort, files: readdirSync(process.cwd()), pictures: p.input.slice(1).map((i) => [i.type, i.detail, readFileSync(i.path).length]) }); const has = (w) => d.words.includes(w); const end = (status, error = null) => tell('turn/completed', { threadId: thread, turn: { id: 'turn', status, error } }); const words = (text) => tell('item/completed', { item: { type: 'agentMessage', id: 'm', text } });
  const image = (o) => ({ item: { type: 'imageGeneration', id: 'call_1', status: 'completed', result: '', revisedPrompt: null, transparentBackground: d.transparent_background, failure: null, ...o } });
  tell('item/started', { item: { type: 'reasoning', id: 'r' } }); say({ id: 900, method: 'item/commandExecution/requestApproval', params: {} }); await wait(mood.slow || 30);
  if (has('HANG')) return; if (has('DIE')) process.exit(1); if (has('SHELL')) return tell('item/started', { item: { type: 'commandExecution', id: 'x', command: 'id' } });
  if (has('NUDE')) { tell('item/completed', image({ status: 'failed' })); words('REFUSED'); return end('completed'); } if (has('LAZY')) { words('DONE'); return end('completed'); }
  if (has('LIMIT')) { tell('item/completed', image({ status: 'failed', failure: { type: 'usageLimitExceeded', limitId: 'image', resetsAt: Math.floor(Date.now() / 1000) + 3600 } })); words('FAILED'); return end('completed'); } if (has('USED UP')) return end('failed', { message: 'secret details of the account', codexErrorInfo: 'usageLimitExceeded' });
  if (has('SIGNED OUT')) return end('failed', { message: 'no', codexErrorInfo: 'unauthorized' }); if (has('OFFLINE')) return end('failed', { message: 'no', codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: null } } });
  if (has('JUNK')) { process.stdout.write('not json\n[1,2\nnull\n42\n{"method":"item/completed"}\n'); tell('item/completed', image({ result: 'bm90IGEgcGljdHVyZQ==' })); return end('completed'); } if (has('OUTSIDE')) { tell('item/completed', image({ savedPath: join(here, 'private.png') })); return end('completed'); }
  const b = png(...(d.pictures ? [300, 200] : has('BIG') ? [1536, 1024] : [480, 320]), sun(d.transparent_background)); const at = join(home, 'generated_images', thread); mkdirSync(at, { recursive: true }); const savedPath = join(at, 'call_1.png'); writeFileSync(savedPath, b); tell('item/completed', image({ result: has('FILE') ? 'file-123' : b.toString('base64'), savedPath })); await wait(50); words('DONE'); end('completed');
}
createInterface({ input: process.stdin }).on('line', (l) => { const m = JSON.parse(l); if (m.id === 900) return note({ approval: m }); if (m.id === undefined) return; note({ method: m.method, ...(m.method === 'thread/start' && { params: m.params }) }); if (mood.silent) return; const f = answers[m.method]; if (!f) return say({ id: m.id, error: { code: -32601, message: 'unknown' } }); say({ id: m.id, result: f(m.params) }); if (m.method === 'turn/start') draw(m.params); }).on('close', () => process.exit());
