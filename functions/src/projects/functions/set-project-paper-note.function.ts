import * as logger from 'firebase-functions/logger';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

import { gatedProjectSecrets } from '../../secrets.constants';
import { isDocumentId } from '../../library/library.helper';
import { AnalyticsService } from '../../shared/analytics.service';
import { errorMessage } from '../../shared/error.helper';
import { projectPaperNoteSavedEvent } from '../project-analytics.helper';
import { ProjectPaperService } from '../project-paper.service';
import { cleanPaperNote } from '../project-text.helper';
import { projectPlanActions, projectPlanFeatures } from '../project-plan.constants';
import { ProjectPlanService } from '../project-plan.service';
import { ProjectError } from '../project.error';
import { projectErrors } from '../projects.constants';

export const setProjectPaperNote = onCall<Afterword.Types.ISetProjectPaperNoteRequest, Promise<Afterword.Types.ISetProjectPaperNoteResponse>>(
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

    const note = cleanPaperNote(request.data?.note);

    if (note === null) {
      throw new HttpsError('invalid-argument', projectErrors.NOTE_INVALID);
    }

    await new ProjectPlanService().require(userId, projectPlanFeatures.PROJECTS, projectPlanActions.SET_PAPER_NOTE, projectId);

    try {
      await new ProjectPaperService().setNote(userId, projectId, itemId, note);
      await new AnalyticsService().capture(projectPaperNoteSavedEvent(userId, projectId, note.length > 0));

      return {};
    } catch (error) {
      if (error instanceof ProjectError) {
        throw new HttpsError(error.failure, error.message);
      }

      logger.error('setProjectPaperNote failed', {
        userId,
        projectId,
        itemId,
        error: errorMessage(error),
      });
      throw new HttpsError('internal', projectErrors.FAILED);
    }
  },
);
