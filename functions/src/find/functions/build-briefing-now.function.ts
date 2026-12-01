import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { ANTHROPIC_API_KEY, OPENALEX_API_KEY, POSTHOG_PROJECT_TOKEN, RESEND_API_KEY, optionalSourceSecrets } from '../../secrets.constants';
import { analyticsEvents, briefingTriggers } from '../../shared/analytics.constants';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { IBriefingRunResult } from '../services/briefing-runner.interfaces';
import { BriefingRunnerService } from '../services/briefing-runner.service';
import { firstBriefingConfig, firstBriefingMessages, firstBriefingStatuses } from '../services/first-briefing.constants';
import { FirstBriefingService } from '../services/first-briefing.service';

export const buildBriefingNow = onCall<
  Afterword.Types.IBuildBriefingNowRequest,
  Promise<Afterword.Types.IBuildBriefingNowResponse>
>({ secrets: [ANTHROPIC_API_KEY, OPENALEX_API_KEY, RESEND_API_KEY, POSTHOG_PROJECT_TOKEN, ...optionalSourceSecrets], timeoutSeconds: 300 }, async (request) => {
  const userId = request.auth?.uid;

  if (!userId) {
    throw new HttpsError('unauthenticated', 'Please sign in to build your briefing.');
  }

  const firstBriefingService = new FirstBriefingService();

  if (await firstBriefingService.isInProgress(userId)) {
    const firstBriefing = await firstBriefingService.waitForFinish(userId, firstBriefingConfig.WAIT_FOR_FIRST_MS);

    if (firstBriefing?.status === firstBriefingStatuses.BUILDING) {
      logger.info('buildBriefingNow gave up waiting for the first briefing', { userId });
      throw new HttpsError('unavailable', firstBriefingMessages.IN_PROGRESS);
    }

    if (firstBriefing?.briefingId) {
      logger.info('buildBriefingNow returned the first briefing', { userId, briefingId: firstBriefing.briefingId });
      const warning = firstBriefing.warning ?? firstBriefing.error;

      return warning ? { briefingId: firstBriefing.briefingId, warning } : { briefingId: firstBriefing.briefingId };
    }

    logger.info('buildBriefingNow building again after the first briefing failed', { userId });
  }

  let result: IBriefingRunResult;

  try {
    result = await new BriefingRunnerService().buildAndSend(userId);
  } catch (error) {
    logger.error('buildBriefingNow failed', { userId, error: errorMessage(error) });
    throw new HttpsError('internal', 'We could not build your briefing. Please try again in a minute.');
  }

  await new AnalyticsService().capture({
    userId,
    event: analyticsEvents.BRIEFING_BUILT,
    properties: { trigger: briefingTriggers.NOW, status: result.status, emailed: result.sent },
  });

  return result.warning ? { briefingId: result.briefingId, warning: result.warning } : { briefingId: result.briefingId };
});
