export interface IProjectMemberView {
  uid: string;
  displayName: string;
  isOwner: boolean;
  isYou: boolean;
}

export interface ICommentsState {
  comments: Afterword.Firestore.Project.IProjectComment[];
  hasLoaded: boolean;
  loadError: string;
}

export interface IProjectState {
  uid: string | null;
  project: Afterword.Firestore.Project.IProject | null;
  error: unknown;
}

export interface IPapersState {
  papers: Afterword.Firestore.Project.IProjectPaper[];
  error: unknown;
}

export interface IAddToProjectResult {
  projectId: string;
  projectName: string;
  added: boolean;
}

export interface IJoinLinkState {
  link: string | null;
  failed: boolean;
}

export interface IJoinResult {
  projectId: string | null;
  error: unknown;
  isBadLink: boolean;
}
