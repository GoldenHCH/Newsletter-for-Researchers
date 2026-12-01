import * as logger from 'firebase-functions/logger';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';

import { collections, demoUser } from '../../constants';
import { ANTHROPIC_API_KEY, OPENALEX_API_KEY, POSTHOG_PROJECT_TOKEN, RESEND_API_KEY, optionalSourceSecrets } from '../../secrets.constants';
import { analyticsEvents, briefingTriggers } from '../../shared/analytics.constants';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { noteSources } from '../../shared/note.constants';
import { IBriefingRunResult } from '../services/briefing-runner.interfaces';
import { BriefingRunnerService } from '../services/briefing-runner.service';
import { firstBriefingConfig, firstBriefingDecisions, firstBriefingMessages } from '../services/first-briefing.constants';
import { FirstBriefingService } from '../services/first-briefing.service';
import { FirstBriefingDecision } from '../services/first-briefing.types';

export const buildFirstBriefing = onDocumentCreated(
  {
    document: `${collections.NOTES}/{noteId}`,
    secrets: [ANTHROPIC_API_KEY, OPENALEX_API_KEY, RESEND_API_KEY, POSTHOG_PROJECT_TOKEN, ...optionalSourceSecrets],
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

    if (userId === demoUser.UID) {
      logger.info('buildFirstBriefing skipped', { userId, noteId, reason: 'demo-user' });

      return;
    }

    const firstBriefing = new FirstBriefingService();
    const createdAtMillis = note.createdAt ? note.createdAt.toMillis() : Date.now();
    let decision: FirstBriefingDecision;

    try {
      decision = await firstBriefing.claim(userId, noteId, createdAtMillis);
    } catch (error) {
      logger.error('buildFirstBriefing could not check the user', { userId, noteId, error: errorMessage(error) });

      return;
    }

    if (decision !== firstBriefingDecisions.BUILD) {
      logger.info('buildFirstBriefing skipped', { userId, noteId, reason: decision });

      return;
    }

    const claimedAtMillis = Date.now();
    let result: IBriefingRunResult;

    try {
      if (note.source !== noteSources.APP) {
        await firstBriefing.waitForQuiet(userId, createdAtMillis, claimedAtMillis);
      }

      result = await new BriefingRunnerService().buildAndSend(userId);
    } catch (error) {
      logger.error('buildFirstBriefing failed', { userId, noteId, error: errorMessage(error) });
      await firstBriefing
        .fail(userId, firstBriefingMessages.UNEXPECTED)
        .catch((markError: unknown) =>
          logger.error('buildFirstBriefing could not mark the failure', { userId, error: errorMessage(markError) }),
        );

      return;
    }

    await new AnalyticsService().capture({
      userId,
      event: analyticsEvents.BRIEFING_BUILT,
      properties: { trigger: briefingTriggers.FIRST, status: result.status, emailed: result.sent, note_source: note.source ?? null },
    });

    try {
      await firstBriefing.finish(userId, result);
      logger.info('buildFirstBriefing finished', {
        userId,
        noteId,
        briefingId: result.briefingId,
        status: result.status,
        sent: result.sent,
        elapsedMs: Date.now() - claimedAtMillis,
      });
    } catch (error) {
      logger.error('buildFirstBriefing built the briefing but could not record it', {
        userId,
        noteId,
        briefingId: result.briefingId,
        sent: result.sent,
        error: errorMessage(error),
      });
    }
  },
);
