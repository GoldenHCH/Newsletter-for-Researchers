import { briefingStatuses } from '../../shared/briefing.constants';
import { firstBriefingConfig, firstBriefingDecisions } from './first-briefing.constants';
import { IFirstBriefingState, INoteCreation } from './first-briefing.interfaces';
import { FirstBriefingDecision } from './first-briefing.types';

export function decideFirstBriefing(state: IFirstBriefingState): FirstBriefingDecision {
  if (state.markerExists) {
    return firstBriefingDecisions.SKIP_ALREADY_CLAIMED;
  }

  if (state.hasReadyBriefing) {
    return firstBriefingDecisions.SKIP_HAS_BRIEFING;
  }

  if (state.earlierNoteCount > 0) {
    return firstBriefingDecisions.SKIP_NOT_FIRST_NOTE;
  }

  return firstBriefingDecisions.BUILD;
}

export function countEarlierNotes(notes: INoteCreation[], noteId: string, createdAtMillis: number): number {
  return notes.filter(
    (note) => note.noteId !== noteId && note.createdAtMillis !== undefined && note.createdAtMillis < createdAtMillis,
  ).length;
}

export function isFirstBriefingInProgress(
  firstBriefing: Afterword.Firestore.Onboarding.IFirstBriefing | undefined,
  nowMillis: number,
): boolean {
  if (!firstBriefing || firstBriefing.status !== briefingStatuses.BUILDING) {
    return false;
  }

  const windowMillis = firstBriefingConfig.IN_PROGRESS_MINUTES * firstBriefingConfig.MILLISECONDS_PER_MINUTE;

  return nowMillis - firstBriefing.startedAt.toMillis() < windowMillis;
}

export function waitFor(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
