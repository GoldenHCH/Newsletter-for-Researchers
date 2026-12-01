import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { ANTHROPIC_API_KEY, POSTHOG_PROJECT_TOKEN } from '../../secrets.constants';
import { analyticsEvents } from '../../shared/analytics.constants';
import { AnalyticsService } from '../../shared/analytics.service';
import { DescribeWorkError } from '../describe-work.error';
import { DescribeWorkService } from '../describe-work.service';
import { NoteWriterService } from '../note-writer.service';
import { describeWorkConfig, describeWorkErrors } from '../notes.constants';

export const describeWork = onCall<
  Afterword.Types.IDescribeWorkRequest,
  Promise<Afterword.Types.IDescribeWorkResponse>
>({ secrets: [ANTHROPIC_API_KEY, POSTHOG_PROJECT_TOKEN], timeoutSeconds: 60 }, async (request) => {
  const userId = request.auth?.uid;

  if (!userId) {
    throw new HttpsError('unauthenticated', describeWorkErrors.SIGN_IN);
  }

  const text = typeof request.data?.text === 'string' ? request.data.text.trim() : '';

  if (text.length < describeWorkConfig.MIN_TEXT_CHARS) {
    throw new HttpsError('invalid-argument', describeWorkErrors.TEXT_REQUIRED);
  }

  if (text.length > describeWorkConfig.MAX_TEXT_CHARS) {
    throw new HttpsError('invalid-argument', describeWorkErrors.TEXT_TOO_LONG);
  }

  const apiKey = ANTHROPIC_API_KEY.value();

  if (!apiKey) {
    logger.error('describeWork has no Anthropic key', { userId, reason: describeWorkErrors.MISSING_KEY });
    throw new HttpsError('unavailable', describeWorkErrors.UNAVAILABLE);
  }

  const save = request.data?.save === true;
  let note: Afterword.Types.IDescribeWorkResponse['note'];

  try {
    note = await new DescribeWorkService().describe(text, apiKey);
  } catch (error) {
    logger.error('describeWork failed', { userId, error: error instanceof Error ? error.message : String(error) });

    if (error instanceof DescribeWorkError) {
      throw new HttpsError(
        error.failure === 'not-understood' ? 'invalid-argument' : 'unavailable',
        error.message,
      );
    }

    throw new HttpsError('internal', describeWorkErrors.UNAVAILABLE);
  }

  const analytics = new AnalyticsService();

  if (!save) {
    await analytics.capture({ userId, event: analyticsEvents.WORK_DESCRIBED, properties: { saved: false, kind: note.kind } });

    return { note };
  }

  try {
    const noteId = await new NoteWriterService().createAppNote(userId, note);
    logger.info('describeWork saved the note', { userId, noteId });
    await analytics.capture({ userId, event: analyticsEvents.WORK_DESCRIBED, properties: { saved: true, kind: note.kind } });

    return { note, noteId };
  } catch (error) {
    logger.error('describeWork could not save the note', {
      userId,
      error: error instanceof Error ? error.message : String(error),
    });
    throw new HttpsError('internal', describeWorkErrors.SAVE_FAILED);
  }
});
