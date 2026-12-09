import { DocumentReference, FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';

import { collections } from '../constants';
import { isDocumentId } from '../library/library.helper';
import {
  canEditProjectPaperNote,
  canRemoveProjectPaper,
  decrementedCount,
  projectPaperFromLibraryItem,
  requireProjectMember,
} from './project-access.helper';
import { ProjectError } from './project.error';
import { projectLimits } from './project-limits.constants';
import { projectDefaults, projectErrors } from './projects.constants';
import { IAddProjectPaperResult, IProjectPaperAuthor } from './projects.interfaces';

type IProject = Afterword.Firestore.Project.IProject;
type IProjectPaper = Afterword.Firestore.Project.IProjectPaper;

export class ProjectPaperService {
  private readonly _firestore = getFirestore();

  public async add(
    author: IProjectPaperAuthor,
    projectId: string,
    libraryItemId: string,
    note: string,
  ): Promise<IAddProjectPaperResult> {
    const userId = author.addedBy;
    const projectReference = this._projectReference(projectId);
    const libraryReference = this._firestore.collection(collections.LIBRARY).doc(libraryItemId);

    const result = await this._firestore.runTransaction(async (transaction) => {
      const [projectSnapshot, librarySnapshot] = await Promise.all([
        transaction.get(projectReference),
        transaction.get(libraryReference),
      ]);
      const project = requireProjectMember(projectSnapshot.data() as IProject | undefined, userId);
      const libraryItem = librarySnapshot.data() as Afterword.Firestore.Library.ILibraryItem | undefined;

      if (!libraryItem) {
        throw new ProjectError('not-found', projectErrors.LIBRARY_ITEM_NOT_FOUND);
      }

      if (libraryItem.userId !== userId) {
        throw new ProjectError('permission-denied', projectErrors.LIBRARY_ITEM_NOT_YOURS);
      }

      if (!isDocumentId(libraryItem.itemId)) {
        throw new Error('Library item has no usable itemId');
      }

      const paperReference = this._paperReference(projectReference, libraryItem.itemId);
      const paperSnapshot = await transaction.get(paperReference);
      const outcome: IAddProjectPaperResult = {
        itemId: libraryItem.itemId,
        added: false,
        kind: libraryItem.kind,
        hasNote: note.length > 0,
      };

      if (paperSnapshot.exists) {
        return outcome;
      }

      if ((project.paperCount ?? 0) >= projectLimits.PAPERS_MAX) {
        throw new ProjectError('resource-exhausted', projectErrors.PAPERS_FULL);
      }

      const now = Timestamp.now();
      transaction.set(paperReference, projectPaperFromLibraryItem(libraryItem, author, note, now));
      transaction.update(projectReference, { paperCount: FieldValue.increment(1), updatedAt: now });

      return { ...outcome, added: true };
    });

    if (result.added) {
      logger.info('Added paper to project', { userId, projectId, itemId: result.itemId });
    }

    return result;
  }

  public async remove(userId: string, projectId: string, itemId: string): Promise<boolean> {
    const projectReference = this._projectReference(projectId);
    const paperReference = this._paperReference(projectReference, itemId);

    const removed = await this._firestore.runTransaction(async (transaction) => {
      const [projectSnapshot, paperSnapshot] = await Promise.all([
        transaction.get(projectReference),
        transaction.get(paperReference),
      ]);
      const project = requireProjectMember(projectSnapshot.data() as IProject | undefined, userId);
      const paper = paperSnapshot.data() as IProjectPaper | undefined;

      if (!paper) {
        return false;
      }

      if (!canRemoveProjectPaper(project, paper, userId)) {
        throw new ProjectError('permission-denied', projectErrors.CANNOT_REMOVE_PAPER);
      }

      transaction.delete(paperReference);
      transaction.update(projectReference, {
        paperCount: decrementedCount(project.paperCount),
        updatedAt: Timestamp.now(),
      });

      return true;
    });

    const deletedComments = await this._deleteComments(paperReference);

    if (removed) {
      logger.info('Removed paper from project', { userId, projectId, itemId, deletedComments });
    }

    return removed;
  }

  public async setNote(userId: string, projectId: string, itemId: string, note: string): Promise<void> {
    const projectReference = this._projectReference(projectId);
    const paperReference = this._paperReference(projectReference, itemId);

    await this._firestore.runTransaction(async (transaction) => {
      const [projectSnapshot, paperSnapshot] = await Promise.all([
        transaction.get(projectReference),
        transaction.get(paperReference),
      ]);
      const project = requireProjectMember(projectSnapshot.data() as IProject | undefined, userId);
      const paper = paperSnapshot.data() as IProjectPaper | undefined;

      if (!paper) {
        throw new ProjectError('not-found', projectErrors.PAPER_NOT_FOUND);
      }

      if (!canEditProjectPaperNote(project, paper, userId)) {
        throw new ProjectError('permission-denied', projectErrors.NOT_PAPER_ADDER);
      }

      transaction.update(paperReference, { note, noteUpdatedAt: Timestamp.now() });
    });

    logger.info('Saved project paper note', { userId, projectId, itemId });
  }

  private _projectReference(projectId: string): DocumentReference {
    return this._firestore.collection(collections.PROJECTS).doc(projectId);
  }

  private _paperReference(projectReference: DocumentReference, itemId: string): DocumentReference {
    return projectReference.collection(collections.PROJECT_PAPERS).doc(itemId);
  }

  private async _deleteComments(paperReference: DocumentReference): Promise<number> {
    const commentsCollection = paperReference.collection(collections.PROJECT_COMMENTS);
    let deleted = 0;

    while (true) {
      const snapshot = await commentsCollection.limit(projectDefaults.COMMENT_DELETE_BATCH).get();

      if (snapshot.empty) {
        return deleted;
      }

      const batch = this._firestore.batch();
      snapshot.docs.forEach((commentSnapshot) => batch.delete(commentSnapshot.ref));
      await batch.commit();
      deleted += snapshot.size;
    }
  }
}
