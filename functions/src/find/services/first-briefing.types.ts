import { firstBriefingDecisions } from './first-briefing.constants';

export type FirstBriefingDecision = (typeof firstBriefingDecisions)[keyof typeof firstBriefingDecisions];
