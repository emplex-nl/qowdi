# Changelog

## 0.3.0, 2 January 2027

- **Choose who writes the code, per session.** A new code session starts with Claude, Codex, OpenCode, OpenRouter or your local models, each with its logo. Then you choose whether it runs on your computer or on the server. What is not installed is grey and says how to get it. In the terminal: `qowdi code --with codex`.
- **OpenCode works in Qowdi**, for code sessions and as the usual choice under Settings, Models. It asks the same questions as Claude and Codex before it runs a command or leaves the folder of the session.
- **Swiping from the left opens the menu** on a phone, also from the very edge, where it went back to the previous page before. The menu follows your finger.
- From a browser or your phone you can start a session in any folder that is open in Qowdi on one of your computers.

## 0.2.1, 2 January 2027

- **Help for businesses.** The page about Qowdi says that Emplex can set it up, maintain it and keep it running for a small business or a large organisation, with a link to get in touch.

## 0.2.0, 2 January 2027

- **A backup every night.** Qowdi copies its database to `~/.qowdi/backups` and keeps the newest seven. `qowdi restore` on the computer of your server shows them and goes back to one, without answering a mail or running a plan twice.
- **The app opens faster on your home network.** The main file is 0.9 MB to fetch instead of 4.8 MB.
- **Commands through `qowdi remote` run like you typed them**, also when npm started Qowdi.
- Tips, notes and warnings in an answer show as such, with a small icon, where you saw `[!TIP]` before.
- The server log says when something went wrong, and in what kind of work.
- Newer versions of the browser for reading, the terminal app's building blocks and the web app's building blocks.

## 0.1.0, 1 January 2027

- The first version.
