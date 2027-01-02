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
- **The browser for reading** (Lightpanda, AGPL-3.0) is downloaded from its makers and checked against a fixed checksum. It runs fenced in: no files of yours, no other programs, and the web only through Qowdi's own filter.
- **The web.** Agents cannot reach addresses inside your home network, such as your router. This also counts for links that forward to another address.
- **The vault.** Passwords, cards and keys are encrypted, with the key in another file than the data. The model only knows their names. The server fills the real value into a page or a request itself, over https and only on the site you named, and takes it out of everything that comes back. Paying with a card asks every time, also with *Full access*.
- **Mail.** Anyone can send a mail, so an agent that starts on one gets less room than in a chat. It asks before it remembers something, plans something, asks another agent, or opens a web address that it made up itself, whatever you allowed elsewhere. Sending always shows you the whole mail first. You can let an agent answer by itself per mailbox: then only to the sender, only when the mail provider confirmed who that is (DMARC), without files, at most five times a day per sender, and only while the agent looked at nothing of yours. Mail passwords are encrypted like the vault. Nothing in your mailbox is marked, moved or deleted.
- **Your OpenRouter key** is kept in a file only you can read, and is never sent to the browser.

## What does not

- **Looking things up needs no permission.** A bad web page could talk an agent into opening an address that contains text from your chat. Do not put secrets in a chat; use the vault. Searches go to DuckDuckGo, or to Wikipedia when DuckDuckGo is busy.
- **Commands in your own folder can do what you can do**: read and change files anywhere, and use the internet. Read a command before you allow it. For work you do not want to watch, start a session on the server with your own models or OpenRouter.
- **The sandbox is a safety net, not a wall.** It stops accidents and simple tricks. It is not meant to hold a program that was written to break out.
- **Claude, Codex and OpenCode run without a sandbox**, also in a session on the server. They work with your own account on that computer and with their own safety rules. They ask you in Qowdi before they run a command, and your messages go to the company behind them.
- **On Linux there is no sandbox**, also not for sessions on the server. Use a separate user account or a virtual machine there.
- **"Works without asking" means exactly that.** Use it only for projects you can afford to lose.
- **A connected app** can do what its maker built. Add only servers you trust.
- **The vault cannot tell a good purchase from a bad one.** Someone who can read all files of your user account can also open it. Read what a payment says before you allow it.
- **Models make mistakes.** Check what matters.

A server on the open internet is a target. Use Tailscale or another private network, unless you know how to run a public one: then put a tunnel in front, add its name with `qowdi host add`, and choose a long password.

## Report a problem

Use [private vulnerability reporting](https://github.com/emplex-nl/qowdi/security/advisories/new). Please do not open a public issue for it.
