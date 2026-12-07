// Type-only declaration for the existing E8.1 read-only JavaScript bridge.
// No runtime implementation, no endpoint, no production side effects.
export declare const BRIDGE_VERSION: string;
export interface ManualV6ReadOnlyResult {
  version: string;
  mode: string;
  status: 'BLOCKED' | 'READY_FOR_MANUAL_READ_ONLY_REVIEW';
  reason: string | null;
  auto_trade: false;
  chart_annotations_allowed: false;
  portfolio_mutation: false;
  production_activation: false;
  write_authorized: false;
  automatic_retry: false;
  automatic_rollback: false;
  frames?: readonly {
    tf: '4H' | '1D';
    atr14: number;
    volume_ratio: number | null;
    structure: {status: 'UNAVAILABLE'; bos: null; choch: null; confirmation: false};
  }[];
}
export declare function summarizeValidatedSidecarV6(input: {
  analysis: unknown;
  validatedInputs: readonly unknown[];
}): Promise<ManualV6ReadOnlyResult>;
