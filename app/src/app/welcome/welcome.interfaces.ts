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
