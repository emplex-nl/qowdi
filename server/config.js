// Settings live in ~/.qowdi, never in the repository.
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir, hostname, networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';

export const HOME = resolve(process.env.QOWDI_HOME || join(homedir(), '.qowdi'));
export const dir = (...p) => { const d = join(HOME, ...p); mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
dir();
process.env.PLAYWRIGHT_BROWSERS_PATH ||= join(HOME, 'browsers');

const FILE = join(HOME, 'config.json');
const SECRETS = join(HOME, 'secrets.json');

export const DEFAULTS = {
  port: 4747,
  lan: false,               // true also answers other devices at home, over https
  lanPort: 4748,
  previewPort: 4750,        // apps you make open on this port and the forty after it
  publicHosts: [],          // extra host names this server answers to, such as a Tailscale name
  previewHosts: [],         // where apps you make are shown when you are not at home: '*.qowdi.example.com' gives each session a name of its own, or list a few fixed names
  site: false,              // visitors from the internet see the page about Qowdi at /, and sign in at /sign-in
  demoHost: '',             // a name where only the demo is shown: made-up data, no model
  engine: 'openrouter',     // 'local', 'openrouter' or 'venice'
  memory: 'full',           // 'full', 'balanced' (the model leaves the memory after a while without use) or 'low'
  lightBrowser: true,       // agents read pages in a small browser, and use Chromium where that falls short
  partner: '',              // 'claude', 'codex' or 'opencode' answers everywhere, for agents too, 'claude@<id>' the one on that computer
  partnerOn: '',            // the name of that computer
  partnerModels: {},        // what was chosen for each, such as { claude: { model: 'opus', effort: 'high' } }
  advanced: false,          // true: every part of Qowdi can have a provider and model of its own, and so can every agent
  uses: {},                 // then these: { chat, code, agent, image, speech, transcribe }, each { engine: 'local' | 'openrouter' | 'venice' | 'claude@<id>', model, effort }; what is missing follows the settings above
  codeTrust: 'ask',         // what a new session may do without asking: 'ask', 'edits' or 'full'
  live: {},                 // voice calls: { engine: '' | 'openrouter' | 'local', openrouter: 'maker/model' }. Empty: an agent on OpenRouter uses that live model, every other agent listens, thinks with its own provider and speaks
  library: [],              // the local models that are installed: { id, kind, settings }; `local` below holds the ones in use
  downloads: [],            // models that are coming in, to go on after a restart
  voiceLists: {},           // the voices of speech models that only some agents use
  keepFreeGB: 20,           // model downloads stop before they eat into this
  codeRoots: [],            // folders the Code area may open
  welcome: false,           // the owner is still setting up
  updates: true,            // look for newer releases, when installed with `qowdi host`
  installing: [],           // what is being installed, to go on after a restart
  mail: { port: 25, host: '', ip: '' }, // receiving mail for a domain by itself: the port, the name of this mail server, and its public address when that cannot be found out
  local: { chat: null, image: null, speech: null, transcribe: null },
  openrouter: {
    chat: 'qwen/qwen4-35b-a3b',
    image: 'black-forest-labs/flux-3-image-klein',
    speech: 'mistralai/voxtral-mini-tts-3-1',
    voice: 'gb_jane_neutral',
    transcribe: 'mistralai/voxtral-mini-transcribe-3-1',
  },
  venice: {
    chat: 'qwen-4-35b-a3b',
    image: 'z-image-turbo',
    edit: 'firered-image-edit', // for changing a picture when the model above only makes new ones
    speech: 'tts-kokoro',
    voice: 'af_heart',
    transcribe: 'nvidia/parakeet-tdt-0.6b-v3',
    embedding: 'text-embedding-bge-m3',
  },
};

const read = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw new Error(`${file} is not valid JSON: ${e.message}`); } };
const write = (file, value) => { const tmp = `${file}.tmp`; writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 }); renameSync(tmp, file); chmodSync(file, 0o600); };

const saved = read(FILE);
export const config = {
  ...DEFAULTS, ...saved,
  mail: { ...DEFAULTS.mail, ...saved.mail }, local: { ...DEFAULTS.local, ...saved.local },
  openrouter: { ...DEFAULTS.openrouter, ...saved.openrouter },
  venice: { ...DEFAULTS.venice, ...saved.venice },
};
export function saveConfig(patch) {
  for (const [k, v] of Object.entries(patch)) config[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...config[k], ...v } : v;
  write(FILE, config);
  return config;
}

const secrets = read(SECRETS);
export const secret = (name) => process.env[name] || secrets[name] || '';
export function saveSecret(name, value) { if (value) secrets[name] = value; else delete secrets[name]; write(SECRETS, secrets); }

export const lanAddresses = () => Object.values(networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
// Names on the internet. The demo has its own, where nothing but files is served.
export const outside = () => [...config.publicHosts, config.demoHost].filter(Boolean).map((h) => h.toLowerCase());
export function allowedHosts() {
  const name = hostname().toLowerCase();
  const hosts = ['localhost', '127.0.0.1', '[::1]', ...outside()];
  if (config.lan) hosts.push(name, name.endsWith('.local') ? name : `${name}.local`, ...lanAddresses());
  return new Set(hosts);
}
// Where the program is. Installed with `qowdi host` it goes by the link that moves to a newer version, so that one is seen when it comes.
const here = resolve(import.meta.dirname, '..'); const installed = join(HOME, 'app', 'current');
export const ROOT = existsSync(installed) && realpathSync(installed) === realpathSync(here) ? installed : here;
export const DIST = process.env.QOWDI_WEB || join(ROOT, 'web', 'dist'); // set it to try a new build without touching the live one
export const built = () => existsSync(join(DIST, 'index.html'));
