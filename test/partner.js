// Plays Claude Code, Codex and OpenCode for the tests: the same protocol, no account and no internet. What it is told to do is in the message.
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';

const kind = process.argv[2]; const send = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`); const asks = new Map(); let n = 0; let asked = 0; let stop = () => {}; let cwd = ''; let mode = '';
const say = (update) => send({ method: 'session/update', params: { sessionId: 'one', update } });
const talk = (text, messageId = `m${asked}`) => say({ sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text } });
const may = (toolCall) => new Promise((ok) => { const id = `q${++n}`; asks.set(id, ok); send({ id, method: 'session/request_permission', params: { sessionId: 'one', toolCall, options: [{ optionId: 'always', kind: 'allow_always', name: 'Always' }, { optionId: 'yes', kind: 'allow_once', name: 'Yes' }, { optionId: 'no', kind: 'reject_once', name: 'No' }] } }); });
const DO = {
  async answer(text) {
    asked++; say({ sessionUpdate: 'auth/status_update', email: 'private@example.com' });
    if (text.includes('WAIT')) { talk('Waiting'); await new Promise((ok) => { stop = ok; }); return { stopReason: 'cancelled' }; }
    if (text.includes('EDIT')) {
      const call = { toolCallId: 'edit', kind: 'edit', title: 'Edit b.txt', locations: [{ path: `${cwd}/b.txt` }], content: [{ type: 'diff', path: `${cwd}/b.txt`, oldText: '', newText: 'new' }] };
      talk('I will write it.'); say({ sessionUpdate: 'tool_call', status: 'pending', ...call }); const pick = await may(call); if (pick === 'yes') writeFileSync(`${cwd}/b.txt`, 'new'); say({ sessionUpdate: 'tool_call_update', toolCallId: 'edit', status: pick === 'yes' ? 'completed' : 'failed' }); talk(`Picked ${pick}.`, 'after');
    } else if (text.includes('RUN')) {
      const call = { toolCallId: 'run', kind: 'execute', title: 'ls', rawInput: { command: 'ls -a' } }; say({ sessionUpdate: 'tool_call', status: 'pending', ...call }); const pick = await may(call);
      say({ sessionUpdate: 'tool_call_update', toolCallId: 'run', status: pick === 'yes' ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: '```console\na.txt\n```' } }] }); talk(`Picked ${pick}.`, 'after');
    } else talk(`${kind} ${asked} ${mode || chosen.mode || ''} [${text}]${chosen.model === 'default' ? '' : ` ${chosen.model} ${chosen.effort}`}`);
    if (text.includes('FULL')) say({ sessionUpdate: 'usage_update', used: 42_000, size: 200_000, cost: { amount: 0.42, currency: 'USD' } });
    return { stopReason: 'end_turn' };
  },
};
const chosen = { model: 'default', effort: 'low' }; const pick = (id, category, all) => ({ id, name: id, category, type: 'select', currentValue: chosen[id], options: all.map((value) => ({ value, name: value.toUpperCase(), description: `About ${value}` })) });
const options = () => [pick('model', 'model', ['default', 'big', 'small']), pick('effort', 'thought_level', chosen.model === 'small' ? ['low'] : ['low', 'high']), kind === 'opencode' ? { ...pick('mode', 'mode', ['build', 'plan']), currentValue: chosen.mode || 'plan' } : pick('mode', 'mode', ['auto'])];
createInterface({ input: process.stdin }).on('line', async (line) => {
  const m = JSON.parse(line); if (!m.method) { const o = m.result?.outcome; return asks.get(m.id)?.(o?.optionId || o?.outcome); }
  const ok = (result) => send({ id: m.id, result }); const modes = kind === 'opencode' ? undefined : { currentModeId: 'auto', availableModes: ['auto', 'default', 'read-only', 'workspace-write'].map((id) => ({ id, name: id })) };
  if (m.method === 'initialize') return ok({ protocolVersion: 1, agentCapabilities: { promptCapabilities: { image: true }, sessionCapabilities: {} } });
  if (m.method === 'session/new') { cwd = m.params.cwd; return ok({ sessionId: 'one', modes, configOptions: options() }); }
  if (m.method === 'session/set_config_option') { chosen[m.params.configId] = m.params.value; return ok({ configOptions: options() }); }
  if (m.method === 'session/set_mode') { mode = m.params.modeId; return ok({}); }
  if (m.method === 'session/cancel') return stop();
  if (m.method === 'session/prompt') { const text = m.params.prompt.map((p) => p.text || p.type).join('|'); return text.includes('LOGIN') ? send({ id: m.id, error: { code: -32000, message: 'Authentication required' } }) : ok(await DO.answer(text)); }
  send({ id: m.id, error: { code: -32601, message: 'no' } });
});
