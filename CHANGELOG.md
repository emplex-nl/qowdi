# Changelog

## 1.3.0, 2 January 2027

- **Choose the style of your avatars.** Settings, Appearance has a new part, Avatars: *Lobe*, as you know them, *OpenBot* or *Advanced*. Your agents keep the face they have until you change it yourself, and different styles live side by side.
- **OpenBot** has 14 shapes, 16 kinds of eyes, and any colour. They blink, look around and show when they work.
- **Advanced** has more than 20 characters, flat, fluffy or glass, each with its own eyes, mood and depth.
- **Have your own avatar drawn.** In Advanced, describe it in a few words and your own chat model draws it, or paste the code of an avatar you made elsewhere.
- The garden shows the new faces too.

## 1.2.0, 2 January 2027

- **Pages, a new plugin.** Write and keep documents together with your agents. Turn it on under Plugins, and *Pages* appears in the sidebar.
- **An editor that saves by itself.** Headings, lists, to-do lists, tables, quotes, code and pictures. Type `/` to add something, or select words to change how they look. What you write is kept as Markdown.
- **Your agents write along.** Ask in any chat for a letter, a plan or a report, and it becomes a page. Or open the chat next to a page, choose an agent, and ask it to go on, shorten or correct. Select a part to ask about only that.
- **You see what an agent changed**, in the page and in the chat, and *Undo* takes it back. What you wrote since then stays.
- **History.** Every page keeps its older versions, with who made them. A deleted page can be brought back for 30 days.
- Import Markdown and text files, and copy or download a page as Markdown.

## 1.1.1, 2 January 2027

- **New messages in the corner.** What Qowdi tells you in passing, such as *Copied* or why something did not work, now stands bottom right, and at the top on a phone. Close it or swipe it away. Something that went wrong no longer gets a green tick.
- *Undo* in the calendar is in the same kind of message.
- **The title bar of the Mac app follows your theme again.** It no longer stays light above a dark page, and the page starts neatly below it. This needs the new Mac app: choose *Install* in the sidebar.
- **Live calls in the settings is easier to read.** Every choice is a row with a tick, and the models show their price.
- **The agent stands neatly on the left** in its chat, in line with the message bar.
- **The mailbox next to a chat is tidier.** While it loads you see the shape of the list, an empty one says what to do, and a mail opens with its subject at once.

## 1.1.0, 2 January 2027

- **Server access.** A switch on the page of an agent, under Permissions. That agent can then use the whole computer that runs Qowdi: files anywhere, commands without a fence, and on a Mac also the screen, the mouse and the keyboard. It is off for every agent, and only you can turn it on. On a Mac the page also shows which permissions macOS still needs from you.
- **Order your agents.** Drag them in the sidebar, or put them in folders. The three dots next to an agent or a folder do the same without dragging.
- **The sidebar folds** to a narrow strip with icons and faces, so you still see who needs you. Folders and the list of agents fold too.
- **The mailbox of an agent opens next to the chat.** Read and search its mail there. Looking changes nothing in the mailbox.
- **Swiping on a phone follows your finger.** The page moves along with the menu, and it goes on at the speed you let go.
- **More on a phone.** Projects, pictures and the rest are behind *More* in the menu, so your agents are in view at once.
- **A new agent can get a mailbox right away.** Tick *Connect a mailbox* when you make it. With a domain at Cloudflare, Qowdi can also make the mail route for each address itself, once you have set that up.
- Back on the page of an agent goes to your chat with that agent.

## 1.0.1, 2 January 2027

- **Say goodbye and the call ends.** The agent says goodbye too and then hangs up. Say something more before that, and it stays on the line.

## 1.0.0, 2 January 2027

The first full version of Qowdi.

- **Code on a phone has more room.** The model is no longer in the message bar. Open the three dots at the top right and choose *Model* to change it in a popup.
- The website, the README and their pictures show Qowdi as it is now.

## 0.10.0, 2 January 2027

**Providers**

- **Every agent can use every provider**: your own models, OpenRouter, Venice, Claude, Codex or OpenCode. It stays the same agent, with its own instructions, memory and tools. OpenCode gets those tools only on your server.
- **Settings, Models is simpler.** You choose one provider that answers everything. Turn on Advanced to choose per part. You only see what belongs to your choice.
- **Live calls with every agent**, also on a local model.
- **Codex makes pictures** with your own ChatGPT sign-in, without an API key.
- Work that starts from a mail or an automation always uses a model of Qowdi itself, because others can write that text.

**Memory**

- Agents find the memories that fit your question, also when you use other words.
- When a chat is quiet, Qowdi can pick out what is worth keeping. This starts by itself only with local models, and you can turn it off.
- A changed fact replaces the old one. You can go back, pin, change and delete.

**Mail for your own domain**

- Your server can receive and send the mail of your agents itself. Qowdi shows the records to set and checks them. A mail server you already have for that domain can stay: use a name below it for the agents, such as agents.example.com.

**Look**

- There are 14 light and 14 dark themes.
- The title bar of the Mac app has the colour of your theme.
- The settings have a new layout, with calm loading and empty states. Devices moved to Account.
- You can set a profile picture under Account.
- In Code the buttons are left of the project. Click the chosen provider again to choose its model.
- An agent that is working no longer takes more room in the sidebar.

## 0.9.0, 2 January 2027

**Agents**

- **Long tasks.** An agent can work on something in the background while you do something else. The page that was called Watching is now Tasks, and what waits for you is on top.
- **Teamwork.** Agents ask each other for help, hand work over and report back. They can also make a new agent, which shows up in the sidebar.
- **Files per agent.** What an agent made or got from you stays with that agent.
- **Accounts and mail.** An agent can make an account on a website, keep the password in the vault and read the confirmation mail, once you have connected a mailbox.
- **Paying.** An agent always asks before it pays. Under its settings you can let it pay without asking; that is off until you turn it on.
- You see in the sidebar, the tab and the page title who is working, who needs you and who has replied.

**Plugins**, under Settings, each with a switch

- **Board**, a kanban board you share with your agents. You choose the columns and who works in them.
- **Calendar** with a day, week, month, year and list, for your own events and reminders and for tasks you give to an agent.
- **Garden**, a small game where your agents walk, work and wave when they need you.
- **Diagrams** are drawn in the chat, and **Context and details** shows how full a chat is and what an answer took.

**Models**

- **A provider and model for each job**: chat, code, calls, pictures and more, and for each agent if you want.
- **Local models can be downloaded, switched and removed**, and you see how far a download is.
- **Live calls.** With OpenRouter you can choose a model that hears and speaks by itself.
- **Venice** is a new provider, with your own key.

**Pictures** is now a studio: choose the model, shape, number and every other detail it offers, then crop, brush, extend, adjust and compare versions.

**Code**

- A new session starts from one line: cloud or your computer, the project, and who writes the code. A new project asks for its name when you send the first message.
- Settings show every GitHub repository you can reach.

**Everywhere**

- A link in a chat opens in a browser next to it. The browser of an agent looks the same, and you click and type straight in it.
- Fifteen themes next to Qowdi's own, seven dark and eight light, such as Tokyo Night, Catppuccin and Material.
- Chats and sessions open at the last message and stay there when you send something.
- Projects look better, and a chat with an agent can no longer be renamed or moved to a project.
- You can zoom in with two fingers.
- The face in a call shows calmly what is going on, and the page about Qowdi moves with you while you read.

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
