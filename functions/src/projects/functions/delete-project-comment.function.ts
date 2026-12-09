import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { POSTHOG_PROJECT_TOKEN } from '../../secrets.constants';
import { isDocumentId } from '../../library/library.helper';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { projectCommentDeletedEvent } from '../project-analytics.helper';
import { ProjectCommentService } from '../project-comment.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const deleteProjectComment = onCall<Afterword.Types.IDeleteProjectCommentRequest, Promise<Afterword.Types.IDeleteProjectCommentResponse>>(
  { secrets: [POSTHOG_PROJECT_TOKEN], timeoutSeconds: 30 },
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

    const commentId = request.data?.commentId;

    if (!isDocumentId(commentId)) {
      throw new HttpsError('invalid-argument', projectErrors.COMMENT_ID_REQUIRED);
    }

    try {
      const deleted = await new ProjectCommentService().delete(userId, projectId, itemId, commentId);

      if (deleted) {
        await new AnalyticsService().capture(projectCommentDeletedEvent(userId, projectId));
      }

      return {};
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('deleteProjectComment failed', {
        userId,
        projectId,
        itemId,
        commentId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
