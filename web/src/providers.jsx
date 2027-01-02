import Claude from '@lobehub/icons/es/Claude/components/Mono';
import Codex from '@lobehub/icons/es/Codex/components/Mono';
import OpenCode from '@lobehub/icons/es/OpenCode/components/Mono';
import OpenRouter from '@lobehub/icons/es/OpenRouter/components/Mono';

// Your own server, drawn like the logos next to it: one filled shape on the same grid
const Server = ({ size, ...p }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" fillRule="evenodd" {...p}><path d="M4.5 2.5h15a3 3 0 0 1 3 3v2.75a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3V5.5a3 3 0 0 1 3-3zm1.9 3a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm4.6.5a.9.9 0 0 0 0 1.8h7a.9.9 0 0 0 0-1.8zM4.5 12.75h15a3 3 0 0 1 3 3v2.75a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3v-2.75a3 3 0 0 1 3-3zm1.9 3a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm4.6.5a.9.9 0 0 0 0 1.8h7a.9.9 0 0 0 0-1.8z" /></svg>;
// Who can answer. The first three are programs with an account of your own; the others are models that Qowdi runs itself.
export const PROVIDERS = { claude: ['Claude', Claude, 'https://code.claude.com/docs'], codex: ['Codex', Codex, 'https://developers.openai.com/codex/cli'], opencode: ['OpenCode', OpenCode, 'https://opencode.ai/docs'], openrouter: ['OpenRouter', OpenRouter], local: ['Local models', Server] };
export const nameOf = (k = '') => PROVIDERS[k.split('@')[0]]?.[0]; export const isPartner = (k) => !!PROVIDERS[k]?.[2];
export const Logo = ({ of = '', size = 18 }) => { const I = PROVIDERS[of.split('@')[0]]?.[1]; return I ? <I size={size} aria-hidden="true" /> : null; };
// What Settings say
export const usual = (status) => status.partner?.split('@')[0] || status.engine;
