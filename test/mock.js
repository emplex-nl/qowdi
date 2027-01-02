// A pretend model service. "TOOL name {json}" in a message makes it call that tool; "CALL<<name {json}>>" does that from inside a longer message; "REPLY<<text>>" makes it answer that text; "PLAY<<[[name,{json}],...]>>" makes it call those tools one after another, where "@words (group)" stands for what that pattern finds in the last results; anything else is echoed.
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
export const requests = [];
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export function mock() {
  const server = createServer(async (req, res) => {
    const parts = []; for await (const p of req) parts.push(p); const raw = Buffer.concat(parts);
    const json = (d, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (req.url === '/alpha/realtime/models') return json({ data: ['openai/gpt-realtime-2.1-mini', 'x-ai/grok-voice', 'maker/no-tools'].map((id) => ({ id })) });
    if (/^\/models\/.+\/endpoints$/.test(req.url)) return json({ data: req.url.includes('grok') ? { name: 'xAI: Grok Voice', endpoints: [{ tag: 'xai', pricing: { prompt: '0.08' } }] } : { name: 'OpenAI: GPT Realtime 2.1 Mini', endpoints: [{ tag: 'openai', pricing: { prompt: '0.0000006', audio: '0.00001', audio_output: '0.00002' } }] } });
    if (req.url.startsWith('/models')) return json({ data: [{ id: 'mistralai/voxtral-mini-tts-3-1', supported_voices: ['en_paul_neutral', 'gb_jane_neutral', 'en_paul_happy'] }] });
    if (req.url === '/images/models') return json({ data: [{ id: 'maker/pictures', name: 'Maker: Pictures', supported_parameters: { aspect_ratio: { type: 'enum', values: ['1:1', '4:3', '3:4'] }, output_format: { type: 'enum', values: ['png'] }, input_references: { type: 'range', min: 0, max: 4 } } }] });
    if (req.url === '/images') return json({ data: [{ b64_json: PNG }], usage: { cost: 0.01 } });
    if (req.url === '/audio/speech') { res.writeHead(200, { 'Content-Type': 'audio/mpeg' }); return res.end(Buffer.from('ID3x')); }
    if (req.url === '/audio/transcriptions') return json({ text: ' hello there ' });
    const body = JSON.parse(raw);
    // Meaning, pretended: one number per common word, so texts that share words are close.
    if (req.url === '/embeddings') return json({ data: body.input.map((t, index) => { const v = Array(64).fill(0.01); for (const w of String(t).toLowerCase().match(/[a-z]{4,}/g) || []) v[[...w].reduce((n, x) => (n * 31 + x.charCodeAt(0)) % 64, 7)] += 1; return { index, embedding: v }; }), usage: { prompt_tokens: 3 * body.input.length } });
    requests.push(body);
    if (JSON.stringify(body.messages).includes('BREAK')) return json({ error: { message: 'The pretend model broke.' } }, 500);
    const last = body.messages.at(-1); const said = typeof last.content === 'string' ? last.content : last.content.find((p) => p.type === 'text').text;
    const usage = { prompt_tokens: said.includes('COUNTED') ? Math.round(JSON.stringify(body).length / 4) : 10, completion_tokens: 5, cost: 0.001 }; // COUNTED: counts like a real model
    const asked = body.messages.findLastIndex((m) => m.role === 'user'); const play = body.stream && /PLAY<<(.*)>>/s.exec([body.messages[asked]?.content].flat().map((p) => p?.text ?? p).join('\n')); const results = body.messages.slice(asked + 1).filter((m) => m.role === 'tool').map((m) => m.content); const next = play && JSON.parse(play[1])[results.length];
    const fill = (v) => Array.isArray(v) ? v.map(fill) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : typeof v === 'string' && v[0] === '@' ? ((x) => /^\d{1,3}$/.test(x) ? Number(x) : x)(results.toReversed().map((t) => new RegExp(v.slice(1)).exec(t)?.[1]).find(Boolean) || '') : v;
    const tool = next ? [0, next[0], JSON.stringify(fill(next[1]))] : last.role === 'user' && body.tools && (/^TOOL (\w+) (\{.*\})$/ms.exec(said) || /CALL<<(\w+) (\{.*?\})>>/s.exec(said));
    const text = last.role === 'tool' ? `Tool said: ${said}` : body.response_format?.type === 'json_schema' && /^JSON /.test(said) ? said.slice(5) : /REPLY<<([\s\S]*?)>>/.test(said) ? /REPLY<<([\s\S]*?)>>/.exec(said)[1] : said.includes('SLOW') ? 'slow '.repeat(200) : `You said: ${said.slice(0, 200)}`;
    if (!body.stream) return json({ model: body.model, choices: [{ message: { role: 'assistant', content: text } }], usage });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); const send = (d) => res.write(`data: ${JSON.stringify(d)}\n\n`);
    if (tool) send({ model: body.model, choices: [{ delta: { tool_calls: [{ index: 0, id: `c${requests.length}`, function: { name: tool[1], arguments: tool[2] } }] } }] });
    else for (const w of text.match(/\S+\s*/g) || ['']) { if (res.destroyed) return; send({ model: body.model, choices: [{ delta: { content: w } }] }); if (said.includes('SLOW')) await new Promise((r) => setTimeout(r, 20)); }
    send({ model: body.model, choices: [{ delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] }); send({ model: body.model, choices: [], usage }); res.end('data: [DONE]\n\n');
  });
  lines(server); return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

// A pretend live model. A test sends words instead of sound: a piece of "sound" that starts with SAY is what the caller said. "TOOL name {json}" asks for that tool,
// "LONG" gives an answer that is still going when you interrupt it, "DROP" breaks the line, "HUH" is a noise without words.
export const live = { refuse: 0, sessions: [], frames: [], keys: [] };
function lines(server) {
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url.startsWith('/alpha/realtime?')) return socket.destroy(); if (live.refuse) return socket.end(`HTTP/1.1 ${live.refuse} No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
    live.keys.push(req.headers.authorization); wss.handleUpgrade(req, socket, head, (ws) => {
      let n = 0; let active = null; let said = ''; let cost = 0; const send = (type, o = {}) => ws.send(JSON.stringify({ type, ...o })); const sound = Buffer.alloc(4800, 1).toString('base64');
      const done = (r, status, output = []) => { active = null; send('response.done', { response: { id: r, status, output, usage: { input_tokens: 10, output_tokens: 5 } } }); send('openrouter.session.cost', { cost_dollars: cost += 0.01, duration_ms: 1000 }); };
      const answer = (text, tool) => {
        const r = `r${++n}`; const item = `i${n}`; active = r; send('response.created', { response: { id: r } }); if (tool) { const c = { type: 'function_call', call_id: `t${n}`, name: tool[1], arguments: tool[2] }; send('response.function_call_arguments.done', { response_id: r, item_id: item, ...c, type: 'response.function_call_arguments.done' }); return done(r, 'completed', [c]); }
        const words = text.match(/\S+\s*/g); for (const w of words) { send('response.output_audio_transcript.delta', { response_id: r, item_id: item, delta: w }); send('response.output_audio.delta', { response_id: r, item_id: item, delta: sound }); } if (text === 'You said: BYE') return done(r, 'completed', [{ type: 'function_call', call_id: `t${n}`, name: 'hang_up', arguments: '{}' }]); if (!text.startsWith('One two')) done(r, 'completed');
      };
      ws.on('message', (d) => {
        const e = JSON.parse(d); if (e.type !== 'input_audio_buffer.append') live.frames.push(e);
        if (e.type === 'session.update') { live.sessions.push(e.session); return send('session.updated'); }
        if (e.type === 'conversation.item.create') { const i = e.item; said = i.type === 'function_call_output' ? `Tool said: ${i.output}` : `You typed: ${i.content[0].text}`; return; }
        if (e.type === 'response.cancel') { if (active) done(active, 'cancelled'); return; }
        if (e.type === 'response.create') { if (active) return send('error', { error: { code: 'conversation_already_has_active_response' } }); return answer(said || 'Hi, good to hear you.'); }
        if (e.type !== 'input_audio_buffer.append') return; const t = Buffer.from(e.audio, 'base64').toString().trim(); if (!t.startsWith('SAY ')) return; const words = t.slice(4).trim(); const item = `u${++n}`;
        if (words === 'DROP') return ws.terminate(); send('input_audio_buffer.speech_started', { item_id: item }); if (active) done(active, 'cancelled'); send('input_audio_buffer.speech_stopped', { item_id: item }); send('input_audio_buffer.committed', { item_id: item });
        const tool = /^TOOL (\w+) (\{.*\})$/s.exec(words); if (words === 'HUH') return send('conversation.item.input_audio_transcription.completed', { item_id: item, transcript: '' });
        answer(words === 'LONG' ? 'One two three four five six seven eight nine ten.' : `You said: ${words}`, tool); setTimeout(() => send('conversation.item.input_audio_transcription.completed', { item_id: item, transcript: words }), 40); // what you said comes after the answer began
      });
    });
  });
}
