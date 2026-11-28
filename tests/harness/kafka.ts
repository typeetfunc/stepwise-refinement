// Reads what the system publishes on a catalog channel (Kafka topic).
import { Kafka, logLevel, type Consumer, type IHeaders } from 'kafkajs';
import { inject } from 'vitest';
import { quietMs } from './budget';
import './env';

export interface ReceivedMessage {
  topic: string;
  key: string | null;
  headers: Record<string, string>;
  value: unknown;
}

export function kafkaClient(clientId = 'tests', brokers: string[] = inject('kafkaBrokers')): Kafka {
  return new Kafka({ clientId, brokers, logLevel: logLevel.NOTHING });
}

export async function ensureTopics(topics: string[], brokers?: string[]): Promise<void> {
  const admin = kafkaClient('tests-admin', brokers).admin();
  await admin.connect();
  try {
    await admin.createTopics({ topics: topics.map((topic) => ({ topic, numPartitions: 1 })), waitForLeaders: true });
  } finally {
    await admin.disconnect();
  }
}

function decodeHeaders(headers: IHeaders | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers ?? {})) if (v !== undefined) out[k] = v.toString();
  return out;
}

/** Collects every message on `topics` from the moment `start()` resolves. */
export class TopicRecorder {
  readonly messages: ReceivedMessage[] = [];
  private consumer: Consumer | undefined;

  constructor(
    private readonly topics: string[],
    private readonly options: { brokers?: string[]; fromBeginning?: boolean } = {},
  ) {}

  async start(): Promise<void> {
    await ensureTopics(this.topics, this.options.brokers);
    this.consumer = kafkaClient('tests', this.options.brokers).consumer({ groupId: `tests-${crypto.randomUUID()}` });
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: this.topics, fromBeginning: this.options.fromBeginning ?? false });
    let joined!: () => void;
    const ready = new Promise<void>((r) => (joined = r));
    this.consumer.on(this.consumer.events.GROUP_JOIN, () => joined());
    await this.consumer.run({
      eachMessage: async ({ topic, message }) => {
        this.messages.push({
          topic,
          key: message.key?.toString() ?? null,
          headers: decodeHeaders(message.headers),
          value: message.value ? (JSON.parse(message.value.toString()) as unknown) : null,
        });
      },
    });
    await ready;
  }

  /** Messages with this key (business id); waits until at least `count` arrived. */
  async waitFor(key: string, count = 1, timeoutMs = 15_000): Promise<ReceivedMessage[]> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = this.messages.filter((m) => m.key === key);
      if (found.length >= count) return found;
      if (Date.now() > deadline)
        throw new Error(`timed out waiting for ${count} message(s) with key ${key}; got ${found.length}`);
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  /** Messages with this key after waiting `quietMs` (to assert that nothing more arrives). */
  async settled(key: string, waitMs = 1_000): Promise<ReceivedMessage[]> {
    await new Promise((r) => setTimeout(r, quietMs(waitMs)));
    return this.messages.filter((m) => m.key === key);
  }

  async stop(): Promise<void> {
    await this.consumer?.disconnect();
  }
}
