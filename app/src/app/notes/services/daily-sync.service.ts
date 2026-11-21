import { Injectable, inject } from '@angular/core';
import { collection, doc, limit, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { Observable, combineLatest, map, of, shareReplay, switchMap } from 'rxjs';

import { firestore } from '../../core/firebase';
import { collections } from '../../core/firebase.constants';
import { AuthService } from '../../core/services/auth.service';
import { noteSourceValues, settingsDocument } from '../notes.constants';
import { IDailySyncState } from '../notes.interfaces';

type ISettings = Afterword.Firestore.Settings.ISettings;

@Injectable({ providedIn: 'root' })
export class DailySyncService {
  private readonly _authService = inject(AuthService);

  public readonly state$: Observable<IDailySyncState> = this._authService.uid$.pipe(
    switchMap((uid) =>
      uid
        ? combineLatest([this._watchSettings(uid), this._watchHasDailySyncNotes(uid)]).pipe(
            map(([settings, hasDailySyncNotes]) => ({ ...settings, hasDailySyncNotes })),
          )
        : of({ isPaused: false, hasSettings: false, hasDailySyncNotes: false }),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  public async setPaused(isPaused: boolean): Promise<void> {
    const uid = this._authService.currentUid();

    if (!uid) {
      throw new Error('Not signed in');
    }

    const settings: ISettings = { dailySyncPaused: isPaused };

    await setDoc(doc(firestore, settingsDocument.COLLECTION, uid), settings, { merge: true });
  }

  private _watchSettings(uid: string): Observable<Omit<IDailySyncState, 'hasDailySyncNotes'>> {
    return new Observable<Omit<IDailySyncState, 'hasDailySyncNotes'>>((subscriber) =>
      onSnapshot(
        doc(firestore, settingsDocument.COLLECTION, uid),
        (snapshot) =>
          subscriber.next({
            isPaused: (snapshot.data() as ISettings | undefined)?.dailySyncPaused === true,
            hasSettings: snapshot.exists(),
          }),
        (error) => subscriber.error(error),
      ),
    );
  }

  private _watchHasDailySyncNotes(uid: string): Observable<boolean> {
    const dailySyncQuery = query(
      collection(firestore, collections.NOTES),
      where('userId', '==', uid),
      where('source', '==', noteSourceValues.DAILY_SYNC),
      limit(1),
    );

    return new Observable<boolean>((subscriber) =>
      onSnapshot(
        dailySyncQuery,
        (snapshot) => subscriber.next(!snapshot.empty),
        (error) => subscriber.error(error),
      ),
    );
  }
}
