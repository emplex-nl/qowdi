// Who does what: the one place that says which engine and model do a job, for an agent and a chat.
// What an agent has of its own comes first. Without the advanced settings the rest follows the one provider from Settings: Claude, Codex or OpenCode when one is chosen, otherwise a model of Qowdi itself.
import { hasKey, isCloud } from './services.js';
import { config } from './config.js';
import { fail } from './fail.js';
import { PARTNERS } from './partner.js';

export const JOBS = { chat: 'chat', code: 'chat', agent: 'chat', image: 'image', speech: 'speech', transcribe: 'transcribe' }; // and the kind of model each of them needs
export const AGENT_JOBS = ['chat', 'image', 'speech'];
export const kindOf = (engine) => String(engine || '').split('@')[0]; export const placeOf = (engine) => String(engine || '').split('@')[1] || '';
export const isOwn = (engine) => engine === 'local' || isCloud(engine);
export const isPartner = (engine) => Object.hasOwn(PARTNERS, kindOf(engine));
export const modelsOf = (agent) => { try { const m = JSON.parse(agent?.models || '{}'); return m && typeof m === 'object' ? m : {}; } catch { return {}; } };

// What is chosen per job only counts while the advanced settings are on.
const usesNow = () => config.advanced ? config.uses : {};
// The first choice that was made, otherwise the engine from Settings. A missing key or model is told to the user; it never becomes another engine.
const own = (...choices) => { const u = choices.find((x) => isOwn(x?.engine)); return { engine: u ? u.engine : config.engine, model: u ? u.model || '' : '', effort: '', on: '' }; };
// Claude, Codex or OpenCode. What was chosen for it in Settings counts when nothing else was.
const partner = ({ engine, model = '', effort = '', on = '' }) => { const usual = config.partnerModels[kindOf(engine)] || {}; return { engine, model: model || usual.model || '', effort: effort || (model ? '' : usual.effort || ''), on: on || (placeOf(engine) && engine === config.partner ? config.partnerOn : '') }; };
const isOwnOrPartner = (u) => isOwn(u?.engine) || isPartner(u?.engine);
const some = (u) => isPartner(u?.engine) ? partner(u) : own(u);

// What runs by itself, without anybody in the chat
export const alone = (t) => !['chat', 'code'].includes(t.kind) || t.origin === 'automation' || !!t.automation;
// What began with text that anyone can write, such as a mail or an issue on GitHub. Claude, Codex and OpenCode have tools of their own that Qowdi can not hold back enough for that, so it uses a model of Qowdi itself.
export const fromStrangers = (t) => !!t.origin?.startsWith('mail') || t.origin === 'automation' || !!t.automation;
function talk(agent, thread) {
  const uses = usesNow(); const plain = !!agent?.plain;
  if (!thread && !agent) return own(uses.chat); // the api, which talks to models only
  if (thread?.kind === 'code' && isOwnOrPartner({ engine: thread.provider })) {
    const usual = uses.code && kindOf(uses.code.engine) === thread.provider ? uses.code : {}; const u = { engine: thread.provider, model: thread.model || usual.model || '', effort: thread.model ? thread.effort : thread.effort || usual.effort || '' };
    return isPartner(thread.provider) ? partner(u) : { ...u, effort: '', on: '' };
  }
  if (isOwn(thread?.provider)) return { engine: thread.provider, model: thread.model || '', effort: '', on: '' };
  const u = !plain && isOwnOrPartner(modelsOf(agent).chat) ? modelsOf(agent).chat : !plain || (thread && alone(thread)) ? uses.agent : thread?.kind === 'code' ? uses.code : uses.chat; const now = isOwnOrPartner(u) ? u : config.partner ? { engine: config.partner } : null;
  // In a session the work happens where the project is; a chat uses the computer that was chosen.
  return some(now && thread?.kind === 'code' ? { ...now, engine: kindOf(now.engine), on: '' } : now);
}
export function resolve(job, { agent, thread } = {}) {
  if (JOBS[job] === 'chat') return talk(agent, thread);
  const choices = [agent && !agent.plain && modelsOf(agent)[job], usesNow()[job]]; if (job === 'image' && choices.find((x) => isOwn(x?.engine) || x?.engine === 'codex')?.engine === 'codex') return { engine: 'codex', model: '', effort: '', on: '' }; // it draws with one model of its own
  return own(...choices);
}
// A model of Qowdi itself for what Claude, Codex and OpenCode can not do, or may not: the first one that was chosen somewhere and works. Without one this is null.
export function helper(agent) {
  const uses = usesNow(); const works = (u) => { try { return isCloud(u.engine) ? hasKey(u.engine) : !!localModel('chat', u)?.model; } catch { return false; } };
  const u = [agent && !agent.plain && modelsOf(agent).chat, uses.agent, uses.chat, { engine: config.engine }, { engine: 'local' }].find((x) => isOwn(x?.engine) && works(x)); return u ? own(u) : null;
}

// The settings of the local model for a job: the one in use, or another one that is installed
export function localModel(kind, use) {
  if (!use?.model) return config.local[kind];
  const m = config.library.find((x) => x.id === use.model && x.kind === kind); if (!m) throw Object.assign(new Error('That local model is no longer installed. Choose another one in Settings, Models.'), { status: 503 });
  return config.local[kind]?.model === m.settings.model ? config.local[kind] : m.settings;
}

// A tool that can not work is not offered.
export const able = (job, agent) => { const use = resolve(job, { agent }); if (isCloud(use.engine) || use.engine === 'codex') return true; try { return !!localModel(JOBS[job], use)?.model; } catch { return false; } };

// What came in from the settings page. Nothing chosen is null, and means: as usual.
const short = (v, n = 160) => typeof v === 'string' ? v.trim().slice(0, n) : '';
export function cleanUse(job, v) {
  if (!v || !v.engine) return null; if (!Object.hasOwn(JOBS, job)) fail(400, 'That is not something to choose a model for.');
  const engine = short(v.engine, 80); const model = short(v.model);
  if (engine === 'local') { if (model && !config.library.some((m) => m.id === model && m.kind === JOBS[job])) fail(400, 'That local model is not installed.'); return { engine, model }; }
  if (engine === 'openrouter') { if (model && !/^[\w.~-]+\/[\w.:~-]+$/.test(model)) fail(400, 'That is not the name of a model.'); return { engine, model }; }
  if (engine === 'venice') { if (model && !/^[\w.:~/-]+$/.test(model)) fail(400, 'That is not the name of a model.'); return { engine, model }; }
  if (!/^[a-z]+(@[\w-]{1,64})?$/.test(engine) || !isPartner(engine)) fail(400, 'That is not something Qowdi can use.');
  if (!['chat', 'code', 'agent'].includes(job) && !(job === 'image' && engine === 'codex')) fail(400, `${PARTNERS[kindOf(engine)]} can not do that. Choose another provider.`);
  return { engine: job === 'code' ? kindOf(engine) : engine, model, effort: short(v.effort, 40), ...(['chat', 'agent'].includes(job) && placeOf(engine) && { on: short(v.on, 80) }) };
}
// Where a local model is chosen by name, so it is not deleted from under it
export const usesModel = (uses, modelId) => Object.entries(uses || {}).filter(([, u]) => u?.engine === 'local' && u.model === modelId).map(([job]) => job);
