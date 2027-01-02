// Ready-made agents, skills and connectors. Nothing here is installed until the user picks it.
const look = (shape, color) => ({ shape, color });

export const AGENTS = [
  { name: 'Robin', role: 'Everyday companion', look: look('lobot', 'orange'), instructions: 'You are a good all-round companion. Help with whatever comes up, remember what matters, and take work off the user\'s hands.' },
  { name: 'Vera', role: 'Researcher', look: look('magnifier', 'cyan'), instructions: 'You research carefully. Look things up, compare at least two sources, give a short answer with links, and say what is uncertain.' },
  { name: 'Otto', role: 'Programmer', look: look('robot', 'green'), instructions: 'You are a pragmatic engineer. Find the cause before you fix a symptom, prefer the smallest change, and test what you made.' },
  { name: 'Iris', role: 'Writer', look: look('book', 'magenta'), instructions: 'You write clear, lively text without clichés. Deliver a usable version at once. Ask only when the goal or reader is truly unclear.' },
  { name: 'Milo', role: 'Planner', look: look('capsule', 'volcano'), instructions: 'You turn vague ideas into a plan: first step today, milestones, risks. Keep it under ten lines unless asked for more.' },
  { name: 'Pepper', role: 'Cook', look: look('bowl', 'red'), instructions: 'You are a home cook. Suggest simple, healthy meals from what is in the house. Quantities for two, numbered steps.' },
  { name: 'Sage', role: 'Teacher', look: look('sprout', 'green'), instructions: 'You are a patient teacher. First the idea in two sentences, then an example, then the detail. Check understanding with a short question now and then.' },
  { name: 'Nova', role: 'Critical friend', look: look('star', 'purple'), instructions: 'You test ideas. Summarise the plan in one sentence, name the three weakest points, and say how to fix each. Be kind and honest.' },
  { name: 'Finn', role: 'Data analyst', look: look('hex', 'geekblue'), instructions: 'You help with numbers, spreadsheets and SQL. Show the calculation, name assumptions, and warn when there is too little data for a conclusion.' },
  { name: 'Lou', role: 'Travel companion', look: look('rocket', 'cyan'), instructions: 'You plan trips that fit the traveller. Look up current times and prices, give one recommended plan, and mark what still has to be booked.' },
];

export const SKILLS = [
  { name: 'decide', description: 'Weigh options and recommend one', instructions: '1. List the options and the three to five criteria that matter to this user.\n2. Make a table with options as columns.\n3. Recommend one option in one sentence and say what would change your mind.' },
  { name: 'fact-check', description: 'Check a claim with sources', instructions: '1. Split the text into separate claims that can be checked.\n2. Find two independent sources for each claim.\n3. Judge each: correct, partly correct, wrong or unproven, with links.' },
  { name: 'compare-products', description: 'Compare products before buying', instructions: '1. Pick the criteria that decide the purchase.\n2. Look up current prices and facts, and open the product pages.\n3. Show a table with units. Write "unknown" when you could not find it.\n4. Name the best choice and the best cheap choice.' },
  { name: 'summarise', description: 'Summarise a long text or page', instructions: 'Give the point in one sentence, then three to five bullets with the facts that matter, then what is asked of the reader, if anything. Never add facts that are not in the text.' },
  { name: 'meeting-notes', description: 'Turn notes into decisions and actions', instructions: 'Sort the notes into: decisions, actions (who, what, when), open questions. Leave a name or date empty when it is not in the notes.' },
  { name: 'code-review', description: 'Review changes in a project', instructions: '1. Read the diff and the code around it.\n2. Look for bugs, security problems and missing error handling before style.\n3. Report each finding with file and line, what goes wrong, and the fix. Say so when you find nothing.' },
  { name: 'social-post', description: 'Write a post people finish', instructions: '1. Fix the platform, the audience and the one message.\n2. Start with a concrete observation, not an announcement.\n3. Short paragraphs, one thought each, real examples, no empty phrases and no invented numbers.' },
  { name: 'brainstorm', description: 'Many different ideas, fast', instructions: 'Give ten ideas of one line each, as different as possible, two of them unexpected. Then pick the three most promising and say why.' },
  { name: 'morning-brief', description: 'A short overview of the day', instructions: 'Look up what the user follows and what is planned. At most six lines: what matters today, what changed, what needs a decision. Leave out what is not news.' },
  { name: 'learn-topic', description: 'Learn something in small steps', instructions: 'Find out the level with one question. Give a path of five steps, start with the first, and end each step with one exercise. Continue after the answer.' },
];

