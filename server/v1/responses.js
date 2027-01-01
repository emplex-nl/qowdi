// The Responses API on top of any chat model: memory between turns, built-in tools, background work and conversations.
import { now } from '../db.js';
import { callTool, listTools } from '../mcp.js';
import { image } from '../provider.js';
import { TOOLS } from '../tools.js';
import { choices, count, fileText, gather, heard, part, thinks, tidy } from './chat.js';
import { search } from './vectors.js';
import { bad, cannot, children, drop, every, find, meta, need, num, oid, oneOf, page, problem, put, save, secs, str, stream, who } from './common.js';

const MONTH = 30 * 86_400_000; const SEARCH = /^web_search(_preview)?(_\d{4}(_\d\d){2}|_\d{4}-\d\d-\d\d)?$/;
const PREFIX = { message: 'msg_', function_call: 'fc_', function_call_output: 'fco_', reasoning: 'rs_', web_search_call: 'ws_', file_search_call: 'fs_', image_generation_call: 'ig_', custom_tool_call: 'ctc_', custom_tool_call_output: 'ctco_', mcp_call: 'mcp_', mcp_list_tools: 'mcpl_', compaction: 'cmp_' };
const clean = ({ _result, _args, ...it }) => it;

// What people send in, in one shape.
function itemsOf(c, input, name = 'input') {
  if (input === undefined || input === null) return []; if (typeof input === 'string') input = [{ role: 'user', content: input }]; if (!Array.isArray(input)) bad(`'${name}' must be text or a list.`, name, 'invalid_type');
  return input.map((it, i) => {
    if (!it || typeof it !== 'object') bad(`'${name}[${i}]' is not an item.`, `${name}[${i}]`); const type = it.type || (it.role ? 'message' : '');
    if (type === 'item_reference') return lookup(c, it.id) || bad(`No item found with id '${it.id}'.`, `${name}[${i}]`, 'not_found', 404);
    if (!PREFIX[type]) cannot(`An item of type '${String(type).slice(0, 40)}' does not work here.`, `${name}[${i}].type`);
    const out = { ...clean(it), type, id: it.id || oid(PREFIX[type]) };
    if (type === 'message') { if (!['user', 'assistant', 'system', 'developer'].includes(it.role)) bad(`'${name}[${i}].role' is not known.`, `${name}[${i}].role`, 'invalid_value'); out.status ||= 'completed'; if (typeof it.content === 'string') out.content = [it.role === 'assistant' ? { type: 'output_text', text: it.content, annotations: [] } : { type: 'input_text', text: it.content }]; if (!Array.isArray(out.content)) bad(`'${name}[${i}].content' is missing.`, `${name}[${i}].content`); }
    return out;
  });
}
const lookup = (c, id) => { for (const r of children('response', c, '').slice(-200).reverse()) { const it = [...r.output, ...r._input].find((x) => x.id === id); if (it) return it; } for (const v of children('conversation', c, '')) { const it = find('item', c, id, v.id); if (it) return it; } };
const sum = (text) => Buffer.from(text).toString('base64');
async function bits(c, list) {
  return Promise.all(list.map(async (p) => {
    if (['input_text', 'output_text', 'text', 'refusal'].includes(p?.type)) return { type: 'text', text: p.text ?? p.refusal ?? '' };
    if (p?.type === 'input_image') return part(c, p.file_id ? { type: 'image_file_id', file_id: p.file_id } : { type: 'image_url', image_url: p.image_url });
    if (p?.type === 'input_file') return { type: 'text', text: await fileText(c, p) };
    if (p?.type === 'input_audio') return { type: 'text', text: await heard(c, p.input_audio) };
    return bad(`Content of type '${String(p?.type).slice(0, 40)}' does not work here.`, 'input', 'invalid_value');
  }));
}
const words = (list) => list.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
// Items become the chat messages the model knows.
async function messagesOf(c, items) {
  const out = []; const call = (id, name, args) => { const t = { id, type: 'function', function: { name, arguments: args } }; const last = out.at(-1); if (last?.role === 'assistant') (last.tool_calls ||= []).push(t); else out.push({ role: 'assistant', content: '', tool_calls: [t] }); };
  const answer = async (id, output) => { const list = typeof output === 'string' ? [{ type: 'text', text: output }] : await bits(c, output || []); out.push({ role: 'tool', tool_call_id: id, content: words(list) }); const pics = list.filter((p) => p.type !== 'text'); if (pics.length) out.push({ role: 'user', content: [{ type: 'text', text: 'Pictures from the tool:' }, ...pics] }); };
  for (const it of items) {
    if (it.type === 'message') { const list = await bits(c, it.content); const role = it.role === 'developer' ? 'system' : it.role; out.push({ role, content: role === 'user' && list.some((p) => p.type !== 'text') ? list : words(list) }); }
    else if (it.type === 'function_call') call(it.call_id, it.name, it.arguments || '{}');
    else if (it.type === 'custom_tool_call') call(it.call_id, it.name, JSON.stringify({ input: it.input }));
    else if (/_output$/.test(it.type)) await answer(it.call_id, it.output);
    else if (it.type === 'mcp_call') { call(it.id, it.name, it.arguments || '{}'); await answer(it.id, it.output || it.error?.message || String(it.error || '')); }
    else if (it._result) { call(it.id, it._args.name, it._args.text); await answer(it.id, it._result); }
    else if (it.type === 'compaction') out.push({ role: 'system', content: `The conversation so far, in short:\n${Buffer.from(it.encrypted_content || '', 'base64')}` });
  }
  return tidy(out);
}

