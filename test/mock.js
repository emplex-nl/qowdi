// A pretend model service. "TOOL name {json}" in a message makes it call that tool; "CALL<<name {json}>>" does that from inside a longer message; "REPLY<<text>>" makes it answer that text; anything else is echoed.
import { createServer } from 'node:http';
export const requests = [];
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export function mock() {
  const server = createServer(async (req, res) => {
    const parts = []; for await (const p of req) parts.push(p); const raw = Buffer.concat(parts);
    const json = (d, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (req.url.startsWith('/models')) return json({ data: [{ id: 'mistralai/voxtral-mini-tts-3-1', supported_voices: ['en_paul_neutral', 'gb_jane_neutral', 'en_paul_happy'] }] });
    if (req.url === '/images') return json({ data: [{ b64_json: PNG }], usage: { cost: 0.01 } });
    if (req.url === '/audio/speech') { res.writeHead(200, { 'Content-Type': 'audio/mpeg' }); return res.end(Buffer.from('ID3x')); }
    if (req.url === '/audio/transcriptions') return json({ text: ' hello there ' });
    const body = JSON.parse(raw);
    // Meaning, pretended: one number per common word, so texts that share words are close.
    if (req.url === '/embeddings') return json({ data: body.input.map((t, index) => { const v = Array(64).fill(0.01); for (const w of String(t).toLowerCase().match(/[a-z]{4,}/g) || []) v[[...w].reduce((n, x) => (n * 31 + x.charCodeAt(0)) % 64, 7)] += 1; return { index, embedding: v }; }), usage: { prompt_tokens: 3 * body.input.length } });
    requests.push(body);
    if (JSON.stringify(body.messages).includes('BREAK')) return json({ error: { message: 'The pretend model broke.' } }, 500);
    const last = body.messages.at(-1); const said = typeof last.content === 'string' ? last.content : last.content.find((p) => p.type === 'text').text;
    const usage = { prompt_tokens: 10, completion_tokens: 5, cost: 0.001 };
    const tool = last.role === 'user' && body.tools && (/^TOOL (\w+) (\{.*\})$/ms.exec(said) || /CALL<<(\w+) (\{.*?\})>>/s.exec(said));
    const text = last.role === 'tool' ? `Tool said: ${said}` : body.response_format?.type === 'json_schema' && /^JSON /.test(said) ? said.slice(5) : /REPLY<<([\s\S]*?)>>/.test(said) ? /REPLY<<([\s\S]*?)>>/.exec(said)[1] : said.includes('SLOW') ? 'slow '.repeat(200) : `You said: ${said.slice(0, 200)}`;
    if (!body.stream) return json({ model: body.model, choices: [{ message: { role: 'assistant', content: text } }], usage });
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); const send = (d) => res.write(`data: ${JSON.stringify(d)}\n\n`);
    if (tool) send({ model: body.model, choices: [{ delta: { tool_calls: [{ index: 0, id: `c${requests.length}`, function: { name: tool[1], arguments: tool[2] } }] } }] });
    else for (const w of text.match(/\S+\s*/g) || ['']) { if (res.destroyed) return; send({ model: body.model, choices: [{ delta: { content: w } }] }); if (said.includes('SLOW')) await new Promise((r) => setTimeout(r, 20)); }
    send({ model: body.model, choices: [{ delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] }); send({ model: body.model, choices: [], usage }); res.end('data: [DONE]\n\n');
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}
