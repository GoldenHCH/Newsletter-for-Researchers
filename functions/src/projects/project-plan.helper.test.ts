import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openPlanDecision, parsePlanAnswer, planDecision, planRefusal } from './project-plan.helper';

test('reads a Starter, a Plus and a paywall-off answer', () => {
  assert.deepEqual(parsePlanAnswer({ paywall: true, tier: 'starter', can: { projects: false, teams: false } }), {
    paywall: true,
    tier: 'starter',
    can: { projects: false, teams: false },
    unread: false,
  });
  assert.deepEqual(parsePlanAnswer({ paywall: true, tier: 'plus', can: { projects: true, teams: true } }), {
    paywall: true,
    tier: 'plus',
    can: { projects: true, teams: true },
    unread: false,
  });
  assert.deepEqual(parsePlanAnswer({ paywall: false, tier: null, can: { projects: true, teams: true } }), {
    paywall: false,
    tier: null,
    can: { projects: true, teams: true },
    unread: false,
  });
});

test('keeps the unread flag of a plan the server could not read', () => {
  const answer = parsePlanAnswer({ paywall: true, tier: 'starter', can: { projects: false, teams: false }, unread: true });

  assert.equal(answer?.unread, true);
});

test('refuses an answer in any other shape', () => {
  const malformed: unknown[] = [
    null,
    'plus',
    [],
    {},
    { paywall: 'yes', tier: 'plus', can: { projects: true, teams: true } },
    { paywall: true, tier: 'gold', can: { projects: true, teams: true } },
    { paywall: true, tier: 'plus' },
    { paywall: true, tier: 'plus', can: { projects: true } },
    { paywall: true, tier: 'plus', can: { projects: 'true', teams: true } },
  ];

  for (const body of malformed) {
    assert.equal(parsePlanAnswer(body), null);
  }
});

test('decides from the answer for the feature asked about', () => {
  const answer = parsePlanAnswer({ paywall: true, tier: 'plus', can: { projects: true, teams: false } });

  assert.deepEqual(planDecision(answer, 'projects'), { allowed: true, tier: 'plus', unread: false });
  assert.deepEqual(planDecision(answer, 'teams'), { allowed: false, tier: 'plus', unread: false });
});

test('an answer that could not be read is refused as unread, and the gate being off allows everyone', () => {
  assert.deepEqual(planDecision(null, 'projects'), { allowed: false, tier: null, unread: true });
  assert.deepEqual(openPlanDecision(), { allowed: true, tier: null, unread: false });
});

test('names the refusal: the plan is needed, or the plan could not be checked', () => {
  assert.equal(planRefusal({ allowed: false, tier: 'starter', unread: false }), 'plan_required');
  assert.equal(planRefusal({ allowed: false, tier: 'starter', unread: true }), 'plan_unread');
  assert.equal(planRefusal({ allowed: false, tier: null, unread: true }), 'plan_unread');
});
