import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatJoinToken, joinSecretsMatch, makeJoinSecret, parseJoinToken } from './project-join.helper';
import { projectLimits } from './project-limits.constants';

const validSecret = 'A'.repeat(20);

test('a made secret round-trips through formatJoinToken and parseJoinToken', () => {
  const secret = makeJoinSecret();
  const token = formatJoinToken('projAbc123', secret);
  const parsed = parseJoinToken(token);

  assert.equal(Buffer.from(secret, 'base64url').length, projectLimits.JOIN_SECRET_BYTES);
  assert.match(secret, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(parsed, { projectId: 'projAbc123', secret });
});

test('parseJoinToken splits on the first dot and rejects malformed tokens', () => {
  const secretWithExtra = `${validSecret}.tail_ok`;

  assert.equal(parseJoinToken(`projAbc123.${validSecret}`)?.projectId, 'projAbc123');
  assert.equal(parseJoinToken(`projAbc123.${secretWithExtra}`), null);
  assert.equal(parseJoinToken(validSecret), null);
  assert.equal(parseJoinToken(`.${validSecret}`), null);
  assert.equal(parseJoinToken(`team/proj.${validSecret}`), null);
  assert.equal(parseJoinToken(`projAbc123.${'A'.repeat(19)}`), null);
  assert.equal(parseJoinToken(`projAbc123.${validSecret.slice(0, 19)}+`), null);
  assert.equal(parseJoinToken(12), null);
  assert.equal(parseJoinToken(null), null);
  assert.equal(parseJoinToken(undefined), null);

  const projectId = 'p'.repeat(projectLimits.JOIN_TOKEN_MAX - validSecret.length - 1);
  const maxToken = formatJoinToken(projectId, validSecret);

  assert.equal(maxToken.length, projectLimits.JOIN_TOKEN_MAX);
  assert.deepEqual(parseJoinToken(maxToken), { projectId, secret: validSecret });
  assert.equal(parseJoinToken(`${maxToken}B`), null);
});

test('joinSecretsMatch compares equal secrets and rejects different values and lengths', () => {
  assert.equal(joinSecretsMatch('same-secret-value', 'same-secret-value'), true);
  assert.equal(joinSecretsMatch('same-secret-value', 'other-secret-value'), false);
  assert.equal(joinSecretsMatch('short', 'much-longer-secret'), false);
});
