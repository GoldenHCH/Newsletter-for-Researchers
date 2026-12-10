import { IAnalyticsEvent } from '../shared/analytics.interfaces';
import { ProjectPlanFeature, ProjectPlanRefusal, ProjectPlanTier } from './project-plan.types';

export interface IProjectPlanAnswer {
  paywall: boolean;
  tier: ProjectPlanTier | null;
  can: Record<ProjectPlanFeature, boolean>;
  unread: boolean;
}

export interface IProjectPlanDecision {
  allowed: boolean;
  tier: ProjectPlanTier | null;
  unread: boolean;
}

export interface IProjectPlanRefusalDetails {
  reason: ProjectPlanRefusal;
  feature: ProjectPlanFeature;
}

export interface IProjectPlanResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export interface IProjectPlanDependencies {
  isEnabled(): boolean;
  sharedKey(): string;
  post(userId: string, sharedKey: string): Promise<IProjectPlanResponse>;
  capture(analyticsEvent: IAnalyticsEvent): Promise<void>;
}
