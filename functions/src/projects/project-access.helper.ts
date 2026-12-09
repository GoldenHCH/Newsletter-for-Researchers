import { isDocumentId } from '../library/library.helper';
import { ProjectError } from './project.error';
import { projectDefaults, projectErrors } from './projects.constants';
import { IProjectPaperAuthor } from './projects.interfaces';

type Timestamp = Afterword.Firestore.Timestamp;
type IProject = Afterword.Firestore.Project.IProject;
type IProjectPaper = Afterword.Firestore.Project.IProjectPaper;
type IProjectComment = Afterword.Firestore.Project.IProjectComment;

export function memberDisplayName(tokenName: unknown): string {
  if (typeof tokenName !== 'string') {
    return projectDefaults.FALLBACK_DISPLAY_NAME;
  }

  const trimmed = tokenName.trim().slice(0, projectDefaults.DISPLAY_NAME_MAX).trim();

  return trimmed.length > 0 ? trimmed : projectDefaults.FALLBACK_DISPLAY_NAME;
}

export function isProjectMember(project: Pick<IProject, 'memberIds'>, userId: string): boolean {
  return Array.isArray(project.memberIds) && project.memberIds.includes(userId);
}

export function requireProjectMember(project: IProject | undefined, userId: string): IProject {
  if (!project) {
    throw new ProjectError('not-found', projectErrors.PROJECT_NOT_FOUND);
  }

  if (!isProjectMember(project, userId)) {
    throw new ProjectError('permission-denied', projectErrors.NOT_MEMBER);
  }

  return project;
}

export function requireProjectOwner(project: IProject | undefined, userId: string): IProject {
  const memberProject = requireProjectMember(project, userId);

  if (!isProjectOwner(memberProject, userId)) {
    throw new ProjectError('permission-denied', projectErrors.OWNER_ONLY);
  }

  return memberProject;
}

export function isProjectOwner(project: Pick<IProject, 'ownerId'>, userId: string): boolean {
  return project.ownerId === userId;
}

export function canRemoveProjectPaper(
  project: Pick<IProject, 'ownerId' | 'memberIds'>,
  paper: Pick<IProjectPaper, 'addedBy'>,
  userId: string,
): boolean {
  if (!isProjectMember(project, userId)) {
    return false;
  }

  return paper.addedBy === userId || isProjectOwner(project, userId);
}

export function canEditProjectPaperNote(
  project: Pick<IProject, 'memberIds'>,
  paper: Pick<IProjectPaper, 'addedBy'>,
  userId: string,
): boolean {
  return isProjectMember(project, userId) && paper.addedBy === userId;
}

export function canDeleteProjectComment(
  project: Pick<IProject, 'ownerId' | 'memberIds'>,
  comment: Pick<IProjectComment, 'userId'>,
  userId: string,
): boolean {
  if (!isProjectMember(project, userId)) {
    return false;
  }

  return comment.userId === userId || isProjectOwner(project, userId);
}

export function requireRemovableMember(project: IProject | undefined, userId: string, memberId: string): boolean {
  const ownerProject = requireProjectOwner(project, userId);

  if (memberId === userId || memberId === ownerProject.ownerId) {
    throw new ProjectError('failed-precondition', projectErrors.OWNER_CANNOT_BE_REMOVED);
  }

  return isProjectMember(ownerProject, memberId);
}

export function requireRemovablePaper(
  project: IProject | undefined,
  paper: Pick<IProjectPaper, 'addedBy'> | undefined,
  userId: string,
): boolean {
  const memberProject = requireProjectMember(project, userId);

  if (!paper) {
    return false;
  }

  if (!canRemoveProjectPaper(memberProject, paper, userId)) {
    throw new ProjectError('permission-denied', projectErrors.CANNOT_REMOVE_PAPER);
  }

  return true;
}

export function requireAddableLibraryItem(
  libraryItem: Afterword.Firestore.Library.ILibraryItem | undefined,
  userId: string,
): Afterword.Firestore.Library.ILibraryItem {
  if (!libraryItem) {
    throw new ProjectError('not-found', projectErrors.LIBRARY_ITEM_NOT_FOUND);
  }

  if (libraryItem.userId !== userId) {
    throw new ProjectError('permission-denied', projectErrors.LIBRARY_ITEM_NOT_YOURS);
  }

  if (!isDocumentId(libraryItem.itemId)) {
    throw new Error('Library item has no usable itemId');
  }

  return libraryItem;
}

export function commentCapReached(commentCount: unknown): boolean {
  const current = typeof commentCount === 'number' && Number.isFinite(commentCount) ? commentCount : 0;

  return current >= projectDefaults.COMMENTS_PER_PAPER_MAX;
}

export function decrementedCount(count: unknown): number {
  const current = typeof count === 'number' && Number.isFinite(count) ? count : 0;

  return Math.max(0, current - 1);
}

export function projectPaperFromLibraryItem(
  libraryItem: Afterword.Firestore.Library.ILibraryItem,
  author: IProjectPaperAuthor,
  note: string,
  addedAt: Timestamp,
): IProjectPaper {
  return {
    kind: libraryItem.kind,
    title: libraryItem.title,
    url: libraryItem.url,
    authors: Array.isArray(libraryItem.authors) ? [...libraryItem.authors] : [],
    publishedAt: libraryItem.publishedAt,
    ...(libraryItem.sourceHandle ? { sourceHandle: libraryItem.sourceHandle } : {}),
    itemId: libraryItem.itemId,
    addedBy: author.addedBy,
    addedByName: author.addedByName,
    note,
    commentCount: 0,
    addedAt,
  };
}
