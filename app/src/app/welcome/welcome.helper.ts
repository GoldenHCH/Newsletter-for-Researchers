import { briefingsConfig } from '../briefings/briefings.constants';
import { afterwordUrls, claudeUrls, onboardingPromptParagraphs, welcomeConfig, welcomeCopy } from './welcome.constants';
import { BuildOutcome } from './welcome.types';

type IFirstBriefing = Afterword.Firestore.Onboarding.IFirstBriefing;

export function buildOnboardingPrompt(): string {
  return onboardingPromptParagraphs.join('\n\n');
}

export function claudeInstallUrl(serverUrl: string = afterwordUrls.SERVER): string {
  return `${claudeUrls.INSTALL}${encodeURIComponent(serverUrl)}`;
}

export function claudeDesktopUrl(prompt: string): string {
  return `${claudeUrls.DESKTOP_NEW_CHAT}${encodeURIComponent(prompt)}`;
}

export function claudeWebUrl(prompt: string): string {
  return `${claudeUrls.WEB_NEW_CHAT}${encodeURIComponent(prompt)}`;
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
