import type { Producer } from 'kafkajs';

export function pingActivities(producer: Producer, topic: string) {
  return {
    async publishPing(pingId: string, count: number): Promise<void> {
      await producer.send({ topic, messages: [{ key: pingId, value: JSON.stringify({ pingId, count }) }] });
    },
  };
}

export type PingActivities = ReturnType<typeof pingActivities>;
