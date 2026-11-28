// Temporal workflow: deterministic orchestration only. Side effects and business rules are
// in activities and domain/. Imports: @temporalio/workflow and types only
// (enforced by dependency-cruiser, rule workflow-determinism).
import { defineQuery, proxyActivities, setHandler } from '@temporalio/workflow';
import type { Activities } from './activities';
import type { CreateInstallmentPlan, PlanState } from './domain/types';
import type { TraceCarrier } from './telemetry';

export const statusQuery = defineQuery<PlanState>('status');

const { reserveLimit, publishPlanCreated, publishPlanRejected } = proxyActivities<Activities>({
  startToCloseTimeout: '30 seconds',
});

/** `requestedAt` (ISO time of the accepted request) is fixed once, so activity retries publish identical payloads. */
export async function installmentPlanWorkflow(
  request: CreateInstallmentPlan,
  carrier: TraceCarrier,
  requestedAt: string,
): Promise<PlanState> {
  let state: PlanState = { ...request, status: 'PENDING' };
  setHandler(statusQuery, () => state);

  const outcome = await reserveLimit(request, carrier);
  if (outcome === 'reserved') {
    const installments = await publishPlanCreated(request, carrier, requestedAt);
    state = { ...request, status: 'ACTIVE', installments };
  } else {
    await publishPlanRejected(request, carrier, requestedAt);
    state = { ...request, status: 'REJECTED', reason: 'LIMIT_EXCEEDED' };
  }
  return state;
}
