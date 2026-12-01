import { briefingsConfig } from '../briefings/briefings.constants';
import {
  afterwordUrls,
  assistantOrder,
  chatgptCopy,
  chatgptUrls,
  claudeCopy,
  claudeUrls,
  codexCopy,
  codexUrls,
  copilotCopy,
  cursorCopy,
  cursorUrls,
  grokCopy,
  grokUrls,
  onboardingPrompts,
  vscodeUrls,
  welcomeConfig,
  welcomeCopy,
} from './welcome.constants';
import { IAssistantGuide } from './welcome.interfaces';
import { AssistantId, BuildOutcome } from './welcome.types';

type IFirstBriefing = Afterword.Firestore.Onboarding.IFirstBriefing;

export function onboardingPrompt(assistant: AssistantId): string {
  return onboardingPromptParagraphs(assistant).join('\n\n');
}

function onboardingPromptParagraphs(assistant: AssistantId): readonly string[] {
  switch (assistant) {
    case 'claude':
      return onboardingPrompts.CLAUDE;
    case 'chatgpt':
      return onboardingPrompts.CHATGPT;
    case 'codex':
      return onboardingPrompts.CODEX;
    case 'grok':
      return onboardingPrompts.GROK;
    case 'cursor':
      return onboardingPrompts.CURSOR;
    case 'copilot':
      return onboardingPrompts.COPILOT;
  }
}

export function claudeInstallUrl(serverUrl: string = afterwordUrls.ACCOUNT_SERVER): string {
  return `${claudeUrls.INSTALL}${encodeURIComponent(serverUrl)}`;
}

export function claudeDesktopUrl(prompt: string): string {
  return `${claudeUrls.DESKTOP_NEW_CHAT}${encodeURIComponent(prompt)}`;
}

export function claudeWebUrl(prompt: string): string {
  return `${claudeUrls.WEB_NEW_CHAT}${encodeURIComponent(prompt)}`;
}

export function chatgptPromptUrl(prompt: string): string {
  return `${chatgptUrls.NEW_CHAT}${encodeURIComponent(prompt)}`;
}

export function codexAddCommands(serverUrl: string = afterwordUrls.ACCOUNT_SERVER): string {
  return `${codexUrls.ADD_COMMAND} ${serverUrl}\n${codexUrls.LOGIN_COMMAND}`;
}

export function codexPromptUrl(prompt: string): string {
  return `${codexUrls.NEW_THREAD}${encodeURIComponent(prompt)}`;
}

export function grokPromptUrl(prompt: string): string {
  return `${grokUrls.NEW_CHAT}${encodeURIComponent(prompt)}`;
}

export function grokBuildCommand(accountUrl: string = afterwordUrls.ACCOUNT_SERVER): string {
  return `${grokUrls.BUILD_ADD_COMMAND} ${accountUrl}`;
}

export function cursorInstallUrl(accountUrl: string = afterwordUrls.ACCOUNT_SERVER): string {
  return `${cursorUrls.INSTALL}${encodeURIComponent(btoa(JSON.stringify({ url: accountUrl })))}`;
}

export function fitsCursorPromptLimit(prompt: string): boolean {
  return encodeURIComponent(prompt).length <= cursorUrls.MAX_ENCODED_PROMPT_CHARS;
}

export function cursorPromptUrl(prompt: string): string | null {
  return fitsCursorPromptLimit(prompt) ? `${cursorUrls.NEW_CHAT}${encodeURIComponent(prompt)}` : null;
}

export function cursorWebPromptUrl(prompt: string): string | null {
  return fitsCursorPromptLimit(prompt) ? `${cursorUrls.WEB_NEW_CHAT}${encodeURIComponent(prompt)}` : null;
}

export function vscodeRedirectUrl(vscodeUrl: string): string {
  return `${vscodeUrls.REDIRECT}${encodeURIComponent(vscodeUrl)}`;
}

export function vscodeMcpInstallUrl(accountUrl: string = afterwordUrls.ACCOUNT_SERVER): string {
  const server = { name: vscodeUrls.SERVER_NAME, type: vscodeUrls.SERVER_TYPE, url: accountUrl };

  return `${vscodeUrls.MCP_INSTALL}${encodeURIComponent(JSON.stringify(server))}`;
}

