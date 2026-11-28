// HTTP API: CreateInstallmentPlan (POST /installment-plans) and GetInstallmentPlan
// (GET /installment-plans/{planId}).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { SpanKind, SpanStatusCode, type Span } from '@opentelemetry/api';
import { WorkflowExecutionAlreadyStartedError, WorkflowNotFoundError, type Client } from '@temporalio/client';
import { isUuid, samePlanRequest, validateCreateInstallmentPlan } from './domain/validation';
import type { CreateInstallmentPlan, PlanState } from './domain/types';
import {
  countFlowStep,
  countProcessed,
  currentCarrier,
  log,
  seconds,
  SERVICE,
  SeverityNumber,
  tracer,
  type Outcome,
} from './telemetry';
import type { installmentPlanWorkflow } from './workflows';

export interface ApiDeps {
  client: Client;
  taskQueue: string;
  clock: () => Date;
}

const PATH = '/installment-plans';
const STATUS_QUERY = 'status'; // workflows.ts statusQuery
const workflowId = (planId: string) => `installment-plan-${planId}`;

interface Reply {
  status: number;
  body: unknown;
  outcome: Outcome;
  errorType?: string;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** A command is a few hundred bytes; larger bodies are refused unread (R-source-004). */
export const MAX_BODY_BYTES = 16 * 1024;

type Body = { tooLarge: true } | { tooLarge: false; json: unknown };

async function readJson(req: IncomingMessage): Promise<Body> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return { tooLarge: true };
    chunks.push(chunk as Buffer);
  }
  try {
    return { tooLarge: false, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
  } catch {
    return { tooLarge: false, json: undefined };
  }
}

