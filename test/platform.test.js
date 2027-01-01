// The API under /v1, from the outside: a real server in an empty home folder against a pretend model service.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { mock, requests } from './mock.js';

const [PORT, LAN] = await Promise.all([0, 0].map(() => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); })));
const B = `http://127.0.0.1:${PORT}`; const home = realpathSync(mkdtempSync(join(tmpdir(), 'qowdi-api-')));
let model; let child; let jar = ''; let key = ''; let log = '';
const wait = async (check, what) => { for (let i = 0; i < 200; i++) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`Timed out: ${what}\n${log}`); };
const web = async (method, path, body, want = 200) => { const r = await fetch(`${B}/api/${path}`, { method, headers: { 'X-Qowdi': '1', 'Content-Type': 'application/json', ...(jar && { Cookie: jar }) }, body: body && JSON.stringify(body) }); if (r.headers.getSetCookie().length) jar = r.headers.getSetCookie()[0].split(';')[0]; const d = await r.json(); assert.equal(r.status, want, JSON.stringify(d)); return d; };
const raw = (method, path, body, as = key) => fetch(`${B}/v1/${path}`, { method, headers: { Authorization: `Bearer ${as}`, ...(body && !(body instanceof FormData) && { 'Content-Type': 'application/json' }) }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
const v1 = async (method, path, body, want = 200, as = key) => { const r = await raw(method, path, body, as); const d = await r.json(); assert.equal(r.status, want, `${method} ${path}: ${JSON.stringify(d)}`); return d; };
const events = async (path, body) => (await (await raw('POST', path, { ...body, stream: true })).text()).split('\n').filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]').map((l) => JSON.parse(l.slice(6)));
const form = (fields) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x); return f; };
const upload = (name, text, purpose = 'assistants') => v1('POST', 'files', form({ purpose, file: new File([text], name) }));
const ask = (content) => [{ role: 'user', content }]; const said = (r) => r.output.find((x) => x.type === 'message').content[0].text;

before(async () => {
  model = await mock(); writeFileSync(join(home, 'config.json'), JSON.stringify({ port: PORT, lanPort: LAN, engine: 'openrouter' }));
  child = spawn(process.execPath, ['bin/qowdi.js', 'up'], { cwd: resolve(import.meta.dirname, '..'), env: { ...process.env, QOWDI_NO_LIGHT: '1', QOWDI_HOME: home, OPENROUTER_API_KEY: 'sk-or-test', OPENROUTER_BASE_URL: `http://127.0.0.1:${model.address().port}` } });
  child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  await wait(() => fetch(`${B}/api/hello`).then((r) => r.ok, () => false), 'the server');
  await web('POST', 'setup', { email: 'sam@example.com', password: 'a long password' }); ({ key } = await web('POST', 'keys', { name: 'Test' }));
});
after(async () => { child.kill(); await new Promise((r) => child.once('exit', r)); model.close(); rmSync(home, { recursive: true, force: true }); });

test('errors look like the ones of OpenAI', async () => {
  assert.equal((await raw('GET', 'models', null, 'sk-wrong')).status, 401);
  const e = (await v1('POST', 'chat/completions', {}, 400)).error; assert.deepEqual([e.type, e.param, e.code], ['invalid_request_error', 'messages', 'missing_required_parameter']);
  assert.equal((await v1('GET', 'models/nope', null, 404)).error.code, 'model_not_found');
  for (const p of ['fine_tuning/jobs', 'videos', 'containers', 'realtime/sessions']) assert.equal((await v1('POST', p, {}, 404)).error.code, 'not_available', p);
  assert.equal((await v1('GET', 'whatever', null, 404)).error.code, 'unknown_url'); assert.equal((await v1('DELETE', 'embeddings', null, 405)).error.code, 'method_not_allowed');
  assert.match((await raw('GET', 'models')).headers.get('x-request-id'), /^req_/);
});

