// Type-facing mirror of the Stage 02 approval state machine (runtime lives in approvalMachine.js).
export type ApprovalState = "pending" | "approved" | "rejected" | "expired" | "resumed" | "aborted";
export const DEFAULT_TIMEOUT_MS = 20 * 60 * 1000;
export const STATES: ApprovalState[] = ["pending", "approved", "rejected", "expired", "resumed", "aborted"];
