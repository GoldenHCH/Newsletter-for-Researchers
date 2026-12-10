import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  projectCommentAddedEvent,
  projectCommentDeletedEvent,
  projectCreatedEvent,
  projectJoinLinkResetEvent,
  projectJoinedEvent,
  projectLeftEvent,
  projectMemberRemovedEvent,
  projectPaperAddedEvent,
  projectPaperNoteSavedEvent,
  projectPaperRemovedEvent,
} from './project-analytics.helper';

test('every project event has its fixed name, the caller as distinct id, and only its documented properties', () => {
  const cases = [
    { built: projectCreatedEvent('uid_ann', 'proj_1'), name: 'project_created', properties: { project_id: 'proj_1' } },
    {
      built: projectJoinedEvent('uid_ann', 'proj_1', 3),
      name: 'project_joined',
      properties: { project_id: 'proj_1', member_count: 3 },
    },
    { built: projectLeftEvent('uid_ann', 'proj_1'), name: 'project_left', properties: { project_id: 'proj_1' } },
    {
      built: projectMemberRemovedEvent('uid_ann', 'proj_1'),
      name: 'project_member_removed',
      properties: { project_id: 'proj_1' },
    },
    {
      built: projectJoinLinkResetEvent('uid_ann', 'proj_1'),
      name: 'project_join_link_reset',
      properties: { project_id: 'proj_1' },
    },
    {
      built: projectPaperAddedEvent('uid_ann', 'proj_1', 'paper', true),
      name: 'project_paper_added',
      properties: { project_id: 'proj_1', kind: 'paper', has_note: true },
    },
    {
      built: projectPaperRemovedEvent('uid_ann', 'proj_1'),
      name: 'project_paper_removed',
      properties: { project_id: 'proj_1' },
    },
    {
      built: projectPaperNoteSavedEvent('uid_ann', 'proj_1', false),
      name: 'project_paper_note_saved',
      properties: { project_id: 'proj_1', has_note: false },
    },
    {
      built: projectCommentAddedEvent('uid_ann', 'proj_1'),
      name: 'project_comment_added',
      properties: { project_id: 'proj_1' },
    },
    {
      built: projectCommentDeletedEvent('uid_ann', 'proj_1'),
      name: 'project_comment_deleted',
      properties: { project_id: 'proj_1' },
    },
  ];

  assert.equal(new Set(cases.map((testCase) => testCase.name)).size, 10);

  for (const testCase of cases) {
    assert.equal(testCase.built.userId, 'uid_ann');
    assert.equal(testCase.built.event, testCase.name);
    assert.deepEqual(testCase.built.properties, testCase.properties);
  }
});
