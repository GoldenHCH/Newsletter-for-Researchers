import { Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable, catchError, distinctUntilChanged, finalize, from, map, of, switchMap } from 'rxjs';

import { ScreenToolbarComponent } from '../../shared/components/screen-toolbar/screen-toolbar.component';
import { LoadingService } from '../../shared/services/loading.service';
import { PlusNoticeComponent } from '../plus-notice/plus-notice.component';
import { isPlanRequiredError } from '../project-plan.helper';
import { joinCopy, projectRoutes } from '../projects.constants';
import { isBadJoinLinkError, projectErrorMessage } from '../projects.helper';
import { IJoinResult } from '../projects.interfaces';
import { ProjectsService } from '../services/projects.service';

@Component({
  selector: 'aw-join-page',
  standalone: true,
  imports: [
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    PlusNoticeComponent,
    RouterLink,
    ScreenToolbarComponent,
  ],
  templateUrl: './join-page.component.html',
  styleUrl: './join-page.component.scss',
})
export class JoinPageComponent {
  private readonly _projectsService = inject(ProjectsService);
  private readonly _loadingService = inject(LoadingService);
  private readonly _router = inject(Router);

  public readonly copy = joinCopy;
  public readonly listRoute = projectRoutes.LIST;
  public isJoining = true;
  public isBadLink = false;
  public needsPlus = false;
  public errorMessage = '';

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(
        map((params) => params.get('token') ?? ''),
        distinctUntilChanged(),
        switchMap((token) => this._join(token)),
        takeUntilDestroyed(),
      )
      .subscribe((result) => this._onResult(result));
  }

  private _join(token: string): Observable<IJoinResult> {
    this.isJoining = true;
    this.isBadLink = false;
    this.needsPlus = false;
    this.errorMessage = '';

    if (!token) {
      return of<IJoinResult>({ projectId: null, error: null, isBadLink: true });
    }

    this._loadingService.show();

    return from(this._projectsService.join(token)).pipe(
      map((response): IJoinResult => ({ projectId: response.projectId, error: null, isBadLink: false })),
      catchError((error: unknown) => {
        console.error('Failed to join project', error);

        return of<IJoinResult>({
          projectId: null,
          error,
          isBadLink: !isPlanRequiredError(error) && isBadJoinLinkError(error),
        });
      }),
      finalize(() => this._loadingService.hide()),
    );
  }

  private _onResult(result: IJoinResult): void {
    if (result.projectId) {
      void this._router.navigate([projectRoutes.LIST, result.projectId], { replaceUrl: true });

      return;
    }

    this.isJoining = false;
    this.needsPlus = isPlanRequiredError(result.error);
    this.isBadLink = result.isBadLink;
    this.errorMessage = result.isBadLink ? joinCopy.BAD_LINK : projectErrorMessage(result.error, joinCopy.FAILED);
  }
}
