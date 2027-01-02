# How it works

One Node.js server does the work. The web app, the phone, the Mac app and the terminal are all clients of it.

```mermaid
flowchart LR
  Web[Browser and phone] --> Server
  Mac[Mac and iPhone app] --> Server
  CLI[Terminal] --> Server
  Tools[Your own tools] -- /v1 --> Server
  Server --> DB[(SQLite)]
  Server --> Browser[Browsers of you and your agents]
  Server --> Switch{Engine}
  Switch --> Local[Local models]
  Switch --> OR[OpenRouter]
  Switch --> Venice[Venice]
```

| Part | Files |
| --- | --- |
| Web server, sign-in, live updates | `server/http.js`, `auth.js`, `api.js`, `bus.js` |
| Agents: one turn, tools, permissions | `server/agent.js`, `tools.js` |
| Models: start, stop, switch | `server/engine.js`, `provider.js`, `setup.js` |
| Companies that run models: keys, model lists, Venice | `server/services.js`, `venice.js` |
| Pictures: the queue, what each model can do, versions, thumbnails | `server/studio.js`, `web/src/studio` |
| Agent browser | `server/browser.js`, `net.js` |
| Browser panel and your own tabs | `server/tabs.js`, `web/src/Browser.jsx` |
| Project files and commands | `server/files.js`, `shell.js` |
| Tasks: work in the background, plans, things to keep an eye on, notifications | `server/tasks.js`, `watching.js`, `schedule.js`, `push.js` |
| Agents that work together, and agents that make agents | `server/team.js`, `agents.js` |
| Server access: files anywhere, commands without a fence, and the screen of a Mac | `server/desk.js`, `desk-mac.js` |
| The files of an agent | `server/agentfiles.js` |
| Calls: with the agent's own model between dictation and a voice, or one live model that does it all | `server/live.js`, `web/src/talk.js`, `web/src/voice.js`, `web/src/Call.jsx`, `web/src/Live.jsx` |
| Themes: names, colours and shape | `web/src/themes.js`, `skins.css` |
| Board | `server/board.js` |
| Calendar: events and reminders, told by the clock of the server without a model, at most once. Work for agents in it is an ordinary plan | `server/calendar.js`, `dates.js` |
| Pages: Markdown, with every change kept as a version. A save names the version it came from, and server and browser merge texts in the same way | `server/pages.js`, `merge.js`, `web/src/pages/` |
| The garden: one saved game per user in `kv`. A save names the version it came from, and the browser merges when another device saved in between | `server/garden.js`, `web/src/garden/` |
| Which provider and model does each job, and the local models you have | `server/uses.js`, `choose.js`, `library.js` |
| The tools of Qowdi for Claude, Codex and OpenCode | `server/door.js` |
| Pictures with the Codex on this computer | `server/codexpaint.js` |
| Who works, who needs you, and how full a chat is. That last one is an estimate from the length of the text, set by what the model counted last; Claude, Codex and OpenCode tell it themselves | `server/news.js`, `context.js` |
| MCP servers | `server/mcp.js` |
| Sessions on the server and pull requests | `server/cloud.js` |
| The vault: sealing, filling in, wiping from results | `server/vault.js` |
| Making an account: the steps, keeping what a page shows, waiting for a code, handing over to you | `server/accounts.js` |
| Mail: looking in a mailbox, reading, sending | `server/mail.js` |
| Mail for a domain on this server: receiving, checking who sent it, sending, the DNS records | `server/post.js` |
| Mailboxes: which agent has which, and starting it when mail comes in | `server/mailboxes.js` |
| Automations: asks GitHub every minute what is new | `server/automations.js` |
| Text from PDF and Office files | `server/documents.js` |
| The API under `/v1` | `server/platform.js` |
| Phone access at home | `server/lan.js` |
| The backup every night, and going back to one | `server/backup.js` |
| Web app | `web/src` |
| Terminal app, in Go | `cli` |
| Installing and renewing the server | `cli/host.go`, `server/release.js` |
| Mac and iPhone app | `apple` |

## One turn

1. The message is saved, and the agent gets its instructions, memories and recent chat.
2. The model answers, or asks for a tool.
3. A tool that only looks runs at once. A tool that changes something waits for your answer.
4. The result goes back to the model, until it has an answer. Every step is kept, so a restart loses nothing.

## Work in the background

A long task is a conversation of its own, with its own steps and limits: two hours, 150 steps, three at the same time, and one at a time with local models. Your own chats always go first. The task reports in the chat it came from when it is done, stuck or needs your okay, and you can send it a message, stop it or start it again. After a restart it goes on from the last saved step.

Agents can also ask each other for help, or hand a task over. A request becomes a task of the other agent. The one who asked can go on or wait, and waiting does not keep the model busy. The answer comes back once, also when it went wrong or was stopped. You can read along, say something, or stop it. Chains are at most three agents deep, and the number of messages is limited.

On the board, a card that lands in a column where agents pick up cards becomes such a task. The card moves along with the work, and what the agent found is in its comments.

## Models and memory

One provider answers everything, and Advanced lets you choose per part. An agent's own choice comes first, then the choice for that part, then the provider in Settings. Claude, Codex and OpenCode can be that provider too, also for agents. OpenCode on another computer can chat, but it can not use the tools of Qowdi.

Local models start when they are needed and stop when they are idle, so your computer gets its memory back. A picture needs a lot of memory, so the chat model makes room for it first.

With few memories, all of them go along. With many, a short profile always goes along, and the facts that fit your message come with it. When a chat is quiet, Qowdi can pick out new ones. A changed fact replaces the old one, and you can go back.

A picture is a job in the database, so it goes on when you leave the page. After a restart, a job that was being made says so and waits for you to try again. It never starts by itself, because it could be paid twice.

## The design

The companion is the only colour in the room. Everything else uses the system font and plain black, white and grey, so the colour always tells you who you are talking to.

A face is a small description, never a picture or code: a kind, a shape, colours and eyes. The server keeps only what it knows. There are three kinds: Lobe, OpenBot and Advanced. The choice in Settings, Appearance only decides which maker opens, so the agents you have keep their faces. An avatar of your own is drawn by your chat model as one outline and two eyes, and the server checks it before it is kept.
