export interface IFirstBriefingMarker {
  status: Afterword.Firestore.Onboarding.FirstBriefingStatus;
  noteId: string;
}

export interface IFirstBriefingState {
  noteId: string;
  markerExists: boolean;
  marker?: IFirstBriefingMarker;
  hasReadyBriefing: boolean;
  earlierNoteCount: number;
}

export interface INoteCreation {
  noteId: string;
  createdAtMillis?: number;
}

export interface IEarlierNotes {
  earlierNoteCount: number;
  earliestNoteId?: string;
}
