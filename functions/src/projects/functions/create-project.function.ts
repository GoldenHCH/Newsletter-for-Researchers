import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { POSTHOG_PROJECT_TOKEN } from '../../secrets.constants';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { memberDisplayName } from '../project-access.helper';
import { projectCreatedEvent } from '../project-analytics.helper';
import { ProjectMembershipService } from '../project-membership.service';
import { cleanProjectName } from '../project-text.helper';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const createProject = onCall<Afterword.Types.ICreateProjectRequest, Promise<Afterword.Types.ICreateProjectResponse>>(
  { secrets: [POSTHOG_PROJECT_TOKEN], timeoutSeconds: 30 },
  async (request) => {
    const userId = request.auth?.uid;

    if (!userId) {
      throw new HttpsError('unauthenticated', projectErrors.SIGN_IN);
    }

    const name = cleanProjectName(request.data?.name);

    if (name === null) {
      throw new HttpsError('invalid-argument', projectErrors.NAME_INVALID);
    }

    try {
      const displayName = memberDisplayName(request.auth?.token.name);
      const projectId = await new ProjectMembershipService().create(userId, displayName, name);
      await new AnalyticsService().capture(projectCreatedEvent(userId, projectId));

      return { projectId };
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('createProject failed', {
        userId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
