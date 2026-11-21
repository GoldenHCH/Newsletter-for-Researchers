import { AsyncPipe } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { interval, timer } from 'rxjs';

import { BriefingsService } from '../../briefings/services/briefings.service';
import { describeLimits } from '../../notes/notes.constants';
import { callableErrorMessage, trimmedMinLength, trimmedRequired } from '../../notes/notes.helper';
import {
  AlertBannerComponent,
  KindLabelComponent,
  LoadingService,
  ScreenToolbarComponent,
  SkeletonListComponent,
} from '../../shared';
import { ConnectionPillComponent } from '../connection-pill/connection-pill.component';
import { ConnectionStatusService } from '../services/connection-status.service';
import { OnboardingService } from '../services/onboarding.service';
import { otherClients, welcomeConfig, welcomeCopy } from '../welcome.constants';
import {
  buildOnboardingPrompt,
  buildOutcome,
  buildStageIndex,
  claudeDesktopUrl,
  claudeInstallUrl,
  claudeWebUrl,
} from '../welcome.helper';
import { BuildOutcome, ConnectionStatus, WelcomeView } from '../welcome.types';

type INote = Afterword.Firestore.Note.INote;
type IFirstBriefing = Afterword.Firestore.Onboarding.IFirstBriefing;

@Component({
  selector: 'aw-welcome-page',
  standalone: true,
  imports: [
    AlertBannerComponent,
    AsyncPipe,
    ConnectionPillComponent,
    KindLabelComponent,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    ReactiveFormsModule,
    RouterLink,
    ScreenToolbarComponent,
    SkeletonListComponent,
  ],
  templateUrl: './welcome-page.component.html',
  styleUrl: './welcome-page.component.scss',
})
export class WelcomePageComponent {
  private readonly _onboardingService = inject(OnboardingService);
  private readonly _briefingsService = inject(BriefingsService);
  private readonly _loadingService = inject(LoadingService);
  private readonly _router = inject(Router);
  private readonly _sanitizer = inject(DomSanitizer);
  private readonly _formBuilder = inject(FormBuilder);
  private _firstBriefing: IFirstBriefing | null = null;
  private _buildEnteredAtMs = 0;
  private _isLoadingShown = false;
  private _isNavigating = false;
  private _copiedTimer: ReturnType<typeof setTimeout> | null = null;

  public readonly copy = welcomeCopy;
  public readonly clients = otherClients;
  public readonly stages: readonly string[] = welcomeCopy.BUILD_STAGES;
  public readonly prompt = buildOnboardingPrompt();
  public readonly installUrl = claudeInstallUrl();
  public readonly desktopUrl: SafeUrl = this._sanitizer.bypassSecurityTrustUrl(claudeDesktopUrl(this.prompt));
  public readonly webUrl = claudeWebUrl(this.prompt);
  public readonly waitingStatus: ConnectionStatus = { state: 'waiting' };
  public readonly connectionStatus$ = inject(ConnectionStatusService).status$;

  public view: WelcomeView = 'connect';
  public notes: INote[] = [];
  public hasLoadedNotes = false;
  public notesError = '';
  public isDescribeOfferShown = false;
  public isCopied = false;
  public copyError = '';
  public isSubmitting = false;
  public saveError = '';
  public outcome: BuildOutcome | null = null;
  public buildElapsedSeconds = 0;

  public readonly describeForm = this._formBuilder.nonNullable.group({
    text: [
      '',
      [
        trimmedRequired,
        trimmedMinLength(describeLimits.MIN_TEXT_CHARS),
        Validators.maxLength(describeLimits.MAX_TEXT_CHARS),
      ],
    ],
  });

  public get shownNotes(): INote[] {
    return this.notes.slice(0, welcomeConfig.SHOWN_NOTES);
  }

  public get notesLabel(): string {
    return this.notes.length > 1 ? welcomeCopy.BUILD_NOTES_LABEL_MANY : welcomeCopy.BUILD_NOTES_LABEL;
  }

  public get stageIndex(): number {
    return buildStageIndex(this.buildElapsedSeconds);
  }

