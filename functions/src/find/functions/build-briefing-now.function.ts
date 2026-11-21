import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { ANTHROPIC_API_KEY, OPENALEX_API_KEY, RESEND_API_KEY, optionalSourceSecrets } from '../../secrets.constants';
import { IBriefingRunResult } from '../services/briefing-runner.interfaces';
import { BriefingRunnerService } from '../services/briefing-runner.service';
import { firstBriefingMessages } from '../services/first-briefing.constants';
import { FirstBriefingService } from '../services/first-briefing.service';

export const buildBriefingNow = onCall<
  Afterword.Types.IBuildBriefingNowRequest,
  Promise<Afterword.Types.IBuildBriefingNowResponse>
>({ secrets: [ANTHROPIC_API_KEY, OPENALEX_API_KEY, RESEND_API_KEY, ...optionalSourceSecrets], timeoutSeconds: 300 }, async (request) => {
  const userId = request.auth?.uid;

  if (!userId) {
    throw new HttpsError('unauthenticated', 'Please sign in to build your briefing.');
  }

  if (await new FirstBriefingService().isInProgress(userId)) {
    logger.info('buildBriefingNow skipped: first briefing in progress', { userId });
    throw new HttpsError('unavailable', firstBriefingMessages.IN_PROGRESS);
  }

  let result: IBriefingRunResult;

  try {
    result = await new BriefingRunnerService().buildAndSend(userId);
  } catch (error) {
    logger.error('buildBriefingNow failed', { userId, error: error instanceof Error ? error.message : String(error) });
    throw new HttpsError('internal', 'We could not build your briefing. Please try again in a minute.');
  }

  return result.warning ? { briefingId: result.briefingId, warning: result.warning } : { briefingId: result.briefingId };
});
