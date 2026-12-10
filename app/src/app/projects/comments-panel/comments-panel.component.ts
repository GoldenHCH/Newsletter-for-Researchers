import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ViewChild, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroupDirective, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { BehaviorSubject, catchError, distinctUntilChanged, map, of, switchMap } from 'rxjs';

import { AlertBannerComponent } from '../../shared/components/alert-banner/alert-banner.component';
import { SidePanelComponent } from '../../shared/components/side-panel/side-panel.component';
import { SkeletonListComponent } from '../../shared/components/skeleton-list/skeleton-list.component';
import { formatShortDate } from '../../shared/helpers/date.helper';
import { PlusNoticeComponent } from '../plus-notice/plus-notice.component';
import { commentsCopy, projectInputLimits } from '../projects.constants';
import { isAccessLostError, isCommentsFullError, projectErrorMessage, trimmedRequired } from '../projects.helper';
import { ICommentsState } from '../projects.interfaces';
import { ProjectsService } from '../services/projects.service';

type IProjectPaper = Afterword.Firestore.Project.IProjectPaper;
type IProjectComment = Afterword.Firestore.Project.IProjectComment;

@Component({
  selector: 'aw-comments-panel',
  standalone: true,
  imports: [
    AlertBannerComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    PlusNoticeComponent,
    ReactiveFormsModule,
    SidePanelComponent,
    SkeletonListComponent,
  ],
  templateUrl: './comments-panel.component.html',
  styleUrl: './comments-panel.component.scss',
})
export class CommentsPanelComponent implements OnChanges {
  private readonly _projectsService = inject(ProjectsService);
  private readonly _threadKey$ = new BehaviorSubject<string>('');

  @ViewChild(FormGroupDirective) private readonly _formDirective?: FormGroupDirective;

  @Input() public open = false;
  @Input({ required: true }) public projectId = '';
  @Input() public paper: IProjectPaper | null = null;
  @Input() public currentUid: string | null = null;
  @Input() public isOwner = false;
  @Input() public canAdd = true;
  @Output() public readonly closed = new EventEmitter<void>();

  public readonly copy = commentsCopy;
  public readonly formatDate = formatShortDate;
  public comments: IProjectComment[] = [];
  public hasLoaded = false;
  public loadError = '';
  public actionError = '';
  public isSubmitting = false;
  public deletingCommentIds = new Set<string>();

  public readonly form = inject(FormBuilder).nonNullable.group({
    text: ['', [trimmedRequired, Validators.maxLength(projectInputLimits.COMMENT_MAX)]],
  });

  constructor() {
    this._threadKey$
      .pipe(
        distinctUntilChanged(),
        switchMap((key) => {
          const [projectId, itemId] = key.split('/');

          if (!projectId || !itemId) {
            return of<ICommentsState>({ comments: [], hasLoaded: false, loadError: '' });
          }

          return this._projectsService.comments$(projectId, itemId).pipe(
            map((comments): ICommentsState => ({ comments, hasLoaded: true, loadError: '' })),
            catchError((error) => {
              console.error('Failed to load comments', error);
              const loadError = isAccessLostError(error) ? commentsCopy.NO_ACCESS : commentsCopy.LOAD_ERROR;

              return of<ICommentsState>({ comments: [], hasLoaded: true, loadError });
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((state) => {
        this.comments = state.comments;
        this.hasLoaded = state.hasLoaded;
        this.loadError = state.loadError;
      });
  }

  public ngOnChanges(changes: SimpleChanges): void {
    if (!changes['open'] && !changes['paper'] && !changes['projectId']) {
      return;
    }

    const itemId = this.open ? (this.paper?.id ?? '') : '';
    const key = itemId ? `${this.projectId}/${itemId}` : '';

    if (key !== this._threadKey$.value) {
      this.actionError = '';
      this._resetForm();
      this._threadKey$.next(key);
    }
  }

  public canDelete(comment: IProjectComment): boolean {
    return this.isOwner || (!!this.currentUid && comment.userId === this.currentUid);
  }

  public isDeleting(comment: IProjectComment): boolean {
    return !!comment.id && this.deletingCommentIds.has(comment.id);
  }

  public commentDate(comment: IProjectComment): string {
    return comment.createdAt ? formatShortDate(comment.createdAt) : '';
  }

  public onClose(): void {
    if (!this.isSubmitting) {
      this.closed.emit();
    }
  }

  public async onSubmit(): Promise<void> {
    const itemId = this.paper?.id;

    if (!itemId || this.form.invalid || this.isSubmitting) {
      return;
    }

    this.actionError = '';
    this.isSubmitting = true;

    try {
      await this._projectsService.addComment(this.projectId, itemId, this.form.controls.text.value.trim());
      this._resetForm();
    } catch (error) {
      console.error('Failed to add comment', error);
      this.actionError = isCommentsFullError(error)
        ? commentsCopy.COMMENTS_FULL
        : projectErrorMessage(error, commentsCopy.ADD_ERROR);
    } finally {
      this.isSubmitting = false;
    }
  }

  public async onDelete(comment: IProjectComment): Promise<void> {
    const itemId = this.paper?.id;

    if (!itemId || !comment.id || this.deletingCommentIds.has(comment.id)) {
      return;
    }

    this.actionError = '';
    this.deletingCommentIds = new Set(this.deletingCommentIds).add(comment.id);

    try {
      await this._projectsService.deleteComment(this.projectId, itemId, comment.id);
    } catch (error) {
      console.error('Failed to delete comment', error);
      this.actionError = projectErrorMessage(error, commentsCopy.DELETE_ERROR);
    } finally {
      const remaining = new Set(this.deletingCommentIds);
      remaining.delete(comment.id);
      this.deletingCommentIds = remaining;
    }
  }

  private _resetForm(): void {
    if (this._formDirective) {
      this._formDirective.resetForm();
    } else {
      this.form.reset();
    }
  }
}
