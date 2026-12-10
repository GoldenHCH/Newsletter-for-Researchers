import { Component, DestroyRef, EventEmitter, Input, Output, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { welcomeConfig, welcomeCopy } from '../welcome.constants';

@Component({
  selector: 'aw-copy-button',
  standalone: true,
  imports: [MatButtonModule, MatIconModule],
  templateUrl: './copy-button.component.html',
  styleUrl: './copy-button.component.scss',
  host: { '[class.copy-prominent]': 'isProminent' },
})
export class CopyButtonComponent {
  @Input({ required: true }) public text = '';
  @Input({ required: true }) public label = '';
  @Input() public isProminent = false;
  @Input() public disabled = false;
  @Output() public readonly copied = new EventEmitter<void>();
  @Output() public readonly copyFailed = new EventEmitter<void>();

  private _copiedTimer: ReturnType<typeof setTimeout> | null = null;

  public readonly copy = welcomeCopy;
  public isCopied = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this._clearCopiedTimer());
  }

  public async onCopy(): Promise<void> {
    if (this.disabled) {
      return;
    }

    try {
      await navigator.clipboard.writeText(this.text);
      this.isCopied = true;
      this.copied.emit();
      this._clearCopiedTimer();
      this._copiedTimer = setTimeout(() => (this.isCopied = false), welcomeConfig.COPIED_RESET_MS);
    } catch (error) {
      console.error('Failed to copy text on Welcome', error);
      this.isCopied = false;
      this.copyFailed.emit();
    }
  }

  private _clearCopiedTimer(): void {
    if (this._copiedTimer) {
      clearTimeout(this._copiedTimer);
      this._copiedTimer = null;
    }
  }
}
