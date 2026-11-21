import * as logger from 'firebase-functions/logger';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';

import { collections } from '../../constants';
import { ANTHROPIC_API_KEY, OPENALEX_API_KEY, RESEND_API_KEY, optionalSourceSecrets } from '../../secrets.constants';
import { BriefingRunnerService } from '../services/briefing-runner.service';
import { firstBriefingConfig, firstBriefingDecisions, firstBriefingMessages } from '../services/first-briefing.constants';
import { waitFor } from '../services/first-briefing.helper';
import { FirstBriefingService } from '../services/first-briefing.service';
import { FirstBriefingDecision } from '../services/first-briefing.types';

export const buildFirstBriefing = onDocumentCreated(
  {
    document: `${collections.NOTES}/{noteId}`,
    secrets: [ANTHROPIC_API_KEY, OPENALEX_API_KEY, RESEND_API_KEY, ...optionalSourceSecrets],
    timeoutSeconds: firstBriefingConfig.TIMEOUT_SECONDS,
  },
  async (event): Promise<void> => {
    const noteId = event.params.noteId;
    const note = event.data?.data() as Afterword.Firestore.Note.INote | undefined;
    const userId = note?.userId;

    if (!userId) {
      logger.warn('buildFirstBriefing skipped: note has no user', { noteId });

      return;
    }

    const firstBriefing = new FirstBriefingService();
    const createdAtMillis = note.createdAt ? note.createdAt.toMillis() : Date.now();
    let decision: FirstBriefingDecision;

    try {
      decision = await firstBriefing.claim(userId, noteId, createdAtMillis);
    } catch (error) {
      logger.error('buildFirstBriefing could not check the user', { userId, noteId, error: messageOf(error) });

      return;
    }

    if (decision !== firstBriefingDecisions.BUILD) {
      logger.info('buildFirstBriefing skipped', { userId, noteId, reason: decision });

      return;
    }

    await waitFor(firstBriefingConfig.SETTLE_MS);

    try {
      const result = await new BriefingRunnerService().buildAndSend(userId);
      await firstBriefing.finish(userId, result);
      logger.info('buildFirstBriefing finished', {
        userId,
        noteId,
        briefingId: result.briefingId,
        status: result.status,
        sent: result.sent,
      });
    } catch (error) {
      logger.error('buildFirstBriefing failed', { userId, noteId, error: messageOf(error) });
      await firstBriefing
        .fail(userId, firstBriefingMessages.UNEXPECTED)
        .catch((markError: unknown) =>
          logger.error('buildFirstBriefing could not mark the failure', { userId, error: messageOf(markError) }),
        );
    }
  },
);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
