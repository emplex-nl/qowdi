// Calls with any agent: which way a call goes, what it needs, and that no sound leaves this computer by itself. The local models, OpenRouter and the live line are pretend ones.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { live, mock } from './mock.js';
import { makeTalk, patienceFor } from '../web/src/talk.js';
import { makeEar, piece, sentences } from '../web/src/voice.js';

const ROOT = resolve(import.meta.dirname, '..'); const home = mkdtempSync(join(tmpdir(), 'qowdi-live-')); const at = join(home, 'data'); const MODEL = 'openai/gpt-realtime-2.1-mini'; let child; let model; let jar; let B; let log = ''; let env;
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const until = async (f, what) => { for (let i = 0; i < 300; i++) { const v = await f(); if (v) return v; await wait(40); } throw new Error(`Timed out: ${what}\n${log.slice(-1500)}`); };
const free = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const raw = (method, path, body) => fetch(`${B}/api/${path}`, { method, headers: { 'X-Qowdi': '1', ...(jar && { Cookie: jar }), 'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' }, body: Buffer.isBuffer(body) ? body : body && JSON.stringify(body) });
async function api(method, path, body, want = 200) { const r = await raw(method, path, body); const d = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.arrayBuffer(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(d)}`); return d; }
const up = async (change = {}) => {
  const file = join(at, 'config.json'); writeFileSync(file, JSON.stringify({ ...(existsSync(file) && JSON.parse(readFileSync(file, 'utf8'))), ...change }));
  child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: ROOT, env }); for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { log += d; }); await until(() => fetch(`${B}/api/hello`).then((r) => r.ok, () => false), 'the server');
};
const down = async () => { const gone = new Promise((r) => { child.once('exit', r); }); child.kill(); await gone; };
const way = (a) => api('GET', `live/way?agent=${a.id}`); const open = (id) => api('GET', `threads/${id}`); const done = (id, n) => until(async () => { const t = await open(id); return t.messages.length >= n && !t.thread.busy && !t.messages.at(-1).running && t.messages; }, 'an answer');
let cloud; let own; let local; const file = (n) => join(home, n);
before(async () => {
  const [port, lanPort] = [await free(), await free()]; B = `http://127.0.0.1:${port}`; model = await mock(); for (const d of ['bin', 'data', 'web']) mkdirSync(join(home, d)); writeFileSync(join(home, 'web', 'index.html'), 'x'); for (const n of ['mind.gguf', 'ears.gguf', 'mouth.gguf']) writeFileSync(file(n), 'x');
  // One pretend program that thinks, hears and speaks, as llama-server does
  writeFileSync(file('llama.mjs'), `import { createServer } from 'node:http'; const a = process.argv.slice(2); if (a.includes('--help')) process.exit(0);
    createServer(async (q, r) => { let b = ''; for await (const d of q) b += d; if (q.url === '/health') return r.end('{}'); if (q.url.endsWith('/transcriptions')) { r.setHeader('Content-Type', 'application/json'); return r.end('{"text":"heard at home"}'); } if (q.url.endsWith('/speech')) { r.setHeader('Content-Type', 'audio/wav'); return r.end('RIFF home'); }
      const say = (d) => r.write('data: ' + JSON.stringify({ choices: [{ delta: { content: d } }] }) + '\\n\\n'); r.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (b.includes('ALOUD')) { const { messages, chat_template_kwargs: k } = JSON.parse(b); const over = messages.at(-1).role === 'tool'; say(k?.enable_thinking ? 'Thought again.' : over ? 'Bye then.' : 'The user '); if (!over && !k?.enable_thinking) { say('said goodbye.'); if (b.includes('ALOUD hang up')) r.write('data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'hang_up', arguments: '{}' } }] } }] }) + '\\n\\n'); } return r.end('data: [DONE]\\n\\n'); }
      say('From home. '); if (b.includes('LONGER')) for (let i = 0; i < 100 && !r.destroyed; i++) { say('More words. '); await new Promise((ok) => setTimeout(ok, 50)); } r.end('data: [DONE]\\n\\n'); }).listen(Number(a[a.indexOf('--port') + 1]), '127.0.0.1');`);
  writeFileSync(join(home, 'bin', 'llama-server'), `#!/bin/sh\nexec '${process.execPath}' '${file('llama.mjs')}' "$@"\n`); chmodSync(join(home, 'bin', 'llama-server'), 0o755);
  env = { ...process.env, PATH: `${join(home, 'bin')}:${process.env.PATH}`, QOWDI_NO_LIGHT: '1', QOWDI_HOME: at, QOWDI_WEB: join(home, 'web'), QOWDI_PARTNER: join(ROOT, 'test', 'partner.js'), XPC_SERVICE_NAME: '', INVOCATION_ID: '', OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}` };
  // As an older version left it: a live model, and no word about the way
  await up({ port, lanPort, previewPort: 20000 + Math.floor(Math.random() * 500) * 40, engine: 'openrouter', keepFreeGB: 0, advanced: true, live: { openrouter: MODEL }, local: { chat: { name: 'Mind', model: file('mind.gguf'), context: 32768, template: { enable_thinking: false }, thinkTemplate: { enable_thinking: true } } }, library: [{ id: 'mind', kind: 'chat', settings: { name: 'Mind', model: file('mind.gguf'), context: 32768, template: { enable_thinking: false }, thinkTemplate: { enable_thinking: true } } }] });
  const r = await raw('POST', 'setup', { email: 'sam@example.com', name: 'Sam', password: 'correct horse' }); jar = r.headers.get('set-cookie').split(';')[0];
  cloud = await api('POST', 'agents', { name: 'Pepper', role: 'Helper' }); own = await api('POST', 'agents', { name: 'Basil', role: 'Helper' }); await api('PATCH', `agents/${own.id}`, { models: { chat: { engine: 'local', model: 'mind' } } });
});
after(async () => { await down(); model.closeAllConnections(); model.close(); rmSync(home, { recursive: true, force: true }); });

test('a choice from before there was one is automatic: the live model for who runs on OpenRouter, its own model for the rest', async () => {
  assert.deepEqual((await api('GET', 'me')).status.live, { engine: '', openrouter: MODEL, can: ['openrouter', 'local'] });
  assert.deepEqual(await way(cloud), { way: 'openrouter', missing: [], spare: true }); assert.deepEqual(await way(own), { way: 'local', missing: [], spare: false }); await api('GET', 'live/way?agent=nobody', undefined, 404); await api('GET', 'live/way', undefined, 404);
});
test('the sound of an agent with its own model never goes to a live model by itself', async () => {
  const t = await api('POST', 'threads', { agentId: own.id }); const n = live.sessions.length; await api('POST', `threads/${t.id}/live`, { language: 'en' }, 409); await api('POST', `threads/${t.id}/live/sound`, Buffer.from('SAY hi'), 409); assert.equal(live.sessions.length, n); assert.equal(live.keys.length, n);
  await api('POST', `threads/${t.id}/messages`, { content: 'Hello', voice: true }); const m = await done(t.id, 2); assert.equal(m[0].voice, true); assert.equal(m[1].content.trim(), 'From home.');
});
test('a thought that slips into a spoken answer is not heard, and does not start the answer over when it hangs up', async () => {
  const ask = async (content, voice) => { const t = await api('POST', 'threads', { agentId: own.id }); await api('POST', `threads/${t.id}/messages`, { content, voice }); const m = (await done(t.id, 2)).at(-1); return [m.steps.map((x) => x.text), m.steps.flatMap((x) => x.calls).map((x) => x.name)]; };
  assert.deepEqual(await ask('ALOUD hang up', true), [['', 'Bye then.'], ['hang_up']]); assert.deepEqual(await ask('ALOUD', true), [['Thought again.'], []]); assert.deepEqual(await ask('ALOUD hang up', false), [['Thought again.'], []]);
});
test('the way can be chosen for every agent, and half choices are refused', async () => {
  const set = (b, s) => api('PATCH', 'settings', { live: b }, s);
  await set({ engine: 'openrouter' }); assert.equal((await way(own)).way, 'openrouter'); assert.deepEqual((await api('GET', 'me')).status.live, { engine: 'openrouter', openrouter: MODEL, can: ['openrouter', 'local'] });
  const t = await api('POST', 'threads', { agentId: own.id }); const off = new AbortController(); const r = await fetch(`${B}/api/threads/${t.id}/live`, { method: 'POST', signal: off.signal, headers: { 'X-Qowdi': '1', Cookie: jar, 'Content-Type': 'application/json' }, body: '{"language":"en"}' }); assert.equal(r.status, 200); await until(() => /You are Basil/.test(live.sessions.at(-1)?.instructions), 'the live model as this agent'); off.abort(); await until(async () => !(await open(t.id)).thread.busy, 'the end');
  await set({ engine: 'local' }); assert.equal((await way(cloud)).way, 'local'); await api('POST', `threads/${(await api('POST', 'threads', { agentId: cloud.id })).id}/live`, {}, 409); assert.equal((await api('GET', 'me')).status.live.openrouter, MODEL, 'the model is kept');
  await set({ engine: 'openrouter' }); await set({ openrouter: '' }); assert.deepEqual((await api('GET', 'me')).status.live, { engine: '', openrouter: '', can: ['local'] }); assert.equal((await way(cloud)).way, 'local');
  for (const bad of [{ engine: 'openrouter' }, { engine: 'phone' }, { engine: null }, { way: 'x' }]) await set(bad, 400); await set({ engine: '', openrouter: MODEL });
});
test('what you did not hear is cut from the answer, also while it is being written', async () => {
  const t = await api('POST', 'threads', { agentId: cloud.id }); await api('POST', `threads/${t.id}/messages`, { content: 'REPLY<<One thing is true. Another thing is not.>>', voice: true }); let m = (await done(t.id, 2)).at(-1); const cut = (b, s) => api('POST', `threads/${t.id}/live/cut`, b, s);
  await cut({ message: m.id, chars: -1 }, 409); await cut({ message: m.id + 1, chars: 3 }, 409); await cut({}, 409); await cut({ message: m.id, chars: 9999 }); assert.equal((await open(t.id)).messages.at(-1).content, m.content, 'heard to the end');
  await cut({ message: m.id, chars: 18 }); m = (await open(t.id)).messages.at(-1); assert.equal(m.content, 'One thing is true.…'); assert.equal(m.stopped, true);
  const o = await api('POST', 'threads', { agentId: own.id }); await api('POST', `threads/${o.id}/messages`, { content: 'LONGER', voice: true }); const run = await until(async () => { const x = (await open(o.id)).messages.at(-1); return x.role === 'assistant' && x.running && x; }, 'a long answer'); await wait(200);
  await api('POST', `threads/${o.id}/live/cut`, { message: run.id, chars: 10 }); const x = await open(o.id); assert.equal(x.thread.busy, false); assert.equal(x.messages.at(-1).content, 'From home.…');
});
test('what is missing is said before the microphone opens, and local parts are enough without OpenRouter', async () => {
  await down(); await up({ engine: 'local' }); assert.deepEqual(await way(cloud), { way: 'local', missing: ['transcribe', 'speech'], spare: false }); assert.deepEqual((await api('GET', 'me')).status.live.can, ['openrouter']);
  await down(); await up({ local: { chat: null, transcribe: { name: 'Ears', model: file('ears.gguf') } } }); assert.deepEqual((await way(cloud)).missing, ['speech', 'chat']);
  await down(); await up({ local: { chat: { name: 'Mind', model: file('mind.gguf'), context: 32768 }, transcribe: { name: 'Ears', model: file('ears.gguf') }, speech: { name: 'Mouth', model: file('mouth.gguf'), voice: 'Leo' } } }); assert.deepEqual(await way(cloud), { way: 'local', missing: [], spare: false });
  assert.equal((await api('POST', 'transcribe', Buffer.from('RIFF0000WAVE'))).text, 'heard at home'); const r = await raw('POST', 'speech', { text: 'Hello.', agentId: cloud.id }); assert.equal(r.status, 200); assert.equal(await r.text(), 'RIFF home');
});
test('someone else cannot ask about your agent or cut in on it', async () => {
  const t = await api('POST', 'threads', { agentId: cloud.id }); const mine = jar; jar = ''; await api('GET', `live/way?agent=${cloud.id}`, undefined, 401); await api('POST', `threads/${t.id}/live/cut`, { message: 1, chars: 1 }, 401); jar = mine;
});

// The talk itself: no server, no sound
const tick = (ms = 5) => wait(ms);
function talking({ hears = [], waits = () => false } = {}) {
  const log = { asked: [], played: [], sent: [], stops: [], hear: 0, aborted: 0, times: [], state: '' }; let over; let id = 10;
  const talk = makeTalk({ languages: ['en'], show: (v) => { log.state = v; }, caption() {}, waits, timed: (t) => log.times.push(t), voice: async (t) => { log.asked.push(t); return { audio: t, language: 'en' }; },
    line: { play: async (a) => { log.played.push(a); let ok; const done = new Promise((r) => { ok = r; }); over = ok; return { done, stop: ok, ms: 100 }; } },
    hear: async (b, l, signal) => { log.hear++; signal?.addEventListener('abort', () => { log.aborted++; }); await tick(1); return hears.shift() ?? ''; }, send: async (t) => { log.sent.push(t); return ++id; }, stop: async (cut) => { log.stops.push(cut); } });
  return { talk, log, next: async () => { over(); await tick(); }, say: async () => { talk.start(); await talk.end('wav', 2000); await tick(); } };
}
test('sentences: a short first one, then whole ones', () => {
  assert.equal(piece('Sure. I will', true), 'Sure.'); assert.equal(piece('Sure. I will', false), ''); assert.equal(piece('That is 3.5 euro', true), ''); assert.equal(piece('When you get home, call', true), 'When you get home,'); assert.equal(piece('When you get home, call', false), ''); assert.equal(piece('Not yet over', true), '');
  assert.deepEqual(sentences('The first one is here. And so is the second. And'), { ready: ['The first one is here.', 'And so is the second.'], rest: ' And' });
});
test('it waits shorter after a question and longer when the sentence hangs', () => { assert.ok(patienceFor('What time is it?') < patienceFor('I was there')); assert.ok(patienceFor('I want to go and') > patienceFor('I was there')); assert.ok(patienceFor('Call her,') > 1000); assert.equal(patienceFor(undefined), 700); });
test('talking over an answer tells how much of it you heard', async () => {
  const c = talking({ hears: ['Tell me', 'Stop'] }); await c.say(); c.talk.delta(11, 'x'); c.talk.delta(12, 'The first sentence is here. The second sentence is here too. '); await tick(); await c.next(); assert.equal(c.log.played.length, 2); await c.say();
  assert.equal(c.log.stops.length, 1); const { message, chars } = c.log.stops[0]; assert.equal(message, 12); assert.ok(chars >= 27 && chars < 60, String(chars)); assert.equal(c.log.times.length, 1); assert.ok(c.log.times[0].sound >= c.log.times[0].text && c.log.times[0].text >= c.log.times[0].spoke);
});
test('the words of a pause are used when you were done, and thrown away when you go on', async () => {
  const c = talking({ hears: ['What is new?'] }); c.talk.start(); c.talk.maybe('one', 1500); await tick(); assert.equal(c.talk.patience(), 450); await c.talk.end('one', 1500, 450); assert.equal(c.log.hear, 1); assert.deepEqual(c.log.sent, ['What is new?']);
  const d = talking({ hears: ['I want', 'I want tea.'] }); d.talk.start(); d.talk.maybe('one', 1500); d.talk.resume(); assert.equal(d.log.aborted, 1); await d.talk.end('two', 2500); assert.deepEqual(d.log.sent, ['I want tea.']);
});
test('what it says before a tool is said at once, and an OK on the screen is not cut off by talking', async () => {
  const c = talking({ hears: ['Look it up'] }); await c.say(); c.talk.delta(12, 'Let me look'); await tick(); assert.deepEqual(c.log.played, []); c.talk.message(12, true, '', { tool: true }); await tick(); assert.deepEqual(c.log.played, ['Let me look']);
  let ask = false; const d = talking({ hears: ['Send it', 'Yes do'], waits: () => ask }); await d.say(); d.talk.message(12, true); ask = true; await d.say(); assert.deepEqual(d.log.stops, []); assert.equal(d.log.sent.length, 2); ask = false; d.talk.delta(12, 'It is sent now. '); await tick(); assert.deepEqual(d.log.played, ['It is sent now.'], 'the answer that waited goes on');
});
test('after the line was gone for a moment the rest of the answer is still said, once', async () => {
  const c = talking({ hears: ['Hi'] }); await c.say(); c.talk.delta(12, 'The first sentence is here. '); await tick(); c.talk.message(12, false, '', { again: true, full: 'The first sentence is here. The second one got lost.' }); await c.next(); await c.next(); assert.deepEqual(c.log.played, ['The first sentence is here.', 'The second one got lost.']); assert.equal(c.log.state, 'listening');
});
test('the ear: a pause goes ahead, a short wait ends it, and its own voice in the room is no speech', () => {
  const rate = 16000; const tone = (ms, loud) => Array.from({ length: Math.round(ms / 32) }, (_, k) => Float32Array.from({ length: 512 }, (_, i) => { const t = (k * 512 + i) / rate; return loud * (Math.sin(2 * Math.PI * 140 * t) + 0.6 * Math.sin(2 * Math.PI * 280 * t)); })); const rest = (ms) => tone(ms, 0.0005);
  const run = (parts, { speaking = () => false, patience } = {}) => { const out = []; const ear = makeEar({ rate, speaking, patience, onStart: () => out.push('start'), onPause: () => out.push('pause'), onResume: () => out.push('resume'), onEnd: () => out.push('end') }); for (const c of parts.flat()) ear(c); return out; };
  assert.deepEqual(run([rest(800), tone(800, 0.2), rest(400), tone(500, 0.2), rest(1000)]), ['start', 'pause', 'resume', 'pause', 'end']); assert.deepEqual(run([rest(800), tone(800, 0.2), rest(500)], { patience: () => 400 }), ['start', 'pause', 'end']);
  const loud = { speaking: () => true }; assert.deepEqual(run([rest(300), ...Array.from({ length: 6 }, () => [tone(150, 0.045), rest(150)])], loud), [], 'its own voice'); assert.equal(run([rest(1500), tone(600, 0.3), rest(900)], loud)[0], 'start', 'you');
});
