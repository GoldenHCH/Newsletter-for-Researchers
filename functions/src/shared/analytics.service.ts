import * as logger from 'firebase-functions/logger';
import { PostHog } from 'posthog-node';

import { POSTHOG_PROJECT_TOKEN } from '../secrets.constants';
import { analyticsConfig } from './analytics.constants';
import { IAnalyticsClient, IAnalyticsEvent } from './analytics.interfaces';
import { errorMessage } from './error.helper';

let sharedClient: PostHog | null = null;

function defaultClient(): IAnalyticsClient | null {
  let token = '';

  try {
    token = POSTHOG_PROJECT_TOKEN.value().trim();
  } catch {
    token = '';
  }

  if (!token) {
    return null;
  }

  sharedClient ??= new PostHog(token, { host: analyticsConfig.HOST, flushAt: 1, flushInterval: 0 });

  return sharedClient;
}

export class AnalyticsService {
  private readonly _client: IAnalyticsClient | null;
  private readonly _timeoutMs: number;

  constructor(client: IAnalyticsClient | null = defaultClient(), timeoutMs: number = analyticsConfig.FLUSH_TIMEOUT_MS) {
    this._client = client;
    this._timeoutMs = timeoutMs;
  }

  public async capture(analyticsEvent: IAnalyticsEvent): Promise<void> {
    if (!this._client || !analyticsEvent.userId) {
      return;
    }

    let timer: NodeJS.Timeout | undefined;

    try {
      this._client.capture({ distinctId: analyticsEvent.userId, event: analyticsEvent.event, properties: analyticsEvent.properties });
      await Promise.race([
        this._client.flush(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('flush timed out')), this._timeoutMs);
        }),
      ]);
    } catch (error) {
      logger.warn('analytics capture failed', { event: analyticsEvent.event, error: errorMessage(error) });
    } finally {
      clearTimeout(timer);
    }
  }
}
