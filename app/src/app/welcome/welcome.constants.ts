import { describeLimits } from '../notes/notes.constants';
import { AssistantId } from './welcome.types';

export const afterwordUrls = {
  ACCOUNT_SERVER: 'https://afterword.fyi/account/mcp',
} as const;

export const claudeUrls = {
  INSTALL: 'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Afterword&connectorUrl=',
  DESKTOP_NEW_CHAT: 'claude://claude.ai/new?q=',
  WEB_NEW_CHAT: 'https://claude.ai/new?q=',
} as const;

export const chatgptUrls = {
  PLUGINS: 'https://chatgpt.com/plugins',
  NEW_CHAT: 'https://chatgpt.com/?q=',
} as const;

export const codexUrls = {
  NEW_THREAD: 'codex://new?prompt=',
  ADD_COMMAND: 'codex mcp add afterword --url',
  LOGIN_COMMAND: 'codex mcp login afterword',
} as const;

export const grokUrls = {
  HOME: 'https://grok.com/',
  NEW_CHAT: 'https://grok.com/?q=',
  BUILD_ADD_COMMAND: 'grok mcp add afterword',
} as const;

export const cursorUrls = {
  INSTALL: 'cursor://anysphere.cursor-deeplink/mcp/install?name=afterword&config=',
  NEW_CHAT: 'cursor://anysphere.cursor-deeplink/prompt?text=',
  WEB_NEW_CHAT: 'https://cursor.com/link/prompt?text=',
  MAX_ENCODED_PROMPT_CHARS: 10000,
} as const;

export const vscodeUrls = {
  REDIRECT: 'https://vscode.dev/redirect?url=',
  MCP_INSTALL: 'vscode:mcp/install?',
  COPILOT_CHAT: 'vscode://GitHub.Copilot-Chat/chat?prompt=',
  AGENT_MODE: '&mode=agent',
  SERVER_NAME: 'afterword',
  SERVER_TYPE: 'http',
} as const;

export const assistantOrder: readonly AssistantId[] = ['claude', 'chatgpt', 'codex', 'grok', 'cursor', 'copilot'];

export const connectionApi = {
  PATH: '/api/connection',
  STOP_STATUSES: [403, 405],
  UNAUTHORIZED_STATUS: 401,
} as const;

export const onboardingPromptParts = {
  INTRO: "I just connected Afterword, which finds research papers for what I'm stuck on.",
  TWO_THINGS: 'Please do two things.',
  DRAFT_FROM_MEMORY:
    "From what you know about my research, draft 1 to 3 short notes on what I'm working on and where I'm stuck. Show them to me and ask what to change. Save them to Afterword only after I say they're right. If you don't know enough about my research, ask me a few questions first.",
  DRAFT_FROM_REPO:
    "From this repo and my recent work in it (recent commits, open branches, notes and TODOs), draft 1 to 3 short notes on what I'm working on and where I'm stuck. Show them to me and ask what to change. Save them to Afterword only after I say they're right. If the repo doesn't tell you enough about my research, ask me a few questions first.",
  DRAFT_FROM_PROJECT:
    "From this project and my recent work in it (and anything you know about my research), draft 1 to 3 short notes on what I'm working on and where I'm stuck. Show them to me and ask what to change. Save them to Afterword only after I say they're right. If the project doesn't tell you enough about my research, ask me a few questions first.",
  TASK_NAME: '"Sync my research to Afterword"',
  SYNC_FROM_CHATS: 'Look through my chats from the last 24 hours for research I worked on.',
  SYNC_FROM_REPO: "Look through this repo's commits and my Codex threads from the last 24 hours for research I worked on.",
  SYNC_RULES:
    "First read my open Afterword notes. Save anything new I'm working on or stuck on, update notes that have changed, and mark notes I've solved as solved. Only save research problems. Skip personal matters and anything I didn't work on. If nothing changed, save nothing. When you call get_work_context, record_work or resolve_work, set source to 'daily_sync'.",
  GROK_MENTION: '@Afterword',
  SHOW_TASK: 'Show me the task so I can schedule it.',
  SHOW_AUTOMATION: 'Show me the Automation so I can turn it on.',
  NO_TASKS: "If you can't create scheduled tasks here, tell me and stop after step 1.",
  NO_AUTOMATIONS: "If you can't create Automations here, tell me and stop after step 1.",
  CODEX_CLI_SKIP: "If you're running in the Codex CLI, skip this step: the CLI can't schedule tasks.",
} as const;

