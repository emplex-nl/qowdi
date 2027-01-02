// The made-up world of the demo. Sam, these agents and everything they did do not exist.
import { AGENTS } from '../../../server/catalog.js';
import { here } from './mail.js';

const MIN = 60_000; const HOUR = 60 * MIN; export const DAY = 24 * HOUR; const now = Date.now();
const ago = (d = 0, h = 0, m = 0) => now - d * DAY - h * HOUR - m * MIN;
const clock = (d, h, m = 0) => { const t = new Date(now + d * DAY); t.setHours(h, m, 0, 0); return t.getTime(); };
export const LINE = 'Hi Sam, good to hear you. This is the demo, so this is the one thing I can say. At home you just talk to me, and I answer.';

const agent = (name, more) => { const a = AGENTS.find((x) => x.name === name); return { id: name.toLowerCase(), name, role: a.role, instructions: a.instructions, look: { ...a.look, about: '', portrait: '' }, voice: 'Mila', trust: 'ask', proactive: true, models: {}, folder: '', server: false, ...more }; };
export const agents = [agent('Robin', { folder: 'f-home' }), agent('Vera', { voice: 'Nora' }), agent('Otto', { trust: 'edits', proactive: false }), agent('Pepper', { voice: 'Ella', folder: 'f-home' })];
export const folders = [{ id: 'f-home', name: 'Home' }];
export const plain = { id: 'plain', name: 'Qowdi', role: '', instructions: '', look: { shape: 'logo', color: 'ink', about: '', portrait: '' }, voice: 'Mila', trust: 'ask', proactive: false, plain: true };

export const status = {
  plugins: ['mermaid', 'garden', 'context', 'board', 'calendar', 'pages'], partner: '', pictures: ['local', 'venice', 'codex'], partners: [{ kind: 'claude', on: '' }, { kind: 'codex', on: '' }, { kind: 'claude', on: 'macbook', name: 'MacBook Air' }, { kind: 'opencode', on: 'macbook', name: 'MacBook Air' }], partnerOn: '', partnerModel: '', advanced: false, uses: {},
  library: [['gemma', 'chat', 'Gemma 4 12B', true], ['qwen', 'chat', 'Qwen 3.6 27B'], ['flux', 'image', 'FLUX.2 klein', true], ['omni', 'speech', 'OmniVoice', true], ['parakeet', 'transcribe', 'Parakeet', true], ['embed', 'embedding', 'EmbeddingGemma', true]].map(([id, kind, name, active = false]) => ({ id, kind, name, active })),
  engine: 'local', codeTrust: 'ask', memory: 'full', shrinks: true, hasKey: false, hasVenice: true, live: { engine: '', openrouter: '', can: ['local'] }, github: true, host: 'Studio', browser: true, mac: true, voices: ['Mila', 'Nora', 'Ella'], freeGB: 412, memoryGB: 32,
  state: { drawing: false, ready: { chat: true, speech: true, transcribe: true, embedding: true, image: true }, installed: { chat: true, image: true, speech: true, transcribe: true, embedding: true } },
  models: { local: { chat: { name: 'Gemma 4 12B' }, image: { name: 'FLUX.2 klein' }, speech: { name: 'OmniVoice' }, transcribe: { name: 'Parakeet' }, embedding: { name: 'EmbeddingGemma' } }, openrouter: { chat: '', image: '', speech: '', voice: '', transcribe: '' }, venice: { chat: 'qwen-4-35b-a3b', image: 'nano-banana-pro', edit: 'nano-banana-pro-edit', speech: 'tts-kokoro', voice: 'af_heart', transcribe: 'nvidia/parakeet-tdt-0.6b-v3' } },
};

const PIC = { coast: 'Red cabin on a rocky coast at dusk, wide', bike: 'Green city bike against a white brick wall', tower: 'Watercolour of a lookout tower in the woods, tall', lamp: 'A glowing mushroom lamp on a bedside table', fox: 'A fox in a raincoat reading a map, picture book style', soup: 'Roasted tomato soup with basil, seen from above', pourover: 'Pour-over coffee in a glass server, morning light', lighthouse: 'A lighthouse in a storm, wide' };
export const pic = (id, created = now) => ({ id, name: `${id}.jpg`, mime: 'image/jpeg', size: 240_000, source: 'made', prompt: PIC[id], created });
export const files = ['coast', 'fox', 'tower', 'bike', 'lamp', 'soup', 'pourover'].map((id, i) => pic(id, ago(i * 2, 3)));

