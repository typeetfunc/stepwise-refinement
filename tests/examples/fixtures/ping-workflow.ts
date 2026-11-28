// Fixture workflow for the harness self-test. Workflow code runs in Temporal's sandbox:
// import only @temporalio/workflow and activity *types*.
import { proxyActivities } from '@temporalio/workflow';
import type { PingActivities } from './ping-activities';

const { publishPing } = proxyActivities<PingActivities>({ startToCloseTimeout: '10s' });

export async function pingWorkflow(pingId: string, count: number): Promise<number> {
  await publishPing(pingId, count);
  return count * 2;
}
