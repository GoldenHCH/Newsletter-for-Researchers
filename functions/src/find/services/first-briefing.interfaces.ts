export interface IFirstBriefingState {
  markerExists: boolean;
  hasReadyBriefing: boolean;
  earlierNoteCount: number;
}

export interface INoteCreation {
  noteId: string;
  createdAtMillis?: number;
}
