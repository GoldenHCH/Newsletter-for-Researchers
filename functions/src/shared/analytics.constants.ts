export const analyticsConfig = {
  HOST: 'https://us.i.posthog.com',
  FLUSH_TIMEOUT_MS: 2000,
} as const;

export const analyticsEvents = {
  LIBRARY_ITEM_SAVED: 'library_item_saved',
  LIBRARY_ITEM_UNSAVED: 'library_item_unsaved',
  WORK_DESCRIBED: 'work_described',
  BRIEFING_BUILT: 'briefing_built',
  PROJECT_CREATED: 'project_created',
  PROJECT_JOINED: 'project_joined',
  PROJECT_LEFT: 'project_left',
  PROJECT_MEMBER_REMOVED: 'project_member_removed',
  PROJECT_JOIN_LINK_RESET: 'project_join_link_reset',
  PROJECT_PAPER_ADDED: 'project_paper_added',
  PROJECT_PAPER_REMOVED: 'project_paper_removed',
  PROJECT_PAPER_NOTE_SAVED: 'project_paper_note_saved',
  PROJECT_COMMENT_ADDED: 'project_comment_added',
  PROJECT_COMMENT_DELETED: 'project_comment_deleted',
  PROJECT_PLAN_REFUSED: 'project_plan_refused',
} as const;

export const briefingTriggers = {
  FIRST: 'first',
  NOW: 'now',
  WEEKLY: 'weekly',
} as const;
