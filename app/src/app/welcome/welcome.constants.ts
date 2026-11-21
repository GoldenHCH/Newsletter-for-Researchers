import { describeLimits } from '../notes/notes.constants';

export const afterwordUrls = {
  ORIGIN: 'https://afterword.fyi',
  SERVER: 'https://afterword.fyi/mcp',
  CONNECT: 'https://afterword.fyi/connect',
} as const;

export const claudeUrls = {
  INSTALL: 'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Afterword&connectorUrl=',
  DESKTOP_NEW_CHAT: 'claude://claude.ai/new?q=',
  WEB_NEW_CHAT: 'https://claude.ai/new?q=',
} as const;

export const connectionApi = {
  PATH: '/api/connection',
  STOP_STATUSES: [403, 405],
  UNAUTHORIZED_STATUS: 401,
} as const;

export const onboardingPromptParagraphs = [
  "I just connected Afterword, which finds research papers for what I'm stuck on. Please do two things.",
  "1. From what you know about my research, draft 1 to 3 short notes on what I'm working on and where I'm stuck. Show them to me and ask what to change. Save them to Afterword only after I say they're right. If you don't know enough about my research, ask me a few questions first.",
  [
    '2. Then set up a scheduled task that runs every day at 6 pm, called "Sync my research to Afterword", with these instructions:',
    '"Look through my chats from the last 24 hours for research I worked on. First read my open Afterword notes. Save anything new I\'m working on or stuck on, update notes that have changed, and mark notes I\'ve solved as solved. Only save research problems. Skip personal matters and anything I didn\'t work on. If nothing changed, save nothing. When you call get_work_context, record_work or resolve_work, set source to \'daily_sync\'."',
    'Show me the task so I can schedule it.',
  ].join('\n'),
] as const;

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
  CONNECT_SUBTITLE: "Claude saves what you're stuck on to Afterword, and your first briefing is built from it.",
  CLAUDE_TITLE: 'Claude',
  STEP_ADD_TITLE: 'Add Afterword to Claude',
  STEP_ADD_TEXT: "Opens Claude's connector form with Afterword filled in. Check it and choose Add.",
  STEP_ADD_BUTTON: 'Add to Claude',
  STEP_OPEN_TITLE: 'Start the first chat',
  STEP_OPEN_TEXT: 'Opens a new chat in the Claude app with the message below typed in. Press send.',
  STEP_OPEN_BUTTON: 'Open Claude',
  STEP_OPEN_WEB: 'Open in the browser instead',
  ALLOW_TOOLS:
    "When Claude asks, allow Afterword's tools. If they are set to “Always ask”, the daily sync can't save.",
  PAID_PLAN: 'The daily sync is a scheduled task, which needs a paid Claude plan. Without a paid Claude plan, everything else still works.',
  PROMPT_LABEL: 'The message Claude gets',
  PROMPT_HINT: 'Claude shows you its notes before it saves anything.',
  COPY_BUTTON: 'Copy',
  COPIED: 'Copied',
  COPY_ERROR: "We couldn't copy it. Select the text and copy it yourself.",
  OTHER_SUMMARY: 'Using something else?',
  OTHER_LINK: 'See the steps',
  DESCRIBE_INSTEAD_BEFORE: "Don't use an AI assistant?",
  DESCRIBE_INSTEAD_LINK: 'Describe your work here instead',
  OFFER_TITLE: 'Still waiting on Claude?',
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
  STATUS_WAITING: 'Waiting for Claude to connect…',
  STATUS_CONNECTED: 'Connected as',
} as const;

export const otherClients = [
  {
    name: 'ChatGPT',
    text: "Most ChatGPT plans can't add a custom connector yet, so describe your work here instead. On a Business, Enterprise or Edu workspace, an admin can add it.",
    url: `${afterwordUrls.CONNECT}#chatgpt`,
    offersDescribe: true,
  },
  {
    name: 'Claude Code',
    text: 'Add it with one command, then run /mcp to sign in.',
    url: `${afterwordUrls.CONNECT}#claude-code`,
    offersDescribe: false,
  },
  {
    name: 'Cursor',
    text: 'Add it with one link, then sign in from your browser.',
    url: `${afterwordUrls.CONNECT}#cursor`,
    offersDescribe: false,
  },
  {
    name: 'Grok',
    text: 'Add a custom connector at grok.com, then sign in.',
    url: `${afterwordUrls.CONNECT}#grok`,
    offersDescribe: false,
  },
] as const;
