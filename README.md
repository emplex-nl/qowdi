# Qowdi

**The agent that stays at home.** AI companions, a coding agent and an API platform, all running on your own computer.

You chat with it, call it, let it browse, have it make pictures, give it work for later, and let it code in your projects. It runs on free models on your own machine. If your computer is too small for that, one switch makes it use [OpenRouter](https://openrouter.ai) instead.

[Website](https://qowdi.emplex.nl) · [Try the demo](https://qowdi-demo.emplex.nl), with made-up data and no model behind it

![A chat with Robin](docs/images/chat.png)

## What it does

- **Companions.** Make agents with a name, a face, a voice and a job. Choose the style of their faces in Settings, Appearance: Lobe, OpenBot or Advanced, where you can also have your own drawn. They remember what matters and find it when it fits your message. You can read, change and delete every memory.
- **Voice.** Call an agent and interrupt it when you like, or let it read an answer aloud.
- **A browser next to the chat.** A link in any chat opens beside it, in a browser of your own: click, type, scroll and use tabs as you are used to. Agents look things up in their own browser. You can take over, for example to sign in. On a Mac they read in [Lightpanda](https://github.com/lightpanda-io/browser), a small browser that needs far less memory, and switch to Chromium when a page needs more.
- **Pictures.** Describe one and choose the model, shape and details it offers. Change a picture with words, or brush over just one part. Extend, enlarge, crop and adjust it. Every version stays. Codex can make and change pictures too, with your own ChatGPT sign-in and without an API key.
- **Work in the background.** Mention a parcel or a price and it keeps an eye on it. Goals, reminders and daily plans too, with a notification when something needs you.
- **Code on your Mac.** Point an agent at a project folder. It works right there, with your own shell and tools, and shows each change before it makes it.
![Coding with a change to approve](docs/images/code.png)

- **Code on your server.** Name a GitHub repository. The agent works on its own copy in a sandbox and ends in a pull request.
- **A vault for each agent.** Logins, cards and keys it can use without ever seeing them. Each one works on its own site only, and paying always asks you first.
- **Makes accounts for you.** “Make an account for me at X”: the agent opens the sign-up page, makes a strong password it never sees, confirms the address and signs in to check. A captcha or phone check is handed to you with one button. Without a mailbox it asks you for the code.
- **Mailboxes.** Give an agent a mailbox: Gmail, iCloud, Zoho, Fastmail, Yahoo, any IMAP server, an MCP server, or an address on your own domain. For a domain, Qowdi can [receive and send the mail itself](docs/mail-on-your-server.md), next to the mail server you already have. Read its mail next to the chat. It starts when mail comes in, tells you what matters and writes back when you allow it.
- **Automations.** Coding tasks that start by themselves: at set times, on a push, a pull request, an issue, failed checks or a release.
- **One list of sessions.** Start on the phone, go on in the terminal. Every session shows where it runs and where it was started.
- **Projects.** Chats, files and instructions that belong together.
- **Tasks.** Agents work on long jobs in the background, next to the chat. You see what they do, answer when they are stuck, and can stop them.
- **Agents that work together.** They ask each other for help, hand over work, and can make a new agent when you ask for one. Each keeps its own files.
- **You always know who needs you.** The sidebar shows who is working, who waits for you and what you have not read.
- **Call any agent.** It answers with its own model, also a local one, and you can talk over it. If you want, choose a model that hears and speaks in one go, through OpenRouter.
- **Themes.** Fourteen light and fourteen dark ones, such as Tokyo Night, Catppuccin, Material and Nord.
- **Diagrams, context and details (plugins).** Mermaid diagrams in the chat, and how full a chat is, what it read and what it took.
- **A board (plugin).** Your own columns, and who picks up what.
- **Paying is your call.** An agent asks before every payment. You can switch that off for one agent.
- **Server access, if you want it.** One switch gives one agent the whole computer that runs Qowdi: all files, any command and, on a Mac, the screen, mouse and keyboard. Off by default; read [what that means](SECURITY.md) first.
- **A calendar (plugin).** Your events and reminders next to everything your agents do. Give an agent a task on a date, and import or export .ics files.
- **Pages (plugin).** Documents you write together with your agents. They save by themselves, you see what an agent changed, and you can undo it.
- **Garden (plugin).** A small pixel garden where your agents live. Grow, fish, collect and decorate, and see who is working or needs you.
- **Deep research.** Several searches, the sources read in full, and an answer with links.
- **Small apps.** Ask for a small app or web page and try it next to the chat.
- **MCP.** Connect any MCP server, the common standard for connecting AI to other apps.
- **An API platform.** Keys, usage, a playground and docs. It speaks the OpenAI format, so existing tools work with it.
- **Everywhere.** In the browser, on your phone, as a Mac app and in the terminal.

Agents ask before they click, type, change files or run something. You decide per agent how much freedom it gets, and *Settings, Log* shows everything afterwards.

## Install

On a Mac or on Linux, paste this in a terminal:

```sh
curl -fsSL https://qowdi.emplex.nl/install.sh | sh
```

It puts one program in `~/.local/bin`, checks the download and starts it. You then choose:

- **Host.** The server installs itself, starts by itself and opens in your browser. The rest happens there, step by step: your account, the models, your phone.
- **Connect.** Sign in to a server you already have.

`qowdi host` does the first one directly. `qowdi host remove` takes the server away again and leaves your data. New versions install themselves, and a restart starts using them.

### Which models fit your computer?

| Your computer | Use | What you download |
| --- | --- | --- |
| Mac with an M chip, 24 GB memory or more | Local models | about 30 GB |
| Mac with an M chip, 16 GB memory | Smaller local models | about 13 GB |
| Anything else | OpenRouter | nothing |

Setup looks at your computer and suggests one. You can switch at any time in Settings. Qowdi always leaves 20 GB of your disk free, and you can change that number.

With [OpenRouter](https://openrouter.ai) your messages go to the company that runs the model, and you pay that company for what you use. Give the key a spending limit. [Venice](https://venice.ai) works the same way with its own key, for chat, pictures, speaking and listening. With local models your messages stay on your computer, apart from what an agent looks up on the web.

**Tested on:** Apple Silicon Macs, every day. The Linux version is built and its programs are checked, but nobody has run a server on Linux day to day yet. Local pictures and the sandbox for sessions on the server exist on the Mac only. There is no Windows version.

## On your phone

Open **Settings, Account** and let your phone in. You also set your own picture there. Then pick one:

- **Quickest:** open the address shown there on your phone. It warns you once, because your computer made its own certificate. Compare the fingerprint before you accept.
- **Best, also away from home:** install [Tailscale](https://tailscale.com) on both devices and run `tailscale serve --bg 4747`, then `qowdi host add your-computer.your-tailnet.ts.net`. Open that address on the phone and choose *Add to Home Screen*. Now it looks like an app and can send notifications.
- **With a domain of your own:** point a tunnel, such as Cloudflare Tunnel, at `http://127.0.0.1:4747` and run `qowdi host add qowdi.example.com`. Apps you make open at the address of the computer with a port, which works on your own network. To see them everywhere, point `*.qowdi.example.com` at the same tunnel and run `qowdi host preview '*.qowdi.example.com'`: every session then gets a name of its own, such as `3f9c0a7be2d1.qowdi.example.com`. Your certificate has to cover that name. Cloudflare's free one only goes one level deep, so there you need its Advanced Certificate Manager, or a few fixed names such as `qowdi-app1.example.com`, each added with the same command. An app never gets the name of Qowdi itself, and only opens from Qowdi.
- **The iPhone app:** it is in this repository and not in the App Store yet. [apple/README.md](apple/README.md) shows how to put it on your own phone with Xcode.

<img src="docs/images/phone.png" alt="Qowdi on a phone" width="300">

## In the terminal

Start `qowdi` in a project folder and you get the coding agent. Anywhere else you get a chat.

```sh
qowdi "Fix the failing test"                # start with a task
qowdi code --cloud owner/repo "Add a test"  # in a sandbox on your server, ends in a pull request
qowdi -c                                    # go on with the last conversation
qowdi -p "Name three rivers"                # answer once, for scripts
qowdi settings                              # models, MCP, memory, agents, keys and the rest
qowdi sessions                              # every session, from any device
qowdi remote ~/Projects/shop                # code in this folder from your phone
```

Type `/` inside for every command, and `@` to name a file.

Sessions on the server run on the computer that runs Qowdi, in a copy of the repository that is fenced off from your own files. To open pull requests, add a fine-grained GitHub token under **Settings, GitHub**, with write access to Contents and Pull requests. The agent never sees the token.

## With Claude, Codex or OpenCode

Choose one in Settings and it answers everywhere, or choose one for a single agent. The agent keeps its own instructions, memory and tools. OpenCode gets those tools only on your server.

Do you have Claude Code, Codex or OpenCode on your server, or on a computer that runs Qowdi? Then a new code session lets you choose between them, OpenRouter and your own models: first who does the work, then whether it runs on your computer or on the server. In the terminal it is `qowdi code --with codex`.

They can also answer your chats. Choose the usual one under **Settings, Models**, with the model and how long it thinks, or with `qowdi engine claude opus`. They use the account you signed in with there. Mail, automations and watching always use a local, OpenRouter or Venice model, because others can write that text.

## In your editor

Qowdi speaks the [Agent Client Protocol](https://agentclientprotocol.com). In Zed, add this to `settings.json`:

```json
{ "agent_servers": { "Qowdi": { "type": "custom", "command": "qowdi", "args": ["acp"], "env": {} } } }
```

In JetBrains, put the same thing without `type` in `~/.jetbrains/acp.json`. If the editor cannot find `qowdi`, write the full path, which `which qowdi` shows.

## Use it as an API

Open **API** under the three dots, make a key, and point any OpenAI SDK at your own address:

```js
import OpenAI from 'openai';
const client = new OpenAI({ baseURL: 'http://localhost:4747/v1', apiKey: process.env.QOWDI_KEY });
const answer = await client.responses.create({ model: 'qowdi', input: 'Hello' });
console.log(answer.output_text);
```

| | Endpoints under `/v1` |
|---|---|
| Text | `responses`, `conversations`, `chat/completions`, `completions` |
| Images | `images/generations`, `images/edits`, `images/variations` |
| Audio | `audio/speech`, `audio/transcriptions`, `audio/translations` |
| Search | `embeddings`, `vector_stores` |
| Files and jobs | `files`, `uploads`, `batches` |
| More | `moderations`, `models` |

Responses can use web search, file search, image generation, MCP servers and your own functions. Examples in Python, JavaScript and cURL are under **API, Docs**. Each key can have a limit on requests a minute and tokens a day.

Good to know:

- A model name Qowdi does not know, such as `gpt-5`, runs on your own model.
- File search needs a small extra model. Settings, Models installs it.
- Moderation is the chat model's opinion, not a dedicated filter.
- Images and chat share the memory, so they take turns.
- Settings, Models, Memory decides how much the chat model may hold on to: always ready, free after ten minutes, or about a third of the memory at half the speed.
- Not available: realtime, fine-tuning, video, code interpreter and containers, computer use, evals, assistants, the admin API, WebP output, token numbers as input, and times per word. These answer with a clear error.

## What does it cost?

The software is free. The computer is the investment. In December 2026 Apple sells the Mac mini M6 from $899 (€1,069) with 16 GB of memory, and for $1,299 (€1,509) with 24 GB and 512 GB of storage. Claude costs $20 a month for Pro, $100 for Max and $200 for Ultra.

Be fair to yourself in that comparison: the biggest models in a paid plan are smarter than what fits in a Mac mini. What you get here is privacy, no message limits, and something that is yours.

## Your data

Everything lives in `~/.qowdi`: chats, files, models and settings. Every night Qowdi copies its database to `backups` in that folder and keeps the newest seven, so a chat you delete is really gone after a week. `qowdi restore` on that computer shows them and goes back to one. They are on the same disk, so also include the folder in Time Machine or another backup: that has your files and settings too. Delete it and everything is gone. There is no tracking and no account with us.

How it is protected, and what the limits are, is in [SECURITY.md](SECURITY.md).

## Models

| Job | Local | OpenRouter |
| --- | --- | --- |
| Chat, code and seeing pictures | Gemma 4 26B or Gemma 4 E4B | Qwen4 35B A3B |
| Pictures | ERNIE Image Turbo, or FLUX.2 klein 4B on smaller computers and for changes | FLUX.3 klein |
| Speaking | OmniVoice | Voxtral Mini TTS |
| Listening | Cohere Transcribe 2 nano | Voxtral Mini Transcribe |

Settings, Models, Get more adds any GGUF chat model from Hugging Face, and lets you switch. With Advanced on, chats, code, agents, pictures and voice can each have their own provider and model, also per agent. Each model has its own licence, so check it before you use one for business.

## Work on it

You need [Node.js](https://nodejs.org) 22.13 or newer, [Go](https://go.dev) 1.27 or newer and [Git](https://git-scm.com).

```sh
npm install
npm run build    # the web app and the terminal app
npm start        # the server, on http://localhost:4747
npm run dev      # the web app with live reload, next to it
npm run check    # tests, build and a scan for secrets
npm run release  # everything a release needs, in build/release
```

[docs/how-it-works.md](docs/how-it-works.md) explains the parts. MIT licence. [THIRD-PARTY.md](THIRD-PARTY.md) names the work of others in the code.

The themes use the palettes of Tokyo Night (Apache 2.0) and Catppuccin, Material Theme, Nord, Gruvbox, Rosé Pine, Dracula, Solarized, GitHub Primer, Everforest, Kanagawa, Atom One, Night Owl and Flexoki (MIT), with some tones made darker or lighter so text stays readable.

Made by [Emplex](https://emplex.nl). Not connected to Meta, OpenAI, Anthropic, Apple or OpenRouter.