const fn = (name, description, parameters) => ({ type: 'function', function: { name, description, parameters } });
const text = (description) => ({ type: 'string', description });
async function toolsOf(c, list, sources) {
  const out = new Map(); const add = (name, entry) => { if (out.has(name)) bad(`There are two tools named '${name}'.`, 'tools', 'invalid_value'); out.set(name, entry); };
  for (const t of list) {
    if (t.type === 'function') add(str(t.name, 'tools.name', 64), { spec: { type: 'function', function: { name: t.name, description: t.description || '', parameters: t.parameters || { type: 'object', properties: {} }, ...(t.strict && { strict: true }) } } });
    else if (t.type === 'custom') { if (t.format && t.format.type !== 'text') cannot('A custom tool takes plain text here, not a grammar.', 'tools'); add(str(t.name, 'tools.name', 64), { custom: true, spec: fn(t.name, t.description || '', { type: 'object', properties: { input: text('The input') }, required: ['input'] }) }); }
    else if (SEARCH.test(t.type)) {
      if (t.filters?.allowed_domains?.length) cannot("'allowed_domains' does not work with this search.", 'tools.filters');
      const call = (action, run) => ({ type: 'web_search_call', events: ['in_progress', 'searching', 'completed'], item: action, run });
      add('web_search', { spec: fn('web_search', 'Search the web for current facts.', { type: 'object', properties: { query: text('What to search for') }, required: ['query'] }), ...call((a) => ({ action: { type: 'search', query: a.query, queries: [a.query] } }), async (ctx, a, it) => { const found = await TOOLS.web_search.run({ signal: ctx.signal, user: ctx.user }, a); const urls = [...new Set(found.match(/https?:\/\/[^\s<>"')\]]+/g) || [])]; for (const u of urls) sources.web.add(u); if (sources.show.has('web_search_call.action.sources')) it.action.sources = urls.map((url) => ({ type: 'url', url })); return found; }) });
      add('web_open', { spec: fn('web_open', 'Read one web page.', { type: 'object', properties: { url: text('The address') }, required: ['url'] }), ...call((a) => ({ action: { type: 'open_page', url: a.url } }), async (ctx, a) => { const found = await TOOLS.web_read.run({ signal: ctx.signal, user: ctx.user }, a); sources.web.add(a.url); return found; }) });
    } else if (t.type === 'file_search') {
      if (!t.vector_store_ids?.length) bad("'file_search' needs 'vector_store_ids'.", 'tools.vector_store_ids', 'missing_required_parameter'); for (const id of t.vector_store_ids) need('store', c, id, 'vector store');
      add('file_search', { type: 'file_search_call', events: ['in_progress', 'searching', 'completed'], spec: fn('file_search', "Search the user's files.", { type: 'object', properties: { query: text('What to look for') }, required: ['query'] }), item: (a) => ({ queries: [a.query], results: null }), run: async (ctx, a, it) => {
        const hits = await search(ctx, t.vector_store_ids, a.query, { max: num(t.max_num_results, 'max_num_results', 1, 50, 8), filters: t.filters, threshold: num(t.ranking_options?.score_threshold, 'score_threshold', 0, 1, 0) }); for (const h of hits) sources.files.set(h.filename, h.file_id);
        if (sources.show.has('file_search_call.results')) it.results = hits; return hits.map((h) => `[${h.filename}]\n${h.text}`).join('\n\n') || 'Nothing was found.';
      } });
    } else if (t.type === 'image_generation') add('image_generation', { type: 'image_generation_call', events: ['in_progress', 'generating', 'completed'], spec: fn('image_generation', 'Make a picture. The user sees it at once.', { type: 'object', properties: { prompt: text('What the picture shows, in detail') }, required: ['prompt'] }), item: () => ({ result: null }), run: async (ctx, a, it) => { const [w, h] = /^\d+x\d+$/.test(t.size || '') ? t.size.split('x').map((n) => Math.max(256, Math.min(1536, Math.round(n / 16) * 16))) : [1024, 1024]; it.result = (await image({ prompt: a.prompt, width: w, height: h, signal: ctx.signal, meta: who(ctx) })).toString('base64'); it.revised_prompt = a.prompt; return 'The picture is made and the user can see it.'; } });
    else if (t.type === 'mcp') {
      const label = str(t.server_label, 'tools.server_label', 64); if (!t.server_url) cannot('An MCP server needs a server_url.', 'tools.server_url'); if (t.require_approval !== 'never') cannot("MCP tools run at once here, so set 'require_approval' to 'never'.", 'tools.require_approval');
      const auth = t.authorization || Object.entries(t.headers || {}).find(([k]) => k.toLowerCase() === 'authorization')?.[1] || ''; let found; try { found = await listTools(t.server_url, auth); } catch (e) { bad(`The MCP server '${label}' did not answer: ${e.message}`, 'tools', 'mcp_error', 424); }
      const ok = Array.isArray(t.allowed_tools) ? t.allowed_tools : t.allowed_tools?.tool_names; found = found.filter((x) => !ok || ok.includes(x.name)); sources.lists.push({ id: oid('mcpl_'), type: 'mcp_list_tools', server_label: label, tools: found.map((x) => ({ name: x.name, description: x.description, input_schema: x.schema, annotations: null })) });
      for (const x of found) add(x.name, { type: 'mcp_call', events: ['in_progress', 'completed'], spec: fn(x.name, x.description, x.schema), item: (a) => ({ server_label: label, name: x.name, arguments: JSON.stringify(a), output: null, error: null }), run: async (ctx, a, it) => it.output = await callTool({ url: t.server_url, auth: JSON.stringify({ token: auth }) }, x.name, a) });
    } else cannot(`The tool '${String(t.type).slice(0, 40)}' is not available on this computer.`, 'tools');
  }
  return out;
}
function choiceOf(choice, tools) {
  if (choice === undefined || choice === null) return 'auto'; if (typeof choice === 'string') return oneOf(choice, 'tool_choice', ['none', 'auto', 'required']);
  if (choice.type === 'allowed_tools') { const ok = new Set((choice.tools || []).flatMap((t) => SEARCH.test(t.type) ? ['web_search', 'web_open'] : [t.name || t.type])); for (const k of [...tools.keys()]) if (!ok.has(k)) tools.delete(k); return choice.mode || 'auto'; }
  const name = choice.name || (SEARCH.test(choice.type) ? 'web_search' : choice.type); if (!tools.has(name)) bad(`'tool_choice' names a tool that is not in 'tools'.`, 'tool_choice', 'invalid_value'); return { type: 'function', function: { name } };
}
// Only sources the text really names become citations.
function cite(textOut, sources) {
  const out = []; const seen = new Set();
  for (const m of textOut.matchAll(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/g)) if ([...sources.web].some((u) => u.replace(/\/$/, '') === m[2].replace(/\/$/, ''))) out.push({ type: 'url_citation', url: m[2], title: m[1], start_index: m.index, end_index: m.index + m[0].length });
  for (const [filename, file_id] of sources.files) for (let i = textOut.indexOf(`[${filename}]`); i >= 0 && !seen.has(`${i}`); i = textOut.indexOf(`[${filename}]`, i + 1)) { seen.add(`${i}`); out.push({ type: 'file_citation', file_id, filename, index: i }); }
  return out;
}

const live = new Map(); // background work and the events it has sent
async function work(ctx, r, job, emit) {
  const { body, tools, sources, truncate } = job; let messages = job.messages; const usage = { in: 0, cached: 0, out: 0, thought: 0 }; let left = r.max_tool_calls ?? 12; let choice = job.choice;
  const at = (it) => r.output.indexOf(it); const open = (it) => { r.output.push(it); emit('response.output_item.added', { output_index: at(it), item: clean(it) }); return it; }; const close = (it, status = 'completed') => { if ('status' in it) it.status = status; emit('response.output_item.done', { output_index: at(it), item: clean(it) }); };
  r.status = 'in_progress'; emit('response.created', { response: r }); emit('response.in_progress', { response: r });
  for (const it of sources.lists) { open(it); close(it); }
  for (;;) {
    let thought; let said; const calls = []; const where = (it, more) => ({ item_id: it.id, output_index: at(it), content_index: 0, ...more });
    const thoughtDone = () => { if (!thought || thought.status === 'completed') return; emit('response.reasoning_text.done', where(thought, { text: thought.content[0].text })); emit('response.content_part.done', where(thought, { part: thought.content[0] })); close(thought); };
    const onPiece = (p) => {
      const d = p.delta || {}; const t = d.reasoning_content || d.reasoning;
      if (t) { if (!thought) { thought = open({ id: oid('rs_'), type: 'reasoning', summary: [], content: [], status: 'in_progress' }); thought.content.push({ type: 'reasoning_text', text: '' }); emit('response.content_part.added', where(thought, { part: thought.content[0] })); } thought.content[0].text += t; emit('response.reasoning_text.delta', where(thought, { delta: t })); }
      if (d.content) {
        thoughtDone(); if (!said) { said = open({ id: oid('msg_'), type: 'message', status: 'in_progress', role: 'assistant', content: [] }); said.content.push({ type: 'output_text', annotations: [], logprobs: [], text: '' }); emit('response.content_part.added', where(said, { part: said.content[0] })); }
        const lp = (p.logprobs?.content || []).map(({ token, logprob, bytes, top_logprobs }) => ({ token, logprob, bytes, top_logprobs: (top_logprobs || []).map((x) => ({ token: x.token, logprob: x.logprob, bytes: x.bytes })) })); said.content[0].logprobs.push(...lp); said.content[0].text += d.content; emit('response.output_text.delta', where(said, { delta: d.content, logprobs: lp }));
      }
      for (const x of d.tool_calls || []) {
        thoughtDone(); const i = x.index ?? calls.length; const s = calls[i] ||= { id: x.id || oid('call_'), name: '', args: '', item: null }; if (x.function?.name) s.name += x.function.name; const more = x.function?.arguments || ''; s.args += more; const tool = tools.get(s.name);
        if (tool && !tool.type && !tool.custom) { if (!s.item) { s.item = open({ id: oid('fc_'), type: 'function_call', status: 'in_progress', arguments: '', call_id: s.id, name: s.name }); } if (more) { s.item.arguments += more; emit('response.function_call_arguments.delta', { item_id: s.item.id, output_index: at(s.item), delta: more }); } }
      }
    };
    const ask = { ...body, messages }; const specs = [...tools.values()].map((t) => t.spec); if (specs.length) { ask.tools = specs; ask.tool_choice = left <= 0 ? 'none' : choice; }
    let m; try { m = await gather(ctx, ask, onPiece); } catch (e) {
      const rest = messages.filter((x) => x.role !== 'system'); if (!truncate || problem(e).error.code !== 'context_length_exceeded' || rest.length < 2) throw e;
      let keep = rest.slice(Math.ceil(rest.length / 2)); while (keep.length > 1 && keep[0].role !== 'user') keep = keep.slice(1); messages = [...messages.filter((x) => x.role === 'system'), ...keep]; continue;
    }
    r.model = m.model || r.model; usage.in += m.usage.prompt_tokens || 0; usage.cached += m.usage.prompt_tokens_details?.cached_tokens || 0; usage.out += m.usage.completion_tokens || 0; usage.thought += m.usage.completion_tokens_details?.reasoning_tokens || 0;
    r.usage = { input_tokens: usage.in, input_tokens_details: { cached_tokens: usage.cached, cache_write_tokens: 0 }, output_tokens: usage.out, output_tokens_details: { reasoning_tokens: usage.thought }, total_tokens: usage.in + usage.out };
    const cutOff = m.finish === 'length'; thoughtDone();
    if (said) { const p = said.content[0]; p.annotations = cite(p.text, sources); p.annotations.forEach((annotation, annotation_index) => emit('response.output_text.annotation.added', where(said, { annotation_index, annotation }))); emit('response.output_text.done', where(said, { text: p.text, logprobs: p.logprobs })); emit('response.content_part.done', where(said, { part: p })); close(said, cutOff ? 'incomplete' : 'completed'); }
    let waits = false; const results = [];
    for (const s of calls.filter(Boolean)) {
      const tool = tools.get(s.name); let a = {}; try { a = JSON.parse(s.args || '{}'); } catch { /* the tool says what is missing */ }
      if (s.item) { waits = true; emit('response.function_call_arguments.done', { item_id: s.item.id, output_index: at(s.item), name: s.name, arguments: s.item.arguments }); close(s.item, cutOff ? 'incomplete' : 'completed'); continue; }
      if (tool?.custom) { waits = true; const it = open({ id: oid('ctc_'), type: 'custom_tool_call', call_id: s.id, name: s.name, input: '' }); it.input = String(a.input ?? ''); emit('response.custom_tool_call_input.delta', { item_id: it.id, output_index: at(it), delta: it.input }); emit('response.custom_tool_call_input.done', { item_id: it.id, output_index: at(it), input: it.input }); close(it); continue; }
      if (!tool) { results.push([s, `There is no tool named ${s.name}.`]); continue; } if (cutOff) continue;
      left--; const it = open({ id: oid(PREFIX[tool.type]), type: tool.type, status: 'in_progress', ...tool.item(a) }); const name = (e) => `response.${tool.type}.${e}`; for (const e of tool.events.slice(0, -1)) emit(name(e), { item_id: it.id, output_index: at(it) });
      let result; let wrong; try { result = await tool.run(ctx, a, it); } catch (e) { ctx.signal?.throwIfAborted(); wrong = e; result = `This failed: ${e.message}`; if (tool.type === 'mcp_call') it.error = { type: 'mcp_tool_execution_error', content: [{ type: 'text', text: e.message }], message: e.message }; }
      it._args = { name: s.name, text: s.args || '{}' }; it._result = String(result); emit(wrong && tool.type === 'mcp_call' ? name('failed') : name('completed'), { item_id: it.id, output_index: at(it) }); close(it, wrong ? 'failed' : 'completed'); results.push([s, it._result]);
    }
    if (cutOff) { r.status = 'incomplete'; r.incomplete_details = { reason: 'max_output_tokens' }; break; } if (waits || !results.length) { r.status = 'completed'; break; }
    messages = [...messages, { role: 'assistant', content: m.text || '', tool_calls: results.map(([s]) => ({ id: s.id, type: 'function', function: { name: s.name, arguments: s.args || '{}' } })) }, ...results.map(([s, content]) => ({ role: 'tool', tool_call_id: s.id, content }))]; choice = 'auto';
  }
  r.completed_at = secs();
}
const shown = ({ _input, ...r }) => ({ ...r, output: r.output.map(clean) });

async function create(c) {
  const b = await c.json(40_000_000); if (b.prompt) cannot('Saved prompts live in the OpenAI dashboard. Send the text itself.', 'prompt'); if (b.previous_response_id && b.conversation) bad("Use 'previous_response_id' or 'conversation', not both.", 'previous_response_id');
  const items = itemsOf(c, b.input); let history = []; let talk;
  if (b.previous_response_id) { const p = need('response', c, b.previous_response_id, 'response'); if (['queued', 'in_progress'].includes(p.status)) bad('That response is not finished yet.', 'previous_response_id'); history = [...p._input, ...p.output]; }
  if (b.conversation) { talk = need('conversation', c, b.conversation.id || b.conversation, 'conversation'); history = children('item', c, talk.id); }
  if (!items.length && !history.length) bad("'input' is missing.", 'input', 'missing_required_parameter');
  const keep = b.store !== false; const background = b.background === true; if (background && !keep) bad("Background work needs 'store'.", 'store');
  const show = new Set(b.include || []); const sources = { web: new Set(), files: new Map(), lists: [], show }; const tools = await toolsOf(c, b.tools || [], sources); const choice = choiceOf(b.tool_choice, tools);
  const format = b.text?.format; oneOf(format?.type, 'text.format.type', ['text', 'json_object', 'json_schema']); const think = thinks(b.reasoning?.effort, 'reasoning.effort');
  const body = { model: b.model, ...choices({ temperature: b.temperature, top_p: b.top_p, parallel_tool_calls: tools.size ? b.parallel_tool_calls : undefined }), ...(think !== undefined && { think }), ...(b.max_output_tokens && { max_tokens: num(b.max_output_tokens, 'max_output_tokens', 1, 1_000_000) }) };
  if (b.top_logprobs || show.has('message.output_text.logprobs')) { body.logprobs = true; body.top_logprobs = num(b.top_logprobs, 'top_logprobs', 0, 20, 0); }
  if (format?.type === 'json_object') body.response_format = { type: 'json_object' }; if (format?.type === 'json_schema') { if (!format.schema) bad("'text.format.schema' is missing.", 'text.format.schema'); body.response_format = { type: 'json_schema', json_schema: { name: format.name || 'answer', schema: format.schema, strict: format.strict ?? true } }; }
  const hints = [b.instructions, tools.has('web_search') && 'When you use something from the web, name the source as a markdown link: [title](address).', tools.has('image_generation') && 'You can make pictures, but only by calling the image_generation tool. Call it whenever a picture is asked for, and never say a picture was made without calling it.', tools.has('file_search') && 'When you use something from a file, write its name in square brackets after it: [name].'].filter(Boolean);
  const messages = tidy([...(hints.length ? [{ role: 'system', content: hints.join('\n\n') }] : []), ...await messagesOf(c, [...history, ...items])]);
  const r = { id: oid('resp_'), object: 'response', created_at: secs(), status: background ? 'queued' : 'in_progress', background, completed_at: null, conversation: talk ? { id: talk.id } : null, error: null, incomplete_details: null, instructions: b.instructions ?? null, max_output_tokens: b.max_output_tokens ?? null, max_tool_calls: num(b.max_tool_calls, 'max_tool_calls', 1, 128) ?? null, model: b.model || 'default', output: [], parallel_tool_calls: b.parallel_tool_calls ?? true, previous_response_id: b.previous_response_id ?? null, prompt_cache_key: null, reasoning: { effort: b.reasoning?.effort ?? null, summary: null }, safety_identifier: null, service_tier: 'default', store: keep, temperature: b.temperature ?? 1, text: { format: format || { type: 'text' }, verbosity: 'medium' }, tool_choice: b.tool_choice ?? 'auto', tools: (b.tools || []).map(({ headers, authorization, ...t }) => t), top_logprobs: b.top_logprobs ?? 0, top_p: b.top_p ?? 1, truncation: oneOf(b.truncation, 'truncation', ['auto', 'disabled'], 'disabled'), usage: null, user: null, metadata: meta(b.metadata), _input: [...history, ...items] };
  const stop = new AbortController(); const ctx = { user: c.user, signal: background ? stop.signal : c.signal }; const job = { body, messages, tools, sources, choice, truncate: r.truncation === 'auto' };
  let n = 0; const run = { stop, events: [], ears: new Set(), over: false }; let out = b.stream && stream(c, { named: true });
  const emit = (type, data) => { const e = { type, sequence_number: n++, ...data, ...(data.response && { response: shown(data.response) }) }; if (background) { const copy = JSON.parse(JSON.stringify(e)); run.events.push(copy); for (const f of run.ears) f(copy); } else out && out.send(e); };
  const finish = () => { if (keep) find('response', c, r.id) && save('response', r); if (talk && ['completed', 'incomplete'].includes(r.status)) for (const it of [...items, ...r.output]) if (!find('item', c, it.id)) put('item', c, it, { parent: talk.id }); emit(`response.${r.status}`, { response: r }); };
  const go = async () => {
    try { await work(ctx, r, job, emit); } catch (e) { if (ctx.signal.aborted) r.status = 'cancelled'; else { const p = problem(e); r.status = 'failed'; r.error = { code: p.error.code || (p.status < 500 ? 'invalid_prompt' : 'server_error'), message: p.error.message }; c.late = e; if (!background && !out) throw e; } for (const it of r.output) if (it.status === 'in_progress') it.status = 'incomplete'; }
    finish();
  };
  if (keep) put('response', c, r, { expires: now() + MONTH });
  if (!background) { await go().catch((e) => { if (keep) drop('response', c, r.id); throw e; }); Object.assign(c, { model: ctx.model, in: ctx.in, out: ctx.out }); return out ? out.end() : c.send(200, shown(r)); }
  live.set(r.id, run); emit('response.queued', { response: r }); const answer = shown(r); const job_ = go().catch((e) => console.error('Response:', e.message)).finally(() => { run.over = true; for (const f of run.ears) f(null); setTimeout(() => live.delete(r.id), 300_000).unref(); });
  if (!out) return c.send(200, answer); follow(c, run, out); await job_;
}
function follow(c, run, out, after = -1) { const ear = (e) => e ? e.sequence_number > after && out.send(e) : out.end(); run.events.forEach(ear); if (run.over) return out.end(); run.ears.add(ear); c.res.on('close', () => run.ears.delete(ear)); }
// Work that was going on when the server stopped cannot continue.
export function failLost() { for (const { data } of every('response')) if (['queued', 'in_progress'].includes(data.status)) { data.status = 'failed'; data.error = { code: 'server_error', message: 'The server stopped while this was running.' }; save('response', data); } }

const response = (c) => need('response', c, c.params.id, 'response');
function listed(c, list) { const up = oneOf(c.query.get('order'), 'order', ['asc', 'desc'], 'desc') === 'asc'; if (!up) list = [...list].reverse(); const at = c.query.get('after') ? list.findIndex((x) => x.id === c.query.get('after')) : -1; list = list.slice(at + 1); const n = num(c.query.get('limit'), 'limit', 1, 100, 20); const data = list.slice(0, n).map(clean); return { object: 'list', data, first_id: data[0]?.id ?? null, last_id: data.at(-1)?.id ?? null, has_more: list.length > n }; }
const talkOf = (c) => need('conversation', c, c.params.id, 'conversation');
export const responses = {
  'POST /v1/responses': create,
  async 'POST /v1/responses/input_tokens'(c) { const b = await c.json(40_000_000); let history = []; if (b.previous_response_id) { const p = need('response', c, b.previous_response_id, 'response'); history = [...p._input, ...p.output]; } if (b.conversation) history = children('item', c, need('conversation', c, b.conversation.id || b.conversation, 'conversation').id); const tools = await toolsOf(c, b.tools || [], { web: new Set(), files: new Map(), lists: [], show: new Set() }); c.send(200, { object: 'response.input_tokens', input_tokens: await count(c, tidy([...(b.instructions ? [{ role: 'system', content: b.instructions }] : []), ...await messagesOf(c, [...history, ...itemsOf(c, b.input)])]), [...tools.values()].map((t) => t.spec)) }); },
  async 'POST /v1/responses/compact'(c) {
    const b = await c.json(40_000_000); const before = b.previous_response_id ? need('response', c, b.previous_response_id, 'response') : null; const items = [...(before ? [...before._input, ...before.output] : []), ...itemsOf(c, b.input)]; if (!items.length) bad("'input' is missing.", 'input', 'missing_required_parameter');
    const m = await gather(c, { model: b.model, think: false, max_tokens: 2000, temperature: 0.2, messages: tidy([{ role: 'system', content: b.instructions || '' }, ...await messagesOf(c, items), { role: 'user', content: 'Write a compact summary of this whole conversation for yourself: goals, facts, decisions, names, numbers and open questions. Only the summary.' }]) });
    c.send(200, { id: oid('resp_'), object: 'response.compaction', created_at: secs(), output: [...items.filter((x) => x.type === 'message' && x.role === 'user').map(clean), { id: oid('cmp_'), type: 'compaction', encrypted_content: sum(m.text) }], usage: { input_tokens: m.usage.prompt_tokens || 0, input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 }, output_tokens: m.usage.completion_tokens || 0, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: (m.usage.prompt_tokens || 0) + (m.usage.completion_tokens || 0) } });
  },
  'GET /v1/responses/:id': (c) => { const r = response(c); if (c.query.get('stream') !== 'true') return c.send(200, shown(r)); const run = live.get(r.id); if (!run) bad('The events of this response are no longer kept. Read it without stream.', 'stream'); follow(c, run, stream(c, { named: true }), num(c.query.get('starting_after'), 'starting_after', 0, 1e9, -1)); },
  'DELETE /v1/responses/:id': (c) => { response(c); live.get(c.params.id)?.stop.abort(); drop('response', c, c.params.id); c.send(200, { id: c.params.id, object: 'response', deleted: true }); },
  async 'POST /v1/responses/:id/cancel'(c) { const r = response(c); if (!r.background) bad('Only a response made in the background can be cancelled.'); const run = live.get(r.id); if (run && !run.over) { await new Promise((ok) => { run.ears.add((e) => e === null && ok()); run.stop.abort(); setTimeout(ok, 3000); }); } c.send(200, shown(response(c))); },
  'GET /v1/responses/:id/input_items': (c) => c.send(200, listed(c, response(c)._input)),

  async 'POST /v1/conversations'(c) { const b = await c.json(20_000_000); const list = itemsOf(c, b.items, 'items'); if (list.length > 20) bad("'items' holds at most 20 items at a time.", 'items'); const v = put('conversation', c, { id: oid('conv_'), object: 'conversation', created_at: secs(), metadata: meta(b.metadata) }); for (const it of list) put('item', c, { ...it, id: oid(PREFIX[it.type]) }, { parent: v.id }); c.send(200, v); },
  'GET /v1/conversations/:id': (c) => c.send(200, talkOf(c)),
  async 'POST /v1/conversations/:id'(c) { const v = talkOf(c); v.metadata = meta((await c.json()).metadata); c.send(200, save('conversation', v)); },
  'DELETE /v1/conversations/:id': (c) => { talkOf(c); for (const it of children('item', c, c.params.id)) drop('item', c, it.id); drop('conversation', c, c.params.id); c.send(200, { id: c.params.id, object: 'conversation.deleted', deleted: true }); },
  'GET /v1/conversations/:id/items': (c) => { talkOf(c); c.send(200, page('item', c, { parent: c.params.id, show: clean })); },
  async 'POST /v1/conversations/:id/items'(c) { talkOf(c); const list = itemsOf(c, (await c.json(20_000_000)).items, 'items'); if (!list.length || list.length > 20) bad("'items' holds 1 to 20 items.", 'items'); const data = list.map((it) => clean(put('item', c, { ...it, id: oid(PREFIX[it.type]) }, { parent: c.params.id }))); c.send(200, { object: 'list', data, first_id: data[0].id, last_id: data.at(-1).id, has_more: false }); },
  'GET /v1/conversations/:id/items/:item': (c) => c.send(200, clean(need('item', c, c.params.item, 'item', c.params.id))),
  'DELETE /v1/conversations/:id/items/:item': (c) => { const v = talkOf(c); need('item', c, c.params.item, 'item', v.id); drop('item', c, c.params.item); c.send(200, v); },
};