export const dailySyncInstructions = {
  CHATS: `"${onboardingPromptParts.SYNC_FROM_CHATS} ${onboardingPromptParts.SYNC_RULES}"`,
  REPO: `"${onboardingPromptParts.SYNC_FROM_REPO} ${onboardingPromptParts.SYNC_RULES}"`,
  GROK: `"${onboardingPromptParts.GROK_MENTION} ${onboardingPromptParts.SYNC_FROM_CHATS} ${onboardingPromptParts.SYNC_RULES}"`,
} as const;

export const onboardingPrompts = {
  CLAUDE: [
    `${onboardingPromptParts.INTRO} ${onboardingPromptParts.TWO_THINGS}`,
    `1. ${onboardingPromptParts.DRAFT_FROM_MEMORY}`,
    [
      `2. Then set up a scheduled task that runs every day at 6 pm, called ${onboardingPromptParts.TASK_NAME}, with these instructions:`,
      dailySyncInstructions.CHATS,
      onboardingPromptParts.SHOW_TASK,
    ].join('\n'),
  ],
  CHATGPT: [
    `${onboardingPromptParts.INTRO} ${onboardingPromptParts.TWO_THINGS}`,
    `1. ${onboardingPromptParts.DRAFT_FROM_MEMORY}`,
    [
      `2. Then create a scheduled task that runs every day at 6 pm, called ${onboardingPromptParts.TASK_NAME}, with these instructions:`,
      dailySyncInstructions.CHATS,
      `${onboardingPromptParts.SHOW_TASK} ${onboardingPromptParts.NO_TASKS}`,
    ].join('\n'),
  ],
  GROK: [
    `${onboardingPromptParts.INTRO} ${onboardingPromptParts.TWO_THINGS}`,
    `1. ${onboardingPromptParts.DRAFT_FROM_MEMORY}`,
    [
      `2. Then create an Automation that runs every day at 6 pm, called ${onboardingPromptParts.TASK_NAME}. Start its instructions with ${onboardingPromptParts.GROK_MENTION} so it uses the Afterword connector, like this:`,
      dailySyncInstructions.GROK,
      `${onboardingPromptParts.SHOW_AUTOMATION} ${onboardingPromptParts.NO_AUTOMATIONS}`,
    ].join('\n'),
  ],
  CODEX: [
    `${onboardingPromptParts.INTRO} ${onboardingPromptParts.TWO_THINGS}`,
    `1. ${onboardingPromptParts.DRAFT_FROM_REPO}`,
    [
      `2. Then, only if you're running in the Codex desktop app, create a scheduled task that runs every day at 6 pm, called ${onboardingPromptParts.TASK_NAME}, with these instructions:`,
      dailySyncInstructions.REPO,
      `${onboardingPromptParts.SHOW_TASK} ${onboardingPromptParts.CODEX_CLI_SKIP}`,
    ].join('\n'),
  ],
  CURSOR: [onboardingPromptParts.INTRO, onboardingPromptParts.DRAFT_FROM_PROJECT],
  COPILOT: [onboardingPromptParts.INTRO, onboardingPromptParts.DRAFT_FROM_PROJECT],
} as const;

export const copyKeys = {
  ADD: 'add',
  OPEN: 'open',
  PROMPT: 'prompt',
  OPTION: 'option-',
} as const;

export const welcomeConfig = {
  DESCRIBE_OFFER_AFTER_MS: 5 * 60 * 1000,
  BUILD_TIMEOUT_MS: 10 * 60 * 1000,
  COPIED_RESET_MS: 2500,
  TICK_MS: 1000,
  CONNECTION_POLL_MS: 4000,
  SHOWN_NOTES: 3,
  EMAIL_MASK: '•••',
} as const;

