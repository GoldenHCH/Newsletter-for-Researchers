import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canDeleteProjectComment,
  canEditProjectPaperNote,
  canRemoveProjectPaper,
  decrementedCount,
  isProjectMember,
  memberDisplayName,
  projectPaperFromLibraryItem,
  requireProjectMember,
  requireProjectOwner,
} from './project-access.helper';
import { ProjectError } from './project.error';

const project = {
  name: 'Kinase assays',
  ownerId: 'uid_owner',
  memberIds: ['uid_owner', 'uid_ann', 'uid_ben'],
  members: {},
  paperCount: 1,
} as unknown as Afterword.Firestore.Project.IProject;

const failureOf = (run: () => unknown): string | null => {
  try {
    run();

    return null;
  } catch (error) {
    return error instanceof ProjectError ? error.failure : 'other';
  }
};

test('memberDisplayName trims and cuts the token name to 80 characters, falling back to Member', () => {
  assert.equal(memberDisplayName('  Ann Lee  '), 'Ann Lee');
  assert.equal(memberDisplayName('x'.repeat(100)), 'x'.repeat(80));
  assert.equal(memberDisplayName('   '), 'Member');
  assert.equal(memberDisplayName(undefined), 'Member');
  assert.equal(memberDisplayName(42), 'Member');
});

test('membership and owner checks fail with not-found or permission-denied', () => {
  assert.equal(isProjectMember(project, 'uid_ann'), true);
  assert.equal(isProjectMember(project, 'uid_stranger'), false);
  assert.equal(failureOf(() => requireProjectMember(undefined, 'uid_ann')), 'not-found');
  assert.equal(failureOf(() => requireProjectMember(project, 'uid_stranger')), 'permission-denied');
  assert.equal(failureOf(() => requireProjectMember(project, 'uid_ann')), null);
  assert.equal(failureOf(() => requireProjectOwner(project, 'uid_ann')), 'permission-denied');
  assert.equal(failureOf(() => requireProjectOwner(project, 'uid_owner')), null);
});

test('the adder or the owner may remove a paper; only the adder may edit its note; non-members may do neither', () => {
  const paper = { addedBy: 'uid_ann' };
  const strayPaper = { addedBy: 'uid_gone' };

  assert.equal(canRemoveProjectPaper(project, paper, 'uid_ann'), true);
  assert.equal(canRemoveProjectPaper(project, paper, 'uid_owner'), true);
  assert.equal(canRemoveProjectPaper(project, paper, 'uid_ben'), false);
  assert.equal(canRemoveProjectPaper(project, strayPaper, 'uid_gone'), false);
  assert.equal(canEditProjectPaperNote(project, paper, 'uid_ann'), true);
  assert.equal(canEditProjectPaperNote(project, paper, 'uid_owner'), false);
  assert.equal(canEditProjectPaperNote(project, strayPaper, 'uid_gone'), false);
});

test('the author or the owner may delete a comment', () => {
  const comment = { userId: 'uid_ben' };

  assert.equal(canDeleteProjectComment(project, comment, 'uid_ben'), true);
  assert.equal(canDeleteProjectComment(project, comment, 'uid_owner'), true);
  assert.equal(canDeleteProjectComment(project, comment, 'uid_ann'), false);
  assert.equal(canDeleteProjectComment(project, { userId: 'uid_gone' }, 'uid_gone'), false);
});

test('decrementedCount never goes below zero', () => {
  assert.equal(decrementedCount(3), 2);
  assert.equal(decrementedCount(0), 0);
  assert.equal(decrementedCount(undefined), 0);
});

test('a project paper copies only the snapshot fields and itemId, never the private Library fields', () => {
  const publishedAt = { seconds: 1 } as unknown as Afterword.Firestore.Timestamp;
  const addedAt = { seconds: 2 } as unknown as Afterword.Firestore.Timestamp;
  const libraryItem = {
    kind: 'paper',
    title: 'A kinase paper',
    url: 'https://example.org/p',
    authors: ['A. Author'],
    publishedAt,
    userId: 'uid_ann',
    itemId: 'paper_1',
    noteId: 'note_secret',
    noteSummary: 'private work',
    briefingId: 'brief_1',
    keywords: ['secret'],
    whyThis: 'private reason',
    savedAt: addedAt,
  } as Afterword.Firestore.Library.ILibraryItem;

  const paper = projectPaperFromLibraryItem(libraryItem, { addedBy: 'uid_ann', addedByName: 'Ann' }, 'Read this', addedAt);

  assert.deepEqual(Object.keys(paper).sort(), [
    'addedAt',
    'addedBy',
    'addedByName',
    'authors',
    'commentCount',
    'itemId',
    'kind',
    'note',
    'publishedAt',
    'title',
    'url',
  ]);
  assert.equal(paper.commentCount, 0);
  assert.equal(
    projectPaperFromLibraryItem({ ...libraryItem, sourceHandle: 'lab' }, { addedBy: 'uid_ann', addedByName: 'Ann' }, '', addedAt)
      .sourceHandle,
    'lab',
  );
});