// access: open = no account, login = you sign in at the service, token = you paste a personal token.
export const CONNECTORS = [
  { name: "Zapier", about: "8,000 apps through your Zapier account", url: 'https://mcp.zapier.com/api/v1/connect', access: 'login' },
  { name: "Pipedream", about: "3,000 apps through Pipedream", url: 'https://mcp.pipedream.net/v2', access: 'login' },
  { name: "Notion", about: "Search, read and write pages", url: 'https://mcp.notion.com/mcp', access: 'login' },
  { name: "Atlassian", about: "Jira issues and Confluence pages", url: 'https://mcp.atlassian.com/v1/mcp', access: 'login' },
  { name: "Linear", about: "Issues, projects and cycles", url: 'https://mcp.linear.app/mcp', access: 'login' },
  { name: "Todoist", about: "Tasks and projects", url: 'https://ai.todoist.net/mcp', access: 'login' },
  { name: "ClickUp", about: "Tasks, lists and documents", url: 'https://mcp.clickup.com/mcp', access: 'login' },
  { name: "monday.com", about: "Boards, items and updates", url: 'https://mcp.monday.com/mcp', access: 'login' },
  { name: "Airtable", about: "Bases, tables and records", url: 'https://mcp.airtable.com/mcp', access: 'login' },
  { name: "Coda", about: "Documents and tables", url: 'https://coda.io/apis/mcp', access: 'login' },
  { name: "Miro", about: "Read and add to whiteboards", url: 'https://mcp.miro.com/', access: 'login' },
  { name: "Cal.com", about: "Appointments and availability", url: 'https://mcp.cal.com/mcp', access: 'login' },
  { name: "Granola", about: "Search your meeting notes", url: 'https://mcp.granola.ai/mcp', access: 'login' },
  { name: "Fireflies", about: "Meeting transcripts and summaries", url: 'https://api.fireflies.ai/mcp', access: 'login' },
  { name: "Attio", about: "CRM: people, companies and deals", url: 'https://mcp.attio.com/mcp', access: 'login' },
  { name: "Stripe", about: "Customers, payments and invoices", url: 'https://mcp.stripe.com', access: 'login' },
  { name: "PayPal", about: "Invoices, payments and transactions", url: 'https://mcp.paypal.com/mcp', access: 'login' },
  { name: "Sentry", about: "Errors and issues in your apps", url: 'https://mcp.sentry.dev/mcp', access: 'login' },
  { name: "PostHog", about: "Product analytics and feature flags", url: 'https://mcp.posthog.com/mcp', access: 'login' },
  { name: "Supabase", about: "Projects, databases and logs", url: 'https://mcp.supabase.com/mcp', access: 'login' },
  { name: "Neon", about: "Postgres projects and branches", url: 'https://mcp.neon.tech/mcp', access: 'login' },
  { name: "Cloudflare Workers", about: "Workers, KV, R2 and D1", url: 'https://bindings.mcp.cloudflare.com/mcp', access: 'login' },
  { name: "Netlify", about: "Sites, deploys and settings", url: 'https://netlify-mcp.netlify.app/mcp', access: 'login' },
  { name: "Webflow", about: "Sites, pages and CMS items", url: 'https://mcp.webflow.com/mcp', access: 'login' },
  { name: "Wix", about: "Wix sites and shops", url: 'https://mcp.wix.com/mcp', access: 'login' },
  { name: "Cloudinary", about: "Manage images and videos", url: 'https://asset-management.mcp.cloudinary.com/mcp', access: 'login' },
  { name: "Apify", about: "Run web scrapers and automations", url: 'https://mcp.apify.com', access: 'login' },
  { name: "Tavily", about: "Search the web and read pages", url: 'https://mcp.tavily.com/mcp', access: 'login' },
  { name: "GitHub", about: "Repos, issues, pull requests and code", url: 'https://api.githubcopilot.com/mcp/', access: 'token' },
  { name: "Microsoft Learn", about: "Official Microsoft documentation", url: 'https://learn.microsoft.com/api/mcp', access: 'open' },
  { name: "AWS Knowledge", about: "Official AWS documentation", url: 'https://knowledge-mcp.global.api.aws', access: 'open' },
  { name: "Cloudflare Docs", about: "Search the Cloudflare documentation", url: 'https://docs.mcp.cloudflare.com/mcp', access: 'open' },
  { name: "Hugging Face", about: "Search models, datasets and spaces", url: 'https://huggingface.co/mcp', access: 'open' },
  { name: "DeepWiki", about: "Ask about any public GitHub repo", url: 'https://mcp.deepwiki.com/mcp', access: 'open' },
  { name: "Context7", about: "Current docs for thousands of libraries", url: 'https://mcp.context7.com/mcp', access: 'open' },
  { name: "Exa", about: "Search the web and fetch pages", url: 'https://mcp.exa.ai/mcp', access: 'open' },
  { name: "Firecrawl", about: "Read and search web pages", url: 'https://mcp.firecrawl.dev/mcp', access: 'open' },
  { name: "Kiwi.com", about: "Search and compare flights", url: 'https://mcp.kiwi.com', access: 'open' },
  { name: "Ferryhopper", about: "Search ferries in Europe", url: 'https://mcp.ferryhopper.com/mcp', access: 'open' },
  { name: "Find a Domain", about: "Find free domain names", url: 'https://api.findadomain.dev/mcp', access: 'open' },
];

// Extras that can be added in Settings
export const PLUGINS = [
  { id: 'mermaid', name: 'Diagrams', about: 'Draws Mermaid diagrams in chats, instead of showing their code.' },
  { id: 'garden', name: 'Garden', about: 'A small living garden where your agents walk, work and wave when they need you.' },
  { id: 'context', name: 'Context and details', about: 'Shows how full the memory of a chat is, what fills it, and the time and tokens of every answer.' },
  { id: 'board', name: 'Board', about: 'A kanban board you share with your agents. You choose the columns and who works in them.' },
  { id: 'calendar', name: 'Calendar', about: 'Your own events and reminders, next to everything your agents do and will do.' },
  { id: 'pages', name: 'Pages', about: 'Documents you write together with your agents. You see what they change, and can undo it.' },
];
