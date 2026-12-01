export const signInCopy = {
  HEADLINE: 'A research coworker that reads the literature, so you don’t miss the paper your work needs.',
  TAGLINE: 'Tell Afterword what you’re working on. It finds and screens the papers, and each week sends you the ones worth reading, in the order to read them.',
  GOOGLE: 'Continue with Google',
  EMAIL_CODE: 'Use an email code instead',
  SAMPLE_KICKER: 'Sample briefing',
  SAMPLE_NOTE_LABEL: 'Stuck on',
  SAMPLE_NOTE: 'Intercoder reliability in reflexive thematic analysis of my interview transcripts.',
  STEPS_LABEL: 'How it works',
  ERROR_GENERIC: 'We could not sign you in. Please try again.',
  ERROR_NETWORK: 'We could not reach the sign-in service. Check your connection and try again.',
  ERROR_UNVERIFIED_EMAIL: 'Your Google account’s email address is not verified, so it cannot connect an assistant. Use an email code instead.',
  ERROR_CONNECT: 'We could not connect your assistant just now. Please try again.',
} as const;

export const ignoredSignInErrorCodes = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'] as const;

export const serverReturn = {
  PATHS: ['/oauth/authorize'],
  EMAIL_CODE_PARAM: 'email_code',
  RETRY_PARAM: 'retry',
  SIGN_OUT_PARAM: 'signout',
  AUTO_CONTINUE_KEY: 'aw-server-return-at',
  AUTO_CONTINUE_WINDOW_MS: 60_000,
  UNVERIFIED_EMAIL: 'unverified_email',
  NETWORK_ERROR: 'auth/network-request-failed',
} as const;

export const signInSteps = [
  'Tell Afterword what you’re working on, through your assistant or here.',
  'It finds and screens the papers, and each week sends you the ones worth reading.',
  'You read them in order, save what helps, and your assistant can search it.',
] as const;

export const signInSampleEntries = [
  {
    rank: 1,
    readingNote: 'Start here: defines the agreement measures and thresholds',
    title: 'Inter-Coder Agreement in Qualitative Coding: Considerations for its Use',
    byline: 'Sean N. Halpin · 2024',
    whyThis:
      'Your kappa of 0.41 is hard to defend; this explains which agreement statistics exist, how to set a threshold, and how to document codebook changes.',
  },
  {
    rank: 2,
    readingNote: "Next: the method's own view of quality",
    title: 'A critical review of the reporting of reflexive thematic analysis',
    byline: 'Virginia Braun, Victoria Clarke · 2024',
    whyThis: 'Written by the authors of reflexive TA: shows what congruent reporting looks like.',
  },
] as const;
