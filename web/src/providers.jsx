import Claude from '@lobehub/icons/es/Claude/components/Mono';
import Codex from '@lobehub/icons/es/Codex/components/Mono';
import OpenCode from '@lobehub/icons/es/OpenCode/components/Mono';
import OpenRouter from '@lobehub/icons/es/OpenRouter/components/Mono';
import Venice from '@lobehub/icons/es/Venice/components/Mono';

// Your own server, drawn like the logos next to it: one filled shape on the same grid
const Server = ({ size, ...p }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" fillRule="evenodd" {...p}><path d="M4.5 2.5h15a3 3 0 0 1 3 3v2.75a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3V5.5a3 3 0 0 1 3-3zm1.9 3a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm4.6.5a.9.9 0 0 0 0 1.8h7a.9.9 0 0 0 0-1.8zM4.5 12.75h15a3 3 0 0 1 3 3v2.75a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3v-2.75a3 3 0 0 1 3-3zm1.9 3a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm4.6.5a.9.9 0 0 0 0 1.8h7a.9.9 0 0 0 0-1.8z" /></svg>;
// Who can answer. The first three are programs with an account of your own; the others are models that Qowdi runs itself.
export const PROVIDERS = { claude: ['Claude', Claude, 'https://code.claude.com/docs'], codex: ['Codex', Codex, 'https://developers.openai.com/codex/cli'], opencode: ['OpenCode', OpenCode, 'https://opencode.ai/docs'], openrouter: ['OpenRouter', OpenRouter], venice: ['Venice', Venice], local: ['Local models', Server] };
// Services with a key of their own: what the status calls it, what Settings sends, and where you make one
export const CLOUDS = { openrouter: { has: 'hasKey', send: 'openrouterKey', url: 'https://openrouter.ai/settings/keys', site: 'openrouter.ai', like: 'sk-or-…', a: 'an OpenRouter key' }, venice: { has: 'hasVenice', send: 'veniceKey', url: 'https://venice.ai/settings/api', site: 'venice.ai', like: '', a: 'a Venice key' } };
export const isCloud = (k) => Object.hasOwn(CLOUDS, k); export const keyed = (s, k) => !!s[CLOUDS[k]?.has];
export const kindOf = (k) => String(k || '').split('@')[0];
// A provider this version does not know yet still gets a readable name, never nothing
export const nameOf = (k) => { const id = kindOf(k); return PROVIDERS[id]?.[0] || (id ? id[0].toUpperCase() + id.slice(1) : 'No provider'); }; export const isPartner = (k) => !!PROVIDERS[kindOf(k)]?.[2];
export const Logo = ({ of, size = 18 }) => { const I = PROVIDERS[kindOf(of)]?.[1] || Server; return <I size={size} aria-hidden="true" />; };
// What Settings say about chats
export const usual = (status) => kindOf((status.advanced && status.uses?.chat?.engine) || status.partner || status.engine) || 'local';
// Where Claude, Codex or OpenCode can work: on the server and on your other computers. One that was chosen and is offline stays in the list.
export function placesOf(status, kind, now = '', on = '') {
  const all = (status.partners || []).filter((p) => p.kind === kind); const own = all.some((p) => !p.on); const entry = (engine, name, off) => ({ engine, local: engine.includes('@'), name: engine.includes('@') ? name || 'Your other computer' : status.host || 'Your server', off });
  const l = all.map((p) => entry(p.on ? `${kind}@${p.on}` : kind, p.name)).filter((x) => !(x.local && own && x.name === status.host && x.engine !== now)); return kindOf(now) === kind && !l.some((x) => x.engine === now) ? [...l, entry(now, on, true)] : l;
}
