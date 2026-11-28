// Values that the global setup starts once and every test file reads with inject().
declare module 'vitest' {
  export interface ProvidedContext {
    temporalAddress: string;
    temporalNamespace: string;
    kafkaBrokers: string[];
    /** Workflow module (repo-relative) -> prebuilt bundle file, see tests/harness/workflows.ts. */
    workflowBundles: Record<string, string>;
  }
}

export {};
