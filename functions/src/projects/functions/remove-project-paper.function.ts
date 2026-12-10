import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { POSTHOG_PROJECT_TOKEN } from '../../secrets.constants';
import { isDocumentId } from '../../library/library.helper';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { projectPaperRemovedEvent } from '../project-analytics.helper';
import { ProjectPaperService } from '../project-paper.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const removeProjectPaper = onCall<Afterword.Types.IRemoveProjectPaperRequest, Promise<Afterword.Types.IRemoveProjectPaperResponse>>(
  { secrets: [POSTHOG_PROJECT_TOKEN], timeoutSeconds: 120 },
  async (request) => {
    const userId = request.auth?.uid;

    if (!userId) {
      throw new HttpsError('unauthenticated', projectErrors.SIGN_IN);
    }

    const projectId = request.data?.projectId;

    if (!isDocumentId(projectId)) {
      throw new HttpsError('invalid-argument', projectErrors.PROJECT_ID_REQUIRED);
    }

    const itemId = request.data?.itemId;

    if (!isDocumentId(itemId)) {
      throw new HttpsError('invalid-argument', projectErrors.ITEM_ID_REQUIRED);
    }

    try {
      const removed = await new ProjectPaperService().remove(userId, projectId, itemId);

      if (removed) {
        await new AnalyticsService().capture(projectPaperRemovedEvent(userId, projectId));
      }

      return {};
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('removeProjectPaper failed', {
        userId,
        projectId,
        itemId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
