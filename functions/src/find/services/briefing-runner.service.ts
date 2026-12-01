import { SendBriefingService } from '../../brief/send-briefing.service';
import { briefingStatuses } from '../../shared/briefing.constants';
import { BriefingBuilderService } from './briefing-builder.service';
import { IBriefingRunResult } from './briefing-runner.interfaces';

export class BriefingRunnerService {
  private readonly _builder = new BriefingBuilderService();
  private readonly _sender = new SendBriefingService();

  public async buildAndSend(userId: string): Promise<IBriefingRunResult> {
    const briefingId = await this._builder.build(userId);
    const briefing = await this._builder.loadBriefing(briefingId);

    if (briefing.status === briefingStatuses.FAILED) {
      return {
        briefingId,
        status: briefingStatuses.FAILED,
        sent: false,
        ...(briefing.error ? { warning: briefing.error } : {}),
      };
    }

    const outcome = await this._sender.explainAndSend(briefingId);
    const warning = [briefing.warning, outcome.warning].filter((message): message is string => !!message).join(' ');

    return { briefingId, status: briefingStatuses.READY, sent: outcome.sent, ...(warning ? { warning } : {}) };
  }
}
