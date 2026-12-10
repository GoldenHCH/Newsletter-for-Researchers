import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { POSTHOG_PROJECT_TOKEN } from '../../secrets.constants';
import { isDocumentId } from '../../library/library.helper';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { projectLeftEvent } from '../project-analytics.helper';
import { ProjectMembershipService } from '../project-membership.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const leaveProject = onCall<Afterword.Types.ILeaveProjectRequest, Promise<Afterword.Types.ILeaveProjectResponse>>(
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
      await new ProjectMembershipService().leave(userId, projectId);
      await new AnalyticsService().capture(projectLeftEvent(userId, projectId));

      return {};
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('leaveProject failed', {
        userId,
        projectId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
