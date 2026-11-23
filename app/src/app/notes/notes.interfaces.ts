export interface IDraftFormValue {
  kind: Afterword.Firestore.Note.NoteKind;
  summary: string;
  detail: string;
  angle: string;
  keywords: string;
  project: string;
}

export interface IDailySyncState {
  isPaused: boolean;
  hasSettings: boolean;
  hasDailySyncNotes: boolean;
}

export interface INoteSourceDisplay {
  icon: string;
  label: string;
}
