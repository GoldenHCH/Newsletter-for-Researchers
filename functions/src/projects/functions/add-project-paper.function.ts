import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { gatedProjectSecrets } from '../../secrets.constants';
import { isDocumentId } from '../../library/library.helper';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { memberDisplayName } from '../project-access.helper';
import { projectPaperAddedEvent } from '../project-analytics.helper';
import { ProjectPaperService } from '../project-paper.service';
import { cleanPaperNote } from '../project-text.helper';
import { projectPlanActions, projectPlanFeatures } from '../project-plan.constants';
import { ProjectPlanService } from '../project-plan.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const addProjectPaper = onCall<Afterword.Types.IAddProjectPaperRequest, Promise<Afterword.Types.IAddProjectPaperResponse>>(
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

    const libraryItemId = request.data?.libraryItemId;

    if (!isDocumentId(libraryItemId)) {
      throw new HttpsError('invalid-argument', projectErrors.LIBRARY_ITEM_ID_REQUIRED);
    }

    const note = cleanPaperNote(request.data?.note);

    if (note === null) {
      throw new HttpsError('invalid-argument', projectErrors.NOTE_INVALID);
    }

    await new ProjectPlanService().require(userId, projectPlanFeatures.PROJECTS, projectPlanActions.ADD_PAPER, projectId);

    try {
      const author = { addedBy: userId, addedByName: memberDisplayName(request.auth?.token.name) };
      const result = await new ProjectPaperService().add(author, projectId, libraryItemId, note);

      if (result.added) {
        await new AnalyticsService().capture(projectPaperAddedEvent(userId, projectId, result.kind, result.hasNote));
      }

      return { itemId: result.itemId, added: result.added };
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('addProjectPaper failed', {
        userId,
        projectId,
        libraryItemId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
