// Connections to the Temporal dev server started by the global setup.
import { Client, Connection } from '@temporalio/client';
import { NativeConnection } from '@temporalio/worker';
import { inject } from 'vitest';
import './env';

export function temporalAddress(): string {
  return inject('temporalAddress');
}

export function temporalNamespace(): string {
  return inject('temporalNamespace');
}

export async function temporalClient(): Promise<{ client: Client; close: () => Promise<void> }> {
  const connection = await Connection.connect({ address: temporalAddress() });
  return { client: new Client({ connection, namespace: temporalNamespace() }), close: () => connection.close() };
}

export async function workerConnection(): Promise<NativeConnection> {
  return NativeConnection.connect({ address: temporalAddress() });
}

/** A task queue name unique to one test file, so parallel files do not steal each other's tasks. */
export function uniqueTaskQueue(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
