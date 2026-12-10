import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { POSTHOG_PROJECT_TOKEN } from '../../secrets.constants';
import { isDocumentId } from '../../library/library.helper';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { projectJoinLinkResetEvent } from '../project-analytics.helper';
import { ProjectMembershipService } from '../project-membership.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const resetProjectJoinLink = onCall<Afterword.Types.IResetProjectJoinLinkRequest, Promise<Afterword.Types.IResetProjectJoinLinkResponse>>(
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

    try {
      const token = await new ProjectMembershipService().resetJoinLink(userId, projectId);
      await new AnalyticsService().capture(projectJoinLinkResetEvent(userId, projectId));

      return { token };
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('resetProjectJoinLink failed', {
        userId,
        projectId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
