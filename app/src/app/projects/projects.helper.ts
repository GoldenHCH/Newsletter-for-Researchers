import { AbstractControl, ValidationErrors } from '@angular/forms';
import { FirebaseError } from 'firebase/app';

import { IProjectMarkdownPaper } from './project-markdown.interfaces';
import {
  accessLostErrorCodes,
  badJoinLinkErrorCodes,
  commentsFullErrorCode,
  fallbackMemberName,
  humanProjectErrorCodes,
  projectCopy,
  projectRoutes,
  projectsCopy,
} from './projects.constants';
import { IProjectMemberView } from './projects.interfaces';

type IProject = Afterword.Firestore.Project.IProject;
type IProjectPaper = Afterword.Firestore.Project.IProjectPaper;

const codeOnlyMessagePattern = /^[a-z-]+( \[\d+\])?$/;

export function projectErrorMessage(error: unknown, fallback: string): string {
  const isKnownCode =
    error instanceof FirebaseError && (humanProjectErrorCodes as readonly string[]).includes(error.code);

  if (isKnownCode && error.message && !codeOnlyMessagePattern.test(error.message.trim())) {
    return error.message;
  }

  return fallback;
}

export function isBadJoinLinkError(error: unknown): boolean {
  return error instanceof FirebaseError && (badJoinLinkErrorCodes as readonly string[]).includes(error.code);
}

export function isCommentsFullError(error: unknown): boolean {
  return error instanceof FirebaseError && error.code === commentsFullErrorCode;
}

export function isAccessLostError(error: unknown): boolean {
  return error instanceof FirebaseError && (accessLostErrorCodes as readonly string[]).includes(error.code);
}

export function trimmedRequired(control: AbstractControl<string>): ValidationErrors | null {
  return control.value.trim().length === 0 ? { required: true } : null;
}

export function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function projectSummary(project: IProject): string {
  const members = countLabel(project.memberIds.length, projectsCopy.MEMBER_ONE, projectsCopy.MEMBER_MANY);
  const papers = countLabel(project.paperCount, projectsCopy.PAPER_ONE, projectsCopy.PAPER_MANY);

  return `${members} · ${papers}`;
}

export function memberViews(project: IProject, currentUid: string | null): IProjectMemberView[] {
  const joinedAt = (uid: string): number => project.members[uid]?.joinedAt?.toMillis() ?? 0;
  const ordered = [...project.memberIds].sort(
    (first, second) =>
      Number(second === project.ownerId) - Number(first === project.ownerId) || joinedAt(first) - joinedAt(second),
  );

  return ordered.map((uid) => ({
    uid,
    displayName: project.members[uid]?.displayName || fallbackMemberName,
    isOwner: uid === project.ownerId,
    isYou: uid === currentUid,
  }));
}

export function commentCountLabel(count: number): string {
  if (count <= 0) {
    return projectCopy.COMMENT_ZERO;
  }

  return count === 1 ? projectCopy.COMMENT_ONE : `${count} ${projectCopy.COMMENT_MANY}`;
}

export function removePaperQuestion(commentCount: number): string {
  if (commentCount <= 0) {
    return `${projectCopy.REMOVE_PAPER_QUESTION} ${projectCopy.REMOVE_PAPER_NOTE_ONLY}`;
  }

  const comments = countLabel(commentCount, projectCopy.REMOVE_PAPER_COMMENT_ONE, projectCopy.REMOVE_PAPER_COMMENT_MANY);

  return `${projectCopy.REMOVE_PAPER_QUESTION} ${projectCopy.REMOVE_PAPER_NOTE_AND} ${comments} ${projectCopy.REMOVE_PAPER_DELETED}`;
}

export function joinUrl(origin: string, projectId: string, secret: string): string {
  return `${origin}${projectRoutes.JOIN_PATH}${projectId}.${secret}`;
}

export function projectUrl(origin: string, projectId: string): string {
  return `${origin}${projectRoutes.LIST}/${projectId}`;
}

export function toMarkdownPapers(papers: IProjectPaper[]): IProjectMarkdownPaper[] {
  return papers.map((paper) => ({
    title: paper.title,
    url: paper.url ?? '',
    authors: paper.authors ?? [],
    kind: paper.kind,
    note: paper.note ?? '',
    addedByName: paper.addedByName || fallbackMemberName,
    commentCount: paper.commentCount ?? 0,
  }));
}
