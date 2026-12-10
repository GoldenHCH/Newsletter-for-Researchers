import { projectPlanFeatures, projectPlanRefusals, projectPlanTiers } from './project-plan.constants';
import { IProjectPlanAnswer, IProjectPlanDecision } from './project-plan.interfaces';
import { ProjectPlanFeature, ProjectPlanRefusal, ProjectPlanTier } from './project-plan.types';

const planTiers: readonly string[] = Object.values(projectPlanTiers);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPlanTier(value: unknown): value is ProjectPlanTier {
  return typeof value === 'string' && planTiers.includes(value);
}

export function parsePlanAnswer(body: unknown): IProjectPlanAnswer | null {
  if (!isRecord(body) || typeof body['paywall'] !== 'boolean' || !isRecord(body['can'])) {
    return null;
  }

  const tier = body['tier'];

  if (tier !== null && !isPlanTier(tier)) {
    return null;
  }

  const projects = body['can'][projectPlanFeatures.PROJECTS];
  const teams = body['can'][projectPlanFeatures.TEAMS];

  if (typeof projects !== 'boolean' || typeof teams !== 'boolean') {
    return null;
  }

  return {
    paywall: body['paywall'],
    tier,
    can: { [projectPlanFeatures.PROJECTS]: projects, [projectPlanFeatures.TEAMS]: teams },
    unread: body['unread'] === true,
  };
}

export function openPlanDecision(): IProjectPlanDecision {
  return { allowed: true, tier: null, unread: false };
}

export function planDecision(answer: IProjectPlanAnswer | null, feature: ProjectPlanFeature): IProjectPlanDecision {
  if (!answer) {
    return { allowed: false, tier: null, unread: true };
  }

  return { allowed: answer.can[feature], tier: answer.tier, unread: answer.unread };
}

export function planRefusal(decision: IProjectPlanDecision): ProjectPlanRefusal {
  return decision.unread ? projectPlanRefusals.PLAN_UNREAD : projectPlanRefusals.PLAN_REQUIRED;
}
