import { Timestamp } from 'firebase-admin/firestore';

import { collections } from '../../constants';
import { libraryDocId } from '../../library/library.helper';
import { briefingStatuses } from '../../shared/briefing.constants';
import { itemDocId } from '../../shared/item-id.helper';
import { noteSources, noteStatuses } from '../../shared/note.constants';
import briefingJson from '../data/briefing.json';
import notesJson from '../data/notes.json';
import reviewerNotesJson from '../data/reviewer-notes.json';
import { reviewerSeedConfig, reviewerUser } from '../reviewer.constants';
import { IReviewerSeedResult, ISeedBriefing, ISeedBriefingEntry, ISeedNote } from '../seed.interfaces';
import { ISeedWriter } from './seed-writer.interfaces';

export class ReviewerSeedService {
  private readonly _notes: ISeedNote[] = [
    ...(notesJson as ISeedNote[]).filter((note) => (reviewerSeedConfig.DEMO_NOTE_KEYS as readonly string[]).includes(note.key)),
    ...(reviewerNotesJson as ISeedNote[]),
  ];
  private readonly _briefing = briefingJson as unknown as ISeedBriefing;

  constructor(
    private readonly _writer: ISeedWriter,
    private readonly _email: string,
  ) {}

  public async run(now = new Date()): Promise<IReviewerSeedResult> {
    const notes = this._buildNotes(now);
    const briefing = this._buildBriefing(now);
    const entries = briefing.sections.flatMap((section) => section.entries);
    const libraryItems = this._buildLibrary(briefing, now);

    const removedNotes = await this._removeOthers(collections.NOTES, notes.keys());
    const removedLibraryItems = await this._removeOthers(collections.LIBRARY, libraryItems.keys());
    const removedBriefings = await this._removeOthers(collections.BRIEFINGS, [reviewerSeedConfig.BRIEFING_ID]);

    await this._writer.set(collections.USERS, reviewerUser.UID, this._buildUser(now));

    for (const [noteId, note] of notes) {
      await this._writer.overwrite(collections.NOTES, noteId, note);
    }

    const items = this._buildItems(now);

    for (const [itemId, item] of items) {
      await this._writer.set(collections.ITEMS, itemId, item);
    }

    await this._writer.overwrite(collections.BRIEFINGS, reviewerSeedConfig.BRIEFING_ID, briefing);

    for (const [libraryItemId, libraryItem] of libraryItems) {
      await this._writer.overwrite(collections.LIBRARY, libraryItemId, libraryItem);
    }

    await this._writer.flush();

    return {
      notes: notes.size,
      libraryItems: libraryItems.size,
      items: items.size,
      briefingEntries: entries.length,
      removedNotes,
      removedLibraryItems,
      removedBriefings,
    };
  }

  private async _removeOthers(collection: string, keepIds: Iterable<string>): Promise<number> {
    const keep = new Set(keepIds);
    const stale = (await this._writer.idsWhere(collection, 'userId', reviewerUser.UID)).filter((documentId) => !keep.has(documentId));

    for (const documentId of stale) {
      await this._writer.remove(collection, documentId);
    }

    return stale.length;
  }

  private _buildUser(now: Date): Afterword.Firestore.User.IUser {
    return {
      email: this._email,
      displayName: reviewerUser.DISPLAY_NAME,
      createdAt: Timestamp.fromDate(now),
    };
  }

  private _buildNotes(now: Date): Map<string, Afterword.Firestore.Note.INote> {
    const notes = new Map<string, Afterword.Firestore.Note.INote>();

    this._notes.forEach((note, index) => {
      const ageDays = reviewerSeedConfig.NOTE_AGE_DAYS[index % reviewerSeedConfig.NOTE_AGE_DAYS.length];

      notes.set(this._noteId(note.key), {
        userId: reviewerUser.UID,
        kind: note.kind,
        summary: note.summary,
        detail: note.detail,
        angle: note.angle,
        keywords: note.keywords,
        ...(note.project ? { project: note.project } : {}),
        status: noteStatuses.OPEN,
        source: noteSources.MCP,
        createdAt: this._ago(now, ageDays * 24),
      });
    });

    return notes;
  }

