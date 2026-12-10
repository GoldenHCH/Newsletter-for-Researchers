import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { POSTHOG_PROJECT_TOKEN } from '../../secrets.constants';
import { isDocumentId } from '../../library/library.helper';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { projectMemberRemovedEvent } from '../project-analytics.helper';
import { ProjectMembershipService } from '../project-membership.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const removeProjectMember = onCall<Afterword.Types.IRemoveProjectMemberRequest, Promise<Afterword.Types.IRemoveProjectMemberResponse>>(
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

    const memberId = request.data?.userId;

    if (!isDocumentId(memberId)) {
      throw new HttpsError('invalid-argument', projectErrors.USER_ID_REQUIRED);
    }

    try {
      const removed = await new ProjectMembershipService().removeMember(userId, projectId, memberId);

      if (removed) {
        await new AnalyticsService().capture(projectMemberRemovedEvent(userId, projectId));
      }

      return {};
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('removeProjectMember failed', {
        userId,
        projectId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
