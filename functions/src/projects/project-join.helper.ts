import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { IJoinToken } from './project-join.interfaces';
import { projectLimits } from './project-limits.constants';

const joinSecretPattern = /^[A-Za-z0-9_-]{20,}$/;

export function makeJoinSecret(): string {
  return randomBytes(projectLimits.JOIN_SECRET_BYTES).toString('base64url');
}

export function formatJoinToken(projectId: string, secret: string): string {
  return `${projectId}.${secret}`;
}

export function parseJoinToken(token: unknown): IJoinToken | null {
  if (typeof token !== 'string' || token.length > projectLimits.JOIN_TOKEN_MAX) {
    return null;
  }

  const separatorIndex = token.indexOf('.');

  if (separatorIndex < 0) {
    return null;
  }

  const projectId = token.slice(0, separatorIndex);
  const secret = token.slice(separatorIndex + 1);

  if (projectId.length === 0 || projectId.includes('/') || projectId === '.' || projectId === '..') {
    return null;
  }

  if (!joinSecretPattern.test(secret)) {
    return null;
  }

  return { projectId, secret };
}

export function joinSecretsMatch(a: string, b: string): boolean {
  const digestA = createHash('sha256').update(a).digest();
  const digestB = createHash('sha256').update(b).digest();

  return timingSafeEqual(digestA, digestB);
}
