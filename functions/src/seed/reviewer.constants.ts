export const reviewerUser = {
  UID: 'directory-reviewer',
  DISPLAY_NAME: 'Directory Reviewer',
  DRY_RUN_EMAIL: 'reviewer@example.org',
} as const;

export const reviewerSeedConfig = {
  BRIEFING_ID: 'briefing_reviewer_seed',
  NOTE_ID_PREFIX: 'reviewer_note_',
  DEMO_NOTE_KEYS: ['intercoder', 'vla-finetuning', 'mamba-recall'],
  NOTE_AGE_DAYS: [1, 3, 6, 9],
  SAVED_AGE_HOURS: [2, 5, 26, 50],
  SAVED_ITEMS: [
    { noteKey: 'intercoder', externalId: '10.29333/ajqr/14887' },
    { noteKey: 'intercoder', externalId: '10.1093/heapro/daae049' },
    { noteKey: 'vla-finetuning', externalId: '10.48550/arxiv.2406.09246' },
    { noteKey: 'mamba-recall', externalId: '10.48550/arxiv.2312.00752' },
  ],
  MILLISECONDS_PER_HOUR: 60 * 60 * 1000,
} as const;

export const reviewerMessages = {
  EMAIL_MISSING: 'Set REVIEWER_EMAIL to the reviewer address (the same value as on Vercel), then run this again.',
  EMAIL_TAKEN: 'That address already belongs to another Firebase user, so the reviewer account was not created. Pick an address nobody uses.',
  DRY_RUN_HEADER: 'Dry run: nothing was written to Firestore or Firebase Auth.',
  DRY_RUN_MISMATCH: 'The two runs wrote different documents, so the seed is not idempotent.',
} as const;
