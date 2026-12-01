import { Injectable } from '@angular/core';
import { onAuthStateChanged } from 'firebase/auth';
import type { PostHog } from 'posthog-js';

import { environment } from '../../../environments/environment';
import { auth } from '../firebase';
import { analyticsConsent, analyticsEvents, analyticsOptions } from './analytics.constants';
import { hasAnalyticsConsent, isConsentAllowedEvent, projectToken } from './analytics.helper';
import { AnalyticsEventName, AnalyticsProperties } from './analytics.types';

@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private _client: Promise<PostHog | null> = Promise.resolve(null);
  private _isStarted = false;
  private _isLoaded = false;

  public start(): void {
    if (this._isStarted) {
      return;
    }

    this._isStarted = true;
    const token = environment.production ? projectToken() : null;

    if (!token) {
      return;
    }

    if (hasAnalyticsConsent()) {
      this._load(token);

      return;
    }

    window.addEventListener(analyticsConsent.CHANGE_EVENT, (event: Event) => {
      if (!isConsentAllowedEvent(event) || this._isLoaded) {
        return;
      }

      this._load(token);
      this.capture(analyticsEvents.CONSENT_ALLOWED, { surface: 'app' });
    });
  }

  public capture(event: AnalyticsEventName, properties: AnalyticsProperties = {}): void {
    this._run((client) => client.capture(event, properties));
  }

  public reset(): void {
    this._run((client) => client.reset());
  }

  private _load(token: string): void {
    if (this._isLoaded) {
      return;
    }

    this._isLoaded = true;
    this._client = import('posthog-js')
      .then(({ default: posthog }) => {
        posthog.init(token, {
          api_host: analyticsOptions.API_HOST,
          person_profiles: 'identified_only',
          autocapture: false,
          capture_pageview: 'history_change',
          capture_pageleave: true,
          capture_performance: false,
          disable_session_recording: false,
          disable_surveys: true,
          advanced_disable_feature_flags: true,
          capture_exceptions: false,
          capture_dead_clicks: false,
          rageclick: false,
          enable_heatmaps: false,
        });

        return posthog;
      })
      .catch((error: unknown) => {
        console.error('PostHog failed to load', error);

        return null;
      });

    onAuthStateChanged(auth, (user) => {
      if (user) {
        this._run((client) => client.identify(user.uid));
      }
    });
  }

  private _run(action: (client: PostHog) => void): void {
    void this._client.then((client) => {
      if (!client) {
        return;
      }

      try {
        action(client);
      } catch (error) {
        console.error('PostHog call failed', error);
      }
    });
  }
}
