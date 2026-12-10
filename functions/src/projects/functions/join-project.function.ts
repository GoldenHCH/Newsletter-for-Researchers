import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { gatedProjectSecrets } from '../../secrets.constants';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { memberDisplayName } from '../project-access.helper';
import { projectJoinedEvent } from '../project-analytics.helper';
import { ProjectMembershipService } from '../project-membership.service';
import { projectPlanActions, projectPlanFeatures } from '../project-plan.constants';
import { ProjectPlanService } from '../project-plan.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const joinProject = onCall<Afterword.Types.IJoinProjectRequest, Promise<Afterword.Types.IJoinProjectResponse>>(
  { secrets: gatedProjectSecrets, timeoutSeconds: 30 },
  async (request) => {
    const userId = request.auth?.uid;

    if (!userId) {
      throw new HttpsError('unauthenticated', projectErrors.SIGN_IN);
    }

    await new ProjectPlanService().require(userId, projectPlanFeatures.TEAMS, projectPlanActions.JOIN_PROJECT);

    try {
      const displayName = memberDisplayName(request.auth?.token.name);
      const result = await new ProjectMembershipService().join(userId, displayName, request.data?.token);

      if (!result.alreadyMember) {
        await new AnalyticsService().capture(projectJoinedEvent(userId, result.projectId, result.memberCount));
      }

      return { projectId: result.projectId, alreadyMember: result.alreadyMember };
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('joinProject failed', {
        userId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
