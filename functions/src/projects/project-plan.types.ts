import {
  projectPlanActions,
  projectPlanFeatures,
  projectPlanRefusals,
  projectPlanTiers,
} from './project-plan.constants';

export type ProjectPlanFeature = (typeof projectPlanFeatures)[keyof typeof projectPlanFeatures];
export type ProjectPlanAction = (typeof projectPlanActions)[keyof typeof projectPlanActions];
export type ProjectPlanTier = (typeof projectPlanTiers)[keyof typeof projectPlanTiers];
export type ProjectPlanRefusal = (typeof projectPlanRefusals)[keyof typeof projectPlanRefusals];