/** Decodes a path segment; undefined for a malformed escape (R-source-002). */
function decodePathSegment(segment: string): string | undefined {
  try {
    // eslint-disable-next-line no-restricted-globals -- the one guarded use (R-source-002)
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/** Runs a handler in a SERVER span `InstallmentsService process <message>` and counts it. */
async function handle(
  res: ServerResponse,
  req: IncomingMessage,
  path: string,
  message: string,
  fn: (span: Span) => Promise<Reply>,
): Promise<void> {
  const startedAt = performance.now();
  await tracer().startActiveSpan(
    `${SERVICE} process ${message}`,
    { kind: SpanKind.SERVER, attributes: { 'http.request.method': req.method ?? '', 'url.path': path } },
    async (span) => {
      let reply: Reply;
      try {
        reply = await fn(span);
      } catch (err) {
        span.recordException(err as Error);
        span.setStatus({ code: SpanStatusCode.ERROR, message: (err as Error).message });
        log(SeverityNumber.ERROR, 'request.failed', { message, 'error.type': (err as Error).name });
        reply = { status: 500, body: { error: 'INTERNAL' }, outcome: 'error', errorType: 'INTERNAL' };
      }
      span.setAttribute('http.response.status_code', reply.status);
      if (reply.errorType) span.setAttribute('error.type', reply.errorType);
      countProcessed(message, reply.outcome, seconds(startedAt));
      send(res, reply.status, reply.body);
      span.end();
    },
  );
}

function tooLarge(): Reply {
  log(SeverityNumber.WARN, 'installment_plan.payload_too_large', { 'limit.bytes': MAX_BODY_BYTES });
  countFlowStep('create-installment-plan', 'rejected');
  return { status: 413, body: { error: 'PAYLOAD_TOO_LARGE' }, outcome: 'rejected', errorType: 'PAYLOAD_TOO_LARGE' };
}

async function createPlan(deps: ApiDeps, input: unknown, span: Span): Promise<Reply> {
  const rawPlanId = (input as { planId?: unknown } | undefined)?.planId;
  if (typeof rawPlanId === 'string') span.setAttribute('plan.id', rawPlanId);

  const validation = validateCreateInstallmentPlan(input);
  if (!validation.ok) {
    log(SeverityNumber.WARN, 'installment_plan.validation_failed', {
      fields: validation.details.map((d) => d.field).join(','),
    });
    countFlowStep('create-installment-plan', 'rejected');
    return {
      status: 400,
      body: { error: 'VALIDATION_FAILED', details: validation.details },
      outcome: 'rejected',
      errorType: 'VALIDATION_FAILED',
    };
  }
  const request = validation.value;
  try {
    await deps.client.workflow.start<typeof installmentPlanWorkflow>('installmentPlanWorkflow', {
      taskQueue: deps.taskQueue,
      workflowId: workflowId(request.planId),
      workflowIdReusePolicy: 'REJECT_DUPLICATE',
      args: [request, currentCarrier(), deps.clock().toISOString()],
    });
  } catch (err) {
    if (err instanceof WorkflowExecutionAlreadyStartedError) return repeatedPlan(deps, request, span);
    throw err;
  }
  log(SeverityNumber.INFO, 'installment_plan.requested', {
    'plan.id': request.planId,
    'customer.id': request.customerId,
    'installments.count': request.installmentsCount,
  });
  countFlowStep('create-installment-plan', 'success');
  return { status: 202, body: { planId: request.planId, status: 'PENDING' }, outcome: 'success' };
}

async function repeatedPlan(deps: ApiDeps, request: CreateInstallmentPlan, span: Span): Promise<Reply> {
  const existing = await queryPlan(deps, request.planId);
  if (existing && samePlanRequest(existing, request)) {
    span.setAttribute('plan.duplicate', true);
    log(SeverityNumber.INFO, 'installment_plan.duplicate', { 'plan.id': request.planId });
    return { status: 202, body: { planId: request.planId, status: existing.status }, outcome: 'success' };
  }
  log(SeverityNumber.WARN, 'installment_plan.conflict', { 'plan.id': request.planId });
  return { status: 409, body: { error: 'PLAN_ID_CONFLICT' }, outcome: 'rejected', errorType: 'PLAN_ID_CONFLICT' };
}

async function queryPlan(deps: ApiDeps, planId: string): Promise<PlanState | undefined> {
  try {
    return await deps.client.workflow.getHandle(workflowId(planId)).query<PlanState>(STATUS_QUERY);
  } catch (err) {
    if (err instanceof WorkflowNotFoundError) return undefined;
    throw err;
  }
}

async function getPlan(deps: ApiDeps, rawPlanId: string, span: Span): Promise<Reply> {
  const planId = rawPlanId.toLowerCase(); // ids are canonical lower case (R-source-003)
  span.setAttribute('plan.id', planId);
  const plan = isUuid(planId) ? await queryPlan(deps, planId) : undefined;
  if (!plan) {
    log(SeverityNumber.INFO, 'installment_plan.not_found', { 'plan.id': planId });
    return { status: 404, body: { error: 'PLAN_NOT_FOUND' }, outcome: 'rejected', errorType: 'PLAN_NOT_FOUND' };
  }
  return { status: 200, body: plan, outcome: 'success' };
}

export function createApi(deps: ApiDeps): Server {
  return createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const route = async () => {
      if (req.method === 'POST' && url.pathname === PATH) {
        return handle(res, req, url.pathname, 'CreateInstallmentPlan', async (span) => {
          const body = await readJson(req);
          if (body.tooLarge) return tooLarge();
          return createPlan(deps, body.json, span);
        });
      }
      const match = /^\/installment-plans\/([^/]+)$/.exec(url.pathname);
      if (req.method === 'GET' && match) {
        return handle(res, req, url.pathname, 'GetInstallmentPlan', (span) =>
          getPlan(deps, decodePathSegment(match[1]!) ?? '', span),
        );
      }
      send(res, 404, { error: 'NOT_FOUND' });
    };
    route().catch((err: Error) => {
      log(SeverityNumber.ERROR, 'request.failed', { 'error.type': err.name });
      if (!res.headersSent) send(res, 500, { error: 'INTERNAL' });
    });
  });
}
