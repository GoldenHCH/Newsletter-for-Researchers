import { DocumentReference, FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';

import { collections } from '../constants';
import {
  canDeleteProjectComment,
  commentCapReached,
  decrementedCount,
  requireProjectMember,
} from './project-access.helper';
import { ProjectError } from './project.error';
import { projectErrors } from './projects.constants';

type IProject = Afterword.Firestore.Project.IProject;
type IProjectPaper = Afterword.Firestore.Project.IProjectPaper;
type IProjectComment = Afterword.Firestore.Project.IProjectComment;

export class ProjectCommentService {
  private readonly _firestore = getFirestore();

  public async add(
    userId: string,
    authorName: string,
    projectId: string,
    itemId: string,
    text: string,
  ): Promise<string> {
    const projectReference = this._firestore.collection(collections.PROJECTS).doc(projectId);
    const paperReference = this._paperReference(projectReference, itemId);
    const commentReference = paperReference.collection(collections.PROJECT_COMMENTS).doc();

    await this._firestore.runTransaction(async (transaction) => {
      const [projectSnapshot, paperSnapshot] = await Promise.all([
        transaction.get(projectReference),
        transaction.get(paperReference),
      ]);
      requireProjectMember(projectSnapshot.data() as IProject | undefined, userId);
      const paper = paperSnapshot.data() as IProjectPaper | undefined;

      if (!paper) {
        throw new ProjectError('not-found', projectErrors.PAPER_NOT_FOUND);
      }

      if (commentCapReached(paper.commentCount)) {
        throw new ProjectError('resource-exhausted', projectErrors.COMMENTS_FULL);
      }

      const comment: IProjectComment = { userId, authorName, text, createdAt: Timestamp.now() };
      transaction.set(commentReference, comment);
      transaction.update(paperReference, { commentCount: FieldValue.increment(1) });
    });

    logger.info('Added project comment', { userId, projectId, itemId, commentId: commentReference.id });

    return commentReference.id;
  }

  public async delete(userId: string, projectId: string, itemId: string, commentId: string): Promise<boolean> {
    const projectReference = this._firestore.collection(collections.PROJECTS).doc(projectId);
    const paperReference = this._paperReference(projectReference, itemId);
    const commentReference = paperReference.collection(collections.PROJECT_COMMENTS).doc(commentId);

    const deleted = await this._firestore.runTransaction(async (transaction) => {
      const [projectSnapshot, paperSnapshot, commentSnapshot] = await Promise.all([
        transaction.get(projectReference),
        transaction.get(paperReference),
        transaction.get(commentReference),
      ]);
      const project = requireProjectMember(projectSnapshot.data() as IProject | undefined, userId);
      const comment = commentSnapshot.data() as IProjectComment | undefined;

      if (!comment) {
        return false;
      }

      if (!canDeleteProjectComment(project, comment, userId)) {
        throw new ProjectError('permission-denied', projectErrors.CANNOT_DELETE_COMMENT);
      }

      transaction.delete(commentReference);

      const paper = paperSnapshot.data() as IProjectPaper | undefined;

      if (paper) {
        transaction.update(paperReference, { commentCount: decrementedCount(paper.commentCount) });
      }

      return true;
    });

    if (deleted) {
      logger.info('Deleted project comment', { userId, projectId, itemId, commentId });
    }

    return deleted;
  }

  private _paperReference(projectReference: DocumentReference, itemId: string): DocumentReference {
    return projectReference.collection(collections.PROJECT_PAPERS).doc(itemId);
  }
}