export function copilotInstallUrl(accountUrl: string = afterwordUrls.ACCOUNT_SERVER): string {
  return vscodeRedirectUrl(vscodeMcpInstallUrl(accountUrl));
}

export function copilotChatUrl(prompt: string): string {
  return `${vscodeUrls.COPILOT_CHAT}${encodeURIComponent(prompt)}${vscodeUrls.AGENT_MODE}`;
}

export function copilotPromptUrl(prompt: string): string {
  return vscodeRedirectUrl(copilotChatUrl(prompt));
}

export function assistantGuides(): IAssistantGuide[] {
  return assistantOrder.map((assistant) => assistantGuide(assistant));
}

export function assistantGuide(assistant: AssistantId): IAssistantGuide {
  const prompt = onboardingPrompt(assistant);
  const base = {
    addSteps: [],
    addCopyable: null,
    addButton: null,
    addNotes: [],
    offersDescribe: false,
    options: [],
    openWeb: null,
    isOpenLinkUndocumented: false,
    tips: [],
    prompt,
  };

  switch (assistant) {
    case 'claude':
      return withPromptCopy({
        ...base,
        id: assistant,
        name: claudeCopy.NAME,
        shortName: claudeCopy.NAME,
        addTitle: claudeCopy.ADD_TITLE,
        addText: claudeCopy.ADD_TEXT,
        addButton: { label: claudeCopy.ADD_BUTTON, url: claudeInstallUrl() },
        openText: claudeCopy.OPEN_TEXT,
        openButton: { label: claudeCopy.OPEN_BUTTON, url: claudeDesktopUrl(prompt) },
        openWeb: { label: welcomeCopy.STEP_OPEN_WEB, url: claudeWebUrl(prompt) },
        tips: [claudeCopy.ALLOW_TOOLS, claudeCopy.PAID_PLAN],
      });
    case 'chatgpt':
      return withPromptCopy({
        ...base,
        id: assistant,
        name: chatgptCopy.NAME,
        shortName: chatgptCopy.NAME,
        addTitle: chatgptCopy.ADD_TITLE,
        addText: chatgptCopy.ADD_TEXT,
        addSteps: [
          { text: chatgptCopy.STEP_OPEN_PLUGINS, url: chatgptUrls.PLUGINS },
          { text: chatgptCopy.STEP_ADD_SERVER },
          { text: chatgptCopy.STEP_PASTE },
          { text: chatgptCopy.STEP_PICK },
        ],
        addCopyable: { label: chatgptCopy.ADDRESS_LABEL, text: afterwordUrls.ACCOUNT_SERVER },
        addNotes: [chatgptCopy.PLAN_LIMIT],
        offersDescribe: true,
        openText: chatgptCopy.OPEN_TEXT,
        openButton: { label: chatgptCopy.OPEN_BUTTON, url: chatgptPromptUrl(prompt) },
        tips: [chatgptCopy.DAILY_SYNC],
      });
    case 'codex':
      return withPromptCopy({
        ...base,
        id: assistant,
        name: codexCopy.NAME,
        shortName: codexCopy.NAME,
        addTitle: codexCopy.ADD_TITLE,
        addText: codexCopy.ADD_TEXT,
        addCopyable: { label: codexCopy.COMMANDS_LABEL, text: codexAddCommands() },
        options: [
          {
            title: codexCopy.APP_TITLE,
            text: [codexCopy.APP_STEP_ADD, codexCopy.APP_STEP_PASTE, codexCopy.APP_STEP_SIGN_IN].join(' '),
            copyable: null,
          },
        ],
        openText: codexCopy.OPEN_TEXT,
        openButton: { label: codexCopy.OPEN_BUTTON, url: codexPromptUrl(prompt) },
        tips: [codexCopy.DAILY_SYNC],
      });
    case 'grok':
      return withPromptCopy({
        ...base,
        id: assistant,
        name: grokCopy.NAME,
        shortName: grokCopy.NAME,
        addTitle: grokCopy.ADD_TITLE,
        addText: grokCopy.ADD_TEXT,
        addSteps: [
          { text: grokCopy.STEP_OPEN_CONNECTORS, url: grokUrls.CONNECTORS },
          { text: grokCopy.STEP_NEW },
          { text: grokCopy.STEP_PASTE },
        ],
        addCopyable: { label: grokCopy.ADDRESS_LABEL, text: afterwordUrls.ACCOUNT_SERVER },
        options: [
          { title: grokCopy.BOT_TITLE, text: grokCopy.BOT_TEXT, copyable: null },
          {
            title: grokCopy.BUILD_TITLE,
            text: grokCopy.BUILD_TEXT,
            copyable: { label: grokCopy.BUILD_LABEL, text: grokBuildCommand() },
          },
        ],
        openText: grokCopy.OPEN_TEXT,
        openButton: { label: grokCopy.OPEN_BUTTON, url: grokPromptUrl(prompt) },
        isOpenLinkUndocumented: true,
        tips: [grokCopy.DAILY_SYNC],
      });
    case 'cursor': {
      const appUrl = cursorPromptUrl(prompt);
      const webUrl = cursorWebPromptUrl(prompt);

      return withPromptCopy({
        ...base,
        id: assistant,
        name: cursorCopy.NAME,
        shortName: cursorCopy.NAME,
        addTitle: cursorCopy.ADD_TITLE,
        addText: cursorCopy.ADD_TEXT,
        addButton: { label: cursorCopy.ADD_BUTTON, url: cursorInstallUrl() },
        openText: appUrl ? cursorCopy.OPEN_TEXT : welcomeCopy.PROMPT_TOO_LONG,
        openButton: appUrl ? { label: cursorCopy.OPEN_BUTTON, url: appUrl } : null,
        openWeb: webUrl ? { label: cursorCopy.OPEN_WEB, url: webUrl } : null,
        tips: [cursorCopy.NO_DAILY_SYNC],
      });
    }
    case 'copilot':
      return withPromptCopy({
        ...base,
        id: assistant,
        name: copilotCopy.NAME,
        shortName: copilotCopy.SHORT_NAME,
        addTitle: copilotCopy.ADD_TITLE,
        addText: copilotCopy.ADD_TEXT,
        addButton: { label: copilotCopy.ADD_BUTTON, url: copilotInstallUrl() },
        addNotes: [copilotCopy.ORG_POLICY],
        openText: copilotCopy.OPEN_TEXT,
        openButton: { label: copilotCopy.OPEN_BUTTON, url: copilotPromptUrl(prompt) },
        tips: [copilotCopy.NO_DAILY_SYNC],
      });
  }
}

