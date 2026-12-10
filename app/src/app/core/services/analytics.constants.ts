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
  PROJECT_JOIN_LINK_COPIED: 'project_join_link_copied',
  PROJECT_COPIED_FOR_NOTION: 'project_copied_for_notion',
  PROJECT_PLUS_LINK_CLICKED: 'project_plus_link_clicked',
} as const;