  private _briefingEntries(): Array<{ noteKey: string; entry: ISeedBriefingEntry }> {
    return this._briefing.sections
      .filter((section) => this._notes.some((note) => note.key === section.noteKey))
      .flatMap((section) => section.entries.map((entry) => ({ noteKey: section.noteKey, entry })));
  }

  private _buildItems(now: Date): Map<string, Afterword.Firestore.Item.IItem> {
    const items = new Map<string, Afterword.Firestore.Item.IItem>();

    for (const { entry } of this._briefingEntries()) {
      items.set(itemDocId(entry.kind, entry.externalId), {
        kind: entry.kind,
        externalId: entry.externalId,
        url: entry.url,
        title: entry.title,
        text: entry.text,
        authors: entry.authors,
        publishedAt: Timestamp.fromDate(new Date(entry.publishedAt)),
        provider: entry.provider,
        ...(entry.sourceHandle ? { sourceHandle: entry.sourceHandle } : {}),
        fetchedAt: Timestamp.fromDate(now),
      });
    }

    return items;
  }

  private _buildBriefing(now: Date): Afterword.Firestore.Briefing.IBriefing {
    const sections = this._notes
      .map((note) => ({ note, section: this._briefing.sections.find((candidate) => candidate.noteKey === note.key) }))
      .filter(({ section }) => section !== undefined)
      .map(({ note, section }): Afterword.Firestore.Briefing.IBriefingSection => ({
        noteId: this._noteId(note.key),
        noteSummary: note.summary,
        noteKind: note.kind,
        entries: (section?.entries ?? []).map((entry) => ({
          itemId: itemDocId(entry.kind, entry.externalId),
          rank: entry.rank,
          score: entry.score,
          whyThis: entry.whyThis,
          ...(entry.readingNote ? { readingNote: entry.readingNote } : {}),
          kind: entry.kind,
          title: entry.title,
          url: entry.url,
          authors: entry.authors,
          publishedAt: Timestamp.fromDate(new Date(entry.publishedAt)),
          ...(entry.sourceHandle ? { sourceHandle: entry.sourceHandle } : {}),
        })),
      }));

    return {
      userId: reviewerUser.UID,
      status: briefingStatuses.READY,
      builtAt: Timestamp.fromDate(now),
      sections,
    };
  }

  private _buildLibrary(briefing: Afterword.Firestore.Briefing.IBriefing, now: Date): Map<string, Afterword.Firestore.Library.ILibraryItem> {
    const library = new Map<string, Afterword.Firestore.Library.ILibraryItem>();

    reviewerSeedConfig.SAVED_ITEMS.forEach((saved, index) => {
      const noteId = this._noteId(saved.noteKey);
      const section = briefing.sections.find((candidate) => candidate.noteId === noteId);
      const itemId = itemDocId('paper', saved.externalId);
      const entry = section?.entries.find((candidate) => candidate.itemId === itemId);
      const note = this._notes.find((candidate) => candidate.key === saved.noteKey);

      if (!section || !entry || !note) {
        throw new Error(`Reviewer seed: no briefing entry ${saved.externalId} under note "${saved.noteKey}"`);
      }

      library.set(libraryDocId(reviewerUser.UID, itemId), {
        kind: entry.kind,
        title: entry.title,
        url: entry.url,
        authors: entry.authors,
        publishedAt: entry.publishedAt,
        ...(entry.sourceHandle ? { sourceHandle: entry.sourceHandle } : {}),
        userId: reviewerUser.UID,
        itemId,
        noteId,
        noteSummary: section.noteSummary,
        briefingId: reviewerSeedConfig.BRIEFING_ID,
        keywords: note.keywords,
        whyThis: entry.whyThis,
        savedAt: this._ago(now, reviewerSeedConfig.SAVED_AGE_HOURS[index % reviewerSeedConfig.SAVED_AGE_HOURS.length]),
      });
    });

    return library;
  }

  private _ago(now: Date, hours: number): Timestamp {
    return Timestamp.fromDate(new Date(now.getTime() - hours * reviewerSeedConfig.MILLISECONDS_PER_HOUR));
  }

  private _noteId(noteKey: string): string {
    return `${reviewerSeedConfig.NOTE_ID_PREFIX}${noteKey}`;
  }
}
