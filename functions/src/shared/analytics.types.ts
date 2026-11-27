import { analyticsEvents, briefingTriggers } from './analytics.constants';

export type AnalyticsEventName = (typeof analyticsEvents)[keyof typeof analyticsEvents];
export type BriefingTrigger = (typeof briefingTriggers)[keyof typeof briefingTriggers];
export type AnalyticsPropertyValue = string | number | boolean | null;
