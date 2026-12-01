import { analyticsConsent, analyticsOptions } from './analytics.constants';

export function projectToken(): string | null {
  const token = typeof POSTHOG_PROJECT_TOKEN === 'string' ? POSTHOG_PROJECT_TOKEN.trim() : '';

  return analyticsOptions.TOKEN_PATTERN.test(token) ? token : null;
}

export function hasAnalyticsConsent(): boolean {
  try {
    return localStorage.getItem(analyticsConsent.STORAGE_KEY) === analyticsConsent.ALLOWED;
  } catch {
    return false;
  }
}

export function isConsentAllowedEvent(event: Event): boolean {
  const detail: unknown = event instanceof CustomEvent ? event.detail : null;

  return typeof detail === 'object' && detail !== null && 'choice' in detail && detail.choice === analyticsConsent.ALLOWED;
}
