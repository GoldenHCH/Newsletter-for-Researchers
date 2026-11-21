import { DOCUMENT } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, Router } from '@angular/router';
import { first } from 'rxjs';

import { AuthService } from '../core/services/auth.service';
import { AlertBannerComponent } from '../shared/components/alert-banner/alert-banner.component';
import { ignoredSignInErrorCodes, serverReturn, signInCopy, signInSampleEntries, signInSteps } from './sign-in.constants';
import { emailCodeUrl, serverReturnUrl } from './sign-in.helper';

@Component({
  selector: 'aw-sign-in',
  standalone: true,
  imports: [AlertBannerComponent, MatButtonModule, MatProgressSpinnerModule],
  templateUrl: './sign-in.component.html',
  styleUrl: './sign-in.component.scss',
})
export class SignInComponent implements OnInit {
  private readonly _authService = inject(AuthService);
  private readonly _router = inject(Router);
  private readonly _route = inject(ActivatedRoute);
  private readonly _document = inject(DOCUMENT);

  public readonly copy = signInCopy;
  public readonly steps = signInSteps;
  public readonly sampleEntries = signInSampleEntries;
  public isSigningIn = false;
  public errorMessage = '';
  public serverReturnUrl: string | null = null;
  public emailCodeUrl: string | null = null;

  public ngOnInit(): void {
    const origin = this._document.location.origin;
    this.serverReturnUrl = serverReturnUrl(this._route.snapshot.queryParamMap.get('returnUrl'), origin);
    this.emailCodeUrl = this.serverReturnUrl ? emailCodeUrl(this.serverReturnUrl, origin) : null;

    this._authService.user$.pipe(first()).subscribe((user) => {
      if (!user) {
        return;
      }

      if (this.serverReturnUrl) {
        if (this._route.snapshot.queryParamMap.get(serverReturn.RETRY_PARAM) !== '1') {
          void this._continue(null);
        }

        return;
      }

      void this._router.navigateByUrl(this._returnUrl());
    });
  }

  public async onGoogleSignIn(): Promise<void> {
    await this._continue(() => this._authService.signInWithGoogle());
  }

  private async _continue(signIn: (() => Promise<void>) | null): Promise<void> {
    if (this.isSigningIn) {
      return;
    }

    this.isSigningIn = true;
    this.errorMessage = '';
    let isLeaving = false;

    try {
      if (signIn) {
        await signIn();
      }

      if (this.serverReturnUrl) {
        await this._authService.startServerSession();
        isLeaving = true;
        this._document.location.assign(this.serverReturnUrl);

        return;
      }

      await this._router.navigateByUrl(this._returnUrl());
    } catch (error) {
      console.error('Sign-in failed', error);
      this.errorMessage = this._messageFor(error);
    } finally {
      this.isSigningIn = isLeaving;
    }
  }

  private _messageFor(error: unknown): string {
    const code = (error as { code?: string }).code ?? '';

    if ((ignoredSignInErrorCodes as readonly string[]).includes(code)) {
      return '';
    }

    if (code === serverReturn.UNVERIFIED_EMAIL) {
      return signInCopy.ERROR_UNVERIFIED_EMAIL;
    }

    if (code === serverReturn.NETWORK_ERROR) {
      return signInCopy.ERROR_NETWORK;
    }

    return this.serverReturnUrl ? signInCopy.ERROR_CONNECT : signInCopy.ERROR_GENERIC;
  }

  private _returnUrl(): string {
    const returnUrl = this._route.snapshot.queryParamMap.get('returnUrl') ?? '';

    return returnUrl.startsWith('/') && !returnUrl.startsWith('//') ? returnUrl : '/notes';
  }
}
