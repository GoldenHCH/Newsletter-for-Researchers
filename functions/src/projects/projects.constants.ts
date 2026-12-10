export const projectDocIds = {
  JOIN: 'join',
} as const;

export const projectDefaults = {
  DISPLAY_NAME_MAX: 80,
  FALLBACK_DISPLAY_NAME: 'Member',
  COMMENTS_PER_PAPER_MAX: 300,
  COMMENT_REMOVAL_HEADROOM: 50,
} as const;

export const projectErrors = {
  SIGN_IN: 'Please sign in to use shared projects.',
  PROJECT_ID_REQUIRED: 'Choose a project.',
  ITEM_ID_REQUIRED: 'Choose a paper in the project.',
  LIBRARY_ITEM_ID_REQUIRED: 'Choose a paper from your Library.',
  USER_ID_REQUIRED: 'Choose a member.',
  COMMENT_ID_REQUIRED: 'Choose a comment.',
  NAME_INVALID: 'Give the project a name of up to 80 characters.',
  NOTE_INVALID: 'Keep the note to 2,000 characters or fewer.',
  COMMENT_INVALID: 'Write a comment of up to 2,000 characters.',
  JOIN_LINK_INVALID: 'That join link does not work. Ask a project member for a new one.',
  PROJECT_NOT_FOUND: 'We could not find that project. Please refresh and try again.',
  PAPER_NOT_FOUND: 'That paper is no longer in the project. Please refresh and try again.',
  LIBRARY_ITEM_NOT_FOUND: 'That paper is no longer in your Library. Please refresh and try again.',
  LIBRARY_ITEM_NOT_YOURS: 'You can only add papers from your own Library.',
  NOT_MEMBER: 'You are not a member of that project.',
  OWNER_ONLY: 'Only the project owner can do that.',
  OWNER_CANNOT_LEAVE: 'The owner cannot leave the project.',
  OWNER_CANNOT_BE_REMOVED: 'The owner cannot be removed from the project.',
  PROJECT_FULL: 'This project already has 20 members, the most it can hold.',
  PAPERS_FULL: 'This project already has 200 papers, the most it can hold. Remove one to add another.',
  COMMENTS_FULL: 'This paper already has 300 comments, the most it can hold.',
  NOT_PAPER_ADDER: 'Only the member who added this paper can change its note.',
  CANNOT_REMOVE_PAPER: 'Only the member who added this paper, or the owner, can remove it.',
  CANNOT_DELETE_COMMENT: 'Only the comment\'s author, or the owner, can delete it.',
  FAILED: 'Something went wrong. Please try again in a minute.',
} as const;
