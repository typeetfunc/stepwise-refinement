import { Runtime, DefaultLogger } from '@temporalio/worker';
import { beforeEach } from 'vitest';
import { installTelemetry, resetTelemetry } from './telemetry';

// Runs in every test process before the test files.
installTelemetry();
// Keep Temporal's own worker logs out of the test output.
Runtime.install({ logger: new DefaultLogger('WARN') });

beforeEach(() => resetTelemetry());
