import { DocumentReference, getFirestore, Timestamp } from 'firebase-admin/firestore';

import { collections } from '../../constants';
import { IBriefingRunResult } from './briefing-runner.interfaces';
import { firstBriefingConfig, firstBriefingDecisions, firstBriefingStatuses } from './first-briefing.constants';
import {
  debounceWaitMillis,
  decideFirstBriefing,
  isAlreadyExistsError,
  isFirstBriefingInProgress,
  latestCreatedAtMillis,
  markerBlocksNote,
  summarizeEarlierNotes,
  waitFor,
} from './first-briefing.helper';
import { IEarlierNotes, INoteCreation } from './first-briefing.interfaces';
import { FirstBriefingDecision } from './first-briefing.types';

type IOnboarding = Afterword.Firestore.Onboarding.IOnboarding;
type IFirstBriefing = Afterword.Firestore.Onboarding.IFirstBriefing;

export class FirstBriefingService {
  private readonly _firestore = getFirestore();

  public async claim(userId: string, noteId: string, createdAtMillis: number): Promise<FirstBriefingDecision> {
    const markerReference = this._markerReference(userId);
    const existing = await markerReference.get();

    if (markerBlocksNote(existing.exists, this._firstBriefingOf(existing.data()), noteId)) {
      return firstBriefingDecisions.SKIP_ALREADY_CLAIMED;
    }

    const hasReadyBriefing = await this._hasReadyBriefing(userId);
    const earlierNotes: IEarlierNotes = hasReadyBriefing
      ? { earlierNoteCount: 0 }
      : summarizeEarlierNotes(await this._loadNoteCreations(userId), noteId, createdAtMillis);

    try {
      return await this._firestore.runTransaction(async (transaction) => {
        const marker = await transaction.get(markerReference);
        const decision = decideFirstBriefing({
          noteId,
          markerExists: marker.exists,
          marker: this._firstBriefingOf(marker.data()),
          hasReadyBriefing,
          earlierNoteCount: earlierNotes.earlierNoteCount,
        });

        if (decision === firstBriefingDecisions.BUILD) {
          transaction.set(markerReference, this._marker(userId, firstBriefingStatuses.BUILDING, noteId));
        }

        if (decision === firstBriefingDecisions.SKIP_NOT_FIRST_NOTE && !marker.exists && earlierNotes.earliestNoteId) {
          transaction.create(
            markerReference,
            this._marker(userId, firstBriefingStatuses.SKIPPED, earlierNotes.earliestNoteId),
          );
        }

        return decision;
      });
    } catch (error) {
      if (isAlreadyExistsError(error)) {
        return firstBriefingDecisions.SKIP_ALREADY_CLAIMED;
      }

      throw error;
    }
  }

  public async waitForQuiet(userId: string, noteCreatedAtMillis: number, claimedAtMillis: number): Promise<void> {
    let latestNoteMillis = noteCreatedAtMillis;
    let waitMillis = debounceWaitMillis(latestNoteMillis, claimedAtMillis, Date.now());

    while (waitMillis > 0) {
      await waitFor(waitMillis);
      latestNoteMillis = latestCreatedAtMillis(await this._loadNoteCreations(userId)) ?? latestNoteMillis;
      waitMillis = debounceWaitMillis(latestNoteMillis, claimedAtMillis, Date.now());
    }
  }

  public async waitForFinish(userId: string, maxMillis: number): Promise<IFirstBriefing | undefined> {
    const deadline = Date.now() + maxMillis;
    let firstBriefing = await this._loadFirstBriefing(userId);

    while (firstBriefing?.status === firstBriefingStatuses.BUILDING && Date.now() < deadline) {
      await waitFor(firstBriefingConfig.POLL_MS);
      firstBriefing = await this._loadFirstBriefing(userId);
    }

    return firstBriefing;
  }

  public async finish(userId: string, result: IBriefingRunResult): Promise<void> {
    const failed = result.status === firstBriefingStatuses.FAILED;

    await this._markerReference(userId).update({
      'firstBriefing.status': result.status,
      'firstBriefing.briefingId': result.briefingId,
      'firstBriefing.finishedAt': Timestamp.now(),
      ...(result.warning ? { [failed ? 'firstBriefing.error' : 'firstBriefing.warning']: result.warning } : {}),
    });
  }

  public async fail(userId: string, message: string): Promise<void> {
    await this._markerReference(userId).update({
      'firstBriefing.status': firstBriefingStatuses.FAILED,
      'firstBriefing.finishedAt': Timestamp.now(),
      'firstBriefing.error': message,
    });
  }

  public async isInProgress(userId: string): Promise<boolean> {
    return isFirstBriefingInProgress(await this._loadFirstBriefing(userId), Date.now());
  }

  private _markerReference(userId: string): DocumentReference {
    return this._firestore.collection(collections.ONBOARDING).doc(userId);
  }

  private _marker(userId: string, status: IFirstBriefing['status'], noteId: string): IOnboarding {
    return { userId, firstBriefing: { status, noteId, startedAt: Timestamp.now() } };
  }

  private _firstBriefingOf(data: unknown): IFirstBriefing | undefined {
    return (data as IOnboarding | undefined)?.firstBriefing;
  }

  private async _loadFirstBriefing(userId: string): Promise<IFirstBriefing | undefined> {
    const marker = await this._markerReference(userId).get();

    return this._firstBriefingOf(marker.data());
  }

  private async _hasReadyBriefing(userId: string): Promise<boolean> {
    const snapshot = await this._firestore
      .collection(collections.BRIEFINGS)
      .where('userId', '==', userId)
      .where('status', '==', firstBriefingStatuses.READY)
      .limit(1)
      .get();

    return !snapshot.empty;
  }

  private async _loadNoteCreations(userId: string): Promise<INoteCreation[]> {
    const snapshot = await this._firestore
      .collection(collections.NOTES)
      .where('userId', '==', userId)
      .select('createdAt')
      .get();

    return snapshot.docs.map((document) => {
      const createdAt = document.get('createdAt') as Timestamp | undefined;

      return { noteId: document.id, ...(createdAt ? { createdAtMillis: createdAt.toMillis() } : {}) };
    });
  }
}
