import { Injectable, inject } from '@angular/core';
import { User } from 'firebase/auth';
import { Observable, from, of, shareReplay, switchMap } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { projectPlanApi } from '../project-plan.constants';
import { planNeedsPlus } from '../project-plan.helper';

@Injectable({ providedIn: 'root' })
export class ProjectPlanService {
  private readonly _authService = inject(AuthService);

  public readonly needsPlus$: Observable<boolean> = this._authService.user$.pipe(
    switchMap((user) => (user ? from(this._read(user)) : of(false))),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  private async _read(user: User): Promise<boolean> {
    try {
      const idToken = await user.getIdToken();
      const response = await fetch(projectPlanApi.URL, {
        credentials: 'same-origin',
        headers: { Authorization: `Bearer ${idToken}` },
      });

      if (!response.ok) {
        return false;
      }

      return planNeedsPlus(await response.json());
    } catch {
      return false;
    }
  }
}
