import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { gatedProjectSecrets } from '../../secrets.constants';
import { isDocumentId } from '../../library/library.helper';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { memberDisplayName } from '../project-access.helper';
import { projectCommentAddedEvent } from '../project-analytics.helper';
import { ProjectCommentService } from '../project-comment.service';
import { cleanComment } from '../project-text.helper';
import { projectPlanActions, projectPlanFeatures } from '../project-plan.constants';
import { ProjectPlanService } from '../project-plan.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const addProjectComment = onCall<Afterword.Types.IAddProjectCommentRequest, Promise<Afterword.Types.IAddProjectCommentResponse>>(
  { secrets: gatedProjectSecrets, timeoutSeconds: 30 },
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

    const text = cleanComment(request.data?.text);

    if (text === null) {
      throw new HttpsError('invalid-argument', projectErrors.COMMENT_INVALID);
    }

    await new ProjectPlanService().require(userId, projectPlanFeatures.PROJECTS, projectPlanActions.ADD_COMMENT, projectId);

    try {
      const authorName = memberDisplayName(request.auth?.token.name);
      const commentId = await new ProjectCommentService().add(userId, authorName, projectId, itemId, text);
      await new AnalyticsService().capture(projectCommentAddedEvent(userId, projectId));

      return { commentId };
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('addProjectComment failed', {
        userId,
        projectId,
        itemId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
