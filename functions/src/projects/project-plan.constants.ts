export const projectPlanGate = {
  ENABLED: false,
  ENDPOINT: 'https://afterword.fyi/api/plan',
  TIMEOUT_MS: 4000,
} as const;

export const projectPlanFeatures = {
  PROJECTS: 'projects',
  TEAMS: 'teams',
} as const;

export const projectPlanActions = {
  CREATE_PROJECT: 'create_project',
  JOIN_PROJECT: 'join_project',
  ADD_PAPER: 'add_paper',
  SET_PAPER_NOTE: 'set_paper_note',
  ADD_COMMENT: 'add_comment',
  RESET_JOIN_LINK: 'reset_join_link',
} as const;

export const projectPlanTiers = {
  STARTER: 'starter',
  PLUS: 'plus',
} as const;

export const projectPlanRefusals = {
  PLAN_REQUIRED: 'plan_required',
  PLAN_UNREAD: 'plan_unread',
} as const;

export const projectPlanErrors = {
  PLAN_REQUIRED:
    'Shared projects are part of Afterword Plus, and this account is on Starter. See your plan at afterword.fyi/account#plan.',
  PLAN_UNREAD: 'We could not check your plan just now. Please try again in a minute.',
} as const;
