import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';

import { ConnectionStatus } from '../welcome.types';

@Injectable({ providedIn: 'root' })
export class ConnectionStatusService {
  public readonly status$: Observable<ConnectionStatus> = of({ state: 'waiting' });
}
