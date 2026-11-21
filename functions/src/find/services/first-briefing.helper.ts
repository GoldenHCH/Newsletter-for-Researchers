import { firestoreErrorCodes, firstBriefingConfig, firstBriefingDecisions, firstBriefingStatuses } from './first-briefing.constants';
import { IEarlierNotes, IFirstBriefingMarker, IFirstBriefingState, INoteCreation } from './first-briefing.interfaces';
import { FirstBriefingDecision } from './first-briefing.types';

export function markerBlocksNote(markerExists: boolean, marker: IFirstBriefingMarker | undefined, noteId: string): boolean {
  if (!markerExists) {
    return false;
  }

  return !(marker?.status === firstBriefingStatuses.SKIPPED && marker.noteId === noteId);
}

export function decideFirstBriefing(state: IFirstBriefingState): FirstBriefingDecision {
  if (markerBlocksNote(state.markerExists, state.marker, state.noteId)) {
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

export function summarizeEarlierNotes(notes: INoteCreation[], noteId: string, createdAtMillis: number): IEarlierNotes {
  const earlier = notes
    .filter(
      (note): note is Required<INoteCreation> =>
        note.noteId !== noteId && note.createdAtMillis !== undefined && note.createdAtMillis < createdAtMillis,
    )
    .sort((first, second) => first.createdAtMillis - second.createdAtMillis);

  return earlier.length > 0
    ? { earlierNoteCount: earlier.length, earliestNoteId: earlier[0].noteId }
    : { earlierNoteCount: 0 };
}

export function latestCreatedAtMillis(notes: INoteCreation[]): number | undefined {
  const times = notes
    .map((note) => note.createdAtMillis)
    .filter((createdAtMillis): createdAtMillis is number => createdAtMillis !== undefined);

  return times.length > 0 ? Math.max(...times) : undefined;
}

export function debounceWaitMillis(latestNoteMillis: number, claimedAtMillis: number, nowMillis: number): number {
  const untilQuiet = latestNoteMillis + firstBriefingConfig.QUIET_MS - nowMillis;
  const untilCap = claimedAtMillis + firstBriefingConfig.DEBOUNCE_CAP_MS - nowMillis;

  return Math.max(0, Math.min(untilQuiet, untilCap));
}

export function isFirstBriefingInProgress(
  firstBriefing: Afterword.Firestore.Onboarding.IFirstBriefing | undefined,
  nowMillis: number,
): boolean {
  if (!firstBriefing || firstBriefing.status !== firstBriefingStatuses.BUILDING) {
    return false;
  }

  const windowMillis = firstBriefingConfig.IN_PROGRESS_MINUTES * firstBriefingConfig.MILLISECONDS_PER_MINUTE;

  return nowMillis - firstBriefing.startedAt.toMillis() < windowMillis;
}

export function isAlreadyExistsError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;

  return code === firestoreErrorCodes.ALREADY_EXISTS_NUMBER || code === firestoreErrorCodes.ALREADY_EXISTS_NAME;
}

export function waitFor(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
