import { Injectable, inject } from '@angular/core';
import {
  DocumentReference,
  Query,
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Observable, map, of, shareReplay, switchMap } from 'rxjs';

import { firestore, functions } from '../../core/firebase';
import { callableNames, collections, projectDocIds } from '../../core/firebase.constants';
import { AuthService } from '../../core/services/auth.service';

type IProject = Afterword.Firestore.Project.IProject;
type IProjectJoin = Afterword.Firestore.Project.IProjectJoin;
type IProjectPaper = Afterword.Firestore.Project.IProjectPaper;
type IProjectComment = Afterword.Firestore.Project.IProjectComment;

@Injectable({ providedIn: 'root' })
export class ProjectsService {
  private readonly _authService = inject(AuthService);

  public readonly uid$: Observable<string | null> = this._authService.uid$;

  public readonly projects$: Observable<IProject[]> = this._authService.uid$.pipe(
    switchMap((uid) => (uid ? this._watchProjects(uid) : of([]))),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  public project$(projectId: string): Observable<IProject | null> {
    return this._watchDocument<IProject>(doc(firestore, collections.PROJECTS, projectId));
  }

  public papers$(projectId: string): Observable<IProjectPaper[]> {
    return this._watchQuery<IProjectPaper>(
      query(
        collection(firestore, collections.PROJECTS, projectId, collections.PROJECT_PAPERS),
        orderBy('addedAt', 'desc'),
      ),
    );
  }

  public comments$(projectId: string, itemId: string): Observable<IProjectComment[]> {
    return this._watchQuery<IProjectComment>(
      query(
        collection(
          firestore,
          collections.PROJECTS,
          projectId,
          collections.PROJECT_PAPERS,
          itemId,
          collections.PROJECT_COMMENTS,
        ),
        orderBy('createdAt', 'asc'),
      ),
    );
  }

  public joinSecret$(projectId: string): Observable<string | null> {
    const joinReference = doc(firestore, collections.PROJECTS, projectId, collections.PROJECT_PRIVATE, projectDocIds.JOIN);

    return this._watchDocument<IProjectJoin>(joinReference).pipe(map((join) => join?.secret ?? null));
  }

  public async create(name: string): Promise<string> {
    const result = await this._call<Afterword.Types.ICreateProjectRequest, Afterword.Types.ICreateProjectResponse>(
      callableNames.CREATE_PROJECT,
      { name },
    );

    return result.projectId;
  }

  public join(token: string): Promise<Afterword.Types.IJoinProjectResponse> {
    return this._call<Afterword.Types.IJoinProjectRequest, Afterword.Types.IJoinProjectResponse>(
      callableNames.JOIN_PROJECT,
      { token },
    );
  }

  public async leave(projectId: string): Promise<void> {
    await this._call<Afterword.Types.ILeaveProjectRequest, Afterword.Types.ILeaveProjectResponse>(
      callableNames.LEAVE_PROJECT,
      { projectId },
    );
  }

  public async removeMember(projectId: string, userId: string): Promise<void> {
    await this._call<Afterword.Types.IRemoveProjectMemberRequest, Afterword.Types.IRemoveProjectMemberResponse>(
      callableNames.REMOVE_PROJECT_MEMBER,
      { projectId, userId },
    );
  }

  public async resetJoinLink(projectId: string): Promise<string> {
    const result = await this._call<
      Afterword.Types.IResetProjectJoinLinkRequest,
      Afterword.Types.IResetProjectJoinLinkResponse
    >(callableNames.RESET_PROJECT_JOIN_LINK, { projectId });

    return result.token;
  }

  public addPaper(projectId: string, libraryItemId: string, note: string): Promise<Afterword.Types.IAddProjectPaperResponse> {
    const request: Afterword.Types.IAddProjectPaperRequest = note ? { projectId, libraryItemId, note } : { projectId, libraryItemId };

    return this._call<Afterword.Types.IAddProjectPaperRequest, Afterword.Types.IAddProjectPaperResponse>(
      callableNames.ADD_PROJECT_PAPER,
      request,
    );
  }

  public async removePaper(projectId: string, itemId: string): Promise<void> {
    await this._call<Afterword.Types.IRemoveProjectPaperRequest, Afterword.Types.IRemoveProjectPaperResponse>(
      callableNames.REMOVE_PROJECT_PAPER,
      { projectId, itemId },
    );
  }

  public async setPaperNote(projectId: string, itemId: string, note: string): Promise<void> {
    await this._call<Afterword.Types.ISetProjectPaperNoteRequest, Afterword.Types.ISetProjectPaperNoteResponse>(
      callableNames.SET_PROJECT_PAPER_NOTE,
      { projectId, itemId, note },
    );
  }

  public async addComment(projectId: string, itemId: string, text: string): Promise<string> {
    const result = await this._call<Afterword.Types.IAddProjectCommentRequest, Afterword.Types.IAddProjectCommentResponse>(
      callableNames.ADD_PROJECT_COMMENT,
      { projectId, itemId, text },
    );

    return result.commentId;
  }

  public async deleteComment(projectId: string, itemId: string, commentId: string): Promise<void> {
    await this._call<Afterword.Types.IDeleteProjectCommentRequest, Afterword.Types.IDeleteProjectCommentResponse>(
      callableNames.DELETE_PROJECT_COMMENT,
      { projectId, itemId, commentId },
    );
  }

  private async _call<TRequest, TResponse>(name: string, request: TRequest): Promise<TResponse> {
    const callable = httpsCallable<TRequest, TResponse>(functions, name);
    const result = await callable(request);

    return result.data;
  }

  private _watchProjects(uid: string): Observable<IProject[]> {
    return this._watchQuery<IProject>(
      query(
        collection(firestore, collections.PROJECTS),
        where('memberIds', 'array-contains', uid),
        orderBy('updatedAt', 'desc'),
      ),
    );
  }

  private _watchQuery<TDocument extends { id?: string }>(documentQuery: Query): Observable<TDocument[]> {
    return new Observable<TDocument[]>((subscriber) =>
      onSnapshot(
        documentQuery,
        (snapshot) =>
          subscriber.next(snapshot.docs.map((document) => ({ ...(document.data() as TDocument), id: document.id }))),
        (error) => subscriber.error(error),
      ),
    );
  }

  private _watchDocument<TDocument>(reference: DocumentReference): Observable<(TDocument & { id: string }) | null> {
    return new Observable<(TDocument & { id: string }) | null>((subscriber) =>
      onSnapshot(
        reference,
        (snapshot) =>
          subscriber.next(snapshot.exists() ? { ...(snapshot.data() as TDocument), id: snapshot.id } : null),
        (error) => subscriber.error(error),
      ),
    );
  }
}
