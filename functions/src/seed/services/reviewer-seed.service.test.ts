import assert from 'node:assert/strict';
import { test } from 'node:test';

import { collections } from '../../constants';
import contract from '../../mcp/connector.contract.json';
import { reviewerUser } from '../reviewer.constants';
import { MemorySeedWriter } from './memory-seed-writer.service';
import { ReviewerSeedService } from './reviewer-seed.service';

const email = 'reviewer@example.org';

function idsOf(writer: MemorySeedWriter, collection: string): string[] {
  return writer
    .documents(collection)
    .map(([documentId]) => documentId)
    .sort();
}

test('running the reviewer seed twice leaves the same open notes and saved Library items', async () => {
  const writer = new MemorySeedWriter();
  const service = new ReviewerSeedService(writer, email);

  const first = await service.run();
  const notesAfterFirst = idsOf(writer, collections.NOTES);
  const libraryAfterFirst = idsOf(writer, collections.LIBRARY);
  const second = await service.run();

  assert.deepEqual(idsOf(writer, collections.NOTES), notesAfterFirst);
  assert.deepEqual(idsOf(writer, collections.LIBRARY), libraryAfterFirst);
  assert.deepEqual(second, first);
  assert.ok(first.notes >= 3 && first.notes <= 4);
  assert.ok(first.libraryItems >= 3);
  assert.equal(notesAfterFirst.length, first.notes);
  assert.equal(libraryAfterFirst.length, first.libraryItems);
});

test('the notes follow the connector contract: open, source mcp, mixed kinds, only known fields', async () => {
  const writer = new MemorySeedWriter();
  await new ReviewerSeedService(writer, email).run();
  const notes = writer.documents(collections.NOTES).map(([, note]) => note);
  const allowedFields = new Set([...contract.notes.requiredFields, ...contract.notes.optionalFields]);

  for (const note of notes) {
    for (const field of contract.notes.requiredFields) {
      assert.ok(note[field] !== undefined, `missing ${field}`);
    }

    for (const field of Object.keys(note)) {
      assert.ok(allowedFields.has(field), `unexpected field ${field}`);
    }

    assert.equal(note['userId'], reviewerUser.UID);
    assert.equal(note['status'], 'open');
    assert.equal(note['source'], 'mcp');
    assert.ok(contract.notes.kinds.includes(String(note['kind'])));
  }

  assert.deepEqual([...new Set(notes.map((note) => note['kind']))].sort(), ['question', 'stuck', 'working_on']);
});

test('every Library item belongs to the reviewer and points at a seeded note and the seeded briefing', async () => {
  const writer = new MemorySeedWriter();
  await new ReviewerSeedService(writer, email).run();
  const noteIds = new Set(idsOf(writer, collections.NOTES));
  const briefingIds = new Set(idsOf(writer, collections.BRIEFINGS));
  const itemIds = new Set(idsOf(writer, collections.ITEMS));

  for (const [, libraryItem] of writer.documents(collections.LIBRARY)) {
    assert.equal(libraryItem['userId'], reviewerUser.UID);
    assert.ok(noteIds.has(String(libraryItem['noteId'])));
    assert.ok(briefingIds.has(String(libraryItem['briefingId'])));
    assert.ok(itemIds.has(String(libraryItem['itemId'])));
  }
});

test('a re-run removes what the reviewer added or changed, and leaves other users alone', async () => {
  const writer = new MemorySeedWriter();
  const service = new ReviewerSeedService(writer, email);
  await service.run();
  const seededNotes = idsOf(writer, collections.NOTES);
  const [firstNoteId, firstNote] = writer.documents(collections.NOTES)[0];

  await writer.set(collections.NOTES, firstNoteId, { ...firstNote, status: 'resolved', resolvedAt: 'yesterday' });
  await writer.set(collections.NOTES, 'note_added_by_reviewer', { userId: reviewerUser.UID, status: 'open' });
  await writer.set(collections.NOTES, 'note_someone_else', { userId: 'someone-else', status: 'open' });
  await writer.set(collections.LIBRARY, 'lib_someone_else', { userId: 'someone-else' });

  const result = await service.run();

  assert.equal(result.removedNotes, 1);
  assert.deepEqual(
    idsOf(writer, collections.NOTES).filter((noteId) => noteId !== 'note_someone_else'),
    seededNotes,
  );
  assert.ok(idsOf(writer, collections.NOTES).includes('note_someone_else'));
  assert.ok(idsOf(writer, collections.LIBRARY).includes('lib_someone_else'));

  const reset = writer.documents(collections.NOTES).find(([noteId]) => noteId === firstNoteId)?.[1];
  assert.equal(reset?.['status'], 'open');
  assert.equal(reset?.['resolvedAt'], undefined);
});
