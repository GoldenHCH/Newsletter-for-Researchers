import { AnalyticsEventName, AnalyticsPropertyValue } from './analytics.types';

export interface IAnalyticsEvent {
  userId: string;
  event: AnalyticsEventName;
  properties: Record<string, AnalyticsPropertyValue>;
}

export interface IAnalyticsClient {
  capture(message: { distinctId: string; event: string; properties: Record<string, AnalyticsPropertyValue> }): void;
  flush(): Promise<unknown>;
}
