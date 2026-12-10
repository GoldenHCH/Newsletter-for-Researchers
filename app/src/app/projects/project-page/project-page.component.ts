import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BehaviorSubject, catchError, combineLatest, distinctUntilChanged, map, of, shareReplay, switchMap } from 'rxjs';

import { analyticsEvents } from '../../core/services/analytics.constants';
import { AnalyticsService } from '../../core/services/analytics.service';
import { itemKindIcons, itemKindNames } from '../../library/library.constants';
import { formatByline } from '../../library/library.helper';
import { AlertBannerComponent } from '../../shared/components/alert-banner/alert-banner.component';
import { ScreenToolbarComponent } from '../../shared/components/screen-toolbar/screen-toolbar.component';
import { SkeletonListComponent } from '../../shared/components/skeleton-list/skeleton-list.component';
import { formatShortDate } from '../../shared/helpers/date.helper';
import { LoadingService } from '../../shared/services/loading.service';
import { CopyButtonComponent } from '../../welcome/copy-button/copy-button.component';
import { CommentsPanelComponent } from '../comments-panel/comments-panel.component';
import { PlusNoticeComponent } from '../plus-notice/plus-notice.component';
import { projectToMarkdown } from '../project-markdown.helper';
import { projectCopy, projectInputLimits, projectRoutes } from '../projects.constants';
import {
  commentCountLabel,
  isAccessLostError,
  joinUrl,
  memberViews,
  projectErrorMessage,
  projectSummary,
  projectUrl,
  removePaperQuestion,
  toMarkdownPapers,
} from '../projects.helper';
import { IJoinLinkState, IPapersState, IProjectMemberView, IProjectState } from '../projects.interfaces';
import { ProjectPlanService } from '../services/project-plan.service';
import { ProjectsService } from '../services/projects.service';

type IProject = Afterword.Firestore.Project.IProject;
type IProjectPaper = Afterword.Firestore.Project.IProjectPaper;

@Component({
  selector: 'aw-project-page',
  standalone: true,
  imports: [
    AlertBannerComponent,
    CommentsPanelComponent,
    CopyButtonComponent,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    PlusNoticeComponent,
    ReactiveFormsModule,
    RouterLink,
    ScreenToolbarComponent,
    SkeletonListComponent,
  ],
  templateUrl: './project-page.component.html',
  styleUrl: './project-page.component.scss',
})
export class ProjectPageComponent {
  private readonly _projectsService = inject(ProjectsService);
  private readonly _analyticsService = inject(AnalyticsService);
  private readonly _loadingService = inject(LoadingService);
  private readonly _router = inject(Router);
  private readonly _origin = inject(DOCUMENT).location.origin;
  private readonly _ownedProjectId$ = new BehaviorSubject<string>('');
  private _isLoadingShown = false;
  private _isLeaving = false;

  public readonly copy = projectCopy;
  public readonly listRoute = projectRoutes.LIST;
  public readonly libraryRoute = projectRoutes.LIBRARY;
  public readonly kindIcons = itemKindIcons;
  public readonly kindNames = itemKindNames;
  public readonly byline = formatByline;
  public readonly commentLabel = commentCountLabel;
  public readonly removePaperText = removePaperQuestion;
  public projectId = '';
  public uid: string | null = null;
  public needsPlus = false;
  public project: IProject | null = null;
  public members: IProjectMemberView[] = [];
  public papers: IProjectPaper[] = [];
  public hasLoaded = false;
  public hasLoadedPapers = false;
  public isAccessLost = false;
  public loadError = '';
  public actionError = '';
  public infoMessage = '';
  public joinLink: string | null = null;
  public joinLinkError = false;
  public notionMarkdown = '';
  public confirmingRemoveUid: string | null = null;
  public removingMemberUid: string | null = null;
  public isConfirmingLeave = false;
  public isLeavingNow = false;
  public isConfirmingReset = false;
  public isResetting = false;
  public editingItemId: string | null = null;
  public savingNoteItemId: string | null = null;
  public removingItemIds = new Set<string>();
  public confirmingRemoveItemId: string | null = null;
  public threadPaper: IProjectPaper | null = null;
  public isThreadOpen = false;

