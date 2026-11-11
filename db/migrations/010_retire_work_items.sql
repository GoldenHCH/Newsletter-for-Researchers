-- The connector's notes moved to the Afterword app's Firestore (`notes/`,
-- src/firestoreNotes.js). Nothing reads or writes work_items any more. The
-- table stays, with whatever rows it had, until a later pass drops it.
comment on table work_items is 'Retired: connector notes live in Firestore notes/ (src/firestoreNotes.js). Kept for its old rows; not read or written.';
