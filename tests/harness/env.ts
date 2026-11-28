// Values that the global setup starts once and every test file reads with inject().
declare module 'vitest' {
  export interface ProvidedContext {
    temporalAddress: string;
    temporalNamespace: string;
    kafkaBrokers: string[];
  }
}

export {};
