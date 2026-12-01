import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyticsEvents } from './analytics.constants';
import { IAnalyticsClient } from './analytics.interfaces';
import { AnalyticsService } from './analytics.service';

interface IRecordingClient extends IAnalyticsClient {
  captured: unknown[];
}

const recordingClient = (flush: () => Promise<unknown> = async () => undefined): IRecordingClient => {
  const captured: unknown[] = [];

  return {
    captured,
    capture: (message) => {
      captured.push(message);
    },
    flush,
  };
};

test('captures the event under the user id and flushes it', async () => {
  const client = recordingClient();
  await new AnalyticsService(client).capture({
    userId: 'uid_ann',
    event: analyticsEvents.LIBRARY_ITEM_SAVED,
    properties: { kind: 'paper' },
  });

  assert.deepEqual(client.captured, [{ distinctId: 'uid_ann', event: 'library_item_saved', properties: { kind: 'paper' } }]);
});

test('sends nothing without a client or a user id', async () => {
  const client = recordingClient();
  await new AnalyticsService(null).capture({ userId: 'uid_ann', event: analyticsEvents.WORK_DESCRIBED, properties: {} });
  await new AnalyticsService(client).capture({ userId: '', event: analyticsEvents.WORK_DESCRIBED, properties: {} });

  assert.deepEqual(client.captured, []);
});

test('a failed or stuck flush never throws', async () => {
  const failing = recordingClient(async () => {
    throw new Error('down');
  });
  const stuck = recordingClient(() => new Promise(() => undefined));

  await new AnalyticsService(failing).capture({ userId: 'uid_ann', event: analyticsEvents.BRIEFING_BUILT, properties: {} });
  await new AnalyticsService(stuck, 5).capture({ userId: 'uid_ann', event: analyticsEvents.BRIEFING_BUILT, properties: {} });

  assert.equal(failing.captured.length, 1);
  assert.equal(stuck.captured.length, 1);
});
