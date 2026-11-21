import assert from 'node:assert/strict';
import { test } from 'node:test';

import { firstBriefingConfig, firstBriefingDecisions } from './first-briefing.constants';
import { countEarlierNotes, decideFirstBriefing, isFirstBriefingInProgress } from './first-briefing.helper';

const minute = firstBriefingConfig.MILLISECONDS_PER_MINUTE;

const firstBriefingAt = (
  status: Afterword.Firestore.Briefing.BriefingStatus,
  startedAtMillis: number,
): Afterword.Firestore.Onboarding.IFirstBriefing =>
  ({ status, noteId: 'note_one', startedAt: { toMillis: () => startedAtMillis } }) as Afterword.Firestore.Onboarding.IFirstBriefing;

test('the first note of a user with no briefing builds one', () => {
  assert.equal(
    decideFirstBriefing({ markerExists: false, hasReadyBriefing: false, earlierNoteCount: 0 }),
    firstBriefingDecisions.BUILD,
  );
});

test('a second note is skipped', () => {
  assert.equal(
    decideFirstBriefing({ markerExists: false, hasReadyBriefing: false, earlierNoteCount: 1 }),
    firstBriefingDecisions.SKIP_NOT_FIRST_NOTE,
  );
});

test('a user whose first briefing was already claimed is skipped', () => {
  assert.equal(
    decideFirstBriefing({ markerExists: true, hasReadyBriefing: false, earlierNoteCount: 0 }),
    firstBriefingDecisions.SKIP_ALREADY_CLAIMED,
  );
});

test('a user who already has a ready briefing is skipped', () => {
  assert.equal(
    decideFirstBriefing({ markerExists: false, hasReadyBriefing: true, earlierNoteCount: 0 }),
    firstBriefingDecisions.SKIP_HAS_BRIEFING,
  );
});

test('only notes created strictly before this one count as earlier', () => {
  const notes = [
    { noteId: 'first', createdAtMillis: 1_000 },
    { noteId: 'second', createdAtMillis: 2_000 },
    { noteId: 'tied', createdAtMillis: 2_000 },
    { noteId: 'undated' },
  ];

  assert.equal(countEarlierNotes(notes, 'first', 1_000), 0);
  assert.equal(countEarlierNotes(notes, 'second', 2_000), 1);
  assert.equal(countEarlierNotes(notes, 'later', 3_000), 3);
});

test('a first briefing counts as in progress only while building and recent', () => {
  const now = 100 * minute;

  assert.equal(isFirstBriefingInProgress(undefined, now), false);
  assert.equal(isFirstBriefingInProgress(firstBriefingAt('building', now - minute), now), true);
  assert.equal(isFirstBriefingInProgress(firstBriefingAt('ready', now - minute), now), false);
  assert.equal(
    isFirstBriefingInProgress(firstBriefingAt('building', now - (firstBriefingConfig.IN_PROGRESS_MINUTES + 1) * minute), now),
    false,
  );
});