export const welcomeCopy = {
  CONNECT_TITLE: 'Connect your AI',
  CONNECT_SUBTITLE: "Your AI assistant saves what you're stuck on to Afterword, and your first briefing is built from it.",
  ASSISTANTS_LABEL: 'Your AI assistant',
  STEP_OPEN_TITLE: 'Start the first chat',
  STEP_OPEN_WEB: 'Open in the browser instead',
  PROMPT_LABEL_BEFORE: 'The message',
  PROMPT_LABEL_AFTER: 'gets',
  PROMPT_HINT_AFTER: 'shows you its notes before it saves anything.',
  PROMPT_TOO_LONG: 'This message is too long to open with a link. Copy it and paste it into a new chat.',
  COPY_BUTTON: 'Copy',
  COPIED: 'Copied',
  COPY_PROMPT_LABEL: 'Copy the message',
  COPY_ERROR: "We couldn't copy that. Select the text and copy it yourself.",
  DESCRIBE_INSTEAD_BEFORE: "Don't use an AI assistant?",
  DESCRIBE_INSTEAD_LINK: 'Describe your work here instead',
  OFFER_TITLE: 'Still waiting on your assistant?',
  OFFER_TEXT: "If the chat didn't start, describe your work here. Your first briefing is built from that.",
  OFFER_BUTTON: 'Describe it here instead',
  DESCRIBE_TITLE: 'Describe your work',
  DESCRIBE_SUBTITLE: 'Afterword turns it into a note and builds your first briefing from it.',
  DESCRIBE_LABEL: 'What are you working on, and where are you stuck?',
  DESCRIBE_HINT: 'Write it the way you would tell a colleague. A few sentences is plenty.',
  DESCRIBE_REQUIRED: 'Tell us a little about your work.',
  DESCRIBE_TOO_SHORT: `Add a few more words (at least ${describeLimits.MIN_TEXT_CHARS} characters).`,
  DESCRIBE_TOO_LONG: `Keep it under ${describeLimits.MAX_TEXT_CHARS} characters.`,
  DESCRIBE_BUTTON: 'Build my briefing',
  DESCRIBE_BACK: 'Back to Connect your AI',
  DESCRIBE_ERROR: "We couldn't save that as a note. Please try again.",
  DESCRIBE_NOT_SAVED: "We couldn't save that as a note yet. Your text is still here, so try again in a minute.",
  DESCRIBE_SUBMITTING: 'Saving your note',
  BUILD_TITLE: 'Building your first briefing',
  BUILD_SUBTITLE: 'Papers and posts for what you are stuck on, in reading order. About a minute or two.',
  BUILD_NOTES_LABEL: 'From your note',
  BUILD_NOTES_LABEL_MANY: 'From your notes',
  BUILD_STAGES_LABEL: 'Build progress',
  BUILD_EMAIL: 'It also arrives by email, so you can close this tab.',
  BUILD_FAILED_KICKER: 'Your first briefing did not finish',
  BUILD_FAILED_FALLBACK: 'We could not build your first briefing. Your notes are safe. Try again from your briefings page.',
  BUILD_TIMED_OUT: 'Your first briefing is taking longer than usual. Your notes are safe. Build it from your briefings page.',
  BUILD_FAILED_BUTTON: 'Go to your briefings',
  BUILD_SKIPPED_KICKER: 'You already have notes',
  BUILD_SKIPPED_TEXT: 'Your briefings page builds a briefing from all your open notes.',
  NOTES_LOAD_ERROR: "We couldn't check for your notes. Refresh the page to try again.",
  STATUS_WAITING_BEFORE: 'Waiting for',
  STATUS_WAITING_AFTER: 'to connect…',
  STATUS_WAITING_FALLBACK_NAME: 'your assistant',
  STATUS_CONNECTED: 'Connected as',
} as const;

export const claudeCopy = {
  NAME: 'Claude',
  ADD_TITLE: 'Add Afterword to Claude',
  ADD_TEXT: "Opens Claude's connector form with Afterword filled in. Choose Add, then sign in to Afterword.",
  ADD_BUTTON: 'Add to Claude',
  OPEN_TEXT: 'Opens a new chat in the Claude app with the message below typed in. Press send.',
  OPEN_BUTTON: 'Open Claude',
  ALLOW_TOOLS:
    "When Claude asks, allow Afterword's tools. If they are set to “Always ask”, the daily sync can't save.",
  PAID_PLAN: 'The daily sync is a scheduled task, which needs a paid Claude plan. Without a paid Claude plan, everything else still works.',
} as const;

export const chatgptCopy = {
  NAME: 'ChatGPT',
  ADD_TITLE: 'Add Afterword to ChatGPT',
  ADD_TEXT: 'ChatGPT has no install link, so add it by hand:',
  STEP_OPEN_PLUGINS: 'Open chatgpt.com/plugins.',
  STEP_ADD_SERVER: 'Choose Add, then Add custom MCP server.',
  STEP_PASTE:
    'Name it Afterword, paste the address below into the URL box under Connection, keep authentication on OAuth, tick I understand and want to continue, and choose Create as a plugin. Sign in to Afterword when asked.',
  STEP_PICK: 'In a new chat, type @ and pick Afterword.',
  ADDRESS_LABEL: 'Copy the address for ChatGPT',
  PLAN_LIMIT:
    "Saving notes works only on ChatGPT Business, Enterprise and Edu. On other plans, ChatGPT can search papers but can't save notes.",
  OPEN_TEXT:
    "Opens a new ChatGPT chat with the message below. If Afterword isn't attached, type @Afterword before you send. If the message sent before Afterword was attached, type @Afterword and send the message again.",
  OPEN_BUTTON: 'Open ChatGPT',
  DAILY_SYNC:
    'The daily sync is a ChatGPT scheduled task, which may not be available on every plan. Without it, everything else still works.',
} as const;

