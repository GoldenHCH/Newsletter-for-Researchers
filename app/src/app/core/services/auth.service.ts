import { Injectable, inject } from '@angular/core';
import { GoogleAuthProvider, User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Observable, distinctUntilChanged, map, shareReplay } from 'rxjs';

import { auth, firestore } from '../firebase';
import { collections } from '../firebase.constants';
import { analyticsEvents } from './analytics.constants';
import { AnalyticsService } from './analytics.service';
import { serverSession } from './auth.constants';
import { signOutEverywhere } from './auth.helper';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly _analyticsService = inject(AnalyticsService);
  private _profileEnsuredForUid: string | null = null;

  public readonly user$: Observable<User | null> = new Observable<User | null>((subscriber) =>
    onAuthStateChanged(
      auth,
      (user) => subscriber.next(user),
      (error) => subscriber.error(error),
    ),
  ).pipe(shareReplay({ bufferSize: 1, refCount: true }));

  public readonly uid$: Observable<string | null> = this.user$.pipe(
    map((user) => user?.uid ?? null),
    distinctUntilChanged(),
  );

  public currentUid(): string | null {
    return auth.currentUser?.uid ?? null;
  }

  public async signInWithGoogle(): Promise<void> {
    const credential = await signInWithPopup(auth, new GoogleAuthProvider());
    await this._completeSignIn(credential.user);
    this._analyticsService.capture(analyticsEvents.SIGNED_IN, { method: 'google' });
  }

  public async startServerSession(): Promise<void> {
    const user = auth.currentUser;

    if (!user) {
      throw Object.assign(new Error('Not signed in'), { code: 'no_token' });
    }

    const idToken = await user.getIdToken();
    const response = await fetch(serverSession.URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };

      throw Object.assign(new Error(`Session refused: ${response.status}`), { code: body.error ?? 'unavailable' });
    }
  }

  public async ensureProfile(user: User): Promise<void> {
    if (this._profileEnsuredForUid === user.uid) {
      return;
    }

    await this._ensureUserDocument(user);
    this._profileEnsuredForUid = user.uid;
  }

  public async signOut(): Promise<void> {
    this._profileEnsuredForUid = null;
    this._analyticsService.reset();
    await signOutEverywhere(
      () => fetch(serverSession.URL, { method: 'DELETE', credentials: 'same-origin' }),
      () => signOut(auth),
    );
  }

  private async _completeSignIn(user: User): Promise<void> {
    try {
      await this.ensureProfile(user);
    } catch (error) {
      await this.signOut();
      throw error;
    }
  }

  private async _ensureUserDocument(user: User): Promise<void> {
    const userReference = doc(firestore, collections.USERS, user.uid);
    const existingUser = await getDoc(userReference);

    if (existingUser.exists()) {
      return;
    }

    const email = user.email ?? '';
    await setDoc(userReference, {
      email,
      displayName: user.displayName || email.split('@')[0],
      createdAt: serverTimestamp(),
    });
  }
}
