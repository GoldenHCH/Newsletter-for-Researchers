import * as logger from 'firebase-functions/logger';
import { HttpsError } from 'firebase-functions/v2/https';

import { mcpAuth } from '../mcp/mcp.constants';
import { MCP_SHARED_KEY } from '../secrets.constants';
import { AnalyticsService } from '../shared/analytics.service';
import { errorMessage } from '../shared/error.helper';
import { projectPlanRefusedEvent } from './project-analytics.helper';
import { projectPlanErrors, projectPlanGate, projectPlanRefusals } from './project-plan.constants';
import { openPlanDecision, parsePlanAnswer, planDecision, planRefusal } from './project-plan.helper';
import {
  IProjectPlanAnswer,
  IProjectPlanDecision,
  IProjectPlanDependencies,
  IProjectPlanRefusalDetails,
} from './project-plan.interfaces';
import { ProjectPlanAction, ProjectPlanFeature } from './project-plan.types';

function defaultDependencies(): IProjectPlanDependencies {
  return {
    isEnabled: () => projectPlanGate.ENABLED,
    sharedKey: () => MCP_SHARED_KEY.value().trim(),
    post: (userId, sharedKey) =>
      fetch(projectPlanGate.ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [mcpAuth.KEY_HEADER]: sharedKey },
        body: JSON.stringify({ userId }),
        signal: AbortSignal.timeout(projectPlanGate.TIMEOUT_MS),
      }),
    capture: (analyticsEvent) => new AnalyticsService().capture(analyticsEvent),
  };
}

export class ProjectPlanService {
  private readonly _dependencies: IProjectPlanDependencies;

  public constructor(dependencies: IProjectPlanDependencies = defaultDependencies()) {
    this._dependencies = dependencies;
  }

  public async check(userId: string, feature: ProjectPlanFeature): Promise<IProjectPlanDecision> {
    if (!this._dependencies.isEnabled()) {
      return openPlanDecision();
    }

    return planDecision(await this._read(userId), feature);
  }

  public async require(
    userId: string,
    feature: ProjectPlanFeature,
    action: ProjectPlanAction,
    projectId?: string,
  ): Promise<void> {
    const decision = await this.check(userId, feature);

    if (decision.allowed) {
      return;
    }

    await this._dependencies.capture(projectPlanRefusedEvent(userId, action, feature, decision, projectId));

    const details: IProjectPlanRefusalDetails = { reason: planRefusal(decision), feature };

    if (details.reason === projectPlanRefusals.PLAN_UNREAD) {
      throw new HttpsError('unavailable', projectPlanErrors.PLAN_UNREAD, details);
    }

    throw new HttpsError('permission-denied', projectPlanErrors.PLAN_REQUIRED, details);
  }

  private async _read(userId: string): Promise<IProjectPlanAnswer | null> {
    try {
      const sharedKey = this._dependencies.sharedKey();

      if (!sharedKey) {
        logger.error('Project plan check has no shared key', { userId });

        return null;
      }

      const response = await this._dependencies.post(userId, sharedKey);

      if (!response.ok) {
        logger.error('Project plan check was refused', { userId, status: response.status });

        return null;
      }

      const answer = parsePlanAnswer(await response.json());

      if (!answer) {
        logger.error('Project plan check answered in an unknown shape', { userId });
      }

      return answer;
    } catch (error) {
      logger.error('Project plan check failed', { userId, error: errorMessage(error) });

      return null;
    }
  }
}
