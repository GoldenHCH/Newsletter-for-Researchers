export const analyticsOptions = {
  API_HOST: 'https://us.i.posthog.com',
  TOKEN_PATTERN: /^phc_[A-Za-z0-9_-]+$/,
} as const;

export const analyticsConsent = {
  STORAGE_KEY: 'aw_consent',
  ALLOWED: 'yes',
  CHANGE_EVENT: 'aw-consent',
} as const;

export const analyticsEvents = {
  CONSENT_ALLOWED: 'consent_allowed',
  SIGNED_IN: 'signed_in',
  NOTE_ADDED: 'note_added',
  NOTE_RESOLVED: 'note_resolved',
  WELCOME_ASSISTANT_SELECTED: 'welcome_assistant_selected',
  WELCOME_TEXT_COPIED: 'welcome_text_copied',
} as const;
