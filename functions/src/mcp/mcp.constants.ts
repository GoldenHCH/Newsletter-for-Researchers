import contract from './connector.contract.json';

export const mcpAuth = {
  KEY_HEADER: contract.keyHeader,
} as const;

export const mcpLimits = {
  ANGLE_MIN_LENGTH: contract.searchPapers.angle.minLength,
  ANGLE_MAX_LENGTH: contract.searchPapers.angle.maxLength,
  KEYWORDS_MAX_COUNT: contract.searchPapers.keywords.maxCount,
  KEYWORD_MAX_LENGTH: contract.searchPapers.keywords.maxLength,
  PAPERS_DEFAULT_LIMIT: contract.searchPapers.limit.default,
  PAPERS_MAX_LIMIT: contract.searchPapers.limit.max,
  QUERY_MAX_LENGTH: contract.searchLibrary.query.maxLength,
  LIBRARY_DEFAULT_LIMIT: contract.searchLibrary.limit.default,
  LIBRARY_MAX_LIMIT: contract.searchLibrary.limit.max,
  QUERY_WORD_MIN_LENGTH: 2,
} as const;

export const mcpErrors = {
  METHOD_NOT_ALLOWED: 'Send a POST request with a JSON body.',
  UNAUTHORIZED: 'Unauthorized',
  BODY_REQUIRED: 'Send a JSON object as the request body.',
  ANGLE_REQUIRED: `Describe what to search for in "angle", between ${mcpLimits.ANGLE_MIN_LENGTH} and ${mcpLimits.ANGLE_MAX_LENGTH} characters.`,
  KEYWORDS_INVALID: `Send "keywords" as up to ${mcpLimits.KEYWORDS_MAX_COUNT} short words or phrases, ${mcpLimits.KEYWORD_MAX_LENGTH} characters each at most.`,
  PAPERS_LIMIT_INVALID: `Send "limit" as a whole number from 1 to ${mcpLimits.PAPERS_MAX_LIMIT}.`,
  USER_ID_REQUIRED: 'Send the "userId" of the account whose Library to search.',
  NOTE_ID_INVALID: 'Send "noteId" as the id of one of the account\'s notes.',
  QUERY_INVALID: `Send "query" as plain words, ${mcpLimits.QUERY_MAX_LENGTH} characters at most.`,
  LIBRARY_LIMIT_INVALID: `Send "limit" as a whole number from 1 to ${mcpLimits.LIBRARY_MAX_LIMIT}.`,
  PAPER_SEARCH_FAILED: 'The paper search did not answer. Try again in a minute.',
  LIBRARY_SEARCH_FAILED: 'The Library search did not answer. Try again in a minute.',
} as const;
