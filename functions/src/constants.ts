export const collections = {
  USERS: 'users',
  NOTES: 'notes',
  SOURCES: 'sources',
  ITEMS: 'items',
  BRIEFINGS: 'briefings',
  LIBRARY: 'library',
  ONBOARDING: 'onboarding',
  PROJECTS: 'projects',
  PROJECT_PRIVATE: 'private',
  PROJECT_PAPERS: 'papers',
  PROJECT_COMMENTS: 'comments',
} as const;

export const demoUser = {
  UID: 'demo-researcher',
  EMAIL: 'demo@afterword.fyi',
  DISPLAY_NAME: 'Demo Researcher',
} as const;
