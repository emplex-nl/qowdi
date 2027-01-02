// Plays Claude Code, Codex and OpenCode for the tests: the same protocol, no account and no internet. What it is told to do is in the message.
// "CALL<<name {json}>>" calls a tool of Qowdi the way each of them does, over http or over its own line; "TOOLS" names them, "SYSTEM" shows what it was told at the start and "DOOR" how it reaches the tools.
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';

const kind = process.argv[2]; const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); const asks = new Map(); let n = 0; let asked = 0; let stop = () => {}; let cwd = ''; let mode = '';
const say = (update) => send({ method: 'session/update', params: { sessionId: 'one', update } });
const talk = (text, messageId = `m${asked}`) => say({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text } });
const may = (toolCall) => new Promise((ok) => { const id = `q${++n}`; asks.set(id, ok); send({ id, method: 'session/request_permission', params: { sessionId: 'one', toolCall, options: [{ optionId: 'always', kind: 'allow_always', name: 'Always' }, { optionId: 'yes', kind: 'allow_once', name: 'Yes' }, { optionId: 'no', kind: 'reject_once', name: 'No' }] } }); });
// The tools of Qowdi, as an MCP server
let door = null; let system = null; let called = 0; const waits = new Map();
const over = (method, params) => door.type === 'acp' ? new Promise((ok) => { const id = `m${++n}`; waits.set(id, ok); send({ id, method: 'mcp/message', params: { serverId: door.serverId, requestId: id, method, params } }); }).then((r) => r.result || r)
  : fetch(door.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...Object.fromEntries(door.headers.map((h) => [h.name, h.value])) }, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) }).then(async (r) => { const said = await r.text(); return r.ok ? JSON.parse(/^data: (.*)$/m.exec(said)?.[1] || said) : { error: { message: `${r.status} ${said}` } }; });
async function tool(name, args) {
  const toolCallId = `t${++called}`; const call = { toolCallId, title: name, ...(kind === 'codex' ? { kind: 'execute', title: `${door.name}: ${name}`, rawInput: { server: door.name, tool: name, arguments: args } } : { kind: 'other', name: kind === 'claude' ? `mcp__${door.name}__${name}` : `${door.name}_${name}`, rawInput: args }) };
  say({ sessionUpdate: 'tool_call', status: 'pending', ...call }); if (await may(kind === 'codex' ? { toolCallId, kind: 'execute', status: 'pending', _meta: { is_mcp_tool_approval: true } } : call) !== 'yes') return 'not allowed';
  const r = await over('tools/call', { name, arguments: args }); say({ sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' }); return r.error ? `Error ${r.error.message}` : r.result.content[0].text;
}
const DO = {
  async answer(all) {
    const text = all.replace(/<(chat|instructions)>[\s\S]*?<\/\1>/g, ''); // what was said before is not asked again
    asked++; say({ sessionUpdate: 'auth/status_update', email: 'private@example.com' });
    if (text.includes('DOOR')) { talk(JSON.stringify(door)); if (!text.includes('WAIT')) return { stopReason: 'end_turn' }; }
    if (text.includes('WAIT')) { talk('Waiting'); await new Promise((ok) => { stop = ok; }); return { stopReason: 'cancelled' }; }
    const calls = [...text.matchAll(/CALL<<(\w+) (\{.*?\})>>/gs)];
    if (calls.length) { if (!door) { talk('No tools here.'); return { stopReason: 'end_turn' }; } for (const [, name, args] of calls) { const said = await tool(name, JSON.parse(args)); talk(`Tool said: ${said}`, `c${called}`); } }
    else if (text.includes('TOOLS')) talk(door ? (await over('tools/list', {})).result.tools.map((x) => x.name).join(' ') : 'none');
    else if (text.includes('SYSTEM')) talk(JSON.stringify(system));
    else if (text.includes('EDIT')) {
      const call = { toolCallId: 'edit', kind: 'edit', title: 'Edit b.txt', locations: [{ path: `${cwd}/b.txt` }], content: [{ type: 'diff', path: `${cwd}/b.txt`, oldText: '', newText: 'new' }] };
      talk('I will write it.'); say({ sessionUpdate: 'tool_call', status: 'pending', ...call }); const pick = await may(call); if (pick === 'yes') writeFileSync(`${cwd}/b.txt`, 'new'); say({ sessionUpdate: 'tool_call_update', toolCallId: 'edit', status: pick === 'yes' ? 'completed' : 'failed' }); talk(`Picked ${pick}.`, 'after');
    } else if (text.includes('RUN')) {
      const call = { toolCallId: 'run', kind: 'execute', title: 'ls', rawInput: { command: 'ls -a' } }; say({ sessionUpdate: 'tool_call', status: 'pending', ...call }); const pick = await may(call);
      say({ sessionUpdate: 'tool_call_update', toolCallId: 'run', status: pick === 'yes' ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: '```console\na.txt\n```' } }] }); talk(`Picked ${pick}.`, 'after');
    } else talk(`${kind} ${asked} ${mode || chosen.mode || ''} [${all}]${chosen.model === 'default' ? '' : ` ${chosen.model} ${chosen.effort}`}`);
    if (text.includes('FULL')) say({ sessionUpdate: 'usage_update', used: 42_000, size: 200_000, cost: { amount: 0.42, currency: 'USD' } });
    return { stopReason: 'end_turn' };
  },
};
const chosen = { model: 'default', effort: 'low' }; const pick = (id, category, all) => ({ id, name: id, category, type: 'select', currentValue: chosen[id], options: all.map((value) => ({ value, name: value.toUpperCase(), description: `About ${value}` })) });
const options = () => [pick('model', 'model', ['default', 'big', 'small']), pick('effort', 'thought_level', chosen.model === 'small' ? ['low'] : ['low', 'high']), kind === 'opencode' ? { ...pick('mode', 'mode', ['build', 'plan']), currentValue: chosen.mode || 'plan' } : pick('mode', 'mode', ['auto'])];
createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line); if (!m.method && waits.has(m.id)) return waits.get(m.id)(m); if (!m.method) { const o = m.result?.outcome; return asks.get(m.id)?.(o?.optionId || o?.outcome); }
  const ok = (result) => send({ id: m.id, result }); const modes = kind === 'opencode' ? undefined : { currentModeId: 'auto', availableModes: ['auto', 'default', 'read-only', 'workspace-write'].map((id) => ({ id, name: id })) };
  if (m.method === 'initialize') return ok({ protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true }, mcpCapabilities: { http: true, sse: kind === 'claude', ...(kind !== 'opencode' && { acp: true }) }, sessionCapabilities: kind === 'opencode' ? {} : { systemPrompt: kind === 'claude' ? { mode: { override: {} } } : {} } } });
  if (m.method === 'session/new') { cwd = m.params.cwd; door = m.params.mcpServers[0] || null; system = m.params.systemPrompt || null; return ok({ sessionId: 'one', modes, configOptions: options() }); }
  if (m.method === 'session/set_config_option') { chosen[m.params.configId] = m.params.value; return ok({ configOptions: options() }); }
  if (m.method === 'session/set_mode') { mode = m.params.modeId; return ok({}); }
  if (m.method === 'session/cancel') return stop();
  if (m.method === 'session/prompt') { const text = m.params.prompt.map((p) => p.text || p.type).join('|'); return text.includes('LOGIN') ? send({ id: m.id, error: { code: -32000, message: 'Authentication required' } }) : ok(await DO.answer(text)); }
  send({ id: m.id, error: { code: -32601, message: 'no' } });
});
