import assert from 'node:assert/strict';
import { test } from 'node:test';

import { firstBriefingConfig, firstBriefingDecisions } from './first-briefing.constants';
import {
  debounceWaitMillis,
  decideFirstBriefing,
  isAlreadyExistsError,
  isFirstBriefingInProgress,
  latestCreatedAtMillis,
  summarizeEarlierNotes,
} from './first-briefing.helper';

const minute = firstBriefingConfig.MILLISECONDS_PER_MINUTE;
const second = 1000;

const firstBriefingAt = (
  status: Afterword.Firestore.Onboarding.FirstBriefingStatus,
  startedAtMillis: number,
): Afterword.Firestore.Onboarding.IFirstBriefing =>
  ({ status, noteId: 'note_one', startedAt: { toMillis: () => startedAtMillis } }) as Afterword.Firestore.Onboarding.IFirstBriefing;

const freshState = { noteId: 'note_one', markerExists: false, hasReadyBriefing: false, earlierNoteCount: 0 };

test('the first note of a user with no briefing builds one', () => {
  assert.equal(decideFirstBriefing(freshState), firstBriefingDecisions.BUILD);
});

test('a second note is skipped', () => {
  assert.equal(decideFirstBriefing({ ...freshState, earlierNoteCount: 1 }), firstBriefingDecisions.SKIP_NOT_FIRST_NOTE);
});

test('a user whose first briefing was already claimed is skipped', () => {
  for (const status of ['building', 'ready', 'failed'] as const) {
    assert.equal(
      decideFirstBriefing({ ...freshState, markerExists: true, marker: { status, noteId: 'note_one' } }),
      firstBriefingDecisions.SKIP_ALREADY_CLAIMED,
    );
  }
});

test('a skipped marker short-circuits every note but the earliest one it names', () => {
  const marker = { status: 'skipped', noteId: 'note_one' } as const;

  assert.equal(
    decideFirstBriefing({ ...freshState, noteId: 'note_two', markerExists: true, marker }),
    firstBriefingDecisions.SKIP_ALREADY_CLAIMED,
  );
  assert.equal(decideFirstBriefing({ ...freshState, markerExists: true, marker }), firstBriefingDecisions.BUILD);
});

test('a user who already has a ready briefing is skipped', () => {
  assert.equal(decideFirstBriefing({ ...freshState, hasReadyBriefing: true }), firstBriefingDecisions.SKIP_HAS_BRIEFING);
});

test('only notes created strictly before this one count as earlier, and the earliest is named', () => {
  const notes = [
    { noteId: 'second', createdAtMillis: 2_000 },
    { noteId: 'first', createdAtMillis: 1_000 },
    { noteId: 'tied', createdAtMillis: 2_000 },
    { noteId: 'undated' },
  ];

  assert.deepEqual(summarizeEarlierNotes(notes, 'first', 1_000), { earlierNoteCount: 0 });
  assert.deepEqual(summarizeEarlierNotes(notes, 'second', 2_000), { earlierNoteCount: 1, earliestNoteId: 'first' });
  assert.deepEqual(summarizeEarlierNotes(notes, 'later', 3_000), { earlierNoteCount: 3, earliestNoteId: 'first' });
  assert.equal(latestCreatedAtMillis(notes), 2_000);
  assert.equal(latestCreatedAtMillis([{ noteId: 'undated' }]), undefined);
});

test('the debounce waits for 20 quiet seconds but never past 90 seconds from the claim', () => {
  const claimedAt = 1_000 * second;

  assert.equal(debounceWaitMillis(claimedAt, claimedAt, claimedAt), 20 * second);
  assert.equal(debounceWaitMillis(claimedAt - 5 * second, claimedAt, claimedAt), 15 * second);
  assert.equal(debounceWaitMillis(claimedAt + 10 * second, claimedAt, claimedAt + 25 * second), 5 * second);
  assert.equal(debounceWaitMillis(claimedAt + 80 * second, claimedAt, claimedAt + 85 * second), 5 * second);
  assert.equal(debounceWaitMillis(claimedAt + 80 * second, claimedAt, claimedAt + 95 * second), 0);
  assert.equal(debounceWaitMillis(claimedAt, claimedAt, claimedAt + 21 * second), 0);
});

test('a first briefing counts as in progress only while building and recent', () => {
  const now = 100 * minute;

  assert.equal(isFirstBriefingInProgress(undefined, now), false);
  assert.equal(isFirstBriefingInProgress(firstBriefingAt('building', now - minute), now), true);
  assert.equal(isFirstBriefingInProgress(firstBriefingAt('ready', now - minute), now), false);
  assert.equal(isFirstBriefingInProgress(firstBriefingAt('skipped', now - minute), now), false);
  assert.equal(
    isFirstBriefingInProgress(firstBriefingAt('building', now - (firstBriefingConfig.IN_PROGRESS_MINUTES + 1) * minute), now),
    false,
  );
});

test('an already-exists error is recognised by its gRPC number or name', () => {
  assert.equal(isAlreadyExistsError({ code: 6 }), true);
  assert.equal(isAlreadyExistsError({ code: 'already-exists' }), true);
  assert.equal(isAlreadyExistsError({ code: 10 }), false);
  assert.equal(isAlreadyExistsError(new Error('boom')), false);
  assert.equal(isAlreadyExistsError(null), false);
});
