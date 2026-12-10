export interface IJoinProjectResult {
  projectId: string;
  alreadyMember: boolean;
  memberCount: number;
}

export interface IAddProjectPaperResult {
  itemId: string;
  added: boolean;
  kind: Afterword.Firestore.Item.ItemKind;
  hasNote: boolean;
}

export interface IProjectPaperAuthor {
  addedBy: string;
  addedByName: string;
}
