import { analyticsOptions } from './analytics.constants';

export function projectToken(): string | null {
  const token = typeof POSTHOG_PROJECT_TOKEN === 'string' ? POSTHOG_PROJECT_TOKEN.trim() : '';

  return analyticsOptions.TOKEN_PATTERN.test(token) ? token : null;
}
