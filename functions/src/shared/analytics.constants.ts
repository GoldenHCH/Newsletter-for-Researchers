export const analyticsConfig = {
  HOST: 'https://us.i.posthog.com',
  FLUSH_TIMEOUT_MS: 2000,
} as const;

export const analyticsEvents = {
  LIBRARY_ITEM_SAVED: 'library_item_saved',
  LIBRARY_ITEM_UNSAVED: 'library_item_unsaved',
  WORK_DESCRIBED: 'work_described',
  BRIEFING_BUILT: 'briefing_built',
} as const;

export const briefingTriggers = {
  FIRST: 'first',
  NOW: 'now',
  WEEKLY: 'weekly',
} as const;