// The models on the server, and what the programs on it offer
export const library = { kinds: ['chat', 'image', 'speech', 'transcribe', 'embedding'], memoryGB: 32, freeGB: 412, keepFreeGB: 20, downloads: [], installed: status.library.map((m, i) => ({ ...m, bytes: [7.3e9, 16.8e9, 7.9e9, 2.1e9, 6.4e8, 3.3e8][i], missing: false, ours: true, used: [] })),
  offers: [{ id: 'moe', kind: 'chat', name: 'Gemma 4 26B', gb: 15.5, fits: 'yes', why: '' }, { id: 'ernie', kind: 'image', name: 'ERNIE Image Turbo', gb: 13.2, fits: 'yes', why: '' }, { id: 'large', kind: 'chat', name: 'Qwen 3.6 35B', gb: 21.4, fits: 'tight', why: 'May be too large for the memory of this computer.' }] };
const names = (l) => l.map(([id, name, about = '']) => ({ id, name, about })); const EFFORT = names([['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]);
export const partnerModels = { claude: { model: 'sonnet', models: names([['sonnet', 'Sonnet', 'For everyday work'], ['opus', 'Opus', 'For the hardest work'], ['haiku', 'Haiku', 'Quick answers']]), effort: 'medium', efforts: EFFORT }, codex: { model: 'codex', models: names([['codex', 'Codex', 'Made for code'], ['codex-mini', 'Codex mini', 'Smaller and quicker']]), effort: 'medium', efforts: EFFORT }, opencode: { model: 'big-pickle', models: names([['big-pickle', 'Big Pickle']]), effort: '', efforts: [] } };

// Conversations
let id = 0; let callId = 0; const message = (role, more) => ({ id: ++id, role, content: '', running: false, ...more });
const me = (content, created, more) => message('user', { content, created, ...more });
export const act = (name, title, more = {}) => ({ id: `c${++callId}`, name, title, args: {}, status: 'done', result: '', ...more });
const it = (created, ...steps) => message('assistant', { created, steps, content: steps.map((s) => s.text || '').filter(Boolean).join('\n\n') });
const read = (title, url) => act('web_read', `Read ${title}`, { args: { url } });
const base = { agentId: '', kind: 'chat', cwd: '', folder: '', trust: 'ask', origin: 'web', device: '', deviceId: '', online: true, place: 'local', host: 'Studio', repo: '', base: '', branch: '', pr: '', project: '', pinned: false, busy: false, app: false };
const thread = (x, messages, approvals = []) => ({ thread: { ...base, created: messages[0]?.created || now, updated: messages.at(-1)?.created || now, ...x }, messages, approvals });
const code = (x, messages) => thread({ kind: 'code', provider: 'local', place: 'cloud', repo: 'sam-demo/pourover', base: 'main', ...x }, messages);

export const threads = [
  thread({ id: 'bike-to-work', title: 'A bike for a flat city', pinned: true }, [
    me('I want to cycle to work, 9 km each way, all flat. Normal bike or e-bike?', ago(0, 2)),
    it(ago(0, 1, 59), { thought: 'Nine flat kilometres is about half an hour on a normal bike. The choice depends on wind, clothes and what they will keep doing in winter.', text: `**Take the normal bike, and spend what you save on good lights and mudguards.** Nine flat kilometres is around 30 minutes, and an e-bike only saves you about five.

| | City bike | E-bike |
| --- | --- | --- |
| Time each way | 30 min | 25 min |
| Headwind | You feel it | You don't |
| Weight | 15 kg | 23 kg |
| Upkeep | Chain, tyres | Chain, tyres, battery |

An e-bike is worth it if one of these is true:

- You need to arrive without sweating, also in July
- There is a strong headwind most mornings
- You carry a child or heavy bags

Try the route once on a borrowed bike, on a day with wind. That tells you more than any table.` }),
    me('Show me what a green one would look like against a white wall', ago(0, 1, 50)),
    it(ago(0, 1, 49), { calls: [act('make_image', 'Made a picture', { args: { prompt: PIC.bike }, files: [pic('bike')] })], text: 'Here it is. Want it with a front carrier, or in a darker green?' }),
  ]),
  thread({ id: 'speech', title: 'Toast for Noor and Ben' }, [
    me('Short toast for my sister\'s wedding. She met Ben when her car broke down. Warm, one joke, under a minute.', ago(0, 20)),
    it(ago(0, 20, -1), { text: `Good evening. I'm Sam, and I have known Noor for all of her life, which makes me the only person here who remembers her first driving lesson.

So when she called to say her car had broken down and a stranger was helping, I wasn't surprised about the car. I was surprised she kept talking about the stranger.

Ben, you fixed that engine in ten minutes. You then took three hours to say goodbye. We noticed.

You two turned a bad day into the best one. May every breakdown from now on have such good company.

To Noor and Ben.

---

That is about 50 seconds. Pause after "We noticed", people will laugh there.` }),
  ]),
  thread({ id: 'lease', title: 'What my lease says about pets', project: 'house' }, [
    me('Does this contract say anything about pets?', ago(2)),
    it(ago(2, 0, -1), { text: 'Yes, in article 7.3. Pets are allowed **with written permission**, and the landlord may only refuse for a good reason, such as proven nuisance. Ask by email before you get one, and keep the answer.' }),
  ]),
  thread({ id: 'tiles', title: 'How many tiles for the bathroom', project: 'house' }, [
    me('Wall of 2.4 by 3.1 m, tiles of 15 by 15 cm. How many?', ago(3)),
    it(ago(3, 0, -1), { text: 'You need **364 tiles**: 331 to cover the 7.44 m², and 10% extra for cutting and breakage. Order them in one go, so the colour comes from the same batch.' }),
  ]),
  thread({ id: 'vera-movers', agentId: 'vera', title: 'Three movers compared', project: 'house' }, [
    me('Which mover should we take?', ago(4)), it(ago(4, 0, -2), { text: 'The second one. It is not the cheapest, but packing and insurance are in the price.' })]),
  thread({ id: 'robin-first', agentId: 'robin', title: 'Concert tickets' }, [
    me('Can you get me to that Low Lights concert in March? It was sold out', ago(1, 4)),
    it(ago(1, 4, -1), { calls: [act('web_search', 'Searched for Low Lights tickets', { args: { query: 'Low Lights March tickets resale' } }), act('watch', 'Keeps an eye on it', { item: { id: 'w-tickets', kind: 'watch', title: 'Low Lights, two tickets', when: 'Every 30 minutes, until Saturday' } })], text: 'Still sold out, but people do sell theirs in the last weeks. I keep an eye on it and tell you the moment there are two together for a normal price.' }),
    message('assistant', { created: ago(0, 1), watch: { id: 'w-tickets', kind: 'watch', title: 'Low Lights, two tickets' }, steps: [{ text: 'Two seats together just came up: row F, €44 each, which is what they cost new. They go fast, so look soon.' }], content: 'Two seats together just came up.' }),
  ]),
  thread({ id: 'robin-now', agentId: 'robin', title: 'Dentist', busy: true }, [
    me('The dentist can see me Thursday at 9:30. Put it in my calendar, and move the standup', ago(0, 0, 12)),
    message('assistant', { created: ago(0, 0, 11), running: true, steps: [{ text: 'The standup is at 9:15 and you would miss it. The first free spot for everybody is 11:00.', calls: [act('calendar_find', 'Looked at Thursday', { args: { day: 'Thursday' }, result: '09:15 Standup\n13:00 Lunch with Mira' }), act('calendar_change', 'Move Standup to 11:00 and add Dentist at 9:30', { status: 'waiting' })] }] }),
  ], [{ id: 'a-dentist', title: 'Move Standup to 11:00 and add Dentist at 9:30', detail: { note: 'Robin wants to change your calendar' }, repeatable: true }]),
  thread({ id: 'vera-pumps', agentId: 'vera', news: 'reply', title: 'Heat pump, yes or no' }, [
    me('Our boiler is 14 years old. Is a hybrid heat pump worth it for a house from 1985?', ago(1)),
    it(ago(1, 0, -3), { calls: [act('web_search', 'Searched for hybrid heat pumps in older houses'), read('the energy advice page', 'https://example.org/hybrid-heat-pump'), read('the test report', 'https://example.com/heat-pump-test')], text: `**Probably yes, and the age of your boiler makes this the right moment.** A house from 1985 usually has cavity walls and double glazing, which is enough for a hybrid.

- **What it does.** The pump does the heating on mild days. The boiler helps when it freezes.
- **What to check first.** Can your radiators heat the house with water of 55 °C? Turn the boiler down to that for a week, and you know.
- **What I am unsure about.** Your electricity price. Send me a bill and I work it out.

\`\`\`mermaid
flowchart TD
  A[One week at 55 °C] --> B{Warm enough?}
  B -->|Yes| C[Hybrid heat pump]
  B -->|One room is cold| D[Bigger radiator there]
  D --> C
\`\`\`` }),
  ]),
  thread({ id: 'pepper-account', agentId: 'pepper', title: 'Account at Thymebook' }, [
    me('Make an account for me at thymebook.example, so you can keep our recipes there', ago(0, 5)),
    it(ago(0, 5, -1), { calls: [act('user_step', 'Offered to connect a mailbox', { item: { hand: 'mailbox', title: 'Let Pepper find the code by itself' } })], text: 'Happy to. Which email address shall I use? I have no mailbox, so I will ask you for the code they send. Or connect one, and I find it myself.' }),
    me('Use sam@example.com', ago(0, 4, 56)),
    it(ago(0, 4, 55), { calls: [act('browser_open', 'Opened thymebook.example'), act('vault_new_login', 'Made a login for thymebook.example'), act('vault_fill', 'Filled in the new password'), act('user_step', 'Asked you to take over in the browser', { item: { hand: 'browser', title: 'Tick “I am not a robot”', at: 'thymebook.example' } })], text: 'The form is filled in. They want to know that you are a person, and that part is yours: open the browser, tick the box and press Sign up. Then send me the code from the mail.' }),
    me('Done, 418203', ago(0, 4, 50)),
    it(ago(0, 4, 49), { calls: [act('browser_type', 'Filled in the code'), act('vault_fill', 'Signed in to check')], text: 'You have an account at Thymebook with **sam@example.com**, on the free plan. I signed in once and it works. The password is in my vault: I can use it, but not see it.' }),
  ]),
  thread({ id: 'otto-csv', agentId: 'otto', title: 'Clean up the export' }, [
    me('The export has double rows, can you write something that fixes it?', ago(4)),
    it(ago(4, 0, -1), { text: 'This keeps the newest row for each email address and leaves the original alone.\n\n```python\nimport csv\n\nrows = {}\nwith open("export.csv", newline="") as f:\n    for row in csv.DictReader(f):\n        key = row["email"].strip().lower()\n        if key not in rows or row["updated"] > rows[key]["updated"]:\n            rows[key] = row\n\nwith open("clean.csv", "w", newline="") as f:\n    out = csv.DictWriter(f, fieldnames=next(iter(rows.values())).keys())\n    out.writeheader()\n    out.writerows(rows.values())\n```' }),
  ]),
  thread({ id: 'pepper-soup', agentId: 'pepper', title: 'Something with tomatoes' }, [
    me('A kilo of tomatoes that need to go today. No oven gloves, so nothing heavy', ago(0, 5)),
    it(ago(0, 5, -1), { calls: [act('make_image', 'Made a picture', { args: { prompt: PIC.soup }, files: [pic('soup')] })], text: `**Roasted tomato soup for two, 40 minutes.** Use a light tray and a folded towel.

1. Halve 1 kg tomatoes. Put them on a tray with 1 onion in wedges and 4 cloves of garlic.
2. Add 3 tbsp olive oil and 1 tsp salt. Roast at 200 °C for 30 minutes.
3. Blend with 300 ml stock. Taste, and add a pinch of sugar if it is sharp.
4. Basil on top, bread on the side.

What is left keeps for three days in the fridge.` }),
  ]),

  // Code
  code({ id: 'pourover', title: 'Pour-over timer for more cups', origin: 'iphone', branch: 'qowdi/more-cups', app: true }, [
    me('The timer only works for two cups. Let me pick one to four, and remember it.', ago(0, 0, 40)),
    it(ago(0, 0, 36), { text: 'I look at how the recipe is made first.', calls: [act('read_file', 'Read recipe.js', { args: { path: 'recipe.js' } }), act('read_file', 'Read app.js', { args: { path: 'app.js' } })] }, { text: 'The recipe can already handle any number of cups. Only the screen was fixed at two.', calls: [
      act('edit_file', 'Changed index.html', { args: { path: 'index.html' }, diff: { path: 'index.html', before: '      <h1>Pour-over</h1>\n    </header>\n', after: '      <h1>Pour-over</h1>\n      <div class="cups" role="group" aria-label="Cups">\n        <button type="button" data-step="-1" aria-label="One cup less">−</button>\n        <output id="cups">2 cups</output>\n        <button type="button" data-step="1" aria-label="One cup more">+</button>\n      </div>\n    </header>\n' } }),
      act('edit_file', 'Changed app.js', { args: { path: 'app.js' }, diff: { path: 'app.js', before: "const plan = recipe(2);\nlet started = 0;\n", after: "let cups = Number(localStorage.cups) || 2;\nlet plan = recipe(cups);\nlet started = 0;\n" } }),
      act('run_command', 'Ran the tests', { args: { command: 'node --test' }, result: 'Exit code 0\n✔ two cups use half a litre of water (0.6ms)\n✔ the first pour starts after the bloom (0.1ms)\nℹ tests 2\nℹ pass 2\nℹ fail 0' }),
      act('start_app', 'Started the app')] }, { text: 'You can now pick one to four cups at the top. The grams change with it, and your choice is still there tomorrow. The tests pass, and I checked it at phone width.' }),
  ]),
  code({ id: 'dark-mode', provider: 'claude', news: 'reply', title: 'Follow the dark mode of the phone', origin: 'web', branch: 'qowdi/dark-mode', pr: 'https://github.com/' }, [
    me('Make it follow dark mode', ago(1, 2)), it(ago(1, 2, -3), { calls: [act('edit_file', 'Changed style.css', { args: { path: 'style.css' } })], text: 'Done, with colours that stay readable in both. The pull request is open.' })]),
  code({ id: 'auto-run-1', title: '#14 Add a sound when the bloom is over', origin: 'automation', automation: 'auto-review', branch: 'qowdi/auto' }, [
    me('Review this pull request. Look for bugs, missing tests and things that are hard to read. Name the file and line, and keep it short.\n\nPull request #14 into main, from mira: Add a sound when the bloom is over', ago(0, 5)), it(ago(0, 5, -2), { calls: [act('read_file', 'Read app.js', { args: { path: 'app.js' } }), act('run_command', 'Ran the tests', { args: { command: 'node --test' }, result: 'Exit code 0\n✔ tests 2' })], text: 'One thing to change: the sound also plays when the timer is paused (`app.js`, line 41). The rest looks good.' })]),
  code({ id: 'invoices', provider: 'opencode', title: 'Why invoices round wrong', place: 'device', origin: 'mac', device: 'MacBook Air', deviceId: 'macbook', repo: '', cwd: '/Users/sam/Code/invoices', folder: '~/Code/invoices' }, [
    me('Totals are sometimes a cent off', ago(0, 7)), it(ago(0, 7, -4), { calls: [act('search_files', 'Searched for toFixed'), act('run_command', 'Ran the tests', { args: { command: 'npm test' }, result: 'Exit code 0\nall 48 tests passed' })], text: 'Each line was rounded before adding up. It now counts in cents and rounds once, at the end. I added a test with the invoice that was wrong.' })]),
  code({ id: 'backup', provider: 'codex', title: 'Nightly backup script', place: 'local', origin: 'terminal', repo: '', cwd: '/Users/sam/Code/backup', folder: '~/Code/backup' }, [
    me('Write a script that backs up my photos every night', ago(3, 1)), it(ago(3, 1, -5), { calls: [act('write_file', 'Made backup.sh')], text: 'It copies only what is new, and keeps the last 14 nights.' })]),
];
export const nextId = () => ++id;

// Tasks
export const schedules = [
  { id: 'w-tickets', agentId: 'robin', kind: 'watch', title: 'Low Lights, two tickets', prompt: 'Two seats together for the Low Lights concert in March, for no more than the original price.', rule: { kind: 'every', minutes: 30 }, when: 'Every 30 minutes', next: now + 11 * MIN, last: ago(0, 1), enabled: true, note: 'Two seats in row F, €44 each', outcome: 'news', until: now + 5 * DAY, nights: false, fails: 0, busy: false },
  { id: 'w-parcel', agentId: 'robin', kind: 'watch', title: 'The bookshelf that is on its way', prompt: 'Tell me when the delivery time changes.', rule: { kind: 'every', minutes: 120 }, when: 'Every 2 hours', next: now + 50 * MIN, last: ago(0, 1, 10), enabled: true, note: 'Still Friday between 13:00 and 15:00', outcome: '', until: now + 3 * DAY, nights: false, fails: 0, busy: false },
  { id: 'w-price', agentId: 'vera', kind: 'watch', title: 'Price of the espresso machine', prompt: 'Tell me when it drops under €400.', rule: { kind: 'daily', time: '10:00', days: [0, 1, 2, 3, 4, 5, 6] }, when: 'Every day at 10:00', next: clock(1, 10), last: clock(-1, 10), enabled: true, note: '€449 at the cheapest shop', outcome: '', until: 0, nights: false, fails: 0, busy: false },
  { id: 'w-morning', agentId: 'robin', kind: 'do', title: 'Morning overview', prompt: 'The weather, my appointments and one good thing.', rule: { kind: 'daily', time: '08:00', days: [1, 2, 3, 4, 5] }, when: 'Weekdays at 8:00', next: clock(1, 8), last: clock(0, 8), enabled: true, note: '', outcome: '', until: 0, nights: false, fails: 0, busy: false },
  { id: 'w-dinner', agentId: 'pepper', kind: 'do', title: 'Dinner ideas for the week', prompt: 'Five simple dinners and one shopping list.', rule: { kind: 'daily', time: '17:00', days: [0] }, when: 'Sundays at 17:00', next: clock(3, 17), last: clock(-4, 17), enabled: true, note: '', outcome: '', until: 0, nights: false, fails: 0, busy: false },
];
export const feed = [
  { id: 'f1', agentId: 'robin', threadId: 'robin-first', scheduleId: 'w-tickets', title: 'Two tickets for Low Lights', body: 'Row F, next to each other, €44 each. That is the original price.', seen: false, need: false, created: ago(0, 1) },
  { id: 'f2', agentId: 'robin', threadId: '', scheduleId: 'w-morning', title: 'Good morning, Sam', body: 'Dry until four, then rain, so take a coat if you cycle home. Standup is at 9:15 and lunch with Mira at 13:00. The library has the book you were waiting for.', seen: true, need: false, created: clock(0, 8) < now ? clock(0, 8) : clock(-1, 8) },
  { id: 'f3', agentId: 'vera', threadId: 'vera-pumps', scheduleId: '', title: 'The heat pump subsidy changes soon', body: 'You asked about a hybrid last week. Requests for the current amount close at the end of the month.', seen: true, need: false, created: ago(1, 3) },
];
export const automations = [
  { id: 'auto-review', title: 'Review pull requests', repo: 'sam-demo/pourover', base: 'main', prompt: 'Review this pull request. Look for bugs, missing tests and things that are hard to read. Name the file and line, and keep it short.', trigger: { kind: 'pull' }, when: 'When a pull request opens', pr: false, reply: true, enabled: true, next: null, last: ago(0, 5), outcome: 'done', note: '', problem: '', busy: false, waiting: 0, runs: [{ id: 'auto-run-1', title: '#14 Add a sound when the bloom is over', created: ago(0, 5), pr: '', busy: false, outcome: 'done', text: 'One thing to change: the sound also plays when the timer is paused (app.js, line 41). The rest looks good.' }] },
  { id: 'auto-deps', title: 'Update dependencies', repo: 'sam-demo/website', base: 'main', prompt: 'Update the dependencies that have a newer minor or patch version, and run the tests. Leave out what breaks them.', trigger: { kind: 'time', rule: { kind: 'daily', time: '07:00', days: [1] } }, when: 'Mondays at 7:00', pr: true, reply: false, enabled: true, next: clock(4, 7), last: clock(-3, 7), outcome: 'nothing', note: '', problem: '', busy: false, waiting: 0, runs: [] },
];
export const goals = [{ id: 'g1', agentId: 'vera', threadId: 'vera-pumps', title: 'Compare three quotes for the heat pump', status: 'working', note: 'Two are in, waiting for the third', updated: ago(0, 3) }];

export const projects = [{ id: 'house', name: 'The new house', instructions: 'We move in May. Two adults, one cat. Give sizes in centimetres.', updated: ago(2), files: [{ id: 'lease-pdf', name: 'Lease.pdf', mime: 'application/pdf', size: 184_000 }, { id: 'plan-pdf', name: 'Floor plan.pdf', mime: 'application/pdf', size: 912_000 }] }, { id: 'band', name: 'Band', instructions: '', updated: ago(6), files: [] }];
export const vault = { robin: [{ id: 'v1', kind: 'card', name: 'Shopping card', site: '', hint: '•••• 4242', code: false, created: Date.now() - 20 * 864e5, used: Date.now() - 3 * 864e5 }, { id: 'v2', kind: 'login', name: 'Library', site: 'library.example', hint: 'sam@example.com', code: true, created: Date.now() - 40 * 864e5, used: Date.now() - 864e5 }],
  pepper: [{ id: 'v3', kind: 'login', name: 'Thymebook', site: 'thymebook.example', hint: 'sam@example.com', code: false, created: ago(0, 4, 54), used: ago(0, 4, 49) }] };
export const mailboxes = [
  { id: 'mb-here', kind: 'domain', provider: '', name: 'agents.example.com', address: 'agents.example.com', enabled: true, sends: true, checked: ago(0, 0, 6), problem: '', agents: [{ agent: 'Otto' }], user: '', sender: '', imap: null, smtp: null, smtpUser: '', here: here({ forward: true, ready: true, proven: ago(0, 1) }) },
  { id: 'mb-own', kind: 'domain', provider: '', name: 'pourover.example', address: 'pourover.example', enabled: true, sends: true, checked: ago(0, 0, 12), problem: '', agents: [{ agent: 'Vera' }], smtp: ['smtp.mx.cloudflare.net', 465], worker: 'export default {\n  async email(message) { /* the demo has no address to hand mail to */ },\n};\n' },
  { id: 'mb-mail', kind: 'imap', provider: 'fastmail', name: 'Personal', address: 'sam@example.com', enabled: true, sends: true, checked: ago(0, 0, 1), problem: '', agents: [{ agent: 'Robin' }], user: 'sam@example.com', sender: '' },
];
export const mail = [
  { id: 'ml3', mailboxId: 'mb-here', agentId: 'otto', agent: 'Otto', kind: 'domain', mailbox: 'agents.example.com', address: 'otto@example.com', own: 'otto@example.com', prompt: 'Answer questions about the website. Put bugs on the board.', watch: true, reply: false, enabled: true, sends: true, problem: '', last: { status: 'done', note: '', created: ago(0, 1), sender: '' } },
  { id: 'ml1', mailboxId: 'mb-mail', agentId: 'robin', agent: 'Robin', kind: 'imap', mailbox: 'Personal', address: 'sam@example.com', own: '', prompt: 'Tell me about invoices, appointments and anything from school. Leave the rest.', watch: true, reply: false, enabled: true, sends: true, problem: '', last: { status: 'done', note: '', created: ago(0, 2), sender: '' } },
  { id: 'ml2', mailboxId: 'mb-own', agentId: 'vera', agent: 'Vera', kind: 'domain', mailbox: 'pourover.example', address: 'vera@pourover.example', own: 'vera@pourover.example', prompt: 'Answer questions about the app. Send bugs to me with a short summary.', watch: true, reply: true, enabled: true, sends: true, problem: '', last: { status: 'nothing', note: '', created: ago(0, 0, 12), sender: '' } },
];
const fact = (id, text, kind, days, o = {}) => ({ id, text, kind, subject: '', pinned: false, until: null, over: false, created: ago(days, 3), from: null, before: [], ...o }); const chat = (id, title) => ({ from: { id, title } });
export const memories = { plain: [fact('m1', 'Lives in Utrecht, close to the station', 'about', 2, { pinned: true, ...chat('bike-to-work', 'A bike for a flat city'), before: [{ text: 'Lives in Amsterdam', ended: ago(2, 3) }] }), fact('m2', 'Cycles seven kilometres to work', 'about', 2, chat('bike-to-work', 'A bike for a flat city')), fact('m3', 'Prefers metric units', 'preference', 41), fact('m4', 'Writes in British English', 'preference', 38), fact('m5', 'Wants the short answer first and the details after it', 'howto', 12), fact('m6', 'Sister Noor marries Ben in June', 'event', 9)],
  robin: [fact('m7', 'Cycles to work on Tuesdays and Thursdays', 'about', 5), fact('m8', 'Sister Noor marries Ben in June', 'event', 9, chat('robin-first', 'Concert tickets')), fact('m9', 'Likes short answers in the morning', 'howto', 20)], vera: [fact('m10', 'Lives in a house from 1985 with a 14 year old boiler', 'about', 3, chat('vera-pumps', 'Heat pump, yes or no')), fact('m11', 'Wants sources with every number', 'howto', 16)],
  otto: [fact('m12', 'Uses plain JavaScript without a framework', 'preference', 8, chat('otto-csv', 'Clean up the export'))], pepper: [fact('m13', 'Does not like coriander', 'preference', 4, chat('pepper-soup', 'Something with tomatoes')), fact('m14', 'Cooks for two', 'about', 30)] };
export const connectors = [
  { id: 'calendar', name: 'Calendar', url: 'https://calendar.example.com/mcp', enabled: true, free: [], tools: [{ name: 'calendar_find', read: true }, { name: 'calendar_change', read: false }] },
  { id: 'notes', name: 'Notes', url: 'https://notes.example.com/mcp', enabled: true, free: [], tools: [{ name: 'notes_search', read: true }, { name: 'notes_add', read: false }] },
];
export const sessions = [{ id: 's1', label: 'This browser', seen: now, current: true }, { id: 's2', label: 'iPhone', seen: ago(0, 0, 40), current: false }, { id: 's3', label: 'MacBook Air', seen: ago(0, 7), current: false }];

// The API side
export const keys = [{ id: 'k1', name: 'Home dashboard', prefix: 'qw-7f2a', created: ago(40), used: ago(0, 0, 8) }, { id: 'k2', name: 'Notes script', prefix: 'qw-b81c', created: ago(12), used: ago(1) }];
const wave = (i) => Math.round(42 + 26 * Math.sin(i * 1.7) + 15 * Math.sin(i * .6) + i);
export const usage = (n) => ({
  days: Array.from({ length: n }, (_, i) => { const r = Math.max(4, wave(i)); return { day: new Date(now - (n - 1 - i) * DAY).toISOString().slice(0, 10), requests: r, tokens: r * 1480, cost: 0 }; }),
  models: [{ model: 'Gemma 4 12B', engine: 'local', kind: 'chat', requests: 31 * n, input: 41_000 * n, output: 12_400 * n, cost: 0 }, { model: 'EmbeddingGemma', engine: 'local', kind: 'embedding', requests: 9 * n, input: 8200 * n, output: 0, cost: 0 }, { model: 'FLUX.2 klein', engine: 'local', kind: 'image', requests: 2 * n, input: 0, output: 0, cost: 0 }], log: [],
});
const V1 = [['/v1/responses', 'gemma-4-12b', 612, 184, 2140], ['/v1/chat/completions', 'gemma-4-12b', 1480, 92, 1630], ['/v1/embeddings', 'embeddinggemma', 820, 0, 88], ['/v1/images/generations', 'flux-2-klein', 0, 0, 9400], ['/v1/audio/transcriptions', 'parakeet', 0, 0, 410], ['/v1/responses', 'gemma-4-12b', 204, 377, 4010]];
export const logs = Array.from({ length: 36 }, (_, i) => { const [path, model, input, output, ms] = V1[(i * 5 + (i >> 2)) % V1.length]; const bad = i === 7; return { id: 900 - i, method: 'POST', path, status: bad ? 429 : 200, model, key_name: i % 3 ? 'Home dashboard' : 'Notes script', input: bad || !input ? 0 : input + i * 7, output: bad ? 0 : output, ms: bad ? 3 : ms + (i * 37) % 300, error: bad ? 'Too many requests for this key. Try again in a minute.' : '', created: now - i * 9 * MIN }; });
const sec = (d) => Math.round(ago(d) / 1000);
export const v1 = {
  models: [['gemma-4-12b', 'chat'], ['flux-2-klein', 'image'], ['omnivoice', 'speech'], ['parakeet', 'transcribe'], ['embeddinggemma', 'embedding']].map(([x, kind]) => ({ id: x, object: 'model', kind, owned_by: 'local' })),
  files: [{ id: 'file-manual', filename: 'boiler-manual.pdf', bytes: 2_140_000, purpose: 'user_data', created_at: sec(3) }, { id: 'file-recipes', filename: 'recipes.md', bytes: 48_200, purpose: 'user_data', created_at: sec(9) }, { id: 'file-batch', filename: 'labels.jsonl', bytes: 19_400, purpose: 'batch', created_at: sec(1) }],
  stores: [{ id: 'vs-home', name: 'Everything about the house', status: 'completed', file_counts: { total: 2, completed: 2, failed: 0, in_progress: 0 }, usage_bytes: 690_000, created_at: sec(3) }],
  batches: [{ id: 'batch-labels', input_file_id: 'file-batch', endpoint: '/v1/responses', status: 'completed', created_at: sec(1), completed_at: sec(1) + 1260, request_counts: { total: 120, completed: 120, failed: 0 }, output_file_id: 'file-recipes' }],
};
export const audit = [['calendar_find', 'read', 'Looked at Thursday', 'done', 'robin-now', 'Robin', 12], ['run_command', 'run', 'node --test', 'done', 'pourover', 'Qowdi', 37], ['web_read', 'read', 'Read the energy advice page', 'done', 'vera-pumps', 'Vera', 1440], ['run_command', 'run', 'rm -rf build', 'declined', 'invoices', 'Qowdi', 430]].map(([tool, access, title, st, threadId, who, m], i) => ({ id: 50 - i, tool, access, title, status: st, created: now - m * MIN, threadId, agent: who }));
export const LIVE = [{ id: 'openai/gpt-realtime-2.1-mini', name: 'OpenAI: GPT Realtime 2.1 Mini', price: { input: 10, output: 20 } }, { id: 'x-ai/grok-voice', name: 'xAI: Grok Voice', price: { minute: 0.08 } }];
