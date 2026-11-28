// EX-1 system under test: InstallmentsService started in-process (HTTP API + Temporal
// worker + Kafka producer) against the harness infrastructure.
//
// Contract the implementation must provide (source/installments/src/app.ts):
//
//   export interface AppConfig {
//     temporal: { address: string; namespace: string; taskQueue: string };
//     kafka: { brokers: string[]; topic: string };
//     http: { port: number };                          // 0 = any free port
//     limitOf: (customerId: string) => number | undefined;  // undefined = no limit = 0
//     clock: () => Date;
//     workflowBundlePath?: string;   // prebuilt bundle of workflows.ts; without it the worker bundles
//   }
//   export interface RunningApp { baseUrl: string; stop(): Promise<void> }
//   export function startApp(config: AppConfig): Promise<RunningApp>
//
// Until step 4 (/feature-from-tests) the module does not exist and every test that
// starts the system fails in beforeAll with "InstallmentsService is not implemented".
import { join } from 'node:path';
import { inject } from 'vitest';
import { TopicRecorder, type ReceivedMessage } from '../harness/kafka';
import { assertMatchesSchema } from '../harness/schemas';
import { uniqueTaskQueue } from '../harness/temporal';
import '../harness/env';

export const TOPIC = 'bnpl.installments.events'; // channel address from the catalog
export const NOW = new Date('2026-12-01T10:00:00Z'); // "today" in every RFC scenario
export const MESSAGE_VERSION = '0.0.1';

interface AppConfig {
  temporal: { address: string; namespace: string; taskQueue: string };
  kafka: { brokers: string[]; topic: string };
  http: { port: number };
  limitOf: (customerId: string) => number | undefined;
  clock: () => Date;
  workflowBundlePath?: string;
}
interface RunningApp {
  baseUrl: string;
  stop(): Promise<void>;
}
type StartApp = (config: AppConfig) => Promise<RunningApp>;

const APP_MODULE = join(__dirname, '../../source/installments/src/app.ts');

async function loadStartApp(): Promise<StartApp> {
  try {
    const mod = (await import(/* @vite-ignore */ APP_MODULE)) as { startApp?: StartApp };
    if (typeof mod.startApp !== 'function') throw new Error('startApp is not exported');
    return mod.startApp;
  } catch (err) {
    throw new Error(`InstallmentsService is not implemented (${APP_MODULE}): ${(err as Error).message}`, {
      cause: err,
    });
  }
}

export interface CreateInstallmentPlanBody {
  planId: string;
  customerId: string;
  orderId: string;
  amountMinor: number;
  currency: string;
  installmentsCount: number;
}

export interface HttpResult<T = Record<string, unknown>> {
  status: number;
  body: T;
}

export interface SystemOptions {
  /** Brokers of a broker of the test's own (outage tests); default: the shared one. */
  kafkaBrokers?: string[];
  /** Start recording (and create the topic) before the app starts; default true. */
  recordEvents?: boolean;
}

export class InstallmentsSystem {
  readonly events: TopicRecorder;
  private app: RunningApp | undefined;

  constructor(
    private readonly limits: (customerId: string) => number | undefined,
    private readonly options: SystemOptions = {},
  ) {
    this.events = new TopicRecorder([TOPIC], { brokers: options.kafkaBrokers, fromBeginning: true });
  }

  async start(): Promise<void> {
    if (this.options.recordEvents ?? true) await this.events.start();
    const startApp = await loadStartApp();
    this.app = await startApp({
      temporal: {
        address: inject('temporalAddress'),
        namespace: inject('temporalNamespace'),
        taskQueue: uniqueTaskQueue('installments'),
      },
      kafka: { brokers: this.options.kafkaBrokers ?? inject('kafkaBrokers'), topic: TOPIC },
      http: { port: 0 },
      limitOf: this.limits,
      clock: () => new Date(NOW),
      workflowBundlePath: inject('workflowBundles')['source/installments/src/workflows.ts'],
    });
  }

  async stop(): Promise<void> {
    await Promise.allSettled([this.app?.stop(), this.events.stop()]);
  }

  private get baseUrl(): string {
    if (!this.app) throw new Error('system not started');
    return this.app.baseUrl;
  }

  async createPlan(body: unknown): Promise<HttpResult> {
    const res = await fetch(`${this.baseUrl}/installment-plans`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return readJson(res);
  }

  async getPlan(planId: string): Promise<HttpResult> {
    const res = await fetch(`${this.baseUrl}/installment-plans/${encodeURIComponent(planId)}`);
    return readJson(res);
  }

  /** Any request, for routes outside the API. */
  async request(method: string, path: string): Promise<HttpResult> {
    const res = await fetch(`${this.baseUrl}${path}`, { method, ...(method === 'GET' ? {} : { body: '{}' }) });
    return readJson(res);
  }

  /** POST with a raw body, for malformed requests. */
  async postRaw(body: string): Promise<HttpResult> {
    const res = await fetch(`${this.baseUrl}/installment-plans`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    return readJson(res);
  }

  /** Polls GET until the plan reaches `status` (the checkout polls the same way). */
  async waitForStatus(planId: string, status: string, timeoutMs = 10_000): Promise<HttpResult> {
    return eventually(async () => {
      const result = await this.getPlan(planId);
      if (result.body['status'] !== status) throw new Error(`plan ${planId}: ${JSON.stringify(result)}`);
      return result;
    }, timeoutMs);
  }

  /** The single outcome event for `planId`, validated against the catalog schema. */
  async outcomeEvent(planId: string): Promise<ReceivedMessage & { name: string }> {
    const [message] = await this.events.waitFor(planId);
    return withSchema(message!);
  }
}

/** The RFC defines no type header, so the event is told apart by its payload (a rejection
 *  has `reason`) and validated against that message's catalog schema. */
export function withSchema(message: ReceivedMessage): ReceivedMessage & { name: string } {
  const value = message.value as Record<string, unknown>;
  const name = 'reason' in value ? 'InstallmentPlanRejected' : 'InstallmentPlanCreated';
  assertMatchesSchema(name, MESSAGE_VERSION, value);
  return { ...message, name };
}

/** Every API response is JSON with content-type application/json. */
async function readJson(res: Response): Promise<HttpResult> {
  const type = res.headers.get('content-type') ?? '';
  if (!type.startsWith('application/json')) throw new Error(`response ${res.status} has content-type "${type}"`);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

export function planBody(overrides: Partial<CreateInstallmentPlanBody> = {}): CreateInstallmentPlanBody {
  return {
    planId: crypto.randomUUID(),
    customerId: 'c-1',
    orderId: 'o-1',
    amountMinor: 30000,
    currency: 'EUR',
    installmentsCount: 3,
    ...overrides,
  };
}

export async function eventually<T>(fn: () => T | Promise<T>, timeoutMs = 10_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise((r) => setTimeout(r, 50));
    }
  }
}

/** Expected schedule for `createdAt` 2026-12-01: due every 30 days. */
export function dueDate(i: number): string {
  return new Date(NOW.getTime() + i * 30 * 86_400_000).toISOString().slice(0, 10);
}