test('chat: several answers, a stream, tools and stored answers', async () => {
  const two = await v1('POST', 'chat/completions', { model: 'x', n: 2, messages: ask('hi') }); assert.equal(two.choices.length, 2); assert.equal(two.usage.total_tokens, 30);
  const list = await events('chat/completions', { model: 'x', stream_options: { include_usage: true }, messages: ask('hi') }); assert.equal(list.map((e) => e.choices[0]?.delta.content || '').join(''), 'You said: hi'); assert.equal(list.at(-1).usage.total_tokens, 15);
  const tools = [{ type: 'function', function: { name: 'weather', parameters: { type: 'object', properties: {} } } }];
  const t = (await v1('POST', 'chat/completions', { model: 'x', tools, messages: ask('TOOL weather {"city":"Delft"}') })).choices[0]; assert.equal(t.finish_reason, 'tool_calls'); assert.equal(t.message.tool_calls[0].function.arguments, '{"city":"Delft"}');
  const kept = await v1('POST', 'chat/completions', { model: 'x', store: true, metadata: { a: 'b' }, messages: ask('keep') });
  assert.equal((await v1('GET', `chat/completions/${kept.id}`)).choices[0].message.content, 'You said: keep'); assert.equal((await v1('GET', `chat/completions/${kept.id}/messages`)).data[0].content, 'keep');
  assert.equal((await v1('GET', 'chat/completions?metadata[a]=b')).data.length, 1); await v1('DELETE', `chat/completions/${kept.id}`); await v1('GET', `chat/completions/${kept.id}`, null, 404);
  await v1('POST', 'chat/completions', { model: 'x', messages: ask([{ type: 'image_url', image_url: { url: `${B}/icon.png` } }]) }, 400); // not a way into the home network
  assert.equal((await v1('POST', 'chat/completions', { model: 'x', messages: ask('BREAK') }, 502)).error.type, 'server_error');
});

