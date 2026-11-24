import { Component, Input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import { welcomeCopy } from '../welcome.constants';
import { maskEmail } from '../welcome.helper';
import { ConnectionStatus } from '../welcome.types';

@Component({
  selector: 'aw-connection-pill',
  standalone: true,
  imports: [MatIconModule],
  templateUrl: './connection-pill.component.html',
  styleUrl: './connection-pill.component.scss',
})
export class ConnectionPillComponent {
  @Input({ required: true }) public status: ConnectionStatus = { state: 'waiting' };
  @Input() public assistantName: string = welcomeCopy.STATUS_WAITING_FALLBACK_NAME;

  public get label(): string {
    if (this.status.state === 'connected') {
      return `${welcomeCopy.STATUS_CONNECTED} ${maskEmail(this.status.email)}`;
    }

    return `${welcomeCopy.STATUS_WAITING_BEFORE} ${this.assistantName} ${welcomeCopy.STATUS_WAITING_AFTER}`;
  }
}
