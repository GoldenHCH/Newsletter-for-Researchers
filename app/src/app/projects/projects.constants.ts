export const projectsCopy = {
  TITLE: 'Projects',
  SUBTITLE: 'Papers and notes you share with your team',
  NEW_BUTTON: 'New project',
  LOADING: 'Loading your projects',
  LOAD_ERROR: "We couldn't load your projects. Check your connection and refresh.",
  EMPTY_KICKER: 'No projects yet',
  EMPTY_TITLE: 'Share the papers your team needs',
  EMPTY_TEXT:
    'A project holds the papers and notes you want your team to read. Add papers to it from your Library and invite people with a link. The rest of your Library stays private.',
  MEMBER_ONE: 'member',
  MEMBER_MANY: 'members',
  PAPER_ONE: 'paper',
  PAPER_MANY: 'papers',
  CREATE_PANEL_TITLE: 'New project',
} as const;

export const createProjectCopy = {
  INTRO: 'Name it after the paper, grant or question you share. You can invite people once it exists.',
  NAME_LABEL: 'Project name',
  NAME_HINT: 'For example: Thesis chapter 3 reading group',
  NAME_REQUIRED: 'Give the project a name.',
  NAME_TOO_LONG: 'Keep the name to 80 characters or fewer.',
  CREATE_BUTTON: 'Create project',
  CANCEL_BUTTON: 'Cancel',
  CREATE_ERROR: "We couldn't create the project. Please try again.",
} as const;

export const projectCopy = {
  PAGE_TITLE: 'Project',
  LOADING: 'Loading the project',
  LOAD_ERROR: "We couldn't load this project. Check your connection and refresh.",
  NO_ACCESS_TITLE: 'You don’t have access to this project',
  NO_ACCESS_TEXT:
    'You may have been removed or left it, or you have not joined it yet. Ask a project member for the current join link.',
  BACK_TO_PROJECTS: 'Back to your projects',
  MEMBERS_KICKER: 'Members',
  OWNER_LABEL: 'owner',
  YOU_LABEL: 'you',
  REMOVE_MEMBER: 'Remove',
  REMOVE_MEMBER_CONFIRM:
    'Remove {name} from this project? The join link is replaced too, so share the new one with anyone who has not joined yet.',
  MEMBER_REMOVED_DONE: 'Member removed. The join link was replaced, so share the new one with anyone who has not joined yet.',
  REMOVE_MEMBER_YES: 'Remove',
  CANCEL: 'Cancel',
  LEAVE: 'Leave project',
  LEAVE_CONFIRM: 'Leave this project? You will need a new join link to come back.',
  LEAVE_YES: 'Leave',
  INVITE_KICKER: 'Invite',
  INVITE_TEXT: 'Anyone with this link who signs in can join and see every paper and note here.',
  COPY_JOIN_LINK: 'Copy join link',
  JOIN_LINK_LOADING: 'Loading the join link',
  JOIN_LINK_ERROR: "We couldn't load the join link. Refresh the page, or make a new link.",
  RESET_LINK: 'Reset link',
  RESET_CONFIRM: 'Make a new link? The old link stops working at once, for anyone who has not joined yet.',
  RESET_YES: 'Make a new link',
  RESET_DONE: 'New join link ready. The old one no longer works.',
  COPY_FOR_NOTION: 'Copy for Notion',
  COPY_FAILED: "We couldn't copy to your clipboard. Please try again.",
  PAPERS_KICKER: 'Papers',
  EMPTY_KICKER: 'No papers yet',
  EMPTY_TITLE: 'Add the first paper from your Library',
  EMPTY_TEXT: 'Open your Library and choose “Add to project” on a paper. Add a note so your team knows why it matters.',
  EMPTY_LINK: 'Go to your Library',
  ADDED_BY: 'Added by',
  NOTE_LABEL: 'Note',
  EDIT_NOTE: 'Edit note',
  ADD_NOTE: 'Add a note',
  SAVE_NOTE: 'Save',
  NOTE_HINT: 'Why this paper matters to the project',
  NOTE_TOO_LONG: 'Keep the note to 2,000 characters or fewer.',
  COMMENT_ZERO: 'Comment',
  COMMENT_ONE: '1 comment',
  COMMENT_MANY: 'comments',
  REMOVE_PAPER: 'Remove',
  REMOVE_PAPER_QUESTION: 'Remove this paper from the project?',
  REMOVE_PAPER_NOTE_ONLY: 'Its note is deleted for everyone.',
  REMOVE_PAPER_NOTE_AND: 'Its note and',
  REMOVE_PAPER_DELETED: 'are deleted for everyone.',
  REMOVE_PAPER_COMMENT_ONE: 'comment',
  REMOVE_PAPER_COMMENT_MANY: 'comments',
  REMOVE_PAPER_YES: 'Remove',
  NOTE_ERROR: "We couldn't save the note. Please try again.",
  REMOVE_PAPER_ERROR: "We couldn't remove that paper. Please try again.",
  REMOVE_MEMBER_ERROR: "We couldn't remove that member. Please try again.",
  LEAVE_ERROR: "We couldn't take you out of the project. Please try again.",
  RESET_ERROR: "We couldn't make a new link. Please try again.",
} as const;

