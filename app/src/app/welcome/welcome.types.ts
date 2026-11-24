import type {
  IBuildBuilding,
  IBuildFailed,
  IBuildReady,
  IBuildSkipped,
  IConnectionConnected,
  IConnectionWaiting,
} from './welcome.interfaces';

export type ConnectionStatus = IConnectionWaiting | IConnectionConnected;

export type BuildOutcome = IBuildBuilding | IBuildReady | IBuildSkipped | IBuildFailed;

export type WelcomeView = 'connect' | 'describe' | 'building';

export type ConnectionPollStep = 'waiting' | 'unauthorized' | 'retry' | 'stop';

export type AssistantId = 'claude' | 'chatgpt' | 'codex' | 'grok' | 'cursor' | 'copilot';