export const codexCopy = {
  NAME: 'Codex',
  ADD_TITLE: 'Add Afterword to Codex',
  ADD_TEXT: 'In a terminal, run these two commands. The second opens your browser to sign in to Afterword.',
  COMMANDS_LABEL: 'Copy the commands for Codex',
  APP_TITLE: 'Or, in the Codex app',
  APP_STEP_ADD: 'Open Settings → MCP servers → Add server.',
  APP_STEP_PASTE: `Name it afterword, choose Streamable HTTP and paste ${afterwordUrls.ACCOUNT_SERVER}.`,
  APP_STEP_SIGN_IN: 'Choose Authenticate and sign in to Afterword.',
  OPEN_TEXT: 'Opens a new thread in the Codex app with the message below typed in. Press send. In the Codex CLI, copy the message and paste it.',
  OPEN_BUTTON: 'Open Codex',
  DAILY_SYNC: 'The daily sync is a scheduled task in the Codex app. The Codex CLI has no scheduler, so it skips that step.',
} as const;

export const grokCopy = {
  NAME: 'Grok',
  ADD_TITLE: 'Add Afterword to Grok',
  ADD_TEXT: 'Grok has no install link, so add it by hand at grok.com:',
  STEP_OPEN_SETTINGS: 'Open grok.com and choose Connect apps, at the bottom left.',
  STEP_NEW: 'Choose Add a custom connector, at the bottom.',
  STEP_PASTE: 'Name it Afterword, paste the address below as the Server URL, choose Add MCP, then sign in to Afterword.',
  ADDRESS_LABEL: 'Copy the address for Grok',
  BOT_TITLE: 'Grok Bot (desktop app)',
  BOT_TEXT:
    'Choose Connect apps → Add a custom connector → Remote HTTPS. Name it Afterword, paste the same address, then sign in.',
  BUILD_TITLE: 'Grok Build (the grok command)',
  BUILD_TEXT: 'Run this, then open /mcps in Grok Build and press i on afterword to sign in.',
  BUILD_LABEL: 'Copy the command for Grok Build',
  OPEN_TEXT:
    "Opens grok.com with the message below. Grok doesn't document this link, so if the box is empty, copy the message and paste it. If the message sent before Afterword was on, turn Afterword on and send the message again.",
  OPEN_BUTTON: 'Open Grok',
  DAILY_SYNC:
    'The daily sync is a Grok Automation, which may not be available on every plan. Without it, everything else still works.',
} as const;

export const cursorCopy = {
  NAME: 'Cursor',
  ADD_TITLE: 'Add Afterword to Cursor',
  ADD_TEXT: 'Opens Cursor with Afterword filled in. Choose Install, then sign in to Afterword in your browser.',
  ADD_BUTTON: 'Add to Cursor',
  OPEN_TEXT: 'Opens a new Cursor chat with the message below typed in. Press send.',
  OPEN_BUTTON: 'Open Cursor',
  OPEN_WEB: 'Open through cursor.com',
  NO_DAILY_SYNC: "Cursor saves your first notes but doesn't set up a daily sync. Ask it to save to Afterword when you get stuck.",
} as const;

export const copilotCopy = {
  NAME: 'Copilot in VS Code',
  SHORT_NAME: 'Copilot',
  ADD_TITLE: 'Add Afterword to VS Code',
  ADD_TEXT:
    'Opens VS Code with Afterword ready to review. Choose Install. The first time Copilot uses it, VS Code asks you to sign in to Afterword.',
  ADD_BUTTON: 'Add to VS Code',
  ORG_POLICY:
    'On Copilot Business and Enterprise, an org admin must turn on the “MCP servers in Copilot” policy first. It is off by default.',
  OPEN_TEXT: 'Opens Copilot Chat in VS Code, in agent mode, with the message below typed in. Press send.',
  OPEN_BUTTON: 'Open VS Code',
  NO_DAILY_SYNC: "Copilot saves your first notes but doesn't set up a daily sync. Ask it to save to Afterword when you get stuck.",
} as const;