export const commentsCopy = {
  TITLE: 'Comments',
  LOADING: 'Loading comments',
  LOAD_ERROR: "We couldn't load the comments. Check your connection and try again.",
  NO_ACCESS: 'You no longer have access to this project.',
  EMPTY: 'No comments yet. Start the conversation about this paper.',
  TEXT_LABEL: 'Your comment',
  TEXT_REQUIRED: 'Write something first.',
  TEXT_TOO_LONG: 'Keep the comment to 2,000 characters or fewer.',
  ADD_BUTTON: 'Comment',
  DELETE_BUTTON: 'Delete',
  ADD_ERROR: "We couldn't post your comment. Please try again.",
  COMMENTS_FULL: 'This paper already has 300 comments, the most it can hold, so no more can be added.',
  DELETE_ERROR: "We couldn't delete that comment. Please try again.",
} as const;

export const joinCopy = {
  TITLE: 'Joining project',
  JOINING: 'Joining the project…',
  ERROR_TITLE: 'This join link doesn’t work',
  BAD_LINK: 'The link may be incomplete, or the owner made a new one. Ask a project member to send the current link.',
  BACK_TO_PROJECTS: 'Go to your projects',
  FAILED: "We couldn't join the project just now. Please try the link again in a minute.",
} as const;

export const addToProjectCopy = {
  TITLE: 'Add to project',
  LOADING: 'Loading your projects',
  LOAD_ERROR: "We couldn't load your projects. Check your connection and try again.",
  NO_PROJECTS: 'You have no projects yet. Create one to share this paper with your team.',
  CREATE_LINK: 'Create a project',
  PROJECT_LABEL: 'Project',
  PROJECT_REQUIRED: 'Choose a project.',
  NOTE_LABEL: 'Note for your team (optional)',
  NOTE_HINT: 'Why this paper matters to the project',
  NOTE_TOO_LONG: 'Keep the note to 2,000 characters or fewer.',
  ADD_BUTTON: 'Add',
  CANCEL_BUTTON: 'Cancel',
  DONE_BUTTON: 'Done',
  ADD_ERROR: "We couldn't add the paper. Please try again.",
  ADDED: 'Added to',
  ALREADY_ADDED: 'It was already in',
  OPEN_PROJECT: 'Open the project',
  PROJECT_FALLBACK: 'your project',
} as const;

export const projectInputLimits = {
  NAME_MAX: 80,
  NOTE_MAX: 2000,
  COMMENT_MAX: 2000,
} as const;

export const projectRoutes = {
  LIST: '/projects',
  JOIN_PATH: '/projects/join/',
  LIBRARY: '/library',
} as const;

export const humanProjectErrorCodes = [
  'functions/invalid-argument',
  'functions/not-found',
  'functions/permission-denied',
  'functions/failed-precondition',
  'functions/resource-exhausted',
  'functions/unauthenticated',
  'functions/unavailable',
] as const;

export const badJoinLinkErrorCodes = [
  'functions/invalid-argument',
  'functions/not-found',
  'functions/permission-denied',
] as const;

export const commentsFullErrorCode = 'functions/resource-exhausted';

export const accessLostErrorCodes = ['permission-denied', 'not-found'] as const;

export const fallbackMemberName = 'Member';