test('responses: remembers, streams, calls tools, runs in the background', async () => {
  const a = await v1('POST', 'responses', { model: 'x', input: 'first' }); assert.equal(said(a), 'You said: first');
  const b = await v1('POST', 'responses', { model: 'x', input: 'second', previous_response_id: a.id }); assert.deepEqual(requests.at(-1).messages.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.equal((await v1('GET', `responses/${b.id}/input_items`)).data.length, 3); await v1('DELETE', `responses/${a.id}`); await v1('GET', `responses/${a.id}`, null, 404);
  const list = await events('responses', { model: 'x', input: 'hey' }); assert.equal(list[0].type, 'response.created'); assert.equal(list.at(-1).type, 'response.completed'); assert.deepEqual(list.map((e) => e.sequence_number), list.map((_, i) => i));
  const tools = [{ type: 'function', name: 'weather', parameters: { type: 'object', properties: {} } }];
  const t = await v1('POST', 'responses', { model: 'x', tools, input: 'TOOL weather {}' }); const call = t.output.find((x) => x.type === 'function_call'); assert.equal(call.name, 'weather');
  assert.match(said(await v1('POST', 'responses', { model: 'x', tools, previous_response_id: t.id, input: [{ type: 'function_call_output', call_id: call.call_id, output: 'rain' }] })), /rain/);
  const later = await v1('POST', 'responses', { model: 'x', background: true, input: 'later' }); assert.equal(later.status, 'queued'); await wait(async () => (await v1('GET', `responses/${later.id}`)).status === 'completed', 'the background answer');
  const slow = await v1('POST', 'responses', { model: 'x', background: true, input: 'SLOW' }); assert.equal((await v1('POST', `responses/${slow.id}/cancel`)).status, 'cancelled');
  const talk = await v1('POST', 'conversations', {}); await v1('POST', 'responses', { model: 'x', conversation: talk.id, input: 'one' }); await v1('POST', 'responses', { model: 'x', conversation: talk.id, input: 'two' }); assert.equal((await v1('GET', `conversations/${talk.id}/items`)).data.length, 4);
  await v1('POST', 'responses', { model: 'x', input: 'x', tools: [{ type: 'code_interpreter', container: { type: 'auto' } }] }, 400);
});

test('files, uploads, search and batches', async () => {
  const f = await upload('garden.md', 'Tomatoes need water every second day.'); assert.equal(await (await raw('GET', `files/${f.id}/content`)).text(), 'Tomatoes need water every second day.');
  const g = await upload('car.md', 'Winter tyres, pressure two bar.'); const s = await v1('POST', 'vector_stores', { name: 'home', file_ids: [f.id, g.id] });
  await wait(async () => (await v1('GET', `vector_stores/${s.id}`)).file_counts.completed === 2, 'the search index');
  assert.equal((await v1('POST', `vector_stores/${s.id}/search`, { query: 'winter tyres pressure' })).data[0].filename, 'car.md');
  const r = await v1('POST', 'responses', { model: 'x', tools: [{ type: 'file_search', vector_store_ids: [s.id] }], input: 'TOOL file_search {"query":"tomatoes water"}' }); assert.equal(r.output[0].type, 'file_search_call'); assert.match(said(r), /Tomatoes/);
  await v1('DELETE', `files/${f.id}`); assert.equal((await v1('GET', `vector_stores/${s.id}/files`)).data.length, 1);
  const u = await v1('POST', 'uploads', { bytes: 6, filename: 'a.txt', mime_type: 'text/plain', purpose: 'assistants' }); const parts = []; for (const p of ['abc', 'def']) parts.push((await v1('POST', `uploads/${u.id}/parts`, form({ data: new File([p], 'p') }))).id);
  const d = await v1('POST', `uploads/${u.id}/complete`, { part_ids: parts }); assert.equal(await (await raw('GET', `files/${d.file.id}/content`)).text(), 'abcdef');
  const line = (id, body) => JSON.stringify({ custom_id: id, method: 'POST', url: '/v1/chat/completions', body }); const input = await upload('b.jsonl', [line('good', { model: 'x', messages: ask('hi') }), line('wrong', {})].join('\n'), 'batch');
  const b = await v1('POST', 'batches', { input_file_id: input.id, endpoint: '/v1/chat/completions', completion_window: '24h' }); const done = await wait(async () => { const x = await v1('GET', `batches/${b.id}`); return x.status === 'completed' && x; }, 'the batch');
  assert.deepEqual(done.request_counts, { total: 2, completed: 1, failed: 1 }); assert.equal(JSON.parse(await (await raw('GET', `files/${done.output_file_id}/content`)).text()).custom_id, 'good');
});

test('embeddings, pictures and sound', async () => {
  const e = await v1('POST', 'embeddings', { model: 'x', input: ['one', 'two'], dimensions: 32, encoding_format: 'float' }); assert.equal(e.data.length, 2); assert.equal(e.data[0].embedding.length, 32);
  const packed = await v1('POST', 'embeddings', { model: 'x', input: 'one', encoding_format: 'base64' }); assert.equal(Buffer.from(packed.data[0].embedding, 'base64').length, 64 * 4);
  assert.ok((await v1('POST', 'images/generations', { prompt: 'a cup', size: '512x512' })).data[0].b64_json); await v1('POST', 'images/generations', {}, 400);
  const dot = new File([Buffer.from((await v1('POST', 'images/generations', { prompt: 'a cup' })).data[0].b64_json, 'base64')], 'a.png', { type: 'image/png' }); assert.ok((await v1('POST', 'images/edits', form({ prompt: 'bluer', image: dot }))).data[0].b64_json);
  const heard = await v1('POST', 'audio/transcriptions', form({ model: 'whisper-1', file: new File(['ID3x'], 'a.mp3', { type: 'audio/mpeg' }) })); assert.equal(heard.text, 'hello there');
  const loud = await raw('POST', 'audio/speech', { model: 'tts-1', voice: 'alloy', input: 'hi' }); assert.equal(loud.headers.get('content-type'), 'audio/mpeg');
});

test('limits, the log and the playground', async () => {
  const k = await web('POST', 'keys', { name: 'Small' }); await web('PUT', `platform/limits/${k.id}`, { minute: 2, day: 0 }); assert.deepEqual((await web('GET', 'platform/limits'))[k.id], { minute: 2, day: 0 });
  for (const want of [200, 200, 429]) await v1('POST', 'chat/completions', { model: 'x', messages: ask('hi') }, want, k.key);
  const [last] = await web('GET', 'platform/logs?errors=1'); assert.equal(last.status, 429); assert.equal(last.key_name, 'Small');
  await web('POST', 'platform/v1/chat/completions', { model: 'x', messages: ask('hi') });
  const r = await fetch(`${B}/api/platform/v1/files`); assert.equal(r.status, 401);
});