  public get isSkipped(): boolean {
    return this.outcome?.kind === 'skipped';
  }

  public get failedError(): string {
    return this.outcome?.kind === 'failed' ? this.outcome.error : '';
  }

  constructor() {
    this._showLoading();
    inject(DestroyRef).onDestroy(() => {
      this._hideLoading();
      this._clearCopiedTimer();
    });

    this._onboardingService.notes$.pipe(takeUntilDestroyed()).subscribe({
      next: (notes) => this._onNotes(notes),
      error: (error) => {
        console.error('Failed to watch notes on Welcome', error);
        this.notesError = welcomeCopy.NOTES_LOAD_ERROR;
        this.hasLoadedNotes = true;
        this._hideLoading();
      },
    });

    this._onboardingService.firstBriefing$.pipe(takeUntilDestroyed()).subscribe((firstBriefing) => {
      this._firstBriefing = firstBriefing;
      this._evaluateBuild();
    });

    timer(welcomeConfig.DESCRIBE_OFFER_AFTER_MS)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.isDescribeOfferShown = this.notes.length === 0;
      });

    interval(welcomeConfig.TICK_MS)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this._evaluateBuild());
  }

  public onShowDescribe(): void {
    this.saveError = '';
    this.view = 'describe';
  }

  public onBackToConnect(): void {
    if (this.isSubmitting) {
      return;
    }

    this.saveError = '';
    this.view = 'connect';
  }

  public async onCopyPrompt(): Promise<void> {
    this.copyError = '';

    try {
      await navigator.clipboard.writeText(this.prompt);
      this.isCopied = true;
      this._clearCopiedTimer();
      this._copiedTimer = setTimeout(() => (this.isCopied = false), welcomeConfig.COPIED_RESET_MS);
    } catch (error) {
      console.error('Failed to copy the onboarding prompt', error);
      this.isCopied = false;
      this.copyError = welcomeCopy.COPY_ERROR;
    }
  }

  public async onDescribe(): Promise<void> {
    if (this.describeForm.invalid || this.isSubmitting) {
      return;
    }

    this.saveError = '';
    this.isSubmitting = true;

    try {
      await this._onboardingService.describeAndSave(this.describeForm.controls.text.value.trim());
      this._enterBuilding();
    } catch (error) {
      console.error('Failed to describe and save work', error);
      this.saveError = callableErrorMessage(error, welcomeCopy.DESCRIBE_ERROR);
    } finally {
      this.isSubmitting = false;
    }
  }

  private _onNotes(notes: INote[]): void {
    this.notes = notes;
    this.notesError = '';
    this.hasLoadedNotes = true;
    this._hideLoading();

    if (notes.length > 0) {
      this.isDescribeOfferShown = false;
      this._enterBuilding();
    }
  }

  private _enterBuilding(): void {
    if (this.view === 'building') {
      return;
    }

    this.view = 'building';
    this._buildEnteredAtMs = Date.now();
    this._evaluateBuild();
  }

  private _evaluateBuild(): void {
    if (this.view !== 'building') {
      return;
    }

    const nowMs = Date.now();
    const fallbackStartMs = this.notes[0]?.createdAt?.toMillis() ?? this._buildEnteredAtMs;
    this.outcome = buildOutcome(this._firstBriefing, fallbackStartMs, nowMs);

    if (this.outcome.kind === 'building') {
      this.buildElapsedSeconds = Math.max(0, Math.floor((nowMs - this.outcome.startedAtMs) / 1000));
    }

    if (this.outcome.kind === 'ready') {
      void this._openBriefing(this.outcome.briefingId, this.outcome.warning);
    }
  }

  private async _openBriefing(briefingId: string | undefined, warning: string | undefined): Promise<void> {
    if (this._isNavigating) {
      return;
    }

    this._isNavigating = true;
    this._briefingsService.setPendingWarning(warning ?? '');
    await this._router.navigate(briefingId ? ['/briefings', briefingId] : ['/briefings']);
  }

  private _clearCopiedTimer(): void {
    if (this._copiedTimer) {
      clearTimeout(this._copiedTimer);
      this._copiedTimer = null;
    }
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
