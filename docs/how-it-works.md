# How it works

One Node.js server does the work. The web app, the phone, the Mac app and the terminal are all clients of it.

```mermaid
flowchart LR
  Web[Browser and phone] --> Server
  Mac[Mac and iPhone app] --> Server
  CLI[Terminal] --> Server
  Tools[Your own tools] -- /v1 --> Server
  Server --> DB[(SQLite)]
  Server --> Browser[Agent browser]
  Server --> Switch{Engine}
  Switch --> Local[Local models]
  Switch --> OR[OpenRouter]
```

| Part | Files |
| --- | --- |
| Web server, sign-in, live updates | `server/http.js`, `auth.js`, `api.js`, `bus.js` |
| Agents: one turn, tools, permissions | `server/agent.js`, `tools.js` |
| Models: start, stop, switch | `server/engine.js`, `provider.js`, `setup.js` |
| Agent browser | `server/browser.js`, `net.js` |
| Project files and commands | `server/files.js`, `shell.js` |
| Watching, plans, goals and notifications | `server/watching.js`, `schedule.js`, `push.js` |
| MCP servers | `server/mcp.js` |
| Sessions on the server and pull requests | `server/cloud.js` |
| The vault: sealing, filling in, wiping from results | `server/vault.js` |
| Mail: looking in a mailbox, reading, sending | `server/mail.js` |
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

## Models and memory

Local models start when they are needed and stop when they are idle, so your computer gets its memory back. A picture needs a lot of memory, so the chat model makes room for it first.

## The design

The companion is the only colour in the room. Everything else uses the system font and plain black, white and grey, so the colour always tells you who you are talking to.
