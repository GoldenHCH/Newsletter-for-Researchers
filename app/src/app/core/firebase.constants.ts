export const collections = {
  USERS: 'users',
  NOTES: 'notes',
  BRIEFINGS: 'briefings',
  LIBRARY: 'library',
  ONBOARDING: 'onboarding',
  PROJECTS: 'projects',
  PROJECT_PRIVATE: 'private',
  PROJECT_PAPERS: 'papers',
  PROJECT_COMMENTS: 'comments',
} as const;

export const projectDocIds = {
  JOIN: 'join',
} as const;

export const callableNames = {
  SEED_DEMO: 'seedDemo',
  BUILD_BRIEFING_NOW: 'buildBriefingNow',
  DESCRIBE_WORK: 'describeWork',
  SAVE_ITEM: 'saveItem',
  UNSAVE_ITEM: 'unsaveItem',
  CREATE_PROJECT: 'createProject',
  JOIN_PROJECT: 'joinProject',
  LEAVE_PROJECT: 'leaveProject',
  REMOVE_PROJECT_MEMBER: 'removeProjectMember',
  RESET_PROJECT_JOIN_LINK: 'resetProjectJoinLink',
  ADD_PROJECT_PAPER: 'addProjectPaper',
  REMOVE_PROJECT_PAPER: 'removeProjectPaper',
  SET_PROJECT_PAPER_NOTE: 'setProjectPaperNote',
  ADD_PROJECT_COMMENT: 'addProjectComment',
  DELETE_PROJECT_COMMENT: 'deleteProjectComment',
} as const;

export const emulatorConfig = {
  HOST: 'localhost',
  AUTH_PORT: 9099,
  FIRESTORE_PORT: 8080,
  FUNCTIONS_PORT: 5001,
} as const;

export const placeholderApiKey = 'afterword-placeholder-api-key';