function withPromptCopy(guide: Omit<IAssistantGuide, 'promptLabel' | 'promptHint'>): IAssistantGuide {
  return {
    ...guide,
    promptLabel: `${welcomeCopy.PROMPT_LABEL_BEFORE} ${guide.shortName} ${welcomeCopy.PROMPT_LABEL_AFTER}`,
    promptHint: `${guide.shortName} ${welcomeCopy.PROMPT_HINT_AFTER}`,
  };
}

export function maskEmail(email: string): string {
  const atIndex = email.indexOf('@');

  if (atIndex < 1) {
    return welcomeConfig.EMAIL_MASK;
  }

  return `${email[0]}${welcomeConfig.EMAIL_MASK}${email.slice(atIndex)}`;
}

export function buildStageIndex(elapsedSeconds: number): number {
  const startTimes: readonly number[] = briefingsConfig.STAGE_SECONDS;

  return Math.max(0, startTimes.filter((startsAt) => elapsedSeconds >= startsAt).length - 1);
}

export function buildOutcome(firstBriefing: IFirstBriefing | null, fallbackStartMs: number, nowMs: number): BuildOutcome {
  if (firstBriefing?.status === 'ready') {
    return { kind: 'ready', briefingId: firstBriefing.briefingId, warning: firstBriefing.warning };
  }

  if (firstBriefing?.status === 'skipped') {
    return { kind: 'skipped' };
  }

  if (firstBriefing?.status === 'failed') {
    return { kind: 'failed', error: firstBriefing.error || welcomeCopy.BUILD_FAILED_FALLBACK };
  }

  const startedAtMs = firstBriefing?.startedAt?.toMillis() ?? fallbackStartMs;

  if (nowMs - startedAtMs >= welcomeConfig.BUILD_TIMEOUT_MS) {
    return { kind: 'failed', error: welcomeCopy.BUILD_TIMED_OUT };
  }

  return { kind: 'building', startedAtMs };
}
