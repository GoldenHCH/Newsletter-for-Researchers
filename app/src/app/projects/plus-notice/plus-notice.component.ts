import { Component, Input, inject } from '@angular/core';

import { analyticsEvents } from '../../core/services/analytics.constants';
import { AnalyticsService } from '../../core/services/analytics.service';
import { plusNoticeCopy, plusNoticePlaces } from '../project-plan.constants';
import { PlusNoticePlace } from '../project-plan.types';

@Component({
  selector: 'aw-plus-notice',
  standalone: true,
  templateUrl: './plus-notice.component.html',
  styleUrl: './plus-notice.component.scss',
})
export class PlusNoticeComponent {
  private readonly _analyticsService = inject(AnalyticsService);

  @Input() public place: PlusNoticePlace = plusNoticePlaces.PROJECTS;

  public readonly copy = plusNoticeCopy;

  public onLinkClick(): void {
    this._analyticsService.capture(analyticsEvents.PROJECT_PLUS_LINK_CLICKED, { place: this.place });
  }
}
