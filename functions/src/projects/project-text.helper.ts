import { projectLimits } from './project-limits.constants';

export function cleanProjectName(input: unknown): string | null {
  if (typeof input !== 'string') {
    return null;
  }

  const cleaned = input.trim().replace(/\s+/g, ' ');

  if (cleaned.length === 0 || cleaned.length > projectLimits.NAME_MAX) {
    return null;
  }

  return cleaned;
}

export function cleanPaperNote(input: unknown): string | null {
  if (input === undefined || input === null) {
    return '';
  }

  if (typeof input !== 'string') {
    return null;
  }

  const cleaned = input.trim();

  if (cleaned.length > projectLimits.NOTE_MAX) {
    return null;
  }

  return cleaned;
}

export function cleanComment(input: unknown): string | null {
  if (typeof input !== 'string') {
    return null;
  }

  const cleaned = input.trim();

  if (cleaned.length === 0 || cleaned.length > projectLimits.COMMENT_MAX) {
    return null;
  }

  return cleaned;
}
