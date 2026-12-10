declare namespace Afterword.Types {
  type INote = Afterword.Firestore.Note.INote;
  type ILibraryItem = Afterword.Firestore.Library.ILibraryItem;

  interface IDescribeWorkRequest {
    text: string;
    save?: boolean;
  }

  interface IDescribeWorkResponse {
    note: Pick<INote, 'kind' | 'summary' | 'detail' | 'angle' | 'keywords' | 'project'>;
    noteId?: string;
  }

  interface IBuildBriefingNowRequest {}

  interface IBuildBriefingNowResponse {
    briefingId: string;
    warning?: string;
  }

  interface ISaveItemRequest {
    briefingId: string;
    itemId: string;
  }

  interface ISaveItemResponse {
    libraryItemId: string;
  }

  interface IUnsaveItemRequest {
    libraryItemId: string;
  }

  interface IUnsaveItemResponse {}

  interface ISearchLibraryRequest {
    userId: string;
    query?: string;
    noteId?: string;
    limit?: number;
  }

  interface ISearchLibraryResponse {
    items: ILibraryItem[];
  }

  interface ISeedDemoRequest {}

  interface ISeedDemoResponse {
    users: number;
    notes: number;
    sources: number;
    items: number;
    briefings: number;
  }

  interface ICreateProjectRequest {
    name: string;
  }

  interface ICreateProjectResponse {
    projectId: string;
  }

  interface IJoinProjectRequest {
    token: string;
  }

  interface IJoinProjectResponse {
    projectId: string;
    alreadyMember: boolean;
  }

  interface ILeaveProjectRequest {
    projectId: string;
  }

  interface ILeaveProjectResponse {}

  interface IRemoveProjectMemberRequest {
    projectId: string;
    userId: string;
  }

  interface IRemoveProjectMemberResponse {}

  interface IResetProjectJoinLinkRequest {
    projectId: string;
  }

  interface IResetProjectJoinLinkResponse {
    token: string;
  }

  interface IAddProjectPaperRequest {
    projectId: string;
    libraryItemId: string;
    note?: string;
  }

  interface IAddProjectPaperResponse {
    itemId: string;
    added: boolean;
  }

  interface IRemoveProjectPaperRequest {
    projectId: string;
    itemId: string;
  }

  interface IRemoveProjectPaperResponse {}

  interface ISetProjectPaperNoteRequest {
    projectId: string;
    itemId: string;
    note: string;
  }

  interface ISetProjectPaperNoteResponse {}

  interface IAddProjectCommentRequest {
    projectId: string;
    itemId: string;
    text: string;
  }

  interface IAddProjectCommentResponse {
    commentId: string;
  }

  interface IDeleteProjectCommentRequest {
    projectId: string;
    itemId: string;
    commentId: string;
  }

  interface IDeleteProjectCommentResponse {}
}
