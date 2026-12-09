import { Component, OnInit, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ScreenToolbarComponent } from '../../shared/components/screen-toolbar/screen-toolbar.component';
import { LoadingService } from '../../shared/services/loading.service';
import { joinCopy, projectRoutes } from '../projects.constants';
import { isBadJoinLinkError, projectErrorMessage } from '../projects.helper';
import { ProjectsService } from '../services/projects.service';

@Component({
  selector: 'aw-join-page',
  standalone: true,
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule, RouterLink, ScreenToolbarComponent],
  templateUrl: './join-page.component.html',
  styleUrl: './join-page.component.scss',
})
export class JoinPageComponent implements OnInit {
  private readonly _projectsService = inject(ProjectsService);
  private readonly _loadingService = inject(LoadingService);
  private readonly _route = inject(ActivatedRoute);
  private readonly _router = inject(Router);

  public readonly copy = joinCopy;
  public readonly listRoute = projectRoutes.LIST;
  public isJoining = true;
  public isBadLink = false;
  public errorMessage = '';

  public ngOnInit(): void {
    void this._join(this._route.snapshot.paramMap.get('token') ?? '');
  }

  private async _join(token: string): Promise<void> {
    if (!token) {
      this._fail(true, '');

      return;
    }

    this._loadingService.show();

    try {
      const result = await this._projectsService.join(token);
      await this._router.navigate([projectRoutes.LIST, result.projectId], { replaceUrl: true });
    } catch (error) {
      console.error('Failed to join project', error);
      this._fail(isBadJoinLinkError(error), projectErrorMessage(error, joinCopy.FAILED));
    } finally {
      this._loadingService.hide();
    }
  }

  private _fail(isBadLink: boolean, message: string): void {
    this.isJoining = false;
    this.isBadLink = isBadLink;
    this.errorMessage = isBadLink ? joinCopy.BAD_LINK : message;
  }
}
