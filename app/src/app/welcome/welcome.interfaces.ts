import type { AssistantId } from './welcome.types';

export interface IConnectionWaiting {
  state: 'waiting';
}

export interface IConnectionConnected {
  state: 'connected';
  email: string;
}

export interface IBuildBuilding {
  kind: 'building';
  startedAtMs: number;
}

export interface IBuildReady {
  kind: 'ready';
  briefingId?: string;
  warning?: string;
}

export interface IBuildSkipped {
  kind: 'skipped';
}

export interface IBuildFailed {
  kind: 'failed';
  error: string;
}

export interface IConnectionResponse {
  connected?: boolean;
  email?: string;
  client?: string;
  connectedAt?: string;
  error?: string;
}

export interface IGuideStep {
  text: string;
  url?: string;
}

export interface IGuideLink {
  label: string;
  url: string;
}

export interface IGuideCopyable {
  label: string;
  text: string;
}

export interface IGuideOption {
  title: string;
  text: string;
  copyable: IGuideCopyable | null;
}

export interface IAssistantGuide {
  id: AssistantId;
  name: string;
  shortName: string;
  addTitle: string;
  addText: string;
  addSteps: readonly IGuideStep[];
  addCopyable: IGuideCopyable | null;
  addButton: IGuideLink | null;
  addNotes: readonly string[];
  offersDescribe: boolean;
  options: readonly IGuideOption[];
  openText: string;
  openButton: IGuideLink | null;
  openWeb: IGuideLink | null;
  isOpenLinkUndocumented: boolean;
  tips: readonly string[];
  prompt: string;
  promptLabel: string;
  promptHint: string;
}
