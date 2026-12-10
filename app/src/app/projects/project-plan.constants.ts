export const projectPlanApi = {
  URL: '/api/plan',
  FEATURE: 'projects',
  PLAN_REQUIRED: 'plan_required',
} as const;

export const plusNoticeCopy = {
  TEXT: 'Shared projects are part of Afterword Plus. This account is on Starter: you can still read the projects you are in.',
  LINK: 'See Afterword Plus',
  URL: 'https://afterword.fyi/account#plan',
} as const;

export const plusNoticePlaces = {
  PROJECTS: 'projects',
  PROJECT: 'project',
  COMMENTS: 'comments',
  LIBRARY: 'library',
  JOIN: 'join',
} as const;
