import { analyticsEvents } from '../shared/analytics.constants';
import { IAnalyticsEvent } from '../shared/analytics.interfaces';
import { IProjectPlanDecision } from './project-plan.interfaces';
import { ProjectPlanAction, ProjectPlanFeature } from './project-plan.types';

export function projectCreatedEvent(userId: string, projectId: string): IAnalyticsEvent {
  return { userId, event: analyticsEvents.PROJECT_CREATED, properties: { project_id: projectId } };
}

export function projectJoinedEvent(userId: string, projectId: string, memberCount: number): IAnalyticsEvent {
  return {
    userId,
    event: analyticsEvents.PROJECT_JOINED,
    properties: { project_id: projectId, member_count: memberCount },
  };
}

export function projectLeftEvent(userId: string, projectId: string): IAnalyticsEvent {
  return { userId, event: analyticsEvents.PROJECT_LEFT, properties: { project_id: projectId } };
}

export function projectMemberRemovedEvent(userId: string, projectId: string): IAnalyticsEvent {
  return { userId, event: analyticsEvents.PROJECT_MEMBER_REMOVED, properties: { project_id: projectId } };
}

export function projectJoinLinkResetEvent(userId: string, projectId: string): IAnalyticsEvent {
  return { userId, event: analyticsEvents.PROJECT_JOIN_LINK_RESET, properties: { project_id: projectId } };
}

export function projectPaperAddedEvent(
  userId: string,
  projectId: string,
  kind: Afterword.Firestore.Item.ItemKind,
  hasNote: boolean,
): IAnalyticsEvent {
  return {
    userId,
    event: analyticsEvents.PROJECT_PAPER_ADDED,
    properties: { project_id: projectId, kind, has_note: hasNote },
  };
}

export function projectPaperRemovedEvent(userId: string, projectId: string): IAnalyticsEvent {
  return { userId, event: analyticsEvents.PROJECT_PAPER_REMOVED, properties: { project_id: projectId } };
}

export function projectPaperNoteSavedEvent(userId: string, projectId: string, hasNote: boolean): IAnalyticsEvent {
  return {
    userId,
    event: analyticsEvents.PROJECT_PAPER_NOTE_SAVED,
    properties: { project_id: projectId, has_note: hasNote },
  };
}

export function projectCommentAddedEvent(userId: string, projectId: string): IAnalyticsEvent {
  return { userId, event: analyticsEvents.PROJECT_COMMENT_ADDED, properties: { project_id: projectId } };
}

export function projectCommentDeletedEvent(userId: string, projectId: string): IAnalyticsEvent {
  return { userId, event: analyticsEvents.PROJECT_COMMENT_DELETED, properties: { project_id: projectId } };
}

export function projectPlanRefusedEvent(
  userId: string,
  action: ProjectPlanAction,
  feature: ProjectPlanFeature,
  decision: IProjectPlanDecision,
  projectId?: string,
): IAnalyticsEvent {
  return {
    userId,
    event: analyticsEvents.PROJECT_PLAN_REFUSED,
    properties: {
      action,
      feature,
      tier: decision.tier,
      plan_unread: decision.unread,
      ...(projectId ? { project_id: projectId } : {}),
    },
  };
}