  public readonly noteControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(projectInputLimits.NOTE_MAX)],
  });

  constructor() {
    inject(ProjectPlanService)
      .needsPlus$.pipe(takeUntilDestroyed())
      .subscribe((needsPlus) => (this.needsPlus = needsPlus));

    this._showLoading();
    inject(DestroyRef).onDestroy(() => this._hideLoading());

    const projectId$ = inject(ActivatedRoute).paramMap.pipe(
      map((params) => params.get('id') ?? ''),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: true }),
    );

    projectId$
      .pipe(
        switchMap((projectId) => {
          this._resetFor(projectId);

          return combineLatest([this._projectsService.uid$, this._projectsService.project$(projectId)]).pipe(
            map(([uid, project]): IProjectState => ({ uid, project, error: null })),
            catchError((error: unknown) => of<IProjectState>({ uid: null, project: null, error })),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this._onProject(state));

    projectId$
      .pipe(
        switchMap((projectId) =>
          this._projectsService.papers$(projectId).pipe(
            map((papers): IPapersState => ({ papers, error: null })),
            catchError((error: unknown) => of<IPapersState>({ papers: [], error })),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => this._onPapers(state));

    this._ownedProjectId$
      .pipe(
        distinctUntilChanged(),
        switchMap((projectId) =>
          projectId
            ? this._projectsService.joinSecret$(projectId).pipe(
                map((secret): IJoinLinkState => ({
                  link: secret ? joinUrl(this._origin, projectId, secret) : null,
                  failed: false,
                })),
                catchError((error: unknown) => {
                  console.error('Failed to load the join link', error);

                  return of<IJoinLinkState>({ link: null, failed: true });
                }),
              )
            : of<IJoinLinkState>({ link: null, failed: false }),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        this.joinLink = state.link;
        this.joinLinkError = state.failed;
      });
  }

  public get isOwner(): boolean {
    return !!this.project && !!this.uid && this.project.ownerId === this.uid;
  }

  public get subtitle(): string {
    return this.project ? projectSummary(this.project) : '';
  }

  public addedOn(paper: IProjectPaper): string {
    return paper.addedAt ? formatShortDate(paper.addedAt) : '';
  }

  public isPaperAdder(paper: IProjectPaper): boolean {
    return !!this.uid && paper.addedBy === this.uid;
  }

  public canEditNote(paper: IProjectPaper): boolean {
    return !this.needsPlus && this.isPaperAdder(paper);
  }

  public canRemovePaper(paper: IProjectPaper): boolean {
    return this.isOwner || this.isPaperAdder(paper);
  }

  public isRemovingPaper(paper: IProjectPaper): boolean {
    return !!paper.id && this.removingItemIds.has(paper.id);
  }

  public removeMemberQuestion(member: IProjectMemberView): string {
    return projectCopy.REMOVE_MEMBER_CONFIRM.replace('{name}', member.displayName);
  }

  public onJoinLinkCopied(): void {
    this._analyticsService.capture(analyticsEvents.PROJECT_JOIN_LINK_COPIED, { project_id: this.projectId });
  }

  public onNotionCopied(): void {
    this._analyticsService.capture(analyticsEvents.PROJECT_COPIED_FOR_NOTION, {
      project_id: this.projectId,
      paper_count: this.papers.length,
    });
  }

  public onCopyFailed(): void {
    this.actionError = projectCopy.COPY_FAILED;
  }

  public onAskRemoveMember(member: IProjectMemberView): void {
    this.confirmingRemoveUid = member.uid;
  }

  public async onRemoveMember(member: IProjectMemberView): Promise<void> {
    if (this.removingMemberUid) {
      return;
    }

    this.actionError = '';
    this.infoMessage = '';
    this.removingMemberUid = member.uid;

    try {
      await this._projectsService.removeMember(this.projectId, member.uid);
      this.confirmingRemoveUid = null;
      this.infoMessage = projectCopy.MEMBER_REMOVED_DONE;
    } catch (error) {
      console.error('Failed to remove member', error);
      this.actionError = projectErrorMessage(error, projectCopy.REMOVE_MEMBER_ERROR);
    } finally {
      this.removingMemberUid = null;
    }
  }

  public async onLeave(): Promise<void> {
    if (this.isLeavingNow) {
      return;
    }

    this.actionError = '';
    this.isLeavingNow = true;
    this._isLeaving = true;

    try {
      await this._projectsService.leave(this.projectId);
      await this._router.navigateByUrl(projectRoutes.LIST);
    } catch (error) {
      console.error('Failed to leave project', error);
      this._isLeaving = false;
      this.actionError = projectErrorMessage(error, projectCopy.LEAVE_ERROR);
    } finally {
      this.isLeavingNow = false;
    }
  }

  public async onResetLink(): Promise<void> {
    if (this.isResetting) {
      return;
    }

    this.actionError = '';
    this.infoMessage = '';
    this.isResetting = true;

    try {
      const token = await this._projectsService.resetJoinLink(this.projectId);
      this.joinLink = `${this._origin}${projectRoutes.JOIN_PATH}${token}`;
      this.joinLinkError = false;
      this.isConfirmingReset = false;
      this.infoMessage = projectCopy.RESET_DONE;
    } catch (error) {
      console.error('Failed to reset join link', error);
      this.actionError = projectErrorMessage(error, projectCopy.RESET_ERROR);
    } finally {
      this.isResetting = false;
    }
  }

  public onEditNote(paper: IProjectPaper): void {
    if (!paper.id) {
      return;
    }

    this.editingItemId = paper.id;
    this.noteControl.reset(paper.note ?? '');
  }

  public onCancelNote(): void {
    if (!this.savingNoteItemId) {
      this.editingItemId = null;
    }
  }

  public async onSaveNote(paper: IProjectPaper): Promise<void> {
    if (!paper.id || this.noteControl.invalid || this.savingNoteItemId) {
      return;
    }

    this.actionError = '';
    this.savingNoteItemId = paper.id;

    try {
      await this._projectsService.setPaperNote(this.projectId, paper.id, this.noteControl.value.trim());
      this.editingItemId = null;
    } catch (error) {
      console.error('Failed to save paper note', error);
      this.actionError = projectErrorMessage(error, projectCopy.NOTE_ERROR);
    } finally {
      this.savingNoteItemId = null;
    }
  }

  public async onRemovePaper(paper: IProjectPaper): Promise<void> {
    if (!paper.id || this.removingItemIds.has(paper.id)) {
      return;
    }

    this.actionError = '';
    this.removingItemIds = new Set(this.removingItemIds).add(paper.id);

    try {
      await this._projectsService.removePaper(this.projectId, paper.id);

      if (this.confirmingRemoveItemId === paper.id) {
        this.confirmingRemoveItemId = null;
      }
    } catch (error) {
      console.error('Failed to remove paper from project', error);
      this.actionError = projectErrorMessage(error, projectCopy.REMOVE_PAPER_ERROR);
    } finally {
      const remaining = new Set(this.removingItemIds);
      remaining.delete(paper.id);
      this.removingItemIds = remaining;
    }
  }

  public onOpenThread(paper: IProjectPaper): void {
    this.threadPaper = paper;
    this.isThreadOpen = true;
  }

  public onCloseThread(): void {
    this.isThreadOpen = false;
  }

  private _resetFor(projectId: string): void {
    this.projectId = projectId;
    this.project = null;
    this.members = [];
    this.papers = [];
    this.hasLoaded = false;
    this.hasLoadedPapers = false;
    this.isAccessLost = false;
    this.loadError = '';
    this.actionError = '';
    this.infoMessage = '';
    this.editingItemId = null;
    this.savingNoteItemId = null;
    this.noteControl.reset('');
    this.confirmingRemoveUid = null;
    this.removingMemberUid = null;
    this.isConfirmingLeave = false;
    this.isLeavingNow = false;
    this.isConfirmingReset = false;
    this.isResetting = false;
    this.removingItemIds = new Set<string>();
    this.confirmingRemoveItemId = null;
    this.isThreadOpen = false;
    this.threadPaper = null;
    this.joinLink = null;
    this.joinLinkError = false;
    this._isLeaving = false;
    this._ownedProjectId$.next('');
    this._showLoading();
  }

  private _onProject(state: IProjectState): void {
    if (this._isLeaving) {
      return;
    }

    this.hasLoaded = true;
    this._hideLoading();

    if (state.error || !state.project) {
      this._onLoadFailure(state.error);

      return;
    }

    this.uid = state.uid;
    this.project = state.project;
    this.members = memberViews(state.project, state.uid);
    this.loadError = '';
    this._ownedProjectId$.next(this.isOwner ? this.projectId : '');
    this._refreshMarkdown();
  }

  private _onPapers(state: IPapersState): void {
    if (this._isLeaving) {
      return;
    }

    if (state.error) {
      this._onLoadFailure(state.error);

      return;
    }

    this.papers = state.papers;
    this.hasLoadedPapers = true;
    this._syncThreadPaper();
    this._refreshMarkdown();
  }

  private _onLoadFailure(error: unknown): void {
    if (error) {
      console.error('Failed to load project', error);
    }

    this.hasLoaded = true;
    this._hideLoading();
    this.isThreadOpen = false;
    this._ownedProjectId$.next('');

    if (!error || isAccessLostError(error)) {
      this.isAccessLost = true;
    } else {
      this.loadError = projectCopy.LOAD_ERROR;
    }
  }

  private _syncThreadPaper(): void {
    if (!this.threadPaper) {
      return;
    }

    const current = this.papers.find((paper) => paper.id === this.threadPaper?.id) ?? null;
    this.threadPaper = current;

    if (!current) {
      this.isThreadOpen = false;
    }
  }

  private _refreshMarkdown(): void {
    if (!this.project) {
      return;
    }

    this.notionMarkdown = projectToMarkdown(
      this.project.name,
      toMarkdownPapers(this.papers),
      projectUrl(this._origin, this.projectId),
    );
  }

  private _showLoading(): void {
    if (!this._isLoadingShown) {
      this._isLoadingShown = true;
      this._loadingService.show();
    }
  }

  private _hideLoading(): void {
    if (this._isLoadingShown) {
      this._isLoadingShown = false;
      this._loadingService.hide();
    }
  }
}
