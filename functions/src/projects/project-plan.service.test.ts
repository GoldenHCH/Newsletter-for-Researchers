import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HttpsError } from 'firebase-functions/v2/https';

import { IAnalyticsEvent } from '../shared/analytics.interfaces';
import { projectPlanActions, projectPlanFeatures } from './project-plan.constants';
import { IProjectPlanDependencies, IProjectPlanResponse } from './project-plan.interfaces';
import { ProjectPlanService } from './project-plan.service';

interface IRecordedCall {
  userId: string;
  sharedKey: string;
}

interface IHarness {
  dependencies: IProjectPlanDependencies;
  calls: IRecordedCall[];
  captured: IAnalyticsEvent[];
}

const answering = (body: unknown, status = 200): (() => Promise<IProjectPlanResponse>) => {
  return async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });
};

const starter = { paywall: true, tier: 'starter', can: { projects: false, teams: false } };
const plus = { paywall: true, tier: 'plus', can: { projects: true, teams: true } };
const paywallOff = { paywall: false, tier: null, can: { projects: true, teams: true } };

const harness = (
  respond: () => Promise<IProjectPlanResponse>,
  overrides: Partial<IProjectPlanDependencies> = {},
): IHarness => {
  const calls: IRecordedCall[] = [];
  const captured: IAnalyticsEvent[] = [];

  return {
    calls,
    captured,
    dependencies: {
      isEnabled: () => true,
      sharedKey: () => 'key-for-tests',
      post: (userId, sharedKey) => {
        calls.push({ userId, sharedKey });

        return respond();
      },
      capture: async (analyticsEvent) => {
        captured.push(analyticsEvent);
      },
      ...overrides,
    },
  };
};

const refusal = async (run: () => Promise<void>): Promise<HttpsError> => {
  try {
    await run();
  } catch (error) {
    assert.ok(error instanceof HttpsError);

    return error;
  }

  throw new Error('Expected the plan gate to refuse');
};

test('with the gate off nobody is asked and everyone is allowed', async () => {
  const { dependencies, calls, captured } = harness(answering(starter), { isEnabled: () => false });
  const service = new ProjectPlanService(dependencies);

  assert.deepEqual(await service.check('uid_ann', projectPlanFeatures.PROJECTS), {
    allowed: true,
    tier: null,
    unread: false,
  });
  await service.require('uid_ann', projectPlanFeatures.TEAMS, projectPlanActions.JOIN_PROJECT);

  assert.deepEqual(calls, []);
  assert.deepEqual(captured, []);
});

test('asks for the reader by uid with the shared key', async () => {
  const { dependencies, calls } = harness(answering(plus));

  await new ProjectPlanService(dependencies).check('uid_ann', projectPlanFeatures.PROJECTS);

  assert.deepEqual(calls, [{ userId: 'uid_ann', sharedKey: 'key-for-tests' }]);
});

test('a Plus reader, and any reader while the server says the paywall is off, passes every gated action', async () => {
  for (const body of [plus, paywallOff]) {
    const { dependencies, captured } = harness(answering(body));
    const service = new ProjectPlanService(dependencies);

    await service.require('uid_ann', projectPlanFeatures.PROJECTS, projectPlanActions.CREATE_PROJECT);
    await service.require('uid_ann', projectPlanFeatures.TEAMS, projectPlanActions.JOIN_PROJECT);
    await service.require('uid_ann', projectPlanFeatures.PROJECTS, projectPlanActions.ADD_PAPER, 'proj_1');
    await service.require('uid_ann', projectPlanFeatures.PROJECTS, projectPlanActions.SET_PAPER_NOTE, 'proj_1');
    await service.require('uid_ann', projectPlanFeatures.PROJECTS, projectPlanActions.ADD_COMMENT, 'proj_1');
    await service.require('uid_ann', projectPlanFeatures.TEAMS, projectPlanActions.RESET_JOIN_LINK, 'proj_1');

    assert.deepEqual(captured, []);
  }
});

test('a Starter reader is refused with a plan-required error and the refusal is counted', async () => {
  const { dependencies, captured } = harness(answering(starter));
  const service = new ProjectPlanService(dependencies);

  const error = await refusal(() =>
    service.require('uid_ann', projectPlanFeatures.PROJECTS, projectPlanActions.ADD_COMMENT, 'proj_1'),
  );

  assert.equal(error.code, 'permission-denied');
  assert.match(error.message, /Afterword Plus/);
  assert.match(error.message, /Starter/);
  assert.match(error.message, /account#plan/);
  assert.doesNotMatch(error.message, /free/i);
  assert.deepEqual(error.details, { reason: 'plan_required', feature: 'projects' });
  assert.deepEqual(captured, [
    {
      userId: 'uid_ann',
      event: 'project_plan_refused',
      properties: { action: 'add_comment', feature: 'projects', tier: 'starter', plan_unread: false, project_id: 'proj_1' },
    },
  ]);
});

test('with the gate on, a plan that cannot be read is refused as unavailable, never as Starter', async () => {
  const unreadable: Array<[string, IHarness]> = [
    ['the request throws', harness(async () => Promise.reject(new Error('socket hang up')))],
    ['the server answers 503', harness(answering({ error: 'unavailable' }, 503))],
    ['the server answers 401', harness(answering({ error: 'unauthorized' }, 401))],
    ['the answer is in another shape', harness(answering({ plan: 'plus' }))],
    ['the server could not read the plan', harness(answering({ ...starter, unread: true }))],
    ['there is no shared key', harness(answering(plus), { sharedKey: () => '' })],
    [
      'the shared key cannot be read',
      harness(answering(plus), {
        sharedKey: () => {
          throw new Error('secret not bound');
        },
      }),
    ],
  ];

  for (const [label, { dependencies, captured }] of unreadable) {
    const service = new ProjectPlanService(dependencies);
    const error = await refusal(() =>
      service.require('uid_ann', projectPlanFeatures.TEAMS, projectPlanActions.JOIN_PROJECT),
    );

    assert.equal(error.code, 'unavailable', label);
    assert.doesNotMatch(error.message, /Starter/, label);
    assert.deepEqual(error.details, { reason: 'plan_unread', feature: 'teams' }, label);
    assert.equal(captured.length, 1, label);
    assert.equal(captured[0]?.properties['plan_unread'], true, label);
    assert.equal(Object.hasOwn(captured[0]?.properties ?? {}, 'project_id'), false, label);
  }
});

test('never asks without a shared key', async () => {
  const { dependencies, calls } = harness(answering(plus), { sharedKey: () => '' });

  await new ProjectPlanService(dependencies).check('uid_ann', projectPlanFeatures.PROJECTS);

  assert.deepEqual(calls, []);
});
