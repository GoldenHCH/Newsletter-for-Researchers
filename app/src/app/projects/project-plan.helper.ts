import { projectPlanApi } from './project-plan.constants';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function planNeedsPlus(body: unknown): boolean {
  if (!isRecord(body) || body['paywall'] !== true || !isRecord(body['can'])) {
    return false;
  }

  return body['can'][projectPlanApi.FEATURE] === false;
}

export function isPlanRequiredError(error: unknown): boolean {
  if (!isRecord(error) || !isRecord(error['details'])) {
    return false;
  }

  return error['details']['reason'] === projectPlanApi.PLAN_REQUIRED;
}
