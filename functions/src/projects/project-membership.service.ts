import { DocumentReference, FieldPath, FieldValue, Timestamp, Transaction, getFirestore } from 'firebase-admin/firestore';
import * as logger from 'firebase-functions/logger';

import { collections } from '../constants';
import {
  isProjectMember,
  requireProjectMember,
  requireProjectOwner,
  requireRemovableMember,
} from './project-access.helper';
import { ProjectError } from './project.error';
import { formatJoinToken, joinSecretsMatch, makeJoinSecret, parseJoinToken } from './project-join.helper';
import { projectLimits } from './project-limits.constants';
import { projectDocIds, projectErrors } from './projects.constants';
import { IJoinProjectResult } from './projects.interfaces';

type IProject = Afterword.Firestore.Project.IProject;
type IProjectJoin = Afterword.Firestore.Project.IProjectJoin;

export class ProjectMembershipService {
  private readonly _firestore = getFirestore();

  public async create(userId: string, displayName: string, name: string): Promise<string> {
    const projectReference = this._firestore.collection(collections.PROJECTS).doc();
    const now = Timestamp.now();

    const project: IProject = {
      name,
      ownerId: userId,
      memberIds: [userId],
      members: { [userId]: { displayName, joinedAt: now } },
      paperCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const join: IProjectJoin = { secret: makeJoinSecret(), createdAt: now };

    const batch = this._firestore.batch();
    batch.set(projectReference, project);
    batch.set(this._joinReference(projectReference), join);
    await batch.commit();

    logger.info('Created project', { userId, projectId: projectReference.id });

    return projectReference.id;
  }

  public async join(userId: string, displayName: string, token: unknown): Promise<IJoinProjectResult> {
    const parsed = parseJoinToken(token);

    if (!parsed) {
      throw new ProjectError('not-found', projectErrors.JOIN_LINK_INVALID);
    }

    const projectReference = this._firestore.collection(collections.PROJECTS).doc(parsed.projectId);
    const joinReference = this._joinReference(projectReference);

    const result = await this._firestore.runTransaction(async (transaction) => {
      const [projectSnapshot, joinSnapshot] = await Promise.all([
        transaction.get(projectReference),
        transaction.get(joinReference),
      ]);
      const project = projectSnapshot.data() as IProject | undefined;
      const join = joinSnapshot.data() as IProjectJoin | undefined;

      if (!project || !join || typeof join.secret !== 'string' || !joinSecretsMatch(join.secret, parsed.secret)) {
        throw new ProjectError('not-found', projectErrors.JOIN_LINK_INVALID);
      }

      if (isProjectMember(project, userId)) {
        return { projectId: projectReference.id, alreadyMember: true, memberCount: project.memberIds.length };
      }

      if (project.memberIds.length >= projectLimits.MEMBERS_MAX) {
        throw new ProjectError('resource-exhausted', projectErrors.PROJECT_FULL);
      }

      const now = Timestamp.now();
      const memberIds = [...project.memberIds, userId];

      transaction.update(
        projectReference,
        'memberIds',
        memberIds,
        new FieldPath('members', userId),
        { displayName, joinedAt: now },
        'updatedAt',
        now,
      );

      return { projectId: projectReference.id, alreadyMember: false, memberCount: memberIds.length };
    });

    if (!result.alreadyMember) {
      logger.info('Joined project', { userId, projectId: result.projectId });
    }

    return result;
  }

  public async leave(userId: string, projectId: string): Promise<void> {
    const projectReference = this._firestore.collection(collections.PROJECTS).doc(projectId);

    await this._firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(projectReference);
      const project = requireProjectMember(snapshot.data() as IProject | undefined, userId);

      if (project.ownerId === userId) {
        throw new ProjectError('failed-precondition', projectErrors.OWNER_CANNOT_LEAVE);
      }

      this._dropMember(transaction, projectReference, project, userId);
    });

    logger.info('Left project', { userId, projectId });
  }

  public async removeMember(userId: string, projectId: string, memberId: string): Promise<boolean> {
    const projectReference = this._firestore.collection(collections.PROJECTS).doc(projectId);
    const joinReference = this._joinReference(projectReference);

    const removed = await this._firestore.runTransaction(async (transaction) => {
      const [projectSnapshot] = await Promise.all([transaction.get(projectReference), transaction.get(joinReference)]);
      const project = projectSnapshot.data() as IProject | undefined;

      if (!requireRemovableMember(project, userId, memberId) || !project) {
        return false;
      }

      this._dropMember(transaction, projectReference, project, memberId);

      const join: IProjectJoin = { secret: makeJoinSecret(), createdAt: Timestamp.now() };
      transaction.set(joinReference, join);

      return true;
    });

    if (removed) {
      logger.info('Removed project member and rotated the join link', { userId, projectId });
    }

    return removed;
  }

  public async resetJoinLink(userId: string, projectId: string): Promise<string> {
    const projectReference = this._firestore.collection(collections.PROJECTS).doc(projectId);
    const joinReference = this._joinReference(projectReference);

    const secret = await this._firestore.runTransaction(async (transaction) => {
      const [projectSnapshot] = await Promise.all([transaction.get(projectReference), transaction.get(joinReference)]);
      requireProjectOwner(projectSnapshot.data() as IProject | undefined, userId);

      const now = Timestamp.now();
      const join: IProjectJoin = { secret: makeJoinSecret(), createdAt: now };
      transaction.set(joinReference, join);
      transaction.update(projectReference, { updatedAt: now });

      return join.secret;
    });

    logger.info('Reset project join link', { userId, projectId });

    return formatJoinToken(projectId, secret);
  }

  private _joinReference(projectReference: DocumentReference): DocumentReference {
    return projectReference.collection(collections.PROJECT_PRIVATE).doc(projectDocIds.JOIN);
  }

  private _dropMember(
    transaction: Transaction,
    projectReference: DocumentReference,
    project: IProject,
    memberId: string,
  ): void {
    transaction.update(
      projectReference,
      'memberIds',
      project.memberIds.filter((candidate) => candidate !== memberId),
      new FieldPath('members', memberId),
      FieldValue.delete(),
      'updatedAt',
      Timestamp.now(),
    );
  }
}
