import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { Router, RouterLink } from '@angular/router';

import { AlertBannerComponent } from '../../shared/components/alert-banner/alert-banner.component';
import { ScreenToolbarComponent } from '../../shared/components/screen-toolbar/screen-toolbar.component';
import { SidePanelComponent } from '../../shared/components/side-panel/side-panel.component';
import { SkeletonListComponent } from '../../shared/components/skeleton-list/skeleton-list.component';
import { LoadingService } from '../../shared/services/loading.service';
import { CreateProjectFormComponent } from '../create-project-form/create-project-form.component';
import { PlusNoticeComponent } from '../plus-notice/plus-notice.component';
import { projectRoutes, projectsCopy } from '../projects.constants';
import { projectSummary } from '../projects.helper';
import { ProjectPlanService } from '../services/project-plan.service';
import { ProjectsService } from '../services/projects.service';

type IProject = Afterword.Firestore.Project.IProject;

@Component({
  selector: 'aw-projects-page',
  standalone: true,
  imports: [
    AlertBannerComponent,
    CreateProjectFormComponent,
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    PlusNoticeComponent,
    RouterLink,
    ScreenToolbarComponent,
    SidePanelComponent,
    SkeletonListComponent,
  ],
  templateUrl: './projects-page.component.html',
  styleUrl: './projects-page.component.scss',
})
export class ProjectsPageComponent {
  private readonly _projectsService = inject(ProjectsService);
  private readonly _loadingService = inject(LoadingService);
  private readonly _router = inject(Router);
  private _isLoadingShown = false;

  public readonly copy = projectsCopy;
  public readonly listRoute = projectRoutes.LIST;
  public readonly summary = projectSummary;
  public projects: IProject[] = [];
  public hasLoaded = false;
  public loadError = '';
  public isCreateOpen = false;
  public isCreating = false;
  public needsPlus = false;

  constructor() {
    inject(ProjectPlanService)
      .needsPlus$.pipe(takeUntilDestroyed())
      .subscribe((needsPlus) => (this.needsPlus = needsPlus));

    this._loadingService.show();
    this._isLoadingShown = true;
    inject(DestroyRef).onDestroy(() => this._hideLoading());

    this._projectsService.projects$.pipe(takeUntilDestroyed()).subscribe({
      next: (projects) => {
        this.projects = projects;
        this.loadError = '';
        this.hasLoaded = true;
        this._hideLoading();
      },
      error: (error) => {
        console.error('Failed to load projects', error);
        this.loadError = projectsCopy.LOAD_ERROR;
        this.hasLoaded = true;
        this._hideLoading();
      },
    });
  }

  public onOpenCreate(): void {
    this.isCreateOpen = true;
  }

  public onCloseCreate(): void {
    if (!this.isCreating) {
      this.isCreateOpen = false;
    }
  }

  public onCreated(projectId: string): void {
    this.isCreateOpen = false;
    void this._router.navigate([projectRoutes.LIST, projectId]);
  }

  private _hideLoading(): void {
    if (this._isLoadingShown) {
      this._isLoadingShown = false;
      this._loadingService.hide();
    }
  }
}
