import { Injectable, inject } from '@angular/core';
import { collection, doc, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Observable, of, shareReplay, switchMap } from 'rxjs';

import { firestore, functions } from '../../core/firebase';
import { callableNames, collections } from '../../core/firebase.constants';
import { AuthService } from '../../core/services/auth.service';

type INote = Afterword.Firestore.Note.INote;
type IOnboarding = Afterword.Firestore.Onboarding.IOnboarding;
type IFirstBriefing = Afterword.Firestore.Onboarding.IFirstBriefing;

@Injectable({ providedIn: 'root' })
export class OnboardingService {
  private readonly _authService = inject(AuthService);
  private _welcomeCheckedForUid: string | null = null;

  public readonly notes$: Observable<INote[]> = this._authService.uid$.pipe(
    switchMap((uid) => (uid ? this._watchNotes(uid) : of([]))),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  public readonly firstBriefing$: Observable<IFirstBriefing | null> = this._authService.uid$.pipe(
    switchMap((uid) => (uid ? this._watchFirstBriefing(uid) : of(null))),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  public markWelcomed(uid: string): void {
    this._welcomeCheckedForUid = uid;
  }

  public async shouldWelcome(uid: string): Promise<boolean> {
    if (this._welcomeCheckedForUid === uid) {
      return false;
    }

    this.markWelcomed(uid);
    const anyNoteQuery = query(collection(firestore, collections.NOTES), where('userId', '==', uid), limit(1));
    const snapshot = await getDocs(anyNoteQuery);

    return snapshot.empty;
  }

  public async describeAndSave(text: string): Promise<Afterword.Types.IDescribeWorkResponse> {
    const describeWork = httpsCallable<Afterword.Types.IDescribeWorkRequest, Afterword.Types.IDescribeWorkResponse>(
      functions,
      callableNames.DESCRIBE_WORK,
    );
    const result = await describeWork({ text, save: true });

    return result.data;
  }

  private _watchNotes(uid: string): Observable<INote[]> {
    const notesQuery = query(collection(firestore, collections.NOTES), where('userId', '==', uid));

    return new Observable<INote[]>((subscriber) =>
      onSnapshot(
        notesQuery,
        (snapshot) =>
          subscriber.next(
            snapshot.docs
              .map((document) => ({
                ...(document.data({ serverTimestamps: 'estimate' }) as INote),
                id: document.id,
              }))
              .sort((first, second) => (first.createdAt?.toMillis() ?? 0) - (second.createdAt?.toMillis() ?? 0)),
          ),
        (error) => subscriber.error(error),
      ),
    );
  }

  private _watchFirstBriefing(uid: string): Observable<IFirstBriefing | null> {
    return new Observable<IFirstBriefing | null>((subscriber) =>
      onSnapshot(
        doc(firestore, collections.ONBOARDING, uid),
        (snapshot) => {
          const onboarding = snapshot.exists() ? (snapshot.data({ serverTimestamps: 'estimate' }) as IOnboarding) : null;
          subscriber.next(onboarding?.firstBriefing ?? null);
        },
        (error) => {
          console.error('Could not watch the first briefing', error);
          subscriber.next(null);
        },
      ),
    );
  }
}
