// Choosing a provider and model, in Settings, for an agent or for one session: what came in is checked here, so only what can work is saved.
import { isCloud, needKey } from './services.js';
import { config } from './config.js';
import { busy } from './agent.js';
import { closeCoder, partnerModels, partners, toolNote, useOf } from './coders.js';
import { all } from './db.js';
import { fail } from './fail.js';
import { loadAllVoices, modelName, voicesFor } from './provider.js';
import { AGENT_JOBS, JOBS, cleanUse, isOwn, isPartner, kindOf, localModel, modelsOf, placeOf, resolve } from './uses.js';

// What was chosen before stays, also when that computer is offline or the key is gone.
export function useFrom(userId, job, v, before) {
  const u = cleanUse(job, v); if (!u) return null; const same = before?.engine === u.engine; if (same && !isPartner(u.engine)) return u;
  if (isCloud(u.engine)) return needKey(u.engine) && u;
  if (u.engine === 'local') return u.model || config.local[JOBS[job]]?.model ? u : fail(400, 'No local model for this is installed yet. Install one first.');
  const p = partners(userId).find((x) => x.kind === kindOf(u.engine) && (job === 'code' || x.on === placeOf(u.engine))); if (!p && !same) fail(400, 'That is not installed there, or that computer is offline.');
  return { ...u, ...(placeOf(u.engine) && { on: p?.name || before?.on || '' }) };
}
export const usesFrom = (userId, uses) => Object.fromEntries(Object.entries(uses && typeof uses === 'object' ? uses : {}).map(([job, v]) => [job, useFrom(userId, job, v, config.uses[job])]));
export function agentModels(userId, asked, agent) {
  const before = modelsOf(agent); const o = {}; for (const job of AGENT_JOBS) { const clean = useFrom(userId, job === 'chat' ? 'agent' : job, asked?.[job], before[job]); if (clean) o[job] = clean; }
  return JSON.stringify(o);
}
// A session that is new, or one that goes on with another model. Where it works does not change.
export function sessionModel(provider, b) { if (!b.model && !b.effort) return {}; if (!provider) fail(400, 'Choose a provider first.'); const u = cleanUse('code', { engine: provider, model: b.model, effort: b.effort }); return { model: u.model, effort: u.effort || '' }; }
export function changeModel(t, b) {
  if (b.model === undefined && b.effort === undefined) return {}; if (t.kind !== 'code') fail(400, 'Only a session has a model of its own.'); if (busy(t.id)) fail(409, 'Wait until this answer is done, then choose another model.');
  const provider = t.provider || kindOf(useOf(t).engine); closeCoder(t.id); return { provider, model: '', effort: '', ...sessionModel(provider, { model: b.model ?? t.model, effort: b.effort ?? (b.model === undefined ? t.effort : '') }) };
}
const shown = (use) => { let name = ''; try { name = isOwn(use.engine) ? modelName('chat', '', use) : use.model; } catch { /* no longer installed */ }
  return { engine: isOwn(use.engine) ? '' : use.engine, provider: kindOf(use.engine), modelName: name };
};
// `note` says what is missing there, such as the tools of Qowdi.
export const sessionView = (t) => { const use = useOf(t); const note = toolNote(t, use); return { ...shown(use), model: t.model, effort: t.effort, ...(note && { note }) }; };
// Who an agent answers with now, whether that was chosen for it or follows from Settings
export const agentUse = (a) => { const use = resolve('agent', { agent: a }); const note = toolNote({ kind: 'chat' }, use); return { ...shown(use), model: use.model, effort: use.effort, on: use.on, ...(note && { note }) }; };
// For the app: which choices there are, with a name for each
export const choicesView = () => ({ advanced: config.advanced, uses: Object.fromEntries(Object.entries(config.uses).filter(([, u]) => u?.engine)), library: config.library.map((m) => ({ id: m.id, kind: m.kind, name: m.settings.name || 'Local model', active: config.local[m.kind]?.model === m.settings.model })) });
export const learnVoices = () => loadAllVoices([resolve('speech'), ...all('SELECT models FROM agents WHERE plain=0').map((a) => modelsOf(a).speech)]).catch(() => {});

export const chooseApi = {
  // Without more: the one that answers chats. Otherwise the one that is asked for, such as ?engine=claude@<id>&model=opus
  async 'GET /api/partner/models'(c) {
    const engine = c.query.get('engine') || config.partner; if (!engine) fail(404, 'Choose Claude, Codex or OpenCode first.'); const u = cleanUse('chat', { engine, model: c.query.get('model') }); if (isOwn(u.engine)) fail(400, 'That is not something Qowdi can use.');
    c.send(200, await partnerModels(c.user.id, u.engine, c.query.has('model') ? u.model : undefined).catch((e) => fail(409, e.message)));
  },
  async 'GET /api/voices'(c) { const u = cleanUse('speech', { engine: c.query.get('engine'), model: c.query.get('model') }) || resolve('speech'); if (isCloud(u.engine)) await loadAllVoices([u]); c.send(200, voicesFor(u.engine === 'local' ? { ...u, model: localModel('speech', u) ? u.model : '' } : u)); },
};
