import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, first, from, map, of, switchMap } from 'rxjs';

import { OnboardingService } from '../../welcome/services/onboarding.service';
import { AuthService } from '../services/auth.service';

export const onboardingGuard: CanActivateFn = () => {
  const router = inject(Router);
  const authService = inject(AuthService);
  const onboardingService = inject(OnboardingService);

  return authService.uid$.pipe(
    first(),
    switchMap((uid) => {
      if (!uid) {
        return of(true);
      }

      return from(onboardingService.shouldWelcome(uid)).pipe(
        map((shouldWelcome) => (shouldWelcome ? router.createUrlTree(['/welcome']) : true)),
        catchError((error) => {
          console.error('Could not check for notes before showing Notes', error);

          return of(true);
        }),
      );
    }),
  );
};
