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
