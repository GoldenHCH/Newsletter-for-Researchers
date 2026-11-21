import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { auth } from '../../core/firebase';
import { connectionApi, welcomeConfig } from '../welcome.constants';
import { IConnectionConnected, IConnectionResponse } from '../welcome.interfaces';
import { ConnectionPollStep, ConnectionStatus } from '../welcome.types';

@Injectable({ providedIn: 'root' })
export class ConnectionStatusService {
  private readonly _document = inject(DOCUMENT);
  private _connected: IConnectionConnected | null = null;

  public readonly status$: Observable<ConnectionStatus> = new Observable<ConnectionStatus>((subscriber) => {
    if (this._connected) {
      subscriber.next(this._connected);
      subscriber.complete();

      return undefined;
    }

    const abortController = new AbortController();
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let isChecking = false;
    let isStopped = false;
    let shouldRefreshToken = false;
    let hasRefreshedToken = false;

    const clearPollTimer = (): void => {
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    const stop = (): void => {
      isStopped = true;
      clearPollTimer();
      this._document.removeEventListener('visibilitychange', onVisibilityChange);
    };

    const scheduleCheck = (): void => {
      clearPollTimer();

      if (!isStopped && !this._document.hidden) {
        pollTimer = setTimeout(() => void check(), welcomeConfig.CONNECTION_POLL_MS);
      }
    };

    const check = async (): Promise<void> => {
      if (isStopped || isChecking || this._document.hidden) {
        return;
      }

      isChecking = true;
      clearPollTimer();
      const result = await this._checkOnce(shouldRefreshToken, abortController.signal);
      isChecking = false;
      shouldRefreshToken = false;

      if (isStopped) {
        return;
      }

      if (typeof result !== 'string') {
        this._connected = result;
        subscriber.next(result);
        stop();
        subscriber.complete();

        return;
      }

      if (result === 'stop') {
        subscriber.next({ state: 'waiting' });
        stop();

        return;
      }

      if (result === 'unauthorized' && !hasRefreshedToken) {
        hasRefreshedToken = true;
        shouldRefreshToken = true;
      }

      if (result === 'waiting' || result === 'unauthorized') {
        subscriber.next({ state: 'waiting' });
      }

      scheduleCheck();
    };

    const onVisibilityChange = (): void => {
      if (this._document.hidden) {
        clearPollTimer();

        return;
      }

      void check();
    };

    subscriber.next({ state: 'waiting' });
    this._document.addEventListener('visibilitychange', onVisibilityChange);
    void check();

    return () => {
      stop();
      abortController.abort();
    };
  });

  private async _checkOnce(
    forceRefreshToken: boolean,
    signal: AbortSignal,
  ): Promise<IConnectionConnected | ConnectionPollStep> {
    const user = auth.currentUser;

    if (!user) {
      return 'waiting';
    }

    try {
      const idToken = await user.getIdToken(forceRefreshToken);
      const response = await fetch(connectionApi.PATH, {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store',
        signal,
      });

      if (response.status === connectionApi.UNAUTHORIZED_STATUS) {
        return 'unauthorized';
      }

      if ((connectionApi.STOP_STATUSES as readonly number[]).includes(response.status)) {
        return 'stop';
      }

      const isJson = response.headers.get('content-type')?.includes('application/json') ?? false;

      if (!response.ok || !isJson) {
        return 'retry';
      }

      const body = (await response.json()) as IConnectionResponse;

      if (body.connected) {
        return { state: 'connected', email: body.email || user.email || '' };
      }

      return body.connected === false ? 'waiting' : 'retry';
    } catch (error) {
      if (!signal.aborted) {
        console.error('Could not check the connector status', error);
      }

      return 'retry';
    }
  }
}
