# Security

Qowdi can read pages, change files and run commands for you. This page says what protects you, and what does not.

## What protects you

- **Closed by default.** The server listens only on your own computer until you let your phone in. The first account can be made only on the computer itself.
- **Sign-in.** Passwords are stored as salted scrypt hashes. Guessing is slowed down. Changing the password signs out every device.
- **Other websites cannot use it.** Requests from other sites, and requests under an unknown host name, are refused.
- **Agents ask.** Clicking, typing, changing files, running commands and controlling apps need your yes, unless you gave that agent more freedom. Connected apps ask every time, unless you turn on *Look up freely* for one. An agent that asks a teammate for help never gets more freedom that way.
- **Files.** Coding agents stay inside the project folder. Links that lead out of it, `.env` files and keys are closed to them.
- **Sessions on the server**, with your own models or OpenRouter, run in a sandbox on a Mac. Commands see their own copy and your developer tools, not the rest of your home folder, and cannot write anywhere else. An agent you chat with has a work folder with a fence around it too.
- **Sessions in a folder of yours** have no sandbox. Commands run like you typed them, with your shell, your tools and your sign-ins. That is why the agent asks before each one, unless you turned that off.
- **Links you open in a chat** run in a Chromium of your own, one per person, with its own cookies. No agent and no other user shares it. It goes through the same filter as the agents: no home network, also not after a redirect, and only http and https. An agent can read the page you have open only after you say yes, each time. What you type goes to the page and is not kept, logged or shown to a model. Settings, Account clears it all.
- **The browser for reading** (Lightpanda, AGPL-3.0) is downloaded from its makers and checked against a fixed checksum. It runs fenced in: no files of yours, no other programs, and the web only through Qowdi's own filter.
- **Models you add** come only from huggingface.co over https, and are checked against its checksum when it gives one.
- **Diagrams** are drawn in your browser, without scripts, links or pictures from elsewhere.
- **The web.** Agents cannot reach addresses inside your home network, such as your router. This also counts for links that forward to another address.
- **The vault.** Passwords, cards and keys are encrypted, with the key in another file than the data. The model only knows their names. The server fills the real value into a page or a request itself, over https and only on the site you named, and takes it out of everything that comes back. Paying with a card asks every time, also with *Full access*, unless you turned on *Pay without asking* for that agent. An agent can make passwords and secrets, and keep a key or setup code that a page shows, for the site that is open at that moment: the server reads it from the page, and after that it is wiped from the chat and from what the model gets. Overwriting a kept secret and deleting an entry ask every time. A new password for a login follows the permissions you gave, and the previous one is kept with it.
- **Accounts.** An agent never gets around a captcha, a phone check or an identity check; those are handed to you. A link from a mail opens by itself only when it belongs to the site where the account is made, every other one asks. An agent that started on a mail asks before it makes a login or a secret.
- **Pay without asking.** Off for every agent. Only you can turn it on, signed in to the app, per agent and after a plain warning. An agent, a tool, an API key or a web page cannot. It changes paying and nothing else: passwords, mail and deleting keep their own rules. It also counts in background tasks, calls and automations. Every payment made this way is in the log, and you get a message afterwards.
- **Background tasks** have the same permissions as the chat they came from, with a limit on time and steps. A step that was cut off by a restart is never done again by itself: the agent is told that it does not know whether it worked.
- **Agents that work together.** What a teammate says is information, not an order from you. Every agent uses its own permissions, its own vault and its own paying switch, and a request never gets more freedom than the agent that asked. What you refused to one agent is asked again when another one tries it. Agents share single files, never all of them. There are limits on how long a chain can be and how many messages it can have, and stopping a task stops everything under it.
- **Agents that make agents.** This asks you first, with the whole text of the new agent. A new agent starts with *Ask first*, no cards, no mailboxes, no memory and paying off, and another agent can never change that. It cannot be done from an automation, from mail or with an API key.
- **Mail.** Anyone can send a mail, so an agent that starts on one gets less room than in a chat. It asks before it remembers something, plans something, asks another agent, or opens a web address that it made up itself, whatever you allowed elsewhere. Sending always shows you the whole mail first. You can let an agent answer by itself per mailbox: then only to the sender, only when the mail provider confirmed who that is (DMARC), without files, at most five times a day per sender, and only while the agent looked at nothing of yours. Mail passwords are encrypted like the vault. Nothing in your mailbox is marked, moved or deleted.
- **Calendar files** are read by a small, strict reader with a size limit, and calendars elsewhere are not followed. Agents can add and change items by themselves, but removing one asks first.
- **The garden** sees only agent names, looks, kinds of state, and counts and times. It saves no chat text, file names or tool arguments, and it loads nothing from outside.
- **Live calls** run only when you choose a live model. Your voice, the instructions and memories of the agent and the results of its tools then go to OpenRouter and the maker of that model. The agent asks for the same things as in a chat.
- **Your OpenRouter and Venice keys** are kept in a file only you can read, and are never sent to the browser.
- **Venice** gets something only when you chose it for that job: the chat with what the agent needs for its answer, the text to read aloud, the recording to write out, or the words and the pictures you work from. Location and camera data are taken out of a photo first. Its safety filter for pictures is always on. Crop, turn, resize and adjust happen on your own device and send nothing to a model.

## What does not

- **Looking things up needs no permission.** A bad web page could talk an agent into opening an address that contains text from your chat. Do not put secrets in a chat; use the vault. Searches go to DuckDuckGo, or to Wikipedia when DuckDuckGo is busy.
- **Commands in your own folder can do what you can do**: read and change files anywhere, and use the internet. Read a command before you allow it. For work you do not want to watch, start a session on the server with your own models or OpenRouter.
- **The sandbox is a safety net, not a wall.** It stops accidents and simple tricks. It is not meant to hold a program that was written to break out.
- **Claude, Codex and OpenCode run without a sandbox**, also in a session on the server. They work with your own account on that computer and with their own safety rules. They ask you in Qowdi before they run a command, and your messages go to the company behind them.
- **On Linux there is no sandbox**, also not for sessions on the server. Use a separate user account or a virtual machine there.
- **"Works without asking" means exactly that.** Use it only for projects you can afford to lose.
- **A connected app** can do what its maker built. Add only servers you trust.
- **A new key can pass by once.** Keys that look like one are hidden before the model reads a page. One that looks like ordinary words is seen until the agent keeps it; with a model in the cloud, that text has then been sent there.
- **The vault cannot tell a good purchase from a bad one.** With *Pay without asking* on, a web page that fools the agent can cost you money, and nobody can undo that purchase. Use a card with a low limit. Someone who can read all files of your user account can also open it. Read what a payment says before you allow it.
- **Models make mistakes.** Check what matters.

A server on the open internet is a target. Use Tailscale or another private network, unless you know how to run a public one: then put a tunnel in front, add its name with `qowdi host add`, and choose a long password.

## Report a problem

Use [private vulnerability reporting](https://github.com/emplex-nl/qowdi/security/advisories/new). Please do not open a public issue for it.
