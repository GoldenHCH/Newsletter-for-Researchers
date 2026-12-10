import assert from 'node:assert/strict';
import { test } from 'node:test';

import { projectLimits } from './project-limits.constants';
import { cleanComment, cleanPaperNote, cleanProjectName } from './project-text.helper';

test('cleanProjectName trims and collapses whitespace, and rejects empty, non-strings, and over-long names', () => {
  assert.equal(cleanProjectName('  Kinase   assay\nnotes  '), 'Kinase assay notes');
  assert.equal(cleanProjectName('a \t\n  b'), 'a b');
  assert.equal(cleanProjectName('   \n\t  '), null);
  assert.equal(cleanProjectName(''), null);
  assert.equal(cleanProjectName(12), null);
  assert.equal(cleanProjectName(null), null);
  assert.equal(cleanProjectName(undefined), null);

  const maxName = 'n'.repeat(projectLimits.NAME_MAX);
  const collapsedToMax = `${'a'.repeat(40)}   ${'b'.repeat(39)}`;

  assert.equal(cleanProjectName(maxName), maxName);
  assert.equal(cleanProjectName(`  ${maxName}  `), maxName);
  assert.equal(cleanProjectName(collapsedToMax), `${'a'.repeat(40)} ${'b'.repeat(39)}`);
  assert.equal(cleanProjectName(`${maxName}x`), null);
  assert.equal(cleanProjectName(`${'a'.repeat(40)}   ${'b'.repeat(40)}`), null);
});

test('cleanPaperNote trims, keeps inner newlines, allows an empty note, and rejects other types and over-long notes', () => {
  assert.equal(cleanPaperNote('  line one\n\nline two  '), 'line one\n\nline two');
  assert.equal(cleanPaperNote(''), '');
  assert.equal(cleanPaperNote('   \n  '), '');
  assert.equal(cleanPaperNote(null), '');
  assert.equal(cleanPaperNote(undefined), '');
  assert.equal(cleanPaperNote(12), null);
  assert.equal(cleanPaperNote({ note: 'x' }), null);

  const maxNote = `p\n${'n'.repeat(projectLimits.NOTE_MAX - 2)}`;

  assert.equal(maxNote.length, projectLimits.NOTE_MAX);
  assert.equal(cleanPaperNote(maxNote), maxNote);
  assert.equal(cleanPaperNote(`  ${maxNote}  `), maxNote);
  assert.equal(cleanPaperNote(`${maxNote}x`), null);
});

test('cleanComment trims, keeps inner newlines, and rejects empty, non-strings, and over-long comments', () => {
  assert.equal(cleanComment('  keep\nthis  '), 'keep\nthis');
  assert.equal(cleanComment('   \n  '), null);
  assert.equal(cleanComment(''), null);
  assert.equal(cleanComment(12), null);
  assert.equal(cleanComment(null), null);
  assert.equal(cleanComment(undefined), null);

  const maxComment = `c\n${'m'.repeat(projectLimits.COMMENT_MAX - 2)}`;

  assert.equal(maxComment.length, projectLimits.COMMENT_MAX);
  assert.equal(cleanComment(maxComment), maxComment);
  assert.equal(cleanComment(`\n${maxComment}\n`), maxComment);
  assert.equal(cleanComment(`${maxComment}x`), null);
});
