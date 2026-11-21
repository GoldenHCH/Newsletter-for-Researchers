import { DocumentReference, getFirestore, Timestamp } from 'firebase-admin/firestore';

import { collections } from '../../constants';
import { briefingStatuses } from '../../shared/briefing.constants';
import { IBriefingRunResult } from './briefing-runner.interfaces';
import { firstBriefingDecisions } from './first-briefing.constants';
import { countEarlierNotes, decideFirstBriefing, isFirstBriefingInProgress } from './first-briefing.helper';
import { FirstBriefingDecision } from './first-briefing.types';

type IOnboarding = Afterword.Firestore.Onboarding.IOnboarding;

export class FirstBriefingService {
  private readonly _firestore = getFirestore();

  public async claim(userId: string, noteId: string, createdAtMillis: number): Promise<FirstBriefingDecision> {
    const markerReference = this._markerReference(userId);
    const existingMarker = await markerReference.get();

    if (existingMarker.exists) {
      return decideFirstBriefing({ markerExists: true, hasReadyBriefing: false, earlierNoteCount: 0 });
    }

    const hasReadyBriefing = await this._hasReadyBriefing(userId);

    if (hasReadyBriefing) {
      return decideFirstBriefing({ markerExists: false, hasReadyBriefing, earlierNoteCount: 0 });
    }

    const earlierNoteCount = await this._countEarlierNotes(userId, noteId, createdAtMillis);

    return this._firestore.runTransaction(async (transaction) => {
      const marker = await transaction.get(markerReference);
      const decision = decideFirstBriefing({ markerExists: marker.exists, hasReadyBriefing, earlierNoteCount });

      if (decision === firstBriefingDecisions.BUILD) {
        const onboarding: IOnboarding = {
          userId,
          firstBriefing: { status: briefingStatuses.BUILDING, noteId, startedAt: Timestamp.now() },
        };
        transaction.create(markerReference, onboarding);
      }

      return decision;
    });
  }

  public async finish(userId: string, result: IBriefingRunResult): Promise<void> {
    const failed = result.status === briefingStatuses.FAILED;

    await this._markerReference(userId).update({
      'firstBriefing.status': result.status,
      'firstBriefing.briefingId': result.briefingId,
      'firstBriefing.finishedAt': Timestamp.now(),
      ...(result.warning ? { [failed ? 'firstBriefing.error' : 'firstBriefing.warning']: result.warning } : {}),
    });
  }

  public async fail(userId: string, message: string): Promise<void> {
    await this._markerReference(userId).update({
      'firstBriefing.status': briefingStatuses.FAILED,
      'firstBriefing.finishedAt': Timestamp.now(),
      'firstBriefing.error': message,
    });
  }

  public async isInProgress(userId: string): Promise<boolean> {
    const marker = await this._markerReference(userId).get();
    const onboarding = marker.data() as IOnboarding | undefined;

    return isFirstBriefingInProgress(onboarding?.firstBriefing, Date.now());
  }

  private _markerReference(userId: string): DocumentReference {
    return this._firestore.collection(collections.ONBOARDING).doc(userId);
  }

  private async _hasReadyBriefing(userId: string): Promise<boolean> {
    const snapshot = await this._firestore
      .collection(collections.BRIEFINGS)
      .where('userId', '==', userId)
      .where('status', '==', briefingStatuses.READY)
      .limit(1)
      .get();

    return !snapshot.empty;
  }

  private async _countEarlierNotes(userId: string, noteId: string, createdAtMillis: number): Promise<number> {
    const snapshot = await this._firestore
      .collection(collections.NOTES)
      .where('userId', '==', userId)
      .select('createdAt')
      .get();

    const notes = snapshot.docs.map((document) => {
      const createdAt = document.get('createdAt') as Timestamp | undefined;

      return { noteId: document.id, ...(createdAt ? { createdAtMillis: createdAt.toMillis() } : {}) };
    });

    return countEarlierNotes(notes, noteId, createdAtMillis);
  }
}
