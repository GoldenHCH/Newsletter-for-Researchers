import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { BehaviorSubject, EMPTY, distinctUntilChanged, switchMap } from 'rxjs';

import { AlertBannerComponent } from '../../shared/components/alert-banner/alert-banner.component';
import { SidePanelComponent } from '../../shared/components/side-panel/side-panel.component';
import { SkeletonListComponent } from '../../shared/components/skeleton-list/skeleton-list.component';
import { CreateProjectFormComponent } from '../create-project-form/create-project-form.component';
import { PlusNoticeComponent } from '../plus-notice/plus-notice.component';
import { addToProjectCopy, projectInputLimits, projectRoutes } from '../projects.constants';
import { projectErrorMessage } from '../projects.helper';
import { IAddToProjectResult } from '../projects.interfaces';
import { IAddToProjectStep } from '../projects.types';
import { ProjectPlanService } from '../services/project-plan.service';
import { ProjectsService } from '../services/projects.service';

type IProject = Afterword.Firestore.Project.IProject;
type ILibraryItem = Afterword.Firestore.Library.ILibraryItem;

@Component({
  selector: 'aw-add-to-project-panel',
  standalone: true,
  imports: [
    AlertBannerComponent,
    CreateProjectFormComponent,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    ReactiveFormsModule,
    RouterLink,
    PlusNoticeComponent,
    SidePanelComponent,
    SkeletonListComponent,
  ],
  templateUrl: './add-to-project-panel.component.html',
  styleUrl: './add-to-project-panel.component.scss',
})
export class AddToProjectPanelComponent implements OnChanges {
  private readonly _projectsService = inject(ProjectsService);
  private readonly _isOpen$ = new BehaviorSubject(false);

  @Input() public open = false;
  @Input() public item: ILibraryItem | null = null;
  @Output() public readonly closed = new EventEmitter<void>();

  public readonly copy = addToProjectCopy;
  public readonly listRoute = projectRoutes.LIST;
  public step: IAddToProjectStep = 'pick';
  public projects: IProject[] = [];
  public hasLoaded = false;
  public loadError = '';
  public saveError = '';
  public isSubmitting = false;
  public isCreating = false;
  public result: IAddToProjectResult | null = null;
  public needsPlus = false;

  public readonly form = inject(FormBuilder).nonNullable.group({
    projectId: ['', Validators.required],
    note: ['', Validators.maxLength(projectInputLimits.NOTE_MAX)],
  });

  constructor() {
    inject(ProjectPlanService)
      .needsPlus$.pipe(takeUntilDestroyed())
      .subscribe((needsPlus) => (this.needsPlus = needsPlus));

    this._isOpen$
      .pipe(
        distinctUntilChanged(),
        switchMap((isOpen) => (isOpen ? this._projectsService.projects$ : EMPTY)),
        takeUntilDestroyed(),
      )
      .subscribe({
        next: (projects) => {
          this.projects = projects;
          this.hasLoaded = true;
          this.loadError = '';
          this._preselect();
        },
        error: (error) => {
          console.error('Failed to load projects for the add panel', error);
          this.hasLoaded = true;
          this.loadError = addToProjectCopy.LOAD_ERROR;
        },
      });
  }

  public get isBusy(): boolean {
    return this.isSubmitting || this.isCreating;
  }

  public ngOnChanges(changes: SimpleChanges): void {
    if (changes['open'] && this.open) {
      this._reset();
    }

    this._isOpen$.next(this.open);
  }

  public onClose(): void {
    if (this.isBusy) {
      return;
    }

    this.closed.emit();
  }

  public onStartCreate(): void {
    this.saveError = '';
    this.step = 'create';
  }

  public onCreated(projectId: string): void {
    this.form.controls.projectId.setValue(projectId);
    this.step = 'pick';
  }

  public onCreateCancelled(): void {
    this.step = 'pick';
  }

  public async onSubmit(): Promise<void> {
    const libraryItemId = this.item?.id;

    if (!libraryItemId || this.form.invalid || this.isSubmitting) {
      return;
    }

    const { projectId, note } = this.form.getRawValue();
    this.saveError = '';
    this.isSubmitting = true;

    try {
      const response = await this._projectsService.addPaper(projectId, libraryItemId, note.trim());
      const projectName = this.projects.find((project) => project.id === projectId)?.name || addToProjectCopy.PROJECT_FALLBACK;
      this.result = { projectId, projectName, added: response.added };
      this.step = 'done';
    } catch (error) {
      console.error('Failed to add paper to project', error);
      this.saveError = projectErrorMessage(error, addToProjectCopy.ADD_ERROR);
    } finally {
      this.isSubmitting = false;
    }
  }

  private _preselect(): void {
    const selected = this.form.controls.projectId.value;

    if (!selected && this.projects.length === 1 && this.projects[0].id) {
      this.form.controls.projectId.setValue(this.projects[0].id);
    }
  }

  private _reset(): void {
    this.step = 'pick';
    this.saveError = '';
    this.result = null;
    this.form.reset();
    this._preselect();
  }
}
