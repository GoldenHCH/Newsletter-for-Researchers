export const firstBriefingConfig = {
  SETTLE_MS: 20_000,
  IN_PROGRESS_MINUTES: 10,
  TIMEOUT_SECONDS: 540,
  MILLISECONDS_PER_MINUTE: 60 * 1000,
} as const;

export const firstBriefingDecisions = {
  BUILD: 'build',
  SKIP_ALREADY_CLAIMED: 'skip-already-claimed',
  SKIP_HAS_BRIEFING: 'skip-has-briefing',
  SKIP_NOT_FIRST_NOTE: 'skip-not-first-note',
} as const;

export const firstBriefingMessages = {
  IN_PROGRESS: 'Your first briefing is already being built. It will be in your inbox in a few minutes.',
  UNEXPECTED: 'We could not build your first briefing. Open Briefings and press Build now to try again.',
} as const;
